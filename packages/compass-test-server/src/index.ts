import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { MongoCluster } from '@mongodb-js/mongodb-runner';
import type { MongoClusterOptions } from '@mongodb-js/mongodb-runner';

export type {
  MongoCluster,
  MongoClusterOptions,
  LogEntry,
} from '@mongodb-js/mongodb-runner';
export {
  ServerLogsChecker,
  type WarningFilter,
} from '@mongodb-js/mongodb-server-log-checker';

function hash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 12);
}

let isClosed = false;
const clusters = new Map<string, MongoCluster>();

// Allows to override the URL that mongodb-download-url uses when pulling a list of existing MongoDB versions to match against requested version. Useful when you need to point it at a custom list (for example https://downloads.mongodb.org/cloud.json)
const versionListUrl = process.env.MONGODB_VERSION_LIST_URL;

const defaults: MongoClusterOptions = {
  topology: 'standalone',
  tmpDir: path.join(
    os.tmpdir(),
    `compass-tests-${hash(process.env.EVERGREEN_TASK_ID ?? '')}`
  ),
  logDir: process.env.MONGODB_RUNNER_LOGDIR,
  version: process.env.MONGODB_VERSION,
  ...(versionListUrl ? { downloadOptions: { versionListUrl } } : {}),
};

// Like MongoCluster.start(), but with Compass-specific defaults
// Populates the binary cache that startTestServer() reads from. CI runs this
// as a separate, retried step because mongodb-downloader has no fetch timeout:
// a stalled download hangs the first test hook until its 500s limit expires,
// and retrying in the same process would deadlock on the downloader's lock.
export async function prefetchTestServer(): Promise<void> {
  const cluster = await MongoCluster.start(defaults);
  await cluster.close();
}

export async function startTestServer(
  config: Partial<MongoClusterOptions> & { alwaysStartNewServer?: boolean } = {}
): Promise<MongoCluster> {
  const key = JSON.stringify(config);
  const existing = !config.alwaysStartNewServer && clusters.get(key);
  if (existing && !existing.isClosed()) return existing;
  const cluster = await MongoCluster.start({
    ...defaults,
    ...config,
  });
  if (isClosed) {
    await cluster.close();
    throw new Error('Cluster started while mocha tests were finishing');
  }
  clusters.set(key, cluster);
  return cluster;
}

// mocha-ized variant of startTestServer(), convenient
// for automatic teardown at the right scope and integrated timeout
export function mochaTestServer(
  ...args: Parameters<typeof startTestServer>
): () => MongoCluster {
  let cluster: MongoCluster | undefined;

  before(async function () {
    // Downloading Windows executables in CI takes a long time because
    // they include debug symbols...
    this.timeout(500_000);
    cluster = await startTestServer(...args);
  });

  after(async function () {
    await cluster?.close();
    cluster = undefined;
  });

  return () => {
    if (!cluster) throw new Error('before() hook not ran yet');
    return cluster;
  };
}

if (typeof globalThis.after === 'function') {
  after(async function () {
    isClosed = true;
    const toClose = [...clusters.values()];
    clusters.clear();
    await Promise.all(toClose.map((cluster) => cluster.close()));
  });
}
