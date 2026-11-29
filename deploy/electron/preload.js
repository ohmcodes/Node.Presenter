// Preload: a small, explicit bridge. Pages (including remote StageSync screens) can detect the
// desktop app via `window.stagesyncDesktop` and use it to put Live on a chosen monitor.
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
