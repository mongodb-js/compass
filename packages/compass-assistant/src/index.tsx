export {
  CompassAssistantProvider,
  useAssistantProjectId,
} from './compass-assistant-provider';
export { CompassAssistantDrawer } from './compass-assistant-drawer';
export {
  useAssistantActions,
  compassAssistantServiceLocator,
  AssistantActionsContext,
} from './compass-assistant-provider';
export type { CompassAssistantService } from './compass-assistant-provider';
export type { ProactiveInsightsContext, EntryPointMessage } from './prompts';
export { APP_NAMES_FOR_PROMPT } from './prompts';
export { useSyncAssistantGlobalState } from './assistant-global-state';
export {
  CompassAiAssistantSdkProvider,
  CompassAiAssistantSdkDrawer,
} from './assistant-sdk/compass-ai-assistant-sdk';
