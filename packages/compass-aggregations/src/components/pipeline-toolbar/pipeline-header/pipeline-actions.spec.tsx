import React from 'react';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import { spy } from 'sinon';
import type { SinonSpy } from 'sinon';
import {
  createSandboxFromDefaultPreferences,
  type PreferencesAccess,
} from '@mongodb-js/compass-preferences-model';
import {
  ExperimentTestGroups,
  type ExperimentTestGroup,
} from '@mongodb-js/compass-telemetry';
import {
  renderWithStore,
  wrapWithExperimentProvider,
} from '../../../../test/configure-store';
import { mockDataService } from '../../../../test/mocks/data-service';
import { AIPipelineActionTypes } from '../../../modules/pipeline-builder/pipeline-ai';
import ConnectedPipelineActions, { PipelineActions } from './pipeline-actions';

function renderPipelineActions(
  props: React.ComponentProps<typeof PipelineActions>,
  renderOptions?: Parameters<typeof render>[1],
  experimentVariant: ExperimentTestGroup | null = ExperimentTestGroups.searchActivationProgramP2Variant
) {
  return render(<PipelineActions {...props} />, {
    ...renderOptions,
    experimentAssignment: experimentVariant,
  });
}

describe('PipelineActions', function () {
  afterEach(cleanup);

  describe('options visible', function () {
    let onRunAggregationSpy: SinonSpy;
    let onToggleOptionsSpy: SinonSpy;
    let onExplainAggregationSpy: SinonSpy;

    beforeEach(function () {
      onRunAggregationSpy = spy();
      onToggleOptionsSpy = spy();
      onExplainAggregationSpy = spy();

      renderPipelineActions({
        isOptionsVisible: true,
        showAIEntry: false,
        showRunButton: true,
        showExplainButton: true,
        onRunAggregation: onRunAggregationSpy,
        onToggleOptions: onToggleOptionsSpy,
        isExplainButtonDisabled: false,
        onExplainAggregation: () => {
          onExplainAggregationSpy();
        },
        onUpdateView: () => {},
        onCollectionScanInsightActionButtonClick: () => {},
        onShowAIInputClick: () => {},
        stages: [],
      });
    });

    it('calls onRunAggregation callback on click', function () {
      const button = screen.getByRole('button', { name: 'Run aggregation' });
      expect(button).to.exist;

      userEvent.click(button);

      expect(onRunAggregationSpy.calledOnce).to.be.true;
    });

    it('calls onExplainAggregation when Visual tree is selected', async function () {
      const trigger = screen.getByTestId(
        'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
      );
      expect(trigger).to.exist;
      userEvent.click(trigger);
      const visualTreeItem = await screen.findByText('Visual tree');
      userEvent.click(visualTreeItem);
      expect(onExplainAggregationSpy.calledOnce).to.be.true;
    });

    it('calls onToggleOptions on click', function () {
      const button = screen.getByRole('button', { name: 'Fewer Options' });
      expect(button).to.exist;
      expect(button?.textContent?.toLowerCase().trim()).to.equal('options');
      expect(within(button).getByLabelText('Caret Down Icon')).to.exist;

      userEvent.click(button);

      expect(onToggleOptionsSpy.calledOnce).to.be.true;
    });
  });

  describe('options not visible', function () {
    let onRunAggregationSpy: SinonSpy;
    let onToggleOptionsSpy: SinonSpy;
    beforeEach(function () {
      onRunAggregationSpy = spy();
      onToggleOptionsSpy = spy();
      render(
        <PipelineActions
          isOptionsVisible={false}
          showAIEntry={false}
          showRunButton={true}
          showExplainButton={true}
          onRunAggregation={onRunAggregationSpy}
          onToggleOptions={onToggleOptionsSpy}
          onUpdateView={() => {}}
          onExplainAggregation={() => {}}
          onCollectionScanInsightActionButtonClick={() => {}}
          onShowAIInputClick={() => {}}
          stages={[]}
        />
      );
    });

    it('toggle options action button', function () {
      const button = screen.getByRole('button', { name: 'More Options' });
      expect(button).to.exist;
      expect(button?.textContent?.toLowerCase().trim()).to.equal('options');
      expect(within(button).getByLabelText('Caret Right Icon')).to.exist;

      userEvent.click(button);

      expect(onToggleOptionsSpy.calledOnce).to.be.true;
    });
  });

  describe('extra options disabled', function () {
    let onRunAggregationSpy: SinonSpy;
    let onToggleOptionsSpy: SinonSpy;

    beforeEach(function () {
      onRunAggregationSpy = spy();
      onToggleOptionsSpy = spy();
      renderPipelineActions(
        {
          isOptionsVisible: false,
          showAIEntry: false,
          showRunButton: true,
          showExplainButton: true,
          onRunAggregation: onRunAggregationSpy,
          onToggleOptions: onToggleOptionsSpy,
          onUpdateView: () => {},
          onExplainAggregation: () => {},
          onCollectionScanInsightActionButtonClick: () => {},
          onShowAIInputClick: () => {},
          stages: [],
        },
        { preferences: { enableAggregationBuilderExtraOptions: false } }
      );
    });

    it('hides the extra options button when in Cloud mode', function () {
      expect(screen.queryByRole('button', { name: 'More Options' })).to.not
        .exist;
    });
  });

  describe('when not in the experiment variant', function () {
    let onExplainAggregationSpy: SinonSpy;

    beforeEach(function () {
      onExplainAggregationSpy = spy();

      renderPipelineActions(
        {
          isOptionsVisible: true,
          showAIEntry: false,
          showRunButton: true,
          showExplainButton: true,
          onRunAggregation: () => {},
          onToggleOptions: () => {},
          isExplainButtonDisabled: false,
          onExplainAggregation: () => {
            onExplainAggregationSpy();
          },
          onUpdateView: () => {},
          onCollectionScanInsightActionButtonClick: () => {},
          onShowAIInputClick: () => {},
          stages: [],
        },
        undefined,
        null
      );
    });

    it('calls onExplainAggregation on click', function () {
      const button = screen.getByRole('button', {
        name: 'Explain aggregation',
      });
      expect(button).to.exist;
      userEvent.click(button);
      expect(onExplainAggregationSpy.calledOnce).to.be.true;
    });
  });

  describe('while the experiment assignment is loading', function () {
    beforeEach(function () {
      render(
        <PipelineActions
          isOptionsVisible={true}
          showAIEntry={false}
          showRunButton={true}
          showExplainButton={true}
          onRunAggregation={() => {}}
          onToggleOptions={() => {}}
          onExplainAggregation={() => {}}
          onUpdateView={() => {}}
          onCollectionScanInsightActionButtonClick={() => {}}
          onShowAIInputClick={() => {}}
          stages={[]}
        />,
        { experimentAssignmentLoading: true }
      );
    });

    it('shows a disabled loading Explain button instead of either variant', function () {
      const loadingButton = screen.getByTestId(
        'pipeline-toolbar-explain-aggregation-button-loading'
      );
      expect(loadingButton).to.exist;
      expect(loadingButton.getAttribute('aria-disabled')).to.equal('true');
      expect(
        screen.queryByTestId(
          'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
        )
      ).to.not.exist;
      expect(
        screen.queryByTestId('pipeline-toolbar-explain-aggregation-button')
      ).to.not.exist;
    });
  });

  describe('disables actions when pipeline is invalid', function () {
    let onRunAggregationSpy: SinonSpy;
    let onExplainAggregationSpy: SinonSpy;

    beforeEach(function () {
      onRunAggregationSpy = spy();
      onExplainAggregationSpy = spy();

      renderPipelineActions({
        isExplainButtonDisabled: true,
        isRunButtonDisabled: true,
        isOptionsVisible: true,
        showAIEntry: false,
        showRunButton: true,
        showExplainButton: true,
        onRunAggregation: onRunAggregationSpy,
        onToggleOptions: () => {},
        onExplainAggregation: () => {
          onExplainAggregationSpy();
        },
        onUpdateView: () => {},
        onCollectionScanInsightActionButtonClick: () => {},
        onShowAIInputClick: () => {},
        stages: [],
      });
    });

    it('run action disabled', function () {
      const button = screen.getByRole('button', { name: 'Run aggregation' });
      expect(button.getAttribute('aria-disabled')).to.equal('true');

      userEvent.click(button, undefined, {
        skipPointerEventsCheck: true,
      });
      expect(onRunAggregationSpy.calledOnce).to.be.false;
    });

    it('explain action disabled', function () {
      const button = screen.getByTestId(
        'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
      );
      expect(
        button.getAttribute('disabled') !== null ||
          button.getAttribute('aria-disabled') === 'true'
      ).to.be.true;

      userEvent.click(button, undefined, {
        skipPointerEventsCheck: true,
      });
      expect(onExplainAggregationSpy.calledOnce).to.be.false;
    });
  });

  describe('interpret dropdown item', function () {
    function renderWithInterpretProps(
      overrides: Partial<React.ComponentProps<typeof PipelineActions>> = {}
    ) {
      return renderPipelineActions({
        isOptionsVisible: true,
        showAIEntry: false,
        showRunButton: true,
        showExplainButton: true,
        onRunAggregation: () => {},
        onToggleOptions: () => {},
        isExplainButtonDisabled: false,
        onExplainAggregation: () => {},
        onUpdateView: () => {},
        onCollectionScanInsightActionButtonClick: () => {},
        onShowAIInputClick: () => {},
        stages: [],
        ...overrides,
      });
    }

    async function openDropdown() {
      userEvent.click(
        screen.getByTestId(
          'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
        )
      );
      return screen.findByTestId(
        'pipeline-toolbar-explain-aggregation-dropdown-button-interpret-action'
      );
    }

    it('shows a spinner and disables Interpret when isInterpretLoading is true', async function () {
      renderWithInterpretProps({ isInterpretLoading: true });
      const item = await openDropdown();
      expect(item.getAttribute('aria-disabled')).to.equal('true');
      expect(screen.getByTitle('Loading interpret')).to.exist;
    });

    it('disables Interpret with description when pipeline has a $search stage', async function () {
      renderWithInterpretProps({ stages: ['$search'] });
      const item = await openDropdown();
      expect(item.getAttribute('aria-disabled')).to.equal('true');
      // Both Interpret and Visual Tree show this description for $search
      expect(
        screen.getAllByText('Not supported for this query').length
      ).to.be.at.least(1);
    });
  });

  describe('with store', function () {
    let preferences: PreferencesAccess;

    beforeEach(async function () {
      preferences = await createSandboxFromDefaultPreferences();
    });

    async function renderPipelineActionsWithStore(options = {}) {
      const result = await renderWithStore(
        wrapWithExperimentProvider(
          <ConnectedPipelineActions
            showExplainButton={true}
            showRunButton={true}
            onToggleOptions={() => {}}
          ></ConnectedPipelineActions>,
          ExperimentTestGroups.searchActivationProgramP2Variant
        ),
        options,
        mockDataService(),
        { preferences }
      );
      return {
        ...result,
        store: result.plugin.store,
      };
    }

    it('should disable actions when pipeline contains errors', async function () {
      await renderPipelineActionsWithStore({ pipeline: [42] });

      expect(
        screen
          .getByTestId(
            'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
          )
          .getAttribute('aria-disabled')
      ).to.equal('true');

      expect(
        screen
          .getByRole('button', { name: 'Run aggregation' })
          .getAttribute('aria-disabled')
      ).to.equal('true');
    });

    it('should disable actions while ai is fetching', async function () {
      const { store } = await renderPipelineActionsWithStore({
        pipeline: [{ $match: { _id: 1 } }],
      });

      store.dispatch({
        type: AIPipelineActionTypes.AIPipelineStarted,
        requestId: 'pineapples',
      });

      await waitFor(() => {
        expect(
          screen
            .getByTestId(
              'pipeline-toolbar-explain-aggregation-dropdown-button-show-actions'
            )
            .getAttribute('aria-disabled')
        ).to.equal('true');

        expect(
          screen
            .getByRole('button', { name: 'Run aggregation' })
            .getAttribute('aria-disabled')
        ).to.equal('true');
      });
    });
  });
});
