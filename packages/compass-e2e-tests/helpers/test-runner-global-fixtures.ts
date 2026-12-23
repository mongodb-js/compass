import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import Debug from 'debug';
import {
  startTestServer,
  ServerLogsChecker,
  type LogEntry,
  type WarningFilter,
} from '@mongodb-js/compass-test-server';
import { MongoClient } from 'mongodb';
import type { MongoClientOptions } from 'mongodb';
// @ts-expect-error types exist but aren't reachable through the package "exports"
import resolveMongodbSrv from 'resolve-mongodb-srv';
// @ts-expect-error no types for this package
import logRunning from 'why-is-node-running';
import { isEnterprise } from '@mongodb-js/mongodb-build-info';
import { ConnectionString } from 'mongodb-connection-string-url';
import { getConnectionTitle } from '@mongodb-js/connection-info';
import {
  buildCompass,
  closeWebdriverTrace,
  compileCompassAssets,
  rebuildNativeModules,
  removeUserDataDir,
  screenshotPathName,
  serverSatisfies,
  startBrowser,
} from './compass.ts';
import { E2E_WORKSPACE_PATH, LOG_PATH } from './test-runner-paths.ts';
import {
  assertTestingWebAtlasCloud,
  context,
  DEFAULT_CONNECTIONS,
  DEFAULT_CONNECTIONS_SERVER_INFO,
  getCloudUrlsFromContext,
  getAtlasCloudEnvironmentFromContext,
  isTestingWebAtlasCloud,
  isTestingDesktop,
  isTestingWeb,
  RUN_ID,
} from './test-runner-context.ts';
import delay from './delay.ts';
import gunzip from './gunzip.ts';
import {
  spawnCompassWebSandbox,
  spawnCompassWebStaticServer,
  waitForCompassWebSandboxToBeReady,
  waitForCompassWebStaticAssetsToBeReady,
} from './compass-web-sandbox.ts';
import {
  deleteAtlasUser,
  isAtlasCloudPage,
} from './commands/atlas-cloud/utils.ts';
import type { ClusterTypes } from './commands/index.ts';

export const globalFixturesAbortController = new AbortController();

function throwIfAborted() {
  if (globalFixturesAbortController.signal.aborted) {
    throw new Error('Mocha run was aborted while global setup was in progress');
  }
}

export let abortRunner: (() => void) | undefined;

const debug = Debug('compass-e2e-tests:mocha-global-fixtures');

const cleanupFns: (() => Promise<void> | void)[] = [];

export const serverLogsCheckers: ServerLogsChecker[] = [];

export function noServerWarningsCheckpoint() {
  for (const checker of serverLogsCheckers) {
    checker.noServerWarningsCheckpoint();
  }
}

export function allowServerWarnings(...filters: WarningFilter[]): () => void {
  const unsubscribeFns: (() => void)[] = [];
  for (const filter of filters) {
    for (const checker of serverLogsCheckers) {
      unsubscribeFns.push(checker.allowWarning(filter));
    }
  }
  return () => {
    for (const fn of unsubscribeFns) {
      fn();
    }
  };
}

async function createWebAtlasCloudResources() {
  assertTestingWebAtlasCloud(context);

  debug('Creating Atlas Cloud resources...');

  const compass = await startBrowser(
    'Global setup: creating Atlas Cloud resources'
  );

  let createdUsername: string | undefined;

  cleanupFns.push(async () => {
    try {
      await compass.stop();
    } finally {
      if (createdUsername) {
        await deleteAtlasUser(
          createdUsername,
          getAtlasCloudEnvironmentFromContext(context)
        );
      }
    }
  });

  throwIfAborted();

  const usingExistingResources = !!context.atlasCloudProjectId;

  try {
    if (!usingExistingResources) {
      debug('Creating user...');

      const {
        username: atlasCloudUsername,
        password: atlasCloudPassword,
        projectId: atlasCloudProjectId,
      } = await compass.browser.createAtlasLoginUser(
        getAtlasCloudEnvironmentFromContext(context)
      );

      createdUsername = atlasCloudUsername;

      Object.assign(context, {
        atlasCloudProjectId,
        atlasCloudUsername,
        atlasCloudPassword,
      });
    } else {
      // If user was provided, sign in before proceeding: some of the next
      // commands will require auth
      await compass.browser.signInToAtlas(
        context.atlasCloudUsername,
        context.atlasCloudPassword,
        getAtlasCloudEnvironmentFromContext(context)
      );

      throwIfAborted();
    }
  } catch (e) {
    await compass.browser.screenshot(
      screenshotPathName('Global setup: create Atlas user failed')
    );
    throw e;
  }

  debug('Navigate to project page');

  const { cloudUrl } = getCloudUrlsFromContext();

  // Select the project we're going to be working on before doing anything
  // else (if we just created a user, we will already be there)
  await compass.browser.navigateTo(
    `${cloudUrl}/v2/${context.atlasCloudProjectId}#/clusters`
  );

  throwIfAborted();

  await compass.browser.waitUntil(
    () => {
      return isAtlasCloudPage(
        compass.browser,
        cloudUrl,
        context.atlasCloudProjectId
      );
    },
    { interval: 2000 }
  );

  throwIfAborted();

  // TODO: remove after this is rolled out to everybody
  debug('Activating "loadFromCDN" feature flag for the project...');

  await compass.browser.changeConfigServiceFeatureFlag(
    'mms.featureFlag.dataExplorerCompassWeb.loadFromCDN',
    context.atlasCloudProjectId,
    'enabled'
  );

  // TODO: remove when tests are accounting for this
  debug('Disabling "restoreWorkspaces" feature flag...');

  await compass.browser.changeConfigServiceFeatureFlag(
    'mms.featureFlag.dataExplorerCompassWeb.restoreWorkspaces',
    context.atlasCloudProjectId,
    'disabled'
  );

  throwIfAborted();

  debug('Configuring db access to the project...');

  const atlasCloudDbuserUsername = `dbusr-${RUN_ID}`;
  const atlasCloudDbuserPassword = randomBytes(20).toString('hex');

  await compass.browser.configureProjectDbAccess({
    env: getAtlasCloudEnvironmentFromContext(context),
    projectId: context.atlasCloudProjectId,
    dbuserUsername: atlasCloudDbuserUsername,
    dbuserPassword: atlasCloudDbuserPassword,
  });

  throwIfAborted();

  Object.assign(context, {
    atlasCloudDbuserUsername,
    atlasCloudDbuserPassword,
  });

  try {
    if (context.atlasCloudDefaultCluster.length === 0) {
      debug('Provisioning cluster...');

      // Atlas limits the naming to something like /^[\w\d-]{,23}$/ (and will
      // auto truncate if it's too long) so we're very limited in terms of how
      // unique this name can be, it doesn't matter too much for CI runs where
      // resources are provisioned automatically
      const testClusterName = `e2e-${RUN_ID}`;

      const connectionString = new ConnectionString(
        await compass.browser.createAtlasCluster({
          env: getAtlasCloudEnvironmentFromContext(context),
          projectId: context.atlasCloudProjectId,
          clusterName: testClusterName,
          clusterType: context.atlasCloudDefaultClusterType as ClusterTypes,
        })
      );
      connectionString.username = atlasCloudDbuserUsername;
      connectionString.password = atlasCloudDbuserPassword;

      DEFAULT_CONNECTIONS.push({
        id: testClusterName,
        connectionOptions: { connectionString: connectionString.toString() },
        favorite: { name: testClusterName },
      });
    } else {
      debug('Resolving connection strings for selected clusters...');

      const connectionStrings =
        await compass.browser.getClusterConnectionStringsFromNames(
          context.atlasCloudDefaultCluster,
          atlasCloudDbuserUsername,
          atlasCloudDbuserPassword,
          getAtlasCloudEnvironmentFromContext(context)
        );

      DEFAULT_CONNECTIONS.push(
        ...connectionStrings.map(([testClusterName, connectionString]) => {
          return {
            id: testClusterName,
            connectionOptions: { connectionString },
            favorite: { name: testClusterName },
          };
        })
      );
    }
  } catch (e) {
    await compass.browser.screenshot(
      screenshotPathName('Global setup: Atlas cluster provisioning failed')
    );
    throw e;
  }

  throwIfAborted();

  for (const { connectionOptions } of DEFAULT_CONNECTIONS) {
    await waitForClusterToBeReachable(connectionOptions.connectionString);
  }

  await compass.stop();
}

async function waitForClusterToBeReachable(connectionString: string) {
  const directConnectionString =
    await makeDirectConnectionString(connectionString);
  const deadline = Date.now() + 5 * 60_000;
  for (let attempt = 1; ; attempt++) {
    throwIfAborted();
    const client = new MongoClient(directConnectionString);
    try {
      await client.db('admin').command({ ping: 1 });
      debug('Cluster reachable after %d ping attempt(s)', attempt);
      return;
    } catch (err) {
      if (Date.now() >= deadline) {
        throw err;
      }
      debug('Ping attempt %d failed: %O', attempt, err);
    } finally {
      await client.close();
    }
    await delay(5_000);
  }
}

/**
 * Main hook that does all the main pre-setup before running tests:
 *  - Unpacks the fixtures
 *  - Starts MongoDB servers for every default connection defined in
 *    DEFAULT_CONNECTIONS
 *  - Starts compass-web sandbox
 *  - Updates server metadata that will be used by tests
 *  - Compiles the desktop app
 */
export async function mochaGlobalSetup(this: Mocha.Runner) {
  abortRunner = () => {
    globalFixturesAbortController.abort();
    this.abort();
  };

  try {
    debug('Unzipping fixtures...');
    await gunzip(
      // Not using absolute paths because Windows fails to resolve glob
      // collectly in this case
      'fixtures/*.gz',
      E2E_WORKSPACE_PATH,
      globalFixturesAbortController.signal
    );

    throwIfAborted();

    debug('X DISPLAY', process.env.DISPLAY);

    if (!context.disableStartStop) {
      for (const connectionInfo of DEFAULT_CONNECTIONS) {
        if (connectionInfo.testServer) {
          debug(
            'Starting MongoDB server for connection %s',
            getConnectionTitle(connectionInfo)
          );
          const server = await startTestServer(connectionInfo.testServer);
          serverLogsCheckers.push(new ServerLogsChecker(server));
          cleanupFns.push(() => {
            debug(
              'Stopping server for connection %s',
              getConnectionTitle(connectionInfo)
            );
            return server.close();
          });
        }
        throwIfAborted();
      }

      if (isTestingWebAtlasCloud(context)) {
        if (context.compile) {
          debug('Building compass-web and starting a static server ...');
          const cleanupServer = spawnCompassWebStaticServer(
            globalFixturesAbortController.signal
          );
          cleanupFns.push(cleanupServer);
        }

        await createWebAtlasCloudResources();

        debug('Waiting for the compass-web assets to be available ...');
        await waitForCompassWebStaticAssetsToBeReady(
          `${context.sandboxUrl}/assets-manifest.json`,
          globalFixturesAbortController.signal
        );
      } else if (isTestingWeb(context)) {
        debug('Starting compass-web sandbox ...');
        const cleanupSandbox = spawnCompassWebSandbox(
          globalFixturesAbortController.signal
        );
        cleanupFns.push(cleanupSandbox);
        await waitForCompassWebSandboxToBeReady(
          context.sandboxUrl,
          globalFixturesAbortController.signal
        );
      }
    }

    debug('Getting mongodb server info');
    await updateMongoDBServerInfo();

    debug('Adding globally shared server warning skips');
    if (serverSatisfies('< 8.2')) {
      allowServerWarnings((l: LogEntry) => {
        // "Aggregate command executor error" with CommandNotSupported This
        // happens when Compass probes for search index support on older
        // non-Atlas servers
        return (
          l.id === 23799 && l.attr?.error?.codeName === 'CommandNotSupported'
        );
      });
    }

    // SERVER-120253: The server may warn about converting non-integer
    // expireAfterSeconds to integer in index specs. This is a server-side
    // conversion that happens regardless of the BSON type sent by the client.
    if (serverSatisfies('>=9.0.0-alpha0')) {
      allowServerWarnings(12025301);
    }

    throwIfAborted();

    try {
      debug('Clearing out past logs');
      fs.rmdirSync(LOG_PATH, { recursive: true });
    } catch {
      debug('.log dir already removed');
    }

    fs.mkdirSync(LOG_PATH, { recursive: true });

    if (isTestingDesktop(context)) {
      if (context.testPackagedApp) {
        debug('Maybe building Compass before running the tests ...');
        await buildCompass();
      } else {
        debug('Preparing Compass before running the tests');

        if (context.nativeModules) {
          debug('Rebuilding native modules ...');
          await rebuildNativeModules();
        }

        if (context.compile) {
          debug('Compiling Compass assets ...');
          await compileCompassAssets();
        }
      }
    }

    throwIfAborted();

    cleanupFns.push(() => {
      removeUserDataDir();
    });
  } catch (err) {
    // If we ended up here, something failed (or canceled) during initial setup.
    // Mocha will not run the teardown in this case, so we have to do it
    // ourselves to take care of all already registered cleanup functions
    void mochaGlobalTeardown();
    if (globalFixturesAbortController.signal.aborted) {
      return;
    }
    throw err;
  }
}

export async function mochaGlobalTeardown() {
  debug('Cleaning up after the tests ...');

  // Close server log checkers
  for (const checker of serverLogsCheckers) {
    checker.close();
  }
  serverLogsCheckers.length = 0;

  await Promise.allSettled(
    cleanupFns.map((fn) => {
      // We get a mix of sync and non-sync functions here. Awaiting even the
      // sync ones just makes the logic simpler
      return Promise.resolve(fn());
    })
  );

  // Everything that could write to the trace has been stopped by now
  closeWebdriverTrace();
}

async function makeDirectConnectionString(
  connectionString: string
): Promise<string> {
  let url = new ConnectionString(connectionString);
  if (url.isSRV) {
    url = new ConnectionString(
      (await resolveMongodbSrv(url.toString())) as string
    );
  }
  url.hosts = url.hosts.slice(0, 1);
  const params = url.typedSearchParams<MongoClientOptions>();
  params.delete('replicaSet');
  params.set('directConnection', 'true');
  return url.toString();
}

async function updateMongoDBServerInfo() {
  try {
    for (const { connectionOptions } of DEFAULT_CONNECTIONS) {
      let client: MongoClient | undefined;
      try {
        client = new MongoClient(
          await makeDirectConnectionString(connectionOptions.connectionString)
        );
        const info = await client.db('admin').command({ buildInfo: 1 });
        DEFAULT_CONNECTIONS_SERVER_INFO.push({
          version: info.version,
          enterprise: isEnterprise(info),
        });
      } finally {
        await client?.close();
      }
    }
  } catch (err) {
    // The runner has been seen hanging for an hour after this failure instead
    // of exiting. Give the normal cleanup a chance, then report whatever is
    // keeping the process alive and bail.
    setTimeout(() => {
      debug('Still running 30s after failing to get server info:');
      logRunning(console);
      process.exit(1);
    }, 30_000).unref();
    throw err;
  }
}
