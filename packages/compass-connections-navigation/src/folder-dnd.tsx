import React, { createContext, useContext } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { css, cx, palette, spacing } from '@mongodb-js/compass-components';
import { ROW_HEIGHT } from './constants';
import type { SidebarTreeItem } from './tree-data';

export const UNCATEGORIZED_DROP_AREA_ID = 'uncategorized-drop-area';

export const FolderDndContext = createContext<{
  isDragEnabled: boolean;
  /** Folder the dragged connection would move into; `undefined` when none. */
  targetFolderId?: string | null;
  dropFolderIds: Record<string, string | null>;
}>({
  isDragEnabled: false,
  dropFolderIds: {},
});

export function isDraggableItem(item: SidebarTreeItem): boolean {
  // Same condition as the "Move to…" actions, which aren't offered for Atlas.
  return item.type === 'connection' && !item.connectionInfo.atlasMetadata;
}

const rowStyles = css({
  height: '100%',
});

const dropTargetStyles = css({
  // Outranks the row's own hover and active rules.
  '&&&& .item-wrapper': {
    backgroundColor: 'var(--item-bg-color-active)',
  },
});

const draggableRowStyles = css({
  cursor: 'pointer',
});

const draggingRowStyles = css({
  opacity: 0.4,
});

export function FolderDndRow({
  item,
  children,
}: {
  item: SidebarTreeItem;
  children: React.ReactNode;
}) {
  const { isDragEnabled, targetFolderId, dropFolderIds } =
    useContext(FolderDndContext);
  const isDraggable = isDragEnabled && isDraggableItem(item);
  const {
    listeners,
    setNodeRef: setDragNodeRef,
    isDragging,
  } = useDraggable({
    id: item.id,
    disabled: !isDraggable,
  });
  const { setNodeRef: setDropNodeRef } = useDroppable({
    id: item.id,
    disabled: !isDragEnabled,
  });

  return (
    <div
      ref={(node) => {
        setDragNodeRef(node);
        setDropNodeRef(node);
      }}
      className={cx(
        rowStyles,
        isDraggable && draggableRowStyles,
        isDragging && draggingRowStyles,
        targetFolderId !== undefined &&
          dropFolderIds[item.id] === targetFolderId &&
          dropTargetStyles
      )}
      // Only the listeners: dnd-kit's attributes would add a second tab stop
      // that fights the tree's roving tabindex.
      {...listeners}
    >
      {children}
    </div>
  );
}

const dragOverlayStyles = css({
  display: 'flex',
  alignItems: 'center',
  padding: `0 ${spacing[200]}px`,
  height: ROW_HEIGHT,
  backgroundColor: palette.gray.light3,
  color: palette.gray.dark1,
  borderRadius: 3,
  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
  fontSize: '12px',
  whiteSpace: 'nowrap',
});

export function DragPreview({ name }: { name: string }) {
  return <div className={dragOverlayStyles}>{name}</div>;
}

const uncategorizedDropAreaStyles = css({
  height: '100%',
});

const uncategorizedDropAreaActiveStyles = css({
  backgroundColor: 'var(--item-bg-color-active)',
});

export function UncategorizedDropArea() {
  const { isDragEnabled, targetFolderId } = useContext(FolderDndContext);
  const { setNodeRef } = useDroppable({
    id: UNCATEGORIZED_DROP_AREA_ID,
    disabled: !isDragEnabled,
  });
  return (
    <div
      ref={setNodeRef}
      className={cx(
        uncategorizedDropAreaStyles,
        targetFolderId === null && uncategorizedDropAreaActiveStyles
      )}
      data-testid="sidebar-uncategorized-drop-area"
    />
  );
}
