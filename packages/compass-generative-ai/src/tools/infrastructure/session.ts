import { listen } from '@mongodb-js/compass-events';
import {
  AbortSignalRegistry,
  BSONReplacer,
  messagify,
  reviveBSON,
  serializeError,
} from '@mongodb-js/structured-transfer';
import { isToolsRpcMessage } from './protocol';
import type { ToolsRpcMethod, ToolsRpcResponse } from './protocol';

/**
 * Utility-side server. `port` is a `MessagePort` received through
 * `onPort` (already started). Each request arrives with the renderer's
 * AbortSignal, revived by an `AbortSignalRegistry`; disposing the server aborts
 * every request still running.
 */
export function serveToolsRequests(
  port: MessagePort,
  handler: (
    method: ToolsRpcMethod,
    params: unknown,
    signal: AbortSignal
  ) => Promise<unknown>
): Disposable {
  const registry = new AbortSignalRegistry();
  // Aborts everything still running when the server is disposed
  const closing = new AbortController();

  const respond = (id: number, result: unknown) => {
    const bsonReplacer = new BSONReplacer();
    messagify(result, [bsonReplacer]);
    port.postMessage({
      kind: 'response',
      id,
      ok: true,
      result,
      bsonValues: bsonReplacer.bsonValues,
    } satisfies ToolsRpcResponse);
  };

  const reject = (id: number, error: unknown) => {
    try {
      port.postMessage({
        kind: 'response',
        id,
        ok: false,
        ...serializeError(error),
      } satisfies ToolsRpcResponse);
    } catch {
      // Something on the error cannot be cloned; its message and name still
      // tell the renderer what went wrong, and the call must still settle
      const { message, name } = (error ?? {}) as {
        message?: unknown;
        name?: unknown;
      };
      port.postMessage({
        kind: 'response',
        id,
        ok: false,
        ...serializeError(
          Object.assign(new Error(String(message ?? error)), {
            name: typeof name === 'string' ? name : 'Error',
          })
        ),
      } satisfies ToolsRpcResponse);
    }
  };

  const stopListening = listen(port, 'message', (event: { data: unknown }) => {
    const message = event.data;
    if (!isToolsRpcMessage(message)) return;

    if (message.kind === 'abort') {
      registry.abort(message.abortSignalId, message.reason);
      return;
    }

    if (message.kind !== 'request') return;

    reviveBSON(message.bsonValues);
    const revived = registry.revive(message.signalParents);
    const { params, signal } = message.payload;

    handler(message.method, params, AbortSignal.any([signal, closing.signal]))
      .then((result) => respond(message.id, result))
      .catch((error: unknown) => reject(message.id, error))
      .finally(() => revived[Symbol.dispose]());
  });

  return {
    [Symbol.dispose]() {
      stopListening[Symbol.dispose]();
      closing.abort(new Error('The tools server closed'));
    },
  };
}
