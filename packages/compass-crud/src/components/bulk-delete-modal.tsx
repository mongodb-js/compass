import React from 'react';
import {
  Modal,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  KeylineCard,
  css,
  cx,
  spacing,
  useId,
  getIdSelector,
} from '@mongodb-js/compass-components';
import { toJSString } from '@mongodb-js/shell-bson-parser';
import type { Document } from 'bson';
import type { BSONObject } from '../stores/crud-store';
import { ReadonlyFilter } from './readonly-filter';
import ReadonlyDocument from './readonly-document';

const footerStyles = css({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: spacing[2],
});

const documentListWrapper = css({
  display: 'flex',
  flexDirection: 'column',
  flex: 'none',
  flexShrink: 0,
  overflow: 'auto',
  marginBottom: spacing[200],
  gap: spacing[200],
  maxHeight: '340px',
});

const documentContainerStyles = css({
  display: 'flex',
  flexShrink: 0,
  marginBottom: spacing[200],
});

const modalBodySpacingStyles = css({
  marginTop: spacing[400],
  paddingLeft: spacing[800],
  display: 'flex',
  flexDirection: 'column',
  gap: spacing[400],
});

type BulkDeleteModalProps = {
  open: boolean;
  documentCount?: number;
  filter: BSONObject;
  namespace: string;
  sampleDocuments: Document[];
  onCancel: () => void;
  onConfirmDeletion: () => void;
};

const BulkDeleteModal: React.FunctionComponent<BulkDeleteModalProps> = ({
  open,
  documentCount,
  filter,
  namespace,
  sampleDocuments,
  onCancel,
  onConfirmDeletion,
}) => {
  const preview = (
    <div className={documentListWrapper}>
      {sampleDocuments.map((doc, i) => {
        return (
          <KeylineCard key={i} className={cx(documentContainerStyles)}>
            <ReadonlyDocument doc={doc as any} />
          </KeylineCard>
        );
      })}
    </div>
  );

  const cancelButtonId = useId();
  return (
    <Modal
      setOpen={onCancel}
      open={open}
      data-testid="bulk-delete-modal"
      initialFocus={getIdSelector(cancelButtonId)}
    >
      <ModalHeader
        title={`Delete ${documentCount ?? ''} document${
          documentCount === 1 ? '' : 's'
        }`}
        subtitle={namespace}
        variant={'danger'}
      />
      <ModalBody variant={'danger'} className={modalBodySpacingStyles}>
        <ReadonlyFilter filterQuery={toJSString(filter) ?? ''} />

        <div>
          <b data-testid="preview-title">
            Preview (sample of {sampleDocuments.length} document
            {sampleDocuments.length === 1 ? '' : 's'})
          </b>
          {preview}
        </div>
      </ModalBody>
      <ModalFooter className={footerStyles}>
        <Button
          variant="default"
          onClick={onCancel}
          data-testid="cancel-button"
          id={cancelButtonId}
        >
          Cancel
        </Button>
        <Button
          variant="danger"
          onClick={onConfirmDeletion}
          data-testid="delete-button"
        >
          Delete {documentCount ?? ''} document{documentCount === 1 ? '' : 's'}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default BulkDeleteModal;
