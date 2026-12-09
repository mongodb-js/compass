import { AbortSignalRegistry } from '@mongodb-js/structured-transfer';
import { listen } from '../events';
import {
  isRpcMessage,
  isAsyncGenerator,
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

type ServedGenerator = {
  generator: AsyncGenerator<unknown[]>;
  revived: Disposable;
};

/**
 * Serves `methods` to an `RpcClient` on the other end of `port`. Only the own
 * properties of `methods` can be called: pass an object literal of the
 * allowed methods, not a class instance. Methods the client `iterate`s must
 * return an async generator of batches (arrays).
 */
export class RpcServer<E extends RpcEvents = RpcEvents> {
  private readonly registry = new AbortSignalRegistry();
  private readonly closing = new AbortController();
  private readonly generators = new Map<number, ServedGenerator>();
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

  /**
   * Stops serving, aborts the signals of every call still running and returns
   * every generator still open
   */
  dispose(): void {
    this.stopListening[Symbol.dispose]();
    this.closing.abort(new Error('The RPC server closed'));
    for (const generatorId of this.generators.keys()) {
      void this.callReturn(generatorId).catch(() => {});
    }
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
      case 'next':
        return void this.respond(message.id, () => this.callNext(message));
      case 'return':
        return void this.respond(message.id, () =>
          this.callReturn(message.generatorId)
        );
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

  /** Revives the arguments, tying each signal to `closing` */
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

  private finish(generatorId: number) {
    const served = this.generators.get(generatorId);
    this.generators.delete(generatorId);
    served?.revived[Symbol.dispose]();
    return served;
  }

  private start({
    generatorId,
    method,
    args,
    ...prepared
  }: Extract<RpcMessage, { kind: 'next' }>) {
    if (method === undefined) {
      throw new Error(`Unknown RPC generator: ${generatorId}`);
    }
    const revived = this.revive({ args, ...prepared });
    try {
      const generator = this.lookUp(method)(...args);
      if (!isAsyncGenerator(generator)) {
        throw new Error(
          `RPC method ${method} does not return an async generator`
        );
      }
      this.generators.set(generatorId, { generator, revived });
      return generator;
    } catch (error) {
      revived[Symbol.dispose]();
      throw error;
    }
  }

  private async callNext(message: Extract<RpcMessage, { kind: 'next' }>) {
    const generator =
      this.generators.get(message.generatorId)?.generator ??
      this.start(message);
    try {
      const result = await generator.next();
      if (result.done) this.finish(message.generatorId);
      return result;
    } catch (error) {
      this.finish(message.generatorId);
      throw error;
    }
  }

  private async callReturn(generatorId: number) {
    await this.finish(generatorId)?.generator.return(undefined);
  }
}
