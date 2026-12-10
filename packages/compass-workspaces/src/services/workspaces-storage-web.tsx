import React from 'react';
import { AtlasUserDataBackend, UserData } from '@mongodb-js/compass-user-data';
import type { AtlasService } from '@mongodb-js/atlas-service/provider';
import { WorkspacesStateSchema } from '@mongodb-js/workspace-info';
import { EJSON } from 'bson';
import { useInitialValue } from '@mongodb-js/compass-components';
import { WorkspacesStorageServiceContext } from './workspaces-storage';

export const WorkspacesStorageServiceProviderWeb: React.FunctionComponent<{
  orgId: string;
  projectId: string;
  atlasService: AtlasService;
  children?: React.ReactNode;
}> = ({ orgId, projectId, atlasService, children }) => {
  const storageRef = useInitialValue<UserData<typeof WorkspacesStateSchema>>(
    new UserData(
      WorkspacesStateSchema,
      'WorkspacesState',
      new AtlasUserDataBackend(atlasService, { orgId, projectId }),
      {
        serialize: (content) =>
          EJSON.stringify(content, {
            relaxed: false,
          }),
        deserialize: (content: string) => EJSON.parse(content),
      }
    )
  );
  return (
    <WorkspacesStorageServiceContext.Provider value={storageRef}>
      {children}
    </WorkspacesStorageServiceContext.Provider>
  );
};
