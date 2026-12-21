const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('det', {
  onState: (fn) => ipcRenderer.on('det:state', (e, s) => fn(s)),
  cmd: (c, v) => ipcRenderer.send('det:cmd', c, v)
});
