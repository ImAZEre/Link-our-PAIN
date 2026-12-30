'use strict';

const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require('electron');
const fs = require('fs');
const path = require('path');
const { scanGames } = require('../scanner/game-scanner');
const { launchGame } = require('../launcher/game-launcher');
const { GameServer } = require('../server/game-server');
const { MalusManager } = require('../malus/malus-manager');
const { DEFAULT_PORT } = require('../shared/constants');

const ROOT = path.join(__dirname, '..');
const gamesCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'games.json'), 'utf8')).games;
const challenges = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'challenges.json'), 'utf8')).challenges;
const malusCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'malus.json'), 'utf8')).malus;

let mainWindow = null;
let overlayWindow = null;
let hostServer = null;
let malusManager = null;
let quitting = false;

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
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.webContents.send(channel, payload);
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
      sandbox: false
    }
  });
  mainWindow.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  overlayWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    fullscreen: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(ROOT, 'overlay', 'overlay.html'));
  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

async function restoreAndQuit() {
  if (quitting) return;
  quitting = true;
  try {
    if (malusManager) await malusManager.resetAll();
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

  ipcMain.handle('net:stop-host', () => {
    if (hostServer) hostServer.stop();
    hostServer = null;
    return true;
  });

  ipcMain.handle('malus:apply', async (_e, malus) => malusManager.apply(malus));
  ipcMain.handle('malus:sync', async (_e, list) => malusManager.syncFromState(list));
  ipcMain.handle('malus:reset', async () => {
    if (malusManager) await malusManager.resetAll();
    return true;
  });

  ipcMain.on('overlay:interactive', (_e, interactive) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    overlayWindow.setIgnoreMouseEvents(!interactive, { forward: true });
  });

  ipcMain.on('overlay:hud', (_e, state) => {
    sendOverlay('hud:update', state);
  });

  ipcMain.on('overlay:visible', (_e, visible) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (visible) overlayWindow.showInactive();
    else overlayWindow.hide();
  });
}

app.whenReady().then(async () => {
  malusManager = new MalusManager({
    sendOverlay,
    sendMain,
    getMainWindow: () => mainWindow
  });
  await malusManager.init();
  registerIpc();
  createMainWindow();
  createOverlayWindow();
  globalShortcut.register('F8', async () => {
    if (malusManager) await malusManager.resetAll();
    sendMain('malus:reset');
  });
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
