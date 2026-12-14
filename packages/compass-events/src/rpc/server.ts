import { AbortSignalRegistry } from '@mongodb-js/structured-transfer';
import { listen } from '../events';
import {
  isRpcMessage,
  withBSON,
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

/** Serves only own properties of `methods`: pass an object literal, not a class instance */
export class RpcServer<E extends RpcEvents = RpcEvents> {
  private readonly registry = new AbortSignalRegistry();
  private readonly closing = new AbortController();
  private readonly stopListening: Disposable;
  private readonly port: RpcPort;
  private readonly methods: RpcMethods;

  static create<M extends RpcMethods, E extends RpcEvents = RpcEvents>(
    port: RpcPort,
    methods: M
  ): RpcServer<E> {
    return new RpcServer<E>(port, methods);
  }

  constructor(port: RpcPort, methods: RpcMethods) {
    this.port = port;
    this.methods = methods;
    this.stopListening = listen(port, 'message', this.onMessage.bind(this));
  }

  emit<K extends keyof E & string>(event: K, ...args: Parameters<E[K]>): void {
    this.port.postMessage(
      withBSON({ kind: 'event' as const, event, args }, args)
    );
  }

  dispose(): void {
    this.stopListening[Symbol.dispose]();
    this.closing.abort(new Error('The RPC server closed'));
  }

  [Symbol.dispose](): void {
    this.dispose();
  }

  private onMessage({ data: message }: { data: unknown }) {
    if (!isRpcMessage(message)) return;

    switch (message.kind) {
      case 'abort':
        reviveTransferred(message);
        return this.registry.abort(message.abortSignalId, message.reason);
      case 'request':
        return this.onRequest(message);
      default:
        return;
    }
  }

  private onRequest(message: Extract<RpcMessage, { kind: 'request' }>) {
    const revived = this.revive(message);
    void this.respond(message.id, () =>
      this.lookUp(message.method)(...message.args)
    ).finally(() => revived[Symbol.dispose]());
  }

  private lookUp(method: string) {
    if (!Object.hasOwn(this.methods, method)) {
      throw new Error(`Unknown RPC method: ${method}`);
    }
    return this.methods[method];
  }

  private revive(message: Prepared): Disposable {
    reviveTransferred(message);
    const revived = this.registry.revive(message.signalParents);
    for (const [parent, key] of message.signalParents) {
      const record = parent as Record<string | number, AbortSignal>;
      const signalKey = key as string | number;
      record[signalKey] = AbortSignal.any([
        record[signalKey],
        this.closing.signal,
      ]);
    }
    return revived;
  }

  private async respond(id: number, run: () => unknown): Promise<void> {
    try {
      const result = await run();
      this.port.postMessage(
        withBSON(
          { kind: 'response' as const, id, ok: true as const, result },
          result
        )
      );
    } catch (error) {
      postError(
        this.port,
        { kind: 'response' as const, id, ok: false as const },
        (message, serialized) => ({ ...message, ...serialized }),
        error
      );
    }
  }
}
