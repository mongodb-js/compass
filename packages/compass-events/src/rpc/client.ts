import { EventEmitter } from 'node:events';
import {
  AbortSignalReplacer,
  BSONReplacer,
  deserializeError,
  messagify,
} from '@mongodb-js/structured-transfer';
import type { SerializedError } from '@mongodb-js/structured-transfer';
import { listen } from '../events';
import {
  DecryptedKeysReplacer,
  isRpcMessage,
  postError,
  reviveTransferred,
} from './protocol';
import type {
  RpcPort,
  RpcMethods,
  RpcEvents,
  Prepared,
  RpcMessage,
} from './protocol';

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

/**
 * Calls the methods an `RpcServer` on the other end of `port` exposes.
 * Arguments and results carry BSON values, Errors and AbortSignals: aborting a
 * signal passed in the arguments aborts its stand-in on the server.
 */
/** `RpcEvents` as `EventEmitter` types its events: their arguments */
type EventArgs<E extends RpcEvents> = { [K in keyof E]: Parameters<E[K]> };

export class RpcClient<
  M extends RpcMethods,
  E extends RpcEvents = RpcEvents,
> extends EventEmitter<EventArgs<E>> {
  private nextId = 0;
  private readonly pending = new Map<number, PendingCall>();
  private readonly stopListening = new DisposableStack();
  private readonly port: RpcPort;

  static create<M extends RpcMethods, E extends RpcEvents = RpcEvents>(
    port: RpcPort
  ): RpcClient<M, E> {
    return new RpcClient<M, E>(port);
  }

  constructor(port: RpcPort) {
    super();
    this.port = port;
    this.stopListening.use(listen(port, 'message', this.onMessage.bind(this)));
    this.stopListening.use(listen(port, 'close', this.onClose.bind(this)));
  }

  call<K extends keyof M & string>(
    method: K,
    ...args: Parameters<M[K]>
  ): Promise<Awaited<ReturnType<M[K]>>> {
    return this.request(args, (id, prepared) => ({
      kind: 'request',
      id,
      method,
      ...prepared,
    })) as Promise<Awaited<ReturnType<M[K]>>>;
  }

  /** Rejects every pending call and closes the port */
  dispose(): void {
    this.rejectAll(new Error('The RPC client closed'));
    this.stopListening.dispose();
    this.port.close();
    this.removeAllListeners();
  }

  [Symbol.dispose](): void {
    this.dispose();
  }

  private onMessage({ data: message }: { data: unknown }) {
    if (!isRpcMessage(message)) return;

    switch (message.kind) {
      case 'event':
        return this.onEvent(message);
      case 'response':
        return this.onResponse(message);
      default:
        return;
    }
  }

  private onClose() {
    this.rejectAll(new Error('The RPC port closed'));
  }

  private onEvent(message: Extract<RpcMessage, { kind: 'event' }>) {
    reviveTransferred(message);
    (this.emit as (event: string, ...args: unknown[]) => boolean)(
      message.event,
      ...message.args
    );
  }

  private onResponse(message: Extract<RpcMessage, { kind: 'response' }>) {
    const entry = this.takePending(message.id);
    if (!entry) return;
    if (message.ok) {
      reviveTransferred(message);
      entry.resolve(message.result);
    } else {
      reviveTransferred(message);
      entry.reject(deserializeError(message));
    }
  }

  private takePending(id: number): PendingCall | undefined {
    const entry = this.pending.get(id);
    this.pending.delete(id);
    return entry;
  }

  private rejectAll(reason: Error) {
    for (const entry of this.pending.values()) entry.reject(reason);
    this.pending.clear();
  }

  private forwardAborts(): AbortSignalReplacer {
    return new AbortSignalReplacer(this.postAbort.bind(this));
  }

  private postAbort(abortSignalId: number, reason: SerializedError) {
    postError(
      this.port,
      { kind: 'abort' as const, abortSignalId },
      (message, error) => ({ ...message, reason: error }),
      deserializeError(reason)
    );
  }

  /** Posts `toMessage(prepared args)`; `signals` keeps forwarding aborts */
  private post(
    args: unknown[],
    signals: AbortSignalReplacer,
    toMessage: (prepared: Prepared) => RpcMessage
  ) {
    try {
      const bsonReplacer = new BSONReplacer();
      const decryptedKeysReplacer = new DecryptedKeysReplacer();
      messagify(args, [bsonReplacer, decryptedKeysReplacer, signals]);
      this.port.postMessage(
        toMessage({
          args,
          bsonValues: bsonReplacer.bsonValues,
          decryptedKeys: decryptedKeysReplacer.decryptedKeys,
          signalParents: signals.signalParents,
        })
      );
    } finally {
      signals.restore();
    }
  }

  private async request(
    args: unknown[],
    toMessage: (id: number, prepared: Prepared) => RpcMessage
  ): Promise<unknown> {
    const id = this.nextId++;
    using signals = this.forwardAborts();
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.pending.set(id, { resolve, reject });
    try {
      this.post(args, signals, (prepared) => toMessage(id, prepared));
    } catch (error) {
      this.pending.delete(id);
      throw error;
    }
    return await promise;
  }
}
