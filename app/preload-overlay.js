const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ov', {
  onOpen: (fn) => ipcRenderer.on('ov:open', (e, d) => fn(d)),
  onUrl: (fn) => ipcRenderer.on('ov:url', (e, u) => fn(u)),
  onTitle: (fn) => ipcRenderer.on('ov:title', (e, t) => fn(t)),
  close: () => ipcRenderer.send('ov:close'),
  openPeek: () => ipcRenderer.send('ov:peek-open'),
  pick: (item) => ipcRenderer.send('ov:pick', item)
});
