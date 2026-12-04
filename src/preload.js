const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('armeiro', { call: (name, arg) => ipcRenderer.invoke('api', name, arg) });
