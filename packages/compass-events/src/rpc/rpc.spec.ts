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

  it('revives Binary values with the buffer type bson creates locally', async function () {
    const binary = new bson.Binary(Buffer.from('abcd'));
    const result = (await client.call('echo', binary)) as BSON.Binary;
    expect(result.buffer).to.be.instanceOf(Buffer);
    expect(result.toString('hex')).to.equal(binary.toString('hex'));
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
    await waitFor(() => serverSignals[0].aborted);
    expect(serverSignals[0].reason).to.have.property('message', 'stop');
  });

  it('rejects an aborted call without waiting for the server', async function () {
    server.dispose();
    const controller = new AbortController();
    const call = client.call('echo', { signal: controller.signal });
    controller.abort(new Error('timed out'));
    expect(await rejection(call)).to.have.property('message', 'timed out');
  });

  it('rejects a call whose signal is already aborted', async function () {
    const call = client.call('echo', {
      signal: AbortSignal.abort(new Error('already aborted')),
    });
    expect(await rejection(call)).to.have.property(
      'message',
      'already aborted'
    );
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

  it('rejects pending and later calls when the server is disposed', async function () {
    const pending = client.call('waitForAbort', {
      signal: new AbortController().signal,
    });
    await waitFor(() => serverSignals.length === 1);
    server[Symbol.dispose]();
    expect(await rejection(pending)).to.have.property(
      'message',
      'The RPC server closed'
    );
    expect(await rejection(client.call('echo', 1))).to.have.property(
      'message',
      'The RPC server closed'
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
    await rejection(call);
    await waitFor(() => serverSignals[0].aborted);
    const reason = serverSignals[0].reason as Error;
    expect(reason.message).to.equal('stop');
    expect(reason.name).to.equal('AbortError');
    expect(reason).to.not.have.property('callback');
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

class CursorKilledError extends Error {
  code = 237;
}

type GeneratorMethods = {
  numbers(count: number, batchSize: number): AsyncGenerator<number[]>;
  failsMidway(): AsyncGenerator<number[]>;
  failsToStart(): AsyncGenerator<number[]>;
  notAGenerator(): AsyncGenerator<number[]>;
  cursorLike(): AsyncGenerator<number[]>;
  ignoresAbort(): AsyncGenerator<number[]>;
  untilAborted(options: { signal: AbortSignal }): AsyncGenerator<number[]>;
};

describe('rpc generators', function () {
  let channel: MessageChannel;
  let client: RpcClient<GeneratorMethods>;
  let server: RpcServer;
  let batchesPulled: number;
  let started: number;
  let closed: number;

  beforeEach(function () {
    channel = new MessageChannel();
    batchesPulled = 0;
    started = 0;
    closed = 0;
    /* eslint-disable @typescript-eslint/require-await -- these stand in for
       cursors, which yield batches without a real network round trip */
    server = RpcServer.create<GeneratorMethods>(channel.port2, {
      async *numbers(count, batchSize) {
        started++;
        try {
          for (let start = 0; start < count; start += batchSize) {
            batchesPulled++;
            yield Array.from(
              { length: Math.min(batchSize, count - start) },
              (_, i) => start + i
            );
          }
        } finally {
          closed++;
        }
      },
      async *failsMidway() {
        yield [1];
        throw new CursorKilledError('cursor killed');
      },
      failsToStart() {
        throw new Error('cannot start');
      },
      notAGenerator() {
        return 1 as unknown as AsyncGenerator<number[]>;
      },
      cursorLike() {
        // Like a driver cursor: iterable, with `next` but no `return`
        const cursor = {
          next: () => Promise.resolve({ value: [1], done: false }),
          [Symbol.asyncIterator]: () => cursor,
        };
        return cursor as unknown as AsyncGenerator<number[]>;
      },
      async *ignoresAbort() {
        yield [1];
        await new Promise(() => {});
      },
      async *untilAborted({ signal }) {
        try {
          yield [1];
          await new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason));
          });
        } finally {
          closed++;
        }
      },
    });
    /* eslint-enable @typescript-eslint/require-await */
    client = RpcClient.create<GeneratorMethods>(channel.port1);
  });

  afterEach(function () {
    server.dispose();
    client.dispose();
    channel.port2.close();
  });

  it('yields items one at a time, pulling one batch per round trip', async function () {
    const numbers = client.iterate('numbers', 5, 2);
    expect(await numbers.next()).to.deep.equal({ value: 0, done: false });
    expect(batchesPulled).to.equal(1);
    expect(await numbers.next()).to.deep.equal({ value: 1, done: false });
    expect(batchesPulled).to.equal(1);
    expect(await Array.fromAsync(numbers)).to.deep.equal([2, 3, 4]);
    expect(batchesPulled).to.equal(3);
    expect(closed).to.equal(1);
  });

  it('reports a failed start on the first next', async function () {
    const numbers = client.iterate('failsToStart');
    expect(await rejection(numbers.next())).to.have.property(
      'message',
      'cannot start'
    );
  });

  it('rejects methods that do not return an async generator', async function () {
    expect(
      await rejection(client.iterate('notAGenerator').next())
    ).to.have.property(
      'message',
      'RPC method notAGenerator does not return an async generator'
    );
  });

  it('rejects methods that return an iterator without return and throw', async function () {
    expect(
      await rejection(client.iterate('cursorLike').next())
    ).to.have.property(
      'message',
      'RPC method cursorLike does not return an async generator'
    );
  });

  it('rejects methods that are not own properties of the served object', async function () {
    const untyped = client as unknown as RpcClient<
      Record<string, () => AsyncGenerator<unknown[]>>
    >;
    expect(
      await rejection(untyped.iterate('constructor').next())
    ).to.have.property('message', 'Unknown RPC method: constructor');
  });

  it('rejects next with the error the server-side generator throws', async function () {
    const numbers = client.iterate('failsMidway');
    expect(await numbers.next()).to.deep.equal({ value: 1, done: false });
    const error = await rejection(numbers.next());
    expect(error).to.have.property('message', 'cursor killed');
    expect(error).to.have.property('code', 237);
  });

  it('closes the server-side generator on return in the middle of a batch', async function () {
    const numbers = client.iterate('numbers', 10, 5);
    expect(await numbers.next()).to.deep.equal({ value: 0, done: false });
    expect(await numbers.return(undefined)).to.deep.equal({
      value: undefined,
      done: true,
    });
    expect(closed).to.equal(1);
  });

  it('closes the server-side generator on Symbol.asyncDispose', async function () {
    const numbers = client.iterate('numbers', 10, 5);
    await numbers.next();
    await numbers[Symbol.asyncDispose]();
    expect(closed).to.equal(1);
  });

  it('does not start the server-side generator before the first next', async function () {
    const numbers = client.iterate('numbers', 10, 5);
    await numbers.return(undefined);
    expect(await client.iterate('numbers', 1, 1).next()).to.deep.equal({
      value: 0,
      done: false,
    });
    expect(started).to.equal(1);
  });

  it('closes the server-side generator when the loop breaks', async function () {
    const seen: number[] = [];
    for await (const value of client.iterate('numbers', 10, 5)) {
      seen.push(value);
      break;
    }
    expect(seen).to.deep.equal([0]);
    expect(closed).to.equal(1);
  });

  it('closes the server-side generator on throw and rejects with the error', async function () {
    const numbers = client.iterate('numbers', 10, 5);
    await numbers.next();
    expect(await rejection(numbers.throw(new Error('stop')))).to.have.property(
      'message',
      'stop'
    );
    expect(closed).to.equal(1);
  });

  it('aborts the server-side generator when the client signal aborts', async function () {
    const controller = new AbortController();
    const values = client.iterate('untilAborted', {
      signal: controller.signal,
    });
    expect(await values.next()).to.deep.equal({ value: 1, done: false });
    const next = values.next();
    controller.abort(new Error('cancelled'));
    expect(await rejection(next)).to.have.property('message', 'cancelled');
    expect(closed).to.equal(1);
  });

  it('rejects a pending next when the client is disposed', async function () {
    const values = client.iterate('untilAborted', {
      signal: new AbortController().signal,
    });
    await values.next();
    const next = values.next();
    client[Symbol.dispose]();
    expect(await rejection(next)).to.have.property(
      'message',
      'The RPC client closed'
    );
  });

  it('rejects a pending next when the port closes', async function () {
    const values = client.iterate('untilAborted', {
      signal: new AbortController().signal,
    });
    await values.next();
    const next = values.next();
    channel.port2.close();
    expect(await rejection(next)).to.have.property(
      'message',
      'The RPC port closed'
    );
  });

  it('rejects a pending next when the server is disposed', async function () {
    const values = client.iterate('ignoresAbort');
    await values.next();
    const next = values.next();
    server[Symbol.dispose]();
    expect(await rejection(next)).to.have.property(
      'message',
      'The RPC server closed'
    );
  });

  it('closes open generators when the server is disposed', async function () {
    const numbers = client.iterate('numbers', 10, 5);
    await numbers.next();
    server[Symbol.dispose]();
    await waitFor(() => closed === 1);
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
