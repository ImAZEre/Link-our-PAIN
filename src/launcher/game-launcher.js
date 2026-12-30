'use strict';

const { spawn } = require('child_process');
const { shell } = require('electron');
const { which } = require('../malus/proc');

async function openUrl(url) {
  try {
    await shell.openExternal(url);
    return true;
  } catch {
    return false;
  }
}

function spawnDetached(cmd, args = []) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

async function launchSteam(appId) {
  const uri = `steam://rungameid/${appId}`;
  if (process.platform === 'linux' && which('xdg-open') && await spawnDetached('xdg-open', [uri])) return true;
  return openUrl(uri);
}

async function launchMinecraft() {
  if (process.platform === 'win32') {
    if (await openUrl('minecraft://')) return true;
  } else {
    for (const cmd of ['prismlauncher', 'minecraft-launcher', 'multimc']) {
      if (which(cmd) && await spawnDetached(cmd)) return true;
    }
  }
  return openUrl('https://www.minecraft.net/');
}

async function launchGame(game) {
  if (!game) return false;
  if (game.type === 'web') return openUrl(game.url);
  if (game.launch?.kind === 'steam') return launchSteam(game.launch.appId);
  if (game.launch?.kind === 'minecraft') return launchMinecraft();
  return false;
}

module.exports = { launchGame, openUrl };
