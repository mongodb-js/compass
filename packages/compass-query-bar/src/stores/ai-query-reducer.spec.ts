import { expect } from 'chai';
import Sinon from 'sinon';
import AppRegistry from '@mongodb-js/compass-app-registry';

import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { createNoopLogger } from '@mongodb-js/compass-logging/provider';
import { createNoopTrack } from '@mongodb-js/compass-telemetry/provider';
import { getDefaultFormFields } from '../utils/query';
import {
  AIQueryActionTypes,
  AI_INPUT_VISIBLE_STORAGE_KEY,
  cancelAIQuery,
  getCurrentQueryContext,
  runAIQuery,
  showInput,
  hideInput,
} from './ai-query-reducer';
import type {
  QueryBarExtraArgs,
  QueryBarStoreOptions,
} from './query-bar-store';
import { configureStore } from './query-bar-store';

const mockCollectionModel = {
  fetchMetadata() {
    return Promise.resolve({
      isFLE: false,
    });
  },
};

describe('aiQueryReducer', function () {
  let preferences: PreferencesAccess;
  const sandbox = Sinon.createSandbox();

  beforeEach(async function () {
    preferences = await createSandboxFromDefaultPreferences();
  });

  afterEach(function () {
    sandbox.reset();
  });

  function createStore(
    opts: Partial<QueryBarStoreOptions> = {},
    services: QueryBarExtraArgs
  ) {
    return configureStore(opts, services);
  }

  describe('runAIQuery', function () {
    const connectionInfoRef = {
      current: {
        id: 'TEST',
      },
    };

    describe('with a successful server response', function () {
      it('should succeed', async function () {
        const mockAtlasAiService = {
          getQueryFromUserInput: sandbox
            .stub()
            .resolves({ content: { query: { filter: '{_id: 1}' } } }),
        };

        const mockDataService = {
          sample: sandbox.stub().resolves([{ _id: 42 }]),
        };

        const store = createStore(
          {
            namespace: 'database.collection',
          },
          {
            dataService: mockDataService,
            connectionInfoRef,
            atlasAiService: mockAtlasAiService,
            preferences,
            logger: createNoopLogger(),
            track: createNoopTrack(),
            collection: mockCollectionModel,
          } as any
        );

        expect(store.getState().aiQuery.status).to.equal('ready');

        await store.dispatch(runAIQuery('testing prompt'));

        expect(mockAtlasAiService.getQueryFromUserInput).to.have.been
          .calledOnce;
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.have.nested.property('args[0].userInput', 'testing prompt');
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.have.nested.property('args[0].connectionId', 'TEST');
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.have.nested.property('args[0].collectionName', 'collection');
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.have.nested.property('args[0].databaseName', 'database');
        // Sample documents are currently disabled.
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.not.have.nested.property('args[0].sampleDocuments');

        expect(store.getState().aiQuery.aiQueryRequestId).to.equal(null);
        expect(store.getState().aiQuery.errorMessage).to.equal(undefined);
        expect(store.getState().aiQuery.status).to.equal('success');
        expect(store.getState().aiQuery.didGenerateEmptyResults).to.equal(
          false
        );
      });
    });

    describe('didGenerateEmptyResults', function () {
      const dispatchSucceeded = (store: any, filter?: string) => {
        store.dispatch({
          type: AIQueryActionTypes.AIQuerySucceeded,
          fields: {
            ...getDefaultFormFields(),
            ...(filter
              ? {
                  filter: {
                    string: filter,
                    value: { name: 'test' },
                    valid: true,
                  },
                }
              : {}),
          },
          requestId: 'res',
        });
      };

      it('is true when the AI response mapped to an empty query', function () {
        const store = createStore(
          { namespace: 'database.collection' },
          {} as any
        );
        dispatchSucceeded(store);
        expect(store.getState().aiQuery.didGenerateEmptyResults).to.equal(true);
      });

      it('is false when the AI response generated content', function () {
        const store = createStore(
          { namespace: 'database.collection' },
          {} as any
        );
        dispatchSucceeded(store, '{ name: "test" }');
        expect(store.getState().aiQuery.didGenerateEmptyResults).to.equal(
          false
        );
      });

      it('resets when a new request starts', function () {
        const store = createStore(
          { namespace: 'database.collection' },
          {} as any
        );
        dispatchSucceeded(store);
        expect(store.getState().aiQuery.didGenerateEmptyResults).to.equal(true);
        store.dispatch({
          type: AIQueryActionTypes.AIQueryStarted,
          requestId: 'res2',
        });
        expect(store.getState().aiQuery.didGenerateEmptyResults).to.equal(
          false
        );
      });
    });

    describe('when the response has no query and an empty pipeline', function () {
      it('shows an error without generating an aggregation', async function () {
        const localAppRegistry = new AppRegistry();
        const onGenerateAggregation = sandbox.stub();
        localAppRegistry.on(
          'generate-aggregation-from-query',
          onGenerateAggregation
        );

        const store = createStore({}, {
          localAppRegistry,
          atlasAiService: {
            getQueryFromUserInput: sandbox.stub().resolves({
              content: { query: {}, aggregation: { pipeline: '' } },
            }),
          },
          connectionInfoRef,
          dataService: {
            sample() {
              return Promise.resolve([]);
            },
          },
          preferences,
          logger: createNoopLogger(),
          track: createNoopTrack(),
          collection: mockCollectionModel,
        } as any);
        await store.dispatch(runAIQuery('test') as any);

        expect(onGenerateAggregation).to.not.have.been.called;
        expect(store.getState().aiQuery.errorMessage).to.equal(
          'No query was returned from the ai. Consider re-wording your prompt.'
        );
      });
    });

    describe('when there is an error', function () {
      it('sets the error on the store', async function () {
        const mockAtlasAiService = {
          getQueryFromUserInput: sandbox
            .stub()
            .rejects(new Error('500 Internal Server Error')),
        };

        const store = createStore({}, {
          atlasAiService: mockAtlasAiService,
          connectionInfoRef,
          dataService: {
            sample() {
              return Promise.resolve([]);
            },
          },
          preferences,
          logger: createNoopLogger(),
          track: createNoopTrack(),
          collection: mockCollectionModel,
        } as any);
        expect(store.getState().aiQuery.errorMessage).to.equal(undefined);
        await store.dispatch(runAIQuery('testing prompt') as any);
        expect(store.getState().aiQuery.aiQueryRequestId).to.equal(null);
        expect(store.getState().aiQuery.errorMessage).to.equal(
          '500 Internal Server Error'
        );
        expect(store.getState().aiQuery.status).to.equal('ready');
      });

      it('resets the store if errs was caused by user being unauthorized', async function () {
        const authError = new Error('Unauthorized');
        (authError as any).statusCode = 401;
        const mockAtlasAiService = {
          getQueryFromUserInput: sandbox.stub().rejects(authError),
        };
        const store = createStore({}, {
          atlasAiService: mockAtlasAiService,
          dataService: {
            sample() {
              return Promise.resolve([]);
            },
          },
          connectionInfoRef,
          preferences,
          logger: createNoopLogger(),
          track: createNoopTrack(),
          collection: mockCollectionModel,
        } as any);
        await store.dispatch(runAIQuery('testing prompt') as any);
        expect(store.getState()).to.have.property('aiQuery').deep.eq({
          status: 'ready',
          aiPromptText: '',
          errorMessage: undefined,
          errorCode: undefined,
          isInputVisible: false,
          aiQueryRequestId: null,
          lastAIQueryRequestId: null,
          didGenerateEmptyResults: false,
        });
      });
    });

    describe('when cancelled while the response is being parsed', function () {
      let store: ReturnType<typeof createStore>;
      let query: any;
      beforeEach(function () {
        // Parsing starts by reading the content, so cancel right there
        const response = {
          get content() {
            store.dispatch(cancelAIQuery());
            return { query };
          },
        };
        store = createStore({ namespace: 'database.collection' }, {
          atlasAiService: {
            getQueryFromUserInput: sandbox.stub().resolves(response),
          },
          dataService: { sample: sandbox.stub().resolves([]) },
          connectionInfoRef,
          preferences,
          logger: createNoopLogger(),
          track: createNoopTrack(),
          collection: mockCollectionModel,
        } as any);
      });

      it('does not apply the generated query', async function () {
        query = { filter: '{_id: 1}' };
        await store.dispatch(runAIQuery('testing prompt'));
        expect(store.getState().aiQuery.status).to.equal('ready');
        expect(store.getState().aiQuery.lastAIQueryRequestId).to.equal(null);
      });

      it('does not show a parsing error', async function () {
        // A null query makes parsing throw
        query = null;
        await store.dispatch(runAIQuery('testing prompt'));

        expect(store.getState().aiQuery.status).to.equal('ready');
        expect(store.getState().aiQuery.errorMessage).to.equal(undefined);
      });
    });

    describe('when the sample documents setting is enabled', function () {
      beforeEach(async function () {
        await preferences.savePreferences({
          enableGenAISampleDocumentPassing: true,
        });
      });

      it('includes sample documents in the request', async function () {
        const mockAtlasAiService = {
          getQueryFromUserInput: sandbox
            .stub()
            .resolves({ content: { query: { filter: '{_id: 1}' } } }),
        };

        const mockDataService = {
          sample: sandbox.stub().resolves([{ _id: 42 }]),
        };

        const store = createStore(
          {
            namespace: 'database.collection',
          },
          {
            dataService: mockDataService,
            connectionInfoRef,
            atlasAiService: mockAtlasAiService,
            preferences,
            logger: createNoopLogger(),
            track: createNoopTrack(),
            collection: mockCollectionModel,
          } as any
        );

        expect(store.getState().aiQuery.status).to.equal('ready');

        await store.dispatch(runAIQuery('testing prompt'));

        expect(mockAtlasAiService.getQueryFromUserInput).to.have.been
          .calledOnce;
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.have.deep.nested.property('args[0].sampleDocuments', [
          { _id: 42 },
        ]);
      });
    });

    describe('when the sample documents setting is disabled', function () {
      it('does not include sample documents in the request', async function () {
        const mockAtlasAiService = {
          getQueryFromUserInput: sandbox
            .stub()
            .resolves({ content: { query: { filter: '{_id: 1}' } } }),
        };

        const mockDataService = {
          sample: sandbox.stub().resolves([{ _id: 42 }]),
        };

        const store = createStore(
          {
            namespace: 'database.collection',
          },
          {
            dataService: mockDataService,
            connectionInfoRef,
            atlasAiService: mockAtlasAiService,
            preferences,
            logger: createNoopLogger(),
            track: createNoopTrack(),
            collection: mockCollectionModel,
          } as any
        );

        expect(store.getState().aiQuery.status).to.equal('ready');

        await store.dispatch(runAIQuery('testing prompt'));

        expect(mockAtlasAiService.getQueryFromUserInput).to.have.been
          .calledOnce;
        expect(
          mockAtlasAiService.getQueryFromUserInput.getCall(0)
        ).to.not.have.nested.property('args[0].sampleDocuments');
      });
    });
  });

  describe('cancelAIQuery', function () {
    it('should unset the request id and set the status on the store', function () {
      const store = createStore({}, {} as any);
      expect(store.getState().aiQuery.aiQueryRequestId).to.equal(null);

      store.dispatch({
        type: AIQueryActionTypes.AIQueryStarted,
        requestId: 'pineapples',
      });

      expect(store.getState().aiQuery.status).to.equal('fetching');
      expect(store.getState().aiQuery.aiQueryRequestId).to.equal('pineapples');

      store.dispatch(cancelAIQuery());

      expect(store.getState().aiQuery.aiQueryRequestId).to.equal(null);
      expect(store.getState().aiQuery.status).to.equal('ready');
    });
  });

  describe('showInput / hideInput', function () {
    let fakeLocalStorage: Sinon.SinonStub;

    function createAIQueryStore() {
      return createStore({}, {
        atlasAiService: {
          ensureAiFeatureAccess: sandbox.stub().resolves(),
        },
        dataService: {
          sample() {
            return Promise.resolve([]);
          },
        },
        connectionInfoRef: { current: { id: 'TEST' } },
        preferences,
        logger: createNoopLogger(),
        track: createNoopTrack(),
        collection: mockCollectionModel,
      } as any);
    }

    beforeEach(function () {
      const localStorageValues: Record<string, string> = Object.create(null);

      fakeLocalStorage = Sinon.stub(global, 'localStorage').value({
        getItem: (key: string) => localStorageValues[key],
        setItem: (key: string, value: unknown) => {
          localStorageValues[key] = String(value);
        },
      });
    });

    afterEach(function () {
      fakeLocalStorage.restore();
    });

    it('persists the visible state of the input for new stores', async function () {
      const store1 = createAIQueryStore();
      expect(store1.getState().aiQuery.isInputVisible).to.equal(false);

      await store1.dispatch(showInput());
      expect(store1.getState().aiQuery.isInputVisible).to.equal(true);
      expect(localStorage.getItem(AI_INPUT_VISIBLE_STORAGE_KEY)).to.equal(
        'true'
      );

      const store2 = createAIQueryStore();
      expect(store2.getState().aiQuery.isInputVisible).to.equal(true);

      store2.dispatch(hideInput());
      expect(store2.getState().aiQuery.isInputVisible).to.equal(false);
      expect(localStorage.getItem(AI_INPUT_VISIBLE_STORAGE_KEY)).to.equal(
        'false'
      );

      const store3 = createAIQueryStore();
      expect(store3.getState().aiQuery.isInputVisible).to.equal(false);
    });
  });

  describe('getCurrentQueryContext', function () {
    it('returns undefined when every field is unset', function () {
      const fields = getDefaultFormFields();
      fields.filter.string = '{}';
      fields.project.string = '{}';
      fields.sort.string = '{}';
      fields.skip.string = '0';
      fields.limit.string = '0';
      expect(getCurrentQueryContext(fields)).to.equal(undefined);
    });

    it('includes only the fields with content', function () {
      const fields = getDefaultFormFields();
      fields.filter.string = '{year: 1983}';
      fields.sort.string = '{}';
      fields.limit.string = '10';
      expect(getCurrentQueryContext(fields)).to.equal(
        'filter: {year: 1983}\nlimit: 10'
      );
    });
  });
});
