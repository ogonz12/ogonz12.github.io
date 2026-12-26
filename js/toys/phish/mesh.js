// Builds shapes out of triangles: boxes with soft edges, turned things, balls, tubes, and arms and legs that bend.
// Meters. x to the right, y up, z towards the street.

export const STRIDE = 28; // position 3 floats, normal 4 bytes, colour and gloss 4 bytes, tag 4 bytes (room, kind, bone, variant), uv 2 shorts in 1/1024
export const NOBONE = 255;

const shades = new Map();
const rgb = (hex) => { if (!shades.has(hex)) shades.set(hex, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))); return shades.get(hex); };
const TAU = Math.PI * 2;

// fine: for looking at one window from close by. Otherwise everything has far fewer corners, for the whole building at once.
export function createMould(fine = true) {
  const some = (n, least) => (fine ? n : Math.max(least, Math.round(n * 0.55)));
  let room = 1 << 16, nv = 0, bytes, f, sb, ub, ss, index = new Uint32Array(1 << 18), ni = 0;
  const grow = () => { const old = ub; bytes = new ArrayBuffer(room * STRIDE); f = new Float32Array(bytes); sb = new Int8Array(bytes); ub = new Uint8Array(bytes); ss = new Int16Array(bytes); if (old) ub.set(old); };
  grow();

  // where things go: a stack of 3x4 matrices
  let T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const stack = [];
  const times = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };

  const m = {
    color: '#ffffff', kind: 0, gloss: 0.1, room: 0, bone: NOBONE, extra: 0,
    paint(color, kind = 0, gloss = 0.1, extra = 0) { m.color = color; m.kind = kind; m.gloss = gloss; m.extra = extra; return m; },
    get vertices() { return nv; },
    get indices() { return ni; },

    v(x, y, z, nx, ny, nz, u = 0, w = 0) {
      if (nv === room) { room *= 2; grow(); }
      const i = nv * 7, b = nv * STRIDE, c = rgb(m.color);
      f[i] = T[0] * x + T[1] * y + T[2] * z + T[3]; f[i + 1] = T[4] * x + T[5] * y + T[6] * z + T[7]; f[i + 2] = T[8] * x + T[9] * y + T[10] * z + T[11];
      const X = T[0] * nx + T[1] * ny + T[2] * nz, Y = T[4] * nx + T[5] * ny + T[6] * nz, Z = T[8] * nx + T[9] * ny + T[10] * nz, l = 127 / (Math.hypot(X, Y, Z) || 1);
      sb[b + 12] = X * l; sb[b + 13] = Y * l; sb[b + 14] = Z * l;
      ub[b + 16] = c[0]; ub[b + 17] = c[1]; ub[b + 18] = c[2]; ub[b + 19] = m.gloss * 255;
      ub[b + 20] = m.room; ub[b + 21] = m.kind; ub[b + 22] = m.bone; ub[b + 23] = m.extra;
      ss[b / 2 + 12] = Math.max(-32767, Math.min(32767, u * 1024)); ss[b / 2 + 13] = Math.max(-32767, Math.min(32767, w * 1024));
      return nv++;
    },
    tri(a, b, c) { if (ni + 3 > index.length) { const more = new Uint32Array(index.length * 2); more.set(index); index = more; } index[ni++] = a; index[ni++] = b; index[ni++] = c; },
    four(a, b, c, d) { m.tri(a, b, c); m.tri(a, c, d); },

    // Runs fn with the origin at x, y, z, turned around the vertical, then leaned (nod around x, roll around z).
    at(x, y, z, turn, fn, nod = 0, roll = 0) {
      stack.push(T);
      const c = Math.cos(turn), s = Math.sin(turn), cn = Math.cos(nod), sn = Math.sin(nod), cr = Math.cos(roll), sr = Math.sin(roll);
      T = times(times(times(T, [c, 0, s, x, 0, 1, 0, y, -s, 0, c, z]), [1, 0, 0, 0, 0, cn, -sn, 0, 0, sn, cn, 0]), [cr, -sr, 0, 0, sr, cr, 0, 0, 0, 0, 1, 0]);
      fn(m);
      T = stack.pop();
      return m;
    },

    // Where a point of the present place is in the room
    here: (x, y, z) => [0, 4, 8].map((r) => T[r] * x + T[r + 1] * y + T[r + 2] * z + T[r + 3]),

    // A box around x, y, z. r: how soft its edges are. skip: faces to leave out, from "lrbtkf" (left right bottom top back front)
    box(x, y, z, w, h, d, r = 0.006, skip = '') {
      const X = w / 2, Y = h / 2, Z = d / 2, c = {};
      r = fine || r > 0.018 ? Math.min(r, X, Y, Z) : 0;
      const faces = [['r', 1, 0, 0], ['l', -1, 0, 0], ['t', 0, 1, 0], ['b', 0, -1, 0], ['f', 0, 0, 1], ['k', 0, 0, -1]];
      for (const [name, nx, ny, nz] of faces) for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const sx = nx || a, sy = ny || (nx ? a : b), sz = nz || b;
        const cut = (s, plus, minus) => (skip.includes(s > 0 ? plus : minus) ? 0 : r), px = x + sx * (X - (nx ? 0 : cut(sx, 'r', 'l'))), py = y + sy * (Y - (ny ? 0 : cut(sy, 't', 'b'))), pz = z + sz * (Z - (nz ? 0 : cut(sz, 'f', 'k')));
        c[name + (sx > 0 ? 1 : 0) + (sy > 0 ? 1 : 0) + (sz > 0 ? 1 : 0)] = m.v(px, py, pz, nx, ny, nz, nx ? -sx * sz * Z : ny ? sx * X : nz * sx * X, ny ? sz * Z : sy * Y);
      }
      const on = (...n) => n.every((k) => !skip.includes(k[0])), q = (...n) => { if (on(...n)) m.four(...n.map((k) => c[k])); }, t = (...n) => { if (on(...n)) m.tri(...n.map((k) => c[k])); };
      q('r101', 'r100', 'r110', 'r111'); q('l000', 'l001', 'l011', 'l010'); q('t011', 't111', 't110', 't010'); q('b000', 'b100', 'b101', 'b001'); q('f001', 'f101', 'f111', 'f011'); q('k100', 'k000', 'k010', 'k110');
      if (r > 0.0005) {
        q('f101', 'r101', 'r111', 'f111'); q('l001', 'f001', 'f011', 'l011'); q('r100', 'k100', 'k110', 'r110'); q('k000', 'l000', 'l010', 'k010');
        q('f011', 'f111', 't111', 't011'); q('k110', 'k010', 't010', 't110'); q('r111', 'r110', 't110', 't111'); q('l010', 'l011', 't011', 't010');
        q('f101', 'f001', 'b001', 'b101'); q('k000', 'k100', 'b100', 'b000'); q('r100', 'r101', 'b101', 'b100'); q('l001', 'l000', 'b000', 'b001');
        t('f111', 'r111', 't111'); t('f011', 't011', 'l011'); t('k110', 't110', 'r110'); t('k010', 'l010', 't010');
        t('f101', 'b101', 'r101'); t('f001', 'l001', 'b001'); t('k100', 'r100', 'b100'); t('k000', 'b000', 'l000');
      }
      return m;
    },

    // A flat piece: a corner and two edges, uv 0 to 1 (or 0 to su, sv)
    sheet(o, a, b, su = 1, sv = 1) {
      const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n);
      const p = (i, j) => m.v(o[0] + a[0] * i + b[0] * j, o[1] + a[1] * i + b[1] * j, o[2] + a[2] * i + b[2] * j, n[0] / l, n[1] / l, n[2] / l, i * su, j * sv);
      m.four(p(0, 0), p(1, 0), p(1, 1), p(0, 1));
      return m;
    },

    // Any smooth surface: at(u, v) gives a point for u and v from 0 to 1. round: u comes back to where it began
    skin(nu, nv2, at, round = false, turned = false) {
      const rows = [], e = 1e-3;
      nu = some(nu, 3); nv2 = some(nv2, 3);
      for (let j = 0; j <= nv2; j++) {
        const row = [];
        for (let i = 0; i <= nu; i++) {
          const u = i / nu, w = j / nv2, p = at(u, w), a = at(round ? u + e : Math.min(1, u + e), w), a0 = at(round ? u - e : Math.max(0, u - e), w), b = at(u, Math.min(1, w + e)), b0 = at(u, Math.max(0, w - e));
          let A = [a[0] - a0[0], a[1] - a0[1], a[2] - a0[2]];
          const B = [b[0] - b0[0], b[1] - b0[1], b[2] - b0[2]];
          if (Math.hypot(...A) < 1e-9) { const w2 = w < 0.5 ? w + 0.02 : w - 0.02, c = at(u + e, w2), c0 = at(u - e, w2); A = [c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]]; }
          const s = turned ? -1 : 1;
          row.push(m.v(p[0], p[1], p[2], s * (A[1] * B[2] - A[2] * B[1]), s * (A[2] * B[0] - A[0] * B[2]), s * (A[0] * B[1] - A[1] * B[0]), u, w));
        }
        rows.push(row);
      }
      for (let j = 0; j < nv2; j++) for (let i = 0; i < nu; i++) if (turned) m.four(rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]); else m.four(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
      return m;
    },
    ball(x, y, z, r, n = 12, sx = 1, sy = 1, sz = 1) {
      n = some(n, 5);
      const rows = [], k = Math.max(4, Math.round(n / 2));
      for (let j = 0; j <= k; j++) {
        const a = (j / k) * Math.PI - Math.PI / 2, row = [];
        for (let i = 0; i <= n; i++) { const b = (i / n) * TAU, nx = Math.cos(a) * Math.sin(b), ny = Math.sin(a), nz = Math.cos(a) * Math.cos(b); row.push(m.v(x + nx * r * sx, y + ny * r * sy, z + nz * r * sz, nx / sx, ny / sy, nz / sz, i / n, j / k)); }
        rows.push(row);
      }
      for (let j = 0; j < k; j++) for (let i = 0; i < n; i++) { if (j) m.tri(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1]); if (j < k - 1) m.tri(rows[j][i], rows[j + 1][i + 1], rows[j + 1][i]); }
      return m;
    },
    // Turned on a lathe: [radius, height] from the bottom up. The same point twice makes a sharp edge.
    lathe(x, y, z, points, n = 16, sx = 1, sz = 1) {
      n = some(n, 7);
      const slope = (a, b) => [b[1] - a[1], a[0] - b[0]], rows = [];
      points.forEach((p, j) => {
        const before = points[j - 1], after = points[j + 1], same = (a, b) => a && b && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 1e-6;
        let s = [0, 0];
        for (const [a, b] of [[before, p], [p, after]]) if (a && b && !same(a, b)) { const q = slope(a, b), l = Math.hypot(...q) || 1; s = [s[0] + q[0] / l, s[1] + q[1] / l]; }
        const row = [];
        for (let i = 0; i <= n; i++) { const b = (i / n) * TAU, S = Math.sin(b), C = Math.cos(b); row.push(m.v(x + S * p[0] * sx, y + p[1], z + C * p[0] * sz, (S * s[0]) / sx, s[1], (C * s[0]) / sz, i / n, j / points.length)); }
        rows.push(row);
      });
      for (let j = 0; j + 1 < points.length; j++) for (let i = 0; i < n; i++) m.four(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
      return m;
    },
    // A round bar along points. r: one radius, or a function of 0 to 1
    tube(points, r, n = 8, steps = 0) {
      n = some(n, 3); if (steps) steps = some(steps, 1);
      const path = steps ? curve(points, steps) : points, rows = [], radius = typeof r === 'function' ? r : () => r;
      let N = null;
      path.forEach((p, j) => {
        const a = path[Math.max(0, j - 1)], b = path[Math.min(path.length - 1, j + 1)], t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        N ??= Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const d = dot(N, t);
        N = unit([N[0] - t[0] * d, N[1] - t[1] * d, N[2] - t[2] * d]);
        const B = cross(t, N), R = radius(j / (path.length - 1)), row = [];
        for (let i = 0; i <= n; i++) { const k = (i / n) * TAU, c = Math.cos(k), s = Math.sin(k), v = [N[0] * c + B[0] * s, N[1] * c + B[1] * s, N[2] * c + B[2] * s]; row.push(m.v(p[0] + v[0] * R, p[1] + v[1] * R, p[2] + v[2] * R, ...v, i / n, j)); }
        rows.push(row);
      });
      for (let j = 0; j + 1 < path.length; j++) for (let i = 0; i < n; i++) m.four(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
      return m;
    },
    // Part of a body that bends: rows of [t along it, half width, half depth, push beyond the end]. The shader lays them along a
    // curve through three joints, so a sleeve bends like cloth and not like two sticks.
    limb(bone, long, rows, n = 10) {
      n = some(n, 6);
      const was = [m.bone, m.extra], out = [];
      m.bone = bone; m.extra = 1; // a bone with a 1 is a curve, not a joint
      const keep = T;
      T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      rows.forEach(([t, a, b = a, push = 0], j) => {
        const p = rows[Math.max(0, j - 1)], q = rows[Math.min(rows.length - 1, j + 1)], run = (q[0] - p[0]) * long + (q[3] ?? 0) - (p[3] ?? 0), rise = (p[1] + (p[2] ?? p[1]) - q[1] - (q[2] ?? q[1])) / 2, row = [];
        for (let i = 0; i <= n; i++) {
          const k = (i / n) * TAU, c = Math.cos(k), s = Math.sin(k), l = Math.hypot(c * b, s * a) || 1, w = Math.hypot(run, rise) || 1;
          row.push(m.v(c * a, t, s * b, ((c * b) / l) * (run / w), rise / w, ((s * a) / l) * (run / w), push, i / n));
        }
        out.push(row);
      });
      T = keep;
      for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) m.four(out[j][i], out[j][i + 1], out[j + 1][i + 1], out[j + 1][i]);
      [m.bone, m.extra] = was;
      return m;
    },
    finish: () => ({ vertices: new Uint8Array(bytes, 0, nv * STRIDE), index: index.subarray(0, ni), count: nv }),
  };
  return m;
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A smooth line through all points (Catmull-Rom)
export function curve(p, steps) {
  const out = [], at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < steps; k++) {
    const t = k / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)));
  }
  out.push([...p[p.length - 1]]);
  return out;
}
