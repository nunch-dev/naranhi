const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pane', {
  command: (action, argument, extra) => ipcRenderer.invoke('pane:command', action, argument, extra),
  subscribe: (handler) => {
    ipcRenderer.on('pane:state', (_event, state) => handler(state));
  }
});
