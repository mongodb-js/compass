import React, { useCallback, useMemo } from 'react';
import type { FavoriteQuery } from '@mongodb-js/my-queries-storage';
import { usePreference } from '@mongodb-js/compass-preferences-model/provider';
import { useTelemetry } from '@mongodb-js/compass-telemetry/provider';
import { useConnectionInfoRef } from '@mongodb-js/compass-connections/provider';
import { connect } from '../../stores/context';
import {
  applyFromHistory,
  deleteFavoriteQuery,
} from '../../stores/query-bar-reducer';
import { formatQuery, copyToClipboard, getQueryAttributes } from '../../utils';
import type { BaseQuery } from '../../constants/query-properties';
import type { RootState } from '../../stores/query-bar-store';
import {
  QueryItemCard,
  QueryItemContent,
  QueryItemHeading,
  CopyActionButton,
  DeleteActionButton,
} from './query-item';
import { ZeroGraphic } from './zero-graphic';
import { OpenBulkUpdateActionButton } from './query-item/query-item-action-buttons';

export type FavoriteActions = {
  onApply: (query: BaseQuery) => void;
  onDelete: (id: string) => void;
  onUpdateFavoriteChoosen: () => void;
};

const FavoriteItem = ({
  query,
  isReadonly,
  onApply,
  onDelete,
  onUpdateFavoriteChoosen,
}: FavoriteActions & {
  query: FavoriteQuery;
  isReadonly: boolean;
}) => {
  const track = useTelemetry();
  const connectionInfoRef = useConnectionInfoRef();
  const readOnlyCompass = usePreference('readOnly');
  const isUpdateQuery = !!query.update;
  const isDisabled = isUpdateQuery && (isReadonly || readOnlyCompass);
  const attributes = useMemo(() => getQueryAttributes(query), [query]);

  const onCardClick = useCallback(() => {
    track(
      'Query History Favorite Used',
      {
        id: query._id,
        screen: 'documents',
        isUpdateQuery,
      },
      connectionInfoRef.current
    );

    if (isDisabled) {
      return;
    }

    if (isUpdateQuery) {
      onUpdateFavoriteChoosen();
    }

    onApply(attributes);
  }, [
    track,
    query._id,
    isUpdateQuery,
    isDisabled,
    onApply,
    attributes,
    onUpdateFavoriteChoosen,
    connectionInfoRef,
  ]);

  const onDeleteClick = useCallback(() => {
    track(
      'Query History Favorite Removed',
      {
        id: query._id,
        screen: 'documents',
        isUpdateQuery,
      },
      connectionInfoRef.current
    );
    onDelete(query._id);
  }, [track, query._id, isUpdateQuery, onDelete, connectionInfoRef]);

  return (
    <QueryItemCard
      key={query._id}
      disabled={isDisabled}
      onClick={onCardClick}
      data-testid="favorite-query-list-item"
      header={(isHovered: boolean) => (
        <QueryItemHeading title={query._name} isHovered={true}>
          {isHovered && (
            <CopyActionButton
              onClick={() => copyToClipboard(formatQuery(attributes))}
            />
          )}
          {isHovered && <DeleteActionButton onClick={onDeleteClick} />}
          {isUpdateQuery && !isReadonly && !readOnlyCompass && (
            <OpenBulkUpdateActionButton onClick={onCardClick} />
          )}
        </QueryItemHeading>
      )}
    >
      <QueryItemContent query={attributes} />
    </QueryItemCard>
  );
};

export const FavoriteList = ({
  queries,
  isReadonly,
  onApply,
  onDelete,
  onUpdateFavoriteChoosen,
}: FavoriteActions & {
  queries: FavoriteQuery[];
  isReadonly: boolean;
}) => {
  if (queries.length === 0) {
    return (
      <ZeroGraphic
        title="No saved queries yet."
        text="Start saving your queries to see them here and on the Saved Queries page."
      />
    );
  }
  const content = queries.map((query) => (
    <FavoriteItem
      key={query._id}
      query={query}
      isReadonly={isReadonly}
      onApply={onApply}
      onDelete={onDelete}
      onUpdateFavoriteChoosen={onUpdateFavoriteChoosen}
    />
  ));
  return <>{content}</>;
};

export default connect(
  ({ queryBar: { favoriteQueries, isReadonlyConnection } }: RootState) => ({
    queries: favoriteQueries,
    isReadonly: isReadonlyConnection,
  }),
  {
    onApply: applyFromHistory,
    onDelete: deleteFavoriteQuery,
  }
)(FavoriteList);
