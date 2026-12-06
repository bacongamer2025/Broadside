const { contextBridge, ipcRenderer } = require('electron');
let on = null; ipcRenderer.on('sock', (e, m) => on?.(m));
contextBridge.exposeInMainWorld('broadsidePC', {
  postMessage: m => ipcRenderer.send('game', { log: m.log === undefined ? undefined : String(m.log), cmd: m.cmd === undefined ? undefined : String(m.cmd) }),
  // connections to a friend's PC go through the app itself
  sock: { open: (url, ref) => ipcRenderer.send('game', { sock: 'open', url: String(url), ref: String(ref) }), send: (id, d) => ipcRenderer.send('game', { sock: 'send', id: +id, d }), close: id => ipcRenderer.send('game', { sock: 'close', id: +id }), on: f => { on = f; } },
});
