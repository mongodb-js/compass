import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createLogger } from '@mongodb-js/compass-logging';
import writeFile from 'write-file-atomic';
import { USER_DATA_CHANNEL } from './bridge';
import { getStoragePath } from './storage-path';
import { Semaphore } from './semaphore';
import { assertsUserDataType } from './user-data';
import type { UserDataBackend, UserDataType } from './user-data';

const { log, mongoLogId } = createLogger('COMPASS-USER-STORAGE');

function isErrnoCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException)?.code === code;
}

/**
 * Keeps user data in Compass's storage folder, one `<type>/<id>.json` file
 * per document holding its serialized data: the layout Compass has always
 * used. Only the main process can use it.
 */
export class FsUserDataBackend implements UserDataBackend {
  private readonly basePath?: string;
  private readonly semaphore = new Semaphore(100);

  constructor({ basePath }: { basePath?: string } = {}) {
    this.basePath = basePath;
  }

  private dir(type: UserDataType): string {
    return path.join(this.basePath ?? getStoragePath(), type);
  }

  private file(type: UserDataType, id: string): string {
    // Ids reach here from the renderer, and an id names a file, so it must
    // not be able to reach outside its folder
    if (path.basename(id) !== id || id === '..') {
      throw new Error(`Invalid user data id: ${id}`);
    }
    return path.join(this.dir(type), `${id}.json`);
  }

  private async read(file: string): Promise<string> {
    const release = await this.semaphore.waitForRelease();
    try {
      return await fs.readFile(file, 'utf-8');
    } finally {
      release();
    }
  }

  async list(type: UserDataType): Promise<string[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.dir(type));
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) return [];
      throw error;
    }
    const files = names
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.join(this.dir(type), name));
    const reads = await Promise.allSettled(
      files.map((file) => this.read(file))
    );
    const docs: string[] = [];
    for (const [index, settled] of reads.entries()) {
      if (settled.status === 'fulfilled') {
        docs.push(settled.value);
      } else {
        log.error(
          mongoLogId(1_001_000_465),
          'Filesystem',
          'Error reading file',
          {
            path: files[index],
            error: (settled.reason as Error).message,
          }
        );
      }
    }
    return docs;
  }

  async get(type: UserDataType, id: string): Promise<string | undefined> {
    try {
      return await this.read(this.file(type, id));
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) return undefined;
      throw error;
    }
  }

  async update(type: UserDataType, id: string, data: string): Promise<void> {
    const file = this.file(type, id);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data, { encoding: 'utf-8' });
  }

  async delete(type: UserDataType, id: string): Promise<void> {
    try {
      await fs.unlink(this.file(type, id));
    } catch (error) {
      if (!isErrnoCode(error, 'ENOENT')) throw error;
    }
  }
}

function assertString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid user data ${name}: ${typeof value}`);
  }
}

type IpcMainLike = {
  handle(
    channel: string,
    listener: (event: unknown, ...args: unknown[]) => Promise<unknown>
  ): void;
};

/**
 * Answers the renderer's user-data bridge (see `createUserDataBridge`) with
 * `backend`. Arguments come from the renderer, so each is checked first.
 */
export function handleUserDataRequests(
  ipcMain: IpcMainLike,
  backend: UserDataBackend
): void {
  ipcMain.handle(USER_DATA_CHANNEL, async (_event, method, type, id, data) => {
    assertsUserDataType(type);
    if (method === 'list') {
      return backend.list(type);
    }
    assertString(id, 'id');
    switch (method) {
      case 'get':
        return backend.get(type, id);
      case 'update':
        assertString(data, 'data');
        return backend.update(type, id, data);
      case 'delete':
        return backend.delete(type, id);
      default:
        throw new Error(`Invalid user data method: ${String(method)}`);
    }
  });
}
