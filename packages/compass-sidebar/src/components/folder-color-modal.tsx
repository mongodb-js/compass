import React, { useState } from 'react';
import {
  Checkbox,
  FormModal,
  css,
  spacing,
} from '@mongodb-js/compass-components';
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
  const [color, setColor] = useState(initialColor);
  const [applyToConnections, setApplyToConnections] = useState(false);

  // Re-seed on open, same as FolderModal.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setColor(initialColor);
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
      <ColorSwatchPicker
        name="folder-color"
        value={color}
        onChange={setColor}
      />
      {connectionsCount > 0 && (
        <Checkbox
          className={checkboxStyles}
          data-testid="folder-color-apply-to-connections"
          label={`Apply this color to all ${connectionsCount} ${
            connectionsCount === 1 ? 'connection' : 'connections'
          } in the folder`}
          checked={applyToConnections}
          onChange={(event) => setApplyToConnections(event.target.checked)}
        />
      )}
    </FormModal>
  );
}
