import React from 'react';
import {
  Body,
  NoSavedItemsIcon,
  css,
  spacing,
} from '@mongodb-js/compass-components';

const containerStyles = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: spacing[200],
  padding: spacing[400],
  textAlign: 'center',
  marginTop: spacing[400], // same spacing as query item
});

const descriptionStyles = css({
  maxWidth: spacing[7] * 3,
});

function ZeroGraphic({ title, text }: { title: string; text: string }) {
  return (
    <div className={containerStyles} data-testid="query-history-empty-state">
      <NoSavedItemsIcon size={spacing[600] * 2} />
      <Body weight="medium">{title}</Body>
      <Body className={descriptionStyles}>{text}</Body>
    </div>
  );
}

export { ZeroGraphic };
