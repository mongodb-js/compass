import {
  createAssistant,
  createAssistantClient,
  type Assistant,
} from '@mongodb-js/assistant-sdk';
import type { AtlasService } from '@mongodb-js/atlas-service/provider';
import type { ToolsController } from '@mongodb-js/compass-generative-ai/provider';
import { AI_MODEL_AGENT_VERSION } from '@mongodb-js/compass-generative-ai/provider';
import type { Logger } from '@mongodb-js/compass-logging/provider';
import { buildConversationInstructionsPrompt } from '../prompts';
import type { ActiveConnectionInfo } from '../assistant-global-state';

export function createAssistantSdk({
  appNameForPrompt,
  atlasService,
  toolsController,
  logger,
  getActiveConnection,
}: {
  appNameForPrompt: string;
  atlasService: AtlasService;
  toolsController: ToolsController;
  logger: Logger;
  /** Read fresh in `prepareTurn`, which runs before every user turn. */
  getActiveConnection: () => ActiveConnectionInfo | null;
}): Assistant {
  const client = createAssistantClient({
    surface: 'compass',
    baseUrl: () => atlasService.assistantApiEndpoint(),
    fetch: atlasService.fetch.bind(atlasService),
    logger: {
      debug: logger.debug.bind(logger),
      error: (message, fields) =>
        logger.log.error(
          logger.mongoLogId(1_001_000_470),
          'AI_ASSISTANT_SDK',
          message,
          fields
        ),
      warn: (message, fields) =>
        logger.log.warn(
          logger.mongoLogId(1_001_000_471),
          'AI_ASSISTANT_SDK',
          message,
          fields
        ),
    },
    onEvent: (event) => {
      logger.debug(`Assistant SDK event: ${event.name}`, event);
    },
  });

  return createAssistant({
    client,
    model: AI_MODEL_AGENT_VERSION,
    entrypoint: 'prompt-response',
    privacy: { store: false },
    prepareTurn: async () => {
      const activeConnection = getActiveConnection();
      const connectionId =
        activeConnection && activeConnection.connectOptions
          ? activeConnection.id
          : null;

      if (connectionId && activeConnection?.connectOptions) {
        toolsController.setActiveTools(new Set(['db-read']));
        toolsController.setContext({
          enableMCPTelemetry: false,
          connections: [
            {
              connectionId: activeConnection.id,
              connectionString:
                activeConnection.connectionOptions.connectionString,
              connectOptions: activeConnection.connectOptions,
            },
          ],
        });
        await toolsController.startServer();
      } else {
        toolsController.setActiveTools(new Set());
      }

      return {
        instructions: buildConversationInstructionsPrompt({
          target: appNameForPrompt,
        }),
        tools: toolsController.getActiveAssistantTools({ connectionId }),
      };
    },
  });
}
