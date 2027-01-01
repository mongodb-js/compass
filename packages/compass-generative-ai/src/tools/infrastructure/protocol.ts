import type { ToolsConnectParams } from '../../tools-connection-manager';

export type ToolDefinitionInfo = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type ToolsUserConfig = {
  enableMCPTelemetry: boolean;
  maxTimeMS?: number;
  telemetryAnonymousId?: string;
  atlasBaseUrl?: string;
};

export type PerformToolCallParams = {
  toolName: string;
  toolArgs: unknown;
  connectParams: ToolsConnectParams;
};

/**
 * What the assistant tools utility serves over its port. Each method's
 * `signal` only bounds how long the renderer waits, except for
 * `performToolCall`, which also aborts the tool.
 */
export type ToolsRpcMethods = {
  /**
   * Keeps the MCP server's runtime config in sync with Compass preferences.
   * Sent by the renderer every time the assistant context changes. It replaces
   * the direct `runner.userConfig` mutation `ToolsController.setContext` used
   * to do when the server lived in the renderer.
   */
  setUserConfig(config: ToolsUserConfig, signal?: AbortSignal): void;
  /**
   * Fetches the read-only database tool definitions: name, description and
   * input schema as JSON Schema. Sent once when the connection is established,
   * doubling as the handshake; the result is cached renderer-side so
   * `getActiveTools()` can stay synchronous.
   */
  listDatabaseTools(signal?: AbortSignal): ToolDefinitionInfo[];
  /**
   * Executes one database tool. Sent by the renderer per AI tool call.
   * The utility reuses the driver connection dialed for this Compass
   * connection (dialing only when needed), invokes the tool with the
   * request's abort signal, and resolves with the tool result, which is
   * plain data.
   */
  performToolCall(
    params: PerformToolCallParams,
    signal?: AbortSignal
  ): Promise<unknown>;
  /**
   * Releases the held driver connection when Compass no longer has the
   * connection it was dialed for (disconnected or removed in the sidebar).
   * No-op when a different connection is held. Sent by the renderer when the
   * assistant connections context changes.
   */
  releaseConnection(connectionId: string, signal?: AbortSignal): Promise<void>;
  /**
   * Closes the MCP server. Sent on provider unmount / window close. The
   * utility additionally tears down a host when its port closes, which covers
   * a renderer crash that can never deliver this message.
   */
  stopServer(signal?: AbortSignal): Promise<void>;
};
