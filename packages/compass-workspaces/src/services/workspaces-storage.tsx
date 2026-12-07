import { createServiceLocator } from '@mongodb-js/compass-app-registry';
import type { UserData } from '@mongodb-js/compass-user-data';
import React, { useContext } from 'react';
import type { WorkspacesStateSchema } from '@mongodb-js/workspace-info';

export type WorkspacesStorage = Pick<
  UserData<typeof WorkspacesStateSchema>,
  'readOne' | 'write'
>;

const throwIfNotTestEnv = () => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error("Can't find Workspaces storage service in React context");
  }
};

export const noopWorkspacesStorageService: WorkspacesStorage = {
  readOne() {
    throwIfNotTestEnv();
    return Promise.resolve(undefined);
  },
  write() {
    throwIfNotTestEnv();
    return Promise.resolve(true);
  },
};

export const WorkspacesStorageServiceContext =
  React.createContext<WorkspacesStorage>(noopWorkspacesStorageService);

export const workspacesStorageServiceLocator = createServiceLocator(() => {
  const service = useContext(WorkspacesStorageServiceContext);
  return service;
}, 'workspacesStorageServiceLocator');
