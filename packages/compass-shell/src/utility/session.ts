import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { EventEmitter } from 'node:events';
import { errorFromEvent, listen } from '@mongodb-js/compass-events';
import Worker from 'web-worker';
import { interrupt as nativeInterrupt } from 'interruptor';
import { setupLoggingAndTelemetry } from '@mongosh/logging';
import { WorkerProcessMongoshBus } from '@mongosh/node-runtime-worker-thread/client';
import type { InterruptHandle } from 'interruptor';
import type { Logger } from '@mongodb-js/compass-logging';
import type { ShellMetaEvent, ShellMetaRequest } from './protocol';
import { isShellMeta } from './protocol';

type RpcCall = { sender: string; id: string; func: string; args: unknown[] };

function isRpcCall(data: unknown, func?: string): data is RpcCall {
  return (
    typeof data === 'object' &&
    data !== null &&
    'sender' in data &&
    data.sender === 'postmsg-rpc/client' &&
    'func' in data &&
    (func === undefined || data.func === func)
  );
}

type ShellSessionOptions = {
  logger: Logger;
  /** `@mongosh/node-runtime-worker-thread/worker-runtime` on disk */
  workerRuntimePath: string;
};

/**
 * One shell session per port. Runtime RPC traffic is forwarded between the
 * port and the worker; meta messages are handled here. The worker reports an
 * interrupt handle before each evaluation; `interruptor` can only use it from
 * the process that owns the worker thread, which is why `interrupt` is meta.
 */
export class ShellSession
  extends EventEmitter<{ close: [] }>
  implements Disposable
{
  private readonly port: MessagePort;
  private readonly portListeners = new DisposableStack();
  private readonly logger: Logger;
  private readonly workerRuntimePath: string;
  private worker: Worker | null = null;
  private interruptHandle: InterruptHandle | null = null;
  private readonly workerListeners = new DisposableStack();
  private disposed = false;

  constructor(port: MessagePort, options: ShellSessionOptions) {
    super();
    this.port = port;
    this.workerRuntimePath = options.workerRuntimePath;
    this.logger = options.logger;
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_445),
      'ShellSession',
      'Session started'
    );
    this.portListeners.use(listen(port, 'message', this.onPortMessage));
    this.portListeners.use(listen(port, 'close', this.onPortClose));
  }

  private send(event: ShellMetaEvent) {
    this.port.postMessage(event);
  }

  private onPortMessage = ({ data }: { data: unknown }) => {
    if (isShellMeta(data)) {
      this.handleMeta(data as ShellMetaRequest);
      return;
    }
    this.worker?.postMessage(data);
  };

  private onPortClose = () => {
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_447),
      'ShellSession',
      'Session ended, renderer closed the port'
    );
    this.dispose();
  };

  private onWorkerMessage = ({ data }: MessageEvent) => {
    if (isRpcCall(data, 'onRunInterruptible')) {
      this.interruptHandle = (data.args[0] as InterruptHandle | null) ?? null;
      this.worker?.postMessage({
        sender: 'postmsg-rpc/server',
        id: data.id,
        res: { type: 'Message', payload: undefined },
      });
      return;
    }
    // Answered by the bus in `setUpLoggingAndTelemetry`
    if (isRpcCall(data, 'emit')) return;
    this.port.postMessage(data);
  };

  private onWorkerError = (event: Event) => {
    const error = errorFromEvent(event);
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_448),
      'ShellSession',
      'Worker error',
      { message: error.message }
    );
    this.send({ meta: 'error', error });
  };

  private handleMeta(request: ShellMetaRequest) {
    switch (request.meta) {
      case 'spawn':
        this.spawn(request.workerOptions, request.deviceId);
        return;
      case 'interrupt':
        this.interrupt();
        return;
      case 'terminate':
        this.logger.log.debug(
          this.logger.mongoLogId(1_001_000_449),
          'ShellSession',
          'Worker terminated'
        );
        this.worker?.terminate();
        return;
    }
  }

  private spawn(workerOptions: { name?: string }, deviceId: string) {
    this.worker = new Worker(pathToFileURL(this.workerRuntimePath).href, {
      type: 'module',
      name: workerOptions.name,
    });
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_450),
      'ShellSession',
      'Worker spawned',
      { name: workerOptions.name }
    );
    this.worker.addEventListener('message', this.onWorkerMessage);
    this.worker.addEventListener('error', this.onWorkerError);
    this.setUpLoggingAndTelemetry(this.worker, deviceId);
  }

  private setUpLoggingAndTelemetry(worker: Worker, deviceId: string) {
    const bus = new EventEmitter();
    this.workerListeners.adopt(
      new WorkerProcessMongoshBus(bus, worker),
      (bridge) => bridge.terminate()
    );
    const loggingAndTelemetry = setupLoggingAndTelemetry({
      bus,
      analytics: {
        track: ({ name, payload }) => {
          // Compass identifies the user itself
          if (name === 'Identify') return;
          // Prefixed to avoid collisions with Compass event names
          this.send({ meta: 'track', event: `Shell ${name}`, payload });
        },
        flush: () => Promise.resolve(),
      },
      deviceId,
      userTraits: { platform: process.platform, arch: process.arch },
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-require-imports
      mongoshVersion: require('../../package.json').version,
    });
    loggingAndTelemetry.attachLogger(this.logger.log.unbound);
    this.workerListeners.defer(() => void loggingAndTelemetry.detachLogger());
    // Compass tracks its own user id
    bus.emit('mongosh:new-user', '<compass user>');
  }

  private interrupt() {
    const interrupted = this.interruptHandle !== null;
    if (this.interruptHandle) nativeInterrupt(this.interruptHandle);
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_451),
      'ShellSession',
      'Interrupt',
      { interrupted }
    );
    this.send({ meta: 'interrupted', interrupted });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.logger.log.debug(
      this.logger.mongoLogId(1_001_000_452),
      'ShellSession',
      'Session disposed'
    );
    this.portListeners.dispose();
    this.workerListeners.dispose();
    this.worker?.terminate();
    this.port.close();
    this.emit('close');
  }

  /** Ends the session and emits `close`. Safe to call more than once. */
  [Symbol.dispose]() {
    this.dispose();
  }
}
