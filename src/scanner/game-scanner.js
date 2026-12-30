'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

function expandHome(input) {
  if (!input) return input;
  return input
    .replace(/^~(?=$|[\\/])/, os.homedir())
    .replace(/%([^%]+)%/g, (_, name) => process.env[name] || process.env[name.toUpperCase()] || '');
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function readSafe(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return '';
  }
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

function steamRoots() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return unique([
      'C:\\Program Files (x86)\\Steam',
      'C:\\Program Files\\Steam',
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Steam'),
      path.join(process.env.PROGRAMFILES || '', 'Steam')
    ]);
  }
  return unique([
    path.join(home, '.steam', 'steam'),
    path.join(home, '.steam', 'root'),
    path.join(home, '.local', 'share', 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    path.join(home, 'snap', 'steam', 'common', '.local', 'share', 'Steam')
  ]);
}

function parseLibraryFolders(vdfText) {
  const folders = [];
  const re = /"path"\s+"([^"]+)"/g;
  let match;
  while ((match = re.exec(vdfText))) {
    folders.push(match[1].replace(/\\\\/g, '\\'));
  }
  return folders;
}

function steamLibraries() {
  const libs = [];
  for (const root of steamRoots()) {
    if (!exists(root)) continue;
    libs.push(root);
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    const alt = path.join(root, 'config', 'libraryfolders.vdf');
    for (const file of [vdf, alt]) {
      if (!exists(file)) continue;
      for (const folder of parseLibraryFolders(readSafe(file))) {
        libs.push(folder);
      }
    }
  }
  return unique(libs);
}

function steamAppInstalled(appId) {
  if (!appId) return false;
  for (const lib of steamLibraries()) {
    const manifest = path.join(lib, 'steamapps', `appmanifest_${appId}.acf`);
    if (exists(manifest)) return true;
  }
  return false;
}

function steamCommonDirs() {
  return steamLibraries()
    .map((lib) => path.join(lib, 'steamapps', 'common'))
    .filter(exists);
}

function classicRoots() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return unique([
      'C:\\Program Files',
      'C:\\Program Files (x86)',
      'C:\\Games',
      path.join(home, 'Games'),
      path.join(home, 'Desktop')
    ]);
  }
  return unique([
    path.join(home, 'Games'),
    path.join(home, 'Jeux'),
    path.join(home, '.local', 'share'),
    '/usr/share/games',
    '/opt'
  ]);
}

function folderHit(root, names) {
  if (!exists(root) || !names?.length) return false;
  let entries = [];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return false;
  }
  const lower = entries.map((e) => e.toLowerCase());
  return names.some((name) => lower.includes(String(name).toLowerCase()));
}

function commandExists(cmd) {
  try {
    if (process.platform === 'win32') {
      execSync(`where ${cmd}`, { stdio: 'ignore' });
    } else {
      execSync(`command -v ${cmd}`, { stdio: 'ignore' });
    }
    return true;
  } catch {
    return false;
  }
}

function detectMinecraft(game) {
  const paths = process.platform === 'win32' ? game.detect.windows : game.detect.linux;
  if ((paths || []).some((p) => exists(expandHome(p)))) return true;
  return (game.detect.executables || []).some(commandExists);
}

function detectPcGame(game) {
  if (game.id === 'minecraft') return detectMinecraft(game);
  if (steamAppInstalled(game.steamAppId)) return true;
  const names = game.detect?.folderNames || [];
  for (const dir of [...steamCommonDirs(), ...classicRoots()]) {
    if (folderHit(dir, names)) return true;
  }
  return (game.detect?.executables || []).some(commandExists);
}

function scanGames(catalog) {
  const results = catalog.map((game) => {
    if (game.type === 'web') {
      return {
        id: game.id,
        name: game.name,
        type: 'web',
        detected: true,
        owned: true,
        alwaysAvailable: true,
        path: game.url
      };
    }
    const detected = detectPcGame(game);
    return {
      id: game.id,
      name: game.name,
      type: 'pc',
      detected,
      owned: detected,
      alwaysAvailable: false,
      steamAppId: game.steamAppId || null
    };
  });
  return {
    scannedAt: Date.now(),
    platform: process.platform,
    steamLibraries: steamLibraries(),
    games: results
  };
}

module.exports = { scanGames, steamLibraries, expandHome };
