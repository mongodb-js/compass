import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect } from 'chai';
import type { CompassBrowser } from '../helpers/compass-browser.ts';
import {
  init,
  cleanup,
  screenshotIfFailed,
  skipForWeb,
  TEST_COMPASS_WEB,
  getDefaultConnectionStrings,
} from '../helpers/compass.ts';
import * as Selectors from '../helpers/selectors.ts';
import type { Compass } from '../helpers/compass.ts';

// Provide fake AWS credentials through the shared credentials/config *files*
// (as if written to ~/.aws/credentials) rather than AWS_ACCESS_KEY_ID /
// AWS_SECRET_ACCESS_KEY env vars. The SDK credential chain's fromEnv provider
// would short-circuit on env vars and never touch the file-loading code path
// that regressed in COMPASS-11097 (parseKnownFiles from @smithy/core/config).
// Pointing the chain at these files forces it to resolve credentials via the
// shared-ini-file loader.
//
// These env vars must be set before Compass is spawned (init), because the
// spawned process inherits process.env. They are set in the `before` hook
// rather than at module scope: mocha loads every test file before running the
// global fixture that downloads MongoDB from S3, and that download resolves
// credentials through the default chain (the ~/.aws/credentials written by CI).
// Setting AWS_SHARED_CREDENTIALS_FILE at module scope would redirect that
// lookup to a non-existent fake file and break the download.
const fakeAwsDir = path.join(
  os.tmpdir(),
  `compass-e2e-fake-aws-${process.pid}`
);
const awsEnvKeys = [
  'AWS_SHARED_CREDENTIALS_FILE',
  'AWS_CONFIG_FILE',
  'AWS_PROFILE',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_ENDPOINT_URL',
] as const;

function saveAwsEnv(): Record<string, string | undefined> {
  return Object.fromEntries(awsEnvKeys.map((key) => [key, process.env[key]]));
}

function restoreAwsEnv(saved: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(saved ?? {})) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

// Same home-dir precedence as the SDK's getHomeDir (shared-ini-file-loader),
// where the SSO token cache lives. Unlike the credentials/config file
// locations, it cannot be redirected with an env var.
function awsHomeDir(): string {
  return (
    process.env.HOME ??
    process.env.USERPROFILE ??
    (process.env.HOMEPATH
      ? `${process.env.HOMEDRIVE ?? 'C:\\'}${process.env.HOMEPATH}`
      : os.homedir())
  );
}

describe('AWS IAM credential chain', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let savedAwsEnv: Record<string, string | undefined>;

  before(async function () {
    skipForWeb(this, 'the AWS credential chain is stubbed out in compass-web');

    savedAwsEnv = saveAwsEnv();
    process.env.AWS_SHARED_CREDENTIALS_FILE = path.join(
      fakeAwsDir,
      'credentials'
    );
    process.env.AWS_CONFIG_FILE = path.join(fakeAwsDir, 'config');
    process.env.AWS_PROFILE = 'default';
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.AWS_SESSION_TOKEN;

    await fs.mkdir(fakeAwsDir, { recursive: true });
    await fs.writeFile(
      path.join(fakeAwsDir, 'credentials'),
      '[default]\naws_access_key_id = FAKE_ACCESS_KEY_ID\n' +
        'aws_secret_access_key = FAKE_SECRET_ACCESS_KEY\n'
    );
    await fs.writeFile(
      path.join(fakeAwsDir, 'config'),
      '[default]\nregion = us-east-1\n'
    );

    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
  });

  after(async function () {
    if (TEST_COMPASS_WEB) {
      return;
    }

    restoreAwsEnv(savedAwsEnv);

    await cleanup(compass);
    await fs.rm(fakeAwsDir, { recursive: true, force: true }).catch(() => {});
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
  });

  it('resolves MONGODB-AWS credentials through the credential chain', async function () {
    const connectionString = getDefaultConnectionStrings(0).replace(
      '/test',
      '/?authMechanism=MONGODB-AWS&authSource=$external'
    );

    // With no explicit access key/secret in the connection, the driver must go
    // through the AWS SDK credential chain, which reads the fake credentials
    // file above via parseKnownFiles and then attempts auth against the server.
    // The server is not configured for MONGODB-AWS, so it rejects the mechanism
    // after the client has already resolved credentials.
    await browser.connectWithConnectionString(connectionString, {
      connectionStatus: 'failure',
    });

    // `connectWithConnectionString` does not surface the error message, so read
    // it from the connection error toast.
    const error = await browser.$(Selectors.ConnectionToastErrorText).getText();

    // COMPASS-11097 regression guard: without the fix the credential chain
    // crashes in the renderer bundle (browser variant of @smithy/core/config)
    // before any credential lookup, failing with an "is not a function" error.
    expect(error).to.not.match(/is not a function/);
    expect(error).to.not.include('parseKnownFiles');
    expect(error).to.not.include('node-only');

    // The chain must have resolved the fake credentials (otherwise we'd get
    // "Could not load credentials from any providers") and reached the server,
    // which rejects the MONGODB-AWS mechanism.
    expect(error).to.not.include(
      'Could not load credentials from any providers'
    );
    expect(error).to.include('MONGODB-AWS');
  });
});

// COMPASS-11164: an SSO profile takes the credential chain past fromIni's
// static keys into the SSO client, whose node runtimeConfig calls
// emitWarningIfUnsupportedVersion from @aws-sdk/core/client. The browser build
// of that module stubs it to a non-callable sentinel, crashing the renderer
// bundle with "is not a function" before any credential lookup.
describe('AWS IAM credential chain (SSO profile)', function () {
  let compass: Compass;
  let browser: CompassBrowser;
  let savedAwsEnv: Record<string, string | undefined>;
  let portalServer: http.Server;
  const fakeAwsDir = path.join(
    os.tmpdir(),
    `compass-e2e-fake-aws-sso-${process.pid}`
  );
  const ssoSessionName = `compass-e2e-${process.pid}`;
  const ssoTokenFile = path.join(
    awsHomeDir(),
    '.aws',
    'sso',
    'cache',
    `${createHash('sha1').update(ssoSessionName).digest('hex')}.json`
  );

  before(async function () {
    skipForWeb(this, 'the AWS credential chain is stubbed out in compass-web');

    savedAwsEnv = saveAwsEnv();

    await fs.mkdir(fakeAwsDir, { recursive: true });
    // No credentials file exists, like the reported repro: only a config file
    // with an SSO profile.
    await fs.writeFile(
      path.join(fakeAwsDir, 'config'),
      `[default]\nsso_session = ${ssoSessionName}\n` +
        'sso_account_id = 123456789012\nsso_role_name = FakeRole\n' +
        'region = us-east-1\n' +
        `\n[sso-session ${ssoSessionName}]\n` +
        'sso_start_url = https://fake.awsapps.com/start\n' +
        'sso_region = us-east-1\n'
    );

    // A cached SSO token that is far from expiry, so the token provider
    // returns it without attempting an OIDC refresh.
    await fs.mkdir(path.dirname(ssoTokenFile), { recursive: true });
    await fs.writeFile(
      ssoTokenFile,
      JSON.stringify({
        accessToken: 'FAKE_SSO_ACCESS_TOKEN',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      })
    );

    // Mock SSO portal: the SSO client exchanges the token for role
    // credentials via GetRoleCredentials. AWS_ENDPOINT_URL redirects all SDK
    // clients here so the test never talks to real AWS.
    portalServer = http.createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          roleCredentials: {
            accessKeyId: 'FAKE_SSO_ACCESS_KEY_ID',
            secretAccessKey: 'FAKE_SSO_SECRET_ACCESS_KEY',
            sessionToken: 'FAKE_SSO_SESSION_TOKEN',
            expiration: Date.now() + 60 * 60 * 1000,
          },
        })
      );
    });
    await new Promise<void>((resolve) =>
      portalServer.listen(0, '127.0.0.1', resolve)
    );

    process.env.AWS_SHARED_CREDENTIALS_FILE = path.join(
      fakeAwsDir,
      'credentials'
    );
    process.env.AWS_CONFIG_FILE = path.join(fakeAwsDir, 'config');
    process.env.AWS_PROFILE = 'default';
    process.env.AWS_ENDPOINT_URL = `http://127.0.0.1:${
      (portalServer.address() as AddressInfo).port
    }`;
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.AWS_SESSION_TOKEN;

    compass = await init(this.test?.fullTitle());
    browser = compass.browser;
  });

  after(async function () {
    if (TEST_COMPASS_WEB) {
      return;
    }

    restoreAwsEnv(savedAwsEnv);

    await cleanup(compass);
    await fs.rm(fakeAwsDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(ssoTokenFile, { force: true }).catch(() => {});
    await new Promise<void>((resolve) => portalServer.close(() => resolve()));
  });

  afterEach(async function () {
    await screenshotIfFailed(compass, this.currentTest);
  });

  it('resolves MONGODB-AWS credentials through an SSO profile', async function () {
    const connectionString = getDefaultConnectionStrings(0).replace(
      '/test',
      '/?authMechanism=MONGODB-AWS&authSource=$external'
    );

    await browser.connectWithConnectionString(connectionString, {
      connectionStatus: 'failure',
    });

    const error = await browser.$(Selectors.ConnectionToastErrorText).getText();

    // COMPASS-11164 regression guard: without the node-build alias for
    // @aws-sdk/core/client the SSO client crashes on construction.
    expect(error).to.not.match(/is not a function/);
    expect(error).to.not.include('node-only');

    // The token cache and mock portal must have been reached; anything else
    // means the chain failed before resolving credentials from SSO.
    expect(error).to.not.include(
      'Could not load credentials from any providers'
    );
    expect(error).to.not.include('SSO session token');
    expect(error).to.not.include('TokenProviderError');
    expect(error).to.include('MONGODB-AWS');
  });
});
