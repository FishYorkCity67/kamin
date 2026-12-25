'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kaminBrowser', {
  call: async (what, arg) => {
    const r = await ipcRenderer.invoke('browser', what, arg);
    if (r?.error) throw new Error(r.error);
    return r?.value;
  },
  onState: (fn) => ipcRenderer.on('browser-state', (_e, s) => fn(s)),
});
