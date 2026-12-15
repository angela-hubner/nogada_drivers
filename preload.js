// Runs before the game. The game keeps saving to localStorage as in the browser; this mirrors it to files.
// v0.131: besides the save itself, the adventurer slots of the main menu (one file per localStorage key).
const { ipcRenderer, contextBridge } = require('electron');
const KEYS = {
  nogada_save_v1: 'save',
  nogada_slot: 'slot',
  nogada_slots_meta: 'slots_meta',
  nogada_slot_1: 'slot_1',
  nogada_slot_2: 'slot_2',
  nogada_slot_3: 'slot_3',
};
const last = {};
for (const k in KEYS)
  try {
    const fromFile = ipcRenderer.sendSync('kv-read', KEYS[k]);
    if (fromFile) {
      localStorage.setItem(k, fromFile);
      last[k] = fromFile;
    } else last[k] = null;
  } catch (e) {}
function flush() {
  for (const k in KEYS)
    try {
      const cur = localStorage.getItem(k);
      if (cur === last[k]) continue;
      if (cur == null) {
        // the save itself is never removed from here
        if (k !== 'nogada_save_v1' && ipcRenderer.sendSync('kv-remove', KEYS[k])) last[k] = null;
      } else if (ipcRenderer.sendSync('kv-write', KEYS[k], cur)) last[k] = cur;
    } catch (e) {}
}
setInterval(flush, 5000);
window.addEventListener('beforeunload', flush);
window.addEventListener('pagehide', flush);
const info = ipcRenderer.sendSync('app-info');
const steamInfo = ipcRenderer.sendSync('steam-info');
contextBridge.exposeInMainWorld('nogadaDesktop', {
  version: info.version,
  saveDir: info.saveDir,
  openSaveFolder: () => ipcRenderer.send('save-folder'),
  saveNow: () => flush(),
  quit: () => {
    flush();
    ipcRenderer.send('app-quit');
  },
  // v0.134: fullscreen from the game's Options (the window remembers it for the next launch)
  isFullscreen: () => ipcRenderer.sendSync('win-full-get'),
  setFullscreen: (on) => ipcRenderer.send('win-full-set', !!on),
  // Steam build only (null in the GitHub installer): player name, Steam language, achievements
  steamError: steamInfo.error || '',
  steam: steamInfo.on ? { appId: steamInfo.appId, name: steamInfo.name, lang: steamInfo.lang, achieve: (id) => ipcRenderer.send('steam-ach', String(id)) } : null,
});
// the page lives in its own world: tell it through a DOM event so Options can refresh its switch
ipcRenderer.on('win-full', () => window.dispatchEvent(new Event('nogada-fullscreen')));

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
