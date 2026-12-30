'use strict';

const hud = document.getElementById('hud');
const timersEl = document.getElementById('hud-timers');
const fx = document.getElementById('fx');
const canvas = document.getElementById('canvas');
const popups = document.getElementById('popups');
const toasts = document.getElementById('toasts');
const ctx = canvas.getContext('2d');
const resetBtn = document.getElementById('reset-btn');

const active = new Map();
const loops = new Map();
let audioCtx = null;
let interactive = false;
let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, lastX: 0, lastY: 0, speed: 0 };
let confetti = [];
let rain = [];
let noiseOn = false;
let fpsOn = false;
let trail = [];

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

function setInteractive(next) {
  if (interactive === next) return;
  interactive = next;
  window.overlayApi.setInteractive(next);
}
function refreshInteractivity(event) {
  mouse.lastX = mouse.x;
  mouse.lastY = mouse.y;
  mouse.x = event.clientX;
  mouse.y = event.clientY;
  mouse.speed = Math.hypot(mouse.x - mouse.lastX, mouse.y - mouse.lastY);
  const el = document.elementFromPoint(event.clientX, event.clientY);
  setInteractive(Boolean(el && el.closest('.interactive, .popup, .twitch, .battery, button')));
  if (has('cursor_trail')) spawnTrail(event.clientX, event.clientY);
  if (has('mock_laugh') && mouse.speed > 40) beep({ freq: 520, dur: 0.18, type: 'square', gain: 0.06, slide: 180 });
}
window.addEventListener('mousemove', refreshInteractivity);
window.addEventListener('keydown', () => {
  if (has('loud_keyboard')) beep({ freq: 180, dur: 0.05, type: 'square', gain: 0.12 });
});
hud.addEventListener('mouseenter', () => setInteractive(true));
resetBtn.addEventListener('click', () => window.overlayApi.resetMalus());

function has(id) {
  return [...active.values()].some((m) => m.id === id);
}
function count(id) {
  return [...active.values()].filter((m) => m.id === id).length;
}
function formatTime(ms) {
  const clamped = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}
function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function beep({ freq = 440, dur = 0.2, type = 'sine', gain = 0.08, slide = 0, pan = 0 }) {
  const ac = ensureAudio();
  const osc = ac.createOscillator();
  const g = ac.createGain();
  const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
  osc.type = type;
  osc.frequency.value = freq;
  if (slide) osc.frequency.linearRampToValueAtTime(freq + slide, ac.currentTime + dur);
  g.gain.value = gain;
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
  if (p) {
    p.pan.value = pan;
    osc.connect(g).connect(p).connect(ac.destination);
  } else osc.connect(g).connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + dur);
}
function speak(text) {
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  u.rate = 1.15;
  speechSynthesis.speak(u);
}
function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  toasts.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
function layer(className) {
  const el = document.createElement('div');
  el.className = `layer ${className}`;
  el.dataset.layer = className;
  fx.appendChild(el);
  return el;
}
function startLoop(id, fn, ms) {
  stopLoop(id);
  fn();
  loops.set(id, setInterval(fn, ms));
}
function stopLoop(id) {
  if (loops.has(id)) clearInterval(loops.get(id));
  loops.delete(id);
}

function applyMalus(instance, fallback = false) {
  instance.fallback = fallback;
  active.set(instance.instanceId, instance);
  toast(`MALUS : ${instance.name}`);
  beep({ freq: 160, dur: 0.22, type: 'sawtooth', gain: 0.08, slide: -70 });
  const id = instance.id;

  if (id === 'duck_walk') startLoop(instance.instanceId, spawnDuck, 3500);
  if (id === 'fake_popup') startLoop(instance.instanceId, spawnPopup, 8000);
  if (id === 'dead_pixels') spawnDeadPixels(50);
  if (id === 'screen_fly') startFly(instance.instanceId);
  if (id === 'flashbang') {
    layer('flash');
    beep({ freq: 6200, dur: 1.2, type: 'sine', gain: 0.05 });
  }
  if (id === 'rain_drops') startRain();
  if (id === 'fake_bsod') {
    const el = layer('bsod');
    el.innerHTML = '<div class="box">:(<br/>PAIN_CRITICAL<br/><small>Faux plantage. Respire.</small></div>';
  }
  if (id === 'fake_update') {
    const el = layer('update');
    el.textContent = 'Mise à jour en cours 98%';
  }
  if (id === 'breaking_news') {
    const el = document.createElement('div');
    el.className = 'news';
    el.innerHTML = '<span>BREAKING NEWS — Un joueur vient de prendre un malus catastrophique — restez concentrés — </span>';
    fx.appendChild(el);
  }
  if (id === 'sleeping_cat') {
    const cat = document.createElement('div');
    cat.className = 'cat';
    cat.textContent = '🐈';
    fx.appendChild(cat);
  }
  if (id === 'infinite_load') {
    const el = document.createElement('div');
    el.className = 'loader';
    fx.appendChild(el);
  }
  if (id === 'meme_rain') startMemes(instance.instanceId);
  if (id === 'fake_twitch') startTwitch(instance.instanceId);
  if (id === 'coffee_stain') {
    const el = document.createElement('div');
    el.className = 'coffee';
    fx.appendChild(el);
  }
  if (id === 'tunnel_extreme') startTunnelMouse();
  if (id === 'strobe_soft') startLoop(instance.instanceId, () => {
    fx.style.background = `hsla(${Math.random() * 360}, 70%, 50%, 0.08)`;
  }, 2000);

  if (id === 'duck_steal_cursor') startLoop(instance.instanceId, stealCursorVisual, 12000);
  if (id === 'giant_cursor') startFakeCursor(true);
  if (id === 'invisible_cursor') document.body.classList.add('cursor-hidden');
  if (id === 'cursor_clones') startClones();
  if (id === 'forbidden_zone') {
    const el = document.createElement('div');
    el.className = 'forbid';
    fx.appendChild(el);
  }
  if (id === 'invert_mouse_axes' && fallback) document.body.classList.add('mirror');
  if (id === 'invert_mouse_x' && fallback) document.body.classList.add('mirror');

  if (id === 'creeper_hiss') startLoop(instance.instanceId, () => beep({ freq: 900, dur: 0.9, type: 'sawtooth', gain: 0.05, slide: -700 }), 12000 + Math.random() * 8000);
  if (id === 'elevator_music') startElevator();
  if (id === 'fake_discord') startLoop(instance.instanceId, () => {
    beep({ freq: 880, dur: 0.12, type: 'triangle', gain: 0.08 });
    setTimeout(() => beep({ freq: 660, dur: 0.2, type: 'sine', gain: 0.06 }), 180);
  }, 5000 + Math.random() * 4000);
  if (id === 'ghost_steps') startLoop(instance.instanceId, () => beep({ freq: 90, dur: 0.12, type: 'square', gain: 0.08, pan: Math.random() > 0.5 ? 0.8 : -0.8 }), 1400);
  if (id === 'mlg_horn') startLoop(instance.instanceId, () => beep({ freq: 420, dur: 0.45, type: 'square', gain: 0.12 }), 15000);
  if (id === 'low_battery_beep') startLoop(instance.instanceId, () => beep({ freq: 1800, dur: 0.12, type: 'square', gain: 0.07 }), 8000);
  if (id === 'mosquito') startMosquito(instance.instanceId);
  if (id === 'usb_unplug') startLoop(instance.instanceId, () => {
    beep({ freq: 600, dur: 0.08, type: 'square', gain: 0.08 });
    setTimeout(() => beep({ freq: 400, dur: 0.1, type: 'square', gain: 0.08 }), 90);
  }, 10000);
  if (id === 'alarm_siren') startLoop(instance.instanceId, () => beep({ freq: 700, dur: 0.4, type: 'sawtooth', gain: 0.07, slide: 200 }), 500);
  if (id === 'bad_flute') startFlute();
  if (id === 'commentator') startLoop(instance.instanceId, () => speak(['Dépêche-toi !', 'Le timer descend !', 'Plus vite !'][Math.floor(Math.random() * 3)]), 7000);
  if (id === 'bomb_tick') startBomb();
  if (id === 'glass_break') startLoop(instance.instanceId, () => beep({ freq: 1400, dur: 0.25, type: 'sawtooth', gain: 0.1, slide: -900 }), 6000 + Math.random() * 5000);
  if (id === 'door_knock') startLoop(instance.instanceId, () => {
    beep({ freq: 120, dur: 0.08, type: 'square', gain: 0.1, pan: -0.6 });
    setTimeout(() => beep({ freq: 110, dur: 0.08, type: 'square', gain: 0.1, pan: 0.6 }), 160);
  }, 7000);
  if (id === 'baby_cry') startLoop(instance.instanceId, () => beep({ freq: 700, dur: 0.35, type: 'triangle', gain: 0.07, slide: 80 }), 500);
  if (id === 'alarm_clock') startLoop(instance.instanceId, () => beep({ freq: 1600, dur: 0.2, type: 'square', gain: 0.09 }), 700);
  if (id === 'angry_ducks') startLoop(instance.instanceId, () => beep({ freq: 380, dur: 0.12, type: 'square', gain: 0.08, pan: Math.random() * 2 - 1 }), 400);
  if (id === 'mic_static') startLoop(instance.instanceId, () => beep({ freq: 2000 + Math.random() * 2000, dur: 0.05, type: 'sawtooth', gain: 0.03 }), 80);
  if (id === 'slow_clap') startLoop(instance.instanceId, () => beep({ freq: 200, dur: 0.08, type: 'square', gain: 0.07 }), 12000);
  if (id === 'ref_whistle') startLoop(instance.instanceId, () => beep({ freq: 2400, dur: 0.25, type: 'square', gain: 0.08 }), 5000 + Math.random() * 6000);
  if (id === 'wrong_count') startLoop(instance.instanceId, () => speak(String(Math.floor(Math.random() * 90))), 2500);

  if (id === 'fake_explorer_restart') {
    const el = layer('explorer');
    setTimeout(() => el.remove(), 1200);
  }
  if (id === 'troll_wallpaper') {
    const el = layer('update');
    el.textContent = 'COIN COIN — fond d\'écran troll';
  }
  if (id === 'battery_alert') {
    const el = document.createElement('div');
    el.className = 'battery interactive';
    el.textContent = 'Batterie à 2% — Extinction imminente';
    fx.appendChild(el);
  }
  if (id === 'eco_mode') {
    const el = document.createElement('div');
    el.className = 'eco';
    el.textContent = 'Mode Économie Extrême';
    fx.appendChild(el);
  }
  if (id === 'screen_off_pulse') startLoop(instance.instanceId, () => {
    const el = layer('blackout');
    setTimeout(() => el.remove(), 1500);
  }, 10000);
  if (id === 'fps_30') fpsOn = true;
  if (id === 'static_noise') noiseOn = true;
  if (id === 'confetti') startConfetti();

  rebuildPassiveLayers();
}

function clearMalus(instance) {
  active.delete(instance.instanceId);
  stopLoop(instance.instanceId);
  rebuildPassiveLayers();
}

function rebuildPassiveLayers() {
  const keep = [...fx.querySelectorAll('.duck, .fly, .cat, .meme, .drop, .dead-pixel, .coffee, .loader, .news, .twitch, .battery, .eco, .forbid, .trail, .bsod .box')];
  fx.innerHTML = '';
  document.body.classList.remove('mirror', 'cursor-hidden', 'shake', 'rot180', 'rot90r', 'rot90l');
  fx.style.background = '';
  const ids = [...active.values()].map((m) => m.id);
  const fallbackIds = [...active.values()].filter((m) => m.fallback).map((m) => m.id);
  if (ids.includes('blur_light')) layer('blur-light');
  if (ids.includes('blur_heavy')) layer('blur-heavy');
  if (ids.includes('vignette_dark')) layer('vignette');
  if (ids.includes('sepia')) layer('sepia');
  if (ids.includes('screen_crack')) layer('crack');
  if (ids.includes('invert_colors') || ids.includes('os_invert_combo')) layer('invert');
  if (ids.includes('grayscale')) layer('gray');
  if (ids.includes('gameboy')) layer('gameboy');
  if (ids.includes('night_extreme')) layer('night');
  if (ids.includes('brightness_min') || ids.includes('eco_mode')) layer('dim');
  if (ids.includes('brightness_max')) layer('bright');
  if (ids.includes('contrast_sat')) layer('contrast');
  if (ids.includes('colorblind')) layer('colorblind');
  if (ids.includes('bad_3d')) layer('chroma');
  if (ids.includes('giant_target')) layer('grid');
  if (ids.includes('red_curtain')) layer('curtain');
  if (ids.includes('mini_screen')) layer('mini');
  if (ids.includes('mirror_screen') || fallbackIds.includes('invert_mouse_axes') || fallbackIds.includes('invert_mouse_x')) document.body.classList.add('mirror');
  if (ids.includes('quake_zoom')) document.body.classList.add('shake');
  if (ids.includes('invisible_cursor')) document.body.classList.add('cursor-hidden');
  if (fallbackIds.includes('rotate_180')) document.body.classList.add('rot180');
  if (fallbackIds.includes('rotate_90_right')) document.body.classList.add('rot90r');
  if (fallbackIds.includes('rotate_90_left')) document.body.classList.add('rot90l');
  if (!ids.includes('confetti')) confetti = [];
  if (!ids.includes('rain_drops')) rain = [];
  if (!ids.includes('static_noise')) noiseOn = false;
  if (!ids.includes('fps_30')) fpsOn = false;
  if (!ids.includes('elevator_music')) stopNamed('elevator');
  if (!ids.includes('bad_flute')) stopNamed('flute');
  if (!ids.includes('bomb_tick')) stopNamed('bomb');
  keep.forEach((el) => fx.appendChild(el));
}

function resetAll() {
  for (const id of [...loops.keys()]) stopLoop(id);
  active.clear();
  fx.innerHTML = '';
  popups.innerHTML = '';
  confetti = [];
  rain = [];
  trail = [];
  noiseOn = false;
  fpsOn = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  document.body.className = '';
  stopNamed('elevator');
  stopNamed('flute');
  stopNamed('bomb');
  speechSynthesis?.cancel();
  toast('Tous les malus ont été reset.');
}

function spawnDuck() {
  const duck = document.createElement('div');
  duck.className = 'duck';
  duck.textContent = '🦆';
  duck.style.top = `${18 + Math.random() * 70}%`;
  fx.appendChild(duck);
  beep({ freq: 420, dur: 0.12, type: 'square', gain: 0.05 });
  setTimeout(() => duck.remove(), 8200);
}
function spawnPopup() {
  const el = document.createElement('div');
  el.className = 'popup interactive';
  el.style.left = `${10 + Math.random() * 60}%`;
  el.style.top = `${12 + Math.random() * 60}%`;
  el.innerHTML = '<header><span>Promo 2005</span><button>X</button></header><div class="body">Tu as gagné un iPod ! Ferme cette pub.</div>';
  el.querySelector('button').onclick = () => el.remove();
  popups.appendChild(el);
}
function spawnDeadPixels(n) {
  for (let i = 0; i < n; i += 1) {
    const px = document.createElement('div');
    px.className = 'dead-pixel';
    px.style.left = `${Math.random() * 100}%`;
    px.style.top = `${Math.random() * 100}%`;
    px.style.background = Math.random() > 0.5 ? '#111' : '#1f7a1f';
    fx.appendChild(px);
  }
}
function startFly(loopId) {
  const fly = document.createElement('div');
  fly.className = 'fly';
  fly.textContent = '🪰';
  fx.appendChild(fly);
  startLoop(loopId, () => {
    fly.style.left = `${Math.random() * 95}%`;
    fly.style.top = `${Math.random() * 95}%`;
    beep({ freq: 180, dur: 0.08, type: 'sawtooth', gain: 0.03 });
  }, 220);
}
function startRain() {
  rain = Array.from({ length: 40 }, () => ({ x: Math.random() * canvas.width, y: Math.random() * canvas.height, v: 4 + Math.random() * 5 }));
}
function startMemes(loopId) {
  const items = ['LOL', 'GG', 'EZ', 'COPE', 'PAIN'].map((text) => {
    const el = document.createElement('div');
    el.className = 'meme';
    el.textContent = text;
    el._vx = 2 + Math.random() * 2;
    el._vy = 2 + Math.random() * 2;
    el._x = Math.random() * 800;
    el._y = Math.random() * 500;
    fx.appendChild(el);
    return el;
  });
  startLoop(loopId, () => {
    for (const el of items) {
      el._x += el._vx;
      el._y += el._vy;
      if (el._x < 0 || el._x > window.innerWidth - 120) el._vx *= -1;
      if (el._y < 0 || el._y > window.innerHeight - 80) el._vy *= -1;
      el.style.left = `${el._x}px`;
      el.style.top = `${el._y}px`;
    }
  }, 30);
}
function startTwitch(loopId) {
  const box = document.createElement('div');
  box.className = 'twitch interactive';
  fx.appendChild(box);
  const msgs = ['KEKW', 'malus diff', 'il va tilt', 'F', 'clip ça'];
  startLoop(loopId, () => {
    const line = document.createElement('div');
    line.textContent = `viewer${Math.floor(Math.random() * 90)}: ${msgs[Math.floor(Math.random() * msgs.length)]}`;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }, 900);
}
function startTunnelMouse() {
  startLoop('tunnel-mouse', () => {
    let el = fx.querySelector('.tunnel-mouse');
    if (!el) el = layer('tunnel-mouse');
    el.style.background = `radial-gradient(circle at ${mouse.x}px ${mouse.y}px, transparent 70px, rgba(0,0,0,0.94) 120px)`;
  }, 40);
}
function stealCursorVisual() {
  spawnDuck();
  toast('Le canard tire le curseur !');
}
function startFakeCursor(giant) {
  let cursor = document.querySelector('.fake-cursor');
  if (!cursor) {
    cursor = document.createElement('div');
    cursor.className = `fake-cursor${giant ? ' giant' : ''}`;
    document.body.appendChild(cursor);
  }
  window.addEventListener('mousemove', (e) => {
    cursor.style.left = `${e.clientX - (giant ? 36 : 9)}px`;
    cursor.style.top = `${e.clientY - (giant ? 36 : 9)}px`;
  });
}
function startClones() {
  document.querySelectorAll('.clone').forEach((el) => el.remove());
  const clones = Array.from({ length: 8 }, (_, i) => {
    const el = document.createElement('div');
    el.className = 'clone';
    document.body.appendChild(el);
    return { el, a: (Math.PI * 2 * i) / 8 };
  });
  startLoop('clones', () => {
    for (const c of clones) {
      c.el.style.left = `${mouse.x + Math.cos(c.a) * 70}px`;
      c.el.style.top = `${mouse.y + Math.sin(c.a) * 70}px`;
    }
  }, 30);
}
function spawnTrail(x, y) {
  const el = document.createElement('div');
  el.className = 'trail';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  fx.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}
function startConfetti() {
  confetti = Array.from({ length: 90 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    c: `hsl(${Math.random() * 360} 90% 60%)`,
    v: 2 + Math.random() * 3
  }));
}
function startMosquito(loopId) {
  let pan = -1;
  startLoop(loopId, () => {
    pan *= -1;
    beep({ freq: 700, dur: 0.25, type: 'sine', gain: 0.04, pan });
  }, 280);
}

const named = {};
function startElevator() {
  stopNamed('elevator');
  const notes = [262, 330, 392, 330];
  let i = 0;
  named.elevator = setInterval(() => {
    beep({ freq: notes[i % notes.length], dur: 0.35, type: 'triangle', gain: 0.05 });
    i += 1;
  }, 400);
}
function startFlute() {
  stopNamed('flute');
  const notes = [523, 494, 587, 440, 392];
  let i = 0;
  named.flute = setInterval(() => {
    beep({ freq: notes[i % notes.length] + (Math.random() * 30 - 15), dur: 0.28, type: 'triangle', gain: 0.06 });
    i += 1;
  }, 320);
}
function startBomb() {
  stopNamed('bomb');
  let wait = 700;
  const tick = () => {
    beep({ freq: 900, dur: 0.06, type: 'square', gain: 0.07 });
    wait = Math.max(120, wait - 25);
    named.bomb = setTimeout(tick, wait);
  };
  tick();
}
function stopNamed(name) {
  if (named[name]) {
    clearInterval(named[name]);
    clearTimeout(named[name]);
  }
  named[name] = null;
}

function tickCanvas() {
  if (confetti.length || rain.length || noiseOn || fpsOn) {
    if (!fpsOn || Date.now() % 66 < 34) {
      if (confetti.length || rain.length) ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of confetti) {
        p.y += p.v;
        if (p.y > canvas.height) p.y = -10;
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, 8, 12);
      }
      for (const d of rain) {
        d.y += d.v;
        if (d.y > canvas.height) d.y = -20;
        ctx.fillStyle = 'rgba(170,210,255,0.55)';
        ctx.fillRect(d.x, d.y, 3, 16);
      }
    }
    if (noiseOn) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.08})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(tickCanvas);
}
tickCanvas();

window.overlayApi.on('malus:apply', ({ instance, fallback }) => applyMalus(instance, fallback));
window.overlayApi.on('malus:clear', (instance) => clearMalus(instance));
window.overlayApi.on('malus:reset', resetAll);
window.overlayApi.on('hud:update', (state) => {
  if (!state?.players) {
    timersEl.innerHTML = '';
    return;
  }
  timersEl.innerHTML = state.players.map((p) => `
    <div class="timer-pill ${p.eliminated ? 'dead' : ''} ${p.timeMs < 60000 ? 'low' : ''}">
      <div class="name">${p.name}</div>
      <div class="time">${p.eliminated ? 'OUT' : formatTime(p.timeMs)}</div>
    </div>
  `).join('');
});
