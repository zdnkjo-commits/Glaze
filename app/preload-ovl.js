const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ovl', {
  close: () => ipcRenderer.send('ovl:close'), hide: () => ipcRenderer.send('ovl:hide'),
  through: () => ipcRenderer.send('ovl:through'), tab: () => ipcRenderer.send('ovl:tab'), back: () => ipcRenderer.send('ovl:back'),
  opacity: (v) => ipcRenderer.send('ovl:opacity', v),
  onState: (fn) => ipcRenderer.on('ovl:state', (e, s) => fn(s))
});
