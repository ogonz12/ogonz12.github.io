// Draws the two faces of a coin as flat shapes. The colours are not colours, they are instructions for the press
// (relief.js): red is raised metal, green is the main enamel, blue is the accent enamel, black is bare field. The wire
// around the middle and the pearls inside the rim are the same on every coin, so the press adds those itself.
//
// Units: the coin's radius is 1000, the origin is its centre, y points down.

import { ME } from '../me.js';

const TAU = Math.PI * 2;
const rad = (deg) => (deg * Math.PI) / 180;

const FIELD = 728;       // radius of the middle, inside the ring
const SANS = '"Mona Sans", "Helvetica Neue", Arial, sans-serif';
const MONO = '"Martian Mono", Menlo, Consolas, monospace';

// The faces are drawn with the site's own type, so wait for it.
export async function loadFonts() {
  const want = [`expanded 800 64px ${SANS}`, `800 64px ${SANS}`, `expanded 700 64px ${SANS}`, `condensed 700 64px ${MONO}`];
  await Promise.race([
    Promise.all(want.map((f) => document.fonts.load(f, 'OSCP+4F'))).catch(() => {}),
    new Promise((ok) => setTimeout(ok, 4000)),
  ]);
}

/* ---------- pens ---------- */

const METAL = '#f00', ENAMEL = '#0f0', ACCENT = '#00f';

// Adds a shape to one channel and leaves the others alone.
function use(ctx, channel) {
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = ctx.strokeStyle = channel;
}
// Clears a shape out of one channel (or all of them, with black).
function cut(ctx, channel = '#fff') {
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = ctx.strokeStyle = { '#f00': '#0ff', '#0f0': '#f0f', '#00f': '#ff0', '#fff': '#000' }[channel];
}
function disc(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
function circle(ctx, x, y, r, w) { ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); }
function arc(ctx, x, y, r, a, b, w) { ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, r, a, b); ctx.stroke(); }
function line(ctx, w, ...pts) { ctx.lineWidth = w; poly(ctx, pts); ctx.stroke(); }
function poly(ctx, pts) { ctx.beginPath(); for (let i = 0; i < pts.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](pts[i], pts[i + 1]); }
const at = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];

/* ---------- lettering ---------- */

function font(ctx, size, { stretch = 'expanded', weight = 800, family = SANS } = {}) {
  ctx.font = `${stretch} ${weight} ${size}px ${family}`;
}

// The largest size, up to max, at which every line fits its width.
function fit(ctx, text, width, max, style = {}) {
  font(ctx, 100, style);
  return Math.min(max, (100 * width) / (ctx.measureText(text).width + (style.track || 0) * 100 * (text.length - 1)));
}

// Where the middle of each letter goes, kerning included, and how long that makes the line.
function spread(ctx, text, gap) {
  const x = [...text].map((c, i) => ctx.measureText(text.slice(0, i + 1)).width - ctx.measureText(c).width / 2 + gap * i);
  return [x, ctx.measureText(text).width + gap * (text.length - 1)];
}

// In the middle by what shows of it, not by the room its letters take: a plus sign at the end has air on its right.
function word(ctx, text, y, size, { track = 0, middle = true, ...style } = {}) {
  font(ctx, size, style);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r } = ctx.measureText(text), by = middle ? (l - r) / 2 : 0;
  if (!track) { ctx.fillText(text, by, y); return; }
  const [x, long] = spread(ctx, text, track * size);
  [...text].forEach((c, i) => ctx.fillText(c, x[i] - long / 2 + by, y));
}

// Letters around the ring. The top reads clockwise with its feet towards the centre, the bottom reads left to
// right the right way up, as on any coin. r is the middle of the capitals.
function around(ctx, text, r, size, { bottom = false, track = 0.08, narrow = '', ...style } = {}) {
  font(ctx, size, style);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const cap = (style.family === MONO ? 0.8 : 0.729) * size;
  const base = bottom ? r + cap / 2 : r - cap / 2;
  const [x, total] = spread(ctx, text, track * size);
  for (let i = 0; i < text.length; i++) {
    const a = (x[i] - total / 2) / r;
    ctx.save();
    ctx.rotate(bottom ? -a : a);
    if (text[i] === narrow) ctx.scale(0.74, 1);
    ctx.fillText(text[i], 0, bottom ? base : -base);
    ctx.restore();
  }
  return total / r;                                 // the angle it covers
}

/* ---------- emblems ---------- */

// Each draws in the middle of the coin; most hang around a centre a little above the name.
const HIGH = -205;

const EMBLEMS = {
  // A maze with the way in already found, poured in the accent enamel.
  maze(ctx) {
    ctx.translate(0, HIGH);
    const ring = [356, 280, 204, 128], w = 19, gap = 29;
    const door = [-62, 150, 330, 480].map(rad);          // where each ring is open, following the path inwards
    const mid = (i) => (ring[i] + ring[i + 1]) / 2;
    use(ctx, METAL);
    ctx.lineCap = 'butt';
    ring.forEach((r, i) => arc(ctx, 0, 0, r, door[i] + gap / r, door[i] - gap / r + TAU, w));
    for (const [deg, i] of [[205, 0], [58, 1], [222, 2]]) line(ctx, w, ...at(rad(deg), ring[i]), ...at(rad(deg), ring[i + 1]));
    disc(ctx, 0, 0, 52);

    use(ctx, ACCENT);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = 27;
    ctx.beginPath();
    ctx.moveTo(...at(door[0], 420));
    for (let i = 0; i < 3; i++) ctx.arc(0, 0, mid(i), door[i], door[i + 1]);
    ctx.lineTo(...at(door[3], 66));
    ctx.stroke();
  },

  // A chess knight: the piece that moves sideways and then up. The mane falls in locks, each cut apart from the next.
  knight(ctx) {
    ctx.translate(0, HIGH + 10);
    ctx.scale(7.7, 7.7);
    const body = new Path2D(`
      M -24 29.500 C -23.500 19 -16.500 13 -8.500 4 C -14.500 5.500 -19.500 8.500 -24 12.200 C -27 14.700 -30.800 14.200 -33 11.400
      C -35 8.900 -35 5.900 -33.300 3.200 C -30.500 -2.300 -27.300 -7.500 -25 -13.200 C -23.300 -17.500 -21 -21 -17.300 -24
      C -17.800 -28.200 -17.400 -32.600 -15.500 -37.500 C -12.300 -35.500 -9.900 -33 -8.300 -30.200 C -5.500 -32.600 1.500 -33.200 6.500 -30.300
      C 12.500 -30.600 17.500 -26.500 18.800 -21.800 C 24 -19.500 26.800 -14.500 26 -9.800 C 30.300 -6 31.300 -0.500 29.200 3.800
      C 32.200 8.300 32 13.800 29.300 17.400 C 30.800 21.500 30.300 25.800 28 29.500 Z`);
    cut(ctx, ENAMEL); ctx.fill(body);                 // the cuts between the locks go down to bare metal, not to enamel
    use(ctx, ENAMEL); ctx.lineWidth = 1.4; ctx.stroke(body);
    use(ctx, METAL); ctx.fill(body);
    ctx.beginPath(); ctx.roundRect(-27, 31.300, 58, 5.200, 2.600); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-32.500, 38.600, 69, 8.800, 3); ctx.fill();
    cut(ctx, METAL);
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.150;
    for (const d of ['M 6.500 -30.300 C 6 -25.500 3.500 -21 -1.500 -18.200', 'M 18.800 -21.800 C 16.500 -16.500 11.500 -11.800 4.300 -10.200',
      'M 26 -9.800 C 22 -5 15.800 -1.700 8.300 -1.600', 'M 29.200 3.800 C 24.500 7.300 17.500 9 9.900 7.800', 'M 29.300 17.400 C 24 19.800 17 20 9.700 17.800',
      'M -8.300 -30.200 C -7.500 -26.500 -5 -22 -1.500 -18.200 C 2 -14.500 6 -8.500 8.300 -1.600 C 10.300 4.500 10.500 12 9.700 17.800 C 9 22.500 8 26 6.500 29.500',
      'M -31 6.400 C -29 5.200 -27.300 5 -25.400 5.600']) ctx.stroke(new Path2D(d));
    ctx.fill(new Path2D('M -20.300 -13.600 C -17.800 -16.200 -14.600 -16.200 -12.300 -13.400 C -14.600 -11.600 -17.800 -11.600 -20.300 -13.600 Z'));
    ctx.lineWidth = 0.900;
    ctx.stroke(new Path2D('M -21.500 -17.300 C -18 -19.800 -13.800 -19.600 -10.800 -16.800'));
  },

  // A lighthouse over deep water. The beams are cut into the metal under the enamel, so they turn with the coin.
  lighthouse(ctx) {
    const sea = 122;
    const wave = (x, y, h) => y + Math.sin((x / 1000) * Math.PI * 7.2 + 0.4) * h;
    const swell = (y, h, close) => {
      ctx.beginPath();
      for (let x = -760; x <= 760; x += 8) ctx[x === -760 ? 'moveTo' : 'lineTo'](x, wave(x, y, h));
      if (close) { ctx.lineTo(760, 800); ctx.lineTo(-760, 800); ctx.closePath(); }
    };
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, FIELD, 0, TAU); ctx.clip();
    cut(ctx, ENAMEL); swell(sea, 17, true); ctx.fill();
    use(ctx, ACCENT); swell(sea, 17, true); ctx.fill();
    use(ctx, METAL); swell(sea, 17); ctx.lineWidth = 17; ctx.stroke();
    ctx.restore();

    ctx.translate(0, -238);
    // the rock and the tower
    const rock = new Path2D('M -210 392 L -158 326 L -108 330 L -80 300 L 84 300 L 114 332 L 166 328 L 212 392 Z');
    cut(ctx, METAL); ctx.lineWidth = 34; ctx.lineJoin = 'round'; ctx.stroke(rock);
    use(ctx, METAL); ctx.fill(rock);
    poly(ctx, [-84, 300, -53, -86, 53, -86, 84, 300]); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-88, -116, 176, 32, 6); ctx.fill();
    ctx.fillRect(-56, -206, 15, 92); ctx.fillRect(41, -206, 15, 92);
    ctx.fill(new Path2D('M -74 -204 L 74 -204 C 66 -240 42 -262 15 -270 L 15 -302 L -15 -302 L -15 -270 C -42 -262 -66 -240 -74 -204 Z'));
    // day marks
    cut(ctx, METAL);
    for (const [y0, y1] of [[-22, 62], [146, 230]]) {
      const x = (y) => 53 + ((y + 86) / 386) * 31;
      poly(ctx, [-x(y0) + 13, y0, x(y0) - 13, y0, x(y1) - 13, y1, -x(y1) + 13, y1]); ctx.closePath(); ctx.fill();
    }
    use(ctx, ACCENT);
    ctx.fillRect(-42, -205, 84, 90);
  },

  // A radar with many echoes, and one that matters.
  radar(ctx) {
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, FIELD, 0, TAU); ctx.clip();
    ctx.translate(0, HIGH);
    use(ctx, METAL);
    ctx.lineCap = 'butt';
    for (const r of [140, 280, 420, 560, 700, 840]) circle(ctx, 0, 0, r, 9);
    line(ctx, 9, -900, 0, 900, 0); line(ctx, 9, 0, -900, 0, 1000);
    line(ctx, 19, 0, 0, ...at(rad(-56), 900));                                                     // the hand
    disc(ctx, 0, 0, 30);
    for (const [a, r] of [[-152, 336], [-112, 206], [-168, 566], [22, 470], [158, 196], [-17, 610], [-99, 372]]) disc(ctx, ...at(rad(a), r), 21);
    const [x, y] = at(rad(-27), 318);
    cut(ctx, METAL); disc(ctx, x, y, 60);
    use(ctx, METAL); circle(ctx, x, y, 58, 15);
    use(ctx, ACCENT); disc(ctx, x, y, 54);
    ctx.restore();
  },

  // The plan of a star fort: every wall is covered by another one. The moat is the accent enamel.
  fort(ctx) {
    ctx.translate(0, HIGH);
    const star = (k, f, tip) => {
      // half a wall and one corner bastion, turned four times
      const pts = [];
      for (let q = 0; q < 4; q++) {
        const c = Math.cos((q * Math.PI) / 2), s = Math.sin((q * Math.PI) / 2);
        for (const [x, y] of [[-k, -k + f], [-k - f * 0.34, -k + f * 0.6], [-tip, -tip], [-k + f * 0.6, -k - f * 0.34], [-k + f, -k]]) pts.push(x * c - y * s, x * s + y * c);
      }
      return pts;
    };
    ctx.lineJoin = 'miter';
    cut(ctx, ENAMEL); poly(ctx, star(188, 112, 322)); ctx.closePath(); ctx.fill();
    use(ctx, ACCENT); poly(ctx, star(188, 112, 322)); ctx.closePath(); ctx.fill();
    use(ctx, METAL); poly(ctx, star(188, 112, 322)); ctx.closePath(); ctx.lineWidth = 19; ctx.stroke();
    poly(ctx, star(116, 78, 216)); ctx.closePath(); ctx.fill();
    // the outworks in the moat, one per side
    for (let q = 0; q < 4; q++) {
      ctx.save(); ctx.rotate((q * Math.PI) / 2);
      poly(ctx, [-66, -232, 0, -300, 66, -232, 0, -254]); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    cut(ctx, METAL);
    ctx.fillRect(-58, -58, 116, 116);                                                              // the parade ground
    cut(ctx, ACCENT);
    ctx.fillRect(-58, -58, 116, 116);
    use(ctx, METAL);
    ctx.fillRect(-9, -40, 18, 80); ctx.fillRect(-40, -9, 80, 18);
  },

  // Machines and the links between them, running on past the edge.
  mesh(ctx) {
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, FIELD, 0, TAU); ctx.clip();
    ctx.translate(0, HIGH);
    const node = [];
    for (let i = 0; i < 6; i++) node.push(at(rad(-90 + i * 60), 278));
    use(ctx, METAL);
    ctx.lineCap = 'butt';
    for (let i = 0; i < 6; i++) {
      line(ctx, 17, 0, 0, ...node[i]);
      line(ctx, 17, ...node[i], ...node[(i + 1) % 6]);
      if (i !== 3) line(ctx, 17, ...node[i], ...at(rad(-90 + i * 60), 1100));
    }
    disc(ctx, 0, 0, 100);
    for (const p of node) disc(ctx, ...p, 62);
    cut(ctx, METAL);
    disc(ctx, 0, 0, 68);
    for (const p of node) disc(ctx, ...p, 36);
    use(ctx, ACCENT);
    disc(ctx, 0, 0, 70);
    for (const p of node) disc(ctx, ...p, 38);
    ctx.restore();
  },

  // Have you tried turning it off and on again.
  power(ctx) {
    ctx.translate(0, HIGH + 14);
    use(ctx, METAL);
    ctx.lineCap = 'round';
    arc(ctx, 0, 20, 254, rad(-90 + 37), rad(270 - 37), 80);
    line(ctx, 80, 0, -286, 0, -24);
  },

  // Borromean rings: take any one away and the other two fall apart. Confidentiality, integrity, availability.
  rings(ctx) {
    ctx.translate(0, HIGH + 34);
    const R = 196, w = 52, gap = 15;
    const c = [-90, 30, 150].map((d) => at(rad(d), 128));
    // where circle a crosses circle b, as angles on a
    const cross = (a, b) => {
      const dx = c[b][0] - c[a][0], dy = c[b][1] - c[a][1], k = Math.acos(Math.hypot(dx, dy) / 2 / R), t = Math.atan2(dy, dx);
      return [t - k, t + k];
    };
    const pairs = [[0, 1], [1, 2], [2, 0]], span = rad(25);
    use(ctx, METAL);
    ctx.lineCap = 'butt';
    for (const p of c) circle(ctx, ...p, R, w);
    // each ring passes over the next: clear a gap either side of it, then lay it back down across the crossing
    for (const [a, b] of pairs) for (const t of cross(a, b)) { cut(ctx, METAL); arc(ctx, ...c[a], R, t - span, t + span, w + gap * 2); }
    use(ctx, METAL);
    for (const [a, b] of pairs) for (const t of cross(a, b)) arc(ctx, ...c[a], R, t - span * 1.02, t + span * 1.02, w);
  },
};

// The press has its own sculpting for each of them, and knows them by number.
export const EMBLEM = Object.fromEntries(Object.keys(EMBLEMS).map((name, i) => [name, i + 1]));

/* ---------- the two faces ---------- */

function start(canvas, size) {
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.setTransform(size / 2000, 0, 0, size / 2000, size / 2, size / 2);
  return ctx;
}

function lozenge(ctx, a, r, size) {
  const [x, y] = at(a, r), [c, s] = at(a, size);
  poly(ctx, [x + c, y + s, x - s, y + c, x - c, y - s, x + s, y - c]); ctx.closePath(); ctx.fill();
}

// Where the ring has nothing to say at the bottom.
function row(ctx) { for (let i = -4; i <= 4; i++) lozenge(ctx, rad(90 + i * 7), 807, i ? 15 : 24); }

export function drawFront(canvas, size, coin) {
  const ctx = start(canvas, size);
  if (coin.enamel) { use(ctx, ENAMEL); disc(ctx, 0, 0, FIELD); }

  ctx.save();
  EMBLEMS[coin.emblem](ctx);
  ctx.restore();

  // The name. Lines stop short of the letters, as an engraver would leave them.
  const style = coin.short.length > 5 ? { stretch: 'semi-expanded' } : {};
  const plus = coin.plus ? 86 : 0, name = fit(ctx, coin.short, 1090 - plus * 0.6, 330, style);
  font(ctx, name, style);
  const wide = ctx.measureText(coin.short).width, tall = name * 0.729;
  ctx.save();
  ctx.translate(-plus * 0.25, 0);
  cut(ctx, METAL);
  ctx.beginPath(); ctx.roundRect(-wide / 2 - 45, 462 - tall - 42, wide + 90, tall + 84, 40); ctx.fill();
  use(ctx, METAL);
  word(ctx, coin.short, 462, name, { ...style, middle: !plus });
  if (plus) {                                         // hangs from the top of the capitals, like an exponent
    const x = wide / 2 + 18 + plus / 2, y = 462 - tall + plus / 2;
    ctx.fillRect(x - plus / 2, y - 14, plus, 28);
    ctx.fillRect(x - 14, y - plus / 2, 28, plus);
  }
  ctx.restore();

  use(ctx, METAL);
  around(ctx, coin.by, 807, 104);
  if (coin.below) around(ctx, coin.below, 807, 82, { bottom: true, weight: 800, stretch: 'semi-expanded' });
  else row(ctx);
  return canvas;
}

export function drawBack(canvas, size, coin) {
  const ctx = start(canvas, size);
  use(ctx, METAL);
  if (coin.ring) {
    // This typeface puts a stroke inside its zero, which reads as an 8 once it is struck. So the zeros are capital Os,
    // drawn narrower to keep them apart from the D.
    const style = { family: MONO, stretch: 'condensed', weight: 700, track: 0.02, narrow: 'O' };
    const plain = (hex) => hex.replaceAll('0', 'O');
    around(ctx, plain(coin.ring[0]), 807, 96, style);
    around(ctx, plain(coin.ring[1]), 807, 96, { ...style, bottom: true });
    for (const a of [0, Math.PI]) lozenge(ctx, a, 807, 22);
  } else {
    around(ctx, ME.name, 807, 104);
    row(ctx);
  }

  // the full name, all in one size, and under it what the exam comes down to
  const motto = coin.motto.split('\n'), title = { weight: 780, track: 0.012 }, tail = 122;
  const first = (size) => (size * 0.729 - coin.full.length * size * 1.03 - 90 - (motto.length - 1) * tail) / 2;   // as far from the top of the coin as from its bottom
  const corner = (size) => { font(ctx, size, title); return Math.hypot(spread(ctx, coin.full[0], title.track * size)[1] / 2, first(size) - size * 0.729); };
  let big = Math.min(...coin.full.map((text) => fit(ctx, text, 1236, 206, title)));
  while (corner(big) > 690) big -= 2;                     // the first line keeps away from the ring
  const step = big * 1.03;
  let y = first(big);
  for (const text of coin.full) { word(ctx, text, y, big, title); y += step; }
  y += 6;
  ctx.fillRect(-80, y - big * 0.5, 160, 14);
  y += 84;
  for (const text of motto) { word(ctx, text, y, 108, { weight: 700, stretch: 'semi-expanded', track: 0.012 }); y += tail; }
  return canvas;
}
