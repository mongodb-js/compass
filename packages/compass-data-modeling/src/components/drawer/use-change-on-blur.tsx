import { useSyncStateOnPropChange } from '@mongodb-js/compass-components';
import { useState } from 'react';

export function useChangeOnBlur(
  value: string,
  onChange: (newVal: string) => void
): {
  value: string;
  onChange: React.ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur: React.FocusEventHandler;
  onKeyDown: React.KeyboardEventHandler;
} {
  const [_value, setValue] = useState(value);
  // Usually this is in sync with local `_value`, but if it's changed
  // externally, we sync it back
  useSyncStateOnPropChange(() => {
    setValue(value);
  }, [value]);
  return {
    value: _value,
    onChange: (evt) => {
      setValue(evt.currentTarget.value);
    },
    onBlur: () => {
      onChange(_value);
    },
    onKeyDown: (evt) => {
      // Let IME compositions commit with Enter instead of blurring.
      if (evt.nativeEvent.isComposing || evt.keyCode === 229) {
        return;
      }
      if (evt.key === 'Enter' && !evt.shiftKey) {
        (evt.target as HTMLInputElement | HTMLTextAreaElement).blur?.();
      }
    },
  };
}
