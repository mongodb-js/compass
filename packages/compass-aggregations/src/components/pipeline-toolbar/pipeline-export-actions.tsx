import React from 'react';
import { connect } from 'react-redux';
import {
  Button,
  Icon,
  css,
  WorkspaceContainer,
} from '@mongodb-js/compass-components';
import { usePreference } from '@mongodb-js/compass-preferences-model/provider';

import { exportAggregationResults } from '../../modules/aggregation';
import type { RootState, PipelineBuilderThunkDispatch } from '../../modules';
import {
  getIsPipelineInvalidFromBuilderState,
  getPipelineStageOperatorsFromBuilderState,
} from '../../modules/pipeline-builder/builder-helpers';
import { isOutputStage } from '../../utils/stage';

const exportDataButtonStyles = css({
  whiteSpace: 'nowrap',
});

const exportDataButtonTextStyles = css({
  [`@container ${WorkspaceContainer.toolbarContainerQueryName} (width < 900px)`]:
    {
      display: 'none',
    },
});

type PipelineExportActionsProps = {
  isExportDataEnabled?: boolean;
  isMergeOrOutPipeline?: boolean;
  onExportData: () => void;
};

export const PipelineExportActions: React.FunctionComponent<
  PipelineExportActionsProps
> = ({ isExportDataEnabled, isMergeOrOutPipeline, onExportData }) => {
  const enableImportExport = usePreference('enableImportExport');

  return (
    <>
      {enableImportExport && !isMergeOrOutPipeline && (
        <Button
          size="xsmall"
          leftGlyph={<Icon glyph="Export" />}
          disabled={!isExportDataEnabled}
          onClick={onExportData}
          data-testid="pipeline-toolbar-export-data-button"
          title="Export pipeline results"
          className={exportDataButtonStyles}
        >
          <span className={exportDataButtonTextStyles}>Export Data</span>
        </Button>
      )}
    </>
  );
};

export default connect(
  (state: RootState) => {
    const resultPipeline = getPipelineStageOperatorsFromBuilderState(state);
    const lastStage = resultPipeline[resultPipeline.length - 1];
    const isMergeOrOutPipeline = isOutputStage(lastStage);
    const hasSyntaxErrors = getIsPipelineInvalidFromBuilderState(state, false);
    const isAIFetching = state.pipelineBuilder.aiPipeline.status === 'fetching';
    return {
      isMergeOrOutPipeline: isMergeOrOutPipeline,
      isExportDataEnabled:
        !isMergeOrOutPipeline && !hasSyntaxErrors && !isAIFetching,
    };
  },
  {
    onExportData: () => {
      return (dispatch: PipelineBuilderThunkDispatch) => {
        void dispatch(exportAggregationResults());
      };
    },
  }
)(PipelineExportActions);
