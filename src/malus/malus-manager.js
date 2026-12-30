'use strict';

const { clipboard, Notification, screen } = require('electron');
const { SystemEffects, SYSTEM_IDS } = require('./system-effects');
const { InputEffects, INPUT_IDS } = require('./input-effects');
const { Hyprland } = require('./hyprland');
const { LineHelper, extract, cleanupRuntimeDir, isWayland } = require('./proc');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOTIFS = ['Ton skill a quitté la partie.', 'PAIN.exe a faim.', 'Quelqu\'un te juge.', 'Coin coin.', 'Tu joues avec les pieds ?', 'Mise à jour de ton talent : échec.', 'Regarde derrière toi.'];

class MalusManager {
  constructor({ sendOverlay, sendMain, getMainWindow, onResetRequest }) {
    this.sendOverlay = sendOverlay;
    this.sendMain = sendMain;
    this.getMainWindow = getMainWindow;
    this.onResetRequest = onResetRequest;
    this.active = new Map();
    this.timers = new Map();
    this.fxTimers = new Map();
    this.suppressed = new Set();
    this.queue = Promise.resolve();
    this.clipboardOriginal = null;
    this.windowHome = null;
    this.monitor = null;
  }

  onBackendEvent(event) {
    if (event === 'key') this.sendOverlay('input:key');
    if (event === 'reset' && this.onResetRequest) this.onResetRequest();
  }

  async init() {
    if (Hyprland.present()) {
      this.hypr = new Hyprland((e) => this.onBackendEvent(e));
      await this.hypr.init();
    }
    if (process.platform === 'win32') {
      extract('win-helper.cs');
      const helper = new LineHelper('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', extract('win-helper.ps1')], {
        timeout: 20000, onEvent: (e) => this.onBackendEvent(e)
      });
      this.winReady = helper.ready.then((ok) => {
        if (ok) {
          this.win = helper;
          this.system.win = helper;
          this.input.win = helper;
        }
      });
    }
    this.system = new SystemEffects({ hypr: this.hypr, win: null, getMonitor: () => this.monitor });
    this.input = new InputEffects({
      hypr: this.hypr,
      win: null,
      getBounds: () => this.bounds(),
      onCursor: (pos) => this.sendOverlay('cursor:pos', pos),
      onEvent: (id) => this.sendOverlay('input:event', id),
      readFallbackCursor: () => {
        const p = screen.getCursorScreenPoint();
        const b = screen.getPrimaryDisplay().bounds;
        return { x: p.x - b.x, y: p.y - b.y };
      }
    });
  }

  // Used when no global key hook exists: keys typed in the app still count.
  localKey() {
    if (this.counts().loud_keyboard && !this.input.ids().has('loud_keyboard')) this.sendOverlay('input:key');
  }

  get hasHypr() { return Boolean(this.hypr && this.hypr.available); }

  bounds() {
    if (this.hasHypr && this.monitor) return this.monitor;
    const d = screen.getPrimaryDisplay();
    if (this.win || (process.platform === 'linux' && !isWayland())) {
      const k = d.scaleFactor || 1;
      return { x: Math.round(d.bounds.x * k), y: Math.round(d.bounds.y * k), width: Math.round(d.bounds.width * k), height: Math.round(d.bounds.height * k), scale: k };
    }
    return d.bounds;
  }

  async setPlaying(on) {
    if (!this.hasHypr) return null;
    await this.hypr.arm(on);
    if (!on) return null;
    this.monitor = await this.hypr.activeMonitor();
    if (this.monitor) await this.hypr.prepareOverlay(this.monitor);
    return this.monitor;
  }

  setWatching(on) {
    if (this.input) {
      this.input.sent = null;
      this.input.setWatching(on);
    }
  }

  enqueue(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch((err) => console.error('[malus]', err));
    return this.queue;
  }

  counts() {
    const c = {};
    for (const m of this.active.values()) c[m.id] = (c[m.id] || 0) + 1;
    return c;
  }

  async syncSystem() {
    const before = this.system.state.turns;
    const applied = await this.system.sync(this.counts());
    if (this.hasHypr && this.monitor && before !== this.system.state.turns) {
      await sleep(300);
      const mon = (await this.hypr.monitors()).find((m) => m.name === this.monitor.name);
      if (mon) {
        this.monitor = mon;
        const w = await this.hypr.findWindow(process.pid, 'PAIN Overlay');
        if (w) {
          await this.hypr.windowOp(w, 'resize', mon.width, mon.height);
          await this.hypr.windowOp(w, 'move', mon.x, mon.y);
        }
      }
    }
    this.sendOverlay('malus:native', [...applied]);
    return applied;
  }

  apply(instance) {
    return this.enqueue(async () => {
      if (!instance || this.active.has(instance.instanceId) || this.suppressed.has(instance.instanceId)) return;
      if (this.winReady) await this.winReady;
      this.active.set(instance.instanceId, instance);
      // Use the duration so a skewed clock between host and client doesn't matter.
      const duration = instance.durationMs || Math.max(0, instance.expiresAt - Date.now());
      this.timers.set(instance.instanceId, setTimeout(() => this.clear(instance.instanceId), duration + 1500));
      let native = false;
      if (INPUT_IDS.has(instance.id)) native = await this.input.start(instance);
      if (SYSTEM_IDS.has(instance.id)) {
        const applied = await this.syncSystem();
        native = applied.has(instance.id) || (native && instance.id !== 'os_invert_combo');
      }
      native = (await this.startLocalFx(instance)) || native;
      this.sendOverlay('malus:apply', { instance, native, fallback: !native });
      this.sendMain('malus:received', instance);
    });
  }

  clear(instanceId) {
    return this.enqueue(async () => {
      const instance = this.active.get(instanceId);
      if (!instance) return;
      this.active.delete(instanceId);
      clearTimeout(this.timers.get(instanceId));
      this.timers.delete(instanceId);
      this.sendOverlay('malus:clear', instance);
      await this.input.stop(instanceId);
      await this.stopLocalFx(instance);
      if (SYSTEM_IDS.has(instance.id)) await this.syncSystem();
    });
  }

  syncFromState(activeMalus) {
    const incoming = new Map((activeMalus || []).map((m) => [m.instanceId, m]));
    for (const id of this.suppressed) if (!incoming.has(id)) this.suppressed.delete(id);
    for (const id of this.known || []) if (!incoming.has(id)) this.clear(id);
    for (const instance of incoming.values()) if (!(this.known && this.known.has(instance.instanceId))) this.apply(instance);
    this.known = new Set(incoming.keys());
    return this.queue;
  }

  resetAll() {
    for (const id of [...(this.known || []), ...this.active.keys()]) this.suppressed.add(id);
    return this.enqueue(async () => {
      for (const id of this.active.keys()) this.suppressed.add(id);
      for (const t of this.timers.values()) clearTimeout(t);
      this.timers.clear();
      this.active.clear();
      this.sendOverlay('malus:reset');
      for (const key of [...this.fxTimers.keys()]) this.clearFx(key);
      await this.input.stopAll();
      await this.syncSystem();
      this.restoreClipboard();
      await this.restoreWindow();
    });
  }

  async shutdown() {
    await this.resetAll();
    await this.input.shutdown();
    if (this.hypr) await this.hypr.shutdown();
    if (this.win) this.win.stop();
    cleanupRuntimeDir();
  }

  async startLocalFx(instance) {
    const { id, instanceId } = instance;
    if (id === 'os_notify_spam') return this.startNotify(instanceId);
    if (id === 'clipboard_troll') return this.startClipboard(instanceId);
    if (id === 'wandering_window') return this.startWander(instanceId);
    if (id === 'fake_alt_tab') {
      this.fxTimers.set(instanceId, setTimeout(() => this.prankFocus(), 3000 + Math.random() * 12000));
      return true;
    }
    return false;
  }

  async stopLocalFx(instance) {
    this.clearFx(instance.instanceId);
    const still = this.counts()[instance.id];
    if (instance.id === 'clipboard_troll' && !still) this.restoreClipboard();
    if (instance.id === 'wandering_window' && !still) await this.restoreWindow();
  }

  startNotify(key) {
    if (!Notification.isSupported()) return false;
    const fire = () => new Notification({ title: 'Link our PAIN', body: NOTIFS[Math.floor(Math.random() * NOTIFS.length)] }).show();
    fire();
    this.fxTimers.set(key, setInterval(fire, 7000));
    return true;
  }

  startClipboard(key) {
    const formats = clipboard.availableFormats();
    if (!formats.some((f) => f.startsWith('image/')) && this.clipboardOriginal === null) this.clipboardOriginal = clipboard.readText();
    clipboard.writeText('COIN COIN');
    this.fxTimers.set(key, setInterval(() => {
      if (clipboard.readText() !== 'COIN COIN') clipboard.writeText('COIN COIN');
    }, 400));
    return true;
  }

  restoreClipboard() {
    if (this.clipboardOriginal !== null) clipboard.writeText(this.clipboardOriginal);
    this.clipboardOriginal = null;
  }

  async startWander(key) {
    const win = this.getMainWindow?.();
    if (!win || win.isDestroyed()) return false;
    let vx = 9;
    let vy = 7;
    const bounce = (st, area) => {
      st.x += vx;
      st.y += vy;
      if (st.x < area.x || st.x + st.w > area.x + area.width) { vx = -vx; st.x = Math.max(area.x, Math.min(st.x, area.x + area.width - st.w)); }
      if (st.y < area.y || st.y + st.h > area.y + area.height) { vy = -vy; st.y = Math.max(area.y, Math.min(st.y, area.y + area.height - st.h)); }
    };
    if (this.hasHypr) {
      const w = await this.hypr.findWindow(process.pid, 'Link our PAIN');
      if (!w || w.fullscreen) return false;
      const mon = this.monitor || (await this.hypr.activeMonitor());
      this.windowHome = { hypr: w };
      if (!w.floating) await this.hypr.windowOp(w, 'float');
      await this.hypr.windowOp(w, 'still');
      const st = { x: w.at[0], y: w.at[1], w: Math.min(w.size[0], 1100, mon.width - 100), h: Math.min(w.size[1], 740, mon.height - 100) };
      await this.hypr.windowOp(w, 'resize', st.w, st.h);
      this.fxTimers.set(key, setInterval(() => {
        bounce(st, mon);
        this.hypr.windowOp(w, 'move', st.x, st.y);
      }, 50));
      return true;
    }
    if (isWayland()) return false;
    const b = win.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    this.windowHome = { bounds: b, maximized: win.isMaximized() };
    if (win.isMaximized()) win.unmaximize();
    const st = { x: b.x, y: b.y, w: Math.min(b.width, area.width - 200), h: Math.min(b.height, area.height - 150) };
    win.setBounds({ x: st.x, y: st.y, width: st.w, height: st.h });
    this.fxTimers.set(key, setInterval(() => {
      if (win.isDestroyed()) return;
      bounce(st, area);
      win.setBounds({ x: Math.round(st.x), y: Math.round(st.y), width: st.w, height: st.h });
    }, 40));
    return true;
  }

  async restoreWindow() {
    const home = this.windowHome;
    this.windowHome = null;
    if (!home) return;
    if (home.hypr) {
      const w = home.hypr;
      if (w.floating) {
        await this.hypr.windowOp(w, 'resize', w.size[0], w.size[1]);
        await this.hypr.windowOp(w, 'move', w.at[0], w.at[1]);
      } else await this.hypr.windowOp(w, 'tile');
      await this.hypr.windowOp(w, 'anim');
      return;
    }
    const win = this.getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.setBounds(home.bounds);
      if (home.maximized) win.maximize();
    }
  }

  async prankFocus() {
    const win = this.getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    if (this.hasHypr) {
      const prev = await this.hypr.json('activewindow');
      const w = await this.hypr.findWindow(process.pid, 'Link our PAIN');
      if (!w || (prev && prev.address === w.address)) return;
      await this.hypr.windowOp(w, 'focus');
      await sleep(2000);
      if (prev && prev.address) await this.hypr.windowOp(prev, 'focus');
      return;
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(true);
    win.focus();
    await sleep(2000);
    if (win.isDestroyed()) return;
    win.setAlwaysOnTop(false);
    win.blur();
  }

  clearFx(key) {
    const timer = this.fxTimers.get(key);
    if (timer) clearInterval(timer);
    this.fxTimers.delete(key);
  }
}

module.exports = { MalusManager };
