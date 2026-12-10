import React, { createContext, useContext, useState } from 'react';
import { connect } from 'react-redux';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import type { ThunkAction } from 'redux-thunk';
import type { Action, AnyAction } from 'redux';
import {
  registerCompassPlugin,
  type ActivateHelpers,
} from '@mongodb-js/compass-app-registry';
import {
  atlasServiceLocator,
  type AtlasService,
} from '@mongodb-js/atlas-service/provider';
import {
  toolsControllerLocator,
  type ToolsController,
} from '@mongodb-js/compass-generative-ai/provider';
import {
  preferencesLocator,
  usePreference,
  type PreferencesAccess,
} from '@mongodb-js/compass-preferences-model/provider';
import {
  createLoggerLocator,
  type Logger,
} from '@mongodb-js/compass-logging/provider';
import { DrawerSection, useDarkMode } from '@mongodb-js/compass-components';
import type { Assistant } from '@mongodb-js/assistant-sdk';
import { AssistantChat, type ToolRenderers } from '@mongodb-js/assistant-ui';
import { ViaProvider } from '@via-ds/components/provider';
import '@via-ds/components/index.css';
import { useAssistantGlobalState } from '../assistant-global-state';
import type { ActiveConnectionInfo } from '../assistant-global-state';
import { AtlasConnectionStatus } from '../components/atlas-connection-status';
import { createAssistantSdk } from './create-assistant-sdk';
import { AtlasSignInToolCard } from './atlas-sign-in-tool-card';

export const AI_ASSISTANT_SDK_DRAWER_ID = 'compass-ai-assistant-sdk-drawer';

const TOOL_RENDERERS: ToolRenderers = {
  'atlas-connection-error-debugger': AtlasSignInToolCard,
};

const AiAssistantSdkContext = createContext<Assistant | null>(null);

function useAiAssistantSdk(): Assistant {
  const assistant = useContext(AiAssistantSdkContext);
  if (!assistant) {
    throw new Error(
      'useAiAssistantSdk must be used within a CompassAiAssistantSdkProvider'
    );
  }
  return assistant;
}

type AiAssistantSdkState = Record<string, never>;

type AiAssistantSdkExtraArgs = {
  assistant: Assistant;
  activeConnectionRef: { current: ActiveConnectionInfo | null };
};

type AiAssistantSdkThunkAction<R, A extends Action = AnyAction> = ThunkAction<
  R,
  AiAssistantSdkState,
  AiAssistantSdkExtraArgs,
  A
>;

const reducer = (state: AiAssistantSdkState = {}): AiAssistantSdkState => state;

function getAssistant(): AiAssistantSdkThunkAction<Assistant> {
  return (_dispatch, _getState, { assistant }) => assistant;
}

function getActiveConnectionRef(): AiAssistantSdkThunkAction<{
  current: ActiveConnectionInfo | null;
}> {
  return (_dispatch, _getState, { activeConnectionRef }) => activeConnectionRef;
}

function activate(
  { appNameForPrompt }: { appNameForPrompt: string },
  {
    atlasService,
    toolsController,
    logger,
  }: {
    atlasService: AtlasService;
    toolsController: ToolsController;
    preferences: PreferencesAccess;
    logger: Logger;
  },
  { cleanup }: ActivateHelpers
) {
  const activeConnectionRef: { current: ActiveConnectionInfo | null } = {
    current: null,
  };

  const assistant = createAssistantSdk({
    appNameForPrompt,
    atlasService,
    toolsController,
    logger,
    getActiveConnection: () => activeConnectionRef.current,
  });

  const store = createStore(
    reducer,
    {},
    applyMiddleware(thunk.withExtraArgument({ assistant, activeConnectionRef }))
  );

  return {
    store,
    deactivate: () => {
      void assistant.dispose();
      cleanup();
    },
  };
}

const CompassAiAssistantSdkProviderInner: React.FunctionComponent<
  React.PropsWithChildren<{
    getAssistant: () => Assistant;
    getActiveConnectionRef: () => {
      current: ActiveConnectionInfo | null;
    };
  }>
> = ({
  getAssistant: getAssistantAction,
  getActiveConnectionRef: getActiveConnectionRefAction,
  children,
}) => {
  // Both are stable instances created once in activate() and never change.
  const [assistant] = useState(getAssistantAction);
  const [activeConnectionRef] = useState(getActiveConnectionRefAction);

  const globalState = useAssistantGlobalState();
  // Written here (not an effect) so prepareTurn, which runs outside React on
  // the SDK's own schedule, always reads the connection active as of the
  // latest render — the same escape hatch useCurrentValueRef uses.
  // eslint-disable-next-line react-hooks/refs
  activeConnectionRef.current =
    globalState.activeConnections.find((connection) => {
      return (
        globalState.activeWorkspace &&
        'connectionId' in globalState.activeWorkspace &&
        globalState.activeWorkspace.connectionId === connection.id
      );
    }) ?? null;

  return (
    <AiAssistantSdkContext.Provider value={assistant}>
      {children}
    </AiAssistantSdkContext.Provider>
  );
};

const ConnectedProvider = connect(null, {
  getAssistant,
  getActiveConnectionRef,
})(CompassAiAssistantSdkProviderInner);

export const CompassAiAssistantSdkProvider = registerCompassPlugin(
  {
    name: 'CompassAiAssistantSdk',
    component: function CompassAiAssistantSdkComponent({
      children,
    }: React.PropsWithChildren<{
      appNameForPrompt: string;
    }>) {
      return <ConnectedProvider>{children}</ConnectedProvider>;
    },
    activate,
  },
  {
    atlasService: atlasServiceLocator,
    toolsController: toolsControllerLocator,
    preferences: preferencesLocator,
    logger: createLoggerLocator('COMPASS-AI-ASSISTANT-SDK'),
  }
);

export const CompassAiAssistantSdkDrawer: React.FunctionComponent<{
  appName: string;
}> = ({ appName }) => {
  const assistant = useAiAssistantSdk();
  const enabled = usePreference('enableAiAssistantSdk');
  const enableAtlasConnectionErrorDebuggerTool = usePreference(
    'enableAtlasConnectionErrorDebuggerTool'
  );
  const [expanded, setExpanded] = useState(false);
  const darkMode = useDarkMode();

  if (!enabled) {
    return null;
  }

  return (
    <DrawerSection
      id={AI_ASSISTANT_SDK_DRAWER_ID}
      title="MongoDB Assistant (AI SDK)"
      label="MongoDB Assistant (AI SDK)"
      glyph="Sparkle"
      fullscreen={expanded}
      // AssistantChat implements its own internal scroll region; a second,
      // ancestor scroll container fights with it instead of helping.
      scrollable={false}
    >
      <ViaProvider colorScheme={darkMode ? 'dark' : 'light'}>
        <AssistantChat
          assistant={assistant}
          expanded={expanded}
          onExpandedChange={setExpanded}
          toolRenderers={TOOL_RENDERERS}
          placeholder={`Ask the ${appName} assistant (AI SDK)`}
          banner={
            enableAtlasConnectionErrorDebuggerTool ? (
              <AtlasConnectionStatus />
            ) : undefined
          }
        />
      </ViaProvider>
    </DrawerSection>
  );
};
