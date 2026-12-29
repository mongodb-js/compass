import { EventEmitter } from 'node:events';
import ConnectionStringUrl from 'mongodb-connection-string-url';
import { RpcClient, openUtilityPort } from '@mongodb-js/compass-events';
import type { RpcPort } from '@mongodb-js/compass-events';
import type { DevtoolsProxyOptions } from '@mongodb-js/devtools-proxy-support';
import type { ConnectionOptions } from './connection-options';
import type { connect } from './connect';
import type {
  ConnectOptions,
  CSFLEMode,
  DataService,
  MongoClientConnectionOptions,
  TopologySummary,
} from './data-service';
import type { ReauthenticationHandler } from './connect-mongo-client';
import { configuredKMSProviders } from './kms-providers';
import { FORWARDED_EVENTS } from './rpc-protocol';
import type {
  DataServiceRpcEvents,
  DataServiceRpcMethods,
  DataServiceState,
  DeviceFlowInformation,
} from './rpc-protocol';

let nextId = 0;

const DISCONNECTED: DataServiceState = {
  isConnected: false,
  mongoClientConnectionOptions: undefined,
  lastSeenTopology: null,
  isWritable: false,
  csfleMode: 'unavailable',
};

/**
 * The renderer's `DataService`: every method that reaches the server runs in
 * the data-service utility on the other end of `port`; sync getters are
 * answered from the state the utility last reported.
 */
class DataServiceRenderer implements DataService {
  readonly id = nextId++;
  private readonly _client: RpcClient<
    DataServiceRpcMethods,
    DataServiceRpcEvents
  >;
  private readonly _connectionOptions: Readonly<ConnectionOptions>;
  private readonly _proxyOptions: DevtoolsProxyOptions | undefined;
  private _state: DataServiceState = DISCONNECTED;
  private _disconnecting: Promise<void> | undefined;
  private readonly _emitter = new EventEmitter();
  private readonly _reauthenticationHandlers =
    new Set<ReauthenticationHandler>();

  constructor(
    port: RpcPort,
    connectionOptions: Readonly<ConnectionOptions>,
    proxyOptions?: DevtoolsProxyOptions
  ) {
    this._client = RpcClient.create<
      DataServiceRpcMethods,
      DataServiceRpcEvents
    >(port);
    this._client.on('stateChanged', (state) => {
      this._state = state;
    });
    for (const event of FORWARDED_EVENTS) {
      this._client.on(event, (...args: unknown[]) => {
        this._emitter.emit(event, ...args);
      });
    }
    this._client.on('openBrowser', (url) => {
      window.open(url, '_blank');
    });
    this._client.on('reauthenticationRequested', (id) => {
      void this._reauthenticate(id);
    });
    this._connectionOptions = connectionOptions;
    this._proxyOptions = proxyOptions;
  }

  on(...args: Parameters<DataService['on']>): this {
    this._emitter.on(...args);
    return this;
  }

  off(...args: Parameters<DataService['on']>): this {
    this._emitter.off(...args);
    return this;
  }

  removeListener(...args: Parameters<DataService['on']>): this {
    this._emitter.off(...args);
    return this;
  }

  once(...args: Parameters<DataService['on']>): this {
    this._emitter.once(...args);
    return this;
  }

  async connect({
    signal,
    productName,
    productDocsLink,
  }: ConnectOptions = {}): Promise<void> {
    // Set at runtime by the connection form, though the type leaves it out
    const { notifyDeviceFlow, ...oidc } = (this._connectionOptions.oidc ??
      {}) as NonNullable<ConnectionOptions['oidc']> & {
      notifyDeviceFlow?: (information: DeviceFlowInformation) => void;
    };
    if (notifyDeviceFlow) {
      this._client.on('notifyDeviceFlow', notifyDeviceFlow);
    }
    // Nothing holds this instance after a failed connect, and the utility
    // keeps the session until the port closes
    using closeOnFailure = new DisposableStack();
    closeOnFailure.use(this._client);
    this._state = await this._client.call(
      'connect',
      {
        connectionOptions: this._connectionOptions.oidc
          ? { ...this._connectionOptions, oidc }
          : this._connectionOptions,
        notifyDeviceFlow: !!notifyDeviceFlow,
        proxyOptions: this._proxyOptions,
        productName,
        productDocsLink,
      },
      signal
    );
    closeOnFailure.move();
  }

  // Shared, so a repeated disconnect (an error toast and the user can both
  // trigger one) neither calls the disposed client nor emits 'close' twice
  disconnect(): Promise<void> {
    this._disconnecting ??= this._disconnect();
    return this._disconnecting;
  }

  private async _disconnect(): Promise<void> {
    try {
      await this._client.call('disconnect');
    } finally {
      this._state = DISCONNECTED;
      this._client.dispose();
      this._emitter.emit('close');
    }
  }

  isConnected(): boolean {
    return this._state.isConnected;
  }

  getConnectionOptions(): Readonly<ConnectionOptions> {
    return this._connectionOptions;
  }

  getConnectionString(): ConnectionStringUrl {
    return new ConnectionStringUrl(this._connectionOptions.connectionString);
  }

  getMongoClientConnectionOptions(): MongoClientConnectionOptions | undefined {
    return this._state.mongoClientConnectionOptions;
  }

  getLastSeenTopology(): TopologySummary | null {
    return this._state.lastSeenTopology;
  }

  getCurrentTopologyType(): ReturnType<DataService['getCurrentTopologyType']> {
    return this._state.lastSeenTopology?.type ?? 'Unknown';
  }

  isWritable(): boolean {
    return this._state.isWritable;
  }

  isMongos(): boolean {
    return this.getCurrentTopologyType() === 'Sharded';
  }

  getCSFLEMode(): CSFLEMode {
    return this._state.csfleMode;
  }

  setCSFLEEnabled(enabled: boolean): void {
    if (this._state.csfleMode !== 'unavailable') {
      this._state = {
        ...this._state,
        csfleMode: enabled ? 'enabled' : 'disabled',
      };
    }
    // Calls made after this are queued behind it on the port, so they run
    // with the new mode
    void this._client.call('setCSFLEEnabled', enabled).catch(() => {});
  }

  configuredKMSProviders(): string[] {
    return configuredKMSProviders(
      this._connectionOptions.fleOptions?.autoEncryption
    );
  }

  isCancelError(error: unknown): error is Error {
    return (error as Error)?.name === 'AbortError';
  }

  addReauthenticationHandler(handler: ReauthenticationHandler): void {
    this._reauthenticationHandlers.add(handler);
  }

  /** Runs the handlers in order, as DataServiceImpl does in-process */
  private async _reauthenticate(id: number): Promise<void> {
    let error: unknown;
    try {
      for (const handler of this._reauthenticationHandlers) await handler();
    } catch (handlerError) {
      error = handlerError ?? new Error('Reauthentication failed');
    }
    await this._client
      .call('finishReauthentication', id, error)
      .catch(() => {});
  }

  aggregateCursor(
    ...args: Parameters<DataService['aggregateCursor']>
  ): ReturnType<DataService['aggregateCursor']> {
    return this._client.iterate('aggregateCursorBatches', ...args);
  }

  findCursor(
    ...args: Parameters<DataService['findCursor']>
  ): ReturnType<DataService['findCursor']> {
    return this._client.iterate('findCursorBatches', ...args);
  }

  sampleCursor(
    ...args: Parameters<DataService['sampleCursor']>
  ): ReturnType<DataService['sampleCursor']> {
    return this._client.iterate('sampleCursorBatches', ...args);
  }

  async aggregate(
    ...args: Parameters<DataService['aggregate']>
  ): ReturnType<DataService['aggregate']> {
    return await this._client.call('aggregate', ...args);
  }

  async bulkWrite(
    ...args: Parameters<DataService['bulkWrite']>
  ): ReturnType<DataService['bulkWrite']> {
    return await this._client.call('bulkWrite', ...args);
  }

  async collectionInfo(
    ...args: Parameters<DataService['collectionInfo']>
  ): ReturnType<DataService['collectionInfo']> {
    return await this._client.call('collectionInfo', ...args);
  }

  async collectionStats(
    ...args: Parameters<DataService['collectionStats']>
  ): ReturnType<DataService['collectionStats']> {
    return await this._client.call('collectionStats', ...args);
  }

  async count(
    ...args: Parameters<DataService['count']>
  ): ReturnType<DataService['count']> {
    return await this._client.call('count', ...args);
  }

  async createCollection(
    ...args: Parameters<DataService['createCollection']>
  ): ReturnType<DataService['createCollection']> {
    return await this._client.call('createCollection', ...args);
  }

  async createDataKey(
    ...args: Parameters<DataService['createDataKey']>
  ): ReturnType<DataService['createDataKey']> {
    return await this._client.call('createDataKey', ...args);
  }

  async createIndex(
    ...args: Parameters<DataService['createIndex']>
  ): ReturnType<DataService['createIndex']> {
    return await this._client.call('createIndex', ...args);
  }

  async createSearchIndex(
    ...args: Parameters<DataService['createSearchIndex']>
  ): ReturnType<DataService['createSearchIndex']> {
    return await this._client.call('createSearchIndex', ...args);
  }

  async createView(
    ...args: Parameters<DataService['createView']>
  ): ReturnType<DataService['createView']> {
    return await this._client.call('createView', ...args);
  }

  async currentOp(
    ...args: Parameters<DataService['currentOp']>
  ): ReturnType<DataService['currentOp']> {
    return await this._client.call('currentOp', ...args);
  }

  async databaseStats(
    ...args: Parameters<DataService['databaseStats']>
  ): ReturnType<DataService['databaseStats']> {
    return await this._client.call('databaseStats', ...args);
  }

  async deleteMany(
    ...args: Parameters<DataService['deleteMany']>
  ): ReturnType<DataService['deleteMany']> {
    return await this._client.call('deleteMany', ...args);
  }

  async deleteOne(
    ...args: Parameters<DataService['deleteOne']>
  ): ReturnType<DataService['deleteOne']> {
    return await this._client.call('deleteOne', ...args);
  }

  async dropCollection(
    ...args: Parameters<DataService['dropCollection']>
  ): ReturnType<DataService['dropCollection']> {
    return await this._client.call('dropCollection', ...args);
  }

  async dropDatabase(
    ...args: Parameters<DataService['dropDatabase']>
  ): ReturnType<DataService['dropDatabase']> {
    return await this._client.call('dropDatabase', ...args);
  }

  async dropIndex(
    ...args: Parameters<DataService['dropIndex']>
  ): ReturnType<DataService['dropIndex']> {
    return await this._client.call('dropIndex', ...args);
  }

  async dropSearchIndex(
    ...args: Parameters<DataService['dropSearchIndex']>
  ): ReturnType<DataService['dropSearchIndex']> {
    return await this._client.call('dropSearchIndex', ...args);
  }

  async dropStreamProcessor(
    ...args: Parameters<DataService['dropStreamProcessor']>
  ): ReturnType<DataService['dropStreamProcessor']> {
    return await this._client.call('dropStreamProcessor', ...args);
  }

  async estimatedCount(
    ...args: Parameters<DataService['estimatedCount']>
  ): ReturnType<DataService['estimatedCount']> {
    return await this._client.call('estimatedCount', ...args);
  }

  async explainAggregate(
    ...args: Parameters<DataService['explainAggregate']>
  ): ReturnType<DataService['explainAggregate']> {
    return await this._client.call('explainAggregate', ...args);
  }

  async explainFind(
    ...args: Parameters<DataService['explainFind']>
  ): ReturnType<DataService['explainFind']> {
    return await this._client.call('explainFind', ...args);
  }

  async fetchShardKey(
    ...args: Parameters<DataService['fetchShardKey']>
  ): ReturnType<DataService['fetchShardKey']> {
    return await this._client.call('fetchShardKey', ...args);
  }

  async find(
    ...args: Parameters<DataService['find']>
  ): ReturnType<DataService['find']> {
    return await this._client.call('find', ...args);
  }

  async findOneAndReplace(
    ...args: Parameters<DataService['findOneAndReplace']>
  ): ReturnType<DataService['findOneAndReplace']> {
    return await this._client.call('findOneAndReplace', ...args);
  }

  async findOneAndUpdate(
    ...args: Parameters<DataService['findOneAndUpdate']>
  ): ReturnType<DataService['findOneAndUpdate']> {
    return await this._client.call('findOneAndUpdate', ...args);
  }

  async getSearchIndexes(
    ...args: Parameters<DataService['getSearchIndexes']>
  ): ReturnType<DataService['getSearchIndexes']> {
    return await this._client.call('getSearchIndexes', ...args);
  }

  async getUpdatedSecrets(
    ...args: Parameters<DataService['getUpdatedSecrets']>
  ): ReturnType<DataService['getUpdatedSecrets']> {
    return await this._client.call('getUpdatedSecrets', ...args);
  }

  async indexes(
    ...args: Parameters<DataService['indexes']>
  ): ReturnType<DataService['indexes']> {
    return await this._client.call('indexes', ...args);
  }

  async insertMany(
    ...args: Parameters<DataService['insertMany']>
  ): ReturnType<DataService['insertMany']> {
    return await this._client.call('insertMany', ...args);
  }

  async insertOne(
    ...args: Parameters<DataService['insertOne']>
  ): ReturnType<DataService['insertOne']> {
    return await this._client.call('insertOne', ...args);
  }

  async instance(
    ...args: Parameters<DataService['instance']>
  ): ReturnType<DataService['instance']> {
    return await this._client.call('instance', ...args);
  }

  async isUpdateAllowed(
    ...args: Parameters<DataService['isUpdateAllowed']>
  ): ReturnType<DataService['isUpdateAllowed']> {
    return await this._client.call('isUpdateAllowed', ...args);
  }

  async isListSearchIndexesSupported(
    ...args: Parameters<DataService['isListSearchIndexesSupported']>
  ): ReturnType<DataService['isListSearchIndexesSupported']> {
    return await this._client.call('isListSearchIndexesSupported', ...args);
  }

  async killOp(
    ...args: Parameters<DataService['killOp']>
  ): ReturnType<DataService['killOp']> {
    return await this._client.call('killOp', ...args);
  }

  async knownSchemaForCollection(
    ...args: Parameters<DataService['knownSchemaForCollection']>
  ): ReturnType<DataService['knownSchemaForCollection']> {
    return await this._client.call('knownSchemaForCollection', ...args);
  }

  async listCollections(
    ...args: Parameters<DataService['listCollections']>
  ): ReturnType<DataService['listCollections']> {
    return await this._client.call('listCollections', ...args);
  }

  async listDatabases(
    ...args: Parameters<DataService['listDatabases']>
  ): ReturnType<DataService['listDatabases']> {
    return await this._client.call('listDatabases', ...args);
  }

  async listStreamProcessors(
    ...args: Parameters<DataService['listStreamProcessors']>
  ): ReturnType<DataService['listStreamProcessors']> {
    return await this._client.call('listStreamProcessors', ...args);
  }

  async previewUpdate(
    ...args: Parameters<DataService['previewUpdate']>
  ): ReturnType<DataService['previewUpdate']> {
    return await this._client.call('previewUpdate', ...args);
  }

  async renameCollection(
    ...args: Parameters<DataService['renameCollection']>
  ): ReturnType<DataService['renameCollection']> {
    return await this._client.call('renameCollection', ...args);
  }

  async replaceOne(
    ...args: Parameters<DataService['replaceOne']>
  ): ReturnType<DataService['replaceOne']> {
    return await this._client.call('replaceOne', ...args);
  }

  async sample(
    ...args: Parameters<DataService['sample']>
  ): ReturnType<DataService['sample']> {
    return await this._client.call('sample', ...args);
  }

  async serverStatus(
    ...args: Parameters<DataService['serverStatus']>
  ): ReturnType<DataService['serverStatus']> {
    return await this._client.call('serverStatus', ...args);
  }

  async startStreamProcessor(
    ...args: Parameters<DataService['startStreamProcessor']>
  ): ReturnType<DataService['startStreamProcessor']> {
    return await this._client.call('startStreamProcessor', ...args);
  }

  async stopStreamProcessor(
    ...args: Parameters<DataService['stopStreamProcessor']>
  ): ReturnType<DataService['stopStreamProcessor']> {
    return await this._client.call('stopStreamProcessor', ...args);
  }

  async top(
    ...args: Parameters<DataService['top']>
  ): ReturnType<DataService['top']> {
    return await this._client.call('top', ...args);
  }

  async updateCollection(
    ...args: Parameters<DataService['updateCollection']>
  ): ReturnType<DataService['updateCollection']> {
    return await this._client.call('updateCollection', ...args);
  }

  async updateMany(
    ...args: Parameters<DataService['updateMany']>
  ): ReturnType<DataService['updateMany']> {
    return await this._client.call('updateMany', ...args);
  }

  async updateOne(
    ...args: Parameters<DataService['updateOne']>
  ): ReturnType<DataService['updateOne']> {
    return await this._client.call('updateOne', ...args);
  }

  async updateSearchIndex(
    ...args: Parameters<DataService['updateSearchIndex']>
  ): ReturnType<DataService['updateSearchIndex']> {
    return await this._client.call('updateSearchIndex', ...args);
  }
}

/**
 * `connect`, with the DataService running in the data-service utility. The
 * utility logs on its own, so `logger` is not used.
 */
async function connectInUtility({
  connectionOptions,
  proxyOptions,
  signal,
  productName,
  productDocsLink,
}: Parameters<typeof connect>[0]): Promise<DataService> {
  const dataService = new DataServiceRenderer(
    openUtilityPort('data-service'),
    connectionOptions,
    proxyOptions
  );
  await dataService.connect({ signal, productName, productDocsLink });
  return dataService;
}

export { DataServiceRenderer, connectInUtility };
