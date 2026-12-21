const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dlp', {
  onData: (fn) => ipcRenderer.on('dlp:data', (e, d) => fn(d)),
  act: (name, id) => ipcRenderer.send('dlp:act', name, id),
  close: () => ipcRenderer.send('dlp:close')
});
