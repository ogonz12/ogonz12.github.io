// Geometry for the city, written straight into typed arrays. Nothing in here needs three.js.
//
// Units are metres. x runs along the waterfront (right on screen), y is up, z points at the viewer.
// The camera always stands to the east at +z looking at -z, so anything that can only be seen from
// behind or from above is never built.
//
// Every vertex carries: position, normal, a window-grid cell (column, row) and four bytes:
// [tower id, kind of surface, tone, extra]. The tower shader draws the windows from the cell.

export const K = {
  GLASS: 0, // curtain wall
  PUNCH: 1, // solid wall with window openings
  BALC: 2, // wall behind balconies: a pale band per floor, wide windows between
  BAND: 3, // edge of a slab or parapet
  SOFFIT: 4, // underside of a slab, lit by the window next to it
  SOLID: 5, // plain material, tone 0 dark to 255 white
  LIGHT: 6, // a light line, tone = strength
  LEAF: 7, // palms and trees
};

export const FLOOR = 3.4;
const TAU = Math.PI * 2;

class Grow {
  constructor(Type, size) { this.a = new Type(size); this.n = 0; }
  room(k) {
    if (this.n + k <= this.a.length) return;
    const b = new this.a.constructor(this.a.length * 2);
    b.set(this.a);
    this.a = b;
  }
  done() { return this.a.slice(0, this.n); }
}

export class Mesh {
  constructor(size = 1 << 15) {
    this.pos = new Grow(Float32Array, size * 3);
    this.nor = new Grow(Int8Array, size * 4);
    this.cell = new Grow(Float32Array, size * 2);
    this.info = new Grow(Uint8Array, size * 4);
    this.idx = new Grow(Uint32Array, size * 6);
    this.count = 0;
    // One record per window that faces the bay: x, y, z, normal z, tower, column, row.
    this.win = new Grow(Float32Array, 1 << 16);
    this.counting = false;
    this.id = 0;
  }

  v(x, y, z, nx, ny, nz, u, v, kind, tone = 255, extra = 0) {
    const { pos, nor, cell, info } = this;
    pos.room(3); nor.room(4); cell.room(2); info.room(4);
    const p = pos.a, n = nor.a, c = cell.a, d = info.a;
    p[pos.n++] = x; p[pos.n++] = y; p[pos.n++] = z;
    n[nor.n++] = Math.round(nx * 127); n[nor.n++] = Math.round(ny * 127); n[nor.n++] = Math.round(nz * 127); n[nor.n++] = 0;
    c[cell.n++] = u; c[cell.n++] = v;
    d[info.n++] = this.id; d[info.n++] = kind; d[info.n++] = tone; d[info.n++] = extra;
    return this.count++;
  }
  tri(a, b, c) {
    this.idx.room(3);
    const i = this.idx;
    i.a[i.n++] = a; i.a[i.n++] = b; i.a[i.n++] = c;
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  window(x, y, z, nz, col, row) {
    if (!this.counting) return;
    this.win.room(7);
    const w = this.win;
    w.a[w.n++] = x; w.a[w.n++] = y; w.a[w.n++] = z; w.a[w.n++] = nz;
    w.a[w.n++] = this.id; w.a[w.n++] = col; w.a[w.n++] = row;
  }
}

// Cuts the list of triangles, as it stands, into pieces that belong to one tower and are not too wide, each with a box
// around it. A picture leaves out the pieces it cannot see: the lens needs one triangle in six, a phone one in four.
// Returns { n, id, from, count, box }: six numbers per box, x0 x1 y0 y1 z0 z1.
export function* pieces(m, triangles = 1500, width = 110) {
  const P = m.pos.a, I = m.idx.a, D = m.info.a, id = [], from = [], count = [], box = [];
  let b = -1; // where the current box begins
  for (let i = 0; i < m.idx.n; i += 3) {
    const tower = D[I[i] * 4];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = i; k < i + 3; k++) {
      const v = I[k] * 3, x = P[v], y = P[v + 1], z = P[v + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const last = id.length - 1;
    if (last < 0 || id[last] !== tower || count[last] >= triangles * 3 || (tower === 0 && Math.max(x1, box[b + 1]) - Math.min(x0, box[b]) > width)) {
      id.push(tower); from.push(i); count.push(3);
      b = box.length;
      box.push(x0, x1, y0, y1, z0, z1);
    } else {
      count[last] += 3;
      if (x0 < box[b]) box[b] = x0; if (x1 > box[b + 1]) box[b + 1] = x1;
      if (y0 < box[b + 2]) box[b + 2] = y0; if (y1 > box[b + 3]) box[b + 3] = y1;
      if (z0 < box[b + 4]) box[b + 4] = z0; if (z1 > box[b + 5]) box[b + 5] = z1;
    }
    if (i % 9000 === 0) yield;
  }
  return { n: id.length, id, from, count, box: Float32Array.from(box) };
}

/* ---------- plans: closed outlines, starting at the back and running left to right across the front ---------- */

// Each point: x, z, outward normal nx, nz, and s = distance walked so far. The last point repeats the first.
function measure(pts) {
  let s = 0;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    p.s = s;
  });
  pts.len = s;
  return pts;
}

export function roundRect(w, d, r, seg = 5) {
  r = Math.min(r, w / 2, d / 2);
  const X = w / 2 - r, Z = d / 2 - r, pts = [{ x: 0, z: -d / 2, nx: 0, nz: -1 }];
  const corner = [[-X, -Z, -Math.PI], [-X, Z, -Math.PI / 2], [X, Z, 0], [X, -Z, Math.PI / 2]];
  for (const [cx, cz, from] of corner) {
    for (let i = 0; i <= seg; i++) {
      const a = from + (i / seg) * (Math.PI / 2), nx = Math.sin(a), nz = Math.cos(a);
      pts.push({ x: cx + nx * r, z: cz + nz * r, nx, nz });
    }
  }
  pts.push({ x: 0, z: -d / 2, nx: 0, nz: -1 });
  return measure(pts);
}

// p = 2 is an ellipse, larger is squarer.
export function oval(a, b, n = 36, p = 2) {
  const pts = [], e = 2 / p;
  for (let i = 0; i <= n; i++) {
    const t = -Math.PI + (i / n) * TAU, s = Math.sin(t), c = Math.cos(t);
    const x = Math.sign(s) * Math.abs(s) ** e * a, z = Math.sign(c) * Math.abs(c) ** e * b;
    let nx = Math.sign(s) * Math.abs(s) ** (2 - e) / a, nz = Math.sign(c) * Math.abs(c) ** (2 - e) / b;
    const l = Math.hypot(nx, nz) || 1;
    pts.push({ x, z, nx: nx / l, nz: nz / l });
  }
  return measure(pts);
}

// A copy of a plan, turned, scaled and moved.
export function moved(o, { rot = 0, k = 1, kx = k, kz = k, dx = 0, dz = 0 } = {}) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return measure(o.map((p) => {
    const x = p.x * kx, z = p.z * kz;
    let nx = p.nx / kx, nz = p.nz / kz;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    return { x: x * c + z * s + dx, z: -x * s + z * c + dz, nx: nx * c + nz * s, nz: -nx * s + nz * c };
  }));
}

// Point at distance s along a plan.
export function along(o, s) {
  let i = 1;
  while (i < o.length - 1 && o[i].s < s) i++;
  const a = o[i - 1], b = o[i], k = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s || 1)));
  const nx = a.nx + (b.nx - a.nx) * k, nz = a.nz + (b.nz - a.nz) * k, l = Math.hypot(nx, nz) || 1;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, nx: nx / l, nz: nz / l };
}

const BACK = -0.3; // surfaces whose normal points further away than this are skipped

/* ---------- surfaces ---------- */

// A straight wall from y0 to y1 (y1 may be a function of x and z, for sloped tops).
export function wall(m, o, { x, z, y0 = 0, y1, kind = K.GLASS, bay = 4, bays = 0, floor = FLOOR, row0 = 0, tone = 255, extra = 0, windows = kind <= K.BALC }) {
  const n = bays || Math.max(6, Math.round(o.len / bay)), per = n / o.len;
  const topAt = typeof y1 === 'function' ? y1 : () => y1;
  let prev = null;
  for (let i = 0; i < o.length; i++) {
    const p = o[i], u = p.s * per, t = topAt(p.x, p.z);
    const a = m.v(x + p.x, y0, z + p.z, p.nx, 0, p.nz, u, row0, kind, tone, extra);
    const b = m.v(x + p.x, t, z + p.z, p.nx, 0, p.nz, u, row0 + (t - y0) / floor, kind, tone, extra);
    if (prev && (p.nz > BACK || o[i - 1].nz > BACK)) m.quad(prev[0], a, b, prev[1]);
    prev = [a, b];
  }
  if (windows) {
    for (let c = 0; c < n; c++) {
      const p = along(o, (c + 0.5) / per);
      if (p.nz < 0.1) continue;
      const rows = Math.floor((topAt(p.x, p.z) - y0) / floor + 0.02);
      for (let r = 0; r < rows; r++) m.window(x + p.x, y0 + (r + 0.6) * floor, z + p.z, p.nz, c, row0 + r);
    }
  }
  return n;
}

// A wall whose plan changes with height. at(k) returns the plan at level k; ys[k] its height.
// planar lays the window grid out flat across the front, so it stays regular while the wall narrows.
export function loft(m, at, ys, { x, z, kind = K.GLASS, bay = 4, bays = 0, floor = FLOOR, tone = 255, extra = 0, planar = false, windows = kind <= K.BALC }) {
  const first = at(0), n = bays || Math.max(6, Math.round(first.len / bay));
  let prev = null, before = null;
  for (let k = 0; k < ys.length; k++) {
    const o = at(k), row = [], y = ys[k];
    const up = before || o, dy = before ? y - ys[k - 1] : 1;
    for (let i = 0; i < o.length; i++) {
      const p = o[i];
      // lean of the wall, so tapering towers catch the sky
      const out = before ? ((p.x - up[i].x) * p.nx + (p.z - up[i].z) * p.nz) / dy : 0;
      const l = Math.hypot(1, out);
      row.push(m.v(x + p.x, y, z + p.z, p.nx / l, -out / l, p.nz / l, planar ? p.x / bay + 100 : (p.s / o.len) * n, y / floor, kind, tone, extra));
    }
    if (prev) {
      for (let i = 1; i < o.length; i++) {
        if (o[i].nz > BACK || o[i - 1].nz > BACK || before[i].nz > BACK) m.quad(prev[i - 1], prev[i], row[i], row[i - 1]);
      }
    }
    prev = row;
    before = o;
  }
  if (windows) {
    const top = ys[ys.length - 1];
    let k = 1;
    for (let r = 0; r < Math.floor(top / floor + 0.02); r++) {
      const y = (r + 0.6) * floor;
      while (k < ys.length - 1 && ys[k] < y) k++;
      const o = at(k);
      if (planar) {
        const xs = o.map((p) => p.x), lo = Math.min(...xs) + bay * 0.6, hi = Math.max(...xs) - bay * 0.6, zf = Math.max(...o.map((p) => p.z));
        for (let c = Math.ceil(lo / bay - 0.5); (c + 0.5) * bay < hi; c++) m.window(x + (c + 0.5) * bay, y, z + zf, 1, c + 100, r);
        continue;
      }
      for (let c = 0; c < n; c++) {
        const p = along(o, ((c + 0.5) / n) * o.len);
        if (p.nz > 0.1) m.window(x + p.x, y, z + p.z, p.nz, c, r);
      }
    }
  }
  return n;
}

// A slab ring around a plan: its edge and the underside you see from below.
// out is how far it reaches, a number or a function of the angle around the tower.
export function slab(m, o, { x, z, y, h = 1.1, out = 1.6, row = 0, bays = 0, tone = 255, soffit = true }) {
  const n = o.length, reach = typeof out === 'function' ? out : () => out;
  const e = o.map((p) => {
    const r = reach(Math.atan2(p.nx, p.nz));
    return { x: p.x + p.nx * r, z: p.z + p.nz * r };
  });
  const per = (bays || 1) / o.len;
  let prev = null;
  for (let i = 0; i < n; i++) {
    const p = o[i];
    if (p.nz < BACK) { prev = null; continue; }
    // normal of the real edge, so waves in the balcony catch the light
    const a = e[Math.max(0, i - 1)], b = e[Math.min(n - 1, i + 1)];
    let nx = -(b.z - a.z), nz = b.x - a.x;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    const u = p.s * per;
    const lo = m.v(x + e[i].x, y, z + e[i].z, nx, 0, nz, u, row, K.BAND, tone, 0);
    const hi = m.v(x + e[i].x, y + h, z + e[i].z, nx, 0, nz, u, row, K.BAND, tone, 255);
    let inn = 0, edge = 0;
    if (soffit) {
      inn = m.v(x + p.x, y, z + p.z, 0, -1, 0, u, row - 0.4, K.SOFFIT, tone, 0);
      edge = m.v(x + e[i].x, y, z + e[i].z, 0, -1, 0, u, row - 0.4, K.SOFFIT, tone, 255);
    }
    if (prev) {
      m.quad(prev[0], lo, hi, prev[1]);
      if (soffit) m.quad(prev[2], inn, edge, prev[3]);
    }
    prev = [lo, hi, inn, edge];
  }
}

// Flat lid or floor over a plan. dir = 1 faces up, -1 faces down.
export function lid(m, o, { x, z, y, dir = -1, n = [0, dir, 0], kind = K.SOLID, tone = 200, extra = 0, row = 0 }) {
  const yAt = typeof y === 'function' ? y : () => y, nl = Math.hypot(...n), [nx, ny, nz] = n.map((c) => c / nl);
  let cx = 0, cz = 0;
  for (const p of o) { cx += p.x / o.length; cz += p.z / o.length; }
  const c = m.v(x + cx, yAt(cx, cz), z + cz, nx, ny, nz, 0, row, kind, tone, extra);
  let prev = -1;
  for (const p of o) {
    const a = m.v(x + p.x, yAt(p.x, p.z), z + p.z, nx, ny, nz, p.s / 4, row, kind, tone, extra);
    if (prev >= 0) { if (dir > 0) m.tri(c, prev, a); else m.tri(c, a, prev); }
    prev = a;
  }
}

// Thin vertical fins standing on a wall, one every `every` bays.
export function fins(m, o, { x, z, y0, y1, bays, every = 1, out = 0.8, wide = 0.45, tone = 235, kind = K.SOLID }) {
  const topAt = typeof y1 === 'function' ? y1 : () => y1;
  for (let c = 0; c < bays; c += every) {
    const p = along(o, (c / bays) * o.len);
    if (p.nz < 0.02) continue;
    const tx = p.nz * wide * 0.5, tz = -p.nx * wide * 0.5, ex = p.x + p.nx * out, ez = p.z + p.nz * out, t = topAt(p.x, p.z);
    const f = (px, pz, nx, nz) => [m.v(x + px, y0, z + pz, nx, 0, nz, c, 0, kind, tone), m.v(x + px, t, z + pz, nx, 0, nz, c, 1, kind, tone)];
    const a = f(ex - tx, ez - tz, p.nx, p.nz), b = f(ex + tx, ez + tz, p.nx, p.nz);
    m.quad(a[0], b[0], b[1], a[1]);
    const l0 = f(p.x - tx, p.z - tz, -p.nz, p.nx), l1 = f(ex - tx, ez - tz, -p.nz, p.nx);
    m.quad(l0[0], l1[0], l1[1], l0[1]);
    const r0 = f(ex + tx, ez + tz, p.nz, -p.nx), r1 = f(p.x + tx, p.z + tz, p.nz, -p.nx);
    m.quad(r0[0], r1[0], r1[1], r0[1]);
  }
}

// A box with soft vertical edges.
export function block(m, { x, z, y0 = 0, y1, w, d, r = 0.6, seg = 2, kind = K.SOLID, tone = 220, bay = 4, floor = FLOOR, row0 = 0, under = false, windows }) {
  const o = roundRect(w, d, r, seg);
  wall(m, o, { x, z, y0, y1, kind, tone, bay, floor, row0, windows: windows ?? kind <= K.BALC });
  if (under) lid(m, o, { x, z, y: y0, dir: -1, tone: Math.round(tone * 0.6) });
}

// A tube along a path of [x, y, z] points. r may be a function of 0..1 along it.
export function tube(m, pts, r, { sides = 5, kind = K.SOLID, tone = 235, extra = 0 } = {}) {
  const rad = typeof r === 'function' ? r : () => r, n = pts.length;
  let prev = null;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
    let l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
    // side = tangent x view axis, so no twisting for anything that faces the bay
    let sx = ty, sy = -tx, sz = 0;
    l = Math.hypot(sx, sy);
    if (l < 1e-3) { sx = 1; sy = 0; } else { sx /= l; sy /= l; }
    const ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx, k = rad(i / (n - 1)), ring = [];
    for (let j = 0; j <= sides; j++) {
      const q = (j / sides) * TAU, c = Math.cos(q), s = Math.sin(q);
      const nx = sx * c + ux * s, ny = sy * c + uy * s, nz = sz * c + uz * s;
      ring.push(m.v(p[0] + nx * k, p[1] + ny * k, p[2] + nz * k, nx, ny, nz, i, j, kind, tone, extra));
    }
    if (prev) for (let j = 1; j <= sides; j++) m.quad(prev[j], prev[j - 1], ring[j - 1], ring[j]);
    prev = ring;
  }
}

// A flat strip that faces the viewer: cables, spokes, leaves.
export function strip(m, pts, half, { kind = K.SOLID, tone = 200, extra = 0 } = {}) {
  const wid = typeof half === 'function' ? half : () => half, n = pts.length;
  let prev = null;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const l = Math.hypot(nx, ny) || 1, w = wid(i / (n - 1));
    nx = (nx / l) * w; ny = (ny / l) * w;
    const A = m.v(p[0] - nx, p[1] - ny, p[2], 0, 0, 1, 0, 0, kind, tone, extra), B = m.v(p[0] + nx, p[1] + ny, p[2], 0, 0, 1, 0, 0, kind, tone, extra);
    if (prev) m.quad(prev[0], A, B, prev[1]);
    prev = [A, B];
  }
}

// A soft blob for tree crowns.
export function blob(m, x, y, z, rx, ry, rz, { kind = K.LEAF, tone = 120, rows = 4, cols = 8, wob = null } = {}) {
  let prev = null;
  for (let i = 0; i <= rows; i++) {
    const a = (i / rows) * Math.PI, sy = -Math.cos(a), sr = Math.sin(a), ring = [];
    for (let j = 0; j <= cols; j++) {
      const b = -Math.PI / 2 - 0.35 + (j / cols) * (Math.PI + 0.7), nx = Math.sin(b) * sr, nz = Math.cos(b) * sr;
      const k = wob ? 1 + wob(i * 7 + j * 3) : 1;
      ring.push(m.v(x + nx * rx * k, y + sy * ry * k, z + nz * rz * k, nx, sy, nz, j, i, kind, tone, 0));
    }
    if (prev) for (let j = 1; j <= cols; j++) m.quad(prev[j - 1], prev[j], ring[j], ring[j - 1]);
    prev = ring;
  }
}
