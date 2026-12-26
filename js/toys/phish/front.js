// The front of the building, the hall behind its doors, the roof, and the street before it.
import { rng } from '../../core.js';
import { KIND } from './looks.js';
import { BAY, FLOOR, GROUND, ROOF, PANE } from './plan.js';

export const SASH = 11; // the bone of the part of a window that opens
export const LEAF = 0.62; // how wide that part is
const T = 0.3, IN = -0.2, X = PANE.w / 2, Y = PANE.h / 2;
const TAU = Math.PI * 2;

// hall and none: the numbers of the two rooms that are no windows (the hall, and "no light from inside"). hinge: on which side each window opens
export function buildFront(m, plan, hinge, hall, none) {
  const { cols, rows, windows, tall } = plan, W = plan.width / 2, top = GROUND + rows * FLOOR, r = rng(41);
  const tone = '#2c5963', dark = '#21464f', stone = '#8fa3a0', metal = '#14292f';
  const wall = (room, x0, y0, x1, y1, color = tone, kind = KIND.PANEL) => { if (x1 - x0 < 0.004 || y1 - y0 < 0.004) return; m.room = room; m.paint(color, kind, 0.25); m.sheet([x0, y0, 0], [x1 - x0, 0, 0], [0, y1 - y0, 0], x1 - x0, y1 - y0); };
  const at = (bay, floor) => windows.find((w) => w.bay === bay && w.floor === floor);
  const edge = (k) => (k - cols / 2) * BAY;

  /* ---------- the wall, with a hole for every window ---------- */

  for (const w of windows) {
    const x0 = edge(w.bay), x1 = edge(w.bay + 1), y0 = w.floor ? GROUND + (w.floor - 1) * FLOOR : 0, y1 = w.floor ? y0 + FLOOR : GROUND, c = w.floor ? tone : dark;
    wall(w.i, x0, y0, w.x - X, y1, c); wall(w.i, w.x + X, y0, x1, y1, c); wall(w.i, w.x - X, y0, w.x + X, w.y - Y, c); wall(w.i, w.x - X, w.y + Y, w.x + X, y1, c);
    m.paint('#cfdad4', KIND.REVEAL, 0.1);
    m.sheet([w.x - X, w.y - Y, 0], [0, 0, -T], [0, PANE.h, 0]);
    m.sheet([w.x + X, w.y - Y, -T], [0, 0, T], [0, PANE.h, 0]);
    m.sheet([w.x - X, w.y - Y, 0], [PANE.w, 0, 0], [0, 0, -T]);
    m.sheet([w.x - X, w.y + Y, -T], [PANE.w, 0, 0], [0, 0, T]);
    m.paint(stone, KIND.STONE, 0.3); m.box(w.x, w.y - Y - 0.028, 0.045, PANE.w + 0.14, 0.055, 0.16, 0.008, 'k');
    // the frame: a fixed pane and a narrow part that opens
    m.paint(metal, KIND.FRAME, 0.5);
    const b = 0.05, s = hinge[w.i], cut = w.x + s * (X - LEAF);
    m.box(w.x, w.y + Y - b / 2, IN, PANE.w, b, 0.07, 0.005, 'k'); m.box(w.x, w.y - Y + b / 2, IN, PANE.w, b, 0.07, 0.005, 'k');
    for (const q of [-1, 1]) m.box(w.x + q * (X - b / 2), w.y, IN, b, PANE.h - b * 2, 0.07, 0.005, 'k');
    m.box(cut, w.y, IN, b, PANE.h - b * 2, 0.07, 0.005, 'k');
    m.bone = SASH; // drawn around its own hinge, x towards the middle of the window
    const l = LEAF - b * 1.5, f = 0.036, H = PANE.h - b * 2;
    for (const q of [0, 1]) m.box(q ? l - f / 2 : f / 2, 0, 0.012, f, H, 0.045, 0.004); for (const q of [-1, 1]) m.box(l / 2, q * (H / 2 - f / 2), 0.012, l - f * 2, f, 0.045, 0.004);
    m.paint('#cfd9d6', KIND.FRAME, 0.7); m.box(l - f / 2, -0.06, -0.03, 0.014, 0.12, 0.02, 0.004);
    m.bone = 255;
  }
  for (const s of [-1, 1]) for (let f = 0; f < rows; f++) { const w = at(s < 0 ? 0 : cols - 1, f + 1); wall(w ? w.i : none, s < 0 ? -W : edge(cols), GROUND + f * FLOOR, s < 0 ? edge(0) : W, GROUND + (f + 1) * FLOOR); }

  // upright ribs, and a ledge on every floor. Each piece belongs to the window that shines on it
  for (let f = 1; f <= rows; f++) for (let k = 0; k <= cols; k++) {
    const y = GROUND + (f - 0.5) * FLOOR;
    for (const s of [-1, 1]) { const w = at(s < 0 ? k - 1 : k, f); m.room = w ? w.i : none; m.paint('#356872', KIND.PANEL, 0.3); m.box(edge(k) + s * 0.055, y, 0.06, 0.11, FLOOR, 0.12, 0.012, 'ktb' + (s < 0 ? 'r' : 'l')); }
  }
  for (let f = 0; f <= rows; f++) for (let k = 0; k < cols; k++) {
    const y = GROUND + f * FLOOR, x = (edge(k) + edge(k + 1)) / 2;
    for (const s of [-1, 1]) { const w = at(k, s < 0 ? f : f + 1); m.room = w ? w.i : f === 0 && s < 0 ? hall : none; m.paint(f === rows ? '#9fb5b0' : '#467984', KIND.STONE, 0.35); m.box(x, y + s * 0.035, 0.08, BAY + 0.001, 0.07, f === 0 || f === rows ? 0.26 : 0.17, 0.004, 'k' + (s < 0 ? 't' : 'b')); }
  }
  for (const s of [-1, 1]) for (let f = 0; f <= rows; f++) { m.room = none; m.paint(f === rows ? '#9fb5b0' : '#467984', KIND.STONE, 0.35); m.box(s * (W - 0.125 + 0.03), GROUND + f * FLOOR, 0.08, 0.31, 0.14, f === 0 || f === rows ? 0.26 : 0.17, 0.006, 'k'); }

  /* ---------- the roof ---------- */

  m.room = none;
  wall(none, -W, top, W, top + ROOF - 0.1, dark);
  m.paint('#9fb5b0', KIND.STONE, 0.35); m.box(0, top + ROOF - 0.06, 0.02, W * 2 + 0.16, 0.12, 0.34, 0.012);
  const y = top + ROOF;
  const hut = W * 0.42;
  m.paint(dark, KIND.PANEL, 0.2); m.box(hut, y + 0.42, -2.6, 3.0, 1.1, 1.6, 0.02); m.paint('#467984', KIND.STONE, 0.3); m.box(hut, y + 0.99, -2.6, 3.2, 0.08, 1.8, 0.01);
  m.paint('#ffdca0', KIND.GLOW, 0, 90); m.box(hut - 0.7, y + 0.66, -1.78, 0.16, 0.08, 0.04, 0.004);
  m.paint('#6f8b8c', KIND.STONE, 0.4); for (const [x, k] of [[-W * 0.5, 1], [-W * 0.38, 0.8], [-W * 0.7, 0.7]]) { m.lathe(x, y - 0.2, -2.2, [[0.2 * k, 0], [0.2 * k, 0.62 * k], [0.3 * k, 0.66 * k], [0.3 * k, 0.8 * k], [0, 0.95 * k]], 18); }
  m.paint('#16323a', KIND.STONE, 0.3); m.tube([[hut + 1.9, y - 0.1, -2], [hut + 1.9, y + 2.1, -2]], 0.03, 6); for (const q of [0.5, 0.85, 1.2]) m.tube([[hut + 1.9 - 0.42 + q * 0.18, y + 2.4 - q * 0.6, -2], [hut + 1.9 + 0.42 - q * 0.18, y + 2.4 - q * 0.6, -2]], 0.018, 6);

  /* ---------- the ground floor ---------- */

  const a = (tall ? 1.45 : 3.4) * BAY, H = 2.56;
  for (let k = 0; k < cols; k++) if (!at(k, 0)) { const x0 = Math.max(edge(k), -W), x1 = edge(k + 1); if (x1 <= -a || x0 >= a) wall(none, x0, 0, x1, GROUND, dark); else { wall(hall, x0, 0, Math.max(x0, -a), GROUND, dark); wall(hall, Math.min(x1, a), 0, x1, GROUND, dark); } }
  for (const s of [-1, 1]) wall(none, s < 0 ? -W : edge(cols), 0, s < 0 ? edge(0) : W, GROUND, dark);
  wall(hall, -a, H, a, GROUND, dark);
  m.room = none; m.paint(stone, KIND.STONE, 0.25); for (const [x0, x1] of [[-W, -a], [a, W]]) m.box((x0 + x1) / 2, 0.11, 0.04, x1 - x0, 0.22, 0.1, 0.01, 'kb');
  m.room = hall;
  m.paint('#cfdad4', KIND.REVEAL, 0.1); m.sheet([-a, 0, 0], [0, 0, -T], [0, H, 0]); m.sheet([a, 0, -T], [0, 0, T], [0, H, 0]); m.sheet([-a, H, -T], [a * 2, 0, 0], [0, 0, T]);
  m.paint(metal, KIND.FRAME, 0.5);
  const n = Math.round((a * 2) / 1.05), step = (a * 2) / n;
  for (let k = 0; k <= n; k++) m.box(-a + k * step, H / 2, IN, 0.055, H, 0.08, 0.006, 'k');
  m.box(0, H - 0.03, IN, a * 2, 0.06, 0.08, 0.006, 'k'); m.box(0, 0.04, IN, a * 2, 0.08, 0.08, 0.006, 'k'); m.box(0, 2.08, IN, a * 2, 0.045, 0.07, 0.006, 'k');
  m.paint('#d5dfdb', KIND.FRAME, 0.7); for (const s of [-1, 1]) m.tube([[s * 0.09 + (n % 2 ? step / 2 : 0), 0.8, IN + 0.09], [s * 0.09 + (n % 2 ? step / 2 : 0), 1.35, IN + 0.09]], 0.013, 8);
  // the roof over the door, with a light under it and the name on it
  const door = n % 2 ? step / 2 : 0, wide = 4.7;
  m.paint('#27525c', KIND.STONE, 0.35); m.box(door, 2.66, 0.62, wide, 0.13, 1.24, 0.012);
  m.paint('#ffdfa8', KIND.GLOW, 0, 150); m.box(door, 2.588, 0.66, wide - 0.5, 0.014, 0.1, 0.002);
  m.paint('#ffffff', KIND.SIGN); m.sheet([door - 2.15, 2.735, 1.12], [4.3, 0, 0], [0, 0.43, 0]);
  if (tall) { // the gate for deliveries
    const x = edge(6) + BAY / 2, w2 = 1.05;
    m.room = none; m.paint('#5e7f82', KIND.STONE, 0.35); for (let k = 0; k < 17; k++) m.box(x, 0.1 + k * 0.132, 0.02, w2 * 2, 0.118, 0.05, 0.012, 'k'); m.paint(metal, KIND.FRAME, 0.4); for (const s of [-1, 1]) m.box(x + s * (w2 + 0.04), 1.17, 0.03, 0.08, 2.34, 0.1, 0.01, 'k'); m.box(x, 2.36, 0.03, w2 * 2 + 0.16, 0.1, 0.1, 0.01, 'k');
    m.paint('#ffdca0', KIND.GLOW, 0, 130); m.box(x, 2.58, 0.09, 0.3, 0.07, 0.09, 0.01); m.paint('#f2f4ee', KIND.STONE, 0.1); m.box(x, 1.38, 0.05, 0.62, 0.2, 0.012, 0.004, 'k');
  }

  /* ---------- the street ---------- */

  m.room = none;
  m.paint('#6d8386', KIND.SLABS, 0.3); m.sheet([-70, 0, 2.7], [140, 0, 0], [0, 0, -2.9], 140, 2.9);
  m.paint('#8a9c9b', KIND.STONE, 0.2); m.box(0, -0.06, 2.76, 140, 0.12, 0.14, 0.012, 'kb');
  m.paint('#3a4a50', KIND.ROAD, 0.3); m.sheet([-70, -0.12, 24], [140, 0, 0], [0, 0, -21.2], 140, 21);
  const planter = (x, z, size) => {
    m.paint('#27525c', KIND.STONE, 0.3); m.box(x, 0.2, z, 0.52, 0.4, 0.52, 0.02);
    m.paint('#4a3a2c', KIND.BARK, 0.05); m.tube([[x, 0.38, z], [x + 0.02, 0.9, z], [x - 0.01, 1.1 * size, z]], 0.026, 7, 3);
    m.paint('#3d6b52', KIND.LEAF, 0.2);
    for (let k = 0; k < 190; k++) { const q = 2.399 * k, v = 1 - (2 * (k + 0.5)) / 190, l = Math.sqrt(1 - v * v), R = 0.42 * size * (0.86 + 0.26 * r()), px = x + Math.cos(q) * l * R, py = 1.32 * size + v * R * 1.12, pz = z + Math.sin(q) * l * R, s = 0.055 + r() * 0.03, t = r() * TAU, ux = Math.cos(t) * s, uy = Math.sin(t) * s; m.paint(['#3d6b52', '#4d7d5c', '#2f5a48', '#5d8c62'][k % 4], KIND.LEAF, 0.2); const nx = Math.cos(q) * l, nz = Math.sin(q) * l, c = [m.v(px - ux, py - uy, pz, nx, v, nz, 0, 0), m.v(px + uy * 0.5, py - ux * 0.5, pz + s * 0.4, nx, v, nz, 0.5, 0), m.v(px + ux, py + uy, pz, nx, v, nz, 1, 0), m.v(px - uy * 0.5, py + ux * 0.5, pz + s * 0.2, nx, v, nz, 0.5, 1)]; m.four(...c); m.four(c[3], c[2], c[1], c[0]); }
  };
  for (const s of [-1, 1]) planter(door + s * 2.75, 0.78, 1.0 + s * 0.05);
  // a bicycle against the wall
  const bx = tall ? edge(1) + 0.15 : -a - 1.3, bz = 0.5;
  m.paint('#c9d6d2', KIND.STONE, 0.5);
  for (const s of [-1, 1]) { const ring = []; for (let k = 0; k <= 26; k++) ring.push([bx + s * 0.52 + Math.cos((k / 26) * TAU) * 0.33, 0.34 + Math.sin((k / 26) * TAU) * 0.33, bz]); m.paint('#17252b', KIND.STONE, 0.3); m.tube(ring, 0.016, 6); m.paint('#9fb5b0', KIND.STONE, 0.5); for (let k = 0; k < 9; k++) m.tube([[bx + s * 0.52, 0.34, bz], [bx + s * 0.52 + Math.cos(k * 0.698) * 0.32, 0.34 + Math.sin(k * 0.698) * 0.32, bz]], 0.0028, 4); }
  m.paint('#c2a552', KIND.STONE, 0.6);
  for (const [p, q] of [[[-0.52, 0.34], [-0.13, 0.3]], [[-0.52, 0.34], [-0.2, 0.78]], [[-0.13, 0.3], [-0.2, 0.82]], [[-0.13, 0.3], [0.36, 0.74]], [[-0.19, 0.74], [0.35, 0.8]], [[0.52, 0.34], [0.34, 0.9]]]) m.tube([[bx + p[0], p[1], bz], [bx + q[0], q[1], bz]], 0.017, 7);
  m.paint('#17252b', KIND.STONE, 0.4); m.box(bx - 0.21, 0.85, bz, 0.24, 0.045, 0.12, 0.018); m.tube([[bx + 0.34, 0.9, bz], [bx + 0.36, 0.99, bz]], 0.013, 6); m.tube([[bx + 0.3, 1.0, bz + 0.25], [bx + 0.38, 0.99, bz], [bx + 0.3, 1.0, bz - 0.25]], 0.013, 6, 4);

  // the houses next door: dark, with a light here and there
  for (const s of [-1, 1]) {
    const x0 = W + (s > 0 ? 1.7 : 1.4), wide2 = 13, high = s > 0 ? 8.7 : 11.2, mid = s * (x0 + wide2 / 2);
    m.room = none; m.paint('#1d3c45', KIND.PANEL, 0.2); m.box(mid, high / 2, -2.4, wide2, high, 4.6, 0.01, 'kb');
    m.paint('#2b5560', KIND.STONE, 0.3); m.box(mid, high, -2.3, wide2 + 0.3, 0.2, 4.9, 0.01);
    for (let f = 0; f < Math.floor(high / 2.6); f++) for (let k = 0; k < 7; k++) { const x = s * (x0 + 1.2 + k * 1.78), y2 = 1.45 + f * 2.6, on = r(); m.paint('#0d2027', KIND.FRAME, 0.5); m.box(x, y2, -0.09, 1.02, 1.5, 0.06, 0.006, 'k'); m.paint(on > 0.72 ? '#ffc983' : on > 0.62 ? '#cfe6e2' : '#173038', on > 0.62 ? KIND.GLOW : KIND.FRAME, 0.7, on > 0.62 ? 10 + Math.floor(r() * 22) : 0); m.sheet([x - 0.45, y2 - 0.69, -0.055], [0.9, 0, 0], [0, 1.38, 0]); m.paint('#2b5560', KIND.STONE, 0.3); m.box(x, y2 - 0.8, -0.05, 1.12, 0.07, 0.16, 0.006, 'k'); }
  }
}

// The panes, drawn last because one sees through them
export function buildGlass(m, plan, hinge, hall) {
  const b = 0.05;
  m.paint('#ffffff', 0, 0);
  for (const w of plan.windows) {
    const s = hinge[w.i], cut = w.x + s * (X - LEAF), x0 = s > 0 ? w.x - X + b : cut + b / 2, x1 = s > 0 ? cut - b / 2 : w.x + X - b, H = PANE.h - b * 2, l = LEAF - b * 1.5;
    m.room = w.i;
    m.sheet([x0, w.y - H / 2, IN], [x1 - x0, 0, 0], [0, H, 0]);
    m.bone = SASH; if (s > 0) m.sheet([l - 0.036, -H / 2 + 0.036, 0.01], [-(l - 0.072), 0, 0], [0, H - 0.072, 0]); else m.sheet([0.036, -H / 2 + 0.036, 0.01], [l - 0.072, 0, 0], [0, H - 0.072, 0]); m.bone = 255;
  }
  const a = (plan.tall ? 1.45 : 3.4) * BAY, H = 2.56, n = Math.round((a * 2) / 1.05), step = (a * 2) / n;
  m.room = hall;
  for (let k = 0; k < n; k++) m.sheet([-a + k * step + 0.03, 0.08, IN], [step - 0.06, 0, 0], [0, H - 0.14, 0]);
}

// The hall behind the doors
export function buildHall(m, plan) {
  const a = (plan.tall ? 1.45 : 3.4) * BAY, H = 2.62, b = -4.6, r = rng(5), door = Math.round((a * 2) / 1.05) % 2 ? a / Math.round((a * 2) / 1.05) : 0;
  m.paint('#dcc9a2', KIND.WALL, 0.05, 3); m.sheet([-a, 0, b], [a * 2, 0, 0], [0, H, 0], a * 2, H);
  m.paint('#c7d2c6', KIND.WALL, 0.05); m.sheet([-a, 0, -T], [0, 0, b + T], [0, H, 0], -b, H); m.sheet([a, 0, b], [0, 0, -T - b], [0, H, 0], -b, H);
  m.paint('#efe9da', 0, 0.05); m.sheet([-a, H, b], [a * 2, 0, 0], [0, 0, -T - b]);
  m.paint('#b7b2a0', KIND.FLOOR, 0.5); m.sheet([-a, 0.002, -T], [a * 2, 0, 0], [0, 0, b + T], a * 2, -b);
  const walls = m.indices;
  // two lifts, a counter, a bench, plants, three lamps
  for (const x of [-0.62, 0.62]) { m.paint('#8fa3a0', KIND.METAL, 0.6); m.box(door + x, 1.06, b + 0.03, 1.06, 2.12, 0.05, 0.006, 'kb'); m.paint('#c3ccc8', KIND.METAL, 0.6); for (const s of [-1, 1]) m.box(door + x + s * 0.22, 1.02, b + 0.06, 0.43, 2.0, 0.03, 0.006, 'kb'); m.paint('#a6fff0', KIND.LED, 0, 3); m.box(door + x, 2.22, b + 0.03, 0.12, 0.05, 0.02, 0.002, 'k'); }
  const cx = -a * 0.56;
  m.paint('#27525c', 0, 0.3); m.box(cx, 0.53, -3.0, 2.0, 1.06, 0.5, 0.02); m.paint('#d2b184', KIND.WOOD, 0.35); m.box(cx, 1.08, -2.98, 2.14, 0.05, 0.62, 0.01); m.paint('#1a272c', 0, 0.4); m.box(cx + 0.4, 1.32, -3.05, 0.5, 0.32, 0.03, 0.008);
  const sx = a * 0.6; m.paint('#4f7674', KIND.CLOTH, 0.1); m.box(sx, 0.3, -3.6, 1.9, 0.28, 0.75, 0.07); m.box(sx, 0.62, -3.92, 1.9, 0.62, 0.2, 0.08); m.paint('#c2a552', KIND.CLOTH, 0.1); m.box(sx - 0.6, 0.56, -3.68, 0.4, 0.34, 0.14, 0.06);
  for (const x of [cx, door, sx]) { m.paint('#22363d', 0, 0.3); m.tube([[x, H, -2.4], [x, 2.02, -2.4]], 0.006, 6); m.paint('#fff0d2', KIND.GLOW); m.ball(x, 1.92, -2.4, 0.13, 22); }
  m.paint('#5f7f80', 0, 0.3); m.lathe(a - 0.55, 0, -1.2, [[0, 0], [0.18, 0], [0.24, 0.42], [0.21, 0.42], [0.2, 0.38], [0, 0.37]], 18);
  m.paint('#4d8052', KIND.LEAF, 0.3); for (let k = 0; k < 16; k++) { const q = k * 2.4, l = 0.5 + r() * 0.6, x = a - 0.55, z = -1.2, o = 0.18 + r() * 0.3; for (const back of [false, true]) m.skin(4, 6, (u, v) => { const w = Math.sin(Math.min(1, v * 1.02) * Math.PI) * 0.07, e = (u - 0.5) * 2; return [x + Math.cos(q) * (o * v) - Math.sin(q) * w * e, 0.4 + l * v - 0.12 * v * v, z + Math.sin(q) * (o * v) + Math.cos(q) * w * e]; }, false, back); }
  return { walls, half: a, high: H, back: b, lamp: [door, 1.95, -2.2] };
}
