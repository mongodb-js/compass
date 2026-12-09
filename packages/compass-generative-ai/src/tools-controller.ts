import { tool, jsonSchema } from 'ai';
import type { ToolSet } from 'ai';
import type { AssistantTool } from '@mongodb-js/assistant-sdk';
import type { Logger } from '@mongodb-js/compass-logging';
import z from 'zod/v4';
import { openUtilityPort } from '@mongodb-js/compass-events';
import type { AtlasAdminApiService } from '@mongodb-js/atlas-admin-api/provider';
import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { getAtlasConfigForPreset } from '@mongodb-js/atlas-service/provider';
import type { TrackFunction } from '@mongodb-js/compass-telemetry';
import { createRuntimeClient } from './tools/infrastructure/runtime-client';
import { encodeConnectParams } from './tools/infrastructure/connect-params';
import type { ToolDefinitionInfo } from './tools/infrastructure/tools-host';
import type { ToolsConnectParams } from './tools-connection-manager';
import {
  debugConnection,
  debugConnectionDescription,
} from './tools/debug-connection';

export type ToolGroup = 'querybar' | 'aggregation-builder' | 'db-read';

const ASSISTANT_TOOLS_STARTUP_TIMEOUT_MS = 10_000;

type CompassContext = {
  enableMCPTelemetry: boolean;
  maxTimeMS?: number;
  query?: string;
  pipeline?: string;
};

type ToolsContext = CompassContext & {
  connections: ToolsConnectParams[];
};

type ToolsControllerConfig = {
  logger: Logger;
  preferences: PreferencesAccess;
  getTelemetryAnonymousId: () => string;
  track: TrackFunction;
  enableMCPTelemetry: boolean;
  maxTimeMS?: number;
  atlasAdminApi: AtlasAdminApiService;
  // Injected for tests
  openPort?: () => MessagePort;
};

export class ToolsController {
  private logger: Logger;
  private preferences: PreferencesAccess;
  private toolGroups: Set<ToolGroup> = new Set();
  private context: ToolsContext = Object.create(null);
  private connectionIdByToolCallId: Record<string, string | null> =
    Object.create(null);
  private readonly atlasAdminApi: AtlasAdminApiService;
  private readonly track: TrackFunction;
  private readonly getTelemetryAnonymousId: () => string;
  private readonly openPort: () => MessagePort;
  /** Latest config known to the renderer, sent when the utility starts */
  private currentConfig: {
    enableMCPTelemetry: boolean;
    maxTimeMS?: number;
  };
  private portClient: ReturnType<typeof createRuntimeClient> | null = null;
  private startPromise: Promise<void> | null = null;
  private dbToolDefinitions: ToolDefinitionInfo[] = [];

  constructor({
    logger,
    getTelemetryAnonymousId,
    enableMCPTelemetry,
    maxTimeMS,
    atlasAdminApi,
    preferences,
    track,
    openPort,
  }: ToolsControllerConfig) {
    this.logger = logger;
    this.getTelemetryAnonymousId = getTelemetryAnonymousId;
    this.atlasAdminApi = atlasAdminApi;
    this.preferences = preferences;
    this.track = track;
    this.openPort = openPort ?? (() => openUtilityPort('ai-assistant'));
    this.currentConfig = { enableMCPTelemetry, maxTimeMS };
  }

  private getAtlasBaseUrl(): string {
    return getAtlasConfigForPreset(
      this.preferences.getPreferences().atlasServiceBackendPreset
    ).atlasUiBaseUrl;
  }

  setActiveTools(toolGroups: Set<ToolGroup>): void {
    this.toolGroups = toolGroups;
  }

  getActiveTools(): ToolSet {
    const tools = Object.create(null);

    if (this.toolGroups.has('querybar')) {
      tools['get-current-query'] = {
        description: 'Get the query from the focused tab.',
        inputSchema: z.object({}),
        needsApproval: true,
        strict: false,
        execute: (): Promise<{ query?: string }> => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_386),
            'ToolsController',
            'Executing get-current-query tool'
          );
          return Promise.resolve({
            query: this.context.query,
          });
        },
      };
    }

    if (this.toolGroups.has('aggregation-builder')) {
      tools['get-current-pipeline'] = {
        description: 'Get the pipeline from the focused tab.',
        inputSchema: z.object({}),
        needsApproval: true,
        strict: false,
        execute: (): Promise<{ pipeline?: string }> => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_416),
            'ToolsController',
            'Executing get-current-pipeline tool'
          );
          return Promise.resolve({
            pipeline: this.context.pipeline,
          });
        },
      };
    }

    if (this.toolGroups.has('db-read') && this.dbToolDefinitions.length) {
      for (const definition of this.dbToolDefinitions) {
        tools[definition.name] = tool({
          description: getCustomToolDescription(definition),
          inputSchema: jsonSchema(definition.inputSchema),
          needsApproval: true,
          strict: false,
          execute: async (args: unknown, options) => {
            const connectParams = this.resolveConnectParams(options.toolCallId);
            return await this.portClient!.call(
              'performToolCall',
              {
                toolName: definition.name,
                toolArgs: args,
                connectParams: encodeConnectParams(connectParams),
              },
              options.abortSignal
            );
          },
        });
      }
    }

    const { enableAtlasConnectionErrorDebuggerTool } =
      this.preferences.getPreferences();
    if (enableAtlasConnectionErrorDebuggerTool) {
      tools['atlas-connection-error-debugger'] = {
        description: debugConnectionDescription,
        inputSchema: z.object({
          connectionString: z.string(),
          errorMessage: z.string(),
          connectionName: z
            .string()
            .optional()
            .describe(
              'The name of the connection the failed connection attempt was made to. Only used to display which connection is being debugged.'
            ),
        }),
        needsApproval: true,
        strict: false,
        execute: async (args: {
          connectionString: string;
          errorMessage: string;
          connectionName?: string;
        }) => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_436),
            'ToolsController',
            'Executing atlas-connection-error-debugger tool'
          );

          return await debugConnection(
            args.connectionString,
            this.atlasAdminApi,
            this.track,
            getAtlasConfigForPreset(
              this.preferences.getPreferences().atlasServiceBackendPreset
            ).atlasUiBaseUrl
          );
        },
      };
    }

    return tools;
  }

  /**
   * Same tool groups as `getActiveTools()`, shaped for
   * `@mongodb-js/assistant-sdk`'s `AssistantTool`
   */
  getActiveAssistantTools({
    connectionId,
  }: {
    connectionId: string | null;
  }): AssistantTool[] {
    const tools: AssistantTool[] = [];

    if (this.toolGroups.has('querybar')) {
      tools.push({
        name: 'get-current-query',
        description: 'Get the query from the focused tab.',
        inputSchema: z.toJSONSchema(z.object({})),
        strict: false,
        requiresApproval: true,
        execute: (): Promise<{ query?: string }> => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_472),
            'ToolsController',
            'Executing get-current-query tool'
          );
          return Promise.resolve({ query: this.context.query });
        },
      });
    }

    if (this.toolGroups.has('aggregation-builder')) {
      tools.push({
        name: 'get-current-pipeline',
        description: 'Get the pipeline from the focused tab.',
        inputSchema: z.toJSONSchema(z.object({})),
        strict: false,
        requiresApproval: true,
        execute: (): Promise<{ pipeline?: string }> => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_473),
            'ToolsController',
            'Executing get-current-pipeline tool'
          );
          return Promise.resolve({ pipeline: this.context.pipeline });
        },
      });
    }

    if (this.toolGroups.has('db-read') && this.dbToolDefinitions.length) {
      for (const definition of this.dbToolDefinitions) {
        tools.push({
          name: definition.name,
          description: getCustomToolDescription(definition),
          inputSchema: definition.inputSchema,
          strict: false,
          requiresApproval: true,
          execute: async (args: unknown, context) => {
            const connectParams = connectionId
              ? this.context.connections.find(
                  (connection) => connection.connectionId === connectionId
                )
              : undefined;
            if (!connectParams) {
              throw new Error('No active connection to execute tool');
            }
            return await this.portClient!.call(
              'performToolCall',
              {
                toolName: definition.name,
                toolArgs: args,
                connectParams: encodeConnectParams(connectParams),
              },
              context.signal
            );
          },
        });
      }
    }

    const { enableAtlasConnectionErrorDebuggerTool } =
      this.preferences.getPreferences();
    if (enableAtlasConnectionErrorDebuggerTool) {
      tools.push({
        name: 'atlas-connection-error-debugger',
        description: debugConnectionDescription,
        inputSchema: z.toJSONSchema(
          z.object({
            connectionString: z.string(),
            errorMessage: z.string(),
            connectionName: z
              .string()
              .optional()
              .describe(
                'The name of the connection the failed connection attempt was made to. Only used to display which connection is being debugged.'
              ),
          })
        ),
        strict: false,
        requiresApproval: true,
        execute: async (args: {
          connectionString: string;
          errorMessage: string;
          connectionName?: string;
        }) => {
          this.logger.log.info(
            this.logger.mongoLogId(1_001_000_474),
            'ToolsController',
            'Executing atlas-connection-error-debugger tool'
          );

          return await debugConnection(
            args.connectionString,
            this.atlasAdminApi,
            this.track,
            getAtlasConfigForPreset(
              this.preferences.getPreferences().atlasServiceBackendPreset
            ).atlasUiBaseUrl
          );
        },
      });
    }

    return tools;
  }

  setContext(context: ToolsContext): void {
    this.context = context;
    this.currentConfig = {
      enableMCPTelemetry: context.enableMCPTelemetry,
      maxTimeMS: context.maxTimeMS,
    };
    void this.portClient
      ?.call('setUserConfig', {
        ...this.currentConfig,
        atlasBaseUrl: this.getAtlasBaseUrl(),
        telemetryAnonymousId: this.getTelemetryAnonymousId(),
      })
      .catch((error: unknown) => {
        this.logger.debug(
          'Error when updating assistant tools configuration',
          error
        );
      });
  }

  setConnectionIdForToolCall({
    toolCallId,
    connectionId,
  }: {
    toolCallId: string;
    connectionId: string | null;
  }): void {
    this.connectionIdByToolCallId[toolCallId] = connectionId;
  }

  public startServer(): Promise<void> {
    this.startPromise ??= this.startServerOnce();
    return this.startPromise;
  }

  private async startServerOnce(): Promise<void> {
    try {
      this.logger.log.info(
        this.logger.mongoLogId(1_001_000_402),
        'ToolsController',
        'Starting assistant tools utility process client'
      );

      this.portClient = createRuntimeClient(this.openPort());
      const signal = AbortSignal.timeout(ASSISTANT_TOOLS_STARTUP_TIMEOUT_MS);
      await this.portClient.call(
        'setUserConfig',
        {
          ...this.currentConfig,
          atlasBaseUrl: this.getAtlasBaseUrl(),
          telemetryAnonymousId: this.getTelemetryAnonymousId(),
        },
        signal
      );

      this.dbToolDefinitions = (await this.portClient.call(
        'listDatabaseTools',
        undefined,
        signal
      )) as ToolDefinitionInfo[];

      this.logger.log.info(
        this.logger.mongoLogId(1_001_000_403),
        'ToolsController',
        'Assistant tools utility process client started successfully'
      );
    } catch (error: any) {
      this.logger.log.error(
        this.logger.mongoLogId(1_001_000_404),
        'ToolsController',
        'Error when attempting to start MCP server',
        { error: error.message }
      );
      this.portClient?.close();
      this.portClient = null;
      this.dbToolDefinitions = [];
      this.startPromise = null;
    }
  }

  public async stopServer(): Promise<void> {
    if (!this.portClient) {
      this.logger.log.info(
        this.logger.mongoLogId(1_001_000_406),
        'ToolsController',
        'MCP server stop requested. No MCP server running, nothing to stop.'
      );
      return;
    }
    const client = this.portClient;
    this.portClient = null;
    this.startPromise = null;
    this.dbToolDefinitions = [];
    try {
      await client.call('stopServer', undefined, AbortSignal.timeout(10_000));
      this.logger.log.info(
        this.logger.mongoLogId(1_001_000_407),
        'ToolsController',
        'MCP server stopped successfully'
      );
    } catch (error: any) {
      this.logger.log.error(
        this.logger.mongoLogId(1_001_000_408),
        'ToolsController',
        'Error when attempting to close the MCP server',
        { error: error.message }
      );
    } finally {
      client.close();
    }
  }

  private resolveConnectParams(toolCallId: string): ToolsConnectParams {
    const connectionId = this.connectionIdByToolCallId[toolCallId];
    if (!connectionId) {
      // sanity check in case we ever get multiple tool calls in parallel
      const error = new Error("Can't find connection for tool call");
      this.logger.log.error(
        this.logger.mongoLogId(1_001_000_415),
        'ToolsController',
        error.message,
        {
          toolCallId,
        }
      );
      throw error;
    }

    const connectParams = this.context.connections.find(
      (connection) => connection.connectionId === connectionId
    );
    if (!connectParams) {
      // the context could have changed between when the tool was
      // created and when it gets executed
      const error = new Error('No active connection to execute tool');
      this.logger.log.error(
        this.logger.mongoLogId(1_001_000_414),
        'ToolsController',
        error.message
      );
      throw error;
    }

    return connectParams;
  }
}

function getCustomToolDescription(toolBase: {
  name: string;
  description: string;
}): string {
  // We want to provide more detailed descriptions for some tools to help guide the model in using them effectively.
  switch (toolBase.name) {
    case 'collection-schema':
      return (
        toolBase.description +
        ' Always use this tool to access collection schema information whenever asked to generate queries or aggregations and before performing queries or aggregations.'
      );
    case 'find':
      return (
        toolBase.description +
        ' Always use the collection-schema tool to access collection schema information before using this tool to perform queries.'
      );
    case 'aggregate':
      return (
        toolBase.description +
        ' Always use the collection-schema tool to access collection schema information before using this tool to perform aggregations.'
      );
    default:
      return toolBase.description;
  }
}
