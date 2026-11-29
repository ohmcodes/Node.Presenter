// Preload: a small, explicit bridge. Pages (including remote StageSync screens) can detect the
// desktop app via `window.stagesyncDesktop` and use it to put Live on a chosen monitor.
// Settings access is NOT here: it lives in preload-settings.js, loaded only by the settings window.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stagesyncDesktop', {
  isDesktop: true,
  platform: process.platform,
  displays: () => ipcRenderer.invoke('stagesync:displays'),
  openLive: (displayId, token) => ipcRenderer.invoke('stagesync:openLive', { displayId, token }),
  openRole: (role) => ipcRenderer.invoke('stagesync:openRole', role),
  openSettings: () => ipcRenderer.invoke('stagesync:openSettings'),
});
