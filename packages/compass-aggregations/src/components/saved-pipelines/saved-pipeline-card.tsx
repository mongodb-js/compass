import React, { useMemo } from 'react';
import {
  Body,
  Button,
  css,
  cx,
  Icon,
  KeylineCard,
  Pipeline,
  Stage,
  spacing,
} from '@mongodb-js/compass-components';
import { PipelineParser } from '../../modules/pipeline-builder/pipeline-parser';
import PipelineStage from '../../modules/pipeline-builder/stage';

type SavePipelineCardProps = {
  id: string;
  name: string;
  pipelineText: string;
  onOpenPipeline: () => void;
  onDeletePipeline: () => void;
};

const card = css({
  display: 'flex',
  flexDirection: 'column',
  gap: spacing[200],
  padding: spacing[400],
  marginTop: spacing[400],
  '&:hover .controls': {
    visibility: 'visible',
  },
});

const headingStyles = css({
  display: 'flex',
  alignItems: 'center',
  gap: spacing[200],
});

const nameStyles = css({
  fontSize: '16px',
  lineHeight: `${spacing[800]}px`, // line up with hover actions
  fontWeight: 'bold',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flexGrow: 1,
});

const controls = css({
  flex: 'none',
  marginLeft: 'auto',
  display: 'flex',
  alignItems: 'center',
  gap: spacing[200],
  visibility: 'hidden',
});

const button = css({
  flex: 'none',
  // Because leafygreen buttons have transition: all by default and this causes
  // a lag when trying to hide the buttons, because the browser will transition
  // properties like display or visibility
  transitionProperty: 'background-color, box-shadow, border-color',
});

function getStageOperators(pipelineText: string): string[] {
  try {
    return PipelineParser.parse(pipelineText)
      .stages.map((node) => new PipelineStage(node))
      .filter((stage) => !stage.disabled)
      .map((stage) => stage.operator)
      .filter((operator): operator is string => !!operator);
  } catch {
    // Saved pipeline text can contain syntax errors
    return [];
  }
}

export const SavePipelineCard: React.FunctionComponent<
  SavePipelineCardProps
> = ({ id, name, pipelineText, onOpenPipeline, onDeletePipeline }) => {
  const stages = useMemo(() => getStageOperators(pipelineText), [pipelineText]);

  return (
    <KeylineCard
      className={card}
      data-testid="saved-pipeline-card"
      data-pipeline-object-id={id}
      data-pipeline-object-name={name}
    >
      <div className={headingStyles}>
        <Body
          as="div"
          className={nameStyles}
          title={name}
          data-testid="saved-pipeline-card-name"
        >
          {name}
        </Body>
        <div className={cx(controls, 'controls')}>
          <Button
            className={button}
            size="xsmall"
            onClick={onOpenPipeline}
            data-testid="saved-pipeline-card-open-action"
          >
            Open
          </Button>
          <Button
            className={button}
            size="xsmall"
            onClick={onDeletePipeline}
            aria-label="Delete"
            data-testid="saved-pipeline-card-delete-action"
          >
            <Icon size="small" glyph="Trash"></Icon>
          </Button>
        </div>
      </div>
      {stages.length > 0 && (
        <Pipeline size="small" data-testid="saved-pipeline-card-stages">
          {stages.map((stage, index) => (
            <Stage key={`${index}-${stage}`}>{stage}</Stage>
          ))}
        </Pipeline>
      )}
    </KeylineCard>
  );
};
