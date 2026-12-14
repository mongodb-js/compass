import { expect } from 'chai';
import { waitUntil } from '@mongodb-js/compass-events';
import { ShellRuntime } from './shell-runtime';

describe('ShellRuntime', function () {
  let renderer: MessagePort;
  let utility: MessagePort;
  let runtime: ShellRuntime;
  let tracked: [string, unknown][];

  beforeEach(function () {
    const channel = new MessageChannel();
    renderer = channel.port1;
    utility = channel.port2;
    tracked = [];
    runtime = new ShellRuntime({
      port: renderer,
      uri: '',
      driverOptions: { productName: 'Compass', productDocsLink: '' },
      cliOptions: { nodb: true },
      telemetry: {
        deviceId: 'test-device',
        track: (event, payload) => tracked.push([event, payload]),
      },
    });
  });

  afterEach(async function () {
    await runtime.terminate();
    renderer.close();
    utility.close();
  });

  it('rejects startup when the utility reports an error', async function () {
    utility.postMessage({ meta: 'error', error: new Error('spawn failed') });
    const error = await runtime
      .waitForRuntimeToBeReady()
      .catch((err: Error) => err);
    expect(error)
      .to.be.instanceOf(Error)
      .with.property('message', 'spawn failed');
  });

  it('rejects startup when the utility process goes away', async function () {
    utility.close();
    const error = await runtime
      .waitForRuntimeToBeReady()
      .catch((err: Error) => err);
    expect(error)
      .to.be.instanceOf(Error)
      .with.property('message', 'The embedded shell utility process went away');
  });

  it('asks the utility to spawn the worker with the device id', async function () {
    const [{ data }] = await waitUntil(
      utility,
      'message',
      ({ data }: MessageEvent) => (data as { meta?: string }).meta === 'spawn'
    );
    expect(data).to.deep.equal({
      meta: 'spawn',
      workerOptions: {},
      deviceId: 'test-device',
    });
  });

  it('tracks the telemetry events the utility reports', async function () {
    const payload = { mongosh_version: '1.0.0', session_id: 'abc' };
    utility.postMessage({
      meta: 'track',
      event: 'Shell New Connection',
      payload,
    });
    await waitUntil(renderer, 'message', () => tracked.length === 1);
    expect(tracked).to.deep.equal([['Shell New Connection', payload]]);
  });

  it('terminates even though startup never finished', async function () {
    utility.close();
    await runtime.terminate();
  });

  it('terminates while the utility never reports ready', async function () {
    const terminateRequest = waitUntil(
      utility,
      'message',
      ({ data }: MessageEvent) =>
        (data as { meta?: string }).meta === 'terminate'
    );
    utility.start();
    await runtime.terminate();
    await terminateRequest;
    const error = await runtime
      .waitForRuntimeToBeReady()
      .catch((err: Error) => err);
    expect(error)
      .to.be.instanceOf(Error)
      .with.property('message', 'Shell runtime terminated');
  });
});
