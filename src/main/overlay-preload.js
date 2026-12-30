'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayApi', {
  on: (channel, fn) => {
    const wrapped = (_event, payload) => fn(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
  setInteractive: (interactive) => ipcRenderer.send('overlay:interactive', interactive),
  resetMalus: () => ipcRenderer.invoke('malus:reset'),
  loadSound: (name) => ipcRenderer.invoke('overlay:sound', name),
  watchCursor: (on) => ipcRenderer.send('overlay:watch-cursor', on)
});
