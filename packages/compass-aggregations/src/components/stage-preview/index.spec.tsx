import React from 'react';
import type { ComponentProps } from 'react';
import type { Document } from 'mongodb';
import type { SearchIndex } from '@mongodb-js/mongodb-data-service';
import {
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import Sinon from 'sinon';
import HadronDocument from '@mongodb-js/hadron-document';
import { ObjectId } from 'bson';
import { AssistantActionsContext } from '@mongodb-js/compass-assistant';

import { ExperimentTestGroups } from '@mongodb-js/compass-telemetry';
import {
  createSandboxFromDefaultPreferences,
  type PreferencesAccess,
} from '@mongodb-js/compass-preferences-model';
import { PreferencesProvider } from '@mongodb-js/compass-preferences-model/provider';
import {
  renderWithStore,
  wrapWithExperimentProvider,
} from '../../../test/configure-store';

import {
  MERGE_STAGE_PREVIEW_TEXT,
  OUT_STAGE_PREVIEW_TEXT,
} from '../../constants';
import type { ConfigureStoreOptions } from '../../stores/store';
import { StagePreview } from './';

const DEFAULT_PIPELINE: Document[] = [{ $match: { _id: 1 } }, { $limit: 10 }];

const AI_ASSISTANT_PREFERENCES = {
  enableAIAssistant: true,
  enableGenAIFeatures: true,
  enableGenAIFeaturesAtlasOrg: true,
};

const renderStagePreview = async (
  props: Partial<ComponentProps<typeof StagePreview>> = {},
  pipeline = DEFAULT_PIPELINE,
  storeOptions: Partial<ConfigureStoreOptions> = {},
  {
    enableAtlasSearchIndexes = false,
    enableSearchActivationP2Experiment = false,
    enableAIAssistant = false,
    preferences,
    interpretAnalyzeOutput,
    diagnoseSearchStage,
  }: {
    enableAtlasSearchIndexes?: boolean;
    enableSearchActivationP2Experiment?: boolean;
    enableAIAssistant?: boolean;
    preferences?: PreferencesAccess;
    interpretAnalyzeOutput?: Sinon.SinonSpy;
    diagnoseSearchStage?: Sinon.SinonSpy;
  } = {}
) => {
  const experimentVariant = enableSearchActivationP2Experiment
    ? ExperimentTestGroups.searchActivationProgramP2Variant
    : null;
  const preferencesAccess = await createSandboxFromDefaultPreferences();
  await preferencesAccess.savePreferences({ enableAtlasSearchIndexes });
  if (enableAIAssistant) {
    await preferencesAccess.savePreferences(AI_ASSISTANT_PREFERENCES);
  }
  const ui = wrapWithExperimentProvider(
    <AssistantActionsContext.Provider
      value={{ interpretAnalyzeOutput, diagnoseSearchStage }}
    >
      <PreferencesProvider value={preferencesAccess}>
        <StagePreview
          documents={[]}
          index={Math.max(pipeline.length - 1, 0)}
          isLoading={false}
          isDisabled={false}
          isMissingAtlasOnlyStageSupport={false}
          stageOperator=""
          stageMetadata={null}
          shouldRenderStage={false}
          searchIndexes={[]}
          serverErrorStageIdx={null}
          pipeline={null}
          {...props}
        />
      </PreferencesProvider>
    </AssistantActionsContext.Provider>,
    experimentVariant
  );
  return renderWithStore(
    ui,
    { pipeline, ...storeOptions },
    undefined,
    preferences ? { preferences } : {}
  );
};

describe('StagePreview', function () {
  it('renders empty content when stage is disabled', async function () {
    await renderStagePreview({
      isDisabled: true,
    });
    expect(screen.getByTestId('stage-preview-empty')).to.exist;
  });
  it('renders no preview documents when stage can not be previewed', async function () {
    await renderStagePreview({
      shouldRenderStage: false,
    });
    expect(screen.getByTestId('stage-preview-empty')).to.exist;
  });
  it('renders atlas preview when operator is $search', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      isMissingAtlasOnlyStageSupport: true,
      stageOperator: '$search',
    });
    expect(screen.getByTestId('atlas-only-stage-preview')).to.exist;
  });
  it('renders out preivew when operator is $out', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$out',
        index: 1,
      },
      [{ $match: { _id: 1 } }, { $out: 'test' }]
    );
    expect(screen.getByText(OUT_STAGE_PREVIEW_TEXT)).to.exist;
  });
  it('renders merge preview when operator is $merge', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$merge',
        index: 1,
      },
      [{ $match: { _id: 1 } }, { $merge: 'test' }]
    );
    expect(screen.getByText(MERGE_STAGE_PREVIEW_TEXT)).to.exist;
  });
  it('renders loading preview docs', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      isLoading: true,
      stageOperator: '$match',
    });
    expect(screen.getByText(/Loading Preview Documents.../i)).to.exist;
  });
  it('renders no preview documents when there are no documents', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      documents: [],
    });
    expect(screen.getByTestId('stage-preview-empty')).to.exist;
  });
  it('renders list of documents', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      documents: [{ _id: 1 }, { _id: 2 }],
    });
    const docs = screen.getAllByTestId('readonly-document');
    expect(docs).to.have.length(2);
  });
  it('renders missing search index text for $search', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      stageOperator: '$search',
      documents: [],
    });
    expect(screen.getByText('No preview documents')).to.exist;
    expect(
      screen.getByText(
        'This may be because your search has no results or your search index does not exist.'
      )
    ).to.exist;
  });
  it('renders diagnose button for $search with no results when in search activation p2', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [],
      },
      DEFAULT_PIPELINE,
      {},
      {
        enableSearchActivationP2Experiment: true,
        enableAIAssistant: true,
        diagnoseSearchStage: Sinon.spy(),
      }
    );
    expect(screen.getByTestId('stage-preview-empty')).to.exist;
    expect(screen.getByRole('button', { name: 'Investigate no results' })).to
      .exist;
  });
  it('calls diagnoseSearchStage with the stage context when the diagnose button is clicked', async function () {
    const diagnoseSearchStageSpy = Sinon.spy();
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [],
        stageValue: '{ "index": "movies" }',
      },
      DEFAULT_PIPELINE,
      {},
      {
        enableSearchActivationP2Experiment: true,
        enableAIAssistant: true,
        diagnoseSearchStage: diagnoseSearchStageSpy,
      }
    );
    // Index name is parsed async, so retry the click until it resolves and
    // reset the spy each attempt to assert on a single click
    await waitFor(() => {
      diagnoseSearchStageSpy.resetHistory();
      userEvent.click(
        screen.getByRole('button', { name: 'Investigate no results' })
      );
      expect(diagnoseSearchStageSpy).to.have.been.calledOnceWith({
        stageOperator: '$search',
        indexName: 'movies',
        stageValue: '{ "index": "movies" }',
      });
    });
  });
  it('does not render diagnose button when not in search activation p2', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [],
      },
      DEFAULT_PIPELINE,
      {},
      { enableAIAssistant: true }
    );
    expect(screen.queryByRole('button', { name: 'Investigate no results' })).to
      .not.exist;
  });
  it('does not render diagnose button when the assistant is disabled', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [],
      },
      DEFAULT_PIPELINE,
      {},
      { enableSearchActivationP2Experiment: true }
    );
    expect(screen.queryByRole('button', { name: 'Investigate no results' })).to
      .not.exist;
    // Falls back to the search-specific no-results messaging rather than the
    // generic "No preview documents".
    expect(
      screen.getByText(
        'This may be because your search has no results or your search index does not exist.'
      )
    ).to.exist;
  });
  it('does not render diagnose button for $vectorSearch even when in search activation p2', async function () {
    await renderStagePreview(
      {
        shouldRenderStage: true,
        stageOperator: '$vectorSearch',
        documents: [],
      },
      DEFAULT_PIPELINE,
      {},
      {
        enableSearchActivationP2Experiment: true,
        enableAIAssistant: true,
      }
    );
    expect(screen.queryByRole('button', { name: 'Investigate no results' })).to
      .not.exist;
    // Non-$search search stages keep the SearchNoResults messaging under P2.
    expect(
      screen.getByText(
        'This may be because your search has no results or your search index does not exist.'
      )
    ).to.exist;
  });
  it('renders $search preview docs', async function () {
    await renderStagePreview({
      shouldRenderStage: true,
      stageOperator: '$search',
      documents: [{ _id: 1 }, { _id: 2 }],
    });
    const docs = screen.getAllByTestId('readonly-document');
    expect(docs).to.have.length(2);
  });

  describe('search index stale results banner', function () {
    it('should show stale results banner when index is rebuilding but queryable', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          stageValue: '{ index: "test-index" }',
          searchIndexes: [
            {
              name: 'test-index',
              status: 'PENDING',
              queryable: true,
            } as SearchIndex,
          ],
        },
        [{ $search: { index: 'test-index' } }],
        {},
        { enableAtlasSearchIndexes: true }
      );

      expect(await screen.findByTestId('search-index-stale-results-banner')).to
        .exist;
    });

    it('should show stale results banner for $vectorSearch', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$vectorSearch',
          documents: [{ _id: 1 }],
          stageValue: '{ index: "vector-index" }',
          searchIndexes: [
            {
              name: 'vector-index',
              status: 'PENDING',
              queryable: true,
            } as SearchIndex,
          ],
        },
        [{ $vectorSearch: { index: 'vector-index' } }],
        {},
        { enableAtlasSearchIndexes: true }
      );

      expect(await screen.findByTestId('search-index-stale-results-banner')).to
        .exist;
    });

    it('should NOT show stale results banner when index is ready', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          stageValue: '{ index: "test-index" }',
          searchIndexes: [
            {
              name: 'test-index',
              status: 'READY',
              queryable: true,
            } as SearchIndex,
          ],
        },
        [{ $search: { index: 'test-index' } }]
      );

      expect(screen.queryByTestId('search-index-stale-results-banner')).to.not
        .exist;
    });

    it('should NOT show stale results banner when index is not queryable', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          stageValue: '{ index: "test-index" }',
          searchIndexes: [
            {
              name: 'test-index',
              status: 'READY',
              queryable: true,
            } as SearchIndex,
          ],
        },
        [{ $search: { index: 'test-index' } }]
      );

      expect(screen.queryByTestId('search-index-stale-results-banner')).to.not
        .exist;
    });

    it('should NOT show stale results banner when no search index name found', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          searchIndexes: [],
        },
        [{ $search: {} }]
      );

      expect(screen.queryByTestId('search-index-stale-results-banner')).to.not
        .exist;
    });

    it('should NOT show stale results banner for non-search stages', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$match',
          documents: [{ _id: 1 }],
        },
        [{ $match: { _id: 1 } }],
        {},
        { enableAtlasSearchIndexes: true }
      );

      expect(screen.queryByTestId('search-index-stale-results-banner')).to.not
        .exist;
    });

    it('should NOT show stale results banner when experiment is not in variant', async function () {
      await renderStagePreview({
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [{ _id: 1 }],
        stageValue: '{ index: "test-index" }',
        searchIndexes: [
          {
            name: 'test-index',
            status: 'PENDING',
            queryable: true,
          } as SearchIndex,
        ],
      });

      expect(screen.queryByTestId('search-index-stale-results-banner')).to.not
        .exist;
    });
  });

  describe('search score chips', function () {
    const searchMetadata = {
      type: '$search' as const,
      scores: [
        { value: 1.5, description: 'sum of:', details: [] },
        { value: 0.8, description: 'sum of:', details: [] },
      ],
    };

    it('renders score chips when stageMetadata has $search scores', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }, { _id: 2 }],
          stageMetadata: searchMetadata,
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: true }
      );

      const chips = screen.getAllByTestId('stage-preview-search-score-chip');
      expect(chips).to.have.length(2);
      expect(chips[0].textContent).to.include('1.5');
      expect(chips[1].textContent).to.include('0.8');
    });

    it('does not render score chips when stageMetadata is null', async function () {
      await renderStagePreview({
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [{ _id: 1 }],
        stageMetadata: null,
      });

      expect(screen.queryByTestId('stage-preview-search-score-chip')).to.not
        .exist;
    });

    it('does not render a chip for documents without a matching score entry', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }, { _id: 2 }],
          stageMetadata: {
            type: '$search',
            scores: [{ value: 1.5, description: 'sum of:', details: [] }],
          },
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: true }
      );

      const chips = screen.getAllByTestId('stage-preview-search-score-chip');
      expect(chips).to.have.length(1);
      expect(chips[0].textContent).to.include('1.5');
    });

    it('does not render score chips when not in the P2 experiment variant', async function () {
      await renderStagePreview({
        shouldRenderStage: true,
        stageOperator: '$search',
        documents: [{ _id: 1 }, { _id: 2 }],
        stageMetadata: searchMetadata,
      });

      expect(screen.queryByTestId('stage-preview-search-score-chip')).to.not
        .exist;
    });
  });

  describe('analyze output button', function () {
    it('renders the button for $search stage with documents and score metadata when P2 experiment is enabled', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          stageMetadata: {
            type: '$search',
            scores: [{ value: 1.5, description: 'sum of:', details: [] }],
          },
        },
        DEFAULT_PIPELINE,
        {},
        {
          enableSearchActivationP2Experiment: true,
          enableAIAssistant: true,
          interpretAnalyzeOutput: Sinon.spy(),
        }
      );
      expect(screen.getByRole('button', { name: 'Analyze & Refine Results' }))
        .to.exist;
    });

    it('does not render the button when score metadata is absent', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
          stageMetadata: null,
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: true, enableAIAssistant: true }
      );
      expect(screen.queryByRole('button', { name: 'Analyze & Refine Results' }))
        .to.not.exist;
    });

    it('does not render the button for non-$search stages', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$match',
          documents: [{ _id: 1 }],
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: true, enableAIAssistant: true }
      );
      expect(screen.queryByRole('button', { name: 'Analyze & Refine Results' }))
        .to.not.exist;
    });

    it('does not render the button when there are no documents', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [],
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: true, enableAIAssistant: true }
      );
      expect(screen.queryByRole('button', { name: 'Analyze & Refine Results' }))
        .to.not.exist;
    });

    it('does not render the button when P2 experiment is not enabled', async function () {
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [{ _id: 1 }],
        },
        DEFAULT_PIPELINE,
        {},
        { enableSearchActivationP2Experiment: false, enableAIAssistant: true }
      );
      expect(screen.queryByRole('button', { name: 'Analyze & Refine Results' }))
        .to.not.exist;
    });

    it('calls interpretAnalyzeOutput with the correct args when clicked', async function () {
      const interpretAnalyzeOutputSpy = Sinon.spy();
      const doc = new HadronDocument({ _id: 1, title: 'Espresso Basics' });
      const score = { value: 1.5, description: 'sum of:', details: [] };
      const pipeline =
        '[{ $search: { index: "default", text: { query: "espresso", path: "title" } } }]';
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [doc],
          stageMetadata: { type: '$search', scores: [score] },
          pipeline,
        },
        DEFAULT_PIPELINE,
        {},
        {
          enableSearchActivationP2Experiment: true,
          enableAIAssistant: true,
          interpretAnalyzeOutput: interpretAnalyzeOutputSpy,
        }
      );

      userEvent.click(
        screen.getByRole('button', { name: 'Analyze & Refine Results' })
      );

      expect(interpretAnalyzeOutputSpy).to.have.been.calledOnce;
      const args = interpretAnalyzeOutputSpy.firstCall.args[0];
      expect(args).to.have.property('pipeline', pipeline);
      expect(args).to.have.property('documentCount', 1);
      expect(args.output).to.include('Document 1:');
      expect(args.output).to.include('_id:');
      expect(args.output).to.include('Espresso Basics');
      expect(args.output).to.include(`scoreDetails: ${JSON.stringify(score)}`);
    });

    it('preserves BSON types using shell syntax in the output', async function () {
      const interpretAnalyzeOutputSpy = Sinon.spy();
      const oid = new ObjectId('000000000000000000000001');
      const doc = new HadronDocument({ _id: oid, title: 'Espresso Basics' });
      const score = { value: 1.5, description: 'sum of:', details: [] };
      await renderStagePreview(
        {
          shouldRenderStage: true,
          stageOperator: '$search',
          documents: [doc],
          stageMetadata: { type: '$search', scores: [score] },
          pipeline:
            '[{ $search: { index: "default", text: { query: "espresso", path: "title" } } }]',
        },
        DEFAULT_PIPELINE,
        {},
        {
          enableSearchActivationP2Experiment: true,
          enableAIAssistant: true,
          interpretAnalyzeOutput: interpretAnalyzeOutputSpy,
        }
      );

      userEvent.click(
        screen.getByRole('button', { name: 'Analyze & Refine Results' })
      );

      const args = interpretAnalyzeOutputSpy.firstCall.args[0];
      expect(args.output).to.include("ObjectId('000000000000000000000001')");
    });
  });

  describe('upstream stage error', function () {
    it('should show upstream error with link to errored stage', async function () {
      await renderStagePreview({
        shouldRenderStage: true,
        stageOperator: '$match',
        serverErrorStageIdx: 0,
      });

      expect(screen.getByTestId('stage-preview-upstream-error')).to.exist;
      const link = screen.getByRole('button', { name: 'Stage 1' });
      expect(link).to.exist;
    });

    it('should not show upstream error when serverErrorStageIdx is null', async function () {
      await renderStagePreview({
        shouldRenderStage: true,
        stageOperator: '$match',
        documents: [],
        serverErrorStageIdx: null,
      });

      expect(screen.queryByTestId('stage-preview-upstream-error')).to.not.exist;
    });
  });
});
