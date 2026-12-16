import { expect } from 'chai';
import { mochaTestServer } from '@mongodb-js/compass-test-server';
import { RpcClient } from '@mongodb-js/compass-events';
import { serveDataService } from './utility';
import type { DataServiceRpcMethods } from './utility';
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
  let client: RpcClient<DataServiceRpcMethods>;
  const ns = 'utility-spec.docs';

  beforeEach(function () {
    channel = new MessageChannel();
    served = serveDataService(channel.port2, noopLogger);
    client = RpcClient.create<DataServiceRpcMethods>(channel.port1);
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
});
