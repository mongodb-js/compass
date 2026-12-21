import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { ROOT_DIR } from '../../test/test-helpers';
import Target from '../lib/target';
import {
  writeLicenseFile,
  symlinkExecutable,
  copy3rdPartyNoticesFile,
  writeVersionFile,
  createApplicationAsar,
  transformPackageJson,
} from './release';

async function copyCompassBuildAssetsToDir(tmpDir: string) {
  await fs.copyFile(
    path.join(ROOT_DIR, 'package.json'),
    path.join(tmpDir, 'package.json')
  );
  await fs.copyFile(
    // LICENSE is in the root of the monorepo
    path.join(ROOT_DIR, '..', '..', 'LICENSE'),
    path.join(tmpDir, 'LICENSE')
  );
  await fs.copyFile(
    // THIRD-PARTY-NOTICES is in the root of the monorepo
    path.join(ROOT_DIR, '..', '..', 'THIRD-PARTY-NOTICES.md'),
    path.join(tmpDir, 'THIRD-PARTY-NOTICES.md')
  );
  await fs.mkdir(path.join(tmpDir, 'app-icons'), { recursive: true });
  await fs.cp(
    path.join(ROOT_DIR, 'app-icons'),
    path.join(tmpDir, 'app-icons'),
    { recursive: true }
  );
  await fs.mkdir(path.join(tmpDir, 'scripts'), { recursive: true });
  await fs.cp(path.join(ROOT_DIR, 'scripts'), path.join(tmpDir, 'scripts'), {
    recursive: true,
  });
}

// release command is actually packaging task!
describe('hadron-build::release', function () {
  let tmpDir: string;
  let target: Target;
  before(async function () {
    // create a tmp dir where final built will be
    tmpDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'hadron-build-release-test')
    );

    await copyCompassBuildAssetsToDir(tmpDir);
    target = new Target(tmpDir, {
      distribution: 'compass',
    });
    // Create the target.appPath as we are not packaging the compass here
    await fs.mkdir(target.resourcesAppDir, { recursive: true });
  });

  after(async function () {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  function resolveTargetPath(...args: string[]): string {
    return path.join(
      target.appPath,
      ...(target.platform === 'darwin' ? ['..'] : []),
      ...args
    );
  }

  it('writeLicenseFile', async function () {
    await writeLicenseFile(target);
    await fs.access(resolveTargetPath('LICENSE'));
  });

  it('copy3rdPartyNoticesFile', async function () {
    await copy3rdPartyNoticesFile(target);
    await fs.access(resolveTargetPath('THIRD-PARTY-NOTICES.md'));
  });

  it('writeVersionFile', async function () {
    await writeVersionFile(target);
    await fs.access(resolveTargetPath('version'));
  });

  it('symlinkExecutable', async function () {
    if (target.platform !== 'darwin') {
      return this.skip();
    }
    // Make Contents/MacOS dir, this is where we create this symlink
    const macOSPath = path.join(target.appPath, 'Contents', 'MacOS');
    await fs.mkdir(macOSPath, {
      recursive: true,
    });
    await symlinkExecutable(target);

    const link = await fs.lstat(path.join(macOSPath, 'Electron'));
    expect(link.isSymbolicLink()).to.be.true;
  });

  it('createApplicationAsar', async function () {
    await createApplicationAsar(target);
    const asar = path.resolve(path.dirname(target.resourcesAppDir), 'app.asar');
    await fs.access(asar);
  });

  describe('transformPackageJson', function () {
    let monorepoDir: string;
    let appTarget: Target;
    const rootOverrides = { 'fake-transitive': '1.0.0' };

    before(async function () {
      monorepoDir = await fs.mkdtemp(
        path.join(os.tmpdir(), 'hadron-build-transform-pkg-test')
      );
      await fs.writeFile(
        path.join(monorepoDir, 'package.json'),
        JSON.stringify({
          name: 'monorepo-root',
          private: true,
          workspaces: ['packages/*'],
          overrides: rootOverrides,
        })
      );
      const appDir = path.join(monorepoDir, 'packages', 'compass');
      await fs.mkdir(appDir, { recursive: true });
      const appPkg = JSON.parse(
        await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8')
      );
      appPkg.dependencies = { 'fake-dep': '^1.0.0' };
      await fs.writeFile(
        path.join(appDir, 'package.json'),
        JSON.stringify(appPkg)
      );
      const fakeDepDir = path.join(monorepoDir, 'node_modules', 'fake-dep');
      await fs.mkdir(fakeDepDir, { recursive: true });
      await fs.writeFile(
        path.join(fakeDepDir, 'package.json'),
        JSON.stringify({ name: 'fake-dep', version: '1.2.3' })
      );
      appTarget = new Target(appDir, { distribution: 'compass' });
      await fs.mkdir(appTarget.resourcesAppDir, { recursive: true });
    });

    after(async function () {
      await fs.rm(monorepoDir, { recursive: true, force: true });
    });

    it('copies the monorepo root overrides into the app package.json', async function () {
      await transformPackageJson(appTarget);
      const pkg = JSON.parse(
        await fs.readFile(
          path.join(appTarget.resourcesAppDir, 'package.json'),
          'utf8'
        )
      );
      expect(pkg.overrides).to.deep.equal(rootOverrides);
      expect(pkg.dependencies['fake-dep']).to.equal('1.2.3');
    });
  });
});
