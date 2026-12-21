import React from 'react';
import { expect } from 'chai';
import type { ConnectionInfo } from '@mongodb-js/connection-storage/provider';
import { InMemoryFolderStorage } from '@mongodb-js/connection-storage/provider';
import { render, screen, within } from '@mongodb-js/testing-library-compass';
import { ExportConnectionsModal } from './export-modal';

function connection(id: string, name: string): ConnectionInfo {
  return {
    id,
    connectionOptions: { connectionString: 'mongodb://localhost:27017' },
    favorite: { name },
    savedConnectionType: 'favorite',
  };
}

const connections = [
  connection('id1', 'name1'),
  connection('id2', 'name2'),
  connection('id3', 'name3'),
];

function renderModal({
  enableFoldersForConnections = true,
}: { enableFoldersForConnections?: boolean } = {}) {
  return render(<ExportConnectionsModal open setOpen={() => {}} />, {
    connections,
    preferences: { enableFoldersForConnections },
    folderStorage: new InMemoryFolderStorage({
      folders: [
        { id: 'f-zeta', name: 'Zeta' },
        { id: 'f-alpha', name: 'alpha' },
        { id: 'f-empty', name: 'Empty' },
      ],
      assignments: { id1: 'f-zeta', id2: 'f-alpha', id3: 'f-deleted' },
    }),
  });
}

function groupIds() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      ':is([data-testid^="select-list-group-"], [data-testid="select-list-no-group"]):not([data-testid$="-checkbox"]):not([data-testid$="-count"])'
    ),
    (el) => el.dataset.testid
  );
}

describe('ExportConnectionsModal', function () {
  it('groups connections by folder, sorted, with uncategorized last', async function () {
    renderModal();

    await screen.findByTestId('select-list-group-f-alpha');
    expect(groupIds()).to.deep.equal([
      'select-list-group-f-alpha',
      'select-list-group-f-zeta',
      'select-list-no-group',
    ]);
    expect(
      within(screen.getByTestId('select-list-group-f-alpha')).getByRole(
        'checkbox',
        { name: 'name2' }
      )
    ).to.exist;
    expect(
      within(screen.getByTestId('select-list-no-group')).getByRole('checkbox', {
        name: 'name3',
      })
    ).to.exist;
  });

  it('renders a flat list when folders are disabled', function () {
    renderModal({ enableFoldersForConnections: false });

    expect(screen.getByRole('checkbox', { name: 'name1' })).to.exist;
    expect(screen.queryByTestId('select-list-no-group')).to.equal(null);
  });
});
