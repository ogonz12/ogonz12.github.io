// The picture next to the terminal: the computer itself, as a building with its front wall taken off.
// Every room is a folder and the stairs are /. The visitor is a small light: cd moves it along the way
// the path really takes, ls switches the lamp of a room on, and reading a file lights that one thing.
// A folder somebody may not enter is dark behind glass. Whatever leaves a line in a log makes the lamp in
// /var/log blink. As root every light goes on, floor after floor, and the top one has the wrong color.
//
// plan.js says which path is where, rooms.js paints. All of that happens once, here the pictures are only
// mixed. On a phone it is a slice: the one floor where something happens.
import { h, clamp, damp, lerp, rng, smooth, ticker } from '../../core.js';
import { FLOORS, ROOMS, placeOf, floorOf, route } from './plan.js';
import { measure, paint, paintDoor, restIn, spiral } from './rooms.js';
import { HOIST, SHAPES } from './view.js';

const TAU = Math.PI * 2, WARM = '255,227,184', WRONG = '255,75,46', COOL = '166,227,222';
const NAP = 1 / 34, DOZE = 1 / 6; // seconds between two pictures, while something moves and while nothing does

/* ---------- outside ---------- */

// The night around the building, and the morning after the fifth flag. Painted once, and never moves.
function paintSky(c, W, H, g, day) {
  const random = rng(77), street = Math.round(g.y + g.h + g.u * 1.4);
  const fill = (stops, y0, y1) => { const f = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => f.addColorStop(i / (stops.length - 1), s)); return f; };
  c.fillStyle = fill(day ? ['#17555b', '#8cc4bf', '#dfe0c8', '#ffd2a6'] : ['#030d11', '#05191f', '#0a2b34', '#14454f'], 0, street);
  c.fillRect(0, 0, W, street + 1);
  c.save();
  c.translate(g.cx, street);
  c.scale(1, 0.62);
  const haze = c.createRadialGradient(0, 0, 0, 0, 0, W * 0.42);
  for (const [t, k] of [[0, 1], [0.45, 0.34], [1, 0]]) haze.addColorStop(t, `rgba(${day ? '255,226,184' : '246,189,154'},${(day ? 0.7 : 0.17) * k})`);
  c.fillStyle = haze;
  c.fillRect(-W, -W, W * 2, W);
  c.restore();
  for (let i = 0; i < 170 && !day; i++) {
    const y = random() ** 1.5 * street * 0.8;
    c.fillStyle = `rgba(214,240,238,${(0.12 + random() * 0.5) * (1 - y / street)})`;
    c.beginPath();
    c.arc(random() * W, y, 0.35 + random() ** 3 * 0.75, 0, TAU);
    c.fill();
  }
  // Other buildings, far away. Every one of them is somebody's computer too.
  for (const [color, tall, seed, some] of day ? [['#9fc0b6', 0.42, 5, 0.05], ['#6fa09f', 0.27, 9, 0.08]] : [['#0c2e37', 0.42, 5, 0.12], ['#09242c', 0.27, 9, 0.2]]) {
    const r = rng(seed);
    for (let x = -20; x < W + 20;) {
      const w = g.step * (0.22 + r() * 0.42), top = street - g.h * tall * (0.35 + r() * 0.65);
      c.fillStyle = color;
      c.fillRect(x, top, w + 0.5, street - top);
      if (r() < 0.25) c.fillRect(x + w * 0.45, top - 9, 1.3, 9);
      for (let wy = top + 7; wy < street - 6; wy += 7) for (let wx = x + 5; wx < x + w - 5; wx += 6) if (r() < some * (day ? 0.4 : 1)) { c.fillStyle = `rgba(${r() < 0.7 ? WARM : COOL},${0.16 + r() * 0.4})`; c.fillRect(wx, wy, 1.8, 2.2); }
      x += w + (r() < 0.2 ? r() * 14 : 0);
    }
  }
  c.fillStyle = fill(day ? ['#c9a98f', '#8d9a93'] : ['#0f343d', '#06191f'], street, H);
  c.fillRect(0, street, W, H - street);
  c.fillStyle = day ? 'rgba(255,255,255,.5)' : 'rgba(190,235,230,.2)';
  c.fillRect(0, street, W, 1);
}

/* ---------- the scene ---------- */

// The nearest whole px in one direction that is a whole number of dots as well. Between two dots a picture is
// blurred, and on a screen set to 125 % that is three out of four px.
export function sharp(v, way = -1) {
  const k = devicePixelRatio || 1;
  for (let i = way > 0 ? Math.ceil(v) : Math.floor(v), n = 0; n < 4; n++, i += way) if (Math.abs(i * k - Math.round(i * k)) < 0.01) return i;
  return v;
}

// still: no motion. Everything the picture says it still says, in one step instead of on the way.
export function tower({ still = false } = {}) {
  const canvas = h('canvas', {}), signs = h('div', { class: 'signs' }), el = h('div', { class: 'house', 'aria-hidden': 'true' }, canvas, signs), c = canvas.getContext('2d');
  const skies = [false, true].map((day) => h('canvas', { class: day ? 'sky dawn' : 'sky', 'aria-hidden': 'true' }));
  let g = null, mode = null, W = 0, H = 0, dpr = 1, layers = {}, tick = null, clock = 0, lag = 0, best = 2, frames = 0, slow = 0, later = 0, chore = 0, plates = [];

  const rooms = Object.fromEntries(Object.keys(ROOMS).map((id) => [id, { light: 0, glass: 0, flash: 0, on: 0, seen: false, open: true }]));
  const s = { place: 'guest', x: 0, y: 0, deep: 1, way: [], speed: 0, hidden: false, people: ['guest'], root: false, rise: 0, wrong: 0, blink: 0, lamp: 0, door: 0, day: 0, isDay: false, cam: 0, focus: null, focusFor: 0, pointed: null };
  const steps = FLOORS.map(() => ({ light: 0, on: 0, seen: false })); // the stairs, floor by floor
  const things = new Map(), queue = []; // things: what is being read or was refused. queue: what happened and has not been shown yet
  let wait = 0;
  const cloths = HOIST.map(({ id, letter }, i) => ({ id, letter, up: false, open: 0, speed: 0, phase: i * 1.7, pointed: 0 }));

  /* ---------- where things are ---------- */

  // view: { mode: 'tower', w, h, right } next to the pane, or { mode: 'slice', w, h } inside of it, or null.
  // -> where the flags fly, for the buttons on them
  function fit(view) {
    if (!view) {
      mode = null;
      el.hidden = true;
      for (const sky of skies) sky.hidden = true;
      rest();
      queue.length = 0;
      things.clear();
      s.blink = s.focusFor = 0;
      if (g) put(s.way.at(-1)?.place ?? s.place);
      return null;
    }
    const tall = view.mode === 'tower', key = `${view.mode} ${view.w} ${view.h} ${view.right} ${best}`;
    mode = view.mode;
    el.hidden = false;
    for (const sky of skies) sky.hidden = !tall;
    if (g?.key !== key) {
      let box;
      if (tall) {
        const area = view.w - view.right, top = 88 + clamp(view.h * 0.105, 66, 128), high = view.h - top - clamp(view.h * 0.075, 34, 92), wide = clamp(Math.min(area - 46, high * 0.54), Math.min(250, area - 36), 640);
        W = sharp(area); H = sharp(view.h);
        box = { x: (area - wide) / 2, y: top, w: wide, h: high };
      } else {
        W = view.w; H = view.h;
        const wide = Math.min(view.w - 32, view.h * 4.3); // as wide as the text under it
        box = { x: (W - wide) / 2, y: 0, w: wide, h: view.h * FLOORS.length };
      }
      dpr = Math.min(devicePixelRatio || 1, best, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      g = { ...measure(box, tall ? 17 : 20, dpr), key, tall, right: view.right };
      layers = {};
      g.view = view;
      if (tall) skies.forEach((sky, i) => { if (!i || s.isDay) paintInto(sky, view, i === 1); });
      label();
      put(s.way.at(-1)?.place ?? s.place);
      if (tall) {
        const { x, y, cell, fh, roof } = edge();
        g.flags = cloths.map((_, i) => ({ x: g.snap(x + cell * (i + 0.16)), y: y - fh - 14, w: fh * 1.25, h: fh }));
        g.cells = cloths.map((_, i) => ({ x: view.right + x + cell * i, y: y - fh - 20, w: cell, h: fh + roof + 20, roof }));
      }
      if (still) settle();
      draw();
      prepare();
      number();
    }
    wake();
    return g.cells ?? null;
  }
  // The number on the front door is type, and type can arrive after the picture was painted.
  function number() {
    const type = '600 20px "Martian Mono"', at = layers;
    if (!document.fonts || document.fonts.check(type)) return;
    document.fonts.load(type).then(() => { if (!mode || at !== layers) return; for (const kind of ['moon', 'day']) if (at[kind]) paintDoor(at[kind].cx, g, 0, kind === 'day'); draw(); }, () => {});
  }
  // The edge of the roof: a pole, a flag and a name in each fifth of it.
  const edge = () => { const out = g.snap(g.wall * 0.5), x = g.x - out, w = g.w + out * 2, cell = w / 5, roof = g.snap(clamp(g.slab * 1.45, 25, 40)); return { x, w, cell, roof, y: g.y - roof, fh: g.snap(clamp(cell * 0.56, 26, 58)) }; };
  function paintInto(sky, view, day) {
    const k = Math.min(dpr, view.w * view.h > 2.6e6 ? 1 : 2), sc = sky.getContext('2d');
    sky.width = Math.round(view.w * k);
    sky.height = Math.round(view.h * k);
    sc.setTransform(k, 0, 0, k, 0, 0);
    paintSky(sc, view.w, view.h, { ...g, cx: view.right + g.cx }, day);
  }
  // The names on the edges of the floors.
  function label() {
    plates = FLOORS.flatMap((f, i) => {
      const y = g.y + g.h - i * g.step - g.slab, center = g.x + g.w / 2;
      const over = Math.round(g.landings[0].y + g.u * 0.7 - (g.slab - 15) / 2); // the one of the ground floor stands above the door
      return [['stairs:' + i, f.sign, center], ...['left', 'right'].filter((side) => f[side] && ROOMS[f[side]].sign).map((side) => { const r = g.rooms[f[side]]; return [f[side], ROOMS[f[side]].sign, r.x + r.w / 2]; })]
        .map(([id, text, x]) => ({ id, floor: i, el: h('span', { style: { left: `${Math.round(x)}px`, top: `${i || x !== center ? y : over}px`, height: `${g.slab}px`, lineHeight: `${g.slab}px` } }, text) }));
    });
    signs.replaceChildren(...plates.map((p) => p.el));
  }
  // Where the light rests in a place, and how it gets there from the one before.
  const spot = (place) => {
    if (place.startsWith('stairs:')) { const l = g.landings[Math.min(floorOf(place), g.landings.length - 1)]; return { x: l.x + l.w / 2, y: floorOf(place) ? l.y + l.h - g.u * 2.6 : g.door.y + g.door.h * 0.45, deep: 1 }; }
    return { ...restIn(g, place), deep: 1 };
  };
  // Next to a thing, on the side of the door, so that it can be seen.
  const beside = (key, room) => { const t = g.things.get(key), r = g.rooms[room], dir = ROOMS[room].side === 'left' ? 1 : -1, m = g.u * 1.2; return { x: clamp(t.x + dir * (t.w / 2 + g.u * 1.1), r.x + m, r.x + r.w - m), y: clamp(t.y - t.h * 0.15, r.y + m, r.y + r.h - m) }; };
  function put(place) { Object.assign(s, spot(place)); s.way = []; s.place = place; }
  function path(from, to) {
    const points = [];
    let last = from;
    for (const next of route(from, to)) {
      const a = floorOf(last), b = floorOf(next);
      if (a === b) { // through a door
        const room = last.startsWith('stairs:') ? next : last, l = g.landings[Math.min(a, 4)], left = ROOMS[room].side === 'left';
        if (ROOMS[room].side !== 'all') points.push({ x: left ? l.x - g.part / 2 : l.x + l.w + g.part / 2, y: l.y + l.h - g.u * 2.7, deep: 1 });
      } else { // around the pole
        const base = g.landings[0], box = { ...base, step: g.step };
        for (let i = 1; i < 12; i++) { const p = spiral(box, lerp(a, b, i / 12)); points.push({ x: p.x, y: p.y - g.u * 2.6, deep: p.deep }); }
      }
      points.push({ ...spot(next), place: next });
      last = next;
    }
    return points;
  }
  function go(to) {
    if (!g) { s.place = to; return; }
    const goal = s.way.at(-1)?.place ?? s.place;
    if (to === goal) return;
    // Turning around on the way: from the last place that was reached.
    s.way = path(s.place, to);
    let far = 0, at = s;
    for (const p of s.way) { far += Math.hypot(p.x - at.x, p.y - at.y); at = p; }
    s.speed = far / clamp(0.3 + far / (g.step * 11), 0.35, 1.5);
    s.lean = null;
    if (still) put(to);
    poke();
  }

  /* ---------- pictures that are kept ---------- */

  // The dark and the bright picture are painted in one go, the lit rooms one by one, when somebody first needs them.
  function layer(kind, only = null) {
    const cv = (layers[kind] ??= blank());
    if (cv.done.has(only)) return cv;
    cv.done.add(only);
    paint(cv.cx, g, kind, only);
    if (!only && g.tall) paintRoof(cv.cx, kind === 'day');
    return cv;
  }
  function blank() {
    const cv = document.createElement('canvas');
    cv.width = canvas.width;
    cv.height = g.tall ? canvas.height : Math.round(g.h * dpr);
    cv.cx = cv.getContext('2d');
    cv.cx.scale(dpr, dpr);
    cv.done = new Set();
    return cv;
  }
  // The other rooms, while nothing else is going on.
  function prepare() {
    clearTimeout(chore);
    const next = ['stairs', ...Object.keys(ROOMS)].find((id) => !layers.lamp?.done.has(id));
    if (next && mode) chore = setTimeout(() => { if (mode && g) layer('lamp', next); prepare(); }, 90);
  }
  // All of a kept picture, dot for dot, and a part of one where it belongs.
  const whole = (cv) => c.drawImage(cv, 0, 0, cv.width / dpr, cv.height / dpr);
  const copy = (cv, r, a) => {
    if (a <= 0.004) return;
    c.globalAlpha = Math.min(1, a);
    c.drawImage(cv, r.x * dpr, r.y * dpr, r.w * dpr, r.h * dpr, r.x, r.y, r.w, r.h);
    c.globalAlpha = 1;
  };
  // The roof, with a pole for every flag.
  function paintRoof(cx, day) {
    const { x, w, y, cell, roof, fh } = edge(), f = cx.createLinearGradient(0, y, 0, y + roof);
    for (const [t, col] of day ? [[0, '#fff4e6'], [0.2, '#f3d6bb'], [1, '#d2a88d']] : [[0, '#33727d'], [0.14, '#235a65'], [1, '#17424c']]) f.addColorStop(t, col);
    cx.fillStyle = f;
    cx.fillRect(x, y, w, roof);
    cx.fillStyle = day ? 'rgba(255,255,255,.9)' : 'rgba(190,235,230,.5)';
    cx.fillRect(x, y, w, g.hair);
    cx.fillStyle = day ? 'rgba(120,70,40,.35)' : 'rgba(2,12,16,.55)';
    cx.fillRect(x, y + roof - g.hair, w, g.hair);
    for (let i = 0; i < 5; i++) {
      const px = g.snap(x + cell * (i + 0.16)), top = y - fh - 18, p = cx.createLinearGradient(px - 1.5, 0, px + 1.5, 0);
      p.addColorStop(0, day ? '#fff' : '#9fc4c4'); p.addColorStop(1, day ? '#9a8d84' : '#3c6a72');
      cx.fillStyle = p;
      cx.fillRect(px - 1.4, top, 2.6, fh + 18);
      cx.beginPath(); cx.arc(px - 0.1, top - 1.5, 3, 0, TAU); cx.fill();
      cx.fillRect(px - 4, y - 3, 8, 3);
    }
  }

  /* ---------- light ---------- */

  const sprites = {};
  // A soft round light, painted once per color.
  function sprite(color) {
    if (sprites[color]) return sprites[color];
    const cv = document.createElement('canvas'), cx = cv.getContext('2d');
    cv.width = cv.height = 256;
    const f = cx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [t, a] of [[0, 1], [0.12, 0.62], [0.3, 0.26], [0.6, 0.065], [1, 0]]) f.addColorStop(t, `rgba(${color},${a})`);
    cx.fillStyle = f;
    cx.fillRect(0, 0, 256, 256);
    return (sprites[color] = cv);
  }
  const glow = (x, y, r, color, a) => { if (a <= 0.004) return; c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, a); c.drawImage(sprite(color), x - r, y - r, r * 2, r * 2); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; };
  // What a small light shows of a dark room: the lit picture, in a circle that fades.
  const scrap = document.createElement('canvas'), sx = scrap.getContext('2d');
  function reveal(cv, r, x, y, radius, a) {
    const x0 = Math.max(r.x, x - radius), y0 = Math.max(r.y, y - radius), x1 = Math.min(r.x + r.w, x + radius), y1 = Math.min(r.y + r.h, y + radius), w = x1 - x0, hgt = y1 - y0;
    if (w < 1 || hgt < 1 || a <= 0.004) return;
    const pw = Math.ceil(w * dpr), ph = Math.ceil(hgt * dpr);
    if (scrap.width < pw || scrap.height < ph) { scrap.width = Math.max(scrap.width, pw); scrap.height = Math.max(scrap.height, ph); }
    sx.setTransform(1, 0, 0, 1, 0, 0);
    sx.globalCompositeOperation = 'copy';
    sx.drawImage(cv, x0 * dpr, y0 * dpr, pw, ph, 0, 0, pw, ph);
    sx.globalCompositeOperation = 'destination-in';
    sx.drawImage(sprite(WARM), (x - radius - x0) * dpr, (y - radius - y0) * dpr, radius * 2 * dpr, radius * 2 * dpr);
    sx.globalCompositeOperation = 'source-over';
    c.globalAlpha = Math.min(1, a);
    // Twice, because one pass of a soft circle is hardly there at its edge.
    for (let i = 0; i < 2; i++) c.drawImage(scrap, 0, 0, pw, ph, x0, y0, w, hgt);
    c.globalAlpha = 1;
  }

  /* ---------- doors ---------- */

  // Dark glass in front of a room, with a door in it. It slides up into the ceiling when somebody may come in.
  function glass(id, room) {
    const r = g.rooms[id], shut = room.glass, { u } = g, day = s.day > 0.5;
    if (shut > 0.004) {
      const lift = (1 - shut) * r.h - Math.abs(Math.sin(room.flash * 22)) * room.flash * 2;
      c.save();
      c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip();
      c.translate(0, -lift);
      const f = c.createLinearGradient(r.x, r.y, r.x + r.w * 0.5, r.y + r.h);
      for (const [t, a] of [[0, 0.62], [0.5, 0.44], [1, 0.6]]) f.addColorStop(t, day ? `rgba(120,170,172,${a * 0.6})` : `rgba(4,22,28,${a})`);
      c.fillStyle = f; c.fillRect(r.x, r.y, r.w, r.h);
      c.fillStyle = day ? 'rgba(255,255,255,.16)' : 'rgba(166,227,222,.055)'; // what the glass throws back
      for (const [k, w] of [[0.16, 0.1], [0.29, 0.035], [0.72, 0.07]]) { const x = r.x + r.w * k, len = r.h * 0.55; c.beginPath(); c.moveTo(x + len, r.y); c.lineTo(x + len + r.h * w * 2.4, r.y); c.lineTo(x + r.h * w * 2.4, r.y + r.h); c.lineTo(x, r.y + r.h); c.fill(); }
      const n = Math.max(3, Math.round(r.w / (r.h * 0.5))), pane = r.w / n, at = ROOMS[id].side === 'left' ? n - 1 : ROOMS[id].side === 'all' ? Math.floor(n / 2) : 0;
      const { snap, hair } = g, bar = Math.max(hair, snap(u * 0.1)), frame = Math.max(hair, snap(u * 0.16)), beam = snap(r.y + r.h * 0.2);
      c.fillStyle = day ? 'rgba(60,100,104,.6)' : 'rgba(150,205,204,.34)';
      c.beginPath();
      for (let i = 1; i < n; i++) c.rect(snap(r.x + pane * i - bar / 2), r.y, bar, r.h);
      c.rect(r.x, beam, r.w, bar);
      c.fill();
      const dx = snap(r.x + pane * (at + 0.1)) + frame / 2, dw = snap(pane * 0.8) - frame, dy = r.y + r.h * 0.2, lid = beam + snap(u * 0.3) + frame / 2; // the door, and its handle
      c.strokeStyle = day ? 'rgba(40,80,84,.8)' : 'rgba(190,235,230,.5)'; c.lineWidth = frame; c.strokeRect(dx, lid, dw, r.y + r.h - lid);
      c.fillStyle = `rgba(${WARM},.85)`; c.fillRect(dx + dw * 0.8, dy + r.h * 0.38, Math.max(1.4, u * 0.2), u * 1.1);
      if (room.flash > 0.01) { c.strokeStyle = `rgba(${WRONG},${room.flash})`; c.lineWidth = Math.max(1.6, u * 0.3); c.strokeRect(dx, lid, dw, r.y + r.h - lid); }
      c.restore();
    }
    if (room.flash > 0.01) { // it stays shut, and says so once
      const a = room.flash;
      c.save();
      c.fillStyle = `rgba(${WRONG},${a * 0.13})`; c.fillRect(r.x, r.y, r.w, r.h);
      for (const [lw, k] of [[9, 0.12], [5, 0.24], [2.2, 1]]) { c.strokeStyle = `rgba(${WRONG},${a * k})`; c.lineWidth = lw; c.strokeRect(r.x, r.y, r.w, r.h); }
      c.restore();
    }
  }

  /* ---------- cloth ---------- */

  const patterns = {};
  function pattern(letter) {
    if (patterns[letter]) return patterns[letter];
    const cv = document.createElement('canvas'), k = 4, cx = cv.getContext('2d');
    cv.width = 60 * k;
    cv.height = 48 * k;
    cx.scale(k, k);
    for (const [, fill, d] of SHAPES[letter].matchAll(/fill="([^"]+)" d="([^"]+)"/g)) { cx.fillStyle = fill; cx.fill(new Path2D(d)); }
    return (patterns[letter] = cv);
  }
  const linen = document.createElement('canvas'), fx = linen.getContext('2d');
  function flag(f, { x, y, w, h: fh }, light) {
    if (f.open < 0.02) { // still rolled up and tied to its pole
      const rw = fh * 0.2, f1 = c.createLinearGradient(x, 0, x + rw, 0);
      f1.addColorStop(0, '#5f8d93'); f1.addColorStop(0.45, '#2b545c'); f1.addColorStop(1, '#15363e');
      c.fillStyle = f1;
      c.beginPath(); c.roundRect(x + 1.4, y, rw, fh, rw / 2); c.fill();
      c.strokeStyle = '#d8c39d'; c.lineWidth = 1.3; c.beginPath();
      for (const k of [0.24, 0.52, 0.8]) { c.moveTo(x - 1.5, y + fh * k); c.lineTo(x + rw + 1.8, y + fh * (k + 0.03)); }
      c.stroke();
      return;
    }
    const src = pattern(f.letter), pad = fh * 0.4, cw = Math.ceil((w * 1.15 + 4) * dpr), ch = Math.ceil((fh + pad * 2) * dpr), n = Math.round(w * Math.max(1, dpr * 0.75));
    if (linen.width < cw || linen.height < ch) { linen.width = cw; linen.height = ch; }
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, linen.width, linen.height);
    const gust = 0.72 + 0.28 * Math.sin(clock * 0.37 + f.phase) + f.pointed * 0.4, at = (u) => Math.sin(u * 5.4 - clock * 3.5 + f.phase) * u * fh * 0.105 * gust + u * u * fh * 0.07 * (1.3 - gust);
    let px = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n, slope = (at(u + 0.03) - at(u)) / (0.03 * w), step = (w / n) * f.open * (1 - Math.min(0.3, Math.abs(slope) * 0.34));
      fx.globalCompositeOperation = 'source-over';
      fx.drawImage(src, (i / n) * src.width, 0, src.width / n, src.height, px, pad + at(u), step + 0.7, fh);
      fx.globalCompositeOperation = 'source-atop';
      fx.fillStyle = slope > 0 ? `rgba(3,14,18,${Math.min(0.55, slope * 0.95)})` : `rgba(255,250,238,${Math.min(0.34, -slope * 0.62)})`;
      fx.fillRect(px, 0, step + 0.7, fh + pad * 2);
      px += step;
    }
    fx.globalCompositeOperation = 'source-atop';
    fx.fillStyle = `rgba(4,20,25,${clamp(0.3 - light * 0.3)})`; // night takes some of the color
    fx.fillRect(0, 0, w * 1.2, fh + pad * 2);
    fx.globalCompositeOperation = 'source-over';
    c.drawImage(linen, 0, 0, cw, ch, x + 1, y - pad, cw / dpr, ch / dpr);
  }

  /* ---------- one picture ---------- */

  const inside = (x, y) => Object.entries(g.rooms).find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) ?? [null, g.landings.find((l, i) => i && y >= l.y - g.slab && y <= l.y + l.h && x >= l.x - g.part && x <= l.x + l.w + g.part)];
  function draw() {
    if (!g) return;
    const { u } = g, day = smooth(s.day), night = 1 - day * 0.85;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!g.tall) c.translate(0, -s.cam);
    const seen = (r) => g.tall || (r.y < s.cam + H && r.y + r.h > s.cam);
    if (day < 1) whole(layer('moon'));
    if (day > 0) { c.globalAlpha = day; whole(layer('day')); c.globalAlpha = 1; }

    for (const [id, room] of Object.entries(rooms)) {
      const r = g.rooms[id];
      if (!seen(r)) continue;
      const level = room.light * night;
      if (id === 'root' && s.wrong > 0.01) { copy(layer('lamp', id), r, level * (1 - s.wrong)); copy(layer('wrong', id), r, level * s.wrong); } else if (level > 0.004) copy(layer('lamp', id), r, level);
      if (level > 0.3) glow(r.x + r.w / 2, r.y + r.h * 0.42, r.w * (id === 'root' ? 0.62 : 0.95), id === 'root' && s.wrong > 0.5 ? WRONG : WARM, (level - 0.3) * (id === 'root' ? 0.3 : 0.12));
    }

    for (const [i, l] of g.landings.entries()) if (i && steps[i].light > 0.01 && seen(l)) copy(layer('lamp', 'stairs'), l, steps[i].light * night);

    // The light that is you.
    const [name, where] = s.hidden ? [null, null] : inside(s.x, s.y), color = s.root ? WRONG : WARM, breath = still || !g.tall ? 1 : 0.94 + 0.06 * Math.sin(clock * 2.3) + 0.03 * Math.sin(clock * 7.1);
    if (where) reveal(layer('lamp', name ?? 'stairs'), where, s.x, s.y, u * (name ? 7.4 : 8.2), 0.92 * night * breath);

    // What is being read, and what was refused.
    for (const [key, t] of things) {
      const r = g.things.get(key);
      if (!r || !seen(g.rooms[t.room])) continue;
      const a = smooth(Math.min(t.left * 2.2, (t.full - t.left) * 9 + (still ? 1 : 0)));
      if (t.wrong) { c.strokeStyle = `rgba(${WRONG},${a})`; c.lineWidth = Math.max(1.6, u * 0.24); c.strokeRect(r.x - r.w / 2 - u * 0.25, r.y - r.h / 2 - u * 0.25, r.w + u * 0.5, r.h + u * 0.5); glow(r.x, r.y, Math.max(r.w, r.h) * 1.5 + u * 2, WRONG, a * 0.4); continue; }
      const big = Math.max(r.w, r.h);
      reveal(layer('lamp', t.room), g.rooms[t.room], r.x, r.y, big * 1.15 + u * 2.6, a);
      glow(r.x, r.y, big * 0.95 + u * 1.7, s.root ? WRONG : WARM, a * 0.42);
    }

    // The machine never sleeps.
    const rack = g.rooms.dev;
    if (seen(rack)) for (let i = 0; i < 12; i++) {
      const p = g.things.get('led:' + (i % 6)), on = Math.sin(clock * (1.3 + (i * 0.73) % 1.9) + i * 2.1) > (i % 3 ? -0.2 : 0.55);
      if (p && (on || still)) { c.fillStyle = `rgba(${i % 5 === 2 ? WARM : COOL},${0.9 * night})`; c.fillRect(p.x + (i > 5 ? u * 0.42 : 0), p.y, Math.max(1.2, u * 0.16), Math.max(1.2, u * 0.16)); }
    }

    // The lamp in the log room.
    const lamp = g.things.get('lamp'), log = g.rooms.log;
    if (lamp && seen(log)) {
      if (s.lamp > 0.01) { reveal(layer('lamp', 'log'), log, lamp.x, lamp.y, u * 15, s.lamp * 0.8 * night); glow(lamp.x, lamp.y, u * 10, WARM, s.lamp * 0.85); }
      const lw = lamp.w / 2, low = lamp.y + lamp.h / 2; // a dome of amber glass
      c.fillStyle = s.lamp > 0.06 ? `rgba(255,${Math.round(lerp(206, 246, s.lamp))},${Math.round(lerp(130, 226, s.lamp))},1)` : day > 0.5 || rooms.log.light > 0.5 ? '#d9a860' : '#a5803f';
      c.beginPath(); c.moveTo(lamp.x - lw, low); c.lineTo(lamp.x - lw, low - lamp.h * 0.42); c.arc(lamp.x, low - lamp.h * 0.42, lw, Math.PI, 0); c.lineTo(lamp.x + lw, low); c.fill();
      c.fillStyle = 'rgba(255,250,236,.5)'; c.fillRect(lamp.x - lw * 0.55, low - lamp.h * 0.8, Math.max(1, lw * 0.22), lamp.h * 0.5);
    }

    for (const [id, room] of Object.entries(rooms)) if ((room.glass > 0.004 || room.flash > 0.01) && seen(g.rooms[id])) glass(id, room);
    if (s.door > 0.01 && seen(g.landings[0])) {
      paintDoor(c, g, s.door, day > 0.5);
      const d = g.door;
      glow(d.x + d.w / 2, d.y + d.h * 0.5, d.w * 1.7, color, s.door * 0.5 * night);
    }
    if (g.tall) { const d = g.door; glow(d.x + d.w / 2, d.y - u * 0.9, u * 7, WARM, 0.34 * night); glow(d.x + d.w / 2, g.y + g.h + u * 1.2, u * 8, WARM, 0.16 * night); }

    if (!s.hidden) { // behind a floor it is out of sight for a moment
      const near = 0.72 + 0.28 * clamp(s.deep * 0.5 + 0.5), open = [where, s.place === 'stairs:0' || s.way.length ? { x: g.door.x - u * 9, y: g.door.y - u, w: g.door.w + u * 18, h: g.door.h + u * 4 } : null].filter(Boolean);
      c.save();
      c.beginPath();
      for (const r of open) c.rect(r.x - g.part, r.y, r.w + g.part * 2, r.h);
      c.clip();
      const lit = name ? rooms[name].light * night : 0;
      glow(s.x, s.y, u * 3.6 * near * breath, color, (0.95 - lit * 0.42) * near);
      c.fillStyle = `rgba(255,${s.root ? 226 : 250},${s.root ? 214 : 238},${near})`;
      c.beginPath(); c.arc(s.x, s.y, Math.max(1.8, u * 0.42 * near), 0, TAU); c.fill();
      c.restore();
      glow(s.x, s.y, u * 6.5 * breath, color, 0.16 * night);
    }

    if (g.tall) cloths.forEach((f, i) => flag(f, g.flags[i], 0.35 + day * 0.65 + f.pointed * 0.4 + s.wrong * 0.25));
    signs.style.transform = g.tall ? '' : `translateY(${-s.cam}px)`;
    names();
  }
  // The names of the floor and the room where the light is, or is going.
  function names() {
    const here = s.way.at(-1)?.place ?? s.place, floor = floorOf(here);
    for (const p of plates) {
      const on = !s.hidden && (p.id === here || p.id === 'stairs:' + floor), over = !!s.over && (p.id === s.over || (p.floor === floorOf(s.over) && !plates.some((q) => q.id === s.over)));
      if (p.on !== on) { p.on = on; p.el.classList.toggle('here', on); }
      if (p.over !== over) { p.over = over; p.el.classList.toggle('over', over); }
    }
  }
  const hit = (x, y) => {
    if (!g || !mode) return null;
    const at = g.tall ? y : y + s.cam, room = Object.entries(g.rooms).find(([, r]) => x >= r.x && x <= r.x + r.w && at >= r.y && at <= r.y + r.h + g.slab);
    if (room) return room[0];
    const i = g.landings.findIndex((l) => x > l.x - g.part && x < l.x + l.w + g.part && at >= l.y && at <= l.y + l.h + g.slab);
    return i < 0 ? null : `stairs:${i}`;
  };

  /* ---------- time ---------- */

  // How bright a room wants to be.
  function want(id, room) {
    if (s.root) return s.rise > ROOMS[id].floor ? 1 : room.light;
    if (id === 'root') return room.on > 0 ? 0.9 : 0;
    const mine = s.people.includes(id) ? 0.85 : 0; // guest and analyst: whoever is logged in has the lamp on
    return Math.max(mine, room.on > 0 || (room.seen && s.place === id && !s.way.length) ? 1 : room.seen ? 0.14 : 0);
  }
  const landing = (l, i) => +(s.root ? s.rise > i + 0.4 : l.on > 0 || (l.seen && s.place === `stairs:${i}` && !s.way.length));
  // One thing after another, so that a command that looks everywhere can be watched doing it.
  function next(dt) {
    wait -= dt;
    if (!queue.length || wait > 0) return;
    const goal = s.way.at(-1)?.place;
    if (!g?.tall && queue.length > 4) queue.sort((a, b) => floorOf(a.place) - floorOf(b.place)); // one tour, from the street up
    if (goal && queue[0].place === goal && queue[0].what !== 'log' && !still) return; // the lamp goes on when somebody has come in
    const e = queue.shift(), away = !g?.tall && queue.length && floorOf(queue[0].place) !== floorOf(e.place); // the slice has to go there first
    wait = away ? (queue.length > 4 ? 0.34 : 1) : queue.length > 3 ? 0.055 : 0.12;
    happen(e);
  }
  function happen({ what, place, path: at }) {
    const r = rooms[place], room = place;
    if (what !== 'log' || !s.way.length) { s.focus = floorOf(place); s.focusFor = 1.7; }
    if (what === 'log') { s.blink = Math.min(1.56, Math.max(0, s.blink) + 0.52); return; }
    if (!r) { if (what === 'list') Object.assign(steps[floorOf(place)], { on: 2.4, seen: true }); return; }
    if (what === 'list') { r.on = 2.4; r.seen = true; return; }
    const key = /^\/tmp\/./.test(at) ? 'box:tmp' : /\/home-[\d-]+\.tar/.test(at) ? 'tar:1' : at, known = g?.things.get(key) ? key : null;
    if (what === 'shut') { if (known && ROOMS[room].path !== at && !r.glass) things.set(known, { room, left: 1.1, full: 1.1, wrong: true }); else r.flash = 1; return; }
    if (!known) { r.on = Math.max(r.on, 1.4); return; }
    things.set(known, { room, left: 3, full: 3 });
    if (room === s.place && !s.way.length) s.lean = { key: known, left: 2.6 };
  }
  function step(dt) {
    if (!pace(dt)) return;
    lag += dt;
    if (lag < (busy() ? NAP : DOZE)) return;
    const d = Math.min(lag, 0.1);
    lag = 0;
    advance(d);
    draw();
    if (!g.tall && !busy()) rest(); // on a phone nothing runs until the next command
  }
  const busy = () => s.way.length || s.lean || queue.length || things.size || s.blink > 0 || s.lamp > 0.01 || s.focusFor > 0 || s.moving || s.day !== +s.isDay || (g.tall && cloths.some((f) => f.up || f.open > 0.01));
  function advance(d) {
    clock += d;
    next(d);
    let go2 = s.speed * d, moving = false;
    while (s.way.length && go2 > 0) {
      const p = s.way[0], far = Math.hypot(p.x - s.x, p.y - s.y);
      if (far > go2) { s.x += ((p.x - s.x) / far) * go2; s.y += ((p.y - s.y) / far) * go2; s.deep = damp(s.deep, p.deep, 20, d); break; }
      Object.assign(s, { x: p.x, y: p.y, deep: p.deep });
      if (p.place) s.place = p.place;
      go2 -= far;
      s.way.shift();
    }
    if (!s.way.length && g) { // at rest, or bent over something that is being read
      if (s.lean && (s.lean.left -= d) <= 0) s.lean = null;
      const goal = s.lean ? beside(s.lean.key, s.place) : spot(s.place);
      if (Math.hypot(goal.x - s.x, goal.y - s.y) > 0.4) { s.x = damp(s.x, goal.x, 7, d); s.y = damp(s.y, goal.y, 7, d); moving = true; }
    }
    const to = (from, goal, rate) => { const v = damp(from, goal, rate, d); if (Math.abs(v - goal) > 0.004) { moving = true; return v; } return goal; };
    if (s.root) s.rise = Math.min(9, s.rise + d * (s.rise < 5 ? 6.2 : 2.4)); else s.rise = 0;
    s.wrong = to(s.wrong, s.root ? 1 : 0, 9);
    for (const [id, room] of Object.entries(rooms)) {
      room.on = Math.max(0, room.on - d);
      room.light = to(room.light, want(id, room), want(id, room) > room.light ? 9 : 3);
      room.glass = to(room.glass, room.open || (s.root && s.rise <= ROOMS[id].floor && !room.glass) ? 0 : 1, 6);
      room.flash = Math.max(0, room.flash - d * 1.05);
      if (room.on > 0 || room.flash > 0) moving = true;
    }
    steps.forEach((l, i) => { l.on = Math.max(0, l.on - d); l.light = to(l.light, landing(l, i), landing(l, i) > l.light ? 9 : 3); if (l.on > 0) moving = true; });
    for (const [key, t] of things) { t.left -= d; if (t.left <= 0) things.delete(key); }
    s.blink = Math.max(0, s.blink - d);
    s.lamp = to(s.lamp, s.blink > 0 && (s.blink / 0.26) % 1 > 0.42 ? 1 : 0, s.blink > 0 ? 40 : 5);
    s.door = to(s.door, s.place === 'stairs:0' || steps[0].on > 0 || (s.way.length && s.way.some((p) => p.place === 'stairs:0')) ? 1 : 0, 10);
    if (s.day !== +s.isDay) s.day = clamp(s.day + (s.isDay ? d / 7 : -d / 2));
    if (s.root && s.rise < 9) moving = true;
    s.focusFor = Math.max(0, s.focusFor - d);
    if (g && !g.tall) {
      const floor = s.root && s.rise < 9 ? Math.min(5, Math.floor(s.rise)) : s.focusFor > 0 && !s.way.length ? s.focus : clamp(Math.floor((g.y + g.h - s.y) / g.step), 0, FLOORS.length - 1), goal = g.y + g.h - (floor + 1) * g.step;
      s.cam = Math.abs(s.cam - goal) < 0.3 ? goal : damp(s.cam, goal, s.root && s.rise < 9 ? 14 : 8, d);
      if (s.cam !== goal) moving = true;
    }
    for (const f of cloths) {
      // Breaking out: a spring that overshoots once.
      f.speed += ((+f.up - f.open) * 70 - f.speed * 9) * d;
      f.open = clamp(f.open + f.speed * d, 0, 1.12);
      f.pointed = damp(f.pointed, s.pointed === f.id ? 1 : 0, 6, d);
    }
    s.moving = moving;
  }
  // Everything where it is going to be, without the way there.
  function settle() {
    if (s.way.length) put(s.way.at(-1).place);
    while (queue.length) happen(queue.shift());
    s.rise = s.root ? 9 : 0;
    s.wrong = +s.root;
    s.day = +s.isDay;
    s.door = +(s.place === 'stairs:0');
    s.lamp = s.blink > 0 ? 1 : 0;
    for (const [id, room] of Object.entries(rooms)) { room.light = want(id, room); room.glass = +!room.open; }
    steps.forEach((l, i) => { l.light = landing(l, i); });
    for (const f of cloths) { f.open = +f.up; f.speed = 0; }
    if (g && !g.tall) s.cam = g.y + g.h - ((s.focusFor > 0 ? s.focus : floorOf(s.place)) + 1) * g.step;
  }
  // Something has happened.
  function poke() {
    if (tick || !g) return;
    if (!still) { wake(); return; }
    settle();
    draw();
    clearTimeout(later); // what only shows for a moment goes again, without moving
    later = setTimeout(() => { things.clear(); s.blink = s.focusFor = 0; for (const l of [...Object.values(rooms), ...steps]) l.on = l.flash = 0; settle(); draw(); }, 1600);
  }

  // Typing comes first. A machine that cannot keep up gets a coarser picture, and if that does not help
  // either, a sharp one that stands still. Thirty a second is fine: phones that save power do that.
  function pace(dt) {
    if (++frames < 60) return true; // the page is still settling down
    slow = damp(slow, dt > 0.045 ? 1 : 0, 0.8, dt);
    if (slow < 0.8) return true;
    frames = slow = 0;
    const coarser = best > 1, { view } = g;
    best = coarser ? 1 : 2;
    if (!coarser) { still = true; rest(); }
    fit(view);
    return coarser;
  }
  const wake = () => { if (!still && !tick && g && mode) tick = ticker(canvas, step); };
  const rest = () => { tick?.stop(); tick = null; };

  return {
    el, skies, fit,
    // Who is logged in, which rooms are open to them, and which flags are up.
    set({ found, people, root, open, all }) {
      const first = !s.known;
      for (const f of cloths) f.up = found.includes(f.id);
      s.people = people;
      s.root = root;
      s.hidden = !people.length; // during a reboot nobody is home
      for (const [id, room] of Object.entries(rooms)) room.open = open(ROOMS[id].path);
      if (!all) s.isDay = false; else if (first) { s.isDay = true; s.day = 1; if (g?.tall) paintInto(skies[1], g.view, true); }
      s.known = true;
      if (first) { settle(); if (g) draw(); }
      poke();
    },
    // Somebody logs in: from the street, through the front door.
    enter(place, fromOutside = false) {
      if (!g) { s.place = place; return; }
      put(place);
      if (fromOutside && !still) { put('stairs:0'); s.x = g.door.x - g.u * 5; s.y = g.y + g.h - g.u * 0.6; s.place = 'stairs:0'; s.way = [{ x: g.door.x + g.door.w / 2, y: g.y + g.h - g.u * 0.9, deep: 1 }, { ...spot('stairs:0'), place: 'stairs:0' }, ...path('stairs:0', place)]; s.speed = g.step * 2.3; }
      poke();
    },
    show(what, detail) {
      if (!mode) { // out of sight, as on a phone with its keyboard open: only where it ends counts
        if (what === 'go' && g) put(placeOf(detail)); else if (what === 'go') s.place = placeOf(detail);
        else if (what === 'list' && ROOMS[placeOf(detail)]) rooms[placeOf(detail)].seen = true;
        else if (what === 'clear') s.isDay = true;
        return;
      }
      if (what === 'go') go(placeOf(detail));
      else if (what === 'clear') { s.isDay = true; if (g?.tall) paintInto(skies[1], g.view, true); }
      else if (/^(list|read|write|shut|log)$/.test(what)) {
        const place = what === 'log' ? 'log' : placeOf(detail), last = queue.at(-1), same = last?.what === what && last.place === place && (what === 'list' || (what !== 'log' && last.path === detail));
        // First the door, then the line in the log about it.
        if (queue.length < 60 && !same) queue.splice(what === 'shut' && last?.what === 'log' ? -1 : queue.length, 0, { what: what === 'write' ? 'read' : what, place, path: detail });
      }
      poke();
    },
    point(id) { s.pointed = id; },
    // Which folder is under the pointer, in the measures of the canvas.
    at(x, y) { const id = hit(x, y); return id && (ROOMS[id]?.path ?? FLOORS[floorOf(id)].sign); },
    over(x, y) {
      const id = hit(x, y);
      if (id === s.over) return;
      s.over = id;
      canvas.style.cursor = id ? 'pointer' : '';
      names();
    },
    destroy() { rest(); clearTimeout(later); clearTimeout(chore); layers = {}; mode = null; },
  };
}
