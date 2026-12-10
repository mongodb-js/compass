import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { z, ZodError } from 'zod';
import { FsUserDataBackend } from './fs';
import { UserData } from './user-data';

const schema = z.object({
  name: z.string(),
  count: z.number().default(0),
});

const id = '9f8b2c3e-1d4a-4b5c-8e6f-7a8b9c0d1e2f';

describe('FsUserDataBackend', function () {
  let basePath: string;
  let backend: FsUserDataBackend;

  beforeEach(async function () {
    basePath = await fs.mkdtemp(path.join(os.tmpdir(), 'fs-user-data'));
    backend = new FsUserDataBackend({ basePath });
  });

  afterEach(async function () {
    await fs.rm(basePath, { recursive: true });
  });

  it('lists nothing for a type that was never written', async function () {
    expect(await backend.list('RecentQueries')).to.deep.equal([]);
  });

  it('stores the data as the document file', async function () {
    await backend.update('RecentQueries', id, '{"name":"a"}');

    expect(
      await fs.readFile(
        path.join(basePath, 'RecentQueries', `${id}.json`),
        'utf-8'
      )
    ).to.equal('{"name":"a"}');
    expect(await backend.get('RecentQueries', id)).to.equal('{"name":"a"}');
  });

  it('reads a document that does not exist as undefined', async function () {
    expect(await backend.get('RecentQueries', id)).to.equal(undefined);
  });

  it('lists every document of a type', async function () {
    await backend.update('SavedPipelines', id, '1');
    await backend.update('SavedPipelines', 'other', '2');

    expect((await backend.list('SavedPipelines')).sort()).to.deep.equal([
      '1',
      '2',
    ]);
  });

  it('skips entries in a type folder that are not readable documents', async function () {
    await backend.update('SavedPipelines', id, '1');
    await fs.writeFile(path.join(basePath, 'SavedPipelines', 'notes.txt'), 'x');
    await fs.mkdir(path.join(basePath, 'SavedPipelines', 'folder.json'));

    expect(await backend.list('SavedPipelines')).to.deep.equal(['1']);
  });

  it('deletes a document', async function () {
    await backend.update('RecentQueries', id, '1');

    await backend.delete('RecentQueries', id);

    expect(await backend.get('RecentQueries', id)).to.equal(undefined);
  });

  it('deletes a document that does not exist without failing', async function () {
    await backend.delete('RecentQueries', id);

    expect(await backend.list('RecentQueries')).to.deep.equal([]);
  });

  it('rejects an id that would leave the type folder', async function () {
    const error = await backend
      .update('RecentQueries', '../Connections/x', '1')
      .catch((err: unknown) => err);

    expect(error)
      .to.be.instanceOf(Error)
      .with.property('message', 'Invalid user data id: ../Connections/x');
    expect(await fs.readdir(basePath)).to.deep.equal([]);
  });
});

describe('UserData with the fs backend', function () {
  let basePath: string;
  let userData: UserData<typeof schema, 'FavoriteQueries'>;

  beforeEach(async function () {
    basePath = await fs.mkdtemp(path.join(os.tmpdir(), 'fs-user-data'));
    userData = new UserData(
      schema,
      'FavoriteQueries',
      new FsUserDataBackend({ basePath })
    );
  });

  afterEach(async function () {
    await fs.rm(basePath, { recursive: true });
  });

  it('reads back what it writes', async function () {
    expect(await userData.write(id, { name: 'a' })).to.equal(true);

    expect(await userData.readOne(id)).to.deep.equal({ name: 'a', count: 0 });
    expect(await userData.readAll()).to.deep.equal({
      data: [{ name: 'a', count: 0 }],
      errors: [],
    });
  });

  it('reads documents in the layout Compass has always written', async function () {
    await fs.mkdir(path.join(basePath, 'FavoriteQueries'));
    await fs.writeFile(
      path.join(basePath, 'FavoriteQueries', `${id}.json`),
      JSON.stringify({ name: 'saved before' }, null, 2)
    );

    expect(await userData.readOne(id)).to.deep.equal({
      name: 'saved before',
      count: 0,
    });
  });

  it('merges attributes into the stored document', async function () {
    await userData.write(id, { name: 'a', count: 1 });

    expect(await userData.updateAttributes(id, { count: 2 })).to.equal(true);

    expect(await userData.readOne(id)).to.deep.equal({ name: 'a', count: 2 });
  });

  it('removes a deleted document', async function () {
    await userData.write(id, { name: 'a' });

    expect(await userData.delete(id)).to.equal(true);

    expect(await userData.readAll()).to.deep.equal({ data: [], errors: [] });
  });

  it('reads a missing document as undefined even when errors are not ignored', async function () {
    expect(await userData.readOne(id, { ignoreErrors: false })).to.equal(
      undefined
    );
  });

  it('throws for an invalid document when errors are not ignored', async function () {
    await fs.mkdir(path.join(basePath, 'FavoriteQueries'));
    await fs.writeFile(
      path.join(basePath, 'FavoriteQueries', `${id}.json`),
      '{"name":1}'
    );

    const error = await userData
      .readOne(id, { ignoreErrors: false })
      .catch((err: unknown) => err);

    expect(error).to.be.instanceOf(ZodError);
  });

  it('reports each invalid document when reading all', async function () {
    await userData.write(id, { name: 'a' });
    await fs.writeFile(
      path.join(basePath, 'FavoriteQueries', 'broken.json'),
      '{'
    );

    const { data, errors } = await userData.readAll();

    expect(data).to.deep.equal([{ name: 'a', count: 0 }]);
    expect(errors).to.have.lengthOf(1);
    expect(errors[0]).to.be.instanceOf(SyntaxError);
  });

  it('keeps user-scoped data in the General file', async function () {
    const preferences = new UserData(
      schema,
      'AppPreferences',
      new FsUserDataBackend({ basePath })
    );

    expect(await preferences.readOne({ ignoreErrors: false })).to.equal(
      undefined
    );
    expect(await preferences.write({ name: 'prefs' })).to.equal(true);

    expect(
      await fs.readFile(
        path.join(basePath, 'AppPreferences', 'General.json'),
        'utf-8'
      )
    ).to.equal(JSON.stringify({ name: 'prefs' }, null, 2));
    expect(await preferences.readAll()).to.deep.equal({
      data: [{ name: 'prefs', count: 0 }],
      errors: [],
    });
  });
});
