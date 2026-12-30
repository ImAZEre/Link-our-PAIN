'use strict';

const { execFile, execSync } = require('child_process');

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 1500 }, (error) => resolve(!error));
  });
}

function which(cmd) {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

class InputEffects {
  constructor() {
    this.timers = new Map();
    this.screen = { width: 1920, height: 1080 };
  }

  setScreen(size) {
    this.screen = size;
  }

  start(instance) {
    this.stop(instance.instanceId);
    const id = instance.id;
    if (id === 'duck_steal_cursor') this.loop(instance.instanceId, () => this.nudgeToEdge(), 12000);
    if (id === 'cursor_teleport') this.loop(instance.instanceId, () => this.nudge(80), 5000);
    if (id === 'drunk_cursor') this.loop(instance.instanceId, () => this.nudge(12), 180);
    if (id === 'corner_magnet') this.loop(instance.instanceId, () => this.moveToward(0, 0, 18), 80);
    if (id === 'mouse_gravity') this.loop(instance.instanceId, () => this.nudgeXY(0, 10), 120);
    if (id === 'crazy_wheel') this.loop(instance.instanceId, () => this.wheel(), 6000);
    if (id === 'ghost_click') this.loop(instance.instanceId, () => this.rightClick(), 10000);
    if (id === 'caps_chaos') this.loop(instance.instanceId, () => this.caps(), 2500);
    if (id === 'cursor_freeze') this.loop(instance.instanceId, () => this.freeze(), 8000);
    if (id === 'bounce_mouse') this.loop(instance.instanceId, () => this.bounce(), 120);
    if (id === 'forbidden_zone') this.loop(instance.instanceId, () => this.repelCenter(), 80);
    if (id === 'mouse_lag') this.loop(instance.instanceId, () => this.nudge(4), 90);
  }

  stop(instanceId) {
    const timer = this.timers.get(instanceId);
    if (timer) clearInterval(timer);
    this.timers.delete(instanceId);
  }

  stopAll() {
    for (const id of [...this.timers.keys()]) this.stop(id);
  }

  loop(id, fn, ms) {
    fn();
    this.timers.set(id, setInterval(fn, ms));
  }

  async pointer() {
    if (which('hyprctl')) {
      return null;
    }
    return null;
  }

  async moveTo(x, y) {
    const nx = Math.max(0, Math.min(this.screen.width - 1, Math.round(x)));
    const ny = Math.max(0, Math.min(this.screen.height - 1, Math.round(y)));
    if (which('hyprctl')) return run('hyprctl', ['dispatch', 'movecursor', String(nx), String(ny)]);
    if (which('xdotool')) return run('xdotool', ['mousemove', String(nx), String(ny)]);
    if (which('ydotool')) return run('ydotool', ['mousemove', '--absolute', String(nx), String(ny)]);
    return false;
  }

  async nudge(radius) {
    const x = Math.random() * this.screen.width;
    const y = Math.random() * this.screen.height;
    return this.moveTo(x + (Math.random() * radius * 2 - radius), y);
  }

  async nudgeXY(dx, dy) {
    return this.moveTo(this.screen.width / 2 + dx, Math.min(this.screen.height - 2, this.screen.height / 2 + dy + Math.random() * 40));
  }

  async nudgeToEdge() {
    const edge = Math.floor(Math.random() * 4);
    if (edge === 0) return this.moveTo(2, this.screen.height / 2);
    if (edge === 1) return this.moveTo(this.screen.width - 3, this.screen.height / 2);
    if (edge === 2) return this.moveTo(this.screen.width / 2, 2);
    return this.moveTo(this.screen.width / 2, this.screen.height - 3);
  }

  async moveToward(tx, ty, step) {
    return this.moveTo(tx + step, ty + step);
  }

  async freeze() {
    const x = Math.random() * this.screen.width;
    const y = Math.random() * this.screen.height;
    const end = Date.now() + 1500;
    while (Date.now() < end) {
      await this.moveTo(x, y);
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  async bounce() {
    return this.moveTo(this.screen.width / 2, this.screen.height / 2);
  }

  async repelCenter() {
    return this.moveTo(this.screen.width / 2 + 160, this.screen.height / 2 + 40);
  }

  async wheel() {
    if (which('xdotool')) return run('xdotool', ['click', Math.random() > 0.5 ? '4' : '5']);
    return false;
  }

  async rightClick() {
    if (which('xdotool')) return run('xdotool', ['click', '3']);
    if (which('ydotool')) return run('ydotool', ['click', '0xC1']);
    return false;
  }

  async caps() {
    if (which('xdotool')) return run('xdotool', ['key', 'Caps_Lock']);
    return false;
  }
}

module.exports = { InputEffects };
