import process from 'node:process';

import { listen } from '@mongodb-js/compass-events';
import { serveDataService } from '@mongodb-js/mongodb-data-service/utility';
import { createUtilityLogger } from '../logging.mts';
import type { UtilityParentPort } from '../ipc.mts';
import { currentParentPort, onPort } from '../ipc.mts';

export const name = 'data-service';

/**
 * One process for every `DataService` the renderer creates: each arrives as
 * its own port, and closing the port disconnects it.
 */
export function main(parentPort: UtilityParentPort): Disposable {
  using ds = new DisposableStack();

  ds.use(
    listen(process, 'unhandledRejection', (reason) => {
      throw reason;
    })
  );

  const logger = createUtilityLogger(parentPort, name);
  const served = new Set<Disposable>();
  ds.defer(() => {
    for (const dataService of served) dataService[Symbol.dispose]();
  });

  ds.use(
    onPort(parentPort, (port) => {
      const dataService = serveDataService(port, logger.log.unbound);
      served.add(dataService);
      listen(
        port,
        'close',
        () => {
          served.delete(dataService);
          dataService[Symbol.dispose]();
        },
        { once: true }
      );
    })
  );

  return ds.move();
}

const parentPort = currentParentPort();
if (parentPort) {
  main(parentPort);
}
