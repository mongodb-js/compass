import { EventEmitter } from 'node:events';
import ConnectionStringUrl from 'mongodb-connection-string-url';
import { RpcClient, openUtilityPort } from '@mongodb-js/compass-events';
import type { RpcPort } from '@mongodb-js/compass-events';
import type { DevtoolsProxyOptions } from '@mongodb-js/devtools-proxy-support';
import type { ConnectionOptions } from './connection-options';
import type connect from './connect';
import type {
  ConnectOptions,
  CSFLEMode,
  DataService,
  MongoClientConnectionOptions,
  TopologySummary,
} from './data-service';
import type { ReauthenticationHandler } from './connect-mongo-client';
import { configuredKMSProviders } from './kms-providers';
import { FORWARDED_EVENTS, FORWARDED_METHODS } from './rpc-protocol';
import type {
  DataServiceRpcEvents,
  DataServiceRpcMethods,
  DataServiceState,
  DeviceFlowInformation,
} from './rpc-protocol';

/** Forwarded methods the stand-in implements itself */
const OWN_METHODS = [
  'aggregateCursorBatches',
  'findCursorBatches',
  'sampleCursorBatches',
  'disconnect',
  'setCSFLEEnabled',
] as const;

type Forwarded = Exclude<
  (typeof FORWARDED_METHODS)[number],
  (typeof OWN_METHODS)[number]
>;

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
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
class DataServiceRenderer implements DataService {
  readonly id = nextId++;
  private readonly _client: RpcClient<
    DataServiceRpcMethods,
    DataServiceRpcEvents
  >;
  private readonly _connectionOptions: Readonly<ConnectionOptions>;
  private readonly _proxyOptions: DevtoolsProxyOptions | undefined;
  private _state: DataServiceState = DISCONNECTED;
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
  }

  async disconnect(): Promise<void> {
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
}

// Every other method is the same call to the utility, so they are defined
// from the list instead of one by one
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging, @typescript-eslint/no-empty-object-type
interface DataServiceRenderer extends Pick<DataService, Forwarded> {}

const forwardedNames = FORWARDED_METHODS.filter(
  (name): name is Forwarded =>
    !(OWN_METHODS as readonly string[]).includes(name)
);
for (const name of forwardedNames) {
  Object.defineProperty(DataServiceRenderer.prototype, name, {
    value(this: DataServiceRenderer, ...args: unknown[]) {
      return (this['_client'].call as (...args: unknown[]) => Promise<unknown>)(
        name,
        ...args
      );
    },
    writable: true,
    configurable: true,
  });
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
