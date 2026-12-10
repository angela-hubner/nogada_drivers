// Runs before the game. The game keeps saving to localStorage as in the browser; this mirrors it to a file.
const { ipcRenderer, contextBridge } = require('electron');
const KEY = 'nogada_save_v1';
let last = null;
try {
  const fromFile = ipcRenderer.sendSync('save-read');
  if (fromFile) {
    localStorage.setItem(KEY, fromFile);
    last = fromFile;
  }
} catch (e) {}
function flush() {
  try {
    const cur = localStorage.getItem(KEY);
    if (cur && cur !== last && ipcRenderer.sendSync('save-write', cur)) last = cur;
  } catch (e) {}
}
setInterval(flush, 5000);
window.addEventListener('beforeunload', flush);
window.addEventListener('pagehide', flush);
const info = ipcRenderer.sendSync('app-info');
contextBridge.exposeInMainWorld('nogadaDesktop', {
  version: info.version,
  saveDir: info.saveDir,
  openSaveFolder: () => ipcRenderer.send('save-folder'),
  saveNow: () => flush(),
  quit: () => {
    flush();
    ipcRenderer.send('app-quit');
  },
});

// a small notice when a new version has been downloaded
ipcRenderer.on('update-ready', (e, version) => {
  flush();
  if (document.getElementById('nogada-update')) return;
  const d = document.createElement('div');
  d.id = 'nogada-update';
  d.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;background:#1c1726f5;border:1px solid #c9a23c;border-radius:10px;padding:10px 14px;color:#f0e8d8;font:14px system-ui;display:flex;gap:12px;align-items:center;box-shadow:0 8px 24px #000c';
  const t = document.createElement('span');
  t.textContent = 'Nogada ' + (version || '') + ' is ready. It installs when you close the game.';
  const b = document.createElement('button');
  b.textContent = 'Restart now';
  b.style.cssText = 'background:#c9a23c;color:#1a1420;border:0;border-radius:7px;padding:6px 12px;font:700 13px system-ui;cursor:pointer';
  b.onclick = () => {
    flush();
    ipcRenderer.send('update-restart');
  };
  const x = document.createElement('button');
  x.textContent = 'Later';
  x.style.cssText = 'background:none;color:#b8b0c4;border:1px solid #4a4458;border-radius:7px;padding:6px 10px;font:13px system-ui;cursor:pointer';
  x.onclick = () => d.remove();
  d.append(t, b, x);
  document.body.appendChild(d);
});
