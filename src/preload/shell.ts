import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc.ts';
import type { ConsoleEntry, PaneBridge, PaneState } from '../shared/ipc.ts';

const bridge: PaneBridge = {
  command: (action: string, argument?: unknown, extra?: unknown) =>
    ipcRenderer.invoke(IPC_CHANNELS.command, action, argument, extra),
  subscribe: (handler: (state: PaneState) => void) => {
    ipcRenderer.on(IPC_CHANNELS.state, (_event: IpcRendererEvent, state: PaneState) =>
      handler(state),
    );
  },
  onConsole: (handler: (entries: ConsoleEntry[]) => void) => {
    const listener = (_event: IpcRendererEvent, entries: ConsoleEntry[]) => handler(entries);
    ipcRenderer.on(IPC_CHANNELS.console, listener);
    return () => {
      ipcRenderer.off(IPC_CHANNELS.console, listener);
    };
  },
  onOpenOptions: (handler: () => void) => {
    ipcRenderer.on(IPC_CHANNELS.openOptions, () => handler());
  },
};

contextBridge.exposeInMainWorld('pane', bridge);
