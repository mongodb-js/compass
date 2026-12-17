import { inspect, promisify } from 'node:util';
import { promises as fs, closeSync, rmdirSync } from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import type { ExecFileOptions, ExecFileException } from 'node:child_process';
import zlib from 'node:zlib';
import path from 'node:path';
import type Mocha from 'mocha';
import { ObjectId, EJSON } from 'bson';
import { remote } from 'webdriverio';
import { rebuild } from '@electron/rebuild';
import type { RebuildOptions } from '@electron/rebuild';
import { packageCompass } from '@mongodb-js/hadron-build';
import { redactConnectionString } from 'mongodb-connection-string-url';
import { getConnectionTitle } from '@mongodb-js/connection-info';
import Debug from 'debug';
import semver from 'semver';
import treeKill from 'tree-kill';
import * as Commands from './commands/index.ts';
import type { CompassBrowser } from './compass-browser.ts';
import type { LogEntry } from './telemetry.ts';
import { CHROME_STARTUP_FLAGS, CI_FLAGS } from './chrome-startup-flags.ts';
import {
  DEFAULT_CONNECTIONS_SERVER_INFO,
  isTestingWeb,
  isTestingDesktop,
  context,
  assertTestingWeb,
  isTestingWebAtlasCloud,
  getCloudUrlsFromContext,
  getAtlasCloudEnvironmentFromContext,
  COMPASS_WEB_ENTRYPOINT_HOST,
} from './test-runner-context.ts';
import {
  MONOREPO_ELECTRON_CHROMIUM_VERSION,
  LOG_PATH,
  LOG_COVERAGE_PATH,
  COMPASS_DESKTOP_PATH,
  LOG_OUTPUT_PATH,
  LOG_SCREENSHOTS_PATH,
  ELECTRON_PATH,
  MONOREPO_ELECTRON_VERSION,
  E2E_WORKSPACE_PATH,
  DOWNLOADS_PATH,
  MONOREPO_ROOT_PATH,
} from './test-runner-paths.ts';
import { globalFixturesAbortController } from './test-runner-global-fixtures.ts';
import { dialogOpenLocator } from './dialog-open-locator-strategy.ts';
import { getExtension } from './redirect-extension.ts';

export * as Selectors from './selectors.ts';
export * as Commands from './commands/index.ts';

export {
  getDefaultConnectionStrings,
  getDefaultConnectionNames,
} from './test-runner-context.ts';

const killAsync = async (pid: number, signal?: string) => {
  return new Promise<void>((resolve, reject) => {
    treeKill(pid, signal ?? 'SIGTERM', (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
};

const debug = Debug('compass-e2e-tests');

const { gunzip } = zlib;
const { Z_SYNC_FLUSH } = zlib.constants;

/**
 * should we test compass-web (true) or compass electron (false)?
 * @deprecated use `isTestingWeb` instead
 */
export const TEST_COMPASS_WEB = isTestingWeb();

// Extending the WebdriverIO's types to allow a verbose option to the chromedriver
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace WebdriverIO {
    interface ChromedriverOptions {
      verbose?: boolean;
    }
  }
}

/**
 * A helper so we can easily find all the tests we're skipping in compass-web.
 * Reason is there so you can fill it in and have it show up in search results
 * in a scannable manner. It is not being output at present because the tests will
 * be logged as pending anyway.
 */
export function skipForWeb(
  test: Mocha.Runnable | Mocha.Context,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  reason: string
) {
  if (TEST_COMPASS_WEB) {
    test.skip();
  }
}

/**
 * Compass Web hides import/export in browsers that lack the File System Access
 * API and OPFS. Detect the APIs instead of the browser name so that the tests
 * start running once a browser ships them, but fail instead of skipping in
 * Electron and Chrome.
 */
export async function skipIfImportExportUnsupported(
  test: Mocha.Runnable | Mocha.Context,
  browser: CompassBrowser
) {
  const supported = await browser.execute(function () {
    return (
      'showSaveFilePicker' in globalThis &&
      typeof navigator.storage?.getDirectory === 'function'
    );
  });
  if (supported) {
    return;
  }
  // Electron and Chrome ship these APIs, so losing them there is a regression
  // (e.g. after an Electron upgrade) that a skip would hide.
  const { browserName = '' } = browser.capabilities as { browserName?: string };
  if (!isTestingWeb() || /chrom/i.test(browserName)) {
    throw new Error(
      `Import/export browser APIs are missing in ${
        isTestingWeb() ? browserName : 'Electron'
      }, where they are expected to be supported`
    );
  }
  test.skip();
}

export const serverSatisfies = (
  semverCondition: string,
  enterpriseExact?: boolean
) => {
  const serverInfo = DEFAULT_CONNECTIONS_SERVER_INFO[0];
  if (!serverInfo) {
    throw new Error(
      `Cannot check serverSatisfies('${semverCondition}'): MongoDB server info is not available`
    );
  }
  const { version, enterprise } = serverInfo;
  return (
    semver.satisfies(version, semverCondition, {
      includePrerelease: true,
    }) &&
    (typeof enterpriseExact === 'boolean'
      ? (enterpriseExact && enterprise) || (!enterpriseExact && !enterprise)
      : true)
  );
};

// For the user data dirs and logs
let runCounter = 0;

interface Coverage {
  main?: string;
  renderer?: string;
}

interface RenderLogEntry {
  timestamp: string;
  type: string;
  text: string;
  args: unknown;
}
interface CompassOptions {
  mode: 'electron' | 'web';
  writeCoverage?: boolean;
  needsCloseWelcomeModal?: boolean;
}

export class Compass {
  name: string;
  browser: CompassBrowser;
  mode: 'electron' | 'web';
  writeCoverage: boolean;
  needsCloseWelcomeModal: boolean;
  renderLogs: RenderLogEntry[];
  logs: { raw: Buffer; structured: LogEntry[] };
  logPath?: string;
  userDataPath?: string;
  appName?: string;
  mainProcessPid?: number;

  constructor(
    name: string,
    browser: CompassBrowser,
    {
      mode,
      writeCoverage = false,
      needsCloseWelcomeModal = false,
    }: CompassOptions
  ) {
    this.name = name;
    this.browser = browser;
    this.mode = mode;
    this.writeCoverage = writeCoverage;
    this.needsCloseWelcomeModal = needsCloseWelcomeModal;
    this.logs = { raw: Buffer.from(''), structured: [] };
    this.renderLogs = [];
  }

  async prepare() {
    // The waitUntil helper will continue running even if we started tests
    // teardown on abort. To work around that, we will override the default
    // method, will short circuit the wait if we aborted, and then throw the
    // error instead of returning the result
    this.browser.overwriteCommand(
      'waitUntil',
      async function (origWaitUntil, condition, options) {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        const result = await origWaitUntil(function () {
          if (globalFixturesAbortController.signal.aborted) {
            return true;
          }
          return condition();
        }, options);
        if (globalFixturesAbortController.signal.aborted) {
          throw new Error('Test run was aborted');
        }
        return result;
      }
    );

    // Adding a custom locator strategy to help locate open dialogs from a selector synchronously
    this.browser.addLocatorStrategy('dialogOpen', dialogOpenLocator);

    this.addDebugger();

    await this.addRendererLogRecorder();

    if (this.mode === 'electron') {
      await this.getElectronAppPaths();
    }
  }

  async addRendererLogRecorder(): Promise<void> {
    debug('Setting up renderer log listeners ...');

    if (this.browser.isBidi) {
      this.browser.on('log.entryAdded', (entry) => {
        if (entry.type !== 'console') {
          return;
        }
        const timestamp = new Date().toISOString();
        const { type, text, args } = entry as {
          type: string;
          text: string | null;
          args: any[];
        }; // webdriver doesn't export the type we need here
        this.renderLogs.push({ timestamp, type, text: text ?? '', args });
      });
    } else {
      const puppeteerBrowser = await this.browser.getPuppeteer();
      const pages = await puppeteerBrowser.pages();
      const page = pages[0];

      page.on('console', (message) => {
        const run = async () => {
          // human and machine readable, always UTC
          const timestamp = new Date().toISOString();

          // startGroup, endGroup, log, table, warning, etc.
          const type = message.type();

          const text = message.text();

          // first arg is usually == text, but not always
          const args = [];
          for (const arg of message.args()) {
            let value;
            try {
              value = await arg.jsonValue();
            } catch {
              // there are still some edge cases we can't easily convert into text
              console.error('could not convert', arg);
              value = '¯\\_(ツ)_/¯';
            }
            args.push(value);
          }

          // uncomment to see browser logs
          //console.log({ timestamp, type, text, args });

          this.renderLogs.push({ timestamp, type, text, args });
        };
        void run();
      });
    }
  }

  async getElectronAppPaths(): Promise<void> {
    // get the app logPath out of electron early in case the app crashes before we
    // close it and load the logs
    [this.logPath, this.userDataPath, this.appName, this.mainProcessPid] =
      await this.browser.execute(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { ipcRenderer } = require('electron');
        return Promise.all([
          ipcRenderer.invoke('compass:logPath') as Promise<string>,
          ipcRenderer.invoke('compass:userDataPath') as Promise<string>,
          ipcRenderer.invoke('compass:appName') as Promise<string>,
          ipcRenderer.invoke('compass:mainProcessPid') as Promise<number>,
        ] as const);
      });
  }

  /**
   * Resolves current application logs, updates internal state, and returns the
   * logs. In desktop, can be called even after the session was closed. In web,
   * relies on browser session still existing and will fail if it doesn't.
   */
  async fetchApplicationLogs(): Promise<{ raw: Buffer; structured: any[] }> {
    try {
      if (this.mode === 'web') {
        const log: LogEntry[] = await this.browser.execute(function () {
          const kSandboxLoggingAndTelemetryAccess = Symbol.for(
            '@compass-web-sandbox-logging-and-telemetry-access'
          );
          return kSandboxLoggingAndTelemetryAccess in globalThis
            ? (globalThis as any)[kSandboxLoggingAndTelemetryAccess].logging
            : [];
        });
        this.logs = {
          raw: Buffer.from(
            log
              .map((line) => {
                return JSON.stringify(line);
              })
              .join('\n')
          ),
          structured: log,
        };
      } else {
        if (!this.logPath) {
          throw new Error('No log path provided');
        }

        const names = await fs.readdir(this.logPath);
        const logNames = names.filter((name) => name.endsWith('_log.gz'));

        if (!logNames.length) {
          throw new Error('No log output indicator found!');
        }

        // find the latest log file
        let latest = 0;
        let lastName = logNames[0];
        for (const name of logNames.slice(1)) {
          const id = name.slice(0, name.indexOf('_'));
          const time = new ObjectId(id).getTimestamp().valueOf();
          if (time > latest) {
            latest = time;
            lastName = name;
          }
        }

        const filename = path.join(this.logPath, lastName);
        debug('reading Compass application logs from', filename);
        const contents = await promisify(gunzip)(await fs.readFile(filename), {
          finishFlush: Z_SYNC_FLUSH,
        });
        this.logs = {
          raw: contents,
          structured: contents
            .toString()
            .split('\n')
            .filter((line) => line.trim())
            .map((line) => {
              try {
                return EJSON.parse(line);
              } catch {
                return { unparsabableLine: line };
              }
            }),
        };
      }
    } catch (err) {
      // This is expected whenever the application is already gone, and the
      // WebDriver error would dump the whole browser object graph if inspected
      const message = err instanceof Error ? err.message : String(err);
      debug('Failed to update application logs: %s', message);
    }
    return this.logs;
  }

  addDebugger(): void {
    const browser = this.browser;
    const debugClient = debug.extend('webdriver:client');
    const browserProto = Object.getPrototypeOf(browser);

    // We can pull the own property names straight from browser, but brings up a
    // lot of things we're not interested. So this is just a list of the public
    // interface methods.
    const props = Object.getOwnPropertyNames(browserProto).concat(
      '$$',
      '$',
      'addCommand',
      'call',
      'custom$$',
      'custom$',
      'debug',
      'deleteCookies',
      'execute',
      'executeAsync',
      'getCookies',
      'getPuppeteer',
      'getWindowSize',
      'keys',
      'mock',
      'mockClearAll',
      'mockRestoreAll',
      'newWindow',
      'overwriteCommand',
      'pause',
      'react$$',
      'react$',
      'reloadSession',
      'savePDF',
      'saveRecordingScreen',
      'saveScreenshot',
      'setCookies',
      'setTimeout',
      'setWindowSize',
      'switchWindow',
      'throttle',
      'touchAction',
      'uploadFile',
      'url',
      'waitUntil'
    );

    for (const prop of props) {
      // disable emit logging for now because it is very noisy
      if (prop.includes('.') || prop === 'emit') {
        continue;
      }

      const protoDescriptor = Object.getOwnPropertyDescriptor(
        browserProto,
        prop
      );
      const browserDescriptor = Object.getOwnPropertyDescriptor(browser, prop);
      const descriptor = protoDescriptor || browserDescriptor;
      if (!descriptor || typeof descriptor.value !== 'function') {
        continue;
      }

      const origFn = descriptor.value;
      descriptor.value = function (...args: any[]) {
        debugClient(
          `${prop}(${args
            .map((arg) => redact(inspect(arg, { breakLength: Infinity })))
            .join(', ')})`
        );

        const stack = new Error(prop).stack ?? '';

        let result;
        try {
          // eslint-disable-next-line prefer-const
          result = origFn.call(this, ...args);
        } catch (error) {
          // In this case the method threw synchronously
          augmentError(error as Error, stack);
          throw error;
        }

        // Many of the webdriverio browser methods are chainable, so rather just
        // return their objects as is. They are also promises, but resolving
        // them will mess with the chainability.
        if (protoDescriptor && result && result.then) {
          // If the result looks like a promise, resolve it and look for errors
          return result.catch((error: Error) => {
            augmentError(error, stack);
            throw error;
          });
        }

        // return the synchronous result for our browser commands or possibly
        // chainable thing as is for builtin browser commands
        return result;
      };

      Object.defineProperty(
        protoDescriptor ? browserProto : browser,
        prop,
        descriptor
      );
    }
  }

  async captureCoverage() {
    if (this.mode === 'web') {
      debug('Coverage not supported by compass-web');
      return;
    }

    // coverage
    debug('Writing coverage');
    const coverage: Coverage = await this.browser.execute(async () => {
      const mainCoverage =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        await require('electron').ipcRenderer.invoke('coverage');
      return {
        main: JSON.stringify(mainCoverage, null, 4),
        renderer: JSON.stringify((window as any).__coverage__, null, 4),
      };
    });
    if (coverage.main) {
      await fs.writeFile(
        path.join(LOG_COVERAGE_PATH, `main.${this.name}.log`),
        coverage.main
      );
    }
    if (coverage.renderer) {
      await fs.writeFile(
        path.join(LOG_COVERAGE_PATH, `renderer.${this.name}.log`),
        coverage.renderer
      );
    }
  }

  async stop() {
    debug(`Stopping Compass application [${this.name}]`);
    try {
      const renderLogPath = path.join(LOG_PATH, `render.${this.name}.json`);
      debug(`Writing application render process log to ${renderLogPath}`);
      await fs.writeFile(
        renderLogPath,
        JSON.stringify(this.renderLogs, null, 2)
      );
      await this.fetchApplicationLogs();
      const compassLogPath = path.join(
        LOG_PATH,
        `compass-log.${this.name}.log`
      );
      debug(`Writing Compass application log to ${compassLogPath}`);
      await fs.writeFile(compassLogPath, this.logs.raw);
      if (this.writeCoverage) {
        await this.captureCoverage();
      }
    } catch (err) {
      debug('Failed to capture run info while stopping Compass:', err);
    } finally {
      await this.browser.deleteSession({ shutdownDriver: true });
    }
  }
}

interface StartCompassOptions {
  firstRun?: boolean;
  extraSpawnArgs?: string[];
  wrapBinary?: (binary: string) => Promise<string> | string;
  dangerouslySkipSharedConfigWaitFor?: boolean;
  onBeforeNavigate?: (browser: CompassBrowser) => Promise<void> | void;
  // Skips the shared config setup, which sets preferences. Used for tests that
  // intentionally leave the app in a state where preferences never load.
  skipSharedConfigOnStart?: boolean;
}

let defaultUserDataDir: string | undefined;

export function removeUserDataDir(): void {
  if (!defaultUserDataDir) {
    return;
  }
  debug('Removing user data');
  try {
    // this is sync so we can use it in cleanup() in index.ts
    rmdirSync(defaultUserDataDir, { recursive: true });
  } catch (e) {
    debug(
      `Failed to remove temporary user data directory at ${defaultUserDataDir}:`
    );
    debug(e);
  }
}

async function getCompassExecutionParameters(): Promise<{
  testPackagedApp: boolean;
  binary: string;
}> {
  const testPackagedApp = isTestingDesktop(context) && context.testPackagedApp;
  const binary = testPackagedApp
    ? getCompassBinPath(await getCompassBuildMetadata())
    : ELECTRON_PATH;
  return { testPackagedApp, binary };
}

function execFileIgnoreError(
  path: string,
  args: readonly string[],
  opts: ExecFileOptions
): Promise<{
  error: ExecFileException | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve) => {
    execFile(
      path,
      args,
      { ...opts, encoding: 'utf8' },
      function (error, stdout, stderr) {
        resolve({
          error,
          stdout,
          stderr,
        });
      }
    );
  });
}

async function getChromiumVersionFromBinary(path: string) {
  const { stdout } = await execFileIgnoreError(path, ['--versions'], {});
  try {
    return JSON.parse(stdout).chrome;
  } catch {
    return MONOREPO_ELECTRON_CHROMIUM_VERSION;
  }
}

export async function runCompassOnce(args: string[], timeout = 30_000) {
  const { binary } = await getCompassExecutionParameters();
  debug('spawning compass...', {
    binary,
    COMPASS_DESKTOP_PATH,
    defaultUserDataDir,
    args,
    timeout,
  });
  // For whatever reason, running the compass CLI frequently completes what it
  // was set to do and then exits the process with error code 1 and no other
  // output. So while figuring out what's going on, don't ever throw but do log
  // the error. Assertions that follow runCompassOnce() can then check if it did
  // what it was supposed to do and fail if it didn't.
  const { error, stdout, stderr } = await execFileIgnoreError(
    binary,
    [
      COMPASS_DESKTOP_PATH,
      // When running binary without webdriver, we need to pass the same flags
      // as we pass when running with webdriverio to have similar behaviour.
      ...CHROME_STARTUP_FLAGS,
      `--user-data-dir=${String(defaultUserDataDir)}`,
      ...args,
    ],
    {
      timeout,
      env: {
        ...process.env,
        // prevent xdg-settings: unknown desktop environment error logs
        DE: 'generic',
      },
    }
  );
  debug('Ran compass with args', { args, error, stdout, stderr });
  return { stdout, stderr };
}

async function processCommonOpts({
  // true unless otherwise specified
  firstRun = true,
}: StartCompassOptions = {}) {
  const nowFormatted = formattedDate();
  let needsCloseWelcomeModal: boolean;

  // If this is not the first run, but we want it to be, delete the user data
  // dir so it will be recreated below.
  if (defaultUserDataDir && firstRun) {
    removeUserDataDir();
    // windows seems to be weird about us deleting and recreating this dir, so
    // just make a new one for next time
    defaultUserDataDir = undefined;
    needsCloseWelcomeModal = true;
  } else {
    // Need to close the welcome modal if firstRun is undefined or true, because
    // in those cases we do not pass --showed-network-opt-in=true, but only
    // if Compass hasn't been run before (i.e. defaultUserDataDir is defined)
    needsCloseWelcomeModal = !defaultUserDataDir && firstRun;
  }

  // Calculate the userDataDir once so it will be the same between runs. That
  // way we can test first run vs second run experience.
  if (!defaultUserDataDir) {
    defaultUserDataDir = path.join(
      os.tmpdir(),
      `user-data-dir-${Date.now().toString(32)}-${runCounter}`
    );
  }
  const chromedriverLogPath = path.join(
    LOG_PATH,
    `chromedriver.${nowFormatted}.log`
  );
  const webdriverLogPath = path.join(LOG_PATH, 'webdriver');

  // Ensure that the user data dir exists
  await fs.mkdir(defaultUserDataDir, { recursive: true });

  // Chromedriver will fail if log path doesn't exist, webdriver doesn't care,
  // for consistency let's mkdir for both of them just in case
  await fs.mkdir(path.dirname(chromedriverLogPath), { recursive: true });
  await fs.mkdir(webdriverLogPath, { recursive: true });
  await fs.mkdir(LOG_OUTPUT_PATH, { recursive: true });
  await fs.mkdir(LOG_SCREENSHOTS_PATH, { recursive: true });
  await fs.mkdir(LOG_COVERAGE_PATH, { recursive: true });

  // https://webdriver.io/docs/options/#webdriver-options
  const webdriverOptions = {
    logLevel: 'trace' as const,
    outputDir: webdriverLogPath,
  };

  // https://webdriver.io/docs/options/#webdriverio
  const wdioOptions = {
    waitforTimeout: context.webdriverWaitforTimeout,
    waitforInterval: context.webdriverWaitforInterval,
    // webdriverio 10 throws when a selector matches more than one element. We
    // rely on getting the first match.
    strictSelectors: false,
  };

  process.env.DEBUG = `${process.env.DEBUG ?? ''},mongodb-compass:main:logging`;
  process.env.MONGODB_COMPASS_TEST_LOG_DIR = path.join(LOG_PATH, 'app');
  process.env.CHROME_LOG_FILE = chromedriverLogPath;

  // https://peter.sh/experiments/chromium-command-line-switches/
  // https://www.electronjs.org/docs/latest/api/command-line-switches
  const chromeArgs: string[] = [
    ...CHROME_STARTUP_FLAGS,
    `--user-data-dir=${defaultUserDataDir}`,
  ];

  return {
    needsCloseWelcomeModal,
    webdriverOptions,
    wdioOptions,
    chromeArgs,
  };
}

/**
 * De-dupe repeated `--flag=value` arguments in place, keeping the last
 * occurrence (later pushes win over earlier defaults). Only `--flag=value` form
 * arguments are considered; bare flags and positional arguments are left as-is.
 */
function dedupeLastWinsFlags(args: string[]): void {
  const lastIndexByName = new Map<string, number>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--') || !arg.includes('=')) {
      continue;
    }
    const name = arg.slice(0, arg.indexOf('='));
    lastIndexByName.set(name, i);
  }

  const deduped = args.filter((arg, i) => {
    if (!arg.startsWith('--') || !arg.includes('=')) {
      return true;
    }
    const name = arg.slice(0, arg.indexOf('='));
    return lastIndexByName.get(name) === i;
  });

  args.splice(0, args.length, ...deduped);
}

async function startCompassElectron(
  name: string,
  opts: StartCompassOptions = {}
): Promise<Compass> {
  runCounter++;
  const { testPackagedApp, binary } = await getCompassExecutionParameters();

  const { needsCloseWelcomeModal, webdriverOptions, wdioOptions, chromeArgs } =
    await processCommonOpts(opts);

  if (!testPackagedApp) {
    // https://www.electronjs.org/docs/latest/tutorial/automated-testing#with-webdriverio
    chromeArgs.push(`--app=${COMPASS_DESKTOP_PATH}`);
  }

  if (opts.firstRun === false) {
    chromeArgs.push('--showed-network-opt-in=true');
  }

  // Logging output from Electron, even before the app loads any JavaScript
  const electronLogFile = path.join(LOG_PATH, `electron-${runCounter}.log`);
  chromeArgs.push(
    // See https://www.electronjs.org/docs/latest/api/command-line-switches#--enable-loggingfile
    '--enable-logging=file',
    // See https://www.electronjs.org/docs/latest/api/command-line-switches#--log-filepath
    `--log-file=${electronLogFile}`,
    // See https://chromium.googlesource.com/chromium/src/+/master/docs/chrome_os_logging.md
    '--log-level=0'
  );

  if (opts.extraSpawnArgs) {
    chromeArgs.push(...opts.extraSpawnArgs);
  }

  dedupeLastWinsFlags(chromeArgs);

  // Electron on Windows interprets its arguments in a weird way where
  // the second positional argument inserted by webdriverio (about:blank)
  // throws it off and won't let it start because it then interprets the first
  // positional argument as an app path.
  if (
    process.platform === 'win32' &&
    chromeArgs.some((arg) => !arg.startsWith('--'))
  ) {
    chromeArgs.push('--');
  }

  const maybeWrappedBinary = (await opts.wrapBinary?.(binary)) ?? binary;

  process.env.APP_ENV = 'webdriverio';
  process.env.DISABLE_DEVSERVER_OVERLAY = 'true';
  // For webdriverio env we are changing appName so that keychain records do not
  // overlap with anything else. But leave it alone when testing auto-update.
  if (!process.env.HADRON_AUTO_UPDATE_ENDPOINT_OVERRIDE) {
    process.env.HADRON_PRODUCT_NAME_OVERRIDE = 'MongoDB Compass WebdriverIO';
  }
  // Driving the Atlas login page (form + consent + redirects against a real
  // Atlas environment) can take longer than the oidc-plugin's default "open
  // browser" timeout. Setting this to 0 disable the timeout.
  process.env.COMPASS_OIDC_OPEN_BROWSER_TIMEOUT_OVERRIDE = String(0);

  const options = {
    automationProtocol: 'webdriver' as const,
    capabilities: {
      browserName: 'chromium',
      browserVersion: testPackagedApp
        ? await getChromiumVersionFromBinary(binary)
        : MONOREPO_ELECTRON_CHROMIUM_VERSION,
      // https://chromedriver.chromium.org/capabilities#h.p_ID_106
      'goog:chromeOptions': {
        binary: maybeWrappedBinary,
        args: chromeArgs,
      },
      // from https://github.com/webdriverio-community/wdio-electron-service/blob/32457f60382cb4970c37c7f0a19f2907aaa32443/packages/wdio-electron-service/src/launcher.ts#L102
      'wdio:enforceWebDriverClassic': true,
      'wdio:chromedriverOptions': {
        // enable logging so we don't have to debug things blindly
        // This goes in .log/webdriver/wdio-chromedriver-*.log. It is the
        // chromedriver log and since this is verbose it also contains the
        // stdout of the electron main process.
        verbose: true,
      },
    },
    ...webdriverOptions,
    ...wdioOptions,
  };

  debug('Starting compass via webdriverio with the following configuration:');
  debug(JSON.stringify(options, null, 2));

  let browser: CompassBrowser;

  try {
    try {
      browser = (await remote(options)) as CompassBrowser;
    } catch (error) {
      // Squirrel's exe is a stub that starts the real app and exits;
      // retrying attaches to that "real" app.
      if (
        error instanceof Error &&
        error.message.includes('Chrome instance exited')
      ) {
        debug('Chrome instance exited while creating the session, retrying');
        browser = (await remote(options)) as CompassBrowser;
      } else {
        throw error;
      }
    }
    // https://webdriver.io/docs/best-practices/file-download/#configuring-chromium-browser-downloads
    const page = await browser.getPuppeteer();
    const cdpSession = await page.target().createCDPSession();
    await cdpSession.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: DOWNLOADS_PATH,
    });
  } catch (err) {
    debug('Failed to start remote webdriver session', {
      error: (err as Error).stack,
    });
    // Sometimes when webdriver fails to start the remote session, we end up
    // with a running app that hangs the test runner in CI causing the run to
    // fail with idle timeout. We will try to clean up a potentially hanging app
    // before rethrowing an error
    const { default: psList } = await import('ps-list');
    const processList = await psList();

    const filteredProcesses = processList.filter((p) => {
      return (
        p.ppid === process.pid &&
        (p.cmd?.startsWith(binary) ||
          /(MongoDB Compass|Electron|electron|chromedriver)/.test(p.name))
      );
    });

    debug(
      filteredProcesses.length === 0
        ? `Found no application running that need to be closed (following processes were spawned by this: ${processList
            .filter((p) => {
              return p.ppid === process.pid;
            })
            .map((p) => {
              return p.name;
            })
            .join(', ')})`
        : `Found following applications running: ${filteredProcesses
            .map((p) => {
              return p.name;
            })
            .join(', ')}`
    );

    for (const p of filteredProcesses) {
      await killAsync(p.pid);
    }
    throw err;
  }
  attachCommands(browser);

  const compass = new Compass(name, browser, {
    mode: 'electron',
    writeCoverage: !testPackagedApp,
    needsCloseWelcomeModal,
  });

  await compass.prepare();

  return compass;
}

export type StoredAtlasCloudCookies = {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expirationDate: number;
}[];

export async function createExternalBrowser(firstRun: boolean = true) {
  const { webdriverOptions, wdioOptions } = await processCommonOpts({
    firstRun,
  });

  const browserName = (context.browserName as 'chrome' | 'firefox') ?? 'chrome';
  const redirectExtension = isTestingWebAtlasCloud(context)
    ? await (async () => {
        return getExtension(
          COMPASS_WEB_ENTRYPOINT_HOST,
          `${context.sandboxUrl}/compass-web.mjs`
        );
      })()
    : null;

  const browserCapabilities: WebdriverIO.Capabilities = {
    'goog:chromeOptions': {
      prefs: {
        'download.default_directory': DOWNLOADS_PATH,
      },
      // Reuse the shared CI flags rather than redefining them here. These are
      // needed for real Chrome to start in CI: on Ubuntu 23.10+ (incl. 24.04)
      // --no-sandbox is required because AppArmor disables the unprivileged
      // user namespaces Chrome's sandbox relies on. The Electron path gets
      // these via CHROME_STARTUP_FLAGS (which includes CI_FLAGS) through
      // processCommonOpts.
      args: [
        ...CI_FLAGS,
        ...(isTestingWebAtlasCloud(context)
          ? [
              // We're going to be hitting localhost from remote domain, LNA needs
              // to be disabled
              '--disable-features=LocalNetworkAccessChecks',
              // Allow to load extensions from cli and don't check when remote
              // websites are accessing localhost
              '--disable-features=DisableLoadExtensionCommandLineSwitch',
              `--load-extension=${redirectExtension!.extensionPath}`,
            ]
          : []),
      ],
    },
    'moz:firefoxOptions': {
      prefs: {
        'browser.download.dir': DOWNLOADS_PATH,
        'browser.download.folderList': 2,
        'browser.download.manager.showWhenStarting': false,
        'browser.helperApps.neverAsk.saveToDisk': '*/*',
        // Hide the download (progress) panel
        'browser.download.alwaysOpenPanel': false,

        ...(isTestingWebAtlasCloud(context) && {
          // Need to disable LNA (see above)
          'network.lna.skip-domains': '*.mongodb.com',
        }),
      },
    },
  };

  const options: WebdriverIO.RemoteConfig = {
    capabilities: {
      browserName,
      ...(context.browserVersion && {
        browserVersion: context.browserVersion,
      }),
      ...browserCapabilities,
    },
    ...webdriverOptions,
    ...wdioOptions,
  };

  debug('Starting browser via webdriverio with the following configuration:');
  debug(JSON.stringify(options, null, 2));

  const browser = (await remote(options)) as CompassBrowser;
  if (isTestingWebAtlasCloud(context)) {
    // In firefox extension needs to be loaded via special Gecko command and
    // should be provided as a base64 string with compressed extension
    if (browserName === 'firefox') {
      await browser.installAddOn(redirectExtension!.extension, true);
    }
  }

  attachCommands(browser);

  return browser;
}

function attachCommands(browser: CompassBrowser) {
  const commands = Commands as Record<
    string,
    (browser: CompassBrowser, ...args: unknown[]) => unknown
  >;
  for (const [name, command] of Object.entries(commands)) {
    browser.addCommand(name, (...args: unknown[]) => command(browser, ...args));
  }
}

export async function startBrowser(
  name: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  opts: StartCompassOptions = {}
) {
  assertTestingWeb(context);

  runCounter++;

  const browser = await createExternalBrowser();

  const compass = new Compass(name, browser, {
    mode: 'web',
    writeCoverage: false,
    needsCloseWelcomeModal: false,
  });

  await compass.prepare();

  return compass;
}

function formattedDate(): string {
  // Mimicking webdriver path with this for consistency
  return new Date().toISOString().replace(/:/g, '-').replace(/Z$/, '');
}

export async function rebuildNativeModules(
  compassPath = COMPASS_DESKTOP_PATH
): Promise<void> {
  const compassPackageJsonPath = path.join(compassPath, 'package.json');
  const {
    config: {
      hadron: { rebuild: rebuildConfig },
    },
  } = JSON.parse(await fs.readFile(compassPackageJsonPath, 'utf8'));

  const rebuildOptions: RebuildOptions = {
    ...rebuildConfig,
    electronVersion: MONOREPO_ELECTRON_VERSION,
    buildPath: compassPath,
    // monorepo root, so that the root packages are also inspected
    projectRootPath: MONOREPO_ROOT_PATH,
  };
  await rebuild(rebuildOptions);
}

export async function compileCompassAssets(
  compassPath = COMPASS_DESKTOP_PATH
): Promise<void> {
  await promisify(execFile)('npm', ['run', 'compile'], { cwd: compassPath });
}

async function getCompassBuildMetadata(): Promise<BinPathOptions> {
  try {
    let metadata;
    if (process.env.COMPASS_APP_PATH && process.env.COMPASS_APP_NAME) {
      metadata = {
        appPath: process.env.COMPASS_APP_PATH,
        packagerOptions: { name: process.env.COMPASS_APP_NAME },
      };
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      metadata = require('mongodb-compass/dist/target.json');
    }
    // Double-checking that Compass app path exists, not only the metadata
    await fs.stat(metadata.appPath as string);
    debug('Existing Compass found', metadata);
    return metadata;
  } catch (e: unknown) {
    debug('Existing Compass build not found', e);
    throw new Error(
      `Compass package metadata doesn't exist. Make sure you built Compass before running e2e tests: ${
        (e as Error).message
      }`
    );
  }
}

export async function buildCompass(
  compassPath = COMPASS_DESKTOP_PATH
): Promise<void> {
  try {
    await getCompassBuildMetadata();
    return;
  } catch {
    /* ignore */
  }

  if (process.env.COMPASS_APP_PATH && process.env.COMPASS_APP_NAME) {
    throw new Error('We did not expect to have to build Compass');
  }

  debug("No Compass build found, let's build it");
  await packageCompass({
    dir: compassPath,
    skip_installer: true,
  });
}

type BinPathOptions = {
  appPath: string;
  packagerOptions: {
    name: string;
  };
};

export function getCompassBinPath({
  appPath,
  packagerOptions,
}: BinPathOptions): string {
  const { name } = packagerOptions;

  switch (process.platform) {
    case 'win32':
      return path.join(appPath, `${name}.exe`);
    case 'linux':
      return path.join(appPath, name);
    case 'darwin':
      return path.join(appPath, 'Contents', 'MacOS', name);
    default:
      throw new Error(
        `Unsupported platform: don't know where the app binary is for ${process.platform}`
      );
  }
}

function augmentError(error: Error, stack: string) {
  const lines = stack.split('\n');
  const strippedLines = lines.filter((line, index) => {
    // try to only contain lines that originated in this workspace
    if (index === 0) {
      return true;
    }
    if (line.startsWith('    at augmentError')) {
      return false;
    }
    if (line.startsWith('    at Object.descriptor.value [as')) {
      return false;
    }
    if (line.includes('node_modules')) {
      return false;
    }
    if (line.includes('helpers/')) {
      return true;
    }
    if (line.includes('tests/')) {
      return true;
    }
    return false;
  });

  if (strippedLines.length === 1) {
    return;
  }

  error.stack = `${error.stack ?? ''}\nvia ${strippedLines.join('\n')}`;
}

async function setSharedConfigOnStart(
  browser: CompassBrowser,
  dangerouslySkipSharedConfigWaitFor = false
) {
  // Guide cues might affect too many tests in a way where the auto showing of
  // the cue prevents clicks from working on elements. Dealing with this
  // case-by-case is way too much work, so we disable the cues completely for
  // the e2e tests
  await browser.setFeature('enableGuideCues', false);

  // Making sure end-of-life connection modal is not shown, simplify any test
  // connecting to such a server
  await browser.setFeature('showEndOfLifeConnectionModal', false);

  // Nice-to-have for desktop tests: if devtools are enabled, you don't need to
  // spend time enabling them manually in settings
  await browser.setFeature('enableDevTools', true, () => {
    // Do not validate that the value was set: some tests might pre-configure
    // Compass in a way where changing this config is not allowed
    return true;
  });

  // TODO(COMPASS-9977) Turn off virtual scrolling in e2e tests until we can fix
  // browser.scrollToVirtualItem() to work with it
  await browser.setEnv(
    'COMPASS_DISABLE_VIRTUAL_TABLE_RENDERING',
    'true',
    dangerouslySkipSharedConfigWaitFor
  );
}

export async function init(
  name?: string,
  opts: StartCompassOptions = {}
): Promise<Compass> {
  name = pathName(name ?? formattedDate());

  // Unfortunately mocha's type is that this.test inside a test or hook is
  // optional even though it always exists. So we have a lot of
  // this.test?.fullTitle() and therefore we hopefully won't end up with a lot
  // of dates in filenames in reality.
  const compass = isTestingWeb()
    ? await startBrowser(name, opts)
    : await startCompassElectron(name, opts);

  const { browser } = compass;

  if (isTestingWebAtlasCloud(context)) {
    await browser.signInToAtlas(
      context.atlasCloudUsername,
      context.atlasCloudPassword,
      getAtlasCloudEnvironmentFromContext(context)
    );

    // Disable temporary marketing modal before proceeding
    await browser.execute(() => {
      globalThis.localStorage.setItem(
        'mdb.dataExplorer.hasShownNewDEModal',
        'true'
      );
    });
  }

  if (isTestingWeb(context)) {
    await opts.onBeforeNavigate?.(browser);

    if (isTestingWebAtlasCloud(context)) {
      const urls = getCloudUrlsFromContext();
      await browser.navigateTo(
        `${urls.cloudUrl}/v2/${context.atlasCloudProjectId}#/explorer`
      );

      // Hide the Intercom widget so its iframes can't intercept clicks.
      await browser.execute(() => {
        const style = globalThis.document.createElement('style');
        style.textContent = `
          [class*="intercom"],
          iframe[name*="intercom"],
          iframe[data-intercom-frame] {
            display: none !important;
            pointer-events: none !important;
          }
        `;
        globalThis.document.head.appendChild(style);
      });
    } else {
      await browser.navigateTo(context.sandboxUrl);
    }
  }

  if (!opts.skipSharedConfigOnStart) {
    await setSharedConfigOnStart(
      browser,
      opts.dangerouslySkipSharedConfigWaitFor
    );
  }

  // Matches Compass desktop defaults
  const defaultWindowWidth = 1432;
  const defaultWindowHeight = 840;

  const { width: newWidth, height: newHeight } = await browser.resizeWindow(
    defaultWindowWidth,
    defaultWindowHeight,
    opts.dangerouslySkipSharedConfigWaitFor
  );

  debug(`resized window to ${newWidth}x${newHeight}`);

  if (compass.needsCloseWelcomeModal) {
    try {
      await browser.closeWelcomeModal();
    } catch (err) {
      await browser.screenshot(
        screenshotPathName(`${name ?? 'init'}-close-welcome-modal`)
      );
      throw err;
    }
  }

  return compass;
}

export async function cleanup(compass?: Compass): Promise<void> {
  if (!compass) {
    debug('no compass to close');
    return;
  }

  let timeoutId;
  const timeoutPromise = new Promise<'timeout'>((resolve) => {
    timeoutId = setTimeout(() => {
      console.error(`It took too long to close compass [${compass.name}]`);
      resolve('timeout');
    }, 30000);
  });

  const closePromise = (async function close(): Promise<'closed'> {
    try {
      await compass.stop();
    } catch (err) {
      debug(`An error occurred while stopping compass: [${compass.name}]`);
      debug(err);
      try {
        // make sure the process can exit
        await compass.browser.deleteSession({ shutdownDriver: true });
      } catch {
        debug('browser already closed');
      }
    }
    clearTimeout(timeoutId);
    return 'closed';
  })();

  debug(`Closing compass [${compass.name}]`);
  const result = await Promise.race([timeoutPromise, closePromise]);
  if (result === 'timeout') {
    debug('Closing compass timed out.');
    if (compass.mainProcessPid) {
      // this only works for the electron use case
      try {
        debug(`Trying to manually kill Compass [${compass.name}]`);
        await killAsync(compass.mainProcessPid);
      } catch {
        /* already logged ... */
      }
    }
  }
}

function pathName(text: string) {
  return text
    .replace(/ /g, '-') // spaces to dashes
    .replace(/[^a-z0-9-_]/gi, ''); // strip everything non-ascii (for now)
}

export function screenshotPathName(text: string) {
  return `screenshot-${pathName(text)}.png`;
}

/**
 * @param {string} filename
 */
export function outputFilename(filename: string): string {
  return path.join(LOG_OUTPUT_PATH, filename);
}

export async function screenshotIfFailed(
  compass: Compass,
  test?: Mocha.Hook | Mocha.Test
): Promise<void> {
  // NOTE: you cannot use this inside a test because the test wouldn't be marked
  // as failed yet. It is made for use inside an afterEach() to go with the
  // pattern where we init() compass in a before() hook and cleanup() in an
  // after() hook.
  if (test) {
    if (test.state === undefined) {
      // if there's no state, then it is probably because the before() hook failed
      await compass.browser.screenshot(
        screenshotPathName(`${test.fullTitle()}-hook`)
      );
    } else if (test.state === 'failed') {
      await compass.browser.screenshot(screenshotPathName(test.fullTitle()));
    }
  }
}

const SENSITIVE_ENV_VARS = [
  'E2E_TESTS_ATLAS_PASSWORD',
  'E2E_TESTS_ATLAS_IAM_ACCESS_KEY_ID',
  'E2E_TESTS_ATLAS_IAM_SECRET_ACCESS_KEY',
];

let webdriverTraceFd: number | undefined;

export function closeWebdriverTrace(): void {
  if (webdriverTraceFd === undefined) {
    return;
  }
  closeSync(webdriverTraceFd);
  webdriverTraceFd = undefined;
}

function redact(value: string): string {
  for (const field of SENSITIVE_ENV_VARS) {
    if (process.env[field] === undefined) {
      continue;
    }

    const quoted = `'${process.env[field]}'`;
    // /regex/s would be ideal, but we'd have to escape the value to not be
    // interpreted as a regex.
    while (value.indexOf(quoted) !== -1) {
      value = value.replace(quoted, "'$" + field + "'");
    }
  }

  // This is first going to try and parse the value as a connection string
  // before falling back to some regular expressions. Sometimes we pass a
  // connection string to a command, more often there's a connection string deep
  // in there somewhere.
  value = redactConnectionString(value, { replacementString: '<redacted>' });

  return value;
}

export function subtestTitle(
  test: Mocha.Runnable | undefined,
  step: string
): string {
  // Sometimes we start and stop compass multiple times in the same test. In
  // that case it is handy to give them unique names. That's what this function
  // is for.
  const title = test?.fullTitle() ?? formattedDate();
  return `${title}_${step}`;
}

export function positionalArgs(positionalArgs: string[]) {
  return function wrapBinary(binary: string): string {
    process.env.BINARY = binary;

    process.env.POSITIONAL_ARGS =
      process.platform === 'win32'
        ? positionalArgs.join('_varsep_')
        : positionalArgs.join(' ');

    const wrapperPath =
      process.platform === 'win32'
        ? path.join(
            E2E_WORKSPACE_PATH,
            'positional-args',
            'positional-args.exe'
          )
        : path.join(E2E_WORKSPACE_PATH, 'scripts', 'positional-args.sh');

    console.log({
      binary: process.env.BINARY,
      args: process.env.POSITIONAL_ARGS,
      wrapperPath,
    });

    return wrapperPath;
  };
}

export function connectionNameFromString(connectionString: string): string {
  return getConnectionTitle({ connectionOptions: { connectionString } });
}
