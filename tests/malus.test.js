'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PointerSim, MOTION_IDS, FORBID_RADIUS } = require('../src/malus/pointer-sim');
const { InputEffects, INPUT_IDS, computeTransform } = require('../src/malus/input-effects');
const { SystemEffects, SYSTEM_IDS } = require('../src/malus/system-effects');
const { FILTER_IDS, buildShader, magMatrix } = require('../src/malus/screen-filters');

const src = path.join(__dirname, '..', 'src');
const malus = require('../src/data/malus.json').malus;
const overlay = fs.readFileSync(path.join(src, 'overlay', 'overlay.js'), 'utf8');
const B = { width: 1600, height: 900 };

function simulate(id, ms, pos = { x: 700, y: 400 }) {
  const sim = new PointerSim(() => 0.1);
  sim.add('1', id);
  for (let t = 0; t < ms; t += 16) pos = sim.step(pos, 16, B) || pos;
  return pos;
}

describe('malus', () => {
  it('has an implementation for every catalog entry', () => {
    const local = new Set(['os_notify_spam', 'clipboard_troll', 'wandering_window', 'fake_alt_tab']);
    const missing = malus.filter((m) => !INPUT_IDS.has(m.id) && !SYSTEM_IDS.has(m.id) && !local.has(m.id) && !new RegExp(`\\n  ${m.id}:`).test(overlay));
    assert.deepEqual(missing.map((m) => m.id), []);
    const known = new Set(malus.map((m) => m.id));
    assert.deepEqual([...INPUT_IDS, ...SYSTEM_IDS].filter((id) => !known.has(id)), []);
  });

  it('ships every referenced sound', () => {
    const clips = require('../scripts/sounds.json').map((c) => c.name);
    for (let i = 1; i <= 10; i += 1) clips.push(`voice-${i}`);
    for (let i = 1; i <= 16; i += 1) clips.push(`count-${i}`);
    for (const c of clips) assert.ok(fs.statSync(path.join(src, 'overlay', 'sounds', `${c}.ogg`)).size > 500, c);
    for (const [, name] of overlay.matchAll(/(?:s\.sound|loop)\('([a-z0-9]+)'/g)) assert.ok(clips.includes(name), name);
  });

  it('moves the cursor for each motion effect', () => {
    assert.ok(simulate('mouse_gravity', 1000).y > 470);
    assert.ok(simulate('corner_magnet', 1000).x < 650);
    assert.ok(simulate('duck_steal_cursor', 3500).x < 20);
    const z = simulate('forbidden_zone', 32, { x: 810, y: 450 });
    assert.ok(Math.hypot(z.x - 800, z.y - 450) >= FORBID_RADIUS);
    assert.ok(simulate('bounce_mouse', 200, { x: 0, y: 450 }).x > 100);
    for (const id of MOTION_IDS) {
      const p = simulate(id, 10000);
      assert.ok(p.x >= 0 && p.x < B.width && p.y >= 0 && p.y < B.height, id);
    }
  });

  it('combines pointer transforms', () => {
    assert.deepEqual(computeTransform(new Set(['invert_mouse_axes', 'invert_mouse_x'])), { fx: 1, fy: -1, speed: 1, lag: false });
    const sim = new PointerSim();
    sim.setTransform(-1, 1, false);
    sim.step({ x: 500, y: 500 }, 16, B);
    assert.deepEqual(sim.step({ x: 510, y: 505 }, 16, B), { x: 490, y: 505 });
  });

  it('builds shaders and color matrices', () => {
    assert.equal(buildShader({}), null);
    for (const id of FILTER_IDS) assert.match(buildShader({ [id]: 1 }).source, /fragColor/);
    const m = magMatrix(new Set(['invert_colors']));
    assert.equal(m.length, 25);
    assert.equal(m[0], -1);
    assert.equal(m[20], 1);
  });

  it('restores Windows effects through the helper', async () => {
    const sent = [];
    const win = { alive: true, request: async (c) => { sent.push(c.split(' ')[0]); return c === 'getvol' ? '50 0' : c === 'pos' ? '10 10' : 'ok'; } };
    const sys = new SystemEffects({ win, getMonitor: () => null });
    const applied = await sys.sync({ rotate_180: 1, grayscale: 1, full_mute: 1, volume_yoyo: 1 });
    assert.equal(applied.size, 4);
    await sys.restoreAll();
    for (const c of ['unrotate', 'uncolor', 'unmute', 'unvol']) assert.ok(sent.includes(c), c);
    const input = new InputEffects({ win, getBounds: () => ({ x: 0, y: 0, ...B }), onCursor: () => {} });
    assert.ok(await input.start({ id: 'swap_mouse_buttons', instanceId: 'a' }));
    assert.ok(await input.start({ id: 'invert_mouse_x', instanceId: 'b' }));
    await input.shutdown();
    assert.ok(sent.includes('unswap'));
  });
});
