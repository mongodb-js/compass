import { expect } from 'chai';
import sinon from 'sinon';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import { RpcClient } from '@mongodb-js/compass-events';
import { serveDataService } from './utility';
import { DataServiceImpl } from './data-service-impl';
import type { DataServiceRpcMethods } from './utility';
import type { DataServiceRpcEvents } from './rpc-protocol';
import type { ConnectionOptions } from './connection-options';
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

describe('serveDataService', function () {
  const cluster = mochaTestServer();
  let channel: MessageChannel;
  let served: Disposable;
  let client: RpcClient<DataServiceRpcMethods, DataServiceRpcEvents>;
  const ns = 'utility-spec.docs';

  beforeEach(function () {
    channel = new MessageChannel();
    served = serveDataService(channel.port2, noopLogger);
    client = RpcClient.create<DataServiceRpcMethods, DataServiceRpcEvents>(
      channel.port1
    );
  });

  afterEach(async function () {
    await client.call('dropDatabase', 'utility-spec').catch(() => {});
    await client.call('disconnect').catch(() => {});
    client.dispose();
    served[Symbol.dispose]();
  });

  async function connect() {
    await client.call('connect', {
      connectionOptions: { connectionString: cluster().connectionString },
    });
  }

  it('rejects calls before connect', async function () {
    const error = await client.call('listDatabases').catch((e: Error) => e);
    expect(error).to.have.property(
      'message',
      'The data service is not connected'
    );
  });

  it('rejects a second connect', async function () {
    await connect();
    const error = await connect().catch((e: Error) => e);
    expect(error).to.have.property(
      'message',
      'The data service is already connected'
    );
  });

  it('allows connecting again after a failed connect', async function () {
    const error = await client
      .call('connect', {
        connectionOptions: {
          connectionString:
            'mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=100',
        },
      })
      .catch((e: Error) => e);
    expect(error).to.have.property('name', 'MongoNetworkError');
    const state = await client.call('connect', {
      connectionOptions: { connectionString: cluster().connectionString },
    });
    expect(state.isConnected).to.equal(true);
  });

  it('runs forwarded methods on the connected data service', async function () {
    await connect();
    await client.call('insertMany', ns, [{ a: 1 }, { a: 2 }], {});
    const docs = await client.call('find', ns, {}, { projection: { _id: 0 } });
    expect(docs).to.deep.equal([{ a: 1 }, { a: 2 }]);
  });

  it('streams cursor documents through the batch generator', async function () {
    await connect();
    await client.call(
      'insertMany',
      ns,
      Array.from({ length: 5 }, (_, a) => ({ a })),
      {}
    );
    const docs = await Array.fromAsync(
      client.iterate(
        'findCursorBatches',
        ns,
        {},
        { batchSize: 2, projection: { _id: 0 } }
      )
    );
    expect(docs).to.deep.equal([0, 1, 2, 3, 4].map((a) => ({ a })));
  });

  it('rejects with the driver error name and code', async function () {
    await connect();
    const error = (await client
      .call('aggregate', ns, [{ $notAStage: {} }])
      .catch((e: unknown) => e)) as { name: string; code: number };
    expect(error).to.have.property('name', 'MongoServerError');
    expect(error.code).to.be.a('number');
  });

  describe('OIDC browser', function () {
    afterEach(function () {
      sinon.restore();
    });

    async function connectAndGetOpenBrowser(oidc?: ConnectionOptions['oidc']) {
      const connectStub = sinon
        .stub(DataServiceImpl.prototype, 'connect')
        .resolves();
      await client.call('connect', {
        connectionOptions: {
          connectionString: cluster().connectionString,
          oidc,
        },
      });
      return (
        connectStub.firstCall.thisValue as DataServiceImpl
      ).getConnectionOptions().oidc?.openBrowser;
    }

    it('asks the renderer to open the default browser', async function () {
      const url = new Promise((resolve) => client.on('openBrowser', resolve));
      const openBrowser = await connectAndGetOpenBrowser();
      expect(openBrowser).to.be.a('function');
      await (openBrowser as (options: { url: string }) => Promise<void>)({
        url: 'http://localhost:27097/redirect',
      });
      expect(await url).to.equal('http://localhost:27097/redirect');
    });

    it('keeps a custom browser command', async function () {
      const openBrowser = await connectAndGetOpenBrowser({
        openBrowser: { command: 'firefox' },
      });
      expect(openBrowser).to.deep.equal({ command: 'firefox' });
    });
  });

  describe('reauthentication', function () {
    let reauthenticate: () => Promise<void>;
    let requestedId: Promise<number>;

    beforeEach(async function () {
      const addReauthenticationHandler = sinon.stub(
        DataServiceImpl.prototype,
        'addReauthenticationHandler'
      );
      requestedId = new Promise((resolve) =>
        client.on('reauthenticationRequested', resolve)
      );
      await connect();
      const [handler] = addReauthenticationHandler.firstCall.args;
      reauthenticate = async () => {
        await handler();
      };
    });

    afterEach(function () {
      sinon.restore();
    });

    it('resolves when the renderer finishes it', async function () {
      const reauthentication = reauthenticate();
      await client.call('finishReauthentication', await requestedId);
      await reauthentication;
    });

    it('rejects with the error the renderer finishes it with', async function () {
      const reauthentication = reauthenticate().catch((e: Error) => e);
      await client.call(
        'finishReauthentication',
        await requestedId,
        new Error('Reauthentication declined')
      );
      const error = await reauthentication;
      expect(error).to.have.property('message', 'Reauthentication declined');
    });

    it('ignores finishing an unknown id', async function () {
      await client.call('finishReauthentication', 99);
    });

    it('rejects a pending reauthentication on dispose', async function () {
      const reauthentication = reauthenticate();
      await requestedId;
      served[Symbol.dispose]();
      const error = await reauthentication.catch((e: Error) => e);
      expect(error).to.have.property('message', 'The data service closed');
    });
  });
});
