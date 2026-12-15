import { listen } from '@mongodb-js/compass-events';
import {
  AbortSignalReplacer,
  BSONReplacer,
  deserializeError,
  messagify,
  reviveBSON,
} from '@mongodb-js/structured-transfer';
import { isResponse } from './protocol';
import type {
  ToolsRpcAbort,
  ToolsRpcMethod,
  ToolsRpcRequest,
} from './protocol';

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  /** Stops forwarding this call's abort to the utility */
  signals: AbortSignalReplacer;
  /** Removes the listener that rejects the call when it is aborted */
  stopListeningForAbort?: Disposable;
};

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('The operation was aborted');
}

/**
 * Renderer-side client. `port` is the end of the channel returned by
 * `openUtilityPort`.
 */
export function createRuntimeClient(port: MessagePort): {
  call(
    method: ToolsRpcMethod,
    params?: unknown,
    signal?: AbortSignal
  ): Promise<unknown>;
  close(): void;
} {
  let nextId = 0;
  const pending = new Map<number, PendingCall>();

  const settle = (id: number, settleEntry: (entry: PendingCall) => void) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    entry.signals.dispose();
    entry.stopListeningForAbort?.[Symbol.dispose]();
    settleEntry(entry);
  };

  const stopListening = listen(port, 'message', (event: { data: unknown }) => {
    const message = event.data;
    if (!isResponse(message)) return;

    settle(message.id, (entry) => {
      if (message.ok) {
        reviveBSON(message.bsonValues);
        entry.resolve(message.result);
      } else {
        entry.reject(deserializeError(message));
      }
    });
  });

  return {
    call(method, params, signal = new AbortController().signal) {
      if (signal.aborted) return Promise.reject(abortReason(signal));

      const id = nextId++;
      return new Promise((resolve, reject) => {
        const bsonReplacer = new BSONReplacer();
        const signals = new AbortSignalReplacer((abortSignalId, reason) => {
          port.postMessage({
            kind: 'abort',
            abortSignalId,
            reason,
          } satisfies ToolsRpcAbort);
        });
        const entry: PendingCall = { resolve, reject, signals };
        pending.set(id, entry);

        const payload = { params, signal };
        try {
          messagify(payload, [bsonReplacer, signals]);
          port.postMessage({
            kind: 'request',
            id,
            method,
            payload,
            bsonValues: bsonReplacer.bsonValues,
            signalParents: signals.signalParents,
          } satisfies ToolsRpcRequest);
        } catch (error) {
          settle(id, () => reject(error));
          return;
        } finally {
          signals.restore();
        }

        // Added after `signals` started listening, so on abort the utility is
        // told before this settles the call and stops `signals` forwarding
        entry.stopListeningForAbort = listen(signal, 'abort', () =>
          settle(id, () => reject(abortReason(signal)))
        );
      });
    },
    close() {
      for (const id of [...pending.keys()]) {
        settle(id, (entry) =>
          entry.reject(new Error('Tools rpc client closed'))
        );
      }
      stopListening[Symbol.dispose]();
      port.close();
    },
  };
}
