'use strict';

const { app, BrowserWindow, ipcMain, screen, globalShortcut, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { scanGames } = require('../scanner/game-scanner');
const { launchGame } = require('../launcher/game-launcher');
const { GameServer } = require('../server/game-server');
const { MalusManager } = require('../malus/malus-manager');
const { DEFAULT_PORT } = require('../shared/constants');
const { resolveJoinTarget } = require('../shared/room-code');
const { Hyprland } = require('../malus/hyprland');

const ROOT = path.join(__dirname, '..');
const gamesCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'games.json'), 'utf8')).games;
const challenges = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'challenges.json'), 'utf8')).challenges;
const malusCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'malus.json'), 'utf8')).malus;

let mainWindow = null;
let overlayWindow = null;
let hostServer = null;
let malusManager = null;
let quitting = false;
let overlayWanted = false;
let overlayReady = false;
let overlayQueue = [];

// Electron only honours click-through on Linux under X11/XWayland, and the
// backend can only be chosen on the real command line, so relaunch once.
const needsX11 = Hyprland.present() && process.env.DISPLAY
  && !process.argv.some((a) => a.startsWith('--ozone-platform='))
  && !process.env.LINK_OUR_PAIN_RELAUNCHED;
if (needsX11) {
  process.env.LINK_OUR_PAIN_RELAUNCHED = '1';
  const args = ['--ozone-platform=x11', ...process.argv.slice(1)];
  if (process.env.APPIMAGE) {
    // The AppImage mount disappears with this process, so start a fresh one.
    require('child_process').spawn(process.env.APPIMAGE, args, { stdio: 'ignore', detached: true }).unref();
  } else {
    app.relaunch({ args });
  }
  app.exit(0);
  return;
}
delete process.env.LINK_OUR_PAIN_RELAUNCHED;
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch {
    return {
      playerName: 'Joueur',
      firstLaunchDone: false,
      ownedGames: [],
      lastScan: null
    };
  }
}

function saveSettings(next) {
  const merged = { ...loadSettings(), ...next };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2));
  return merged;
}

function sendMain(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function sendOverlay(channel, payload) {
  if (!overlayWanted) return;
  if (!overlayReady || !overlayWindow || overlayWindow.isDestroyed()) {
    if (channel !== 'cursor:pos') overlayQueue.push([channel, payload]);
    return;
  }
  overlayWindow.webContents.send(channel, payload);
}

async function emergencyReset() {
  if (!malusManager) return;
  sendMain('malus:reset');
  await malusManager.resetAll();
}

async function setOverlayVisible(visible) {
  if (visible === overlayWanted) return;
  overlayWanted = visible;
  if (visible) {
    globalShortcut.register('F8', emergencyReset);
    const mon = await malusManager.setPlaying(true);
    if (!overlayWanted) return;
    createOverlayWindow(mon);
  } else {
    globalShortcut.unregister('F8');
    malusManager.setWatching(false);
    await malusManager.setPlaying(false);
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.destroy();
    overlayWindow = null;
    overlayReady = false;
    overlayQueue = [];
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 740,
    backgroundColor: '#07080d',
    title: 'Link our PAIN',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  mainWindow.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && !input.isAutoRepeat && malusManager) malusManager.localKey();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    restoreAndQuit();
  });
}

function createOverlayWindow(mon) {
  const bounds = mon ? { x: mon.x, y: mon.y, width: mon.width, height: mon.height } : screen.getPrimaryDisplay().bounds;
  const win = new BrowserWindow({
    ...bounds,
    title: 'PAIN Overlay',
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    ...(process.platform === 'linux' ? { type: 'toolbar' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });
  overlayWindow = win;
  overlayReady = false;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.once('did-finish-load', () => {
    if (overlayWindow !== win) return;
    // ready-to-show is unreliable for transparent windows on Linux.
    win.showInactive();
    win.setBounds(bounds);
    win.setIgnoreMouseEvents(true, { forward: true });
    overlayReady = true;
    for (const [channel, payload] of overlayQueue) win.webContents.send(channel, payload);
    overlayQueue = [];
  });
  win.loadFile(path.join(ROOT, 'overlay', 'overlay.html'));
  if (!mon) {
    const fit = () => { if (!win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().bounds); };
    screen.on('display-metrics-changed', fit);
    win.once('closed', () => screen.removeListener('display-metrics-changed', fit));
  }
  win.on('closed', () => {
    if (overlayWindow === win) overlayWindow = null;
  });
}

async function restoreAndQuit() {
  if (quitting) return;
  quitting = true;
  try {
    if (malusManager) await Promise.race([malusManager.shutdown(), new Promise((r) => setTimeout(r, 8000))]);
  } catch {
    // still quit
  }
  if (hostServer) hostServer.stop();
  app.exit(0);
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', async () => {
    const settings = loadSettings();
    let scan = settings.lastScan;
    if (!settings.firstLaunchDone || !scan) {
      scan = scanGames(gamesCatalog);
      const owned = scan.games.filter((g) => g.owned).map((g) => g.id);
      saveSettings({ lastScan: scan, ownedGames: settings.ownedGames?.length ? settings.ownedGames : owned });
    }
    return {
      settings: loadSettings(),
      games: gamesCatalog,
      challengesCount: challenges.length,
      malusCount: malusCatalog.length,
      platform: process.platform
    };
  });

  ipcMain.handle('app:save-settings', (_e, settings) => saveSettings(settings));

  ipcMain.handle('games:scan', () => {
    const scan = scanGames(gamesCatalog);
    const owned = scan.games.filter((g) => g.owned).map((g) => g.id);
    saveSettings({ lastScan: scan, ownedGames: owned, firstLaunchDone: true });
    return scan;
  });

  ipcMain.handle('games:launch', async (_e, gameId) => {
    const game = gamesCatalog.find((g) => g.id === gameId);
    return launchGame(game);
  });

  ipcMain.handle('net:host', async () => {
    if (hostServer) hostServer.stop();
    let port = DEFAULT_PORT;
    let lastError = null;
    for (let i = 0; i < 8; i += 1) {
      try {
        hostServer = new GameServer({ games: gamesCatalog, challenges, malus: malusCatalog, port });
        const info = await hostServer.start();
        return info;
      } catch (error) {
        lastError = error;
        hostServer = null;
        port += 1;
      }
    }
    throw lastError || new Error('Impossible d\'ouvrir le serveur.');
  });

  ipcMain.handle('net:resolve', (_e, input) => {
    try { return resolveJoinTarget(input); } catch (error) { return { error: error.message }; }
  });
  ipcMain.handle('app:copy', (_e, text) => clipboard.writeText(String(text)));

  ipcMain.handle('net:stop-host', () => {
    if (hostServer) hostServer.stop();
    hostServer = null;
    return true;
  });

  ipcMain.handle('malus:apply', async (_e, malus) => malusManager.apply(malus));
  ipcMain.handle('malus:sync', async (_e, list) => malusManager.syncFromState(list));
  ipcMain.handle('malus:reset', async () => {
    await emergencyReset();
    return true;
  });
  // fetch() cannot read files inside app.asar from the page, so sounds go through IPC.
  ipcMain.handle('overlay:sound', (_e, name) => {
    if (!/^[a-z0-9-]+$/.test(String(name))) return null;
    try { return fs.readFileSync(path.join(ROOT, 'overlay', 'sounds', `${name}.ogg`)); } catch { return null; }
  });

  ipcMain.on('overlay:watch-cursor', (_e, on) => malusManager.setWatching(Boolean(on)));

  ipcMain.on('overlay:interactive', (_e, interactive) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    overlayWindow.setIgnoreMouseEvents(!interactive, { forward: true });
  });

  ipcMain.on('overlay:hud', (_e, state) => {
    sendOverlay('hud:update', state);
  });

  ipcMain.on('overlay:visible', (_e, visible) => {
    setOverlayVisible(Boolean(visible)).catch((err) => console.error('[overlay]', err));
  });
}

app.whenReady().then(async () => {
  malusManager = new MalusManager({
    sendOverlay,
    sendMain,
    getMainWindow: () => mainWindow,
    onResetRequest: emergencyReset
  });
  await malusManager.init();
  registerIpc();
  createMainWindow();
});

app.on('before-quit', (event) => {
  if (!quitting) {
    event.preventDefault();
    restoreAndQuit();
  }
});

app.on('window-all-closed', () => {
  restoreAndQuit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

process.on('SIGINT', restoreAndQuit);
process.on('SIGTERM', restoreAndQuit);
