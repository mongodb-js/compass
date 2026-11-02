import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { z, type ZodError } from 'zod';
import sinon from 'sinon';
import {
  FileUserData,
  AtlasUserData,
  type FileUserDataOptions,
  type UserDataType,
} from './user-data';

type ValidatorOptions = {
  allowUnknownProps?: boolean;
};
const getTestSchema = (
  options: ValidatorOptions = {
    allowUnknownProps: false,
  }
) => {
  const validator = z.object({
    name: z.string().default('Compass'),
    hasDarkMode: z.boolean().default(true),
    hasWebSupport: z.boolean().default(false),
    ctimeMs: z.number().optional(),
  });

  if (options.allowUnknownProps) {
    return validator.loose();
  }

  return validator;
};

const defaultValues = () => getTestSchema().parse({});
const dataType = 'RecentQueries';

function captureLogMessages() {
  const messages: string[] = [];
  const onLog = ({ line }: { line: string }) => {
    messages.push((JSON.parse(line) as { msg: string }).msg);
  };
  process.on('compass:log', onLog);
  return {
    messages,
    stop: () => {
      process.off('compass:log', onLog);
    },
  };
}

describe('user-data', function () {
  let tmpDir: string;

  beforeEach(async function () {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-data-tests'));
  });

  afterEach(async function () {
    await fs.rm(tmpDir, { recursive: true });
  });

  const getUserData = (
    userDataOpts: Partial<
      FileUserDataOptions<z.input<ReturnType<typeof getTestSchema>>>
    > = {},
    validatorOpts: ValidatorOptions = {}
  ) => {
    return new FileUserData(getTestSchema(validatorOpts), dataType, {
      basePath: tmpDir,
      ...userDataOpts,
    });
  };

  const writeFileToStorage = async (filepath: string, contents: string) => {
    const absolutePath = path.join(tmpDir, dataType, filepath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, contents, 'utf-8');
  };

  context('UserData.readAll', function () {
    it('reads all files from the folder with defaults', async function () {
      await Promise.all(
        [
          ['data1.json', JSON.stringify({ name: 'VSCode' })],
          ['data2.json', JSON.stringify({ name: 'Mongosh' })],
        ].map(([filepath, data]) => writeFileToStorage(filepath, data))
      );

      const result = await getUserData().readAll();
      result.data.sort((first, second) =>
        first.name.localeCompare(second.name)
      );
      expect(result.data).to.deep.equal([
        {
          ...defaultValues(),
          name: 'Mongosh',
        },
        {
          ...defaultValues(),
          name: 'VSCode',
        },
      ]);
    });

    it('ignores parse errors', async function () {
      await Promise.all(
        [
          ['data1.json', '{ a: }'],
          ['data2.json', '{ a: }'],
        ].map(([filepath, data]) => writeFileToStorage(filepath, data))
      );

      const result = await getUserData().readAll({
        ignoreErrors: true,
      });
      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(0);
    });

    it('throws parse errors', async function () {
      await Promise.all(
        [
          ['data1.json', '{ a: }'],
          ['data2.json', '{ a: }'],
        ].map(([filepath, data]) => writeFileToStorage(filepath, data))
      );

      const result = await getUserData().readAll({
        ignoreErrors: false,
      });
      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(2);
    });

    it('ignores entries that are not a record file', async function () {
      await Promise.all(
        [
          ['data1.json', JSON.stringify({ name: 'VSCode' })],
          // A complete copy of a record under a name write-file-atomic could
          // leave behind after a crash, and a file that is not a record at all.
          ['data1.json.123456789', JSON.stringify({ name: 'VSCode' })],
          ['.DS_Store', 'not a record'],
        ].map(([filepath, data]) => writeFileToStorage(filepath, data))
      );

      const result = await getUserData().readAll();

      expect(result.data).to.deep.equal([
        { ...defaultValues(), name: 'VSCode' },
      ]);
    });
  });

  context('UserData.readOne', function () {
    it('throws if the file does not exist', async function () {
      try {
        await getUserData().readOne('something.json', {
          ignoreErrors: false,
        });
        expect.fail('Failed to read the file');
      } catch (e) {
        expect(e).to.be.an.instanceOf(Error);
        expect((e as any).code).to.equal('ENOENT');
      }
    });

    it('reads the file with default values', async function () {
      await Promise.all(
        [
          ['data1.json', JSON.stringify({ name: 'Compass' })],
          ['data2.json', JSON.stringify({ name: 'Mongosh' })],
        ].map(([filepath, data]) => writeFileToStorage(filepath, data))
      );

      const userData = getUserData();

      {
        const data = await userData.readOne('data1');
        expect(data).to.deep.equal({ ...defaultValues(), name: 'Compass' });
      }

      {
        const data = await userData.readOne('data2');
        expect(data).to.deep.equal({ ...defaultValues(), name: 'Mongosh' });
      }
    });

    it('ignores read error', async function () {
      const result = await getUserData().readOne('something', {
        ignoreErrors: true,
      });
      expect(result).to.be.undefined;
    });

    it('throws read error', async function () {
      const storage = getUserData();
      try {
        await storage.readOne('something.json', {
          ignoreErrors: false,
        });
        expect.fail('missed exception');
      } catch (e) {
        expect((e as any).code).to.equal('ENOENT');
      }
    });

    it('does not report a missing record as an error by default', async function () {
      const logged = captureLogMessages();

      try {
        expect(await getUserData().readOne('something')).to.be.undefined;
        expect(logged.messages).to.deep.equal([]);
      } finally {
        logged.stop();
      }
    });

    it('still reports a file that is there but cannot be parsed', async function () {
      await writeFileToStorage('data.json', '{a: b}');
      const logged = captureLogMessages();

      try {
        const result = await getUserData().readOne('data', {
          ignoreErrors: true,
        });

        expect(result).to.be.undefined;
        expect(logged.messages).to.deep.equal(['Error parsing data']);
      } finally {
        logged.stop();
      }
    });

    it('ignores parse error', async function () {
      await writeFileToStorage('data.json', '{a: b}');
      const result = await getUserData().readOne('data', {
        ignoreErrors: true,
      });
      expect(result).to.be.undefined;
    });

    it('throws parse errors', async function () {
      await writeFileToStorage('data.json', '{a: b}');

      const storage = getUserData();
      try {
        await storage.readOne('data', {
          ignoreErrors: false,
        });
        expect.fail('missed exception');
      } catch (e) {
        expect((e as Error).message).to.match(
          /Unexpected token|Expected property name or/
        ); // Node.js 18 vs 20
      }
    });

    it('throws if data is parsable, but invalid', async function () {
      await writeFileToStorage(
        'data.json',
        JSON.stringify({
          name: 'Compass',
          hasDarkMode: 'something',
        })
      );

      try {
        await getUserData().readOne('data', {
          ignoreErrors: false,
        });
        expect.fail('missed exception');
      } catch (e) {
        const errors = (e as ZodError).issues;
        expect(errors[0].message).to.contain(
          'expected boolean, received string'
        );
      }
    });

    it('strips off unknown props that are unknown to validator by default', async function () {
      await writeFileToStorage(
        'data.json',
        JSON.stringify({
          name: 'Mongosh',
          company: 'MongoDB',
        })
      );

      const data = await getUserData().readOne('data', {
        ignoreErrors: false,
      });

      expect(data).to.deep.equal({
        ...defaultValues(),
        name: 'Mongosh',
      });
    });

    it('does not strip off unknown props that are unknown to validator when specified', async function () {
      await writeFileToStorage(
        'data.json',
        JSON.stringify({
          name: 'Mongosh',
          company: 'MongoDB',
        })
      );

      const data = await getUserData(
        {},
        {
          allowUnknownProps: true,
        }
      ).readOne('data', {
        ignoreErrors: false,
      });

      expect(data).to.deep.equal({
        ...defaultValues(),
        name: 'Mongosh',
        company: 'MongoDB',
      });
    });
  });

  context('UserData.write', function () {
    it('writes file to the storage with content', async function () {
      const userData = getUserData();
      await userData.write('data', { name: 'VSCode' });

      const data = await userData.readOne('data');
      expect(data).to.deep.equal({ ...defaultValues(), name: 'VSCode' });
    });
  });

  context('UserData.delete', function () {
    it('deletes a file', async function () {
      const userData = getUserData();

      const fileId = 'data';
      const absolutePath = path.join(tmpDir, dataType, `${fileId}.json`);

      await userData.write(fileId, { name: 'Compass' });

      // verify file exists in fs
      await fs.access(absolutePath);

      const isDeleted = await userData.delete(fileId);
      expect(isDeleted).to.be.true;

      try {
        await fs.access(absolutePath);
        expect.fail('missed exception');
      } catch (error) {
        expect((error as any).code).to.equal('ENOENT');
      }
    });
  });

  context('UserData.serialization', function () {
    it('supports custom serializer', async function () {
      const data = {
        name: 'Serializer',
      };

      const userData = getUserData({
        serialize: (x) => {
          expect(x).to.deep.equal(data);
          return JSON.stringify(x);
        },
      });

      await userData.write('serialized', data);

      const absolutePath = path.join(tmpDir, dataType, 'serialized.json');

      const writtenData = JSON.parse(
        (await fs.readFile(absolutePath)).toString()
      );
      expect(writtenData).to.deep.equal(data);
    });

    it('supports custom deserializer', async function () {
      const userData = getUserData({
        deserialize: (x) => {
          expect(x).to.equal('{}');
          return JSON.parse(x);
        },
      });

      const fileId = 'deserialized';

      await writeFileToStorage(`${fileId}.json`, '{}');

      const data = await userData.readOne(fileId);
      expect(data).to.deep.equal({
        ...defaultValues(),
        ...data,
      });
    });
  });

  context('FileUserData.migrateFromOldFolder', function () {
    it('migrates data from old folder to new folder', async function () {
      // Create FileUserData with old type name and write data
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldUserData = new FileUserData(getTestSchema(), 'RecentQueries', {
        basePath: tmpDir,
      });

      await oldUserData.write('test-file', { name: 'Old Data' });

      // Verify old data exists
      const oldData = await oldUserData.readOne('test-file');
      expect(oldData).to.deep.equal({
        ...defaultValues(),
        name: 'Old Data',
      });

      // Create new FileUserData with new type name
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const newUserData = new FileUserData(getTestSchema(), 'FavoriteQueries', {
        basePath: tmpDir,
      });

      // Perform migration
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const migrated = await (newUserData as any).migrateFromOldFolder(
        'RecentQueries'
      );
      expect(migrated).to.be.true;

      // Verify data is now accessible from new folder
      const newData = await newUserData.readOne('test-file');
      expect(newData).to.deep.equal({
        ...defaultValues(),
        name: 'Old Data',
      });

      // Verify old folder no longer exists by checking filesystem directly
      const oldFolderPath = path.join(tmpDir, 'RecentQueries');
      try {
        await fs.access(oldFolderPath);
        expect.fail('Old folder should not exist');
      } catch (error) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((error as any).code).to.equal('ENOENT');
      }
    });

    it('returns false when old folder does not exist', async function () {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userData = new FileUserData(getTestSchema(), 'FavoriteQueries', {
        basePath: tmpDir,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const migrated = await (userData as any).migrateFromOldFolder(
        'nonExistentFolder'
      );
      expect(migrated).to.be.false;
    });

    it('returns false when new folder already exists', async function () {
      // Create data in both old and new folders
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldUserData = new FileUserData(getTestSchema(), 'RecentQueries', {
        basePath: tmpDir,
      });
      await oldUserData.write('old-file', { name: 'Old Data' });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const newUserData = new FileUserData(getTestSchema(), 'FavoriteQueries', {
        basePath: tmpDir,
      });
      await newUserData.write('new-file', { name: 'New Data' });

      // Attempt migration - should return false because new folder exists
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const migrated = await (newUserData as any).migrateFromOldFolder(
        'RecentQueries'
      );
      expect(migrated).to.be.false;

      // Verify both folders still have their data
      const oldData = await oldUserData.readOne('old-file');
      expect(oldData?.name).to.equal('Old Data');

      const newData = await newUserData.readOne('new-file');
      expect(newData?.name).to.equal('New Data');
    });

    it('returns false when old and new names are the same', async function () {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const userData = new FileUserData(getTestSchema(), 'RecentQueries', {
        basePath: tmpDir,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const migrated = await (userData as any).migrateFromOldFolder(
        'RecentQueries'
      );
      expect(migrated).to.be.false;
    });

    it('handles migration idempotently', async function () {
      // Create data in old folder
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldUserData = new FileUserData(getTestSchema(), 'RecentQueries', {
        basePath: tmpDir,
      });
      await oldUserData.write('test-file', { name: 'Migrated Data' });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const newUserData = new FileUserData(getTestSchema(), 'FavoriteQueries', {
        basePath: tmpDir,
      });

      // First migration should succeed
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const firstMigration = await (newUserData as any).migrateFromOldFolder(
        'RecentQueries'
      );
      expect(firstMigration).to.be.true;

      // Second migration attempt should return false (old folder doesn't exist)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const secondMigration = await (newUserData as any).migrateFromOldFolder(
        'RecentQueries'
      );
      expect(secondMigration).to.be.false;

      // Data should still be accessible
      const data = await newUserData.readOne('test-file');
      expect(data?.name).to.equal('Migrated Data');
    });
  });
});

describe('AtlasUserData', function () {
  let sandbox: sinon.SinonSandbox;
  let atlasServiceStub: {
    userDataEndpoint: sinon.SinonStub;
    userScopedUserDataEndpoint: sinon.SinonStub;
    authenticatedFetch: sinon.SinonStub;
  };

  beforeEach(function () {
    sandbox = sinon.createSandbox();
    atlasServiceStub = {
      userDataEndpoint: sandbox.stub(),
      userScopedUserDataEndpoint: sandbox.stub(),
      authenticatedFetch: sandbox.stub(),
    };
  });

  afterEach(function () {
    sandbox.restore();
  });

  const getAtlasUserData = <Type extends UserDataType = 'FavoriteQueries'>(
    validatorOpts: ValidatorOptions = {},
    orgId = 'test-org',
    projectId = 'test-proj',
    type: Type = 'FavoriteQueries' as Type
  ) => {
    return new AtlasUserData(getTestSchema(validatorOpts), type, {
      orgId,
      projectId,
      atlasService: atlasServiceStub,
    });
  };

  const mockResponse = (data: unknown, ok = true, status = 200) => {
    return {
      ok,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      json: () => Promise.resolve(data),
    };
  };

  context('AtlasUserData.write', function () {
    it('writes data successfully', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.write('test-id', { name: 'VSCode' });

      expect(result).to.be.true;
      expect(atlasServiceStub.authenticatedFetch).to.have.been.calledOnce;

      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );
      expect(options.method).to.equal('PUT');
      expect(options.headers['Content-Type']).to.equal('application/json');

      const body = JSON.parse(options.body as string);
      expect(body.data).to.be.a('string');
      expect(JSON.parse(body.data as string)).to.deep.equal({ name: 'VSCode' });
      expect(body.createdAt).to.be.a('string');
      expect(new Date(body.createdAt as string)).to.be.instanceOf(Date);
      // id and projectId should not be in the body (they're in the URL path)
      expect(body.id).to.be.undefined;
      expect(body.projectId).to.be.undefined;
    });

    it('returns false when authenticatedFetch throws an error', async function () {
      atlasServiceStub.authenticatedFetch.rejects(
        new Error('HTTP 500: Internal Server Error')
      );
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();

      const result = await userData.write('test-id', { name: 'VSCode' });
      expect(result).to.be.false;
    });

    it('validator removes unknown props', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();

      const result = await userData.write('test-id', {
        name: 'VSCode',
        randomProp: 'should fail',
      } as z.input<ReturnType<typeof getTestSchema>>);

      expect(result).to.be.true;
    });

    it('uses custom serializer when provided', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = new AtlasUserData(getTestSchema(), 'FavoriteQueries', {
        orgId: 'test-org',
        projectId: 'test-proj',
        atlasService: atlasServiceStub,
        serialize: (data) => `custom:${JSON.stringify(data)}`,
      });

      await userData.write('test-id', { name: 'Custom' });

      const [, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      const body = JSON.parse(options.body as string);
      expect(body.data).to.equal('custom:{"name":"Custom"}');
      expect(body.createdAt).to.be.a('string');
    });
  });

  context('AtlasUserData.delete', function () {
    it('deletes data successfully', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
      );

      const userData = getAtlasUserData();
      const result = await userData.delete('test-id');

      expect(result).to.be.true;
      expect(atlasServiceStub.authenticatedFetch).to.have.been.calledOnce;

      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
      );
      expect(options.method).to.equal('DELETE');
    });

    it('returns false when authenticatedFetch throws an error', async function () {
      atlasServiceStub.authenticatedFetch.rejects(
        new Error('HTTP 404: Not Found')
      );
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();

      const result = await userData.delete('test-id');
      expect(result).to.be.false;
    });
  });

  context('AtlasUserData.readAll', function () {
    it('reads all data successfully with defaults', async function () {
      const responseData = [
        { data: JSON.stringify({ name: 'VSCode' }) },
        { data: JSON.stringify({ name: 'Mongosh' }) },
      ];
      atlasServiceStub.authenticatedFetch.resolves(mockResponse(responseData));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(2);
      expect(result.errors).to.have.lengthOf(0);

      // Sort for consistent testing
      result.data.sort((first, second) =>
        first.name.localeCompare(second.name)
      );

      expect(result.data).to.deep.equal([
        {
          ...defaultValues(),
          name: 'Mongosh',
        },
        {
          ...defaultValues(),
          name: 'VSCode',
        },
      ]);

      expect(atlasServiceStub.authenticatedFetch).to.have.been.calledOnce;
      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );
      expect(options.method).to.equal('GET');
    });

    it('handles empty response', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse([]));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(0);
    });

    it('handles non-array response', async function () {
      atlasServiceStub.authenticatedFetch.resolves(
        mockResponse({ notAnArray: true })
      );
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(1);
    });

    it('handles errors gracefully', async function () {
      atlasServiceStub.authenticatedFetch.rejects(new Error('Unknown error'));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(1);
      expect(result.errors[0].message).to.equal('Unknown error');
    });

    it('handles authenticatedFetch errors gracefully', async function () {
      atlasServiceStub.authenticatedFetch.rejects(
        new Error('HTTP 500: Internal Server Error')
      );
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(0);
      expect(result.errors).to.have.lengthOf(1);
      expect(result.errors[0].message).to.contain(
        'HTTP 500: Internal Server Error'
      );
    });

    it('uses custom deserializer when provided', async function () {
      const responseData = [{ data: 'custom:{"name":"Custom"}' }];
      atlasServiceStub.authenticatedFetch.resolves(mockResponse(responseData));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = new AtlasUserData(getTestSchema(), 'FavoriteQueries', {
        orgId: 'test-org',
        projectId: 'test-proj',
        atlasService: atlasServiceStub,
        deserialize: (data) => {
          if (data.startsWith('custom:')) {
            return JSON.parse(data.slice(7));
          }
          return JSON.parse(data);
        },
      });

      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(1);
      expect(result.data[0]).to.deep.equal({
        ...defaultValues(),
        name: 'Custom',
      });
      expect(result.errors).to.have.lengthOf(0);
    });

    it('strips unknown props by default', async function () {
      const responseData = [
        {
          data: JSON.stringify({
            name: 'VSCode',
            unknownProp: 'should be stripped',
          }),
        },
      ];
      atlasServiceStub.authenticatedFetch.resolves(mockResponse(responseData));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj'
      );

      const userData = getAtlasUserData();
      const result = await userData.readAll();

      expect(result.data).to.have.lengthOf(1);
      expect(result.data[0]).to.deep.equal({
        ...defaultValues(),
        name: 'VSCode',
      });
      expect(result.data[0]).to.not.have.property('unknownProp');
      expect(result.errors).to.have.lengthOf(0);
    });
  });

  context('AtlasUserData user-scoped types', function () {
    const getUserScopedUserData = (type: UserDataType = 'AppPreferences') =>
      new AtlasUserData(getTestSchema(), type, {
        atlasService: atlasServiceStub,
      });

    it('writes to the user-scoped endpoint without org/project ids', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userScopedUserDataEndpoint.returns(
        'cloud.mongodb.com/ui/userData/AppPreferences'
      );

      const userData = getUserScopedUserData();
      const result = await userData.write({ name: 'VSCode' });

      expect(result).to.be.true;
      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal('cloud.mongodb.com/ui/userData/AppPreferences');
      expect(options.method).to.equal('PUT');
      expect(
        atlasServiceStub.userScopedUserDataEndpoint
      ).to.have.been.calledOnceWith('AppPreferences');
    });

    it('readAll returns a single-element list when the endpoint returns one document', async function () {
      atlasServiceStub.authenticatedFetch.resolves(
        mockResponse({ data: JSON.stringify({ name: 'VSCode' }) })
      );
      atlasServiceStub.userScopedUserDataEndpoint.returns(
        'cloud.mongodb.com/ui/userData/AppPreferences'
      );

      const userData = getUserScopedUserData();
      const result = await userData.readAll();

      expect(result.errors).to.have.lengthOf(0);
      expect(result.data).to.have.lengthOf(1);
      expect(result.data[0]).to.deep.equal({
        ...defaultValues(),
        name: 'VSCode',
      });
      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal('cloud.mongodb.com/ui/userData/AppPreferences');
      expect(options.method).to.equal('GET');
    });

    it('readOne reads the single document from the user-scoped endpoint', async function () {
      atlasServiceStub.authenticatedFetch.resolves(
        mockResponse({ data: JSON.stringify({ name: 'Mongosh' }) })
      );
      atlasServiceStub.userScopedUserDataEndpoint.returns(
        'cloud.mongodb.com/ui/userData/AppPreferences'
      );

      const userData = getUserScopedUserData();
      const result = await userData.readOne();

      expect(result).to.deep.equal({
        ...defaultValues(),
        name: 'Mongosh',
      });
      const [url, options] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal('cloud.mongodb.com/ui/userData/AppPreferences');
      expect(options.method).to.equal('GET');
    });
  });

  context('AtlasUserData.readOne', function () {
    const statusError = (statusCode: number) =>
      Object.assign(new Error(`${statusCode}`), { statusCode });

    it('reads a missing document as undefined even when errors are not ignored', async function () {
      atlasServiceStub.authenticatedFetch.rejects(statusError(404));

      const userData = getAtlasUserData();

      expect(await userData.readOne('id', { ignoreErrors: false })).to.equal(
        undefined
      );
    });

    it('throws a failed request when errors are not ignored', async function () {
      atlasServiceStub.authenticatedFetch.rejects(statusError(500));

      const userData = getAtlasUserData();
      const error = await userData
        .readOne('id', { ignoreErrors: false })
        .catch((err: unknown) => err);

      expect(error).to.have.property('statusCode', 500);
    });

    it('reads a failed request as undefined by default', async function () {
      atlasServiceStub.authenticatedFetch.rejects(statusError(500));

      const userData = getAtlasUserData();

      expect(await userData.readOne('id')).to.equal(undefined);
    });
  });

  context('AtlasUserData.updateAttributes', function () {
    it('updates data successfully', async function () {
      const getResponse = {
        data: JSON.stringify({ name: 'Original Name', hasDarkMode: true }),
      };
      const putResponse = {};

      atlasServiceStub.authenticatedFetch
        .onFirstCall()
        .resolves(mockResponse(getResponse))
        .onSecondCall()
        .resolves(mockResponse(putResponse));

      atlasServiceStub.userDataEndpoint
        .onFirstCall()
        .returns('cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id')
        .onSecondCall()
        .returns(
          'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
        );

      const userData = getAtlasUserData();
      const result = await userData.updateAttributes('test-id', {
        name: 'Updated Name',
        hasDarkMode: false,
      });

      expect(result).equals(true);

      expect(atlasServiceStub.authenticatedFetch).to.have.been.calledTwice;

      const [getUrl, getOptions] =
        atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(getUrl).to.equal(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
      );
      expect(getOptions.method).to.equal('GET');

      const [putUrl, putOptions] =
        atlasServiceStub.authenticatedFetch.secondCall.args;
      expect(putUrl).to.equal(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
      );
      expect(putOptions.method).to.equal('PUT');
      expect(putOptions.headers['Content-Type']).to.equal('application/json');
    });

    it('returns false when authenticatedFetch throws an error', async function () {
      const getResponse = {
        data: JSON.stringify({ name: 'Original Name', hasDarkMode: true }),
      };

      atlasServiceStub.authenticatedFetch
        .onFirstCall()
        .resolves(mockResponse(getResponse))
        .onSecondCall()
        .rejects(new Error('HTTP 400: Bad Request'));

      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
      );

      const userData = getAtlasUserData();
      const res = await userData.updateAttributes('test-id', {
        name: 'Updated',
      });
      expect(res).equals(false);
    });

    it('uses custom serializer for request body', async function () {
      const getResponse = {
        data: JSON.stringify({ name: 'Original Name', hasDarkMode: true }),
      };
      const putResponse = {};

      atlasServiceStub.authenticatedFetch
        .onFirstCall()
        .resolves(mockResponse(getResponse))
        .onSecondCall()
        .resolves(mockResponse(putResponse));

      atlasServiceStub.userDataEndpoint
        .onFirstCall()
        .returns('cloud.mongodb.com/FavoriteQueries/test-org/test-proj')
        .onSecondCall()
        .returns(
          'cloud.mongodb.com/FavoriteQueries/test-org/test-proj/test-id'
        );

      const userData = new AtlasUserData(getTestSchema(), 'FavoriteQueries', {
        orgId: 'test-org',
        projectId: 'test-proj',
        atlasService: atlasServiceStub,
        serialize: (data) => `custom:${JSON.stringify(data)}`,
      });

      await userData.updateAttributes('test-id', { name: 'Updated' });

      const [, putOptions] =
        atlasServiceStub.authenticatedFetch.secondCall.args;
      const body = JSON.parse(putOptions.body as string);
      expect(body.data).to.equal(
        'custom:{"name":"Updated","hasDarkMode":true,"hasWebSupport":false}'
      );
      expect(body.createdAt).to.be.a('string');
    });
  });

  context('AtlasUserData urls', function () {
    it('constructs URL correctly for write operation', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/custom-org/custom-proj/test-id'
      );

      const userData = getAtlasUserData({}, 'custom-org', 'custom-proj');
      await userData.write('test-id', { name: 'Test' });

      const [url] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal(
        'cloud.mongodb.com/FavoriteQueries/custom-org/custom-proj/test-id'
      );
    });

    it('constructs URL correctly for delete operation', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/org123/proj456/item789'
      );

      const userData = getAtlasUserData({}, 'org123', 'proj456');
      await userData.delete('item789');

      const [url] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal(
        'cloud.mongodb.com/FavoriteQueries/org123/proj456/item789'
      );
    });

    it('constructs URL correctly for read operation', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/FavoriteQueries/org456/proj123'
      );

      const userData = getAtlasUserData({}, 'org456', 'proj123');

      await userData.readAll();

      const [url] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal('cloud.mongodb.com/FavoriteQueries/org456/proj123');
    });

    it('constructs URL correctly for update operation', async function () {
      const getResponse = {
        data: JSON.stringify({ name: 'Original', hasDarkMode: true }),
      };
      const putResponse = {};

      atlasServiceStub.authenticatedFetch
        .onFirstCall()
        .resolves(mockResponse(getResponse))
        .onSecondCall()
        .resolves(mockResponse(getResponse))
        .onThirdCall()
        .resolves(mockResponse(putResponse));

      atlasServiceStub.userDataEndpoint
        .withArgs('org123', 'proj456', 'FavoriteQueries', undefined)
        .returns('cloud.mongodb.com/FavoriteQueries/org123/proj456');
      atlasServiceStub.userDataEndpoint
        .withArgs('org123', 'proj456', 'FavoriteQueries', 'item789')
        .returns('cloud.mongodb.com/FavoriteQueries/org123/proj456/item789');

      const userData = getAtlasUserData({}, 'org123', 'proj456');
      await userData.readAll();
      await userData.updateAttributes('item789', { name: 'Updated' });

      expect(atlasServiceStub.authenticatedFetch).to.have.been.calledThrice;

      const [getUrl] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(getUrl).to.equal(
        'cloud.mongodb.com/FavoriteQueries/org123/proj456'
      );

      const [putUrl] = atlasServiceStub.authenticatedFetch.thirdCall.args;
      expect(putUrl).to.equal(
        'cloud.mongodb.com/FavoriteQueries/org123/proj456/item789'
      );
    });

    it('constructs URL correctly for different types', async function () {
      atlasServiceStub.authenticatedFetch.resolves(mockResponse({}));
      atlasServiceStub.userDataEndpoint.returns(
        'cloud.mongodb.com/RecentQueries/org123/proj456'
      );

      const userData = getAtlasUserData(
        {},
        'org123',
        'proj456',
        'RecentQueries'
      );
      await userData.write('item789', { name: 'Recent Item' });

      const [url] = atlasServiceStub.authenticatedFetch.firstCall.args;
      expect(url).to.equal('cloud.mongodb.com/RecentQueries/org123/proj456');
    });
  });
});
