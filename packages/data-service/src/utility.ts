import { RpcServer } from '@mongodb-js/compass-events';
import type { RpcPort } from '@mongodb-js/compass-events';
import { DataServiceImpl } from './data-service-impl';
import type { UnboundDataServiceImplLogger } from './logger';
import { FORWARDED_METHODS } from './rpc-protocol';
import type { DataServiceRpcMethods, DataServiceState } from './rpc-protocol';

export type { DataServiceRpcMethods } from './rpc-protocol';

function stateOf(dataService: DataServiceImpl): DataServiceState {
  return {
    isConnected: dataService.isConnected(),
    mongoClientConnectionOptions: dataService.getMongoClientConnectionOptions(),
    lastSeenTopology: dataService.getLastSeenTopology(),
    isWritable: dataService.isWritable(),
    csfleMode: dataService.getCSFLEMode(),
  };
}

/**
 * Serves one `DataService` over `port`: the renderer's first call is
 * `connect`, which creates it. Disposing stops serving and disconnects it.
 */
export function serveDataService(
  port: RpcPort,
  logger: UnboundDataServiceImplLogger
): Disposable {
  let dataService: DataServiceImpl | undefined;

  const connected = (): DataServiceImpl => {
    if (!dataService) throw new Error('The data service is not connected');
    return dataService;
  };

  const forwarded = Object.fromEntries(
    FORWARDED_METHODS.map((name) => [
      name,
      (...args: unknown[]) =>
        (connected()[name] as (...args: unknown[]) => unknown)(...args),
    ])
  ) as Pick<DataServiceRpcMethods, (typeof FORWARDED_METHODS)[number]>;

  const server = RpcServer.create<DataServiceRpcMethods>(port, {
    ...forwarded,
    async connect(
      { connectionOptions, proxyOptions, productName, productDocsLink },
      signal
    ) {
      if (dataService) {
        throw new Error('The data service is already connected');
      }
      const connecting = new DataServiceImpl(
        connectionOptions,
        logger,
        proxyOptions
      );
      await connecting.connect({ signal, productName, productDocsLink });
      dataService = connecting;
      return stateOf(dataService);
    },
  });

  return {
    [Symbol.dispose]() {
      server.dispose();
      void dataService?.disconnect().catch(() => {});
    },
  };
}
