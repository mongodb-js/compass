import React, { useCallback, useMemo, useState } from 'react';
import { type MapStateToProps, connect } from 'react-redux';
import {
  ConnectionStatus,
  useConnectionActions,
  useConnectionsWithStatus,
  useFolders,
} from '@mongodb-js/compass-connections/provider';
import { type ConnectionInfo } from '@mongodb-js/connection-info';
import {
  ResizableSidebar,
  css,
  spacing,
  openToast,
  HorizontalRule,
} from '@mongodb-js/compass-components';
import { useMaybeProtectConnectionString } from '@mongodb-js/compass-maybe-protect-connection-string';
import type { WorkspaceTab } from '@mongodb-js/workspace-info';
import ConnectionInfoModal from '../connection-info-modal';
import { type RootState, type SidebarThunkAction } from '../../modules';
import CSFLEConnectionModal, {
  type CSFLEConnectionModalProps,
} from '../csfle-connection-modal';
import {
  INITIAL_CONNECTIONS_FILTER,
  type ConnectionsFilter,
} from '../use-filtered-connections';
import { setConnectionIsCSFLEEnabled } from '../../modules/data-service';
import ConnectionsNavigation from './connections-navigation';
import { Navigation } from './navigation/navigation';
import { SidebarHeader } from './header/sidebar-header';

const TOAST_TIMEOUT_MS = 5000; // 5 seconds.

type MappedCsfleModalProps = {
  connectionId: string | undefined;
} & Omit<CSFLEConnectionModalProps, 'open'>;

const mapStateForCsfleModal: MapStateToProps<
  Pick<CSFLEConnectionModalProps, 'open' | 'csfleMode'>,
  Pick<MappedCsfleModalProps, 'connectionId'>,
  RootState
> = ({ instance }, { connectionId }) => {
  const connectionInstance = connectionId ? instance[connectionId] : null;
  return {
    open: !!(connectionId && connectionInstance),
    csfleMode: connectionInstance?.csfleMode,
  };
};

const MappedCsfleModal = connect(mapStateForCsfleModal)(CSFLEConnectionModal);

type MultipleConnectionSidebarProps = {
  activeWorkspace: WorkspaceTab | null;
  onConnectionCsfleModeChanged(connectionId: string, isEnabled: boolean): void;
  onSidebarAction(action: string, ...rest: any[]): void;
  onOpenConnectViaModal?: (
    atlasMetadata: ConnectionInfo['atlasMetadata']
  ) => void;
  isCompassWeb?: boolean;
};

const sidebarStyles = css({
  // Sidebar internally has z-indexes higher than zero. We set zero on the
  // container so that the sidebar doesn't stick out in the layout z ordering
  // with other parts of the app
  zIndex: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  paddingTop: spacing[400],
  gap: spacing[200],
});

async function copyConnectionString(connectionString: string) {
  try {
    await navigator.clipboard.writeText(connectionString);
    openToast('copy-to-clipboard', {
      title: 'Success',
      description: 'Copied to clipboard.',
      variant: 'success',
      timeout: TOAST_TIMEOUT_MS,
    });
  } catch {
    openToast('copy-to-clipboard', {
      title: 'Error',
      description:
        'An error occurred when copying to clipboard. Please try again.',
      variant: 'warning',
      timeout: TOAST_TIMEOUT_MS,
    });
  }
}

export function MultipleConnectionSidebar({
  activeWorkspace,
  onSidebarAction,
  onConnectionCsfleModeChanged,
  onOpenConnectViaModal,
  isCompassWeb,
}: MultipleConnectionSidebarProps) {
  const [csfleModalConnectionId, setCsfleModalConnectionId] = useState<
    string | undefined
  >(undefined);
  const [connectionsFilter, setConnectionsFilter] = useState<ConnectionsFilter>(
    INITIAL_CONNECTIONS_FILTER
  );
  const [connectionInfoModalConnectionId, setConnectionInfoModalConnectionId] =
    useState<string | undefined>();

  const maybeProtectConnectionString = useMaybeProtectConnectionString();
  const connectionsWithStatus = useConnectionsWithStatus();
  const {
    connect,
    connectInNewWindow,
    disconnect,
    createNewConnection,
    editConnection,
    removeConnection,
    duplicateConnection,
    toggleFavoritedConnectionStatus,
    showNonGenuineMongoDBWarningModal,
    createFolder,
    renameFolder,
    setFolderColor,
    deleteFolder,
    moveConnectionsToFolder,
    moveConnectionsToNewFolder,
  } = useConnectionActions();
  const { folders } = useFolders();

  const findActiveConnection = (id: string) => {
    return connectionsWithStatus.find(
      ({ connectionInfo, connectionStatus }) => {
        return (
          connectionInfo.id === id &&
          connectionStatus === ConnectionStatus.Connected
        );
      }
    )?.connectionInfo;
  };

  const onOpenConnectionInfo = useCallback((connectionId: string) => {
    return setConnectionInfoModalConnectionId(connectionId);
  }, []);

  const onCloseConnectionInfo = useCallback(() => {
    return setConnectionInfoModalConnectionId(undefined);
  }, []);

  const onCopyConnectionString = useCallback(
    (connectionInfo: ConnectionInfo) => {
      void copyConnectionString(
        maybeProtectConnectionString(
          connectionInfo?.connectionOptions.connectionString
        )
      );
    },
    [maybeProtectConnectionString]
  );

  const onOpenCsfleModal = useCallback((connectionId: string) => {
    setCsfleModalConnectionId(connectionId);
  }, []);

  const onCloseCsfleModal = useCallback(() => {
    setCsfleModalConnectionId(undefined);
  }, []);

  // Folders can be deleted while the filter hides them. We remove those
  // ids so the filter doesn't show as active while hiding nothing.
  const effectiveConnectionsFilter = useMemo<ConnectionsFilter>(() => {
    if (!connectionsFilter.hiddenFolderIds?.length) {
      return connectionsFilter;
    }
    const folderIds = new Set(folders.map(({ id }) => id));
    const hiddenFolderIds = connectionsFilter.hiddenFolderIds.filter((id) =>
      folderIds.has(id)
    );
    return hiddenFolderIds.length === connectionsFilter.hiddenFolderIds.length
      ? connectionsFilter
      : { ...connectionsFilter, hiddenFolderIds };
  }, [connectionsFilter, folders]);

  const onCsfleChanged = useCallback(
    (isEnabled: boolean) => {
      if (csfleModalConnectionId) {
        onConnectionCsfleModeChanged(csfleModalConnectionId, isEnabled);
      }
    },
    [csfleModalConnectionId, onConnectionCsfleModeChanged]
  );

  return (
    <ResizableSidebar data-testid="navigation-sidebar" useNewTheme={true}>
      <aside className={sidebarStyles}>
        <>
          <SidebarHeader
            onAction={onSidebarAction}
            isCompassWeb={isCompassWeb}
          />
          <Navigation currentLocation={activeWorkspace?.type ?? null} />
          <HorizontalRule />
        </>
        <ConnectionsNavigation
          connectionsWithStatus={connectionsWithStatus}
          activeWorkspace={activeWorkspace}
          filter={effectiveConnectionsFilter}
          onFilterChange={setConnectionsFilter}
          onConnect={(connectionInfo) => {
            void connect(connectionInfo);
          }}
          onConnectInNewWindow={connectInNewWindow}
          onNewConnection={createNewConnection}
          onEditConnection={(connectionInfo) => {
            editConnection(connectionInfo.id);
          }}
          onRemoveConnection={(connectionInfo) => {
            void removeConnection(connectionInfo.id);
          }}
          onDuplicateConnection={(connectionInfo) => {
            void duplicateConnection(connectionInfo.id);
          }}
          onCopyConnectionString={onCopyConnectionString}
          onToggleFavoriteConnectionInfo={(connectionInfo) => {
            void toggleFavoritedConnectionStatus(connectionInfo.id);
          }}
          onOpenConnectionInfo={onOpenConnectionInfo}
          onDisconnect={(id) => {
            void disconnect(id);
          }}
          onOpenCsfleModal={onOpenCsfleModal}
          onOpenNonGenuineMongoDBModal={(connectionId: string) => {
            showNonGenuineMongoDBWarningModal(connectionId);
          }}
          onOpenConnectViaModal={onOpenConnectViaModal}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onSetFolderColor={setFolderColor}
          onDeleteFolder={deleteFolder}
          onMoveConnectionsToFolder={moveConnectionsToFolder}
          onMoveConnectionsToNewFolder={moveConnectionsToNewFolder}
        />
        <MappedCsfleModal
          connectionId={csfleModalConnectionId}
          onClose={onCloseCsfleModal}
          setConnectionIsCSFLEEnabled={onCsfleChanged}
        />
        <ConnectionInfoModal
          connectionInfo={
            connectionInfoModalConnectionId
              ? findActiveConnection(connectionInfoModalConnectionId)
              : undefined
          }
          isVisible={!!connectionInfoModalConnectionId}
          close={onCloseConnectionInfo}
        />
      </aside>
    </ResizableSidebar>
  );
}

const onSidebarAction = (
  action: string,
  ...rest: any[]
): SidebarThunkAction<void> => {
  return (_dispatch, _getState, { globalAppRegistry }) => {
    globalAppRegistry.emit(action, ...rest);
  };
};

const MappedMultipleConnectionSidebar = connect(undefined, {
  onSidebarAction,
  onConnectionCsfleModeChanged: setConnectionIsCSFLEEnabled,
})(MultipleConnectionSidebar);

export default MappedMultipleConnectionSidebar;
