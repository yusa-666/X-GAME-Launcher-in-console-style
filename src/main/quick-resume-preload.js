'use strict';const { T } = require("./i18n");

const { contextBridge, ipcRenderer } = require('electron');

const ACTIONS = new Set(['resume', 'home', 'switch', 'quit', 'close']);
const OPS = new Set([
'audio:get', 'audio:set', 'audio:mute',
'notifications:list', 'notifications:read', 'notifications:clear',
'library:list',
'capture:screenshot', 'capture:record:start', 'capture:record:stop', 'capture:info', 'capture:list']
);

const plain = (value) => {
  try {return JSON.parse(JSON.stringify(value || {}));} catch {return {};}
};

contextBridge.exposeInMainWorld('qr', {
  music(command, edge, extra) {ipcRenderer.send('qr:music', command, edge, extra);},
  onMessage(cb) {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, msg) => {try {cb(msg);} catch {/* ignore */}};
    ipcRenderer.on('qr:msg', handler);
    return () => ipcRenderer.removeListener('qr:msg', handler);
  },
  action(action, gameId) {
    if (!ACTIONS.has(action)) return;
    ipcRenderer.send('qr:action', { action, gameId: gameId ? String(gameId) : null });
  },
  /** Menus inside Quick Resume (volume, notifications, search, capture). Resolves to {ok, ...}. */
  request(op, args, timeout) {
    if (!OPS.has(op)) return Promise.resolve({ ok: false, error: T("Неизвестная операция") });
    return ipcRenderer.invoke('qr:request', { op, args: plain(args), timeout: Number(timeout) || 0 });
  },
  dismiss() {ipcRenderer.send('qr:dismiss');},
  hidden() {ipcRenderer.send('qr:hidden');},
  log(payload) {
    ipcRenderer.send('qr:log', plain(payload));
  }
});
