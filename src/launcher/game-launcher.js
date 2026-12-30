'use strict';

const { spawn } = require('child_process');
const { shell } = require('electron');

function openUrl(url) {
  return shell.openExternal(url);
}

function launchSteam(appId) {
  const uri = `steam://rungameid/${appId}`;
  if (process.platform === 'linux') {
    try {
      spawn('xdg-open', [uri], { detached: true, stdio: 'ignore' }).unref();
      return true;
    } catch {
      return openUrl(uri);
    }
  }
  return openUrl(uri);
}

function launchMinecraft() {
  const candidates = process.platform === 'win32'
    ? ['minecraft://', 'prismlauncher://']
    : ['prismlauncher', 'minecraft-launcher', 'multimc'];
  if (process.platform !== 'win32') {
    for (const cmd of candidates) {
      try {
        spawn(cmd, [], { detached: true, stdio: 'ignore' }).unref();
        return true;
      } catch {
        // try next
      }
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
