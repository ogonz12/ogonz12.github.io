// What stands in the rooms. Every room is put together from the job of the person who works there and a few throws of the dice.
import { rng, lerp } from '../../core.js';
import { KIND } from './looks.js';
import { PANE } from './plan.js';
import { buildPerson, createActor, dressed } from './people.js';

export const DEPTH = 0.3; // how thick the outer wall is
const HALF = 1.17, HIGH = 2.12, BACK = 3.05;

const WALLS = [['#e7d3ab', '#c9ad7c'], ['#b4c9ac', '#7f9a78'], ['#dcc69c', '#8c7a5c'], ['#9cc0c3', '#5f8b90'], ['#ece4d2', '#4f7674'], ['#b9a7c6', '#77678a'], ['#e2c37a', '#b08f4a'], ['#7ba2a6', '#41666c'], ['#e6ddcf', '#a18a6c'], ['#a6bd90', '#64805c'], ['#e9d3b4', '#3f6a72'], ['#a5b6d6', '#6c7da0'], ['#5c8a91', '#365a62'], ['#cfd9e0', '#8397a6']];
const WOODS = ['#a97f52', '#8a6239', '#c39c69', '#6d4c30', '#b88f63', '#d2b184'];
const FLOORS = ['#8f6f4c', '#6f5a44', '#a4855c', '#5f6b6a', '#7d7466'];
const BOOKS = ['#2f5d6b', '#c9b26a', '#e6e0cf', '#5b7d63', '#6d5f8d', '#8fb0b8', '#3a4b63', '#b7a789', '#7d8f56', '#d8cba8', '#4b6f7f'];
const GREEN = ['#4d8052', '#3c6b49', '#6d9a5c', '#2f5a45', '#7fa36a'];
const TAU = Math.PI * 2;

const has = (job, ...words) => words.some((w) => job.toLowerCase().includes(w));

/* ---------- things ---------- */

function books(m, r, x, y, z, w, h, d) {
  for (let at = 0; at < w - 0.02;) {
    if (r() < 0.12) { at += 0.03 + r() * 0.06; continue; }
    const t = 0.018 + r() * 0.03, H = h * (0.68 + r() * 0.3), D = d * (0.7 + r() * 0.25);
    if (at + t > w) break;
    m.paint(BOOKS[Math.floor(r() * BOOKS.length)], 0, 0.12);
    m.box(x + at + t / 2, y + H / 2, z + (d - D) / 2, t - 0.002, H, D, 0.003, 'bk');
    at += t;
  }
}
function binders(m, r, x, y, z, w, h, d) {
  const color = BOOKS[Math.floor(r() * BOOKS.length)];
  for (let at = 0; at + 0.068 < w; at += 0.07) { m.paint(color, 0, 0.12); m.box(x + at + 0.034, y + h * 0.42, z, 0.064, h * 0.84, d * 0.9, 0.004, 'bk'); m.paint('#f1ecdf', 0, 0.05); m.box(x + at + 0.034, y + h * 0.52, z + d * 0.45, 0.04, 0.09, 0.004, 0, 'kblrtb'); }
}
function parcels(m, r, x, y, z, w, h, d) {
  let at = 0;
  while (at < w - 0.12) { const W = Math.min(w - at, 0.16 + r() * 0.2), H = h * (0.45 + r() * 0.45); m.paint(['#b9915f', '#c7a274', '#a98253'][Math.floor(r() * 3)], 0, 0.04); m.box(x + at + W / 2, y + H / 2, z, W - 0.02, H, d * 0.86, 0.004, 'bk'); m.paint('#e6dcc0', 0, 0.2); m.box(x + at + W / 2, y + H / 2, z + d * 0.43, 0.035, H, 0.003, 0, 'kblrtb'); at += W; }
}
function shelf(m, r, x, z, w, h, boards, wood, fill) {
  m.paint(wood, KIND.WOOD, 0.14);
  const d = 0.28, t = 0.022;
  for (const s of [-1, 1]) m.box(x + (s * (w - t)) / 2, h / 2, z, t, h, d, 0.003);
  m.box(x, h / 2, z - d / 2 + 0.006, w, h, 0.01, 0, 'k');
  for (let k = 0; k <= boards; k++) { m.paint(wood, KIND.WOOD, 0.14); const y = (k / boards) * (h - t) + t / 2; m.box(x, y, z, w - 0.01, t, d, 0.003, 'k'); if (k < boards) fill[Math.floor(r() * fill.length)](m, r, x - w / 2 + 0.03, y + t / 2, z, w - 0.06, h / boards - t - 0.01, d - 0.04); }
}
function board(m, x, y, z, w, wood, fn) { m.paint(wood, KIND.WOOD, 0.14); m.box(x, y, z, w, 0.026, 0.2, 0.004); fn(x - w / 2 + 0.03, y + 0.013, z, w - 0.06); }

function plant(m, r, x, y, z, size, kind) {
  const pot = ['#d9d2c0', '#5f7f80', '#c2ab7f', '#3f5560'][Math.floor(r() * 4)], P = size * 0.17;
  m.paint(pot, 0, 0.25);
  m.lathe(x, y, z, [[0, 0], [P * 0.72, 0], [P * 0.78, 0.01], [P, P * 1.7], [P * 0.9, P * 1.7], [P * 0.86, P * 1.45], [0, P * 1.42]], 16);
  const top = y + P * 1.5, green = GREEN[Math.floor(r() * GREEN.length)];
  const leaf = (from, to, wide, droop, n = 6) => { // a blade along a bent line, folded a little in the middle
    const side = [to[2] - from[2], 0, from[0] - to[0]], l = Math.hypot(side[0], side[2]) || 1, sx = side[0] / l, sz = side[2] / l;
    for (const back of [false, true]) m.skin(4, n, (u, v) => { const k = Math.sin(Math.min(1, v * 1.02) * Math.PI) ** 0.75 * wide, a = (u - 0.5) * 2, up = Math.abs(a) * k * 0.35; return [lerp(from[0], to[0], v) + sx * a * k, lerp(from[1], to[1], v) + Math.sin(v * Math.PI) * droop + up, lerp(from[2], to[2], v) + sz * a * k]; }, false, back);
  };
  m.paint(green, KIND.LEAF, 0.35);
  if (kind === 'blades') for (let k = 0; k < 9; k++) { const a = r() * TAU, s = size * (0.55 + r() * 0.4), lean = 0.06 + r() * 0.16; leaf([x + Math.cos(a) * P * 0.4, top, z + Math.sin(a) * P * 0.4], [x + Math.cos(a) * (P * 0.4 + s * lean), top + s, z + Math.sin(a) * (P * 0.4 + s * lean)], size * 0.045, 0, 5); }
  else if (kind === 'fan') for (let k = 0; k < 11; k++) { const a = k * 2.4 + r() * 0.5, s = size * (0.4 + r() * 0.42), out = s * (0.35 + r() * 0.5), h = s * (0.75 + r() * 0.3), stem = [x + Math.cos(a) * out * 0.55, top + h * 0.75, z + Math.sin(a) * out * 0.55]; m.tube([[x, top - 0.02, z], [x + Math.cos(a) * out * 0.2, top + h * 0.45, z + Math.sin(a) * out * 0.2], stem], 0.0055, 5, 3); leaf(stem, [x + Math.cos(a) * (out + size * 0.2), top + h * 0.72, z + Math.sin(a) * (out + size * 0.2)], size * 0.115, size * 0.05); } else {
    // a little tree
    m.paint('#7a5c3e', KIND.WOOD, 0.05);
    m.tube([[x, top - 0.03, z], [x + 0.02, top + size * 0.35, z], [x - 0.01, top + size * 0.62, z + 0.01]], 0.012, 6, 4);
    m.paint(green, KIND.LEAF, 0.35);
    for (let k = 0; k < 24; k++) { const a = k * 2.4, h = top + size * (0.36 + 0.5 * (k / 24)), s = size * (0.24 - 0.09 * (k / 24)); leaf([x + Math.cos(a) * 0.02, h, z + Math.sin(a) * 0.02], [x + Math.cos(a) * s, h + s * (0.25 + r() * 0.5), z + Math.sin(a) * s], size * 0.062, 0.015, 4); }
  }
}
const art = (m, r, x, y, z, w, h, frame) => { m.paint(frame, 0, 0.3); m.box(x, y, z, w, h, 0.024, 0.004, 'k'); m.paint('#f5f1e6', 0, 0.1); m.box(x, y, z + 0.012, w - 0.03, h - 0.03, 0.003, 0, 'kblrtb'); m.paint(BOOKS[Math.floor(r() * BOOKS.length)], KIND.ART, 0.3, Math.floor(r() * 250)); m.sheet([x - w / 2 + 0.045, y - h / 2 + 0.045, z + 0.0145], [w - 0.09, 0, 0], [0, h - 0.09, 0]); };
function clock(m, x, y, z, R) {
  m.at(x, y, z, 0, () => { m.paint('#2a3f46', 0, 0.4); m.lathe(0, 0, 0, [[R, 0], [R, 0.03], [R * 0.9, 0.034], [R * 0.9, 0.02]], 28); m.paint('#fbf8ee', 0, 0.2); m.lathe(0, 0, 0, [[R * 0.92, 0.02], [0, 0.02]], 28); }, Math.PI / 2);
  m.paint('#24383f', 0, 0.2);
  for (const [a, l, w] of [[-2.05, 0.5, 0.012], [0.28, 0.76, 0.008]]) m.at(x, y, z + 0.024, 0, () => m.box(0, (R * l) / 2, 0, w, R * l, 0.004, 0, 'k'), 0, -a);
}
function pages(m, r, x, y, z, turn = 0, n = 5) { for (let k = 0; k < n; k++) { m.paint(k % 2 ? '#f4f0e4' : '#fbf9f2', KIND.PAPER, 0.05, Math.floor(r() * 200)); m.at(x + (r() - 0.5) * 0.012, y + 0.002 + k * 0.0035, z + (r() - 0.5) * 0.012, turn + (r() - 0.5) * 0.24, () => m.box(0, 0, 0, 0.15, 0.003, 0.21, 0, 'b')); } }
function mug(m, x, y, z, color) { m.paint(color, 0, 0.5); m.lathe(x, y, z, [[0, 0], [0.034, 0], [0.038, 0.004], [0.038, 0.09], [0.034, 0.09], [0.034, 0.07], [0, 0.07]], 14); m.tube([[x + 0.036, y + 0.07, z], [x + 0.064, y + 0.066, z], [x + 0.064, y + 0.03, z], [x + 0.036, y + 0.022, z]], 0.006, 6, 3); }

/* ---------- lamps: where the light comes from, and what it hangs on ---------- */

const LAMPS = {
  ceiling: (m, side) => { m.paint('#fff0cf', KIND.GLOW, 0, 0); m.box(side * 0.1, HIGH - 0.02, -1.15, 1.1, 0.03, 0.14, 0.004); return { at: [side * 0.1, HIGH - 0.12, -1.05], look: [0, 0.3, -1.95], power: 1.5 }; },
  cone: (m, side, r, color) => { const x = side * 0.56, y = 1.6, z = -1.95; m.paint('#22363d', 0, 0.3); m.tube([[x, HIGH, z], [x, y + 0.16, z]], 0.005, 6); m.paint(color, KIND.SHADE, 0.3, 1); m.lathe(x, y, z, [[0.17, 0], [0.175, 0.004], [0.06, 0.13], [0.022, 0.165], [0, 0.17]], 28); m.paint('#fff4dc', KIND.GLOW); m.lathe(x, y, z, [[0, 0.02], [0.155, 0.012]].reverse(), 28); m.ball(x, y + 0.022, z, 0.045, 14); return { at: [x, y - 0.03, z], look: [x * 0.5, 0.2, -1.6], power: 1.25, down: 1 }; },
  globe: (m, side) => { const x = side * 0.58, y = 1.72, z = -1.9; m.paint('#22363d', 0, 0.3); m.tube([[x, HIGH, z], [x, y + 0.12, z]], 0.005, 6); m.lathe(x, y + 0.11, z, [[0.03, 0], [0.03, 0.03], [0, 0.03]], 12); m.paint('#fff0d2', KIND.GLOW); m.ball(x, y, z, 0.125, 26); return { at: [x, y - 0.02, z], look: [0, 0.35, -1.6], power: 1.3 }; },
  drum: (m, side, r, color) => { const x = side * 0.5, y = 1.66, z = -1.75; m.paint('#22363d', 0, 0.3); m.tube([[x, HIGH, z], [x, y + 0.2, z]], 0.005, 6); m.paint(color, KIND.SHADE, 0.1, 2); m.lathe(x, y, z, [[0.2, 0], [0.2, 0.2]], 30); m.paint('#fff0d2', KIND.GLOW); m.lathe(x, y + 0.02, z, [[0.19, 0], [0, 0]], 30); return { at: [x, y + 0.02, z], look: [0, 0.35, -1.5], power: 1.35 }; },
  floor: (m, side, r, color) => { const x = side * 0.88, y = 1.38, z = -2.55; m.paint('#22363d', KIND.METAL, 0.5); m.lathe(x, 0, z, [[0.14, 0], [0.14, 0.015], [0.02, 0.03], [0.01, 0.05]], 20); m.tube([[x, 0.03, z], [x, y + 0.03, z]], 0.01, 8); m.paint(color, KIND.SHADE, 0.1, 2); m.lathe(x, y, z, [[0.19, 0], [0.12, 0.25]], 28); m.lathe(x, y, z, [[0.12, 0.249], [0.189, 0]], 28); m.paint('#fff4dc', KIND.GLOW); m.ball(x, y + 0.1, z, 0.045, 12); return { at: [x - side * 0.02, y + 0.14, z + 0.04], look: [-side * 0.35, 0.75, -1.3], power: 1.45 }; },
};
// Gives back where its light comes from
function deskLamp(m, x, y, z, turn, color) {
  let bulb;
  m.at(x, y, z, turn, () => {
    m.paint(color, KIND.METAL, 0.45);
    m.lathe(0, 0, 0, [[0.07, 0], [0.07, 0.014], [0.012, 0.02], [0.008, 0.03]], 18);
    m.tube([[0, 0.02, 0], [-0.075, 0.2, 0]], 0.0065, 7); m.tube([[-0.075, 0.2, 0], [0.07, 0.34, 0]], 0.0065, 7);
    m.ball(-0.075, 0.2, 0, 0.012, 8);
    m.at(0.09, 0.33, 0, 0, () => { m.paint(color, KIND.SHADE, 0.45, 1); m.lathe(0, 0, 0, [[0.062, -0.035], [0.064, -0.033], [0.034, 0.03], [0.016, 0.045], [0, 0.046]], 20); m.paint('#fff3d9', KIND.GLOW); m.lathe(0, -0.026, 0, [[0.056, 0], [0, 0.004]], 20); bulb = m.here(0, -0.05, 0); }, 0, -0.3);
  });
  return bulb;
}

/* ---------- a whole room ---------- */

// Everything is built around the window's middle at x = 0, the floor at y = 0 and the outside of the wall at z = 0.
// Gives back what the light and the person need to know, in the same frame.
export function furnish(m, i, person, bay) {
  const r = rng(i * 7919 + 77), pick = (a) => a[Math.floor(r() * a.length)], job = person.job;
  for (let k = 0; k < 4; k++) r();
  const side = bay < -0.2 ? (r() < 0.78 ? -1 : 1) : bay > 0.2 ? (r() < 0.78 ? 1 : -1) : i % 2 ? 1 : -1; // which way they look: 1 right, -1 left
  const [wall, wall2] = WALLS[(i * 5 + Math.floor(r() * 2)) % WALLS.length], wood = pick(WOODS), floor = pick(FLOORS), accent = pick(['#2f6d74', '#c2a552', '#4f6f94', '#6d9a5c', '#75679a', '#d8cba8', '#3d5966']);
  const kind = has(job, 'warehouse', 'shipping', 'logistic', 'driver') ? 'store' : has(job, 'facilit', 'workshop', 'maint') ? 'tools' : has(job, 'it ', 'it,', 'admin', 'security', 'develop', 'data', 'system', 'tech') || job === 'IT' ? 'it' : has(job, 'legal', 'contract', 'compliance') ? 'law'
    : has(job, 'market', 'design', 'brand', 'content') ? 'design' : has(job, 'account', 'financ', 'payroll', 'purchas', 'tax') ? 'money' : has(job, 'director', 'ceo', 'chief', 'head', 'manag') ? 'boss' : has(job, 'recept', 'front desk') ? 'front' : 'office';
  const b = -BACK, f = -DEPTH;
  // Some work by the light of one lamp on the desk
  const late = !['store', 'tools', 'front'].includes(kind) && rng(i * 313 + 5)() < 0.34;
  let bulb = null;

  // walls, floor, ceiling
  const paper = kind === 'store' || kind === 'tools' ? 4 : Math.floor(r() * 7);
  const face = (color, k, extra, o, a, c, su, sv) => { m.paint(color, k, 0.04, extra); m.sheet(o, a, c, su, sv); };
  face(wall, KIND.WALL, paper, [-HALF, 0, b], [HALF * 2, 0, 0], [0, HIGH, 0], HALF * 2, HIGH);
  face(wall, KIND.WALL, 0, [-HALF, 0, f], [0, 0, b - f], [0, HIGH, 0], BACK - DEPTH, HIGH);
  face(wall, KIND.WALL, 0, [HALF, 0, b], [0, 0, f - b], [0, HIGH, 0], BACK - DEPTH, HIGH);
  face('#efe9da', 0, 0, [-HALF, HIGH, b], [HALF * 2, 0, 0], [0, 0, f - b], HALF * 2, 1);
  face(floor, kind === 'store' ? 0 : KIND.FLOOR, 0, [-HALF, 0, f], [HALF * 2, 0, 0], [0, 0, b - f], HALF * 2, BACK - DEPTH);
  if (r() < 0.45) { m.paint(wall2, 0, 0.1); m.box(0, 0.46, b + 0.012, HALF * 2, 0.92, 0.024, 0, 'klrb'); m.box(0, 0.93, b + 0.02, HALF * 2, 0.03, 0.04, 0.003, 'klr'); } else { m.paint('#e9e2d0', 0, 0.15); m.box(0, 0.05, b + 0.008, HALF * 2, 0.1, 0.016, 0.002, 'klrb'); }
  if (r() < 0.5 && kind !== 'store') { m.paint(accent, KIND.RUG, 0.02, Math.floor(r() * 5)); m.sheet([-0.95, 0.006, -0.75], [1.9, 0, 0], [0, 0, -1.6], 1.9, 1.6); }

  /* ---------- the desk ---------- */

  const stand = kind !== 'boss' && r() < 0.13, desk = stand ? 1.06 : 0.73, turned = 0.5 + r() * 0.24, look = dressed(person.id, rng(i * 97 + 3));
  Object.assign(look, { stand, desk, seed: i * 31 + 5, chair: pick(['#2d4048', '#58706f', '#7c6d8e', '#a48b5a', '#3f5a78', '#c9bfa6']), frames: pick(['#1d272b', '#6b4a2e', '#c2a552']), mug: pick(['#e9e2d0', '#2f6d74', '#c2a552', '#8fb0b8']), away: side * (r() < 0.5 ? 1 : -0.8) });
  look.phones = kind === 'office' && has(job, 'support', 'service', 'sales') ? 'mic' : look.style !== 'scarf' && look.style !== 'bun' && r() < 0.14 ? 'on' : '';
  look.habit = look.phones === 'mic' ? 'type' : ['type', 'type', 'mouse', 'coffee', 'write', 'think', 'phone', 'mouse', 'back'][(i * 4 + Math.floor(r() * 2)) % 9];
  look.holds = { coffee: 'mug', write: 'pen' }[look.habit] ?? 'phone';
  const seat = { x: -side * (0.4 + r() * 0.05), y: 0, z: -1.12 }, angle = side > 0 ? -turned : turned - Math.PI, F = [Math.cos(angle), Math.sin(angle)], R = [-Math.sin(angle), Math.cos(angle)];
  // the desk's own frame: x the way they look, z to their right
  const inDesk = (fn) => m.at(seat.x, 0, seat.z, -angle, fn);
  const world = (x, y, z) => [seat.x + F[0] * x + R[0] * z, y, seat.z + F[1] * x + R[1] * z];
  const near = side > 0 ? 1 : -1; // on which side of them the street is
  inDesk(() => {
    const top = pick([wood, wood, '#efe9da', '#d8cfb8']), W = 1.42, D = 0.68, cx = 0.6;
    m.paint(top, top === wood ? KIND.WOOD : 0, 0.3);
    m.box(cx, desk - 0.018, 0, D, 0.034, W, 0.007);
    if (stand || r() < 0.5) { m.paint('#2a3b42', KIND.METAL, 0.4); for (const s of [-1, 1]) { m.box(cx, desk / 2, s * (W / 2 - 0.12), 0.07, desk - 0.04, 0.05, 0.008); m.box(cx, 0.02, s * (W / 2 - 0.12), D * 0.9, 0.035, 0.06, 0.01); } } else {
      m.paint(top === wood ? wood : wall2, top === wood ? KIND.WOOD : 0, 0.15);
      const s = near * (r() < 0.5 ? 1 : -1);
      m.box(cx, (desk - 0.04) / 2, s * (W / 2 - 0.2), D * 0.86, desk - 0.05, 0.36, 0.005);
      for (let k = 0; k < 3; k++) { m.paint(top === wood ? wood : wall2, top === wood ? KIND.WOOD : 0, 0.2); m.box(cx - D * 0.435, 0.12 + k * 0.215, s * (W / 2 - 0.2), 0.012, 0.2, 0.34, 0.004); m.paint('#d9d2c0', KIND.METAL, 0.5); m.box(cx - D * 0.445, 0.18 + k * 0.215, s * (W / 2 - 0.2), 0.012, 0.01, 0.1, 0.003); }
      m.paint('#2a3b42', KIND.METAL, 0.4); for (const q of [-1, 1]) m.box(cx + q * (D / 2 - 0.05), desk / 2, -s * (W / 2 - 0.05), 0.035, desk - 0.03, 0.035, 0.005);
    }
  });

  /* ---------- screens and what else lies on the desk ---------- */

  const page = { it: 3, money: 2, design: 5, law: 1, store: 2, front: 4 }[kind] ?? pick([0, 1, 2, 4, 6]);
  const laptop = kind !== 'it' && r() < 0.24;
  let screen;
  inDesk(() => {
    if (laptop) {
      m.paint('#c3c9c6', KIND.METAL, 0.5);
      m.box(0.52, desk + 0.009, 0, 0.23, 0.016, 0.33, 0.006);
      m.paint('#39474c', 0, 0.2); m.box(0.5, desk + 0.0185, 0, 0.1, 0.004, 0.29, 0.001, 'b');
      m.at(0.635, desk + 0.018, 0, 0, () => { m.paint('#c3c9c6', KIND.METAL, 0.5); m.box(0.006, 0.118, 0, 0.01, 0.23, 0.33, 0.005); m.paint('#ffffff', KIND.SCREEN, 0.4, page); m.sheet([-0.0005, 0.01, -0.155], [0, 0, 0.31], [0, 0.212, 0]); }, 0, -0.22);
      screen = { at: world(0.62, desk + 0.13, 0), wide: 0.33, high: 0.23 };
    } else {
      const two = kind === 'it' || r() < 0.22, W = two ? 0.52 : 0.6 + r() * 0.1, H = W * 0.6, y = desk + 0.13 + H / 2;
      for (const s of two ? [-1, 1] : [0]) m.at(0.72 - Math.abs(s) * 0.03, y, s * (W / 2 + 0.012), s * -0.24, () => {
        m.paint('#1a272c', 0, 0.35); m.box(0.014, 0, 0, 0.022, H, W, 0.007);
        m.paint('#ffffff', KIND.SCREEN, 0.4, s ? (s === near ? page : 7) : page); m.sheet([0.0025, -H / 2 + 0.012, -W / 2 + 0.01], [0, 0, W - 0.02], [0, H - 0.024, 0]);
        m.paint(pick(['#c9cfcb', '#1f2d33']), KIND.METAL, 0.4); m.box(0.045, -H / 2 - 0.03, 0, 0.022, 0.24, 0.05, 0.006); m.box(0.035, -y + desk + 0.007, 0, 0.17, 0.012, 0.22, 0.006);
      });
      screen = { at: world(0.7, y, two ? near * 0.14 : 0), wide: two ? 0.8 : W, high: H };
      if (r() < 0.22) { m.paint('#f2e27a', 0, 0.02); m.box(0.7, y - H / 2 + 0.035, near * (W / 2 - 0.05) * (two ? 0.2 : 1), 0.004, 0.055, 0.055, 0, 'lk'); } // a note on the frame. everybody has one
      m.paint(pick(['#2a393f', '#d9dcd6']), 0, 0.2); m.box(0.42, desk + 0.01, 0, 0.14, 0.018, 0.42, 0.005);
      m.paint('#eef0ea', 0, 0.2); for (let k = 0; k < 4; k++) m.box(0.375 + k * 0.03, desk + 0.0205, 0, 0.022, 0.006, 0.39, 0.002, 'b');
    }
    m.paint('#2a393f', 0, 0.45); m.ball(0.43, desk + 0.012, 0.29, 0.032, 12, 1.35, 0.55, 0.9);
    const far = -near;
    pages(m, r, 0.46, desk, far * 0.46, 0.2, 3 + Math.floor(r() * 6));
    if (look.holds !== 'mug') mug(m, 0.56, desk, near * 0.5, look.mug);
    if (r() < 0.3 || late || kind === 'boss') bulb = deskLamp(m, 0.74, desk, far * 0.56, Math.PI - far * 0.55, pick(['#24424d', '#c2a552', '#e9e2d0']));
    else if (r() < 0.4) plant(m, r, 0.76, desk, far * 0.56, 0.24, 'fan');
    else { m.paint('#7e9a9c', 0, 0.3); m.lathe(0.74, desk, far * 0.54, [[0, 0], [0.036, 0], [0.036, 0.1], [0.032, 0.1], [0.032, 0.02], [0, 0.02]], 14); for (let k = 0; k < 5; k++) { m.paint(BOOKS[k * 2], 0, 0.3); m.tube([[0.74 + (k - 2) * 0.007, desk + 0.02, far * 0.54], [0.74 + (k - 2) * 0.016, desk + 0.17 + k * 0.005, far * 0.54 + (k % 2 ? 0.014 : -0.012)]], 0.0035, 5); } }
  });

  /* ---------- along the back wall ---------- */

  const z = b + 0.16, fills = { store: [parcels], tools: [parcels, books], law: [books], money: [binders, binders, books], it: [binders, parcels], boss: [books, books, trophies], design: [books, trophies], front: [binders, books] }[kind] ?? [books, books, binders, trophies];
  function trophies(q, rr, x, y, zz, w, h) { for (let at = 0.1; at < w - 0.05; at += 0.2 + rr() * 0.1) { const k = rr(); if (k < 0.4) plant(q, rr, x + at, y, zz, Math.min(0.28, h * 0.9), 'fan'); else if (k < 0.7) { q.paint(BOOKS[Math.floor(rr() * BOOKS.length)], 0, 0.4); q.lathe(x + at, y, zz, [[0, 0], [0.035, 0], [0.06, 0.05], [0.055, 0.1], [0.022, 0.15], [0.028, 0.19], [0.02, 0.19]], 16); } else art(q, rr, x + at, y + 0.08, zz + 0.04, 0.12, 0.15, '#22363d'); } }
  const things = {
    shelf: (x) => shelf(m, r, x, z, 0.78, 1.86 + r() * 0.12, 5, wood, fills),
    low: (x) => { m.paint(pick([wood, wall2]), KIND.WOOD, 0.2); m.box(x, 0.4, z + 0.06, 0.86, 0.8, 0.4, 0.008); m.paint('#efe9da', 0, 0.2); m.box(x, 0.4, z + 0.262, 0.012, 0.74, 0.004, 0, 'k'); if (kind === 'office' && r() < 0.5) { m.paint('#dfe3de', 0, 0.3); m.box(x, 0.92, z + 0.05, 0.42, 0.24, 0.32, 0.02); m.paint('#2a393f', 0, 0.3); m.box(x, 0.96, z + 0.213, 0.3, 0.03, 0.01, 0.002); } else { plant(m, r, x - 0.2, 0.8, z + 0.05, 0.5, pick(['fan', 'blades'])); books(m, r, x + 0.02, 0.8, z + 0.05, 0.34, 0.24, 0.2); } },
    boards: (x) => { for (const y of [1.2, 1.56]) board(m, x, y, b + 0.1, 0.74, wood, (X, Y, Z, W) => pick(fills)(m, r, X, Y, Z, W, 0.28, 0.17)); },
    pictures: (x) => { const how = r(); if (how < 0.4) art(m, r, x, 1.5, b + 0.014, 0.62, 0.5, pick(['#22363d', wood])); else if (how < 0.7) for (const s of [-1, 1]) art(m, r, x + s * 0.2, 1.5, b + 0.014, 0.34, 0.46, '#22363d'); else for (const [dx, dy, w, h] of [[-0.2, 0.08, 0.3, 0.38], [0.14, 0.16, 0.26, 0.22], [0.16, -0.13, 0.3, 0.26], [-0.18, -0.24, 0.22, 0.18]]) art(m, r, x + dx, 1.47 + dy, b + 0.014, w, h, pick(['#22363d', wood, '#efe9da'])); },
    white: (x) => { m.paint('#c9cfcb', KIND.METAL, 0.4); m.box(x, 1.45, b + 0.016, 0.92, 0.66, 0.026, 0.006, 'k'); m.paint('#fbfcf8', KIND.BOARD, 0.35, Math.floor(r() * 200)); m.sheet([x - 0.435, 1.145, b + 0.031], [0.87, 0, 0], [0, 0.61, 0], 0.87 / 0.61, 1); m.paint('#c9cfcb', KIND.METAL, 0.4); m.box(x, 1.11, b + 0.05, 0.5, 0.014, 0.06, 0.004); },
    cork: (x) => { m.paint(wood, KIND.WOOD, 0.2); m.box(x, 1.46, b + 0.014, 0.8, 0.6, 0.024, 0.005, 'k'); m.paint('#c49a68', 0, 0.02); m.sheet([x - 0.375, 1.185, b + 0.027], [0.75, 0, 0], [0, 0.55, 0]); for (let k = 0; k < 9; k++) { m.paint(pick(['#fbf9f2', '#f3e9a6', '#cfe3e0', '#d9d3ea', '#fbf9f2']), KIND.PAPER, 0.03, Math.floor(r() * 200)); m.at(x - 0.29 + (k % 4) * 0.19 + r() * 0.03, 1.29 + Math.floor(k / 4) * 0.165 + r() * 0.03, b + 0.031, 0, () => m.box(0, 0, 0, 0.1 + r() * 0.04, 0.11 + r() * 0.03, 0.002, 0, 'klrtb'), 0, (r() - 0.5) * 0.2); } },
    clock: (x) => clock(m, x, 1.66, b, 0.15),
    door: (x) => { m.paint('#e9e2d0', 0, 0.15); m.box(x, 0.99, b + 0.02, 0.88, 1.98, 0.04, 0.005, 'kb'); m.paint(wall2, 0, 0.2); m.box(x, 0.97, b + 0.036, 0.74, 1.94, 0.03, 0.005, 'kb'); m.paint('#ffe9bd', KIND.GLOW, 0.2, 9); m.sheet([x - 0.2, 1.1, b + 0.053], [0.4, 0, 0], [0, 0.66, 0]); m.paint('#c2a552', KIND.METAL, 0.6); m.box(x - side * 0.3, 0.98, b + 0.07, 0.1, 0.018, 0.02, 0.006); },
    tree: (x) => plant(m, r, x, 0, z + 0.12, 1.55 + r() * 0.25, pick(['tree', 'fan', 'blades'])),
    rack: (x) => { m.paint('#17252b', KIND.METAL, 0.35); m.box(x, 0.95, z + 0.05, 0.6, 1.9, 0.42, 0.008); for (let k = 0; k < 9; k++) { m.paint(k % 3 ? '#25373e' : '#31464e', KIND.METAL, 0.3); m.box(x, 0.2 + k * 0.19, z + 0.262, 0.52, 0.15, 0.012, 0.004, 'k'); for (let q = 0; q < 6; q++) { m.paint(q < 2 ? '#a6fff0' : '#dff8ff', KIND.LED, 0, Math.floor(r() * 250)); m.box(x - 0.2 + q * 0.032, 0.2 + k * 0.19, z + 0.27, 0.012, 0.012, 0.004, 0, 'k'); } } },
    parcels: (x) => { let y = 0; for (let k = 0; k < 4; k++) { const w = 0.62 - k * 0.09 + r() * 0.06, h = 0.36 - r() * 0.08; m.paint(['#b9915f', '#c7a274', '#a98253'][k % 3], 0, 0.04); m.at(x + (r() - 0.5) * 0.08, y + h / 2, z + 0.12, (r() - 0.5) * 0.24, () => { m.box(0, 0, 0, w, h - 0.004, 0.42, 0.006); m.paint('#e6dcc0', 0, 0.2); m.box(0, 0, 0, 0.06, h, 0.425, 0.002); m.paint('#fbf9f2', KIND.PAPER, 0.03, 40 + k); m.box(w * 0.28, 0.02, 0.212, 0.12, 0.08, 0.002, 0, 'klrtb'); }); y += h; } },
    hooks: (x) => { m.paint(wood, KIND.WOOD, 0.2); m.box(x, 1.68, b + 0.02, 0.6, 0.06, 0.03, 0.006); for (const s of [-1, 1]) { m.paint(s < 0 ? accent : '#4b5b66', KIND.CLOTH, 0.04); m.skin(16, 10, (u, v) => { const t = u * TAU, w = 0.07 + 0.1 * v ** 0.6 + 0.012 * Math.sin(t * 5) * v; return [x + s * 0.16 + Math.cos(t) * w, 1.68 - v * 0.82, b + 0.09 - Math.sin(t) * (0.045 + 0.03 * v)]; }, true, true); } },
    tools: (x) => { m.paint('#cdb48a', KIND.WOOD, 0.1); m.box(x, 1.45, b + 0.012, 0.96, 0.74, 0.02, 0.004, 'k'); for (let k = 0; k < 11; k++) { const X = x - 0.4 + (k % 6) * 0.16, Y = 1.62 - Math.floor(k / 6) * 0.34; m.paint(BOOKS[(k * 3) % BOOKS.length], 0, 0.3); m.box(X, Y - 0.07, b + 0.035, 0.028, 0.12, 0.024, 0.008); m.paint('#b9c2c0', KIND.METAL, 0.6); m.box(X, Y + 0.05, b + 0.033, k % 2 ? 0.075 : 0.014, k % 2 ? 0.035 : 0.13, 0.018, 0.005); } },
  };
  // behind them something low or on the wall, on the free side something tall
  const plans = {
    store: [['parcels', 'boards'], ['shelf']], tools: [['tools'], ['shelf', 'parcels']], it: [['white', 'boards', 'clock'], ['rack']], law: [['shelf', 'pictures'], ['shelf']], money: [['pictures', 'clock', 'cork'], ['shelf']],
    design: [['pictures', 'cork'], ['tree', 'boards', 'low']], boss: [['pictures'], ['tree', 'shelf']], front: [['boards', 'clock'], ['tree', 'low']],
  }[kind] ?? [['pictures', 'boards', 'clock', 'cork', 'white', 'hooks'], ['shelf', 'tree', 'door', 'low', 'boards', 'shelf']];
  const behind = plans[0][(i + Math.floor(r() * 2)) % plans[0].length], beyond = plans[1][(i * 2 + Math.floor(r() * 2)) % plans[1].length];
  things[behind](-side * 0.52);
  things[beyond](side * 0.68);
  if (r() < 0.35 && !['shelf', 'door', 'rack', 'parcels'].includes(behind)) things.tree(-side * 0.98);
  if (beyond === 'low' && r() < 0.8) things.pictures(side * 0.62);

  /* ---------- light, and what hangs in the window ---------- */

  const warm = pick([[1, 0.72, 0.42], [1, 0.78, 0.5], [1, 0.74, 0.45], [1, 0.84, 0.62], [1, 0.69, 0.38]]);
  const free = !['shelf', 'rack', 'door'].includes(beyond), shape = kind === 'store' || kind === 'tools' ? pick(['ceiling', 'cone']) : free && r() < 0.5 ? 'floor' : pick(['cone', 'globe', 'drum', 'ceiling', 'cone', 'globe']);
  const lamp = late ? { at: bulb, look: world(0.2, desk - 0.35, 0), power: 0.72, down: 1, soft: 0.34 } : LAMPS[shape](m, shape === 'ceiling' ? side : shape === 'floor' ? side : side * (0.7 + r() * 0.45), r, pick(['#1f5a62', '#c2a552', '#e9e2d0', '#33454c', '#6d7f56']));
  const W = PANE.w / 2 + 0.02, top = PANE.sill + PANE.h + 0.02;
  if (r() < 0.42) { const drop = 0.12 + r() * r() * 0.62; m.paint(pick(['#efe6cf', '#cfdad2', '#d9cdb4', '#b9c9c9']), KIND.BLIND, 0.05); m.sheet([-W, top - drop, f - 0.05], [W * 2, 0, 0], [0, drop, 0], W * 2, drop); m.sheet([W, top - drop, f - 0.052], [-W * 2, 0, 0], [0, drop, 0], W * 2, drop); m.paint('#d9d2c0', 0, 0.3); m.box(0, top - drop, f - 0.05, W * 2, 0.018, 0.012, 0.004); } else if (r() < 0.4) {
    const cloth = pick(['#c9bb98', '#7f9a96', '#9aa3b8', '#b7a5c0', '#d9cfb6']);
    for (const s of [-1, 1]) { m.paint(cloth, KIND.CLOTH, 0.04); const wide = 0.2 + r() * 0.12; for (const back of [false, true]) m.skin(20, 5, (u, v) => [s * (W + 0.03 - u * wide * (0.82 + 0.18 * Math.abs(v - 0.35))), 0.16 + v * (HIGH - 0.2), f - 0.1 + 0.022 * Math.sin(u * 26) * (0.6 + 0.4 * v)], false, back === s > 0); }
  }
  if (r() < 0.36) plant(m, r, side * (0.5 + r() * 0.32), PANE.sill - 0.02, f - 0.02 - 0.12, 0.3 + r() * 0.14, pick(['fan', 'blades', 'fan']));
  m.paint('#e6dfcd', 0, 0.2); m.box(0, PANE.sill - 0.035, f - 0.12, HALF * 2, 0.03, 0.26, 0.004, 'k');

  const from = m.indices;
  buildPerson(m, look);
  return { side, lamp: { ...lamp, color: warm }, wall, screen: { ...screen, normal: [-F[0], 0, -F[1]] }, page, person: [from, m.indices], makeActor: (o) => createActor({ place: { x: o[0] + seat.x, y: o[1], z: o[2] + seat.z }, face: angle, look, seed: i * 131 + 9 }), box: [[-HALF, 0, b], [HALF, HIGH, f]] };
}
