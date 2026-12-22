import React, { useCallback, useEffect, useState } from 'react';
import { GuideCue, type GuideCueProps } from '@leafygreen-ui/guide-cue';
import { css } from '@leafygreen-ui/emotion';
import { spacing } from '@leafygreen-ui/tokens';
import { useId } from '@react-aria/utils';

import { TextArea } from './leafygreen';

const guideCueStyles = css({
  minWidth: spacing[7] * 4,
});

// Omit the props we are handling.
export type FeedbackPopoverProps = Omit<
  GuideCueProps,
  'currentStep' | 'numberOfSteps' | 'children' | 'title'
> & {
  onSubmitFeedback: (text: string) => void;
  placeholder: string;
  label: string;
};

export const FeedbackPopover = ({
  onSubmitFeedback,
  label,
  placeholder,
  setOpen,
  refEl,
  open,
  ...props
}: FeedbackPopoverProps) => {
  const [feedbackText, setFeedbackText] = useState('');
  const feedbackPopoverId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const listener = (event: MouseEvent) => {
      const popover = document.querySelector(
        `[data-popoverid="feedback-popover-${feedbackPopoverId}"]`
      );
      if (!popover) {
        return;
      }

      // Clicked within popover or the trigger.
      if (
        event.composedPath().includes(popover) ||
        event.composedPath().includes(refEl.current!)
      ) {
        return;
      }

      onSubmitFeedback('');
      setOpen(false);
    };

    document.addEventListener('mousedown', listener);
    return () => {
      document.removeEventListener('mousedown', listener);
    };
  }, [feedbackPopoverId, open, setOpen, refEl]);

  const onTextAreaKeyDown = useCallback(
    (evt: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Let IME compositions commit with Enter instead of submitting.
      if (evt.nativeEvent.isComposing || evt.keyCode === 229) {
        return;
      }
      if (evt.key === 'Enter' && !evt.shiftKey) {
        evt.preventDefault();
        onSubmitFeedback(feedbackText);
      } else if (evt.key === 'Escape') {
        evt.preventDefault();
        onSubmitFeedback('');
        setOpen(false);
      }
    },
    [feedbackText, setOpen, onSubmitFeedback]
  );

  return (
    <GuideCue
      tooltipClassName={guideCueStyles}
      numberOfSteps={1}
      currentStep={1}
      data-popoverid={`feedback-popover-${feedbackPopoverId}`}
      title=""
      tooltipAlign="bottom"
      refEl={refEl}
      onPrimaryButtonClick={() => onSubmitFeedback(feedbackText)}
      buttonText="Submit"
      setOpen={setOpen}
      open={open}
      {...props}
    >
      <TextArea
        label={label}
        data-testid="feedback-popover-textarea"
        placeholder={placeholder}
        value={feedbackText}
        onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
          setFeedbackText(event.target.value)
        }
        onKeyDown={onTextAreaKeyDown}
      />
    </GuideCue>
  );
};
