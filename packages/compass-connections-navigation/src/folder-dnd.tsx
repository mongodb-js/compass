import React, { createContext, useContext } from 'react';
import { pointerWithin, useDraggable, useDroppable } from '@dnd-kit/core';
import type { CollisionDetection } from '@dnd-kit/core';
import { css, cx, palette, spacing } from '@mongodb-js/compass-components';
import { ROW_HEIGHT } from './constants';
import type { SidebarTreeItem } from './tree-data';

export const UNCATEGORIZED_DROP_AREA_ID = 'uncategorized-drop-area';

export type DropTarget = { folderId: string | null };

export const FolderDndContext = createContext<{
  isDragEnabled: boolean;
  dropTarget: DropTarget | null;
  dropFolderIds: Record<string, string | null>;
}>({
  isDragEnabled: false,
  dropTarget: null,
  dropFolderIds: {},
});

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
  const { isDragEnabled, dropTarget, dropFolderIds } =
    useContext(FolderDndContext);
  const isDraggable = isDragEnabled && item.type === 'connection';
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
        !!dropTarget &&
          dropTarget.folderId === dropFolderIds[item.id] &&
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

// The drop area wraps the rows, so prefer a row whenever the pointer is on one.
export const collisionDetection: CollisionDetection = (args) => {
  const collisions = pointerWithin(args);
  const rows = collisions.filter(({ id }) => id !== UNCATEGORIZED_DROP_AREA_ID);
  return rows.length > 0 ? rows : collisions;
};

const uncategorizedDropAreaStyles = css({
  flex: '1 1 auto',
  minWidth: 0,
  minHeight: 0,
});

const uncategorizedDropAreaActiveStyles = css({
  backgroundColor: 'var(--item-bg-color-active)',
});

export function UncategorizedDropArea({
  children,
}: {
  children: React.ReactNode;
}) {
  const { dropTarget } = useContext(FolderDndContext);
  const { setNodeRef } = useDroppable({ id: UNCATEGORIZED_DROP_AREA_ID });
  return (
    <div
      ref={setNodeRef}
      className={cx(
        uncategorizedDropAreaStyles,
        dropTarget?.folderId === null && uncategorizedDropAreaActiveStyles
      )}
      data-testid="sidebar-uncategorized-drop-area"
    >
      {children}
    </div>
  );
}
