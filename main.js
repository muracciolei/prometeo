// Processo principale Electron: avvia il server locale e apre la finestra.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { start } = require('./src/server');

let win = null;

async function createWindow() {
  const { port } = await start(0); // porta libera scelta dal sistema

  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#121212',
    title: 'PROMETHEUS',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadURL(`http://127.0.0.1:${port}`);

  // I link esterni si aprono nel browser di sistema, non nella finestra dell'app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

ipcMain.handle('pick-folder', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Scegli la cartella di lavoro',
    properties: ['openDirectory']
  });
  return res.canceled ? null : res.filePaths[0];
});

app.whenReady().then(() => createWindow().catch(err => {
  dialog.showErrorBox('PROMETHEUS — errore di avvio', String(err && err.message || err));
  app.quit();
}));

app.on('window-all-closed', () => {
  app.quit();
});
