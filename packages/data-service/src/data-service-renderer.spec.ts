import { expect } from 'chai';
import sinon from 'sinon';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import { RpcServer } from '@mongodb-js/compass-events';
import { DataServiceRenderer } from './data-service-renderer';
import { serveDataService } from './utility';
import type { UnboundDataServiceImplLogger } from './logger';
import { mongoLogId } from './logger';
import type {
  DataServiceRpcEvents,
  DataServiceRpcMethods,
  DataServiceState,
} from './rpc-protocol';

const noopLogger: UnboundDataServiceImplLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  mongoLogId,
};

describe('DataServiceRenderer', function () {
  const cluster = mochaTestServer();
  const ns = 'renderer-spec.docs';
  let channel: MessageChannel;
  let served: Disposable;
  let dataService: DataServiceRenderer;

  beforeEach(function () {
    channel = new MessageChannel();
    served = serveDataService(channel.port2, noopLogger);
    dataService = new DataServiceRenderer(channel.port1, {
      connectionString: cluster().connectionString,
    });
  });

  afterEach(async function () {
    if (dataService.isConnected()) {
      await dataService.dropDatabase('renderer-spec');
      await dataService.disconnect();
    }
    served[Symbol.dispose]();
    // An open port with a listener keeps the process, and so mocha, alive
    channel.port1.close();
    channel.port2.close();
  });

  it('answers sync getters from local state before connecting', function () {
    expect(dataService.isConnected()).to.equal(false);
    expect(dataService.getCurrentTopologyType()).to.equal('Unknown');
    expect(dataService.getConnectionString().hosts).to.have.lengthOf(1);
    expect(dataService.getCSFLEMode()).to.equal('unavailable');
  });

  it('lists configured KMS providers without asking the utility', function () {
    const withFLE = new DataServiceRenderer(channel.port1, {
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: { kmsProviders: { local: { key: 'x'.repeat(128) } } },
      },
    });
    expect(withFLE.configuredKMSProviders()).to.deep.equal(['local']);
  });

  it('answers sync getters from the state connect returns', async function () {
    await dataService.connect();
    expect(dataService.isConnected()).to.equal(true);
    expect(dataService.isWritable()).to.equal(true);
    expect(dataService.getCurrentTopologyType()).to.not.equal('Unknown');
    expect(dataService.getMongoClientConnectionOptions())
      .to.have.property('url')
      .that.is.a('string');
  });

  it('forwards async methods to the utility', async function () {
    await dataService.connect();
    await dataService.insertOne(ns, { a: 1 });
    expect(
      await dataService.find(ns, {}, { projection: { _id: 0 } })
    ).to.deep.equal([{ a: 1 }]);
  });

  it('yields cursor documents one at a time', async function () {
    await dataService.connect();
    await dataService.insertMany(
      ns,
      Array.from({ length: 5 }, (_, a) => ({ a }))
    );
    const docs = await Array.fromAsync(
      dataService.findCursor(ns, {}, { batchSize: 2, projection: { _id: 0 } })
    );
    expect(docs).to.deep.equal([0, 1, 2, 3, 4].map((a) => ({ a })));
  });

  it('forwards topology changes from the utility', async function () {
    const listener = sinon.spy();
    dataService.on('topologyDescriptionChanged', listener);
    await dataService.connect();
    expect(listener).to.have.been.called;
    expect(listener.lastCall.args[0].newDescription.type).to.equal(
      dataService.getCurrentTopologyType()
    );
  });

  it('removes a once listener with off', async function () {
    const listener = sinon.spy();
    dataService.once('close', listener);
    dataService.off('close', listener);
    await dataService.connect();
    await dataService.disconnect();
    expect(listener).to.not.have.been.called;
  });

  it('shares one disconnect between repeated calls', async function () {
    const listener = sinon.spy();
    dataService.on('close', listener);
    await dataService.connect();
    await Promise.all([dataService.disconnect(), dataService.disconnect()]);
    await dataService.disconnect();
    expect(listener).to.have.been.calledOnce;
  });

  it('calls a once listener only once', async function () {
    const listener = sinon.spy();
    dataService.once('close', listener);
    await dataService.connect();
    await dataService.disconnect();
    expect(listener).to.have.been.calledOnce;
    expect(dataService.isConnected()).to.equal(false);
  });
});

describe('DataServiceRenderer with a stub utility', function () {
  const state: DataServiceState = {
    isConnected: true,
    mongoClientConnectionOptions: undefined,
    lastSeenTopology: null,
    isWritable: true,
    csfleMode: 'unavailable',
  };
  let channel: MessageChannel;
  let utility: {
    connect: sinon.SinonStub;
    finishReauthentication: sinon.SinonStub;
  };
  let server: RpcServer<DataServiceRpcEvents>;
  let finished: Promise<unknown[]>;

  beforeEach(function () {
    channel = new MessageChannel();
    let resolveFinished: (args: unknown[]) => void;
    finished = new Promise((resolve) => (resolveFinished = resolve));
    utility = {
      connect: sinon.stub().resolves(state),
      finishReauthentication: sinon.stub().callsFake((...args: unknown[]) => {
        resolveFinished(args);
      }),
    };
    server = RpcServer.create<DataServiceRpcMethods, DataServiceRpcEvents>(
      channel.port2,
      utility as unknown as DataServiceRpcMethods
    );
  });

  afterEach(function () {
    server[Symbol.dispose]();
    channel.port1.close();
  });

  it('keeps the device flow callback local and forwards its calls', async function () {
    const notified = Promise.withResolvers<unknown>();
    const notifyDeviceFlow = sinon.spy(notified.resolve);
    const dataService = new DataServiceRenderer(channel.port1, {
      connectionString: 'mongodb://localhost:27017',
      oidc: { notifyDeviceFlow } as Record<string, unknown>,
    });
    await dataService.connect();
    const [params] = utility.connect.firstCall.args;
    expect(params.notifyDeviceFlow).to.equal(true);
    expect(params.connectionOptions.oidc).to.deep.equal({});

    const information = { verificationUrl: 'http://x', userCode: 'abc' };
    server.emit('notifyDeviceFlow', information);
    expect(await notified.promise).to.deep.equal(information);
    expect(notifyDeviceFlow).to.have.been.calledOnce;
  });

  it('opens the browser from the renderer when the utility asks', async function () {
    const opened = Promise.withResolvers<unknown[]>();
    const globals = globalThis as { window?: unknown };
    const originalWindow = globals.window;
    globals.window = {
      open: (...args: unknown[]) => opened.resolve(args),
    };
    try {
      await new DataServiceRenderer(channel.port1, {
        connectionString: 'mongodb://localhost:27017',
      }).connect();
      server.emit('openBrowser', 'http://localhost:27097/redirect');
      expect(await opened.promise).to.deep.equal([
        'http://localhost:27097/redirect',
        '_blank',
      ]);
    } finally {
      globals.window = originalWindow;
    }
  });

  it('updates state before calling listeners of a forwarded event', async function () {
    const dataService = new DataServiceRenderer(channel.port1, {
      connectionString: 'mongodb://localhost:27017',
    });
    const seen = new Promise<boolean>((resolve) => {
      dataService.on('connectionInfoSecretsChanged', () =>
        resolve(dataService.isWritable())
      );
    });
    expect(dataService.isWritable()).to.equal(false);
    server.emit('stateChanged', state);
    server.emit('connectionInfoSecretsChanged');
    expect(await seen).to.equal(true);
  });

  it('finishes reauthentication after running every handler', async function () {
    const dataService = new DataServiceRenderer(channel.port1, {
      connectionString: 'mongodb://localhost:27017',
    });
    const first = sinon.stub().resolves();
    const second = sinon.stub().resolves();
    dataService.addReauthenticationHandler(first);
    dataService.addReauthenticationHandler(second);
    server.emit('reauthenticationRequested', 7);
    expect(await finished).to.deep.equal([7, undefined]);
    expect(first).to.have.been.calledBefore(second);
  });

  it('finishes reauthentication with the handler error', async function () {
    const dataService = new DataServiceRenderer(channel.port1, {
      connectionString: 'mongodb://localhost:27017',
    });
    dataService.addReauthenticationHandler(() =>
      Promise.reject(new Error('Reauthentication declined'))
    );
    server.emit('reauthenticationRequested', 3);
    const [id, error] = await finished;
    expect(id).to.equal(3);
    expect(error).to.have.property('message', 'Reauthentication declined');
  });
});
