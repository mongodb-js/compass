import {
  errorFromEvent,
  listen,
  utilityPortChannel,
} from '@mongodb-js/compass-events';
import { CrossOriginWorker } from './cross-origin-worker.mts';
import type { CompassWebLogger } from './logger-and-telemetry.tsx';
import { getLink } from './multiplex-link.ts';
import { serveLink } from './remote-link.ts';

const UTILITIES: Map<string, () => CrossOriginWorker> = new Map([
  [
    'ai-assistant',
    () =>
      new CrossOriginWorker(
        new URL('@mongodb-js/compass-utilities/ai-assistant', import.meta.url),
        { name: 'ai-assistant' }
      ),
  ],
  [
    'data-service',
    () =>
      new CrossOriginWorker(
        new URL('@mongodb-js/compass-utilities/data-service', import.meta.url),
        { name: 'data-service' }
      ),
  ],
]);

export function startUtilities(
  target: Window,
  logger: CompassWebLogger
): Disposable {
  using ds = new DisposableStack();
  const workers = new Map<string, Worker>();
  const links = ds.use(new DisposableStack());

  for (const [name, startWorker] of UTILITIES) {
    const worker = startWorker();
    ds.defer(() => worker.terminate());
    workers.set(utilityPortChannel(name), worker);

    ds.use(
      listen(worker, 'message', ({ data, ports }: MessageEvent) => {
        if (data?.channel === 'compass:log') logger.writeLine(data.data.line);
        if (data?.channel === 'compass:link') {
          links.use(serveLink(ports[0], getLink));
        }
      })
    );
    ds.use(
      listen(worker, 'error', (event: ErrorEvent) => {
        logger.log.error(
          logger.mongoLogId(1_001_000_453),
          'Utilities',
          'Utility worker failed',
          { name, message: errorFromEvent(event).message }
        );
      })
    );
  }

  ds.use(
    listen(target, 'message', (event: MessageEvent) => {
      if (event.source !== target) return;
      const worker = workers.get(event.data?.type);
      worker?.postMessage(event.data, [...event.ports]);
    })
  );

  return ds.move();
}
