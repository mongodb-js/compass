import { promises as fs } from 'node:fs';
import type {
  ConnectionStorage,
  ExportConnectionOptions,
  FolderStorage,
  ImportConnectionOptions,
} from '@mongodb-js/connection-storage/main';
import { importFolders } from '@mongodb-js/connection-storage/main';

export type ImportExportStorages = {
  connectionStorage: Required<
    Pick<ConnectionStorage, 'exportConnections' | 'importConnections'>
  >;
  /** Omitted when connection folders are disabled. */
  folderStorage?: FolderStorage;
};

export async function doExportConnections(
  filename: string,
  options: ExportConnectionOptions = {},
  { connectionStorage, folderStorage }: ImportExportStorages
): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(
    `Exporting connections to "${filename}" (${
      options.passphrase ? 'with' : 'without'
    } passphrase)`
  );
  const json = await connectionStorage.exportConnections({
    options: { ...options, folderOrganization: await folderStorage?.load() },
  });
  await fs.writeFile(filename, json);
}

export async function doImportConnections(
  filename: string,
  options: ImportConnectionOptions = {},
  { connectionStorage, folderStorage }: ImportExportStorages
): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(
    `Importing connections from "${filename}" (${
      options.passphrase ? 'with' : 'without'
    } passphrase)`
  );
  const content = await fs.readFile(filename, 'utf8');
  const connectionIds = await connectionStorage.importConnections({
    content,
    options,
  });
  if (!folderStorage) {
    return;
  }
  await importFolders(folderStorage, { content, connectionIds }).catch(
    (err: Error) => {
      throw new Error(
        `Connections were imported, but their folders could not be saved: ${err.message}`
      );
    }
  );
}
