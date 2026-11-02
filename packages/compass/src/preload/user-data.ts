import type { ContextBridge, IpcRenderer } from 'electron';
import type { UserDataBridge } from '@mongodb-js/compass-user-data/bridge';

/** Lets the renderer reach local user data, which main stores on disk */
export function exposeUserDataBridge(
  target: Window,
  ipcRenderer: Pick<IpcRenderer, 'invoke'>,
  contextBridge: Pick<ContextBridge, 'exposeInMainWorld'>,
  contextIsolated: boolean
): void {
  const bridge: UserDataBridge = {
    request: (request) => ipcRenderer.invoke('compass:user-data', request),
  };
  if (contextIsolated) {
    contextBridge.exposeInMainWorld('compassUserData', bridge);
  } else {
    // exposeInMainWorld throws without context isolation, and then the
    // preload shares the page's window anyway
    Object.assign(target, { compassUserData: bridge });
  }
}
