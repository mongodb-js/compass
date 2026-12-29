import React from 'react';
import {
  Body,
  css,
  palette,
  spacing,
  useDarkMode,
} from '@mongodb-js/compass-components';

import {
  useTrackOnChange,
  type TrackFunction,
} from '@mongodb-js/compass-telemetry/provider';
import { useConnectionInfoRef } from '@mongodb-js/compass-connections/provider';
import { connect } from '../../stores/context';
import type { RootState } from '../../stores/query-bar-store';
import FavoriteList from './favorite-list';

const containerStyle = css({
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  width: '388px',
  maxHeight: '100%',
});

const headerStyles = css({
  padding: spacing[400],
  paddingBottom: 0, // each item has top margin
  paddingRight: spacing[800], // Extra right padding to account for close button.
});

const titleStyles = css({
  fontSize: '16px',
  fontWeight: 'bold',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  lineHeight: `${spacing[600]}px`,
});

const namespaceStylesDark = css({
  color: palette.green.light2,
});

const namespaceStylesLight = css({
  color: palette.green.dark2,
});

const contentStyles = css({
  overflowY: 'auto',
  padding: spacing[400],
  paddingTop: 0,
});

type QueryHistoryProps = {
  namespace: string;
  onUpdateFavoriteChoosen: () => void;
};

const QueryHistory = ({
  namespace,
  onUpdateFavoriteChoosen,
}: QueryHistoryProps) => {
  const darkMode = useDarkMode();
  const connectionInfoRef = useConnectionInfoRef();

  useTrackOnChange(
    (track: TrackFunction) => {
      track('Query History Favorites', {}, connectionInfoRef.current);
    },
    [connectionInfoRef],
    undefined
  );

  return (
    <div data-testid="query-history" className={containerStyle}>
      <div className={headerStyles}>
        <Body className={titleStyles} data-testid="query-history-title">
          Saved queries in{' '}
          <span
            className={darkMode ? namespaceStylesDark : namespaceStylesLight}
            title={namespace}
          >
            {namespace}
          </span>
        </Body>
      </div>
      <div className={contentStyles}>
        <FavoriteList onUpdateFavoriteChoosen={onUpdateFavoriteChoosen} />
      </div>
    </div>
  );
};

export default connect(({ queryBar: { namespace } }: RootState) => ({
  namespace,
}))(QueryHistory);
