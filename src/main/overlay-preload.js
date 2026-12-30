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
  hudState: (state) => ipcRenderer.send('overlay:hud-from-main', state)
});
