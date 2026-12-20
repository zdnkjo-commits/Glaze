const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dlg', {
  onOpen: (fn) => ipcRenderer.on('dlg:open', (e, o) => fn(o)),
  done: (res) => ipcRenderer.send('dlg:result', res)
});
