import { writableFromWeb } from './web-streams';

const ERROR_LOG_PREFIX = 'import-errors-';
const STALE_ERROR_LOG_AGE = 24 * 60 * 60 * 1000;

let previousLogName: string | undefined;

// Logs live in the origin private file system, which nothing else cleans up.
// Keep the latest one of this window so "view log" still works after the
// import, and drop the ones other windows left behind a while ago.
async function removeOldErrorLogs(directory: FileSystemDirectoryHandle) {
  for await (const name of directory.keys()) {
    if (!name.startsWith(ERROR_LOG_PREFIX)) {
      continue;
    }
    const file = await (await directory.getFileHandle(name)).getFile();
    if (
      name === previousLogName ||
      Date.now() - file.lastModified > STALE_ERROR_LOG_AGE
    ) {
      await directory.removeEntry(name);
    }
  }
}

export type ImportErrorLog = Awaited<ReturnType<typeof createImportErrorLog>>;

/**
 * Collects every import error, not just the few the toast shows, so the user
 * can save all of them with "view log".
 */
export async function createImportErrorLog() {
  const directory = await navigator.storage.getDirectory();
  // Housekeeping only: another window can remove a log mid-sweep
  await removeOldErrorLogs(directory).catch(() => undefined);
  const randomString = Math.random().toString(36).substring(2, 15);
  const fileHandle = await directory.getFileHandle(
    `${ERROR_LOG_PREFIX}${randomString}.log`,
    { create: true }
  );
  previousLogName = fileHandle.name;
  const output = writableFromWeb(await fileHandle.createWritable());

  return {
    write(error: unknown) {
      output.write(`${JSON.stringify(error)}\n`);
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => {
        output.once('error', reject);
        output.end(resolve);
      });
    },
    async save(suggestedName: string) {
      if (!window.showSaveFilePicker) {
        throw new Error('This browser does not support saving files.');
      }
      const target = await window.showSaveFilePicker({ suggestedName });
      const log = await fileHandle.getFile();
      // pipeTo closes the target, which saves it
      await log.stream().pipeTo(await target.createWritable());
    },
  };
}
