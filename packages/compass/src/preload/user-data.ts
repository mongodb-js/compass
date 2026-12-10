import type { ContextBridge, IpcRenderer } from 'electron';
import { createUserDataBridge } from '@mongodb-js/compass-user-data/bridge';

/** Lets the renderer reach local user data, which main stores on disk */
export function exposeUserDataBridge(
  target: Window,
  ipcRenderer: Pick<IpcRenderer, 'invoke'>,
  contextBridge: Pick<ContextBridge, 'exposeInMainWorld'>,
  contextIsolated: boolean
): void {
  const bridge = createUserDataBridge((channel, ...args) =>
    ipcRenderer.invoke(channel, ...args)
  );
  if (contextIsolated) {
    contextBridge.exposeInMainWorld('compassUserData', bridge);
  } else {
    // TODO(COMPASS-10808): remove once the renderer always runs with context
    // isolation. exposeInMainWorld throws without it, and then the preload
    // shares the page's window anyway
    Object.assign(target, { compassUserData: bridge });
  }
}
