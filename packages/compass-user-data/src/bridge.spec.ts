import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { z } from 'zod';
import { createUserDataBridge, ipcUserDataBackend } from './bridge';
import { FsUserDataBackend, handleUserDataRequests } from './fs';
import { UserData } from './user-data';

type Listener = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const schema = z.object({ name: z.string() });
const bridgeKey = 'compassUserData';

describe('user data bridge', function () {
  let basePath: string;
  let listener: Listener;
  let channel: string;

  beforeEach(async function () {
    basePath = await fs.mkdtemp(path.join(os.tmpdir(), 'bridge-user-data'));
    handleUserDataRequests(
      {
        handle(name, handler) {
          channel = name;
          listener = handler;
        },
      },
      new FsUserDataBackend({ basePath })
    );
    Object.assign(globalThis, {
      [bridgeKey]: createUserDataBridge((name, ...args) => {
        expect(name).to.equal(channel);
        return listener({}, ...args);
      }),
    });
  });

  afterEach(async function () {
    delete (globalThis as Record<string, unknown>)[bridgeKey];
    await fs.rm(basePath, { recursive: true });
  });

  it('reads and writes main process storage through the bridge', async function () {
    const userData = new UserData(
      schema,
      'FavoriteQueries',
      ipcUserDataBackend
    );

    expect(await userData.write('a', { name: 'over the bridge' })).to.equal(
      true
    );

    expect(await userData.readAll()).to.deep.equal({
      data: [{ name: 'over the bridge' }],
      errors: [],
    });
    expect(
      await fs.readFile(
        path.join(basePath, 'FavoriteQueries', 'a.json'),
        'utf-8'
      )
    ).to.contain('over the bridge');
  });

  it('rejects calls with arguments main does not accept', async function () {
    const errors = await Promise.all(
      [
        ['get', 'NotAType', 'a'],
        ['get', 'FavoriteQueries', 1],
        ['update', 'FavoriteQueries', 'a', { name: 'x' }],
        ['rename', 'FavoriteQueries', 'a'],
      ].map((args) =>
        listener({}, ...args).then(
          () => undefined,
          (err: Error) => err.message
        )
      )
    );

    expect(errors).to.deep.equal([
      'Invalid UserDataType: NotAType',
      'Invalid user data id: number',
      'Invalid user data data: object',
      'Invalid user data method: rename',
    ]);
  });

  it('fails calls while there is no bridge', async function () {
    delete (globalThis as Record<string, unknown>)[bridgeKey];

    const error = await ipcUserDataBackend
      .list('Users')
      .catch((err: unknown) => err);

    expect(error)
      .to.be.instanceOf(Error)
      .with.property('message', 'User data bridge is not available');
  });
});
