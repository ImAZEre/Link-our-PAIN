'use strict';

// Platform-independent pointer motion for the mouse maluses.
// Coordinates are pixels relative to the monitor the overlay covers.

const MOTION_IDS = new Set([
  'duck_steal_cursor', 'cursor_teleport', 'drunk_cursor', 'corner_magnet',
  'mouse_gravity', 'cursor_freeze', 'bounce_mouse', 'forbidden_zone'
]);
const FORBID_RADIUS = 110;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

class PointerSim {
  constructor(random = Math.random) {
    this.random = random;
    this.effects = new Map();
    this.time = 0;
    this.accX = 0;
    this.accY = 0;
    this.transform = { sx: 1, sy: 1, lag: false };
    this.last = null;
    this.queue = [];
    this.onEvent = () => {};
  }

  add(instanceId, id) {
    const every = { duck_steal_cursor: 12000, cursor_teleport: 5000, cursor_freeze: 8000 }[id] || 0;
    this.effects.set(instanceId, { id, every, next: this.time + (every ? Math.min(every, 1500 + this.random() * 1500) : 0), until: 0, cooldown: 0 });
  }

  remove(instanceId) {
    this.effects.delete(instanceId);
  }

  setTransform(sx, sy, lag) {
    this.transform = { sx, sy, lag };
    this.last = null;
    this.queue = [];
  }

  get transforming() {
    const t = this.transform;
    return t.sx !== 1 || t.sy !== 1 || t.lag;
  }

  get busy() {
    return this.effects.size > 0 || this.transforming;
  }

  clear() {
    this.effects.clear();
    this.setTransform(1, 1, false);
  }

  // Returns the new position, or null when the cursor should be left alone.
  step(pos, dt, bounds) {
    this.time += dt;
    const W = bounds.width;
    const H = bounds.height;
    let x = pos.x;
    let y = pos.y;
    let force = false;

    if (this.transforming) {
      if (this.last) {
        const t = this.transform;
        let dx = (pos.x - this.last.x) * t.sx;
        let dy = (pos.y - this.last.y) * t.sy;
        if (t.lag) {
          this.queue.push({ at: this.time + 180, dx, dy });
          dx = 0;
          dy = 0;
          while (this.queue.length && this.queue[0].at <= this.time) {
            const q = this.queue.shift();
            dx += q.dx;
            dy += q.dy;
          }
        }
        this.accX += dx;
        this.accY += dy;
        x = this.last.x;
        y = this.last.y;
        force = pos.x !== x || pos.y !== y;
      }
    }

    const s = dt / 1000;
    for (const e of this.effects.values()) {
      const due = e.every && this.time >= e.next;
      if (due) {
        e.next = this.time + e.every;
        this.onEvent(e.id);
      }
      switch (e.id) {
        case 'drunk_cursor': {
          const t = this.time / 1000;
          this.accX += Math.cos(t * 5) * 140 * s;
          this.accY += Math.sin(t * 3.7) * 110 * s;
          break;
        }
        case 'mouse_gravity':
          this.accY += 90 * s;
          break;
        case 'corner_magnet': {
          const d = Math.hypot(x, y) || 1;
          this.accX -= (x / d) * 130 * s;
          this.accY -= (y / d) * 130 * s;
          break;
        }
        case 'cursor_teleport':
          if (due) {
            const a = this.random() * Math.PI * 2;
            x += Math.cos(a) * 80;
            y += Math.sin(a) * 80;
          }
          break;
        case 'duck_steal_cursor':
          if (due) {
            const edges = [[0, y, x], [W - 1, y, W - x], [x, 0, y], [x, H - 1, H - y]];
            const pickEdge = edges[Math.floor(this.random() * 4)];
            e.drag = { fx: x, fy: y, tx: pickEdge[0], ty: pickEdge[1], start: this.time };
            e.until = this.time + 1500;
          }
          if (e.drag && this.time <= e.until) {
            const k = clamp((this.time - e.drag.start) / 1500, 0, 1);
            x = e.drag.fx + (e.drag.tx - e.drag.fx) * k;
            y = e.drag.fy + (e.drag.ty - e.drag.fy) * k;
            force = true;
          }
          break;
        case 'cursor_freeze':
          if (due) {
            e.hold = { x, y };
            e.until = this.time + 1500;
          }
          if (e.hold && this.time < e.until) {
            x = e.hold.x;
            y = e.hold.y;
            this.accX = 0;
            this.accY = 0;
            force = true;
          }
          break;
        case 'bounce_mouse': {
          const edge = 4;
          if (!e.bounce && this.time >= e.cooldown && (x <= edge || y <= edge || x >= W - 1 - edge || y >= H - 1 - edge)) {
            const dx = W / 2 - x;
            const dy = H / 2 - y;
            const d = Math.hypot(dx, dy) || 1;
            e.bounce = { vx: (dx / d) * 1400, vy: (dy / d) * 1400 };
            e.until = this.time + 300;
            e.cooldown = this.time + 700;
          }
          if (e.bounce) {
            if (this.time < e.until) {
              this.accX += e.bounce.vx * s;
              this.accY += e.bounce.vy * s;
            } else e.bounce = null;
          }
          break;
        }
        case 'forbidden_zone': {
          let dx = x - W / 2;
          let dy = y - H / 2;
          let d = Math.hypot(dx, dy);
          const radius = FORBID_RADIUS * (bounds.scale || 1);
          if (d < radius) {
            if (d < 1) { dx = 1; dy = 0; d = 1; }
            x = W / 2 + (dx / d) * (radius + 6);
            y = H / 2 + (dy / d) * (radius + 6);
          }
          break;
        }
        default:
      }
    }

    const ix = Math.trunc(this.accX);
    const iy = Math.trunc(this.accY);
    this.accX -= ix;
    this.accY -= iy;
    x = Math.round(clamp(x + ix, 0, W - 1));
    y = Math.round(clamp(y + iy, 0, H - 1));
    if (this.transforming) this.last = { x, y };
    if (!force && x === Math.round(pos.x) && y === Math.round(pos.y)) return null;
    return { x, y };
  }

  // Relative motion for backends that cannot read the cursor (generic Wayland + uinput).
  stepRelative(dt) {
    this.time += dt;
    const s = dt / 1000;
    let dx = 0;
    let dy = 0;
    for (const e of this.effects.values()) {
      const due = e.every && this.time >= e.next;
      if (due) {
        e.next = this.time + e.every;
        this.onEvent(e.id);
      }
      if (e.id === 'drunk_cursor') {
        dx += Math.cos(this.time / 200) * 140 * s;
        dy += Math.sin(this.time / 270) * 110 * s;
      } else if (e.id === 'mouse_gravity') dy += 90 * s;
      else if (e.id === 'corner_magnet') { dx -= 110 * s; dy -= 70 * s; }
      else if (e.id === 'cursor_teleport' && due) {
        const a = this.random() * Math.PI * 2;
        dx += Math.cos(a) * 80;
        dy += Math.sin(a) * 80;
      } else if (e.id === 'duck_steal_cursor') {
        if (due) {
          const a = Math.floor(this.random() * 4) * (Math.PI / 2);
          e.v = { x: Math.cos(a) * 1200, y: Math.sin(a) * 1200 };
          e.until = this.time + 1500;
        }
        if (e.v && this.time < e.until) { dx += e.v.x * s; dy += e.v.y * s; }
      }
    }
    this.accX += dx;
    this.accY += dy;
    const ix = Math.trunc(this.accX);
    const iy = Math.trunc(this.accY);
    this.accX -= ix;
    this.accY -= iy;
    return ix || iy ? { x: ix, y: iy } : null;
  }
}

module.exports = { PointerSim, MOTION_IDS, FORBID_RADIUS };
