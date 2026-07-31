// Ponte sicuro fra la UI e Electron: solo la scelta cartella.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pmNative', {
  pickFolder: () => ipcRenderer.invoke('pick-folder')
});
