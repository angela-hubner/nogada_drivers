// Steam integration (main process only). Active only in the Steam build, which carries app/steam.json ({ "appId": N });
// the installer from GitHub has no such file and never touches Steam. Uses steamworks.js (bundles steam_api64.dll).
// Test App ID 480 (Valve's "Spacewar") works for anyone with Steam running, before Nogada has its own App ID.
const { app, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

let cfg = null;
try {
  cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'app', 'steam.json'), 'utf8'));
} catch (e) {}
const on = !!(cfg && cfg.appId);
let sw = null,
  client = null,
  error = '';

// Must run before app.whenReady(): the overlay needs two GPU switches set at startup.
function early() {
  if (!on) return false;
  try {
    sw = require('steamworks.js');
    // Started from the .exe instead of Steam: Steam relaunches the game through itself (the real App ID only)
    if (app.isPackaged && cfg.appId !== 480 && sw.restartAppIfNecessary(cfg.appId)) {
      app.exit(0);
      return true;
    }
    client = sw.init(cfg.appId);
    sw.electronEnableSteamOverlay();
  } catch (e) {
    client = null;
    error = String((e && e.message) || e);
    console.error('Steam init failed:', error);
  }
  return false;
}

// After the app is ready: without Steam the Steam build stops with a clear message (Valve expects it to need Steam).
function ready() {
  if (!on) return true;
  if (client) return true;
  if (process.env.NOGADA_NO_STEAM_OK) return true; // automated tests on a machine without Steam
  dialog.showErrorBox('Nogada', 'Steam is not running. Start Steam, then launch Nogada from your Steam library.');
  app.exit(1);
  return false;
}

function info() {
  if (!client) return { on: false, build: on, error };
  let name = '',
    lang = '';
  try {
    name = client.localplayer.getName();
  } catch (e) {}
  try {
    lang = client.apps.currentGameLanguage();
  } catch (e) {}
  return { on: true, appId: cfg.appId, name, lang };
}
ipcMain.on('steam-info', (e) => (e.returnValue = info()));
// Achievement API names in Steamworks = the game's achievement ids (data.js ACH), e.g. kills10
ipcMain.on('steam-ach', (e, id) => {
  if (!client || typeof id !== 'string') return;
  try {
    if (!client.achievement.isActivated(id)) client.achievement.activate(id);
  } catch (err) {}
});

module.exports = { on, early, ready, info };
