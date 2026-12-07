/**
 * How the desktop renderer reaches Compass's local user data without Node.js
 * APIs: the preload script exposes a `UserDataBackend` as
 * `globalThis.compassUserData`, and main answers its calls on one IPC channel
 * (see `handleUserDataRequests`). This module has no runtime imports so the
 * preload script can bundle it.
 */
import type { UserDataBackend } from './user-data';

export const USER_DATA_CHANNEL = 'compass:user-data';

/** The bridge the preload script exposes, forwarding each call to main */
export function createUserDataBridge(
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
): UserDataBackend {
  return {
    list: (type) =>
      invoke(USER_DATA_CHANNEL, 'list', type) as Promise<string[]>,
    get: (type, id) =>
      invoke(USER_DATA_CHANNEL, 'get', type, id) as Promise<string | undefined>,
    update: (type, id, data) =>
      invoke(USER_DATA_CHANNEL, 'update', type, id, data) as Promise<void>,
    delete: (type, id) =>
      invoke(USER_DATA_CHANNEL, 'delete', type, id) as Promise<void>,
  };
}

function bridge(): UserDataBackend {
  const found = (globalThis as { compassUserData?: UserDataBackend })
    .compassUserData;
  if (!found) {
    throw new Error('User data bridge is not available');
  }
  return found;
}

/**
 * Local user data in the desktop renderer. The bridge is looked up per call,
 * so storage can be created where there is no bridge (tests) and fails only
 * when used.
 */
export const ipcUserDataBackend: UserDataBackend = {
  list: async (type) => bridge().list(type),
  get: async (type, id) => bridge().get(type, id),
  update: async (type, id, data) => bridge().update(type, id, data),
  delete: async (type, id) => bridge().delete(type, id),
};
