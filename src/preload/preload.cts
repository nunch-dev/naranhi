import type { IpcRendererEvent } from 'electron';
import type { ConsoleEntry } from '../renderer/types.ts';

const { contextBridge, ipcRenderer }: typeof import('electron') = require('electron');
contextBridge.exposeInMainWorld('pane', {
  command: (action: string, argument?: unknown, extra?: unknown) => ipcRenderer.invoke('pane:command', action, argument, extra),
  subscribe: (handler: (state: unknown) => void) => {
    ipcRenderer.on('pane:state', (_event: unknown, state: unknown) => handler(state));
  },
  onConsole: (handler: (entries: ConsoleEntry[]) => void) => {
    const listener = (_event: IpcRendererEvent, entries: ConsoleEntry[]) => handler(entries);
    ipcRenderer.on('pane:console', listener);
    return () => { ipcRenderer.off('pane:console', listener); };
  },
  onOpenOptions: (handler: () => void) => {
    ipcRenderer.on('pane:open-options', () => handler());
  },
});
