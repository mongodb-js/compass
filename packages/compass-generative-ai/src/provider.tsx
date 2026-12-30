import React, { createContext, useContext, useEffect, useMemo } from 'react';
import {
  preferencesLocator,
  usePreference,
} from '@mongodb-js/compass-preferences-model/provider';
import { useLogger } from '@mongodb-js/compass-logging/provider';
import { atlasServiceLocator } from '@mongodb-js/atlas-service/provider';
import {
  createServiceLocator,
  createServiceProvider,
} from '@mongodb-js/compass-app-registry';
import { atlasAdminApiServiceLocator } from '@mongodb-js/atlas-admin-api/provider';
import { telemetryLocator } from '@mongodb-js/compass-telemetry/provider';
import {
  createAssistantClient,
  type AssistantClient,
  type Surface,
} from '@mongodb-js/assistant-sdk';
import { ToolsController } from './tools-controller';
import { AtlasAiService } from './atlas-ai-service';

const AtlasAiServiceContext = createContext<AtlasAiService | null>(null);

export const AtlasAiServiceProvider: React.FC<{
  apiURLPreset: 'private-api' | 'cloud';
  children?: React.ReactNode;
}> = createServiceProvider(function AtlasAiServiceProvider({
  apiURLPreset,
  children,
}) {
  const logger = useLogger('ATLAS-AI-SERVICE');
  const preferences = preferencesLocator();
  const atlasService = atlasServiceLocator();

  const aiService = useMemo(() => {
    return new AtlasAiService({
      apiURLPreset,
      atlasService,
      preferences,
      logger,
    });
  }, [apiURLPreset, preferences, logger, atlasService]);

  return (
    <AtlasAiServiceContext.Provider value={aiService}>
      {children}
    </AtlasAiServiceContext.Provider>
  );
});

function useAtlasAiServiceContext(): AtlasAiService {
  const service = useContext(AtlasAiServiceContext);
  if (!service) {
    throw new Error('No AtlasAiService available in this context');
  }
  return service;
}

export const atlasAiServiceLocator = createServiceLocator(
  useAtlasAiServiceContext,
  'atlasAiServiceLocator'
);
export { AtlasAiService } from './atlas-ai-service';

const AssistantClientContext = createContext<AssistantClient | null>(null);

export const AssistantClientProvider: React.FC<{
  surface: Surface;
  children?: React.ReactNode;
}> = createServiceProvider(function AssistantClientProvider({
  surface,
  children,
}) {
  const atlasService = atlasServiceLocator();
  const telemetryAnonymousId = usePreference('telemetryAnonymousId');

  const client = useMemo(() => {
    return createAssistantClient({
      surface,
      fetch: atlasService.authenticatedFetch.bind(atlasService),
      analytics: () => ({ segmentAnonymousId: telemetryAnonymousId }),
    });
  }, [surface, atlasService, telemetryAnonymousId]);

  return (
    <AssistantClientContext.Provider value={client}>
      {children}
    </AssistantClientContext.Provider>
  );
});

function useAssistantClientContext(): AssistantClient {
  const client = useContext(AssistantClientContext);
  if (!client) {
    throw new Error('No AssistantClient available in this context');
  }
  return client;
}

export const assistantClientLocator = createServiceLocator(
  useAssistantClientContext,
  'assistantClientLocator'
);
export type { AssistantClient } from '@mongodb-js/assistant-sdk';

// Export the hook for direct use outside the plugin registration lifecycle.
export const useAssistantClient = useAssistantClientContext;

const ToolsControllerContext = createContext<ToolsController | null>(null);

export const ToolsControllerProvider: React.FC<{
  children?: React.ReactNode;
}> = createServiceProvider(function ToolsControllerProvider({ children }) {
  const logger = useLogger('TOOLS-CONTROLLER');
  const preferences = preferencesLocator();
  const atlasAdminApi = atlasAdminApiServiceLocator();
  const track = telemetryLocator();

  const telemetryAnonymousId = usePreference('telemetryAnonymousId');

  const toolsController = useMemo(() => {
    return new ToolsController({
      logger,
      getTelemetryAnonymousId: () => telemetryAnonymousId ?? '',
      track,
      // we will set this later through setContext()
      enableMCPTelemetry: false,
      preferences,
      atlasAdminApi,
    });
  }, [logger, telemetryAnonymousId, track, preferences, atlasAdminApi]);

  useEffect(() => {
    return () => {
      // in case it was ever started
      void toolsController.stopServer();
    };
  }, [toolsController]);

  return (
    <ToolsControllerContext.Provider value={toolsController}>
      {children}
    </ToolsControllerContext.Provider>
  );
});

function useToolsControllerContext(): ToolsController {
  const service = useContext(ToolsControllerContext);
  if (!service) {
    throw new Error('No ToolsController available in this context');
  }
  return service;
}

export const toolsControllerLocator = createServiceLocator(
  useToolsControllerContext,
  'toolsControllerLocator'
);
export { ToolsController } from './tools-controller';
export type { ToolGroup } from './tools-controller';

// Export the hook for direct use in components
export const useToolsController = useToolsControllerContext;

export {
  getAvailableTools,
  READ_ONLY_DATABASE_TOOLS,
  doesToolUseConnection,
  isReadOnlyTool,
  isAtlasTool,
} from './available-tools';
export {
  AI_MODEL_AGENT_VERSION,
  AI_MODEL_CHAT_VERSION,
  AI_MODEL_SLIM_VERSION,
} from './model-version';

export {
  AIExperienceEntry,
  GenerativeAIInput,
  createAIPlaceholderHTMLPlaceholder,
} from './components';

export {
  AtlasAiServiceInvalidInputError,
  AtlasAiServiceApiResponseParseError,
} from './atlas-ai-errors';

export type { MockDataSchemaRequest } from './atlas-ai-service';

export type { AtlasConnectionDebugResult } from './tools/debug-connection';
