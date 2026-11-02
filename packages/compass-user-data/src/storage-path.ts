import { app } from 'electron';

/** Only main reaches the storage folder: the renderer goes through the bridge */
export function getStoragePath(): string {
  const storagePath = app.getPath('userData');
  if (!storagePath) {
    throw new Error('The storage path is not defined.');
  }
  return storagePath;
}
