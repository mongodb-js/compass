import { expect } from 'chai';
import Sinon from 'sinon';
import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import type { AtlasAiService } from '@mongodb-js/compass-generative-ai/provider';
import type { DataService } from '@mongodb-js/mongodb-data-service';
import configureReduxStore, {
  MockAtlasAiService,
} from '../../../test/configure-store';
import { toggleAutoPreview } from '../auto-preview';
import { changeEditorValue } from './text-editor-pipeline';
import {
  AIPipelineActionTypes,
  AI_INPUT_VISIBLE_STORAGE_KEY,
  cancelAIPipelineGeneration,
  runAIPipelineGeneration,
  generateAggregationFromQuery,
  showInput,
  hideInput,
} from './pipeline-ai';
import { PipelineBuilder } from './pipeline-builder';

describe('AIPipelineReducer', function () {
  const sandbox = Sinon.createSandbox();
  let preferences: PreferencesAccess;

  beforeEach(async function () {
    preferences = await createSandboxFromDefaultPreferences();
    await preferences.savePreferences({
      enableGenAIFeatures: true,
    });
  });

  afterEach(function () {
    sandbox.reset();
  });

  async function configureStore(
    aiService: Partial<AtlasAiService> = {},
    mockDataService?: Partial<DataService>
  ) {
    const atlasAiService = Object.assign(new MockAtlasAiService(), aiService);
    const result = await configureReduxStore(
      {
        namespace: 'database.collection',
      },
      {
        sample: sandbox.stub().resolves([{ _id: 42 }]),
        getConnectionString: sandbox.stub().returns({ hosts: [] }),
        ...mockDataService,
      },
      {
        atlasAiService: atlasAiService as any,
        preferences,
      }
    );
    return result.plugin.store;
  }

  describe('runAIPipelineGeneration', function () {
    describe('with a successful server response', function () {
      it('should succeed', async function () {
        const fetchJsonStub = sandbox.stub().resolves({
          content: { aggregation: { pipeline: '[{ $match: { _id: 1 } }]' } },
        });
        const store = await configureStore({
          getAggregationFromUserInput: fetchJsonStub,
        });

        // Set autoPreview false so that it doesn't start the
        // follow up async preview doc requests.
        store.dispatch(toggleAutoPreview(false));
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'ready'
        );

        await store.dispatch(runAIPipelineGeneration('testing prompt'));

        expect(fetchJsonStub).to.have.been.calledOnce;

        const args = fetchJsonStub.getCall(0).firstArg;
        expect(args).to.have.property('userInput', 'testing prompt');
        expect(args).to.have.property('connectionId', 'TEST');
        expect(args).to.have.property('collectionName', 'collection');
        expect(args).to.have.property('databaseName', 'database');
        // Sample documents are currently disabled.
        expect(args).to.not.have.property('sampleDocuments');

        expect(
          store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
        ).to.equal(null);
        expect(
          store.getState().pipelineBuilder.aiPipeline.errorMessage
        ).to.equal(undefined);
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'success'
        );
      });

      it('sends the current pipeline text as the aggregation context', async function () {
        const currentPipeline = `[
          // only active users
          { $match: { status: 'active', _id: ObjectId('68a2dfe93d5adb16ebf4c866') } }
        ]`;
        const fetchJsonStub = sandbox.stub().resolves({
          content: { aggregation: { pipeline: '[{ $limit: 10 }]' } },
        });
        const store = await configureStore({
          getAggregationFromUserInput: fetchJsonStub,
        });

        store.dispatch(toggleAutoPreview(false));
        await store.dispatch(changeEditorValue(currentPipeline));
        await store.dispatch(runAIPipelineGeneration('add a limit stage'));

        expect(fetchJsonStub).to.have.been.calledOnce;
        const args = fetchJsonStub.getCall(0).firstArg;
        expect(args).to.have.property('currentAggregation', currentPipeline);
      });
    });

    describe('when there is an error', function () {
      it('sets the error on the store', async function () {
        const store = await configureStore({
          getAggregationFromUserInput: sandbox
            .stub()
            .rejects(new Error('500 Internal Server Error')),
        });
        expect(
          store.getState().pipelineBuilder.aiPipeline.errorMessage
        ).to.equal(undefined);
        await store.dispatch(runAIPipelineGeneration('testing prompt') as any);
        expect(
          store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
        ).to.equal(null);
        expect(
          store.getState().pipelineBuilder.aiPipeline.errorMessage
        ).to.equal('500 Internal Server Error');
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'ready'
        );
      });

      it('resets the store if errs was caused by user being unauthorized', async function () {
        const authError = new Error('Unauthorized');
        (authError as any).statusCode = 401;
        const store = await configureStore({
          getAggregationFromUserInput: sandbox.stub().rejects(authError),
        });
        await store.dispatch(runAIPipelineGeneration('testing prompt') as any);
        expect(store.getState().pipelineBuilder.aiPipeline).to.deep.eq({
          status: 'ready',
          aiPromptText: '',
          errorMessage: undefined,
          errorCode: undefined,
          isInputVisible: false,
          aiPipelineRequestId: null,
          lastAIPipelineRequestId: null,
          isAggregationGeneratedFromQuery: false,
        });
      });
    });

    describe('when the sample documents setting is enabled', function () {
      beforeEach(async function () {
        await preferences.savePreferences({
          enableGenAISampleDocumentPassing: true,
        });
      });

      it('includes sample documents in the request', async function () {
        const fetchJsonStub = sandbox.stub().resolves({
          content: { aggregation: { pipeline: '[{ $match: { _id: 1 } }]' } },
        });
        const mockDataService = {
          sample: sandbox.stub().resolves([{ pineapple: 'turtle' }]),
        };
        const store = await configureStore(
          {
            getAggregationFromUserInput: fetchJsonStub,
          },
          mockDataService
        );

        // Set autoPreview false so that it doesn't start the
        // follow up async preview doc requests.
        store.dispatch(toggleAutoPreview(false));
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'ready'
        );

        await preferences.savePreferences({
          enableGenAISampleDocumentPassing: true,
        });

        await store.dispatch(runAIPipelineGeneration('testing prompt'));

        expect(fetchJsonStub).to.have.been.calledOnce;
        const args = fetchJsonStub.getCall(0).firstArg;
        expect(args).to.have.deep.property('sampleDocuments', [
          { pineapple: 'turtle' },
        ]);
      });
    });

    describe('when the sample documents setting is disabled', function () {
      it('does not include sample documents in the request', async function () {
        const fetchJsonStub = sandbox.stub().resolves({
          content: { aggregation: { pipeline: '[{ $match: { _id: 1 } }]' } },
        });
        const store = await configureStore({
          getAggregationFromUserInput: fetchJsonStub,
        });

        // Set autoPreview false so that it doesn't start the
        // follow up async preview doc requests.
        store.dispatch(toggleAutoPreview(false));
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'ready'
        );

        await store.dispatch(runAIPipelineGeneration('testing prompt'));
        expect(fetchJsonStub).to.have.been.calledOnce;

        const args = fetchJsonStub.getCall(0).firstArg;
        expect(args).to.not.have.property('sampleDocuments');
      });
    });
  });

  describe('cancelAIPipelineGeneration', function () {
    it('should unset the fetching id and set the status on the store', async function () {
      const store = await configureStore();
      expect(
        store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
      ).to.equal(null);

      store.dispatch({
        type: AIPipelineActionTypes.AIPipelineStarted,
        requestId: 'pineapples',
      });

      expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
        'fetching'
      );
      expect(
        store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
      ).to.equal('pineapples');

      store.dispatch(cancelAIPipelineGeneration());

      expect(
        store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
      ).to.equal(null);
      expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
        'ready'
      );
    });

    it('does not load a generated pipeline cancelled during parsing', async function () {
      const store = await configureStore({
        getAggregationFromUserInput: sandbox.stub().resolves({
          content: { aggregation: { pipeline: '[{ $match: { _id: 1 } }]' } },
        }),
      });
      store.dispatch(toggleAutoPreview(false));

      let finishReset: (() => void) | undefined;
      let resetStarted: (() => void) | undefined;
      const pendingReset = new Promise<void>((resolve) => {
        finishReset = resolve;
      });
      const started = new Promise<void>((resolve) => {
        resetStarted = resolve;
      });
      const reset = sandbox
        .stub(PipelineBuilder.prototype, 'reset')
        .callsFake(async (_source) => {
          resetStarted?.();
          await pendingReset;
        });

      const generation = store.dispatch(
        runAIPipelineGeneration('testing prompt')
      );
      await started;
      store.dispatch(cancelAIPipelineGeneration());
      finishReset?.();
      try {
        await generation;

        expect(reset).to.have.been.calledOnce;
        expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
          'ready'
        );
      } finally {
        reset.restore();
      }
    });
  });

  describe('showInput / hideInput', function () {
    let fakeLocalStorage: Sinon.SinonStub;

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
      const store1 = await configureStore();
      expect(
        store1.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(false);

      await store1.dispatch(showInput());
      expect(
        store1.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(true);
      expect(localStorage.getItem(AI_INPUT_VISIBLE_STORAGE_KEY)).to.equal(
        'true'
      );

      const store2 = await configureStore();
      expect(
        store2.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(true);

      store2.dispatch(hideInput());
      expect(
        store2.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(false);
      expect(localStorage.getItem(AI_INPUT_VISIBLE_STORAGE_KEY)).to.equal(
        'false'
      );

      const store3 = await configureStore();
      expect(
        store3.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(false);
    });
  });

  describe('generateAggregationFromQuery', function () {
    it('should create an aggregation pipeline', async function () {
      const store = await configureStore({
        getAggregationFromUserInput: sandbox.stub().resolves({
          content: {
            aggregation: { pipeline: '[{ $group: { _id: "$price" } }]' },
          },
        }),
      });

      // Set autoPreview false so that it doesn't start the
      // follow up async preview doc requests.
      store.dispatch(toggleAutoPreview(false));
      expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
        'ready'
      );

      await store.dispatch(
        generateAggregationFromQuery({
          userInput: 'group by price',
          aggregation: {
            pipeline: '[{ $group: { _id: "$price" } }]',
          },
          requestId: 'abc',
        })
      );

      expect(
        store.getState().pipelineBuilder.aiPipeline.aiPipelineRequestId
      ).to.equal(null);
      expect(store.getState().pipelineBuilder.aiPipeline.errorMessage).to.equal(
        undefined
      );
      expect(store.getState().pipelineBuilder.aiPipeline.status).to.equal(
        'success'
      );
      expect(store.getState().pipelineBuilder.aiPipeline.aiPromptText).to.equal(
        'group by price'
      );
      expect(
        store.getState().pipelineBuilder.aiPipeline.isInputVisible
      ).to.equal(true);
      expect(
        store.getState().pipelineBuilder.aiPipeline.lastAIPipelineRequestId
      ).to.equal('abc');
      expect(
        store.getState().pipelineBuilder.aiPipeline
          .isAggregationGeneratedFromQuery
      ).to.equal(true);
    });
  });
});
