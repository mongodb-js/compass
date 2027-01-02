import { type DevtoolsConnectOptions } from '@mongosh/service-provider-node-driver';
import type { ConnectionInfo } from '@mongodb-js/connection-info';
import type {
  WorkspaceTab,
  CollectionSubtab,
} from '@mongodb-js/workspace-info';
import type { CollectionMetadata } from '@mongodb-js/mongodb-collection-model';
import React, { useEffect } from 'react';
import { APP_NAMES_FOR_PROMPT } from './prompts';

export type ActiveConnectionInfo = ConnectionInfo & {
  connectOptions: DevtoolsConnectOptions | null;
};

export type GlobalState = {
  activeConnections: ActiveConnectionInfo[];
  activeWorkspace: WorkspaceTab | null;
  activeCollectionMetadata: CollectionMetadata | null;
  currentQuery: string | null;
  currentPipeline: string | null;
  activeCollectionSubTab: CollectionSubtab | null;
  appNameForPrompt: string;
};

const INITIAL_STATE: Omit<GlobalState, 'appNameForPrompt'> = {
  activeConnections: [],
  activeWorkspace: null,
  activeCollectionMetadata: null,
  currentQuery: null,
  currentPipeline: null,
  activeCollectionSubTab: null,
};

const AssistantGlobalStateContext = React.createContext<GlobalState>({
  ...INITIAL_STATE,
  appNameForPrompt: APP_NAMES_FOR_PROMPT.Compass,
});

const AssistantGlobalSetStateContext = React.createContext<
  React.Dispatch<React.SetStateAction<GlobalState>>
>(() => undefined);

export const AssistantGlobalStateProvider: React.FunctionComponent<{
  children?: React.ReactNode;
  appNameForPrompt?: string;
}> = ({ children, appNameForPrompt }) => {
  const [globalState, setGlobalState] = React.useState<GlobalState>(() => ({
    ...INITIAL_STATE,
    // Set once: the app name doesn't change for the lifetime of the app shell.
    appNameForPrompt: appNameForPrompt ?? APP_NAMES_FOR_PROMPT.Compass,
  }));
  return (
    <AssistantGlobalStateContext.Provider value={globalState}>
      <AssistantGlobalSetStateContext.Provider value={setGlobalState}>
        {children}
      </AssistantGlobalSetStateContext.Provider>
    </AssistantGlobalStateContext.Provider>
  );
};

export function useSyncAssistantGlobalState<T extends keyof GlobalState>(
  stateKey: T,
  newState: GlobalState[T]
) {
  const setState = React.useContext(AssistantGlobalSetStateContext);
  useEffect(() => {
    setState((prevState) => {
      const state = {
        ...prevState,
        [stateKey]: newState,
      };

      // Get rid of some non-sensical states incase the user switches away from
      // a collection tab to something that is not a collection tab.
      // activeConnections and activeWorkspace will get updated no matter
      // how/where the user navigates because those concepts are always
      // "present" in a way that an active collection is not.
      if (state.activeWorkspace?.type !== 'Collection') {
        state.activeCollectionMetadata = null;
        state.activeCollectionSubTab = null;
      }

      return state;
    });
  }, [newState, setState, stateKey]);
}

export function useAssistantGlobalState() {
  return React.useContext(AssistantGlobalStateContext);
}
