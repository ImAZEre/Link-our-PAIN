'use strict';

const { clipboard, Notification, screen } = require('electron');
const { SystemEffects } = require('./system-effects');
const { InputEffects } = require('./input-effects');

class MalusManager {
  constructor({ sendOverlay, sendMain, getMainWindow }) {
    this.system = new SystemEffects();
    this.input = new InputEffects();
    this.sendOverlay = sendOverlay;
    this.sendMain = sendMain;
    this.getMainWindow = getMainWindow;
    this.active = new Map();
    this.timers = new Map();
    this.fxTimers = new Map();
    this.baseVolume = 70;
    this.clipboardOriginal = null;
    this.windowHome = null;
  }

  async init() {
    await this.system.captureSnapshot();
    const display = screen.getPrimaryDisplay();
    this.input.setScreen(display.bounds);
  }

  async apply(instance) {
    this.active.set(instance.instanceId, instance);
    const osResult = await this.system.apply(instance.id);
    this.input.start(instance);
    this.startLocalFx(instance);
    this.sendOverlay('malus:apply', { instance, osApplied: osResult.ok, fallback: !osResult.ok });
    this.sendMain('malus:received', instance);
    const remaining = Math.max(0, instance.expiresAt - Date.now());
    const timer = setTimeout(() => this.clear(instance.instanceId), remaining);
    this.timers.set(instance.instanceId, timer);
    return { osResult };
  }

  async clear(instanceId) {
    const instance = this.active.get(instanceId);
    if (!instance) return;
    this.active.delete(instanceId);
    const timer = this.timers.get(instanceId);
    if (timer) clearTimeout(timer);
    this.timers.delete(instanceId);
    this.input.stop(instanceId);
    this.stopLocalFx(instance);
    const stillSame = [...this.active.values()].some((m) => m.id === instance.id);
    if (!stillSame) await this.system.clear(instance.id);
    this.sendOverlay('malus:clear', instance);
  }

  async syncFromState(activeMalus) {
    const incoming = new Map((activeMalus || []).map((m) => [m.instanceId, m]));
    for (const id of [...this.active.keys()]) {
      if (!incoming.has(id)) await this.clear(id);
    }
    for (const instance of incoming.values()) {
      if (!this.active.has(instance.instanceId)) await this.apply(instance);
    }
  }

  async resetAll() {
    for (const id of [...this.active.keys()]) await this.clear(id);
    this.input.stopAll();
    for (const key of [...this.fxTimers.keys()]) this.clearFx(key);
    await this.system.restoreAll();
    this.restoreClipboard();
    this.restoreWindow();
    this.sendOverlay('malus:reset');
    this.sendMain('malus:reset');
  }

  startLocalFx(instance) {
    const id = instance.id;
    if (id === 'volume_yoyo') this.startVolumeFx(instance.instanceId);
    if (id === 'full_mute') this.system.setMute(true);
    if (id === 'os_notify_spam') this.startNotify(instance.instanceId);
    if (id === 'clipboard_troll') this.startClipboard(instance.instanceId);
    if (id === 'wandering_window') this.startWander(instance.instanceId);
    if (id === 'fake_alt_tab') this.prankFocus();
  }

  stopLocalFx(instance) {
    this.clearFx(instance.instanceId);
    const still = (name) => [...this.active.values()].some((m) => m.id === name);
    if (instance.id === 'full_mute' && !still('full_mute')) this.system.setMute(false);
    if (instance.id === 'volume_yoyo' && !still('volume_yoyo')) this.system.setVolume(this.baseVolume);
    if (instance.id === 'clipboard_troll' && !still('clipboard_troll')) this.restoreClipboard();
    if (instance.id === 'wandering_window' && !still('wandering_window')) this.restoreWindow();
  }

  startVolumeFx(key) {
    this.clearFx(key);
    let high = true;
    this.fxTimers.set(key, setInterval(() => {
      this.system.setVolume(high ? 90 : 25);
      high = !high;
    }, 900));
  }

  startNotify(key) {
    this.clearFx(key);
    const messages = ['Ton skill a quitté la partie.', 'PAIN.exe a faim.', 'Quelqu un te juge.', 'Coin coin.'];
    const fire = () => {
      if (!Notification.isSupported()) return;
      new Notification({ title: 'Link our PAIN', body: messages[Math.floor(Math.random() * messages.length)] }).show();
    };
    fire();
    this.fxTimers.set(key, setInterval(fire, 7000));
  }

  startClipboard(key) {
    this.clearFx(key);
    this.clipboardOriginal = clipboard.readText();
    clipboard.writeText('COIN COIN');
    this.fxTimers.set(key, setInterval(() => {
      if (clipboard.readText() !== 'COIN COIN') clipboard.writeText('COIN COIN');
    }, 400));
  }

  restoreClipboard() {
    if (this.clipboardOriginal != null) clipboard.writeText(this.clipboardOriginal);
    this.clipboardOriginal = null;
  }

  startWander(key) {
    this.clearFx(key);
    const win = this.getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    this.windowHome = win.getBounds();
    let x = this.windowHome.x;
    let y = this.windowHome.y;
    let vx = 8;
    let vy = 6;
    this.fxTimers.set(key, setInterval(() => {
      if (!win || win.isDestroyed()) return;
      const area = screen.getPrimaryDisplay().workArea;
      x += vx;
      y += vy;
      if (x < area.x || x + this.windowHome.width > area.x + area.width) vx *= -1;
      if (y < area.y || y + this.windowHome.height > area.y + area.height) vy *= -1;
      win.setPosition(Math.round(x), Math.round(y));
    }, 40));
  }

  restoreWindow() {
    const win = this.getMainWindow?.();
    if (win && !win.isDestroyed() && this.windowHome) win.setBounds(this.windowHome);
    this.windowHome = null;
  }

  prankFocus() {
    const win = this.getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    win.show();
    win.focus();
    setTimeout(() => {
      if (!win.isDestroyed()) win.blur();
    }, 2000);
  }

  clearFx(key) {
    const timer = this.fxTimers.get(key);
    if (timer) {
      clearInterval(timer);
      clearTimeout(timer);
    }
    this.fxTimers.delete(key);
  }
}

module.exports = { MalusManager };
