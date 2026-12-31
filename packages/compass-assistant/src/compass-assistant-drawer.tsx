import React, { useCallback, useContext } from 'react';
import {
  css,
  DrawerSection,
  Icon,
  IconButton,
  showConfirmation,
  spacing,
  Tooltip,
} from '@mongodb-js/compass-components';
import {
  useIsAIFeatureEnabled,
  usePreference,
} from '@mongodb-js/compass-preferences-model/provider';
import { UUID } from 'bson';
import { AssistantChat } from './components/assistant-chat';
import {
  ASSISTANT_DRAWER_ID,
  AssistantContext,
  type ThreadedChat,
} from './compass-assistant-provider';
import { useChat } from './@ai-sdk/react/use-chat';
import { stopChat } from './utils';

const assistantTitleStyles = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
});

const assistantTitleTextWrapperStyles = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  transition: 'transform 0.16s ease-in',

  // Shrink the title text and badge when the drawer is narrow
  '@container (width < 320px)': {
    '&': {
      transform: 'scale(0.8) translateX(-10%)',
    },
  },
});

const assistantTitleTextStyles = css({
  marginRight: spacing[200],
});

/**
 * Switch between the legacy and Assistant SDK implementations of the Chat
 * Drawer. Only one mounts at a time, so switching the flag starts a new
 * chat rather than migrating state.
 *
 * This component can be placed at any level in the component tree as long
 * as it's within an AssistantProvider.
 */
export const CompassAssistantDrawer: React.FunctionComponent<{
  appName: string;
  autoOpen?: boolean;
  hasNonGenuineConnections?: boolean;
}> = (props) => {
  const enableAiAssistantSdkDev = usePreference('enableAiAssistantSdkDev');

  if (enableAiAssistantSdkDev) {
    // The Assistant SDK drawer is implemented in a later milestone.
    return null;
  }

  return <LegacyCompassAssistantDrawer {...props} />;
};

const LegacyCompassAssistantDrawer: React.FunctionComponent<{
  appName: string;
  autoOpen?: boolean;
  hasNonGenuineConnections?: boolean;
}> = ({ appName, autoOpen, hasNonGenuineConnections = false }) => {
  const chat = useContext(AssistantContext);

  const enableAIAssistant = usePreference('enableAIAssistant');
  const isAiFeatureEnabled = useIsAIFeatureEnabled();

  if (!enableAIAssistant || !isAiFeatureEnabled) {
    return null;
  }

  if (!chat) {
    throw new Error(
      'CompassAssistantDrawer must be used within an CompassAssistantProvider'
    );
  }

  return (
    <DrawerSection
      id={ASSISTANT_DRAWER_ID}
      title={
        <div className={assistantTitleStyles}>
          <div className={assistantTitleTextWrapperStyles}>
            <span className={assistantTitleTextStyles}>MongoDB Assistant</span>
          </div>
          <ClearChatButton chat={chat} />
        </div>
      }
      label="MongoDB Assistant"
      glyph={'Assistant'}
      autoOpen={autoOpen}
      guideCue={{
        cueId: 'assistant-drawer',
        title: 'Introducing MongoDB Assistant',
        description: `AI-powered assistant to intelligently guide you through your database tasks. Get expert MongoDB help and streamline your workflow directly within ${appName}.`,
        buttonText: 'Got it',
        tooltipAlign: 'left',
        tooltipJustify: 'start',
      }}
    >
      <AssistantChat
        chat={chat}
        hasNonGenuineConnections={hasNonGenuineConnections}
      />
    </DrawerSection>
  );
};

export const ClearChatButton: React.FunctionComponent<{
  chat: ThreadedChat;
}> = ({ chat }) => {
  const { clearError } = useChat({ chat });

  const handleClearChat = useCallback(async () => {
    const confirmed = await showConfirmation({
      title: 'Clear this chat?',
      description:
        'The current chat will be cleared, and chat history will not be retrievable.',
      buttonText: 'Clear chat',
      variant: 'danger',
      'data-testid': 'assistant-confirm-clear-chat-modal',
    });
    if (confirmed) {
      await stopChat(chat);
      clearError();

      // One chat instance is used for the entire Assistant service, so a new
      // thread id is what marks a cleared conversation as a new chat. It is
      // used by e.g. SuggestedPrompts to reset the selected index.
      // eslint-disable-next-line react-hooks/immutability
      chat.threadId = new UUID().toString();

      // Set messages directly on the chat instance (not through the hook's
      // setMessages) to avoid a race with the stream's jobExecutor queue
      // which can push buffered chunks after stop() resolves.
      chat.messages = chat.messages.filter(
        (message) => message.metadata?.isPermanent
      );
    }
  }, [clearError, chat]);

  const isChatEmpty =
    chat.messages.filter((message) => !message.metadata?.isPermanent).length ===
    0;

  if (isChatEmpty) {
    return null;
  }

  return (
    <Tooltip
      trigger={
        <IconButton
          onClick={() => {
            void handleClearChat();
          }}
          title="Clear chat"
          aria-label="Clear chat"
          aria-hidden={true}
          data-testid="assistant-clear-chat"
        >
          <Icon glyph="Eraser" />
        </IconButton>
      }
    >
      Clear chat
    </Tooltip>
  );
};
