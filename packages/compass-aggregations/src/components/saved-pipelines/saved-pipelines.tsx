import React, { useEffect, useRef } from 'react';
import {
  css,
  spacing,
  palette,
  Body,
  NoSavedItemsIcon,
  useDarkMode,
} from '@mongodb-js/compass-components';
import { connect } from 'react-redux';
import type { SavedPipeline } from '@mongodb-js/my-queries-storage';
import {
  confirmOpenPipeline,
  confirmDeletePipeline,
  getSavedPipelines,
} from '../../modules/saved-pipeline';
import type { RootState } from '../../modules';
import { SavePipelineCard } from './saved-pipeline-card';

const savedPipelinesStyles = css({
  width: '400px',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
});

const toolbarTitleStyles = css({
  fontSize: '16px',
  fontWeight: 'bold',
  lineHeight: `${spacing[600]}px`,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

const titleStylesDark = css({
  color: palette.green.light2,
});

const titleStylesLight = css({
  color: palette.green.dark2,
});

const toolbarContentStyles = css({
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  padding: spacing[400],
  paddingRight: spacing[800], // Extra right padding to account for close button.
});

const cardsContainerStyles = css({
  overflowY: 'auto',
  flex: 1,
  padding: spacing[400],
  paddingTop: 0, // each card has top margin
});

const emptyStateStyles = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: spacing[200],
  padding: spacing[400],
  textAlign: 'center',
});

const emptyStateDescriptionStyles = css({
  maxWidth: spacing[7] * 3,
});

type SavedPipelinesProps = {
  namespace: string;
  savedPipelines: SavedPipeline[];
  onOpenPipeline: (pipelineData: SavedPipeline) => void;
  onDeletePipeline: (pipelineId: string) => void;
  onMount: () => void;
};

export const SavedPipelines = ({
  namespace,
  savedPipelines,
  onOpenPipeline,
  onDeletePipeline,
  onMount,
}: SavedPipelinesProps) => {
  const darkMode = useDarkMode();
  const onMountRef = useRef(onMount);
  useEffect(() => {
    onMountRef.current();
  }, []);
  return (
    <div className={savedPipelinesStyles} data-testid="saved-pipelines">
      <div className={toolbarContentStyles}>
        <Body
          className={toolbarTitleStyles}
          data-testid="saved-pipeline-header-title"
          id="saved-pipeline-header-title"
        >
          Saved pipelines in{' '}
          <span
            className={darkMode ? titleStylesDark : titleStylesLight}
            title={namespace}
          >
            {namespace}
          </span>
        </Body>
      </div>
      <div className={cardsContainerStyles}>
        {savedPipelines.map((pipeline) => (
          <SavePipelineCard
            key={pipeline.id}
            name={pipeline.name ?? ''}
            id={pipeline.id}
            pipelineText={pipeline.pipelineText}
            onOpenPipeline={() => {
              onOpenPipeline(pipeline);
            }}
            onDeletePipeline={() => {
              onDeletePipeline(pipeline.id);
            }}
          />
        ))}
        {savedPipelines.length === 0 && (
          <div
            className={emptyStateStyles}
            data-testid="saved-pipelines-empty-state"
          >
            <NoSavedItemsIcon size={spacing[600] * 2} />
            <Body weight="medium">No saved pipelines yet.</Body>
            <Body className={emptyStateDescriptionStyles}>
              Start saving your pipelines to see them here and on the Saved
              Queries page.
            </Body>
          </div>
        )}
      </div>
    </div>
  );
};
const mapState = (state: RootState) => ({
  namespace: state.namespace,
  savedPipelines: state.savedPipeline.pipelines,
});

const mapDispatch = {
  onOpenPipeline: confirmOpenPipeline,
  onDeletePipeline: confirmDeletePipeline,
  onMount: getSavedPipelines,
};

export default connect(mapState, mapDispatch)(SavedPipelines);
