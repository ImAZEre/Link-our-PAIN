'use strict';

const { run, which, isWayland } = require('./proc');
const { FILTER_IDS, COLOR, buildShader, magMatrix } = require('./screen-filters');

// Wayland transform values turn counter-clockwise; Windows turns clockwise.
const TURNS = { rotate_180: 2, rotate_90_right: 3, rotate_90_left: 1 };
const BRIGHTNESS = { brightness_min: 15, eco_mode: 35, brightness_max: 100 };
const SYSTEM_IDS = new Set([...FILTER_IDS, ...Object.keys(TURNS), ...Object.keys(BRIGHTNESS), 'full_mute', 'volume_yoyo']);

const ps = (command) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], 8000);

class SystemEffects {
  constructor({ hypr, win, getMonitor }) {
    this.hypr = hypr;
    this.win = win;
    this.getMonitor = getMonitor;
    this.x11 = process.platform === 'linux' && !isWayland() && Boolean(process.env.DISPLAY);
    this.state = { turns: 0, filter: '', bright: null, mute: false };
    this.saved = {};
  }

  get hasHypr() { return Boolean(this.hypr && this.hypr.available); }
  get hasWin() { return Boolean(this.win && this.win.alive); }

  // Reconciles OS state with the active maluses and returns the ids handled natively.
  async sync(counts) {
    const ids = Object.keys(counts).filter((id) => counts[id] > 0 && SYSTEM_IDS.has(id));
    const applied = new Set();

    const rotIds = ids.filter((id) => TURNS[id]);
    const turns = rotIds.reduce((sum, id) => sum + TURNS[id] * counts[id], 0) % 4;
    if (turns !== this.state.turns) {
      if (turns === 0) { await this.unrotate(); this.state.turns = 0; this.rotOk = true; }
      else { this.rotOk = await this.rotate(turns); this.state.turns = turns; }
    }
    if (rotIds.length && (turns === 0 ? this.canRotate() : this.rotOk)) rotIds.forEach((id) => applied.add(id));

    const filterIds = ids.filter((id) => FILTER_IDS.includes(id) && (this.hasHypr || (this.hasWin && COLOR[id])));
    const key = filterIds.sort().map((id) => `${id}:${counts[id]}`).join(',');
    if (key !== this.state.filter) {
      this.state.filter = key;
      if (this.hasHypr) this.filterOk = await this.hypr.shader(buildShader(counts));
      else if (this.hasWin) {
        const m = magMatrix(new Set(filterIds));
        this.filterOk = (await this.win.request(m ? `color ${m.map((v) => v.toFixed(4)).join(' ')}` : 'uncolor')) === 'ok';
      }
    }
    if (this.filterOk) filterIds.forEach((id) => applied.add(id));

    const brightIds = ids.filter((id) => BRIGHTNESS[id]);
    const level = brightIds.length ? Math.min(...brightIds.map((id) => BRIGHTNESS[id])) : null;
    if (level !== this.state.bright) {
      this.state.bright = level;
      if (level === null) await this.restoreBrightness();
      else this.brightOk = await this.brightness(level);
    }
    if (level !== null && this.brightOk) brightIds.forEach((id) => applied.add(id));

    const mute = ids.includes('full_mute');
    if (mute !== this.state.mute) {
      this.state.mute = mute;
      this.muteOk = await this.mute(mute);
    }
    if (mute && this.muteOk) applied.add('full_mute');

    const yoyo = ids.includes('volume_yoyo');
    if (yoyo && !this.yoyo) this.yoyoOk = await this.startYoyo();
    if (!yoyo && this.yoyo) await this.stopYoyo();
    if (yoyo && this.yoyoOk) applied.add('volume_yoyo');

    return applied;
  }

  async restoreAll() {
    await this.sync({});
  }

  // ---- rotation ----
  canRotate() { return this.hasHypr || this.hasWin || (this.x11 && which('xrandr')); }

  async rotate(turns) {
    if (this.hasHypr) {
      const mon = this.getMonitor();
      return mon ? this.hypr.rotate(mon, turns) : false;
    }
    if (this.hasWin) return (await this.win.request(`rotate ${(4 - turns) % 4}`, 8000)) === 'ok';
    if (this.x11 && which('xrandr')) {
      const names = ['normal', 'left', 'inverted', 'right'];
      if (!this.saved.xrandr) {
        const out = await run('xrandr', ['--current']);
        const lines = out.stdout.split('\n').filter((l) => / connected (primary )?\d+x\d+/.test(l));
        const line = lines.find((l) => l.includes(' primary ')) || lines[0];
        if (!line) return false;
        const m = line.match(/\d+x\d+\+-?\d+\+-?\d+ (left|right|inverted)/);
        this.saved.xrandr = { name: line.split(' ')[0], rot: m ? m[1] : 'normal' };
      }
      const next = names[(names.indexOf(this.saved.xrandr.rot) + turns) % 4];
      return (await run('xrandr', ['--output', this.saved.xrandr.name, '--rotate', next])).ok;
    }
    return false;
  }

  async unrotate() {
    if (this.hasHypr) await this.hypr.unrotate();
    else if (this.hasWin) await this.win.request('unrotate', 8000);
    else if (this.saved.xrandr) await run('xrandr', ['--output', this.saved.xrandr.name, '--rotate', this.saved.xrandr.rot]);
    delete this.saved.xrandr;
  }

  // ---- brightness ----
  async brightness(level) {
    if (process.platform === 'win32') {
      if (this.saved.bright === undefined) {
        const cur = await ps('(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness');
        const v = parseInt(cur.stdout, 10);
        if (!cur.ok || Number.isNaN(v)) return false;
        this.saved.bright = v;
      }
      return this.setWinBrightness(level);
    }
    if (!which('brightnessctl')) return false;
    if (this.saved.bright === undefined) {
      const cur = await run('brightnessctl', ['-m', '-c', 'backlight']);
      const v = parseInt(cur.stdout.split(',')[2], 10);
      if (!cur.ok || Number.isNaN(v)) return false;
      this.saved.bright = v;
    }
    return (await run('brightnessctl', ['-q', '-c', 'backlight', 'set', `${level}%`])).ok;
  }

  async setWinBrightness(level) {
    return (await ps(`Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]1;Brightness=[byte]${level}} | Out-Null`)).ok;
  }

  async restoreBrightness() {
    if (this.saved.bright === undefined) return;
    const v = this.saved.bright;
    delete this.saved.bright;
    if (process.platform === 'win32') await this.setWinBrightness(v);
    else await run('brightnessctl', ['-q', '-c', 'backlight', 'set', String(v)]);
  }

  // ---- audio ----
  async volume() {
    if (this.hasWin) {
      const res = await this.win.request('getvol');
      if (!res || res === 'fail') return null;
      const [v, m] = res.split(' ');
      return { level: Number(v), muted: m === '1' };
    }
    if (which('pactl')) {
      const vol = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
      const mute = await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@']);
      const m = vol.stdout.match(/(\d+)%/);
      if (vol.ok && m) return { level: Number(m[1]), muted: /yes/i.test(mute.stdout) };
    }
    if (which('wpctl')) {
      const res = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']);
      const m = res.stdout.match(/([\d.]+)/);
      if (res.ok && m) return { level: Math.round(Number(m[1]) * 100), muted: res.stdout.includes('MUTED') };
    }
    return null;
  }

  async setVolume(level) {
    level = Math.round(level);
    if (this.hasWin) return this.win.request(`vol ${level}`);
    if (which('pactl')) return run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${level}%`]);
    return run('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${level}%`]);
  }

  async mute(on) {
    if (this.hasWin) return (await this.win.request(on ? 'mute' : 'unmute')) === 'ok';
    let target = on;
    if (on) {
      const cur = await this.volume();
      if (!cur) return false;
      this.saved.muted = cur.muted;
    } else {
      if (this.saved.muted === undefined) return true;
      target = this.saved.muted;
      delete this.saved.muted;
    }
    const v = target ? '1' : '0';
    if (which('pactl')) return (await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', v])).ok;
    return (await run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', v])).ok;
  }

  async startYoyo() {
    const cur = await this.volume();
    if (!cur) return false;
    this.saved.volume = cur.level;
    // Never push the volume far above what the player had set.
    const high = Math.min(100, Math.max(cur.level, 20));
    const low = Math.max(5, Math.round(high * 0.3));
    let phase = 0;
    this.yoyo = setInterval(() => {
      phase += 0.25;
      this.setVolume(low + (high - low) * (0.5 + 0.5 * Math.cos(phase)));
    }, 150);
    return true;
  }

  async stopYoyo() {
    clearInterval(this.yoyo);
    this.yoyo = null;
    if (this.hasWin) await this.win.request('unvol');
    else if (this.saved.volume !== undefined) await this.setVolume(this.saved.volume);
    delete this.saved.volume;
  }
}

module.exports = { SystemEffects, SYSTEM_IDS };
