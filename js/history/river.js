// A river of events. Thousands of quiet dots go by; now and then one turns out to be wrong.
// The glass gate reads everything that passes and lifts the wrong ones up to the shelf above.
// Left alone, the gate minds itself. Touch it, and it goes where the visitor wants it.
//
// The whole river is one WebGL call. Without WebGL it is a 2D canvas, a small picture for every dot, and fewer dots.
import { clamp, damp, fitCanvas, lerp, onSize, reduced, rng, smooth, ticker } from '../core.js';

const LABELS = [
  'Inbox rule nobody made',
  'Remote tool nobody installed',
  'Sign-in from two countries',
  'App that asks to read all the mail',
  'Scheduled task with no owner',
  'PowerShell on the front desk PC',
  'One PC signing in to all the others',
  'Something reading saved passwords',
  'New service, no ticket',
];

const HOME = 0.62;              // where the gate rests, as a fraction of the width
const TONES = [                 // [before the gate, after it]: unknown events are greyer, read ones run clear
  ['#5f7f86', '#58b4b1'], ['#8aa5aa', '#8fd2cc'], ['#b3c6c8', '#bfe7e2'],
];
const SIZES = [1.05, 1.4, 1.8, 2.3]; // dot radius, px
const MANY = 20000, FEW = 2400; // dots at most, with WebGL and without
const MAX_BAD = 10, MARKS = MAX_BAD * 2; // a wrong one can have a ring around it

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/* ================================================================== two ways to paint it */

// Both get the same view: { W, H, top, dpr, N, gx, R, time, flow, look, marks }.
//   flow   two numbers for every dot: how far down the river it is, and how far it is read, both from 0 to 1
//   look   four: its lane (-1 to 1), its wobble, its tone and its size
//   marks  the wrong ones, on top: x, y, radius, and 1 for a disc or less for a ring of that strength
// The bed of the river is written down twice, here and in bed() below.
const VERTEX = `
  attribute vec2 flow;
  attribute vec4 look;                 // the marks come last, with a size of -1 and their number for a lane
  uniform vec4 box;                    // W, H, top, dpr
  uniform vec2 gate;                   // its middle, and half its width
  uniform vec4 sway;
  uniform float ripple, sizes[4];
  uniform vec3 tones[6], signal;
  uniform vec4 marks[${MARKS}];
  varying vec4 ink;
  varying vec4 disc;                   // radius, radius of the hole, how soft the edge is, size of the square: device pixels
  void main() {
    vec2 at;
    if (look.w < 0.0) {
      vec4 m = marks[int(look.x)];
      at = m.xy;
      ink = vec4(signal, 1.0) * m.w;
      disc = vec4(m.z * box.w, -9.0, 1.0, 0.0);
      if (m.w > 0.0 && m.w < 1.0) disc.xy = vec2(m.z + 0.75, m.z - 0.75) * box.w;
    } else {
      float x = flow.x * (box.x + 40.0) - 20.0, u = max(x, 0.0) / max(box.x, 700.0);
      float mid = 0.5 + 0.09 * sin(u * 5.2 + 0.4 + sway.x) + 0.03 * sin(u * 13.0 - sway.y);
      float wide = 0.32 + 0.04 * sin(u * 4.1 + 2.2 - sway.z) + 0.016 * sin(u * 11.0 + sway.w);
      float y = box.z + (box.y - box.z) * (mid + look.x * wide) + 2.2 * sin((look.y + x * 1.3) * 0.0061359 + ripple);
      float d = (x - gate.x) / gate.y, big = 1.0;
      if (abs(d) < 1.0) { x = gate.x + gate.y * d * (1.7 - 0.7 * d * d); big = 1.7; } // seen through the glass: spread out and a little larger
      at = vec2(x, y);
      int tone = int(look.z) * 2;
      ink = vec4(mix(tones[tone], tones[tone + 1], flow.y), 1.0);
      float r = sizes[int(look.w)] * big * box.w, edge = 1.65 * big;
      disc = vec4(sqrt(max(r * r - edge * edge / 12.0, 0.01)), -9.0, edge, 0.0); // a soft edge, and as much ink as a sharp disc
    }
    if (disc.x > 0.0) disc.w = ceil(disc.x * 2.0 + disc.z) + 1.0;
    gl_PointSize = disc.w;
    gl_Position = disc.x > 0.0 ? vec4(at.x / box.x * 2.0 - 1.0, 1.0 - at.y / box.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
  }`;
const FRAGMENT = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  varying vec4 ink;
  varying vec4 disc;
  void main() {
    float d = length(gl_PointCoord - 0.5) * disc.w;
    gl_FragColor = ink * clamp((disc.x - d) / disc.z + 0.5, 0.0, 1.0) * clamp((d - disc.y) / disc.z + 0.5, 0.0, 1.0);
  }`;

// null if there is no WebGL here. lost(): the browser took the graphics away.
function glPainter(canvas, lost) {
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  let gone = false, at = null, N = -1, view = null;
  const free = () => { if (!gone) { gone = true; gl.getExtension('WEBGL_lose_context')?.loseContext(); } };
  if (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] < 110) { free(); return null; } // the largest ring on a sharp display
  canvas.addEventListener('webglcontextlost', () => { if (!gone) { gone = true; lost(); } });

  const program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'flow');
  gl.bindAttribLocation(program, 1, 'look');
  gl.linkProgram(program);
  const aside = gl.getExtension('KHR_parallel_shader_compile'); // most browsers compile without holding up the page
  const flowing = gl.createBuffer(), fixed = gl.createBuffer(), sway = new Float32Array(4);

  function prepare(signal) {
    at = {};
    for (const n of ['box', 'gate', 'sway', 'ripple', 'sizes', 'tones', 'signal', 'marks']) at[n] = gl.getUniformLocation(program, n);
    gl.useProgram(program);
    gl.uniform1fv(at.sizes, SIZES);
    gl.uniform3fv(at.tones, TONES.flat().flatMap(rgb).map((v) => v / 255));
    gl.uniform3fv(at.signal, rgb(signal).map((v) => v / 255));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
  }
  function load(v) { // the number of dots has changed
    N = v.N;
    const all = new Float32Array((N + MARKS) * 4);
    all.set(v.look.subarray(0, N * 4));
    for (let i = 0; i < MARKS; i++) all.set([i, 0, 0, -1], (N + i) * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, fixed);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, flowing);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    view = v.flow.subarray(0, (N + MARKS) * 2);
  }

  return {
    most: MANY,
    // 1 yes, 0 not yet, -1 it is not going to be
    ready(signal) {
      if (at) return 1;
      if (aside && !gone && !gl.getProgramParameter(program, aside.COMPLETION_STATUS_KHR)) return 0;
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return gone || gl.isContextLost() ? 0 : -1;
      prepare(signal);
      return 1;
    },
    paint(v) {
      if (v.N !== N) load(v);
      const k = v.time, turn = Math.PI * 2;
      sway[0] = (k * 0.05) % turn; sway[1] = (k * 0.09) % turn; sway[2] = (k * 0.04) % turn; sway[3] = (k * 0.07) % turn;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4f(at.box, v.W, v.H, v.top, v.dpr);
      gl.uniform2f(at.gate, v.gx, v.R);
      gl.uniform4fv(at.sway, sway);
      gl.uniform1f(at.ripple, ((k * 60) % 1024) / 1024 * turn);
      gl.uniform4fv(at.marks, v.marks);
      gl.bufferData(gl.ARRAY_BUFFER, view, gl.STREAM_DRAW);
      gl.drawArrays(gl.POINTS, 0, N + MARKS);
    },
    free,
  };
}

// The same picture on a 2D canvas. Every dot is a small picture, printed once: rows are tones, columns are size x step.
const STEPS = 4, CELL = 10; // colour steps between unread and read, and the room for one dot in px
function flatPainter(canvas) {
  const c = canvas.getContext('2d');
  let prints = null, sharp = 0;
  function print(dpr) {
    prints = document.createElement('canvas');
    prints.width = SIZES.length * STEPS * CELL * dpr; prints.height = TONES.length * CELL * dpr;
    const p = prints.getContext('2d');
    p.scale(dpr, dpr);
    TONES.forEach(([from, to], row) => {
      const a = rgb(from), b = rgb(to);
      for (let s = 0; s < STEPS; s++) {
        p.fillStyle = `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], s / (STEPS - 1)))).join()})`;
        SIZES.forEach((r, i) => { p.beginPath(); p.arc((i * STEPS + s + 0.5) * CELL, (row + 0.5) * CELL, r * 1.25, 0, 7); p.fill(); });
      }
    });
    sharp = dpr;
  }
  return {
    most: FEW,
    ready: () => 1,
    paint(v, signal) {
      if (!c) return;
      const { W, dpr, N, gx, R, time, flow, look, marks } = v;
      if (dpr !== sharp) print(dpr);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);
      const cell = CELL * dpr;
      for (let i = 0; i < N; i++) {
        let x = flow[i * 2] * (W + 40) - 20, w = CELL;
        const y = bed(v, x, look[i * 4]) + Math.sin((look[i * 4 + 1] + time * 60 + x * 1.3) * 0.0061359) * 2.2;
        const d = (x - gx) / R;
        if (d > -1 && d < 1) { x = gx + R * d * (1.7 - 0.7 * d * d); w = CELL * 1.7; }
        const step = Math.min(STEPS - 1, (flow[i * 2 + 1] * STEPS) | 0);
        c.drawImage(prints, (look[i * 4 + 3] * STEPS + step) * cell, look[i * 4 + 2] * cell, cell, cell, (x - w / 2) * dpr, (y - w / 2) * dpr, w * dpr, w * dpr);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = c.strokeStyle = signal;
      c.lineWidth = 1.5;
      for (let i = 0; i < marks.length; i += 4) {
        const r = marks[i + 2], strength = marks[i + 3];
        if (!r) continue;
        c.beginPath(); c.arc(marks[i], marks[i + 1], r, 0, 7);
        c.globalAlpha = strength;
        strength < 1 ? c.stroke() : c.fill();
      }
      c.globalAlpha = 1;
    },
    free() {},
  };
}

// The height of a lane at x: the middle of the river, and from there to the side by half its width.
function bed({ W, H, top, time }, x, lane) {
  const u = Math.max(x, 0) / Math.max(W, 700);
  const mid = 0.5 + 0.09 * Math.sin(u * 5.2 + 0.4 + time * 0.05) + 0.03 * Math.sin(u * 13 - time * 0.09);
  const wide = 0.32 + 0.04 * Math.sin(u * 4.1 + 2.2 - time * 0.04) + 0.016 * Math.sin(u * 11 + time * 0.07);
  return top + (H - top) * (mid + lane * wide);
}

/* ================================================================== the river */

export function mountRiver(el) {
  let canvas = el.querySelector('canvas');
  const gate = el.querySelector('.gate');
  const slots = [...el.querySelectorAll('.caught li')].map((li) => ({ li, text: li.querySelector('span'), x: 0, y: 0 }));
  const signal = getComputedStyle(el).getPropertyValue('--signal').trim() || '#ff4b2e';
  const still = reduced();
  el.classList.add('live');

  /* ---------- the water ---------- */

  const flow = new Float32Array((MANY + MARKS) * 2), look = new Float32Array(MANY * 4), speed = new Float32Array(MANY);
  const v = { W: 0, H: 0, top: 0, dpr: 1, N: 0, gx: 0, R: 23, time: 0, flow, look, marks: new Float32Array(MARKS * 4) };
  let made = 0, share = 1; // share: how many of the dots this machine can afford

  // Most dots keep to streamlines, and some streamlines carry more than others. That is what makes it look like water.
  const rand = rng(20), LINES = 46, load = Array.from({ length: LINES }, () => 0.25 + rand() ** 2);
  const total = load.reduce((a, b) => a + b);
  const pickLine = () => { let k = rand() * total, j = 0; while ((k -= load[j]) > 0) j++; return (j + 0.5) / LINES; };
  function make(i) {
    const loose = rand() < 0.24, lane = (loose ? rand() + rand() * 0.2 - 0.1 : pickLine() + (rand() - 0.5) * 0.004) * 2 - 1;
    flow[i * 2] = rand();
    speed[i] = Math.max(0.4, 1 - 0.5 * lane * lane) * (loose ? 0.8 + 0.4 * rand() : 0.95 + 0.1 * rand());
    look[i * 4] = lane;
    look[i * 4 + 1] = loose ? rand() * 1024 : (lane + 1) * 3000;
    look[i * 4 + 2] = Math.min(2, Math.floor(lane * lane * 1.8 + rand() * 1.6));
    look[i * 4 + 3] = Math.min(3, Math.floor(rand() ** (1.4 + 1.6 * lane * lane) * 4));
  }
  const pace = () => Math.max(v.W, 620) * 0.085 + 26; // px in a second

  // Lets the river run for dt seconds while the gate moves to x. Whatever the gate passes on the way is read from now on.
  function run(dt, x) {
    const from = Math.min(v.gx, x) - v.R * 0.4, to = Math.max(v.gx, x) + v.R * 0.4, long = v.W + 40;
    const a = (from + 20) / long, b = (to + 20) / long, step = (pace() * dt) / long, more = dt * 1.8, first = still ? 1 : 0.01;
    for (let i = 0; i < v.N; i++) {
      let p = flow[i * 2] + speed[i] * step, read = flow[i * 2 + 1];
      if (p > 1) { p -= 1; read = 0; } else if (read > 0 && read < 1) read = Math.min(1, read + more);
      if (read === 0 && p > a && p < b) read = first;
      flow[i * 2] = p; flow[i * 2 + 1] = read;
    }
    for (const d of bad) if (d.state === 'flow' && d.x > from && d.x < to && d.age > 0.1) lift(d);
    v.gx = x; place();
  }

  /* ---------- the wrong ones ---------- */

  const bad = Array.from({ length: MAX_BAD }, () => ({ state: 'off', x: 0, y: 0, lane: 0, s: 0, age: 0, fx: 0, fy: 0, slot: null, label: 0 }));
  const luck = rng(3716146898);
  let nextBad = 0.4, nextLabel = slots.length, nextSlot = 0;

  function release(x) {
    const b = bad.find((d) => d.state === 'off');
    if (!b) return;
    b.state = 'flow'; b.x = x; b.lane = (luck() - 0.5) * 1.3; b.s = 0.82 + 0.3 * luck(); b.age = 0;
  }
  function lift(b) {
    b.state = 'lift'; b.age = 0; b.fx = b.x; b.fy = b.y;
    // the oldest label makes room
    b.slot = slots[nextSlot]; nextSlot = (nextSlot + 1) % shown;
    b.label = nextLabel; nextLabel = (nextLabel + 1) % LABELS.length;
    b.slot.li.classList.remove('on');
    if (hands) dispatchEvent(new CustomEvent('note', { detail: { kind: 'work.catch', what: LABELS[b.label] } }));
    if (still) land(b);
  }
  function land(b) {
    b.state = 'off';
    b.slot.text.textContent = LABELS[b.label];
    b.slot.li.classList.add('on');
  }

  /* ---------- the gate ---------- */

  let want = 0, hands = false, lastTouch = -9, placed = NaN, now = -1;
  const place = () => {
    const x = Math.round(v.gx * 10) / 10, n = Math.round((v.gx / Math.max(v.W, 1)) * 100);
    if (x !== placed) { placed = x; gate.style.transform = `translate3d(${x}px,0,0)`; }
    if (n !== now) { now = n; gate.setAttribute('aria-valuenow', n); }
  };
  function take(x) {
    want = clamp(x, v.R + 4, v.W - v.R - 4); lastTouch = v.time; hands = true;
    if (still) { run(0, want); hands = false; requestDraw(); }
  }

  // Mouse: the gate follows. Touch: a tap or a sideways drag moves it, up and down still scrolls the page (touch-action: pan-y) and starts nothing.
  let box = null, down = null;
  const local = (e) => { box = box || el.getBoundingClientRect(); return e.clientX - box.left; };
  addEventListener('scroll', () => { box = null; }, { passive: true });
  el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || (down && (hands || Math.abs(e.clientX - down.clientX) > Math.abs(e.clientY - down.clientY)))) take(local(e)); });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' || hands) take(local(e)); down = e; });
  el.addEventListener('pointerup', (e) => { if (down) take(local(e)); down = null; });
  el.addEventListener('pointercancel', () => { down = null; });
  el.addEventListener('pointerleave', () => { if (hands) lastTouch = v.time - 2.5; });
  gate.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: want - v.W * 0.07, ArrowRight: want + v.W * 0.07, Home: 0, End: v.W }[e.key];
    if (to === undefined) return;
    e.preventDefault(); take(to);
    gate.setAttribute('aria-valuetext', `${Math.round((want / v.W) * 100)} percent. Last one out: ${LABELS[(nextLabel || LABELS.length) - 1]}.`);
  });

  /* ---------- drawing ---------- */

  function mark(n, x, y, r, strength) { const m = v.marks; m[n *= 4] = x; m[n + 1] = y; m[n + 2] = r; m[n + 3] = strength; }

  // Says whether there is a picture now.
  function draw() {
    const ready = painter ? painter.ready(signal) : 0;
    if (ready < 0) { start(true); return draw(); }
    if (!ready) return false;
    let n = 0;
    for (const b of bad) {
      if (b.state === 'off') continue;
      const ping = b.state === 'flow' && b.age < 1.1 ? b.age / 1.1 : 0; // one ring when it turns
      if (ping) mark(n++, b.x, b.y, 5 + 20 * ping, (1 - ping) * 0.7);
      mark(n++, b.x, b.y, still ? 5 : 5 * smooth(b.age, 0, 0.35), 1);
    }
    v.marks.fill(0, n * 4);
    painter.paint(v, signal);
    return true;
  }
  let queued = false;
  function requestDraw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (painter && !draw()) requestDraw(); }); } }

  /* ---------- who paints ---------- */

  // Browsers allow only some 16 pictures with WebGL at a time. This one exists while the river is near, and is given
  // back when it has been far away for a while. A painter always gets a new canvas.
  let painter = null, away = 0, again = 0, tries = 0, worked = false;
  function start(flat) {
    clearTimeout(again);
    painter?.free();
    painter = (!flat && glPainter(fresh(), () => start(true))) || flatPainter(fresh());
    // the graphics were taken away: go on in 2D, and ask again a little later
    if (painter.most === MANY) worked = true;
    else if (worked && tries++ < 3) again = setTimeout(start, 2500);
    measure();
    if (still) requestDraw();
  }
  function leave() { clearTimeout(again); painter?.free(); painter = null; fresh(); }
  function fresh() { const c = canvas.cloneNode(); canvas.replaceWith(c); return (canvas = c); }

  /* ---------- time ---------- */

  let slow = 0, frames = 0, easy = 0, drops = 0;
  function tick(dt, time) {
    v.time = time;
    // thin the river out on machines that cannot keep up, and let it fill again if it was only a busy moment
    if (++frames > 20) {
      slow = damp(slow, dt > 0.036 ? 1 : 0, 1.2, dt); // 30 frames a second is an iPhone saving power, not a slow machine
      if (slow > 0.6 && share > 0.35) { share *= 0.8; drops++; slow = easy = frames = 0; count(); }
      else if (share < 1 && drops < 5 && (easy = slow < 0.05 ? easy + dt : 0) > 5) { share = Math.min(1, share * 1.25); easy = 0; count(); }
    }

    if (hands && time - lastTouch > 4) { hands = false; want = v.W * HOME; gate.removeAttribute('aria-valuetext'); }
    run(dt, damp(v.gx, want, hands ? 16 : 3, dt));

    nextBad -= dt;
    if (nextBad <= 0) {
      // left alone, trouble always starts upstream. With hands on the gate it can start anywhere.
      release(hands ? v.W * lerp(0.06, 0.8, luck()) : v.W * lerp(0.04, 0.42, luck()));
      nextBad = hands ? lerp(1, 1.9, luck()) : lerp(2.4, 3.8, luck());
    }
    for (const b of bad) {
      if (b.state === 'off') continue;
      b.age += dt;
      if (b.state === 'flow') {
        b.x += b.s * pace() * dt; b.y = bed(v, b.x, b.lane);
        if (b.x > v.W + 8) b.state = 'off';
      } else {
        // up inside the glass, then over to its place on the shelf
        const up = smooth(b.age, 0, 0.55), over = smooth(b.age, 0.42, 1.05);
        const riseX = lerp(b.fx, v.gx, smooth(b.age, 0, 0.25)), riseY = lerp(b.fy, v.top - 14, up);
        b.x = lerp(riseX, b.slot.x, over); b.y = lerp(riseY, b.slot.y, over) - Math.sin(over * Math.PI) * 10;
        if (b.age >= 1.05) land(b);
      }
    }
    draw();
  }

  /* ---------- size ---------- */

  let shown = slots.length;
  function count() { // a dot for every 62 square pixels, a few less than that on a large screen
    const was = v.N, room = (v.W * (v.H - v.top)) / 62;
    v.N = Math.round(share * (painter?.most === FEW ? Math.min(FEW, room * 0.55) : Math.min(MANY, room, Math.max(9000, room * 0.81))));
    while (made < v.N) make(made++);
    for (let i = was; i < v.N; i++) flow[i * 2 + 1] = flow[i * 2] * (v.W + 40) - 20 > v.gx ? 1 : 0; // new ones look as if they had been here all the time
  }
  function measure() {
    const old = v.W;
    const fit = fitCanvas(canvas, 2);
    v.W = fit.w; v.H = fit.h; v.dpr = fit.dpr;
    box = null;
    v.top = gate.offsetTop; v.R = gate.offsetWidth / 2;
    shown = slots.filter((s) => s.li.offsetParent).length || 1;
    nextSlot %= shown;
    const o = el.getBoundingClientRect();
    for (const s of slots) { const r = s.li.getBoundingClientRect(); s.x = r.left - o.left + 5; s.y = r.top - o.top + r.height / 2; }
    v.gx = old ? (v.gx / old) * v.W : v.W * HOME;
    want = hands ? clamp(want, 0, v.W) : v.W * HOME;
    count();
    place();
  }

  measure();
  requestAnimationFrame(measure);
  onSize(el, () => { measure(); if (!draw() && still) requestDraw(); }); // a canvas that changes its size is empty
  new IntersectionObserver((es) => {
    clearTimeout(away);
    if (!es[es.length - 1].isIntersecting) away = setTimeout(leave, 4000);
    else if (!painter) { tries = 0; start(); }
  }, { rootMargin: '120% 0px' }).observe(el);

  if (still) {
    // Calm version: the river stands still and six wrong ones wait in it. More turn up when they are gone.
    const refill = () => {
      for (let i = 0; i < 6; i++) release(v.W * lerp(0.06, 0.56, (i + luck() * 0.7) / 6)); // all of them in front of the gate
      for (const b of bad) if (b.state === 'flow') { b.age = 9; b.y = bed(v, b.x, b.lane); }
    };
    const empty = () => !bad.some((b) => b.state === 'flow');
    refill();
    el.addEventListener('pointermove', () => { if (empty()) setTimeout(() => { if (empty()) { refill(); requestDraw(); } }, 900); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) requestDraw(); });
    return;
  }
  ticker(el, tick);
}
