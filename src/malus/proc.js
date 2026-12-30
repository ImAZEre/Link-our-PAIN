'use strict';

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

const whichCache = new Map();
function which(cmd) {
  if (whichCache.has(cmd)) return whichCache.get(cmd);
  let found = false;
  if (process.platform !== 'win32') {
    found = (process.env.PATH || '').split(':').some((dir) => {
      if (!dir) return false;
      try {
        fs.accessSync(path.join(dir, cmd), fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  }
  whichCache.set(cmd, found);
  return found;
}

function isWayland() {
  return process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));
}

let workDir = null;
function runtimeDir() {
  if (!workDir) {
    const base = process.env.XDG_RUNTIME_DIR || os.tmpdir();
    workDir = fs.mkdtempSync(path.join(base, 'link-our-pain-'));
  }
  return workDir;
}

// External interpreters cannot read files packed inside app.asar.
function extract(name) {
  const dest = path.join(runtimeDir(), name);
  fs.writeFileSync(dest, fs.readFileSync(path.join(__dirname, name)));
  return dest;
}

function cleanupRuntimeDir() {
  if (!workDir) return;
  try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignore */ }
  workDir = null;
}

// Long-lived helper speaking one line per command.
class LineHelper {
  constructor(cmd, args, { timeout = 5000, onEvent } = {}) {
    this.pending = new Map();
    this.seq = 0;
    this.alive = true;
    this.child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.child.stdin.on('error', () => {});
    this.ready = new Promise((resolve) => {
      const timer = setTimeout(() => { this.stop(); resolve(false); }, timeout);
      const done = (ok) => { clearTimeout(timer); resolve(ok); };
      const dead = () => {
        this.alive = false;
        for (const fn of this.pending.values()) fn(null);
        this.pending.clear();
        done(false);
      };
      this.child.on('error', dead);
      this.child.on('exit', dead);
      readline.createInterface({ input: this.child.stdout }).on('line', (line) => {
        line = line.trim();
        if (line === 'ready') return done(true);
        if (line.startsWith('error')) return done(false);
        if (line.startsWith('!')) return onEvent && onEvent(line.slice(1));
        const sep = line.indexOf(' ');
        const id = sep < 0 ? line : line.slice(0, sep);
        const fn = this.pending.get(id);
        if (fn) {
          this.pending.delete(id);
          fn(sep < 0 ? '' : line.slice(sep + 1));
        }
      });
    });
  }

  send(line) {
    if (this.alive) this.child.stdin.write(`${line}\n`);
  }

  request(line, timeout = 3000) {
    if (!this.alive) return Promise.resolve(null);
    this.seq += 1;
    const id = String(this.seq);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(id); resolve(null); }, timeout);
      this.pending.set(id, (value) => { clearTimeout(timer); resolve(value); });
      this.send(`${id} ${line}`);
    });
  }

  stop() {
    if (!this.alive) return;
    this.alive = false;
    this.child.stdin.end();
    const child = this.child;
    setTimeout(() => { if (child.exitCode === null) child.kill(); }, 3000).unref();
  }
}

module.exports = { run, which, isWayland, runtimeDir, extract, cleanupRuntimeDir, LineHelper };
