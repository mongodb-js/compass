import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import sinon from 'sinon';
import { InMemoryFolderStorage } from '@mongodb-js/connection-storage/provider';
import type { ImportExportStorages } from './import-export-connections';
import {
  doExportConnections,
  doImportConnections,
} from './import-export-connections';

describe('CLI connection import/export', function () {
  let tmpDir: string;
  let filename: string;
  let connectionStorage: {
    [K in keyof ImportExportStorages['connectionStorage']]: sinon.SinonStub;
  };

  beforeEach(async function () {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-cli-'));
    filename = path.join(tmpDir, 'connections.json');
    connectionStorage = {
      exportConnections: sinon.stub().resolves('{}'),
      importConnections: sinon.stub().resolves(['in-folder', 'uncategorized']),
    };
    sinon.stub(console, 'log');
  });

  afterEach(async function () {
    sinon.restore();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('doExportConnections', function () {
    it('passes the folder organization when folders are enabled', async function () {
      const folderOrganization = {
        folders: [{ id: 'f1', name: 'Work' }],
        assignments: { c1: 'f1' },
      };
      await doExportConnections(
        filename,
        {},
        {
          connectionStorage,
          folderStorage: new InMemoryFolderStorage(folderOrganization),
        }
      );
      expect(
        connectionStorage.exportConnections.firstCall.args[0].options
          .folderOrganization
      ).to.deep.equal(folderOrganization);
    });

    it('omits folders when folders are disabled', async function () {
      await doExportConnections(filename, {}, { connectionStorage });
      expect(
        connectionStorage.exportConnections.firstCall.args[0].options
          .folderOrganization
      ).to.equal(undefined);
    });
  });

  describe('doImportConnections', function () {
    const content = JSON.stringify({
      folders: [{ id: 'file-folder', name: 'work' }],
      folderAssignments: { 'in-folder': 'file-folder' },
    });

    beforeEach(async function () {
      await fs.writeFile(filename, content);
    });

    it('merges folders for every imported connection', async function () {
      const folderStorage = new InMemoryFolderStorage({
        folders: [{ id: 'local', name: 'Work' }],
        assignments: { uncategorized: 'local' },
      });
      await doImportConnections(
        filename,
        {},
        { connectionStorage, folderStorage }
      );
      expect(await folderStorage.load()).to.deep.equal({
        folders: [{ id: 'local', name: 'Work' }],
        assignments: { 'in-folder': 'local' },
      });
    });

    it('reports invalid folders after importing connections', async function () {
      await fs.writeFile(filename, JSON.stringify({ folders: 'nope' }));
      const folderStorage = new InMemoryFolderStorage();
      const saveSpy = sinon.spy(folderStorage, 'save');
      const err = await doImportConnections(
        filename,
        {},
        { connectionStorage, folderStorage }
      ).catch((e: Error) => e);
      expect(err).to.have.property(
        'message',
        'Connections were imported, but their folders could not be saved: Input file contains invalid folders'
      );
      expect(connectionStorage.importConnections.calledOnce).to.equal(true);
      expect(saveSpy.called).to.equal(false);
    });

    it('reports a folder save failure after importing connections', async function () {
      const folderStorage = new InMemoryFolderStorage();
      sinon.stub(folderStorage, 'save').rejects(new Error('disk full'));
      const err = await doImportConnections(
        filename,
        {},
        {
          connectionStorage,
          folderStorage,
        }
      ).catch((e: Error) => e);
      expect(err).to.have.property(
        'message',
        'Connections were imported, but their folders could not be saved: disk full'
      );
      expect(connectionStorage.importConnections.calledOnce).to.equal(true);
    });

    it('ignores folders when folders are disabled', async function () {
      await doImportConnections(filename, {}, { connectionStorage });
      expect(connectionStorage.importConnections.calledOnce).to.equal(true);
    });
  });
});
