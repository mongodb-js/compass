import type {
  ConnectionInfoRef,
  DataService,
} from '@mongodb-js/compass-connections/provider';
import type { TrackFunction } from '@mongodb-js/compass-telemetry/provider';
import { openUtilityPort } from '@mongodb-js/compass-events';
import { ShellRuntime } from './shell-runtime';

export function createWorkerRuntime(
  dataService: DataService,
  track: TrackFunction,
  connectionInfo: ConnectionInfoRef,
  deviceId: string
): ShellRuntime {
  const {
    url: driverUrl,
    options: driverOptions,
    // Not really provided by dataService, used only for testing purposes
    cliOptions,
  } = {
    cliOptions: {},
    url: '',
    ...dataService.getMongoClientConnectionOptions(),
  };

  if (!driverOptions) {
    throw new Error(
      'Expected getMongoClientConnectionOptions to return connection options'
    );
  }

  return new ShellRuntime({
    port: openUtilityPort('embedded-shell'),
    uri: driverUrl,
    driverOptions,
    cliOptions: cliOptions ?? {},
    workerOptions: { name: 'Compass Shell Worker' },
    telemetry: {
      deviceId,
      // Always tracked here: Compass's track checks whether telemetry is on
      track: (event, payload) => track(event, payload, connectionInfo.current),
    },
  });
}
