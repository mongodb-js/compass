import type * as BSON from 'bson';
import { expect } from 'chai';
import { RpcClient, RpcServer } from '.';

class DuplicateKeyError extends Error {
  name = 'MongoServerError';
  code = 11000;
}

/** Carries a function, which structured clone rejects */
class UncloneableError extends Error {
  callback = () => {};
  constructor(message: string, name: string) {
    super(message);
    this.name = name;
  }
}

type Methods = {
  echo(value: unknown): unknown;
  fail(): never;
  failUncloneable(): never;
  failWithInt32Code(code: number): never;
  waitForAbort(options: { signal: AbortSignal }): Promise<unknown>;
};

type Events = {
  changed(value: unknown): void;
};

describe('rpc', function () {
  // structured-transfer is ESM-only and revives BSON with the ESM build of
  // bson, whose classes differ from the CommonJS build a static import loads
  let bson: typeof BSON;
  let channel: MessageChannel;
  let client: RpcClient<Methods, Events>;
  let server: RpcServer<Events>;
  let serverSignals: AbortSignal[];

  before(async function () {
    bson = await import('bson');
  });

  beforeEach(function () {
    channel = new MessageChannel();
    serverSignals = [];
    server = RpcServer.create<Methods, Events>(channel.port2, {
      echo: (value) => value,
      fail: () => {
        throw new DuplicateKeyError('boom');
      },
      failWithInt32Code: (code) => {
        // As the driver reads a reply with `promoteValues: false`
        throw new (class extends Error {
          name = 'MongoServerError';
          code = new bson.Int32(code);
        })('Search is not enabled');
      },
      failUncloneable: () => {
        throw new UncloneableError('cannot clone', 'MongoNetworkError');
      },
      waitForAbort: ({ signal }) => {
        serverSignals.push(signal);
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      },
    });
    client = RpcClient.create<Methods, Events>(channel.port1);
  });

  afterEach(function () {
    server.dispose();
    client.dispose();
    channel.port2.close();
  });

  it('resolves with the result of an allowed method', async function () {
    expect(await client.call('echo', { a: [1, 'two'] })).to.deep.equal({
      a: [1, 'two'],
    });
  });

  it('rejects methods that are not own properties of the served object', async function () {
    const untyped = client as unknown as RpcClient<
      Record<string, () => unknown>
    >;
    expect(await rejection(untyped.call('toString'))).to.have.property(
      'message',
      'Unknown RPC method: toString'
    );
    expect(await rejection(untyped.call('constructor'))).to.have.property(
      'message',
      'Unknown RPC method: constructor'
    );
  });

  it('revives BSON values in arguments and results', async function () {
    const id = new bson.ObjectId();
    const result = (await client.call('echo', { id })) as { id: unknown };
    expect(result.id).to.be.instanceOf(bson.ObjectId);
    expect(result.id).to.deep.equal(id);
  });

  it("carries the driver's decrypted-field markers both ways", async function () {
    const decryptedKeys = Symbol.for('@@mdb.decryptedKeys');
    const nested = { ssn: '123' };
    const doc = { _id: 1, nested, name: 'x' };
    Object.defineProperty(doc, decryptedKeys, { value: ['name'] });
    Object.defineProperty(nested, decryptedKeys, { value: ['ssn'] });

    const [echoed] = (await client.call('echo', [doc])) as [typeof doc];

    expect(Object.getOwnPropertyDescriptor(echoed, decryptedKeys)).to.include({
      enumerable: false,
    });
    expect(Reflect.get(echoed, decryptedKeys)).to.deep.equal(['name']);
    expect(Reflect.get(echoed.nested, decryptedKeys)).to.deep.equal(['ssn']);
    expect(echoed).to.deep.equal({
      _id: 1,
      nested: { ssn: '123' },
      name: 'x',
    });
  });

  it("rejects with the server error's name and own properties", async function () {
    const error = (await client.call('fail').catch((e: unknown) => e)) as {
      message: string;
      name: string;
      code: number;
    };
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.equal('boom');
    expect(error.name).to.equal('MongoServerError');
    expect(error.code).to.equal(11000);
  });

  it('revives BSON values on a server error', async function () {
    const error = (await client
      .call('failWithInt32Code', 31082)
      .catch((e: unknown) => e)) as { code: unknown };
    expect(error.code).to.be.instanceOf(bson.Int32);
    expect(Number(error.code)).to.equal(31082);
  });

  it('falls back to message and name when the error cannot be cloned', async function () {
    const error = (await client
      .call('failUncloneable')
      .catch((e: unknown) => e)) as Error;
    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.equal('cannot clone');
    expect(error.name).to.equal('MongoNetworkError');
    expect(error).to.not.have.property('callback');
  });

  it('aborts the server-side signal when the client signal aborts', async function () {
    const controller = new AbortController();
    const call = client.call('waitForAbort', { signal: controller.signal });
    await waitFor(() => serverSignals.length === 1);
    controller.abort(new Error('stop'));
    expect(await rejection(call)).to.have.property('message', 'stop');
    expect(serverSignals[0].aborted).to.equal(true);
  });

  it('aborts running calls when the server is disposed', async function () {
    const call = client.call('waitForAbort', {
      signal: new AbortController().signal,
    });
    await waitFor(() => serverSignals.length === 1);
    server[Symbol.dispose]();
    expect(serverSignals[0].aborted).to.equal(true);
    expect(serverSignals[0].reason).to.have.property(
      'message',
      'The RPC server closed'
    );
    client.dispose();
    expect(await rejection(call)).to.have.property(
      'message',
      'The RPC client closed'
    );
  });

  it('rejects pending calls when the client is disposed', async function () {
    const call = client.call('waitForAbort', {
      signal: new AbortController().signal,
    });
    client[Symbol.dispose]();
    expect(await rejection(call)).to.have.property(
      'message',
      'The RPC client closed'
    );
  });

  it('sends message and name when the abort reason cannot be cloned', async function () {
    const controller = new AbortController();
    const call = client.call('waitForAbort', { signal: controller.signal });
    await waitFor(() => serverSignals.length === 1);
    controller.abort(new UncloneableError('stop', 'AbortError'));
    const error = await rejection(call);
    expect(error.message).to.equal('stop');
    expect(error.name).to.equal('AbortError');
    expect(error).to.not.have.property('callback');
  });

  it('sends a DOMException abort reason as an Error of the same name', async function () {
    const controller = new AbortController();
    const call = client.call('waitForAbort', { signal: controller.signal });
    await waitFor(() => serverSignals.length === 1);
    controller.abort();
    await rejection(call);
    await waitFor(() => serverSignals[0].aborted);
    const reason = serverSignals[0].reason as Error;
    expect(reason).to.not.be.instanceOf(DOMException);
    expect(reason).to.be.instanceOf(Error);
    expect(reason.name).to.equal('AbortError');
    expect(reason.message).to.equal('This operation was aborted');
  });

  it('rejects pending calls when the port closes', async function () {
    const call = client.call('waitForAbort', {
      signal: new AbortController().signal,
    });
    await waitFor(() => serverSignals.length === 1);
    channel.port2.close();
    expect(await rejection(call)).to.have.property(
      'message',
      'The RPC port closed'
    );
  });

  it('delivers server events to client listeners until they are removed', async function () {
    const received: unknown[] = [];
    const listener = (value: unknown) => received.push(value);
    client.on('changed', listener);
    const id = new bson.ObjectId();
    server.emit('changed', { id });
    await waitFor(() => received.length === 1);
    expect(received[0])
      .to.have.property('id')
      .that.is.instanceOf(bson.ObjectId);

    client.off('changed', listener);
    server.emit('changed', 'ignored');
    // A round trip on the same port, so the second event has been delivered
    await client.call('echo', null);
    expect(received).to.have.lengthOf(1);
  });
});

async function rejection(promise: Promise<unknown>): Promise<Error> {
  return await promise.then(
    () => {
      throw new Error('Expected the promise to reject');
    },
    (error: Error) => error
  );
}

async function waitFor(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
