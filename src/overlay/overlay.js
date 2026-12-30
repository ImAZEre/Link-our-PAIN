'use strict';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const fx = $('fx');
const topLayer = $('top');
const popups = $('popups');
const toasts = $('toasts');
const timersEl = $('hud-timers');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

const active = new Map();
const frames = new Set();
let W = window.innerWidth;
let H = window.innerHeight;
let interactive = false;
let watching = false;
let cursorKnown = false;
let rafId = 0;
let lastFrame = 0;
const mouse = { x: W / 2, y: H / 2, t: 0 };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const range = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);
const side = () => (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 0.95);

function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// ---- frame loop -----------------------------------------------------------

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
  lastFrame = now;
  ctx.clearRect(0, 0, W, H);
  for (const fn of frames) fn(dt, now / 1000);
  rafId = frames.size ? requestAnimationFrame(frame) : 0;
  if (!rafId) ctx.clearRect(0, 0, W, H);
}

// ---- cursor & interactivity -------------------------------------------------

function setInteractive(next) {
  if (interactive === next) return;
  interactive = next;
  window.overlayApi.setInteractive(next);
}

function hitTest() {
  for (const el of document.querySelectorAll('.interactive')) {
    const r = el.getBoundingClientRect();
    if (mouse.x >= r.left && mouse.x <= r.right && mouse.y >= r.top && mouse.y <= r.bottom) return true;
  }
  return false;
}

function moveCursor(x, y) {
  const now = performance.now();
  const dt = Math.max(8, now - mouse.t);
  const dist = Math.hypot(x - mouse.x, y - mouse.y);
  mouse.x = x;
  mouse.y = y;
  mouse.t = now;
  setInteractive(hitTest());
  if (dt < 200) for (const e of active.values()) if (e.onMove) e.onMove(dist / dt * 1000, dist);
}

function refreshWatch() {
  const want = popups.childElementCount > 0 || [...active.values()].some((e) => e.watch);
  if (want === watching) return;
  watching = want;
  if (!want) cursorKnown = false;
  window.overlayApi.watchCursor(want);
}

// Without a global cursor position (generic Wayland), cursor-bound effects wander on their own.
function focusPoint(t) {
  if (cursorKnown) return mouse;
  return { x: W / 2 + Math.sin(t * 0.7) * W * 0.3, y: H / 2 + Math.sin(t * 1.1) * H * 0.28 };
}

window.addEventListener('mousemove', (e) => {
  cursorKnown = true;
  moveCursor(e.clientX, e.clientY);
});
$('reset-btn').addEventListener('click', () => window.overlayApi.resetMalus());

// ---- effect scope -----------------------------------------------------------

function makeScope(instance, native) {
  const sounds = new Set();
  const cleanups = [() => sounds.forEach((h) => h.stop())];
  const s = {
    instance,
    native,
    dead: false,
    watch: false,
    index: [...active.values()].filter((e) => e.instance.id === instance.id).length,
    onEnd(fn) { cleanups.push(fn); },
    el(cls, html = '', parent = fx) {
      const el = document.createElement('div');
      el.className = cls;
      el.innerHTML = html;
      parent.appendChild(el);
      cleanups.push(() => el.remove());
      return el;
    },
    layer(cls, html = '', parent = fx) { return s.el(`layer ${cls}`, html, parent); },
    after(ms, fn) {
      const t = setTimeout(() => { if (!s.dead) fn(); }, ms);
      cleanups.push(() => clearTimeout(t));
      return t;
    },
    every(ms, fn, now = true) {
      if (now) fn();
      const t = setInterval(fn, ms);
      cleanups.push(() => clearInterval(t));
    },
    random(min, max, fn, first = rand(300, 1500)) {
      let t;
      const next = (d) => { t = setTimeout(() => { fn(); next(rand(min, max)); }, d); };
      next(first);
      cleanups.push(() => clearTimeout(t));
    },
    frame(fn) {
      frames.add(fn);
      cleanups.push(() => frames.delete(fn));
      if (!rafId) { lastFrame = performance.now(); rafId = requestAnimationFrame(frame); }
    },
    sound(name, opts) {
      const h = Sound.play(name, opts);
      for (const o of sounds) if (o.stopped) sounds.delete(o);
      sounds.add(h);
      return h;
    },
    keep(h) { cleanups.push(() => h.stop()); return h; },
    end() {
      s.dead = true;
      for (const fn of cleanups.splice(0)) fn();
    }
  };
  return s;
}

// ---- drawing helpers ----------------------------------------------------------

const CURSOR_SVG = '<svg viewBox="0 0 20 28"><path d="M1 1 L1 22 L6.5 17 L10.5 26.5 L14 25 L10 15.8 L17.5 15.8 Z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>';

const DUCK_SVG = `<svg viewBox="0 0 120 110">
<g class="feet" fill="#f08a00"><rect x="48" y="90" width="8" height="14"/><rect x="68" y="90" width="8" height="14"/><ellipse cx="48" cy="104" rx="11" ry="5"/><ellipse cx="68" cy="104" rx="11" ry="5"/></g>
<path d="M20 62 C20 48 40 52 60 54 C82 56 98 44 114 40 C112 70 100 96 66 96 C38 96 20 84 20 62Z" fill="#ffd21f" stroke="#b8860b" stroke-width="2.5"/>
<path d="M52 66 C66 60 86 62 92 70 C84 84 62 86 52 66Z" fill="#f5b800" stroke="#b8860b" stroke-width="2"/>
<circle cx="38" cy="36" r="22" fill="#ffd21f" stroke="#b8860b" stroke-width="2.5"/>
<path d="M20 34 L0 40 L20 46Z" fill="#f08a00" stroke="#b35c00" stroke-width="2"/>
<circle cx="32" cy="30" r="4.5" fill="#111"/><circle cx="31" cy="28.5" r="1.5" fill="#fff"/></svg>`;

const FLY_SVG = `<svg viewBox="0 0 60 60">
<g stroke="#111" stroke-width="2" fill="none"><path d="M24 26 L12 18 M24 32 L10 34 M25 38 L15 48 M36 26 L48 18 M36 32 L50 34 M35 38 L45 48"/></g>
<ellipse cx="30" cy="38" rx="9" ry="13" fill="#1d2226"/><ellipse cx="30" cy="27" rx="8" ry="8" fill="#2c3338"/>
<circle cx="30" cy="17" r="6.5" fill="#222"/><circle cx="25.5" cy="15" r="4" fill="#8c1c13"/><circle cx="34.5" cy="15" r="4" fill="#8c1c13"/>
<g class="wings" fill="rgba(220,230,240,.55)" stroke="rgba(60,60,60,.6)"><ellipse cx="19" cy="40" rx="8" ry="15" transform="rotate(25 19 40)"/><ellipse cx="41" cy="40" rx="8" ry="15" transform="rotate(-25 41 40)"/></g></svg>`;

const CAT_SVG = `<svg viewBox="0 0 320 180">
<path class="tail" d="M250 140 C310 140 315 90 290 70" fill="none" stroke="#d9822b" stroke-width="22" stroke-linecap="round"/>
<g class="breathe"><ellipse cx="175" cy="120" rx="100" ry="55" fill="#f0a04b"/>
<g stroke="#c96f1c" stroke-width="9" stroke-linecap="round" fill="none"><path d="M160 70 q10 20 0 38 M195 70 q10 22 2 42 M228 80 q8 18 0 34"/></g></g>
<path d="M50 95 L55 45 L90 75Z M105 75 L135 48 L135 100Z" fill="#f0a04b"/><path d="M60 85 L62 60 L80 76Z M112 78 L128 62 L128 90Z" fill="#f7b7a3"/>
<ellipse cx="95" cy="118" rx="55" ry="48" fill="#f5ad5c"/>
<g stroke="#4a2a10" stroke-width="4" fill="none" stroke-linecap="round"><path d="M68 115 q9 9 18 0 M105 115 q9 9 18 0 M88 138 q7 7 8 -4 q1 11 8 4"/></g>
<path d="M90 126 h12 l-6 7z" fill="#e56b7a"/>
<ellipse cx="75" cy="165" rx="20" ry="11" fill="#fbd9b0"/><ellipse cx="120" cy="166" rx="20" ry="11" fill="#fbd9b0"/></svg>`;

function place(el, x, y, extra = '') {
  el.style.transform = `translate(${x}px, ${y}px) ${extra}`;
}

function sprite(s, cls, html, parent = fx) {
  return s.el(`sprite ${cls}`, html, parent);
}

function crackSvg() {
  const cx = rand(W * 0.3, W * 0.7);
  const cy = rand(H * 0.3, H * 0.6);
  const rays = 16;
  const paths = [];
  const rings = [];
  const reach = Math.hypot(W, H);
  for (let i = 0; i < rays; i += 1) {
    let a = (i / rays) * Math.PI * 2 + rand(-0.15, 0.15);
    let r = 0;
    const pts = [[cx, cy]];
    while (r < reach) {
      r += rand(40, 130);
      a += rand(-0.06, 0.06);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      if (Math.random() < 0.25) {
        const [px, py] = pts[pts.length - 1];
        const b = a + rand(-0.8, 0.8);
        paths.push(`M${px} ${py} l${Math.cos(b) * 90} ${Math.sin(b) * 90}`);
      }
    }
    rings.push(pts);
    paths.push(`M${pts.map((p) => p.map(Math.round).join(' ')).join(' L')}`);
  }
  let shards = '';
  for (let k = 1; k < 7; k += 1) {
    for (let i = 0; i < rays; i += 1) {
      if (Math.random() < 0.3) continue;
      const a = rings[i][k];
      const b = rings[(i + 1) % rays][k];
      if (!a || !b) continue;
      paths.push(`M${a[0]} ${a[1]} Q${(a[0] + b[0]) / 2 + (cx - a[0]) * 0.1} ${(a[1] + b[1]) / 2 + (cy - a[1]) * 0.1} ${b[0]} ${b[1]}`);
      const c = rings[i][k + 1];
      if (c && Math.random() < 0.35) shards += `<path d="M${a} L${b} L${c}Z" fill="rgba(230,240,255,${rand(0.08, 0.3)})"/>`;
    }
  }
  const d = paths.join(' ');
  return `<svg width="100%" height="100%" viewBox="0 0 ${W} ${H}">
<defs><radialGradient id="cg"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
${shards}<path d="${d}" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="4" transform="translate(2 2)"/>
<path d="${d}" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="1.6"/><circle cx="${cx}" cy="${cy}" r="90" fill="url(#cg)"/></svg>`;
}

function coffeeSvg() {
  let blobs = '';
  for (let i = 0; i < 9; i += 1) blobs += `<circle cx="${rand(130, 270)}" cy="${rand(130, 270)}" r="${rand(60, 100)}"/>`;
  let drops = '';
  for (let i = 0; i < 14; i += 1) {
    const a = rand(0, 6.28);
    const r = rand(160, 195);
    drops += `<circle cx="${200 + Math.cos(a) * r}" cy="${200 + Math.sin(a) * r}" r="${rand(3, 11)}" fill="rgba(95,55,20,.6)"/>`;
  }
  return `<svg viewBox="0 0 400 400"><g fill="rgb(110,62,22)" opacity=".5">${blobs}</g><circle cx="200" cy="200" r="150" fill="none" stroke="rgba(70,38,10,.55)" stroke-width="9"/>${drops}</svg>`;
}

function noiseFrames() {
  return Array.from({ length: 6 }, () => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const g = c.getContext('2d');
    const img = g.createImageData(320, 180);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  });
}

function fog(s, alpha) {
  const el = s.layer('fog');
  el.style.opacity = alpha;
}

function stageClass(s, cls) {
  stage.classList.add(cls);
  s.onEnd(() => stage.classList.remove(cls));
}

function quack(s, vol = 0.5, pan = 0) {
  s.sound(pick(['quack1', 'quack2', 'quack3']), { vol, pan, rate: rand(0.9, 1.2) });
}

function walkDuck(s) {
  const size = rand(150, 230);
  const dir = Math.random() < 0.5 ? 1 : -1;
  const el = sprite(s, 'duck', DUCK_SVG);
  el.style.width = `${size}px`;
  const y = rand(H * 0.15, H - size - 20);
  let x = dir > 0 ? -size : W;
  const speed = rand(110, 170);
  quack(s, 0.45, -dir * 0.7);
  const fn = (dt, t) => {
    x += dir * speed * dt;
    place(el, x, y + Math.abs(Math.sin(t * 6)) * -10, `scaleX(${-dir}) rotate(${Math.sin(t * 6) * 5}deg)`);
    if (x > W + 10 || x < -size - 10) { el.remove(); frames.delete(fn); }
  };
  fn(0, 0);
  s.frame(fn);
}

function dragDuck(s) {
  const el = sprite(s, 'duck', DUCK_SVG, topLayer);
  el.style.width = '150px';
  quack(s, 0.6);
  s.after(500, () => quack(s, 0.6));
  let px = mouse.x;
  let flip = 1;
  const fn = (dt, t) => {
    const p = focusPoint(t);
    if (Math.abs(p.x - px) > 1) flip = p.x > px ? -1 : 1;
    px = p.x;
    place(el, p.x - (flip > 0 ? 5 : 145), p.y - 50, `scaleX(${flip}) rotate(${Math.sin(t * 14) * 8}deg)`);
  };
  fn(0, performance.now() / 1000);
  s.frame(fn);
  s.after(1700, () => { el.remove(); frames.delete(fn); });
}

const ADS = [
  ['🎉 FÉLICITATIONS !!!', 'Tu es le 1 000 000e visiteur ! Récupère ton iPod gratuit MAINTENANT.'],
  ['⚠️ ALERTE VIRUS', '347 virus détectés dans ton skill. Télécharge SkillCleaner 2005.'],
  ['📞 SONNERIES GRATUITES', 'Envoie PAIN au 8 12 12 pour avoir le dernier coin-coin polyphonique.'],
  ['💘 Célibataires près de toi', 'Des canards célibataires veulent te rencontrer à 2 km.'],
  ['💰 Gagne 5000€/jour', 'Depuis ton canapé ! Les banquiers détestent cette astuce.'],
  ['🧠 QI test gratuit', 'Seulement 1% des gens ferment cette fenêtre. Et toi ?']
];
const NEWS = ['Un joueur local accuse sa souris pour la 47e fois', 'Les canards prennent le contrôle du serveur', 'Un expert confirme : « c\'est la faute du lag »', 'Le chrono continue de descendre, stupeur générale', 'Pénurie de talent signalée dans la région'];
const CHAT = ['KEKW', 'malus diff', 'il va tilt', 'F', 'clip ça', 'mdr il voit rien', 'skill issue', 'PogChamp', '????', 'alt f4 stp', 'GG EZ', 'le canard > toi', 'OMEGALUL', 'W malus', 'j\'ai mal pour lui'];
const MEMES = [['🗿', 'SIGMA'], ['🦆', 'COIN'], ['🤡', 'MOI'], ['💀', 'RIP'], ['🔥', 'THIS IS FINE'], ['🐸', 'FEELS BAD'], ['😭', 'NOOO'], ['🐶', 'WOW'], ['🧠', '200 IQ'], ['🥔', 'MON PC']];

const tint = (cls) => (s) => { if (!s.native) s.layer(cls); };
const loop = (name, vol, extra = {}) => (s) => s.sound(name, { vol, loop: true, fadeIn: 0.6, ...extra });
const shots = (names, min, max, vol, opts = {}) => (s) => s.random(min, max, () => s.sound(pick(names), { vol, pan: rand(-0.6, 0.6), ...opts }));

function fallbackOnly(s, fn) {
  if (!s.native) fn(s);
}

// ---- effects --------------------------------------------------------------------

const EFFECTS = {
  // overlay
  duck_walk: (s) => { s.every(5000, () => walkDuck(s)); s.every(3500, () => quack(s, 0.35, rand(-0.8, 0.8)), false); },
  fake_popup: (s) => s.every(8000, () => {
    const [title, body] = pick(ADS);
    const el = s.el('popup interactive', `<header><span>${title}</span><button>✕</button></header><div class="body"><b>${title}</b><p>${body}</p><button class="cta">CLIQUE ICI !!!</button></div>`, popups);
    el.style.left = `${rand(20, Math.max(40, W - 380))}px`;
    el.style.top = `${rand(110, Math.max(130, H - 280))}px`;
    el.onclick = () => { el.remove(); setInteractive(hitTest()); refreshWatch(); };
    s.sound('pop', { vol: 0.5 });
    refreshWatch();
  }),
  blur_light: (s) => fallbackOnly(s, () => fog(s, 0.35)),
  blur_heavy: (s) => fallbackOnly(s, () => fog(s, 0.7)),
  confetti: (s) => {
    const bits = Array.from({ length: 260 }, () => ({ x: rand(0, W), y: rand(-H, H), v: rand(120, 320), r: rand(0, 6), w: rand(8, 16), c: `hsl(${rand(0, 360)} 95% 58%)`, p: rand(0, 6) }));
    s.frame((dt, t) => {
      for (const b of bits) {
        b.y += b.v * dt;
        b.r += dt * 4;
        if (b.y > H + 20) { b.y = -20; b.x = rand(0, W); }
        ctx.save();
        ctx.translate(b.x + Math.sin(t * 2 + b.p) * 20, b.y);
        ctx.rotate(b.r);
        ctx.fillStyle = b.c;
        ctx.fillRect(-b.w / 2, -4, b.w, 8 * Math.abs(Math.cos(t * 5 + b.p)) + 2);
        ctx.restore();
      }
    });
  },
  dead_pixels: (s) => {
    const box = s.layer('');
    for (let i = 0; i < 50; i += 1) {
      const px = document.createElement('i');
      px.className = 'dead-pixel';
      const z = rand(10, 26);
      px.style.cssText = `left:${rand(0, 99)}%;top:${rand(0, 99)}%;width:${z}px;height:${z}px;background:${pick(['#000', '#000', '#00ff3c', '#00ff3c', '#ff00d4'])};animation-delay:${rand(0, 1)}s;animation-duration:${rand(0.4, 1.4)}s`;
      box.appendChild(px);
    }
  },
  screen_fly: (s) => {
    const el = sprite(s, 'fly', FLY_SVG);
    const buzz = s.sound('fly', { vol: 0.4, loop: true, fadeIn: 0.3 });
    let x = rand(100, W - 100);
    let y = rand(100, H - 100);
    let a = rand(0, 6.28);
    let rest = 0;
    let next = rand(2, 5);
    s.frame((dt, t) => {
      next -= dt;
      if (next < 0) { rest = rand(0.6, 1.6); next = rand(3, 6); }
      if (rest > 0) {
        rest -= dt;
        buzz.setVol(0.03);
        el.classList.add('rest');
      } else {
        rest = 0;
        el.classList.remove('rest');
        buzz.setVol(0.4);
        a += rand(-9, 9) * dt;
        if (x < 60 || x > W - 60 || y < 60 || y > H - 60) a = Math.atan2(H / 2 - y, W / 2 - x) + rand(-0.6, 0.6);
        x += Math.cos(a) * 520 * dt;
        y += Math.sin(a) * 520 * dt;
      }
      buzz.setPan((x / W) * 1.6 - 0.8);
      place(el, x - 30 + Math.sin(t * 40) * (rest ? 0 : 3), y - 30, `rotate(${a + Math.PI / 2}rad)`);
    });
  },
  sepia: (s) => {
    if (!s.native) s.layer('sepia');
    s.layer('film');
    let lines = [];
    let acc = 0;
    s.frame((dt) => {
      acc += dt;
      if (acc > 0.09) {
        acc = 0;
        lines = Array.from({ length: Math.floor(rand(1, 4)) }, () => ({ x: rand(0, W), w: rand(1, 3), a: rand(0.2, 0.6) }));
      }
      for (const l of lines) {
        ctx.fillStyle = `rgba(255,245,220,${l.a})`;
        ctx.fillRect(l.x, 0, l.w, H);
      }
      ctx.fillStyle = 'rgba(30,20,10,.6)';
      for (let i = 0; i < 4; i += 1) ctx.fillRect(rand(0, W), rand(0, H), rand(2, 7), rand(2, 7));
    });
  },
  screen_crack: (s) => { s.layer('', crackSvg()); s.sound('glass1', { vol: 0.5 }); },
  vignette_dark: (s) => s.layer('vignette'),
  fake_update: (s) => s.layer('update', '<div class="dots"><i></i><i></i><i></i><i></i><i></i></div><div>Installation des mises à jour 98 %</div><div>N\'éteignez pas votre ordinateur. Cela va prendre un certain temps.</div><small>Votre PC va redémarrer plusieurs fois</small>'),
  tunnel_extreme: (s) => {
    s.watch = true;
    const el = s.layer('tunnel', '', topLayer);
    s.frame((dt, t) => {
      const p = focusPoint(t);
      el.style.background = `radial-gradient(circle at ${p.x}px ${p.y}px, transparent 110px, #000 170px)`;
    });
  },
  flashbang: (s) => {
    s.layer('flash', '', topLayer);
    s.sound('boom', { vol: 0.6 });
    s.sound('tinnitus', { vol: 0.18, fadeIn: 0.2, fadeOut: 8 });
  },
  mirror_screen: (s) => fallbackOnly(s, () => stageClass(s, 'mirror')),
  strobe_soft: (s) => {
    const el = s.layer('strobe');
    let hue = rand(0, 360);
    s.every(2000, () => { hue += rand(80, 200); el.style.background = `hsla(${hue % 360}, 90%, 55%, .22)`; });
  },
  rain_drops: (s) => {
    const make = (y) => ({ x: rand(0, W), y, r: rand(8, 26), v: 0, wait: rand(0, 2.5), trail: [] });
    const drops = Array.from({ length: 45 }, () => make(rand(0, H)));
    const beads = Array.from({ length: 120 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(2, 7) }));
    const drop = (x, y, r, stretch) => {
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.2);
      g.addColorStop(0, 'rgba(255,255,255,.75)');
      g.addColorStop(0.3, 'rgba(190,220,255,.25)');
      g.addColorStop(0.8, 'rgba(60,90,130,.35)');
      g.addColorStop(1, 'rgba(255,255,255,.5)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * stretch, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    s.frame((dt) => {
      for (const b of beads) drop(b.x, b.y, b.r, 1);
      for (let i = 0; i < drops.length; i += 1) {
        const d = drops[i];
        d.wait -= dt;
        if (d.wait < 0) {
          d.v = Math.random() < 0.5 ? 0 : rand(80, 380);
          d.wait = rand(0.2, 1.4);
        }
        if (d.v) {
          d.y += d.v * dt;
          d.x += rand(-1, 1);
          d.trail.push([d.x, d.y]);
          if (d.trail.length > 40) d.trail.shift();
        } else if (d.trail.length) d.trail.shift();
        if (d.trail.length > 1) {
          ctx.strokeStyle = 'rgba(200,225,255,.22)';
          ctx.lineWidth = d.r * 0.7;
          ctx.lineCap = 'round';
          ctx.beginPath();
          d.trail.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.stroke();
        }
        drop(d.x, d.y, d.r, d.v ? 1.3 : 1.1);
        if (d.y > H + 40) drops[i] = make(-30);
      }
    });
  },
  fake_bsod: (s) => s.layer('bsod', '<div class="box"><div class="sad">:(</div><p>Votre PC a rencontré un problème et doit redémarrer. Nous collectons simplement des informations relatives aux erreurs.</p><p>20 % effectué</p><small>Code d\'arrêt : PAIN_CRITICAL_PROCESS_DIED</small></div>'),
  coffee_stain: (s) => {
    const el = s.el('coffee', coffeeSvg());
    el.style.left = `${50 + (s.index ? rand(-20, 20) : 0)}%`;
    el.style.top = `${50 + (s.index ? rand(-15, 15) : 0)}%`;
    el.style.rotate = `${rand(0, 360)}deg`;
  },
  quake_zoom: (s) => fallbackOnly(s, () => { s.layer('quake'); stageClass(s, 'shake'); }),
  breaking_news: (s) => {
    const text = NEWS.map((n) => `● ${n}`).join('&nbsp;&nbsp;&nbsp;&nbsp;');
    const el = s.el('news', `<b>BREAKING NEWS</b><div class="track"><span>${text}&nbsp;&nbsp;&nbsp;&nbsp;${text}&nbsp;&nbsp;&nbsp;&nbsp;</span></div>`);
    el.style.bottom = `${s.index * 96}px`;
  },
  sleeping_cat: (s) => {
    const el = s.el('cat', `${CAT_SVG}<span class="zzz">Z z z</span>`);
    el.style.left = `${50 + (s.index % 2 ? 22 : s.index ? -22 : 0)}%`;
  },
  invert_colors: tint('invert'),
  static_noise: (s) => {
    const tiles = noiseFrames();
    let i = 0;
    let acc = 1;
    s.frame((dt, t) => {
      acc += dt;
      if (acc > 0.05) { acc = 0; i = (i + 1) % tiles.length; }
      ctx.globalAlpha = 0.3;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiles[i], 0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.fillRect(0, ((t * 200) % (H + 200)) - 100, W, 90);
    });
  },
  infinite_load: (s) => {
    const el = s.el('loader');
    const z = 150 + s.index * 70;
    el.style.cssText = `width:${z}px;height:${z}px;margin:${-z / 2}px 0 0 ${-z / 2}px;animation-duration:${0.9 + s.index * 0.4}s`;
  },
  meme_rain: (s) => {
    const items = Array.from({ length: 7 }, (_, i) => {
      const [emoji, label] = MEMES[(i + s.index * 3) % MEMES.length];
      const el = sprite(s, 'meme', `<span>${emoji}</span><b>${label}</b>`);
      el.style.background = `hsl(${rand(0, 360)} 70% 45%)`;
      return { el, x: rand(0, W - 220), y: rand(0, H - 180), vx: pick([-1, 1]) * rand(180, 320), vy: pick([-1, 1]) * rand(150, 280) };
    });
    s.frame((dt) => {
      for (const m of items) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        let hit = false;
        if (m.x < 0 || m.x > W - 220) { m.vx = m.x < 0 ? Math.abs(m.vx) : -Math.abs(m.vx); hit = true; }
        if (m.y < 0 || m.y > H - 180) { m.vy = m.y < 0 ? Math.abs(m.vy) : -Math.abs(m.vy); hit = true; }
        if (hit) m.el.style.background = `hsl(${rand(0, 360)} 70% 45%)`;
        place(m.el, m.x, m.y);
      }
    });
  },
  bad_3d: tint('chroma'),
  red_curtain: (s) => s.el('curtain'),
  fake_twitch: (s) => {
    const box = s.el('twitch', '<header>CHAT DU STREAM</header><div class="lines"></div>');
    if (s.index % 2) { box.style.right = 'auto'; box.style.left = '0'; }
    const lines = box.querySelector('.lines');
    const add = () => {
      const line = document.createElement('div');
      const who = document.createElement('b');
      who.textContent = `${pick(['xX_', 'le_', 'dark', 'ttv', 'ptit'])}${pick(['canard', 'kevin', 'noob', 'rageux', 'lurker'])}${Math.floor(rand(1, 99))}`;
      who.style.color = `hsl(${rand(0, 360)} 90% 65%)`;
      line.append(who, `: ${pick(CHAT)}`);
      lines.appendChild(line);
      if (lines.childElementCount > 60) lines.firstChild.remove();
    };
    for (let i = 0; i < 25; i += 1) add();
    s.every(220, add);
  },
  gameboy: tint('gameboy'),
  giant_target: (s) => s.layer('grid', '<i></i><i></i><i></i>'),

  // input
  duck_steal_cursor: (s) => {
    s.watch = true;
    if (s.native) s.onInput = (id) => { if (id === 'duck_steal_cursor') dragDuck(s); };
    else s.every(12000, () => walkDuck(s));
  },
  cursor_freeze: (s) => {
    s.watch = true;
    s.onInput = (id) => {
      if (id !== 'cursor_freeze') return;
      const el = sprite(s, 'frozen', '❄', topLayer);
      place(el, mouse.x - 40, mouse.y - 40);
      s.after(1500, () => el.remove());
    };
  },
  giant_cursor: (s) => {
    s.watch = true;
    const el = sprite(s, 'cursor giant', CURSOR_SVG, topLayer);
    s.frame((dt, t) => { const p = focusPoint(t); place(el, p.x - 45, p.y - 50); });
  },
  invisible_cursor: (s) => fallbackOnly(s, () => {
    s.watch = true;
    const el = sprite(s, 'cursor', CURSOR_SVG, topLayer);
    place(el, mouse.x, mouse.y);
    s.after(300, () => place(el, mouse.x, mouse.y));
    const blob = sprite(s, 'decoy', '', topLayer);
    s.frame((dt, t) => { const p = focusPoint(t); place(blob, p.x - 70, p.y - 70); });
  }),
  cursor_clones: (s) => {
    s.watch = true;
    const clones = Array.from({ length: 8 }, (_, i) => ({ el: sprite(s, 'cursor', CURSOR_SVG, topLayer), a: (Math.PI * 2 * i) / 8 + s.index * 0.4 }));
    const r = 90 + s.index * 70;
    s.frame((dt, t) => {
      const p = focusPoint(t);
      const spread = r + Math.sin(p.x / 120 + p.y / 160) * 30;
      for (const c of clones) {
        const a = c.a + (p.x - p.y) / 400;
        place(c.el, p.x + Math.cos(a) * spread, p.y + Math.sin(a) * spread);
      }
    });
  },
  cursor_trail: (s) => {
    s.watch = true;
    const pts = [];
    s.frame((dt, t) => {
      const p = focusPoint(t);
      pts.push({ x: p.x, y: p.y, t });
      while (pts.length && t - pts[0].t > 3) pts.shift();
      ctx.lineCap = 'round';
      ctx.lineWidth = 34 + s.index * 16;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const b = pts[i];
        if (a.x === b.x && a.y === b.y) continue;
        ctx.strokeStyle = `hsla(${(b.t * 240) % 360}, 100%, 60%, ${0.85 * (1 - (t - b.t) / 3)})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    });
  },
  forbidden_zone: (s) => s.el(`forbid${s.native ? '' : ' solid'}`, '⛔'),

  // audio
  creeper_hiss: shots(['fuse'], 12000, 20000, 0.7),
  elevator_music: loop('elevator', 0.55),
  fake_discord: (s) => s.random(4000, 9000, () => {
    if (Math.random() < 0.25) s.sound('ring', { vol: 0.45 });
    else {
      s.sound('ping', { vol: 0.7 });
      if (Math.random() < 0.4) s.after(350, () => s.sound('ping', { vol: 0.7 }));
    }
  }),
  volume_yoyo: (s) => fallbackOnly(s, () => {
    let ph = 0;
    s.every(100, () => { ph += 0.17; Sound.setMaster(0.6 + 0.4 * Math.cos(ph)); });
    s.onEnd(() => Sound.setMaster(1));
  }),
  full_mute: (s) => fallbackOnly(s, () => {
    Sound.setMaster(0);
    s.el('badge', '🔇 Son coupé');
    s.onEnd(() => Sound.setMaster(1));
  }),
  ghost_steps: (s) => s.random(7000, 11000, () => s.sound('steps', { vol: 0.8, pan: side(), offset: rand(0, 1.5) })),
  mlg_horn: (s) => s.every(15000, () => s.sound('horn', { vol: 0.5 })),
  low_battery_beep: (s) => s.every(8000, () => s.sound('chirp', { vol: 0.5 })),
  mock_laugh: (s) => {
    s.watch = true;
    let energy = 0;
    let cool = 0;
    const laugh = () => {
      if (performance.now() < cool) return;
      cool = performance.now() + 4000;
      energy = 0;
      s.sound(pick(['laugh1', 'laugh2']), { vol: 0.6 });
    };
    s.onMove = (speed, dist) => {
      energy = speed > 2200 ? energy + dist : energy * 0.9;
      if (energy > 500) laugh();
    };
    s.every(7000, () => { if (!cursorKnown) laugh(); }, false);
  },
  mosquito: (s) => {
    const h = s.sound('mosquito', { vol: 0.45, loop: true, fadeIn: 0.5, rate: rand(0.95, 1.1), offset: rand(0, 8) });
    let ph = rand(0, 6);
    s.every(80, () => { ph += 0.1; h.setPan(Math.sin(ph)); h.setVol(0.3 + 0.2 * Math.sin(ph * 0.7)); });
  },
  usb_unplug: (s) => s.every(10000, () => s.keep(Sound.unplug())),
  alarm_siren: loop('siren', 0.5, { fadeIn: 1.5 }),
  bad_flute: (s) => {
    s.sound('flute', { vol: 0.45, loop: true, fadeIn: 0.4, rate: 1.06, wobble: 90 });
    s.sound('flute', { vol: 0.25, loop: true, fadeIn: 0.4, rate: 0.93, offset: 0.3, wobble: 60, pan: 0.4 });
  },
  loud_keyboard: (s) => {
    const keys = ['key1', 'key2', 'key3'];
    Sound.preload(keys);
    const hit = () => s.sound(pick(keys), { vol: 1, rate: rand(0.85, 1.15), pan: rand(-0.3, 0.3) });
    s.onKey = hit;
    if (!s.native) s.random(2500, 5000, () => { for (let i = 0; i < 6; i += 1) s.after(i * rand(90, 160), hit); }, 2000);
  },
  commentator: shots(range('voice', 10), 5000, 8000, 0.8, { pan: 0 }),
  wrong_count: (s) => {
    let last = '';
    s.every(2200, () => {
      let n = last;
      while (n === last) n = pick(range('count', 16));
      last = n;
      s.sound(n, { vol: 0.75 });
    });
  },
  bomb_tick: (s) => {
    const total = s.instance.durationMs || 45000;
    const start = performance.now();
    let i = 0;
    const tick = () => {
      const k = Math.min(1, (performance.now() - start) / total);
      s.sound('tick', { vol: 0.8, rate: (i++ % 2 ? 0.85 : 1) + k * 0.4 });
      s.after(800 - 700 * k * k, tick);
    };
    tick();
  },
  glass_break: shots(['glass1', 'glass2'], 6000, 13000, 0.6),
  door_knock: (s) => s.random(7000, 12000, () => s.sound(pick(['knock1', 'knock2']), { vol: 0.9, pan: side() })),
  baby_cry: loop('baby', 0.45),
  alarm_clock: (s) => s.every(6500, () => s.sound('alarm', { vol: 0.45 })),
  angry_ducks: (s) => {
    s.sound('ducks', { vol: 0.45, loop: true, fadeIn: 0.5, pan: -0.6 });
    s.sound('ducks', { vol: 0.45, loop: true, fadeIn: 0.5, pan: 0.6, offset: 6, rate: 1.08 });
    s.random(400, 1300, () => quack(s, 0.4, rand(-1, 1)));
  },
  mic_static: loop('static', 0.22),
  slow_clap: (s) => s.every(12000, () => {
    s.sound('clap', { vol: 0.8, pan: -0.5 });
    s.after(120, () => s.sound('clap', { vol: 0.7, pan: 0.5, rate: 0.95 }));
  }),
  ref_whistle: shots(['whistle'], 4000, 12000, 0.4),

  // system
  rotate_180: (s) => fallbackOnly(s, () => stageClass(s, 'rot180')),
  rotate_90_right: (s) => fallbackOnly(s, () => stageClass(s, 'rot90r')),
  rotate_90_left: (s) => fallbackOnly(s, () => stageClass(s, 'rot90l')),
  brightness_min: tint('dim'),
  brightness_max: (s) => s.layer(s.native ? 'bright soft' : 'bright'),
  grayscale: tint('gray'),
  fake_explorer_restart: (s) => {
    const black = s.layer('blackout', '', topLayer);
    const bar = s.el('taskbar', '<i></i><i></i><i></i><i></i><span>explorer.exe ne répond pas…</span>');
    s.after(1500, () => black.remove());
    s.after(6000, () => {
      const again = s.layer('blackout', '', topLayer);
      s.after(800, () => again.remove());
    });
    s.after(11000, () => bar.classList.add('gone'));
  },
  os_notify_spam: (s) => fallbackOnly(s, () => s.every(7000, () => {
    const el = s.el('notif', `<b>Link our PAIN</b>${pick(['Ton skill a quitté la partie.', 'PAIN.exe a faim.', 'Quelqu\'un te juge.', 'Coin coin.'])}`);
    s.sound('ping', { vol: 0.4 });
    s.after(5000, () => el.remove());
  })),
  troll_wallpaper: (s) => s.el('wallpaper', `<header>fond_ecran_troll.png</header><div class="wall">${DUCK_SVG}<b>COIN COIN</b><span>git gud</span></div>`),
  contrast_sat: tint('contrast'),
  colorblind: tint('colorblind'),
  fps_30: (s) => fallbackOnly(s, () => {
    const el = s.layer('stutter');
    s.every(110, () => { el.style.opacity = Math.random() < 0.5 ? rand(0.1, 0.45) : 0; });
  }),
  night_extreme: tint('night'),
  wandering_window: (s) => fallbackOnly(s, () => {
    const el = sprite(s, 'wander', '<header>Link our PAIN</header><div>⚡</div>');
    let x = rand(0, W - 420);
    let y = rand(100, H - 280);
    let vx = 260;
    let vy = 200;
    s.frame((dt) => {
      x += vx * dt;
      y += vy * dt;
      if (x < 0 || x > W - 420) vx = x < 0 ? 260 : -260;
      if (y < 0 || y > H - 280) vy = y < 0 ? 200 : -200;
      place(el, x, y);
    });
  }),
  battery_alert: (s) => {
    const show = () => {
      const el = s.el('battery', '<div class="cell"><i></i></div><div><b>Batterie à 2 %</b><p>Extinction imminente. Branchez votre PC immédiatement.</p></div>');
      el.style.marginBottom = `${s.index * 130}px`;
      s.keep(Sound.warn());
      s.after(9000, () => el.remove());
    };
    s.every(13000, show);
  },
  mini_screen: (s) => s.layer('mini', '', topLayer),
  eco_mode: (s) => {
    if (!s.native) s.layer('dim soft');
    s.el('badge eco', '🌱 Mode Économie Extrême');
  },
  screen_off_pulse: (s) => s.random(10000, 10000, () => {
    const el = s.layer('blackout', '', topLayer);
    s.after(1500, () => el.remove());
  }, 1500 + s.index * 3000),
  os_invert_combo: tint('invert')
};

// Input maluses with no visual stand-in when the OS refuses them.
const NATIVE_ONLY = new Set(['invert_mouse_axes', 'invert_mouse_x', 'invert_mouse_y', 'swap_mouse_buttons', 'cursor_teleport', 'drunk_cursor', 'snail_mouse', 'hyper_mouse', 'corner_magnet', 'crazy_wheel', 'cursor_freeze', 'caps_chaos', 'mouse_gravity', 'mouse_lag', 'bounce_mouse', 'ghost_click', 'mirror_screen']);

// ---- lifecycle ------------------------------------------------------------------

function toast(title, text) {
  const el = document.createElement('div');
  el.className = 'toast';
  const b = document.createElement('b');
  b.textContent = title;
  el.appendChild(b);
  if (text) {
    const p = document.createElement('span');
    p.textContent = text;
    el.appendChild(p);
  }
  toasts.appendChild(el);
  while (toasts.childElementCount > 4) toasts.firstChild.remove();
  setTimeout(() => el.remove(), 4500);
}

function start(instance, native) {
  const s = makeScope(instance, native);
  active.set(instance.instanceId, s);
  try {
    if (EFFECTS[instance.id]) EFFECTS[instance.id](s);
  } catch (err) {
    console.error(instance.id, err);
  }
  refreshWatch();
}

function stop(id) {
  const s = active.get(id);
  if (!s) return;
  s.end();
  active.delete(id);
  setInteractive(hitTest());
  refreshWatch();
}

function applyMalus({ instance, native }) {
  if (active.has(instance.instanceId)) return;
  const unsupported = !native && NATIVE_ONLY.has(instance.id);
  toast(`MALUS : ${instance.name}`, unsupported ? 'Non pris en charge sur ce système.' : instance.description);
  Sound.alert();
  start(instance, Boolean(native));
}

function resetAll() {
  for (const id of [...active.keys()]) stop(id);
  Sound.setMaster(1);
  stage.className = '';
  toast('Tous les malus ont été retirés.');
}

function formatTime(ms) {
  const clamped = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

if (!window.overlayApi) {
  // Browser preview: overlay.html?fx=confetti,duck_walk
  const handlers = {};
  window.overlayApi = {
    on: (c, fn) => { handlers[c] = fn; },
    emit: (c, p) => handlers[c](p),
    setInteractive: () => {},
    watchCursor: () => {},
    resetMalus: () => handlers['malus:reset'](),
    loadSound: async (n) => new Uint8Array(await (await fetch(`sounds/${n}.ogg`)).arrayBuffer())
  };
  setTimeout(() => {
    handlers['hud:update']({ players: [{ name: 'Alice', timeMs: 412000 }, { name: 'Bob', timeMs: 42000 }] });
    for (const id of (new URLSearchParams(location.search).get('fx') || '').split(',').filter(Boolean)) {
      handlers['malus:apply']({ instance: { instanceId: id + Math.random(), id, name: id, durationMs: 30000 }, native: false });
    }
  });
}

window.overlayApi.on('malus:apply', applyMalus);
window.overlayApi.on('malus:clear', (instance) => stop(instance.instanceId));
window.overlayApi.on('malus:reset', resetAll);
window.overlayApi.on('malus:native', (ids) => {
  for (const s of [...active.values()]) {
    const { id } = s.instance;
    if (s.native || !ids.includes(id) || !EFFECTS[id]) continue;
    stop(s.instance.instanceId);
    start(s.instance, true);
  }
});
window.overlayApi.on('cursor:pos', ({ x, y }) => {
  cursorKnown = true;
  moveCursor(x, y);
});
window.overlayApi.on('input:key', () => { for (const e of active.values()) if (e.onKey) e.onKey(); });
window.overlayApi.on('input:event', (id) => {
  for (const e of active.values()) if (e.onInput && e.instance.id === id) { e.onInput(id); break; }
});
window.overlayApi.on('hud:update', (state) => {
  timersEl.replaceChildren(...(state?.players || []).map((p) => {
    const pill = document.createElement('div');
    pill.className = `timer-pill ${p.eliminated ? 'dead' : ''} ${p.timeMs < 60000 ? 'low' : ''}`;
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = p.name;
    const time = document.createElement('div');
    time.className = 'time';
    time.textContent = p.eliminated ? 'OUT' : formatTime(p.timeMs);
    pill.append(name, time);
    return pill;
  }));
});
