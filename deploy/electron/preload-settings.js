// Preload for the local settings window only (settings.html). Exposes the same `stagesyncDesktop`
// API as preload.js plus getSettings/saveSettings. main.js also checks that these calls come from
// the settings window's webContents, so a remote page can't use them even if it got this bridge.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagesyncDesktop', {
  isDesktop: true,
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('stagesync:getSettings'),
  saveSettings: (s) => ipcRenderer.invoke('stagesync:saveSettings', s),
  displays: () => ipcRenderer.invoke('stagesync:displays'),
  openLive: (displayId, token) => ipcRenderer.invoke('stagesync:openLive', { displayId, token }),
  openRole: (role) => ipcRenderer.invoke('stagesync:openRole', role),
  openSettings: () => ipcRenderer.invoke('stagesync:openSettings'),
});
