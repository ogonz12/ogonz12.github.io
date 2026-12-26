// The composition: which building stands where, how tall, what it is made of, and every lamp on the shore.
// Move things here to change the picture. x = 0 is the middle of the frame, the sea wall runs along z = -850.
import { rng } from '../core.js';
import { K, Mesh, blob, block, roundRect, strip, tube, wall } from './mesh.js';
import * as T from './towers.js';

export const SHORE = -850;

const WHITE = [0.95, 0.955, 0.93], SHELL = [0.97, 0.92, 0.84], SAND = [0.91, 0.81, 0.67], AQUA = [0.56, 0.77, 0.78], SEA = [0.44, 0.63, 0.68], STEEL = [0.66, 0.73, 0.76], CLAY = [0.79, 0.63, 0.5];

// office 0 = homes (lights in twos and threes), 1 = offices (whole floors). lit = share of windows on at dusk.
const home = (tint, more) => ({ tint, office: 0, lit: 0.4, cool: 0.08, bright: 1, glass: 0.3, ...more });
const office = (tint, more) => ({ tint, office: 1, lit: 0.42, cool: 0.55, bright: 0.9, glass: 0.9, ...more });

// Long work: a generator, so world.js can build the city in short pieces. A yield may go anywhere between two buildings,
// but nothing may change places, because all of them share one row of random numbers.
export function* buildCity() {
  const m = new Mesh(1 << 17), towers = [], lamps = [], r = rng(2217);

  // Adds one building. fixed ones never move; the others can be lowered by the layout so the name stays readable.
  const add = (make, place, look = {}, opt = {}) => {
    m.id = towers.length;
    m.counting = (opt.layer ?? 1) <= 2; // further back the windows melt into an average, so they are not counted
    const i0 = m.idx.n, tops = make(m, place) || [];
    towers.push({ id: m.id, x: place.x, z: place.z, tops, look: { ...home(WHITE), ...look }, i0, i1: m.idx.n, fixed: false, layer: 1, seed: Math.floor(r() * 9000), ...opt });
    return towers[towers.length - 1];
  };
  // size in metres; tint 0 warm, 1 cool, 2 beacon; id ties the lamp to a tower that may be lowered
  const lamp = (x, y, z, size, tint = 0, id = 0, phase = 0) => lamps.push({ x, y, z, size, tint, id, phase });

  /* ---------- 0: the ground, always tower 0 ---------- */

  add((mm) => {
    // sea wall and the dark land behind it
    block(mm, { x: 0, z: SHORE - 6, y0: -1, y1: 1.4, w: 3600, d: 12, r: 0.5, seg: 1, tone: 120 });
    block(mm, { x: 0, z: SHORE - 900, y0: -1, y1: 1.6, w: 9000, d: 1770, r: 0.5, seg: 1, tone: 20 });
  }, { x: 0, z: SHORE }, {}, { fixed: true });

  const shore = (make, place, look) => add(make, place, { ...home(WHITE), lit: 0.34, ...look }, { fixed: true, layer: 0 });

  yield;
  shore(T.museum, { x: -214, z: -872, w: 82, d: 24, H: 15 }, { tint: WHITE });
  shore(T.lowrise, { x: -352, z: -874, w: 74, d: 20, H: 13 }, { tint: SHELL });
  shore(T.lowrise, { x: -128, z: -874, w: 58, d: 20, H: 17 }, { tint: WHITE });
  yield;
  shore(T.lowrise, { x: -62, z: -872, w: 46, d: 18, H: 11, r: 8 }, { tint: SAND });
  const pier = shore(T.lowrise, { x: 12, z: -872, w: 64, d: 18, H: 16, r: 8.8 }, { tint: WHITE });
  yield;
  shore(T.shells, { x: 88, z: -872, w: 66, d: 20, H: 14 }, { tint: WHITE });
  shore(T.lowrise, { x: 166, z: -874, w: 62, d: 20, H: 18 }, { tint: SHELL });
  shore(T.lowrise, { x: 238, z: -872, w: 54, d: 18, H: 11 }, { tint: WHITE });
  yield;
  shore(T.lowrise, { x: 306, z: -874, w: 58, d: 20, H: 15 }, { tint: SAND });
  shore(T.lowrise, { x: 382, z: -872, w: 70, d: 20, H: 12 }, { tint: WHITE });
  for (const s of [-1, 1]) {
    shore(T.lowrise, { x: s * 470, z: -873, w: 66, d: 20, H: 15 }, { tint: SHELL });
    shore(T.lowrise, { x: s * 556, z: -873, w: 74, d: 20, H: 12 }, { tint: WHITE });
    shore(T.lowrise, { x: s * 650, z: -873, w: 80, d: 20, H: 16 }, { tint: SAND });
    yield;
  }

  // The rooftop sign. Blank from the shore.
  const sign = { x: 12, y: 24, z: -864, w: 46, h: 7.6 };
  m.id = pier.id;
  block(m, { x: sign.x, z: sign.z - 0.6, y0: sign.y - sign.h / 2 - 0.5, y1: sign.y + sign.h / 2 + 0.5, w: sign.w + 1.2, d: 0.8, r: 0.3, seg: 1, tone: 96 });
  for (const e of [-1, 1]) block(m, { x: sign.x, z: sign.z - 0.1, y0: sign.y + e * (sign.h / 2 + 0.3) - 0.2, y1: sign.y + e * (sign.h / 2 + 0.3) + 0.2, w: sign.w + 1.2, d: 0.4, r: 0.1, seg: 1, tone: 230 });
  for (let i = -2; i <= 2; i++) tube(m, [[sign.x + i * 11, 16, sign.z - 1], [sign.x + i * 11, 20.5, sign.z - 1]], 0.25, { tone: 120, sides: 4 });

  /* ---------- 1: the front row, left to right ---------- */

  add(T.sail, { x: -424, z: -912, w: 46, H: 212, side: 1 }, home(WHITE, { lit: 0.36 }), { hero: true }); yield;
  add(T.condo, { x: -372, z: -926, w: 42, H: 143, waves: 3, amp: 0.8, turn: 0.24, side: -1 }, home(SHELL, { lit: 0.3 })); yield;
  add(T.drum, { x: -318, z: -910, r: 17, H: 148, lean: 0.35 }, office(AQUA, { lit: 0.3 })); yield;
  add(T.condo, { x: -222, z: -918, w: 48, d: 21, H: 152, waves: 2, amp: 1.1, turn: 0.17, side: 1 }, home(WHITE, { lit: 0.38 })); yield;
  add(T.steps, { x: -160, z: -914, H: 172, side: 1 }, office(SEA, { lit: 0.27 })); yield;
  add(T.twist, { x: -92, z: -908, w: 33, H: 184 }, home(WHITE, { lit: 0.36 }), { hero: true }); yield;
  add(T.slim, { x: -58, z: -962, w: 20, d: 22, H: 112 }, office(STEEL, { lit: 0.2 })); yield;
  const spire = add(T.needle, { x: -29.7, z: -916, H: 196, mast: 62 }, office(AQUA, { lit: 0.5, cool: 0.35 }), { hero: true, needle: true }); yield;
  add(T.twins, { x: 50, z: -908, H: 156 }, home(STEEL, { lit: 0.3, glass: 0.75, cool: 0.2 })); yield;
  add(T.exo, { x: 106, z: -910, w: 37, H: 186 }, office(SEA, { lit: 0.33, cool: 0.25 }), { hero: true }); yield;
  add(T.condo, { x: 153, z: -924, w: 42, H: 140, waves: 1, amp: 1.2, turn: 0.13, side: -1 }, home(SAND, { lit: 0.42 })); yield;
  add(T.stack, { x: 200, z: -910, w: 34, H: 92, n: 4 }, home(WHITE, { lit: 0.4 })); yield;
  const crown = add(T.lattice, { x: 249, z: -914, w: 33, H: 138 }, office(SEA, { lit: 0.22 }), { hero: true }); yield;
  add(T.slim, { x: 291, z: -932, w: 23, d: 24, H: 176 }, home(STEEL, { lit: 0.26, glass: 0.8 })); yield;
  add(T.condo, { x: 334, z: -916, w: 44, H: 134, waves: 2, amp: 1, turn: -0.2, side: 1 }, home(WHITE, { lit: 0.42 })); yield;
  add(T.stack, { x: 383, z: -912, w: 38, H: 82, n: 4, shift: [3, -3, 4, -2] }, home(SHELL, { lit: 0.36 })); yield;
  add(T.bud, { x: 430, z: -910, r: 18.5, H: 200 }, office(AQUA, { lit: 0.4, cool: 0.4 }), { hero: true }); yield;

  // beyond the usual frame, for very wide screens and for parallax at the edges
  add(T.plain, { x: -478, z: -920, w: 34, H: 118, kind: K.BALC, top: 'step' }, home(SHELL)); yield;
  add(T.condo, { x: -530, z: -922, w: 46, H: 146, waves: 2 }, home(WHITE)); yield;
  add(T.plain, { x: -582, z: -915, w: 30, H: 168, top: 'round' }, office(SEA)); yield;
  add(T.plain, { x: -640, z: -915, w: 44, H: 110, kind: K.BALC, top: 'flat' }, home(SAND)); yield;
  add(T.plain, { x: 482, z: -920, w: 36, H: 130, kind: K.BALC, top: 'frame' }, home(WHITE)); yield;
  add(T.steps, { x: 540, z: -914, H: 158, side: -1 }, office(STEEL)); yield;
  add(T.condo, { x: 600, z: -920, w: 44, H: 126, waves: 3, side: -1 }, home(SHELL)); yield;
  add(T.plain, { x: 655, z: -915, w: 34, H: 150, top: 'slant' }, office(SEA)); yield;

  /* ---------- 2: the second row, seen through the gaps ---------- */

  const tints = [WHITE, SHELL, SAND, AQUA, SEA, STEEL, CLAY, WHITE];
  const second = [
    [-660, 40, 130, 'flat', 1], [-600, 34, 168, 'spire', 1], [-545, 40, 118, 'step', -1], [-498, 30, 176, 'slant', 1],
    [-452, 38, 132, 'flat', -1], [-396, 34, 164, 'round', 1], [-346, 38, 122, 'step', 1], [-250, 26, 58, 'flat', -1],
    [-206, 34, 124, 'flat', -1], [-190, 26, 168, 'slant', -1], [-128, 32, 148, 'step', 1], [-66, 26, 134, 'flat', 1], 
    [38, 28, 112, 'flat', 1], [82, 32, 160, 'frame', 1], [140, 34, 162, 'slant', 1], [180, 26, 118, 'round', 1], [222, 32, 126, 'step', -1],
    [272, 32, 148, 'flat', 1], [316, 28, 158, 'spire', -1], [358, 36, 112, 'step', 1], [408, 30, 152, 'flat', 1], [470, 36, 116, 'round', 1],
    [520, 34, 170, 'slant', 1], [572, 40, 122, 'flat', 1], [628, 32, 160, 'frame', 1], [680, 38, 118, 'step', 1],
  ];
  for (const [i, [x, w, H, top, side]] of second.entries()) {
    const z = -1040 - ((i * 53) % 90), k = -z / 900, glassy = (i * 7) % 3 === 0;
    add(T.plain, { x: x * k, z, w: w * 1.06, d: 24 + (i % 3) * 4, r: 4 + (i % 4) * 2.6, H: H * 1.08, top, side, kind: glassy ? K.GLASS : i % 3 === 1 ? K.PUNCH : K.BALC, bay: 3.4 + (i % 3) * 0.4 },
      (glassy ? office : home)(tints[(i * 5) % 8], { lit: 0.16 + r() * 0.24 }), { layer: 2 });
    yield;
  }

  // a small hotel behind the sign, low enough to leave the brightest piece of sky open
  add(T.condo, { x: 5, z: -985, w: 42, d: 18, r: 8.5, H: 54, waves: 2, amp: 0.8, blade: false }, home(SHELL, { lit: 0.46 }), { layer: 2 });

  /* ---------- 3 to 5: dissolving into the haze ---------- */

  // The far skyline rises and falls in slow waves, lowest behind the needle where the sun went down.
  const swell = (u, a) => 0.62 + 0.24 * Math.sin(u * 5.3 + a) + 0.18 * Math.sin(u * 11.7 + a * 2.1) - 0.34 * Math.exp(-(((u - 0.05) / 0.12) ** 2));
  const rows = [
    { z: -1420, step: 50, hi: 190, layer: 3 }, { z: -1980, step: 62, hi: 235, layer: 4 }, { z: -2900, step: 84, hi: 290, layer: 5 },
  ];
  for (const [j, row] of rows.entries()) {
    const span = -row.z * 0.72;
    for (let x = -span; x < span; x += row.step * (0.62 + r() * 0.7)) {
      const w = row.step * (0.42 + r() * 0.36), H = Math.max(34, row.hi * swell(x / span, j * 1.9) * (0.66 + r() * 0.5));
      const top = ['flat', 'step', 'slant', 'round', 'flat', 'spire', 'step', 'frame'][Math.floor(r() * 8)];
      add(T.plain, { x, z: row.z - r() * 160, w, d: w * 0.8, r: w * (0.08 + r() * 0.3), H, top, side: r() < 0.5 ? -1 : 1, kind: r() < 0.5 ? K.GLASS : K.PUNCH, bay: 3.8 },
        home(tints[Math.floor(r() * 8)], { lit: 0.26 + r() * 0.18, cool: 0.2, office: r() < 0.4 ? 1 : 0 }), { layer: row.layer });
      yield;
    }
  }

  /* ---------- the elevated rail ---------- */

  m.id = 0;
  const RAIL = { y: 19, z: -887 };
  block(m, { x: 0, z: RAIL.z, y0: RAIL.y - 1.6, y1: RAIL.y, w: 1500, d: 4, r: 0.4, seg: 1, tone: 190 });
  for (let x = -735; x <= 735; x += 30) block(m, { x, z: RAIL.z, y0: 0, y1: RAIL.y - 1.5, w: 1.5, d: 2, r: 0.6, tone: 150 });

  /* ---------- trees, palms and lamps along the bay walk ---------- */

  // Two belts of trees, the far one taller, with gaps where the paths meet the water.
  const crowns = (every, lo, hi, gaps, seed) => {
    const list = [];
    for (let x = -724; x < 724; x += every * (0.35 + r() * 1.3)) if (r() > gaps) list.push([x, lo * 0.5 + r() * lo * 0.75, lo + r() ** 1.6 * (hi - lo)]);
    const leaf = (x) => 0.42 * Math.sin(x * 1.9 + seed) + 0.34 * Math.sin(x * 3.7 + seed * 2) + 0.24 * Math.sin(x * 7.3 + seed * 3) + 0.16 * Math.sin(x * 13.1);
    // the crowns stand from left to right and no crown is wider than this, so only the neighbours are asked
    const reach = lo * 1.25;
    let first = 0;
    return (x) => {
      let y = 0.8;
      while (first > 0 && list[first - 1][0] > x - reach) first--;
      while (first < list.length && list[first][0] < x - reach) first++;
      for (let i = first; i < list.length && list[i][0] < x + reach; i++) {
        const [cx, w, hh] = list[i], u = (x - cx) / w;
        if (u > -1 && u < 1) y = Math.max(y, hh * (0.35 + 0.65 * (1 - u * u) ** 0.8));
      }
      return y + leaf(x) * Math.min(1, y / 4);
    };
  };
  yield* T.treeline(m, { x0: -720, x1: 720, z: SHORE - 7.5, y: 1.2, step: 0.8, height: crowns(4.2, 4.6, 11, 0.16, 1), tone: 100 });
  yield* T.treeline(m, { x0: -720, x1: 720, z: SHORE - 3, y: 1.2, step: 0.8, height: crowns(4, 2, 5.4, 0.5, 5), tone: 60 });
  for (let x = -700; x < 700; x += 5 + r() ** 2 * 34) {
    T.palm(m, { x, y: 1.2, z: SHORE - 2.4 - r() * 6, h: 9 + r() * 9, lean: (r() - 0.5) * 3.4, fronds: 9, leaf: 4.6, spin: r() * 6, rnd: r });
    yield;
  }
  // Lamps gather around the paths and leave dark stretches between them.
  for (let x = -712; x < 712; x += 5 + r() * 22) {
    const near = Math.sin(x * 0.021 + 1.2) + Math.sin(x * 0.047) > -0.55;
    if (near) lamp(x, 3.6 + r() * 2.4, SHORE - 1 - r() * 5, 0.8 + r() ** 2 * 1.5, r() < 0.14 ? 1 : 0, 0, r());
    if (r() < 0.55) lamp(x + r() * 12, 1.8, SHORE + 0.4, 0.55 + r() * 0.3, r() < 0.2 ? 1 : 0, 0, r());
    if (r() < 0.22) lamp(x + r() * 9, 9 + r() * 8, SHORE - 10, 0.9 + r() * 0.5, 0, 0, r());
  }

  /* ---------- the causeway on the right ---------- */

  yield;
  const deck = (t) => [742 - 470 * t, 7 + 15 * Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 1.3, -520 - 345 * t];
  causeway(m, deck);
  for (let i = 0; i <= 26; i++) { const p = deck(i / 26); lamp(p[0], p[1] + 5.4, p[2], 1.15, 0, 0, r()); }

  /* ---------- a spoil island with palms, close on the left ---------- */

  const isle = { x: -128, z: -262 };
  blob(m, isle.x, -0.6, isle.z, 58, 1.9, 9, { tone: 40, rows: 5, cols: 26, wob: (k) => Math.sin(k * 2.1) * 0.05 });
  const scrub = (x) => { const u = (x - isle.x) / 50; return Math.max(0.2, (1 - u * u) * 2.1 + 0.5 * Math.sin(x * 0.55) + 0.34 * Math.sin(x * 1.3 + 1) + 0.2 * Math.sin(x * 3.1) + 0.13 * Math.sin(x * 6.7)); };
  yield* T.treeline(m, { x0: isle.x - 50, x1: isle.x + 50, z: isle.z + 6, y: 0.3, step: 0.35, height: scrub, tone: 44 });
  const palms = [[-34, 12.5, 2.4], [-23, 17.6, -1.6], [-15, 13.4, 3.1], [1, 10.8, -2.6], [10, 19.4, 2.2], [17, 14.6, 4.2], [30, 11.4, -2], [39, 9.2, 2.8]];
  for (const [i, [dx, h, lean]] of palms.entries()) {
    yield;
    T.palm(m, { x: isle.x + dx, y: 0.8, z: isle.z + 3 + (i % 3), h, lean, fronds: 15, leaf: 4.6 + (i % 3) * 0.5, fine: true, spin: i * 1.3, rnd: r });
  }

  /* ---------- beacons ---------- */

  const tip = spire.tops[spire.tops.length - 1];
  lamp(spire.x, tip.y + 0.6, spire.z + 1, 3.4, 2, spire.id, 0);
  lamp(crown.x, crown.tops[1].y + 1.4, crown.z + 14, 2.4, 2, crown.id, 0.55);

  return { mesh: m, towers, lamps, sign, rail: RAIL, deck, spire };
}

function causeway(m, deck) {
  const n = 40, pts = Array.from({ length: n + 1 }, (_, i) => deck(i / n));
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const [x, y, z] = pts[i];
    const a = m.v(x, y - 1.5, z, 0.59, 0, 0.8, 0, 0, K.SOLID, 170), b = m.v(x, y + 0.9, z, 0.59, 0, 0.8, 0, 0, K.SOLID, 210);
    const c = m.v(x - 9, y - 1.5, z - 9, 0, -1, 0, 0, 0, K.SOLID, 60), d = m.v(x, y - 1.5, z, 0, -1, 0, 0, 0, K.SOLID, 60);
    // the deck runs right to left as it recedes, so the visible side is wound the other way
    if (prev) { m.quad(a, prev[0], prev[1], b); m.quad(c, prev[2], prev[3], d); }
    prev = [a, b, c, d];
    if (i % 3 === 1 && i < n) {
      for (const s of [-1, 1]) strip(m, [[x - 4 + s * 0.6, -1, z - 4], [x - 4 + s * 3.4, y - 1.4, z - 4]], (t) => 0.55 + 0.35 * t, { tone: 120 });
    }
  }
}

/* ---------- moving things, each built around its own origin ---------- */

export function buildTrain() {
  const m = new Mesh(1 << 10);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 14.6, o = roundRect(14, 3.2, i === 0 || i === 3 ? 1.5 : 0.7, 4);
    wall(m, o, { x, z: 0, y0: 0.3, y1: 1.3, kind: K.SOLID, tone: 250, windows: false });
    wall(m, o, { x, z: 0, y0: 1.3, y1: 2.9, kind: K.LIGHT, tone: 190, windows: false });
    wall(m, o, { x, z: 0, y0: 2.9, y1: 3.7, kind: K.SOLID, tone: 250, windows: false });
  }
  return m;
}

// A slim motor yacht, bow to the right.
export function buildBoat() {
  const m = new Mesh(1 << 10), n = 22;
  // the side of the hull: a sheer line that rises to the bow over a flat keel line
  const top = (t) => 1.5 + 1.1 * t ** 1.8, x0 = (t) => -8 + 14.6 * t, x1 = (t) => -8.2 + 17.6 * t, z = (t) => 2 * (1 - t ** 3);
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = m.v(x0(t), -0.3, z(t), 0, -0.45, 0.85, 0, 0, K.SOLID, 255), b = m.v(x1(t), top(t), z(t) + 0.3, 0, 0.1, 0.95, 0, 0, K.SOLID, 255);
    if (prev) m.quad(prev[0], a, b, prev[1]);
    prev = [a, b];
  }
  // cabin: a long wedge of lit glass under a thin roof, and a mast
  const side = (pts, kind, tone, zz) => {
    const ids = pts.map(([px, py]) => m.v(px, py, zz, 0, 0.15, 1, 0, 0, kind, tone));
    for (let i = 2; i < ids.length; i++) m.tri(ids[0], ids[i - 1], ids[i]);
  };
  side([[-6, 1.4], [4.6, 1.9], [1.2, 3.2], [-5.6, 3.2]], K.LIGHT, 95, 1.6);
  side([[-7, 3.15], [1.7, 3.15], [1.1, 3.55], [-7, 3.55]], K.SOLID, 255, 1.8);
  side([[-4.6, 3.5], [-0.6, 3.5], [-1.7, 4.5], [-4.4, 4.5]], K.SOLID, 90, 1.2);
  side([[-5.4, 4.45], [-1.2, 4.45], [-1.6, 4.75], [-5.4, 4.75]], K.SOLID, 255, 1.4);
  strip(m, [[-3.6, 4.7, 1], [-4.2, 7.2, 1]], 0.09, { tone: 220 });
  return m;
}

// A small winged pod with four rotors.
export function buildTaxi() {
  const m = new Mesh(1 << 9);
  blob(m, 0, 0, 0, 3.4, 1.25, 1.3, { kind: K.SOLID, tone: 235, rows: 6, cols: 12 });
  strip(m, [[-6.4, 1.1, 0.4], [6.4, 1.1, 0.4]], 0.16, { tone: 235 });
  for (const x of [-6, -3.6, 3.6, 6]) {
    strip(m, [[x, 1.1, 0.5], [x, 1.8, 0.5]], 0.22, { tone: 200 });
    strip(m, [[x - 1.7, 1.9, 0.5], [x + 1.7, 1.9, 0.5]], 0.07, { tone: 160 });
  }
  return m;
}

export function buildWheel() {
  const m = new Mesh(1 << 12);
  T.wheelRim(m, { R: 31 });
  return m;
}

