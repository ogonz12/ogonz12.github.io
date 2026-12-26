// The buildings. Each function adds one building to the mesh and returns the outline of its top:
// [{ x0, x1, y, slim }] in metres around the tower's own x. The layout uses it to keep the name readable.
import { K, FLOOR, roundRect, oval, moved, along, wall, loft, slab, lid, fins, block, tube, strip, blob } from './mesh.js';

const floors = (h) => Math.max(1, Math.round(h / FLOOR));
const range = (n) => Array.from({ length: n }, (_, i) => i);

/* ---------- landmark towers ---------- */

// Miami condo: a rounded slab wrapped in white balconies whose edges ripple from floor to floor.
export function condo(m, { x, z, w = 44, d = 20, r = 9, H = 130, out = 1.9, amp = 0.9, waves = 2, turn = 0.2, side = 1, blade = true }) {
  const n = floors(H), top = n * FLOOR, core = roundRect(w, d, r, 6);
  const bays = wall(m, core, { x, z, y1: top, kind: K.BALC, bay: 3.9 });
  for (let k = 2; k <= n; k++) {
    slab(m, core, { x, z, y: k * FLOOR - 0.3, h: k === n ? 0.7 : 1.1, row: k, bays, out: (a) => out + amp * Math.sin(a * waves + k * turn) });
  }
  const pent = moved(roundRect(w * 0.56, d * 0.66, r * 0.7, 5), { dx: side * w * 0.07 });
  wall(m, pent, { x, z, y0: top, y1: top + 7, row0: n, floor: 3.5, bay: 3.6 });
  slab(m, pent, { x, z, y: top + 7, h: 0.7, row: n + 2, out: 2.6 });
  const tops = [
    { x0: -w / 2 - out, x1: w / 2 + out, y: top + 0.5 },
    { x0: side * w * 0.07 - w * 0.28 - 2.6, x1: side * w * 0.07 + w * 0.28 + 2.6, y: top + 7.7 },
  ];
  if (blade) {
    const bx = -side * (w / 2 - 7);
    block(m, { x: x + bx, z, y1: top + 12, w: 2.4, d: d + 2 * out + 2.6, r: 1.1, seg: 3, tone: 215 });
    tops.push({ x0: bx - 1.6, x1: bx + 1.6, y: top + 12, slim: true });
  }
  return tops;
}

// Every floor plate is turned a little further than the one below.
export function twist(m, { x, z, w = 32, H = 180, turn = 1.75, start = -0.35 }) {
  const n = floors(H), plan = roundRect(w, w * 0.9, 7.5, 5);
  const at = (k) => moved(plan, { rot: start + turn * (k / n), k: 1 - 0.14 * (k / n) ** 1.6 });
  const bays = loft(m, at, range(n + 1).map((k) => k * FLOOR), { x, z, kind: K.BALC, bay: 3.8 });
  for (let k = 2; k <= n; k++) slab(m, at(k), { x, z, y: k * FLOOR - 0.3, h: k === n ? 1.6 : 0.95, row: k, bays, out: 1.5 });
  const lamp = moved(at(n), { k: 0.55 });
  wall(m, lamp, { x, z, y0: n * FLOOR, y1: n * FLOOR + 6, row0: n, bay: 3, floor: 6 });
  slab(m, lamp, { x, z, y: n * FLOOR + 6, h: 0.6, row: n + 1, out: 0.8 });
  return [{ x0: -w * 0.56, x1: w * 0.56, y: n * FLOOR + 1.6 }, { x0: -w * 0.3, x1: w * 0.3, y: n * FLOOR + 6.6 }];
}

// A family of glass volumes standing shoulder to shoulder at different heights.
export function steps(m, { x, z, H = 170, side = 1, parts }) {
  const tops = [];
  const set = parts || [[0, 0, 23, 24, 1], [-14.5, -2, 17, 21, 0.83], [13.5, -1, 16, 22, 0.66], [1.5, 8, 26, 15, 0.44]];
  for (const [dx0, dz, w, d, k] of set) {
    const dx = dx0 * side, h = floors(H * k) * FLOOR, o = moved(roundRect(w, d, 4.6, 5), { dx, dz });
    const bays = wall(m, o, { x, z, y1: h, bay: 2.9 });
    fins(m, o, { x, z, y0: 0, y1: h + 1.8, bays, every: 2, out: 0.75, wide: 0.5, tone: 225 });
    slab(m, o, { x, z, y: h - 0.2, h: 1.5, row: 99, out: 0.25, soffit: false });
    tops.push({ x0: dx - w / 2 - 1, x1: dx + w / 2 + 1, y: h + 1.8 });
  }
  return tops;
}

// A drum with fine ribs, cut at an angle so its oval roof faces the bay.
export function drum(m, { x, z, r = 17, H = 150, lean = 0.5, back = 0.75 }) {
  const o = oval(r, r, 40), top = (px, pz) => H + px * lean - pz * back;
  const bays = wall(m, o, { x, z, y1: top, bay: 3.3 });
  fins(m, o, { x, z, y0: 0, y1: (px, pz) => top(px, pz) + 1.4, bays, every: 1, out: 1, wide: 0.5, tone: 240 });
  const rim = range(41).map((i) => { const p = o[i]; return [x + p.x * 1.05, top(p.x, p.z) + 1, z + p.z * 1.05]; });
  tube(m, rim, 0.8, { tone: 250, sides: 5 });
  lid(m, o, { x, z, y: (px, pz) => top(px, pz) - 1.5, dir: 1, kind: K.SOLID, tone: 130, n: [-lean, 1, back] });
  return [
    { x0: -r - 1, x1: 0, y: H + r * back * 0.8 + 2 },
    { x0: 0, x1: r + 1, y: H + r * back * 0.8 + r * lean * 0.8 + 2 },
  ];
}

// Straight on one side, one long curve on the other, like a sail filling.
export function sail(m, { x, z, w = 46, d = 19, H = 205, side = 1 }) {
  const n = 44, wide = (t) => w * (1 - 0.9 * t ** 2.5);
  const edge = (t) => side * (wide(t) - w / 2);
  const at = (k) => {
    const t = k / n, wd = Math.max(1.6, wide(t));
    const o = roundRect(wd, d * (1 - 0.5 * t * t), Math.min(6, wd * 0.45), 5);
    return moved(o, { dx: -side * (w - wd) / 2 });
  };
  loft(m, at, range(n + 1).map((k) => (k / n) * H), { x, z, kind: K.BALC, bay: 3.7, planar: true });
  const curve = range(n + 1).map((k) => { const t = k / n; return [x + edge(t), t * H, z + d * 0.18 * (1 - t)]; });
  tube(m, curve, (t) => 1.5 - 0.5 * t, { tone: 255, sides: 6 });
  tube(m, [[x - side * w / 2, 0, z], [x - side * w / 2, H, z], [x - side * (w / 2 - 0.4), H + 18, z]], (t) => 1.1 - 0.75 * t, { tone: 255 });
  return [0.55, 0.75, 0.9, 1].map((t) => {
    const a = -w / 2, b = a + wide(t - 0.08);
    return side > 0 ? { x0: a, x1: b, y: t * H } : { x0: -b, x1: -a, y: t * H };
  });
}

// Two slender towers with a glazed bridge and a garden between them.
export function twins(m, { x, z, H = 150, w = 20, gap = 15, at = 0.6 }) {
  const plan = oval(w / 2, 11, 30, 3), tops = [];
  for (const s of [-1, 1]) {
    const h = floors(H * (s < 0 ? 1 : 0.87)) * FLOOR, cx = (s * (w + gap)) / 2;
    const bays = wall(m, plan, { x: x + cx, z, y1: h, bay: 2.8 });
    fins(m, plan, { x: x + cx, z, y0: 0, y1: h, bays, every: 2, out: 0.7, wide: 0.55 });
    // rounded shoulders
    const up = range(7).map((i) => i / 6);
    loft(m, (k) => moved(plan, { k: Math.sqrt(1 - (up[k] * 0.93) ** 2) }), up.map((t) => h + t * 9), { x: x + cx, z, kind: K.GLASS, bays, floor: FLOOR, windows: false, extra: 1 });
    tops.push({ x0: cx - w / 2 - 1, x1: cx + w / 2 + 1, y: h + 3 }, { x0: cx - w / 4, x1: cx + w / 4, y: h + 9 });
  }
  const y = floors(H * at) * FLOOR, pod = roundRect(w * 2 + gap + 9, 17, 8.4, 7);
  wall(m, pod, { x, z: z + 1, y0: y, y1: y + 7.6, row0: 200, floor: 3.8, bay: 2.7 });
  slab(m, pod, { x, z: z + 1, y: y + 7.6, h: 1.2, out: 1.1, row: 202 });
  slab(m, pod, { x, z: z + 1, y: y - 1, h: 1.1, out: 0.6, row: 200, soffit: false });
  lid(m, moved(pod, { k: 1.03 }), { x, z: z + 1, y: y - 1, dir: -1, kind: K.SOFFIT, row: 199.6, extra: 90 });
  for (let i = -5; i <= 5; i++) blob(m, x + i * 4.6, y + 10.2 + (i % 2), z + 2, 2.6, 2.3, 2.6, { rows: 3, cols: 6 });
  return tops;
}

// A white skeleton that flows over a glass body.
export function exo(m, { x, z, w = 36, d = 24, H = 186 }) {
  const n = floors(H), top = n * FLOOR, body = roundRect(w, d, 7, 6);
  wall(m, body, { x, z, y1: top, bay: 2.8 });
  const shell = moved(body, { k: 1.045 }), mid = shell.len / 2;
  const on = (s, y) => { const p = along(shell, mid + s); return [x + p.x + p.nx * 0.5, y, z + p.z + p.nz * 0.5]; };
  const line = (f, r) => tube(m, range(47).map((i) => { const t = i / 46; return on(f(t), t * (top + 9)); }), r, { tone: 255, sides: 6 });
  const wave = (t) => Math.cos(t * Math.PI * 2 * 1.55);
  for (const s of [-1, 1]) {
    line((t) => s * (8.6 + 6.2 * wave(t)), (t) => 1.75 - 0.75 * t);
    line((t) => s * (22.4 - 5.4 * wave(t)), (t) => 1.85 - 0.8 * t);
    line((t) => s * (32 + 1.4 * wave(t)), (t) => 1.6 - 0.6 * t);
  }
  const crown = moved(body, { k: 0.8 });
  wall(m, crown, { x, z, y0: top, y1: top + 7, row0: n, floor: 7, bay: 3 });
  slab(m, crown, { x, z, y: top + 7, h: 1, out: 1.6, row: n + 1 });
  return [{ x0: -w / 2 - 1.5, x1: w / 2 + 1.5, y: top + 1 }, { x0: -w * 0.42, x1: w * 0.42, y: top + 9 }];
}

// A diagonal net over dark glass; above the roof the net carries on as an open crown.
export function lattice(m, { x, z, w = 33, H = 140, crown = 25 }) {
  const n = floors(H), top = n * FLOOR, body = roundRect(w, w * 0.88, 10, 6);
  const bays = wall(m, body, { x, z, y1: top, bay: 3 });
  slab(m, body, { x, z, y: top - 0.4, h: 1.3, out: 0.2, row: n, bays, soffit: false });
  const net = moved(body, { k: 1.03 }), all = top + crown, count = 14, per = net.len / count, rise = 26;
  for (let i = 0; i < count; i++) {
    for (const dir of [-1, 1]) {
      let run = [];
      const flush = () => { if (run.length > 1) tube(m, run, 0.5, { tone: 245, sides: 4 }); run = []; };
      for (let y = 0; y <= all + 0.01; y += rise / 4) {
        const s = (((i * per + (dir * y * per) / rise) % net.len) + net.len) % net.len, p = along(net, s);
        // the back of the net only shows above the roof
        if (p.nz > -0.1 || y > top - rise / 4) run.push([x + p.x, Math.min(y, all), z + p.z]); else flush();
      }
      flush();
    }
  }
  tube(m, net.map((p) => [x + p.x, all, z + p.z]), 0.8, { tone: 255, sides: 5 });
  const core = roundRect(w * 0.42, w * 0.4, 4, 4);
  wall(m, core, { x, z, y0: top, y1: top + 11, row0: n, floor: 5.5, bay: 2.6 });
  return [{ x0: -w / 2 - 1, x1: w / 2 + 1, y: top + 1 }, { x0: -w / 2 - 1, x1: w / 2 + 1, y: all, open: true }];
}

// A tapering needle with a small observation ring and a mast.
export function needle(m, { x, z, H = 200, mast = 62, r = 10.5 }) {
  const n = floors(H), plan = oval(1, 1, 28), R = (t) => r * (1 - t) ** 0.72 * (1 - 0.18 * t) + 1.25;
  loft(m, (k) => moved(plan, { k: R(k / n) }), range(n + 1).map((k) => k * FLOOR), { x, z, bays: 18 });
  for (let i = 0; i < 9; i++) {
    const a = ((i - 4) / 4) * 1.5;
    tube(m, range(21).map((k) => { const t = k / 20, q = R(t) + 0.25; return [x + Math.sin(a) * q, t * n * FLOOR, z + Math.cos(a) * q]; }), (t) => 0.42 - 0.2 * t, { tone: 250, sides: 4 });
  }
  const pod = 0.7, y = floors(H * pod) * FLOOR, pr = R(pod);
  const shape = [[-3.6, 0.2], [-2, 3.2], [0, 5.4], [1.4, 5.8]];
  loft(m, (k) => moved(plan, { k: pr + shape[k][1] }), shape.map((s) => y + s[0]), { x, z, kind: K.SOLID, tone: 250, windows: false });
  wall(m, moved(plan, { k: pr + 5.3 }), { x, z, y0: y + 1.4, y1: y + 4.6, row0: 200, floor: 3.2, bays: 24 });
  slab(m, moved(plan, { k: pr + 5.3 }), { x, z, y: y + 4.6, h: 0.8, out: 0.9, row: 201 });
  tube(m, [[x, H - 4, z], [x, H + mast * 0.5, z], [x, H + mast, z]], (t) => 1.1 - 0.85 * t, { tone: 235 });
  return [
    { x0: -pr - 6.5, x1: pr + 6.5, y: y + 5.4 },
    { x0: -R(0.85), x1: R(0.85), y: H * 0.93 },
    { x0: -1.6, x1: 1.6, y: H + 4, slim: true },
    { x0: -1, x1: 1, y: H + mast, mast: true },
  ];
}

// Swells in the middle and closes like a bud, with ribs spiralling up it.
export function bud(m, { x, z, r = 18, H = 190, turn = 1.9 }) {
  const n = floors(H), plan = oval(1, 1, 34);
  const R = (t) => r * (0.77 + 0.25 * Math.sin(Math.PI * Math.min(1, t / 0.86))) * (t < 0.78 ? 1 : Math.sqrt(Math.max(0.004, 1 - ((t - 0.78) / 0.222) ** 2)));
  loft(m, (k) => moved(plan, { k: R(k / n) }), range(n + 1).map((k) => k * FLOOR), { x, z, bays: 34 });
  for (let i = 0; i < 16; i++) {
    let run = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40, a = (i / 16) * Math.PI * 2 + t * turn, q = R(t) + 0.35;
      if (Math.cos(a) > -0.15) run.push([x + Math.sin(a) * q, t * n * FLOOR, z + Math.cos(a) * q]);
      else { if (run.length > 1) tube(m, run, 0.5, { tone: 250, sides: 4 }); run = []; }
    }
    if (run.length > 1) tube(m, run, 0.5, { tone: 250, sides: 4 });
  }
  tube(m, [[x, H - 3, z], [x, H + 12, z]], (t) => 0.6 - 0.4 * t, { tone: 240 });
  return [0.6, 0.8, 0.9, 0.97].map((t) => ({ x0: -R(t - 0.04), x1: R(t - 0.04), y: t * H })).concat({ x0: -2, x1: 2, y: H + 1, slim: true });
}

// Boxes slid over each other, with planted, lit gaps between them.
export function stack(m, { x, z, H = 104, w = 34, d = 24, n = 5, shift = [-3, 4, -4, 3, -1, 4] }) {
  const h = H / n, tops = [];
  for (let i = 0; i < n; i++) {
    const dx = shift[i % shift.length], y0 = i * h + 3.6, y1 = (i + 1) * h, o = moved(roundRect(w, d, 4, 4), { dx, dz: (i % 2) * 2 });
    const row0 = i * 12, fl = (y1 - y0) / Math.max(1, Math.round((y1 - y0) / FLOOR));
    const bays = wall(m, o, { x, z, y0, y1, row0, floor: fl, kind: K.BALC, bay: 3.8 });
    lid(m, o, { x, z, y: y0, dir: -1, kind: K.SOFFIT, row: row0 - 0.4, extra: 60 });
    for (let k = 1; k * fl < y1 - y0 + 0.1; k++) slab(m, o, { x, z, y: y0 + k * fl - 0.3, h: 1, out: 1.4, row: row0 + k, bays });
    wall(m, moved(roundRect(w * 0.72, d * 0.7, 3, 3), { dx: dx * 0.5 }), { x, z, y0: i * h, y1: y0, row0: row0 + 11, floor: 3.6, bay: 3.2, windows: false });
    for (let k = -2; k <= 2; k++) if ((k + i) % 2) blob(m, x + dx + k * 7, i * h + 1.8, z + d / 2 - 1, 2, 1.7, 1.6, { rows: 3, cols: 6 });
    if (i === n - 1) tops.push({ x0: dx - w / 2 - 1.4, x1: dx + w / 2 + 1.4, y: y1 + 1 });
  }
  return tops;
}

// Slim, soft-cornered and rounded off at the top.
export function slim(m, { x, z, w = 23, d = 25, H = 166, p = 2.8, dome = 13, kind = K.GLASS }) {
  const plan = oval(w / 2, d / 2, 32, p), n = floors(H - dome), y = n * FLOOR;
  const bays = wall(m, plan, { x, z, y1: y, bay: 3, kind });
  const up = range(8).map((i) => i / 7);
  loft(m, (k) => moved(plan, { k: Math.sqrt(1 - (up[k] * 0.96) ** 2) }), up.map((t) => y + t * dome), { x, z, bays, windows: false, extra: 1 });
  for (const s of [-1, 1]) {
    const px = s * w * 0.3, pz = d / 2 * (1 - 0.6 ** p) ** (1 / p) + 0.35;
    block(m, { x: x + px, z: z + pz, y1: y + 2, w: 0.75, d: 0.7, r: 0.3, seg: 1, kind: K.LIGHT, tone: 150, windows: false });
  }
  return [{ x0: -w / 2 - 0.6, x1: w / 2 + 0.6, y: y + 4 }, { x0: -w * 0.33, x1: w * 0.33, y: y + dome }];
}

// The rest of the skyline: rounded blocks with one of several tops.
export function plain(m, { x, z, w = 32, d = 24, r = 6, H = 120, kind = K.GLASS, bay = 3.6, top = 'flat', side = 1 }) {
  const n = floors(H), y = n * FLOOR, o = roundRect(w, d, r, 4), tops = [{ x0: -w / 2, x1: w / 2, y: y + 1 }];
  if (top === 'slant') {
    const f = (px) => y + side * px * 0.55;
    wall(m, o, { x, z, y1: f, kind, bay });
    return [{ x0: -w / 2, x1: 0, y: side > 0 ? y : f(-w / 2) }, { x0: 0, x1: w / 2, y: side > 0 ? f(w / 2) : y }];
  }
  if (top === 'round') {
    const up = range(7).map((i) => i / 6), bays = wall(m, o, { x, z, y1: y, kind, bay });
    loft(m, (k) => moved(o, { k: Math.sqrt(1 - (up[k] * 0.95) ** 2) }), up.map((t) => y + t * w * 0.34), { x, z, kind, bays, windows: false, extra: 1 });
    return [{ x0: -w / 2, x1: w / 2, y: y + w * 0.14 }, { x0: -w * 0.3, x1: w * 0.3, y: y + w * 0.33 }];
  }
  wall(m, o, { x, z, y1: y, kind, bay });
  slab(m, o, { x, z, y: y - 0.3, h: 1.4, out: 0.3, row: 99, soffit: false });
  if (top === 'step') {
    const h2 = floors(H * 0.12) * FLOOR, o2 = moved(roundRect(w * 0.62, d * 0.7, r * 0.7, 4), { dx: side * w * 0.12 });
    wall(m, o2, { x, z, y0: y, y1: y + h2, row0: n, kind, bay });
    slab(m, o2, { x, z, y: y + h2 - 0.3, h: 1.2, out: 0.3, row: 99, soffit: false });
    tops.push({ x0: side * w * 0.12 - w * 0.31, x1: side * w * 0.12 + w * 0.31, y: y + h2 + 1 });
  } else if (top === 'frame') {
    for (const s of [-1, 1]) block(m, { x: x + s * (w / 2 - 1.6), z, y0: y, y1: y + 12, w: 2, d: d * 0.7, r: 0.8, tone: 240 });
    block(m, { x, z, y0: y + 11, y1: y + 13, w: w - 1, d: d * 0.7, r: 0.8, tone: 245 });
    tops.push({ x0: -w / 2, x1: w / 2, y: y + 13 });
  } else if (top === 'spire') {
    block(m, { x: x + side * w * 0.1, z, y0: y, y1: y + 7, w: w * 0.5, d: d * 0.5, r: 3, seg: 3, tone: 150 });
    tube(m, [[x + side * w * 0.1, y + 6, z], [x + side * w * 0.1, y + 34, z]], (t) => 0.8 - 0.6 * t, { tone: 200, sides: 4 });
    tops.push({ x0: side * w * 0.1 - w * 0.25, x1: side * w * 0.1 + w * 0.25, y: y + 7 }, { x0: side * w * 0.1 - 1, x1: side * w * 0.1 + 1, y: y + 34, mast: true });
  } else {
    block(m, { x: x + side * w * 0.12, z, y0: y, y1: y + 5, w: w * 0.45, d: d * 0.5, r: 2, tone: 140 });
    tops.push({ x0: side * w * 0.12 - w * 0.23, x1: side * w * 0.12 + w * 0.23, y: y + 5 });
  }
  return tops;
}

/* ---------- the waterfront ---------- */

// Long, low and rounded, with deep shaded floors.
export function lowrise(m, { x, z, w = 60, d = 20, H = 14, r = 9, out = 2.2 }) {
  const n = Math.max(1, Math.round(H / 4)), h = H / n, o = roundRect(w, d, r, 6);
  const bays = wall(m, o, { x, z, y1: H, floor: h, kind: K.GLASS, bay: 4.2 });
  for (let k = 1; k <= n; k++) slab(m, o, { x, z, y: k * h - 0.35, h: k === n ? 0.7 : 1.05, out: k === n ? out + 1.6 : out, row: k, bays });
  return [];
}

// A museum: one wide flat roof floating on thin columns over glass boxes.
export function museum(m, { x, z, w = 74, d = 26, H = 15 }) {
  const roof = roundRect(w, d, 2.4, 3);
  wall(m, roof, { x, z, y0: H, y1: H + 2.2, kind: K.SOLID, tone: 235, windows: false });
  lid(m, roof, { x, z, y: H, dir: -1, kind: K.SOFFIT, row: -0.4, extra: 120 });
  for (let i = 0; i <= 12; i++) block(m, { x: x - w / 2 + 3 + (i * (w - 6)) / 12, z: z + d / 2 - 1.6, y1: H, w: 0.8, d: 0.8, r: 0.3, seg: 1, tone: 210 });
  wall(m, moved(roundRect(w * 0.42, d * 0.6, 2, 3), { dx: -w * 0.2 }), { x, z, y1: H - 1, floor: 5, bay: 4 });
  wall(m, moved(roundRect(w * 0.3, d * 0.6, 2, 3), { dx: w * 0.24 }), { x, z, y0: 0, y1: H - 4, floor: 5, bay: 4 });
  return [];
}

// A ferry terminal under three curved shells.
export function shells(m, { x, z, w = 62, d = 20, H = 13, n = 3 }) {
  const each = w / n;
  for (let i = 0; i < n; i++) {
    const cx = x - w / 2 + each * (i + 0.5), arc = range(15).map((k) => { const t = k / 14, a = (1 - t) * Math.PI; return [cx + Math.cos(a) * each * 0.5, Math.sin(a) * H * (1 - 0.12 * i), 0]; });
    // the shell's front edge, thick and pale, and the glass wall set back under it
    tube(m, arc.map(([a, b]) => [a, b, z + d / 2]), 0.75, { tone: 255, sides: 6 });
    const base = arc.map(([a, b]) => [m.v(a, 0, z + d / 2 - 2.5, 0, 0, 1, (a - x) / 3 + 40, 0, K.GLASS, 255, 0), m.v(a, b, z + d / 2 - 2.5, 0, 0, 1, (a - x) / 3 + 40, b / 4.4, K.GLASS, 255, 0)]);
    for (let k = 1; k < base.length; k++) m.quad(base[k - 1][0], base[k][0], base[k][1], base[k - 1][1]);
  }
  return [];
}

export function palm(m, { x, y = 0, z, h = 12, lean = 1.5, fronds = 10, leaf = 4.6, fine = false, spin = 0, rnd }) {
  const trunk = range(7).map((i) => { const t = i / 6; return [x + lean * t * t, y + h * t, z]; });
  tube(m, trunk, (t) => (h * 0.022) * (1.25 - 0.5 * t), { kind: K.LEAF, tone: 60, sides: 4 });
  const [cx, cy] = trunk[6];
  for (let i = 0; i < fronds; i++) {
    const a = spin + (i / fronds) * Math.PI * 2 + (rnd() - 0.5) * 0.4, up = 0.25 + rnd() * 0.75, L = leaf * (0.85 + rnd() * 0.35);
    const sx = Math.cos(a), sz = Math.sin(a), n = fine ? 12 : 6;
    const at = (t) => [cx + sx * L * t, cy + L * (up * t - (0.55 + up * 0.75) * t * t), z + sz * L * t];
    strip(m, range(n + 1).map((k) => at(k / n)), (t) => L * 0.012 + (fine ? 0 : L * 0.075 * Math.sin(Math.PI * Math.min(1, t * 1.08)) ** 0.7), { kind: K.LEAF, tone: 90 });
    if (!fine) continue;
    // leaflets hang from both sides of the rib
    for (let k = 1; k < n * 2; k++) {
      const t = k / (n * 2), p = at(t), q = at(Math.min(1, t + 0.05)), len = L * 0.3 * Math.sin(Math.PI * (0.12 + 0.86 * t)) ** 0.8;
      const wide = L * 0.022;
      for (const s of [-1, 1]) {
        const tip = [p[0] + (q[0] - p[0]) * 2.2 + s * -sz * len * 0.55, p[1] - len * (0.72 + 0.12 * s) + (q[1] - p[1]) * 1.2];
        const dx = tip[0] - p[0], dy = tip[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * wide, ny = (dx / l) * wide;
        const A = m.v(p[0] - nx, p[1] - ny, p[2], 0, 0, 1, 0, 0, K.LEAF, 90), B = m.v(p[0] + nx, p[1] + ny, p[2], 0, 0, 1, 0, 0, K.LEAF, 90), C = m.v(tip[0], tip[1], p[2], 0, 0, 1, 0, 0, K.LEAF, 110);
        m.tri(A, C, B); m.tri(A, B, C);
      }
    }
  }
}

// A belt of trees seen edge on: one strip whose top follows overlapping crowns. height(x) shapes it.
export function* treeline(m, { x0, x1, z, y = 0, step = 1.1, height, tone = 90 }) {
  let prev = null, n = 0;
  for (let x = x0; x <= x1; x += step) {
    if (++n % 200 === 0) yield;
    const hh = height(x), slope = (height(x + 0.6) - height(x - 0.6)) / 1.2, l = Math.hypot(slope, 1);
    const a = m.v(x, y, z, 0, 0.1, 1, 0, 0, K.LEAF, tone * 0.55), b = m.v(x, y + hh, z, (-slope / l) * 0.8, 0.8 / l, 0.5, 0, 1, K.LEAF, tone * 1.5);
    if (prev) m.quad(prev[0], a, b, prev[1]);
    prev = [a, b];
  }
}

// The bay-front observation wheel, built around its own hub so it can turn.
export function wheelRim(m, { R = 31, n = 30 }) {
  const ring = (r, z, t) => tube(m, range(73).map((i) => { const a = (i / 72) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z]; }), t, { tone: 255, sides: 4 });
  ring(R, 1.4, 0.42); ring(R, -1.4, 0.42); ring(R * 0.93, 0, 0.26);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    strip(m, [[c * 1.5, s * 1.5, 1], [c * R, s * R, 1.4]], 0.13, { tone: 235 });
  }
  tube(m, [[0, 0, -3], [0, 0, 3]], 2, { tone: 240, sides: 10 });
}
