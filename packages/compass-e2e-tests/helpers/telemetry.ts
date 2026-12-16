import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { EJSON } from 'bson';
import type { MongoLogEntry } from 'mongodb-log-writer';
import { expect } from 'chai';
import { TEST_COMPASS_WEB } from './compass.ts';
import type { CompassBrowser } from './compass-browser.ts';

export type Telemetry = {
  requests: any[];
  stop: () => Promise<void>;
  pollForEvents?: (browser: CompassBrowser) => Promise<void>;
  events: () => any[];
  key: string;
  screens: () => string[];
};

export type LogEntry = Omit<MongoLogEntry, 'id'> & {
  id: number;
  /** Set on lines written by a utility process */
  utility?: string;
  pid?: number;
};

function startFakeTelemetry(): Promise<Telemetry> {
  let tracking: any[] = [];
  let neverFetched = true;

  const events = (): any[] => {
    if (neverFetched) {
      throw new Error("Don't forget to telemetry.pollForEvents(browser);");
    }
    return tracking;
  };

  return Promise.resolve({
    key: '🔑',
    requests: [],
    stop: async () => {
      // noop
    },
    pollForEvents: async (browser: CompassBrowser): Promise<void> => {
      tracking = await browser.execute(function () {
        const kSandboxLoggingAndTelemetryAccess = Symbol.for(
          '@compass-web-sandbox-logging-and-telemetry-access'
        );
        // Desktop events reach the tests as JSON, which drops undefined
        // properties. Match that so assertions work the same in both.
        return JSON.parse(
          JSON.stringify(
            kSandboxLoggingAndTelemetryAccess in globalThis &&
              (globalThis as any)[kSandboxLoggingAndTelemetryAccess].tracking
          )
        );
      });

      neverFetched = false;
    },
    events,
    screens: (): any[] => {
      return events()
        .filter((entry) => entry.event === 'Screen')
        .map((entry) => entry.properties.name);
    },
  });
}

export async function startTelemetryServer(): Promise<Telemetry> {
  if (TEST_COMPASS_WEB) {
    return startFakeTelemetry();
  }

  const requests: any[] = [];
  const srv = http
    .createServer((req, res) => {
      let body = '';
      req
        .setEncoding('utf8')
        .on('data', (chunk) => {
          body += chunk;
        })
        .on('end', () => {
          requests.push({ req, body: EJSON.parse(body) });
          res.writeHead(200);
          res.end('Ok\n');
        });
    })
    .listen(0);
  await once(srv, 'listening');

  // address() returns either a string or AddressInfo.
  const address = srv.address() as AddressInfo;

  const host = `http://localhost:${address.port}`;
  const key = '🔑';
  process.env.HADRON_METRICS_SEGMENT_API_KEY_OVERRIDE = key;
  process.env.HADRON_METRICS_SEGMENT_HOST_OVERRIDE = host;
  process.env.HADRON_METRICS_SEGMENT_MAX_EVENTS_IN_BATCH = '1';

  async function stop() {
    srv.close();
    await once(srv, 'close');
    delete process.env.HADRON_METRICS_SEGMENT_API_KEY_OVERRIDE;
    delete process.env.HADRON_METRICS_SEGMENT_HOST_OVERRIDE;
    delete process.env.HADRON_METRICS_SEGMENT_MAX_EVENTS_IN_BATCH;
  }

  function events(): any[] {
    return requests.flatMap((req) => req.body.batch);
  }

  function screens(): any[] {
    return events()
      .filter((entry) => entry.event === 'Screen')
      .map((entry) => entry.properties.name);
  }

  return {
    key,
    requests,
    stop,
    events,
    screens,
  };
}

export function deleteCommonVariedProperties(entry: unknown): void {
  expect(entry).to.have.property('connection_id');
  delete (entry as { connection_id: unknown }).connection_id;

  // Device ID is not set in all track events so we delete without asserting.
  delete (entry as { device_id: unknown }).device_id;
}
