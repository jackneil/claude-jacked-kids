const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kids', {
  run: (action, value) => ipcRenderer.invoke('kids', action, value).then(response => {
    if (response.error) throw new Error(response.error);
    return response.snapshot;
  }),
  onChange(callback) {
    const listener = () => callback();
    ipcRenderer.on('changed', listener);
    return () => ipcRenderer.removeListener('changed', listener);
  }
});
