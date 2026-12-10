// Desktop shell for Nogada: one window that runs the same single-file game as the browser version.
// The save lives in a real file (with rotating backups) in the user's app data folder.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');

const SAVE_DIR = () => path.join(app.getPath('userData'), 'saves');
const SAVE_FILE = () => path.join(SAVE_DIR(), 'save.txt');
const BACKUPS = 5;
let lastBackup = 0;

function readSave() {
  const tryRead = (f) => {
    try {
      const s = fs.readFileSync(f, 'utf8');
      if (s && s.length > 2) {
        JSON.parse(s);
        return s;
      }
    } catch (e) {}
    return null;
  };
  // the main file first, then the newest backup that still parses
  let s = tryRead(SAVE_FILE());
  for (let i = 1; !s && i <= BACKUPS; i++) s = tryRead(SAVE_FILE() + '.bak' + i);
  return s;
}

function writeSave(text) {
  if (typeof text !== 'string' || text.length < 3) return false;
  try {
    fs.mkdirSync(SAVE_DIR(), { recursive: true });
    const f = SAVE_FILE();
    // keep a backup of the previous file at most every 10 minutes, newest in .bak1
    if (fs.existsSync(f) && Date.now() - lastBackup > 10 * 60 * 1000) {
      for (let i = BACKUPS - 1; i >= 1; i--) if (fs.existsSync(f + '.bak' + i)) fs.renameSync(f + '.bak' + i, f + '.bak' + (i + 1));
      fs.copyFileSync(f, f + '.bak1');
      lastBackup = Date.now();
    }
    // write to a temporary file, then swap: a crash can never leave a half-written save
    fs.writeFileSync(f + '.tmp', text, 'utf8');
    fs.renameSync(f + '.tmp', f);
    return true;
  } catch (e) {
    return false;
  }
}

ipcMain.on('save-read', (e) => (e.returnValue = readSave()));
ipcMain.on('save-write', (e, text) => (e.returnValue = writeSave(text)));
ipcMain.on('save-folder', () => {
  fs.mkdirSync(SAVE_DIR(), { recursive: true });
  shell.openPath(SAVE_DIR());
});
ipcMain.on('app-info', (e) => (e.returnValue = { version: app.getVersion(), saveDir: SAVE_DIR() }));
ipcMain.on('app-quit', () => app.quit());

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1100,
    minHeight: 620,
    backgroundColor: '#0e0c14',
    title: 'Nogada',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  // links never open inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  return win;
}

// automatic updates from the public releases page: download in the background, install when the game closes
function checkUpdates(win) {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-downloaded', (info) => {
      if (!win.isDestroyed()) win.webContents.send('update-ready', info && info.version);
    });
    autoUpdater.on('error', () => {});
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60 * 1000);
    ipcMain.on('update-restart', () => autoUpdater.quitAndInstall(true, true));
  } catch (e) {}
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  app.whenReady().then(() => checkUpdates(createWindow()));
  app.on('window-all-closed', () => app.quit());
}
