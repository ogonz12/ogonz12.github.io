// The people behind the windows: how they are built, how they sit, and what their hands do.
// Every body has its own frame: x forward, y up, z to its right. Bones are written into a table for the shader.
import { rng, clamp, lerp, damp } from '../../core.js';
import { dot, unit } from './mesh.js';
import { KIND } from './looks.js';

export const BONES = 11, TEXELS = BONES * 3;
const B = { CHAIR: 0, BODY: 1, HEAD: 2, ARM: 3, ARM2: 4, HAND: 5, HAND2: 6, LEG: 7, LEG2: 8, EYES: 9, HELD: 10 };
const TAU = Math.PI * 2, UPPER = 0.27, FORE = 0.25, SPINE = 0.5;

const SKIN = ['#f3cdb0', '#e2ad86', '#c98e63', '#a16a44', '#7a4a2e', '#f7dac6', '#5c3823', '#d9a077'];
const HAIR = ['#1b1719', '#33211a', '#5f3d26', '#9a6c3a', '#8b8b8d', '#d6bb80', '#262b36', '#c9c6c0', '#4a2c1c'];
const TOPS = ['#1f7a80', '#2f4a7a', '#3d6b4d', '#e9e6dc', '#75679a', '#4b5b66', '#c2a552', '#8fb7c8', '#24424d', '#b7c6a6', '#5c4a6e', '#dcd0b4', '#6d8f8c', '#39404e'];
const LEGS = ['#27323d', '#3b4452', '#54493d', '#1d2a30', '#6a6f70'];
const SCARVES = { yasmin: '#2d5f73', noor: '#6d5a86', amina: '#2f4a7a' };
export const STYLES = ['short', 'part', 'bun', 'bob', 'long', 'curls', 'tail', 'bald', 'scarf', 'crop', 'braids', 'waves'];

// Who wears what on their head. A plus is a beard
const HEADS = {
  marta: 'bob', ines: 'bun', desmond: 'bald+', simone: 'waves', lena: 'long', milo: 'part', kofi: 'crop', yasmin: 'scarf', harriet: 'braids', june: 'curls', adaeze: 'bun', rafael: 'waves+', tobias: 'short+', nadia: 'tail', kenji: 'part',
  priya: 'long', owen: 'short', saoirse: 'waves', dmitri: 'crop', luca: 'curls', chiamaka: 'curls', beatriz: 'bun', skye: 'bob', mateo: 'part+', leila: 'tail', elif: 'long', gus: 'bald+', noor: 'scarf', anneke: 'bob', rahul: 'short+',
  theo: 'curls', amina: 'scarf', jonah: 'waves', freya: 'braids', wen: 'short', carlos: 'crop+', esther: 'bun', rosa: 'long', idris: 'short', tamsin: 'tail', viktor: 'bald', bogdan: 'part+', walt: 'crop+', mei: 'tail', paloma: 'waves',
};

export function dressed(id, r) {
  const pick = (a) => a[Math.floor(r() * a.length)], [, style, plus] = /^(\w+)(\+?)$/.exec(HEADS[id] ?? pick(STYLES));
  return {
    skin: pick(SKIN), hair: pick(HAIR), style, top: pick(TOPS), legs: pick(LEGS), shirt: pick(['#f4f2ea', '#dfeaf0', '#f1ead6']),
    cut: pick(['plain', 'plain', 'jacket', 'stripes', 'shirt', 'knit']), sleeve: r() < 0.24 ? 0.4 : 0.9, glasses: r() < 0.34, beard: plus === '+', scarf: SCARVES[id] ?? '#2d5f73',
  };
}

const CUT = { plain: KIND.CLOTH, knit: KIND.KNIT, stripes: KIND.STRIPES, shirt: KIND.SHIRT, jacket: KIND.JACKET };
const toned = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(clamp(parseInt(hex.slice(i, i + 2), 16) * k, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

/* ---------- the shapes ---------- */

const HEAD = 0.156;
// the surface of the head in a direction: turn around it from the nose, lift above the ears
function skull(turn, lift, more = 0) {
  const c = Math.cos(lift), x = c * Math.cos(turn), y = Math.sin(lift), z = -c * Math.sin(turn), low = Math.max(0, -y), r = HEAD + more;
  return [x * r * (1.0 - 0.1 * low * low) + 0.02 * low * Math.max(0, x), y * r * 1.1, z * r * (0.91 - 0.24 * low * low)];
}
// hair on it, from a hairline up to the crown. line(turn): where it ends, thick(turn, v): how far it stands off
const cap = (m, line, thick, nu = 26, nv = 8, crown = Math.PI / 2) => m.skin(nu, nv, (u, v) => { const t = u * TAU, from = line(t); return skull(t, lerp(from, crown, v), thick(t, v) * Math.min(1, 0.12 + v * 7)); }, true);
// front, side and back of a hairline in degrees
const line = (front, side, back) => (t) => { const c = Math.cos(t); return ((c > 0 ? lerp(side, front, c ** 1.3) : lerp(side, back, (-c) ** 0.8)) * Math.PI) / 180; };

export function buildPerson(m, look) {
  const { skin, hair, top } = look, stand = look.stand;
  const on = (bone, color, kind = 0, gloss = 0.1) => { m.bone = bone; m.paint(color, kind, gloss); };
  const cut = CUT[look.cut];

  // body and neck
  m.paint(top, cut, 0.06);
  m.limb(B.BODY, SPINE, [[0, 0.06, 0.05, -0.05], [0, 0.135, 0.1, -0.035], [0.02, 0.168, 0.122], [0.2, 0.165, 0.12], [0.42, 0.158, 0.112], [0.66, 0.178, 0.12], [0.84, 0.18, 0.112], [0.94, 0.142, 0.092], [0.99, 0.086, 0.07], [1, 0.07, 0.062, 0.012]], 18);
  if (look.cut === 'shirt' || look.cut === 'jacket') { m.paint(look.cut === 'shirt' ? top : look.shirt, KIND.CLOTH, 0.06); m.limb(B.BODY, SPINE, [[0.985, 0.074, 0.066], [1, 0.08, 0.074, 0.02], [1, 0.076, 0.07, 0.034], [1, 0.064, 0.058, 0.03], [1, 0.062, 0.056, 0]], 14); }
  else if (look.cut === 'knit') { m.paint(toned(top, 0.92), KIND.KNIT, 0.05); m.limb(B.BODY, SPINE, [[1, 0.07, 0.064, -0.01], [1, 0.077, 0.071, 0.008], [1, 0.076, 0.07, 0.03], [1, 0.062, 0.057, 0.038], [1, 0.056, 0.052, 0.02]], 14); }
  m.paint(skin, KIND.SKIN, 0.16);
  m.limb(B.BODY, SPINE, [[1, 0.056, 0.055, -0.03], [1, 0.05, 0.05, 0.05], [1, 0.052, 0.052, 0.1]], 12);

  // arms and hands
  for (const side of [0, 1]) {
    const arm = side ? B.ARM2 : B.ARM, k = look.sleeve;
    m.paint(top, cut === KIND.JACKET || cut === KIND.SHIRT ? KIND.CLOTH : cut, 0.06);
    const rows = [[0, 0.03, 0.03, -0.052], [0, 0.052, 0.052, -0.036], [0.01, 0.064, 0.064]], wide = (t) => lerp(0.061, 0.041, t) + 0.006 * Math.exp(-(((t - 0.52) / 0.1) ** 2));
    for (let j = 1; j <= 8; j++) { const t = (j / 8) * k; rows.push([t, wide(t)]); }
    rows.push([k + 0.004, wide(k) + 0.003], [k + 0.012, wide(k) - 0.004], [k + 0.004, wide(k) - 0.014]);
    m.limb(arm, UPPER + FORE, rows, 12);
    m.paint(skin, KIND.SKIN, 0.16);
    const bare = [];
    for (let j = 0; j <= 5; j++) { const t = lerp(k - 0.04, 1, j / 5); bare.push([t, lerp(0.047, 0.029, t ** 1.2)]); }
    m.limb(arm, UPPER + FORE, bare, 10);
    // the hand: palm, four fingers, a thumb. x along the fingers, y the back of the hand
    m.bone = side ? B.HAND2 : B.HAND;
    m.ball(0.036, 0, 0, 0.04, 12, 1.05, 0.52, 0.94);
    const s = side ? -1 : 1;
    for (let q = 0; q < 4; q++) { const z = (q - 1.5) * 0.0175, long = [0.038, 0.047, 0.044, 0.032][s > 0 ? q : 3 - q]; m.tube([[0.055, 0.003, z], [0.055 + long * 0.55, -0.002, z * 1.05], [0.055 + long, -0.018, z * 1.05]], (t) => 0.0098 - 0.002 * t, 6, 2); m.ball(0.055 + long, -0.018, z * 1.05, 0.0082, 6); }
    m.tube([[0.012, -0.004, s * 0.03], [0.034, -0.012, s * 0.05], [0.058, -0.018, s * 0.052]], (t) => 0.0118 - 0.002 * t, 6, 2);
    m.ball(0.058, -0.018, s * 0.052, 0.0095, 6);
  }

  // legs: seated ones bend at the knee, the shoes stay where they are
  for (const side of [0, 1]) {
    m.paint(look.legs, KIND.CLOTH, 0.05);
    m.limb(side ? B.LEG2 : B.LEG, 0.9, [[0, 0.05, 0.05, -0.05], [0, 0.085, 0.085, -0.02], [0.05, 0.092, 0.092], [0.4, 0.078, 0.078], [0.5, 0.074, 0.074], [0.75, 0.06, 0.06], [0.98, 0.056, 0.056], [1, 0.045, 0.045]], 10);
  }

  head(m, look, on, skin, hair);

  // what the right hand can hold: a phone, a mug, a pen
  on(B.HELD, look.holds === 'mug' ? look.mug : look.holds === 'pen' ? '#24424d' : '#1b2a30', 0, 0.5);
  if (look.holds === 'mug') { m.lathe(0, -0.045, 0, [[0, 0], [0.034, 0], [0.038, 0.004], [0.038, 0.09], [0.034, 0.09], [0.034, 0.02], [0, 0.02]], 14); m.tube([[0, 0.028, -0.036], [0, 0.026, -0.064], [0, -0.012, -0.066], [0, -0.022, -0.036]], 0.006, 6, 4); } else if (look.holds === 'pen') m.tube([[0, -0.05, 0], [0, 0.09, 0]], 0.0045, 6);
  else m.box(0, 0, 0, 0.014, 0.145, 0.07, 0.006);
  m.bone = 255;

  // the chair turns with them
  if (stand) return;
  on(B.CHAIR, look.chair, KIND.CLOTH, 0.08);
  m.skin(18, 10, (u, v) => { const t = u * TAU, k = Math.sin(v * Math.PI), sq = 1 / (Math.abs(Math.cos(t)) ** 5 + Math.abs(Math.sin(t)) ** 5) ** 0.2; return [Math.cos(t) * 0.235 * sq * k ** 0.35 + 0.02, 0.465 - 0.035 * Math.cos(v * Math.PI), -Math.sin(t) * 0.24 * sq * k ** 0.35]; }, true);
  m.skin(18, 10, (u, v) => { const t = u * TAU, k = Math.sin(v * Math.PI), sq = 1 / (Math.abs(Math.cos(t)) ** 5 + Math.abs(Math.sin(t)) ** 5) ** 0.2, y = Math.sin(t) * 0.25 * sq * k ** 0.3, z = Math.cos(t) * 0.2 * sq * k ** 0.3; return [-0.235 - 0.026 * Math.cos(v * Math.PI) + z * z * 0.9 - (y + 0.02) * 0.12, 0.83 + y, z]; }, true);
  on(B.CHAIR, '#1a272c', KIND.METAL, 0.4);
  m.tube([[-0.05, 0.42, 0], [-0.24, 0.42, 0], [-0.285, 0.52, 0], [-0.275, 0.74, 0]], 0.02, 8, 5);
  m.tube([[0, 0.12, 0], [0, 0.43, 0]], 0.026, 10);
  m.bone = 255;
}

function head(m, look, on, skin, hair) {
  on(B.HEAD, skin, KIND.SKIN, 0.18);
  m.skin(28, 18, (u, v) => skull(u * TAU, (v - 0.5) * Math.PI), true);
  if (look.style !== 'scarf') for (const s of [-1, 1]) m.ball(-0.012, -0.004, s * 0.141, 0.034, 10, 0.72, 1.12, 0.42);
  m.ball(0.158, -0.014, 0, 0.0235, 10, 0.9, 1.12, 0.86);
  // a mouth that smiles a little
  on(B.HEAD, toned(skin, 0.56), 0, 0.1);
  const mouth = [-1, -0.5, 0, 0.5, 1].map((k) => { const p = skull(k * 0.3, -0.43 + 0.1 * k * k, -0.001); return p; });
  m.tube(mouth, (t) => 0.0052 * Math.sin(0.25 + t * 2.64), 6, 2);
  // brows
  on(B.HEAD, look.style === 'bald' || look.style === 'scarf' ? toned(hair, 0.9) : hair, KIND.HAIR, 0.1);
  for (const s of [-1, 1]) m.tube([0.24, 0.4, 0.58].map((t, k) => skull(s * t, [0.37, 0.41, 0.35][k], 0.001)), (t) => 0.0066 * Math.sin(0.4 + t * 2.4), 6, 3);
  on(B.EYES, '#141a1e', 0, 0.9);
  for (const s of [-1, 1]) { const p = skull(s * 0.4, 0.1, -0.006); m.ball(p[0], p[1], p[2], 0.0185, 10, 0.62, 1.2, 0.86); }

  const h = (color = hair) => on(B.HEAD, color, KIND.HAIR, 0.3);
  h();
  const wave = (t, v) => 0.004 * Math.sin(t * 7 + v * 5);
  const back = (t) => Math.max(0, -Math.cos(t));
  switch (look.style) {
    case 'short': cap(m, line(38, 8, -34), (t, v) => 0.02 + 0.012 * v + 0.006 * Math.max(0, Math.cos(t))); break;
    case 'crop': cap(m, line(44, 12, -28), () => 0.009); break;
    case 'part': cap(m, line(40, 6, -36), (t, v) => 0.018 + 0.03 * Math.max(0, Math.cos(t - 0.7)) * Math.sin(Math.min(1, v * 1.5) * Math.PI * 0.6) + wave(t, v)); break;
    case 'waves': cap(m, line(36, -6, -46), (t, v) => 0.03 + 0.008 * Math.sin(t * 5 + v * 6) + 0.006 * Math.sin(v * 13 + t * 2)); break;
    case 'bun': cap(m, line(42, 6, -36), () => 0.013); m.ball(-0.115, 0.158, 0, 0.064, 14, 1, 0.94, 1); break;
    case 'tail': cap(m, line(42, 6, -36), () => 0.014); m.tube([[-0.14, 0.1, 0], [-0.215, 0.1, 0], [-0.24, 0.0, 0], [-0.215, -0.13, 0], [-0.2, -0.2, 0]], (t) => 0.012 + 0.036 * Math.sin(0.35 + t * 2.6), 10, 5); break;
    case 'bob': cap(m, line(34, -46, -56), (t, v) => 0.026 + 0.022 * (1 - v) * (1 - Math.max(0, Math.cos(t))) + 0.002 * Math.sin(t * 9), 30, 10); break;
    case 'long':
      cap(m, line(37, -34, -50), (t, v) => 0.024 + 0.01 * (1 - v) + 0.002 * Math.sin(t * 8), 30, 10);
      m.skin(22, 9, (u, v) => { const t = u * TAU, w = 0.142 - 0.03 * v * v, d = 0.052 - 0.012 * v, k = Math.min(1, 0.15 + Math.sin(Math.min(1, v * 1.06) * Math.PI) * 1.8 + (v < 0.5 ? 0.6 : 0)); return [-0.102 - 0.025 * Math.sin(v * 2.4) + Math.cos(t) * d * k, 0.02 - v * 0.34, -Math.sin(t) * w * k]; }, true, true);
      break;
    case 'curls': {
      const r = rng(look.seed);
      cap(m, line(34, -8, -44), () => 0.03);
      for (let k = 0; k < 46; k++) { const v = r(), t = r() * TAU, from = line(30, -10, -46)(t), p = skull(t, lerp(from, 1.45, v ** 0.8), 0.03 + r() * 0.012); m.ball(p[0], p[1], p[2], 0.03 + r() * 0.012, 7); }
      break;
    }
    case 'braids':
      cap(m, line(40, 4, -40), (t) => 0.013 + 0.003 * Math.abs(Math.sin(t * 6)));
      for (const s of [-1, 1]) for (let k = 0; k < 8; k++) { const q = k / 7; m.ball(-0.07 + 0.075 * q, -0.07 - q * 0.215, s * (0.13 + 0.018 * Math.sin(q * 3)), 0.026 - 0.008 * q, 8, 1, 0.92, 1); }
      break;
    case 'scarf':
      h(look.scarf); m.kind = KIND.CLOTH; m.gloss = 0.12;
      m.skin(30, 16, (u, v) => { // open around the face
        const t = u * TAU, a = (v * 0.985 + 0.015) * Math.PI, open = 0.74, p = open + (a / Math.PI) * (Math.PI - open), x = Math.cos(p), y = Math.sin(p) * Math.cos(t), z = Math.sin(p) * Math.sin(t), turn = Math.atan2(-z, x), lift = Math.asin(clamp(y * 0.98 + 0.03, -1, 1)), q = skull(turn, lift, 0.02 * Math.min(1, v * 9) + 0.012 * back(turn));
        return [q[0], q[1] - 0.012, q[2]];
      }, true, true);
      m.lathe(-0.02, -0.27, 0, [[0.165, -0.03], [0.17, -0.015], [0.142, 0.05], [0.118, 0.1], [0.12, 0.14], [0.09, 0.17]], 20, 1.05, 0.96);
      break;
    default: break; // bald
  }
  if (look.beard) {
    on(B.HEAD, hair, KIND.HAIR, 0.15);
    m.skin(24, 7, (u, v) => { const t = (u - 0.5) * 3.7, edge = lerp(-0.02, -0.62, Math.cos(t * 0.8) ** 2) + 0.36 * Math.exp(-((t / 0.36) ** 2)) * 0, q = lerp(edge, -1.35, v); return skull(t, q, 0.014 * Math.min(1, v * 5) * Math.min(1, (0.5 - Math.abs(u - 0.5)) * 10) + 0.006 * v); }, false, true);
  }
  if (look.glasses) {
    on(B.HEAD, look.frames, 0, 0.6);
    for (const s of [-1, 1]) {
      const c = skull(s * 0.4, 0.1, 0.014), ring = [];
      for (let k = 0; k <= 16; k++) { const q = (k / 16) * TAU; ring.push([c[0] + 0.006 - 0.012 * Math.cos(q) * 1, c[1] + Math.sin(q) * 0.036, c[2] + s * Math.cos(q) * 0.036]); }
      m.tube(ring, 0.0036, 6);
      m.tube([[c[0] - 0.004, c[1] + 0.006, c[2] + s * 0.036], [0.05, 0.022, s * 0.15], [-0.02, 0.016, s * 0.15]], 0.0032, 5);
    }
    m.tube([[0.158, 0.02, -0.028], [0.164, 0.026, 0], [0.158, 0.02, 0.028]], 0.0034, 5);
  }
  if (look.phones) {
    on(B.HEAD, '#24343a', 0, 0.35);
    const band = []; for (let k = 0; k <= 12; k++) { const q = (k / 12) * Math.PI; band.push([-0.01, Math.sin(q) * 0.205 + 0.0, Math.cos(q) * 0.168]); }
    m.tube(band, 0.0085, 6);
    for (const s of [-1, 1]) m.ball(-0.008, -0.004, s * 0.163, 0.044, 12, 0.95, 1.1, 0.5);
    if (look.phones === 'mic') { m.tube([[0.01, -0.03, -0.165], [0.09, -0.075, -0.13], [0.142, -0.085, -0.07]], 0.0036, 5, 4); m.ball(0.144, -0.085, -0.066, 0.0095, 8); }
  }
}

/* ---------- how they move ---------- */

// Vectors for one moment come from a ring instead of being made anew: 45 people move 60 times a second.
const RING = Array.from({ length: 512 }, () => [0, 0, 0]);
let last = 0;
const vec = (x, y, z) => { const p = RING[(last = (last + 1) & 511)]; p[0] = x; p[1] = y; p[2] = z; return p; };
const put = (p, x, y, z) => { p[0] = x; p[1] = y; p[2] = z; };
const plus = (a, b, k) => vec(a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k);
const norm = (p) => { const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1; return vec(p[0] / l, p[1] / l, p[2] / l); };
const over = (a, b) => vec(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
const rot = (x, y, z, a) => { const c = Math.cos(a), s = Math.sin(a); return vec(x * c - z * s, y, x * s + z * c); }; // turned to the right by a
const beyond = (p, a, b, k) => vec(p[0] + (p[0] - (a[0] + b[0]) / 2) * k, p[1] + (p[1] - (a[1] + b[1]) / 2) * k, p[2] + (p[2] - (a[2] + b[2]) / 2) * k); // where a curve from a to b has to be pulled so that it passes near p
const O = [0, 0, 0], X1 = [1, 0, 0], Y1 = [0, 1, 0], Z1 = [0, 0, 1], AWAY = [0, 0, -1], TILT = [0.12, 1, 0.07], PEN = unit([-0.25, 1, 0.25]);
const SMOOTH = ['lean', 'side', 'twist', 'swivel', 'yaw', 'pitch', 'roll', 'held'];

// Two bones from a to b: where the elbow is. pole: the way it points. b comes closer when it is out of reach
function elbow(a, b, pole) {
  const far = (UPPER + FORE) * 0.985;
  let l = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2) || 1e-4;
  if (l > far) { const k = far / l; put(b, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k); l = far; }
  const n = vec((b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l), x = (UPPER * UPPER - FORE * FORE + l * l) / (2 * l);
  return plus(plus(a, n, x), norm(plus(pole, n, -dot(pole, n))), Math.sqrt(Math.max(0, UPPER * UPPER - x * x)));
}

// place: { x, z, y } of the seat on the floor, face: the way they look, as an angle from +x to the street-side
export function createActor({ place, face, look, seed }) {
  const r = rng(seed), stand = look.stand, hip = stand ? 0.93 : 0.535, desk = look.desk, mug = look.holds === 'mug', pen = look.holds === 'pen';
  const calm = stand ? 0.02 : 0.1; // how far they lean forward when nothing happens
  const now = { lean: calm, side: 0, twist: 0, swivel: 0, yaw: 0, pitch: -0.1, roll: 0, held: 0, open: 1, l: [0.4, desk + 0.05, -0.1], r: [0.4, desk + 0.05, 0.1] }, want = structuredClone(now), { habit } = look;
  const phase = r() * 100, pace = 0.85 + r() * 0.4;
  let act = '', since = 0, blink = r() * 4, until = 0, glance = 3 + r() * 9, aside = 0;
  const cf = Math.cos(face), sf = Math.sin(face);
  // from the body's own frame to the room
  const out = (p) => vec(place.x + p[0] * cf - p[2] * sf, place.y + p[1], place.z + p[0] * sf + p[2] * cf);
  const way = (p) => vec(p[0] * cf - p[2] * sf, p[1], p[0] * sf + p[2] * cf);
  const toStreet = Math.atan2(cf, sf); // how far they would have to turn right to face the street

  const pose = (lean, pitch, yaw = 0, roll = 0) => { want.lean = lean; want.pitch = pitch; want.yaw = yaw; want.roll = roll; };
  const hands = (x, y, z) => { put(want.l, x, y, -z); put(want.r, x, y, z); };
  function type(t) {
    const beat = Math.sin(t * 0.7) > -0.55 ? 1 : 0.12;
    want.l[1] += Math.max(0, Math.sin(t * 13)) * 0.018 * beat; want.r[1] += Math.max(0, Math.sin(t * 13 + 2.2)) * 0.018 * beat;
    want.l[2] += Math.sin(t * 3.1) * 0.02; want.r[2] += Math.sin(t * 2.7) * 0.02;
  }

  function aim(time) {
    const t = time * pace + phase;
    want.side = want.twist = want.swivel = want.held = 0;
    pose(calm, -0.1);
    hands(0.42, desk + 0.035, 0.1);
    if (act === 'look') {
      const turn = toStreet;
      pose(0.02, 0.02, turn * 0.42, 0.06);
      want.swivel = turn * 0.42; want.twist = turn * 0.16;
      if (since > 0.25 && since < 2.6) { const p = rot(0.2, 0, 0.34, turn * 0.58); put(want.r, p[0], hip + 0.72, p[2] + Math.sin(time * 11) * 0.05); }
      put(want.l, 0.3, desk + 0.03, -0.12);
    } else if (act === 'read') {
      pose(0.24, -0.06, since > 0.25 ? Math.sin(time * 5) * 0.06 : 0);
      put(want.r, 0.44, desk + 0.03, 0.27); put(want.l, 0.36, desk + 0.03, -0.12);
    } else if (act === 'press') {
      pose(0.22, -0.1);
      put(want.r, 0.45, desk + 0.028 - (since < 0.12 ? 0.012 : 0), 0.27);
    } else if (act === 'glad') {
      pose(-0.06, 0.12);
      hands(0.16, hip + 0.55 + 0.42 * Math.sin(Math.min(1, since / 0.3) * Math.PI * 0.5) + Math.sin(time * 14) * 0.03, 0.3);
    } else if (act === 'caught') {
      if (since < 0.7) { pose(-0.16, -0.02); hands(0.28, hip + 0.42, 0.3); } else { pose(0.1, -0.34, 0, Math.sin(time * 1.3) * 0.05); hands(0.13, hip + 0.74, 0.15); }
    } else {
      // at work: a habit, and now and then a look around
      if (habit === 'mouse') put(want.r, 0.43 + Math.sin(t * 0.9) * 0.02, desk + 0.028, 0.28 + Math.sin(t * 1.3) * 0.02);
      else if (habit === 'phone') { pose(0, 0.02, 0, 0.12); want.held = 1; put(want.r, 0.02, hip + 0.665, 0.165); put(want.l, 0.4 + Math.sin(t * 1.7) * 0.03, desk + 0.05 + Math.max(0, Math.sin(t * 0.8)) * 0.12, -0.16); } else if (habit === 'coffee') { const sip = Math.max(0, Math.sin(t * 0.42) - 0.72) / 0.28, k = Math.min(1, sip * 2.4); want.held = 1; put(want.r, lerp(0.4, 0.2, k), lerp(desk + 0.075, hip + 0.62, k), lerp(0.24, 0.05, k)); pose(0.06 - 0.06 * k, -0.08 + 0.16 * k); } else if (habit === 'write') { want.held = 1; pose(0.2, -0.42); put(want.r, 0.4 + Math.sin(t * 5) * 0.012, desk + 0.05, 0.12 + Math.sin(t * 0.9) * 0.05 + Math.sin(t * 8) * 0.008); put(want.l, 0.36, desk + 0.025, -0.1); } else if (habit === 'think') { pose(0.16, -0.02, 0, -0.05); put(want.r, 0.2, hip + 0.545, 0.03); put(want.l, 0.36, desk + 0.03, 0.02); } else if (habit === 'back') { pose(-0.18, 0.1); hands(-0.12, hip + 0.68, 0.17); } else type(t);
      if (aside > 0) { want.yaw = look.away * 0.7; if (habit === 'type' || habit === 'mouse') want.pitch = 0.05; }
      want.lean += Math.sin(t * 0.5) * 0.012; want.pitch += Math.sin(t * 0.83) * 0.02; want.yaw += Math.sin(t * 0.37) * 0.05;
    }
  }

  // The table being written, and where this person begins in it
  let into = null, start = 0;
  const row = (bone, q, a, b, c, o) => { const i = start + bone * 12 + q * 4; into[i] = a; into[i + 1] = b; into[i + 2] = c; into[i + 3] = o; };
  // something stiff: where it is and its three directions
  function stiff(bone, o, x, y, z) { const P = out(o), X = way(x), Y = way(y), Z = way(z); for (let q = 0; q < 3; q++) row(bone, q, X[q], Y[q], Z[q], P[q]); }
  // something that bends on its way from a to c, pulled towards b. s: its side
  function bend(bone, a, b, c, s) { const D = way(s); for (let q = 0; q < 3; q++) { const p = out(q === 0 ? a : q === 1 ? b : c); row(bone, q, p[0], p[1], p[2], D[q]); } }

  return {
    act(name) { act = name; since = 0; },
    get doing() { return act; },
    // true while the pose changes a lot
    step(dt, time, still) {
      since += dt;
      if ((act === 'look' && since > 3.2) || (act === 'glad' && since > 1.5)) act = '';
      if ((glance -= dt) < 0) { if (aside > 0) { aside = 0; glance = 5 + r() * 14; } else { aside = 1; glance = 1 + r() * 1.6; } }
      if ((blink -= dt) < 0) { until = 0.13; blink = 2 + r() * 4; }
      until -= dt;
      aim(still ? phase : time);
      const k = still ? 1e9 : act === 'glad' || act === 'caught' ? 9 : act === 'look' ? 6.5 : act ? 8 : 5;
      for (const key of SMOOTH) now[key] = damp(now[key], want[key], k, dt);
      for (let q = 0; q < 3; q++) { now.l[q] = damp(now.l[q], want.l[q], k * 1.5, dt); now.r[q] = damp(now.r[q], want.r[q], k * 1.5, dt); }
      now.open = until > 0 && !still ? 0.12 : 1;
      return act !== '';
    },
    // Writes all bones into the table
    write(d, at) {
      into = d; start = at;
      const n = now, sw = n.swivel;
      stiff(B.CHAIR, O, rot(1, 0, 0, sw), Y1, rot(0, 0, 1, sw));
      // the spine, from the hip to the neck
      const pelvis = vec(0, hip, 0), up = norm(rot(Math.sin(n.lean), Math.cos(n.lean), n.side, sw)), neck = plus(pelvis, up, SPINE);
      const chest = sw + n.twist, right = rot(0, 0, 1, chest), ahead = rot(1, 0, 0, chest);
      bend(B.BODY, pelvis, plus(plus(pelvis, up, SPINE * 0.5), ahead, -0.018 * (1 + n.lean * 3)), neck, right);
      // the head: turned, nodded, then tilted
      const yaw = chest + n.yaw, cp = Math.cos(n.pitch), sp = Math.sin(n.pitch), cr = Math.cos(n.roll), sr = Math.sin(n.roll), front = rot(cp, sp, 0, yaw), aside0 = rot(0, 0, 1, yaw), up0 = over(aside0, front);
      const Y = vec(up0[0] * cr + aside0[0] * sr, up0[1] * cr + aside0[1] * sr, up0[2] * cr + aside0[2] * sr), Z = vec(aside0[0] * cr - up0[0] * sr, aside0[1] * cr - up0[1] * sr, aside0[2] * cr - up0[2] * sr);
      const mine = plus(plus(plus(neck, up, 0.075), Y, 0.125), front, 0.022);
      stiff(B.HEAD, mine, front, Y, Z);
      // the eyes close by getting flat around their own height
      stiff(B.EYES, plus(mine, Y, 0.017 * (1 - n.open)), front, vec(Y[0] * n.open, Y[1] * n.open, Y[2] * n.open), Z);

      for (let side = 0; side < 2; side++) {
        const s = side ? 1 : -1, h = side ? n.r : n.l, hand = vec(h[0], h[1], h[2]), shoulder = plus(plus(neck, up, -0.075), right, s * 0.172);
        const joint = elbow(shoulder, hand, vec(-0.35 * ahead[0] + right[0] * s * 0.55, -1, -0.35 * ahead[2] + right[2] * s * 0.55));
        const along = norm(plus(hand, joint, -1)), z = norm(over(along, Math.abs(along[1]) > 0.94 ? X1 : Y1));
        bend(side ? B.ARM2 : B.ARM, shoulder, beyond(joint, shoulder, hand, 0.62), hand, norm(over(along, TILT)));
        // hands lie flat on the desk and follow the arm when it is up
        const flat = clamp(1 - (hand[1] - desk - 0.03) / 0.12), x = norm(vec(along[0], along[1] * (1 - flat * 0.86), along[2])), y = over(z, x);
        stiff(side ? B.HAND2 : B.HAND, hand, x, y, z);
        if (side) {
          // in the hand, or waiting on the desk
          const k = n.held, p = vec(lerp(0.34, hand[0] + x[0] * 0.045 - y[0] * 0.03, k), lerp(desk + (mug ? 0.05 : 0.012), hand[1] + x[1] * 0.045 - y[1] * 0.03, k), lerp(0.36, hand[2] + x[2] * 0.045 - y[2] * 0.03, k));
          if (mug) stiff(B.HELD, p, X1, Y1, Z1);
          else if (k > 0.5) stiff(B.HELD, p, z, pen ? PEN : x, pen ? x : y);
          else stiff(B.HELD, p, Y1, X1, AWAY);
        }
        const hipbone = rot(0.02, hip - 0.02, s * 0.085, sw), knee = stand ? rot(0.03, 0.5, s * 0.1, sw) : rot(0.41, 0.5, s * 0.11, sw), foot = stand ? vec(0, 0.07, s * 0.11) : rot(0.36, 0.09, s * 0.13, sw);
        bend(side ? B.LEG2 : B.LEG, hipbone, beyond(knee, hipbone, foot, 0.7), foot, right);
      }
    },
  };
}
