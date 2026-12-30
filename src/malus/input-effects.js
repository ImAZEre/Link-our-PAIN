'use strict';

const fs = require('fs');
const { run, which, isWayland, extract, LineHelper } = require('./proc');
const { PointerSim, MOTION_IDS } = require('./pointer-sim');

const TRANSFORM_IDS = new Set(['invert_mouse_axes', 'invert_mouse_x', 'invert_mouse_y', 'os_invert_combo', 'snail_mouse', 'hyper_mouse', 'mouse_lag']);
const PERIODIC = { crazy_wheel: 6000, ghost_click: 10000, caps_chaos: 4000 };
const RELATIVE_IDS = new Set(['duck_steal_cursor', 'cursor_teleport', 'drunk_cursor', 'corner_magnet', 'mouse_gravity']);
const INPUT_IDS = new Set([...MOTION_IDS, ...TRANSFORM_IDS, ...Object.keys(PERIODIC), 'swap_mouse_buttons', 'invisible_cursor', 'loud_keyboard']);

function computeTransform(ids) {
  let fx = 1;
  let fy = 1;
  if (ids.has('invert_mouse_axes')) { fx = -fx; fy = -fy; }
  if (ids.has('invert_mouse_x')) fx = -fx;
  if (ids.has('os_invert_combo')) fx = -fx;
  if (ids.has('invert_mouse_y')) fy = -fy;
  let speed = 1;
  if (ids.has('snail_mouse')) speed *= 0.35;
  if (ids.has('hyper_mouse')) speed *= 3;
  return { fx, fy, speed, lag: ids.has('mouse_lag') };
}

const GNOME_MOUSE = 'org.gnome.desktop.peripherals.mouse';
const GNOME_TOUCHPAD = 'org.gnome.desktop.peripherals.touchpad';
const isGnome = () => isWayland() && /gnome|unity|ubuntu/i.test(process.env.XDG_CURRENT_DESKTOP || '') && which('gsettings');

function canUinput() {
  if (process.platform !== 'linux' || !which('python3')) return false;
  try { fs.accessSync('/dev/uinput', fs.constants.W_OK); return true; } catch { return false; }
}

class InputEffects {
  constructor({ hypr, win, getBounds, onCursor, onEvent, readFallbackCursor }) {
    this.readFallbackCursor = readFallbackCursor;
    this.gnomeSaved = new Map();
    this.hypr = hypr;
    this.win = win;
    this.getBounds = getBounds;
    this.onCursor = onCursor;
    this.sim = new PointerSim();
    if (onEvent) this.sim.onEvent = onEvent;
    this.active = new Map();
    this.timers = new Map();
    this.x11 = process.platform === 'linux' && !isWayland() && Boolean(process.env.DISPLAY);
    this.capsToggled = false;
    this.xinputSaved = new Map();
    this.loop = null;
    this.ticking = false;
  }

  get hasHypr() { return Boolean(this.hypr && this.hypr.available); }
  get hasWin() { return Boolean(this.win && this.win.alive); }
  get canWarp() { return this.hasHypr || this.hasWin || (this.x11 && which('xdotool')); }

  async uinput() {
    if (this.uinputHelper && this.uinputHelper.alive) return this.uinputHelper;
    if (!canUinput()) return null;
    if (!this.uinputStarting) {
      this.uinputStarting = (async () => {
        const helper = new LineHelper('python3', [extract('uinput-helper.py')]);
        const ok = await helper.ready;
        if (ok && this.hasHypr && this.hypr.lua) {
          // Keep injected motion independent from the inversion applied to real mice.
          await this.hypr.cmd('/eval hl.device({ name = "link-our-pain-mouse", rotation = 0, sensitivity = 0, accel_profile = "flat", left_handed = false, natural_scroll = false })');
        }
        this.uinputHelper = ok ? helper : null;
        this.uinputStarting = null;
        return this.uinputHelper;
      })();
    }
    return this.uinputStarting;
  }

  ids() { return new Set(this.active.values()); }

  async start(instance) {
    const { id, instanceId } = instance;
    if (!INPUT_IDS.has(id)) return false;
    let ok = false;
    if (MOTION_IDS.has(id)) {
      ok = this.canWarp || (RELATIVE_IDS.has(id) && Boolean(await this.uinput()));
      if (ok) {
        this.sim.add(instanceId, id);
        this.ensureLoop();
      }
    } else if (TRANSFORM_IDS.has(id)) {
      this.active.set(instanceId, id);
      ok = await this.applyTransform();
      if (!ok) this.active.delete(instanceId);
    } else if (id === 'swap_mouse_buttons') ok = await this.swap(true);
    else if (id === 'invisible_cursor') ok = await this.hideCursor(true);
    else if (id === 'loud_keyboard') ok = await this.watchKeys(true);
    else if (PERIODIC[id]) ok = await this.startPeriodic(instanceId, id);
    if (ok) this.active.set(instanceId, id);
    return ok;
  }

  async stop(instanceId) {
    const id = this.active.get(instanceId);
    if (!id) return;
    this.active.delete(instanceId);
    this.sim.remove(instanceId);
    clearTimeout(this.timers.get(instanceId));
    this.timers.delete(instanceId);
    if (TRANSFORM_IDS.has(id)) await this.applyTransform();
    if (this.ids().has(id)) return;
    if (id === 'swap_mouse_buttons') await this.swap(false);
    if (id === 'invisible_cursor') await this.hideCursor(false);
    if (id === 'loud_keyboard') await this.watchKeys(false);
    if (id === 'caps_chaos') await this.restoreCaps();
  }

  async stopAll() {
    for (const id of [...this.active.keys()]) await this.stop(id);
    this.sim.clear();
    await this.restoreCaps();
  }

  async shutdown() {
    await this.stopAll();
    clearInterval(this.loop);
    this.loop = null;
    if (this.uinputHelper) this.uinputHelper.stop();
  }

  // ---- pointer transform -------------------------------------------------

  async applyTransform() {
    const { fx, fy, speed, lag } = computeTransform(this.ids());
    const neutral = fx === 1 && fy === 1 && speed === 1 && !lag;
    if (this.hasWin) return (await this.win.request(`transform ${(fx * speed).toFixed(3)} ${(fy * speed).toFixed(3)} ${lag ? 1 : 0}`)) === 'ok';

    if (this.hasHypr) {
      let sx = fx;
      let sy = fy;
      // Native 180° rotation is smoother than warping and works in games.
      if (fx === -1 && fy === -1) {
        const base = this.baseRotation ?? (Number(await this.hypr.option('input:rotation')) || 0);
        this.baseRotation = base;
        if (await this.hypr.set('input:rotation', (base + 180) % 360)) { sx = 1; sy = 1; }
      } else if (this.baseRotation !== undefined) {
        await this.hypr.unset('input:rotation');
        this.baseRotation = undefined;
      }
      if (this.hypr.lua) return this.hypr.call('transform', sx * speed, sy * speed, lag);
      let k = speed;
      if (speed !== 1 && await this.hypr.set('input:sensitivity', speed < 1 ? -0.7 : 1)) k = 1;
      else await this.hypr.unset('input:sensitivity');
      this.sim.setTransform(sx * k, sy * k, lag);
      this.ensureLoop();
      return true;
    }

    if (this.x11 && which('xdotool')) {
      this.sim.setTransform(fx * speed, fy * speed, lag);
      this.ensureLoop();
      return true;
    }
    if (this.x11 && which('xinput') && !lag && speed === 1) {
      if (neutral) { await this.restoreXinput(); return true; }
      const list = await run('xinput', ['list', '--short']);
      const ids = [...list.stdout.matchAll(/id=(\d+)\s+\[slave\s+pointer/g)].map((m) => m[1]);
      let any = false;
      for (const dev of ids) {
        if (!this.xinputSaved.has(dev)) {
          const props = await run('xinput', ['list-props', dev]);
          const m = props.stdout.match(/Coordinate Transformation Matrix \(\d+\):\s*(.+)/);
          if (!m) continue;
          this.xinputSaved.set(dev, m[1].split(',').map((v) => v.trim()));
        }
        const matrix = [fx, 0, fx < 0 ? 1 : 0, 0, fy, fy < 0 ? 1 : 0, 0, 0, 1].map(String);
        if ((await run('xinput', ['set-prop', dev, 'Coordinate Transformation Matrix', ...matrix])).ok) any = true;
      }
      return any;
    }
    if (isGnome()) {
      await this.gnomeRestore('speed');
      if (speed === 1) return neutral;
      if (fx !== 1 || fy !== 1 || lag) return false;
      return this.gnomeSet('speed', speed < 1 ? '-0.8' : '1.0');
    }
    return neutral;
  }

  // GNOME on Wayland only exposes pointer speed and handedness.
  async gnomeSet(key, value) {
    let ok = false;
    for (const schema of [GNOME_MOUSE, GNOME_TOUCHPAD]) {
      const id = `${schema} ${key}`;
      if (!this.gnomeSaved.has(id)) {
        const cur = await run('gsettings', ['get', schema, key]);
        if (!cur.ok) continue;
        this.gnomeSaved.set(id, cur.stdout.trim());
      }
      const next = typeof value === 'function' ? value(this.gnomeSaved.get(id)) : value;
      if ((await run('gsettings', ['set', schema, key, next])).ok) ok = true;
    }
    return ok;
  }

  async gnomeRestore(key) {
    for (const [id, old] of this.gnomeSaved) {
      const [schema, k] = id.split(' ');
      if (k !== key) continue;
      await run('gsettings', ['set', schema, key, old]);
      this.gnomeSaved.delete(id);
    }
  }

  async restoreXinput() {
    for (const [dev, matrix] of this.xinputSaved) await run('xinput', ['set-prop', dev, 'Coordinate Transformation Matrix', ...matrix]);
    this.xinputSaved.clear();
  }

  async swap(on) {
    if (this.hasWin) return (await this.win.request(on ? 'swap' : 'unswap')) === 'ok';
    if (this.hasHypr) {
      if (!on) return this.hypr.unset('input:left_handed');
      const base = Boolean(await this.hypr.option('input:left_handed'));
      return this.hypr.set('input:left_handed', !base);
    }
    if (this.x11 && which('xmodmap')) {
      if (!on) {
        if (!this.savedMap) return true;
        const map = this.savedMap;
        this.savedMap = null;
        return (await run('xmodmap', ['-e', `pointer = ${map.join(' ')}`])).ok;
      }
      const res = await run('xmodmap', ['-pp']);
      const map = [...res.stdout.matchAll(/^\s*(\d+)\s+(\d+)\s*$/gm)].map((m) => m[2]);
      if (map.length < 3) return false;
      this.savedMap = map;
      const next = [...map];
      [next[0], next[2]] = [next[2], next[0]];
      return (await run('xmodmap', ['-e', `pointer = ${next.join(' ')}`])).ok;
    }
    if (isGnome()) {
      if (!on) { await this.gnomeRestore('left-handed'); return true; }
      return this.gnomeSet('left-handed', (old) => (old === 'true' ? 'false' : 'true'));
    }
    return false;
  }

  async hideCursor(on) {
    if (!this.hasHypr) return false;
    return on ? this.hypr.set('cursor:invisible', true) : this.hypr.unset('cursor:invisible');
  }

  async watchKeys(on) {
    if (this.hasWin) return (await this.win.request(`keys ${on ? 1 : 0}`)) === 'ok';
    if (this.hasHypr && this.hypr.lua) return this.hypr.call('keys', on);
    return false;
  }

  // ---- periodic injections -----------------------------------------------

  async injector(id) {
    if (this.hasWin) {
      return {
        crazy_wheel: (n) => this.win.request(`wheel ${n}`),
        ghost_click: () => this.win.request('rclick'),
        caps_chaos: () => this.win.request('caps')
      }[id];
    }
    if (this.x11 && which('xdotool')) {
      return {
        crazy_wheel: (n) => run('xdotool', ['click', '--repeat', String(Math.abs(n)), n > 0 ? '4' : '5']),
        ghost_click: () => run('xdotool', ['click', '3']),
        caps_chaos: () => run('xdotool', ['key', 'Caps_Lock'])
      }[id];
    }
    const u = await this.uinput();
    if (u) {
      return {
        crazy_wheel: (n) => u.send(`w ${n}`),
        ghost_click: () => u.send('c right'),
        caps_chaos: () => u.send('k caps')
      }[id];
    }
    if (which('ydotool') && process.env.YDOTOOL_SOCKET) {
      return {
        crazy_wheel: (n) => run('ydotool', ['mousemove', '--wheel', '-x', '0', '-y', String(n)]),
        ghost_click: () => run('ydotool', ['click', '0xC1']),
        caps_chaos: () => run('ydotool', ['key', '58:1', '58:0'])
      }[id];
    }
    if (this.hasHypr && this.hypr.lua) {
      return {
        crazy_wheel: async (n) => { for (let i = 0; i < Math.abs(n); i += 1) await this.hypr.call('key', n > 0 ? 'Up' : 'Down'); },
        ghost_click: () => this.hypr.call('key', 'mouse:273'),
        caps_chaos: null
      }[id];
    }
    if (id === 'crazy_wheel' && isWayland() && which('wtype')) {
      return (n) => run('wtype', Array.from({ length: Math.abs(n) }, () => ['-k', n > 0 ? 'Up' : 'Down']).flat());
    }
    return null;
  }

  async startPeriodic(instanceId, id) {
    const fire = await this.injector(id);
    if (!fire) return false;
    const every = PERIODIC[id];
    const schedule = (delay) => {
      this.timers.set(instanceId, setTimeout(async () => {
        if (id === 'caps_chaos') this.capsToggled = !this.capsToggled;
        const n = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.floor(Math.random() * 4));
        await fire(n);
        if (this.timers.has(instanceId)) schedule(id === 'caps_chaos' ? 2000 + Math.random() * 5000 : every);
      }, delay));
    };
    schedule(id === 'caps_chaos' ? 300 : 1500);
    return true;
  }

  async restoreCaps() {
    if (this.hasWin) {
      this.capsToggled = false;
      await this.win.request('uncaps');
      return;
    }
    if (!this.capsToggled) return;
    this.capsToggled = false;
    const fire = await this.injector('caps_chaos');
    if (fire) await fire();
  }

  // ---- motion loop ---------------------------------------------------------

  setWatching(on) {
    this.watching = on && (this.canWarp || Boolean(this.readFallbackCursor && this.x11));
    if (this.watching) this.ensureLoop();
  }

  ensureLoop() {
    if (this.loop) return;
    this.lastTick = Date.now();
    this.loop = setInterval(() => this.tick(), 16);
  }

  async readCursor() {
    if (this.hasHypr) return this.hypr.cursor();
    if (this.hasWin) {
      const res = await this.win.request('pos', 500);
      if (!res || res === 'fail') return null;
      const [x, y] = res.split(' ').map(Number);
      return { x, y };
    }
    const res = await run('xdotool', ['getmouselocation', '--shell'], 800);
    const x = res.stdout.match(/X=(-?\d+)/);
    const y = res.stdout.match(/Y=(-?\d+)/);
    return x && y ? { x: Number(x[1]), y: Number(y[1]) } : null;
  }

  async warp(x, y) {
    if (this.hasHypr) return this.hypr.warp(x, y);
    if (this.hasWin) return this.win.request(`warp ${x} ${y}`, 500);
    return run('xdotool', ['mousemove', String(x), String(y)], 800);
  }

  async tick() {
    if (this.ticking) return;
    if (!this.sim.busy && !this.watching) {
      clearInterval(this.loop);
      this.loop = null;
      return;
    }
    this.ticking = true;
    try {
      const now = Date.now();
      const dt = Math.min(100, now - this.lastTick);
      this.lastTick = now;
      if (!this.canWarp) {
        if (this.sim.busy) {
          const d = this.sim.stepRelative(dt);
          if (d && this.uinputHelper) this.uinputHelper.send(`m ${d.x} ${d.y}`);
        }
        if (this.watching) {
          const p = this.readFallbackCursor();
          if (!this.sent || this.sent.x !== p.x || this.sent.y !== p.y) {
            this.sent = p;
            this.onCursor(p);
          }
        }
        return;
      }
      const abs = await this.readCursor();
      if (!abs) return;
      const b = this.getBounds();
      let rel = { x: abs.x - b.x, y: abs.y - b.y };
      const inside = rel.x >= 0 && rel.y >= 0 && rel.x < b.width && rel.y < b.height;
      if (this.sim.busy) {
        if (inside) {
          const next = this.sim.step(rel, dt, b);
          if (next) {
            await this.warp(next.x + b.x, next.y + b.y);
            rel = next;
          }
        } else {
          this.sim.last = null;
        }
      }
      if (this.watching && (!this.sent || this.sent.x !== rel.x || this.sent.y !== rel.y)) {
        this.sent = rel;
        this.onCursor({ x: rel.x / (b.scale || 1), y: rel.y / (b.scale || 1) });
      }
    } catch {
      // A missed frame is harmless.
    } finally {
      this.ticking = false;
    }
  }
}

module.exports = { InputEffects, INPUT_IDS, computeTransform };
