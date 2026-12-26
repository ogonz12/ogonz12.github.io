// What stands in the rooms, and how light falls on it.
//
// Every room is a small box with depth, seen from the front. Things are made of blocks whose sides are
// lit one by one. The same room is painted several times: by the moon, with its lamp on, in the color of
// an alarm, by day. tower.js keeps those pictures and only mixes them, so all of this runs once.
import { clamp, lerp, rng } from '../../core.js';
import { FLOORS, ROOMS } from './plan.js';

const HIGH = 10, DEEP = 6, FAR = 0.058, TAU = Math.PI * 2; // a room is ten units high and six deep

// ambient is everywhere, lamp hangs from the ceiling, sky comes in from the front, upper left.
export const LIGHTS = {
  moon: { ambient: [0.058, 0.125, 0.147], lamp: [0, 0, 0], sky: [0.07, 0.17, 0.2], cut: ['#2a6570', '#1a4852', '#123640'], edge: 'rgba(190,235,230,.4)', bulb: null },
  lamp: { ambient: [0.36, 0.3, 0.235], lamp: [2.9, 2.2, 1.42], sky: [0.2, 0.17, 0.13], bulb: '#fff4dc', glow: '255,222,170' },
  wrong: { ambient: [0.3, 0.075, 0.055], lamp: [3.1, 0.66, 0.36], sky: [0.16, 0.04, 0.03], bulb: '#ffd9c8', glow: '255,75,46' },
  day: { ambient: [0.62, 0.62, 0.6], lamp: [0, 0, 0], sky: [0.85, 0.72, 0.56], cut: ['#fff1df', '#f0cfb2', '#c99e85'], edge: 'rgba(255,255,255,.85)', bulb: null },
};
const SKY = [-0.45, 0.55, -0.7];

// Colors before any light falls on them. No red: on this site that one means trouble.
const C = { wood: '#b07a50', dark: '#6f5140', pale: '#dcc49c', foam: '#eef6f2', teal: '#43969a', deep: '#22606a', grey: '#93a9a7', steel: '#6d8a8f', ink: '#17363d', kraft: '#cda274', sand: '#d8bb93', ochre: '#c99a4f', lamp: '#ffd98f', leaf: '#6f9c86' };
const SPINES = [C.teal, C.foam, C.ochre, C.deep, C.pale, C.steel, C.teal, C.sand];

const parsed = new Map();
const rgb = (hex) => parsed.get(hex) ?? parsed.set(hex, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)).get(hex);
const css = (v, a = 1) => `rgba(${v.map((x) => Math.round(clamp(x) * 255)).join()},${a})`;

/* ---------- a room that can be drawn in ---------- */

class Room {
  // rect: the opening, on the canvas. eye: the point all lines run to. mirror: the door is on the right.
  constructor(c, rect, light, eye, mirror, things) {
    const u = rect.h / HIGH;
    Object.assign(this, { c, rect, light, eye, mirror, things, u, W: rect.w / u });
    this.bulbs = [];
    this.lampAt = [this.W / 2, 8.2, 1.7];
  }
  // x from the wall with the door, y from the floor, z into the depth.
  at(x, y, z) {
    const { rect, u, eye } = this, s = 1 / (1 + z * FAR);
    return [eye.x + (rect.x + (this.mirror ? rect.w - x * u : x * u) - eye.x) * s, eye.y + (rect.y + rect.h - y * u - eye.y) * s];
  }
  shade(hex, p, n, k = 1) {
    const { light, lampAt } = this, to = lampAt.map((v, i) => v - p[i]), far = Math.hypot(...to) || 1;
    const lamp = Math.max(0, to.reduce((sum, v, i) => sum + v * n[i], 0) / far) / (1 + (far / 6.4) ** 2);
    const sky = Math.max(0, SKY[0] * n[0] * (this.mirror ? -1 : 1) + SKY[1] * n[1] + SKY[2] * n[2]) * (1 - (p[2] / DEEP) * 0.45);
    return rgb(hex).map((v, i) => 1 - Math.exp(-v * k * (light.ambient[i] + light.lamp[i] * lamp + light.sky[i] * sky) * 1.4));
  }

  poly(points, fill) {
    const { c } = this;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  line(points, color, width = 1) {
    const { c } = this;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }

  // One of the five sides of the room itself, with light that fades and corners that are darker.
  side(kind, hex) {
    const { W, c, eye, rect, u } = this, near = 0, far = DEEP;
    const [corners, n, solve, gap] = {
      back: [[[0, 0, far], [W, 0, far], [W, HIGH, far], [0, HIGH, far]], [0, 0, -1], null, (x, y) => Math.min(x, W - x, y, HIGH - y)],
      floor: [[[0, 0, near], [W, 0, near], [W, 0, far], [0, 0, far]], [0, 1, 0], 'y', (x, y, z) => Math.min(x, W - x, far - z)],
      top: [[[0, HIGH, near], [W, HIGH, near], [W, HIGH, far], [0, HIGH, far]], [0, -1, 0], 'y', (x, y, z) => Math.min(x, W - x, far - z)],
      door: [[[0, 0, near], [0, 0, far], [0, HIGH, far], [0, HIGH, near]], [1, 0, 0], 'x', (x, y, z) => Math.min(y, HIGH - y, far - z)],
      outer: [[[W, 0, near], [W, 0, far], [W, HIGH, far], [W, HIGH, near]], [-1, 0, 0], 'x', (x, y, z) => Math.min(y, HIGH - y, far - z)],
    }[kind];
    const pts = corners.map((p) => this.at(...p)), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) return;
    const iw = kind === 'back' ? 40 : 26, ih = 18, img = c.createImageData(iw, ih);
    for (let j = 0; j < ih; j++) {
      for (let i = 0; i < iw; i++) {
        const sx = lerp(x0, x1, (i + 0.5) / iw), sy = lerp(y0, y1, (j + 0.5) / ih);
        // Back from the screen to the point on the wall.
        const s = !solve ? 1 / (1 + far * FAR) : solve === 'y' ? (sy - eye.y) / (rect.y + (kind === 'floor' ? rect.h : 0) - eye.y) : (sx - eye.x) / (rect.x + ((kind === 'door') !== this.mirror ? 0 : rect.w) - eye.x);
        const z = clamp((1 / Math.max(s, 0.05) - 1) / FAR, 0, far), px = ((sx - eye.x) / s + eye.x - rect.x) / u, y = (rect.y + rect.h - ((sy - eye.y) / s + eye.y)) / u, x = this.mirror ? W - px : px;
        const v = this.shade(hex, [clamp(x, 0, W), clamp(y, 0, HIGH), z], n, 1 - 0.42 * Math.exp(-Math.max(0, gap(x, y, z)) / 0.8)), at = (j * iw + i) * 4;
        img.data.set([v[0] * 255, v[1] * 255, v[2] * 255, 255], at);
      }
    }
    const small = document.createElement('canvas');
    small.width = iw;
    small.height = ih;
    small.getContext('2d').putImageData(img, 0, 0);
    c.save();
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.clip();
    c.imageSmoothingQuality = 'high';
    c.drawImage(small, 0.5, 0.5, iw - 1, ih - 1, x0 - 0.5, y0 - 0.5, x1 - x0 + 1, y1 - y0 + 1);
    c.restore();
  }
  walls({ wall, floor = C.wood, ceiling = '#c9d3cc', planks = 0, tiles = 0, dado = null }) {
    for (const [kind, hex] of [['top', ceiling], ['floor', floor], ['door', wall], ['outer', wall], ['back', wall]]) this.side(kind, hex);
    const { W } = this, soft = 'rgba(3,18,23,.2)';
    for (let i = 1; i < planks; i++) this.line([this.at((W * i) / planks, 0, 0), this.at((W * i) / planks, 0, DEEP)], soft, 0.7);
    if (tiles) for (let z = 1; z < DEEP; z += tiles) this.line([this.at(0, 0, z), this.at(W, 0, z)], soft, 0.7);
    if (dado) { this.box(0, 0, DEEP - 0.12, W, 3.1, 0.12, dado, { edge: false }); this.box(0, 3.1, DEEP - 0.2, W, 0.16, 0.2, dado); }
    this.box(0, 0, DEEP - 0.14, W, 0.42, 0.14, wall, { k: 0.72, edge: false });
  }

  // A block. Only the sides that can be seen are drawn: up to one above or below, one left or right, and the front.
  box(x, y, z, w, h, d, hex, { k = 1, edge = w > 0.8 && h > 0.25 } = {}) {
    const p = (i, j, l) => this.at(x + i * w, y + j * h, z + l * d), mid = [x + w / 2, y + h / 2, z + d / 2];
    const f = [p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0)], b = [p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)];
    const face = (pts, center, n) => this.poly(pts, css(this.shade(hex, center, n, k)));
    if (b[3][1] < f[3][1] - 0.05) face([f[3], f[2], b[2], b[3]], [mid[0], y + h, mid[2]], [0, 1, 0]);
    if (b[0][1] > f[0][1] + 0.05) face([f[0], f[1], b[1], b[0]], [mid[0], y, mid[2]], [0, -1, 0]);
    const dir = this.mirror ? -1 : 1;
    if ((b[1][0] - f[1][0]) * dir > 0.05) face([f[1], b[1], b[2], f[2]], [x + w, mid[1], mid[2]], [1, 0, 0]);
    if ((b[0][0] - f[0][0]) * dir < -0.05) face([f[0], b[0], b[3], f[3]], [x, mid[1], mid[2]], [-1, 0, 0]);
    if ((f[0][1] - f[3][1]) > 9) { // tall enough for the light to change on the way down
      const g = this.c.createLinearGradient(0, f[3][1], 0, f[0][1]);
      g.addColorStop(0, css(this.shade(hex, [mid[0], y + h, z], [0, 0, -1], k)));
      g.addColorStop(1, css(this.shade(hex, [mid[0], y, z], [0, 0, -1], k * 0.9)));
      this.poly(f, g);
    } else this.poly(f, css(this.shade(hex, [mid[0], mid[1], z], [0, 0, -1], k)));
    if (edge) this.line([f[3], f[2]], css(this.shade(hex, [mid[0], y + h, z], [0, 0.8, -0.6], k * 1.7), 0.75), 0.8);
  }
  // The dark under a thing that stands on the floor, or on something else.
  shadow(x, z, w, d, y = 0, a = 0.2) {
    for (const g of [0.55, 0.28, 0.06]) this.poly([this.at(x - g, y, z - g), this.at(x + w + g, y, z - g), this.at(x + w + g, y, Math.min(DEEP, z + d + g)), this.at(x - g, y, Math.min(DEEP, z + d + g))], `rgba(2,14,18,${a})`);
  }
  stand(x, y, z, w, h, d, hex, o) { this.shadow(x, z, w, d, y); this.box(x, y, z, w, h, d, hex, o); }

  /* ---------- furniture ---------- */

  desk(x, z, w, d, h, hex) {
    this.shadow(x, z, w, d);
    for (const [lx, lz] of [[x + 0.1, z + d - 0.4], [x + w - 0.4, z + d - 0.4]]) this.box(lx, 0, lz, 0.3, h - 0.3, 0.3, hex, { k: 0.7, edge: false });
    this.box(x + w - 1.5, 0.5, z + 0.25, 1.35, h - 0.85, d - 0.4, hex, { k: 0.86 });
    this.box(x + w - 1.02, h * 0.6, z + 0.16, 0.42, 0.12, 0.1, C.pale, { edge: false });
    this.box(x + 0.1, 0, z + 0.1, 0.3, h - 0.3, 0.3, hex, { k: 0.85, edge: false });
    this.box(x, h - 0.32, z, w, 0.32, d, hex);
  }
  chair(x, z, hex, back = 1) {
    this.shadow(x, z, 1.7, 1.5, 0, 0.13);
    for (const [lx, lz] of [[x + 0.1, z + 1.2], [x + 1.4, z + 1.2], [x + 0.1, z + 0.1], [x + 1.4, z + 0.1]]) this.box(lx, 0, lz, 0.18, 1.8, 0.18, C.dark, { edge: false });
    if (back > 0) this.box(x, 1.9, z + 1.4, 1.7, 2.3, 0.2, hex);
    this.box(x, 1.75, z, 1.7, 0.28, 1.6, hex);
    if (back < 0) this.box(x, 1.9, z, 1.7, 2.3, 0.2, hex);
  }
  // A row of spines. wide: how wide a book is.
  books(x, y, z, w, h, seed, { wide = 0.42, colors = SPINES, lean = 0.12 } = {}) {
    const random = rng(seed);
    for (let at = x; at < x + w - wide * 0.6;) {
      const bw = Math.min(wide * (0.75 + random() * 0.6), x + w - at), bh = h * (0.74 + random() * 0.24), hex = colors[Math.floor(random() * colors.length)];
      if (random() > lean) {
        this.box(at, y, z + random() * 0.2, bw - 0.04, bh, 0.9, hex, { edge: false, k: 0.9 });
        if (bw > 0.36) this.box(at + bw * 0.18, y + bh * 0.62, z - 0.01, bw * 0.56, bh * 0.16, 0.01, hex === C.foam ? C.teal : C.foam, { edge: false, k: 0.85 });
      }
      at += bw;
    }
  }
  // A case with boards. fill(row, x, y, w, h, z) puts things on every board.
  shelves(x, z, w, h, rows, hex, fill, y = 0) {
    if (!y) this.shadow(x, z, w, DEEP - z, 0, 0.16);
    const d = DEEP - z, step = (h - 0.2) / rows;
    this.box(x, y, DEEP - 0.1, w, h, 0.1, hex, { k: 0.45, edge: false });
    for (let i = 0; i < rows; i++) { this.box(x, y + i * step, z, w, 0.2, d, hex, { edge: false, k: 0.9 }); fill(i, x + 0.28, y + i * step + 0.2, w - 0.56, step - 0.34, z + 0.25); }
    this.box(x, y, z, 0.2, h, d, hex, { edge: false });
    this.box(x + w - 0.2, y, z, 0.2, h, d, hex, { edge: false });
    this.box(x, y + h - 0.2, z, w, 0.2, d, hex);
  }
  crate(x, y, z, w, h, d, hex = C.kraft, tag = C.foam) {
    this.box(x, y, z, w, h, d, hex);
    this.box(x - 0.05, y + h * 0.76, z - 0.05, w + 0.1, h * 0.26, d + 0.1, hex, { k: 1.06 });
    if (tag) this.box(x + w * 0.28, y + h * 0.26, z - 0.02, w * 0.44, h * 0.3, 0.02, tag, { edge: false });
  }
  // Paper with lines on it. On a wall it stands at the back, on a desk it lies.
  paper(x, y, w, h, lines = 3, z = DEEP - 0.02, hex = C.foam) {
    this.box(x + 0.08, y - 0.09, z, w, h, 0.005, C.ink, { edge: false, k: 0.5 });
    this.box(x, y, z - 0.02, w, h, 0.005, hex, { edge: false, k: 1.1 });
    for (let i = 0; i < lines; i++) this.line([this.at(x + w * 0.16, y + h * (0.8 - i * (0.66 / lines)), z - 0.04), this.at(x + w * (i === lines - 1 ? 0.55 : 0.84), y + h * (0.8 - i * (0.66 / lines)), z - 0.04)], css(this.shade(C.steel, [x, y, z], [0, 0, -1], 0.8), 0.9), Math.max(0.6, this.u * 0.1));
  }
  frame(x, y, w, h, hex, inside) {
    this.box(x - 0.18, y - 0.18, DEEP - 0.16, w + 0.36, h + 0.36, 0.16, hex);
    this.box(x, y, DEEP - 0.18, w, h, 0.02, inside, { edge: false });
  }
  // The night outside, or the day.
  window(x, y, w, h) {
    this.frame(x, y, w, h, C.pale, C.ink);
    const day = this.light === LIGHTS.day, z = DEEP - 0.2, [x0, y0] = this.at(x, y + h, z), [x1, y1] = this.at(x + w, y, z), g = this.c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, day ? '#8cc4c6' : '#0a2b35');
    g.addColorStop(1, day ? '#ffe0b8' : '#2b6a74');
    this.poly([this.at(x, y, z), this.at(x + w, y, z), this.at(x + w, y + h, z), this.at(x, y + h, z)], g);
    if (!day) { const random = rng(Math.round(x * 97 + w)); this.c.fillStyle = 'rgba(255,227,184,.8)'; for (let i = 0; i < 5; i++) this.c.fillRect(lerp(Math.min(x0, x1), Math.max(x0, x1), 0.1 + random() * 0.8), lerp(y0, y1, 0.62 + random() * 0.32), 1, 1); }
    const bar = css(this.shade(C.pale, [x, y, z], [0, 0, -1]));
    this.line([this.at(x + w / 2, y, z), this.at(x + w / 2, y + h, z)], bar, Math.max(0.8, this.u * 0.13));
    this.line([this.at(x, y + h * 0.52, z), this.at(x + w, y + h * 0.52, z)], bar, Math.max(0.8, this.u * 0.13));
  }
  disc(x, y, z, r, hex, k = 1, n = [0, 0, -1]) {
    const [px, py] = this.at(x, y, z), s = this.u / (1 + z * FAR);
    this.c.beginPath();
    this.c.ellipse(px, py, r * s, r * s, 0, 0, TAU);
    this.c.fillStyle = css(this.shade(hex, [x, y, z], n, k));
    this.c.fill();
    return [px, py, r * s];
  }
  // A lamp on a cord. The one that lights the room.
  pendant(x = this.W / 2, z = 1.7, y = 8.1) {
    this.lampAt = [x, y - 0.1, z];
    this.bulbs.push(() => {
      const top = this.at(x, HIGH, z), hang = this.at(x, y + 0.7, z), s = this.u / (1 + z * FAR);
      this.line([top, hang], css(this.shade(C.ink, [x, 9, z], [0, 0, -1], 0.9)), Math.max(0.7, s * 0.1));
      this.poly([[hang[0] - s * 0.22, hang[1]], [hang[0] + s * 0.22, hang[1]], [hang[0] + s * 0.95, hang[1] + s * 0.72], [hang[0] - s * 0.95, hang[1] + s * 0.72]], css(this.shade(C.deep, [x, y, z], [0, 0.3, -0.9], 1.1)));
      if (this.light.bulb) { this.c.fillStyle = this.light.bulb; this.c.beginPath(); this.c.ellipse(hang[0], hang[1] + s * 0.76, s * 0.78, s * 0.2, 0, 0, TAU); this.c.fill(); this.halo(hang[0], hang[1] + s * 0.8, s * 6.5, 0.34); }
    });
  }
  halo(x, y, r, a) {
    const { c, light } = this;
    if (!light.glow) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [t, k] of [[0, 1], [0.2, 0.42], [0.55, 0.1], [1, 0]]) g.addColorStop(t, `rgba(${light.glow},${a * k})`);
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }
  // Where a file is, so that it can be lit on its own.
  mark(path, x, y, z, w, h) {
    const a = this.at(x, y + h, z), b = this.at(x + w, y, z);
    this.things.set(path, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) });
  }
}

/* ---------- the rooms ---------- */

// x runs from the wall with the door to the outer wall. W is how wide the room is: rooms get wider on a phone.
const INSIDE = {
  guest(r, W) {
    r.walls({ wall: '#cdb08d', planks: 9 });
    r.pendant(W * 0.47);
    r.window(6.5, 5, 2, 3);
    r.desk(1.9, 3.9, 4.2, 2.1, 3.1, C.dark);
    r.paper(3.3, 4.6, 1.75, 2.35, 5);
    r.mark('/home/guest/note.txt', 3.3, 4.6, 5.9, 1.75, 2.35);
    r.box(4.6, 3.1, 4.6, 1.1, 0.22, 0.8, C.teal); // a notebook: what was typed here before
    r.mark('/home/guest/.bash_history', 4.6, 3, 4.6, 1.1, 0.5);
    r.box(2.3, 3.1, 4.9, 0.6, 0.14, 0.6, C.ink); r.box(2.52, 3.2, 5.1, 0.12, 1.5, 0.12, C.ink); r.box(2.28, 4.6, 4.8, 0.95, 0.42, 0.7, C.lamp);
    r.line([r.at(2, 7.1, DEEP), r.at(2.02, 6.5, 5.95)], css(r.shade(C.ink, [2, 7, 6], [0, 0, -1])), 0.8); r.disc(2.02, 6.35, 5.95, 0.24, C.ochre); r.box(1.97, 5.4, 5.94, 0.12, 0.85, 0.02, C.ochre, { edge: false });
    r.mark('/home/guest/.ssh/id_rsa_old', 1.6, 5.3, 5.95, 0.8, 1.5);
    r.chair(3.4, 2, C.teal, -1);
    const b = W - 5.3;
    r.frame(b + 1.9, 5.3, 1.5, 2, C.dark, C.foam); r.paper(b + 2.05, 5.45, 1.2, 1.7, 5, DEEP - 0.2);
    r.mark('/home/guest/resume.txt', b + 1.9, 5.3, 5.8, 1.5, 2);
    r.shadow(b, 2.6, 5, 3.2);
    r.box(b + 1.6, 0.02, 2.7, 0.9, 0.5, 0.4, C.foam, { edge: false }); r.mark('/home/guest/.not_a_flag', b + 1.6, 0, 2.7, 0.9, 0.6);
    r.box(b, 0.7, 2.6, 5.1, 0.55, 3.2, C.dark); r.box(b + 0.1, 1.25, 2.7, 4.9, 0.65, 3, C.foam); r.box(b + 0.05, 1.3, 2.62, 3.5, 0.72, 3.1, C.teal);
    r.box(b + 3.75, 1.85, 3.1, 1.1, 0.42, 2.1, C.foam); r.box(b + 4.95, 0, 2.6, 0.2, 3.2, 3.2, C.dark); r.box(b - 0.1, 0, 2.6, 0.2, 2, 0.24, C.dark); r.box(b + 4.9, 0, 2.6, 0.22, 3.2, 0.2, C.dark);
  },
  analyst(r, W) {
    r.walls({ wall: '#4f8f93', floor: '#a9744d', planks: 8 });
    r.pendant(W * 0.42);
    // A board with one case on it: scraps, pins, and a thread that ties them together.
    r.box(1.7, 4.5, DEEP - 0.14, 3.7, 3.9, 0.14, C.dark); r.box(1.86, 4.66, DEEP - 0.16, 3.38, 3.58, 0.02, C.sand, { edge: false });
    r.paper(2.05, 5, 1.35, 2.1, 4, DEEP - 0.2); r.mark('/home/analyst/todo.txt', 2.05, 5, 5.8, 1.35, 2.1);
    r.paper(3.8, 6.8, 1.1, 1, 2, DEEP - 0.2, C.pale); r.paper(3.9, 5, 0.95, 0.9, 2, DEEP - 0.2, '#bfe3df');
    const pins = [[2.75, 7], [4.3, 7.7], [4.35, 5.8], [2.9, 5.2]].map(([x, y]) => r.at(x, y, DEEP - 0.25));
    r.line([...pins], css(r.shade(C.lamp, [3, 6, 5.7], [0, 0, -1], 1.2)), Math.max(0.7, r.u * 0.08));
    const d = 5.9, dw = Math.min(6.6, W - d - 0.5);
    r.desk(d, 3.7, dw, 2.2, 3.1, C.wood);
    for (const [i, x] of [d + 0.5, d + 0.5 + dw * 0.44].entries()) { // two screens
      const w = dw * 0.4;
      r.box(x + w * 0.4, 3.1, 5, w * 0.2, 0.7, 0.2, C.ink, { edge: false });
      r.box(x, 3.7, 4.9, w, 1.9, 0.16, C.ink);
      const on = r.light === LIGHTS.lamp || r.light === LIGHTS.wrong || r.light === LIGHTS.day, a = r.at(x + 0.12, 5.48, 4.88), b = r.at(x + w - 0.12, 3.84, 4.88), x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
      r.c.fillStyle = on ? '#1c5e66' : '#0b2a32'; r.c.fillRect(x0, a[1], x1 - x0, b[1] - a[1]);
      if (on) { const random = rng(5 + i); r.c.fillStyle = '#a6e3de'; const n = i ? 5 : 9; for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, len = 0.2 + random() * 0.6; if (i) r.c.fillRect(x0 + (x1 - x0) * 0.1, a[1] + (b[1] - a[1]) * (0.08 + t * 0.84), (x1 - x0) * len, 1); else r.c.fillRect(x0 + (x1 - x0) * t, b[1] - 1 - (b[1] - a[1]) * len, 1.4, (b[1] - a[1]) * len); } }
    }
    r.box(d + dw * 0.3, 3.1, 4, 1.9, 0.12, 0.55, C.foam);
    r.box(W - 4.9, 6.35, 4.9, 4.4, 0.18, 1.1, C.dark);
    [C.foam, C.teal, C.ochre, C.pale, C.deep].forEach((hex, i) => r.box(W - 4.6 + i * 0.62, 6.53, 5, 0.52, 1.5 + (i % 3) * 0.18, 0.8, hex));
    ['kerberoasting', 'dcsync', 'inbox-rules', 'lolbins', 'impossible-travel', 'README'].forEach((n, i) => r.mark(`/home/analyst/notes/${n}.txt`, W - 4.6 + Math.min(i, 4) * 0.62, 6.53, 5, 0.52, 1.6));
    r.box(W - 1.3, 6.53, 5, 0.7, 0.6, 0.7, C.pale); r.disc(W - 0.95, 7.5, 5, 0.52, C.leaf);
    r.chair(d + dw * 0.32, 1.8, C.deep, -1);
  },
  backups(r, W) {
    r.walls({ wall: '#8ea5a2', floor: '#8c9a97', tiles: 1.5 });
    r.pendant(W * 0.55);
    const x = 2.9, w = W - x - 0.25;
    r.shelves(x, 3.9, w, 8.9, 3, C.steel, (row, sx, y, sw, h, z) => {
      const n = Math.max(3, Math.round(sw / 2.5)), bw = sw / n, random = rng(30 + row);
      for (let i = 0; i < n; i++) {
        if (row === 1 && i === 0) { // the one that anybody can read: pulled out, the lid beside it
          r.box(sx + 0.1, y, z - 1.5, bw - 0.3, h * 0.6, 1.8, C.kraft); r.paper(sx + 0.45, y + h * 0.42, bw * 0.55, h * 0.62, 3, z - 0.55); r.box(sx + 0.1, y, z - 1.52, bw - 0.3, h * 0.5, 0.05, C.kraft, { k: 1.1 });
          r.box(sx + bw * 0.26, y + h * 0.14, z - 1.56, bw * 0.4, h * 0.2, 0.02, C.foam, { edge: false });
          r.mark('/var/backups/backup.conf.bak', sx + 0.1, y, z - 1.5, bw - 0.3, h * 0.95);
        } else if (random() > 0.1) r.crate(sx + i * bw + 0.06, y, z + random() * 0.3, bw - 0.2, h * (0.66 + random() * 0.16), 1.5, random() < 0.7 ? C.kraft : C.sand);
      }
    });
    // A canary. When somebody opens passwords.txt, it sings.
    const cx = 1.5, cz = 2.6, wire = css(r.shade(C.ochre, [cx, 6, cz], [0, 0, -1], 1.2)), [px, py] = r.at(cx, 6.1, cz), s = r.u / (1 + cz * FAR);
    r.line([r.at(cx, HIGH, cz), [px, py - s * 1.9]], wire, 0.8);
    r.c.strokeStyle = wire; r.c.lineWidth = Math.max(0.6, s * 0.075); r.c.beginPath();
    for (const k of [-1, -0.5, 0, 0.5, 1]) { r.c.moveTo(px + s * 1.05 * k, py + s * 1.1); r.c.lineTo(px + s * 1.05 * k, py - s * 0.7); r.c.quadraticCurveTo(px + s * 1.05 * k, py - s * 1.7, px, py - s * 1.9); }
    r.c.ellipse(px, py + s * 1.1, s * 1.05, s * 0.16, 0, 0, TAU); r.c.stroke();
    r.c.fillStyle = css(r.shade(C.lamp, [cx, 6, cz], [0, 0, -1], 1.35)); r.c.beginPath(); r.c.ellipse(px - s * 0.05, py + s * 0.3, s * 0.42, s * 0.3, -0.3, 0, TAU); r.c.arc(px + s * 0.3, py - s * 0.05, s * 0.23, 0, TAU); r.c.fill();
    r.line([[px - s * 0.7, py + s * 0.62], [px + s * 0.7, py + s * 0.62]], wire, Math.max(0.6, s * 0.09));
    r.mark('/var/backups/passwords.txt', cx - 1.05, 5, cz, 2.1, 3);
    [[W - 5.1, 0], [W - 2.9, 0], [W - 4.1, 1.75]].forEach(([bx, y], i) => { if (!y) r.shadow(bx, 1.1, 2, 1.7); r.crate(bx, y, 1.1, 2, 1.7, 1.7, C.sand, null); r.box(bx + 0.85, y, 1.02, 0.28, 1.76, 1.8, C.steel, { edge: false }); r.mark(`tar:${i}`, bx, y, 1.1, 2, 1.7); });
  },
  log(r, W) {
    r.walls({ wall: '#7d9c96', floor: '#8d6b52', planks: 8 });
    r.pendant(W * 0.72);
    r.stand(0.9, 0, 3.8, 2.2, 6.4, 2.2, C.steel); // steel, and locked: backup.log
    for (const y of [4.4, 2.3, 0.3]) { r.box(1.05, y, 3.74, 1.9, 1.85, 0.06, C.steel, { k: 1.12 }); r.box(1.7, y + 1.15, 3.66, 0.6, 0.18, 0.1, C.ink, { edge: false }); }
    r.mark('/var/log/backup.log', 1.05, 4.4, 3.7, 1.9, 1.85);
    const x = 3.7, w = Math.min(5.6, W - 7.4);
    r.desk(x, 3.5, w, 2.4, 3.1, C.dark);
    r.box(x + 0.7, 3.1, 4, 3.1, 1.3, 1.7, C.pale); r.box(x + 0.9, 4.4, 4.5, 2.7, 0.3, 0.9, C.ink); // it prints one line for everything that happens
    r.box(x + 3, 3.4, 3.98, 0.5, 0.3, 0.02, C.lamp, { edge: false });
    r.poly([r.at(x + 1.2, 4.55, 4.4), r.at(x + 3.2, 4.55, 4.4), r.at(x + 3.2, 3.3, 3.45), r.at(x + 1.2, 3.3, 3.45)], css(r.shade(C.foam, [x + 2, 4, 4], [0, 0.6, -0.8], 1.1)));
    r.poly([r.at(x + 1.2, 3.3, 3.45), r.at(x + 3.2, 3.3, 3.45), r.at(x + 3.2, 0.5, 3.1), r.at(x + 1.2, 0.5, 3.1)], css(r.shade(C.foam, [x + 2, 2, 3.2], [0, 0.1, -1], 1.05)));
    for (let i = 0; i < 9; i++) { const y = 3.1 - i * 0.29, z = 3.42 - i * 0.035; r.line([r.at(x + 1.42, y, z), r.at(x + 1.42 + [1.3, 0.9, 1.5, 1.1, 0.7][i % 5], y, z)], css(r.shade(C.steel, [x, y, z], [0, 0, -1], 0.85)), Math.max(0.5, r.u * 0.08)); }
    for (let i = 0; i < 4; i++) r.box(x + 1.15 + (i % 2) * 0.2, i * 0.14, 1.9 + (i % 2) * 0.1, 2, 0.1, 1.2, C.foam, { edge: false, k: 0.95 });
    r.mark('/var/log/auth.log', x + 1.2, 0.6, 3.3, 2, 3.8);
    r.box(x + 1.2, 6.2, DEEP - 0.7, 2.1, 0.45, 0.7, C.steel); r.mark('lamp', x + 1.6, 6.65, DEEP - 0.6, 1.3, 1.1); // and the lamp on this shelf blinks for every line
    const sx = x + w + 0.5;
    r.shelves(sx, 4.4, W - sx - 0.2, 8.7, 4, C.dark, (row, a, y, sw, h, z) => r.books(a, y, z, sw, h, 60 + row, { wide: 0.62, colors: [C.deep, C.teal, C.foam, C.deep, C.pale], lean: 0.05 }));
    r.mark('/var/log/syslog', sx + 0.3, 4.6, 4.6, W - sx - 0.8, 1.8);
    r.mark('/var/log/web.log', sx + 0.3, 2.4, 4.6, W - sx - 0.8, 1.8);
  },
  bin(r, W) {
    r.walls({ wall: '#a99676', floor: '#7f8d8a', tiles: 1.5 });
    r.pendant(W * 0.5);
    const x = 1.8, w = W - 3.2;
    r.box(x, 4.1, DEEP - 0.14, w, 4.6, 0.14, C.pale);
    const n = Math.max(6, Math.round(w / 1.5)), s = r.u / (1 + DEEP * FAR), dark = css(r.shade(C.ink, [W / 2, 6, 5.8], [0, 0, -1], 1)), wood = css(r.shade(C.wood, [W / 2, 6, 5.8], [0, 0, -1], 1)), metal = css(r.shade(C.steel, [W / 2, 6, 5.8], [0, 0, -1], 1.2));
    // A tool for everything, each on its own hook. All of them are for reading.
    const tool = [
      (c) => { c.strokeStyle = metal; c.lineWidth = 0.3; c.beginPath(); c.arc(0, -0.9, 0.62, 0, TAU); c.stroke(); c.strokeStyle = wood; c.lineWidth = 0.34; c.beginPath(); c.moveTo(0, -0.2); c.lineTo(0, 1.5); c.stroke(); }, // a glass, for grep
      (c) => { c.fillStyle = wood; c.fillRect(-0.14, -1, 0.28, 2.6); c.fillStyle = metal; c.fillRect(-0.72, -1.5, 1.44, 0.62); }, // a hammer
      (c) => { c.strokeStyle = metal; c.lineWidth = 0.32; c.beginPath(); c.moveTo(-0.5, 1.5); c.quadraticCurveTo(0.1, 0.1, 0.35, -1.5); c.moveTo(0.5, 1.5); c.quadraticCurveTo(-0.1, 0.1, -0.35, -1.5); c.stroke(); }, // pliers
      (c) => { c.fillStyle = metal; c.beginPath(); c.moveTo(-0.3, -1.5); c.lineTo(0.3, -1.3); c.lineTo(0.34, 0.9); c.lineTo(-0.3, 0.9); c.fill(); c.fillStyle = wood; c.fillRect(-0.44, 0.85, 0.9, 0.8); }, // a saw
      (c) => { c.fillStyle = metal; c.fillRect(-0.09, -1.5, 0.18, 1.8); c.fillStyle = wood; c.fillRect(-0.24, 0.2, 0.48, 1.3); }, // a screwdriver
      (c) => { c.strokeStyle = metal; c.lineWidth = 0.42; c.beginPath(); c.arc(0, -1.05, 0.46, 2.2, 7.2); c.stroke(); c.beginPath(); c.moveTo(0, -0.6); c.lineTo(0, 1.5); c.stroke(); }, // a wrench
    ];
    for (let i = 0; i < n; i++) {
      const tx = x + (w * (i + 0.5)) / n, ty = 6.4 + (i % 2 ? 0.3 : -0.2), [px, py] = r.at(tx, ty, DEEP - 0.2);
      for (const [dx, dy, a] of [[0.16, 0.16, 0.3], [0, 0, 1]]) { r.c.save(); r.c.translate(px + dx * s, py + dy * s); r.c.scale(s, s); r.c.globalAlpha = a; r.c.lineCap = 'round'; tool[i % tool.length](r.c); r.c.restore(); }
    }
    r.mark('/usr/bin/less', x + (w * 0.5) / n - 0.7, 4.8, 5.8, 1.4, 3);
    r.line([r.at(x, 8.35, 5.8), r.at(x + w, 8.35, 5.8)], dark, 0.8);
    r.desk(x + 0.2, 3.4, w - 0.4, 2.4, 3.3, C.wood);
    r.box(x + w * 0.24, 3.3, 3.5, 1.5, 0.5, 1, C.steel); r.box(x + w * 0.24 + 0.3, 3.8, 3.6, 0.32, 0.6, 0.8, C.steel); r.box(x + w * 0.24 + 0.86, 3.8, 3.6, 0.32, 0.6, 0.8, C.steel);
    r.box(x + w * 0.62, 3.3, 4.1, 1.7, 0.95, 1, C.teal); r.box(x + w * 0.62 + 0.55, 4.25, 4.4, 0.6, 0.24, 0.2, C.ink, { edge: false });
    r.stand(x + w * 0.52, 0, 1.3, 1.6, 1.7, 1.5, C.ochre);
  },
  local(r, W) {
    r.walls({ wall: '#6f9794', floor: '#a9744d', planks: 8 });
    r.pendant(W * 0.4);
    r.stand(1.8, 0, 3, 3.5, 3.9, 2.7, C.pale); r.box(1.7, 3.9, 2.9, 3.7, 0.5, 2.9, C.foam); // the copier: backup.sh
    r.box(2.1, 2.3, 2.9, 2.6, 0.5, 0.1, C.ink); r.box(2.3, 2.3, 2.3, 2.1, 0.09, 1, C.foam, { edge: false }); r.box(4.5, 3.1, 2.96, 0.5, 0.35, 0.04, C.teal, { edge: false }); r.box(2, 0.5, 2.94, 3.1, 1.4, 0.06, C.pale, { k: 0.85 });
    r.paper(2.2, 5.4, 1.4, 1.9, 4); r.paper(3.8, 5.6, 1.4, 1.7, 3, DEEP - 0.02, C.pale);
    r.mark('/usr/local/sbin/backup.sh', 1.7, 0.5, 2.9, 3.7, 3.9);
    const x = 6.1;
    r.stand(x, 0, 3.6, 2.4, 3, 2.2, C.dark); r.box(x + 0.35, 3, 4, 1.7, 0.7, 1.3, C.ink); r.box(x + 0.55, 3.6, 4.9, 1.3, 1.3, 0.05, C.foam, { edge: false });
    r.mark('/usr/local/sbin/report.sh', x + 0.35, 3, 4, 1.7, 1.9);
    r.shelves(9.1, 4.3, W - 9.3, 8.8, 4, C.wood, (row, a, y, w, h, z) => r.books(a, y, z, w, h, 80 + row, { wide: 0.5 }));
    r.mark('/usr/share/doc/tower/README', 9.4, 4.6, 4.6, 1.5, 1.8);
    r.mark('/usr/share/wordlists/rockyou.txt', 7.2, 0, 1.4, 2, 1);
    r.shadow(7.2, 1.4, 2, 1.5); r.box(7.2, 0, 1.4, 2, 0.9, 1.5, C.foam, { k: 0.9 }); r.box(7.14, 0.86, 1.34, 2.12, 0.14, 1.6, C.deep); r.box(7.14, 0, 1.34, 2.12, 0.12, 1.6, C.deep);
  },
  etc(r, W) {
    r.walls({ wall: '#a98a66', floor: '#8a5f42', planks: 10 });
    r.pendant(W * 0.42);
    r.shelves(1.7, 4.2, W - 1.9, 9.3, 4, C.dark, (row, a, y, w, h, z) => r.books(a, y, z, w, h, 11 + row * 7, { wide: 0.56 }));
    r.box(5.4, 5, 3.8, 0.62, 1.8, 0.9, C.lamp); r.mark('/etc/backup.conf', 5.4, 5, 3.8, 0.62, 1.8);
    // A ladder, for the things nobody has touched in years.
    for (const x of [6.7, 8.1]) r.poly([r.at(x, 0, 2), r.at(x + 0.2, 0, 2), r.at(x + 0.2, 8.4, 4.1), r.at(x, 8.4, 4.1)], css(r.shade(C.pale, [x, 4, 3], [0, 0.2, -1])));
    for (let i = 1; i < 9; i++) { const t = i / 9; r.box(6.8, 8.4 * t, lerp(2, 4.1, t), 1.4, 0.16, 0.14, C.pale, { edge: false }); }
    r.stand(2, 0, 2, 2.5, 2.7, 1.8, C.wood); for (const y of [1.75, 0.95, 0.15]) for (const dx of [0.12, 1.3]) { r.box(2 + dx, y, 1.95, 1.08, 0.7, 0.05, C.pale); r.box(2 + dx + 0.4, y + 0.24, 1.9, 0.28, 0.14, 0.06, C.ink, { edge: false }); }
    r.mark('/etc/passwd', 2, 0, 2, 2.5, 2.7); r.mark('/etc/group', 2, 0, 2, 2.5, 2.7);
    // The safe.
    const s = W - 3.5;
    r.stand(s, 0, 1.6, 2.9, 3.1, 2, C.deep); r.box(s + 0.22, 0.25, 1.54, 2.46, 2.6, 0.06, C.steel); r.disc(s + 1.2, 1.6, 1.5, 0.58, C.ink); r.disc(s + 1.2, 1.6, 1.46, 0.42, C.pale); r.box(s + 2.1, 1.2, 1.46, 0.16, 0.9, 0.1, C.pale, { edge: false });
    for (const f of ['shadow', 'sudoers']) r.mark('/etc/' + f, s, 0, 1.6, 2.9, 3.1);
  },
  cron(r, W) {
    r.walls({ wall: '#557f86', floor: '#8a5f42', planks: 8, dado: '#3d6a72' });
    r.pendant(1.9, 1.7);
    const x = Math.min(6.2, W * 0.47), y = 6.4, R = 2.45;
    r.disc(x + 0.12, y - 0.14, DEEP - 0.02, R + 0.34, C.ink, 0.5); r.disc(x, y, DEEP - 0.1, R + 0.3, C.dark); const [px, py, s] = r.disc(x, y, DEEP - 0.12, R, C.foam, 1.05), { c } = r, ink = css(r.shade(C.ink, [x, y, 5.8], [0, 0, -1], 1));
    c.strokeStyle = ink; c.lineCap = 'round';
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; c.lineWidth = Math.max(0.6, s * (i % 3 ? 0.035 : 0.07)); c.beginPath(); c.moveTo(px + Math.cos(a) * s * 0.86, py + Math.sin(a) * s * 0.86); c.lineTo(px + Math.cos(a) * s * (i % 3 ? 0.77 : 0.72), py + Math.sin(a) * s * (i % 3 ? 0.77 : 0.72)); c.stroke(); }
    c.lineWidth = Math.max(1, s * 0.1); c.beginPath(); c.moveTo(px, py); c.lineTo(px + s * 0.5, py); c.stroke(); // three o'clock: that is when the jobs run
    c.lineWidth = Math.max(0.8, s * 0.06); c.beginPath(); c.moveTo(px, py + s * 0.12); c.lineTo(px, py - s * 0.7); c.stroke();
    r.mark('/etc/cron.d/backup', x - R, y - R, 5.9, R * 2, R * 2); r.mark('/etc/crontab', x - R, y - R, 5.9, R * 2, R * 2);
    const gear = (gx, gy, z, R2, n, hex, turn) => { const [ax, ay] = r.at(gx, gy, z), k = r.u / (1 + z * FAR); c.fillStyle = css(r.shade(hex, [gx, gy, z], [0, 0.2, -1], 1.05)); c.beginPath(); for (let i = 0; i < n * 4; i++) { const a = turn + (i / (n * 4)) * TAU, q = (i % 4 < 2 ? R2 : R2 * 0.82) * k; c.lineTo(ax + Math.cos(a) * q, ay + Math.sin(a) * q); } c.closePath(); c.moveTo(ax + R2 * 0.3 * k, ay); c.arc(ax, ay, R2 * 0.3 * k, 0, TAU, true); c.fill('evenodd'); };
    r.shadow(x - 1.9, 4.2, 4.4, 1.6); r.box(x - 1.9, 0, 4.2, 4.6, 0.6, 1.6, C.dark);
    gear(x - 0.7, 1.95, 4.4, 1.4, 12, C.ochre, 0); gear(x + 1.35, 1.6, 4.3, 0.98, 9, C.steel, 0.2);
    const k = W - 3.5; // the keys to other doors
    r.box(k, 4.2, DEEP - 0.5, 3.1, 4.2, 0.5, C.dark); r.box(k + 0.2, 4.4, DEEP - 0.52, 2.7, 3.8, 0.02, C.pale, { edge: false });
    for (let i = 0; i < 9; i++) { const kx = k + 0.6 + (i % 3) * 0.95, ky = 7.75 - Math.floor(i / 3) * 1.25; if (i === 4) continue; r.disc(kx, ky, DEEP - 0.55, 0.2, C.ochre); r.box(kx - 0.06, ky - 0.8, DEEP - 0.55, 0.12, 0.66, 0.01, C.ochre, { edge: false }); }
    r.mark('/etc/ssh/sshd_config', k, 4.2, 5.5, 3.1, 4.2);
    r.stand(k + 0.4, 0, 3.4, 2.3, 2.8, 2, C.wood); r.box(k + 0.8, 2.8, 4, 1.4, 0.5, 0.8, C.teal);
  },
  // The whole top floor. x from the left wall.
  root(r, W) {
    r.walls({ wall: '#7f6a56', floor: '#7a573f', planks: 22, dado: '#5d4a3d' });
    r.pendant(W * 0.5, 1.7, 8);
    const m = W / 2;
    // The desk of whoever owns the place.
    r.window(1.6, 4.9, 2.6, 3.3);
    r.frame(6.2, 5.2, 3, 2.4, C.ochre, C.deep);
    r.box(6.6, 1.2, 5, 2.2, 4.4, 0.4, C.ink); r.box(6.6, 1.2, 4.4, 2.2, 0.5, 1, C.ink);
    r.shadow(3.6, 2.4, 7.6, 2.2); r.box(3.6, 0, 2.4, 7.6, 3.1, 2.2, C.dark); r.box(3.9, 0.4, 2.34, 3.3, 2.2, 0.06, C.dark, { k: 1.25 }); r.box(7.6, 0.4, 2.34, 3.3, 2.2, 0.06, C.dark, { k: 1.25 }); r.box(3.3, 3.1, 2.2, 8.2, 0.34, 2.6, C.wood);
    r.box(6, 3.44, 2.8, 1.7, 0.06, 1.1, C.foam, { edge: false, k: 1.1 }); r.mark('/root/why.txt', 5.9, 3.3, 2.8, 1.9, 0.8);
    r.box(9.6, 3.44, 3, 0.8, 0.14, 0.7, C.ink); r.box(9.94, 3.5, 3.3, 0.12, 1.5, 0.12, C.ink); r.box(9.5, 4.9, 3, 1, 0.4, 0.8, C.lamp);
    // What everybody comes for.
    const fx = m - 3.4, [px, py] = r.at(fx, 0.5, 2.6), s = r.u / (1 + 2.6 * FAR), { c } = r;
    r.shadow(fx - 0.8, 2.2, 1.6, 0.9); r.box(fx - 0.7, 0, 2.2, 1.4, 0.5, 0.9, C.ochre); r.box(fx - 0.09, 0.5, 2.55, 0.18, 6.6, 0.16, C.pale, { edge: false }); r.disc(fx, 7.25, 2.6, 0.26, C.ochre);
    c.beginPath(); c.moveTo(px + s * 0.1, py - s * 6.4); c.bezierCurveTo(px + s * 1.1, py - s * 6.9, px + s * 1.7, py - s * 5.7, px + s * 2.7, py - s * 6.2); c.lineTo(px + s * 2.6, py - s * 4); c.bezierCurveTo(px + s * 1.7, py - s * 3.5, px + s * 1.1, py - s * 4.7, px + s * 0.1, py - s * 4.2); c.closePath();
    c.fillStyle = css(r.shade(C.foam, [fx + 1, 6, 2.6], [0, 0.3, -1], 1.25)); c.fill();
    c.fillStyle = css(r.shade(C.teal, [fx + 1, 6, 2.6], [0, 0.3, -1], 1)); c.fillRect(px + s * 0.75, py - s * 5.75, s * 1.15, s * 0.22); c.fillRect(px + s * 0.75, py - s * 5.25, s * 0.75, s * 0.22);
    r.mark('/root/flag.txt', fx - 0.4, 3.6, 2.6, 3.4, 3.8);
    // One switch for every light in the building.
    const bx = m + 4.2, bw = W - bx - 2.2;
    r.box(bx, 3.3, DEEP - 0.6, bw, 5.3, 0.6, C.steel); r.box(bx + 0.25, 3.55, DEEP - 0.62, bw - 0.5, 4.8, 0.02, C.deep, { edge: false });
    const cols = Math.max(4, Math.floor((bw - 1) / 1.5));
    for (let row = 0; row < 3; row++) for (let i = 0; i < cols; i++) { const lx = bx + 0.7 + i * ((bw - 1.1) / cols), ly = 7 - row * 1.5; r.box(lx, ly, DEEP - 0.64, 0.7, 1, 0.02, C.ink, { edge: false }); r.box(lx + 0.24, ly + ((i * 7 + row * 3) % 5 < 3 ? 0.5 : 0.05), DEEP - 0.9, 0.24, 0.5, 0.28, C.pale, { edge: false }); }
    r.stand(bx + bw * 0.2, 0, 3.4, bw * 0.6, 2.7, 2, C.wood); r.box(bx + bw * 0.2 + 0.4, 2.7, 4, 1.1, 0.9, 0.9, C.ochre); r.box(bx + bw * 0.6, 2.7, 4.2, 1.6, 0.4, 0.8, C.foam);
  },
  tmp(r, W) {
    r.walls({ wall: '#8da39c', floor: '#7d8c89', tiles: 1.5 });
    r.pendant(W * 0.5);
    r.box(2, 6.9, DEEP - 0.2, W - 3.4, 0.4, 0.2, C.dark); // hooks, and what people left on them
    for (let i = 0; i < Math.floor((W - 3.6) / 1.5); i++) r.box(2.5 + i * 1.5, 6.6, DEEP - 0.5, 0.16, 0.4, 0.3, C.ink, { edge: false });
    r.box(3.5, 4.3, DEEP - 0.7, 1.5, 2.3, 0.6, C.teal); r.box(3.9, 6.4, DEEP - 0.6, 0.7, 0.4, 0.1, C.teal, { edge: false }); r.box(6.9, 3.9, DEEP - 0.6, 1.2, 2.8, 0.5, C.sand);
    r.shadow(2.2, 4, 5.4, 1.5); r.box(2.4, 0, 4.2, 0.3, 1.7, 1.2, C.dark, { edge: false }); r.box(7, 0, 4.2, 0.3, 1.7, 1.2, C.dark, { edge: false }); r.box(2.1, 1.7, 4, 5.6, 0.32, 1.6, C.wood);
    r.crate(W - 4.4, 0, 3, 3, 2.5, 2.4); r.crate(W - 3.7, 2.55, 3.2, 2.2, 1.8, 1.9, C.sand); r.stand(W - 6.2, 0, 2, 1.7, 2.6, 0.9, C.deep); r.box(W - 5.7, 2.6, 2.3, 0.7, 0.3, 0.2, C.ink, { edge: false });
    r.mark('box:tmp', W - 4.4, 0, 3, 3, 4.4);
  },
  dev(r, W) {
    r.walls({ wall: '#6c878a', floor: '#6d7f80', tiles: 1.5 });
    r.pendant(W * 0.62);
    r.box(0, 8.9, 3.2, W, 0.5, 0.5, C.steel); r.box(0, 8.2, 4.3, W, 0.3, 0.3, C.ochre, { edge: false });
    r.stand(1.8, 0, 3.2, 3, 7.7, 2.6, C.ink); // the machine itself
    for (let i = 0; i < 7; i++) { r.box(2, 0.6 + i * 0.98, 3.14, 2.6, 0.78, 0.06, C.steel, { k: 0.7 }); r.box(2.2, 0.88 + i * 0.98, 3.1, 1.1, 0.12, 0.04, C.ink, { edge: false }); r.mark(`led:${i}`, 3.7, 0.84 + i * 0.98, 3.1, 0.2, 0.2); }
    const b = Math.max(8.6, W - 4.6), [ax] = r.at(b, 0, 3), [bx] = r.at(b + 3.2, 0, 3), [, top] = r.at(b, 6.6, 3), [, low] = r.at(b, 0.3, 3), { c } = r, L = Math.min(ax, bx), R = Math.max(ax, bx), g = c.createLinearGradient(L, 0, R, 0);
    for (const [t, k] of [[0, 0.8], [0.25, 1.25], [0.6, 0.85], [1, 0.5]]) g.addColorStop(t, css(r.shade(C.teal, [b + 1.6, 4, 3], [0, 0.1, -1], k)));
    r.shadow(b, 2.6, 3.2, 2.6); c.fillStyle = g; c.beginPath(); c.moveTo(L, low); c.lineTo(L, top + (R - L) * 0.2); c.quadraticCurveTo((L + R) / 2, top - (R - L) * 0.16, R, top + (R - L) * 0.2); c.lineTo(R, low); c.quadraticCurveTo((L + R) / 2, low + (R - L) * 0.1, L, low); c.fill(); // the boiler: /boot
    r.box(b + 1.3, 6.6, 3.6, 0.5, 2.4, 0.5, C.steel); r.disc(b + 1.6, 4.4, 2.9, 0.62, C.ink); r.disc(b + 1.6, 4.4, 2.88, 0.48, C.foam); r.box(b + 0.9, 1.2, 2.88, 1.4, 1.2, 0.05, C.ink);
    r.box(5.6, 3.6, DEEP - 0.4, 1.7, 2.8, 0.4, C.pale); r.box(5.8, 4, DEEP - 0.44, 1.3, 2, 0.04, C.steel, { k: 1.1 });
    // The network cable. It ends here, and not in a wall.
    const cable = [r.at(3.6, 0.9, 3), r.at(5, 0.2, 1.6), r.at(7, 0.5, 1.4), r.at(7.9, 0.15, 1.1)]; c.strokeStyle = css(r.shade(C.lamp, [5, 0, 2], [0, 1, 0], 1)); c.lineWidth = Math.max(1, r.u * 0.17); c.beginPath(); c.moveTo(...cable[0]); c.bezierCurveTo(...cable[1], ...cable[2], ...cable[3]); c.stroke();
    r.box(7.8, 0, 0.9, 0.7, 0.36, 0.4, C.foam);
  },
};

// Where there is room for a small light: x from the wall with the door (or, below zero, from the outer one), y from the floor.
const REST = { guest: [-4.1, 3.7], analyst: [4.5, 3], backups: [1.6, 3], log: [3.4, 3.6], bin: [1.1, 4.6], local: [7.3, 6.7], etc: [5.5, 2.4], cron: [2.1, 4], root: [-16, 4.4], tmp: [6, 5], dev: [7.4, 2.6] };
const eyeOf = (g, box) => ({ x: lerp(box.x + box.w / 2, g.eye.x, 0.24), y: lerp(box.y + box.h / 2, g.eye.y, 0.085) });
export function restIn(g, id) {
  const box = g.rooms[id], r = new Room(null, box, null, eyeOf(g, box), ROOMS[id].side === 'left', null), [x, y] = REST[id], [px, py] = r.at(x < 0 ? r.W + x : x, y, 2.4);
  return { x: px, y: py };
}

/* ---------- the stairs ---------- */

// One turn from floor to floor, around a pole. The light walks up on the outside of it.
export const spiral = (box, t) => { const a = t * TAU + Math.PI / 2; return { x: box.x + box.w / 2 + Math.cos(a) * box.w * 0.3, y: box.y + box.h - t * box.step, deep: Math.sin(a) }; };

function paintStairs(c, g, light) {
  const top = g.landings.at(-1), first = g.landings[0], box = { x: first.x, y: top.y, w: first.w, h: first.y + first.h - top.y }, { u } = g;
  const tone = (hex, m, n = [0, 0.4, -0.9]) => css(rgb(hex).map((v, i) => 1 - Math.exp(-v * m * (light.ambient[i] * 1.2 + light.sky[i] * Math.max(0, SKY[2] * n[2] + SKY[1] * n[1]) + light.lamp[i] * 0.3) * 1.4)));
  const wall = c.createLinearGradient(box.x, 0, box.x + box.w, 0);
  for (const [t, m] of [[0, 0.42], [0.3, 0.72], [0.62, 0.68], [1, 0.38]]) wall.addColorStop(t, tone('#6f9497', m));
  c.fillStyle = wall;
  c.fillRect(box.x, box.y, box.w, box.h);

  const step = first.step, cx = box.x + box.w / 2, R = box.w * 0.36, bottom = first.y + first.h, n = 13, total = Math.round(((bottom - box.y) / step) * n);
  const rail = u * 2.7, tread = (i) => { const a = (i / n) * TAU + Math.PI / 2; return { a, y: bottom - (i / n) * step }; };
  const tilt = (y) => clamp((y - g.eye.y) / (g.h * 0.62), -1, 1) * 0.24; // below the eye the steps show their top, above it their underside
  for (const front of [false, true]) {
    if (front) { // the pole stands between the steps behind it and the ones in front
      const pole = c.createLinearGradient(cx - u * 0.3, 0, cx + u * 0.3, 0);
      pole.addColorStop(0, tone('#cfe0dc', 1.1)); pole.addColorStop(1, tone('#6d8a8f', 0.7));
      c.fillStyle = pole; c.fillRect(cx - u * 0.24, box.y, u * 0.48, box.h);
    }
    for (let i = 0; i <= total; i++) {
      const { a, y } = tread(i), deep = Math.sin(a);
      if (deep >= 0 !== front) continue;
      const q = tilt(y), w = (TAU / n) * 0.52, p = (b, rr) => [cx + Math.cos(b) * rr, y + Math.sin(b) * rr * q];
      const m = front ? 2.1 : 0.8, near = u * 0.34;
      c.beginPath(); c.moveTo(...p(a, u * 0.2)); c.lineTo(...p(a - w, R)); c.lineTo(...p(a + w, R)); c.closePath();
      c.fillStyle = tone('#c9a57c', q > 0 ? m * 1.25 : m * 0.62, [0, q > 0 ? 1 : 0, -0.4]); c.fill();
      const e = [p(a - w, R), p(a + w, R)];
      c.fillStyle = tone('#dcbf98', m); c.beginPath(); c.moveTo(...e[0]); c.lineTo(...e[1]); c.lineTo(e[1][0], e[1][1] + near); c.lineTo(e[0][0], e[0][1] + near); c.closePath(); c.fill();
      c.strokeStyle = tone('#9fc0bf', front ? 1.3 : 0.5); c.lineWidth = Math.max(0.5, u * 0.08); c.beginPath(); c.moveTo((e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2); c.lineTo((e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2 - rail); c.stroke();
    }
    c.strokeStyle = tone('#d9ebe7', front ? 2 : 0.7); c.lineWidth = Math.max(0.9, u * 0.16); c.beginPath();
    for (let i = 0, on = false; i <= total * 4; i++) { const { a, y } = tread(i / 4), deep = Math.sin(a); if (deep >= -0.02 !== front) { on = false; continue; } const px = cx + Math.cos(a) * R, py = y + deep * R * tilt(y) - rail; if (on) c.lineTo(px, py); else c.moveTo(px, py); on = true; }
    c.stroke();
  }
  // The way from the stairs to the doors on both sides.
  for (const l of g.landings.slice(1)) for (const [x, w] of [[l.x, box.w * 0.17], [l.x + box.w * 0.83, box.w * 0.17]]) { c.fillStyle = tone('#c9a57c', 0.9); c.fillRect(x, l.y + l.h - u * 0.1, w, u * 0.5); }
}

/* ---------- the building ---------- */

// Where everything is, for a building in this box. The box ends under the roof and on the street.
// low: the thinnest floor that a name still fits on. dots: how many dots of the screen make one px. Every
// edge falls between two of them, because a line that lies across two is a blurred one.
export function measure(box, low = 16, dots = 1) {
  const snap = (v) => Math.round(v * dots) / dots, centered = (v) => w - 2 * snap((w - v) / 2); // as wide as v, with the same rest on both sides
  const n = FLOORS.length, step = snap(box.h / n), x = snap(box.x), y = snap(box.y), w = snap(box.w), h = step * n, hair = Math.max(1, Math.round(dots)) / dots;
  const slab = snap(clamp(step * 0.165, low, 26)), wall = snap(clamp(w * 0.03, 7, 16)), part = snap(clamp(w * 0.017, 4, 9)), shaft = centered(clamp(w * 0.205, 46, 124));
  const side = (w - shaft) / 2 - wall - part, high = step - slab, sx = x + (w - shaft) / 2;
  const rooms = {}, landings = [], things = new Map();
  FLOORS.forEach((f, i) => {
    const top = y + h - (i + 1) * step;
    if (f.all) rooms[f.all] = { x: x + wall, y: top, w: w - wall * 2, h: high };
    else { rooms[f.left] = { x: x + wall, y: top, w: side, h: high }; rooms[f.right] = { x: x + w - wall - side, y: top, w: side, h: high }; }
    if (i < n - 1) landings.push({ x: sx, y: top, w: shaft, h: high, step });
  });
  const dw = centered(shaft * 0.6), dh = snap(Math.min((high + slab) * 0.8, dw * 1.7)), door = { x: x + (w - dw) / 2, y: y + h - dh, w: dw, h: dh };
  return { x, y, w, h, step, slab, wall, part, shaft, high, snap, hair, u: high / HIGH, rooms, landings, things, door, eye: { x: x + w / 2, y: y + h * 0.56 }, cx: x + w / 2 };
}

// kind: moon, lamp, wrong or day. only: one room, or 'stairs'. The moon and the day paint the whole
// building, the lamps only what is inside.
export function paint(c, g, kind, only = null) {
  const light = LIGHTS[kind], ids = Object.keys(ROOMS).filter((id) => !only || id === only);
  if (!only || only === 'stairs') paintStairs(c, g, light);
  for (const id of ids) {
    const box = g.rooms[id], eye = eyeOf(g, box); // every room has its own vanishing point, pulled a little toward the middle of the building
    c.save();
    c.beginPath();
    c.rect(box.x, box.y, box.w, box.h);
    c.clip();
    const r = new Room(c, box, light, eye, ROOMS[id].side === 'left', g.things);
    INSIDE[id](r, r.W);
    for (const bulb of r.bulbs) bulb();
    // Less light where the ceiling ends, and a warm edge where it spills over.
    const shade = c.createLinearGradient(0, box.y, 0, box.y + box.h);
    shade.addColorStop(0, `rgba(2,14,18,${light.glow ? 0.26 : 0.4})`);
    shade.addColorStop(0.16, 'rgba(2,14,18,0)');
    c.fillStyle = shade;
    c.fillRect(box.x, box.y, box.w, box.h);
    c.restore();
    if (light.glow) { c.strokeStyle = `rgba(${light.glow},.55)`; c.lineWidth = g.hair; c.strokeRect(box.x + g.hair / 2, box.y + g.hair / 2, box.w - g.hair, box.h - g.hair); }
  }
  if (light.cut) paintShell(c, g, light);
}

// What was cut to look inside: floors, walls, the roof. And the front door, which is still standing.
function paintShell(c, g, light) {
  const { x, y, w, h, step, slab, wall, part, shaft, snap, hair, u } = g, [bright, mid, dim] = light.cut, day = light === LIGHTS.day;
  const across = (x0, y0, len, color) => { c.fillStyle = color; c.fillRect(x0, y0, len, hair); }, upright = (x0, y0, len, color) => { c.fillStyle = color; c.fillRect(x0, y0, hair, len); };
  const down = c.createLinearGradient(0, y, 0, y + h);
  for (const [t, col] of [[0, bright], [0.35, mid], [1, dim]]) down.addColorStop(t, col);
  const sx = x + (w - shaft) / 2;
  FLOORS.forEach((f, i) => {
    const bottom = y + h - i * step, top = bottom - slab;
    // Between a room and the stairs: a wall, and an opening as high as a door.
    if (!f.all && i) for (const px of [sx - part, sx + shaft]) { c.fillStyle = day ? '#a5958a' : '#0a262e'; c.fillRect(px, bottom - step, part, step - slab); c.fillStyle = mid; c.fillRect(px, bottom - step, part, snap(step - slab - u * 6)); }
    const face = c.createLinearGradient(0, top, 0, bottom);
    face.addColorStop(0, bright); face.addColorStop(0.18, mid); face.addColorStop(1, dim);
    c.fillStyle = face;
    c.fillRect(x, top, w, slab);
    across(x, top, w, light.edge);
    across(x, bottom - hair, w, day ? 'rgba(120,70,40,.35)' : 'rgba(2,12,16,.55)');
  });
  c.fillStyle = down;
  c.fillRect(x, y, wall, h);
  c.fillRect(x + w - wall, y, wall, h);
  upright(x, y, h, light.edge); // the moon is on the left
  upright(x + w - wall, y, h, day ? 'rgba(120,70,40,.25)' : 'rgba(2,12,16,.4)');

  // The front door. Number 22, like every ssh.
  const box = g.landings[0], fx = box.x - part, fw = box.w + part * 2, fy = box.y, fh = box.h + slab, { x: dx, y: dy, w: dw, h: dh } = g.door;
  const front = c.createLinearGradient(fx, fy, fx + fw, fy + fh);
  front.addColorStop(0, day ? '#f6dcc3' : '#1f525d'); front.addColorStop(1, day ? '#c99e85' : '#0f313a');
  c.fillStyle = front;
  c.fillRect(fx, fy, fw, fh);
  upright(fx, fy, fh, light.edge);
  const rim = snap(u * 0.5);
  c.fillStyle = day ? '#7d9b9a' : '#0a262e';
  c.fillRect(dx - rim, dy - rim, dw + rim * 2, dh + rim);
  across(dx - rim, dy - rim, dw + rim * 2, light.edge);
  paintDoor(c, g, 0, day);
  // Steps to the street.
  for (const [k, grow] of [[0, 0.3], [1, 0.9]]) { const ex = snap(u * grow * 1.6 + u * 0.4), sy = y + h + snap(k * u * 0.7); c.fillStyle = k ? (day ? '#d3b096' : '#143a44') : (day ? '#ecd0b6' : '#1b4a55'); c.fillRect(dx - ex, sy, dw + ex * 2, snap(u * 0.72)); across(dx - ex, sy, dw + ex * 2, light.edge); }
}

// Two leaves with a pane of glass and half of the number in each. open: 0 to 1.
export function paintDoor(c, g, open, day = false) {
  const { x, y, w, h } = g.door, { u } = g, half = w / 2, lw = half * (1 - open * 0.86);
  c.fillStyle = day ? '#38666d' : '#04151a';
  c.fillRect(x, y, w, h);
  for (const left of [true, false]) {
    const lx = left ? x : x + w - lw, f = c.createLinearGradient(lx, 0, lx + lw, 0);
    f.addColorStop(left ? 0 : 1, day ? '#4d8d92' : '#2b6b75'); f.addColorStop(left ? 1 : 0, day ? '#35757b' : '#1a4a54');
    c.fillStyle = f;
    c.fillRect(lx + 0.5, y, lw - 1, h);
    if (lw > u * 0.9) {
      c.fillStyle = day ? 'rgba(255,240,214,.75)' : 'rgba(10,36,44,.9)';
      c.fillRect(lx + lw * 0.2, y + h * 0.1, lw * 0.6, h * 0.42);
      c.fillStyle = 'rgba(190,235,230,.55)';
      c.fillRect(left ? lx + lw - Math.max(1.4, u * 0.3) : lx + Math.max(0.6, u * 0.12), y + h * 0.56, Math.max(1, u * 0.16), h * 0.13);
      c.font = `600 ${Math.max(10, h * 0.23)}px "Martian Mono", monospace`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = day ? '#17363d' : 'rgba(255,227,184,.92)';
      c.fillText('2', lx + lw / 2, y + h * 0.32);
    }
  }
}
