import type { DevtoolsProxyOptions } from '@mongodb-js/devtools-proxy-support';
import type { Document } from 'mongodb';
import type { ConnectionOptions } from './connection-options';
import type {
  CSFLEMode,
  DataService,
  DataServiceEventMap,
  MongoClientConnectionOptions,
  TopologySummary,
} from './data-service';

/**
 * The cursor methods one network round trip at a time, which the utility
 * serves so that each batch crosses the boundary as one message
 */
export interface DataServiceCursorBatches {
  aggregateCursorBatches(
    ...args: Parameters<DataService['aggregateCursor']>
  ): AsyncGenerator<Document[]>;
  findCursorBatches(
    ...args: Parameters<DataService['findCursor']>
  ): AsyncGenerator<Document[]>;
  sampleCursorBatches(
    ...args: Parameters<DataService['sampleCursor']>
  ): AsyncGenerator<Document[]>;
}

/**
 * The `DataService` methods the utility runs for the renderer. Everything not
 * listed here is either answered by the renderer's stand-in (sync getters,
 * listeners) or not reachable from the renderer at all.
 */
export const FORWARDED_METHODS = [
  'aggregate',
  'aggregateCursorBatches',
  'bulkWrite',
  'collectionInfo',
  'collectionStats',
  'count',
  'createCollection',
  'createDataKey',
  'createIndex',
  'createSearchIndex',
  'createView',
  'currentOp',
  'databaseStats',
  'deleteMany',
  'deleteOne',
  'disconnect',
  'dropCollection',
  'dropDatabase',
  'dropIndex',
  'dropSearchIndex',
  'dropStreamProcessor',
  'estimatedCount',
  'explainAggregate',
  'explainFind',
  'fetchShardKey',
  'find',
  'findCursorBatches',
  'findOneAndReplace',
  'findOneAndUpdate',
  'getSearchIndexes',
  'getUpdatedSecrets',
  'indexes',
  'insertMany',
  'insertOne',
  'instance',
  'isUpdateAllowed',
  'isListSearchIndexesSupported',
  'killOp',
  'knownSchemaForCollection',
  'listCollections',
  'listDatabases',
  'listStreamProcessors',
  'previewUpdate',
  'renameCollection',
  'replaceOne',
  'sample',
  'sampleCursorBatches',
  'serverStatus',
  'setCSFLEEnabled',
  'startStreamProcessor',
  'stopStreamProcessor',
  'top',
  'updateCollection',
  'updateMany',
  'updateOne',
  'updateSearchIndex',
] as const satisfies readonly (keyof (DataService &
  DataServiceCursorBatches))[];

export type DeviceFlowInformation = {
  verificationUrl: string;
  userCode: string;
};

export type DataServiceConnectParams = {
  /** Without `oidc.notifyDeviceFlow`, a function the renderer keeps */
  connectionOptions: ConnectionOptions;
  /** Whether to emit `notifyDeviceFlow` for the renderer's callback */
  notifyDeviceFlow?: boolean;
  proxyOptions?: DevtoolsProxyOptions;
  productName?: string;
  productDocsLink?: string;
};

export type DataServiceRpcMethods = Pick<
  DataService & DataServiceCursorBatches,
  (typeof FORWARDED_METHODS)[number]
> & {
  /** Creates this port's `DataService`, connects it and returns its state */
  connect(
    params: DataServiceConnectParams,
    signal?: AbortSignal
  ): Promise<DataServiceState>;
  /**
   * Settles the `reauthenticationRequested` with this id: the renderer's
   * handlers ran, and threw `error` if it is set
   */
  finishReauthentication(id: number, error?: unknown): void;
};

/**
 * The `DataService` events the utility forwards. `close` is left out: the
 * stand-in emits it itself once `disconnect` settles.
 */
export const FORWARDED_EVENTS = [
  'topologyDescriptionChanged',
  'serverHeartbeatFailed',
  'connectionInfoSecretsChanged',
  'oidcAuthFailed',
] as const satisfies readonly (keyof DataServiceEventMap)[];

/** What the utility tells or asks the renderer while serving */
export type DataServiceRpcEvents = Pick<
  DataServiceEventMap,
  (typeof FORWARDED_EVENTS)[number]
> & {
  /** Sent ahead of every forwarded event, so listeners see fresh getters */
  stateChanged(state: DataServiceState): void;
  notifyDeviceFlow(information: DeviceFlowInformation): void;
  openBrowser(url: string): void;
  /** Answered with `finishReauthentication` */
  reauthenticationRequested(id: number): void;
};

/** What the renderer's stand-in answers its sync getters from */
export type DataServiceState = {
  isConnected: boolean;
  mongoClientConnectionOptions: MongoClientConnectionOptions | undefined;
  lastSeenTopology: TopologySummary | null;
  isWritable: boolean;
  csfleMode: CSFLEMode;
};
