import React from 'react';
import { connect } from 'react-redux';
import { Resizable } from 're-resizable';
import {
  css,
  cx,
  palette,
  spacing,
  useDarkMode,
} from '@mongodb-js/compass-components';

import { useSyncAssistantGlobalState } from '@mongodb-js/compass-assistant';
import ResizeHandle from '../../resize-handle';
import type { RootState } from '../../../modules';
import {
  addStage,
  moveStage,
  addWizard,
} from '../../../modules/pipeline-builder/stage-editor';
import AggregationSidePanel from '../../aggregation-side-panel';
import PipelineBuilderInputDocuments from '../../pipeline-builder-input-documents';
import AddStage from '../../add-stage';
import UseCaseDroppableArea from '../../use-case-droppable-area';
import type { StageIdAndType } from '../../../modules/pipeline-builder/stage-editor';
import { prettify } from '../../../modules/pipeline-builder/pipeline-parser/utils';
import PipelineBuilderDndWrapper from './dnd-wrapper';
import { SortableList } from './sortable-list';

const pipelineWorkspaceContainerStyles = css({
  position: 'relative',
  height: '100%',
  paddingBottom: spacing[400],
  width: '100%',
  overflow: 'auto',
});

// The same colors as the page behind it, so this looks redundant, but without
// an opaque background Chromium can't scroll this area on the compositor and
// repaints it on every scroll step to keep the subpixel text sharp.
const pipelineWorkspaceContainerLightStyles = css({
  backgroundColor: palette.white,
});

const pipelineWorkspaceContainerDarkStyles = css({
  backgroundColor: palette.black,
});

const pipelineWorkspaceStyles = css({
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  flexGrow: 1,
});

export type PipelineBuilderUIWorkspaceProps = {
  stagesIdAndType: StageIdAndType[];
  pipelineText: string;
  isSidePanelOpen: boolean;
  onStageMoveEnd: (from: number, to: number) => void;
  onStageAddAfterEnd: (after?: number) => void;
  onUseCaseDropped: (
    useCaseId: string,
    stageOperator: string,
    after?: number
  ) => void;
};

export const PipelineBuilderUIWorkspace: React.FunctionComponent<
  PipelineBuilderUIWorkspaceProps
> = ({
  stagesIdAndType,
  pipelineText,
  isSidePanelOpen,
  onStageMoveEnd,
  onStageAddAfterEnd,
  onUseCaseDropped,
}) => {
  const darkMode = useDarkMode();
  useSyncAssistantGlobalState('currentPipeline', pipelineText);

  return (
    <PipelineBuilderDndWrapper
      stagesIdAndType={stagesIdAndType}
      onStageMoveEnd={onStageMoveEnd}
      onUseCaseDropped={onUseCaseDropped}
    >
      <div
        data-testid="pipeline-builder-ui-workspace"
        className={cx(
          pipelineWorkspaceContainerStyles,
          darkMode
            ? pipelineWorkspaceContainerDarkStyles
            : pipelineWorkspaceContainerLightStyles
        )}
      >
        <div className={pipelineWorkspaceStyles}>
          <PipelineBuilderInputDocuments />
          <SortableList
            stagesIdAndType={stagesIdAndType}
            onStageAddAfterEnd={onStageAddAfterEnd}
          />
          <UseCaseDroppableArea index={stagesIdAndType.length - 1} />
          <AddStage variant="button" onAddStage={onStageAddAfterEnd} />
        </div>
      </div>
      {isSidePanelOpen && (
        <Resizable
          defaultSize={{ width: '25%', height: 'auto' }}
          minWidth={'15%'}
          maxWidth={'50%'}
          enable={{ left: true }}
          handleComponent={{ left: <ResizeHandle /> }}
          handleStyles={{
            left: {
              left: '0px', // default is -5px
              // The sidepanel container is a card with radius.
              // Having padding top, cleans the UI.
              paddingTop: spacing[200],
              height: `calc(100% - ${spacing[200]}px)`,
            },
          }}
        >
          <AggregationSidePanel />
        </Resizable>
      )}
    </PipelineBuilderDndWrapper>
  );
};

type Stage = {
  disabled?: boolean;
  syntaxError: Error | null;
  stageOperator: string | null;
  value: string | null;
};

// Exported for tests
export function getPipelineTextFromStages(stages: Stage[]): string {
  const nonEmptyStages = stages.filter(
    (stage) =>
      stage.stageOperator !== null && stage.value !== null && !stage.disabled
  );
  const code = `[${nonEmptyStages
    .map((stage) => `{ ${stage.stageOperator}: ${stage.value} }`)
    .join(',\n')}\n]`;

  if (nonEmptyStages.some((stage) => stage.syntaxError)) {
    return code;
  }

  return prettify(code);
}

const mapState = (state: RootState) => {
  return {
    stagesIdAndType: state.pipelineBuilder.stageEditor.stagesIdAndType,
    pipelineText: getPipelineTextFromStages(
      state.pipelineBuilder.stageEditor.stages
    ),
    isSidePanelOpen: state.sidePanel.isPanelOpen,
  };
};

const mapDispatch = {
  onStageMoveEnd: moveStage,
  onStageAddAfterEnd: addStage,
  onUseCaseDropped: addWizard,
};

export default connect(mapState, mapDispatch)(PipelineBuilderUIWorkspace);
