import type { ObjectId } from 'bson';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  default as HadronDocumentType,
  Element as HadronElementType,
} from '@mongodb-js/hadron-document';
import {
  ElementEvents,
  DEFAULT_VISIBLE_ELEMENTS,
  getEditorByType,
  getDisplayType,
} from '@mongodb-js/hadron-document';
import { spacing } from '@leafygreen-ui/tokens';
import { css, cx } from '@leafygreen-ui/emotion';
import { palette } from '@leafygreen-ui/palette';
import { hasDistinctValue } from '@mongodb-js/mongodb-query-util';
import { getBsonType } from '@mongodb-js/hadron-type-checker';
import BSONValue from '../bson-value';
import { Icon, IconButton } from '../leafygreen';
import { useDarkMode } from '../../hooks/use-theme';
import { useContextMenuGroups } from '../context-menu';
import { useSyncStateOnPropChange } from '../../hooks/use-sync-state-on-prop-change';
import { documentTypography } from './typography';
import { bsonValueDisplayVar } from './bson-utils';
import { KeyEditor, ValueEditor, TypeEditor } from './element-editors';
import { EditActions, AddFieldActions } from './element-actions';
import { useAutoFocusContext } from './auto-focus-context';
import { useForceUpdate } from './use-force-update';
import VisibleFieldsToggle from './visible-field-toggle';
import { useBSONDisplayOptions } from './bson-display-options-context';
import { setDraggedDocumentField } from './field-drag';

function useElementEditor(
  el: HadronElementType,
  displayType: HadronElementType['type']
) {
  return useMemo(() => {
    const Editor = getEditorByType(displayType);
    return new Editor(el, displayType);
  }, [el, displayType]);
}

function useHadronElement(el: HadronElementType) {
  const forceUpdate = useForceUpdate();
  const { legacyUUIDDisplayEncoding } = useBSONDisplayOptions();
  const displayType = getDisplayType(el, legacyUUIDDisplayEncoding);
  const editor = useElementEditor(el, displayType);
  // NB: Duplicate key state is kept local to the component and not derived on
  // every change so that only the changed key is highlighed as duplicate
  const [isDuplicateKey, setIsDuplicateKey] = useState(() => {
    return el.isDuplicateKey(el.currentKey);
  });

  const onElementChanged = useCallback(
    (changedElement: HadronElementType) => {
      if (el.uuid === changedElement.uuid) {
        forceUpdate();
      }
    },
    [el, forceUpdate]
  );

  const onElementAddedOrRemoved = useCallback(
    (
      _el: HadronElementType,
      parentEl: HadronElementType | HadronDocumentType | null
    ) => {
      if (el === parentEl) {
        forceUpdate();
      }
    },
    [el, forceUpdate]
  );

  const onElementReverted = useCallback(
    (changedElement: HadronElementType) => {
      if (el.uuid === changedElement.uuid) {
        // When an element is reverted we check again if the key is a duplicate.
        setIsDuplicateKey(el.isDuplicateKey(el.key));
        forceUpdate();
      }
    },
    [el, forceUpdate]
  );

  useSyncStateOnPropChange(() => {
    forceUpdate();
  }, [el]);

  useEffect(() => {
    el.on(ElementEvents.Converted, onElementChanged);
    el.on(ElementEvents.Edited, onElementChanged);
    el.on(ElementEvents.Reverted, onElementReverted);
    el.on(ElementEvents.Invalid, onElementChanged);
    el.on(ElementEvents.Valid, onElementChanged);
    el.on(ElementEvents.Added, onElementAddedOrRemoved);
    el.on(ElementEvents.Removed, onElementAddedOrRemoved);
    el.on(ElementEvents.Expanded, onElementChanged);
    el.on(ElementEvents.Collapsed, onElementChanged);
    el.on(ElementEvents.VisibleElementsChanged, onElementChanged);

    return () => {
      el.off(ElementEvents.Converted, onElementChanged);
      el.off(ElementEvents.Edited, onElementChanged);
      el.off(ElementEvents.Reverted, onElementReverted);
      el.off(ElementEvents.Valid, onElementChanged);
      el.off(ElementEvents.Added, onElementAddedOrRemoved);
      el.off(ElementEvents.Removed, onElementAddedOrRemoved);
      el.off(ElementEvents.Expanded, onElementChanged);
      el.off(ElementEvents.Collapsed, onElementChanged);
      el.off(ElementEvents.VisibleElementsChanged, onElementChanged);
    };
  }, [el, onElementChanged, onElementAddedOrRemoved, onElementReverted]);

  const isValid = el.isCurrentTypeValid();

  const originalValue =
    el.currentType === 'Array'
      ? [...(el.elements || [])]
      : el.currentType === 'Object'
        ? Object.fromEntries(
            Array.from(el.elements || []).map((e) => [
              e.currentKey,
              e.currentValue,
            ])
          )
        : el.currentValue;

  return {
    id: el.uuid,
    key: {
      value: String(el.currentKey),
      change(newVal: string) {
        setIsDuplicateKey(el.isDuplicateKey(newVal));
        el.rename(newVal);
      },
      // TODO: isKeyEditable should probably account for Array parents on it's
      // own, but right now `isValueEditable` has a weird dependency on it and
      // so marking aray keys uneditable breaks value editing
      editable: el.isKeyEditable() && el.parent?.currentType !== 'Array',
      valid: !isDuplicateKey,
      validationMessage: isDuplicateKey
        ? `Duplicate key "${el.currentKey}" - this will overwrite previous values`
        : null,
    },
    value: {
      value: editor.value(),
      originalValue,
      change(newVal: string) {
        editor.edit(newVal);
      },
      editable:
        el.isValueEditable() &&
        el.currentType !== 'Object' &&
        el.currentType !== 'Array',
      decrypted: el.isValueDecrypted(),
      valid: isValid,
      validationMessage: !isValid ? (el.invalidTypeMessage ?? null) : null,
      startEdit: editor.start.bind(editor),
      completeEdit: editor.complete.bind(editor),
    },
    type: {
      value: displayType,
      change(newVal: HadronElementType['type']) {
        el.changeType(newVal);
      },
    },
    revert: el.isRevertable() ? el.revert.bind(el) : null,
    remove: el.isNotActionable() ? null : el.remove.bind(el),
    expandable: Boolean(el.elements),
    children: el.elements ? [...el.elements] : [],
    visibleChildren: el.getVisibleElements(),
    level: el.level,
    parentType: el.parent?.currentType,
    modified: el.isModified(),
    removed: el.isRemoved(),
    internal: el.isInternalField(),
    expanded: el.expanded,
    expand: el.expand.bind(el),
    collapse: el.collapse.bind(el),
  };
}
const expandButton = css({
  margin: 0,
  padding: 0,
  border: 'none',
  background: 'none',
  '&:hover': {
    cursor: 'pointer',
  },
  display: 'flex',
});

const hadronElement = css({
  display: 'flex',
  paddingLeft: spacing[50],
  paddingRight: spacing[50],
  marginTop: 1,
});

const hadronElementLightMode = css({
  '&:hover': {
    backgroundColor: palette.gray.light2,
  },
});

const hadronElementDarkMode = css({
  '&:hover': {
    backgroundColor: palette.gray.dark4,
  },
});

const elementInvalidLightMode = css({
  backgroundColor: palette.yellow.light3,
  '&:hover': {
    backgroundColor: palette.yellow.light2,
  },
});

const elementRemovedLightMode = css({
  backgroundColor: palette.red.light3,
  '&:hover': {
    backgroundColor: palette.red.light2,
  },
});

const elementModifiedLightMode = elementInvalidLightMode;

const elementInvalidDarkMode = css({
  backgroundColor: palette.yellow.dark3,
  '&:hover': {
    backgroundColor: palette.yellow.dark2,
  },
});

const elementRemovedDarkMode = css({
  backgroundColor: palette.red.dark3,
  '&:hover': {
    backgroundColor: palette.red.dark2,
  },
});

const elementModifiedDarkMode = elementInvalidDarkMode;

const elementActions = css({
  flex: 'none',
  width: spacing[300],
  position: 'relative',
  userSelect: 'none',
});

const elementLineNumber = css({
  flex: 'none',
  position: 'relative',
  marginLeft: spacing[100],
  boxSizing: 'content-box',
  userSelect: 'none',
});

const addFieldActionsContainer = css({
  position: 'absolute',
  top: 0,
  right: 0,
});

const lineNumberCount = css({
  '&::before': {
    display: 'block',
    width: '100%',
    counterIncrement: 'line-number',
    content: 'counter(line-number)',
    textAlign: 'end',
    color: palette.gray.base,
  },
});

const lineNumberInvalidLightMode = css({
  backgroundColor: palette.yellow.base,
  '&::before': {
    color: palette.yellow.dark2,
  },
});

const lineNumberRemovedLightMode = css({
  backgroundColor: palette.red.base,
  color: palette.red.light3,
  '&::before': {
    color: palette.red.light3,
  },
});

const lineNumberInvalidDarkMode = css({
  backgroundColor: palette.yellow.dark2,
  '&::before': {
    color: palette.yellow.base,
  },
});

const lineNumberRemovedDarkMode = css({
  backgroundColor: palette.red.light3,
  color: palette.red.base,
  '&::before': {
    color: palette.red.base,
  },
});

const elementSpacer = css({
  flex: 'none',
  userSelect: 'none',
});

const elementExpand = css({
  width: spacing[400],
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  userSelect: 'none',
});

// Keeps bidi control characters in a key from reordering the text around it.
const bidiIsolate = css({
  unicodeBidi: 'isolate',
});

const elementKey = css({
  flex: 'none',
  fontWeight: 'bold',
  minWidth: '1em',
  maxWidth: '60%',
});

const elementKeyInline = css({
  // Inline-block to keep the key's own max width and ellipsis, aligned to the
  // bottom for the box's baseline.
  display: 'inline-block',
  verticalAlign: 'bottom',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

const elementKeyDraggable = css({
  cursor: 'grab',
  '&:active': {
    cursor: 'grabbing',
  },
});

const elementKeyInternal = css({
  color: palette.gray.base,
});

const elementDivider = css({
  flex: 'none',
  display: 'inline',
});

const elementDecryptedIcon = css({
  flex: 'none',
  userSelect: 'none',
});

const elementValue = css({
  flex: 1,
  minWidth: 0,
  maxWidth: '100%',
  display: 'inline',
});

const elementContent = css({
  display: 'flex',
  flex: 1,
  minWidth: 0,
});

// When not editing we want the key and value inline for copy-ability.
const elementContentInline = css({
  display: 'block',
  flex: 1,
  minWidth: 0,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  [bsonValueDisplayVar]: 'inline',
});

const elementType = css({
  flex: 'none',
  marginLeft: spacing[100],
  userSelect: 'none',
});

// Keeps the button right after the value
const elementContentWithReference = css({
  flex: '0 1 auto',
});

const referenceButton = css({
  width: documentTypography.lineHeight,
  height: documentTypography.lineHeight,
  opacity: 0,
  marginLeft: spacing[100],
  '[data-document-element="true"]:hover &, [data-document-element="true"]:focus-within &':
    {
      opacity: 1,
    },
});

const actions = css({
  display: 'none',
});

const actionsVisible = css({
  // We are deliberately not using useFocus and useHover hooks in the component
  // as these listeners are expensive and so with the amount of code and DOM on
  // the screen causes noticeable frame skips in the browser. This code is a bit
  // brittle as we can't really reference the exact className of an emotion
  // style so we have to rely on data attributes, but the chances that this
  // should ever be an issue are pretty slim
  '[data-document-element="true"]:hover &, [data-document-element="true"]:focus-within &':
    {
      display: 'block',
    },
  // Keep the actions visible while a menu opened from them is expanded. The
  // add-field menu's trigger sets `aria-expanded="true"` while open; otherwise
  // the gutter is hidden as soon as the row loses `:hover` (and the menu's focus
  // is not `:focus-within` the row), which collapses the trigger to 0x0 and
  // makes leafygreen's popover positioning lose its reference — throwing the
  // open menu offscreen so clicks on its items miss.
  '&:has([aria-expanded="true"])': {
    display: 'block',
  },
});

const lineNumberCountHidden = css({
  // See above
  '[data-document-element="true"]:hover &::before, [data-document-element="true"]:focus-within &::before':
    {
      visibility: 'hidden',
    },
});

const elementKeyDarkMode = css({
  color: palette.gray.light2,
});

const calculateElementSpacerWidth = (
  editable: boolean,
  level: number,
  extra: number
) => {
  return (editable ? spacing[100] : 0) + extra + spacing[400] * level;
};

export const calculateShowMoreToggleOffset = ({
  editable,
  level,
  alignWithNestedExpandIcon,
  extraGutterWidth = 0,
}: {
  editable: boolean;
  level: number;
  alignWithNestedExpandIcon: boolean;
  extraGutterWidth: number | undefined;
}) => {
  const spacerWidth = calculateElementSpacerWidth(
    editable,
    level,
    extraGutterWidth
  );
  const editableOffset = editable
    ? // space taken by element actions
      spacing[300] +
      // space and margin taken by line number element
      spacing[400] +
      spacing[100]
    : 0;
  const expandIconSize = alignWithNestedExpandIcon ? spacing[400] : 0;
  return spacerWidth + editableOffset + expandIconSize;
};

// Helper function to check if a string is a URL
const isValidUrl = (str: string): boolean => {
  try {
    const url = new URL(str);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Helper function to get the nested key path of an element, skips array keys
 * Meant for keypaths used in query conditions from a selected element
 */
export const getNestedKeyPathForElement = (
  element: HadronElementType,
  { includeArrayIndexes = false } = {}
): string => {
  const keyPath: string[] = [];
  let currentElement: HadronElementType | HadronDocumentType | null = element;
  while (
    currentElement &&
    'parent' in currentElement &&
    currentElement.parent
  ) {
    if (includeArrayIndexes || currentElement.parent.currentType !== 'Array') {
      keyPath.unshift(currentElement.currentKey.toString());
    }
    currentElement = currentElement.parent;
  }
  return keyPath.join('.');
};

// Unlike element.isValueDecrypted() this includes children of decrypted values
const isPartOfDecryptedValue = (element: HadronElementType): boolean =>
  element.isValueDecrypted() ||
  (!!element.parent &&
    !element.parent.isRoot() &&
    isPartOfDecryptedValue(element.parent));

/** ObjectId fields only link to their document inside of a provider */
export const OpenReferenceContext = React.createContext<
  ((field: string, id: ObjectId) => void) | undefined
>(undefined);

export const HadronElement: React.FunctionComponent<{
  value: HadronElementType;
  editable: boolean;
  editingEnabled: boolean;
  onEditStart?: (id: string, field: 'key' | 'value' | 'type') => void;
  lineNumberSize: number;
  onAddElement(el: HadronElementType): void;
  extraGutterWidth?: number;
  onUpdateQuery?: (field: string, value: unknown) => void;
  query?: Record<string, unknown>;
}> = ({
  value: element,
  editable,
  editingEnabled,
  onEditStart,
  lineNumberSize,
  onAddElement,
  extraGutterWidth = 0,
  onUpdateQuery,
  query,
}) => {
  const darkMode = useDarkMode();
  const autoFocus = useAutoFocusContext();
  const openReferencedDocument = React.useContext(OpenReferenceContext);

  const {
    id,
    key,
    value,
    type,
    revert,
    remove,
    expandable,
    children,
    visibleChildren,
    level,
    parentType,
    modified,
    removed,
    internal,
    expanded,
    expand,
    collapse,
  } = useHadronElement(element);

  // Function to check if a field is in the query
  // TODO: COMPASS-9541 Improve the functionality when checking for nested objects.
  const isFieldInQuery = useCallback(
    (field: string, fieldValue: unknown): boolean => {
      return hasDistinctValue(
        query?.[field] as Record<string, unknown>,
        fieldValue
      );
    },
    [query]
  );

  const canOpenReference =
    openReferencedDocument &&
    // The value is a string while it is being edited
    getBsonType(element.currentValue) === 'ObjectId' &&
    // Searching for a decrypted value would send it as plain text
    !isPartOfDecryptedValue(element) &&
    !(level === 0 && key.value === '_id');
  const showReferenceButton = canOpenReference && !editingEnabled;
  const openReference = useCallback(() => {
    openReferencedDocument?.(
      getNestedKeyPathForElement(element),
      element.currentValue as ObjectId
    );
  }, [element, openReferencedDocument]);

  // Add context menu hook for the field
  const fieldContextMenuRef = useContextMenuGroups(
    () => [
      {
        telemetryLabel: 'Element Field',
        items: [
          onUpdateQuery
            ? {
                label: isFieldInQuery(
                  getNestedKeyPathForElement(element),
                  element.generateObject()
                )
                  ? 'Remove from query'
                  : 'Add to query',
                onAction: () => {
                  onUpdateQuery(
                    getNestedKeyPathForElement(element),
                    element.generateObject()
                  );
                },
              }
            : undefined,
          {
            label: 'Copy value',
            onAction: () => {
              void navigator.clipboard.writeText(element.toShellSyntax());
            },
          },
          {
            label: 'Copy field & value',
            onAction: () => {
              void navigator.clipboard.writeText(
                `${key.value}: ${element.toShellSyntax()}`
              );
            },
          },
          canOpenReference
            ? { label: 'Go to referenced document', onAction: openReference }
            : undefined,
          type.value === 'String' && isValidUrl(value.value)
            ? {
                label: 'Open URL in browser',
                onAction: () => {
                  window.open(value.value, '_blank', 'noopener');
                },
              }
            : undefined,
        ],
      },
    ],
    [
      element,
      key.value,
      value.value,
      type.value,
      onUpdateQuery,
      isFieldInQuery,
      canOpenReference,
      openReference,
    ]
  );

  // Dragging a field name puts "field: value" on the drag data, so it can be
  // dropped into an aggregation stage or any editor outside Compass. The
  // text/plain payload is deliberately identical to the "Copy field & value"
  // context menu action, which remains the keyboard accessible way to do this.
  //
  // The same field also goes on the event in structured form, so that drop
  // targets inside Compass (the query bar) can use the BSON value rather than
  // parsing the display string back.
  const onKeyDragStart = useCallback(
    (evt: React.DragEvent<HTMLDivElement>) => {
      // The row toggles expansion on click; dragging a field is not that.
      evt.stopPropagation();
      evt.dataTransfer.effectAllowed = 'copy';
      evt.dataTransfer.setData(
        'text/plain',
        `${key.value}: ${element.toShellSyntax()}`
      );
      setDraggedDocumentField(evt.dataTransfer, {
        field: getNestedKeyPathForElement(element),
        value: element.generateObject(),
      });
    },
    [element, key.value]
  );

  const toggleExpanded = () => {
    if (expanded) {
      collapse();
    } else {
      expand();
    }
  };

  const lineNumberMinWidthStyle = useMemo(() => {
    // Only account for ~ line count length if we are in editing mode
    if (editingEnabled) {
      const charCount = String(lineNumberSize).length;
      return {
        minWidth: charCount > 2 ? `${charCount}.5ch` : spacing[400],
      };
    }
    return {
      minWidth: spacing[400],
    };
  }, [lineNumberSize, editingEnabled]);

  const elementSpacerWidthStyle = useMemo(
    () => ({
      width: calculateElementSpacerWidth(editable, level, extraGutterWidth),
    }),
    [editable, level, extraGutterWidth]
  );

  // To render the "Show more" toggle for the nested expandable elements we need
  // to calculate a proper offset so that it aligns with the nesting level
  const nestedElementsVisibilityToggleOffsetStyle = useMemo(
    () => ({
      paddingLeft: calculateShowMoreToggleOffset({
        editable,
        level,
        alignWithNestedExpandIcon: true,
        extraGutterWidth,
      }),
    }),
    [editable, level, extraGutterWidth]
  );

  const isValid = key.valid && value.valid;
  const shouldShowActions = editingEnabled;

  const elementRemoved: string = darkMode
    ? elementRemovedDarkMode
    : elementRemovedLightMode;
  const elementInvalid: string = darkMode
    ? elementInvalidDarkMode
    : elementInvalidLightMode;

  const elementProps = {
    ref: fieldContextMenuRef,
    className: cx(
      hadronElement,
      darkMode ? hadronElementDarkMode : hadronElementLightMode,
      modified &&
        !expanded &&
        (darkMode ? elementModifiedDarkMode : elementModifiedLightMode),
      removed ? elementRemoved : editingEnabled && !isValid && elementInvalid
    ),
    onClick: toggleExpanded,
  };

  // While editing, the key is a text input and dragging it would fight with
  // selecting the text inside it.
  const keyDraggable = !editingEnabled;

  const keyProps = {
    className: cx(
      elementKey,
      !editingEnabled && elementKeyInline,
      internal && elementKeyInternal,
      darkMode && elementKeyDarkMode,
      keyDraggable && elementKeyDraggable
    ),
  };

  const lineNumberRemoved = darkMode
    ? lineNumberRemovedDarkMode
    : lineNumberRemovedLightMode;
  const lineNumberInvalid = darkMode
    ? lineNumberInvalidDarkMode
    : lineNumberInvalidLightMode;

  const handleVisibleElementsChanged = useCallback(
    (totalVisibleFields: number) => {
      element.setMaxVisibleElementsCount(totalVisibleFields);
    },
    [element]
  );

  return (
    <>
      <div
        data-document-element="true"
        data-testid="hadron-document-element"
        data-field={key.value}
        data-id={element.uuid}
        {...elementProps}
      >
        {editable && (
          <div className={elementActions}>
            <div className={cx(actions, shouldShowActions && actionsVisible)}>
              <EditActions
                onRevert={revert}
                onRemove={remove}
                editing={editingEnabled}
              ></EditActions>
            </div>
          </div>
        )}
        {editable && (
          <div
            className={cx(
              elementLineNumber,
              editingEnabled && lineNumberCount,
              shouldShowActions && lineNumberCountHidden,
              removed
                ? lineNumberRemoved
                : editingEnabled && !isValid && lineNumberInvalid
            )}
            style={lineNumberMinWidthStyle}
          >
            <div
              className={cx(
                actions,
                addFieldActionsContainer,
                shouldShowActions && actionsVisible
              )}
            >
              <AddFieldActions
                editing={editingEnabled}
                type={type.value}
                parentType={
                  parentType && parentType === 'Document'
                    ? 'Object'
                    : parentType
                }
                keyName={key.value}
                onAddFieldAfterElement={() => {
                  const el = element.insertSiblingPlaceholder();
                  onAddElement(el);
                }}
                onAddFieldToElement={
                  type.value === 'Object' || type.value === 'Array'
                    ? () => {
                        const el = element.insertPlaceholder();
                        onAddElement(el);
                        expand();
                      }
                    : undefined
                }
              ></AddFieldActions>
            </div>
          </div>
        )}
        <div className={elementSpacer} style={elementSpacerWidthStyle}>
          {/* spacer for nested documents */}
        </div>
        <div className={elementExpand}>
          {expandable && (
            <button
              type="button"
              className={expandButton}
              aria-pressed={expanded}
              aria-label={
                expanded ? 'Collapse field items' : 'Expand field items'
              }
              onClick={(evt) => {
                evt.stopPropagation();
                toggleExpanded();
              }}
            >
              <Icon
                size="xsmall"
                glyph={expanded ? 'CaretDown' : 'CaretRight'}
              ></Icon>
            </button>
          )}
        </div>
        <div
          className={cx(
            editingEnabled ? elementContent : elementContentInline,
            showReferenceButton && elementContentWithReference
          )}
        >
          <div
            {...keyProps}
            data-testid="hadron-document-element-key"
            draggable={keyDraggable}
            onDragStart={keyDraggable ? onKeyDragStart : undefined}
          >
            {key.editable ? (
              <KeyEditor
                value={key.value}
                valid={key.valid}
                validationMessage={key.validationMessage}
                onChange={(newVal) => {
                  key.change(newVal);
                }}
                // This autofocus will only trigger after user deliberately
                // double-clicked on a field and so auto focusing the input is
                // expected in this case
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus={autoFocus?.id === id && autoFocus?.type === 'key'}
                editing={editingEnabled}
                onEditStart={() => {
                  onEditStart?.(element.uuid, 'key');
                }}
              ></KeyEditor>
            ) : (
              <span className={bidiIsolate}>{key.value}</span>
            )}
          </div>
          <div className={elementDivider} role="presentation">
            :&nbsp;
          </div>
          {value.decrypted && (
            <span
              className={elementDecryptedIcon}
              data-testid="hadron-document-element-decrypted-icon"
              title="Encrypted Field"
            >
              <Icon glyph="Key" size="small" />
            </span>
          )}
          <div
            className={elementValue}
            data-testid="hadron-document-element-value"
          >
            {value.editable ? (
              <ValueEditor
                type={type.value}
                originalValue={value.originalValue}
                value={value.value}
                valid={value.valid}
                validationMessage={value.validationMessage}
                onChange={(newVal) => {
                  value.change(newVal);
                }}
                // See above
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus={autoFocus?.id === id && autoFocus?.type === 'value'}
                editing={editingEnabled}
                onEditStart={() => {
                  onEditStart?.(element.uuid, 'value');
                }}
                onFocus={() => {
                  value.startEdit();
                }}
                onBlur={() => {
                  value.completeEdit();
                }}
              ></ValueEditor>
            ) : (
              <span
                data-testid={
                  editable && !editingEnabled
                    ? 'hadron-document-clickable-value'
                    : undefined
                }
                onDoubleClick={() => {
                  if (editable && !editingEnabled) {
                    onEditStart?.(element.uuid, 'type');
                  }
                }}
              >
                <BSONValue
                  type={type.value}
                  value={value.originalValue}
                ></BSONValue>
              </span>
            )}
          </div>
        </div>
        {showReferenceButton && (
          <IconButton
            className={referenceButton}
            data-testid="hadron-document-open-reference"
            aria-label={`Go to referenced document: ${getNestedKeyPathForElement(
              element,
              { includeArrayIndexes: true }
            )}`}
            title="Go to referenced document"
            onClick={openReference}
          >
            <Icon glyph="OpenNewTab" size="xsmall" />
          </IconButton>
        )}
        {editable && (
          <div
            className={elementType}
            data-testid="hadron-document-element-type"
          >
            <TypeEditor
              editing={editingEnabled}
              type={type.value}
              // See above
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus={autoFocus?.id === id && autoFocus?.type === 'type'}
              onChange={(newType) => {
                type.change(newType);

                // When we change the type to an object or array we auto
                // expand them to make seeding data a bit quicker.
                if (newType === 'Array' || newType === 'Object') {
                  expand();
                }
              }}
            ></TypeEditor>
          </div>
        )}
      </div>
      {expandable && expanded && (
        <>
          {visibleChildren.map((el: HadronElementType, idx: React.Key) => {
            return (
              <HadronElement
                key={idx}
                value={el}
                editable={editable}
                editingEnabled={editingEnabled}
                onEditStart={onEditStart}
                lineNumberSize={lineNumberSize}
                onAddElement={onAddElement}
                extraGutterWidth={extraGutterWidth}
                onUpdateQuery={onUpdateQuery}
                query={query}
              ></HadronElement>
            );
          })}
          <VisibleFieldsToggle
            parentFieldName={key.value}
            // TODO: (Same as that for Document) "Hide items" button will only
            // be shown when document is not edited because it's not decided how
            // to handle changes to the fields that are changed but then hidden
            // https://jira.mongodb.org/browse/COMPASS-5587
            showHideButton={!editingEnabled}
            currentSize={element.maxVisibleElementsCount}
            totalSize={children.length}
            minSize={DEFAULT_VISIBLE_ELEMENTS}
            // Same as that for Document renderer, in the editing mode we allow
            // to show / hide less fields because historically Compass was doing
            // this for "performance" reasons
            step={editingEnabled ? DEFAULT_VISIBLE_ELEMENTS : 1000}
            onSizeChange={handleVisibleElementsChanged}
            style={nestedElementsVisibilityToggleOffsetStyle}
          ></VisibleFieldsToggle>
        </>
      )}
    </>
  );
};
