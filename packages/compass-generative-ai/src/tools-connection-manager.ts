import {
  ConnectionManager,
  ConnectionStateConnected,
  type ConnectionSettings,
  type ConnectionStateDisconnected,
} from '@mongodb-js/mcp-tools-mongodb';
import type { LoggerBase } from '@mongodb-js/mcp-core';
import {
  NodeDriverServiceProvider,
  type DevtoolsConnectOptions,
} from '@mongosh/service-provider-node-driver';
import type { ServiceProvider } from '@mongosh/service-provider-core';
import { isAtlas, isAtlasStream } from '@mongodb-js/mongodb-build-info';
import type { Logger } from '@mongodb-js/compass-logging';
import ConnectionString from 'mongodb-connection-string-url';

export interface ToolsConnectParams {
  connectionId: string;
  connectionString: string;
  connectOptions: DevtoolsConnectOptions;
}

export const DATABASE_TOOLS_TELEMETRY_APP_NAME = 'Database Tools';
const DEFAULT_TELEMETRY_APP_NAME = 'MongoDB Compass';

/**
 * The handle MCP tools use to address Compass's single connection; Compass
 * drives that connection itself (see {@link ToolsConnectionManager}).
 */
export const COMPASS_CONNECTION_ID = 'compass';

type ToolsConnectionManagerConfig = {
  logger: LoggerBase;
  getTelemetryAnonymousId: () => string;
  getMaxTimeMS: () => number | undefined;
  mongoLogId: Logger['mongoLogId'];
};

export class ToolsConnectionManager extends ConnectionManager {
  private logger: LoggerBase;
  private getTelemetryAnonymousId: () => string;
  private getMaxTimeMS: () => number | undefined;
  private mongoLogId: ToolsConnectionManagerConfig['mongoLogId'];
  private activeConnection: {
    id: string;
    provider: ServiceProvider;
  } | null = null;
  // Identity of the connection activeConnection was dialed with, so
  // subsequent tool calls can reuse it until the target changes.
  private activeConnectionKey: string | null = null;
  // Serializes dial/re-dial so concurrent tool calls share one connect.
  private connectChain: Promise<unknown> = Promise.resolve();

  constructor({
    logger,
    getTelemetryAnonymousId,
    getMaxTimeMS,
    mongoLogId,
  }: ToolsConnectionManagerConfig) {
    super();
    this.logger = logger;
    this.getTelemetryAnonymousId = getTelemetryAnonymousId;
    this.getMaxTimeMS = getMaxTimeMS;
    this.mongoLogId = mongoLogId;
  }

  override connect(_settings?: ConnectionSettings): Promise<never> {
    // It shouldn't be possible for a user to get here because the connect tool
    // is not included. We also only include the database tools when there is a
    // relevant connection.
    return Promise.reject(
      new Error(
        // eslint-disable-next-line no-multi-str
        "Database Tools in MongoDB Compass makes use of the connection that MongoDB Compass is connected to. \
To connect, choose a connection from Compass's connection sidebar - https://www.mongodb.com/docs/compass/connect/"
      )
    );
  }

  override async disconnect(): Promise<ConnectionStateDisconnected> {
    try {
      await this.activeConnection?.provider?.close();
    } catch (error) {
      this.logger.error({
        id: this.mongoLogId(1_001_000_411),
        context: 'compass-tools-connection-manager',
        message: `Error disconnecting from Compass connection - ${
          error instanceof Error ? error.message : String(error)
        }`,
        attributes: {
          error: (error as any).stack,
        },
      });
    }

    this.activeConnection = null;
    this.activeConnectionKey = null;
    return this.changeState('connection-close', {
      tag: 'disconnected',
    });
  }

  override async close(): Promise<void> {
    await this.connectChain.catch(() => {});
    await this.disconnect();
    this._events.emit('close', this.currentConnectionState);
  }

  /**
   * Reuses the connection dialed for the given params across tool calls, and
   * only dials (or re-dials after the Compass connection changed) when
   * needed. Dialing is a full driver handshake per call otherwise, which
   * dominated the latency of every database tool call. Driver-level
   * timeoutMS from the maxTimeMS preference is applied at dial time, so
   * preference changes apply to the next dial, not to the cached connection.
   */
  ensureConnected(connectParams: ToolsConnectParams): Promise<void> {
    const run = this.connectChain.then(() =>
      this.ensureConnectedUnserialized(connectParams)
    );
    // Keep the chain alive when a dial fails: later calls still run.
    this.connectChain = run.catch(() => {});
    return run;
  }

  private async ensureConnectedUnserialized(
    connectParams: ToolsConnectParams
  ): Promise<void> {
    const key = `${connectParams.connectionId}\n${connectParams.connectionString}`;
    if (this.activeConnection && this.activeConnectionKey === key) {
      return;
    }
    if (this.activeConnection) {
      await this.disconnect();
    }
    await this.connectToCompassConnection(connectParams);
    // connectToCompassConnection leaves activeConnection unset on failure so
    // that the next call retries; only a successful dial pins the key.
    this.activeConnectionKey = this.activeConnection ? key : null;
  }

  /**
   * Drops the held connection when Compass no longer has the connection it
   * was dialed for (disconnected or removed in the sidebar), so no idle
   * provider outlives its Compass connection. No-op otherwise.
   */
  releaseConnection(connectionId: string): Promise<void> {
    const run = this.connectChain.then(async () => {
      if (this.activeConnection?.id === connectionId) {
        await this.disconnect();
      }
    });
    this.connectChain = run.catch(() => {});
    return run;
  }

  async connectToCompassConnection(
    connectParams: ToolsConnectParams
  ): Promise<void> {
    if (this.activeConnection) {
      throw new Error('Already connected to a Compass connection');
    }

    if (isAtlasStream(connectParams.connectionString)) {
      this.logger.warning({
        id: this.mongoLogId(1_001_000_413),
        context: 'compass-tools-connection-manager',
        message: 'Attempting a connection to an Atlas Stream.',
      });
      this.changeState('connection-error', {
        tag: 'errored',
        errorReason:
          'Database Tools does not support connecting to Atlas Streams',
      });
      return;
    }

    const { connectionId, connectOptions, connectionString } =
      this.overridePresetAppName(connectParams);
    try {
      const serviceProvider = await NodeDriverServiceProvider.connect(
        connectionString,
        {
          // v3 dropped the per-operation `maxTimeMS`; apply the Compass
          // preference as the connection's driver `timeoutMS`.
          timeoutMS: this.getMaxTimeMS() ?? 30_000,
          readPreference: 'secondaryPreferred',
          readConcern: {
            level: 'local',
          },
          ...connectOptions,
        }
      );
      this.activeConnection = {
        id: connectionId,
        provider: serviceProvider,
      };
      return void this.changeState(
        'connection-success',
        new ConnectionStateConnected({ serviceProvider })
      );
    } catch (error) {
      this.logger.error({
        id: this.mongoLogId(1_001_000_412),
        context: 'compass-tools-connection-manager',
        message: `Error connecting to Compass connection - ${
          error instanceof Error ? error.message : String(error)
        }`,
        attributes: {
          error: (error as any).stack,
        },
      });
      return void this.changeState('connection-error', {
        tag: 'errored',
        errorReason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  overridePresetAppName(connectParams: ToolsConnectParams): ToolsConnectParams {
    const connectionURL = new ConnectionString(connectParams.connectionString);
    const connectOptions: DevtoolsConnectOptions = {
      ...connectParams.connectOptions,
    };
    const searchParams =
      connectionURL.typedSearchParams<DevtoolsConnectOptions>();
    const appName = searchParams.get('appName');

    if (
      !appName ||
      (appName.startsWith(DEFAULT_TELEMETRY_APP_NAME) &&
        !appName.includes(DATABASE_TOOLS_TELEMETRY_APP_NAME))
    ) {
      const defaultAppName = `${DEFAULT_TELEMETRY_APP_NAME} ${DATABASE_TOOLS_TELEMETRY_APP_NAME}`;
      const telemetryAnonymousId = this.getTelemetryAnonymousId();
      const connectionId = connectParams.connectionId;
      const newAppName = isAtlas(connectParams.connectionString)
        ? `${defaultAppName}${
            telemetryAnonymousId ? `--${telemetryAnonymousId}` : ''
          }--${connectionId}`
        : defaultAppName;

      searchParams.set('appName', newAppName);
      connectOptions.appName = newAppName;
    }

    return {
      connectionId: connectParams.connectionId,
      connectionString: connectionURL.toString(),
      connectOptions,
    };
  }
}
