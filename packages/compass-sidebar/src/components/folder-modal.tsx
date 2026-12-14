import React, { useCallback, useState } from 'react';
import {
  Body,
  Button,
  Description,
  Icon,
  FolderIcon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  SearchInput,
  SelectList,
  SpinLoader,
  TextInput,
  css,
  cx,
  palette,
  spacing,
} from '@mongodb-js/compass-components';
import { validateFolderName } from '@mongodb-js/compass-connections/provider';

const textInputStyles = css({
  marginTop: spacing[200],
});

const connectionListStyles = css({
  height: 200,
  overflow: 'auto',
});

const searchInputStyles = css({
  marginTop: spacing[200],
  marginBottom: spacing[200],
});

// Matches the sidebar's empty search results.
const noSearchResultsStyles = css({
  padding: spacing[400],
  textAlign: 'center',
});

const subtitleStyles = css({
  display: 'flex',
  alignItems: 'center',
  gap: spacing[100],
  paddingBottom: spacing[300],
});

const connectionNameStyles = css({ flex: 1 });
const connectionFolderStyles = css({
  color: palette.gray.dark1,
  paddingRight: spacing[200],
});

const footerStyles = css({
  flexDirection: 'row',
  alignItems: 'center',
});
const footerTextStyles = css({ marginRight: 'auto' });
const footerActionsStyles = css({ display: 'flex', gap: spacing[200] });

const SelectListLabel = {
  displayLabelKey: 'label',
  ariaLabelKey: 'name',
  name: 'Connection Name',
} as const;

export type FolderModalConnection = {
  id: string;
  name: string;
  isFavorite: boolean;
  folderName?: string;
};

export type FolderModalProps = {
  open: boolean;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  submitButtonText: string;
  /** Pre-filled value, used when renaming an existing folder. */
  initialName?: string;
  /** Names that would clash with the new one; exclude the folder being renamed. */
  existingNames: string[];
  onSubmit(name: string): void | Promise<void>;
  onClose(): void;
  connectionsStep?: {
    folderName: string;
    submitLabel?: string;
    cancelLabel?: string;
    connections: FolderModalConnection[];
    initialSelectedIds?: string[];
    onSubmit(connectionIds: string[]): void;
  };
};

export function FolderModal({
  open,
  title,
  submitButtonText,
  initialName = '',
  existingNames,
  onSubmit,
  onClose,
  connectionsStep,
}: FolderModalProps) {
  const [name, setName] = useState(initialName);
  // Don't complain the name is empty before the user has typed anything.
  const [isDirty, setIsDirty] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const initialSelectedIds = connectionsStep?.initialSelectedIds ?? [];
  const [selectedIds, setSelectedIds] = useState(initialSelectedIds);
  const [searchTerm, setSearchTerm] = useState('');

  // Re-seed on open so a cancelled edit doesn't leak into the next one; this is
  // done during render rather than in an effect, as React documents:
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(initialName);
      setIsDirty(false);
      setSelectedIds(initialSelectedIds);
      setSearchTerm('');
    }
  }

  const error = validateFolderName(name, existingNames);

  const handleSubmit = useCallback(async () => {
    setIsDirty(true);
    // The button is only aria-disabled, so Enter in the field can still submit.
    if (error || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit(name.trim());
    } finally {
      setIsSubmitting(false);
    }
  }, [error, isSubmitting, name, onSubmit]);

  const showError = isDirty && !!error;

  const filteredConnections = connectionsStep?.connections.filter(
    (connection) =>
      connection.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const isSelectionChanged =
    selectedIds.length !== initialSelectedIds.length ||
    selectedIds.some((id) => !initialSelectedIds.includes(id));

  const step = connectionsStep
    ? {
        key: 'connections',
        title: 'Manage Connections',
        subtitle: (
          <span className={subtitleStyles}>
            <FolderIcon />
            {connectionsStep.folderName}
          </span>
        ),
        nextLabel: connectionsStep.submitLabel ?? 'Add connections',
        previousLabel: connectionsStep.cancelLabel ?? 'Skip',
        isNextDisabled: !isSelectionChanged,
        onNextClick: () => {
          if (isSelectionChanged) {
            connectionsStep.onSubmit(selectedIds);
          }
        },
        footerText: connectionsStep.connections.length > 0 && (
          <>
            <strong>{selectedIds.length}</strong>/
            <strong>{connectionsStep.connections.length}</strong> total{' '}
            {connectionsStep.connections.length === 1
              ? 'connection'
              : 'connections'}{' '}
            selected.
          </>
        ),
      }
    : {
        key: 'name',
        title,
        nextLabel: submitButtonText,
        previousLabel: 'Cancel',
        isNextDisabled: !!error,
        onNextClick: () => void handleSubmit(),
        footerText: null,
      };

  return (
    <Modal
      open={open}
      data-testid="folder-modal"
      setOpen={(isOpen) => {
        if (!isOpen && !isSubmitting) {
          onClose();
        }
      }}
    >
      <ModalHeader title={step.title} subtitle={step.subtitle} />
      <ModalBody>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            step.onNextClick();
          }}
        >
          {connectionsStep && filteredConnections ? (
            connectionsStep.connections.length === 0 ? (
              <Body>There are no connections to add.</Body>
            ) : (
              <>
                <SearchInput
                  className={searchInputStyles}
                  aria-label="Filter by name…"
                  placeholder="Filter by name…"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
                {filteredConnections.length === 0 ? (
                  <Description
                    className={cx(connectionListStyles, noSearchResultsStyles)}
                    data-testid="no-search-results"
                  >
                    No results found
                  </Description>
                ) : (
                  <SelectList
                    className={connectionListStyles}
                    items={filteredConnections.map((connection) => ({
                      id: connection.id,
                      name: connection.name,
                      selected: selectedIds.includes(connection.id),
                      label: (
                        <>
                          <span className={connectionNameStyles}>
                            {connection.name}
                          </span>
                          {connection.folderName && (
                            <span className={connectionFolderStyles}>
                              In {connection.folderName}
                            </span>
                          )}
                        </>
                      ),
                      icon: (
                        <Icon
                          glyph={
                            connection.isFavorite
                              ? 'Favorite'
                              : 'OutlineFavorite'
                          }
                        />
                      ),
                    }))}
                    label={SelectListLabel}
                    onChange={(items) =>
                      // Keep selections hidden by the search.
                      setSelectedIds([
                        ...selectedIds.filter(
                          (id) => !items.some((item) => item.id === id)
                        ),
                        ...items
                          .filter((item) => item.selected)
                          .map(({ id }) => id),
                      ])
                    }
                  />
                )}
              </>
            )
          ) : (
            <TextInput
              className={textInputStyles}
              label="Folder name"
              placeholder="e.g. Production clusters"
              value={name}
              onChange={(event) => {
                setIsDirty(true);
                setName(event.currentTarget.value);
              }}
              state={showError ? 'error' : 'none'}
              errorMessage={showError ? error : undefined}
            />
          )}
        </form>
      </ModalBody>
      <ModalFooter className={footerStyles}>
        <Body className={footerTextStyles}>{step.footerText}</Body>
        <div className={footerActionsStyles}>
          <Button
            onClick={onClose}
            disabled={isSubmitting}
            key={`${step.key}-previous`}
          >
            {step.previousLabel}
          </Button>
          <Button
            onClick={step.onNextClick}
            disabled={step.isNextDisabled}
            data-testid="submit-button"
            variant="primary"
            loadingIndicator={<SpinLoader />}
            key={`${step.key}-next`}
            isLoading={isSubmitting}
          >
            {step.nextLabel}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
