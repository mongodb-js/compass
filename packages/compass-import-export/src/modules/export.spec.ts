import { expect } from 'chai';
import Sinon from 'sinon';
import React from 'react';
import type { DataService } from '@mongodb-js/mongodb-data-service';
import { connect } from '@mongodb-js/mongodb-data-service/connect';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import {
  createPluginTestHelpers,
  cleanup,
  render,
  screen,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { ToastBody } from '@mongodb-js/compass-components';
import type { ConnectionInfo } from '@mongodb-js/compass-connections/provider';
import { ExportPlugin } from '../index';
import type { ExportStore } from '../stores/export-store';
import { createFakeFileHandle } from '../../test/files';
import {
  openExport,
  addFieldToExport,
  toggleExportAllSelectedFields,
  toggleFieldToExport,
  selectFieldsToExport,
  ExportActionTypes,
  cancelExport,
  closeExport,
  runExport,
} from './export';

const { activatePluginWithConnections } = createPluginTestHelpers(ExportPlugin);

function activatePlugin(
  dataService = {
    findCursor() {},
    aggregateCursor() {},
  } as any
) {
  return activatePluginWithConnections(undefined, {
    connectFn() {
      return dataService;
    },
  });
}

describe('export [module]', function () {
  let testStore: ExportStore;

  afterEach(function () {
    Sinon.restore();
    cleanup();
  });

  describe('with mock dataService', function () {
    beforeEach(function () {
      testStore = activatePlugin().plugin.store;
    });

    describe('#openExport', function () {
      it('sets isInProgressMessageOpen to true when export is in progress and does not open', function () {
        // TODO(COMPASS-6580)
      });

      it('opens and sets the namespace and connectionId', function () {
        const testNS = 'test.123';
        expect(testStore.getState().export.status).to.equal(undefined);
        expect(testStore.getState().export.namespace).to.not.equal(testNS);
        expect(testStore.getState().export.isInProgressMessageOpen).to.equal(
          false
        );
        expect(testStore.getState().export.isOpen).to.equal(false);
        expect(testStore.getState().export.exportFullCollection).to.equal(
          undefined
        );

        testStore.dispatch(
          openExport({
            connectionId: 'TEST',
            namespace: 'test.123',
            query: {
              filter: {},
            },
            origin: 'crud-toolbar',
            exportFullCollection: true,
          })
        );

        expect(testStore.getState().export.namespace).to.equal(testNS);
        expect(testStore.getState().export.connectionId).to.equal('TEST');
        expect(testStore.getState().export.isInProgressMessageOpen).to.equal(
          false
        );
        expect(testStore.getState().export.isOpen).to.equal(true);
        expect(testStore.getState().export.exportFullCollection).to.equal(true);
      });
    });

    describe('#addFieldToExport', function () {
      it('adds the field to the fields to export', function () {
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({});

        testStore.dispatch(addFieldToExport(['one', 'two']));

        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["one","two"]': {
            path: ['one', 'two'],
            selected: true,
          },
        });
      });
    });

    describe('#toggleFieldToExport', function () {
      it('toggles the field to export', function () {
        testStore.dispatch(addFieldToExport(['five']));
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["five"]': {
            path: ['five'],
            selected: true,
          },
        });

        testStore.dispatch(toggleFieldToExport('["five"]'));
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["five"]': {
            path: ['five'],
            selected: false,
          },
        });
        testStore.dispatch(toggleFieldToExport('["five"]'));
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["five"]': {
            path: ['five'],
            selected: true,
          },
        });
      });
    });

    describe('#toggleExportAllSelectedFields', function () {
      it('toggles all of the fields', function () {
        testStore.dispatch(addFieldToExport(['one']));
        testStore.dispatch(toggleFieldToExport('["one"]'));
        testStore.dispatch(addFieldToExport(['one', 'two']));
        testStore.dispatch(addFieldToExport(['five']));

        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["one"]': {
            path: ['one'],
            selected: false,
          },
          '["one","two"]': {
            path: ['one', 'two'],
            selected: true,
          },
          '["five"]': {
            path: ['five'],
            selected: true,
          },
        });

        testStore.dispatch(toggleExportAllSelectedFields());
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["one"]': {
            path: ['one'],
            selected: true,
          },
          '["one","two"]': {
            path: ['one', 'two'],
            selected: true,
          },
          '["five"]': {
            path: ['five'],
            selected: true,
          },
        });

        testStore.dispatch(toggleExportAllSelectedFields());
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["one"]': {
            path: ['one'],
            selected: false,
          },
          '["one","two"]': {
            path: ['one', 'two'],
            selected: false,
          },
          '["five"]': {
            path: ['five'],
            selected: false,
          },
        });

        testStore.dispatch(toggleExportAllSelectedFields());
        expect(testStore.getState().export.fieldsToExport).to.deep.equal({
          '["one"]': {
            path: ['one'],
            selected: true,
          },
          '["one","two"]': {
            path: ['one', 'two'],
            selected: true,
          },
          '["five"]': {
            path: ['five'],
            selected: true,
          },
        });
      });
    });

    describe('#selectFieldsToExport', function () {
      it('sets errors on the store', async function () {
        expect(testStore.getState().export.errorLoadingFieldsToExport).to.equal(
          undefined
        );

        await testStore.dispatch(selectFieldsToExport() as any);

        expect(
          testStore.getState().export.errorLoadingFieldsToExport
        ).to.not.equal(undefined);
      });
    });

    describe('#closeExport', function () {
      it('signals an abort on the export abort controller', function () {
        const testAbortController = new AbortController();
        testStore.dispatch({
          type: ExportActionTypes.RunExport,
          exportAbortController: testAbortController,
        });

        expect(testStore.getState().export.exportAbortController).to.equal(
          testAbortController
        );
        expect(
          testStore.getState().export.exportAbortController?.signal.aborted
        ).to.equal(false);
        expect(testAbortController.signal.aborted).to.equal(false);

        testStore.dispatch(closeExport());

        expect(testAbortController.signal.aborted).to.equal(true);
      });

      it('signals an abort on the fetch schema fields abort controller', function () {
        const testAbortController = new AbortController();
        testStore.dispatch({
          type: ExportActionTypes.FetchFieldsToExport,
          fieldsToExportAbortController: testAbortController,
        });

        expect(
          testStore.getState().export.fieldsToExportAbortController
        ).to.equal(testAbortController);
        expect(
          testStore.getState().export.fieldsToExportAbortController?.signal
            .aborted
        ).to.equal(false);
        expect(testAbortController.signal.aborted).to.equal(false);

        testStore.dispatch(closeExport());

        expect(testAbortController.signal.aborted).to.equal(true);
      });
    });

    describe('#cancelExport', function () {
      it('aborts the export', function () {
        const testAbortController = new AbortController();
        testStore.dispatch({
          type: ExportActionTypes.RunExport,
          exportAbortController: testAbortController,
        });

        expect(testStore.getState().export.exportAbortController).to.equal(
          testAbortController
        );
        expect(
          testStore.getState().export.exportAbortController?.signal.aborted
        ).to.equal(false);
        expect(testAbortController.signal.aborted).to.equal(false);

        testStore.dispatch(cancelExport());

        expect(testAbortController.signal.aborted).to.equal(true);
        expect(testStore.getState().export.exportAbortController).to.equal(
          undefined
        );
      });
    });
  });

  describe('export toast stop button', function () {
    it('aborts the signal when the stop button is clicked', function () {
      const abortController = new AbortController();
      render(
        React.createElement(ToastBody, {
          statusMessage: 'Starting...',
          actionHandler: () => abortController.abort(),
          actionText: 'stop',
        })
      );
      userEvent.click(screen.getByTestId('toast-action-stop'));
      expect(abortController.signal.aborted).to.equal(true);
    });
  });

  describe('with real dataService', function () {
    const cluster = mochaTestServer();
    let connectionInfo: ConnectionInfo;
    let dataService: DataService;

    const testDB = 'export-runExport-test';
    const testNS = `${testDB}.test-col`;

    beforeEach(async function () {
      connectionInfo = {
        id: 'TEST',
        connectionOptions: {
          connectionString: cluster().connectionString,
        },
      };

      dataService = await connect(connectionInfo);

      try {
        await dataService.dropCollection(testNS);
      } catch {
        // ignore
      }
      await dataService.createCollection(testNS, {});
      await dataService.insertOne(testNS, {
        _id: 2,
        testDoc: true,
      });

      const result = activatePlugin(dataService);
      await result.connectionsStore.actions.connect(connectionInfo);
      testStore = result.plugin.store;
    });

    afterEach(async function () {
      await dataService.disconnect();
    });

    describe('#runExport', function () {
      it('run an export', async function () {
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: testNS,
            query: {
              filter: {},
            },
            origin: 'menu',
            exportFullCollection: true,
          })
        );

        const file = createFakeFileHandle('run-export-test.json');
        await testStore.dispatch(
          runExport({
            fileHandle: file.handle,
            jsonFormatVariant: 'default',
            fileType: 'json',
          }) as any
        );

        const expectedText = `[{
  "_id": 2,
  "testDoc": true
}]`;

        expect(file.text()).to.equal(expectedText);
        expect(file.state.closed).to.equal(true);
      });

      it('export the collection that was open when the file was picked', async function () {
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: testNS,
            query: {
              filter: {},
            },
            origin: 'menu',
            exportFullCollection: true,
          })
        );
        const file = createFakeFileHandle('picked-file.json');
        let openWritable: () => void = () => undefined;
        const writableOpened = new Promise<void>((resolve) => {
          openWritable = resolve;
        });
        const createWritable = file.handle.createWritable.bind(file.handle);
        Sinon.stub(file.handle, 'createWritable').callsFake(async () => {
          await writableOpened;
          return createWritable();
        });

        const exported = testStore.dispatch(
          runExport({
            fileHandle: file.handle,
            jsonFormatVariant: 'default',
            fileType: 'json',
          }) as any
        );
        testStore.dispatch(closeExport());
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: `${testDB}.other-col`,
            query: {
              filter: {},
            },
            origin: 'menu',
            exportFullCollection: true,
          })
        );
        openWritable();
        await exported;

        expect(file.text()).to.equal(`[{
  "_id": 2,
  "testDoc": true
}]`);
      });

      it('discard the file when the export fails', async function () {
        Sinon.stub(dataService, 'findCursor').throws(
          new Error('cannot read documents')
        );
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: testNS,
            query: {
              filter: {},
            },
            origin: 'menu',
            exportFullCollection: true,
          })
        );

        const file = createFakeFileHandle('failed-export-test.json');
        await testStore.dispatch(
          runExport({
            fileHandle: file.handle,
            jsonFormatVariant: 'default',
            fileType: 'json',
          }) as any
        );

        expect(file.state.aborted).to.equal(true);
        expect(file.state.closed).to.equal(false);
      });

      it('report an error when the file cannot be opened for writing', async function () {
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: testNS,
            query: {
              filter: {},
            },
            origin: 'menu',
            exportFullCollection: true,
          })
        );
        const handle = {
          name: 'read-only.json',
          createWritable: () =>
            Promise.reject(
              new DOMException('Permission denied', 'NotAllowedError')
            ),
        } as unknown as FileSystemFileHandle;

        await testStore.dispatch(
          runExport({
            fileHandle: handle,
            jsonFormatVariant: 'default',
            fileType: 'json',
          }) as any
        );

        expect(testStore.getState().export.exportFileError).to.equal(
          'Permission denied'
        );
      });

      it('run an aggregation export', async function () {
        testStore.dispatch(
          openExport({
            connectionId: connectionInfo.id,
            namespace: testNS,
            origin: 'aggregations-toolbar',
            query: {
              filter: {},
            },
            aggregation: {
              stages: [
                {
                  $match: {},
                },
                {
                  $project: { _id: 0 },
                },
              ],
            },
          })
        );

        const file = createFakeFileHandle('run-export-test-2.json');
        await testStore.dispatch(
          runExport({
            fileHandle: file.handle,
            jsonFormatVariant: 'default',
            fileType: 'json',
          }) as any
        );

        const expectedText = `[{
  "testDoc": true
}]`;

        expect(file.text()).to.equal(expectedText);
      });
    });
  });
});
