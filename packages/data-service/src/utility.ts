import { RpcServer } from '@mongodb-js/compass-events';
import type { RpcPort } from '@mongodb-js/compass-events';
import { DataServiceImpl } from './data-service-impl';
import type { UnboundDataServiceImplLogger } from './logger';
import { FORWARDED_EVENTS, FORWARDED_METHODS } from './rpc-protocol';
import type {
  DataServiceRpcEvents,
  DeviceFlowInformation,
  DataServiceRpcMethods,
  DataServiceState,
} from './rpc-protocol';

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
  let nextReauthenticationId = 0;
  const reauthentications = new Map<number, PromiseWithResolvers<void>>();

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

  const server = RpcServer.create<DataServiceRpcMethods, DataServiceRpcEvents>(
    port,
    {
      ...forwarded,
      async connect(
        {
          connectionOptions,
          notifyDeviceFlow,
          proxyOptions,
          productName,
          productDocsLink,
        },
        signal
      ) {
        if (dataService) {
          throw new Error('The data service is already connected');
        }
        const options = notifyDeviceFlow
          ? {
              ...connectionOptions,
              oidc: {
                ...connectionOptions.oidc,
                notifyDeviceFlow: (information: DeviceFlowInformation) =>
                  server.emit('notifyDeviceFlow', information),
              },
            }
          : connectionOptions;
        const created = new DataServiceImpl(options, logger, proxyOptions);
        dataService = created;
        for (const event of FORWARDED_EVENTS) {
          created.on(event, (...args: unknown[]) => {
            server.emit('stateChanged', stateOf(created));
            (server.emit as (event: string, ...args: unknown[]) => void)(
              event,
              ...args
            );
          });
        }
        dataService.addReauthenticationHandler(() => {
          const id = nextReauthenticationId++;
          const reauthentication = Promise.withResolvers<void>();
          reauthentications.set(id, reauthentication);
          server.emit('reauthenticationRequested', id);
          return reauthentication.promise;
        });
        await dataService.connect({ signal, productName, productDocsLink });
        return stateOf(dataService);
      },
      finishReauthentication(id, error) {
        const reauthentication = reauthentications.get(id);
        reauthentications.delete(id);
        if (error === undefined) reauthentication?.resolve();
        else reauthentication?.reject(error);
      },
    }
  );

  return {
    [Symbol.dispose]() {
      for (const reauthentication of reauthentications.values()) {
        reauthentication.reject(new Error('The data service closed'));
      }
      reauthentications.clear();
      server.dispose();
      void dataService?.disconnect().catch(() => {});
    },
  };
}
