'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recorder', {
  onCommand(cb) {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, msg) => { try { cb(msg); } catch { /* ignore */ } };
    ipcRenderer.on('rec:cmd', handler);
    return () => ipcRenderer.removeListener('rec:cmd', handler);
  },
  sendChunk(data) {
    if (data instanceof ArrayBuffer) ipcRenderer.send('rec:chunk', new Uint8Array(data));
    else if (ArrayBuffer.isView(data)) ipcRenderer.send('rec:chunk', new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  },
  sendEvent(msg) {
    ipcRenderer.send('rec:event', msg && typeof msg === 'object' ? JSON.parse(JSON.stringify(msg)) : {});
  },
});
