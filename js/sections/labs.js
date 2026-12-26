// Labs: 200 machines to open, and one attack path to walk or to stop.
//
//   1. Ink, pen and decals: a tiny isometric drawing kit on canvas 2D
//   2. The machines: one entry per kind, all drawn with the pen
//   3. The picture, which paints only what has changed
//   4. Part one, the field of 200
//   5. Part two, the path
//
// Everything is drawn from code, there are no image files.

import { reduced, rng, clamp, lerp, ticker, onSize } from '../core.js';
import { breathe, inPieces } from '../city/pace.js';
import { hear } from '../sound.js';

/* ================================================================== 1. ink, pen, decals */

// Two inks on one paper. Petrol comes in three tints so that solids read as solids (light from the upper left).
// `key` is the paper showing through between shapes. White is kept for light, flags and the attacker's piece.
const INK = {
  top: '#1b4a55', left: '#0c2a32', right: '#05171c', line: '#2f6b77',
  key: '#ff4b2e', shade: '#d6341a', pale: '#ff8a74',
  light: '#ffffff', glowA: '#ffe4dc', glowB: '#ffc3b3',
};

const RISE = 1.2247; // height of one unit in a 2:1 projection, relative to its half-width
const P = new Float64Array(24), Q = new Float64Array(24); // scratch corners: projected, and pulled in

// X runs down to the right, Y down to the left, Z up. One unit is `u` pixels, so a 1 x 1 footprint is 2u wide.
// `flip` mirrors a drawing left to right. Tones follow the screen, so the light never moves.
class Pen {
  constructor(g, u, flip = false) {
    this.decal = new Decal(g);
    this.on(g);
    this.set(u, flip);
    this.untilt();
  }
  on(g) { this.g = this.decal.g = g; }
  set(u, flip) {
    this.u = u;
    this.flip = flip;
    this.m = flip ? -1 : 1;
    this.k = Math.max(0.7, u * 0.02); // half the width of a paper line
    this.toneY = flip ? INK.right : INK.left; // the front, facing +Y
    this.toneX = flip ? INK.left : INK.right; // the side, facing +X
  }

  // Everything drawn after tilt() is turned around the X axis at (y, z), the way a lid turns.
  tilt(y, z, angle) { this.ty = y; this.tz = z; this.c = Math.cos(angle); this.s = Math.sin(angle); }
  untilt() { this.ty = this.tz = this.s = 0; this.c = 1; }

  px(x, y, z) { return (x - (this.ty + (y - this.ty) * this.c - (z - this.tz) * this.s)) * this.u * this.m; }
  py(x, y, z) {
    const yy = this.ty + (y - this.ty) * this.c - (z - this.tz) * this.s;
    const zz = this.tz + (y - this.ty) * this.s + (z - this.tz) * this.c;
    return ((x + yy) / 2 - zz * RISE) * this.u;
  }
  corner(i, x, y, z) { P[i * 2] = this.px(x, y, z); P[i * 2 + 1] = this.py(x, y, z); }

  // Fills the polygon whose n corners were just set, with softened corners, pulled in by `inset` pixels.
  ink(n, fill, inset = 0, round = this.u * 0.045) {
    if (inset && !pullIn(n, inset)) return; // too thin: nothing is left of it
    trace(this.g, inset ? Q : P, n, round);
    this.g.fillStyle = fill;
    this.g.fill();
  }
  // The same polygon as a paper-coloured halo. It separates a solid from whatever is printed behind it.
  halo(n, width = this.k * 3.2) {
    const g = this.g;
    trace(g, P, n, this.u * 0.045);
    g.fillStyle = g.strokeStyle = INK.key;
    g.lineWidth = width;
    g.lineJoin = 'round';
    g.stroke();
    g.fill();
  }

  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) {
    this.corner(0, ax, ay, az); this.corner(1, bx, by, bz); this.corner(2, cx, cy, cz); this.corner(3, dx, dy, dz);
    return this;
  }
  // The three visible faces of a block, one at a time.
  faceY(x0, x1, y, z0, z1) { return this.quad(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1); }
  faceX(x, y0, y1, z0, z1) { return this.quad(x, y1, z0, x, y0, z0, x, y0, z1, x, y1, z1); }
  faceZ(x0, x1, y0, y1, z) { return this.quad(x0, y1, z, x1, y1, z, x1, y0, z, x0, y0, z); }

  box(x0, x1, y0, y1, z0, z1, top = INK.top) {
    this.corner(0, x0, y1, z0); this.corner(1, x1, y1, z0); this.corner(2, x1, y0, z0);
    this.corner(3, x1, y0, z1); this.corner(4, x0, y0, z1); this.corner(5, x0, y1, z1);
    this.halo(6);
    const gap = this.k * 0.5;
    this.faceY(x0, x1, y1, z0, z1).ink(4, this.toneY, gap);
    this.faceX(x1, y0, y1, z0, z1).ink(4, this.toneX, gap);
    this.faceZ(x0, x1, y0, y1, z1).ink(4, top, gap);
  }

  // A block with any outline, given as [y, z] corners from the lower back, by the front, to the upper back.
  prism(x, outline) {
    const n = outline.length, gap = this.k * 0.5;
    let i = 0;
    for (let j = 1; j < n - 1; j++) this.corner(i++, -x, ...outline[j]);
    this.corner(i++, x, ...outline[n - 2]); this.corner(i++, x, ...outline[n - 1]); this.corner(i++, x, ...outline[0]); this.corner(i++, x, ...outline[1]);
    this.halo(i);
    for (let j = 1; j < n - 2; j++) {
      const [y0, z0] = outline[j], [y1, z1] = outline[j + 1];
      this.quad(-x, y0, z0, x, y0, z0, x, y1, z1, -x, y1, z1).ink(4, Math.abs(z1 - z0) > Math.abs(y1 - y0) ? this.toneY : INK.top, gap);
    }
    for (let j = 0; j < n; j++) this.corner(j, x, ...outline[j]);
    this.ink(n, this.toneX, gap);
  }

  // The inside of an open machine: white, with the two far walls faintly tinted.
  well(x0, x1, y0, y1, z, deep = 0.4) {
    const g = this.g, rim = 0.05;
    x0 += rim; x1 -= rim; y0 += rim; y1 -= rim;
    g.save();
    this.faceZ(x0, x1, y0, y1, z).ink(4, INK.light, 0, this.u * 0.03);
    g.clip();
    this.faceY(x0, x1, y0, z - deep, z).ink(4, this.flip ? INK.glowB : INK.glowA, 0, 0);
    this.faceX(x0, y0, y1, z - deep, z).ink(4, this.flip ? INK.glowA : INK.glowB, 0, 0);
    g.restore();
  }

  // Printing on a face: draw(decal) works in the machine's own units, a along the face and b up it.
  plane(ox, oy, oz, ax, ay, az, bx, by, bz, draw) {
    const g = this.g, x = this.px(ox, oy, oz), y = this.py(ox, oy, oz);
    g.save();
    g.transform(this.px(ox + ax, oy + ay, oz + az) - x, this.py(ox + ax, oy + ay, oz + az) - y,
      this.px(ox + bx, oy + by, oz + bz) - x, this.py(ox + bx, oy + by, oz + bz) - y, x, y);
    draw(this.decal);
    g.restore();
  }
  front(y, draw) { this.plane(0, y, 0, 1, 0, 0, 0, 0, 1, draw); }
  side(x, draw) { this.plane(x, 0, 0, 0, 1, 0, 0, 0, 1, draw); }
  top(z, draw) { this.plane(0, 0, z, 1, 0, 0, 0, 1, 0, draw); }
}

class Decal {
  constructor(g) { this.g = g; }
  rect(x, y, w, h, fill = INK.key, r = 0) {
    const g = this.g;
    g.beginPath();
    if (r > 0) {
      r = Math.min(r, w / 2, h / 2);
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    } else g.rect(x, y, w, h);
    g.fillStyle = fill;
    g.fill();
  }
  frame(x, y, w, h, line, color, r, inside) {
    this.rect(x, y, w, h, color, r);
    this.rect(x + line, y + line, w - 2 * line, h - 2 * line, inside, Math.max(0, r - line));
  }
  // A cog wheel, and a bar through a point at an angle.
  gear(x, y, r, fill) {
    for (let i = 0; i < 4; i++) this.bar(x, y, r, r * 0.42, (i * Math.PI) / 4, fill);
    this.dot(x, y, r * 0.78, fill);
  }
  bar(x, y, r, w, angle, fill) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    this.rect(-r, -w / 2, 2 * r, w, fill, w * 0.2);
    g.restore();
  }
  dot(x, y, r, fill = INK.key) {
    const g = this.g;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = fill;
    g.fill();
  }
}

function trace(g, C, n, r) {
  n *= 2;
  g.beginPath();
  if (r < 0.4) {
    g.moveTo(C[0], C[1]);
    for (let i = 2; i < n; i += 2) g.lineTo(C[i], C[i + 1]);
  } else {
    g.moveTo((C[n - 2] + C[0]) / 2, (C[n - 1] + C[1]) / 2);
    for (let i = 0; i < n; i += 2) {
      const h = (i + n - 2) % n, j = (i + 2) % n, ax = C[h] - C[i], ay = C[h + 1] - C[i + 1], bx = C[j] - C[i], by = C[j + 1] - C[i + 1];
      // In a sharp corner a circle touches the sides far out, and a lid seen from its edge has needles for corners. There
      // the circle gets smaller, or it would throw a long line across the picture.
      const dot = ax * bx + ay * by, long = (ax * ax + ay * ay) * (bx * bx + by * by), cross = ax * by - ay * bx;
      const sharp = dot > 0 && cross * cross < long * 0.55 ? Math.min(1, 2.2 * Math.abs(cross) / (Math.sqrt(long) + dot)) : 1;
      g.arcTo(C[i], C[i + 1], C[i] + bx / 2, C[i + 1] + by / 2, r * sharp);
    }
  }
  g.closePath();
}

const area = (C, n) => { let sum = 0; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; sum += C[i] * C[j + 1] - C[j] * C[i + 1]; } return sum; };

// Moves every edge of the convex polygon in P inward by d pixels, into Q. Says whether that leaves anything.
function pullIn(n, d) {
  n *= 2;
  const was = area(P, n);
  if (was < 0) d = -d;
  for (let i = 0; i < n; i += 2) {
    const h = (i + n - 2) % n, j = (i + 2) % n;
    let ax = P[i] - P[h], ay = P[i + 1] - P[h + 1], bx = P[j] - P[i], by = P[j + 1] - P[i + 1];
    const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    const cross = ax * by - ay * bx, k = Math.abs(cross) < 0.05 ? 0 : d / cross;
    Q[i] = P[i] + (bx - ax) * k;
    Q[i + 1] = P[i + 1] + (by - ay) * k;
  }
  return area(Q, n) * was > 0;
}

/* ================================================================== 2. the machines */

const T = 0.07; // lid thickness

// Each kind has `body(p, lit, v)`, everything below the lid (when lit it is open and its lights are on),
// `lid(v)`, a slab from -x to x hinged at the back (y, z), `flag(v)`, where the pole stands, and
// `tall`, used to seat the group photo. `v` picks a variation.
const KINDS = {
  tower: {
    count: 43, variants: 3, tall: 1.12,
    h: (v) => [1.1, 0.96, 1.26][v],
    body(p, lit, v) {
      const w = 0.31, d = 0.48, h = this.h(v), on = lit ? INK.light : INK.key;
      p.box(-w, w, -d, d, 0, h - T);
      p.front(d, (f) => {
        for (const z of [h - 0.3, h - 0.47]) {
          f.frame(-0.22, z, 0.44, 0.13, 0.028, INK.key, 0.04, INK.right);
          f.rect(-0.12, z + 0.05, 0.24, 0.03);
        }
        f.dot(0.13, h - 0.62, 0.06, on);
        f.rect(-0.22, h - 0.635, 0.2, 0.03, on, 0.015);
        for (let i = 0; i < 4; i++) f.rect(-0.18, 0.08 + i * 0.065, 0.36, 0.025);
      });
      p.side(w, (f) => {
        f.frame(-d + 0.09, 0.1, 2 * d - 0.18, h - T - 0.2, 0.018, INK.line, 0.06, p.toneX);
        f.dot(0, 0.34, 0.17, INK.line);
        f.dot(0, 0.34, 0.15, p.toneX);
        f.dot(0, 0.34, 0.05, INK.line);
      });
      if (lit) p.well(-w, w, -d, d, h - T);
    },
    lid(v) { return { x: 0.31, y: -0.48, z: this.h(v) - T, len: 0.96, open: 1.95 }; },
    flag(v) { return [0, 0.1, this.h(v) - T]; },
  },

  cabinet: {
    count: 20, variants: 2, tall: 1.5,
    body(p, lit, v) {
      const w = 0.42, h = 1.5, on = lit ? INK.light : INK.key;
      p.box(-w, w, -w, w, 0, h - T);
      p.front(w, (f) => {
        f.frame(-0.34, 0.1, 0.68, h - T - 0.2, 0.022, INK.key, 0.05, p.toneY);
        for (let i = 0; i < 6; i++) {
          const z = 0.19 + i * 0.185;
          f.rect(-0.26, z, 0.34, 0.1, v && i % 2 ? INK.line : INK.key, 0.02);
          f.dot(0.17, z + 0.05, 0.03, on);
          f.dot(0.26, z + 0.05, 0.03, i % 3 ? INK.line : on);
        }
      });
      p.side(w, (f) => { for (let i = 0; i < 5; i++) f.rect(-0.28, h - 0.36 - i * 0.07, 0.56, 0.028, INK.line); });
      if (lit) p.well(-w, w, -w, w, h - T);
    },
    lid: () => ({ x: 0.42, y: -0.42, z: 1.5 - T, len: 0.84, open: 1.95 }),
    flag: () => [0, 0.05, 1.5 - T],
  },

  rack: {
    count: 35, variants: 3, tall: 0.5,
    body(p, lit, v) {
      const w = 0.56, d = 0.46, on = lit ? INK.light : INK.key;
      for (let i = 0; i <= v; i++) {
        const z = i * 0.25;
        p.box(-w, w, -d, d, z, z + 0.25 - (i === v ? T : 0.02));
        p.front(d, (f) => {
          for (let k = 0; k < 5; k++) f.frame(-0.46 + k * 0.125, z + 0.045, 0.1, 0.13, 0.022, INK.key, 0.03, INK.right);
          f.dot(0.27, z + 0.11, 0.035, on);
          f.dot(0.38, z + 0.11, 0.035, i % 2 ? INK.line : on);
        });
        p.side(w, (f) => f.rect(-0.34, z + 0.09, 0.68, 0.03, INK.line));
      }
      if (lit) p.well(-w, w, -d, d, (v + 1) * 0.25 - T, 0.2);
    },
    lid: (v) => ({ x: 0.56, y: -0.46, z: (v + 1) * 0.25 - T, len: 0.92, open: 1.9 }),
    flag: (v) => [0.1, 0.1, (v + 1) * 0.25 - T],
  },

  laptop: {
    count: 21, variants: 1, tall: 0.12,
    body(p, lit) {
      p.box(-0.55, 0.55, -0.38, 0.38, 0, 0.06);
      if (lit) p.top(0.06, (f) => {
        for (let r = 0; r < 3; r++) for (let k = 0; k < 8; k++) f.rect(-0.45 + k * 0.115, -0.28 + r * 0.115, 0.085, 0.08, INK.key, 0.01);
        f.frame(-0.17, 0.11, 0.34, 0.2, 0.025, INK.key, 0.03, INK.top);
      });
    },
    lid: () => ({ x: 0.55, y: -0.38, z: 0.065, len: 0.76, open: 1.88, t: 0.05, screen: true }),
    flag: () => [0.42, -0.2, 0.06],
  },

  terminal: {
    count: 24, variants: 1, tall: 0.96,
    body(p, lit) {
      const x = 0.45, on = lit ? INK.light : INK.key;
      p.box(-x, x, 0.46, 0.78, 0, 0.07);
      p.top(0.07, (f) => { for (let r = 0; r < 3; r++) for (let k = 0; k < 7; k++) f.rect(-0.38 + k * 0.111, 0.5 + r * 0.085, 0.08, 0.055, INK.key, 0.01); });
      p.prism(x, [[-0.42, 0], [0.4, 0], [0.4, 0.2], [0.3, 0.26], [0.22, 0.96], [-0.26, 0.96], [-0.42, 0.66]]);
      p.plane(0, 0.3, 0.26, 1, 0, 0, 0, -0.114, 1, (f) => {
        f.frame(-0.36, 0.08, 0.72, 0.55, 0.03, INK.key, 0.1, lit ? INK.light : INK.right);
        // asleep, then awake
        for (const e of [-0.145, 0.145]) lit ? f.rect(e - 0.035, 0.3, 0.07, 0.12, INK.right, 0.02) : f.rect(e - 0.065, 0.35, 0.13, 0.03);
      });
      p.front(0.4, (f) => { f.rect(-0.34, 0.09, 0.3, 0.03); f.dot(0.32, 0.105, 0.035, on); });
      p.side(x, (f) => { for (let i = 0; i < 4; i++) f.rect(-0.05, 0.62 + i * 0.07, 0.24, 0.03, INK.line); });
      if (lit) p.well(-x, x, -0.26, 0.22, 0.96, 0.25);
    },
    lid: () => ({ x: 0.45, y: -0.26, z: 0.96, len: 0.48, open: 1.95 }),
    flag: () => [0.12, 0, 0.96],
  },

  desktop: {
    count: 24, variants: 1, tall: 1.05,
    body(p, lit) {
      const w = 0.56, d = 0.48;
      p.box(-w, w, -d, d, 0, 0.26);
      p.front(d, (f) => {
        f.frame(0.02, 0.07, 0.42, 0.13, 0.024, INK.key, 0.03, INK.right);
        f.rect(0.1, 0.12, 0.26, 0.028);
        f.dot(-0.42, 0.135, 0.05, lit ? INK.light : INK.key);
        for (let i = 0; i < 4; i++) f.rect(-0.3 + i * 0.065, 0.075, 0.03, 0.12);
      });
      p.side(w, (f) => { for (let i = 0; i < 3; i++) f.rect(-0.34, 0.07 + i * 0.055, 0.5, 0.025, INK.line); });
      if (lit) p.well(-w, w, -d, d, 0.26, 0.2);
    },
    lid: () => ({ x: 0.56, y: -0.48, z: 0.26, len: 0.96, open: 0.5, monitor: true }),
    flag: () => [-0.3, 0.3, 0.26],
  },

  router: {
    count: 12, variants: 2, tall: 0.42,
    body(p, lit) {
      p.box(-0.42, 0.42, -0.28, 0.28, 0, 0.1);
      p.front(0.28, (f) => { for (let i = 0; i < 5; i++) f.dot(-0.28 + i * 0.11, 0.05, 0.025, lit ? INK.light : INK.key); f.rect(0.24, 0.035, 0.1, 0.03); });
      if (lit) p.well(-0.42, 0.42, -0.28, 0.28, 0.1, 0.1);
    },
    lid: (v) => ({ x: 0.42, y: -0.28, z: 0.1, len: 0.56, open: 1.75, t: 0.06, ears: 2 + v }),
    flag: () => [0.02, 0.02, 0.1],
  },

  cube: {
    count: 21, variants: 2, tall: 0.72,
    body(p, lit, v) {
      const w = 0.36, h = 0.7, on = lit ? INK.light : INK.key, n = v ? 4 : 2, s = 0.58 / n;
      p.box(-w, w, -w, w, 0, h - T);
      p.front(w, (f) => {
        for (let i = 0; i < n; i++) {
          f.frame(-0.29 + i * s + 0.012, 0.14, s - 0.024, 0.42, 0.022, INK.key, 0.03, p.toneY);
          f.rect(-0.29 + i * s + s / 2 - 0.02, 0.2, 0.04, 0.16, INK.key, 0.02);
        }
        f.dot(-0.24, 0.075, 0.03, on);
        f.dot(-0.13, 0.075, 0.03, on);
      });
      p.side(w, (f) => { for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) f.dot(-0.18 + i * 0.12, 0.2 + r * 0.12, 0.03, INK.line); });
      if (lit) p.well(-w, w, -w, w, h - T);
    },
    lid: () => ({ x: 0.36, y: -0.36, z: 0.7 - T, len: 0.72, open: 1.95 }),
    flag: () => [0, 0.05, 0.7 - T],
  },
};

// A lid at any angle: 0 is shut, L.open is where it comes to rest. Past 0.685 rad we look at its underside.
function drawLid(p, L, angle) {
  const { x, y, z, len } = L, t1 = z + (L.t || T), y1 = y + len, under = angle > 0.685;
  if (L.ears) drawEars(p, L, angle / L.open);
  p.tilt(y, z, angle);
  p.faceX(x, y, y1, z, t1).halo(4);
  p.faceZ(-x, x, y, y1, under ? z : t1).halo(4);
  if (angle < 2.25) { p.faceY(-x, x, y1, z, t1).halo(4); p.ink(4, under ? INK.top : p.toneY, 0, 0); }
  p.faceX(x, y, y1, z, t1).ink(4, p.toneX, 0, 0);
  if (under) {
    const m = L.screen ? 0.05 : 0.07;
    p.faceZ(-x, x, y, y1, z).ink(4, p.toneY, p.k * 0.4);
    p.faceZ(-x + m, x - m, y + m, y1 - m, z).ink(4, L.screen ? INK.light : INK.key);
    if (!L.screen) p.ink(4, p.toneY, p.k * 1.4);
  } else {
    p.faceZ(-x, x, y, y1, t1).ink(4, INK.top, p.k * 0.5);
    if (L.screen) p.top(t1, drawBadge);
  }
  if (L.monitor) drawMonitor(p, t1, angle > 0.05);
  p.untilt();
}

const drawBadge = (f) => { f.dot(0, 0, 0.09); f.dot(0, 0, 0.055, INK.top); };

// The monitor on the old desktop tips back together with the lid.
function drawMonitor(p, z, awake) {
  p.box(-0.2, 0.2, -0.24, 0.14, z, z + 0.08);
  p.box(-0.4, 0.4, -0.4, 0.26, z + 0.08, z + 0.72);
  p.plane(0, 0.26, z, 1, 0, 0, 0, 0, 1, awake ? drawAwake : drawAsleep);
  p.plane(0.4, 0, z, 0, 1, 0, 0, 0, 1, drawVents);
}
const drawVents = (f) => { for (let i = 0; i < 4; i++) f.rect(-0.28 + i * 0.09, 0.42, 0.04, 0.2, INK.line); };
const drawAsleep = (f) => {
  f.frame(-0.33, 0.17, 0.66, 0.48, 0.03, INK.key, 0.09, INK.right);
  f.rect(-0.2, 0.42, 0.13, 0.03);
  f.rect(0.07, 0.42, 0.13, 0.03);
};
const drawAwake = (f) => {
  f.frame(-0.33, 0.17, 0.66, 0.48, 0.03, INK.key, 0.09, INK.light);
  f.dot(-0.13, 0.43, 0.045, INK.right);
  f.dot(0.13, 0.43, 0.045, INK.right);
  f.rect(-0.09, 0.28, 0.18, 0.04, INK.right, 0.02);
};

// Router antennas. They fly apart when the lid does.
function drawEars(p, L, k) {
  const g = p.g, n = L.ears;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const side = n === 2 ? i * 2 - 1 : i - 1, x = side * 0.34, lean = side * (0.04 + 0.42 * k);
    g.beginPath();
    g.moveTo(p.px(x, L.y, L.z), p.py(x, L.y, L.z));
    g.lineTo(p.px(x + lean, L.y, L.z + 0.64), p.py(x + lean, L.y, L.z + 0.64));
    g.strokeStyle = INK.key; g.lineWidth = 0.1 * p.u + p.k * 3; g.stroke();
    g.strokeStyle = INK.right; g.lineWidth = 0.1 * p.u; g.stroke();
  }
}

// The white flag: this one gives up. `up` is how far the pole is out, `sway` leans it, `flap` ripples the cloth.
function drawFlag(p, x, y, z, up, sway, flap) {
  if (up < 0.03) return;
  const g = p.g, u = p.u, len = 1.02 * u * up, w = 0.66 * u, h = 0.45 * u;
  const x0 = p.px(x, y, z), y0 = p.py(x, y, z), x1 = x0 + sway * len, y1 = y0 - len * (1 - sway * sway * 0.4);
  const a = flap * 0.3 * h, end = y1 - sway * h * 0.5 - a;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(x0 + sway * len * 0.3, y0 - len * 0.6, x1, y1);
  g.strokeStyle = INK.key; g.lineWidth = 0.055 * u + p.k * 3; g.stroke();
  g.strokeStyle = INK.right; g.lineWidth = Math.max(1.2, 0.06 * u); g.stroke();
  g.beginPath();
  g.moveTo(x1, y1);
  g.bezierCurveTo(x1 + w * 0.33, y1 - h * 0.2 + a, x1 + w * 0.66, y1 + h * 0.2 - a, x1 + w, end);
  g.lineTo(x1 + w - h * 0.06, end + h);
  g.bezierCurveTo(x1 + w * 0.66, y1 + h * 1.2 - a, x1 + w * 0.33, y1 + h * 0.8 + a, x1 - sway * h, y1 + h);
  g.closePath();
  g.fillStyle = INK.light; g.fill();
  g.strokeStyle = INK.right; g.lineWidth = Math.max(1, 0.035 * u); g.stroke();
}

/* ------------------------------------------------------------------ springs shared by both parts */

const REST = 0.04; // a flag at rest leans a little with the wind
const G = 27; // gravity, units per second squared

// The moving parts of one machine. a: lid (0 shut, 1 open), up: flag, z: height off the ground, sq: squash, pop: the
// strokes around a lid that bursts open. The last four are for the picture: see track().
const parts = () => ({
  open: false, a: 0, va: 0, up: 0, vup: 0, z: 0, vz: 0, sq: 0, vsq: 0, sway: REST, vsway: 0, awake: false, pop: 0,
  shape: NaN, look: NaN, box: nowhere(), cloth: nowhere(),
});

function settle(m, open) {
  m.open = open;
  m.a = m.up = open ? 1 : 0;
  m.sway = REST;
  m.va = m.vup = m.z = m.vz = m.sq = m.vsq = m.vsway = 0;
  m.awake = false;
}

// Advances one machine. Returns the speed it landed with, or 0.
function spring(m, dt) {
  let thud = 0;
  if (m.z > 0 || m.vz > 0) {
    m.vz -= G * dt;
    m.z += m.vz * dt;
    if (m.z <= 0) {
      thud = -m.vz;
      m.z = 0;
      m.vz = thud > 2.2 ? thud * 0.26 : 0;
      m.vsq += thud * 1.5;
    }
  }
  m.vsq += (-520 * m.sq - 17 * m.vsq) * dt;
  m.sq += m.vsq * dt;
  const lid = m.open ? 1 : 0, flag = m.open && m.a > 0.45 ? 1 : 0;
  m.va += ((lid - m.a) * (m.open ? 300 : 230) - (m.open ? 13 : 9) * m.va) * dt;
  m.a += m.va * dt;
  if (m.a < 0) { m.a = 0; m.va = m.va < -1.5 ? -m.va * 0.32 : 0; } // the lid claps
  m.vup += ((flag - m.up) * 260 - (flag ? 13 : 30) * m.vup) * dt;
  m.up = Math.max(0, m.up + m.vup * dt);
  m.vsway += ((REST - m.sway) * 78 - 4.2 * m.vsway) * dt;
  m.sway += m.vsway * dt;
  if (m.z === 0 && m.vz === 0 && Math.abs(lid - m.a) < 0.006 && Math.abs(m.va) < 0.06 && Math.abs(flag - m.up) < 0.006 && Math.abs(m.vup) < 0.06
    && Math.abs(m.sq) < 0.006 && Math.abs(m.vsq) < 0.12 && Math.abs(m.sway - REST) < 0.006 && Math.abs(m.vsway) < 0.05) settle(m, m.open);
  return thud;
}

function throwOpen(m, jump = 5.2) {
  m.open = m.awake = true;
  m.vz = Math.max(m.vz, jump);
  m.va = 9;
  m.sq = 0.3;
  m.vsway = 2.4;
}

/* ================================================================== 3. the picture */

// Both drawings are large, and hardly anything in them moves at a time. So everything keeps the box it was last painted
// in. When it looks different, its old box and its new one are painted again, with all that reaches into them. The rest
// of the canvas is not touched, and when nothing has changed nothing is painted.

const nowhere = () => new Float64Array([1e9, 1e9, -1e9, -1e9]); // left, top, right, bottom
const hits = (box, l, t, r, b) => box[0] < r && box[2] > l && box[1] < b && box[3] > t;
const SPOTS = 24;

class Picture {
  // paint(g, l, t, r, b) paints what reaches into this box. It is blank by then, and nothing around it can be hit.
  constructor(canvas, paint) {
    this.paint = paint;
    this.sheets = [];
    this.spots = new Float64Array(SPOTS * 4); // the boxes to paint
    this.n = 0;
    this.all = true;
    // A sheet far off the screen is painted when it comes near.
    this.eye = new IntersectionObserver((es) => {
      for (const e of es) {
        const s = this.sheets.find((k) => k.canvas === e.target);
        if (!s) continue;
        s.near = e.isIntersecting;
        if (s.near && s.late) { s.late = false; this.patch(s, 0, -this.up, this.w, this.h - this.up); }
      }
    }, { rootMargin: '60% 0px' });
    this.add(canvas);
  }
  add(canvas) {
    const s = { canvas, g: canvas.getContext('2d'), top: 0, near: false, late: false };
    this.sheets.push(s);
    this.eye.observe(canvas);
    return s;
  }

  // Its size in CSS pixels, and how much of it is above the zero line of the drawing. On a phone the path is more than
  // four screens long. Browsers like to copy a whole canvas when a corner of it has changed, so that one is cut into sheets.
  size(w, h, up, dpr) {
    const n = h > 2000 ? Math.ceil(h / 900) : 1, each = Math.ceil(h / n);
    while (this.sheets.length > n) { const { canvas } = this.sheets.pop(); this.eye.unobserve(canvas); canvas.remove(); }
    for (let i = 0; i < n; i++) {
      const last = this.sheets[i - 1]?.canvas, s = this.sheets[i] || this.add(last.cloneNode()), c = s.canvas, tall = Math.min(each, h - i * each);
      if (!c.isConnected) last.after(c);
      c.style.top = i * each - up + 'px';
      c.style.height = tall + 'px';
      c.width = Math.round(w * dpr);
      c.height = Math.round(tall * dpr);
      s.top = i * each * dpr;
    }
    Object.assign(this, { w, h, up, dpr, all: true });
  }

  // Something was painted in this box and belongs into another one now.
  move(box, l, t, r, b) {
    this.spoil(box[0], box[1], box[2], box[3]);
    box[0] = l; box[1] = t; box[2] = r; box[3] = b;
    this.spoil(l, t, r, b);
  }
  // Boxes that are hardly larger together than apart become one.
  spoil(l, t, r, b) {
    const S = this.spots;
    if (l >= r || t >= b) return;
    for (let i = 0; i < this.n * 4; i += 4) {
      const L = Math.min(l, S[i]), T = Math.min(t, S[i + 1]), R = Math.max(r, S[i + 2]), B = Math.max(b, S[i + 3]);
      const apart = (r - l) * (b - t) + (S[i + 2] - S[i]) * (S[i + 3] - S[i + 1]);
      if ((R - L) * (B - T) > apart * 1.1 && this.n < SPOTS) continue;
      l = L; t = T; r = R; b = B;
      this.n--;
      S.copyWithin(i, this.n * 4, this.n * 4 + 4);
      i = -4; // the larger box may reach others
    }
    const j = this.n++ * 4;
    S[j] = l; S[j + 1] = t; S[j + 2] = r; S[j + 3] = b;
  }

  show() {
    const { spots: S, w, h, up } = this;
    let area = 0;
    for (let i = 0; i < this.n * 4; i += 4) area += (S[i + 2] - S[i]) * (S[i + 3] - S[i + 1]);
    for (const s of this.sheets) {
      if (this.all || area > w * h * 0.6) this.patch(s, 0, -up, w, h - up);
      else for (let i = 0; i < this.n * 4; i += 4) this.patch(s, S[i], S[i + 1], S[i + 2], S[i + 3]);
    }
    this.n = 0;
    this.all = false;
  }
  // One box on one sheet, in whole pixels, so that its edges never show.
  patch(s, l, t, r, b) {
    const { dpr, up } = this, { g, canvas, top } = s;
    l = Math.max(0, Math.floor(l * dpr)); r = Math.min(canvas.width, Math.ceil(r * dpr));
    t = Math.max(0, Math.floor((t + up) * dpr - top)); b = Math.min(canvas.height, Math.ceil((b + up) * dpr - top));
    if (l >= r || t >= b) return;
    if (!s.near) { s.late = true; return; }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath();
    g.rect(l, t, r - l, b - t);
    g.clip();
    g.clearRect(l, t, r - l, b - t);
    g.setTransform(dpr, 0, 0, dpr, 0, up * dpr - top);
    this.paint(g, l / dpr, (t + top) / dpr - up, r / dpr, (b + top) / dpr - up);
    g.restore();
  }
}

// Tells the picture when a machine looks different: all of it, or only its flag, which swings for longer than the rest.
// It stands at (x, y) and is drawn with u pixels to the unit, its shadow is at (gx, gy) with gu pixels to the unit.
function track(picture, m, u, x, y, gx, gy, gu) {
  const card = m.kind === 'record', pop = Math.max(0, m.pop);
  // any change of any of these changes the sum
  const shape = u * 0.83 + x + y * 1.37 + gx * 2.31 + gy * 3.17 + m.sq * 5.3 + m.a * 7.7 + pop * 9.1 + (m.open ? 0.61 : 0) + (card ? m.up * 11.9 : 0);
  const look = card ? shape : shape + m.up * 11.9 + m.sway * 13.3 + m.vsway * 1.9;
  if (look === m.look) return;
  m.look = look;
  const kx = 1 + m.sq * 0.4, ky = 1 - m.sq * 0.55;
  if (card || m.up < 0.03) picture.move(m.cloth, 1e9, 1e9, -1e9, -1e9);
  else { // the same numbers as in drawFlag()
    const [px, py, pz] = m.pole, s = m.sway, len = 1.02 * u * m.up, w = 0.66 * u, h = 0.45 * u, a = Math.abs(m.vsway) * 0.048 * h;
    const x0 = (px - py) * u * (m.flip ? -1 : 1), y0 = ((px + py) / 2 - pz * RISE) * u, x1 = x0 + s * len, y1 = y0 - len * (1 - s * s * 0.4);
    const edge = Math.max(1.05, u * 0.03) + u * 0.03 + 1, low = y1 - s * h * 0.5;
    picture.move(m.cloth,
      x + (Math.min(x0, x1, x1 - s * h) - edge) * kx, y + (Math.min(y1 - h * 0.2, low) - a - edge) * ky,
      x + (Math.max(x0, x1 + w, x1 - s * h) + edge) * kx, y + (Math.max(y0, y1 + h * 1.2 + a, low + h + a) + edge) * ky);
  }
  if (shape === m.shape) return;
  m.shape = shape;
  // no machine reaches further than this, whatever its lid does
  const side = (m.a === 0 || m.a === 1 ? 1.55 : 2.2) * u * kx + 1;
  const top = Math.max(m.lid.z * RISE + (m.a > 0 ? 2.15 : 1.45), pop ? (m.tall + 0.55) * RISE + 1.3 : 0) * u * ky + 1;
  picture.move(m.box, Math.min(x - side, gx - 0.9 * gu - 1), Math.min(y - top, gy - 0.36 * gu - 1),
    Math.max(x + side, gx + 1.62 * gu + 1), Math.max(y + 0.7 * u * ky, gy + 0.56 * gu) + 1);
}

/* ================================================================== 4. part one: the field */

const TOTAL = 200;
const from = (px) => matchMedia(`(min-width: ${px}px)`).matches; // the same steps as in the style sheet, whatever a scroll bar takes
// How the crowd stands: machines in a row, rows, and the air between them. There are a few more places than machines, so that the
// field is always as high as css/labs.css says, whatever the words beside it and the counter in its corner take away.
const RANKS = [[2900, 16, 16, 1], [2400, 15, 17, 1], [1700, 14, 19, 0.93], [1200, 13, 21, 0.86], [900, 12, 22, 0.86], [560, 12, 17, 0.86], [0, 6, 34, 0.86]];
// The fonts change the size of everything. If they are not here yet, fn runs when they are.
const fontsLater = (fn) => { if (document.fonts?.status !== 'loaded') document.fonts?.ready.then(fn); };

function mountField(section) {
  const field = section.querySelector('.field'), canvas = field.querySelector('canvas'), picture = new Picture(canvas, paint);
  const tally = field.querySelector('.tally'), now = tally.querySelector('.now'), why = tally.querySelector('.why'), button = tally.querySelector('.all');
  const say = field.querySelector('[aria-live]');
  const pen = new Pen(null, 30);
  const machines = castMachines(), byRow = machines.slice();
  const rand = rng(7);
  let W = 0, H = 0, dpr = 1, u = 30, lift = 0, atlas = null, stacked = false;
  let printed = null; // the first time the machines are printed in short pieces. This says when they are all there
  tally.hidden = false;
  field.classList.add('live');
  let count = 0, dirty = false, touched = -9, clock = 0, nextIdle = 1.2, nextGust = 5, parade = 0, beat = 0;

  /* ---------- seating ---------- */

  // css/labs.css keeps this height free until the script runs. If it changes here, it has to change there.
  function layout() {
    if (field.clientWidth < 60) return; // hidden, or a window that is just being made: what is there stays as it is
    W = field.clientWidth;
    stacked = !from(900);
    const [, n, least, air] = RANKS.find(([px]) => !px || from(px)), margin = from(560) ? W * 0.014 : 6;
    u = (W - 2 * margin) / (4 * air * (n - 1) + 2 * air + 2.3);

    // What the crowd has to walk around, in field coordinates: the words next to the headline and the counter in the corner.
    // In a narrow window the words are above it and the counter is below.
    const base = field.getBoundingClientRect(), corner = stacked ? null : box(tally, base);
    const words = stacked ? [] : [...section.querySelectorAll('.top .lead, .top .rest')].map((el) => box(el, base));

    // The free places on a staggered grid, back row first.
    const step = 4 * air * u, x0 = margin + u * 1.1, y0 = u * (stacked ? 4 : -0.95);
    let cells, bottom;
    for (let rows = least; ; rows++) {
      cells = [];
      bottom = y0 + ((rows - 1) * step) / 4 + u * 0.7;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < n; c++) {
          const x = x0 + c * step + (r % 2 ? step / 2 : 0), y = y0 + (r * step) / 4;
          const l = x - u, right = x + u * 1.4, top = y - u * 3.5, foot = y + u * 0.9;
          if (corner && right > corner.l - u * 0.3 && foot > bottom - (corner.b - corner.t)) continue;
          if (words.some((w) => right > w.l && l < w.r && foot > w.t && top < w.b)) continue;
          // How gladly this place is given up: next to the counter, or where that stands below the crowd, in the four corners.
          const spare = corner ? -Math.hypot(Math.max(0, corner.l - x), Math.max(0, bottom - (corner.b - corner.t) - y)) : Math.abs(x / W - 0.5) + Math.abs(r / (rows - 1) - 0.5);
          cells.push({ x, y, back: 1 - r / rows, spare });
        }
      }
      if (cells.length >= TOTAL || rows > 60) break;
    }
    cells = cells.sort((a, b) => a.spare - b.spare).slice(0, TOTAL);
    pen.set(u, false);
    lift = Math.ceil(u * 4.9 - y0); // the canvas starts this far above the field: the first row needs room for lids, flags and hops
    seat(machines, cells, step);
    H = bottom + u * 0.35;
    field.style.height = H + (stacked ? tally.offsetHeight + 16 : 0) + 'px';
    if (parade) formUp(true);
    else for (const m of machines) { m.x = m.hx; m.y = m.hy; m.trip = 0; }

    dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(9e6 / (W * (H + lift))));
    picture.size(W, Math.ceil(H + lift), lift, dpr);
    const sheet = printAtlas(u, dpr);
    if (atlas) return hang(atOnce(sheet)); // nobody should see the crowd leave because the window has a new size
    const mine = printed = inPieces(sheet).then((a) => { if (mine === printed) hang(a); });
  }
  function hang(sheet) {
    atlas = sheet;
    for (const m of machines) m.at = atlas.at[m.kind + m.v + m.flip];
    draw();
  }

  /* ---------- opening and closing ---------- */

  function open(m, jump) {
    if (m.open) return;
    m.wait = 0;
    if (reduced()) settle(m, true);
    else {
      throwOpen(m, jump);
      m.pop = 0.24;
      m.vsway = 1.5 + rand() * 2;
      for (const b of m.near) if (b.z === 0 && !b.trip) { b.vz = 1.5; b.awake = true; }
    }
    count++;
    dirty = true;
    tell();
    if (count === TOTAL) finale();
  }

  function shut(m) {
    if (!m.open) return;
    if (reduced()) settle(m, false);
    else { m.open = false; m.awake = true; m.va = -2; }
    count--;
    dirty = true;
    tell();
  }

  const later = (m, seconds, open, ...sound) => { m.wait = Math.max(0.001, seconds); m.want = open; m.sound = sound; };

  // Heard are the ones that somebody has opened, never those that open by themselves. n: how high, see lid() in js/touches.js.
  // gap: at least so many milliseconds after the last one, because 200 of them would be a noise, and 46 are a run.
  let popped = 0;
  function pop(m, n, loud, gap = 0) {
    const t = performance.now();
    if (t - popped < gap) return;
    popped = t;
    hear('lid', { n, loud, at: Math.random() * 0.016, where: 1.6 * m.x / W - 0.8 });
  }

  // A click opens one and the shock runs outward, ring by ring, until it has found enough closed ones.
  function shock(from, budget = 23) {
    const seen = new Set([from]);
    let ring = [from], depth = 0;
    pop(from, 0, from.open ? 0.8 : 1.3);
    from.open ? hop(from, 4.4) : (open(from, 6), budget--);
    while (ring.length && depth < 6 && budget > 0) {
      depth++;
      const next = [];
      for (const m of ring) for (const b of m.near) if (!seen.has(b)) { seen.add(b); next.push(b); }
      for (const b of next) {
        if (b.open) { b.nudge = depth * 0.075; continue; }
        if (budget <= 0) break;
        if (rand() < 1.05 - depth * 0.16) { later(b, depth * 0.08 + rand() * 0.04, true, depth * 1.6 + (budget % 3), 0.8 - depth * 0.07); budget--; }
      }
      ring = next;
    }
  }

  function hop(m, v = 3.2) {
    if (reduced() || m.z > 0) return;
    m.vz = v;
    m.sq = 0.16;
    m.awake = true;
  }

  function setAll(open) {
    const from = { x: W, y: H };
    touched = clock;
    for (const m of machines) {
      if (m.open === open && !m.wait) continue;
      if (reduced()) { open ? openQuiet(m) : shut(m); continue; }
      const far = Math.hypot(m.x - from.x, m.y - from.y) / (W * 0.9), k = clamp(far / 1.1);
      later(m, far * 1.6 + rand() * 0.1, open, Math.floor(k * 11), 0.55 + 0.3 * k, 35);
    }
    if (reduced()) { tell(); if (open) finale(); }
  }
  const openQuiet = (m) => { settle(m, true); count = machines.reduce((n, k) => n + k.open, 0); dirty = true; };

  /* ---------- 200: they line up and spell what they were for ---------- */

  let done = 0; // when the last one opened. The letters are played once, and not to somebody who comes back to them later
  function finale() {
    if (parade) return;
    parade = 1;
    done = performance.now();
    touched = clock;
    say.textContent = `All ${TOTAL} machines are open. They line up and spell OSCP.`;
    tell();
    if (reduced()) { formUp(true); hear('lined'); }
    else { beat = 0.75; }
  }

  function formUp(atOnce) {
    field.classList.add('spelt'); // the number makes room for the words
    const oneLine = from(560), gutter = oneLine ? W - tally.offsetLeft - tally.offsetWidth : 8;
    const spots = spellOut(W, H, u, { oneLine, gutter, foot: stacked ? null : box(why, field.getBoundingClientRect()) });
    parade = 2;
    // A group photo in every letter: the tallest stand at its back, the lowest in front, so that nobody hides behind anybody.
    // Of those equally tall the nearest goes, and rather one whose lid opens away from the other file.
    const line = machines.slice().sort((a, b) => reach(b) - reach(a));
    for (const [i, s] of spots.entries()) {
      let best = 0, d = 1e9;
      for (let j = 0; j < line.length && reach(line[j]) === reach(line[0]); j++) {
        const e = (line[j].x - s.x) ** 2 + (line[j].y - s.y) ** 2 + (Math.abs(s.side) > 0.3 && line[j].flip !== s.side < 0 ? 64 * u * u : 0);
        if (e < d) { d = e; best = j; }
      }
      const [m] = line.splice(best, 1);
      m.turn = s.turn;
      walk(m, s.x, s.y, atOnce ? 0 : 0.05 + (i % 37) * 0.012);
    }
    beat = 3.2;
    dirty = true;
  }

  const reach = (m) => m.lid.z + m.lid.len; // how high it stands with its lid up

  // Sends a machine somewhere in a few hops.
  function walk(m, x, y, delay) {
    if (!delay) { m.x = x; m.y = y; m.trip = 0; return; }
    m.fx = m.x; m.fy = m.y; m.gx = x; m.gy = y;
    m.hops = clamp(Math.round(Math.hypot(x - m.x, y - m.y) / (u * 2.6)), 1, 6);
    m.trip = 0.0001;
    m.hold = delay;
    m.awake = true;
  }

  function goHome() {
    parade = 0;
    field.classList.remove('spelt');
    say.textContent = 'All closed again.';
    if (reduced()) for (const m of machines) { m.x = m.hx; m.y = m.hy; }
    else for (const m of machines) walk(m, m.hx, m.hy, 0.05 + rand() * 0.35);
    setAll(false);
  }

  /* ---------- words ---------- */

  let told = null;
  function tell() {
    now.textContent = count;
    const all = count === TOTAL;
    if (all === told) return;
    told = all;
    button.textContent = all ? 'Close them all' : 'Open them all';
  }

  /* ---------- every frame ---------- */

  function step(dt) {
    clock += dt;
    const calm = clock - touched > 3.5;

    // By itself, one opens every few seconds. The last few closed ones only shiver.
    if ((nextIdle -= dt) < 0 && !parade) {
      nextIdle = 2 + rand() * 2;
      if (calm) {
        const shutOnes = machines.filter((m) => !m.open && !m.wait);
        if (shutOnes.length > 18) {
          const m = shutOnes[(rand() * shutOnes.length) | 0];
          open(m);
          m.guest = clock;
          const guests = machines.filter((k) => k.guest && k.open);
          if (guests.length > 21) shut(guests.sort((a, b) => a.guest - b.guest)[0]);
        } else for (const m of shutOnes) hop(m, 1.3 + rand());
      }
    }
    // A gust runs through the flags now and then.
    if ((nextGust -= dt) < 0) {
      nextGust = 6 + rand() * 4;
      for (const m of machines) if (m.open) m.gust = 0.01 + (m.x / W) * 1.1;
    }
    // The parade: one jump together, form up, then a wave along the letters.
    if (parade && (beat -= dt) < 0) {
      if (parade === 1) { for (const m of machines) hop(m, 6.4); parade = 1.5; beat = 0.62; }
      else if (parade === 1.5) formUp(false);
      else {
        beat = 2.6;
        for (const m of machines) m.nudge = 0.001 + m.turn * 0.36;
        if (performance.now() - done < 9000) hear('lined'); // in time with their hops
        done = 0;
      }
    }

    let moving = false;
    for (const m of machines) {
      if (m.wait > 0 && (m.wait -= dt) <= 0) { m.wait = 0; if (m.want) { open(m); pop(m, ...m.sound); } else shut(m); }
      if (m.nudge > 0 && (m.nudge -= dt) <= 0) { m.nudge = 0; hop(m, 3); }
      if (m.gust > 0 && (m.gust -= dt) <= 0) { m.gust = 0; m.vsway += 1.5 + rand(); m.awake = true; }
      if (m.pop > 0) m.pop -= dt;
      if (!m.awake) continue;
      moving = true;
      if (m.hold > 0) m.hold -= dt;
      else if (m.trip) {
        m.trip = Math.min(1, m.trip + dt / (m.hops * 0.3));
        const k = m.trip * m.hops, i = Math.min(m.hops - 1, Math.floor(k)), f = k - i, s = (i + f * f * (3 - 2 * f)) / m.hops;
        m.x = lerp(m.fx, m.gx, s);
        m.y = lerp(m.fy, m.gy, s);
        m.z = Math.sin(f * Math.PI) * 1.05;
        m.vz = 0;
        if (m.trip === 1) { m.trip = 0; m.z = 0; m.vsq += 7; }
      }
      const h = dt > 0.02 ? 2 : 1, keep = m.z;
      for (let i = 0; i < h; i++) spring(m, dt / h);
      if (m.trip) { m.z = keep; m.awake = true; }
    }
    if (moving || dirty) draw();
  }

  function draw() {
    if (!atlas) return;
    dirty = false;
    sortRows(byRow);
    for (const m of machines) track(picture, m, u, m.x, m.y - m.z * u * RISE, m.x + m.z * u * 0.75, m.y + m.z * u * 0.2, u);
    picture.show();
  }

  function paint(g, l, t, r, b) {
    // All shadows in one go, under everything. They slide away from what is in the air.
    g.beginPath();
    for (const m of byRow) if (hits(m.box, l, t, r, b)) shadow(g, m.x + m.z * u * 0.75, m.y + m.z * u * 0.2, u);
    g.fillStyle = INK.shade;
    g.fill();
    pen.on(g);
    const w = atlas.w / dpr, h = atlas.h / dpr;
    for (const m of byRow) {
      if (!hits(m.box, l, t, r, b) && !hits(m.cloth, l, t, r, b)) continue;
      const kx = 1 + m.sq * 0.4, ky = 1 - m.sq * 0.55;
      g.setTransform(dpr * kx, 0, 0, dpr * ky, m.x * dpr, (m.y - m.z * u * RISE + lift) * dpr);
      const lidMoving = m.awake && Math.abs(m.a - (m.open ? 1 : 0)) > 0.004;
      const calm = !lidMoving && Math.abs(m.up - 1) < 0.02 && Math.abs(m.sway - REST) < 0.02 && Math.abs(m.vsway) < 0.2; // a flag that hangs still is printed too
      const sheet = atlas.sheets[lidMoving ? 'body' : calm ? 'flag' : m.open ? 'open' : 'shut'];
      g.drawImage(sheet, m.at.x, m.at.y, atlas.w, atlas.h, -atlas.ox, -atlas.oy, w, h);
      if (!calm && (m.up > 0 || lidMoving)) {
        pen.set(u, m.flip);
        if (lidMoving) drawLid(pen, m.lid, Math.max(0, m.a) * m.lid.open);
        drawFlag(pen, m.pole[0], m.pole[1], m.pole[2], m.up, m.sway, m.vsway * 0.16);
      }
      if (m.pop > 0) popLines(g, m, u);
    }
  }

  /* ---------- hands ---------- */

  let lx = null, ly = 0;
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top - lift]; };

  // The machine under a point. Bodies stand up from their feet, so aim at the middle of each one.
  function pick(x, y) {
    let best = null, d = 1;
    for (const m of machines) {
      const e = Math.hypot((x - m.x) / u, (y - m.y + (0.25 + m.tall * 0.55) * u) / (u * (0.75 + m.tall * 0.55)));
      if (e < d) { d = e; best = m; }
    }
    return best;
  }

  let down = [0, 0]; // where the finger was put
  function sweep(e) {
    const [x, y] = at(e);
    // To scroll is silent: when the page moves under a mouse that lies still, and when a finger goes up or down.
    const byHand = e.pointerType === 'mouse' ? e.movementX || e.movementY : Math.abs(x - down[0]) > Math.abs(y - down[1]);
    if (lx === null) { lx = x; ly = y; }
    const dx = x - lx, dy = y - ly, n = Math.min(24, Math.ceil(Math.hypot(dx, dy) / (u * 0.6))) || 1;
    for (let i = 1; i <= n; i++) {
      const m = pick(lx + (dx * i) / n, ly + (dy * i) / n);
      if (!m) continue;
      touched = clock;
      if (!m.open) { if (!m.wait || m.want) { open(m, 4.6); if (byHand) pop(m, 9 * m.x / W, 0.6, 35); } }
      else if (Math.abs(dx) > 1 && !reduced()) { m.vsway = clamp(m.vsway + dx * 0.03, -5, 5); m.awake = true; }
    }
    canvas.style.cursor = pick(x, y) ? 'pointer' : '';
    lx = x; ly = y;
  }

  canvas.addEventListener('pointermove', sweep);
  canvas.addEventListener('pointerdown', (e) => { lx = null; down = at(e); if (e.pointerType !== 'mouse') touched = clock; });
  for (const type of ['pointerleave', 'pointercancel', 'pointerup']) canvas.addEventListener(type, (e) => { if (type !== 'pointerup' || e.pointerType !== 'mouse') lx = null; });
  canvas.addEventListener('click', (e) => { const m = pick(...at(e)); if (m) { touched = clock; shock(m); dispatchEvent(new CustomEvent('note', { detail: { kind: 'labs.open' } })); } });
  button.addEventListener('click', () => {
    if (count === TOTAL) return goHome();
    if (stacked) field.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); // the button is below the crowd: show all of it
    setAll(true);
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'labs.all' } }));
  });

  /* ---------- start ---------- */

  for (const m of machines) if (rand() < 0.055) { settle(m, true); m.guest = 0.1; count++; }
  tell();
  layout();
  fontsLater(layout);
  onSize(field, () => { if (field.clientWidth !== W) layout(); });
  ticker(canvas, step); // not the whole field: on a phone the counter below it has nothing that moves
  return { shock, setAll, count: () => count, get printed() { return printed; } };
}

const box = (el, base) => { const r = el.getBoundingClientRect(); return { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top }; };

// 200 characters, the same ones on every visit.
function castMachines() {
  const rand = rng(200), out = [];
  for (const [kind, K] of Object.entries(KINDS)) {
    for (let i = 0; i < K.count; i++) {
      const v = i % K.variants, flip = rand() < 0.5;
      out.push({
        ...parts(), kind, v, flip, tall: K.tall, lid: K.lid(v), pole: K.flag(v), at: null, near: [],
        x: 0, y: 0, hx: 0, hy: 0, wait: 0, want: true, sound: null, nudge: 0, gust: 0, pop: 0, guest: 0, trip: 0, hold: 0, hops: 1, turn: 0, fx: 0, fy: 0, gx: 0, gy: 0,
      });
    }
  }
  return out;
}

// Seats them like a group photo: tall ones tend to the back, small ones to the front, twins kept apart.
function seat(machines, cells, step) {
  const rand = rng(41);
  const spots = cells.map((c) => ({ ...c, k: c.back + (rand() - 0.5) * 1.3 })).sort((a, b) => b.k - a.k);
  const line = machines.map((m) => ({ m, k: m.tall + rand() * 0.5 })).sort((a, b) => b.k - a.k);
  line.forEach(({ m }, i) => { m.hx = spots[i].x; m.hy = spots[i].y; });
  const reach = (step * 0.8) ** 2, close = (b, x, y) => (b.hx - x) ** 2 + ((b.hy - y) * 2) ** 2 < reach;
  const twins = (m, x, y) => machines.reduce((n, b) => n + (b.kind === m.kind && b !== m && close(b, x, y)), 0);
  for (const m of machines) {
    if (!twins(m, m.hx, m.hy)) continue;
    for (let i = 0; i < 24; i++) {
      const b = machines[(rand() * machines.length) | 0];
      if (Math.abs(b.tall - m.tall) > 0.6 || twins(m, b.hx, b.hy) + twins(b, m.hx, m.hy) >= twins(m, m.hx, m.hy) + twins(b, b.hx, b.hy)) continue;
      [m.hx, b.hx] = [b.hx, m.hx];
      [m.hy, b.hy] = [b.hy, m.hy];
      break;
    }
  }
  for (const m of machines) m.near = machines.filter((b) => b !== m && close(b, m.hx, m.hy));
}

// Whoever stands in front is painted last. Insertion sort: from one frame to the next almost nobody changes rows.
function sortRows(list) {
  for (let i = 1; i < list.length; i++) {
    const m = list[i];
    let j = i - 1;
    while (j >= 0 && list[j].y > m.y) { list[j + 1] = list[j]; j--; }
    list[j + 1] = m;
  }
}

function shadow(g, x, y, u) {
  g.moveTo(x - 0.9 * u, y + 0.04 * u);
  g.lineTo(x + 0.1 * u, y + 0.56 * u);
  g.lineTo(x + 1.62 * u, y + 0.1 * u);
  g.lineTo(x + 0.7 * u, y - 0.36 * u);
  g.closePath();
}

// Three short strokes of ink around a lid that has just burst open.
function popLines(g, m, u) {
  const k = 1 - m.pop / 0.24, x = 0, y = -(m.tall + 0.55) * RISE * u, r0 = (0.75 + k * 0.5) * u, r1 = r0 + (1 - k) * 0.5 * u;
  g.beginPath();
  for (let i = -2; i <= 2; i++) {
    const a = -Math.PI / 2 + i * 0.52, c = Math.cos(a), s = Math.sin(a);
    g.moveTo(x + c * r0, y + s * r0);
    g.lineTo(x + c * r1, y + s * r1);
  }
  g.strokeStyle = INK.right;
  g.lineWidth = 0.075 * u;
  g.lineCap = 'round';
  g.stroke();
}

// Every variation printed once per size, on four sheets: shut, open without its lid, open with it, and that with its flag. On all of
// them it has the same place. A generator, because it takes a while.
function* printAtlas(u, dpr) {
  const w = Math.ceil(3.1 * u * dpr), h = Math.ceil(4.1 * u * dpr), ox = 1.5 * u, oy = 3.4 * u;
  const all = [], at = {}, sheets = {};
  for (const kind in KINDS) for (let v = 0; v < KINDS[kind].variants; v++) for (const flip of [false, true]) all.push([kind, v, flip]);
  const cols = all.length / 2;
  let last;
  for (const state of ['shut', 'body', 'open', 'flag']) {
    const canvas = sheets[state] = document.createElement('canvas');
    canvas.width = cols * w;
    canvas.height = 2 * h;
    const g = canvas.getContext('2d'), p = new Pen(g, u), more = state === 'open' || state === 'flag';
    if (more) g.drawImage(last, 0, 0); // the same machines again, now with a lid, and then with a flag
    for (const [i, [kind, v, flip]] of all.entries()) {
      const K = KINDS[kind], L = K.lid(v), x = (i % cols) * w, y = Math.floor(i / cols) * h;
      g.setTransform(dpr, 0, 0, dpr, x + ox * dpr, y + oy * dpr);
      p.set(u, flip);
      if (!more) K.body(p, state === 'body', v);
      if (state === 'shut' || state === 'open') drawLid(p, L, state === 'open' ? L.open : 0);
      if (state === 'flag') drawFlag(p, ...K.flag(v), 1, REST, 0);
      at[kind + v + flip] = { x, y };
      yield;
    }
    last = canvas;
  }
  return { sheets, at, w, h, ox, oy };
}
function atOnce(work) { for (;;) { const { done, value } = work.next(); if (done) return value; } }

// Where 200 machines stand to write OSCP: in two files along the strokes of each letter, from its back to its front. gutter is the
// margin of the page, and foot the box of the words that share the last letter's place, to the right of its stem.
function spellOut(W, H, u, { oneLine, gutter, foot }) {
  const arc = (cx, cy, rx, ry, a0, a1) => Array.from({ length: 49 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / 48) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const O = [arc(0.5, 0.5, 0.5, 0.5, -90, 270)];
  const S = [[...arc(0.5, 0.26, 0.47, 0.26, -28, -262), ...arc(0.5, 0.76, 0.5, 0.24, -82, 152)]];
  const C = [arc(0.52, 0.5, 0.52, 0.5, -46, -314)];
  // The files stand this far to the left and right of a stroke, and above and below it.
  const X = u * 0.65, Y = u * 0.5;
  const Pe = (b, w) => { const x = (2 * X + 0.9 * u) / w; return [[[0, 1], [0, 0]], [[x, 0], ...arc(0.5, b / 2, 0.5, b / 2, -90, 90), [x, b]]]; };
  // A machine takes 1.1 u to its left, 1.4 to its right with the shadow, 3.4 above it with the lid up and the flag, and 0.9 below.
  const left = gutter + u * 1.1 + X, right = W - gutter - u * 1.4 - X, top = u * 4.1 + Y, letters = [];
  if (oneLine) {
    const h = H - u * 1.1 - Y - top, stem = foot ? foot.l - u * 2.3 - X : left + ((right - left) * 3) / 3.8, pitch = (stem - left) / 3;
    const w = Math.min(pitch * 0.76, pitch - u * 2.7 - 2 * X), wide = Math.min(w * 1.18, right - stem), bowl = foot ? clamp((foot.t - u * 1.5 - Y - top) / h, 0.4, 0.56) : 0.56;
    [O, S, C, Pe(bowl, wide)].forEach((strokes, i) => letters.push({ strokes, x: left + i * pitch, y: top, w: i === 3 ? wide : w, h }));
  } else {
    const h = (H - top - Y - u * 6.5) / 2, w = (right - left - u * 2.4 - 2 * X) / 2;
    [O, S, C, Pe(0.56, w)].forEach((strokes, i) => letters.push({ strokes, x: left + (i % 2) * (w + u * 2.4 + 2 * X), y: top + (i > 1 ? h + u * 4.4 + 2 * Y : 0), w, h }));
  }
  const files = [];
  for (const [i, L] of letters.entries()) for (const path of L.strokes) for (const z of [-1, 1]) {
    const mid = path.map(([x, y]) => [L.x + x * L.w, L.y + y * L.h]), pts = [];
    mid.forEach(([x, y], j) => {
      const [ax, ay] = mid[Math.max(0, j - 1)], [bx, by] = mid[Math.min(mid.length - 1, j + 1)], d = Math.hypot(bx - ax, by - ay) || 1;
      const p = { x: x - ((by - ay) / d) * X * z, y: y + ((bx - ax) / d) * Y * z, side: ((ay - by) / d) * z, at: 0 }, q = pts[j - 1];
      // Side by side they need more room than behind each other, and the tall ones at the top more than the low ones at the foot.
      if (q) p.at = q.at + Math.hypot((p.x - q.x) * 0.7, p.y - q.y) * (0.9 + (0.1 * (p.y + q.y - 2 * L.y)) / L.h);
      pts.push(p);
    });
    files.push({ L, i, z, pts, long: pts.at(-1).at });
  }
  const all = files.reduce((n, f) => n + f.long, 0), spots = [];
  files.forEach(({ L, i, z, pts, long }, f) => {
    const n = f === files.length - 1 ? TOTAL - spots.length : Math.round((TOTAL * long) / all), gap = long / (i ? n - 0.5 : n);
    for (let k = 0, j = 1; k < n; k++) {
      const at = (z > 0 ? k + 0.5 : k) * gap; // the second file stands in the gaps of the first
      while (j < pts.length - 1 && pts[j].at < at) j++;
      const a = pts[j - 1], b = pts[j], s = clamp((at - a.at) / (b.at - a.at || 1)), y = lerp(a.y, b.y, s);
      spots.push({ x: lerp(a.x, b.x, s), y, side: b.side, back: 1 - (y - L.y) / L.h, turn: i + k / n });
    }
  });
  return spots.sort((a, b) => b.back - a.back);
}

/* ================================================================== 5. part two: the path */

// Five places, four hops. Everything here is made up.
const PLACES = {
  user: KINDS.laptop,

  // An account that no person uses: a box that runs by itself, with a key to wind it up.
  service: {
    body(p, lit) {
      const w = 0.44, h = 0.84;
      p.box(-w, w, -w, w, 0, h - T);
      p.front(w, (f) => {
        f.gear(0, 0.43, 0.25, lit ? INK.light : INK.key);
        f.dot(0, 0.43, 0.1, p.toneY);
        f.rect(-0.3, 0.07, 0.6, 0.03);
      });
      if (lit) p.well(-w, w, -w, w, h - T);
      p.front(0.02, (f) => {
        for (const [grow, fill] of [[0.035, INK.key], [0, INK.right]]) {
          f.rect(w - 0.02, 0.41 - 0.045 - grow, 0.2, 0.09 + 2 * grow, fill, 0.02);
          for (const z of [-0.13, 0.13]) f.dot(w + 0.27, 0.41 + z, 0.145 + grow, fill);
        }
        for (const z of [-0.13, 0.13]) f.dot(w + 0.27, 0.41 + z, 0.06);
      });
    },
    lid: () => ({ x: 0.44, y: -0.44, z: 0.84 - T, len: 0.88, open: 1.95 }),
    flag: () => [0, 0.05, 0.84 - T],
  },

  // The directory is a card index, and this is the drawer with the server's card in it.
  record: {
    body(p, lit) {
      const w = 0.42, d = 0.56, h = 0.56;
      p.box(-w, w, -d, d, 0, h - T);
      p.front(d, (f) => {
        f.frame(-0.24, 0.2, 0.48, 0.2, 0.03, INK.key, 0.03, lit ? INK.light : INK.right);
        f.rect(-0.14, 0.285, 0.28, 0.03, lit ? INK.right : INK.key);
        f.rect(-0.1, 0.09, 0.2, 0.05, INK.key, 0.025);
      });
      p.side(w, (f) => f.frame(-0.46, 0.08, 0.92, 0.33, 0.018, INK.line, 0.04, p.toneX));
      if (lit) {
        p.well(-w, w, -d, d, h - T, 0.3);
        for (let i = 0; i < 6; i++) p.quad(-0.34, -0.42 + i * 0.16, h - T, 0.34, -0.42 + i * 0.16, h - T, 0.34, -0.39 + i * 0.16, h - T, -0.34, -0.39 + i * 0.16, h - T).ink(4, INK.right, 0, 0);
      }
    },
    lid: () => ({ x: 0.42, y: -0.56, z: 0.56 - T, len: 1.12, open: 1.9 }),
    flag: () => [0.18, 0.1, 0.56 - T],
  },

  server: { ...KINDS.rack, v: 3 },

  // The domain controller keeps every password in the house, so it looks like a safe.
  controller: {
    body(p, lit) {
      const w = 0.5, h = 1.72, on = lit ? INK.light : INK.key;
      p.box(-w, w, -w, w, 0, h - T);
      p.front(w, (f) => {
        f.frame(-0.4, 0.12, 0.8, h - T - 0.24, 0.024, INK.key, 0.05, p.toneY);
        f.dot(0, 0.95, 0.31, INK.key);
        f.dot(0, 0.95, 0.27, p.toneY);
        for (let i = 0; i < 3; i++) f.bar(0, 0.95, 0.3, 0.05, (i * Math.PI) / 3 + 0.3, on);
        f.dot(0, 0.95, 0.09, on);
        for (let r = 0; r < 3; r++) { f.rect(-0.28, 0.22 + r * 0.1, 0.4, 0.045); f.dot(0.24, 0.243 + r * 0.1, 0.028, on); }
      });
      p.side(w, (f) => { for (let i = 0; i < 7; i++) f.rect(-0.34, h - 0.4 - i * 0.075, 0.68, 0.03, INK.line); f.frame(-0.34, 0.14, 0.68, 0.5, 0.018, INK.line, 0.05, p.toneX); });
      if (lit) p.well(-w, w, -w, w, h - T);
    },
    lid: () => ({ x: 0.5, y: -0.5, z: 1.72 - T, len: 1, open: 1.95 }),
    flag: () => [0, 0.05, 1.72 - T],
  },
};

const STOPS = [
  { kind: 'user', size: 1.12, half: 0.85 },
  { kind: 'service', size: 1.15, half: 0.85 },
  { kind: 'record', size: 1.05, half: 0.85 },
  { kind: 'server', size: 1.0, half: 0.85 },
  { kind: 'controller', size: 1.3, half: 1.9 },
];
const ALONG = [0, 4, 8, 12, 17]; // where the places are along the climb, in units
const LOW = 0.1, HIGH = 0.3; // how thick a platform is before and after it is reached

function mountPath(section) {
  const root = section.querySelector('.path'), route = root.querySelector('.route'), intro = root.querySelector('.intro');
  const hops = [...root.querySelectorAll('.hop')], labels = [...root.querySelectorAll('.stop')], whole = root.querySelector('.whole');
  const canvas = document.createElement('canvas'), picture = new Picture(canvas, paint), pen = new Pen(null, 60);
  canvas.setAttribute('aria-hidden', 'true');
  root.prepend(canvas);
  root.classList.add('live');

  // The attacker's piece is a slider for the keyboard and a handle for the hand.
  const handle = document.createElement('div');
  handle.className = 'pawn';
  handle.tabIndex = 0;
  handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-valuemin', 0);
  handle.setAttribute('aria-valuemax', 4);
  const say = document.createElement('p');
  say.className = 'sr';
  say.setAttribute('aria-live', 'polite');
  route.before(handle);
  root.append(say);

  const places = STOPS.map((s, k) => {
    const K = PLACES[s.kind], v = K.v || 0;
    return { ...s, ...parts(), k, K, v, lid: K.lid(v), pole: K.flag(v), flip: false, X: 0, Y: 0, h: LOW, vh: 0, wait: 0, want: false, pop: 0, tall: 1 };
  });
  for (const p of places) p.floor = p; // each on its own platform, and the rest of the domain on the last one
  const crowd = castDomain(places[4]), everyone = [...places, ...crowd];
  const pawn = { at: 0, pos: 0, lift: 0, hopUp: 0, X: 0, Y: 0, z: 0, sq: 0, vsq: 0, bump: 0, t: 0, size: 1, look: NaN, box: nowhere() };
  const glass = { z: 9, vz: 0, on: false, away: true, down: false, ring: 0 };

  let g = null, W = 0, H = 0, u = 60, ox = 0, oy = 0, mode = '', grow = 1, steps = [], items = [];
  let hop = 0, goal = 0, caught = false, pending = 0, dragging = false, dirty = true, idle = 2.5, met = false;

  const sx = (X, Y) => ox + (X - Y) * u, sy = (X, Y, z = 0) => oy + ((X + Y) / 2 - z * RISE) * u;

  /* ---------- the board ---------- */

  // css/labs.css keeps this height free until the script runs. If it changes here, it has to change there.
  function layout() {
    W = root.clientWidth;
    if (!W) return;
    mode = modeNow();
    for (const m of ['wide', 'mid', 'tall']) root.classList.toggle(m, m === mode);
    root.style.height = root.style.paddingTop = '';
    handle.setAttribute('aria-orientation', mode === 'tall' ? 'vertical' : 'horizontal');
    for (const l of [...labels, whole]) l.style.left = l.style.top = '';
    whole.style.marginTop = route.style.minHeight = '';
    const before = steps;
    steps = [];
    grow = mode === 'tall' ? 1.45 : 1; // on a phone the domain gets the full width
    pawn.size = mode === 'tall' ? 1.35 : mode === 'mid' ? 1.15 : 1;
    const last = places[4];
    last.half = STOPS[4].half * grow;
    last.size = STOPS[4].size * grow;
    mode === 'tall' ? layTall() : layWide();
    steps.forEach((s, i) => { const b = before[i]; if (!s.place && b && !b.place) { s.h = b.h; s.vh = b.vh; } });

    // From back to front: d is the depth, m a machine, s a stone or a platform.
    items = [];
    for (const s of steps) {
      items.push({ d: s.X + s.Y - (s.place ? s.place.half * 2 : 0), s, h: NaN, box: nowhere() });
      if (s.place) items.push({ d: s.place.X + s.place.Y, m: s.place });
    }
    for (const c of crowd) {
      const [i, j] = mode === 'tall' ? [-c.j, c.i] : [c.i, c.j]; // leave the gap where the path comes in
      if (mode === 'tall' && !i && j === 2) continue; // and here the one where the piece ends up, in front of the safe
      c.X = last.X + i * 0.74 * grow; c.Y = last.Y + j * 0.74 * grow;
      c.size = 0.56 * grow;
      items.push({ d: c.X + c.Y, m: c });
    }
    items.sort((a, b) => a.d - b.d);

    const up = Math.ceil(u * (mode === 'wide' ? 2.25 : 1.5)); // room above the path: the lid of the safe is up there, and higher when it jumps
    picture.size(W, Math.ceil(H + up), up, Math.min(devicePixelRatio || 1, 2, Math.sqrt(9e6 / (W * (H + up)))));
    pawn.pos = pawn.at;
    placePawn();
    draw();
  }

  // Desktop: a straight climb from the lower left to the upper right, along one axis of the grid.
  function layWide() {
    const margin = mode === 'wide' ? 34 : 12, fit = (W - 2 * margin) / 22.5;
    u = Math.min(fit, 92, Math.max(fit * 0.8, (innerHeight - 30) / 13.4)); // the whole climb should fit one screen
    ox = (W - 22.5 * u) / 2 + 1.7 * u;
    const trapped = root.querySelector('.trapped'); // the panel gets the height of its longest text, caught or not, and keeps it
    let tallest = route.offsetHeight;
    for (const li of hops) li.classList.add('trapped');
    tallest = Math.max(tallest, route.offsetHeight);
    for (const li of hops) li.classList.toggle('trapped', li === trapped);
    route.style.minHeight = tallest + 'px';
    const words = intro.getBoundingClientRect(), base = root.getBoundingClientRect();
    const wordsRight = words.right - base.left, wordsBottom = words.bottom - base.top;
    oy = 12.3 * u;
    for (let k = 0; k < 4; k++) if (ox + (ALONG[k] - 2.6) * u < wordsRight) oy = Math.max(oy, wordsBottom + (ALONG[k] / 2 + 2.5) * u);
    H = oy + 0.85 * u + 16 + labels[0].offsetHeight;
    if (mode === 'wide') { // the panel fills the corner under the climb, below the server's name
      const left = route.offsetLeft, clear = Math.max(oy - (left - ox) / 2 + 1.1 * u, oy - ALONG[3] * u / 2 + 0.85 * u + 26 + labels[3].offsetHeight);
      H = Math.max(H, clear + route.offsetHeight);
      root.style.height = H + 'px';
    } else root.style.paddingTop = H + 'px';

    places.forEach((p, k) => {
      const Y = -ALONG[k];
      if (k) tiles(k, 4, (i, n) => { const a = -ALONG[k - 1] - places[k - 1].half - 0.09, b = Y + p.half + 0.09, len = (a - b) / n; return { X: 0, Y: a - len * (i + 0.5), a: 0.44, b: len / 2 - 0.045 }; });
      p.X = k === 4 ? 0 : -0.2; p.Y = Y - (k === 4 ? 0 : 0.1);
      steps.push({ place: p, X: 0, Y, px: k === 4 ? 0 : 0.56, py: k === 4 ? Y + 1.45 : Y + 0.34, hop: k });
    });
    // Names hang under the front corner of their platform; the controller's sits beside it.
    // Both are measured again: the new height may have made the browser scroll since.
    const at = route.getBoundingClientRect(), now = root.getBoundingClientRect(), offX = at.left - now.left, offY = at.top - now.top;
    [...labels, whole].forEach((l, k) => {
      const n = Math.min(k, 4), x = sx(0, -ALONG[n]), y = sy(0, -ALONG[n]), w = l.offsetWidth;
      const left = k === 4 ? x - 1.6 * u - w : clamp(x - w / 2, margin + 6, W - margin - 6 - w), top = k === 4 ? y - 3 * u - l.offsetHeight : y + (n === 4 ? 1.9 : 0.85) * u + 14;
      l.style.left = left - offX + 'px';
      l.style.top = top - offY + 'px';
    });
  }

  // Phone: stepping stones down the left side, every text beside its hop, then one turn into the domain.
  function layTall() {
    u = Math.min(W / 12.6, 40);
    ox = 1.8 * u;
    const top = root.getBoundingClientRect().top, S = []; // where each place is, in units down the column
    labels.forEach((l, k) => {
      const r = l.lastElementChild.getBoundingClientRect(), y = (r.top + r.bottom) / 2 - top;
      if (!k) oy = y;
      S[k] = (y - oy) / u;
    });
    const last = places[4], label = labels[4].getBoundingClientRect().bottom - top, half = 0.4;
    const turn = (W / 2 - ox) / u, middle = label + 7 * u; // the domain: centred on the page, with room above for its open lid
    S[4] = (middle - oy) / u - turn / 2;
    whole.style.marginTop = middle + last.half * u + 22 - label + 'px';

    places.forEach((p, k) => {
      if (k) {
        const from = S[k - 1] + 0.85 + half + 0.12, to = k === 4 ? S[4] : S[k] - 0.85 - half - 0.12, n = Math.max(3, Math.round((to - from) / 1.25) + 1);
        tiles(k, n, (i) => { const d = lerp(from, to, i / (n - 1)); return { X: d, Y: d, a: half, b: half }; });
      }
      if (k === 4) {
        const end = turn - p.half - half - 0.1, n = Math.max(1, Math.round(end / 0.95));
        tiles(4, n, (i) => ({ X: S[4] + (end * (i + 1)) / n, Y: S[4], a: half, b: half }));
        p.X = S[4] + turn; p.Y = S[4];
        steps.push({ place: p, X: p.X, Y: p.Y, px: p.X, py: p.Y + 1.2 * grow, hop: 4 });
        return;
      }
      p.X = S[k] - 0.2; p.Y = S[k] - 0.2;
      steps.push({ place: p, X: S[k], Y: S[k], px: S[k] + 0.5, py: S[k] + 0.32, hop: k });
    });
    H = root.clientHeight;
  }

  function tiles(hopNo, n, make) {
    for (let i = 0; i < n; i++) { const t = make(i, n); steps.push({ ...t, px: t.X, py: t.Y, hop: hopNo, h: 0, vh: 0 }); }
  }

  const modeNow = () => (from(900) ? 'wide' : from(560) ? 'mid' : 'tall');
  const stepOf = (k) => steps.findIndex((s) => s.place && s.place.k === k);

  /* ---------- moves ---------- */

  function go(k) {
    k = clamp(k, 0, 4);
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'labs.hop', to: k } }));
    if (caught) free();
    met = true;
    pending = 0;
    goal = stepOf(k);
    if (reduced()) { goal === pawn.at ? land(goal, true) : tap(goal, 1, true); pawn.pos = goal; placePawn(); draw(); }
    follow(k);
  }

  // The page comes along with the piece. On a phone the next place is usually below the fold. On a desk they all fit on one
  // screen, unless the window is low: then the button that leads on has to stay, and only the end is worth a way up.
  function follow(k) {
    const p = places[k], y = root.getBoundingClientRect().top + sy(p.X, p.Y), end = k === 4;
    const above = y - (end ? 3 : 1.5) * u - 72, below = (end ? y + 1.6 * u : route.getBoundingClientRect().bottom) - innerHeight;
    let by = Math.max(Math.min(0, above), below);
    if (mode === 'tall') {
      by = y - innerHeight * (end ? 0.6 : 0.38);
      const catchIt = k ? buttons[k].stop.getBoundingClientRect().top - 84 : by; // that button stays free of the menu bar, if both fit
      if (y - catchIt < innerHeight * 0.8) by = Math.min(by, catchIt);
    }
    if (Math.abs(by) > 1) scrollBy({ top: by, behavior: reduced() ? 'auto' : 'smooth' });
  }

  // The piece has come to stand on step i: everything behind it is up and open, everything ahead is flat and shut.
  function land(i, quiet) {
    pawn.at = i;
    const k = steps[i].hop - (steps[i].place ? 0 : 1);
    for (const p of places) swing(p, p.k <= k, quiet);
    for (const c of crowd) {
      c.wait = 0;
      if (quiet) settle(c, k === 4);
      else if (k < 4) close(c);
      else if (!c.open) { c.wait = 0.12 + c.far * 0.11; c.want = true; }
    }
    if (k !== hop) show(k);
    dirty = true;
  }

  // The same, and it is heard: wood on every tile, and the lid of the place it has reached.
  function tap(i, loud = 1, quiet = false) {
    const was = hop, where = side(pawn);
    land(i, quiet);
    hear('step', { where, loud });
    if (hop > was) hear('lid', { n: 2 * hop, at: 0.03, where });
  }
  const side = (p) => 1.6 * sx(p.X, p.Y) / W - 0.8;

  function swing(p, open, quiet) {
    p.wait = 0;
    if (quiet) { settle(p, open); p.h = open ? HIGH : LOW; return; }
    if (open && !p.open) { p.pop = 0.24; throwOpen(p, 4.6); }
    else if (!open) close(p);
  }
  const close = (m) => { if (m.open) { m.open = false; m.awake = true; m.va = -2; } };

  // A drinking glass over the piece, the way you catch a wasp.
  function trap() {
    if (caught || !hop) return;
    caught = met = true;
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'labs.caught', hop } }));
    goal = pawn.pos > pawn.at ? Math.ceil(pawn.pos) : Math.floor(pawn.pos); // let it finish the step it is on
    Object.assign(glass, { on: true, away: false, down: false, z: 7, vz: -9 });
    if (reduced()) {
      Object.assign(glass, { z: 0, vz: 0, down: true });
      hear('glass', { where: side(pawn) });
      for (const m of everyone) if (m.k !== 0) swing(m, false, true);
      show(hop);
      draw();
    }
    dirty = true;
  }

  // The glass lands: the board jumps, and every lid the attacker opened slams shut, last one first.
  function clink() {
    glass.down = true;
    glass.ring = 0.26;
    pawn.vsq += 8;
    hear('glass', { where: side(pawn) });
    for (const p of places) if (p.k) {
      p.wait = 0.08 + Math.max(0, hop - p.k) * 0.13; p.want = false;
      if (p.open) hear('shut', { at: p.wait, where: side(p), loud: 0.7 });
    }
    for (const c of crowd) { c.wait = 0.05 + rand() * 0.35; c.want = false; }
    for (const m of everyone) { m.vz = Math.max(m.vz, 1.8); m.awake = true; }
    show(hop);
  }

  // Lifts the glass. The board opens again as far as the piece had come.
  function free() {
    if (!caught) return;
    caught = glass.down = false;
    glass.away = true;
    glass.vz = 4;
    goal = stepOf(hop);
    if (reduced()) { glass.on = false; pawn.pos = pawn.at = goal; }
    land(pawn.at, reduced());
    show(hop);
    if (reduced()) { placePawn(); draw(); }
  }

  /* ---------- the words ---------- */

  const buttons = hops.map((li, k) => {
    const next = document.createElement('button'), stop = document.createElement('button');
    next.type = stop.type = 'button';
    next.className = 'btn next';
    stop.className = 'btn stop-it';
    li.querySelector('.does').append(next);
    li.querySelector('.logs').append(stop);
    next.addEventListener('click', () => {
      const over = (caught && hop === k) || (mode !== 'tall' && k === 4);
      go(over ? 0 : mode === 'tall' ? k : k + 1);
    });
    stop.addEventListener('click', () => {
      if (caught && hop === k) return free();
      if (hop === k && pawn.at === stepOf(k)) return trap();
      go(k);
      reduced() ? trap() : (pending = k);
    });
    return { next, stop };
  });

  function show(k) {
    const swap = mode === 'tall' && caught !== !!root.querySelector('.trapped'), from = swap && sy(places[k].X, places[k].Y);
    const had = hops[hop].contains(document.activeElement) && document.activeElement, pressed = document.activeElement === buttons[k].next;
    hop = k;
    hops.forEach((li, i) => {
      li.classList.toggle('on', i === k);
      li.classList.toggle('done', i <= k);
      const b = buttons[i], here = caught && i === k;
      li.classList.toggle('trapped', here);
      b.next.textContent = here || (mode !== 'tall' && i === 4) ? 'Start over'
        : mode === 'tall' ? (i <= k ? 'Done' : 'Make this hop')
        : i ? 'Next hop' : 'First hop';
      b.next.disabled = mode === 'tall' && !here && i <= k;
      b.stop.textContent = here ? 'Lift the glass' : 'Catch it here';
      b.stop.disabled = i === 0;
    });
    labels.forEach((l, i) => l.classList.toggle('on', i <= k));
    if (had && mode !== 'tall' && !hops[k].contains(had)) (had.classList.contains('stop-it') ? buttons[k].stop : buttons[k].next).focus({ preventScroll: true });
    if (pressed && buttons[k].next.disabled) buttons[k].stop.focus({ preventScroll: true }); // a disabled button would drop it
    const name = labels[k].querySelector('b').textContent;
    handle.setAttribute('aria-label', 'The attacker. Use the arrow keys to move along the path.');
    handle.setAttribute('aria-valuenow', k);
    const text = (sel) => hops[k].querySelector(sel).textContent;
    handle.setAttribute('aria-valuetext', caught ? text('.hit') : name);
    if (met) say.textContent = caught ? `${text('.hit')}. ${text('.saw')}` : mode === 'tall' ? name : `${text('h4')}. ${text('.act')} ${text('.ev')}. ${text('.logs .act')}`;
    if (swap) { // keep the place under the glass where it was on the screen
      layout();
      pawn.pos = pawn.at = goal = stepOf(k);
      placePawn();
      scrollBy(0, sy(places[k].X, places[k].Y) - from);
    }
  }

  /* ---------- every frame ---------- */

  const rand = rng(12);

  function placePawn() {
    const i = clamp(Math.floor(pawn.pos), 0, steps.length - 1), j = Math.min(i + 1, steps.length - 1), f = pawn.pos - i, e = f * f * (3 - 2 * f), a = steps[i], b = steps[j];
    pawn.X = lerp(a.px, b.px, e);
    pawn.Y = lerp(a.py, b.py, e);
    const base = lerp(ground(a), ground(b), e);
    pawn.z = base + pawn.lift;
    const x = sx(pawn.X, pawn.Y), y = sy(pawn.X, pawn.Y, pawn.z + 0.5);
    handle.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
  const ground = (s) => (s.place ? s.place.h : s.h);

  function step(dt) {
    let moving = dirty;
    dirty = false;

    // The piece: one arc per step, faster when it has far to go.
    if (dragging) {
      const edge = finger.clientY > innerHeight - 80 ? 1 : finger.clientY < 110 ? -1 : 0;
      if (edge && mode === 'tall') scrollBy(0, edge * 420 * dt);
      const [x, y] = local(finger);
      pawn.pos += (nearestStep(x - grabX, y - grabY) - pawn.pos) * (1 - Math.exp(-16 * dt));
      pawn.lift += (0.42 - pawn.lift) * (1 - Math.exp(-18 * dt));
      const n = Math.round(pawn.pos);
      if (n !== pawn.at) tap(n, 0.8);
      moving = true;
    } else if (pawn.pos !== goal && !glass.down) {
      const dir = Math.sign(goal - pawn.pos), far = Math.abs(goal - pawn.pos), pace = 1 / clamp(0.2 - far * 0.012, 0.055, 0.17);
      const from = dir > 0 ? Math.floor(pawn.pos + 1e-6) : Math.ceil(pawn.pos - 1e-6), to = from + dir;
      pawn.pos += dir * pace * dt;
      if ((to - pawn.pos) * dir <= 0) { pawn.pos = to; pawn.vsq += 5; tap(to, clamp(0.4 + 3.6 / pace)); } // softer when it runs
      const f = Math.abs(pawn.pos - from);
      pawn.lift = f > 0 && f < 1 ? Math.sin(f * Math.PI) * 0.62 : 0;
      moving = true;
    } else if (pawn.lift > 0) {
      pawn.lift = Math.max(0, pawn.lift - 5 * dt);
      if (!pawn.lift) { pawn.vsq += 5; if (!pawn.hopUp) hear('step', { where: side(pawn) }); } // out of somebody's hand
      moving = true;
    }
    else if (pending && hop === pending) { pending = 0; trap(); }
    else if (!met && (idle -= dt) < 0) { idle = 2.8; pawn.vsq += 6; pawn.hopUp = 0.0001; } // "pick me up"

    if (pawn.hopUp) { pawn.hopUp += dt / 0.36; if (pawn.hopUp >= 1) { pawn.hopUp = 0; pawn.lift = 0; pawn.vsq += 5; } else pawn.lift = Math.sin(pawn.hopUp * Math.PI) * 0.5; moving = true; }

    // The glass.
    if (glass.on) {
      if (glass.away) { glass.vz += 30 * dt; glass.z += glass.vz * dt; if (glass.z > 11) glass.on = false; moving = true; }
      else if (glass.z > 0 || glass.vz !== 0) {
        glass.vz -= G * dt; glass.z += glass.vz * dt; moving = true;
        if (glass.z <= 0) { const v = -glass.vz; glass.z = 0; glass.vz = v > 3 ? v * 0.16 : 0; if (v > 8) clink(); }
      } else if (caught) { // it tries the walls now and then
        pawn.t += dt;
        const k = pawn.t % 2.4;
        pawn.bump = k < 0.5 ? Math.sin((k / 0.5) * Math.PI * 2) * 0.16 : 0;
        if (k < 0.55) moving = true;
      }
      if (glass.ring > 0) glass.ring -= dt;
    } else pawn.bump = 0;

    pawn.vsq += (-420 * pawn.sq - 15 * pawn.vsq) * dt;
    pawn.sq += pawn.vsq * dt;
    if (Math.abs(pawn.sq) > 0.003 || Math.abs(pawn.vsq) > 0.05) moving = true;
    else if (pawn.sq) { pawn.sq = pawn.vsq = 0; moving = true; }

    // Tiles and platforms stand up behind the piece.
    const reach = glass.down ? stepOf(0) : pawn.at;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i], b = s.place || s, want = s.place ? (i <= reach ? HIGH : LOW) : i <= reach ? 0.2 : 0;
      if (Math.abs(b.h - want) < 0.002 && Math.abs(b.vh) < 0.02) { if (b.h !== want) moving = true; b.h = want; b.vh = 0; continue; }
      b.vh += ((want - b.h) * 420 - 17 * b.vh) * dt;
      b.h = Math.max(0, b.h + b.vh * dt);
      moving = true;
    }
    for (const m of everyone) {
      if (m.wait > 0 && (m.wait -= dt) <= 0) { m.wait = 0; if (m.want && !m.open) { m.pop = 0.24; throwOpen(m, 5); } else if (!m.want) close(m); }
      if (m.pop > 0) m.pop -= dt;
      if (m.awake) { spring(m, dt); moving = true; }
    }
    if (moving) { placePawn(); draw(); }
  }

  // Finds out what looks different, and has that painted.
  function draw() {
    const edge = Math.max(1.5, u * 0.032) + 1;
    for (const it of items) {
      const { s, m } = it;
      if (m) {
        const base = m.floor.h, x = sx(m.X, m.Y), y = sy(m.X, m.Y, base);
        track(picture, m, u * m.size, x, y - m.z * m.size * RISE * u, x + m.z * u * 0.5, y + m.z * u * 0.14, u * m.size * 0.86);
      } else if (it.h !== ground(s)) {
        const h = it.h = ground(s), a = s.place ? s.place.half : s.a, b = s.place ? a : s.b;
        picture.move(it.box, sx(s.X - a, s.Y + b) - edge, sy(s.X - a, s.Y - b, h) - edge,
          sx(s.X + a, s.Y - b) + (s.place ? 0.55 * u : 0) + edge, sy(s.X + a, s.Y + b) + (s.place ? 0.1 * u : 0) + edge);
      }
    }
    const x = sx(pawn.X, pawn.Y), y = sy(pawn.X, pawn.Y, pawn.z), floor = sy(pawn.X, pawn.Y, pawn.z - pawn.lift), size = u * pawn.size;
    const high = glass.on ? Math.max(0, glass.z) : -1, ring = Math.max(0, glass.ring);
    const look = size * 0.83 + x + y * 1.37 + floor * 2.31 + pawn.sq * 5.3 + pawn.bump * 7.7 + high * 9.1 + ring * 11.9;
    if (look !== pawn.look) {
      pawn.look = look;
      const side = ring ? 1.5 : glass.on ? 0.95 : 0.9, line = size * 0.025 + 5; // the shadow goes that far, and the bump
      const top = y - (1.16 * size + line) * (1 - pawn.sq * 0.5), rim = floor - high * RISE * u;
      picture.move(pawn.box, x - side * size - line, Math.min(top, glass.on ? rim - 2.05 * size : top) - 1,
        x + side * size + line, Math.max(y + (0.15 * size + line) * (1 - pawn.sq * 0.5), floor + (ring ? 0.8 : 0.4) * size) + 1);
    }
    picture.show();
  }

  function paint(to, l, t, r, b) {
    g = to;
    pen.on(g);
    const depth = pawn.X + pawn.Y + 0.35;
    let piece = hits(pawn.box, l, t, r, b);
    for (const it of items) {
      if (piece && it.d > depth) { drawPiece(); piece = false; }
      if (it.m) { if (hits(it.m.box, l, t, r, b) || hits(it.m.cloth, l, t, r, b)) drawBox(it.m); }
      else if (hits(it.box, l, t, r, b)) it.s.place ? drawSlab(it.s, it.s.place) : drawTile(it.s);
    }
    if (piece) drawPiece();
  }

  function at(X, Y, z, size = 1) {
    g.save();
    g.translate(sx(X, Y), sy(X, Y, z));
    pen.set(u * size, false);
  }

  // Ahead of the piece the route is only printed on the paper. Behind it, it stands up.
  function drawTile(s) {
    at(s.X, s.Y, 0);
    pen.k = Math.max(0.9, u * 0.02);
    if (s.h > 0.012) pen.box(-s.a, s.a, -s.b, s.b, 0, s.h);
    else { pen.faceZ(-s.a, s.a, -s.b, s.b, 0).ink(4, INK.right); pen.ink(4, INK.key, Math.max(2, u * 0.062)); }
    g.restore();
  }

  function drawSlab(s, p) {
    const h = p.half;
    g.beginPath();
    g.moveTo(sx(s.X - h, s.Y + h), sy(s.X - h, s.Y + h));
    g.lineTo(sx(s.X + h, s.Y + h), sy(s.X + h, s.Y + h) + 0.1 * u);
    g.lineTo(sx(s.X + h, s.Y - h) + 0.55 * u, sy(s.X + h, s.Y - h) + 0.12 * u);
    g.lineTo(sx(s.X, s.Y - h), sy(s.X, s.Y - h));
    g.fillStyle = INK.shade;
    g.fill();
    at(s.X, s.Y, 0);
    pen.box(-h, h, -h, h, 0, p.h, INK.pale);
    g.restore();
  }

  function drawBox(m) {
    const size = m.size, base = m.floor.h, x = sx(m.X, m.Y), y = sy(m.X, m.Y, base);
    g.beginPath();
    shadow(g, x + m.z * u * 0.5, y + m.z * u * 0.14, u * size * 0.86);
    g.fillStyle = INK.shade;
    g.fill();
    at(m.X, m.Y, base + m.z * size, size);
    g.scale(1 + m.sq * 0.4, 1 - m.sq * 0.55);
    pen.set(u * size, m.flip);
    const lit = m.a > 0.004;
    m.K.body(pen, lit, m.v);
    drawLid(pen, m.lid, m.a * m.lid.open);
    if (m.kind === 'record') drawCard(pen, m.pole, m.up);
    else drawFlag(pen, m.pole[0], m.pole[1], m.pole[2], m.up, m.sway, m.vsway * 0.16);
    if (m.pop > 0) popLines(g, m, u * size);
    g.restore();
  }

  function drawPiece() {
    const x = sx(pawn.X, pawn.Y), z = pawn.z, y = sy(pawn.X, pawn.Y, z), floor = sy(pawn.X, pawn.Y, z - pawn.lift);
    const size = u * pawn.size, rim = floor - Math.max(0, glass.z) * RISE * u;
    if (glass.on) drawGlass(g, x, rim, size, false);
    g.beginPath();
    g.ellipse(x + (0.12 + pawn.lift * 0.6) * size, floor + (0.03 + pawn.lift * 0.12) * size, 0.32 * size, 0.15 * size, 0, 0, 7);
    g.fillStyle = INK.shade;
    g.fill();
    drawPawn(g, x + pawn.bump * size, y, size, pawn.sq);
    if (glass.on) drawGlass(g, x, rim, size, true);
    if (glass.ring > 0) ringLines(g, x, floor, size, 1 - glass.ring / 0.26);
  }

  /* ---------- hands ---------- */

  const local = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function nearestStep(x, y) {
    let best = 0, d = 1e9;
    for (let i = 0; i < steps.length - 1; i++) { // project on every stretch, so the piece follows smoothly
      const a = steps[i], b = steps[i + 1], ax = sx(a.px, a.py), ay = sy(a.px, a.py), bx = sx(b.px, b.py), by = sy(b.px, b.py);
      const l = (bx - ax) ** 2 + (by - ay) ** 2, f = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l);
      const e = (x - ax - (bx - ax) * f) ** 2 + (y - ay - (by - ay) * f) ** 2;
      if (e < d) { d = e; best = i + f; }
    }
    return best;
  }
  const finger = { clientX: 0, clientY: 0 };
  let grabX = 0, grabY = 0;
  handle.addEventListener('pointerdown', (e) => {
    if (caught || e.button) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    grabX = x - sx(pawn.X, pawn.Y); grabY = y - sy(pawn.X, pawn.Y);
    finger.clientX = e.clientX; finger.clientY = e.clientY;
    dragging = met = true;
    root.classList.add('held');
  });
  handle.addEventListener('pointermove', (e) => { if (dragging) { finger.clientX = e.clientX; finger.clientY = e.clientY; } });
  const drop = () => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('held');
    // settle on the closest place
    let best = 0;
    for (let k = 0; k < 5; k++) if (Math.abs(stepOf(k) - pawn.pos) < Math.abs(stepOf(best) - pawn.pos)) best = k;
    goal = stepOf(best);
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'labs.hop', to: best } }));
    if (reduced()) { pawn.pos = goal; pawn.lift = 0; tap(goal, 1, true); placePawn(); draw(); }
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, drop);
  handle.addEventListener('keydown', (e) => {
    const to = { ArrowRight: hop + 1, ArrowUp: mode === 'tall' ? hop - 1 : hop + 1, ArrowLeft: hop - 1, ArrowDown: mode === 'tall' ? hop + 1 : hop - 1, Home: 0, End: 4 }[e.key];
    if (to === undefined) { if ((e.key === 'Enter' || e.key === ' ') && hop) { e.preventDefault(); caught ? free() : trap(); } return; }
    e.preventDefault();
    go(to);
  });

  const under = (e) => {
    const [x, y] = local(e);
    return places.find((p) => Math.abs(x - sx(p.X, p.Y)) < p.half * 1.5 * u && y < sy(p.X, p.Y) + 0.8 * u && y > sy(p.X, p.Y) - 2.1 * p.size * u);
  };
  const drawn = (e) => e.target.localName === 'canvas';
  root.addEventListener('pointermove', (e) => { if (drawn(e)) e.target.style.cursor = !caught && under(e) ? 'pointer' : ''; });
  root.addEventListener('click', (e) => { const p = drawn(e) && under(e); if (p) go(p.k); });
  labels.forEach((l, k) => {
    const name = l.querySelector('p'), b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1; // the piece and the two buttons already do this from the keyboard
    b.append(...name.childNodes);
    name.replaceWith(b);
    b.addEventListener('click', () => go(k));
  });

  /* ---------- start ---------- */

  settle(places[0], true);
  places[0].h = HIGH;
  mode = modeNow();
  show(0); // the words first: the drawing goes around them
  layout();
  let lastW = W;
  onSize(root, () => { if (root.clientWidth !== lastW) { lastW = root.clientWidth; relay(); } });
  fontsLater(relay);
  function relay() { const k = Math.max(0, hop); layout(); pawn.at = goal = stepOf(k); pawn.pos = goal; if (!caught) land(goal, true); placePawn(); show(k); draw(); }
  ticker(root, step);
  return { go, trap, free, state: () => ({ hop, caught, at: pawn.at, goal, mode }) };
}

// Everything else in the domain: sixteen places around the controller, one left free where the path comes in.
function castDomain(floor) {
  const rand = rng(5), back = ['tower', 'terminal', 'desktop', 'cabinet'], front = ['laptop', 'rack', 'cube', 'laptop', 'router'], out = [];
  let a = 0, b = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) < 2 || (i === 0 && j === 2)) continue;
    const kind = i + j < 1 ? back[a++ % 4] : front[b++ % 5], K = KINDS[kind], v = 0;
    out.push({ ...parts(), kind, K, v, i, j, floor, size: 0.56, tall: K.tall, lid: K.lid(v), pole: K.flag(v), flip: rand() < 0.5, X: 0, Y: 0, wait: 0, want: false, pop: 0, far: Math.hypot(i, j - 2) });
  }
  return out;
}

// The index card that pops out of the drawer.
function drawCard(p, [x, y, z], up) {
  if (up < 0.03) return;
  const w = 0.3, h = 0.52 * up;
  p.faceY(-w, w, y, z, z + h).ink(4, INK.right);
  p.ink(4, INK.light, Math.max(1, p.u * 0.03));
  if (up > 0.5) p.plane(0, y, z, 1, 0, 0, 0, 0, 1, (f) => { f.rect(-0.21, h - 0.15, 0.2, 0.05, INK.right); f.rect(-0.21, h - 0.25, 0.42, 0.03, INK.right); f.rect(-0.21, h - 0.32, 0.34, 0.03, INK.right); });
}

// The attacker: a white board-game pawn.
function drawPawn(g, x, y, u, squash) {
  g.save();
  g.translate(x, y);
  g.scale(1 + squash * 0.4, 1 - squash * 0.5);
  const body = () => {
    g.beginPath();
    g.moveTo(-0.3 * u, 0);
    g.bezierCurveTo(-0.3 * u, 0.2 * u, 0.3 * u, 0.2 * u, 0.3 * u, 0);
    g.lineTo(0.3 * u, -0.1 * u);
    g.bezierCurveTo(0.24 * u, -0.26 * u, 0.1 * u, -0.4 * u, 0.11 * u, -0.72 * u);
    g.lineTo(-0.11 * u, -0.72 * u);
    g.bezierCurveTo(-0.1 * u, -0.4 * u, -0.24 * u, -0.26 * u, -0.3 * u, -0.1 * u);
    g.closePath();
  };
  const line = Math.max(1.6, 0.05 * u);
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = INK.key; g.lineWidth = line + 5; body(); g.stroke(); g.beginPath(); g.arc(0, -0.92 * u, 0.24 * u, 0, 7); g.stroke();
  body(); g.fillStyle = INK.light; g.fill();
  g.save(); g.clip(); g.fillStyle = INK.glowB; g.beginPath(); g.ellipse(0.36 * u, -0.28 * u, 0.24 * u, 0.62 * u, 0.12, 0, 7); g.fill(); g.restore();
  g.strokeStyle = INK.right; g.lineWidth = line; body(); g.stroke();
  g.beginPath(); g.ellipse(0, -0.7 * u, 0.2 * u, 0.09 * u, 0, 0, 7); g.fillStyle = INK.light; g.fill(); g.stroke();
  g.beginPath(); g.arc(0, -0.92 * u, 0.24 * u, 0, 7); g.fillStyle = INK.light; g.fill();
  g.save(); g.clip(); g.fillStyle = INK.glowB; g.beginPath(); g.arc(0.16 * u, -0.84 * u, 0.22 * u, 0, 7); g.arc(-0.03 * u, -0.96 * u, 0.24 * u, 7, 0, true); g.fill('evenodd'); g.restore();
  g.beginPath(); g.arc(0, -0.92 * u, 0.24 * u, 0, 7); g.stroke();
  g.restore();
}

// A tumbler, upside down. The far half is drawn before what it covers, the near half after.
function drawGlass(g, x, y, u, near) {
  const R = 0.66 * u, r = 0.5 * u, h = 1.72 * u, line = Math.max(2, 0.05 * u);
  g.save();
  g.translate(x, y);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = INK.light;
  g.lineWidth = line;
  if (!near) {
    g.beginPath(); g.ellipse(0, 0, R, R * 0.5, 0, Math.PI, 0); g.stroke();
  } else {
    g.beginPath();
    g.moveTo(-R, 0); g.lineTo(-r, -h); g.ellipse(0, -h, r, r * 0.5, 0, Math.PI, 0); g.lineTo(R, 0); g.ellipse(0, 0, R, R * 0.5, 0, 0, Math.PI);
    g.closePath();
    g.globalAlpha = 0.2; g.fillStyle = INK.light; g.fill(); g.globalAlpha = 1;
    g.stroke();
    g.beginPath(); g.ellipse(0, -h, r, r * 0.5, 0, 0, Math.PI); g.stroke();
    g.globalAlpha = 0.55; g.beginPath(); g.ellipse(0, -h, r, r * 0.5, 0, 0, 7); g.fillStyle = INK.light; g.fill(); g.globalAlpha = 1;
    g.beginPath(); g.moveTo(-0.44 * u, -0.05 * u); g.lineTo(-0.33 * u, -1.3 * u); g.lineWidth = line * 2.2; g.stroke(); // the light from the left
  }
  g.restore();
}

function ringLines(g, x, y, u, k) {
  const r0 = (0.85 + k * 0.6) * u, r1 = r0 + (1 - k) * 0.5 * u;
  g.beginPath();
  for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI, c = Math.cos(a), s = Math.sin(a) * 0.5; g.moveTo(x + c * r0, y + s * r0); g.lineTo(x + c * r1, y + s * r1); }
  g.strokeStyle = INK.light; g.lineWidth = 0.07 * u; g.lineCap = 'round'; g.stroke();
}

/* ================================================================== */

// What is built in here lays out several times, and the browser would follow every one of them: whoever is already further
// down the page would be thrown off by thousands of pixels. So it holds still, and is corrected once.
function steady(section, make) {
  const page = document.documentElement, had = page.style.overflowAnchor, end = () => section.getBoundingClientRect().bottom, was = end();
  page.style.overflowAnchor = 'none';
  const made = make(), by = end() - was;
  if (was < innerHeight && Math.abs(by) > 0.5) scrollBy({ top: by, behavior: 'instant' });
  page.style.overflowAnchor = had;
  return made;
}

export default async function mount(section) {
  const field = steady(section, () => mountField(section));
  await field.printed;
  await breathe(); // each of the two is a piece of work, so the page gets a moment in between
  return { field, path: steady(section, () => mountPath(section)) };
}
