import React from 'react';
import { registerCompassPlugin } from '@mongodb-js/compass-app-registry';
import {
  connectionInfoRefLocator,
  dataServiceLocator,
} from '@mongodb-js/compass-connections/provider';
import {
  mongoDBInstanceLocator,
  collectionModelLocator,
} from '@mongodb-js/compass-app-stores/provider';
import { preferencesLocator } from '@mongodb-js/compass-preferences-model/provider';
import { createLoggerLocator } from '@mongodb-js/compass-logging/provider';
import { atlasAiServiceLocator } from '@mongodb-js/compass-generative-ai/provider';
import {
  favoriteQueryStorageAccessLocator,
  recentQueryStorageAccessLocator,
} from '@mongodb-js/my-queries-storage/provider';
import { telemetryLocator } from '@mongodb-js/compass-telemetry/provider';
import QueryBarComponent from './components/query-bar';
import type { QueryBarService } from './components/hooks';
import {
  QueryBarComponentProvider,
  useQueryBarComponent,
  useChangeQueryBarQuery,
  useQueryBarQuery,
  useLastAppliedQuery,
  useIsLastAppliedQueryOutdated,
  queryBarServiceLocator,
} from './components/hooks';
import { activatePlugin } from './stores/query-bar-store';

const QueryBarPlugin = registerCompassPlugin(
  {
    name: 'QueryBar',
    // Query bar is a special case where we render nothing for the purposes of
    // having a store set up. Connected QueryBar component is exported
    // separately and only renders if store is set up. This allows us to render
    // query bar as an actual component inside collection subtabs and share the
    // state between them
    component: function QueryBarStoreProvider({ children }) {
      return (
        <QueryBarComponentProvider value={QueryBarComponent}>
          {children}
        </QueryBarComponentProvider>
      );
    },
    activate: activatePlugin,
  },
  {
    dataService: dataServiceLocator<
      | 'sample'
      | 'getConnectionString'
      | 'collectionStats'
      | 'collectionInfo'
      | 'listCollections'
      | 'isListSearchIndexesSupported'
    >,
    instance: mongoDBInstanceLocator,
    preferences: preferencesLocator,
    logger: createLoggerLocator('COMPASS-QUERY-BAR-UI'),
    track: telemetryLocator,
    connectionInfoRef: connectionInfoRefLocator,
    atlasAiService: atlasAiServiceLocator,
    favoriteQueryStorageAccess: favoriteQueryStorageAccessLocator,
    recentQueryStorageAccess: recentQueryStorageAccessLocator,
    collection: collectionModelLocator,
  }
);

export type ChangeQueryFn = ReturnType<typeof useChangeQueryBarQuery>;

// Rendering query bar only makes sense if query bar store is in the rendering
// tree. If it's not, `useQueryBarComponent` will return a `null` component
export const QueryBar: React.FunctionComponent<
  React.ComponentProps<typeof QueryBarComponent>
> = (props) => {
  const Component = useQueryBarComponent();
  // Component is not created, just accessed via context
  // eslint-disable-next-line react-hooks/static-components
  return <Component {...props}></Component>;
};

export default QueryBarPlugin;
export {
  useChangeQueryBarQuery,
  useQueryBarQuery,
  useLastAppliedQuery,
  useIsLastAppliedQueryOutdated,
  queryBarServiceLocator,
};
export { formatQuery } from './utils/format-query';
export { getQueryAttributes } from './utils/get-query-attributes';
export type { QueryBarService };
export type { BaseQuery as Query } from './constants/query-properties';
