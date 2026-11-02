/**
 * How the desktop renderer reaches Compass's local user data: the preload
 * script exposes a `UserDataBridge` as `globalThis.compassUserData`, and main
 * answers its requests on the `compass:user-data` IPC channel.
 */

/** A user-data request as plain data, so it can cross IPC or a contextBridge */
export type UserDataRequest = {
  method: string;
  url: string;
  body?: string;
};

export type UserDataResponse = {
  status: number;
  body: string;
};

export type UserDataBridge = {
  request(request: UserDataRequest): Promise<UserDataResponse>;
};

/** Requests arrive from the renderer, so main checks their shape first */
export function isUserDataRequest(value: unknown): value is UserDataRequest {
  const { method, url, body } = (value ?? {}) as Record<string, unknown>;
  return (
    typeof method === 'string' &&
    typeof url === 'string' &&
    (body === undefined || typeof body === 'string')
  );
}
