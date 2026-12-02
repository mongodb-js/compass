import React, { createContext, useContext } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { css, cx, palette, spacing } from '@mongodb-js/compass-components';
import { ROW_HEIGHT } from './constants';
import type { SidebarTreeItem } from './tree-data';

export const UNCATEGORIZED_DROP_ZONE_ID = 'uncategorized-drop-zone';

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

// Every row of the target group takes its active background (the row's own
// color), rather than an insertion point, because dropping moves the
// connection without reordering it.
const dropTargetStyles = css({
  // Outranks the row's own hover and active rules.
  '&&&& .item-wrapper': {
    backgroundColor: 'var(--item-bg-color-active)',
  },
});

const draggingRowStyles = css({
  opacity: 0.4,
});

/**
 * Makes a sidebar row draggable (connections only) and a drop target. Where a
 * drop on the row lands is resolved by the tree from the row id.
 */
export function FolderDndRow({
  item,
  children,
}: {
  item: SidebarTreeItem;
  children: React.ReactNode;
}) {
  const { isDragEnabled, targetFolderId, dropFolderIds } =
    useContext(FolderDndContext);
  const {
    listeners,
    setNodeRef: setDragNodeRef,
    isDragging,
  } = useDraggable({
    id: item.id,
    disabled: !isDragEnabled || !isDraggableItem(item),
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

const uncategorizedDropZoneStyles = css({
  position: 'absolute',
  left: spacing[200],
  right: spacing[200],
  bottom: spacing[200],
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: ROW_HEIGHT * 1.5,
  border: `1px dashed ${palette.gray.base}`,
  borderRadius: 6,
  fontSize: '12px',
  color: 'var(--item-color)',
  backgroundColor: 'var(--item-bg-color)',
});

// Uncategorized has no color of its own, so it uses the sidebar's.
const uncategorizedDropZoneActiveStyles = css({
  color: 'var(--item-color-active)',
  backgroundColor: 'var(--item-bg-color-active)',
});

/**
 * Drop target for moving a connection out of its folder, shown only while
 * dragging. Uncategorized connections have no header row to drop on, and there
 * may be no uncategorized rows at all.
 */
export function UncategorizedDropZone() {
  const { targetFolderId } = useContext(FolderDndContext);
  const { setNodeRef } = useDroppable({ id: UNCATEGORIZED_DROP_ZONE_ID });
  return (
    <div
      ref={setNodeRef}
      className={cx(
        uncategorizedDropZoneStyles,
        targetFolderId === null && uncategorizedDropZoneActiveStyles
      )}
      data-testid="sidebar-uncategorized-drop-zone"
    >
      Remove from folder
    </div>
  );
}
