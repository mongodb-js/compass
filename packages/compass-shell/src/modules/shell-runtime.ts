import { listen, waitUntil } from '@mongodb-js/compass-events';
import type {
  Runtime,
  RuntimeEvaluationListener,
  RuntimeEvaluationResult,
} from '@mongosh/browser-runtime-core';
import type {
  Caller,
  WorkerThreadRuntime,
} from '@mongosh/node-runtime-worker-thread/client';
import {
  cancel,
  createCaller,
  deserializeEvaluationResult,
  serializeConnectOptions,
  WorkerThreadEvaluationListener,
} from '@mongosh/node-runtime-worker-thread/client';
import type {
  ShellMetaEvent,
  ShellMetaRequest,
  ShellTelemetryPayload,
} from '../utility/protocol';
import { isShellMeta } from '../utility/protocol';

type DriverOptions = Parameters<typeof serializeConnectOptions>[0];

type ShellTelemetry = {
  deviceId: string;
  track: (event: `Shell ${string}`, payload: ShellTelemetryPayload) => void;
};

const rpcMethods = [
  'init',
  'evaluate',
  'getCompletions',
  'getShellPrompt',
  'setEvaluationListener',
  'interrupt',
] as const;

/**
 * Renderer side of the embedded shell. Mirrors `WorkerRuntime` from
 * `@mongosh/node-runtime-worker-thread`, but the worker lives in the
 * embedded-shell utility process: `port` reaches it, the runtime's RPC goes
 * over the port as it would to a Worker, and the operations on the worker
 * itself (start, interrupt, terminate) are meta messages the utility handles.
 * This keeps `interruptor` and `worker_threads` out of the renderer.
 */
export class ShellRuntime implements Runtime {
  evaluationListener: RuntimeEvaluationListener | null = null;
  private port: MessagePort;
  private rpc?: Caller<WorkerThreadRuntime, (typeof rpcMethods)[number]>;
  private initPromise: Promise<void>;
  /**
   * Aborted, with the reason, once the session can no longer work: the
   * utility reported an error or the port closed (utility process gone).
   */
  private failure = new AbortController();
  /** Everything the session owns, released in reverse by `terminate` */
  private disposables = new DisposableStack();

  constructor(
    port: MessagePort,
    uri: string,
    driverOptions: DriverOptions,
    cliOptions: { nodb?: boolean } = {},
    workerOptions: { name?: string } = {},
    telemetry: ShellTelemetry = { deviceId: 'unknown', track: () => {} }
  ) {
    this.port = port;
    this.disposables.adopt(port, (port) => {
      port.postMessage({ meta: 'terminate' } satisfies ShellMetaRequest);
      port.close();
    });
    this.disposables.use(
      listen(port, 'message', ({ data }: MessageEvent) => {
        if (!isShellMeta(data)) return;
        const event = data as ShellMetaEvent;
        if (event.meta === 'error') this.fail(event.error);
        if (event.meta === 'track') telemetry.track(event.event, event.payload);
      })
    );
    this.disposables.use(
      listen(port, 'close', () =>
        this.fail(new Error('The embedded shell utility process went away'))
      )
    );
    this.initPromise = this.init(
      uri,
      driverOptions,
      cliOptions,
      workerOptions,
      telemetry.deviceId
    );
  }

  private send(request: ShellMetaRequest) {
    this.port.postMessage(request);
  }

  /** Rejects whatever is waiting on the session, now and from here on. */
  private fail(error: Error) {
    if (this.failure.signal.aborted) return;
    this.failure.abort(error);
    // Calls already sent will never get a reply
    this.rpc?.[cancel]();
  }

  private async init(
    uri: string,
    driverOptions: DriverOptions,
    cliOptions: { nodb?: boolean },
    workerOptions: { name?: string },
    deviceId: string
  ) {
    const ready = waitUntil(
      this.port,
      'message',
      ({ data }: MessageEvent) => data === 'ready',
      { signal: this.failure.signal }
    );
    this.port.start();
    this.send({ meta: 'spawn', workerOptions, deviceId });
    await ready;

    const rpc = (this.rpc = createCaller([...rpcMethods], this.port));
    this.disposables.defer(() => rpc[cancel]());
    this.disposables.adopt(
      new WorkerThreadEvaluationListener(this, this.port),
      (bridge) => bridge.terminate()
    );

    await this.rpc.init(
      uri,
      serializeConnectOptions(driverOptions),
      cliOptions
    );
  }

  private async ready() {
    await this.initPromise;
    this.failure.signal.throwIfAborted();
    if (!this.rpc) {
      throw new Error('Shell runtime is not initialized');
    }
    return this.rpc;
  }

  async evaluate(code: string): Promise<RuntimeEvaluationResult> {
    const rpc = await this.ready();
    return deserializeEvaluationResult(await rpc.evaluate(code));
  }

  async getCompletions(code: string) {
    const rpc = await this.ready();
    return await rpc.getCompletions(code);
  }

  async getShellPrompt() {
    const rpc = await this.ready();
    return await rpc.getShellPrompt();
  }

  setEvaluationListener(listener: RuntimeEvaluationListener | null) {
    const prev = this.evaluationListener;
    this.evaluationListener = listener;
    return prev;
  }

  async interrupt(): Promise<boolean> {
    const rpc = await this.ready();
    const reply = waitUntil(
      this.port,
      'message',
      ({ data }: MessageEvent) =>
        isShellMeta(data) && data.meta === 'interrupted',
      { signal: this.failure.signal }
    );
    this.send({ meta: 'interrupt' });
    // Nothing interruptible was running natively; ask the worker itself, as
    // WorkerRuntime does
    const [{ data }] = await reply;
    return (
      (data as { interrupted: boolean }).interrupted || (await rpc.interrupt())
    );
  }

  async waitForRuntimeToBeReady() {
    await this.initPromise;
  }

  async terminate() {
    // Startup may never finish on its own, e.g. if the worker never sends
    // `ready`, so end it before waiting for it
    this.fail(new Error('Shell runtime terminated'));
    try {
      await this.initPromise;
    } catch {
      // need to await init, but don't care if it errors
    }
    this.disposables.dispose();
  }
}
