import EventEmitter from 'node:events';
import type AppRegistry from '@mongodb-js/compass-app-registry';
import type { Reducer, AnyAction, Action } from 'redux';
import { createStore, applyMiddleware } from 'redux';
import type { ThunkAction } from 'redux-thunk';
import thunk from 'redux-thunk';
import type { ServerHeartbeatFailedEvent } from 'mongodb';
import {
  getConnectionTitle,
  type ConnectionInfo,
} from '@mongodb-js/connection-info';
import {
  isFolderNameEqual,
  deserializeFolders,
  mergeImportedFolders,
} from '@mongodb-js/connection-storage/provider';
import type {
  ConnectionStorage,
  Folder,
  FolderStorage,
  ImportConnectionOptions,
} from '@mongodb-js/connection-storage/provider';
import type { TrackFunction } from '@mongodb-js/compass-telemetry/provider';
import type { Logger } from '@mongodb-js/compass-logging/provider';
import type {
  connect as devtoolsConnect,
  ConnectionAttempt,
  ConnectionOptions,
  DataService,
  InstanceDetails,
} from '@mongodb-js/mongodb-data-service';
import { createConnectionAttempt } from '@mongodb-js/mongodb-data-service';
import { UUID } from 'bson';
import { assign, cloneDeep, isEqual, merge } from 'lodash';
import {
  proxyPreferenceToProxyOptions,
  type PreferencesAccess,
} from '@mongodb-js/compass-preferences-model/provider';
import { openToast, showConfirmation } from '@mongodb-js/compass-components';
import { adjustConnectionOptionsBeforeConnect } from '@mongodb-js/connection-form';
import { isAtlasStream } from '@mongodb-js/mongodb-build-info';
import ConnectionString from 'mongodb-connection-string-url';
import type { ExtraConnectionData as ExtraConnectionDataForTelemetry } from '@mongodb-js/compass-telemetry';
import type { CompassAssistantService } from '@mongodb-js/compass-assistant';
import { getNotificationTriggers } from '../components/connection-status-notifications';
import { showNonGenuineMongoDBWarningModal as _showNonGenuineMongoDBWarningModal } from '../components/non-genuine-connection-modal';
import { showEndOfLifeMongoDBWarningModal as _showEndOfLifeMongoDBWarningModal } from '../components/end-of-life-connection-modal';
import { connectable } from '../utils/connection-supports';
import {
  getLatestEndOfLifeServerVersion,
  isEndOfLifeVersion,
} from '../utils/end-of-life-server';
import { getErrorCodeCauseChain } from '../utils/telemetry';

export type ConnectionsEventMap = {
  connected: (
    connectionId: ConnectionId,
    connectionInfo: ConnectionInfo,
    instanceInfo: InstanceDetails
  ) => void;
  disconnected: (
    connectionId: ConnectionId,
    connectionInfo: ConnectionInfo
  ) => void;
};

/**
 * Returns status of the autoconnect connection preserved for the duration of
 * the session. If connection was ever disconnected, this value will be used to
 * not connect again
 */
export function getSessionConnectionStatus(connectionId = '-1') {
  try {
    return window.sessionStorage.getItem(`CONNECTION_STATUS:${connectionId}`);
  } catch {
    return null;
  }
}

/**
 * Allows to store connection status for the duration of the current session
 * (while the browser tab / window exists). Useful to preserve
 * connection state between page reloads. Currently only used by Compass desktop
 * to prevent autoconnecting to trigger on hard page refresh.
 */
export function setSessionConnectionStatus(
  connectionId: string,
  status: 'disconnected'
) {
  try {
    return window.sessionStorage.setItem(
      `CONNECTION_STATUS:${connectionId}`,
      status
    );
  } catch {
    return false;
  }
}

export interface ConnectionsEventEmitter {
  emit<K extends keyof ConnectionsEventMap>(
    this: void,
    event: K,
    ...args: Parameters<ConnectionsEventMap[K]>
  ): boolean;
  on<K extends keyof ConnectionsEventMap>(
    this: void,
    event: K,
    listener: ConnectionsEventMap[K]
  ): ConnectionsEventEmitter;
  off<K extends keyof ConnectionsEventMap>(
    this: void,
    event: K,
    listener: ConnectionsEventMap[K]
  ): ConnectionsEventEmitter;
  removeListener<K extends keyof ConnectionsEventMap>(
    this: void,
    event: K,
    listener: ConnectionsEventMap[K]
  ): ConnectionsEventEmitter;
  once<K extends keyof ConnectionsEventMap>(
    this: void,
    event: K,
    listener: ConnectionsEventMap[K]
  ): ConnectionsEventEmitter;
}

const emitter = new EventEmitter();

export const connectionsEventEmitter: ConnectionsEventEmitter = {
  emit: (event, ...args) => {
    try {
      return emitter.emit(event, ...args);
    } catch {
      return false;
    }
  },
  on: (event, listener) => {
    emitter.on(event, listener);
    return connectionsEventEmitter;
  },
  off: (event, listener) => {
    emitter.on(event, listener);
    return connectionsEventEmitter;
  },
  removeListener: (event, listener) => {
    emitter.on(event, listener);
    return connectionsEventEmitter;
  },
  once: (event, listener) => {
    emitter.on(event, listener);
    return connectionsEventEmitter;
  },
};

export type ConnectionState = {
  info: ConnectionInfo;
  /**
   * This flag will be true when connection is just being created: during
   * duplication or "new connection" creation. We keep this value in state so
   * that the connection can be hidden from the sidebar until you start
   * connecting or save it
   */
  isBeingCreated?: boolean;
  /**
   * Flag set on the info that was resolved when compass is autoconnecting,
   * can't be edited or saved
   */
  isAutoconnectInfo?: boolean;
} & (
  | {
      status:
        'initial' | 'connecting' | 'connected' | 'disconnected' | 'canceled';
      error: null;
    }
  | { status: 'failed'; error: Error }
);

export type ConnectionId = ConnectionInfo['id'];

/**
 * Connections list stored following Redux data normalization guidelines
 * @see {@link https://redux.js.org/usage/structuring-reducers/normalizing-state-shape#designing-a-normalized-state}
 */
type NormalizedConnectionsList = {
  ids: ConnectionId[];
  byId: Record<ConnectionId, ConnectionState>;
};

export type State = {
  // State of all connections currently known to the application state.
  // Populated from the connection storage initially, but also keeps reference
  // to all non-stored connections in the app, like autoconnect info or
  // connections being edited before they are saved
  connections: NormalizedConnectionsList &
    (
      | {
          status: 'initial' | 'ready';
          error: null;
        }
      | { status: 'loading' | 'refreshing'; error: Error | null }
      | { status: 'refreshing-error' | 'loading-error'; error: Error }
    );

  editingConnectionInfoId: ConnectionId | null;
  isEditingConnectionInfoModalOpen: boolean;

  folders: {
    ids: string[];
    byId: Record<string, Folder>;
  };
  // Absent means uncategorized.
  folderAssignments: Record<ConnectionId, string>;
};

type ThunkExtraArg = {
  appName: string;
  preferences: PreferencesAccess;
  connectionStorage: ConnectionStorage;
  folderStorage: FolderStorage;
  track: TrackFunction;
  logger: Logger;
  getExtraConnectionData: (
    connectionInfo: ConnectionInfo
  ) => Promise<[ExtraConnectionDataForTelemetry, string | null]>;
  connectFn?: typeof devtoolsConnect;
  globalAppRegistry: Pick<AppRegistry, 'on' | 'emit' | 'removeListener'>;
  compassAssistant: CompassAssistantService;
};

export type ConnectionsThunkAction<
  R,
  A extends AnyAction = AnyAction,
> = ThunkAction<R, State, ThunkExtraArg, A>;

export const ActionTypes = {
  // Actions related to getting connections from the persistent store (like disk
  // or cloud backend)
  ConnectionsLoadStart: 'ConnectionsLoadStart',
  ConnectionsLoadSuccess: 'ConnectionsLoadSuccess',
  ConnectionsLoadError: 'ConnectionsLoadError',

  ConnectionsRefreshStart: 'ConnectionsRefreshStart',
  ConnectionsRefreshSuccess: 'ConnectionsRefreshSuccess',
  ConnectionsRefreshError: 'ConnectionsRefreshError',

  // Desktop-only connections import feature
  ConnectionsImportParsingStart: 'ConnectionsImportParsingStart',
  ConnectionsImportParsingFinish: 'ConnectionsImportParsingFinish',
  ConnectionsImportStart: 'ConnectionsImportStart',
  ConnectionsImportFinish: 'ConnectionsImportFinish',

  // Desktop-only connections export feature
  ConnectionsExportStart: 'ConnectionsExportStart',
  ConnectionsExportFinish: 'ConnectionsExportFinish',

  // Checking for the need to autoconnect on application start
  ConnectionAutoconnectCheck: 'ConnectionAutoconnectCheck',

  // Connection attempt related actions. Connection attempt can be triggered by
  // user actions or autoconnect
  ConnectionAttemptStart: 'ConnectionAttemptStart',
  ConnectionAttemptSuccess: 'ConnectionAttemptSuccess',
  ConnectionAttemptError: 'ConnectionAttemptError',
  ConnectionAttemptCancelled: 'ConnectionAttemptCancelled',
  // During the connection attempt process if OIDC auth flow requires manually
  // entering a device code on the external website. Only required for single
  // connection mode and can be removed afterwards
  OidcNotifyDeviceAuth: 'OidcNotifyDeviceAuth',
  Disconnect: 'Disconnect',

  // Actions related to modifying connection info

  // Anything that is triggered by the user from the UI through action buttons
  // and connection editing form
  CreateNewConnection: 'CreateNewConnection',
  DuplicateConnection: 'DuplicateConnection',
  EditConnection: 'EditConnection',
  // Opens a special favorite editing modal form. Only applicable for single
  // connection mode where the special form is accessible
  EditConnectionFavoriteInfo: 'EditConnectionFavoriteInfo',
  ToggleFavoriteConnection: 'ToggleFavoriteConnection',
  CancelEditConnection: 'CancelEditConnection',
  SaveEditedConnection: 'SaveEditedConnection',
  // When connection info is actually updated in storage. Can be a result of
  // events above, or implicitly triggered by the application flow: for example
  // when secrets are changed and we want to store the updated ones
  SaveConnectionInfo: 'SaveConnectionInfo',
  RemoveConnection: 'RemoveConnection',
  RemoveAllRecentConnections: 'RemoveAllRecentConnections',

  // Folders
  FoldersLoadSuccess: 'FoldersLoadSuccess',
  CreateFolder: 'CreateFolder',
  RenameFolder: 'RenameFolder',
  SetFolderColor: 'SetFolderColor',
  DeleteFolder: 'DeleteFolder',
  MoveConnectionsToFolder: 'MoveConnectionsToFolder',
} as const;

type ConnectionsLoadStartAction = {
  type: typeof ActionTypes.ConnectionsLoadStart;
};

type ConnectionsLoadSuccessAction = {
  type: typeof ActionTypes.ConnectionsLoadSuccess;
  connections: ConnectionInfo[];
};

type ConnectionsLoadErrorAction = {
  type: typeof ActionTypes.ConnectionsLoadError;
  error: Error;
};

type ConnectionsRefreshStartAction = {
  type: typeof ActionTypes.ConnectionsRefreshStart;
};

type ConnectionsRefreshSuccessAction = {
  type: typeof ActionTypes.ConnectionsRefreshSuccess;
  connections: ConnectionInfo[];
};

type ConnectionsRefreshErrorAction = {
  type: typeof ActionTypes.ConnectionsRefreshError;
  error: Error;
};

// TODO: move all import / export actions to connections store

// type ConnectionsImportParsingStartAction = {
//   type: typeof ActionTypes.ConnectionsImportParsingStart;
// };

// type ConnectionsImportParsingFinishAction = {
//   type: typeof ActionTypes.ConnectionsImportParsingFinish;
//   connections: ConnectionInfo[];
// };

type ConnectionsImportStartAction = {
  type: typeof ActionTypes.ConnectionsImportStart;
};

type ConnectionsImportFinishAction = {
  type: typeof ActionTypes.ConnectionsImportFinish;
  connections: ConnectionInfo[];
};

// type ConnectionsExportStartAction = {
//   type: typeof ActionTypes.ConnectionsExportStart;
// };

// type ConnectionsExportFinishAction = {
//   type: typeof ActionTypes.ConnectionsExportFinish;
// };

type ConnectionAutoconnectCheckAction = {
  type: typeof ActionTypes.ConnectionAutoconnectCheck;
  connectionInfo: ConnectionInfo | undefined;
};

type ConnectionAttemptStartAction = {
  type: typeof ActionTypes.ConnectionAttemptStart;
  connectionInfo: ConnectionInfo;
  options: {
    forceSave: boolean;
  };
};

type ConnectionAttemptSuccessAction = {
  type: typeof ActionTypes.ConnectionAttemptSuccess;
  connectionId: ConnectionId;
};

type ConnectionAttemptErrorAction = {
  type: typeof ActionTypes.ConnectionAttemptError;
  connectionId: ConnectionId | null;
  error: Error;
};

type ConnectionAttemptCancelledAction = {
  type: typeof ActionTypes.ConnectionAttemptCancelled;
  connectionId: ConnectionId;
};

type DisconnectAction = {
  type: typeof ActionTypes.Disconnect;
  connectionId: ConnectionId;
};

type CreateNewConnectionAction = {
  type: typeof ActionTypes.CreateNewConnection;
};

type DuplicateConnectionAction = {
  type: typeof ActionTypes.DuplicateConnection;
  duplicateInfo: ConnectionInfo;
  isAutoDuplicate: boolean;
};

type EditConnectionAction = {
  type: typeof ActionTypes.EditConnection;
  connectionId: ConnectionId;
};

type ToggleFavoriteConnectionAction = {
  type: typeof ActionTypes.ToggleFavoriteConnection;
  connectionId: ConnectionId;
};

type CancelEditConnectionAction = {
  type: typeof ActionTypes.CancelEditConnection;
  connectionId: ConnectionId;
};

type SaveEditedConnectionAction = {
  type: typeof ActionTypes.SaveEditedConnection;
  connectionId: ConnectionId;
};

type SaveConnectionInfoAction = {
  type: typeof ActionTypes.SaveConnectionInfo;
  connectionInfo: ConnectionInfo;
};

type RemoveConnectionAction = {
  type: typeof ActionTypes.RemoveConnection;
  connectionId: ConnectionId;
};

type RemoveAllRecentConnectionsActions = {
  type: typeof ActionTypes.RemoveAllRecentConnections;
};

type FoldersLoadSuccessAction = {
  type: typeof ActionTypes.FoldersLoadSuccess;
  folders: Folder[];
  folderAssignments: Record<ConnectionId, string>;
};

type CreateFolderAction = {
  type: typeof ActionTypes.CreateFolder;
  folder: Folder;
};

type RenameFolderAction = {
  type: typeof ActionTypes.RenameFolder;
  folderId: string;
  name: string;
};

type SetFolderColorAction = {
  type: typeof ActionTypes.SetFolderColor;
  folderId: string;
  color: string | undefined;
  connectionIds: ConnectionId[];
};

type DeleteFolderAction = {
  type: typeof ActionTypes.DeleteFolder;
  folderId: string;
};

type MoveConnectionsToFolderAction = {
  type: typeof ActionTypes.MoveConnectionsToFolder;
  connectionIds: ConnectionId[];
  folderId: string | null;
};

function isAction<A extends AnyAction>(
  action: AnyAction,
  type: A['type']
): action is A {
  return action.type === type;
}

const InFlightConnections = new Map<ConnectionId, PromiseLike<void>>();

const ConnectionAttemptForConnection = new Map<
  ConnectionId,
  ConnectionAttempt
>();

const DataServiceForConnection = new Map<ConnectionId, DataService>();

export function getDataServiceForConnection(connectionId: ConnectionId) {
  const ds = DataServiceForConnection.get(connectionId);
  if (!ds) {
    throw new Error(
      `Failed to locate DataService instance for connection ${connectionId}`
    );
  }
  return ds;
}

/**
 * Connection secrets are stored in-memory even after disconnecting (even if
 * storing secrets to persistent store is disabled). That was when re-connecting
 * to connections with secrets inside the same session, we make it a bit easier
 */
const SecretsForConnection = new Map<
  ConnectionId,
  Partial<ConnectionOptions>
>();

export function createDefaultConnectionInfo() {
  return {
    id: new UUID().toString(),
    connectionOptions: {
      // NB: it is imperative that this value stays in sync with the one used in
      // connection-form package, otherwise it breaks some form behavior
      connectionString: 'mongodb://localhost:27017',
    },
  };
}

export function createDefaultConnectionState(
  connectionInfo: ConnectionInfo = createDefaultConnectionInfo()
): ConnectionState {
  return {
    info: connectionInfo,
    status: 'initial',
    error: null,
  };
}

const INITIAL_STATE: State = {
  connections: {
    ids: [],
    byId: {},
    status: 'initial',
    error: null,
  },
  editingConnectionInfoId: null,
  isEditingConnectionInfoModalOpen: false,
  folders: {
    ids: [],
    byId: {},
  },
  folderAssignments: {},
};

export function getInitialConnectionsStateForConnectionInfos(
  connectionInfos?: ConnectionInfo[]
): State['connections'] {
  if (!connectionInfos) {
    // Keep initial state if we're not preloading any connections
    return {
      byId: {},
      ids: [],
      status: 'initial',
      error: null,
    };
  }
  const byId = Object.fromEntries<ConnectionState>(
    connectionInfos.map((info) => {
      return [info.id, createDefaultConnectionState(info)];
    })
  );
  return {
    byId,
    ids: getSortedIdsForConnections(Object.values(byId)),
    status: 'ready',
    error: null,
  };
}

function foldersToNormalizedState(folders: Folder[]): State['folders'] {
  return {
    ids: folders.map((folder) => folder.id),
    byId: Object.fromEntries(folders.map((folder) => [folder.id, folder])),
  };
}

function savedTypeCompare(a: ConnectionInfo, b: ConnectionInfo) {
  const isFavA = a.savedConnectionType === 'favorite';
  const isFavB = b.savedConnectionType === 'favorite';
  return isFavA === isFavB ? 0 : isFavA && !isFavB ? -1 : 1;
}

function getSortedIdsForConnections(
  connections: ConnectionState[]
): ConnectionId[] {
  return connections
    .slice()
    .sort((a, b) => {
      const aTitle = getConnectionTitle(a.info).toLocaleLowerCase();
      const bTitle = getConnectionTitle(b.info).toLocaleLowerCase();
      return (
        // Favorites are always first
        savedTypeCompare(a.info, b.info) ||
        // Then compare by title
        aTitle.localeCompare(bTitle) ||
        // If titles are the same, compare the ids just to make sure that the
        // sorting is stable no matter what's the input initial order was
        a.info.id.localeCompare(b.info.id)
      );
    })
    .map((connectionState) => {
      return connectionState.info.id;
    });
}

function mergeConnections(
  connectionsState: State['connections'],
  newConnections: ConnectionInfo | ConnectionInfo[]
): State['connections'] {
  newConnections = Array.isArray(newConnections)
    ? newConnections
    : [newConnections];

  const removedConnectionIds = new Set(connectionsState.ids);

  let newConnectionsById = connectionsState.byId;

  for (const connectionInfo of newConnections) {
    removedConnectionIds.delete(connectionInfo.id);
    const existingConnection = newConnectionsById[connectionInfo.id];

    // If we got a new connection, just create a default state for this
    // connection and update new connections by id
    if (!existingConnection) {
      newConnectionsById = {
        ...newConnectionsById,
        [connectionInfo.id]: createDefaultConnectionState(connectionInfo),
      };
    }

    // If connection already exists, only update the info if new connection info
    // is different
    if (
      existingConnection &&
      !isEqual(existingConnection.info, connectionInfo)
    ) {
      newConnectionsById = {
        ...newConnectionsById,
        [connectionInfo.id]: {
          ...existingConnection,
          info: connectionInfo,
        },
      };

      // TODO(COMPASS-9319): if an Atlas connection is going from PAUSED state to unpaused, we should
      // reconnect the data service, since it would previously have been disconnected
      // due to non-retryable error code.
    }
  }

  // If an Atlas connection was removed, it means that the cluster was deleted
  for (const connectionId of removedConnectionIds) {
    const removedConnection = newConnectionsById[connectionId];
    if (removedConnection.info.atlasMetadata) {
      newConnectionsById = {
        ...newConnectionsById,
        [connectionId]: {
          ...removedConnection,
          info: {
            ...removedConnection.info,
            atlasMetadata: {
              ...removedConnection.info.atlasMetadata,
              clusterState: 'DELETED',
            },
          },
        },
      };
    }
  }

  // If we haven't modified newConnectionsById at this point, we can stop: none
  // of the new connections are different from what we have in the state already
  if (newConnectionsById === connectionsState.byId) {
    return connectionsState;
  }

  const newIds = getSortedIdsForConnections(Object.values(newConnectionsById));

  return {
    ...connectionsState,
    byId: newConnectionsById,
    // In cases where some data irrelevant for the sorting information was
    // changed, it is possible for ids to stay the same even if info was
    // updated. If ids didn't change, return previous state
    ids: isEqual(connectionsState.ids, newIds) ? connectionsState.ids : newIds,
  };
}

export type RecursivePartial<T> = {
  [P in keyof T]?: T[P] extends (infer U)[]
    ? RecursivePartial<U>[]
    : T[P] extends object | undefined
      ? RecursivePartial<T[P]>
      : T[P];
};

function mergeConnectionStateById(
  connections: State['connections'],
  connectionId: ConnectionId,
  connectionState: RecursivePartial<ConnectionState>,
  { shallowMerge = false }: { shallowMerge?: boolean } = {}
): State['connections'] {
  const existingConnectionState = connections.byId[connectionId];
  const mergeFn = shallowMerge ? assign : merge;

  const newConnectionState = mergeFn(
    existingConnectionState
      ? cloneDeep(existingConnectionState)
      : createDefaultConnectionState(),
    connectionState
  );

  if (
    existingConnectionState &&
    isEqual(existingConnectionState, newConnectionState)
  ) {
    return connections;
  }

  const newConnectionsById = {
    ...connections.byId,
    [newConnectionState.info.id]: newConnectionState,
  };

  const newIds = getSortedIdsForConnections(Object.values(newConnectionsById));

  return {
    ...connections,
    byId: newConnectionsById,
    ids: isEqual(newIds, connections.ids) ? connections.ids : newIds,
  };
}

function createConnectionInfoDuplicate(
  connectionInfo: ConnectionInfo,
  existingConnections: ConnectionInfo[]
): ConnectionInfo {
  function parseFavoriteNameToNameAndCopyCount(
    favoriteName: string
  ): [string, number] {
    const { groups = {} } =
      favoriteName.match(/^(?<name>.+?)(\s\((?<count>\d+)\))?$/) ?? {};
    return [
      groups.name ?? favoriteName,
      groups.count ? Number(groups.count) : 0,
    ];
  }

  const duplicate: ConnectionInfo = {
    ...cloneDeep(connectionInfo),
    id: new UUID().toString(),
  };

  if (!duplicate.favorite || !duplicate.favorite.name) {
    duplicate.favorite = {
      ...duplicate.favorite,
      name: getConnectionTitle(duplicate),
    };
  }

  const [nameWithoutCount, copyCount] = parseFavoriteNameToNameAndCopyCount(
    duplicate.favorite.name
  );

  const newCount = existingConnections.reduce((topCount, connectionInfo) => {
    if (connectionInfo.favorite?.name) {
      const [name, count] = parseFavoriteNameToNameAndCopyCount(
        connectionInfo.favorite.name
      );
      if (name === nameWithoutCount && count >= topCount) {
        return count + 1;
      }
      return topCount;
    }
    return topCount;
  }, copyCount + 1);

  duplicate.favorite.name = `${nameWithoutCount} (${newCount})`;

  delete duplicate.lastUsed;

  return duplicate;
}

function hasConnectionForId(state: State, connectionId: ConnectionId): boolean {
  return !!state.connections.byId[connectionId];
}

const reducer: Reducer<State, Action> = (state = INITIAL_STATE, action) => {
  if (
    isAction<ConnectionsLoadStartAction>(
      action,
      ActionTypes.ConnectionsLoadStart
    )
  ) {
    return {
      ...state,
      connections: {
        ...state.connections,
        status: 'loading',
      },
    };
  }
  if (
    isAction<ConnectionsLoadSuccessAction>(
      action,
      ActionTypes.ConnectionsLoadSuccess
    )
  ) {
    return {
      ...state,
      connections: {
        ...mergeConnections(state.connections, action.connections),
        status: 'ready',
        error: null,
      },
    };
  }
  if (
    isAction<ConnectionsLoadErrorAction>(
      action,
      ActionTypes.ConnectionsLoadError
    )
  ) {
    return {
      ...state,
      connections: {
        ...state.connections,
        status: 'loading-error',
        error: action.error,
      },
    };
  }
  if (
    isAction<ConnectionsRefreshStartAction>(
      action,
      ActionTypes.ConnectionsRefreshStart
    )
  ) {
    return {
      ...state,
      connections: {
        ...state.connections,
        status: 'refreshing',
      },
    };
  }
  if (
    isAction<ConnectionsRefreshSuccessAction>(
      action,
      ActionTypes.ConnectionsRefreshSuccess
    )
  ) {
    return {
      ...state,
      connections: {
        ...mergeConnections(state.connections, action.connections),
        status: 'ready',
        error: null,
      },
    };
  }
  if (
    isAction<ConnectionsRefreshErrorAction>(
      action,
      ActionTypes.ConnectionsRefreshError
    )
  ) {
    return {
      ...state,
      connections: {
        ...state.connections,
        status: 'refreshing-error',
        error: action.error,
      },
    };
  }
  if (
    isAction<ConnectionsImportFinishAction>(
      action,
      ActionTypes.ConnectionsImportFinish
    )
  ) {
    return {
      ...state,
      connections: mergeConnections(state.connections, action.connections),
    };
  }
  if (
    isAction<ConnectionAutoconnectCheckAction>(
      action,
      ActionTypes.ConnectionAutoconnectCheck
    )
  ) {
    if (!action.connectionInfo) {
      return state;
    }

    const connectionState = createDefaultConnectionState(action.connectionInfo);

    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        connectionState.info.id,
        {
          ...connectionState,
          isAutoconnectInfo: true,
        }
      ),
    };
  }
  if (
    isAction<ConnectionAttemptStartAction>(
      action,
      ActionTypes.ConnectionAttemptStart
    )
  ) {
    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.connectionInfo.id,
        {
          ...(isNewConnection(state, action.connectionInfo.id) ||
          action.options.forceSave
            ? {
                // For new connections or when we're forcing a
                // save (the Save & Connect button), update the state with new
                // info right away (we will also save it to the storage at the
                // end)
                info: action.connectionInfo,
              }
            : {
                info: {
                  // For existing connections only update favorite info when
                  // connection starts. That way it immediately updates in UI
                  // and then also gets saved at the end of successfull
                  // connection
                  favorite: action.connectionInfo.favorite,
                  savedConnectionType:
                    action.connectionInfo.savedConnectionType,
                },
              }),
          status: 'connecting',
          error: null,
        },
        // Completely replace the connection info with the new one on save
        { shallowMerge: action.options.forceSave }
      ),
      isEditingConnectionInfoModalOpen:
        // Close the modal when connection starts for edited connection
        state.editingConnectionInfoId === action.connectionInfo.id
          ? false
          : state.isEditingConnectionInfoModalOpen,
    };
  }
  if (
    isAction<ConnectionAttemptSuccessAction>(
      action,
      ActionTypes.ConnectionAttemptSuccess
    )
  ) {
    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.connectionId,
        {
          isBeingCreated: false,
          status: 'connected',
          error: null,
        }
      ),
    };
  }
  if (
    isAction<ConnectionAttemptErrorAction>(
      action,
      ActionTypes.ConnectionAttemptError
    )
  ) {
    let connectionState = action.connectionId
      ? state.connections.byId[action.connectionId]
      : null;

    // Special autoconnect case for single connection: if autoconnection failed
    // before we even managed to load connection info, we won't have a
    // connection state to map the error to. It's not an issue for multiple
    // connections because the connection form is not always on the screen, but
    // in single connection mode we need some connection info to map the error
    // to, so we create one and add it to the connection list
    if (!connectionState) {
      connectionState = createDefaultConnectionState();
      connectionState.isAutoconnectInfo = true;
    }

    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        connectionState.info.id,
        {
          ...connectionState,
          isBeingCreated: false,
          status: 'failed',
          error: action.error,
        }
      ),
      editingConnectionInfoId: connectionState.info.id,
    };
  }
  if (isAction<DisconnectAction>(action, ActionTypes.Disconnect)) {
    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.connectionId,
        { status: 'disconnected' }
      ),
    };
  }
  if (
    isAction<CreateNewConnectionAction>(action, ActionTypes.CreateNewConnection)
  ) {
    const newConnection = createDefaultConnectionState();
    newConnection.isBeingCreated = true;

    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        newConnection.info.id,
        newConnection
      ),
      editingConnectionInfoId: newConnection.info.id,
      isEditingConnectionInfoModalOpen: true,
    };
  }
  if (
    isAction<DuplicateConnectionAction>(action, ActionTypes.DuplicateConnection)
  ) {
    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.duplicateInfo.id,
        {
          info: action.duplicateInfo,
          isBeingCreated: !action.isAutoDuplicate,
        }
      ),
      editingConnectionInfoId: action.duplicateInfo.id,
      ...(!action.isAutoDuplicate && {
        isEditingConnectionInfoModalOpen: true,
      }),
    };
  }
  if (isAction<EditConnectionAction>(action, ActionTypes.EditConnection)) {
    if (!hasConnectionForId(state, action.connectionId)) {
      return state;
    }

    return {
      ...state,
      editingConnectionInfoId: action.connectionId,
      isEditingConnectionInfoModalOpen: true,
    };
  }
  if (
    isAction<ToggleFavoriteConnectionAction>(
      action,
      ActionTypes.ToggleFavoriteConnection
    )
  ) {
    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.connectionId,
        {
          info: {
            savedConnectionType:
              state.connections.byId[action.connectionId].info
                .savedConnectionType === 'favorite'
                ? 'recent'
                : 'favorite',
          },
        }
      ),
    };
  }
  if (
    isAction<CancelEditConnectionAction>(
      action,
      ActionTypes.CancelEditConnection
    )
  ) {
    if (!hasConnectionForId(state, action.connectionId)) {
      return state;
    }

    let connections = state.connections;
    const editingConnectionInfoId = state.editingConnectionInfoId;

    // In cases where connection was never saved or used before, we remove it
    // from the connections state
    if (state.connections.byId[action.connectionId].isBeingCreated) {
      const newConnectionsById = { ...state.connections.byId };
      delete newConnectionsById[action.connectionId];

      const newIds = connections.ids.filter((id) => {
        return id !== action.connectionId;
      });

      connections = {
        ...connections,
        byId: newConnectionsById,
        ids: newIds,
      };
    }

    return {
      ...state,
      connections,
      editingConnectionInfoId,
      ...(state.editingConnectionInfoId === action.connectionId && {
        isEditingConnectionInfoModalOpen: false,
      }),
    };
  }
  if (
    isAction<SaveEditedConnectionAction>(
      action,
      ActionTypes.SaveEditedConnection
    )
  ) {
    if (!hasConnectionForId(state, action.connectionId)) {
      return state;
    }

    return {
      ...state,
      ...(state.editingConnectionInfoId === action.connectionId && {
        isEditingConnectionInfoModalOpen: false,
      }),
    };
  }
  if (
    isAction<SaveConnectionInfoAction>(action, ActionTypes.SaveConnectionInfo)
  ) {
    if (!hasConnectionForId(state, action.connectionInfo.id)) {
      return state;
    }

    return {
      ...state,
      connections: mergeConnectionStateById(
        state.connections,
        action.connectionInfo.id,
        { info: action.connectionInfo, isBeingCreated: false },
        // Completely replace the connection info with the new one on save
        { shallowMerge: true }
      ),
    };
  }
  if (isAction<RemoveConnectionAction>(action, ActionTypes.RemoveConnection)) {
    if (!hasConnectionForId(state, action.connectionId)) {
      return state;
    }

    // Shallow cloning properties that we are going to change
    let newConnectionsState = {
      ...state.connections,
      byId: {
        ...state.connections.byId,
      },
    };
    delete newConnectionsState.byId[action.connectionId];

    const isEditingRemovedConnection =
      state.editingConnectionInfoId === action.connectionId;

    const newConnection = isEditingRemovedConnection
      ? createDefaultConnectionState()
      : undefined;

    // Special case for single connection: when deleting a connection that is
    // currently selected in the sidebar, we automatically create a new
    // connection and will "select" it for editing. Can go away when single
    // connection mode is removed
    if (newConnection) {
      newConnection.isBeingCreated = true;
      newConnectionsState = mergeConnectionStateById(
        newConnectionsState,
        newConnection.info.id,
        newConnection
      );
    } else {
      // Only in the else case because `mergeConnectionStateById` will already
      // filter it out
      newConnectionsState.ids = newConnectionsState.ids.filter((id) => {
        return id !== action.connectionId;
      });
    }

    return {
      ...state,
      connections: newConnectionsState,
      ...(isEditingRemovedConnection && {
        editingConnectionInfoId:
          newConnection?.info.id ?? state.editingConnectionInfoId,
        isEditingConnectionInfoModalOpen: false,
      }),
    };
  }
  if (
    isAction<RemoveAllRecentConnectionsActions>(
      action,
      ActionTypes.RemoveAllRecentConnections
    )
  ) {
    const idsToRemove = Object.values(state.connections.byId)
      .filter((connection) => {
        return isRecentConnection(connection);
      })
      .map((connection) => {
        return connection.info.id;
      });

    if (idsToRemove.length === 0) {
      return state;
    }

    // Shallow cloning properties that we are going to change
    let newConnectionsState = {
      ...state.connections,
      byId: {
        ...state.connections.byId,
      },
    };

    for (const id of idsToRemove) {
      delete newConnectionsState.byId[id];
    }

    const isEditingRemovedConnection =
      !!state.editingConnectionInfoId &&
      idsToRemove.some((id) => {
        return id === state.editingConnectionInfoId;
      });

    const newConnection = isEditingRemovedConnection
      ? createDefaultConnectionState()
      : undefined;

    // Special case for single connection: see RemoveConnectionAction reducer
    if (newConnection) {
      newConnection.isBeingCreated = true;
      newConnectionsState = mergeConnectionStateById(
        newConnectionsState,
        newConnection.info.id,
        newConnection
      );
    } else {
      newConnectionsState.ids = newConnectionsState.ids.filter((id) => {
        return !idsToRemove.includes(id);
      });
    }

    return {
      ...state,
      connections: newConnectionsState,
      ...(isEditingRemovedConnection && {
        editingConnectionInfoId:
          newConnection?.info.id ?? state.editingConnectionInfoId,
        isEditingConnectionInfoModalOpen: false,
      }),
    };
  }
  if (
    isAction<FoldersLoadSuccessAction>(action, ActionTypes.FoldersLoadSuccess)
  ) {
    return {
      ...state,
      folders: foldersToNormalizedState(action.folders),
      folderAssignments: action.folderAssignments,
    };
  }
  if (isAction<CreateFolderAction>(action, ActionTypes.CreateFolder)) {
    return {
      ...state,
      folders: {
        ids: [...state.folders.ids, action.folder.id],
        byId: {
          ...state.folders.byId,
          [action.folder.id]: action.folder,
        },
      },
    };
  }
  if (isAction<RenameFolderAction>(action, ActionTypes.RenameFolder)) {
    const folder = state.folders.byId[action.folderId];
    if (!folder) {
      return state;
    }
    return {
      ...state,
      folders: {
        ...state.folders,
        byId: {
          ...state.folders.byId,
          [action.folderId]: { ...folder, name: action.name },
        },
      },
    };
  }
  if (isAction<SetFolderColorAction>(action, ActionTypes.SetFolderColor)) {
    const folder = state.folders.byId[action.folderId];
    return {
      ...state,
      // The folder may have been deleted while connections were saving; the
      // saved connections still need their new color.
      folders: folder
        ? {
            ...state.folders,
            byId: {
              ...state.folders.byId,
              [action.folderId]: { ...folder, color: action.color },
            },
          }
        : state.folders,
      connections: action.connectionIds
        .filter((id) => hasConnectionForId(state, id))
        .reduce(
          (connections, id) =>
            mergeConnectionStateById(
              connections,
              id,
              {
                info: withFavoriteColor(
                  connections.byId[id].info,
                  action.color
                ),
              },
              { shallowMerge: true }
            ),
          state.connections
        ),
    };
  }
  if (isAction<DeleteFolderAction>(action, ActionTypes.DeleteFolder)) {
    const { [action.folderId]: _removed, ...byId } = state.folders.byId;
    const folderAssignments = Object.fromEntries(
      Object.entries(state.folderAssignments).filter(
        ([, folderId]) => folderId !== action.folderId
      )
    );
    return {
      ...state,
      folders: {
        ids: state.folders.ids.filter((id) => id !== action.folderId),
        byId,
      },
      folderAssignments,
    };
  }
  if (
    isAction<MoveConnectionsToFolderAction>(
      action,
      ActionTypes.MoveConnectionsToFolder
    )
  ) {
    const folderAssignments = { ...state.folderAssignments };
    for (const connectionId of action.connectionIds) {
      if (action.folderId === null) {
        delete folderAssignments[connectionId];
      } else {
        folderAssignments[connectionId] = action.folderId;
      }
    }
    return {
      ...state,
      folderAssignments,
    };
  }
  return state;
};

export const loadConnections = (): ConnectionsThunkAction<
  Promise<void>,
  | ConnectionsLoadStartAction
  | ConnectionsLoadSuccessAction
  | ConnectionsLoadErrorAction
> => {
  return async (dispatch, getState, { connectionStorage }) => {
    if (getState().connections.status !== 'initial') {
      return;
    }
    dispatch({ type: ActionTypes.ConnectionsLoadStart });
    try {
      const connections = await connectionStorage.loadAll();
      dispatch({ type: ActionTypes.ConnectionsLoadSuccess, connections });
    } catch (err) {
      openToast('failed-to-load-connections', {
        title: 'Failed to load connections',
        description: (err as Error).message,
        variant: 'warning',
      });
      dispatch({ type: ActionTypes.ConnectionsLoadError, error: err as any });
    }
  };
};

export const refreshConnections = (): ConnectionsThunkAction<
  Promise<void>,
  | ConnectionsRefreshStartAction
  | ConnectionsRefreshErrorAction
  | ConnectionsRefreshSuccessAction
> => {
  return async (dispatch, getState, { connectionStorage }) => {
    if (
      getState().connections.status !== 'ready' &&
      getState().connections.status !== 'loading-error' &&
      getState().connections.status !== 'refreshing-error'
    ) {
      return;
    }
    dispatch({ type: ActionTypes.ConnectionsRefreshStart });
    try {
      const connections = await connectionStorage.loadAll();
      dispatch({ type: ActionTypes.ConnectionsRefreshSuccess, connections });
    } catch (err) {
      dispatch({
        type: ActionTypes.ConnectionsRefreshError,
        error: err as any,
      });
    }
  };
};

const connectionAttemptError = (
  connectionInfo: ConnectionInfo | null,
  err: any
): ConnectionsThunkAction<void, ConnectionAttemptErrorAction> => {
  return (
    dispatch,
    _getState,
    { track, getExtraConnectionData, compassAssistant, preferences }
  ) => {
    const { openConnectionFailedToast } = getNotificationTriggers();

    const showReviewButton = !!connectionInfo && !connectionInfo.atlasMetadata;
    openConnectionFailedToast({
      connectionInfo,
      error: err,
      onReviewClick: showReviewButton
        ? () => {
            if (connectionInfo) {
              dispatch(editConnection(connectionInfo.id));
            }
          }
        : undefined,
      onDebugClick:
        compassAssistant.getIsAssistantEnabled() &&
        preferences.getPreferences().enableAssistantConnectionDebugging &&
        connectionInfo
          ? () => {
              compassAssistant.interpretConnectionError({
                connectionInfo,
                error: err,
              });
            }
          : undefined,
    });

    track(
      'Connection Failed',
      async () => {
        const trackParams = {
          error_code: err.code,
          error_code_cause_chain: getErrorCodeCauseChain(err),
          error_name: err.codeName ?? err.name,
        };
        if (connectionInfo) {
          const [extraInfo] = await getExtraConnectionData(connectionInfo);
          Object.assign(trackParams, extraInfo);
        }
        return trackParams;
      },
      connectionInfo ?? undefined
    );

    dispatch({
      type: ActionTypes.ConnectionAttemptError,
      connectionId: connectionInfo?.id ?? null,
      error: err,
    });
  };
};

export const autoconnectCheck = (
  getAutoconnectInfo: (
    connectionStorage: ConnectionStorage
  ) => Promise<ConnectionInfo | undefined>,
  doNotReconnectDisconnectedAutoconnectInfo = false
): ConnectionsThunkAction<
  Promise<void>,
  ConnectionAutoconnectCheckAction | ConnectionAttemptErrorAction
> => {
  return async (
    dispatch,
    _getState,
    { logger: { log, mongoLogId }, connectionStorage }
  ) => {
    try {
      log.info(
        mongoLogId(1_001_000_160),
        'Connection Store',
        'Performing automatic connection attempt'
      );
      const connectionInfo = await getAutoconnectInfo(connectionStorage);
      if (
        doNotReconnectDisconnectedAutoconnectInfo &&
        getSessionConnectionStatus(connectionInfo?.id) === 'disconnected'
      ) {
        return;
      }
      dispatch({
        type: ActionTypes.ConnectionAutoconnectCheck,
        connectionInfo: connectionInfo,
      });
      if (connectionInfo) {
        void dispatch(connect(connectionInfo));
      }
    } catch (err) {
      dispatch(connectionAttemptError(null, err));
    }
  };
};

function isAutoconnectInfo(state: State, connectionId: ConnectionId) {
  return (
    state.connections.byId[connectionId] &&
    !!state.connections.byId[connectionId].isAutoconnectInfo
  );
}

/**
 * New connection is connection that is in the process of being created and was
 * never saved or connected to before. Indicated by `isBeingCreated` state of
 * the connection or just completely missing from the current state
 */
function isNewConnection(state: State, connectionId: ConnectionId) {
  return (
    !state.connections.byId[connectionId] ||
    !!state.connections.byId[connectionId].isBeingCreated
  );
}

function getCurrentConnectionInfo(
  state: State,
  connectionId: ConnectionId
): ConnectionInfo | undefined {
  return state.connections.byId[connectionId]?.info;
}

function getCurrentConnectionStatus(state: State, connectionId: ConnectionId) {
  return state.connections.byId[connectionId]?.status;
}

/**
 * Returns the number of active connections. We count in-progress connections
 * as "active" to make sure that the maximum connection allowed check takes
 * those into account and doesn't allow to open more connections than allowed
 * by starting too many connections in parallel
 */
function getActiveConnectionsCount(connections: State['connections']) {
  return Object.values(connections.byId).filter((connectionState) => {
    return ['connected', 'connecting'].includes(connectionState.status);
  }).length;
}

async function showOIDCReauthModal(connectionInfo: ConnectionInfo) {
  const confirmed = await showConfirmation({
    title: `Authentication expired for ${getConnectionTitle(connectionInfo)}`,
    description:
      'You need to re-authenticate to the database in order to continue.',
  });
  if (!confirmed) {
    throw new Error('Reauthentication declined by user');
  }
}

function isAtlasStreamsInstance(
  adjustedConnectionInfoForConnection: ConnectionInfo
) {
  try {
    return isAtlasStream(
      adjustedConnectionInfoForConnection.connectionOptions.connectionString
    );
  } catch {
    // This catch-all is not ideal, but it safe-guards regular connections
    // instead of making assumptions on the fact that the implementation
    // of `isAtlasStream` would never throw.
    return false;
  }
}

// We listen for non-retry-able errors on failed server heartbeats.
// These can happen on compass web when:
// - A user's session has ended.
// - The user's roles have changed.
// - The cluster / group they are trying to connect to has since been deleted.
// When we encounter one we disconnect. This is to avoid polluting logs/metrics
// and to avoid constantly retrying to connect when we know it'll fail.
// These error codes can be found at
// https://github.com/10gen/mms/blob/de2a9c463cfe530efb8e2a0941033e8207b6cb11/server/src/main/com/xgen/cloud/services/clusterconnection/runtime/res/CustomCloseCodes.java
const NonRetryableErrorCodes = [3000, 3003, 4004, 1008] as const;
const NonRetryableErrorDescriptionFallbacks: {
  [code in (typeof NonRetryableErrorCodes)[number]]: string;
} = {
  3000: 'Unauthorized',
  3003: 'Forbidden',
  4004: 'Not Found',
  1008: 'Violated policy',
};

function isNonRetryableHeartbeatFailure(evt: ServerHeartbeatFailedEvent) {
  return NonRetryableErrorCodes.some((code) =>
    evt.failure.message.includes(`code: ${code},`)
  );
}

function getDescriptionForNonRetryableError(error: Error): string {
  // Give a description from the error message when provided, otherwise fallback
  // to the generic error description.
  const reason = error.message.match(/code: \d+, reason: (.*)$/)?.[1];
  return reason && reason.length > 0
    ? reason.endsWith('.')
      ? reason.slice(0, -1)
      : reason // Remove trailing period
    : (NonRetryableErrorDescriptionFallbacks[
        Number(
          error.message.match(/code: (\d+),/)?.[1]
        ) as (typeof NonRetryableErrorCodes)[number]
      ] ?? 'Unknown');
}

const openConnectionClosedWithNonRetryableErrorToast = (
  connectionInfo: ConnectionInfo,
  error: Error
) => {
  openToast(`non-retryable-error-encountered--${connectionInfo.id}`, {
    title: `Unable to connect to ${getConnectionTitle(connectionInfo)}`,
    description: `Reason: ${getDescriptionForNonRetryableError(
      error
    )}. To continue to use this connection either disconnect and reconnect, or refresh your page.`,
    variant: 'warning',
  });
};

export const connectInNewWindow =
  (connectionInfo: ConnectionInfo): ConnectionsThunkAction<void> =>
  (_dispatch, _getState, { globalAppRegistry }) => {
    globalAppRegistry.emit('connect-in-new-window', connectionInfo.id);
  };

const assignConnectionToFolder = (
  connectionInfo: ConnectionInfo,
  folderId: string | null
) => moveConnectionsToFolder([connectionInfo.id], folderId, 'connection_form');

export const connect = (
  connectionInfo: ConnectionInfo,
  folderId: string | null = null
): ConnectionsThunkAction<
  Promise<void>,
  | ConnectionAttemptStartAction
  | ConnectionAttemptErrorAction
  | ConnectionAttemptSuccessAction
  | ConnectionAttemptCancelledAction
  | MoveConnectionsToFolderAction
> => {
  return async (dispatch) => {
    await dispatch(
      ensureSingleConnection(connectionInfo, { forceSave: false })
    );
    if (folderId) {
      await dispatch(assignConnectionToFolder(connectionInfo, folderId));
    }
  };
};

export const saveAndConnect = (
  connectionInfo: ConnectionInfo,
  folderId: string | null = null
): ConnectionsThunkAction<
  Promise<void>,
  | ConnectionAttemptStartAction
  | ConnectionAttemptErrorAction
  | ConnectionAttemptSuccessAction
  | ConnectionAttemptCancelledAction
  | MoveConnectionsToFolderAction
> => {
  return async (dispatch) => {
    await dispatch(ensureSingleConnection(connectionInfo, { forceSave: true }));
    if (folderId) {
      await dispatch(assignConnectionToFolder(connectionInfo, folderId));
    }
  };
};

type ConnectWithOptionsActions =
  | ConnectionAttemptStartAction
  | ConnectionAttemptErrorAction
  | ConnectionAttemptSuccessAction
  | ConnectionAttemptCancelledAction;

/**
 * @internal Do not call directly outside of ensureSingleConnection.
 */
const performConnection = (
  connectionInfo: ConnectionInfo,
  options: { forceSave: boolean }
): ConnectionsThunkAction<Promise<void>, ConnectWithOptionsActions> => {
  return async (
    dispatch,
    getState,
    {
      preferences,
      track,
      logger: { log, debug, mongoLogId },
      connectFn,
      appName,
      getExtraConnectionData,
    }
  ) => {
    const deviceAuthAbortController = new AbortController();

    try {
      if (!connectable(connectionInfo)) {
        return;
      }

      {
        const { maximumNumberOfActiveConnections } =
          preferences.getPreferences();
        if (
          typeof maximumNumberOfActiveConnections !== 'undefined' &&
          getActiveConnectionsCount(getState().connections) >=
            maximumNumberOfActiveConnections
        ) {
          getNotificationTriggers().openMaximumConnectionsReachedToast(
            maximumNumberOfActiveConnections
          );
          return;
        }
      }

      const isAutoconnectAttempt = isAutoconnectInfo(
        getState(),
        connectionInfo.id
      );

      connectionInfo = cloneDeep(connectionInfo);

      const {
        forceConnectionOptions,
        browserCommandForOIDCAuth,
        telemetryAnonymousId,
      } = preferences.getPreferences();

      const connectionProgress = getNotificationTriggers();

      dispatch({
        type: ActionTypes.ConnectionAttemptStart,
        connectionInfo,
        options: { forceSave: options.forceSave },
      });

      track(
        'Connection Attempt',
        {
          is_favorite: connectionInfo.savedConnectionType === 'favorite',
          is_new: isNewConnection(getState(), connectionInfo.id),
        },
        connectionInfo
      );

      debug('connecting with connectionInfo', connectionInfo);

      log.info(
        mongoLogId(1_001_000_004),
        'Connection UI',
        'Initiating connection attempt',
        { isAutoconnectAttempt }
      );

      // Connection form allows to start connecting with invalid connection
      // strings, so throw fast if it's not valid before doing anything else
      ensureWellFormedConnectionString(
        connectionInfo.connectionOptions.connectionString
      );

      connectionProgress.openConnectionStartedToast(connectionInfo, () => {
        dispatch(disconnect(connectionInfo.id));
      });

      const connectionAttempt = createConnectionAttempt({
        logger: log.unbound,
        proxyOptions: proxyPreferenceToProxyOptions(
          preferences.getPreferences().proxy
        ),
        connectFn,
      });

      // Registered before the async option adjustments below so that cancelling
      // from the toast while they run is not lost
      ConnectionAttemptForConnection.set(connectionInfo.id, connectionAttempt);

      const { connectionOptions, ...restOfTheConnectionInfo } = connectionInfo;

      const adjustedConnectionInfoForConnection: ConnectionInfo = merge(
        cloneDeep(restOfTheConnectionInfo),
        {
          connectionOptions: await adjustConnectionOptionsBeforeConnect({
            connectionOptions: merge(
              cloneDeep(connectionOptions),
              SecretsForConnection.get(connectionInfo.id) ?? {}
            ),
            connectionId: connectionInfo.id,
            defaultAppName: appName,
            preferences: {
              forceConnectionOptions: forceConnectionOptions ?? [],
              browserCommandForOIDCAuth,
              telemetryAnonymousId,
            },
            notifyDeviceFlow: (deviceFlowInfo) => {
              connectionProgress.openNotifyDeviceAuthModal(
                connectionInfo,
                deviceFlowInfo.verificationUrl,
                deviceFlowInfo.userCode,
                () => {
                  void dispatch(disconnect(connectionInfo.id));
                },
                deviceAuthAbortController.signal
              );
            },
          }),
        }
      );

      // Temporarily disable Atlas Streams connections until https://jira.mongodb.org/browse/STREAMS-862
      // is done.
      if (isAtlasStreamsInstance(adjustedConnectionInfoForConnection)) {
        throw new Error(
          'Atlas Stream Processing is not yet supported on MongoDB Compass. To work with your Stream Processing Instance, connect with mongosh or MongoDB for VS Code.'
        );
      }

      // This is used for Data Explorer connection latency tracing
      log.info(
        mongoLogId(1_001_000_005),
        'Compass Connection Attempt Started',
        'Connection attempt started',
        {
          clusterName: connectionInfo.atlasMetadata?.clusterName,
          connectionId: connectionInfo.id,
        }
      );

      const isAttemptActive = () =>
        ConnectionAttemptForConnection.get(connectionInfo.id) ===
          connectionAttempt && !connectionAttempt.isClosed();

      const dataService = isAttemptActive()
        ? await connectionAttempt.connect(
            adjustedConnectionInfoForConnection.connectionOptions
          )
        : undefined;

      // This is how connection attempt indicates that the connection was
      // aborted
      if (!dataService || connectionAttempt.isClosed()) {
        // This is used for Data Explorer connection latency tracing
        log.info(
          mongoLogId(1_001_000_007),
          'Compass Connection Attempt Cancelled',
          'Connection attempt cancelled',
          {
            clusterName: connectionInfo.atlasMetadata?.clusterName,
            connectionId: connectionInfo.id,
          }
        );
        dispatch({
          type: ActionTypes.ConnectionAttemptCancelled,
          connectionId: connectionInfo.id,
        });
        return;
      }

      // We're trying to optimise the initial Compass loading times here: to
      // make sure that the driver connection pool doesn't immediately get
      // overwhelmed with requests, we fetch instance info only once and then
      // pass it down to telemetry and instance model. This is a relatively
      // expensive dataService operation so we're trying to keep the usage
      // very limited
      const instanceInfo = await dataService.instance();

      let showedNonRetryableErrorToast = false;
      // Listen for non-retry-able errors on failed server heartbeats.
      // These can happen on compass web when:
      // - A user's session has ended.
      // - The user's roles have changed.
      // - The cluster / group they are trying to connect to has since been deleted.
      // When we encounter one we disconnect. This is to avoid polluting logs/metrics
      // and to avoid constantly retrying to connect when we know it'll fail.
      dataService.on(
        'serverHeartbeatFailed',
        (evt: ServerHeartbeatFailedEvent) => {
          if (!isNonRetryableHeartbeatFailure(evt)) {
            return;
          }

          if (!dataService.isConnected() || showedNonRetryableErrorToast) {
            return;
          }

          openConnectionClosedWithNonRetryableErrorToast(
            connectionInfo,
            evt.failure
          );
          showedNonRetryableErrorToast = true;
          void dataService.disconnect();
        }
      );

      dataService.on('oidcAuthFailed', (error) => {
        openToast('oidc-auth-failed', {
          title: `Failed to authenticate for ${getConnectionTitle(
            connectionInfo
          )}`,
          description: error,
          variant: 'important',
        });
      });

      dataService.on('connectionInfoSecretsChanged', () => {
        void dataService.getUpdatedSecrets().then(
          (secrets) => {
            SecretsForConnection.set(connectionInfo.id, secrets);
            if (!preferences.getPreferences().persistOIDCTokens) {
              return;
            }
            const info = getCurrentConnectionInfo(
              getState(),
              connectionInfo.id
            );
            if (!info) {
              return;
            }
            void dispatch(
              saveConnectionInfo(
                merge(cloneDeep(info), { connectionOptions: secrets })
              )
            );
          },
          () => {
            // Do nothing if getting secrets failed
          }
        );
      });

      dataService.addReauthenticationHandler(() => {
        return showOIDCReauthModal(connectionInfo);
      });

      DataServiceForConnection.set(connectionInfo.id, dataService);

      try {
        await dispatch(
          saveConnectionInfo(
            merge(
              cloneDeep(
                // See `ConnectionAttemptStartAction` handler in the reducer:
                // in case of existing connection from storage, we keep the
                // stored version in the state, in case of new connection,
                // this is the whole info as was passed to the connect method
                getCurrentConnectionInfo(getState(), connectionInfo.id)
              ),
              {
                // Update lastUsed and secrets if connection was successful
                lastUsed: new Date(),
                ...(preferences.getPreferences().persistOIDCTokens
                  ? {
                      connectionOptions: await dataService.getUpdatedSecrets(),
                    }
                  : {}),
              }
            )
          )
        );
      } catch (err) {
        debug('failed to update connection info after successful connect', err);
      }

      track(
        'New Connection',
        async () => {
          const {
            dataLake,
            genuineMongoDB,
            host,
            build,
            isAtlas,
            isLocalAtlas,
          } = instanceInfo;
          const [extraInfo, resolvedHostname] =
            await getExtraConnectionData(connectionInfo);

          const connections = getState().connections;
          // Counting all connections, we need to filter out any connections currently being created
          const totalConnectionsCount = Object.values(connections.byId).filter(
            ({ isBeingCreated }) => !isBeingCreated
          ).length;
          const activeConnectionsCount = getActiveConnectionsCount(connections);
          const inactiveConnectionsCount =
            totalConnectionsCount - activeConnectionsCount;

          return {
            is_atlas: isAtlas,
            atlas_hostname: isAtlas ? resolvedHostname : null,
            is_local_atlas: isLocalAtlas,
            is_dataLake: dataLake.isDataLake,
            is_enterprise: build.isEnterprise,
            is_genuine: genuineMongoDB.isGenuine,
            non_genuine_server_name: genuineMongoDB.serverName,
            server_version: build.version,
            server_arch: host.arch,
            server_os_family: host.os_family,
            topology_type: dataService.getCurrentTopologyType(),
            num_active_connections: activeConnectionsCount,
            num_inactive_connections: inactiveConnectionsCount,
            user_language: globalThis.navigator?.language ?? 'unknown',
            user_languages: [...(globalThis.navigator?.languages ?? [])],
            ...extraInfo,
          };
        },
        connectionInfo
      );

      debug(
        'connection attempt succeeded with connection info',
        connectionInfo
      );

      // This is used for Data Explorer connection latency tracing
      log.info(
        mongoLogId(1_001_000_006),
        'Compass Connection Attempt Succeeded',
        'Connection attempt succeeded',
        {
          clusterName: connectionInfo.atlasMetadata?.clusterName,
          connectionId: connectionInfo.id,
        }
      );

      connectionProgress.openConnectionSucceededToast(connectionInfo);

      // Emit before changing state because some plugins rely on this
      connectionsEventEmitter.emit(
        'connected',
        connectionInfo.id,
        connectionInfo,
        instanceInfo
      );

      dispatch({
        type: ActionTypes.ConnectionAttemptSuccess,
        connectionId: connectionInfo.id,
      });

      if (!instanceInfo.genuineMongoDB.isGenuine) {
        dispatch(showNonGenuineMongoDBWarningModal(connectionInfo.id));
      } else if (
        await shouldShowEndOfLifeWarning(
          instanceInfo.build.version,
          preferences,
          debug
        )
      ) {
        dispatch(
          showEndOfLifeMongoDBWarningModal(
            connectionInfo.id,
            instanceInfo.build.version
          )
        );
      }
    } catch (err) {
      log.info(
        mongoLogId(1_001_000_008),
        'Compass Connection Attempt Failed',
        'Connection attempt failed',
        {
          clusterName: connectionInfo.atlasMetadata?.clusterName,
          connectionId: connectionInfo.id,
          error: (err as Error).message,
        }
      );
      dispatch(connectionAttemptError(connectionInfo, err));
    } finally {
      deviceAuthAbortController.abort();
      ConnectionAttemptForConnection.delete(connectionInfo.id);
      InFlightConnections.delete(connectionInfo.id);
    }
  };
};

const ensureSingleConnection = (
  connectionInfo: ConnectionInfo,
  options: {
    forceSave: boolean;
  }
): ConnectionsThunkAction<Promise<void>, ConnectWithOptionsActions> => {
  return async (dispatch, getState) => {
    let inflightConnection = InFlightConnections.get(connectionInfo.id);
    if (inflightConnection) {
      return inflightConnection;
    }

    if (
      getCurrentConnectionStatus(getState(), connectionInfo.id) === 'connected'
    ) {
      // No need to connect if we're already connected.
      return;
    }

    const {
      promise,
      resolve: resolveInflightConnection,
      reject: rejectInflightConnection,
    } = Promise.withResolvers<void>();
    inflightConnection = promise;
    InFlightConnections.set(connectionInfo.id, inflightConnection);
    dispatch(performConnection(connectionInfo, options)).then(
      resolveInflightConnection,
      rejectInflightConnection
    );
    return inflightConnection;
  };
};

function ensureWellFormedConnectionString(connectionString: string) {
  new ConnectionString(connectionString);
}

function openSaveConnectionErrorToast(connectionId: ConnectionId, err: Error) {
  openToast(`save-connection-error-${connectionId}`, {
    title: 'An error occurred while saving the connection',
    description: err.message,
    variant: 'warning',
  });
}

const saveConnectionInfo = (
  connectionInfo: ConnectionInfo
): ConnectionsThunkAction<
  Promise<ConnectionInfo | null>,
  SaveConnectionInfoAction
> => {
  return async (
    dispatch,
    getState,
    { connectionStorage, track, logger: { debug } }
  ) => {
    // Never save autoconnection info
    if (isAutoconnectInfo(getState(), connectionInfo.id)) {
      return null;
    }

    try {
      // Only allow saving if connection string is valid
      ensureWellFormedConnectionString(
        connectionInfo.connectionOptions.connectionString
      );

      const savedConnectionInfo =
        (await connectionStorage.save?.({ connectionInfo })) ?? connectionInfo;

      if (isNewConnection(getState(), connectionInfo.id)) {
        track(
          'Connection Created',
          { color: savedConnectionInfo.favorite?.color },
          savedConnectionInfo
        );
      }
      dispatch({
        type: ActionTypes.SaveConnectionInfo,
        connectionInfo: savedConnectionInfo,
      });
      return savedConnectionInfo;
    } catch (err) {
      debug(`error saving connection with id ${connectionInfo.id}`, err);
      openSaveConnectionErrorToast(connectionInfo.id, err as Error);
      return null;
    }
  };
};

export const saveEditedConnectionInfo = (
  connectionInfo: ConnectionInfo,
  folderId: string | null = null
): ConnectionsThunkAction<
  Promise<void>,
  SaveEditedConnectionAction | MoveConnectionsToFolderAction
> => {
  return async (dispatch) => {
    await dispatch(saveConnectionInfo(connectionInfo));
    dispatch({
      type: ActionTypes.SaveEditedConnection,
      connectionId: connectionInfo.id,
    });
    if (folderId) {
      await dispatch(assignConnectionToFolder(connectionInfo, folderId));
    }
  };
};

export const createNewConnection = (): ConnectionsThunkAction<
  void,
  CreateNewConnectionAction
> => {
  return (dispatch, getState) => {
    // We don't allow another edit to start while there is one in progress
    if (getState().isEditingConnectionInfoModalOpen) {
      return;
    }
    dispatch({ type: ActionTypes.CreateNewConnection });
  };
};

export const editConnection = (
  connectionId: ConnectionId
): ConnectionsThunkAction<void, EditConnectionAction> => {
  return (dispatch, getState) => {
    // We don't allow another edit to start while there is one in progress
    if (getState().isEditingConnectionInfoModalOpen) {
      return;
    }
    dispatch({ type: ActionTypes.EditConnection, connectionId });
  };
};

export const duplicateConnection = (
  connectionId: ConnectionId,
  { autoDuplicate }: { autoDuplicate: boolean } = { autoDuplicate: false }
): ConnectionsThunkAction<void, DuplicateConnectionAction> => {
  return (dispatch, getState) => {
    // We don't allow another edit to start while there is one in progress
    if (getState().isEditingConnectionInfoModalOpen) {
      return;
    }

    const currentConnectionInfo = getCurrentConnectionInfo(
      getState(),
      connectionId
    );

    if (!currentConnectionInfo) {
      return;
    }

    const duplicateInfo = createConnectionInfoDuplicate(
      currentConnectionInfo,
      Object.values(getState().connections.byId).map((connectionState) => {
        return connectionState.info;
      })
    );

    dispatch({
      type: ActionTypes.DuplicateConnection,
      duplicateInfo,
      isAutoDuplicate: autoDuplicate,
    });

    if (autoDuplicate) {
      void dispatch(saveConnectionInfo(duplicateInfo));
    }
  };
};

export const cancelEditConnection = (
  connectionId: ConnectionId
): CancelEditConnectionAction => {
  return { type: ActionTypes.CancelEditConnection, connectionId };
};

const cleanupConnection = (
  connectionId: ConnectionId
): ConnectionsThunkAction<void, never> => {
  return (
    _dispatch,
    getState,
    { logger: { log, debug, mongoLogId }, track }
  ) => {
    log.info(
      mongoLogId(1_001_000_313),
      'Connection UI',
      'Initiating disconnect attempt'
    );

    const currentStatus = getCurrentConnectionStatus(getState(), connectionId);

    // We specifically want to track Disconnected even when it's not really
    // triggered by user at all, so we put it in the cleanup function that is
    // called every time you disconnect, or remove a connection, or all of them,
    // or close the app. Only track when connection is either connected or
    // connecting, we might be calling this on something that was never
    // connected
    if (currentStatus === 'connected' || currentStatus === 'connecting') {
      track(
        'Connection Disconnected',
        {},
        getCurrentConnectionInfo(getState(), connectionId)
      );
    }

    const { closeConnectionStatusToast } = getNotificationTriggers();

    const connectionInfo = getCurrentConnectionInfo(getState(), connectionId);

    closeConnectionStatusToast(connectionId);

    const connectionAttempt = ConnectionAttemptForConnection.get(connectionId);
    const dataService = DataServiceForConnection.get(connectionId);

    connectionAttempt?.cancelConnectionAttempt();

    void dataService?.disconnect().then(
      () => {
        debug('connection closed', connectionId);
      },
      (err) => {
        log.error(
          mongoLogId(1_001_000_314),
          'Connection UI',
          'Disconnect attempt failed',
          { error: (err as Error).message }
        );
      }
    );

    ConnectionAttemptForConnection.delete(connectionId);
    DataServiceForConnection.delete(connectionId);

    connectionsEventEmitter.emit('disconnected', connectionId, connectionInfo!);
  };
};

export const disconnect = (
  connectionId: ConnectionId
): ConnectionsThunkAction<void> => {
  return (dispatch, getState, { logger: { debug } }) => {
    debug('closing connection with connectionId', connectionId);
    if (getState().connections.byId[connectionId]?.isAutoconnectInfo) {
      setSessionConnectionStatus(connectionId, 'disconnected');
    }
    dispatch(cleanupConnection(connectionId));
    dispatch({ type: ActionTypes.Disconnect, connectionId });
  };
};

export const removeConnection = (
  connectionId: ConnectionId
): ConnectionsThunkAction<void, RemoveConnectionAction> => {
  return (
    dispatch,
    getState,
    { connectionStorage, track, logger: { debug } }
  ) => {
    const connectionInfo = getCurrentConnectionInfo(getState(), connectionId);

    if (!connectionInfo) {
      return;
    }

    dispatch(cleanupConnection(connectionInfo.id));

    void connectionStorage.delete?.({ id: connectionId }).catch((err) => {
      debug('failed to delete connection', err);
    });

    dispatch({
      type: ActionTypes.RemoveConnection,
      connectionId,
    });

    track('Connection Removed', {}, connectionInfo);
  };
};

export const toggleConnectionFavoritedStatus = (
  connectionId: ConnectionId
): ConnectionsThunkAction<void, ToggleFavoriteConnectionAction> => {
  return (dispatch, getState) => {
    if (isAutoconnectInfo(getState(), connectionId)) {
      return;
    }

    if (!hasConnectionForId(getState(), connectionId)) {
      return;
    }

    dispatch({ type: ActionTypes.ToggleFavoriteConnection, connectionId });

    // After ToggleFavoriteConnection was dispatched, connectionInfo in state
    // was already updated to toggle the value, we can use it now to save the
    // connection in storage
    const newConnectionInfo = getCurrentConnectionInfo(
      getState(),
      connectionId
    );

    // Making TS happy, should never end up here
    if (!newConnectionInfo) {
      throw new Error('No connection info to save');
    }

    void dispatch(saveConnectionInfo(newConnectionInfo));
  };
};

function withFavoriteColor(
  info: ConnectionInfo,
  color: string | undefined
): ConnectionInfo {
  return { ...info, favorite: { name: '', ...info.favorite, color } };
}

function isRecentConnection(connection: ConnectionState) {
  return (
    !connection.info.savedConnectionType ||
    connection.info.savedConnectionType === 'recent'
  );
}

export const removeAllRecentConnections = (): ConnectionsThunkAction<
  void,
  RemoveAllRecentConnectionsActions
> => {
  return (dispatch, getState, { connectionStorage, track }) => {
    const toRemove = Object.values(getState().connections.byId).filter(
      (connection) => {
        return isRecentConnection(connection);
      }
    );

    void Promise.allSettled(
      toRemove.map((connection) => {
        dispatch(cleanupConnection(connection.info.id));
        track('Connection Removed', {}, connection.info);
        return (
          connectionStorage.delete?.({ id: connection.info.id }) ??
          Promise.resolve()
        );
      })
    );

    dispatch({ type: ActionTypes.RemoveAllRecentConnections });
  };
};

export const showNonGenuineMongoDBWarningModal = (
  connectionId: string
): ConnectionsThunkAction<void> => {
  return (_dispatch, getState, { track }) => {
    const connectionInfo = getCurrentConnectionInfo(getState(), connectionId);
    track('Screen', { name: 'non_genuine_mongodb_modal' }, connectionInfo);
    void _showNonGenuineMongoDBWarningModal(connectionInfo);
  };
};

async function shouldShowEndOfLifeWarning(
  serverVersion: string,
  preferences: PreferencesAccess,
  debug: Logger['debug']
) {
  try {
    const latestEndOfLifeServerVersion = await getLatestEndOfLifeServerVersion(
      preferences.getPreferences().networkTraffic
    );
    return (
      preferences.getPreferences().showEndOfLifeConnectionModal &&
      isEndOfLifeVersion(serverVersion, latestEndOfLifeServerVersion)
    );
  } catch (err) {
    debug(
      'failed to get instance details to determine if the server version is end-of-life',
      err
    );
    return false;
  }
}

export const showEndOfLifeMongoDBWarningModal = (
  connectionId: string,
  version: string
): ConnectionsThunkAction<void> => {
  return (_dispatch, getState, { track, preferences }) => {
    const abortController = new AbortController();
    const removeListener = preferences.onPreferenceValueChanged(
      'showEndOfLifeConnectionModal',
      (shouldShow) => {
        if (!shouldShow) {
          abortController.abort();
          removeListener();
        }
      }
    );
    const connectionInfo = getCurrentConnectionInfo(getState(), connectionId);
    track('Screen', { name: 'end_of_life_mongodb_modal' }, connectionInfo);
    void _showEndOfLifeMongoDBWarningModal(
      connectionInfo,
      version,
      abortController.signal
    );
  };
};

// Connections are already saved when this runs, so a failure here has to say
// which part failed rather than reading as a failed import.
async function importFolders(
  folderStorage: FolderStorage,
  { content, options }: { content: string; options?: ImportConnectionOptions }
): Promise<void> {
  try {
    const imported = deserializeFolders(content);
    const connectionIds =
      options?.filterConnectionIds ?? Object.keys(imported.folderAssignments);
    await folderStorage.save({
      folderOrganization: mergeImportedFolders(
        await folderStorage.load(),
        imported,
        connectionIds
      ),
    });
  } catch (err) {
    throw new Error(
      `Connections were imported, but their folders could not be saved: ${
        (err as Error).message
      }`
    );
  }
}

export const importConnections = (options: {
  content: string;
  options?: ImportConnectionOptions;
  signal?: AbortSignal;
}): ConnectionsThunkAction<
  Promise<void>,
  ConnectionsImportStartAction | ConnectionsImportFinishAction
> => {
  return async (
    dispatch,
    _getState,
    { connectionStorage, folderStorage, preferences }
  ) => {
    dispatch({ type: ActionTypes.ConnectionsImportStart });
    let connections: ConnectionInfo[] = [];
    let error;
    if (connectionStorage.importConnections) {
      try {
        await connectionStorage.importConnections(options);
        if (preferences.getPreferences().enableConnectionFolders) {
          await importFolders(folderStorage, options);
        }
      } catch (err) {
        error = err;
      }
      // Reload even on failure: connections may have been saved before the
      // folder step threw, and the sidebar should show them.
      try {
        connections = await connectionStorage.loadAll();
        await dispatch(loadFolders());
      } catch (err) {
        error ??= err;
      }
    }
    dispatch({
      type: ActionTypes.ConnectionsImportFinish,
      connections: connections,
    });
    // Because most of the import state and logic is still in a separate package
    // we throw here to allow the import flow to continue working as it was
    // before
    if (error) {
      throw error;
    }
  };
};

export const openSettingsModal = (
  tab?: string
): ConnectionsThunkAction<void> => {
  return (_dispatch, _getState, { globalAppRegistry }) => {
    globalAppRegistry.emit('open-compass-settings', tab);
  };
};

// Windows-reserved characters are rejected everywhere so names stay portable.
const RESTRICTED_CHARACTERS = ['/', '\\', '<', '>', ':', '"', '|', '?', '*'];
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_REGEX = /[\u0000-\u001F\u007F]/;

// A shared id so folder toasts replace each other instead of stacking.
const FOLDER_TOAST_ID = 'folder-action';

// The whole set, not just the character used, so one rejection is enough.
const INVALID_CHARACTERS_MESSAGE = `Folder name can't contain ${RESTRICTED_CHARACTERS.join(
  ' '
)}.`;

/** `existingNames` must exclude the folder being renamed. */
export function validateFolderName(
  name: string,
  existingNames: string[]
): string | undefined {
  const trimmedName = name.trim();

  if (!trimmedName) {
    return "Folder name can't be empty";
  }

  if (
    existingNames.some((existingName) =>
      isFolderNameEqual(existingName, trimmedName)
    )
  ) {
    return 'A folder with this name already exists';
  }

  if (
    RESTRICTED_CHARACTERS.some((character) =>
      trimmedName.includes(character)
    ) ||
    CONTROL_CHARACTERS_REGEX.test(trimmedName)
  ) {
    return INVALID_CHARACTERS_MESSAGE;
  }

  return undefined;
}

function getFolderNames(
  state: State,
  options: { excludeFolderId?: string } = {}
): string[] {
  return state.folders.ids
    .filter((id) => id !== options.excludeFolderId)
    .map((id) => state.folders.byId[id].name);
}

export const loadFolders = (): ConnectionsThunkAction<
  Promise<void>,
  FoldersLoadSuccessAction
> => {
  return async (dispatch, _getState, { folderStorage, logger: { debug } }) => {
    try {
      const { folders, assignments } = await folderStorage.load();
      dispatch({
        type: ActionTypes.FoldersLoadSuccess,
        folders,
        folderAssignments: assignments,
      });
    } catch (err) {
      // Folders are secondary to connections, so a failed load leaves the app
      // usable with an empty folder list rather than blocking startup.
      debug('failed to load folders', err);
    }
  };
};

/**
 * Resolves with the new folder, or `undefined` if the name is invalid or the
 * save failed; both are reported to the user here.
 */
export const createFolder = (
  name: string,
  source:
    | 'connection_context_menu'
    | 'connection_actions'
    | 'connection_form'
    | 'sidebar_icon'
): ConnectionsThunkAction<Promise<Folder | undefined>, CreateFolderAction> => {
  return async (
    dispatch,
    getState,
    { folderStorage, track, logger: { debug } }
  ) => {
    const state = getState();
    const folder: Folder = {
      id: new UUID().toString(),
      name: name.trim(),
    };

    try {
      const error = validateFolderName(name, getFolderNames(state));
      if (error) {
        throw new Error(error);
      }
      await folderStorage.save({
        folderOrganization: {
          folders: [
            ...state.folders.ids.map((id) => state.folders.byId[id]),
            folder,
          ],
          assignments: state.folderAssignments,
        },
      });
    } catch (err) {
      debug('failed to create folder', err);
      openToast(FOLDER_TOAST_ID, {
        title: 'Failed to create folder',
        description: (err as Error).message,
        variant: 'warning',
      });
      return;
    }

    dispatch({ type: ActionTypes.CreateFolder, folder });
    openToast(FOLDER_TOAST_ID, {
      title: `New folder ${folder.name} created in sidebar.`,
      description: 'To organize connections, use the three-dot menu (•••).',
      variant: 'success',
    });
    track('Folder Created', {
      source,
      num_folders_after: state.folders.ids.length + 1,
    });
    return folder;
  };
};

/** As with `createFolder`, failures are reported here rather than thrown. */
export const renameFolder = (
  folderId: string,
  name: string
): ConnectionsThunkAction<Promise<void>, RenameFolderAction> => {
  return async (
    dispatch,
    getState,
    { folderStorage, track, logger: { log, mongoLogId } }
  ) => {
    const state = getState();
    const existingFolder = state.folders.byId[folderId];
    if (!existingFolder) {
      return;
    }

    const trimmedName = name.trim();

    try {
      const error = validateFolderName(
        name,
        getFolderNames(state, { excludeFolderId: folderId })
      );
      if (error) {
        throw new Error(error);
      }

      const folders = state.folders.ids.map((id) =>
        id === folderId
          ? { ...state.folders.byId[id], name: trimmedName }
          : state.folders.byId[id]
      );

      await folderStorage.save({
        folderOrganization: { folders, assignments: state.folderAssignments },
      });
    } catch (err) {
      log.error(
        mongoLogId(1_001_000_458),
        'Connection UI',
        'Failed to rename folder',
        { error: (err as Error).message }
      );
      openToast(FOLDER_TOAST_ID, {
        title: 'Failed to rename folder',
        description: (err as Error).message,
        variant: 'warning',
      });
      return;
    }

    dispatch({
      type: ActionTypes.RenameFolder,
      folderId,
      name: trimmedName,
    });
    openToast(FOLDER_TOAST_ID, {
      title: `Folder renamed ${existingFolder.name} to ${trimmedName}`,
      variant: 'success',
    });
    track('Folder Renamed', {});
  };
};

export const setFolderColor = (
  folderId: string,
  color: string | undefined,
  applyToConnections: boolean
): ConnectionsThunkAction<Promise<void>, SetFolderColorAction> => {
  return async (
    dispatch,
    getState,
    {
      folderStorage,
      connectionStorage,
      track,
      logger: { log, mongoLogId, debug },
    }
  ) => {
    const state = getState();
    if (!state.folders.byId[folderId]) {
      return;
    }

    const folders = state.folders.ids.map((id) =>
      id === folderId
        ? { ...state.folders.byId[id], color }
        : state.folders.byId[id]
    );
    try {
      await folderStorage.save({
        folderOrganization: { folders, assignments: state.folderAssignments },
      });
    } catch (err) {
      log.error(
        mongoLogId(1_001_000_465),
        'Connection UI',
        'Failed to set folder color',
        { error: (err as Error).message }
      );
      openToast(FOLDER_TOAST_ID, {
        title: 'Failed to assign folder color',
        description: (err as Error).message,
        variant: 'warning',
      });
      return;
    }

    const connectionIds: ConnectionId[] = [];
    if (applyToConnections) {
      const { connections, folderAssignments } = getState();
      await Promise.all(
        connections.ids
          .filter(
            (id) =>
              folderAssignments[id] === folderId &&
              connections.byId[id].info.favorite?.color !== color
          )
          .map(async (id) => {
            const connectionInfo = withFavoriteColor(
              connections.byId[id].info,
              color
            );
            try {
              await connectionStorage.save?.({ connectionInfo });
              connectionIds.push(id);
            } catch (err) {
              debug(`error saving connection with id ${id}`, err);
              openSaveConnectionErrorToast(id, err as Error);
            }
          })
      );
    }

    dispatch({
      type: ActionTypes.SetFolderColor,
      folderId,
      color,
      connectionIds,
    });
    track('Folder Color Assigned', {
      applied_to_connections: applyToConnections,
    });
  };
};

/** As with `createFolder`, a failed save is reported here rather than thrown. */
export const deleteFolder = (
  folderId: string
): ConnectionsThunkAction<Promise<void>, DeleteFolderAction> => {
  return async (
    dispatch,
    getState,
    { folderStorage, track, logger: { log, mongoLogId } }
  ) => {
    const state = getState();
    const folder = state.folders.byId[folderId];
    if (!folder) {
      return;
    }

    const folders = state.folders.ids
      .filter((id) => id !== folderId)
      .map((id) => state.folders.byId[id]);
    const assignments = Object.fromEntries(
      Object.entries(state.folderAssignments).filter(
        ([, assignedFolderId]) => assignedFolderId !== folderId
      )
    );

    try {
      await folderStorage.save({
        folderOrganization: { folders, assignments },
      });
    } catch (err) {
      log.error(
        mongoLogId(1_001_000_459),
        'Connection UI',
        'Failed to delete folder',
        { error: (err as Error).message }
      );
      openToast(FOLDER_TOAST_ID, {
        title: 'Failed to delete folder',
        description: (err as Error).message,
        variant: 'warning',
      });
      return;
    }

    dispatch({ type: ActionTypes.DeleteFolder, folderId });
    openToast(FOLDER_TOAST_ID, {
      title: `${folder.name} folder deleted`,
      variant: 'success',
    });
    track('Folder Deleted', {
      num_folders_after: folders.length,
      connections_moved:
        Object.keys(state.folderAssignments).length -
        Object.keys(assignments).length,
    });
  };
};

/**
 * The whole organization is one document, so a save either applies every valid
 * move or, if it fails, none of them. `failedIds` reports the connections that
 * weren't moved (unknown ids, or all of them on a failed save) so the caller
 * can keep them selected for a retry. Ids already at the destination appear
 * in neither list.
 */
export const moveConnectionsToFolder = (
  connectionIds: ConnectionId[],
  folderId: string | null,
  source:
    | 'connection_context_menu'
    | 'connection_actions'
    | 'drag_and_drop'
    | 'connection_form'
    | 'create_folder_form'
    | 'manage_connections_form'
): ConnectionsThunkAction<
  Promise<{ movedIds: ConnectionId[]; failedIds: ConnectionId[] }>,
  MoveConnectionsToFolderAction
> => {
  return async (
    dispatch,
    getState,
    { folderStorage, track, logger: { debug } }
  ) => {
    const state = getState();

    if (folderId !== null && !state.folders.byId[folderId]) {
      return { movedIds: [], failedIds: connectionIds };
    }

    const validIds = [...new Set(connectionIds)].filter(
      (connectionId) =>
        hasConnectionForId(state, connectionId) &&
        (state.folderAssignments[connectionId] ?? null) !== folderId
    );
    const invalidIds = connectionIds.filter(
      (connectionId) => !hasConnectionForId(state, connectionId)
    );

    if (validIds.length === 0) {
      return { movedIds: [], failedIds: invalidIds };
    }

    const assignments = { ...state.folderAssignments };
    for (const connectionId of validIds) {
      if (folderId === null) {
        delete assignments[connectionId];
      } else {
        assignments[connectionId] = folderId;
      }
    }

    try {
      await folderStorage.save({
        folderOrganization: {
          folders: state.folders.ids.map((id) => state.folders.byId[id]),
          assignments,
        },
      });
    } catch (err) {
      // Unlike the single-folder actions, this one reports failures through its
      // return value instead of throwing, so a caller can retry just the moves
      // that didn't apply.
      debug('failed to save folder organization', err);
      openToast('failed-to-save-folder-organization', {
        title: 'Failed to move connection(s) to folder',
        description: (err as Error).message,
        variant: 'warning',
      });
      return { movedIds: [], failedIds: connectionIds };
    }

    dispatch({
      type: ActionTypes.MoveConnectionsToFolder,
      connectionIds: validIds,
      folderId,
    });

    const fromFolder = validIds.filter((id) => state.folderAssignments[id]);
    const perFolder: Record<string, number> = Object.create(null);
    for (const id of state.connections.ids) {
      const fid = assignments[id];
      if (fid && state.folders.byId[fid]) {
        perFolder[fid] = (perFolder[fid] ?? 0) + 1;
      }
    }
    const inFolders = Object.values(perFolder).reduce((a, b) => a + b, 0);
    const inUncategorized = state.connections.ids.length - inFolders;
    const maxInFolders = Math.max(0, ...Object.values(perFolder));
    track('Connections Folder Change', {
      source,
      from:
        fromFolder.length === 0
          ? 'uncategorized'
          : fromFolder.length === validIds.length
            ? 'folder'
            : 'mixed',
      to: folderId ? 'folder' : 'uncategorized',
      num_moved: validIds.length,
      num_connections_in_folders: inFolders,
      num_connections_uncategorized: inUncategorized,
      max_connections_in_folders: maxInFolders,
    });

    return { movedIds: validIds, failedIds: invalidIds };
  };
};

export const moveConnectionsToNewFolder = (
  connectionIds: ConnectionId[],
  name: string,
  source: Parameters<typeof createFolder>[1] &
    Parameters<typeof moveConnectionsToFolder>[2]
): ConnectionsThunkAction<
  Promise<void>,
  CreateFolderAction | MoveConnectionsToFolderAction
> => {
  return async (dispatch) => {
    const folder = await dispatch(createFolder(name, source));
    if (folder) {
      await dispatch(moveConnectionsToFolder(connectionIds, folder.id, source));
    }
  };
};

export function configureStore(
  preloadConnectionInfos: ConnectionInfo[] | undefined,
  thunkArg: ThunkExtraArg
) {
  return createStore(
    // (state, action) => {
    //   const newState = reducer(state, action);
    //   console.log(action.type);
    //   // console.log(action.type, { action, old: state, new: newState });
    //   return newState;
    // },
    reducer,
    {
      ...INITIAL_STATE,
      connections: getInitialConnectionsStateForConnectionInfos(
        preloadConnectionInfos
      ),
    },
    applyMiddleware(thunk.withExtraArgument(thunkArg))
  );
}
