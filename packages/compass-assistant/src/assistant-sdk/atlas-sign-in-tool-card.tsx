import React, { useCallback } from 'react';
import {
  ActionCard,
  ActionCardHeader,
  ActionCardContent,
  ActionCardFooter,
} from '@via-ds/components/action-card';
import { Button } from '@via-ds/components/button';
import {
  useAtlasLoginActions,
  useAtlasSignInStatus,
} from '@mongodb-js/atlas-service/provider';
import type { AtlasSignInEntrypoint } from '@mongodb-js/compass-telemetry';
import { useTelemetry } from '@mongodb-js/compass-telemetry/provider';
import type { ToolCallRendererProps } from '@mongodb-js/assistant-ui';

function getSignInEntrypoint(toolName: string): AtlasSignInEntrypoint {
  return `assistant-tool-${toolName}`;
}

const ATLAS_SIGN_IN_FAILED_REASON =
  'Atlas sign in failed, so the tool could not run.';

export const AtlasSignInToolCard: React.FunctionComponent<
  ToolCallRendererProps
> = ({ toolCall, onApprovalDecision }) => {
  const atlasSignInStatus = useAtlasSignInStatus();
  const isUserSignedIn = !!atlasSignInStatus.user;
  const isSignInInProgress = atlasSignInStatus.state === 'in-progress';
  const { signIn } = useAtlasLoginActions();
  const track = useTelemetry();

  const handleApprove = useCallback(() => {
    if (isUserSignedIn) {
      onApprovalDecision({ type: 'approve' });
      return;
    }
    track('Atlas Sign In Prompt Shown', {
      entrypoint: getSignInEntrypoint(toolCall.name),
    });
    signIn({ entrypoint: getSignInEntrypoint(toolCall.name) })
      .then((result) => {
        if (result.status === 'success') {
          onApprovalDecision({ type: 'approve' });
        } else if (result.status !== 'timed-out') {
          onApprovalDecision({
            type: 'reject',
            reason: ATLAS_SIGN_IN_FAILED_REASON,
          });
        }
      })
      .catch(() =>
        onApprovalDecision({
          type: 'reject',
          reason: ATLAS_SIGN_IN_FAILED_REASON,
        })
      );
  }, [isUserSignedIn, signIn, onApprovalDecision, toolCall.name, track]);

  const handleReject = useCallback(() => {
    onApprovalDecision({
      type: 'reject',
      reason: 'The user declined this tool call.',
    });
  }, [onApprovalDecision]);

  if (toolCall.status === 'pending-approval') {
    return (
      <ActionCard isCollapsible={false}>
        <ActionCardHeader>
          {isUserSignedIn
            ? `Run ${toolCall.name}?`
            : isSignInInProgress
              ? `Connecting with Atlas to run ${toolCall.name}...`
              : `Connect with Atlas and run ${toolCall.name}?`}
        </ActionCardHeader>
        <ActionCardFooter>
          <Button onClick={handleReject} isDisabled={isSignInInProgress}>
            {isUserSignedIn ? 'Cancel' : 'Skip'}
          </Button>
          <Button
            variant="primary"
            onClick={handleApprove}
            isDisabled={isSignInInProgress}
          >
            {isUserSignedIn ? 'Run' : 'Connect to Atlas'}
          </Button>
        </ActionCardFooter>
      </ActionCard>
    );
  }

  if (toolCall.status === 'running') {
    return (
      <ActionCard isCollapsible={false}>
        <ActionCardHeader>Running {toolCall.name}...</ActionCardHeader>
      </ActionCard>
    );
  }

  return (
    <ActionCard isCollapsible={true}>
      <ActionCardHeader>
        {toolCall.status === 'succeeded'
          ? `Ran ${toolCall.name}`
          : `${toolCall.name} ${toolCall.status}`}
      </ActionCardHeader>
      <ActionCardContent>
        <pre>
          {toolCall.error ?? JSON.stringify(toolCall.output ?? {}, null, 2)}
        </pre>
      </ActionCardContent>
    </ActionCard>
  );
};
