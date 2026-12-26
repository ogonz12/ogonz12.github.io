// Where everything is on the wall, for any window. Only arithmetic: no page, no graphics.
//
// The unit is a CSS pixel; on a very large window it is more than one, see scaleOf(). The origin is the middle of the big
// door, x runs to the right, y up and z towards the viewer; z = 0 is the face of the wall.
import { clamp, rng } from '../../core.js';
import { WHEEL } from './shapes.js';

export const MINE = 'MAIL';
// Every door is an account of the same person. The first ones are the closest to the big door.
export const NAMES = ['BANK', 'PHOTOS', 'WORK', 'SCHOOL', 'CLOUD', 'PHONE', 'TAXES', 'SHOP', 'HEALTH', 'MUSIC', 'CHAT', 'TRAVEL', 'GAMES', 'RENT', 'MAPS', 'POWER', 'GYM', 'TICKETS', 'LIBRARY', 'WATER', 'VIDEO', 'PARKING', 'NEWS', 'BIKE', 'CAR', 'CLUB', 'TRAINS'];
const GREEN = ['PHOTOS', 'SCHOOL', 'MAPS', 'RENT', 'HEALTH', 'VIDEO', 'TICKETS'];
export const MOST = 40;                       // the longest password that fits
const SLIM = 0.55, FAT = 0.88;                // how wide a wheel may be, in radii

/* ---------- the wheels of the big lock ---------- */

// n wheels with letters as large as they get in w x h, in one row or more. In several rows the wheels may sit so deep in their
// slot that nothing is left of the letters above and below: then the ones that count are much larger. A letter that is large
// already does not gain much from being larger still, and one row of drums is the better sight.
// Returns { R, w, rows: [how many in each], high: one row with the plate around it, edge, open: how far round a wheel shows }
export function wheelsIn(n, w, h, rim, gap) {
  const large = clamp(w * 0.07, 25, 38); let best = null;
  for (let r = 1; r <= Math.min(n, 5); r++) for (const [open, much] of r > 1 ? [[WHEEL.open, 1], [0.5, 0.86]] : [[WHEEL.open, 1]]) {
    const edge = r > 1 ? Math.max(6, rim * 0.68) : rim, most = Math.ceil(n / r), tall = ((h - (r - 1) * gap) / r - 2 * edge) / 2 / Math.sin(open) - 1.5, wide = (w - 2 * edge) / most;
    if (tall < 6) continue;
    const R = Math.min(tall, wide / SLIM), fat = Math.min(wide, R * FAT);
    const letter = Math.min(R * Math.PI / 4, (fat - 2 * (WHEEL.rim + WHEEL.step) * R * clamp(fat / (R * FAT), 0.62, 1)) / 0.66), good = (Math.min(letter, large) + Math.max(0, letter - large) * 0.3) * much * (1 - 0.06 * (r - 1));
    if (!best || good > best.good) best = { R, w: fat, high: 2 * (R * Math.sin(open) + 1.5 + edge), n: r, most, edge, open, good };
  }
  const rows = []; let left = n;
  for (let i = best.n; i > 0; i--) { const k = Math.ceil(left / i); rows.push(k); left -= k; }
  return { ...best, rows };
}

/* ---------- the doors ---------- */

// How far away the viewer stands
export const farOf = (W, phone) => Math.max(phone ? 900 : 1400, W * 1.2);

// On a large screen the wall comes closer instead of getting more doors
export const scaleOf = (W, H) => Math.max(1, Math.min(W / 1760, H / 980));

// W and H in units. S: how many pixels a unit is
export function layout(W, H, S = 1) {
  const low = H < 560, phone = !low && W < 600, pane = !low && !phone && W < 900, mode = low ? 'low' : phone ? 'phone' : pane ? 'pane' : 'desk';
  const g = { low: 12, phone: 9, pane: 14, desk: 16 }[mode], head = (low ? 50 : 74) / S, panel = { low: 92, phone: 262, pane: 250, desk: 236 }[mode] / S;
  const mw = low ? Math.min(W - 24, 780) : phone ? W - 16 : pane ? Math.min(W - 48, 790) : clamp(W * 0.635, 620, 1120);
  const mh = low ? clamp(H - head - panel - 3 * g, 112, 220) : phone ? clamp(H * 0.245, 184, 222) : pane ? clamp(H * 0.3, 230, 336) : clamp(H * 0.372, 250, Math.min(410, mw / 2.25));
  const cols = Math.max(2, Math.round((mw + g) / ({ low: 236, phone: 168, pane: 250, desk: 290 }[mode] + g))), cw = (mw - (cols - 1) * g) / cols, side = (mh - g) / 2;
  // rows above the big door, up to the blank header where the name of the game stands
  const room = H - panel - head - mh - 3 * g - (phone ? 56 : 88), up = low ? 0 : Math.max(1, Math.round((room + g) / (side + g))), th = up ? clamp((room - (up - 1) * g) / up, phone ? 74 : 84, side * 1.12) : 0;
  const y0 = head + g + up * (th + g) + mh / 2; // where the middle of the big door is on the screen
  const main = { x: 0, y: 0, w: mw, h: mh, name: MINE, main: true };

  // The camera stands to the right of the middle, so it sees more of the wall on the left. Where the note takes room above the
  // card the wall moves up, so there is more of it below
  const doors = [main], xs = [], seen = { x0: -W / 2 * (1 + 0.46 * W / 2 / farOf(W, phone)) - 8, x1: W / 2 + 8, y0: -(H - y0) - 40 - (phone ? 130 : pane ? 90 : 0), y1: y0 + 30 };
  for (let i = 0, x = -mw / 2 + cw / 2; i < cols; i++, x += cw + g) xs.push(x);
  const wings = [];
  for (let x = mw / 2 + g + cw / 2, far = Math.max(seen.x1, -seen.x0); x - cw / 2 < far; x += cw + g) { if (x - cw / 2 < seen.x1) wings.push(x); if (cw / 2 - x > seen.x0) wings.push(-x); }
  for (let i = 1; i <= up; i++) for (const x of [...xs, ...wings]) doors.push({ x, y: mh / 2 + g + th / 2 + (i - 1) * (th + g), w: cw, h: th });
  for (const x of wings) for (const s of [1, -1]) doors.push({ x, y: s * (side + g) / 2, w: cw, h: side });
  for (let y = -mh / 2 - g - side / 2; y + side / 2 > seen.y0; y -= side + g) for (const x of [...xs, ...wings]) doors.push({ x, y, w: cw, h: side });

  // names, and the order in which they open: from the big door outwards
  const r = rng(11), far = (d) => Math.hypot(Math.max(0, Math.abs(d.x) - mw / 2 + cw / 2) * 1.1, Math.max(0, Math.abs(d.y) - mh / 2 + side / 2) * (d.y > 0 ? 1 : 1.25)) + Math.abs(d.x) * 0.12 + (Math.abs(d.x) + d.w * 0.35 > W / 2 ? 400 : 0);
  doors.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0) || far(a) - far(b));
  doors.forEach((d, i) => { d.i = i; d.name ??= NAMES[(i - 1) % NAMES.length]; d.far = d.main ? 0 : far(d); d.dice = [r(), r(), r(), r(), r()]; });
  return { W, H, mode, low, phone, g, head, y0, main, doors, seen, top: mh / 2 + up * (th + g) + g, small: { w: cw, h: side } };
}

/* ---------- what a door is made of ---------- */

// What the shader makes of a part
export const LOOK = { wall: 0, enamel: 1, plate: 2, turned: 3, screw: 4, barrel: 5, name: 6, glass: 7, back: 8, grip: 9, well: 10, paper: 11 };
const STEEL = [0.80, 0.79, 0.77], DARKER = [0.60, 0.595, 0.585];
// Sand, in the shades that one batch of paint has, and a few doors that somebody painted in sea green
const SAND = [[0.800, 0.690, 0.540], [0.775, 0.655, 0.500], [0.822, 0.735, 0.605], [0.760, 0.640, 0.485]], SEA = [[0.300, 0.455, 0.420], [0.340, 0.490, 0.440]];
export const SLIT = 1.7;                       // between a door and the wall
export const faceOf = (d, phone) => (d.main ? 13 : 9) * (phone ? 0.68 : 1); // how far a door stands out of it

// The big door: where the name plate, the lock and the knob go.
export function inside(d, phone) {
  const { w, h, main } = d;
  if (main) {
    const pad = clamp(h * 0.076, 11, 28), knob = phone ? 15 : clamp(h * 0.112, 18, 40), strip = phone ? 2 * knob : clamp(h * 0.104, 20, 36), gap = clamp(h * 0.052, 7, 18), edge = clamp(h * 0.058, 9, 22);
    const area = { h: h - 2 * pad - strip - gap, y: -h / 2 + pad + (h - 2 * pad - strip - gap) / 2, x0: -w / 2 + pad, x1: w / 2 - pad - (phone ? 0 : 2 * knob + gap) };
    return { pad, strip, edge, area, name: { x: -w / 2 + pad, y: h / 2 - pad - strip / 2, h: phone ? 22 : strip }, knob: { x: w / 2 - pad - knob, y: phone ? h / 2 - pad - strip / 2 : area.y, r: knob } };
  }
  const pad = clamp(h * 0.115, 9, 18), knob = clamp(Math.min(h * 0.17, w * 0.095), 11, 25), nh = clamp(h * 0.17, 15, 26), lh = clamp(h * 0.36, 26, 58);
  const x1 = w / 2 - pad - 2 * knob - pad * 0.9, x0 = -w / 2 + pad, lw = Math.min(x1 - x0, lh * 4.4), ly = -h / 2 + pad + lh / 2;
  return { pad, name: { x: x0, y: h / 2 - pad - nh / 2, h: nh }, lock: { x: x0 + lw / 2, y: ly, w: lw, h: lh, edge: clamp(lh * 0.14, 3.5, 8) }, knob: { x: w / 2 - pad - knob, y: ly * 0.45, r: knob } };
}

// Fills the lists of parts: slab, frame, disc, and inner for what nobody sees before a door is open. Each takes one row of
// numbers. letters: from letters.js
export function build(plan, letters, { slab, frame, disc, inner }) {
  const { g, doors, phone, seen } = plan, fine = phone ? 0.72 : 1;
  // position, size, edge and what it is. cut: a cut edge, not a round one. latch: turns with the knob. flip: faces the inside
  const put = (to, { x, y, z = 0, high, w, h, r = 0, edge = 1, hole = [0, 0, 0, 0], door = -1, look, turn = 0, cut = 0, latch = 0, flip = 0, tint = STEEL, rough = 0.3 }) => to([x, y, z, high, w / 2, h / 2, r, edge, ...hole, door, look, turn, cut + 2 * latch + 4 * flip, ...tint, rough]);

  // the header, and the wall beyond the last doors
  const last = Math.min(...doors.map((d) => d.y - d.h / 2)) - g / 2;
  for (const y of [plan.top - g / 2 + 300 - 0.4, last - 300 + 0.4]) put(slab, { x: 0, y, z: 0, high: 30, w: (seen.x1 - seen.x0) * 1.4, h: 600, look: LOOK.wall, edge: 0.01, tint: SAND[2], rough: 0.5 });
  for (const d of doors) {
    const { x, y, w, h, i, main, dice } = d, R = main ? (phone ? 13 : 17) : (phone ? 8 : 11), s = inside(d, phone), tone = main ? SAND[0] : GREEN.includes(d.name) ? SEA[Math.floor(dice[0] * 2)] : SAND[Math.floor(dice[0] * SAND.length)], tint = tone.map((c) => c * (0.97 + 0.06 * dice[1]));
    const on = { door: i }, at = (o) => ({ ...on, ...o, x: x + o.x, y: y + o.y });
    // the wall around it
    put(frame, { x, y, z: 0, high: 60, w: w + g + 0.8, h: h + g + 0.8, edge: 0.01, hole: [w / 2 + SLIT, h / 2 + SLIT, R + SLIT, 1.6 * fine], look: LOOK.wall, turn: i, tint: SAND[2], rough: 0.5 });
    // the mail in it, for the day when somebody gets it open
    for (let k = 0; k < 3; k++) {
      const eh = h * [0.74, 0.62, 0.50][k] * (0.94 + 0.12 * dice[k + 2]), ew = Math.min(w * 0.66, eh * 1.62), room = (w - ew) / 2 - 8;
      put(inner, { x: x + (main ? room * [0.95, 0.55, 0.8][k] : room * (dice[(k * 2 + 1) % 5] * 2 - 1)), y: y - h / 2 + eh / 2 + 3, z: (main ? -112 : -66) + k * (main ? 30 : 18), high: 2.5, w: ew, h: eh, r: 1.5, edge: 0.6, hole: [(dice[(k + 3) % 5] - 0.5) * 0.10, (i + k) % 2, 0, 0], look: LOOK.paper, turn: i });
    }
    // the leaf: enamelled steel with a pressed line around it, and a plain back
    const face = faceOf(d, phone), thick = main ? 24 : 16;
    put(slab, at({ x: 0, y: 0, z: face, high: thick, w, h, r: R, edge: main ? 6.5 * fine : 5 * fine, look: LOOK.enamel, tint, rough: 0.28 }));
    put(inner, at({ x: 0, y: 0, z: face - thick, high: 0, w: w - 2, h: h - 2, r: R, edge: 1, look: LOOK.back, tint, rough: 0.5, flip: 1 }));
    // hinges
    const hh = main ? clamp(h * 0.105, 17, 34) : clamp(h * 0.12, 9, 17), hr = (main ? 5.2 : 3.8) * fine;
    for (const t of main && !phone ? [0.33, 0, -0.33] : [0.29, -0.29]) put(slab, { x: x - w / 2 - SLIT / 2 - hr * 0.35, y: y + h * t, z: face + hr * 0.9, high: hr * 3, w: hr * 2, h: hh * 2, r: hr * 0.5, edge: hr, look: LOOK.barrel, tint: STEEL, rough: 0.26 });
    // the name
    const name = letters.plates[d.name], k = s.name.h * (main ? 0.64 : 0.68) / 24, nw = name.w * k + s.name.h * 1.05;
    put(slab, at({ x: s.name.x + nw / 2, y: s.name.y, z: face + (main ? 2.4 : 1.7) * fine, high: 4, w: nw, h: s.name.h, r: s.name.h * 0.2, edge: 1.1 * fine, cut: 1, look: LOOK.name, hole: [name.u, name.v, 1 / k, name.w], tint: STEEL, rough: 0.3 }));
    // the knob: a rose, a turned disc and a grip across it
    const { x: kx, y: ky, r: kr } = s.knob;
    put(disc, at({ x: kx, y: ky, z: face + 2.2 * fine, high: 5, w: 2 * kr, h: 2 * kr, r: kr, edge: 1.5 * fine, cut: 1, look: LOOK.turned, tint: DARKER, rough: 0.3 }));
    put(disc, at({ x: kx, y: ky, z: face + 2.2 * fine + kr * 0.3, high: kr * 0.3 + 1, w: 1.52 * kr, h: 1.52 * kr, r: 0.76 * kr, edge: 1.8 * fine, cut: 1, look: LOOK.turned, tint: STEEL, rough: 0.24, latch: 1 }));
    put(slab, at({ x: kx, y: ky, z: face + 2.2 * fine + kr * 0.68, high: kr * 0.4, w: 0.4 * kr, h: 1.4 * kr, r: 0.19 * kr, edge: 0.13 * kr, look: LOOK.grip, tint: STEEL, rough: 0.22, latch: 1 }));
    // the small lock
    if (!main) {
      const { lock } = s, e = lock.edge;
      put(frame, at({ x: lock.x, y: lock.y, z: face + 2 * fine, high: 6, w: lock.w, h: lock.h, r: 5 * fine, edge: 1.2 * fine, cut: 1, hole: [lock.w / 2 - e, lock.h / 2 - e, 2, 1], look: LOOK.plate, tint: STEEL, rough: 0.3 }));
    }
  }
  // screws where four doors meet
  const done = new Set();
  for (const d of doors) for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = d.x + sx * (d.w + g) / 2, y = d.y + sy * (d.h + g) / 2, key = `${Math.round(x)},${Math.round(y)}`;
    if (done.has(key) || y > plan.top) continue;
    done.add(key);
    const q = g * 0.27;
    put(slab, { x, y, z: 1.3 * fine, high: 3, w: 2 * q, h: 2 * q, r: q, edge: 1.1 * fine, look: LOOK.screw, turn: (Math.sin(x * 12.9 + y * 78.2) * 43758.5) % 3.1, tint: STEEL, rough: 0.26 });
  }
}
