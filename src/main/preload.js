'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const EVENT_CHANNELS = new Set([
  'config:changed',
  'library:changed',
  'system:status',
  'ds4:event',
  'session:state',
  'session:progress',
  'cleanup:result',
  'shell:changed',
  'shell:notice',
  'ingame:state',
  'ingame:home',
  'ingame:resumed',
  'ingame:switch',
  'ingame:quit-request',
  'ui:transition',
  'media:changed',
  'display:reverted',
]);

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('xbox', {
  bootstrap: () => invoke('app:bootstrap'),

  onboarding: {
    complete: (payload) => invoke('onboarding:complete', payload),
  },

  on(channel, callback) {
    if (!EVENT_CHANNELS.has(channel) || typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => {
      try { callback(payload); } catch (err) { console.error('[xbox event]', channel, err); }
    };
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  settings: {
    update: (section, values) => invoke('settings:update', section, values),
  },
  profile: {
    switch: (id) => invoke('profile:switch', id),
    update: (id, patch) => invoke('profile:update', id, patch),
    pickBackground: () => invoke('profile:pickBackground'),
    create: (name) => invoke('profile:create', name),
    remove: (id) => invoke('profile:delete', id),
    togglePin: (gameId) => invoke('profile:togglePin', gameId),
    toggleFavorite: (gameId) => invoke('profile:toggleFavorite', gameId),
  },
  library: {
    refresh: () => invoke('library:refresh'),
    setDs4: (gameId, value) => invoke('library:setDs4', gameId, value),
    pickExe: () => invoke('library:pickExe'),
    pickCover: () => invoke('library:pickCover'),
    pickHero: () => invoke('library:pickHero'),
    addLocal: (payload) => invoke('library:addLocal', payload),
    removeLocal: (id) => invoke('library:removeLocal', id),
    setCover: (gameId, dataUrl) => invoke('library:setCover', gameId, dataUrl),
    setHero: (gameId, dataUrl) => invoke('library:setHero', gameId, dataUrl),
    pickMusic: (gameId) => invoke('library:pickMusic', gameId),
    clearMusic: (gameId) => invoke('library:clearMusic', gameId),
    musicUrl: (gameId) => invoke('library:musicUrl', gameId),
    setHidden: (gameId, hidden) => invoke('library:setHidden', gameId, hidden),
  },
  game: {
    launch: (id) => invoke('game:launch', id),
    stop: () => invoke('game:stop'),
  },
  display: {
    list: () => invoke('display:list'),
    apply: (mode) => invoke('display:apply', mode),
    confirm: () => invoke('display:confirm'),
    revert: () => invoke('display:revert'),
  },
  system: {
    refresh: () => invoke('system:refresh'),
    cleanupPreview: () => invoke('system:cleanupPreview'),
    cleanup: (options) => invoke('system:cleanup', options),
    openSettings: (target) => invoke('system:openSettings', target),
    openUrl: (url) => invoke('system:openUrl', url),
    power: (action) => invoke('system:power', action),
    setAutostart: (enabled) => invoke('system:setAutostart', enabled),
    setShellMode: (enabled) => invoke('system:setShellMode', enabled),
    setGameBarGuard: (enabled) => invoke('system:setGameBarGuard', enabled),
    pickDs4Path: () => invoke('system:pickDs4Path'),
    openPath: (which) => invoke('system:openPath', which),
  },
  logs: {
    read: () => invoke('logs:read'),
  },
  media: {
    list: () => invoke('media:list'),
    remove: (id) => invoke('media:delete', id),
    openFolder: () => invoke('media:openFolder'),
  },
  net: {
    wifiState: () => invoke('net:wifiState'),
    wifiConnect: (payload) => invoke('net:wifiConnect', payload),
    wifiDisconnect: () => invoke('net:wifiDisconnect'),
    wifiRadio: (on) => invoke('net:wifiRadio', on),
    wifiForget: (ssid) => invoke('net:wifiForget', ssid),
    btState: () => invoke('net:btState'),
    btConnect: (id) => invoke('net:btConnect', id),
    btRadio: (on) => invoke('net:btRadio', on),
  },
  window: {
    toggleFullscreen: () => invoke('window:toggleFullscreen'),
    minimize: () => invoke('window:minimize'),
    restart: () => invoke('window:restart'),
    quit: () => invoke('window:quit'),
  },
  ds4: {
    restart: () => invoke('ds4:restart'),
  },
  ingame: {
    state: () => invoke('ingame:state'),
    resume: () => invoke('ingame:resume'),
    home: () => invoke('ingame:home'),
  },
});
