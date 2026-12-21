import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

import { execute } from '../execute';
import type { InstalledAppInfo, InstallablePackage } from './types';

export function installWindowsZIP({
  kind,
  filepath,
  sandboxPath,
  buildInfo,
}: InstallablePackage): InstalledAppInfo {
  assert.equal(kind, 'windows_zip');
  const appName = buildInfo.installerOptions.name;
  const appPath = path.resolve(sandboxPath, `${appName}.exe`);

  // Absolute path to the bsdtar that ships with Windows: a bare `tar` can
  // resolve to Git's GNU tar on PATH, which cannot extract zip archives.
  const tar = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'tar.exe'
  );
  execute(tar, ['-xf', filepath, '-C', sandboxPath]);

  // Check if the app executable exists after unzipping
  assert(fs.existsSync(appPath), `Expected ${appPath} to exist`);

  return {
    appName,
    appPath: sandboxPath,
    uninstall: async function () {
      /* TODO */
    },
  };
}
