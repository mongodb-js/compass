import React, {
  useCallback,
  useEffect,
  useState,
  useRef,
  useMemo,
} from 'react';
import {
  css,
  cx,
  DocumentList,
  Link,
  palette,
  spacing,
  useDarkMode,
} from '@mongodb-js/compass-components';
import type { Document } from '@mongodb-js/hadron-document';
import HadronDocument, {
  objectToIdiomaticEJSON,
} from '@mongodb-js/hadron-document';
import {
  CodemirrorMultilineEditor,
  useSafeIntegerLinter,
} from '@mongodb-js/compass-editor';
import type { EditorRef, Action } from '@mongodb-js/compass-editor';
import { useTelemetry } from '@mongodb-js/compass-telemetry/provider';
import type { CrudActions } from '../stores/crud-store';
import { useDocumentAutocompleter } from '../hooks/use-document-autocompleter';
import { getSafeIntegerViolationMessage } from '../utils';
import { parseDocument, parseEditedEJSON } from '../utils/parse-edited-ejson';

const editorStyles = css({
  minHeight: spacing[800] + spacing[400],
  // Special case only for this view that doesn't make sense to make part of
  // the editor component
  '& .cm-editor': {
    backgroundColor: `${palette.white} !important`,
  },
  '& .cm-gutters': {
    backgroundColor: `${palette.white} !important`,
  },
});

const editorDarkModeStyles = css({
  '& .cm-editor': {
    backgroundColor: `${palette.black} !important`,
  },
  '& .cm-gutters': {
    backgroundColor: `${palette.black} !important`,
  },
});

const actionsGroupStyles = css({
  padding: spacing[200],
});

const bannerContentStyles = css({
  display: 'flex',
  flexDirection: 'row',
  gap: spacing[200],
  justifyContent: 'flex-start',
});

const footerActionButtonStyles = css({
  flexShrink: 0,
});

export type JSONEditorProps = {
  namespace: string;
  doc: Document;
  editable: boolean;
  isTimeSeries?: boolean;
  removeDocument?: CrudActions['removeDocument'];
  replaceDocument?: CrudActions['replaceDocument'];
  updateDocument?: CrudActions['updateDocument'];
  copyToClipboard?: CrudActions['copyToClipboard'];
  openInsertDocumentDialog?: CrudActions['openInsertDocumentDialog'];
};

function snapshot(doc: Document) {
  const original = doc.generateObject();
  return { original, text: objectToIdiomaticEJSON(original) };
}

// Virtualization can unmount an editor while the document still has a draft.
const drafts = new WeakMap<
  Document,
  { initial: ReturnType<typeof snapshot>; error: Error | null }
>();

function validate(text: string): Error | null {
  try {
    parseDocument(text);
    return null;
  } catch (error) {
    return error as Error;
  }
}

const JSONEditor: React.FunctionComponent<JSONEditorProps> = ({
  namespace,
  doc,
  editable,
  isTimeSeries = false,
  removeDocument,
  replaceDocument,
  copyToClipboard,
  openInsertDocumentDialog,
}) => {
  const darkMode = useDarkMode();
  const editorRef = useRef<EditorRef>(null);
  const [expanded, setExpanded] = useState<boolean>(doc.expanded);
  const [deleting, setDeleting] = useState<boolean>(doc.markedForDeletion);
  const [initial, setInitial] = useState(() =>
    doc.editing ? (drafts.get(doc)?.initial ?? snapshot(doc)) : null
  );
  const editing = initial !== null;
  const [value, setValue] = useState(
    () => doc.modifiedEJSONString ?? initial?.text ?? doc.toEJSON()
  );
  const [docValidationError, setDocValidationError] = useState<Error | null>(
    () =>
      drafts.get(doc)?.error ??
      (doc.modifiedEJSONString === null ? null : validate(value))
  );

  useEffect(() => {
    if (!initial || !doc.editing) return;
    if (!drafts.has(doc)) {
      doc.once(HadronDocument.Events.EditingFinished, () => drafts.delete(doc));
    }
    drafts.set(doc, { initial, error: docValidationError });
  }, [doc, initial, docValidationError]);

  const handleCopy = useCallback(() => {
    copyToClipboard?.(doc, 'ejson');
  }, [copyToClipboard, doc]);

  const handleClone = useCallback(() => {
    const clonedDoc = doc.generateObject({
      excludeInternalFields: true,
    });
    void openInsertDocumentDialog?.(clonedDoc, true);
  }, [doc, openInsertDocumentDialog]);

  const onChange = useCallback(
    (value: string) => {
      if (!doc.editing) return;
      setDocValidationError(validate(value));
      setValue(value);
      doc.setModifiedEJSONString(value);
    },
    [doc]
  );

  const onCancel = useCallback(() => {
    if (editing) {
      doc.finishEditing();
    } else if (deleting) {
      doc.finishDeletion();
    }
  }, [doc, editing, deleting]);

  const onEdit = useCallback(() => {
    doc.startEditing();
  }, [doc]);

  const onEditingStarted = useCallback(() => {
    const initial = snapshot(doc);
    setInitial(initial);
    setValue(initial.text);
  }, [doc]);

  const onUpdate = useCallback(() => {
    if (!initial) return;
    let replacement: Record<string, unknown>;
    try {
      replacement = parseEditedEJSON(initial, value);
    } catch (error) {
      setDocValidationError(error as Error);
      return;
    }

    doc.apply(replacement, { rollbackOnError: true });
    void replaceDocument?.(doc);
  }, [doc, initial, replaceDocument, value]);

  const onEditingFinished = useCallback(() => {
    setInitial(null);
    setDocValidationError(null);
    setValue(doc.toEJSON());
  }, [doc]);

  const onMarkForDeletion = useCallback(() => {
    doc.markForDeletion();
  }, [doc]);

  const onDeletionStarted = useCallback(() => {
    setDeleting(true);
  }, []);

  const onDelete = useCallback(() => {
    void removeDocument?.(doc);
  }, [doc, removeDocument]);

  const onDeletionFinished = useCallback(() => {
    setDeleting(false);
  }, []);

  const onExpanded = useCallback(() => {
    setExpanded(true);
  }, []);

  const onCollapsed = useCallback(() => {
    setExpanded(false);
  }, []);

  const completer = useDocumentAutocompleter(namespace);

  const isEditable = editable && !deleting && !isTimeSeries;

  const actions = useMemo<Action[]>(() => {
    if (editing) {
      return [];
    }

    return [
      isEditable && {
        icon: 'Edit',
        label: 'Edit',
        action() {
          onEdit();
        },
      },
      {
        icon: 'Copy',
        label: 'Copy',
        action() {
          handleCopy();
          return true;
        },
      },
      isEditable && {
        icon: 'Clone',
        label: 'Clone',
        action: handleClone,
      },
      isEditable && {
        icon: 'Trash',
        label: 'Delete',
        action() {
          onMarkForDeletion();
        },
      },
    ].filter(Boolean) as Action[];
  }, [editing, onEdit, onMarkForDeletion, handleClone, handleCopy, isEditable]);

  useEffect(() => {
    doc.on(HadronDocument.Events.Cancel, onCancel);
    doc.on(HadronDocument.Events.Expanded, onExpanded);
    doc.on(HadronDocument.Events.Collapsed, onCollapsed);
    doc.on(HadronDocument.Events.EditingStarted, onEditingStarted);
    doc.on(HadronDocument.Events.EditingFinished, onEditingFinished);
    doc.on(HadronDocument.Events.MarkedForDeletion, onDeletionStarted);
    doc.on(HadronDocument.Events.DeletionFinished, onDeletionFinished);

    return () => {
      doc.removeListener(HadronDocument.Events.Cancel, onCancel);
      doc.removeListener(HadronDocument.Events.Expanded, onExpanded);
      doc.removeListener(HadronDocument.Events.Collapsed, onCollapsed);
      doc.removeListener(
        HadronDocument.Events.EditingStarted,
        onEditingStarted
      );
      doc.removeListener(
        HadronDocument.Events.EditingFinished,
        onEditingFinished
      );
      doc.removeListener(
        HadronDocument.Events.MarkedForDeletion,
        onDeletionStarted
      );
      doc.removeListener(
        HadronDocument.Events.DeletionFinished,
        onDeletionFinished
      );
    };
  }, [
    doc,
    onCancel,
    onExpanded,
    onCollapsed,
    onEditingStarted,
    onEditingFinished,
    onDeletionStarted,
    onDeletionFinished,
  ]);

  const toggleExpandCollapse = useCallback(() => {
    if (doc.expanded) {
      doc.collapse();
    } else {
      doc.expand();
    }
  }, [doc]);

  // Trying to change CodeMirror editor state when an update "effect" is in
  // progress results in an error which is why we timeout the code mirror update
  // itself.
  const editorFoldUnfoldTimeoutRef = useRef<NodeJS.Timeout | undefined>();
  useEffect(() => {
    if (editorFoldUnfoldTimeoutRef.current) {
      clearTimeout(editorFoldUnfoldTimeoutRef.current);
    }

    editorFoldUnfoldTimeoutRef.current = setTimeout(() => {
      if (!editorRef.current) {
        return;
      }

      if (expanded) {
        editorRef.current.unfoldAll();
      } else {
        editorRef.current.foldAll();
      }
    }, 0);
  }, [expanded]);

  const track = useTelemetry();
  const {
    safeIntegerLinter,
    violations: safeIntegerViolations,
    onFixViolations: onFixSafeIntegerViolations,
  } = useSafeIntegerLinter({
    editorRef,
    onFixViolation: (source: string) => `{"$numberLong": "${source}"}`,
    onViolationFixed: () => {
      track('Safe Integer Fix Applied', {
        source: 'document-json-editor',
      });
    },
  });

  return (
    <div data-testid="editable-json">
      <CodemirrorMultilineEditor
        ref={editorRef}
        data-testid="json-editor"
        language="json"
        text={value}
        onChangeText={onChange}
        // Document list card uses its own custom actions
        copyable={false}
        formattable={false}
        customActions={actions}
        minLines={3}
        readOnly={!editing}
        showLineNumbers={editing}
        className={cx(editorStyles, darkMode && editorDarkModeStyles)}
        actionsClassName={actionsGroupStyles}
        completer={completer}
        onExpand={editing ? undefined : toggleExpandCollapse}
        expanded={expanded}
        linter={safeIntegerLinter}
      />
      <DocumentList.DocumentEditActionsFooter
        doc={doc}
        alwaysForceUpdate
        editing={!!editing}
        deleting={!!deleting}
        modified={editing && value !== initial.text}
        validationError={
          docValidationError ??
          (safeIntegerViolations.length > 0
            ? new Error(
                getSafeIntegerViolationMessage(safeIntegerViolations.length)
              )
            : null)
        }
        onUpdate={onUpdate}
        onDelete={onDelete}
        onCancel={onCancel}
        renderStatusMessage={(message) => {
          return (
            <div className={bannerContentStyles}>
              <span>{docValidationError?.message ?? message}</span>
              {!docValidationError && safeIntegerViolations.length > 0 && (
                <Link
                  as="button"
                  data-testid="fix-safe-integer-violations-button"
                  onClick={onFixSafeIntegerViolations}
                  className={footerActionButtonStyles}
                >
                  {safeIntegerViolations.length === 1
                    ? 'Convert to Long'
                    : 'Convert all to Long'}
                </Link>
              )}
            </div>
          );
        }}
      />
    </div>
  );
};

export default JSONEditor;
