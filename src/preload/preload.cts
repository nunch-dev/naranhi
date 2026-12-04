const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pane', {
  command: (action: string, argument?: unknown, extra?: unknown) => ipcRenderer.invoke('pane:command', action, argument, extra),
  subscribe: (handler: (state: unknown) => void) => {
    ipcRenderer.on('pane:state', (_event: unknown, state: unknown) => handler(state));
  },
  onOpenOptions: (handler: () => void) => {
    ipcRenderer.on('pane:open-options', () => handler());
  },
});
