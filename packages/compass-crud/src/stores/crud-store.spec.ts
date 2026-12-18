import util from 'node:util';
import type { EventEmitter } from 'node:events';
import { once } from 'node:events';
import AppRegistry, {
  createActivateHelpers,
} from '@mongodb-js/compass-app-registry';
import HadronDocument, {
  DocumentEvents,
  Element,
  type DocumentEventsType,
} from '@mongodb-js/hadron-document';
import { MongoDBInstance } from '@mongodb-js/mongodb-instance-model';
import { connect } from '@mongodb-js/mongodb-data-service/connect';
import type { DataService } from '@mongodb-js/mongodb-data-service';
import sinon from 'sinon';
import chai, { expect } from 'chai';
import chaiAsPromised from 'chai-as-promised';
import { Int32, Long, Double, Decimal128, ObjectId, Binary } from 'bson';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import {
  createElectronRecentQueryStorage,
  createElectronFavoriteQueryStorage,
} from '@mongodb-js/my-queries-storage';
import { satisfies } from 'semver';
import type { Document, WithId } from 'mongodb';
import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';

import { createNoopLogger } from '@mongodb-js/compass-logging/provider';
import type { FieldStoreService } from '@mongodb-js/compass-field-store';
import {
  type ConnectionInfoRef,
  ConnectionScopedAppRegistryImpl,
} from '@mongodb-js/compass-connections/provider';
import { createNoopTrack } from '@mongodb-js/compass-telemetry/provider';
import { createDefaultConnectionInfo } from '@mongodb-js/testing-library-compass';
import type { TableHeaderType } from './grid-store';
import {
  findAndModifyWithFLEFallback,
  fetchDocuments,
  activateDocumentsPlugin as _activate,
  MAX_DOCS_PER_PAGE_STORAGE_KEY,
  DOCUMENT_VIEW_STORAGE_KEY,
  parseInsertDocument,
  parseInsertDocumentArray,
} from './crud-store';
import type {
  CrudStore,
  CrudStoreOptions,
  DocumentsPluginServices,
  InsertDocumentView,
} from './crud-store';

const TEST_CONNECTION_INFO = createDefaultConnectionInfo();

// Create mock storage access objects for testing
const mockFavoriteQueryStorage = createElectronFavoriteQueryStorage({
  basepath: '/tmp/test',
});
const mockRecentQueryStorage = createElectronRecentQueryStorage({
  basepath: '/tmp/test',
});

const compassFavoriteQueryStorageAccess = {
  getStorage: () => mockFavoriteQueryStorage,
};

const compassRecentQueryStorageAccess = {
  getStorage: () => mockRecentQueryStorage,
};

chai.use(chaiAsPromised);

const delay = util.promisify(setTimeout);

type CrudState = CrudStore['state'];

function waitForStates(
  store: CrudStore,
  cbs: ((state: CrudState, index: number) => void)[],
  timeout = 2000
) {
  let numMatches = 0;
  const states: CrudState[] = [];
  const errors: Error[] = [];
  let unsubscribe: () => void;

  const waiter = new Promise((resolve, reject) => {
    unsubscribe = store.listen((state: CrudState) => {
      states.push(state);
      try {
        // eslint-disable-next-line callback-return
        cbs[numMatches](state, numMatches);
        ++numMatches;
        if (numMatches === cbs.length) {
          // Succeed once all the state transitions have been reached.
          resolve(true);
        }
      } catch (err) {
        if (err instanceof chai.AssertionError) {
          // If an assertion failed, assume this was an intermediate state
          // transition that we're not interested in. But do keep the error in
          // case we reach the timeout.
          errors.push(err);
        } else {
          // For all other errors, assume programmer error.
          reject(err);
        }
      }
    });
  });

  return Promise.race([waiter, delay(timeout)])
    .then((success) => {
      // If waiter resolved first then success will be true. delay doesn't
      // resolve to anything.
      if (success) {
        return success;
      }

      let message = 'Timeout reached before all state transitions';
      if (errors.length) {
        const lastError = errors[errors.length - 1];
        message += '\n\nLast Error:\n';
        message += `\n${lastError.stack}`;
      }
      const error: any = new Error(message);

      // keep these things to aid debugging
      error.states = states;
      error.errors = errors;
      error.numMatches = numMatches;

      throw error;
    })
    .finally(() => {
      unsubscribe();
    });
}

function waitForState(
  store: CrudStore,
  cb: (state: CrudState) => void,
  timeout?: number
) {
  return waitForStates(store, [cb], timeout);
}

function onceDocumentEvent(
  doc: HadronDocument,
  event: DocumentEventsType
): Promise<unknown[]> {
  // The once function was not meant for strongly typed events, so we need to
  // do some additional type casting.
  return once(doc as unknown as EventEmitter, event);
}

const mockFieldStoreService = {
  updateFieldsFromDocuments() {},
  updateFieldsFromSchema() {},
  getSchemaFieldsForNamespace() {
    return undefined;
  },
} as unknown as FieldStoreService;

const mockQueryBar = {
  getLastAppliedQuery: sinon.stub(),
  getCurrentQuery: sinon.stub(),
  changeQuery: sinon.stub(),
};

const defaultMetadata = {
  namespace: 'test.foo',
  isReadonly: false,
  isTimeSeries: false,
  isClustered: false,
  isFLE: false,
  isSearchIndexesSupported: false,
  sourceName: 'test.bar',
};
const mockCollection = {
  _id: defaultMetadata.namespace,
  avg_document_size: 1,
  document_count: 10,
  free_storage_size: 10,
  storage_size: 20,
  fetchMetadata() {
    return Promise.resolve(defaultMetadata);
  },
  toJSON() {
    return this;
  },
  on: sinon.spy(),
  removeListener: sinon.spy(),
};

describe('store', function () {
  const cluster = mochaTestServer({
    topology: 'replset',
    secondaries: 0,
  });
  let dataService: DataService;
  let deactivate: (() => void) | null = null;
  let instance: MongoDBInstance;
  let preferences: PreferencesAccess;

  const localAppRegistry = new AppRegistry();
  const globalAppRegistry = new AppRegistry();
  const connectionInfoRef = {
    current: TEST_CONNECTION_INFO,
  } as ConnectionInfoRef;
  const connectionScopedAppRegistry = new ConnectionScopedAppRegistryImpl(
    globalAppRegistry.emit.bind(globalAppRegistry),
    connectionInfoRef
  );

  function activatePlugin(
    options: Partial<CrudStoreOptions> = {},
    services: Partial<DocumentsPluginServices> = {}
  ) {
    return _activate(
      {
        isSearchIndexesSupported: true,
        isReadonly: false,
        isTimeSeries: false,
        namespace: 'compass-crud.test',
        noRefreshOnConfigure: true, // so it won't start loading before we can check the initial state
        ...options,
      },
      {
        dataService,
        localAppRegistry,
        globalAppRegistry,
        instance,
        preferences,
        logger: createNoopLogger(),
        track: createNoopTrack(),
        favoriteQueryStorageAccess: compassFavoriteQueryStorageAccess,
        recentQueryStorageAccess: compassRecentQueryStorageAccess,
        fieldStoreService: mockFieldStoreService,
        connectionInfoRef,
        connectionScopedAppRegistry,
        queryBar: mockQueryBar,
        collection: mockCollection as any,
        ...services,
      },
      createActivateHelpers()
    );
  }

  before(async function () {
    preferences = await createSandboxFromDefaultPreferences();
    dataService = await connect({
      connectionOptions: {
        connectionString: cluster().connectionString,
      },
    });

    // Add some validation so that we can test what happens when insert/update
    // fails below.

    try {
      await dataService.dropCollection('compass-crud.test');
    } catch {
      // noop
    }

    await dataService.createCollection('compass-crud.test', {
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          properties: {
            status: {
              enum: ['Unknown', 'Incomplete'],
              description: 'can only be one of the enum values',
            },
          },
        },
      },
    });
  });

  after(async function () {
    await dataService?.disconnect();
  });

  beforeEach(function () {
    const topologyDescription = {
      type: 'Unknown',
      servers: [{ type: 'Unknown' }],
    };

    instance = new MongoDBInstance({
      _id: '123',
      topologyDescription,
      build: {
        version: '6.0.0',
      },
      dataLake: {
        isDataLake: false,
      },
      preferences,
    } as any);

    sinon.restore();

    mockQueryBar.getLastAppliedQuery.returns({});
  });

  afterEach(function () {
    deactivate?.();
    deactivate = null;
    sinon.restore();
  });

  describe('#getInitialState', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    it('sets the initial state', function () {
      expect(store.state.resultId).to.be.a('number');
      delete (store.state as any).resultId; // always different

      expect(store.state).to.deep.equal({
        abortController: null,
        bulkDelete: {
          affected: 0,
          previews: [],
          status: 'closed',
        },
        debouncingLoad: false,
        lastCountRunMaxTimeMS: 5000,
        loadingCount: false,
        collection: 'test',
        count: null,
        docs: [],
        docsPerPage: 25,
        end: 0,
        error: null,
        insert: {
          doc: null,
          isCommentNeeded: true,
          isOpen: false,
          editorText: null,
          insertView: 'shell',
          csfleState: { state: 'none' },
          mode: 'modifying',
        },
        bulkUpdate: {
          isOpen: false,
          preview: {
            changes: [],
          },
          serverError: undefined,
          syntaxError: undefined,
          updateText: '{\n  $set: {\n\n  },\n}',
          isValidating: false,
        },
        instanceDescription: 'Topology type: Unknown is not writable',
        isDataLake: false,
        isReadonly: false,
        isSearchIndexesSupported: true,
        isTimeSeries: false,
        isUpdatePreviewSupported: true,
        isWritable: false,
        ns: 'compass-crud.test',
        page: 0,
        shardKeys: null,
        start: 0,
        status: 'initial',
        table: {
          doc: null,
          editParams: null,
          path: [],
          types: [],
        },
        isCollectionScan: false,
        version: '6.0.0',
        view: 'List',
        collectionStats: {
          avg_document_size: 1,
          document_count: 10,
          free_storage_size: 10,
          storage_size: 20,
        },
      });
    });
  });

  describe('#copyToClipboard', function () {
    let store: CrudStore;
    let mockCopyToClipboard: any;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();

      mockCopyToClipboard = sinon.fake.resolves(null);

      try {
        sinon.replace(global as any, 'navigator', {
          clipboard: {
            writeText: mockCopyToClipboard,
          },
        });
      } catch {
        // Electron has the global navigator as a getter.
        sinon.replaceGetter(global as any, 'navigator', () => ({
          clipboard: {
            writeText: mockCopyToClipboard,
          },
        }));
      }
    });

    it('copies the document to the clipboard in ejson format', function () {
      expect(mockCopyToClipboard.called).to.equal(false);

      const doc = { _id: 'testing', name: 'heart 5' };
      const hadronDoc = new HadronDocument(doc);

      store.copyToClipboard(hadronDoc, 'ejson');
      expect(mockCopyToClipboard).to.have.been.calledOnceWithExactly(
        '{\n  "_id": "testing",\n  "name": "heart 5"\n}'
      );
    });

    it('copies the document to the clipboard in shell syntax', function () {
      expect(mockCopyToClipboard.called).to.equal(false);

      const doc = { _id: 'testing', count: 2 };
      const hadronDoc = new HadronDocument(doc);

      store.copyToClipboard(hadronDoc, 'shell-syntax');
      expect(mockCopyToClipboard).to.have.been.calledOnceWithExactly(
        "{\n  _id: 'testing',\n  count: NumberInt('2')\n}"
      );
    });
  });

  describe('#toggleInsertDocumentView', function () {
    let store: CrudStore;

    beforeEach(async function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();

      await store.openInsertDocumentDialog({ foo: 1 });
    });

    it('switches between JSON and Document view', async function () {
      let listener;

      listener = waitForState(store, (state) => {
        expect(state).to.have.nested.property('insert.insertView', 'list');
      });

      void store.toggleInsertDocumentView('list');

      await listener;

      listener = waitForState(store, (state) => {
        expect(state).to.have.nested.property('insert.insertView', 'json');
      });

      void store.toggleInsertDocumentView('json');

      await listener;
    });

    it('converts the editor text between JSON and shell syntax', async function () {
      let listener = waitForState(store, (state) => {
        expect(state).to.have.nested.property('insert.insertView', 'json');
        expect(state.insert.editorText).to.include('"foo"');
      });
      void store.toggleInsertDocumentView('json');
      await listener;

      listener = waitForState(store, (state) => {
        expect(state).to.have.nested.property('insert.insertView', 'shell');
        // Shell syntax uses unquoted keys.
        expect(state.insert.editorText).to.match(/foo:/);
        expect(state.insert.editorText).to.not.include('"foo"');
      });
      void store.toggleInsertDocumentView('shell');
      await listener;

      listener = waitForState(store, (state) => {
        expect(state).to.have.nested.property('insert.insertView', 'json');
        expect(JSON.parse(state.insert.editorText ?? '{}')).to.deep.equal({
          foo: 1,
        });
      });
      void store.toggleInsertDocumentView('json');
      await listener;
    });

    it('preserves complex types and out-of-safe-range int64s when switching views', async function () {
      const complexDoc = {
        _id: new ObjectId('64eff8f8f8f8f8f8f8f8f8f8'),
        maxInt64: Long.fromString('9223372036854775807'),
        minInt64: Long.fromString('-9223372036854775808'),
        justOverSafe: Long.fromString('9007199254740993'),
        justUnderSafe: Long.fromString('-9007199254740993'),
        decimal: new Decimal128('1234567890.0987654321'),
        bigDouble: new Double(1.234e300),
        createdAt: new Date('2020-04-05T06:07:08.910Z'),
        binary: new Binary(Buffer.from('pineapple', 'utf8'), 0x80),
        nested: {
          count: new Int32(42),
          tags: ['a', 'b', 'c'],
          longs: [
            Long.fromString('9223372036854775806'),
            Long.fromString('42'),
          ],
        },
      };

      await store.openInsertDocumentDialog(complexDoc);

      const currentObject = async (view: InsertDocumentView) => {
        const { doc, editorText } = store.state.insert;
        return view === 'list'
          ? doc?.generateObject()
          : (
              await parseInsertDocument(view, editorText ?? '')
            ).generateObject();
      };

      const switchTo = async (view: InsertDocumentView) => {
        const listener = waitForState(store, (state) => {
          expect(state).to.have.nested.property('insert.insertView', view);
        });
        void store.toggleInsertDocumentView(view);
        await listener;
        expect(await currentObject(view)).to.deep.equal(complexDoc);
      };

      expect(store.state.insert.insertView).to.equal('shell');
      expect(await currentObject('shell')).to.deep.equal(complexDoc);

      await switchTo('json');
      await switchTo('list');
      await switchTo('shell');
      await switchTo('list');
      await switchTo('json');
      await switchTo('shell');
    });

    it('keeps the dialog closed when it is closed while switching views', async function () {
      const switching = store.toggleInsertDocumentView('json');
      store.closeInsertDocumentDialog();
      await switching;

      expect(store.state.insert.isOpen).to.equal(false);
    });

    it('keeps the newer text when it is edited while switching views', async function () {
      const switching = store.toggleInsertDocumentView('json');
      store.updateInsertDocText('{ bar: 2 }');
      await switching;

      expect(store.state.insert.editorText).to.equal('{ bar: 2 }');
      expect(store.state.insert.insertView).to.equal('shell');
    });

    it('keeps the latest view when an earlier switch finishes after it was requested', async function () {
      const conversions: {
        to: InsertDocumentView;
        resolve: () => void;
      }[] = [];
      const convert = store.convertInsertDocument.bind(store);
      sinon
        .stub(store, 'convertInsertDocument')
        .callsFake(async (from, to, doc, editorText) => {
          await new Promise<void>((resolve) =>
            conversions.push({ to, resolve })
          );
          return convert(from, to, doc, editorText);
        });

      const toJSON = store.toggleInsertDocumentView('json');
      const toList = store.toggleInsertDocumentView('list');
      expect(conversions.map(({ to }) => to)).to.deep.equal(['json', 'list']);

      conversions[0].resolve();
      await toJSON;
      expect(store.state.insert.insertView).to.equal('shell');

      conversions[1].resolve();
      await toList;
      expect(store.state.insert.insertView).to.equal('list');
      expect(store.state.insert.doc?.generateObject()).to.deep.equal({
        foo: new Int32(1),
      });
    });
  });

  describe('#parseInsertDocument', function () {
    it('parses a shell document literal', async function () {
      expect(
        (await parseInsertDocument('shell', '{ foo: 1 }')).generateObject()
      ).to.deep.equal({ foo: new Int32(1) });
    });

    for (const text of [
      'new Date()',
      '/foo/',
      'new ObjectId("64eff8f8f8f8f8f8f8f8f8f8")',
    ]) {
      it(`rejects the object-valued shell expression ${text}`, async function () {
        await expect(parseInsertDocument('shell', text)).to.be.rejectedWith(
          'The provided definition is not a valid document.'
        );
      });
    }

    it('rejects object-valued shell expressions in the array case', async function () {
      await expect(
        parseInsertDocumentArray('shell', '[{ foo: 1 }, new Date()]')
      ).to.be.rejectedWith('The provided definition is not a valid document.');
    });
  });

  describe('#removeDocument', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    context('when there is no error', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
        store.state.count = 1;
        store.state.end = 1;
      });

      it('deletes the document from the collection', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.docs!.length).to.equal(0);
          expect(state.count).to.equal(0);
          expect(state.end).to.equal(0);
        });

        void store.removeDocument(hadronDoc);

        await listener;
      });
    });

    context('when the _id is null', function () {
      const doc = { _id: null, name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
        store.state.count = 1;
        store.state.end = 1;
      });

      it('deletes the document from the collection', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.docs!.length).to.equal(0);
          expect(state.count).to.equal(0);
          expect(state.end).to.equal(0);
        });

        void store.removeDocument(hadronDoc);

        await listener;
      });
    });

    context('when the count is null', function () {
      const doc = { _id: null, name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
        store.state.count = null;
        store.state.end = 1;
      });

      it('keeps the count as null after the delete', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.docs!.length).to.equal(0);
          expect(state.count).to.equal(null);
          expect(state.end).to.equal(0);
        });

        void store.removeDocument(hadronDoc);

        await listener;
      });
    });

    context('when the deletion errors', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        sinon
          .stub(dataService, 'deleteOne')
          .rejects({ message: 'error happened' });
      });

      it('sets the error for the document', function (done) {
        hadronDoc.on(DocumentEvents.RemoveError, ({ message }) => {
          expect(message).to.equal('error happened');
          done();
        });

        void store.removeDocument(hadronDoc);
      });
    });
  });

  describe('#updateDocument', function () {
    let store: CrudStore;

    beforeEach(async function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
      await dataService.insertOne('compass-crud.test', {
        _id: 'testing',
        name: 'Depeche Mode',
      });
    });

    afterEach(function () {
      return dataService.deleteMany('compass-crud.test', {});
    });

    context('when there is no error', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
        hadronDoc.elements.at(1)?.rename('new name');
      });

      it('replaces the document in the list', function (done) {
        const unsubscribe = store.listen((state: CrudState) => {
          expect(state.docs![0]).to.not.equal(hadronDoc);
          expect(state.docs![0].elements.at(1)!.key === 'new name');
          unsubscribe();
          done();
        }, store);

        hadronDoc.on(DocumentEvents.UpdateBlocked, () => {
          done(new Error("Didn't expect update to be blocked."));
        });

        hadronDoc.on(DocumentEvents.UpdateError, (errorMessage) => {
          done(
            new Error(
              `Didn't expect update to error. Errored with message: ${errorMessage}`
            )
          );
        });

        void store.updateDocument(hadronDoc);
      });
    });

    context('when a new field is added and there is no error', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
        hadronDoc.insertAfter(
          hadronDoc.elements.at(1)!,
          'new field',
          'new field value'
        );
      });

      it('updates the document in the list', function (done) {
        const unsubscribe = store.listen((state: CrudState) => {
          expect(state.docs![0]).to.not.equal(hadronDoc);
          expect(state.docs![0]).to.have.property('elements');
          expect(state.docs![0].elements.at(2)!.key).to.equal('new field');
          unsubscribe();
          // Ensure we have enough time for update-blocked or update-error to be called.
          setTimeout(() => done(), 100);
        }, store);

        hadronDoc.on(DocumentEvents.UpdateBlocked, () => {
          done(new Error("Didn't expect update to be blocked."));
        });

        hadronDoc.on(DocumentEvents.UpdateError, (errorMessage) => {
          done(
            new Error(
              `Didn't expect update to error. Errored with message: ${errorMessage}`
            )
          );
        });

        void store.updateDocument(hadronDoc);
      });
    });

    context('when there is no update to make', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        sinon
          .stub(dataService, 'findOneAndUpdate')
          .throws({ message: 'error happened' });
      });

      it('sets the error for the document', function (done) {
        hadronDoc.on(DocumentEvents.UpdateError, ({ message }) => {
          expect(message).to.equal(
            'Unable to update, no changes have been made.'
          );
          done();
        });

        void store.updateDocument(hadronDoc);
      });
    });

    context('when the update errors', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        hadronDoc.elements.at(1)?.rename('new name');
        sinon
          .stub(dataService, 'findOneAndUpdate')
          .throws({ message: 'error happened' });
      });

      it('sets the error for the document', function (done) {
        hadronDoc.on(DocumentEvents.UpdateError, ({ message }) => {
          expect(message).to.equal('error happened');
          done();
        });

        void store.updateDocument(hadronDoc);
      });
    });

    context('when the update fails', function () {
      const doc = { _id: 'testing', name: 'Beach Sand' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        hadronDoc.elements.at(1)?.rename('new name');
        sinon.stub(dataService, 'findOneAndUpdate').resolves(null);
      });

      it('sets the update blocked for the document', function (done) {
        hadronDoc.on(DocumentEvents.UpdateBlocked, () => {
          done();
        });

        void store.updateDocument(hadronDoc);
      });
    });

    context('when update is called on an edited doc', function () {
      const doc = { _id: 'testing', name: 'Beach Sand' };
      const hadronDoc = new HadronDocument(doc);
      let stub: sinon.SinonStub;

      beforeEach(function () {
        hadronDoc.get('name')?.edit('Desert Sand');
        stub = sinon
          .stub(dataService, 'findOneAndUpdate')
          .resolves({} as WithId<Document>);
      });

      it('has the original value for the edited value in the query', async function () {
        await store.updateDocument(hadronDoc);

        expect(stub.getCall(0).args[1]).to.deep.equal({
          _id: 'testing',
          name: 'Beach Sand',
        });
        expect(stub.getCall(0).args[2]).to.deep.equal({
          $set: {
            name: 'Desert Sand',
          },
        });
      });
    });

    context(
      'when update is called on an edited doc in sharded collection',
      function () {
        const doc = { _id: 'testing', name: 'Beach Sand', yes: 'no' };
        const hadronDoc = new HadronDocument(doc);
        let stub: sinon.SinonStub;

        beforeEach(function () {
          store.state.shardKeys = { yes: 1 };
          hadronDoc.get('name')?.edit('Desert Sand');
          stub = sinon
            .stub(dataService, 'findOneAndUpdate')
            .resolves({} as WithId<Document>);
        });

        afterEach(function () {
          store.state.shardKeys = null;
        });

        it('has the shard key in the query', async function () {
          await store.updateDocument(hadronDoc);

          expect(stub.getCall(0).args[1]).to.deep.equal({
            _id: 'testing',
            name: 'Beach Sand',
            yes: 'no',
          });
          expect(stub.getCall(0).args[2]).to.deep.equal({
            $set: {
              name: 'Desert Sand',
            },
          });
        });
      }
    );

    context('when passed an invalid document', function () {
      it('should emit an error to the state', function (done) {
        const doc = { _id: 'testing', name: 'Beach Sand' };
        const invalidHadronDoc = new HadronDocument(doc);
        (invalidHadronDoc as any).getId = null;

        invalidHadronDoc.on(DocumentEvents.UpdateError, ({ message }) => {
          expect(message).to.equal(
            'An error occured when attempting to update the document: this.getId is not a function'
          );

          done();
        });

        void store.updateDocument(invalidHadronDoc);
      });
    });

    context(
      'when csfle is enabled and the data-service says that updating would be unsafe',
      function () {
        const doc = { _id: 'testing', name: 'Beach Sand' };
        const hadronDoc = new HadronDocument(doc);
        let findOneAndReplaceStub: sinon.SinonStub;
        let findOneAndUpdateStub: sinon.SinonStub;
        let isUpdateAllowedStub: sinon.SinonStub;

        beforeEach(function () {
          hadronDoc.get('name')?.edit('Desert Sand');
          findOneAndReplaceStub = sinon
            .stub(dataService, 'findOneAndReplace')
            .resolves({} as WithId<Document>);
          findOneAndUpdateStub = sinon
            .stub(dataService, 'findOneAndUpdate')
            .resolves({} as WithId<Document>);
          isUpdateAllowedStub = sinon.stub().resolves(false);
          sinon.stub(dataService, 'getCSFLEMode').returns('enabled');
          sinon
            .stub(dataService, 'isUpdateAllowed')
            .callsFake(isUpdateAllowedStub);
        });

        it('rejects the update and emits update-error', async function () {
          const updateErrorEvent = onceDocumentEvent(
            hadronDoc,
            DocumentEvents.UpdateError
          );

          await store.updateDocument(hadronDoc);
          expect((await updateErrorEvent)[0]).to.match(/Update blocked/);

          expect(findOneAndReplaceStub).to.not.have.been.called;
          expect(findOneAndUpdateStub).to.not.have.been.called;
          expect(isUpdateAllowedStub).to.have.been.calledWith(
            'compass-crud.test',
            doc
          );
        });
      }
    );
  });

  describe('#bulkUpdateModal', function () {
    let store: CrudStore;

    beforeEach(async function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
      await dataService.insertOne('compass-crud.test', { name: 'testing' });
    });

    afterEach(function () {
      return dataService.deleteMany('compass-crud.test', {});
    });

    it('opens the bulk update dialog with a proper initialised state', async function () {
      void store.openBulkUpdateModal();

      await waitForState(store, (state) => {
        expect(state.bulkUpdate.isValidating).to.equal(false);
      });

      const bulkUpdate = store.state.bulkUpdate;

      delete bulkUpdate.preview.changes[0].before._id;
      delete bulkUpdate.preview.changes[0].after._id;

      expect(bulkUpdate).to.deep.equal({
        isOpen: true,
        preview: {
          changes: [
            {
              before: {
                name: 'testing',
              },
              after: {
                name: 'testing',
              },
            },
          ],
        },
        previewAbortController: undefined,
        isValidating: false,
        serverError: undefined,
        syntaxError: undefined,
        updateText: '{\n  $set: {\n\n  },\n}',
      });
    });

    it('closes the bulk dialog keeping previous state', async function () {
      void store.openBulkUpdateModal();
      void store.openBulkUpdateModal();

      await waitForState(store, (state) => {
        expect(state.bulkUpdate.isValidating).to.equal(false);
      });

      store.closeBulkUpdateModal();

      const bulkUpdate = store.state.bulkUpdate;

      delete bulkUpdate.preview.changes[0].before._id;
      delete bulkUpdate.preview.changes[0].after._id;

      expect(bulkUpdate).to.deep.equal({
        isOpen: false,
        preview: {
          changes: [
            {
              before: {
                name: 'testing',
              },
              after: {
                name: 'testing',
              },
            },
          ],
        },
        previewAbortController: undefined,
        isValidating: false,
        serverError: undefined,
        syntaxError: undefined,
        updateText: '{\n  $set: {\n\n  },\n}',
      });
    });
  });

  describe('favourited bulk update queries coming from My Queries', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin({
        query: {
          update: {
            $set: {
              foo: 1,
            },
          },
        },
      });
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    it('opens the bulk update modal if there is an initial options.query.update value', async function () {
      const listener = waitForState(store, (state) => {
        expect(state.bulkUpdate.isOpen).to.equal(true);
        expect(state.bulkUpdate.updateText).to.match(
          /{\s+\$set:\s+{\s+foo:\s+1\s+}\s+}/
        );
      });

      await listener;
    });
  });

  describe('#bulkDeleteDialog', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    it('opens the bulk dialog with a proper initialised state', function () {
      const hadronDoc = new HadronDocument({ a: 1 });
      store.state.docs = [hadronDoc];
      store.state.count = 1;

      store.openBulkDeleteDialog();

      const previews = store.state.bulkDelete.previews;

      // because we make a copy of the previews what comes out will not be the
      // same as what goes in so just check the previews separately
      expect(previews[0].doc.a).to.deep.equal(new Int32(1));

      expect(store.state.bulkDelete).to.deep.equal({
        previews,
        status: 'open',
        affected: 1,
      });
    });

    it('closes the bulk dialog keeping previous state', function () {
      const hadronDoc = new HadronDocument({ a: 1 });
      store.state.docs = [hadronDoc];
      store.state.count = 1;

      store.openBulkDeleteDialog();
      store.closeBulkDeleteDialog();

      const previews = store.state.bulkDelete.previews;

      // same comment as above
      expect(previews[0].doc.a).to.deep.equal(new Int32(1));

      expect(store.state.bulkDelete).to.deep.equal({
        previews,
        status: 'closed',
        affected: 1,
      });
    });

    it('triggers code export', function (done) {
      mockQueryBar.getLastAppliedQuery.returns({ filter: { query: 1 } });
      store.localAppRegistry.on(
        'open-query-export-to-language',
        (options, exportMode) => {
          expect(exportMode).to.equal('Delete Query');
          expect(options).to.deep.equal({ filter: '{\n  query: 1\n}' });

          done();
        }
      );

      store.openDeleteQueryExportToLanguageDialog();
    });
  });

  describe('#replaceDocument', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    context('when there is no error', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        store.state.docs = [hadronDoc];
      });

      it('replaces the document in the list', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.docs![0]).to.not.equal(hadronDoc);
        });

        void store.replaceDocument(hadronDoc);

        await listener;
      });
    });

    context('when the replace errors', function () {
      const doc = { _id: 'testing', name: 'Depeche Mode' };
      const hadronDoc = new HadronDocument(doc);

      beforeEach(function () {
        sinon
          .stub(dataService, 'findOneAndReplace')
          .rejects({ message: 'error happened' });
      });

      it('sets the error for the document', function (done) {
        hadronDoc.on(DocumentEvents.UpdateError, ({ message }) => {
          expect(message).to.equal('error happened');
          done();
        });

        void store.replaceDocument(hadronDoc);
      });
    });

    context('when replace is called on an edited doc', function () {
      const doc = { _id: 'testing', name: 'Beach Sand' };
      const hadronDoc = new HadronDocument(doc);
      let stub: sinon.SinonStub;

      beforeEach(function () {
        hadronDoc.get('name')?.edit('Desert Sand');
        stub = sinon
          .stub(dataService, 'findOneAndReplace')
          .resolves({} as WithId<Document>);
      });

      it('has the original value for the edited value in the query', async function () {
        await store.replaceDocument(hadronDoc);

        expect(stub.getCall(0).args[2]).to.deep.equal({
          _id: 'testing',
          name: 'Desert Sand',
        });
      });
    });

    context(
      'when update is called on an edited doc in sharded collection',
      function () {
        const doc = { _id: 'testing', name: 'Beach Sand', yes: 'no' };
        const hadronDoc = new HadronDocument(doc);
        let stub: sinon.SinonStub;

        beforeEach(function () {
          store.state.shardKeys = { yes: 1 };
          hadronDoc.get('name')?.edit('Desert Sand');
          stub = sinon
            .stub(dataService, 'findOneAndReplace')
            .resolves({} as WithId<Document>);
        });

        afterEach(function () {
          store.state.shardKeys = null;
        });

        it('has the shard key in the query', async function () {
          await store.replaceDocument(hadronDoc);

          expect(stub.getCall(0).args[1]).to.deep.equal({
            _id: 'testing',
            yes: 'no',
          });
          expect(stub.getCall(0).args[2]).to.deep.equal({
            _id: 'testing',
            name: 'Desert Sand',
            yes: 'no',
          });
        });
      }
    );

    context(
      'when csfle is enabled and the data-service says that updating would be unsafe',
      function () {
        const doc = { _id: 'testing', name: 'Beach Sand' };
        const hadronDoc = new HadronDocument(doc);
        let findOneAndReplaceStub: sinon.SinonStub;
        let findOneAndUpdateStub: sinon.SinonStub;
        let isUpdateAllowedStub: sinon.SinonStub;

        beforeEach(function () {
          hadronDoc.get('name')?.edit('Desert Sand');
          findOneAndReplaceStub = sinon
            .stub(dataService, 'findOneAndReplace')
            .resolves({} as WithId<Document>);
          findOneAndUpdateStub = sinon
            .stub(dataService, 'findOneAndUpdate')
            .resolves({} as WithId<Document>);
          isUpdateAllowedStub = sinon.stub().resolves(false);
          sinon.stub(dataService, 'getCSFLEMode').returns('enabled');
          sinon
            .stub(dataService, 'isUpdateAllowed')
            .callsFake(isUpdateAllowedStub);
        });

        it('rejects the update and emits update-error', async function () {
          const updateErrorEvent = onceDocumentEvent(
            hadronDoc,
            DocumentEvents.UpdateError
          );

          await store.replaceDocument(hadronDoc);
          expect((await updateErrorEvent)[0]).to.match(/Update blocked/);

          expect(findOneAndReplaceStub).to.not.have.been.called;
          expect(findOneAndUpdateStub).to.not.have.been.called;
          expect(isUpdateAllowedStub).to.have.been.calledWith(
            'compass-crud.test',
            doc
          );
        });
      }
    );
  });

  describe('#insertOneDocument', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    context('when there is no error', function () {
      afterEach(function () {
        return dataService.deleteMany('compass-crud.test', {});
      });

      context('when the document matches the filter', function () {
        const doc = new HadronDocument({ name: 'testing' });

        it('inserts the document', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(1);
            expect(state.count).to.equal(1);
            expect(state.end).to.equal(1);
            expect(state.insert.doc).to.equal(null);
            expect(state.insert.editorText).to.equal(null);
            expect(state.insert.isOpen).to.equal(false);
            expect(state.insert.insertView).to.equal('shell');
            expect(state.insert.error).to.equal(undefined);
          });

          store.state.insert.insertView = 'list';
          store.state.insert.doc = doc;
          void store.insertDocument();

          await listener;
        });
      });

      context('when the document does not match the filter', function () {
        const doc = new HadronDocument({ name: 'testing' });

        beforeEach(function () {
          store.state.insert.insertView = 'list';
          store.state.insert.doc = doc;
          mockQueryBar.getLastAppliedQuery.returns({
            filter: { name: 'something' },
          });
        });

        it('inserts the document but does not add to the list', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.insert.doc).to.equal(null);
            expect(state.insert.editorText).to.equal(null);
            expect(state.insert.isOpen).to.equal(false);
            expect(state.insert.insertView).to.equal('shell');
            expect(state.insert.error).to.equal(undefined);
          });

          void store.insertDocument();

          await listener;
        });
      });

      context('when the document has invalid bson', function () {
        // this is invalid ObjectId
        const editorText = '{"_id": {"$oid": ""}}';
        const hadronDoc = new HadronDocument({});

        beforeEach(function () {
          store.state.insert.insertView = 'json';
          store.state.insert.doc = hadronDoc;
          store.state.insert.editorText = editorText;
          store.state.count = 0;
        });

        it('does not insert the document and sets the error', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.insert.doc).to.deep.equal(hadronDoc);
            expect(state.insert.editorText).to.equal(editorText);
            expect(state.insert.isOpen).to.equal(true);
            expect(state.insert.insertView).to.equal('json');
            expect(state.insert.error).to.exist;
            expect(state.insert.error!.message).to.not.be.empty;
            expect(state.insert.mode).to.equal('error');
          });

          void store.insertDocument();

          await listener;
        });
      });
    });

    context('when there is an error', function () {
      context('when it is a json mode', function () {
        const hadronDoc = new HadronDocument({});
        // this should be invalid according to the validation rules
        const editorText = '{ "status": "testing" }';

        beforeEach(function () {
          store.state.insert.insertView = 'json';
          store.state.insert.doc = hadronDoc;
          store.state.insert.editorText = editorText;
          store.state.count = 0;
        });

        afterEach(function () {
          return dataService.deleteMany('compass-crud.test', {});
        });

        it('does not insert the document', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.insert.doc).to.deep.equal(hadronDoc);
            expect(state.insert.editorText).to.equal(editorText);
            expect(state.insert.isOpen).to.equal(true);
            expect(state.insert.insertView).to.equal('json');
            expect(state.insert.error).to.exist;
            expect(state.insert.error!.message).to.not.be.empty;
          });

          void store.insertDocument();

          await listener;
        });
      });

      context('when it is not a json mode', function () {
        const doc = new HadronDocument({ status: 'testing' });
        const editorText = '';

        beforeEach(function () {
          store.state.insert.doc = doc;
          store.state.insert.editorText = editorText;
          store.state.count = 0;
        });

        afterEach(function () {
          return dataService.deleteMany('compass-crud.test', {});
        });

        it('does not insert the document', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.insert.doc).to.equal(doc);
            expect(state.insert.editorText).to.equal(editorText);
            expect(state.insert.isOpen).to.equal(true);
            expect(state.insert.insertView).to.equal('shell');
            expect(state.insert.error).to.exist;
            expect(state.insert.error!.message).to.not.be.empty;
          });

          store.state.insert.doc = doc;
          void store.insertDocument();

          await listener;
        });
      });

      context('when it is a validation error', function () {
        const hadronDoc = new HadronDocument({});
        // this should be invalid according to the validation rules
        const editorText = '{ "status": "testing" }';

        beforeEach(function () {
          store.state.insert.insertView = 'json';
          store.state.insert.doc = hadronDoc;
          store.state.insert.editorText = editorText;
          store.state.count = 0;
        });

        afterEach(async function () {
          await dataService.deleteMany('compass-crud.test', {});
        });

        it('does not insert the document', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.insert.doc).to.deep.equal(hadronDoc);
            expect(state.insert.editorText).to.equal(editorText);
            expect(state.insert.isOpen).to.equal(true);
            expect(state.insert.insertView).to.equal('json');
            expect(state.insert.error).to.exist;
            expect(state.insert.error!.message).to.not.be.empty;
            expect(state.insert.error!.info).not.to.be.empty;
          });

          void store.insertDocument();

          await listener;
        });
      });
    });
  });

  describe('#insertManyDocuments', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    context('when there is no error', function () {
      afterEach(function () {
        return dataService.deleteMany('compass-crud.test', {});
      });

      context('when the documents match the filter', function () {
        const docs =
          '[ { "name": "Chashu", "type": "Norwegian Forest" }, { "name": "Rey", "type": "Viszla" } ]';

        it('inserts the document', async function () {
          const resultId = store.state.resultId;

          const listener = waitForStates(store, [
            (state) => {
              // after it inserted it will reset the insert state and start
              // refreshing the documents
              expect(state.insert.doc).to.equal(null);
              expect(state.insert.editorText).to.equal(null);
              expect(state.insert.isOpen).to.equal(false);
              expect(state.insert.insertView).to.equal('shell');
              expect(state.insert.error).to.equal(undefined);

              expect(state.status).to.equal('fetching');
              expect(state.abortController).to.not.be.null;
              expect(state.error).to.be.null;
            },
            (state) => {
              // after it refreshed the documents it will update the store again
              expect(state.error).to.equal(null);
              expect(state.docs!.length).to.equal(2);
              expect(state.count).to.equal(2);
              expect(state.end).to.equal(2);

              // this is fetchedInitial because there's no filter/projection/collation
              expect(state.status).to.equal('fetchedInitial');
              expect(state.error).to.be.null;
              expect(state.docs).to.have.lengthOf(2);
              expect(state.count).to.equal(2);
              expect(state.page).to.equal(0);
              expect(state.start).to.equal(1);
              expect(state.end).to.equal(2);
              expect(state.table).to.deep.equal({
                doc: null,
                editParams: null,
                path: [],
                types: [],
              });
              expect(state.shardKeys).to.deep.equal({});

              expect(state.abortController).to.be.null;
              expect(state.resultId).to.not.equal(resultId);
            },
          ]);

          store.state.insert.editorText = docs;
          void store.insertMany();

          await listener;
        });
      });

      context('when none of the documents match the filter', function () {
        const docs =
          '[ { "name": "Chashu", "type": "Norwegian Forest" }, { "name": "Rey", "type": "Viszla" } ]';

        beforeEach(function () {
          mockQueryBar.getLastAppliedQuery.returns({
            filter: { name: 'something' },
          });
        });

        it('inserts both documents but does not add to the list', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.docs!.length).to.equal(0);
            expect(state.count).to.equal(0);
            expect(state.end).to.equal(0);
            expect(state.insert.doc).to.equal(null);
            expect(state.insert.editorText).to.equal(null);
            expect(state.insert.isOpen).to.equal(false);
            expect(state.insert.insertView).to.equal('shell');
            expect(state.insert.error).to.equal(undefined);
          });

          store.state.insert.editorText = docs;
          void store.insertMany();

          await listener;
        });
      });

      context('when only one of the documents match the filter', function () {
        const docs =
          '[ { "name": "Chashu", "type": "Norwegian Forest" }, { "name": "Rey", "type": "Viszla" } ]';

        beforeEach(function () {
          mockQueryBar.getLastAppliedQuery.returns({ filter: { name: 'Rey' } });
        });

        it('inserts both documents but only adds the matching one to the list', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.error).to.be.null;
            expect(state.docs).to.have.lengthOf(1);
            expect(state.count).to.equal(1);
            expect(state.page).to.equal(0);
            expect(state.start).to.equal(1);
            expect(state.end).to.equal(1);
          });

          store.state.insert.editorText = docs;
          void store.insertMany();

          await listener;
        });
      });
    });

    context('when there is an error', function () {
      const docs =
        '[ { "name": "Chashu", "type": "Norwegian Forest", "status": "invalid" }, { "name": "Rey", "type": "Viszla" } ]';

      beforeEach(function () {
        store.state.insert.insertView = 'json';
        store.state.insert.editorText = JSON.stringify(docs);
        store.state.count = 0;
      });

      afterEach(function () {
        return dataService.deleteMany('compass-crud.test', {});
      });

      it('does not insert the document', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.docs!.length).to.equal(0);
          expect(state.count).to.equal(0);
          expect(state.insert.doc?.generateObject()).to.deep.equal({});
          expect(state.insert.editorText).to.deep.equal(docs);
          expect(state.insert.isOpen).to.equal(true);
          expect(state.insert.insertView).to.equal('json');
          expect(state.insert.error).to.not.be.null;
          expect(state.insert.error?.message).to.equal(
            'Document failed validation'
          );
        });

        store.state.insert.editorText = docs;
        void store.insertMany();

        await listener;
      });
    });
  });

  describe('#openInsertDocumentDialog', function () {
    const doc = { _id: 1, name: 'test' };
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    context('when clone is true', function () {
      it('removes _id from the document', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.doc!.elements.at(0)!.key).to.equal('name');
        });

        void store.openInsertDocumentDialog(doc, true);

        await listener;
      });
    });

    context('when clone is false', function () {
      it('does not remove _id from the document', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.doc!.elements.at(0)!.key).to.equal('_id');
        });

        void store.openInsertDocumentDialog(doc, false);

        await listener;
      });
    });

    context('with CSFLE connection', function () {
      let getCSFLEMode: sinon.SinonStub;
      let knownSchemaForCollection: sinon.SinonStub;
      let isUpdateAllowed: sinon.SinonStub;

      beforeEach(function () {
        knownSchemaForCollection = sinon.stub();
        isUpdateAllowed = sinon.stub();
        getCSFLEMode = sinon.stub(dataService, 'getCSFLEMode');
        sinon
          .stub(dataService, 'knownSchemaForCollection')
          .callsFake(knownSchemaForCollection);
        sinon.stub(dataService, 'isUpdateAllowed').callsFake(isUpdateAllowed);
      });

      afterEach(function () {
        sinon.restore();
      });

      it('does not set csfle state if csfle is unavailable', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.csfleState).to.deep.equal({ state: 'none' });
        });

        getCSFLEMode.returns('unavailable');

        void store.openInsertDocumentDialog(doc, false);

        await listener;

        expect(getCSFLEMode).to.have.been.calledOnce;
        expect(knownSchemaForCollection).not.have.been.called;
        expect(isUpdateAllowed).to.not.have.been.called;
      });

      it('sets csfle state appropiately if the collection has no known schema', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.csfleState).to.deep.equal({
            state: 'no-known-schema',
          });
        });

        getCSFLEMode.returns('enabled');
        knownSchemaForCollection.resolves({
          hasSchema: false,
          encryptedFields: { encryptedFields: [] },
        });

        void store.openInsertDocumentDialog(doc, false);

        await listener;

        expect(getCSFLEMode).to.have.been.calledOnce;
        expect(knownSchemaForCollection).to.have.been.calledWith(
          'compass-crud.test'
        );
        expect(isUpdateAllowed).to.not.have.been.called;
      });

      it('sets csfle state appropiately if cloned document does not fully match schema', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.csfleState).to.deep.equal({
            state: 'incomplete-schema-for-cloned-doc',
            encryptedFields: ['x'],
          });
        });

        getCSFLEMode.returns('enabled');
        knownSchemaForCollection.resolves({
          hasSchema: true,
          encryptedFields: { encryptedFields: [['x']] },
        });
        isUpdateAllowed.resolves(false);

        void store.openInsertDocumentDialog(doc, false);

        await listener;

        expect(getCSFLEMode).to.have.been.calledOnce;
        expect(knownSchemaForCollection).to.have.been.calledWith(
          'compass-crud.test'
        );
        expect(isUpdateAllowed).to.have.been.calledOnce;
      });

      it('sets csfle state appropiately if collection has full schema', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.csfleState).to.deep.equal({
            state: 'has-known-schema',
            encryptedFields: ['x'],
          });
        });

        getCSFLEMode.returns('enabled');
        knownSchemaForCollection.resolves({
          hasSchema: true,
          encryptedFields: { encryptedFields: [['x']] },
        });
        isUpdateAllowed.resolves(true);

        void store.openInsertDocumentDialog(doc, false);

        await listener;

        expect(getCSFLEMode).to.have.been.calledOnce;
        expect(knownSchemaForCollection).to.have.been.calledWith(
          'compass-crud.test'
        );
        expect(isUpdateAllowed).to.have.been.calledOnce;
      });

      it('sets csfle state appropiately if csfle is temporarily disabled', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.insert.csfleState).to.deep.equal({
            state: 'csfle-disabled',
          });
        });

        getCSFLEMode.returns('disabled');
        knownSchemaForCollection.resolves({
          hasSchema: true,
          encryptedFields: { encryptedFields: [['x']] },
        });
        isUpdateAllowed.resolves(true);

        void store.openInsertDocumentDialog(doc, false);

        await listener;

        expect(getCSFLEMode).to.have.been.calledOnce;
        expect(knownSchemaForCollection).to.not.have.been.called;
        expect(isUpdateAllowed).to.not.have.been.called;
      });
    });
  });

  describe('#drillDown', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    const doc = new HadronDocument({ field4: 'value' });
    const element = new Element('field3', 'value');
    const editParams = { colId: 1, rowIndex: 0 };

    it('sets the drill down state', async function () {
      const listener = waitForState(store, (state) => {
        expect(state.table.doc).to.deep.equal(doc);
        expect(state.table.path).to.deep.equal(['field3']);
        expect(state.table.types).to.deep.equal(['String']);
        expect(state.table.editParams).to.deep.equal(editParams);
      });

      store.drillDown(doc, element, editParams);

      await listener;
    });
  });

  describe('#pathChanged', function () {
    let store: CrudStore;

    beforeEach(function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    const path = ['field1', 'field2'];
    const types: TableHeaderType[] = ['Object', 'Array'];

    it('sets the path and types state', async function () {
      const listener = waitForState(store, (state) => {
        expect(state.table.path).to.deep.equal(path);
        expect(state.table.types).to.deep.equal(types);
      });

      store.pathChanged(path, types);

      await listener;
    });
  });

  describe('#viewChanged', function () {
    let store: CrudStore;
    let fakeLocalStorage: sinon.SinonStub;
    let fakeGetItem: (key: string) => string | null;
    let fakeSetItem: (key: string, value: string) => void;

    beforeEach(function () {
      const localStorageValues: Record<string, string> = Object.create(null);
      fakeGetItem = sinon.fake((key: string) => {
        return localStorageValues[key];
      });
      fakeSetItem = sinon.fake((key: string, value: any) => {
        localStorageValues[key] = value.toString();
      });

      fakeLocalStorage = sinon.stub(global, 'localStorage').value({
        getItem: fakeGetItem,
        setItem: fakeSetItem,
      });
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    afterEach(function () {
      fakeLocalStorage.restore();
    });

    it('sets the view', async function () {
      const listener = waitForState(store, (state) => {
        expect(state.view).to.equal('Table');
      });

      store.viewChanged('Table');

      await listener;
    });

    it('initializes the view from localStorage on store creation', function () {
      fakeSetItem(DOCUMENT_VIEW_STORAGE_KEY, 'JSON');
      deactivate?.();

      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();

      expect(store.state.view).to.equal('JSON');
    });

    it('sets the view and stores it in localStorage', async function () {
      let listener = waitForState(store, (state) => {
        expect(state.view).to.equal('Table');
        expect(fakeGetItem(DOCUMENT_VIEW_STORAGE_KEY)).to.equal('Table');
      });

      store.viewChanged('Table');

      await listener;

      listener = waitForState(store, (state) => {
        expect(state.view).to.equal('JSON');
        expect(fakeGetItem(DOCUMENT_VIEW_STORAGE_KEY)).to.equal('JSON');
      });

      store.viewChanged('JSON');

      await listener;
    });
  });

  describe('#refreshDocuments', function () {
    context('when there is no shard key', function () {
      let store: CrudStore;

      beforeEach(async function () {
        const plugin = activatePlugin();
        store = plugin.store;
        deactivate = () => plugin.deactivate();
        await dataService.insertOne('compass-crud.test', { name: 'testing1' });
        await dataService.insertOne('compass-crud.test', { name: 'testing2' });
      });

      afterEach(function () {
        return dataService.deleteMany('compass-crud.test', {});
      });

      context('when there is no error', function () {
        it('resets the documents to the first page', async function () {
          const listener = waitForStates(store, [
            (state) => {
              expect(state.debouncingLoad).to.equal(true);
              expect(state.count).to.equal(null);
            },

            (state) => {
              expect(state.error).to.equal(null);
              expect(state.docs).to.have.length(2);
              expect(state.docs![0].doc.name).to.equal('testing1');
              expect(state.debouncingLoad).to.equal(false);
              expect(state.count).to.equal(2);
              expect(state.start).to.equal(1);
              expect(state.shardKeys).to.deep.equal({});
            },
          ]);

          void store.refreshDocuments();

          await listener;
        });

        it('uses the sort order from preferences', async function () {
          await preferences.savePreferences({
            defaultSortOrder: '{ _id: -1 }',
          });
          const listener = waitForStates(store, [
            (state) => {
              expect(state.debouncingLoad).to.equal(true);
              expect(state.count).to.equal(null);
            },

            (state) => {
              expect(state.error).to.equal(null);
              expect(state.docs).to.have.length(2);
              expect(state.docs![0].doc.name).to.equal('testing2');
              expect(state.debouncingLoad).to.equal(false);
              expect(state.count).to.equal(2);
              expect(state.start).to.equal(1);
              expect(state.shardKeys).to.deep.equal({});
            },
          ]);

          void store.refreshDocuments();

          await listener;
        });

        it('fetches only once when refreshed twice with a default sort order', async function () {
          await preferences.savePreferences({
            defaultSortOrder: '{ _id: -1 }',
          });
          const findSpy = sinon.spy(store.dataService, 'find');

          await Promise.all([
            store.refreshDocuments(),
            store.refreshDocuments(),
          ]);

          // Shard key lookup also uses find, so only count document fetches
          const documentFetches = findSpy
            .getCalls()
            .filter((call) => call.args[0] === 'compass-crud.test');
          expect(documentFetches).to.have.length(1);
        });

        it('does not fetch when cancelled while validating the default sort order', async function () {
          await preferences.savePreferences({
            defaultSortOrder: '{ _id: -1 }',
          });
          const findSpy = sinon.spy(store.dataService, 'find');

          const refreshing = store.refreshDocuments();
          store.cancelOperation();
          await refreshing;

          expect(findSpy).to.not.have.been.called;
          expect(store.state.status).to.equal('error');
          expect(store.state.error?.message).to.equal(
            'This operation was aborted'
          );
        });

        it('emits documents-refreshed event on the global app registry', async function () {
          let emittedPayload: any = null;
          let emittedExtra: any = null;
          globalAppRegistry.on(
            'documents-refreshed',
            (payload: any, extra: any) => {
              emittedPayload = payload;
              emittedExtra = extra;
            }
          );

          const listener = waitForState(store, (state) => {
            expect(state.docs).to.have.length(2);
            expect(state.count).to.equal(2);
          });

          void store.refreshDocuments();

          await listener;

          expect(emittedPayload).to.deep.include({
            ns: 'compass-crud.test',
          });
          expect(emittedExtra).to.have.property('connectionId');
        });
      });

      context('when there is an error', function () {
        beforeEach(function () {
          mockQueryBar.getLastAppliedQuery.returns({
            filter: { $iamnotanoperator: 1 },
          });
        });

        afterEach(function () {
          mockQueryBar.getLastAppliedQuery.returns({ filter: {} });
        });

        it('resets the documents to the first page', async function () {
          const listener = waitForState(store, (state) => {
            expect(state.error).to.not.equal(null);
            expect(state.docs).to.have.length(0);
            expect(state.count).to.equal(null);
            expect(state.start).to.equal(0);
          });

          void store.refreshDocuments();

          await listener;
        });
      });
    });

    context('when there is a shard key', function () {
      let store: CrudStore;
      beforeEach(async function () {
        const plugin = activatePlugin();
        store = plugin.store;
        deactivate = () => plugin.deactivate();
        await dataService.insertOne('config.collections', {
          _id: 'compass-crud.test',
          key: { a: 1 },
        });
      });

      afterEach(function () {
        return dataService.deleteMany('config.collections', {
          _id: 'compass-crud.test',
        } as any);
      });

      it('looks up the shard keys', async function () {
        const listener = waitForState(store, (state) => {
          expect(state.error).to.equal(null);
          expect(state.shardKeys).to.deep.equal({ a: 1 });
        });

        void store.refreshDocuments();

        await listener;
      });
    });

    context('when the collection is a timeseries', function () {
      let store: CrudStore;

      beforeEach(async function () {
        if (!satisfies(cluster().serverVersion, '>= 5.0.0')) {
          return this.skip();
        }
        const plugin = activatePlugin({ isTimeSeries: true });
        store = plugin.store;
        deactivate = () => plugin.deactivate();

        try {
          await dataService.dropCollection('compass-crud.timeseries');
        } catch {
          // noop
        }

        await dataService.createCollection('compass-crud.timeseries', {
          timeseries: { timeField: 'timestamp ' },
        });
      });

      it('does not specify the _id_ index as hint', async function () {
        const spy = sinon.spy(dataService, 'aggregate');
        const listener = waitForState(store, (state) => {
          expect(state.count).to.equal(0);
        });

        void store.refreshDocuments();

        await listener;

        // the count should be the only aggregate we ran
        expect(spy.callCount).to.equal(1);
        const opts = spy.args[0][2];
        expect(opts?.hint).to.not.exist;
      });
    });

    context('when cancelling the operation', function () {
      let store: CrudStore;

      beforeEach(function () {
        const plugin = activatePlugin();
        store = plugin.store;
        deactivate = () => plugin.deactivate();
      });

      it('aborts the queries', async function () {
        // Fetching is published before the queries start, so cancel from
        // inside the count aggregate to make sure we abort in-flight queries
        const aggregate = dataService.aggregate.bind(dataService);
        const spy = sinon
          .stub(dataService, 'aggregate')
          .callsFake((...args: Parameters<DataService['aggregate']>) => {
            const result = aggregate(...args);
            store.cancelOperation();
            return result;
          });

        const listener = waitForStates(store, [
          (state) => {
            expect(state.debouncingLoad).to.equal(true);
            expect(state.status).to.equal('fetching');
            expect(state.count).to.be.null;
            expect(state.loadingCount).to.be.true; // initially count is still loading
            expect(state.error).to.be.null;
            expect(state.abortController).to.not.be.null;
          },

          (state) => {
            // cancelOperation cleans up abortController
            expect(state.abortController).to.be.null;
          },

          (state) => {
            // the operation should fail
            expect(state.status).to.equal('error');
            expect(state.error!.message).to.equal('This operation was aborted');
            expect(state.abortController).to.be.null;
            expect(state.loadingCount).to.be.false; // eventually count loads
          },
        ]);

        void store.refreshDocuments();

        await listener;

        // the count should be the only aggregate we ran
        expect(spy.callCount).to.equal(1);
        const opts = spy.args[0][2];
        expect(opts?.hint).to.equal('_id_');
      });
    });
  });

  describe('#getPage', function () {
    let store: CrudStore;
    let findSpy: sinon.SinonSpy;

    beforeEach(async function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();

      findSpy = sinon.spy(store.dataService, 'find');

      const docs = [...Array(1000).keys()].map((i) => ({ i }));
      await dataService.insertMany('compass-crud.test', docs);
    });

    afterEach(function () {
      return dataService.deleteMany('compass-crud.test', {});
    });

    it('does nothing for negative page numbers', async function () {
      await store.getPage(-1);
      expect(findSpy.called).to.be.false;
    });

    it('does nothing if documents are already being fetched', async function () {
      store.state.status = 'fetching';
      await store.getPage(1);
      expect(findSpy.called).to.be.false;
    });

    it('does nothing if the page being requested is past the end', async function () {
      mockQueryBar.getLastAppliedQuery.returns({ limit: 25 });
      await store.getPage(1); // there is only one page of 25
      expect(findSpy.called).to.be.false;
    });

    it('does not ask for documents past the end', async function () {
      mockQueryBar.getLastAppliedQuery.returns({ limit: 26 });
      await store.getPage(1); // there is only one page of 25
      expect(findSpy.called).to.be.true;
      const opts = findSpy.args[0][2];
      // the second page should only have 1 due to the limit
      expect(opts.limit).to.equal(1);
    });

    it('sets status fetchedPagination if it succeeds with no filter', async function () {
      await store.getPage(1); // there is only one page of 25
      expect(findSpy.called).to.be.true;
      expect(store.state.status).to.equal('fetchedPagination');
    });

    it('sets status fetchedPagination if it succeeds with a filter', async function () {
      mockQueryBar.getLastAppliedQuery.returns({ filter: { i: { $gt: 1 } } });
      await store.getPage(1); // there is only one page of 25
      expect(findSpy.called).to.be.true;
      expect(store.state.status).to.equal('fetchedPagination');
    });

    it('sets status error if it fails', async function () {
      // remove the spy and replace it with a stub
      findSpy.restore();
      const findStub = sinon
        .stub(store.dataService, 'find')
        .rejects(new Error('This is a fake error.'));

      expect(store.state.abortController).to.be.null;

      const promise = store.getPage(1);
      expect(store.state.abortController).to.not.be.null;

      await promise;
      expect(store.state.error).to.have.property(
        'message',
        'This is a fake error.'
      );

      expect(findStub.called).to.be.true;
    });

    it('allows the operation to be cancelled', async function () {
      expect(store.state.abortController).to.be.null;

      const promise = store.getPage(1);
      expect(store.state.abortController).to.not.be.null;

      store.cancelOperation();
      expect(store.state.abortController).to.be.null;
      expect(store.state.error).to.be.null;

      await promise;
      expect(store.state.error).to.have.property(
        'message',
        'This operation was aborted'
      );

      expect(findSpy.called).to.be.true;
    });
  });

  describe.skip('default query for view with own sort order', function () {
    let store: CrudStore;

    beforeEach(async function () {
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
      await dataService.insertMany('compass-crud.test', [
        { _id: '001', cat: 'nori' },
        { _id: '002', cat: 'chashu' },
        { _id: '003', cat: 'amy' },
        { _id: '004', cat: 'pia' },
      ]);
      await dataService.createView(
        'testview',
        'compass-crud.test',
        [{ $sort: { cat: 1 } }],
        {}
      );
    });

    afterEach(async function () {
      await dataService.deleteMany('compass-crud.test', {});
      await dataService.dropCollection('compass-crud.testview');
    });

    it('returns documents in view order', async function () {
      const listener = waitForState(store, (state) => {
        expect(state.docs).to.have.lengthOf(4);
        expect(state.docs!.map((doc) => doc.generateObject())).to.deep.equal([
          { _id: '003', cat: 'amy' },
          { _id: '002', cat: 'chashu' },
          { _id: '001', cat: 'nori' },
          { _id: '004', cat: 'pia' },
        ]);
      });

      void store.refreshDocuments();

      await listener;
    });
  });

  describe('#findAndModifyWithFLEFallback', function () {
    let dataServiceStub: DataService;
    let findFake: sinon.SinonStub;
    let findOneAndReplaceFake: sinon.SinonStub;
    let findOneAndUpdateFake: sinon.SinonStub;
    let updateOneFake: sinon.SinonStub;
    let replaceOneFake: sinon.SinonStub;

    const updatedDocument = { _id: 1234, name: 'document_12345' };

    beforeEach(function () {
      findFake = sinon.stub();
      findOneAndReplaceFake = sinon.stub();
      findOneAndUpdateFake = sinon.stub();
      updateOneFake = sinon.stub();
      replaceOneFake = sinon.stub();
      dataServiceStub = {
        find: findFake,
        findOneAndReplace: findOneAndReplaceFake,
        findOneAndUpdate: findOneAndUpdateFake,
        updateOne: updateOneFake,
        replaceOne: replaceOneFake,
      } as unknown as DataService;
    });

    afterEach(function () {
      sinon.restore();
    });

    it('does the original findOneAndUpdate operation and nothing more if it succeeds', async function () {
      findFake.callsFake(() => Promise.resolve([]));
      findOneAndReplaceFake.resolves({});
      findOneAndUpdateFake.resolves(updatedDocument);
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'update'
      );
      expect(error).to.equal(undefined);
      expect(d).to.equal(updatedDocument);
      expect(findOneAndReplaceFake).to.have.callCount(0);
      expect(findOneAndUpdateFake).to.have.callCount(1);
      expect(findOneAndUpdateFake.firstCall.args[0]).to.equal(
        'compass-crud.test'
      );
      expect(findOneAndUpdateFake.firstCall.args[1]).to.deep.equal({
        _id: 1234,
      });
      expect(findOneAndUpdateFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
      expect(findOneAndUpdateFake.firstCall.args[3]).to.deep.equal({
        returnDocument: 'after',
        promoteValues: false,
      });
    });

    it('does the original findOneAndReplace operation and nothing more if it succeeds', async function () {
      findFake.callsFake(() => Promise.resolve([]));
      findOneAndReplaceFake.resolves(updatedDocument);
      findOneAndUpdateFake.resolves({});
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'replace'
      );
      expect(error).to.equal(undefined);
      expect(d).to.equal(updatedDocument);
      expect(findOneAndUpdateFake).to.have.callCount(0);
      expect(findOneAndReplaceFake).to.have.callCount(1);
      expect(findOneAndReplaceFake.firstCall.args[0]).to.equal(
        'compass-crud.test'
      );
      expect(findOneAndReplaceFake.firstCall.args[1]).to.deep.equal({
        _id: 1234,
      });
      expect(findOneAndReplaceFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
      expect(findOneAndReplaceFake.firstCall.args[3]).to.deep.equal({
        returnDocument: 'after',
        promoteValues: false,
      });
    });

    it('does the original findOneAndUpdate operation and nothing more if it fails with a non-FLE error', async function () {
      const err = new Error('failed');
      findFake.callsFake(() => Promise.resolve([]));
      findOneAndReplaceFake.resolves({});
      findOneAndUpdateFake.rejects(err);
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'update'
      );
      expect(error).to.equal(err);
      expect(d).to.equal(undefined);
      expect(findOneAndUpdateFake).to.have.callCount(1);
      expect(findOneAndUpdateFake.firstCall.args[0]).to.equal(
        'compass-crud.test'
      );
      expect(findOneAndUpdateFake.firstCall.args[1]).to.deep.equal({
        _id: 1234,
      });
      expect(findOneAndUpdateFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
      expect(findOneAndUpdateFake.firstCall.args[3]).to.deep.equal({
        returnDocument: 'after',
        promoteValues: false,
      });
    });

    it('does updateOne with FLE returnDocument: "after"', async function () {
      const err = Object.assign(new Error('failed'), { code: 6371402 });
      findFake.callsFake(() => Promise.resolve([updatedDocument]));
      findOneAndReplaceFake.resolves({});
      findOneAndUpdateFake.onCall(0).rejects(err);
      updateOneFake.onCall(0).resolves({});
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'update'
      );
      expect(error).to.equal(undefined);
      expect(d).to.deep.equal(updatedDocument);
      expect(findOneAndUpdateFake).to.have.callCount(1);

      expect(findOneAndUpdateFake.firstCall.args[0]).to.equal(
        'compass-crud.test'
      );
      expect(findOneAndUpdateFake.firstCall.args[1]).to.deep.equal({
        _id: 1234,
      });
      expect(findOneAndUpdateFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
      expect(findOneAndUpdateFake.firstCall.args[3]).to.deep.equal({
        returnDocument: 'after',
        promoteValues: false,
      });

      expect(updateOneFake.firstCall.args[0]).to.equal('compass-crud.test');
      expect(updateOneFake.firstCall.args[1]).to.deep.equal({
        _id: 1234,
      });
      expect(updateOneFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });

      expect(findFake).to.have.callCount(1);
      expect(findFake.firstCall.args[0]).to.equal('compass-crud.test');
      expect(findFake.firstCall.args[1]).to.deep.equal({ _id: 1234 });
      expect(findFake.firstCall.args[2]).to.deep.equal({
        promoteValues: false,
      });
    });

    it('returns the original error if the fallback find operation fails', async function () {
      const err = Object.assign(new Error('failed'), { code: 6371402 });
      findFake.yields(new Error('find failed'));
      findOneAndReplaceFake.resolves({});
      findOneAndUpdateFake.onCall(0).rejects(err);
      updateOneFake.onCall(0).resolves({});
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'update'
      );
      expect(error).to.equal(err);
      expect(d).to.equal(undefined);
      expect(findOneAndUpdateFake).to.have.callCount(1);
      expect(updateOneFake).to.have.callCount(1);
      expect(findFake).to.have.callCount(1);
    });

    it('calls updateOne if findOneAndUpdate returns the ShardKeyNotFound error', async function () {
      const err = Object.assign(
        new Error('Query for sharded findAndModify must contain the shard key'),
        { codeName: 'ShardKeyNotFound' }
      );
      findFake.callsFake(() => Promise.resolve([updatedDocument]));
      findOneAndReplaceFake.resolves({});
      findOneAndUpdateFake.rejects(err);
      updateOneFake.resolves(updatedDocument);
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'update'
      );
      expect(error).to.equal(undefined);
      expect(d).to.equal(updatedDocument);
      expect(findOneAndUpdateFake).to.have.callCount(1);
      expect(updateOneFake).to.have.callCount(1);
      expect(updateOneFake.firstCall.args[0]).to.equal('compass-crud.test');
      expect(updateOneFake.firstCall.args[1]).to.deep.equal({ _id: 1234 });
      expect(updateOneFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
    });

    it('calls replaceOne if findOneAndReplace returns the ShardKeyNotFound error', async function () {
      const err = Object.assign(
        new Error('Query for sharded findAndModify must contain the shard key'),
        { codeName: 'ShardKeyNotFound' }
      );
      findFake.callsFake(() => Promise.resolve([updatedDocument]));
      findOneAndReplaceFake.rejects(err);
      findOneAndUpdateFake.resolves({});
      replaceOneFake.resolves(updatedDocument);
      const [error, d] = await findAndModifyWithFLEFallback(
        dataServiceStub,
        'compass-crud.test',
        { _id: 1234 },
        { name: 'document_12345' },
        'replace'
      );
      expect(error).to.equal(undefined);
      expect(d).to.equal(updatedDocument);
      expect(findOneAndReplaceFake).to.have.callCount(1);
      expect(replaceOneFake).to.have.callCount(1);
      expect(replaceOneFake.firstCall.args[0]).to.equal('compass-crud.test');
      expect(replaceOneFake.firstCall.args[1]).to.deep.equal({ _id: 1234 });
      expect(replaceOneFake.firstCall.args[2]).to.deep.equal({
        name: 'document_12345',
      });
    });
  });

  describe('fetchDocuments', function () {
    const track = createNoopTrack();
    let findResult: unknown[] = [];
    let csfleMode = 'disabled';
    let find = sinon.stub().callsFake(() => {
      return Promise.resolve(findResult);
    });
    const dataService = {
      get find() {
        return find;
      },
      getCSFLEMode() {
        return csfleMode;
      },
    } as unknown as DataService;
    class MongoServerError extends Error {
      name = 'MongoServerError';
    }

    afterEach(function () {
      csfleMode = 'disabled';
      findResult = [];
      find = sinon.stub().callsFake(() => {
        return Promise.resolve(findResult);
      });
      find.resetHistory();
    });

    it('should call find with $bsonSize projection when mongodb version is >= 4.4, not connected to ADF and csfle is disabled', async function () {
      await fetchDocuments(dataService, track, '5.0.0', false, 'test.test', {});
      expect(find).to.have.been.calledOnce;
      expect(find.getCall(0))
        .to.have.nested.property('args.2.projection')
        .deep.eq({ _id: 0, __doc: '$$ROOT', __size: { $bsonSize: '$$ROOT' } });
    });

    it('should return hadron documents with size set if $bsonSize projection is supported', async function () {
      findResult = [{ __size: new Int32(42), __doc: { _id: 1 } }];
      const docs = await fetchDocuments(
        dataService,
        track,
        '4.0.0',
        false,
        'test.test',
        {}
      );
      expect(docs[0]).to.be.instanceOf(HadronDocument);
      expect(docs[0]).to.have.property('size', 42);
      expect(docs[0].getId()).to.have.property('value', 1);
    });

    it('should NOT call find with $bsonSize projection when mongodb version is < 4.4', async function () {
      await fetchDocuments(dataService, track, '4.0.0', false, 'test.test', {});
      expect(find).to.have.been.calledOnce;
      expect(find.getCall(0)).to.have.nested.property(
        'args.2.projection',
        undefined
      );
    });

    it('should NOT call find with $bsonSize projection when connected to ADF', async function () {
      await fetchDocuments(dataService, track, '5.0.0', true, 'test.test', {});
      expect(find).to.have.been.calledOnce;
      expect(find.getCall(0)).to.have.nested.property(
        'args.2.projection',
        undefined
      );
    });

    it('should NOT call find with $bsonSize projection when csfle is enabled', async function () {
      csfleMode = 'enabled';
      await fetchDocuments(dataService, track, '5.0.0', false, 'test.test', {});
      expect(find).to.have.been.calledOnce;
      expect(find.getCall(0)).to.have.nested.property(
        'args.2.projection',
        undefined
      );
    });

    it('should keep user fields when provided', async function () {
      await fetchDocuments(
        dataService,
        track,
        '5.0.0',
        false,
        'test.test',
        {},
        {
          projection: { _id: 1, pineapple: 1 },
          hint: 'pineapple',
          limit: 10,
          skip: 7,
          sort: { pineapple: 1 },
        }
      );
      expect(find).to.have.been.calledOnce;
      expect(find.getCall(0))
        .to.have.nested.property('args.2.projection')
        .deep.eq({ _id: 1, pineapple: 1 });
      expect(find.getCall(0)).to.have.nested.property('args.2.limit').eq(10);
      expect(find.getCall(0)).to.have.nested.property('args.2.skip').eq(7);
      expect(find.getCall(0))
        .to.have.nested.property('args.2.sort')
        .deep.eq({ pineapple: 1 });
      expect(find.getCall(0))
        .to.have.nested.property('args.2.hint')
        .eq('pineapple');
    });

    it('should retry find operation if failed with server error when applying custom projection', async function () {
      find = sinon
        .stub()
        .onFirstCall()
        .rejects(new MongoServerError('Failed'))
        .onSecondCall()
        .resolves([{ _id: 1 }]);

      const docs = await fetchDocuments(
        dataService,
        track,
        '5.0.0',
        false,
        'test.test',
        {}
      );

      expect(find).to.have.been.calledTwice;
      expect(find.getCall(0))
        .to.have.nested.property('args.2.projection')
        .deep.eq({ _id: 0, __doc: '$$ROOT', __size: { $bsonSize: '$$ROOT' } });
      expect(find.getCall(1)).to.have.nested.property('args.2', undefined);

      expect(docs[0]).to.be.instanceOf(HadronDocument);
      expect(docs[0].getId()).to.have.property('value', 1);
    });

    it('should NOT retry find operation if it failed for any other reason', async function () {
      find = sinon.stub().rejects(new TypeError('🤷‍♂️'));

      try {
        await fetchDocuments(
          dataService,
          track,
          '5.0.0',
          false,
          'test.test',
          {}
        );
        expect.fail('Expected fetchDocuments to fail with error');
      } catch (err) {
        expect(find).to.have.been.calledOnce;
        expect(err).to.be.instanceOf(TypeError);
      }
    });

    it("should NOT retry find operation even for server errors if bsonSize projection wasn't applied", async function () {
      find = sinon.stub().rejects(new MongoServerError('Nope'));

      try {
        await fetchDocuments(
          dataService,
          track,
          '3.0.0',
          true,
          'test.test',
          {}
        );
        expect.fail('Expected fetchDocuments to fail with error');
      } catch (err) {
        expect(find).to.have.been.calledOnce;
        expect(err).to.be.instanceOf(MongoServerError);
      }
    });
  });

  describe('saveUpdateQuery', function () {
    let favoriteQueriesStorage: ReturnType<
      typeof compassFavoriteQueryStorageAccess.getStorage
    >;
    let saveQueryStub: sinon.SinonStub;
    let store: CrudStore;

    beforeEach(function () {
      favoriteQueriesStorage = compassFavoriteQueryStorageAccess.getStorage();
      saveQueryStub = sinon.stub().resolves();
      favoriteQueriesStorage.saveQuery = saveQueryStub;
      const plugin = activatePlugin(
        {
          namespace: 'compass-crud.testview',
        },
        {
          favoriteQueryStorageAccess: {
            getStorage() {
              return favoriteQueriesStorage;
            },
          },
        }
      );
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    it('should save the query once is submitted to save', async function () {
      mockQueryBar.getLastAppliedQuery.returns({ filter: { field: 1 } });
      await store.updateBulkUpdatePreview('{ $set: { anotherField: 2 } }');
      await store.saveUpdateQuery('my-query');

      expect(saveQueryStub).to.have.been.calledWith({
        _name: 'my-query',
        _ns: 'compass-crud.testview',
        filter: {
          field: 1,
        },
        update: {
          $set: { anotherField: 2 },
        },
      });
    });
  });

  describe('updateBulkUpdatePreview', function () {
    context('with isUpdatePreviewSupported=false', function () {
      let previewUpdateStub: sinon.SinonStub;
      let store: CrudStore;

      beforeEach(function () {
        previewUpdateStub = sinon.stub().resolves({
          changes: [
            {
              before: {},
              after: {},
            },
          ],
        });
        dataService.previewUpdate = previewUpdateStub;
        instance.topologyDescription.type = 'Single';

        const plugin = activatePlugin({ namespace: 'compass-crud.testview' });
        store = plugin.store;
        deactivate = () => plugin.deactivate();
      });

      it('never calls dataService.previewUpdate()', async function () {
        void store.openBulkUpdateModal();
        mockQueryBar.getLastAppliedQuery.returns({ filter: { field: 1 } });
        await store.updateBulkUpdatePreview('{ $set: { anotherField: 2 } }');

        expect(previewUpdateStub.called).to.be.false;

        expect(store.state.bulkUpdate).to.deep.equal({
          isOpen: true,
          preview: {
            changes: [],
          },
          previewAbortController: undefined,
          isValidating: false,
          serverError: undefined,
          syntaxError: undefined,
          updateText: '{ $set: { anotherField: 2 } }',
        });
      });

      it('resets syntaxError when there is no syntax error', async function () {
        void store.openBulkUpdateModal();
        mockQueryBar.getLastAppliedQuery.returns({ filter: { field: 1 } });
        await store.updateBulkUpdatePreview('{ $set: { anotherField:  } }'); // syntax error

        expect(previewUpdateStub.called).to.be.false;

        expect(store.state.bulkUpdate.syntaxError?.name).to.equal(
          'SyntaxError'
        );
        expect(store.state.bulkUpdate.syntaxError?.message).to.equal(
          'Unexpected token (1:25) in { $set: { anotherField:  } }'
        );

        await store.updateBulkUpdatePreview('{ $set: { anotherField: 2 } }');

        expect(previewUpdateStub.called).to.be.false;

        expect(store.state.bulkUpdate).to.deep.equal({
          isOpen: true,
          preview: {
            changes: [],
          },
          previewAbortController: undefined,
          isValidating: false,
          serverError: undefined,
          syntaxError: undefined,
          updateText: '{ $set: { anotherField: 2 } }',
        });
      });

      it('stores the new text immediately and ignores stale validation results', async function () {
        await store.openBulkUpdateModal();

        const stale = store.updateBulkUpdatePreview('{ $set: { a:  } }');
        expect(store.state.bulkUpdate.updateText).to.equal('{ $set: { a:  } }');
        expect(store.state.bulkUpdate.isValidating).to.equal(true);

        const latest = store.updateBulkUpdatePreview('{ $set: { b: 1 } }');
        await Promise.all([stale, latest]);

        expect(store.state.bulkUpdate.updateText).to.equal(
          '{ $set: { b: 1 } }'
        );
        expect(store.state.bulkUpdate.syntaxError).to.not.exist;
        expect(store.state.bulkUpdate.isValidating).to.equal(false);
      });

      it('does not run the update while validation is pending', async function () {
        const updateManyStub = sinon.stub().resolves();
        dataService.updateMany = updateManyStub;
        await store.openBulkUpdateModal();

        const pending = store.updateBulkUpdatePreview('{ $set: { b: 1 } }');
        await store.runBulkUpdate();
        await pending;

        expect(updateManyStub.called).to.be.false;
      });
    });

    context('with isUpdatePreviewSupported=true', function () {
      let previewUpdateStub: sinon.SinonStub;
      let store: CrudStore;

      beforeEach(function () {
        previewUpdateStub = sinon.stub().resolves({
          changes: [
            {
              before: {},
              after: {},
            },
          ],
        });
        dataService.previewUpdate = previewUpdateStub;
        instance.topologyDescription.type = 'Unknown'; // anything not 'Single'
        const plugin = activatePlugin({ namespace: 'compass-crud.testview' });
        store = plugin.store;
        deactivate = () => plugin.deactivate();
      });

      it('calls dataService.previewUpdate()', async function () {
        await store.openBulkUpdateModal();
        mockQueryBar.getLastAppliedQuery.returns({ filter: { field: 1 } });
        await store.updateBulkUpdatePreview('{ $set: { anotherField: 2 } }');

        // why two? because it also gets called when the dialog opens
        expect(previewUpdateStub.callCount).to.equal(2);

        expect(store.state.bulkUpdate).to.deep.equal({
          isOpen: true,
          preview: {
            changes: [
              {
                before: {},
                after: {},
              },
            ],
          },
          previewAbortController: undefined,
          isValidating: false,
          serverError: undefined,
          syntaxError: undefined,
          updateText: '{ $set: { anotherField: 2 } }',
        });
      });
    });
  });

  describe('saveRecentQueryQuery', function () {
    let recentQueriesStorage: ReturnType<
      typeof compassRecentQueryStorageAccess.getStorage
    >;
    let saveQueryStub: sinon.SinonStub;
    let store: CrudStore;

    beforeEach(function () {
      recentQueriesStorage = compassRecentQueryStorageAccess.getStorage();
      saveQueryStub = sinon.stub().resolves();
      recentQueriesStorage.saveQuery = saveQueryStub;

      const plugin = activatePlugin(
        { namespace: 'compass-crud.testview' },
        {
          recentQueryStorageAccess: {
            getStorage() {
              return recentQueriesStorage;
            },
          },
        }
      );
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    it('should save the query once is run', async function () {
      mockQueryBar.getLastAppliedQuery.returns({ filter: { field: 1 } });
      await store.updateBulkUpdatePreview('{ $set: { anotherField: 2 } }');
      await store.runBulkUpdate();

      expect(saveQueryStub).to.have.been.calledWith({
        _ns: 'compass-crud.testview',
        filter: {
          field: 1,
        },
        update: {
          $set: { anotherField: 2 },
        },
      });
    });
  });

  describe('#updateMaxDocumentsPerPage', function () {
    let store: CrudStore;
    let fakeLocalStorage: sinon.SinonStub;
    let fakeGetItem: (key: string) => string | null;
    let fakeSetItem: (key: string, value: string) => void;

    beforeEach(function () {
      const localStorageValues: Record<string, string> = Object.create(null);
      fakeGetItem = sinon.fake((key: string) => {
        return localStorageValues[key];
      });
      fakeSetItem = sinon.fake((key: string, value: any) => {
        localStorageValues[key] = value.toString();
      });

      fakeLocalStorage = sinon.stub(global, 'localStorage').value({
        getItem: fakeGetItem,
        setItem: fakeSetItem,
      });
      const plugin = activatePlugin();
      store = plugin.store;
      deactivate = () => plugin.deactivate();
    });

    afterEach(function () {
      fakeLocalStorage.restore();
    });

    it('should update the number of documents per page in the state and in localStorage', async function () {
      let listener = waitForState(store, (state) => {
        expect(state).to.have.property('docsPerPage', 50);
        expect(fakeGetItem(MAX_DOCS_PER_PAGE_STORAGE_KEY)).to.equal('50');
      });
      store.updateMaxDocumentsPerPage(50);
      await listener;

      listener = waitForState(store, (state) => {
        expect(state).to.have.property('docsPerPage', 75);
        expect(fakeGetItem(MAX_DOCS_PER_PAGE_STORAGE_KEY)).to.equal('75');
      });
      store.updateMaxDocumentsPerPage(75);
      await listener;
    });

    it('should trigger refresh of documents when documents per page changes', function () {
      const refreshSpy = sinon.spy(store, 'refreshDocuments');
      store.updateMaxDocumentsPerPage(50);
      // calling it twice with the same count but the refresh should be
      // triggered only once
      store.updateMaxDocumentsPerPage(50);
      expect(refreshSpy).to.be.calledOnce;
    });
  });
});
