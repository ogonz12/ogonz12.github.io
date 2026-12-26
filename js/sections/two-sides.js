// Two sides: one intrusion in five moves, as the defender sees it and, through the lens, as the attacker does.
//
// The words are real HTML (in index.html). Both sides share one box, so a growing circular
// clip-path can open one over the other. The lens is a small canvas that travels over the stage: every
// frame it is given a picture of the far side around its centre and bends it like a thick piece of glass.
//
// "View" is the visible stage, "world" is the whole strip of five moves. On a wide screen they are the same;
// on a narrow one a camera pans across the world. On a phone one move fills the screen: the lens stays on top and
// shows the other side of the words below it. u is the lens radius / 176 and scales every drawing.
//
// While the lens is under way every frame is drawn, while it rests every second one, and with reduced motion or without a
// graphics chip (see pace.js) only what has changed. Far from the screen the section gives its memory back.

import { reduced, clamp, lerp, smooth, rng, ticker, onSize, h } from '../core.js';
import { breathe, cost, HALF, linked, makePace, makePurse } from '../city/pace.js';

const PETROL = '#05171c', DEEP = '#0a2830', SIGNAL = '#ff4b2e', CALM = '#8fdcd6';
const SIDES = ['def', 'att'];
const LEAK = { att: [1, 0.29, 0.16], def: [0.2, 0.52, 0.42] }; // the light that comes out of the lens when it shows that side
const other = (side) => (side === 'def' ? 'att' : 'def');
const inOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (2 - 2 * k) ** 3 / 2);

export default async function mount(section) {
  const board = section.querySelector('.board');
  const moves = [...section.querySelectorAll('.move')];
  const flip = section.querySelector('.flip');
  const cols = { def: [...section.querySelectorAll('.def .col')], att: [...section.querySelectorAll('.att .col')] };
  const fixes = moves.map((m) => m.querySelector('.fix'));

  const pace = makePace(11); // milliseconds. A lens that takes longer would keep the machine busy for more than a third of the time
  let purse = makePurse(null), tested = false, testing = false;
  let every = 0; // milliseconds between two pictures at least, for a machine that is just quick enough
  const still = () => reduced() || pace.slow; // then nothing moves by itself

  /* ---------- the stage, built around the words ---------- */

  const fields = {}, sheets = {}; // the ground of each side, and the canvas on it for everything that moves
  for (const side of SIDES) {
    sheets[side] = h('canvas', { 'aria-hidden': 'true' });
    fields[side] = h('div', { class: `side field ${side}` }, sheets[side]);
  }
  const grip = h('div', { class: 'grip' });
  const surface = h('div', { class: 'surface' }, grip);
  let pane = h('canvas', { class: 'glass', 'aria-hidden': 'true' });

  const mark = h('span', { class: 'mark', 'aria-hidden': 'true' });
  const steps = moves.map((m, i) => {
    fixes[i].id = `two-sides-fix-${i + 1}`;
    fixes[i].setAttribute('role', 'tabpanel');
    fixes[i].setAttribute('aria-labelledby', `two-sides-step-${i + 1}`);
    m.style.setProperty('--i', i);
    return h('button', { type: 'button', role: 'tab', id: `two-sides-step-${i + 1}`, 'aria-controls': fixes[i].id, onclick: () => visit(i) }, m.querySelector('.name').textContent);
  });
  const rail = h('div', { class: 'steps', role: 'tablist', 'aria-label': 'The five moves' }, mark, steps);

  board.prepend(fields.def, fields.att);
  board.append(surface, pane, rail);
  flip.hidden = false;

  /* ---------- geometry ---------- */

  // Per move: its middle (at), where the camera stands (pan), the lens's two resting places in the world (top: over the
  // trace, low: over the words the tools recorded), and its stretch of the rail.
  const g = { at: [], pan: [], top: [], low: [], rail: [] };

  function measure() {
    const S = board.clientWidth, phone = S < 620;
    const head = getComputedStyle(section.querySelector('.head'));
    const edge = parseFloat(head.paddingLeft), gap = phone ? 22 : 30;
    const room = Math.min(S, parseFloat(head.maxWidth) || S) - 2 * edge; // the page's own column
    // Five columns if they fit at a readable width. If not, wider ones, and the camera pans. On a phone, one at a time.
    const five = (room - 4 * gap) / 5, fit = !phone && five >= 206;
    g.w = phone ? room - 24 : fit ? five : 272;
    g.pitch = g.w + gap;
    const x0 = fit ? (S - room) / 2 : edge, first = phone ? S / 2 : x0 + g.w / 2;
    g.r = Math.round(phone ? clamp(0.345 * S, 112, 160) : clamp(Math.min(0.7 * g.pitch, 0.32 * S, first - 6), 112, 180));
    g.u = g.r / 176;
    const top = (phone ? 10 : 16) + g.r, big = Math.min(g.w / 6.45, 56);
    g.trace = Math.round(top - 55 * g.u);
    g.text = Math.round(top + g.r + 18);

    board.classList.toggle('phone', phone);
    const set = (k, v) => board.style.setProperty(k, v + 'px');
    set('--w', g.w); set('--room', room); set('--pitch', g.pitch); set('--x0', x0);
    set('--trace', g.trace); set('--text', g.text); set('--big', big);
    board.style.setProperty('--u', g.u);
    section.classList.add('live'); // not before: without its measures the page below would jump for a moment
    const tall = cols.def.map((c) => c.offsetHeight);
    g.H = Math.ceil(g.text + Math.max(...tall, phone ? 2.85 * big + 96 : 0) + (phone ? 24 : 40));
    const low = Math.round(phone ? g.H - g.r - 8 : g.text + 0.6 * g.r);
    set('--h', g.H); set('--low', low);

    g.S = S;
    g.W = phone ? 4 * g.pitch + S : Math.max(S, 2 * x0 + 4 * g.pitch + g.w);
    g.panMax = g.W - S;
    for (let i = 0; i < 5; i++) {
      g.at[i] = first + i * g.pitch;
      g.pan[i] = phone ? i * g.pitch : clamp(g.at[i] - S / 2, 0, g.panMax);
      g.top[i] = { x: g.at[i], y: top };
      g.low[i] = { x: g.at[i], y: low };
    }
    g.phone = phone;
    g.dpr = Math.min(devicePixelRatio || 1, 2);
    g.left = first - g.pitch / 2; // the prints only cover the columns: five slices, one pitch wide
    g.wide = 5 * g.pitch;
    g.k = Math.min(Math.max(1.7, g.dpr * 1.2), 4096 / g.wide); // texels per px: enough for the lens to enlarge

    grip.style.width = grip.style.height = 2 * g.r + 'px';
    ink = null;
  }
  function sizeUp() {
    const strip = g.text - 6;
    for (const side of SIDES) {
      const c = sheets[side];
      c.width = Math.round(g.S * g.dpr); c.height = Math.round(strip * g.dpr);
      c.style.width = g.S + 'px'; c.style.height = strip + 'px';
    }
    soft.width = Math.ceil((g.S + 40) / 3) + 3; soft.height = Math.ceil(strip / 3) + 1;
    // What the glass is given: a little more than it shows at its largest.
    for (const [part, reach, k] of [[view.far, 1.04, g.k], [view.near, 1.34, 1]]) {
      part.half = reach * 1.035 * g.r; part.k = k;
      part.pic.width = part.pic.height = part.n = Math.round(2 * part.half * k);
    }
    const pad = parseFloat(getComputedStyle(steps[0]).paddingLeft);
    steps.forEach((s, i) => { g.rail[i] = [s.offsetLeft + pad, s.offsetWidth - 2 * pad]; });
    paintRail();
    stale = true;
  }

  /* ---------- printing the words, so the lens can bend them ---------- */

  const prints = { def: null, att: null }; // per side { pic, k }: all five columns, at k texels per px
  const orders = { def: 0, att: 0 }, ready = { def: false, att: false };
  const drop = (canvas) => { if (canvas) canvas.width = canvas.height = 0; }; // gives its memory back at once

  // The words have a second layout that suits a round window. data-print switches it on for the moment in which they are
  // read. Painting them can take its time after that: the old picture stays until the new one is finished.
  async function print(side, forLens) {
    const order = ++orders[side], k = g.k;
    ready[side] = false;
    if (forLens) board.dataset.print = side;
    board.style.setProperty('--pan', '0px');
    const box = board.getBoundingClientRect(), text = cols[side].flatMap((col, i) => readText(col, box.left + g.left, box.top, forLens && (i + 0.5) * g.pitch));
    delete board.dataset.print;
    shown = -1;
    await breathe();
    if (order !== orders[side]) return;
    const pic = h('canvas'), ctx = pic.getContext('2d');
    pic.width = 5 * Math.round(g.pitch * k); pic.height = Math.round(g.H * k);
    ctx.scale(pic.width / g.wide, k);
    for (const words of text) {
      paintText(ctx, words, forLens && side === 'def' && DEEP);
      await breathe();
      if (order !== orders[side]) return drop(pic); // a newer one is on its way
    }
    drop(prints[side]?.pic);
    prints[side] = { pic, k };
    ready[side] = stale = true;
  }

  /* ---------- what moves on each side ---------- */

  let ink = null; // gradients in world coordinates, rebuilt after every resize
  let pen = reduced() ? 1 : 0; // how much of the trace has been drawn

  function makeInk() {
    const ctx = sheets.def.getContext('2d');
    const line = ctx.createLinearGradient(0, 0, g.W, 0), next = ctx.createLinearGradient(g.at[4] - 30 * g.u, 0, g.at[4] + 110 * g.u, 0);
    const reach = [[-58, 62], [-66, 66], [-68, 66], [-54, 50], [-66, 22]]; // where each disturbance starts and ends
    const stop = (x, c) => line.addColorStop(clamp(x / g.W), c);
    reach.forEach(([a, b], i) => {
      stop(g.at[i] + (a - 16) * g.u, CALM); stop(g.at[i] + a * g.u, SIGNAL);
      stop(g.at[i] + b * g.u, SIGNAL); stop(g.at[i] + (b + 16) * g.u, CALM);
    });
    next.addColorStop(0, 'rgba(143, 220, 214, 0.26)'); next.addColorStop(0.24, SIGNAL);
    next.addColorStop(0.72, SIGNAL); next.addColorStop(1, 'rgba(143, 220, 214, 0.6)');
    const ground = ctx.createLinearGradient(0, 0, 0, g.H); // the same as .field.def in the CSS
    for (const [at, c] of [[0, PETROL], [0.3, DEEP], [0.52, DEEP], [1, PETROL]]) ground.addColorStop(at, c);
    ink = { line, next, ground };
  }

  // One quiet row of telemetry, k rows below the line.
  function quietRow(ctx, k, from, to, time) {
    ctx.beginPath();
    for (let x = Math.floor(from / 6) * 6; x < to + 6; x += 6) ctx.lineTo(x, g.trace + 48 * g.u * k + quiet(x + k * 311, time * 0.6, g.u));
    ctx.stroke();
  }

  // The defender's side: a quiet row for every other machine, and one line that is not quiet.
  let heights = new Float32Array(4096); // of the points of that line
  const soft = h('canvas'); // the same line at a third of its size. Enlarged again it is the glow around it
  function drawTrace(ctx, from, to, time, glow = true) {
    const { u, trace, at } = g, end = Math.min(to, lerp(-20, g.W + 20, pen));
    if (end <= from) return;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 1;
    for (const { k, tint, speed } of ROWS) {
      ctx.strokeStyle = tint;
      quietRow(ctx, k, from, end, time);
      // Something small and ordinary goes by.
      const x = ((time * speed + k * 397 + 2000) % (g.W + 500)) - 250;
      ctx.strokeStyle = 'rgba(166, 227, 222, 0.4)';
      if (x < end && x + 44 > from) quietRow(ctx, k, Math.max(x, from), Math.min(x + 44, end), time);
    }
    // The next machine along: quiet until the fifth move reaches it.
    ctx.strokeStyle = ink.next; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = Math.floor(from / 2) * 2; x < end + 2; x += 2) {
      const d = (x - at[4]) / u;
      ctx.lineTo(x, trace - 48 * u + quiet(x - 311, time * 0.6, u) - (d > 0 ? u * burst(d - 42, time + 9, 23, 42) : 0));
    }
    ctx.stroke();
    // The line itself, on top of its glow.
    const first = 2 * Math.floor(from / 3), last = Math.ceil(end / 1.5) + 1;
    if (heights.length < last - first) heights = new Float32Array(last - first + 500);
    for (let i = first; i < last; i++) heights[i - first] = trace - level(i * 1.5, time, g);
    const line = (into) => { into.beginPath(); for (let i = first; i < last; i++) into.lineTo(i * 1.5, heights[i - first]); into.stroke(); };
    if (glow) {
      const pen = soft.getContext('2d'), w = Math.min(soft.width, Math.ceil((last - first) / 2) + 3), tall = soft.height;
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, w, tall);
      pen.setTransform(1 / 3, 0, 0, 1 / 3, -first / 2, 0);
      pen.lineJoin = pen.lineCap = 'round'; pen.lineWidth = 4.2; pen.strokeStyle = ink.line;
      line(pen);
      ctx.globalAlpha = 0.25;
      ctx.drawImage(soft, 0, 0, w, tall, first * 1.5, 0, 3 * w, 3 * tall);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = ink.line; ctx.lineWidth = 1.9;
    line(ctx);
    if (pen < 1 && end < to) {
      ctx.fillStyle = '#effaf8';
      ctx.beginPath(); ctx.arc(end, trace - level(end, time, g), 4, 0, 7); ctx.fill();
    }
  }

  // The attacker's side: the same line, but now it is the path they take.
  function drawPath(ctx, from, to, time) {
    const { u, trace, at } = g, up = trace - 48 * u;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = PETROL;
    ctx.lineWidth = 9 * u;
    ctx.beginPath();
    ctx.moveTo(at[0] + 34 * u, trace); ctx.lineTo(at[1] - 73 * u, trace);
    ctx.moveTo(at[1] + 73 * u, trace); ctx.lineTo(at[3] - 77 * u, trace);
    ctx.moveTo(at[3] + 77 * u, trace); ctx.lineTo(at[4] - 46 * u, trace);
    ctx.moveTo(at[4] + 42 * u, up); ctx.lineTo(g.W + 60, up);
    ctx.stroke();
    const word = 'Install';
    for (let i = 0; i < 5; i++) {
      if (at[i] + 110 * u < from || at[i] - 110 * u > to) continue;
      ctx.save();
      ctx.translate(at[i], trace); ctx.scale(u, u);
      ctx.fillStyle = PETROL;
      GESTURES[i](ctx, still() ? 0.64 : (time * 0.34 + i * 0.21) % 1, word);
      ctx.restore();
    }
  }

  const draw = { def: drawTrace, att: drawPath };

  function paintSheet(side, time) {
    const c = sheets[side], ctx = c.getContext('2d');
    if (!ink) makeInk();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(g.dpr, 0, 0, g.dpr, -cam.p * g.dpr, 0);
    draw[side](ctx, cam.p - 8, cam.p + g.S + 8, time);
  }

  // Paints one side of the world around (x, y) into a picture for the lens, at k texels per px.
  function paintAround(into, side, x, y, time) {
    const { half, k } = into, ctx = into.pic.getContext('2d', { alpha: false });
    if (!ink) makeInk();
    const ox = Math.round((x - half) * k), oy = Math.round((y - half) * k); // whole texels, so the print stays sharp
    ctx.setTransform(k, 0, 0, k, -ox, -oy);
    ctx.fillStyle = side === 'def' ? ink.ground : SIGNAL;
    ctx.fillRect(x - half - 1, y - half - 1, 2 * half + 2, 2 * half + 2);
    draw[side](ctx, x - half - 4, x + half + 4, time, into === view.far); // the rim squeezes the near side: no glow there
    const { pic, k: fine } = prints[side], slice = pic.width / 5, small = k / fine;
    ctx.setTransform(1, 0, 0, 1, -ox, -oy);
    for (let i = 0; i < 5; i++) {
      const away = Math.abs(x - g.at[i]) / g.pitch;
      if (away > 1.4) continue;
      ctx.globalAlpha = side === base ? 1 : smooth(away, 0.86, 0.46); // the far side is only in focus right under the lens
      // From whole texels to whole texels: where the print is as fine as this picture nothing is resampled.
      ctx.drawImage(pic, i * slice, 0, slice, pic.height, Math.round((g.left + i * g.pitch) * k), 0, slice * small, pic.height * small);
    }
    ctx.globalAlpha = 1;
    into.x = x * k - ox; into.y = y * k - oy; // where the lens centre falls, in texels
  }

  /* ---------- the lens ---------- */

  const lens = { x: axis(), y: axis(), lift: axis(1), iris: 0, seen: 0 };
  const cam = axis();
  let shown = -1; // the camera position the words were last moved to
  let stale = true; // something changed that lens and camera know nothing about
  let glass = null; // draws the lens. There is none before its shader is ready
  // Everything the glass needs to draw itself, reused every frame.
  const view = { r: 0, dpr: 1, size: 0, cx: 0, cy: 0, iris: 0, lift: 0, lean: [0, 0], key: [0, -0.72], leak: LEAK.att, far: { pic: h('canvas') }, near: { pic: h('canvas') } };

  function paintLens(time) {
    const r = g.r * (1 + 0.035 * lens.lift.p), dpr = rough ? 1 : g.dpr;
    const size = Math.round(2.9 * g.r * dpr) / dpr;
    // Keep the canvas on whole device pixels and let the glass sit between them.
    const left = Math.round((lens.x.p - size / 2) * dpr) / dpr, top = Math.round((lens.y.p - size / 2) * dpr) / dpr;
    if (pane.width !== Math.round(size * dpr)) {
      pane.width = pane.height = Math.round(size * dpr);
      pane.style.width = pane.style.height = size + 'px';
    }
    pane.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    pane.style.opacity = lens.seen;
    const x = lens.x.p + cam.p, y = lens.y.p;
    paintAround(view.far, other(base), x, y, time);
    paintAround(view.near, base, x, y, time);
    view.r = r; view.dpr = dpr; view.size = size;
    view.cx = lens.x.p - left; view.cy = lens.y.p - top;
    view.iris = smooth(lens.iris); view.lift = lens.lift.p;
    view.lean[0] = clamp(lens.x.v / 2400, -0.5, 0.5); view.lean[1] = clamp(lens.y.v / 2400, -0.5, 0.5);
    view.key[0] = lerp(-0.5, -0.92, clamp(lens.x.p / g.S)); // the lamp hangs over the upper left of the stage
    view.leak = LEAK[other(base)];
    glass.draw(view);
  }

  // The real glass needs WebGL. A flat one stands in for it where there is none, and while the browser has taken it away.
  async function newGlass() {
    const curved = pane, flat = h('canvas', { class: 'glass', 'aria-hidden': 'true' });
    const use = (canvas, made) => {
      if (canvas !== pane) pane.replaceWith(canvas);
      pane = canvas;
      glass = made;
      purse = makePurse(made.gl);
      stale = true;
      tested = false;
    };
    curved.addEventListener('webglcontextlost', (e) => { e.preventDefault(); use(flat, glassFlat(flat)); });
    curved.addEventListener('webglcontextrestored', async () => { const made = await glassGL(curved); if (made) use(curved, made); });
    const made = await glassGL(curved);
    made ? use(curved, made) : use(flat, glassFlat(flat));
  }

  /* ---------- where it goes ---------- */

  let base = 'def'; // the side the stage shows; the lens shows the other one
  let mode = reduced() ? 'rest' : 'tour'; // tour, hover (mouse), held (finger on the lens), swipe (finger on the stage), rest
  let spot = 'top'; // which of a move's two resting places
  let active = -1, dest = 0, turning = null; // the move nearest the lens; the one it is travelling to; a turn in progress
  let begun = reduced(); // nothing moves until a good part of the stage is in view
  let paused = false; // the tour goes on when the machine is quick enough again, or when the mouse has left the stage
  let reading = false; // a mouse rests on the names of the moves, or on the words under them
  // The words under the stage set the pace: 0.26 seconds a word, and one to find them. They change when the lens is halfway
  // between two moves, so half of the way there and half of the way on count as well.
  const way = [2, 2, 2, 2, 3.2], half = (i) => way[(i + 4) % 5] / 2; // seconds from each move to the next; half of the way that leads to one
  const stay = fixes.map((f, i) => Math.max(1, 1 + 0.26 * f.querySelector('ul').textContent.trim().split(/\s+/).length - half(i) - way[i] / 2));
  const tour = { i: 0, time: -half(0) };
  const mouse = { x: 0, y: 0 };
  const goal = { x: 0, y: 0, pan: 0 };

  const nearest = (world) => clamp(Math.round((world - g.at[0]) / g.pitch), 0, 4);
  const home = () => (base === 'def' || g.phone ? 'top' : 'low');

  function aimAt(i) {
    goal.pan = g.pan[i];
    goal.x = g[spot][i].x - g.pan[i];
    goal.y = g[spot][i].y;
  }

  function visit(i, where = home()) {
    mode = 'rest';
    paused = false;
    spot = where;
    dest = i;
    setActive(i);
    aimAt(i);
  }

  function setActive(i) {
    if (i === active) return;
    const dir = i > active ? 1 : -1;
    active = i;
    moves.forEach((m, j) => {
      m.classList.toggle('now', j === i);
      fixes[j].style.setProperty('--from', j === i ? dir : -dir);
      steps[j].setAttribute('aria-selected', j === i);
      steps[j].tabIndex = j === i ? 0 : -1;
    });
  }

  function turn(side) {
    if (side === base) return;
    base = side;
    paused = false;
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'sides.turn', side } }));
    spot = home();
    board.dataset.base = flip.dataset.on = side;
    for (const b of flip.children) b.setAttribute('aria-pressed', b.dataset.side === side);
    if (mode === 'tour') visit(active);
    print(other(side), true);
    if (still()) { lens.seen = 0; return turned(); }
    lens.iris = 0; // and it stays closed until the other side is printed
    board.classList.add('turning');
    turning = { k: 0, x: lens.x.p, y: lens.y.p };
  }
  function turned() {
    turning = null;
    board.classList.remove('turning');
    print(base, false);
  }

  // Mouse: the lens slows down and settles a little where the words read best.
  function follow() {
    const box = board.getBoundingClientRect(), slope = g.panMax / (0.76 * g.S);
    const pan = (v) => clamp((v - 0.12 * g.S) * slope, 0, g.panMax);
    let x = clamp(mouse.x - box.left, 0, g.S), y = clamp(mouse.y - box.top, 0.6 * g.r, g.H - 0.6 * g.r);
    const world = x + pan(x), rest = g[home()][nearest(world)], dx = world - rest.x, dy = y - rest.y;
    const near = Math.hypot(dx, dy) / (0.6 * g.r);
    if (near < 1) {
      const give = lerp(0.62, 0, smooth(near));
      x -= (dx * give) / (world > x && pan(x) < g.panMax ? 1 + slope : 1);
      y -= dy * give;
    }
    goal.x = x; goal.y = y; goal.pan = pan(x);
  }

  // Before anyone touches it: from move to move along the trace. While somebody is reading it waits. If it has just left it
  // comes back for that, and if the words have changed already it goes on and waits at the next move.
  function wander(dt) {
    const { i } = tour, next = (i + 1) % 5, gone = (tour.time - stay[i]) / way[i], k = inOut(clamp(gone));
    goal.pan = lerp(g.pan[i], g.pan[next], k);
    goal.x = lerp(g.at[i], g.at[next], k) - goal.pan;
    goal.y = lerp(g.top[0].y, g.trace, Math.sin(Math.PI * k));
    if (gone >= 1) { tour.i = next; tour.time = 0; } else tour.time += !reading || gone > 0.5 ? dt : gone > 0 ? -dt : 0;
  }

  // Holding the lens near an edge of a narrow stage walks the camera that way.
  function walk(dt) {
    const m = 0.8 * g.r, over = goal.x < m ? goal.x - m : goal.x > g.S - m ? goal.x - (g.S - m) : 0;
    goal.pan = clamp(goal.pan + over * 5 * dt, 0, g.panMax);
  }

  const STIFF = { tour: 80, hover: 230, held: 480, swipe: 200, rest: 78 };

  function move(dt) {
    if (!begun) return;
    if (mode === 'tour' && still()) { visit(active); paused = true; }
    else if (paused && mode === 'rest' && !still()) { mode = 'tour'; tour.i = active; tour.time = -half(active); }
    if (mode === 'tour') wander(dt);
    else if (mode === 'hover') follow();
    else if (mode === 'held') walk(dt);
    else if (mode === 'rest' && !(turning && turning.k < 0.42)) aimAt(dest);

    const k = STIFF[mode], c = (reduced() ? 2 : 1.52) * Math.sqrt(k);
    // Few pictures: then each of them shows the lens where it is going, not on the way.
    if (pace.slow) { lens.x.p = goal.x; lens.y.p = goal.y; cam.p = goal.pan; lens.x.v = lens.y.v = cam.v = lens.lift.v = 0; lens.lift.p = mode === 'held' ? 1 : 0; }
    else for (let n = 0; n < 3; n++) {
      const s = dt / 3;
      pull(lens.x, goal.x, k, c, s);
      pull(lens.y, goal.y, k, c, s);
      if (mode === 'swipe') { cam.p = goal.pan; cam.v = 0; } else pull(cam, goal.pan, 0.8 * k, 1.8 * Math.sqrt(0.8 * k), s);
      const going = Math.hypot(lens.x.v, lens.y.v) / 620;
      pull(lens.lift, clamp(mode === 'held' ? 1 : going), 130, 19, s);
    }
    const world = lens.x.p + cam.p, i = nearest(world);
    // On the tour the words are those of the nearer end of the way. So on the long way back they change once and not four times.
    if (mode === 'tour') { const next = (tour.i + 1) % 5; setActive(Math.abs(world - g.at[next]) < Math.abs(world - g.at[tour.i]) ? next : tour.i); }
    else if (mode !== 'rest' && Math.abs(world - g.at[i]) < 0.44 * g.pitch) setActive(i);

    pen = pace.slow ? 1 : Math.min(1, pen + dt / 1.7);
    if (glass && ready[other(base)] && prints[base]) {
      lens.seen = pace.slow ? 1 : Math.min(1, lens.seen + dt / 0.35);
      lens.iris = still() ? 1 : Math.min(1, lens.iris + dt / 0.75);
    }
    if (turning && (still() || (turning.k += dt / 1.05) >= 1)) turned();
  }

  // The bright part of the rail leans towards the next move, then steps over to it.
  function paintRail() {
    const f = clamp((lens.x.p + cam.p - g.at[0]) / g.pitch, 0, 4), part = 2 * (f - Math.round(f));
    const at = Math.round(f) + (Math.sign(part) * Math.abs(part) ** 3) / 2, i = Math.min(3, Math.floor(at)), a = g.rail[i], b = g.rail[i + 1];
    mark.style.transform = `translateX(${lerp(a[0], b[0], at - i).toFixed(1)}px) scaleX(${(lerp(a[1], b[1], at - i) / 100).toFixed(3)})`;
  }

  // ink: false leaves the traces on the stage as they are. Then only the lens moves.
  function paint(time, ink = true) {
    posed.set(pose);
    stale = false;
    if (cam.p !== shown) { shown = cam.p; board.style.setProperty('--pan', shown.toFixed(2) + 'px'); }
    if (turning) {
      const { x, y } = turning, reach = Math.hypot(Math.max(x, g.S - x), Math.max(y, g.H - y));
      board.style.setProperty('--open', `circle(${lerp(0.9 * g.r, reach + 4, inOut(turning.k))}px at ${x}px ${y}px)`);
    }
    if (ink && (base === 'def' || turning)) paintSheet('def', time);
    if (ink && (base === 'att' || turning)) paintSheet('att', time);
    if (lens.seen) paintLens(time); else pane.style.opacity = 0;
    paintRail();
    grip.style.transform = `translate3d(${lens.x.p - g.r}px, ${lens.y.p - g.r}px, 0)`;
  }

  /* ---------- input ---------- */

  for (const b of flip.children) b.addEventListener('click', () => turn(b.dataset.side));

  // As soon as the keyboard is here the tour is over, as after a click: an arrow key starts from the move with the ring.
  rail.addEventListener('focusin', (e) => { if (mode === 'tour' || paused) visit(steps.indexOf(e.target)); });
  for (const el of [rail, ...fixes]) {
    el.addEventListener('pointerenter', (e) => { reading = e.pointerType !== 'touch'; });
    el.addEventListener('pointerleave', () => { reading = false; });
  }

  rail.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const i = e.key === 'Home' ? 0 : e.key === 'End' ? 4 : by ? (active + by + 5) % 5 : -1;
    if (i < 0) return;
    e.preventDefault();
    visit(i);
    steps[i].focus();
  });

  // Mouse: the lens follows it, and a click steps through the glass to the other side.
  // Finger: on the lens it picks it up, or steps through with a tap. Anywhere else a sideways swipe moves the strip and
  // a tap calls the lens over. Up and down belongs to the page.
  let press = null;
  const RAISE = 46; // held by a finger, the lens floats a little above it, so the finger never covers the words

  surface.addEventListener('pointerdown', (e) => {
    if (press) return;
    const kind = e.pointerType === 'mouse' ? 'mouse' : e.target === grip ? 'lens' : '';
    press = { id: e.pointerId, kind, x: e.clientX, y: e.clientY, ox: lens.x.p, oy: lens.y.p, pan: 0, past: 0, speed: 0, last: e.clientX, when: e.timeStamp };
    if (mode === 'tour' && kind !== 'mouse') visit(active);
    if (kind === 'lens') {
      mode = 'held';
      goal.x = press.ox; goal.y = press.oy; goal.pan = cam.p;
      surface.setPointerCapture(e.pointerId);
    }
  });

  surface.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; if (mode === 'tour') paused = true; mode = 'hover'; return; }
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.kind && g.panMax && Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) {
      press.kind = 'strip';
      mode = 'swipe';
      aimAt(active);
      press.pan = cam.p + dx;
      surface.setPointerCapture(e.pointerId);
    }
    if (press.kind === 'lens') {
      const y = press.oy + dy - RAISE * clamp(Math.hypot(dx, dy) / 40);
      goal.x = clamp(press.ox + dx, 0, g.S);
      goal.y = clamp(y, 0.4 * g.r, g.H - 0.4 * g.r);
      // Pushed past the top or bottom of the stage it takes the page along, so nobody gets stuck on the lens.
      const past = goal.y - y;
      if (past !== press.past) { scrollBy({ top: past - press.past, behavior: 'instant' }); press.past = past; }
    } else if (press.kind === 'strip') {
      const pan = press.pan - dx, within = clamp(pan, 0, g.panMax);
      goal.pan = within + (pan - within) * 0.35; // past either end it gives, but not much
      press.speed = lerp(press.speed, (press.last - e.clientX) / Math.max(1, e.timeStamp - press.when), 0.5);
      press.last = e.clientX; press.when = e.timeStamp;
    }
  });

  function letGo(e) {
    if (!press || e.pointerId !== press.id) return;
    const { kind, x, y, speed } = press, tap = e.type === 'pointerup' && e.button === 0 && Math.hypot(e.clientX - x, e.clientY - y) < 8;
    press = null;
    const settle = (wx, wy) => { const i = nearest(wx); visit(i, Math.abs(wy - g.top[i].y) < Math.abs(wy - g.low[i].y) ? 'top' : 'low'); };
    if (kind === 'strip') return visit(nearest(goal.pan + speed * 190 + goal.x), spot);
    if (kind === 'lens') settle(lens.x.p + cam.p, lens.y.p);
    if (!tap) return;
    if (kind) return turn(other(base));
    const box = board.getBoundingClientRect();
    settle(e.clientX - box.left + cam.p, e.clientY - box.top);
  }
  surface.addEventListener('pointerup', letGo);
  surface.addEventListener('pointercancel', letGo);
  surface.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    press = null;
    if (mode === 'hover') { const on = paused; visit(active); paused = on; } // often the page has only scrolled past under the mouse
  });

  /* ---------- how often it is drawn ---------- */

  const pose = new Float64Array(7), posed = new Float64Array(7); // now, and in the last picture
  // Has anything changed since the last picture, apart from what moves by itself?
  function moved() {
    pose[0] = lens.x.p; pose[1] = lens.y.p; pose[2] = cam.p;
    pose[3] = 40 * lens.lift.p; pose[4] = 40 * lens.iris; pose[5] = 40 * lens.seen; pose[6] = 40 * pen;
    let most = stale || turning ? 1 : 0;
    for (let i = 0; i < 7; i++) most = Math.max(most, Math.abs(pose[i] - posed[i]));
    return most > 0.05; // a twentieth of a pixel
  }

  const flush = () => { if (!glass.gl) pane.getContext('2d').getImageData(0, 0, 1, 1); }; // or the clock would stop too early
  // How fast is this machine? A picture of the lens tells.
  async function test() {
    tested = testing = true;
    const ms = await cost(glass.gl, () => { paintLens(4); flush(); }, { good: 5, batch: 3 });
    pace.result(ms);
    every = ms > 6 ? HALF : 0;
    testing = false;
    stale = true;
  }

  let rough = false; // a slow machine draws the lens with fewer pixels while it moves, and once more when it has stopped
  let drew = -1e9, inked = 4, inkedAt = -1e9; // when the last picture was drawn; the moment its traces show, and when they were drawn
  function tick(dt, time) {
    if (!here || testing || !view.far.n) return; // no canvases yet
    if (!tested && glass && prints.def && prints.att) return test();
    const now = performance.now();
    move(dt);
    const way = moved(), ink = stale || turning || pose[2] !== posed[2] || pose[6] !== posed[6]; // is it more than the lens?
    if (pace.slow) {
      if (!purse.open(now)) return;
      if (pace.due(now)) return test();
      if (!way && !rough) return;
      rough = way && g.dpr > 1;
      return purse.pay(() => { paint(4, ink); flush(); });
    }
    rough = false;
    if (way ? now - drew < every : !begun || reduced() || now - drew < HALF) return;
    if (tested && now - drew < 400) pace.frame(now - drew, way ? 16.7 : 33.3);
    drew = now;
    // While only the lens moves, the traces keep to half the frames. It shows the same moment as the stage around it.
    const next = ink || now - inkedAt >= HALF;
    if (next) { inked = reduced() ? 4 : time; inkedAt = now; }
    paint(inked, next);
  }

  /* ---------- go ---------- */

  let here = true, layouts = 0; // here: false while the pictures are given back
  async function prepare() {
    const mine = ++layouts, fresh = !prints[base]; // nothing to see yet, so it can be done in small pieces
    if (fresh) { await breathe(); if (mine !== layouts) return; }
    sizeUp();
    if (fresh) { await breathe(); if (mine !== layouts) return; }
    else if (begun && !pace.slow && prints[other(base)]) { moved(); paint(inked); } // or the stage would be empty for a frame
    await print(base, false);
    if (mine === layouts) await print(other(base), true);
  }
  async function layout() {
    measure();
    if (mode === 'rest' || mode === 'tour') { spot = home(); aimAt(active); cam.p = goal.pan; lens.x.p = goal.x; lens.y.p = goal.y; }
    if (here) await prepare();
  }
  // Far away from the screen. On a phone these pictures are a good part of what a page may use.
  function giveBack() {
    here = false;
    layouts++;
    for (const side of SIDES) { orders[side]++; ready[side] = false; drop(prints[side]?.pic); prints[side] = null; drop(sheets[side]); }
    drop(view.far.pic); drop(view.near.pic); drop(soft);
    view.far.n = 0;
    pane.width = pane.height = 1;
    glass?.free?.();
    lens.seen = 0;
  }

  setActive(0);
  await breathe();
  const complete = document.fonts.status === 'loaded', words = layout();
  const height = () => Math.max(...cols.def.map((c) => c.offsetHeight));
  let width = board.clientWidth, tall = height();
  onSize(board, () => { const t = height(); if (board.clientWidth && (board.clientWidth !== width || t !== tall)) { width = board.clientWidth; tall = t; layout(); } }, cols.def);
  if (!complete) document.fonts.ready.then(layout);
  document.fonts.addEventListener?.('loadingdone', layout);
  const arrive = new IntersectionObserver(([e]) => { if (e.isIntersecting) { begun = true; arrive.disconnect(); } }, { threshold: 0.35 });
  arrive.observe(surface);
  let leaving = 0;
  new IntersectionObserver((es) => {
    clearTimeout(leaving);
    if (!es[es.length - 1].isIntersecting) leaving = setTimeout(() => { if (begun && here) giveBack(); }, 8000);
    else if (!here) { here = true; prepare(); }
  }, { rootMargin: '150% 0px' }).observe(board);
  ticker(board, tick);
  await breathe();
  await Promise.all([words, newGlass()]);

  // For the console, and for tests: jump to a move, turn the stage, or let time pass without painting it.
  return { g, lens, pace, visit, turn, skip(seconds) { for (let s = 0; s < seconds; s += 1 / 60) move(1 / 60); } };
}

/* ---------- springs ---------- */

function axis(p = 0) { return { p, v: 0 }; }
function pull(a, to, k, c, dt) {
  a.v += (k * (to - a.p) - c * a.v) * dt;
  a.p += a.v * dt;
}

/* ---------- the trace ---------- */

const ROWS = [-2, 1, 2, 3, 4].map((k) => ({ k, tint: `rgba(143, 220, 214, ${0.24 - 0.035 * Math.abs(k)})`, speed: 54 + 13 * Math.abs(k) }));
const CALLS = [[-32, 64], [0, 46], [32, 46]]; // the new voice: a loud hello, then two more

const grain = (() => { const r = rng(20); return Float32Array.from({ length: 4096 }, () => 2 * r() - 1); })();

// Smooth random values between -1 and 1.
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy);
  const a = xi & 63, b = (xi + 1) & 63, c = (yi & 63) << 6, d = ((yi + 1) & 63) << 6;
  return lerp(lerp(grain[a + c], grain[b + c], fx), lerp(grain[a + d], grain[b + d], fx), fy);
}
const bump = (d, w) => Math.exp(-((d / w) ** 2));
const burst = (d, time, w, tall) => tall * Math.exp(-((d / w) ** 4)) * noise(d * 0.62 + 300, time * 9);
const quiet = (x, time, u) => (3.4 * noise(x * 0.016, time * 0.5) + 1.2 * noise(x * 0.07 + 30, time)) * u;

// How far the main line stands above its resting level. Each move leaves its own shape: a new voice that then
// keeps calling home, a burst, clockwork, one tall read, and a smaller burst that jumps to the next row.
function level(x, time, { at, u }) {
  let y = 2.6 * noise(x * 0.045, time * 0.7) + 2 * noise(x * 0.21 + 9, time * 1.9);
  const a = (x - at[0]) / u;
  if (a > -52) {
    for (const [d, tall] of CALLS) y += tall * (bump(a - d, 3.4) - 0.36 * bump(a - d - 7, 4));
    if (a > 70) y += 11 * bump(((a - 64) % 56) - 28, 2.6);
  }
  const b = (x - at[1]) / u;
  if (Math.abs(b) < 80) y += burst(b, time, 44, 100);
  const c = (x - at[2]) / u, tooth = (c + 54) / 36;
  if (tooth > 0 && tooth < 3) y += 46 * smooth(tooth % 1, 0, 0.05) * (1 - smooth(tooth % 1, 0.5, 0.55));
  const d = (x - at[3]) / u;
  if (Math.abs(d) < 60) y += 114 * bump(d, 4.4) - 54 * bump(d - 12, 6) + 17 * bump(d + 14, 6) + 9 * bump(d - 30, 6); // the lens covers 121
  const e = (x - at[4]) / u;
  if (Math.abs(e + 24) < 60) y += burst(e + 24, time, 27, 62);
  return y * u;
}

/* ---------- the attacker's gestures, one per move, drawn around (0, 0) on their line ---------- */

const label = (ctx, text, size, x, y) => {
  ctx.font = `680 ${size}px "Mona Sans", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
};

const KEYS = ['I', 'E', 'X', ''], POINTER = [[0, 0], [0, 30], [7, 23.5], [12, 34.5], [17.5, 32], [12.6, 21.4], [21.5, 21]];

const GESTURES = [
  // Somebody clicks Install. That click is the way in.
  (ctx, p, word) => {
    const press = smooth(p, 0.3, 0.35) * (1 - smooth(p, 0.42, 0.5));
    ctx.save();
    ctx.translate(-14, 0); ctx.scale(1 - 0.06 * press, 1 - 0.06 * press);
    ctx.beginPath(); ctx.roundRect(-58, -23, 116, 46, 23); ctx.fill();
    ctx.fillStyle = SIGNAL;
    label(ctx, word, 20, -3, 7);
    ctx.restore();
    const away = 1 - smooth(p, 0.04, 0.28) + smooth(p, 0.84, 1);
    ctx.translate(31 + 40 * away, -7 - 26 * away - 2 * press);
    ctx.scale(0.92, 0.92);
    ctx.beginPath();
    for (const [x, y] of POINTER) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.lineWidth = 7; ctx.strokeStyle = SIGNAL; ctx.stroke(); ctx.fill();
  },
  // Four keys.
  (ctx, p) => {
    KEYS.forEach((key, i) => {
      const at = 0.1 + i * 0.13, x = -62 + i * 32, y = 7 * smooth(p, at, at + 0.035) * (1 - smooth(p, at + 0.07, at + 0.13));
      ctx.fillStyle = '#c93316';
      ctx.beginPath(); ctx.roundRect(x, -9, 28, 28, 7.5); ctx.fill();
      ctx.fillStyle = PETROL;
      ctx.beginPath(); ctx.roundRect(x, -17 + y, 28, 28, 7.5); ctx.fill();
      ctx.fillStyle = ctx.strokeStyle = SIGNAL;
      if (key) return label(ctx, key, 17, x + 14, 3 + y);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x + 19.5, -8.5 + y); ctx.lineTo(x + 19.5, -1 + y); ctx.lineTo(x + 8.5, -1 + y);
      ctx.moveTo(x + 12.5, -5 + y); ctx.lineTo(x + 8.5, -1 + y); ctx.lineTo(x + 12.5, 3 + y);
      ctx.stroke();
    });
  },
  // Round and round: whatever they do to it, it comes back.
  (ctx, p) => {
    const a = Math.PI * (0.5 - 4 * p), R = 32;
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(0, -R, R, 0, 7); ctx.stroke();
    ctx.translate(R * Math.cos(a), -R + R * Math.sin(a)); ctx.rotate(a);
    const head = (k) => { ctx.beginPath(); ctx.moveTo(0, -19 * k); ctx.lineTo(15 * k, 6 * k); ctx.lineTo(-15 * k, 6 * k); ctx.closePath(); };
    head(1); ctx.lineWidth = 12; ctx.strokeStyle = SIGNAL; ctx.stroke();
    head(1); ctx.lineWidth = 3; ctx.strokeStyle = PETROL; ctx.stroke(); ctx.fill();
  },
  // A password box, filling up.
  (ctx, p) => {
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.roundRect(-72, -22, 144, 44, 14); ctx.stroke();
    const n = clamp(p / 0.58) * 7 * (1 - smooth(p, 0.94, 0.97));
    for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(-51 + i * 17, 0, 5.8 * smooth(n, i, i + 0.4), 0, 7); ctx.fill(); }
  },
  // Off to the next machine.
  (ctx, p) => {
    const hop = smooth(p, 0.18, 0.5), at = (k) => [lerp(-44, 42, k), lerp(0, -48, k) - 128 * k * (1 - k)];
    ctx.lineWidth = 9; ctx.setLineDash([0.1, 15]);
    ctx.beginPath();
    for (let k = 0.1; k < 0.91; k += 0.04) ctx.lineTo(...at(k));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(-46, 0, 9, 0, 7); ctx.arc(42, -48, 9, 0, 7); ctx.fill();
    const [x, y] = at(p > 0.9 ? 0 : hop), s = p > 0.9 ? smooth(p, 0.9, 1) : 1 - smooth(p, 0.82, 0.9);
    ctx.beginPath(); ctx.arc(x, y, 15 * s, 0, 7); ctx.fill();
    ctx.fillStyle = SIGNAL;
    ctx.beginPath(); ctx.arc(x, y, 6 * s, 0, 7); ctx.fill();
  },
];

/* ---------- text to canvas ---------- */

const STRETCH = [[75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded']];

let squeeze = null; // Safari takes a font's width and ignores it, so there each glyph is squeezed or stretched to the width it has on the page

// Where the browser put each glyph of an element, one stretch of text after the other. The log lines go to the middle, if
// one is given, as a block that is as wide as the longest of them: their box is wider.
function readText(el, left, top, middle) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(), all = [];
  while (walk.nextNode()) {
    const node = walk.currentNode, parent = node.parentElement;
    if (!node.data.trim() || parent.closest('.who')) continue;
    const css = getComputedStyle(parent), wide = parseFloat(css.fontStretch), glyphs = [];
    const [, stretch] = STRETCH.reduce((a, b) => (Math.abs(b[0] - wide) < Math.abs(a[0] - wide) ? b : a));
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i); range.setEnd(node, i + 1);
      const box = range.getClientRects()[0];
      if (box?.width) glyphs.push({ of: node.data[i], x: box.left - left, y: box.top - top, w: box.width, h: box.height });
    }
    all.push({
      glyphs, font: `${css.fontWeight} ${stretch} ${css.fontSize} ${css.fontFamily}`, size: parseFloat(css.fontSize), color: css.color,
      gap: parseFloat(css.letterSpacing) || 0, struck: parent.tagName === 'S', head: !!parent.closest('.when, .what'), log: !!parent.closest('.log'),
    });
  }
  const log = middle ? all.flatMap((words) => (words.log ? words.glyphs : [])) : [];
  const off = middle - (Math.min(...log.map(({ x }) => x)) + Math.max(...log.map(({ x, w }) => x + w))) / 2;
  for (const glyph of log) glyph.x += off;
  return all;
}

// Paints them glyph by glyph in the same places. A halo keeps the headline clear of the trace.
function paintText(ctx, { glyphs, font, size, color, gap, struck, head }, halo) {
  if (squeeze === null) {
    const n = (w) => { ctx.font = `600 ${w} 90px "Mona Sans"`; return ctx.measureText('n').width; };
    squeeze = n('condensed') === n('expanded');
  }
  ctx.font = font;
  ctx.fillStyle = color;
  const near = halo && head;
  if (near) { ctx.strokeStyle = halo; ctx.lineWidth = 7; ctx.lineJoin = 'round'; }
  const { fontBoundingBoxAscent: up = 0.95 * size, fontBoundingBoxDescent: down = 0.25 * size } = ctx.measureText('x');
  for (const pass of near ? ['strokeText', 'fillText'] : ['fillText']) {
    for (const { of, x, y: top, w, h: tall } of glyphs) {
      const y = top + (tall - up - down) / 2 + up;
      if (of.trim()) {
        ctx.save(); ctx.translate(x, y);
        if (squeeze) ctx.scale((w - gap) / ctx.measureText(of).width, 1);
        ctx[pass](of, 0, 0); ctx.restore();
      }
      if (struck) ctx.fillRect(x, y - 0.31 * size, w + 0.5, 2);
    }
  }
}

/* ---------- glass ---------- */

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }`;

// Everything is in lens units: 0 at the centre, 1 at the rim, y pointing down.
const FRAG = `#version 300 es
precision highp float;
uniform float uSize, uDpr, uR, uIris, uLift;
uniform vec2 uC, uLean, uKey;
uniform vec3 uLeak;
uniform sampler2D uFarPic, uNearPic;
uniform vec4 uFar, uNear;    // where the centre is in texels, texels per px, picture size
out vec4 o;

const float BEVEL = 0.925;   // the dome ends here and the ground edge of the glass begins

// Half a level finer than usual: the pictures have more texels than the screen, and without it the letters turn soft.
vec3 look(sampler2D s, vec4 at, vec2 q) { return texture(s, (at.xy + q * uR * at.z) / at.w, -0.5).rgb; }
float line(float x, float at, float w) { return smoothstep(at - w, at, x) * smoothstep(at + w, at, x); }
// A stretch of arc: angle a away from its middle, between two radii, with tapering ends.
float arc(float a, float half_, float d, float in_, float out_, float soft) {
  float k = clamp(a / half_, 0., 1.), thin = (out_ - in_) * 0.5 * k * k;
  return smoothstep(in_ + thin - soft, in_ + thin + soft, d) * smoothstep(out_ - thin + soft, out_ - thin - soft, d) * smoothstep(1., 0.86, k);
}

void main() {
  vec2 q = (vec2(gl_FragCoord.x, uSize * uDpr - gl_FragCoord.y) / uDpr - uC) / uR;
  float d = length(q), px = 1. / (uR * uDpr);
  vec2 n = q / max(d, 1e-4), key = normalize(uKey);
  float lit = dot(n, key);   // 1 on the side facing the lamp, -1 opposite it

  // On the stage around the glass: its shadow, and the light it gathers on the side away from the lamp.
  float blur = 0.17 + 0.22 * uLift;
  float shade = 0.62 * smoothstep(1. + blur, 1. - 0.5 * blur, length(q + key * (0.05 + 0.11 * uLift)));
  shade = max(shade, 0.5 * exp(-max(d - 1., 0.) * 26.));
  float glow = pow(max(-lit, 0.), 2.4) * exp(-max(d - 1., 0.) * 9.);
  vec4 stage = vec4(uLeak * glow * 0.42, shade * (1. - 0.5 * glow));
  if (d > 1. + 4. * px) { o = stage; return; } // two thirds of the square are not glass

  // The dome: gentle enlargement in the middle, squeezed hard towards its edge, where colours come apart.
  float e = min(d / BEVEL, 1.), split = 0.013 * pow(e, 7.);
  vec2 s = q * mix(0.87, 1., pow(e, 7.)) + uLean * 0.12 * (1. - e * e);
  vec3 far = vec3(look(uFarPic, uFar, s * (1. - split)).r, look(uFarPic, uFar, s).g, look(uFarPic, uFar, s * (1. + split)).b);
  vec3 near = uIris < 1. ? look(uNearPic, uNear, s) : far;
  float open = uIris * 1.03;
  vec3 c = mix(near, far, smoothstep(open + 0.004, open - 0.008, e));
  c += 0.55 * line(e, open, 0.022) * step(0.001, uIris) * step(uIris, 0.999);

  // Depth: the lit rim shades the picture, light pools on the other side.
  c *= 1. - 0.20 * smoothstep(0.70, 1., e) * (0.62 + 0.38 * lit);
  c += c * 0.20 * smoothstep(0.55, 0.98, e) * pow(max(-lit, 0.), 2.);

  // The ground edge: clear glass, showing the stage outside folded back on itself.
  float k = clamp((d - BEVEL) / (1. - BEVEL), 0., 1.);
  vec3 edge = look(uNearPic, uNear, n * mix(1.28, 1., k)) * 0.82;
  edge += vec3(0.62, 0.86, 0.86) * (0.05 + 0.26 * pow(max(lit, 0.), 3.) * (1. - 0.6 * k) + 0.14 * pow(max(-lit, 0.), 4.));
  edge += uLeak * 0.34 * pow(max(-lit, 0.), 2.) * (1. - k);
  c = mix(c, edge, smoothstep(BEVEL - px, BEVEL + px, d));

  // Fine bright lines where the polish catches the lamp.
  float ring = 0.15 + 0.85 * pow(max(lit, 0.), 2.) + 0.5 * pow(max(-lit, 0.), 5.);
  c += vec3(0.95, 1., 1.) * line(d, BEVEL, 2. * px + 0.003) * ring * 0.8;
  c += vec3(0.95, 1., 1.) * line(d, 0.985, 2. * px + 0.005) * ring;

  // The lamp itself, mirrored: a long curved window, a faint double from the back of the glass, a small echo opposite.
  float a = acos(clamp(lit, -1., 1.)), b = 3.14159 - a, soft = 1.2 * px + 0.002;
  c = mix(c, vec3(1.), 0.92 * arc(a, 0.62, d, 0.800, 0.848, soft));
  c = mix(c, vec3(1.), 0.20 * arc(a, 0.40, d, 0.752, 0.776, soft));
  c = mix(c, vec3(1.), 0.42 * arc(b, 0.26, d, 0.878, 0.896, soft));
  // A breath of sky over the lit half.
  c += vec3(0.75, 0.95, 0.95) * 0.05 * smoothstep(1., -0.2, length(q - key * 0.55));

  o = mix(vec4(c, 1.), stage, smoothstep(1. - px, 1. + px, d));
}`;

// Resolves with { gl, draw(view), free() } when the shader is ready, or with null where there is no WebGL.
async function glassGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  try { await linked(gl, [prog]); } catch (err) { console.warn(err.message); return null; }
  if (gl.isContextLost()) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(['uSize', 'uDpr', 'uR', 'uIris', 'uLift', 'uC', 'uLean', 'uKey', 'uLeak', 'uFarPic', 'uNearPic', 'uFar', 'uNear'].map((name) => [name, gl.getUniformLocation(prog, name)]));
  gl.uniform1i(u.uFarPic, 0); gl.uniform1i(u.uNearPic, 1);

  const textures = [null, null], sizes = [0, 0];
  const load = (unit, { pic, n }) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (sizes[unit] !== n) {
      gl.deleteTexture(textures[unit]);
      gl.bindTexture(gl.TEXTURE_2D, (textures[unit] = gl.createTexture()));
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(n)) + 1, gl.RGBA8, n, n);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      sizes[unit] = n;
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    gl.generateMipmap(gl.TEXTURE_2D); // keeps squeezed words smooth at the rim
  };

  return {
    gl,
    draw(v) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      load(0, v.far); load(1, v.near);
      gl.uniform1f(u.uSize, v.size); gl.uniform1f(u.uDpr, v.dpr); gl.uniform1f(u.uR, v.r);
      gl.uniform1f(u.uIris, v.iris); gl.uniform1f(u.uLift, v.lift);
      gl.uniform2f(u.uC, v.cx, v.cy); gl.uniform2fv(u.uLean, v.lean); gl.uniform2fv(u.uKey, v.key); gl.uniform3fv(u.uLeak, v.leak);
      gl.uniform4f(u.uFar, v.far.x, v.far.y, v.far.k, v.far.n);
      gl.uniform4f(u.uNear, v.near.x, v.near.y, v.near.k, v.near.n);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free() {
      for (const unit of [0, 1]) { gl.deleteTexture(textures[unit]); sizes[unit] = 0; }
    },
  };
}

// The same lens without WebGL: a dozen rings, each enlarging a little more than the one around it, and painted light.
function glassFlat(canvas) {
  const ctx = canvas.getContext('2d'), disc = (r) => { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); };
  const picture = (p, zoom) => { const s = zoom / p.k; ctx.drawImage(p.pic, -p.x * s, -p.y * s, p.n * s, p.n * s); };
  const draw = ({ r, dpr, cx, cy, far, near, iris, lift, leak, key }) => {
    const [kx, ky] = key.map((v) => v / Math.hypot(...key)), tint = leak.map((v) => Math.round(v * 255)).join();
    const inner = 0.925 * r;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, cx * dpr, cy * dpr);
    const far_ = 0.05 + 0.11 * lift, wash = (x, y, a, b, c1) => {
      const f = ctx.createRadialGradient(x, y, a, x, y, b);
      f.addColorStop(0, c1); f.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = f; ctx.fillRect(-1.5 * r, -1.5 * r, 3 * r, 3 * r);
    };
    wash(-kx * far_ * r, -ky * far_ * r, 0.88 * r, 1.22 * r, 'rgba(0, 0, 0, 0.55)');
    wash(-kx * 0.12 * r, -ky * 0.12 * r, 0.9 * r, 1.14 * r, `rgba(${tint}, 0.3)`);

    ctx.save();
    disc(r); ctx.clip();
    picture(near, 0.94);
    ctx.fillStyle = 'rgba(150, 205, 205, 0.12)'; ctx.fillRect(-r, -r, 2 * r, 2 * r);
    for (let i = 12; i > 0; i--) { // from the edge inwards, in equal steps of enlargement
      const e = (i / 12) ** (1 / 7), zoom = 1 / lerp(0.87, 1, i / 12);
      disc(inner * e); ctx.clip();
      if (iris >= 1) { picture(far, zoom); continue; }
      picture(near, zoom);
      ctx.save(); disc(inner * Math.min(e, iris * 1.03)); ctx.clip(); picture(far, zoom); ctx.restore();
    }
    ctx.restore();

    const along = (a, b, c1) => { const f = ctx.createLinearGradient(kx * r, ky * r, -kx * r, -ky * r); f.addColorStop(0, a); f.addColorStop(0.5, b); f.addColorStop(1, c1); return f; };
    ctx.strokeStyle = along('rgba(240, 255, 255, 1)', 'rgba(240, 255, 255, 0.22)', 'rgba(240, 255, 255, 0.7)');
    ctx.lineWidth = 1.4; disc(inner); ctx.stroke();
    ctx.lineWidth = 2.2; disc(r - 1.8); ctx.stroke();
    const lamp = Math.atan2(ky, kx);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 0.04 * r;
    ctx.beginPath(); ctx.arc(0, 0, 0.82 * r, lamp - 0.5, lamp + 0.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'; ctx.lineWidth = 0.018 * r;
    ctx.beginPath(); ctx.arc(0, 0, 0.855 * r, lamp + Math.PI - 0.24, lamp + Math.PI + 0.24); ctx.stroke();
  };
  return { gl: null, draw };
}
