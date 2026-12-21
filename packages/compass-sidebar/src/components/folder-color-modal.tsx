import React, { useState } from 'react';
import {
  Checkbox,
  FormModal,
  css,
  spacing,
} from '@mongodb-js/compass-components';
import { useConnectionColor } from '@mongodb-js/connection-form';
import { ColorSwatchPicker } from './color-swatch-picker';

const checkboxStyles = css({
  marginTop: spacing[400],
});

export type FolderColorModalProps = {
  open: boolean;
  folderName: string;
  /** Color code, e.g. `color1`; undefined means no color. */
  initialColor?: string;
  connectionsCount: number;
  onSubmit(color: string | undefined, applyToConnections: boolean): void;
  onClose(): void;
};

export function FolderColorModal({
  open,
  folderName,
  initialColor,
  connectionsCount,
  onSubmit,
  onClose,
}: FolderColorModalProps) {
  const { connectionColorCodes } = useConnectionColor();
  const validInitialColor = (connectionColorCodes() as string[]).includes(
    initialColor ?? ''
  )
    ? initialColor
    : undefined;
  const [color, setColor] = useState(validInitialColor);
  const [applyToConnections, setApplyToConnections] = useState(false);

  // Re-seed on open, same as FolderModal.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setColor(validInitialColor);
      setApplyToConnections(false);
    }
  }

  return (
    <FormModal
      open={open}
      data-testid="folder-color-modal"
      title="Assign color"
      subtitle={`Choose a color for “${folderName}”.`}
      submitButtonText="Apply"
      onSubmit={() => onSubmit(color, applyToConnections)}
      onCancel={onClose}
    >
      <ColorSwatchPicker value={color} onChange={setColor} />
      {connectionsCount > 0 && (
        <Checkbox
          className={checkboxStyles}
          data-testid="folder-color-apply-to-connections"
          label={`Apply this color to ${
            connectionsCount === 1
              ? 'the connection'
              : `all ${connectionsCount} connections`
          } in the folder`}
          checked={applyToConnections}
          onChange={(event) => setApplyToConnections(event.target.checked)}
        />
      )}
    </FormModal>
  );
}
