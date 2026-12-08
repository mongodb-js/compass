import { expect } from 'chai';
import sinon from 'sinon';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import { DataServiceRenderer } from './data-service-renderer';
import { serveDataService } from './utility';
import type { UnboundDataServiceImplLogger } from './logger';
import { mongoLogId } from './logger';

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
