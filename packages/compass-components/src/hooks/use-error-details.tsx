import { css } from '@leafygreen-ui/emotion';
import { spacing } from '@leafygreen-ui/tokens';
import React from 'react';
import { Code, ConfirmationModalVariant } from '../components/leafygreen';
import { showConfirmation } from './use-confirmation';

// Approximate height of the title, paddings and footer that the LeafyGreen
// ConfirmationModal renders around the description.
const MODAL_CHROME_HEIGHT = 200;

// LeafyGreen ConfirmationModal overrides the dialog className, so the dialog
// can't be laid out to shrink its content. Instead the JSON area is the only
// scroll container and is sized so that the whole modal stays within 90vh,
// which keeps the footer visible and avoids nested scrollbars.
const errorDetailsContentStyles = css({
  marginTop: spacing[400],
  maxHeight: `calc(90vh - ${MODAL_CHROME_HEIGHT}px)`,
  overflow: 'auto',
});

export const showErrorDetails = function showErrorDetails({
  details,
  closeAction,
}: {
  details: Record<string, unknown>;
  closeAction: 'back' | 'close';
}) {
  void showConfirmation({
    title: 'Error details',
    description: (
      <div className={errorDetailsContentStyles}>
        <Code
          language="json"
          data-testid="error-details-json"
          id="error-details-json"
        >
          {JSON.stringify(details, undefined, 2)}
        </Code>
      </div>
    ),
    hideCancelButton: true,
    buttonText: closeAction.replace(/\b\w/g, (c) => c.toUpperCase()),
    variant: ConfirmationModalVariant.Default,
  });
};
