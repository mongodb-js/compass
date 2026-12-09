import {
  createAssistant,
  createAssistantClient,
  type Assistant,
  type AssistantClient,
} from '@mongodb-js/assistant-sdk';
import type { AtlasService } from '@mongodb-js/atlas-service/provider';
import type { Logger } from '@mongodb-js/compass-logging';
import { AI_MODEL_SLIM_VERSION } from '../model-version';

export function createNlqAssistantClient({
  atlasService,
  logger,
  getAnalyticsId,
}: {
  atlasService: AtlasService;
  logger: Logger;
  getAnalyticsId: () => string;
}): AssistantClient {
  return createAssistantClient({
    surface: 'compass',
    baseUrl: atlasService.assistantApiEndpoint(),
    fetch: atlasService.fetch.bind(atlasService),
    analytics: () => ({ analyticsId: getAnalyticsId() }),
    logger: {
      debug: logger.debug.bind(logger),
      error: (message, fields) =>
        logger.log.error(
          logger.mongoLogId(1_001_000_475),
          'ASSISTANT_SDK',
          message,
          fields
        ),
      warn: (message, fields) =>
        logger.log.warn(
          logger.mongoLogId(1_001_000_476),
          'ASSISTANT_SDK',
          message,
          fields
        ),
    },
    onEvent: (event) => {
      logger.debug(`Assistant SDK event: ${event.name}`, event);
    },
  });
}

export function createNlqAssistant({
  client,
  sensitiveStorage,
  getInstructions,
}: {
  client: AssistantClient;
  sensitiveStorage: boolean;
  getInstructions: () => string;
}): Assistant {
  return createAssistant({
    client,
    model: AI_MODEL_SLIM_VERSION,
    entrypoint: 'natural-language-to-mql',
    privacy: { sensitiveStorage, store: false },
    prepareTurn: () => ({ instructions: getInstructions() }),
  });
}
