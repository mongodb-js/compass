import React, { useCallback, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type {
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
} from '@dnd-kit/core';
import AutoSizer from 'react-virtualized-auto-sizer';
import type { ContextMenuItemGroup } from '@mongodb-js/compass-context-menu';
import {
  VisuallyHidden,
  css,
  isSeparatorMenuAction,
  isItemActionGroupItem,
  useId,
} from '@mongodb-js/compass-components';
import { useConnectable } from '@mongodb-js/compass-connections/provider';
import type { WorkspaceTab } from '@mongodb-js/workspace-info';
import type { Folder } from '@mongodb-js/connection-storage/provider';
import { usePreferences } from '@mongodb-js/compass-preferences-model/provider';
import {
  getConnectionId,
  getDropFolderIds,
  getVirtualTreeItems,
} from './tree-data';
import { ROW_HEIGHT } from './constants';
import type { OnItemAction } from './constants';
import { VirtualTree } from './virtual-list/virtual-list';
import type { OnDefaultAction } from './virtual-list/virtual-list';
import { NavigationItem } from './navigation-item';
import type {
  SidebarTreeItem,
  SidebarActionableItem,
  Connection,
} from './tree-data';
import type { NavigationItemActions } from './item-actions';
import {
  collectionItemActions,
  collectionContextMenuActions,
  connectedConnectionItemActions,
  databaseItemActions,
  databaseContextMenuActions,
  folderItemActions,
  notConnectedConnectionItemActions,
  connectionContextMenuActions,
} from './item-actions';
import { itemActionsToContextMenuGroups } from './context-menus';
import {
  DragPreview,
  FolderDndContext,
  FolderDndRow,
  UNCATEGORIZED_DROP_ZONE_ID,
  UncategorizedDropZone,
} from './folder-dnd';

const ConnectionsNavigationContainerStyles = css({
  position: 'relative',
  display: 'flex',
  flex: '1 1 auto',
  // Lets the tree shrink to the space its siblings actually take, instead of
  // a fixed height assumption that breaks whenever a sibling row's height changes.
  minHeight: 0,
});
export interface ConnectionsNavigationTreeProps {
  connections: Connection[];
  folders?: Folder[];
  /** The complete folder list for "Move to folder" destinations; defaults to `folders`. */
  allFolders?: Folder[];
  folderAssignments?: Record<string, string>;
  activeWorkspace: WorkspaceTab | null;
  expanded: Record<string, false | Record<string, boolean>>;
  onItemExpand(item: SidebarActionableItem, isExpanded: boolean): void;
  onItemAction: OnItemAction;
  onMoveConnectionToFolder?: (
    connectionId: string,
    folderId: string | null
  ) => void;
  /** `false` when uncategorized connections are filtered out, so a connection moved there would vanish. */
  canMoveToUncategorized?: boolean;
}

const ConnectionsNavigationTree: React.FunctionComponent<
  ConnectionsNavigationTreeProps
> = ({
  connections,
  folders,
  allFolders = folders,
  folderAssignments,
  activeWorkspace,
  expanded,
  onItemExpand,
  onItemAction,
  onMoveConnectionToFolder,
  canMoveToUncategorized = true,
}) => {
  const {
    enableShell: preferencesShellEnabled,
    readOnly: preferencesReadOnly,
    readWrite: preferencesReadWrite,
    enableConnectionFolders: isFoldersEnabled,
  } = usePreferences([
    'enableShell',
    'readOnly',
    'readWrite',
    'enableConnectionFolders',
  ]);
  const isRenameCollectionEnabled = !preferencesReadWrite;

  const id = useId();
  const getConnectable = useConnectable();

  const treeData = useMemo(() => {
    return getVirtualTreeItems({
      connections,
      folders,
      folderAssignments,
      expandedItems: expanded,
      preferencesReadOnly,
      preferencesReadWrite,
      preferencesShellEnabled,
    });
  }, [
    connections,
    folders,
    folderAssignments,
    expanded,
    preferencesReadOnly,
    preferencesReadWrite,
    preferencesShellEnabled,
  ]);

  const dropFolderIds = useMemo(() => getDropFolderIds(treeData), [treeData]);
  const isDragEnabled = !!isFoldersEnabled && !!onMoveConnectionToFolder;
  const sensors = useSensors(
    useSensor(MouseSensor, {
      // Leaves clicks, expanding and the context menu to the tree.
      activationConstraint: { distance: 8 },
    })
  );
  const [draggedItem, setDraggedItem] = useState<SidebarTreeItem | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<
    string | null | undefined
  >();

  const getTargetFolderId = useCallback(
    ({ active, over }: DragOverEvent) => {
      if (!over) {
        return undefined;
      }
      const folderId =
        over.id === UNCATEGORIZED_DROP_ZONE_ID ? null : dropFolderIds[over.id];
      return folderId === dropFolderIds[active.id] ? undefined : folderId;
    },
    [dropFolderIds]
  );

  const onDragStart = useCallback(
    ({ active }: DragStartEvent) => {
      setDraggedItem(treeData.find((item) => item.id === active.id) ?? null);
    },
    [treeData]
  );

  const onDragOver = useCallback(
    (event: DragOverEvent) => setTargetFolderId(getTargetFolderId(event)),
    [getTargetFolderId]
  );

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDraggedItem(null);
      setTargetFolderId(undefined);
      const folderId = getTargetFolderId(event);
      if (folderId !== undefined) {
        onMoveConnectionToFolder?.(String(event.active.id), folderId);
      }
    },
    [getTargetFolderId, onMoveConnectionToFolder]
  );

  const onDragCancel = useCallback(() => {
    setDraggedItem(null);
    setTargetFolderId(undefined);
  }, []);

  const folderDndContextValue = useMemo(
    () => ({ isDragEnabled, targetFolderId, dropFolderIds }),
    [isDragEnabled, targetFolderId, dropFolderIds]
  );

  const draggedConnectionFolderId = draggedItem
    ? dropFolderIds[draggedItem.id]
    : undefined;

  const onDefaultAction: OnDefaultAction<SidebarActionableItem> = useCallback(
    (item, evt) => {
      // A folder has no default action beyond expanding or collapsing itself.
      if (item.type === 'folder') {
        onItemExpand(item, !item.isExpanded);
        return;
      }

      const connectionId = getConnectionId(item);
      if (!connectionId || !getConnectable(connectionId)) {
        return;
      }

      if (item.type === 'connection') {
        if (item.connectionStatus === 'connected') {
          onItemAction(item, 'select-connection');
        }
      } else if (item.type === 'database') {
        onItemAction(item, 'select-database');
      } else {
        if (evt.metaKey || evt.ctrlKey) {
          onItemAction(item, 'open-in-new-tab');
        } else {
          onItemAction(item, 'select-collection');
        }
      }
    },
    [onItemAction, getConnectable, onItemExpand]
  );

  const activeItemId = useMemo(() => {
    if (activeWorkspace) {
      // Collection or Collections List (of a database)
      if (
        activeWorkspace.type === 'Collection' ||
        activeWorkspace.type === 'Collections'
      ) {
        return `${activeWorkspace.connectionId}.${activeWorkspace.namespace}`;
      }
      // Database List (of a connection)
      if (activeWorkspace.type === 'Databases') {
        return activeWorkspace.connectionId;
      }
    }
  }, [activeWorkspace]);

  const getCollapseAfterForConnectedItem = useCallback(
    (actions: NavigationItemActions) => {
      const [, secondAction, thirdAction] = actions;

      const actionCanBeShownInline = (
        action: NavigationItemActions[number]
      ): boolean => {
        if (isSeparatorMenuAction(action) || isItemActionGroupItem(action)) {
          return false;
        }

        const { action: name } = action;
        return (
          name !== undefined &&
          ['refresh-databases', 'create-database', 'open-shell'].includes(name)
        );
      };

      // this is the normal case for a connection that is writable and when we
      // also have shell enabled
      if (
        actionCanBeShownInline(secondAction) &&
        actionCanBeShownInline(thirdAction)
      ) {
        return 3;
      }

      // this will happen when the either the connection is not writable or the
      // preference is readonly, or shell is not enabled in which case we either
      // do not show create-database action or open-shell action
      if (
        actionCanBeShownInline(secondAction) ||
        actionCanBeShownInline(thirdAction)
      ) {
        return 2;
      }

      // Always display the refresh action (firstAction).
      return 1;
    },
    []
  );

  const getItemActionsAndConfig = useCallback(
    (item: SidebarTreeItem) => {
      if (item.type === 'placeholder') {
        return {
          actions: [],
        };
      }
      // Folders aren't tied to a connection, so they're handled before the
      // connectable check below.
      if (item.type === 'folder') {
        return {
          actions: folderItemActions(),
        };
      }
      const connectionId = getConnectionId(item);
      if (!connectionId || !getConnectable(connectionId)) {
        return {
          actions: [],
        };
      }
      switch (item.type) {
        case 'connection': {
          if (item.connectionStatus === 'connected') {
            const actions = connectedConnectionItemActions({
              hasWriteActionsDisabled: item.hasWriteActionsDisabled,
              isShellEnabled: item.isShellEnabled,
              connectionInfo: item.connectionInfo,
              isFoldersEnabled,
              folders: allFolders,
              folderId: folderAssignments?.[item.connectionInfo.id],
              isPerformanceTabAvailable: item.isPerformanceTabAvailable,
              isPerformanceTabSupported: item.isPerformanceTabSupported,
            });
            return {
              actions: actions,
              config: {
                collapseAfter: getCollapseAfterForConnectedItem(actions),
              },
            };
          } else {
            return {
              actions: notConnectedConnectionItemActions({
                connectionInfo: item.connectionInfo,
                isFoldersEnabled,
                folders: allFolders,
                folderId: folderAssignments?.[item.connectionInfo.id],
                connectionStatus: item.connectionStatus,
              }),
              config: {
                collapseAfter: 1,
              },
            };
          }
        }
        case 'database':
          return {
            actions: databaseItemActions({
              hasWriteActionsDisabled: item.hasWriteActionsDisabled,
              canDeleteDatabase: item.canDeleteDatabase,
            }),
          };
        default:
          return {
            actions: collectionItemActions({
              hasWriteActionsDisabled: item.hasWriteActionsDisabled,
              type: item.type,
              isRenameCollectionEnabled,
              canEditCollection: item.canEditCollection,
            }),
          };
      }
    },
    [
      isRenameCollectionEnabled,
      getCollapseAfterForConnectedItem,
      getConnectable,
      isFoldersEnabled,
      allFolders,
      folderAssignments,
    ]
  );

  const getContextMenuGroups = useCallback(
    function getContextMenuGroups(
      item: SidebarTreeItem
    ): ContextMenuItemGroup[] {
      switch (item.type) {
        case 'placeholder':
          return [];
        case 'folder':
          return itemActionsToContextMenuGroups(
            'Folder Tree Item',
            item,
            onItemAction,
            folderItemActions()
          );
        case 'connection':
          return itemActionsToContextMenuGroups(
            'Connection Tree Item',
            item,
            onItemAction,
            item.connectionStatus === 'connected'
              ? connectionContextMenuActions({
                  hasWriteActionsDisabled: item.hasWriteActionsDisabled,
                  isShellEnabled: item.isShellEnabled,
                  connectionInfo: item.connectionInfo,
                  isFoldersEnabled,
                  folders: allFolders,
                  folderId: folderAssignments?.[item.connectionInfo.id],
                  isPerformanceTabAvailable: item.isPerformanceTabAvailable,
                  isPerformanceTabSupported: item.isPerformanceTabSupported,
                  isAtlas: !!item.connectionInfo.atlasMetadata,
                })
              : notConnectedConnectionItemActions({
                  connectionInfo: item.connectionInfo,
                  isFoldersEnabled,
                  folders: allFolders,
                  folderId: folderAssignments?.[item.connectionInfo.id],
                  connectionStatus: item.connectionStatus,
                })
          );
        case 'database': {
          const {
            isPerformanceTabAvailable,
            isPerformanceTabSupported,
            isShellEnabled,
            hasWriteActionsDisabled,
            connectionInfo,
          } = item.connectionItem;
          return itemActionsToContextMenuGroups(
            'Database Tree Item',
            item,
            onItemAction,
            databaseContextMenuActions({
              hasWriteActionsDisabled,
              isShellEnabled,
              isPerformanceTabAvailable,
              isPerformanceTabSupported,
              isAtlas: !!connectionInfo.atlasMetadata,
              canDeleteDatabase: item.canDeleteDatabase,
            })
          );
        }
        default: {
          const {
            isPerformanceTabAvailable,
            isPerformanceTabSupported,
            isShellEnabled,
            hasWriteActionsDisabled,
            connectionInfo,
          } = item.databaseItem.connectionItem;
          return itemActionsToContextMenuGroups(
            'Collection Tree Item',
            item,
            onItemAction,
            collectionContextMenuActions({
              hasWriteActionsDisabled,
              type: item.type,
              isRenameCollectionEnabled,
              isShellEnabled,
              isPerformanceTabAvailable,
              isPerformanceTabSupported,
              isAtlas: !!connectionInfo.atlasMetadata,
              canEditCollection: item.canEditCollection,
            })
          );
        }
      }
    },
    [
      onItemAction,
      isRenameCollectionEnabled,
      isFoldersEnabled,
      allFolders,
      folderAssignments,
    ]
  );

  const isTestEnv = process.env.NODE_ENV === 'test';

  return (
    <div className={ConnectionsNavigationContainerStyles}>
      <VisuallyHidden id={id}>Databases and Collections</VisuallyHidden>
      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <FolderDndContext.Provider value={folderDndContextValue}>
          {/* AutoSizer types does not allow both width and height to be disabled
            considering that to be a pointless usecase and hence the type
            definitions are pretty strict. We require these disabled to avoid
            tests flaking out hence ignoring the usage here.
            @ts-expect-error ^^^ */}
          <AutoSizer disableWidth={isTestEnv} disableHeight={isTestEnv}>
            {({
              width = isTestEnv ? 1024 : '',
              height = isTestEnv ? 768 : '',
            }) => (
              <VirtualTree<SidebarTreeItem>
                dataTestId="sidebar-navigation-tree"
                activeItemId={activeItemId}
                items={treeData}
                width={width}
                height={height}
                itemHeight={ROW_HEIGHT}
                onDefaultAction={onDefaultAction}
                onItemAction={onItemAction}
                onItemExpand={onItemExpand}
                getItemActions={getItemActionsAndConfig}
                getItemKey={(item) => item.id}
                getContextMenuGroups={getContextMenuGroups}
                renderItem={({
                  item,
                  isActive,
                  isFocused,
                  onItemAction,
                  onItemExpand,
                  getItemActions,
                  getContextMenuGroups,
                }) => {
                  return (
                    <FolderDndRow item={item}>
                      <NavigationItem
                        item={item}
                        isActive={isActive}
                        isFocused={isFocused}
                        getItemActions={getItemActions}
                        onItemExpand={onItemExpand}
                        onItemAction={onItemAction}
                        getContextMenuGroups={getContextMenuGroups}
                      />
                    </FolderDndRow>
                  );
                }}
              />
            )}
          </AutoSizer>
          {/* Only offered when the connection is in a folder to move out of. */}
          {draggedConnectionFolderId && canMoveToUncategorized && (
            <UncategorizedDropZone />
          )}
        </FolderDndContext.Provider>
        {/* No drop animation: the source row may be gone after the move. */}
        <DragOverlay dropAnimation={null}>
          {draggedItem && draggedItem.type !== 'placeholder' && (
            <DragPreview name={draggedItem.name} />
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
};

export { ConnectionsNavigationTree };
