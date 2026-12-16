// Desktop shell for Nogada: one window that runs the same single-file game as the browser version.
// The save lives in a real file (with rotating backups) in the user's app data folder.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const steam = require('./steam.js');

const SAVE_DIR = () => path.join(app.getPath('userData'), 'saves');
const SAVE_FILE = () => path.join(SAVE_DIR(), 'save.txt');
const BACKUPS = 5;
const lastBackup = {};
// v0.131: the adventurer slots of the main menu. Each localStorage key the game uses has its own file.
const FILES = {
  save: 'save.txt', // the adventurer being played (nogada_save_v1)
  slot: 'slot.txt', // which slot is active (nogada_slot)
  slots_meta: 'slots_meta.txt', // the cards of the slots screen (nogada_slots_meta)
  slot_1: 'slot_1.txt', // parked adventurers (nogada_slot_1..3)
  slot_2: 'slot_2.txt',
  slot_3: 'slot_3.txt',
};
const fileOf = (name) => (FILES[name] ? path.join(SAVE_DIR(), FILES[name]) : null);

function readFile(name) {
  const F = fileOf(name);
  if (!F) return null;
  const tryRead = (f) => {
    try {
      const s = fs.readFileSync(f, 'utf8');
      if (s && s.length) {
        JSON.parse(s);
        return s;
      }
    } catch (e) {}
    return null;
  };
  // the main file first, then the newest backup that still parses
  let s = tryRead(F);
  for (let i = 1; !s && i <= BACKUPS; i++) s = tryRead(F + '.bak' + i);
  return s;
}
const readSave = () => readFile('save');

function writeFile(name, text) {
  const f = fileOf(name);
  if (!f || typeof text !== 'string' || !text.length) return false;
  if (name === 'save' && text.length < 3) return false;
  try {
    fs.mkdirSync(SAVE_DIR(), { recursive: true });
    // keep a backup of the previous file at most every 10 minutes, newest in .bak1
    if (fs.existsSync(f) && Date.now() - (lastBackup[name] || 0) > 10 * 60 * 1000) {
      for (let i = BACKUPS - 1; i >= 1; i--) if (fs.existsSync(f + '.bak' + i)) fs.renameSync(f + '.bak' + i, f + '.bak' + (i + 1));
      fs.copyFileSync(f, f + '.bak1');
      lastBackup[name] = Date.now();
    }
    // write to a temporary file, then swap: a crash can never leave a half-written save
    fs.writeFileSync(f + '.tmp', text, 'utf8');
    fs.renameSync(f + '.tmp', f);
    return true;
  } catch (e) {
    return false;
  }
}
const writeSave = (text) => writeFile('save', text);
// a key the game removed (a parked adventurer that is now being played, or an erased one): the file goes to .removed
function removeFile(name) {
  const f = fileOf(name);
  if (!f || name === 'save') return false;
  try {
    if (fs.existsSync(f)) fs.renameSync(f, f + '.removed');
    for (let i = 1; i <= BACKUPS; i++) if (fs.existsSync(f + '.bak' + i)) fs.unlinkSync(f + '.bak' + i);
    return true;
  } catch (e) {
    return false;
  }
}

ipcMain.on('save-read', (e) => (e.returnValue = readSave()));
ipcMain.on('save-write', (e, text) => (e.returnValue = writeSave(text)));
ipcMain.on('kv-read', (e, name) => (e.returnValue = readFile(name)));
ipcMain.on('kv-write', (e, name, text) => (e.returnValue = writeFile(name, text)));
ipcMain.on('kv-remove', (e, name) => (e.returnValue = removeFile(name)));
ipcMain.on('save-folder', () => {
  fs.mkdirSync(SAVE_DIR(), { recursive: true });
  shell.openPath(SAVE_DIR());
});
ipcMain.on('app-info', (e) => (e.returnValue = { version: app.getVersion(), saveDir: SAVE_DIR() }));
ipcMain.on('app-quit', () => app.quit());

// v0.134 (Angela: "fullscreen by default, I have to press F11 each time"): the window starts in fullscreen and remembers
// whether you left it (F11 / Alt+Enter / Options) for the next launch
const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json');
function readWinPrefs() {
  try {
    return Object.assign({ fullscreen: true }, JSON.parse(fs.readFileSync(WIN_FILE(), 'utf8')));
  } catch (e) {
    return { fullscreen: true };
  }
}
function writeWinPrefs(p) {
  try {
    fs.mkdirSync(path.dirname(WIN_FILE()), { recursive: true });
    fs.writeFileSync(WIN_FILE(), JSON.stringify(p), 'utf8');
  } catch (e) {}
}
ipcMain.on('win-full-get', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  e.returnValue = !!(w && w.isFullScreen());
});
ipcMain.on('win-full-set', (e, on) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) w.setFullScreen(!!on);
});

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
  const prefs = readWinPrefs();
  win.once('ready-to-show', () => {
    win.maximize();
    if (prefs.fullscreen) win.setFullScreen(true);
    win.show();
  });
  const remember = () => {
    if (win.isDestroyed()) return;
    prefs.fullscreen = win.isFullScreen();
    writeWinPrefs(prefs);
    win.webContents.send('win-full', prefs.fullscreen);
  };
  win.on('enter-full-screen', remember);
  win.on('leave-full-screen', remember);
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
  // the game page itself may load again (picking a language restarts the game with location.reload()); v0.180: this
  // blocked every navigation, so the language list saved the pick but the game stayed in the old language until the next launch
  win.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] !== win.webContents.getURL().split('#')[0]) e.preventDefault();
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // CI self-test (steam.yml): load the game, write what we see to a file, quit
  if (process.env.NOGADA_SELFTEST)
    win.webContents.once('did-finish-load', () =>
      setTimeout(async () => {
        let page = null;
        try {
          page = await win.webContents.executeJavaScript('({ menu: !!document.querySelector("#tmenu"), desktop: !!window.nogadaDesktop, steamError: window.nogadaDesktop && window.nogadaDesktop.steamError })');
        } catch (e) {}
        fs.writeFileSync(process.env.NOGADA_SELFTEST, JSON.stringify({ version: app.getVersion(), steamBuild: steam.on, steam: steam.info(), page }));
        app.quit();
      }, 4000),
    );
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

if (steam.early() || !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  app.whenReady().then(() => {
    if (!steam.ready()) return;
    const win = createWindow();
    // Steam updates the Steam build itself; only the GitHub installer checks for updates
    if (!steam.on) checkUpdates(win);
  });
  app.on('window-all-closed', () => app.quit());
}
