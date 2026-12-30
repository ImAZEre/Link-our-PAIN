'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { extract, runtimeDir } = require('./proc');

function lua(value) {
  if (typeof value === 'string') return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  return String(Boolean(value));
}

class Hyprland {
  constructor(onEvent) {
    this.onEvent = onEvent || (() => {});
    this.dir = path.join(process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.()}`, 'hypr', process.env.HYPRLAND_INSTANCE_SIGNATURE || '');
    this.lua = false;
    this.available = false;
    this.legacySaved = new Map();
    this.legacyRotation = null;
    this.shaderSeq = 0;
    this.armed = false;
  }

  static present() {
    return process.platform === 'linux' && Boolean(process.env.HYPRLAND_INSTANCE_SIGNATURE);
  }

  cmd(command, timeout = 1500) {
    return new Promise((resolve) => {
      let data = '';
      const sock = net.createConnection(path.join(this.dir, '.socket.sock'));
      const finish = (value) => { sock.destroy(); resolve(value); };
      sock.setTimeout(timeout, () => finish(null));
      sock.on('connect', () => sock.write(command));
      sock.on('data', (chunk) => { data += chunk; });
      sock.on('end', () => finish(data.trim()));
      sock.on('error', () => finish(null));
    });
  }

  async json(command) {
    try { return JSON.parse(await this.cmd(`j/${command}`)); } catch { return null; }
  }

  async init() {
    if (!Hyprland.present()) return false;
    if (!(await this.json('monitors'))) return false;
    this.available = true;
    const probe = await this.cmd('/eval local probe = 1');
    if (probe === 'ok') {
      this.script = extract('hyprland.lua');
      this.lua = await this.load();
      if (!this.lua) { this.available = false; return false; }
      this.listen();
      this.beat = setInterval(() => this.heartbeat(), 3000);
      this.beat.unref();
    }
    return true;
  }

  async load() {
    return (await this.cmd(`/eval dofile(${lua(this.script)})`)) === 'ok';
  }

  async heartbeat() {
    const res = await this.cmd('/eval if link_our_pain then link_our_pain.heartbeat() end');
    if (res === 'ok' && (await this.cmd('/repl return tostring(link_our_pain ~= nil)')) === 'false') {
      // The user reloaded their config; reinstall.
      if (await this.load()) {
        if (this.armed) await this.call('arm', true);
        if (this.ruleArgs) await this.call('overlay_rule', ...this.ruleArgs);
      }
    }
  }

  listen() {
    const sock = net.createConnection(path.join(this.dir, '.socket2.sock'));
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (line.startsWith('custom>>linkourpain ')) this.onEvent(line.slice(20));
      }
    });
    sock.on('error', () => {});
    sock.unref();
    this.events = sock;
  }

  async call(fn, ...args) {
    const res = await this.cmd(`/eval link_our_pain.${fn}(${args.map(lua).join(', ')})`);
    return res === 'ok';
  }

  async arm(on) {
    this.armed = on;
    if (this.lua) await this.call('arm', on);
  }

  async option(key) {
    const res = await this.json(`getoption ${key}`);
    if (!res) return undefined;
    for (const k of ['float', 'int', 'bool', 'str']) {
      if (k in res) return res[k] === '[[EMPTY]]' ? '' : res[k];
    }
    return undefined;
  }

  async set(key, value) {
    if (this.lua) return this.call('set', key.replace(/:/g, '.'), value);
    if (!this.legacySaved.has(key)) {
      const old = await this.option(key);
      if (old === undefined) return false;
      this.legacySaved.set(key, old);
    }
    const v = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    return (await this.cmd(`/keyword ${key} ${v}`)) === 'ok';
  }

  async unset(key) {
    if (this.lua) return this.call('unset', key.replace(/:/g, '.'));
    if (!this.legacySaved.has(key)) return true;
    let old = this.legacySaved.get(key);
    this.legacySaved.delete(key);
    if (typeof old === 'boolean') old = old ? 1 : 0;
    if (old === '') old = '[[EMPTY]]';
    return (await this.cmd(`/keyword ${key} ${old}`)) === 'ok';
  }

  async cursor() {
    const res = await this.cmd('/cursorpos', 500);
    const m = res && res.match(/^(-?[\d.]+),\s*(-?[\d.]+)/);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  }

  async warp(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (this.lua) return this.call('warp', x, y);
    return (await this.cmd(`/dispatch movecursor ${x} ${y}`, 500)) === 'ok';
  }

  async monitors() {
    const list = (await this.json('monitors')) || [];
    return list.map((m) => {
      const turned = m.transform % 2 === 1;
      const w = (turned ? m.height : m.width) / m.scale;
      const h = (turned ? m.width : m.height) / m.scale;
      return { name: m.name, x: m.x, y: m.y, width: Math.round(w), height: Math.round(h), focused: m.focused, raw: m };
    });
  }

  async activeMonitor() {
    const list = await this.monitors();
    return list.find((m) => m.focused) || list[0] || null;
  }

  async prepareOverlay(mon) {
    if (this.lua) {
      this.ruleArgs = [mon.width, mon.height, mon.name];
      return this.call('overlay_rule', ...this.ruleArgs);
    }
    const rules = ['float', 'pin', 'noinitialfocus', 'noanim', 'noblur', 'noshadow', 'noborder', 'noshadow', `size ${mon.width} ${mon.height}`, 'move 0 0', `monitor ${mon.name}`];
    for (const r of rules) await this.cmd(`/keyword windowrulev2 ${r}, initialTitle:^(PAIN Overlay)$`);
    return true;
  }

  async findWindow(pid, title) {
    const clients = (await this.json('clients')) || [];
    return clients.find((c) => c.pid === pid && (c.initialTitle === title || c.title === title)) || null;
  }

  async windowOp(win, op, x, y) {
    const sel = `address:${win.address}`;
    if (this.lua) {
      const w = lua(sel);
      const d = {
        float: `hl.dsp.window.float({ action = "on", window = ${w} })`,
        tile: `hl.dsp.window.float({ action = "off", window = ${w} })`,
        move: `hl.dsp.window.move({ window = ${w}, x = ${Math.round(x || 0)}, y = ${Math.round(y || 0)} })`,
        resize: `hl.dsp.window.resize({ window = ${w}, x = ${Math.round(x || 0)}, y = ${Math.round(y || 0)} })`,
        focus: `hl.dsp.focus({ window = ${w} })`,
        top: `hl.dsp.window.alter_zorder({ window = ${w}, mode = "top" })`,
        pin: `hl.dsp.window.pin({ window = ${w} })`,
        still: `hl.dsp.window.set_prop({ window = ${w}, prop = "no_anim", value = "1" })`,
        anim: `hl.dsp.window.set_prop({ window = ${w}, prop = "no_anim", value = "unset" })`
      }[op];
      return (await this.cmd(`/eval hl.dispatch(${d})`)) === 'ok';
    }
    const d = {
      float: `setfloating ${sel}`,
      tile: `settiled ${sel}`,
      move: `movewindowpixel exact ${Math.round(x || 0)} ${Math.round(y || 0)},${sel}`,
      resize: `resizewindowpixel exact ${Math.round(x || 0)} ${Math.round(y || 0)},${sel}`,
      focus: `focuswindow ${sel}`,
      top: `alterzorder top,${sel}`,
      pin: `pin ${sel}`,
      still: `setprop ${sel} noanim 1`,
      anim: `setprop ${sel} noanim unset`
    }[op];
    return (await this.cmd(`/dispatch ${d}`)) === 'ok';
  }

  async rotate(mon, quarterTurns) {
    const r = this.rotated || mon.raw;
    this.rotated = r;
    const mode = `${r.width}x${r.height}@${r.refreshRate}`;
    const pos = `${r.x}x${r.y}`;
    const t = ((r.transform & 3) + quarterTurns) % 4 | (r.transform & 4);
    if (this.lua) return this.call('rotate', r.name, mode, pos, r.scale, t, r.transform);
    this.legacyRotation = `${r.name},${mode},${pos},${r.scale},transform,${r.transform}`;
    return (await this.cmd(`/keyword monitor ${r.name},${mode},${pos},${r.scale},transform,${t}`)) === 'ok';
  }

  async unrotate() {
    if (!this.rotated) return;
    this.rotated = null;
    if (this.lua) await this.call('unrotate');
    else if (this.legacyRotation) await this.cmd(`/keyword monitor ${this.legacyRotation}`);
    this.legacyRotation = null;
  }

  async shader(shader) {
    const previous = this.shaderFile;
    if (!shader) {
      this.shaderFile = null;
      await this.unset('decoration:screen_shader');
      await this.unset('debug:damage_tracking');
    } else {
      this.shaderSeq += 1;
      const file = path.join(runtimeDir(), `fx-${this.shaderSeq}.frag`);
      fs.writeFileSync(file, shader.source);
      if (shader.animated) await this.set('debug:damage_tracking', 0);
      else await this.unset('debug:damage_tracking');
      const ok = await this.set('decoration:screen_shader', file);
      if (!ok) return false;
      this.shaderFile = file;
    }
    if (previous) fs.rm(previous, { force: true }, () => {});
    return true;
  }

  async restore() {
    if (!this.available) return;
    if (this.lua) {
      await this.call('restore');
      this.rotated = null;
      this.shaderFile = null;
    } else {
      await this.unrotate();
      for (const key of [...this.legacySaved.keys()]) await this.unset(key);
      this.shaderFile = null;
    }
  }

  async shutdown() {
    if (!this.available) return;
    clearInterval(this.beat);
    await this.restore();
    if (this.lua) await this.call('shutdown');
    if (this.events) this.events.destroy();
    this.available = false;
  }
}

module.exports = { Hyprland };
