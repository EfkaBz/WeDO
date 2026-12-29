const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  send: (ch, ...a) => ipcRenderer.send('wedo:' + ch, ...a),
  invoke: (ch, ...a) => ipcRenderer.invoke('wedo:' + ch, ...a),
  on: (ch, fn) => { ipcRenderer.on('wedo:' + ch, (_e, ...a) => fn(...a)); },
  pathOf: file => webUtils.getPathForFile(file)
});
