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

  // `unzip` is not guaranteed to be on PATH on Windows runners, PowerShell is.
  // Paths go through env vars because `-Command` does not populate $args and
  // this avoids quoting issues.
  execute(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Expand-Archive -LiteralPath $env:ZIP_PATH -DestinationPath $env:DEST_PATH -Force',
    ],
    { env: { ...process.env, ZIP_PATH: filepath, DEST_PATH: sandboxPath } }
  );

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
