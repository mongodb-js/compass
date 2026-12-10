import toNS from '@mongodb-js/mongodb-ns';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { connect } from 'react-redux';
import {
  ChevronCollapse,
  type ItemAction,
  ItemActionControls,
  Subtitle,
  css,
  spacing,
  Banner,
  BannerVariant,
  Body,
  Button,
  Description,
  Icon,
  ButtonVariant,
  ConfirmationModalVariant,
  cx,
  FolderPlusIcon,
  openToast,
  Placeholder,
  showConfirmation,
  useContextMenuGroups,
} from '@mongodb-js/compass-components';
import { ConnectionsNavigationTree } from '@mongodb-js/compass-connections-navigation';
import type { MapDispatchToProps, MapStateToProps } from 'react-redux';
import type {
  Actions,
  OnItemAction,
  SidebarConnectedConnection,
  SidebarConnection,
  SidebarFolderTreeItem,
  SidebarItem,
} from '@mongodb-js/compass-connections-navigation';
import type { WorkspaceTab } from '@mongodb-js/workspace-info';
import {
  getConnectionTitle,
  type ConnectionInfo,
} from '@mongodb-js/connection-info';
import {
  type useConnectionsWithStatus,
  type useConnectionActions,
  ConnectionStatus,
  useConnectionsListLoadingStatus,
  useFolders,
} from '@mongodb-js/compass-connections/provider';
import {
  useOpenWorkspace,
  useWorkspacePlugins,
} from '@mongodb-js/compass-workspaces/provider';
import {
  type ConnectionImportExportAction,
  useOpenConnectionImportExportModal,
} from '@mongodb-js/compass-connection-import-export';
import { useTelemetry } from '@mongodb-js/compass-telemetry/provider';
import { usePreference } from '@mongodb-js/compass-preferences-model/provider';
import {
  buildPerformanceMetricsUrl,
  buildClusterOverviewUrl,
  buildMonitoringUrl,
  buildQueryInsightsUrl,
} from '@mongodb-js/atlas-service/provider';
import NavigationItemsFilter from '../navigation-items-filter';
import { FolderModal } from '../folder-modal';
import { FolderColorModal } from '../folder-color-modal';
import {
  isConnectionsFilterActive,
  type ConnectionsFilter,
  useFilteredConnections,
} from '../use-filtered-connections';
import {
  onDatabaseExpand,
  fetchAllCollections,
  type Database,
} from '../../modules/databases';
import type { RootState, SidebarThunkAction } from '../../modules';

const connectionsContainerStyles = css({
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  gap: spacing[200],
});

const connectionListHeaderStyles = css({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  paddingLeft: spacing[400],
  paddingRight: spacing[400],
});

const connectionListHeaderTitleStyles = css({
  marginTop: 0,
  marginBottom: 0,
  textTransform: 'uppercase',
  fontSize: '12px',
  lineHeight: `${spacing[800]}px`,
});

const connectionCountStyles = css({
  fontWeight: 'normal',
  marginLeft: spacing[100],
});

const connectionCountDisabledStyles = css({
  opacity: 0.6,
});

const noSearchResultsStyles = css({
  padding: spacing[400],
  textAlign: 'center',
});

const noDeploymentStyles = css({
  paddingLeft: spacing[400],
  paddingRight: spacing[400],
  display: 'flex',
  flexDirection: 'column',
  gap: spacing[200],
});

const deleteFolderBannerStyles = css({
  marginTop: spacing[300],
});

/**
 * Indicates only Atlas cluster connections are supported, and the user cannot navigate
 * to other types of connections from this UI.
 */
export const AtlasClusterConnectionsOnly = createContext<boolean>(false);

function findCollection(ns: string, databases: Database[]) {
  const { database, collection } = toNS(ns);

  return (
    databases
      .find((db) => db._id === database)
      ?.collections.find((coll) => coll.name === collection) ?? null
  );
}

type ConnectionListTitleActions =
  | 'collapse-all-connections'
  | 'create-folder'
  | 'add-new-connection'
  | ConnectionImportExportAction;

/**
 * Sources that should automatically expand folders when moving connections.
 * Typically, when the source of the move is a connection, we want it to remain visible after the action
 * When the source of the move is a folder, we do not need to automatically expand it.
 */
const AUTO_EXPAND_FOLDER_SOURCES = new Set<
  Parameters<ConnectionActions['moveConnectionsToFolder']>[2]
>(['drag_and_drop', 'connection_context_menu']);

type FolderModalTarget =
  | { mode: 'create' }
  | { mode: 'rename'; folderId: string; name: string }
  | { mode: 'create-and-move'; connectionId: string }
  | { mode: 'add-connections'; folderId: string; name: string }
  | { mode: 'manage-connections'; folderId: string; name: string };

type ConnectionActions = ReturnType<typeof useConnectionActions>;

type ConnectionsNavigationComponentProps = {
  connectionsWithStatus: ReturnType<typeof useConnectionsWithStatus>;
  activeWorkspace: WorkspaceTab | null;
  filter: ConnectionsFilter;
  onFilterChange(
    updater: (filter: ConnectionsFilter) => ConnectionsFilter
  ): void;
  onConnect(info: ConnectionInfo): void;
  onConnectInNewWindow(info: ConnectionInfo): void;
  onNewConnection(): void;
  onEditConnection(info: ConnectionInfo): void;
  onRemoveConnection(info: ConnectionInfo): void;
  onDuplicateConnection(info: ConnectionInfo): void;
  onCopyConnectionString(info: ConnectionInfo): void;
  onToggleFavoriteConnectionInfo(info: ConnectionInfo): void;
  onOpenCsfleModal(connectionId: string): void;
  onOpenNonGenuineMongoDBModal(connectionId: string): void;
  onOpenConnectionInfo(id: string): void;
  onDisconnect(id: string): void;
  onOpenConnectViaModal?: (
    atlasMetadata: ConnectionInfo['atlasMetadata']
  ) => void;
  onCreateFolder(
    name: string,
    source: Parameters<ConnectionActions['createFolder']>[1]
  ): Promise<{ id: string; name: string } | undefined>;
  onRenameFolder(folderId: string, name: string): Promise<unknown>;
  onSetFolderColor(
    folderId: string,
    color: string | undefined,
    applyToConnections: boolean
  ): Promise<unknown>;
  onDeleteFolder(folderId: string): Promise<unknown>;
  onMoveConnectionsToFolder(
    connectionIds: string[],
    folderId: string | null,
    source: Parameters<ConnectionActions['moveConnectionsToFolder']>[2]
  ): Promise<{ movedIds: string[] }>;
};

type MapStateProps = {
  instances: RootState['instance'];
  databases: RootState['databases'];
  isPerformanceTabSupported: RootState['isPerformanceTabSupported'];
};

type MapDispatchProps = {
  fetchAllCollections(): void;
  onDatabaseExpand(connectionId: string, dbId: string): void;
  onRefreshDatabases(connectionId: string): void;
  onNamespaceAction(
    connectionId: string,
    namespace: string,
    action: Actions
  ): void;
};

type ConnectionsNavigationProps = ConnectionsNavigationComponentProps &
  MapStateProps &
  MapDispatchProps;

const ConnectionsNavigation: React.FC<ConnectionsNavigationProps> = ({
  connectionsWithStatus,
  activeWorkspace,
  filter,
  instances,
  databases,
  isPerformanceTabSupported,
  onFilterChange,
  onConnect,
  onConnectInNewWindow,
  onNewConnection,
  onEditConnection,
  onRemoveConnection,
  onDuplicateConnection,
  onCopyConnectionString,
  onToggleFavoriteConnectionInfo,
  onOpenCsfleModal,
  onOpenNonGenuineMongoDBModal,
  onOpenConnectionInfo,
  onDisconnect,
  onDatabaseExpand,
  fetchAllCollections,
  onRefreshDatabases: _onRefreshDatabases,
  onNamespaceAction: _onNamespaceAction,
  onOpenConnectViaModal,
  onCreateFolder,
  onRenameFolder,
  onSetFolderColor,
  onDeleteFolder,
  onMoveConnectionsToFolder,
}) => {
  const {
    openShellWorkspace,
    openPerformanceWorkspace,
    openDatabasesWorkspace,
    openCollectionsWorkspace,
    openCollectionWorkspace,
    openEditViewWorkspace,
  } = useOpenWorkspace();
  const { hasWorkspacePlugin } = useWorkspacePlugins();
  const track = useTelemetry();
  const connections = useMemo(() => {
    const connections: SidebarConnection[] = [];

    for (const {
      connectionInfo: connection,
      connectionStatus,
    } of connectionsWithStatus) {
      if (connectionStatus !== ConnectionStatus.Connected) {
        connections.push({
          name: getConnectionTitle(connection),
          connectionInfo: connection,
          connectionStatus,
        });
      } else {
        const connectionInstance = instances[connection.id];
        const connectionDatabases = databases[connection.id];

        const status = connectionInstance?.databasesStatus;
        const isReady =
          status !== undefined && !['initial', 'fetching'].includes(status);
        const isDataLake = connectionInstance?.dataLake?.isDataLake ?? false;
        const isWritable = connectionInstance?.isWritable ?? false;

        const isPerformanceTabSupportedOnConnection =
          !isDataLake && !!isPerformanceTabSupported[connection.id];

        connections.push({
          isReady,
          isDataLake,
          isWritable,
          isPerformanceTabAvailable: hasWorkspacePlugin('Performance'),
          isPerformanceTabSupported: isPerformanceTabSupportedOnConnection,
          name: getConnectionTitle(connection),
          connectionInfo: connection,
          databasesLength: connectionDatabases?.databases?.length ?? 0,
          databasesStatus:
            status as SidebarConnectedConnection['databasesStatus'],
          databases: connectionDatabases?.databases ?? [],
          connectionStatus: ConnectionStatus.Connected,
          isGenuineMongoDB:
            connectionInstance?.genuineMongoDB.isGenuine !== false,
          csfleMode: connectionInstance?.csfleMode,
        });
      }
    }
    return connections;
  }, [
    connectionsWithStatus,
    instances,
    databases,
    isPerformanceTabSupported,
    hasWorkspacePlugin,
  ]);

  const { supportsConnectionImportExport, openConnectionImportExportModal } =
    useOpenConnectionImportExportModal({ context: 'connectionsList' });

  const enableCreatingNewConnections = usePreference(
    'enableCreatingNewConnections'
  );

  const enableConnectionFolders = usePreference('enableConnectionFolders');
  const { folders, folderAssignments } = useFolders();

  const sidebarFolders = useMemo(
    () => (enableConnectionFolders ? folders : []),
    [enableConnectionFolders, folders]
  );
  const sidebarFolderAssignments = useMemo(
    () => (enableConnectionFolders ? folderAssignments : {}),
    [enableConnectionFolders, folderAssignments]
  );

  // One modal for create, rename and create-and-move; the target is kept after
  // closing so the title doesn't flip while it animates out.
  const [folderModalTarget, setFolderModalTarget] = useState<FolderModalTarget>(
    { mode: 'create' }
  );
  const [isFolderModalOpen, setFolderModalOpen] = useState(false);

  const renameFolderId =
    folderModalTarget.mode === 'rename' ? folderModalTarget.folderId : null;

  const folderModalExistingNames = useMemo(
    () =>
      sidebarFolders
        .filter((folder) => folder.id !== renameFolderId)
        .map((folder) => folder.name),
    [sidebarFolders, renameFolderId]
  );

  const onOpenCreateFolderModal = useCallback(() => {
    setFolderModalTarget({ mode: 'create' });
    setFolderModalOpen(true);
  }, []);

  const onOpenRenameFolderModal = useCallback(
    (folder: SidebarFolderTreeItem) => {
      setFolderModalTarget({
        mode: 'rename',
        folderId: folder.folderId,
        name: folder.name,
      });
      setFolderModalOpen(true);
    },
    []
  );

  const [colorModalFolder, setColorModalFolder] =
    useState<SidebarFolderTreeItem | null>(null);
  const [isColorModalOpen, setColorModalOpen] = useState(false);

  const onOpenManageConnectionsModal = useCallback(
    (folder: SidebarFolderTreeItem) => {
      setFolderModalTarget({
        mode: 'manage-connections',
        folderId: folder.folderId,
        name: folder.name,
      });
      setFolderModalOpen(true);
    },
    []
  );

  const onAddToNewFolder = useCallback((connectionId: string) => {
    setFolderModalTarget({ mode: 'create-and-move', connectionId });
    setFolderModalOpen(true);
  }, []);

  const {
    filteredConnections,
    filteredFolders,
    expanded,
    onCollapseAll,
    onConnectionToggle,
    onDatabaseToggle,
    onFolderToggle,
  } = useFilteredConnections({
    connections,
    folders: sidebarFolders,
    folderAssignments: sidebarFolderAssignments,
    filter,
    fetchAllCollections,
    onDatabaseExpand,
  });

  const moveConnectionsToFolder = useCallback(
    async (
      connectionIds: string[],
      folderId: string | null,
      source: Parameters<ConnectionActions['moveConnectionsToFolder']>[2]
    ) => {
      const { movedIds } = await onMoveConnectionsToFolder(
        connectionIds,
        folderId,
        source
      );
      if (
        folderId !== null &&
        movedIds.length > 0 &&
        AUTO_EXPAND_FOLDER_SOURCES.has(source)
      ) {
        onFolderToggle(folderId, true);
      }
      const isTargetHidden =
        folderId === null
          ? !!filter.hideUncategorizedConnections
          : !!filter.hiddenFolderIds?.includes(folderId);
      if (movedIds.length === 0 || !isTargetHidden) {
        return;
      }
      openToast('connection-moved-to-hidden-folder', {
        title:
          folderId === null
            ? 'Removed from folder'
            : `Moved to ${
                sidebarFolders.find((folder) => folder.id === folderId)!.name
              }`,
        description: `${
          movedIds.length === 1
            ? 'The connection is'
            : `${movedIds.length} connections are`
        } hidden by the current filter.`,
        variant: 'note',
      });
    },
    [
      onMoveConnectionsToFolder,
      onFolderToggle,
      filter.hideUncategorizedConnections,
      filter.hiddenFolderIds,
      sidebarFolders,
    ]
  );

  const onCloseFolderModal = useCallback(() => {
    setFolderModalOpen(false);
  }, []);

  const onFolderModalSubmit = useCallback(
    async (name: string) => {
      switch (folderModalTarget.mode) {
        case 'rename':
          onCloseFolderModal();
          void onRenameFolder(folderModalTarget.folderId, name);
          break;
        case 'create-and-move': {
          onCloseFolderModal();
          const folder = await onCreateFolder(name, 'connection_context_menu');
          if (folder) {
            void moveConnectionsToFolder(
              [folderModalTarget.connectionId],
              folder.id,
              'connection_context_menu'
            );
          }
          break;
        }
        default: {
          const folder = await onCreateFolder(name, 'sidebar_icon');
          if (folder) {
            setFolderModalTarget({
              mode: 'add-connections',
              folderId: folder.id,
              name: folder.name,
            });
          } else {
            onCloseFolderModal();
          }
        }
      }
    },
    [
      onCreateFolder,
      onRenameFolder,
      moveConnectionsToFolder,
      folderModalTarget,
      onCloseFolderModal,
    ]
  );

  const folderModalConnectionsStep = useMemo(() => {
    if (
      folderModalTarget.mode !== 'add-connections' &&
      folderModalTarget.mode !== 'manage-connections'
    ) {
      return undefined;
    }
    const { folderId, name, mode } = folderModalTarget;
    const initialSelectedIds =
      mode === 'manage-connections'
        ? connections
            .map(({ connectionInfo }) => connectionInfo.id)
            .filter((id) => sidebarFolderAssignments[id] === folderId)
        : [];
    return {
      folderName: name,
      ...(mode === 'manage-connections' && {
        submitLabel: 'Save',
        cancelLabel: 'Cancel',
      }),
      connections: connections.map(({ name, connectionInfo }) => ({
        id: connectionInfo.id,
        name,
        isFavorite: connectionInfo.savedConnectionType === 'favorite',
        folderName: sidebarFolders.find(
          (folder) => folder.id === sidebarFolderAssignments[connectionInfo.id]
        )?.name,
      })),
      initialSelectedIds,
      onSubmit: async (connectionIds: string[]) => {
        onCloseFolderModal();
        const source =
          mode === 'manage-connections'
            ? 'manage_connections_form'
            : 'create_folder_form';
        const removedIds = initialSelectedIds.filter(
          (id) => !connectionIds.includes(id)
        );
        // Sequential: each call saves the whole folder organization from the
        // state it read, so concurrent calls would overwrite each other.
        await moveConnectionsToFolder(connectionIds, folderId, source);
        if (removedIds.length > 0) {
          await moveConnectionsToFolder(removedIds, null, source);
        }
      },
    };
  }, [
    folderModalTarget,
    connections,
    sidebarFolders,
    sidebarFolderAssignments,
    onCloseFolderModal,
    moveConnectionsToFolder,
  ]);

  const onDeleteFolderWithConfirmation = useCallback(
    async (folder: { id: string; name: string }) => {
      const connectionsInFolder = connections.filter(
        ({ connectionInfo }) =>
          sidebarFolderAssignments[connectionInfo.id] === folder.id
      ).length;

      const confirmed = await showConfirmation({
        variant: ConfirmationModalVariant.Danger,
        title: 'Delete folder',
        description: (
          <>
            <div>{`Delete "${folder.name}"?`}</div>
            {connectionsInFolder > 0 && (
              <Banner
                variant={BannerVariant.Info}
                className={deleteFolderBannerStyles}
              >
                {`${connectionsInFolder} connection${
                  connectionsInFolder > 1 ? 's' : ''
                } in this folder will not be deleted.
                ${
                  connectionsInFolder > 1 ? 'They' : 'It'
                } will move back to Uncategorized.`}
              </Banner>
            )}
          </>
        ),
        buttonText: 'Delete folder',
      });
      if (!confirmed) {
        return;
      }
      await onDeleteFolder(folder.id);
    },
    [onDeleteFolder, connections, sidebarFolderAssignments]
  );

  // Falls back to `connections` so the message doesn't flash before the hook's effect computes a result.
  const isTreeEmpty =
    isConnectionsFilterActive(filter) &&
    (filteredConnections ?? connections).length === 0 &&
    filteredFolders.length === 0;

  const connectionListTitleActions = useMemo((): {
    actions: ItemAction<ConnectionListTitleActions>[];
    inlineActionCount: number;
  } => {
    const actions: ItemAction<ConnectionListTitleActions>[] = [
      {
        action: 'collapse-all-connections',
        label: 'Collapse all connections',
        icon: <ChevronCollapse width={14} height={14} />,
      },
    ];
    if (enableConnectionFolders) {
      actions.push({
        action: 'create-folder',
        label: 'Create folder',
        icon: <FolderPlusIcon />,
      });
    }

    if (enableCreatingNewConnections) {
      actions.push({
        action: 'add-new-connection',
        label: 'Add new connection',
        icon: 'Plus',
      });
    }

    // The actions above stay inline and import/export collapse into the "..."
    // menu. Two is the count the header has always used without folders.
    const inlineActionCount = enableConnectionFolders ? actions.length : 2;

    if (supportsConnectionImportExport) {
      actions.push(
        {
          action: 'import-saved-connections',
          label: 'Import connections',
          icon: 'Download',
        },
        {
          action: 'export-saved-connections',
          label: 'Export connections',
          icon: 'Export',
        }
      );
    }

    return { actions, inlineActionCount };
  }, [
    supportsConnectionImportExport,
    enableCreatingNewConnections,
    enableConnectionFolders,
  ]);

  const onMoveConnectionToFolder = useCallback(
    (connectionId: string, folderId: string | null) => {
      void moveConnectionsToFolder([connectionId], folderId, 'drag_and_drop');
    },
    [moveConnectionsToFolder]
  );

  const onItemAction: OnItemAction = useCallback(
    (item, action, actionPayload) => {
      if (item.type === 'folder') {
        switch (action) {
          case 'rename-folder':
            onOpenRenameFolderModal(item);
            break;
          case 'manage-folder-connections':
            onOpenManageConnectionsModal(item);
            break;
          case 'assign-folder-color':
            setColorModalFolder(item);
            setColorModalOpen(true);
            break;
          case 'delete-folder':
            void onDeleteFolderWithConfirmation({
              id: item.folderId,
              name: item.name,
            });
            break;
        }
        return;
      }

      const getConnectionInfo = (item: SidebarItem) => {
        switch (item.type) {
          case 'connection':
            return item.connectionInfo;
          case 'database':
            return item.connectionItem.connectionInfo;
          case 'view':
          case 'collection':
          case 'timeseries':
            return item.databaseItem.connectionItem.connectionInfo;
          default:
            throw new Error(
              `Item type does not have connection info for action ${action}`
            );
        }
      };

      const getNamespace = (item: SidebarItem) => {
        if (item.type === 'connection' || item.type === 'folder') {
          throw new Error(
            `Item type ${item.type} does not have a namespace for action ${action}`
          );
        }
        return item.type === 'database' ? item.dbName : item.namespace;
      };

      const connectionId =
        item.type === 'connection' ? item.connectionInfo.id : item.connectionId;

      switch (action) {
        case 'move-to-folder':
          // Fired by the submenu items; the parent entry itself has no actionPayload.
          if (actionPayload?.folderId) {
            void moveConnectionsToFolder(
              [connectionId],
              actionPayload.folderId,
              'connection_context_menu'
            );
          }
          return;
        case 'remove-from-folder':
          void moveConnectionsToFolder(
            [connectionId],
            null,
            'connection_context_menu'
          );
          return;
        case 'add-to-new-folder':
          onAddToNewFolder(connectionId);
          return;
        case 'select-connection':
          openDatabasesWorkspace(connectionId);
          return;
        case 'refresh-databases':
          _onRefreshDatabases(connectionId);
          return;
        case 'create-database':
          _onNamespaceAction(connectionId, '', action);
          return;
        case 'open-shell': {
          let initialEvaluate: string | undefined = undefined;
          let initialInput: string | undefined = undefined;

          if (item.type === 'database') {
            initialEvaluate = `use(${JSON.stringify(item.dbName)});`;
          }

          if (item.type === 'collection') {
            initialEvaluate = `use(${JSON.stringify(
              item.databaseItem.dbName
            )});`;
            initialInput = `db[${JSON.stringify(item.name)}].find()`;
          }

          openShellWorkspace(connectionId, {
            newTab: true,
            initialEvaluate,
            initialInput,
          });
          track(
            'Open Shell',
            { entrypoint: item.entrypoint ?? 'sidebar' },
            getConnectionInfo(item)
          );
          return;
        }
        case 'connection-performance-metrics':
          openPerformanceWorkspace(connectionId);
          return;
        case 'open-connection-info':
          onOpenConnectionInfo(connectionId);
          return;
        case 'connection-disconnect':
          onDisconnect(connectionId);
          return;
        case 'connection-connect':
          onConnect(getConnectionInfo(item));
          return;
        case 'connection-connect-in-new-window':
          onConnectInNewWindow(getConnectionInfo(item));
          return;
        case 'edit-connection':
          onEditConnection(getConnectionInfo(item));
          return;
        case 'copy-connection-string':
          onCopyConnectionString(getConnectionInfo(item));
          return;
        case 'connection-toggle-favorite':
          onToggleFavoriteConnectionInfo(getConnectionInfo(item));
          return;
        case 'duplicate-connection':
          onDuplicateConnection(getConnectionInfo(item));
          return;
        case 'remove-connection':
          onRemoveConnection(getConnectionInfo(item));
          return;
        case 'open-csfle-modal':
          onOpenCsfleModal(connectionId);
          return;
        case 'open-non-genuine-mongodb-modal':
          onOpenNonGenuineMongoDBModal(connectionId);
          return;
        case 'show-connect-via-modal':
          onOpenConnectViaModal?.(getConnectionInfo(item).atlasMetadata);
          return;
        case 'connection-atlas-performance-metrics': {
          const { atlasMetadata } = getConnectionInfo(item);
          if (atlasMetadata)
            window.open(buildPerformanceMetricsUrl(atlasMetadata), '_blank');
          return;
        }
        case 'connection-cluster-overview': {
          const { atlasMetadata } = getConnectionInfo(item);
          if (atlasMetadata)
            window.open(buildClusterOverviewUrl(atlasMetadata), '_blank');
          return;
        }
        case 'connection-view-monitoring': {
          const { atlasMetadata } = getConnectionInfo(item);
          if (atlasMetadata)
            window.open(buildMonitoringUrl(atlasMetadata), '_blank');
          return;
        }
        case 'connection-query-insights': {
          const { atlasMetadata } = getConnectionInfo(item);
          if (atlasMetadata)
            window.open(buildQueryInsightsUrl(atlasMetadata), '_blank');
          return;
        }
        case 'select-database':
          openCollectionsWorkspace(connectionId, getNamespace(item));
          return;
        case 'select-collection':
          openCollectionWorkspace(connectionId, getNamespace(item));
          return;
        case 'open-in-new-tab':
          openCollectionWorkspace(connectionId, getNamespace(item), {
            newTab: true,
          });
          return;
        case 'modify-view': {
          const coll = findCollection(
            getNamespace(item),
            (connections.find(
              (conn): conn is SidebarConnectedConnection =>
                conn.connectionStatus === ConnectionStatus.Connected &&
                conn.connectionInfo.id === connectionId
            )?.databases as Database[]) ?? []
          );
          if (coll && coll.sourceName && coll.pipeline) {
            openEditViewWorkspace(connectionId, coll._id, {
              sourceName: coll.sourceName,
              sourcePipeline: coll.pipeline,
              newTab: true,
            });
          }
          return;
        }
        default:
          _onNamespaceAction(connectionId, getNamespace(item), action);
          return;
      }
    },
    [
      openDatabasesWorkspace,
      _onRefreshDatabases,
      openShellWorkspace,
      track,
      openPerformanceWorkspace,
      onOpenConnectionInfo,
      onDisconnect,
      onConnect,
      onConnectInNewWindow,
      onEditConnection,
      onCopyConnectionString,
      onToggleFavoriteConnectionInfo,
      onDuplicateConnection,
      onRemoveConnection,
      onOpenCsfleModal,
      onOpenNonGenuineMongoDBModal,
      onOpenConnectViaModal,
      moveConnectionsToFolder,
      onAddToNewFolder,
      connections,
      openCollectionsWorkspace,
      openCollectionWorkspace,
      openEditViewWorkspace,
      _onNamespaceAction,
      onDeleteFolderWithConfirmation,
      onOpenRenameFolderModal,
      onOpenManageConnectionsModal,
    ]
  );

  const onItemExpand = useCallback(
    (item: SidebarItem, isExpanded: boolean) => {
      if (item.type === 'folder') {
        onFolderToggle(item.folderId, isExpanded);
      } else if (item.type === 'connection') {
        onConnectionToggle(item.connectionInfo.id, isExpanded);
      } else if (item.type === 'database') {
        onDatabaseToggle(item.connectionId, item.dbName, isExpanded);
      }
    },
    [onConnectionToggle, onDatabaseToggle, onFolderToggle]
  );

  const onConnectionListTitleAction = useCallback(
    (action: ConnectionListTitleActions) => {
      if (action === 'collapse-all-connections') {
        onCollapseAll();
        track('Sidebar Connections Collapsed All', {});
      } else if (action === 'create-folder') {
        onOpenCreateFolderModal();
      } else if (action === 'add-new-connection') {
        onNewConnection();
      } else if (
        action === 'import-saved-connections' ||
        action === 'export-saved-connections'
      ) {
        openConnectionImportExportModal(action);
      }
    },
    [
      onCollapseAll,
      onNewConnection,
      openConnectionImportExportModal,
      onOpenCreateFolderModal,
      track,
    ]
  );

  const contextMenuRef = useContextMenuGroups(
    () => [
      {
        telemetryLabel: 'Connection List Title Actions',
        items: connectionListTitleActions.actions.map(({ label, action }) => ({
          label,
          onAction: () => {
            if (action) onConnectionListTitleAction(action);
          },
        })),
      },
    ],
    [connectionListTitleActions, onConnectionListTitleAction]
  );

  // auto-expanding on a workspace change
  useEffect(() => {
    if (
      activeWorkspace &&
      (activeWorkspace.type === 'Databases' ||
        activeWorkspace.type === 'Collections' ||
        activeWorkspace.type === 'Collection')
    ) {
      const connectionId: string = activeWorkspace.connectionId;
      onConnectionToggle(connectionId, true);

      if (activeWorkspace.type !== 'Databases') {
        const namespace: string = activeWorkspace.namespace;
        onDatabaseToggle(connectionId, namespace, true);
      }
    }
  }, [activeWorkspace, onDatabaseToggle, onConnectionToggle]);

  const isAtlasConnectionStorage = useContext(AtlasClusterConnectionsOnly);

  const { isInitialLoad: isInitialConnectionsLoad } =
    useConnectionsListLoadingStatus();

  const connectionsCount = isInitialConnectionsLoad ? (
    <span className={cx(connectionCountStyles, connectionCountDisabledStyles)}>
      (…)
    </span>
  ) : connections.length !== 0 ? (
    <span className={connectionCountStyles}>({connections.length})</span>
  ) : undefined;

  return (
    <div className={connectionsContainerStyles}>
      <div
        className={connectionListHeaderStyles}
        data-testid="connections-header"
        ref={contextMenuRef}
      >
        <Subtitle className={connectionListHeaderTitleStyles}>
          {isAtlasConnectionStorage ? 'Clusters' : 'Connections'}
          {connectionsCount}
        </Subtitle>
        <ItemActionControls<ConnectionListTitleActions>
          iconSize="xsmall"
          actions={connectionListTitleActions.actions}
          onAction={onConnectionListTitleAction}
          data-testid="connections-list-title-actions"
          collapseToMenuThreshold={3}
          collapseAfter={connectionListTitleActions.inlineActionCount}
        ></ItemActionControls>
      </div>
      <NavigationItemsFilter
        placeholder={
          isAtlasConnectionStorage ? 'Search clusters' : 'Search connections'
        }
        filter={filter}
        onFilterChange={onFilterChange}
        folders={sidebarFolders}
        disabled={isInitialConnectionsLoad || connections.length === 0}
      />
      {isInitialConnectionsLoad ? (
        <ConnectionsPlaceholder></ConnectionsPlaceholder>
      ) : isTreeEmpty ? (
        <Description
          className={noSearchResultsStyles}
          data-testid="no-search-results"
        >
          No results found
        </Description>
      ) : connections.length > 0 ? (
        <ConnectionsNavigationTree
          connections={filteredConnections || connections}
          folders={filteredFolders}
          allFolders={sidebarFolders}
          folderAssignments={sidebarFolderAssignments}
          activeWorkspace={activeWorkspace}
          onItemAction={onItemAction}
          onItemExpand={onItemExpand}
          expanded={expanded}
          onMoveConnectionToFolder={onMoveConnectionToFolder}
        />
      ) : connections.length === 0 ? (
        <div className={noDeploymentStyles}>
          <Body data-testid="no-deployments-text">
            You have not connected to any deployments.
          </Body>
          {enableCreatingNewConnections && (
            <Button
              data-testid="add-new-connection-button"
              variant={ButtonVariant.Primary}
              leftGlyph={<Icon glyph="Plus" />}
              onClick={onNewConnection}
            >
              Add new connection
            </Button>
          )}
        </div>
      ) : null}
      {enableConnectionFolders && (
        <FolderModal
          open={isFolderModalOpen}
          title={
            folderModalTarget.mode === 'rename'
              ? 'Rename folder'
              : 'Create new folder'
          }
          submitButtonText={
            folderModalTarget.mode === 'rename'
              ? 'Rename'
              : folderModalTarget.mode === 'create-and-move'
                ? 'Create'
                : 'Create and add connections'
          }
          initialName={
            folderModalTarget.mode === 'rename' ? folderModalTarget.name : ''
          }
          existingNames={folderModalExistingNames}
          onSubmit={onFolderModalSubmit}
          onClose={onCloseFolderModal}
          connectionsStep={folderModalConnectionsStep}
        />
      )}
      {enableConnectionFolders && colorModalFolder && (
        <FolderColorModal
          open={isColorModalOpen}
          folderName={colorModalFolder.name}
          initialColor={colorModalFolder.colorCode}
          connectionsCount={
            connections.filter(
              ({ connectionInfo }) =>
                sidebarFolderAssignments[connectionInfo.id] ===
                colorModalFolder.folderId
            ).length
          }
          onSubmit={(color, applyToConnections) => {
            void onSetFolderColor(
              colorModalFolder.folderId,
              color,
              applyToConnections
            );
            setColorModalOpen(false);
          }}
          onClose={() => setColorModalOpen(false)}
        />
      )}
    </div>
  );
};

const placeholderListStyles = css({
  display: 'grid',
  gridTemplateColumns: '1fr',
  // placeholder height that visually matches font size (16px) + vertical
  // spacing (12px) to align it visually with real items
  gridAutoRows: spacing[400] + spacing[300],
  alignItems: 'center',
  // navigation list padding + "empty" caret icon space (4px) to align it
  // visually with real items
  paddingLeft: spacing[400] + spacing[100],
  paddingRight: spacing[400],
});

function ConnectionsPlaceholder() {
  return (
    <div
      data-testid="connections-placeholder"
      className={placeholderListStyles}
    >
      {Array.from({ length: 3 }, (_, index) => (
        <Placeholder key={index} height={spacing[400]}></Placeholder>
      ))}
    </div>
  );
}

const onRefreshDatabases = (connectionId: string): SidebarThunkAction<void> => {
  return (_dispatch, getState, { globalAppRegistry }) => {
    globalAppRegistry.emit('refresh-databases', { connectionId });
  };
};

const onNamespaceAction = (
  connectionId: string,
  namespace: string,
  action: Actions
): SidebarThunkAction<void> => {
  return (_dispatch, getState, { globalAppRegistry }) => {
    const emit = (action: string, ...rest: any[]) => {
      globalAppRegistry.emit(action, ...rest);
    };
    const ns = toNS(namespace);
    switch (action) {
      case 'create-database':
        emit('open-create-database', { connectionId });
        return;
      case 'drop-database':
        emit('open-drop-database', ns.database, { connectionId });
        return;
      case 'rename-collection':
        emit('open-rename-collection', ns, { connectionId });
        return;
      case 'drop-collection':
        emit('open-drop-collection', ns, { connectionId });
        return;
      case 'create-collection':
        emit('open-create-collection', ns, {
          connectionId,
        });
        return;
      case 'duplicate-view': {
        const coll = findCollection(
          namespace,
          getState().databases[connectionId].databases
        );
        if (coll && coll.sourceName) {
          emit(
            'open-create-view',
            {
              source: coll.sourceName,
              pipeline: coll.pipeline,
              duplicate: true,
            },
            {
              connectionId,
            }
          );
        }
        return;
      }
      default:
      // no-op
    }
  };
};

const mapStateToProps: MapStateToProps<
  MapStateProps,
  ConnectionsNavigationComponentProps,
  RootState
> = (_rootState) => {
  return {
    instances: _rootState.instance,
    databases: _rootState.databases,
    isPerformanceTabSupported: _rootState.isPerformanceTabSupported,
  };
};

const mapDispatchToProps: MapDispatchToProps<
  MapDispatchProps,
  ConnectionsNavigationComponentProps
> = {
  onRefreshDatabases,
  onNamespaceAction,
  onDatabaseExpand,
  fetchAllCollections,
};

export default connect(
  mapStateToProps,
  mapDispatchToProps
)(ConnectionsNavigation);
