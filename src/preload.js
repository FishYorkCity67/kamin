'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kamin', {
  call: async (name, args) => {
    const r = await ipcRenderer.invoke('call', name, args);
    if (r.error) throw new Error(r.error);
    return r.value;
  },
  onEvent: (fn) => ipcRenderer.on('event', (_e, ev) => fn(ev)),
});
