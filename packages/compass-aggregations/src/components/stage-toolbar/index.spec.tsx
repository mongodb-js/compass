import React from 'react';
import { screen } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import { ReadOnlyPreferenceAccess } from '@mongodb-js/compass-preferences-model/provider';
import { renderWithStore } from '../../../test/configure-store';
import {
  changeStageCollapsed,
  changeStageDisabled,
} from '../../modules/pipeline-builder/stage-editor';
import StageToolbar from './';

const renderStageToolbar = async (
  pipeline: any[] = [{ $match: { _id: 1 } }, { $limit: 10 }, { $out: 'out' }],
  preferences?: InstanceType<typeof ReadOnlyPreferenceAccess>,
  {
    enableAtlasSearchIndexes = false,
    services = {},
    stageIndex = 0,
  }: {
    enableAtlasSearchIndexes?: boolean;
    services?: Parameters<typeof renderWithStore>[3];
    stageIndex?: number;
  } = {}
) => {
  const ui = <StageToolbar index={stageIndex} />;
  const result = await renderWithStore(ui, { pipeline }, undefined, {
    ...services,
    preferences:
      preferences ?? new ReadOnlyPreferenceAccess({ enableAtlasSearchIndexes }),
  });
  return result.plugin.store;
};

describe('StageToolbar', function () {
  it('renders collapse button', async function () {
    await renderStageToolbar();
    expect(screen.getByLabelText('Collapse')).to.exist;
  });
  it('renders stage number text', async function () {
    await renderStageToolbar();
    expect(screen.getByText('Stage 1')).to.exist;
  });
  it('render stage operator select', async function () {
    await renderStageToolbar();
    expect(
      screen.getByLabelText('Select a stage operator', { selector: 'input' })
    ).to.exist;
  });
  it('renders stage enable/disable toggle', async function () {
    await renderStageToolbar();
    expect(screen.getByLabelText('Exclude stage from pipeline')).to.exist;
  });
  context('renders stage text', function () {
    it('when stage is disabled', async function () {
      const store = await renderStageToolbar();
      store.dispatch(changeStageDisabled(0, true));
      expect(
        await screen.findByText(
          'Stage disabled. Results not passed in the pipeline.'
        )
      ).to.exist;
    });
    it('when stage is collapsed', async function () {
      const store = await renderStageToolbar();
      store.dispatch(changeStageCollapsed(0, true));
      expect(
        await screen.findByText(
          'A sample of the aggregated results from this stage will be shown below.'
        )
      ).to.exist;
    });
  });
  it('renders option menu', async function () {
    await renderStageToolbar();
    expect(screen.getByRole('button', { name: 'Options' })).to.exist;
  });
  context('View token usage link', function () {
    it('does not render when stage is not $rerank', async function () {
      await renderStageToolbar([{ $match: { _id: 1 } }]);
      expect(screen.queryByTestId('stage-toolbar-view-token-usage-link')).to.not
        .exist;
    });

    it('renders when stage is $rerank', async function () {
      await renderStageToolbar([{ $rerank: {} }]);
      expect(screen.getByTestId('stage-toolbar-view-token-usage-link')).to
        .exist;
      expect(screen.getByText('View $rerank Usage and Rate Limits')).to.exist;
    });
  });

  context('View Indexes button', function () {
    it('does not render when Atlas search indexes are disabled', async function () {
      await renderStageToolbar([{ $search: { index: 'default' } }]);
      expect(screen.queryByRole('button', { name: 'View Indexes' })).to.not
        .exist;
    });
    it('does not render when stage is not a search stage', async function () {
      await renderStageToolbar([{ $match: { _id: 1 } }], undefined, {
        enableAtlasSearchIndexes: true,
      });
      expect(screen.queryByRole('button', { name: 'View Indexes' })).to.not
        .exist;
    });
    it('renders when Atlas search indexes are enabled and stage is $search', async function () {
      await renderStageToolbar([{ $search: { index: 'default' } }], undefined, {
        enableAtlasSearchIndexes: true,
      });
      expect(screen.getByRole('button', { name: 'View Indexes' })).to.exist;
      expect(screen.getByText('View Indexes')).to.exist;
    });
    it('renders when Atlas search indexes are enabled and stage is $searchMeta', async function () {
      await renderStageToolbar(
        [{ $searchMeta: { index: 'default' } }],
        undefined,
        {
          enableAtlasSearchIndexes: true,
        }
      );
      expect(screen.getByRole('button', { name: 'View Indexes' })).to.exist;
      expect(screen.getByText('View Indexes')).to.exist;
    });
    it('renders when Atlas search indexes are enabled and stage is $vectorSearch', async function () {
      await renderStageToolbar(
        [{ $vectorSearch: { index: 'default' } }],
        undefined,
        {
          enableAtlasSearchIndexes: true,
        }
      );
      expect(screen.getByRole('button', { name: 'View Indexes' })).to.exist;
      expect(screen.getByText('View Indexes')).to.exist;
    });
  });

  context('rerank insight signal', function () {
    it('shows insight badge when $rerank is the first stage', async function () {
      await renderStageToolbar([{ $rerank: {} }]);
      expect(screen.getByRole('button', { name: /insight/i })).to.exist;
    });

    it('does not show insight badge when $rerank is not the first stage', async function () {
      await renderStageToolbar([{ $search: {} }, { $rerank: {} }], undefined, {
        stageIndex: 1,
      });
      expect(screen.queryByRole('button', { name: /insight/i })).to.not.exist;
    });
  });
});
