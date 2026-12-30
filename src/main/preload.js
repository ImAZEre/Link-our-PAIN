'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pain', {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveSettings: (settings) => ipcRenderer.invoke('app:save-settings', settings),
  scanGames: () => ipcRenderer.invoke('games:scan'),
  launchGame: (gameId) => ipcRenderer.invoke('games:launch', gameId),
  hostGame: () => ipcRenderer.invoke('net:host'),
  resolveJoin: (input) => ipcRenderer.invoke('net:resolve', input),
  copyText: (text) => ipcRenderer.invoke('app:copy', text),
  stopHost: () => ipcRenderer.invoke('net:stop-host'),
  resetMalus: () => ipcRenderer.invoke('malus:reset'),
  applyMalus: (malus) => ipcRenderer.invoke('malus:apply', malus),
  syncMalus: (list) => ipcRenderer.invoke('malus:sync', list),
  updateOverlayHud: (state) => ipcRenderer.send('overlay:hud', state),
  setOverlayVisible: (visible) => ipcRenderer.send('overlay:visible', visible),
  on: (channel, fn) => {
    const wrapped = (_event, payload) => fn(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  }
});
