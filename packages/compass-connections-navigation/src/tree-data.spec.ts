import { expect } from 'chai';
import type { Connection } from './tree-data';
import { getDropFolderIds, getVirtualTreeItems } from './tree-data';

function connected(id: string): Connection {
  return {
    name: id,
    connectionInfo: { id, connectionOptions: { connectionString: '' } },
    connectionStatus: 'connected',
    isReady: true,
    isDataLake: false,
    isWritable: true,
    isPerformanceTabAvailable: true,
    isPerformanceTabSupported: true,
    isGenuineMongoDB: true,
    databasesStatus: 'ready',
    databasesLength: 1,
    databases: [
      {
        _id: 'db',
        name: 'db',
        collectionsStatus: 'initial',
        collectionsLength: 0,
        collections: [],
        inferredFromPrivileges: false,
      },
    ],
  };
}

describe('getDropFolderIds', function () {
  it('maps folder rows and their contents to the folder and top-level rows to null', function () {
    const items = getVirtualTreeItems({
      connections: [connected('in_folder'), connected('uncategorized')],
      folders: [
        { id: 'folder', name: 'Folder' },
        { id: 'collapsed', name: 'Collapsed' },
      ],
      folderAssignments: { in_folder: 'folder' },
      expandedItems: { folder: {}, in_folder: {}, uncategorized: {} },
      preferencesReadOnly: false,
      preferencesReadWrite: false,
      preferencesShellEnabled: false,
    });

    expect(getDropFolderIds(items)).to.deep.equal({
      collapsed: 'collapsed',
      folder: 'folder',
      in_folder: 'folder',
      'in_folder.db': 'folder',
      uncategorized: null,
      'uncategorized.db': null,
    });
  });
});

describe('getVirtualTreeItems', function () {
  it('gives a folder item its folder color', function () {
    const [folderItem] = getVirtualTreeItems({
      connections: [],
      folders: [{ id: 'folder', name: 'Folder', color: 'color3' }],
      folderAssignments: {},
      expandedItems: {},
      preferencesReadOnly: false,
      preferencesReadWrite: false,
      preferencesShellEnabled: false,
    });
    expect(folderItem).to.include({ type: 'folder', colorCode: 'color3' });
  });
});
