// The wall in WebGL: takes the wheels and the doors as they stand, moves the camera, and draws when there is a reason to.
import { clamp } from '../../core.js';
import { createView, SMALL } from './view.js';
import { WHEEL } from './shapes.js';
import { SLIT, faceOf, farOf, inside, scaleOf, wheelsIn } from './wall.js';

const SLOW = 36, WINDOW = 36, STEPS = [1, 0.8, 0.64, 0.5]; // ms per picture that are too many, how many we look at, how sharp
const CRAWL = 110;               // ms per picture with which nobody can play

// onslow: this machine paints without a graphics chip, and that is no fun
export async function createScene(root, { order, wheels, doors, reduced, onslow = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'bf-wall'; canvas.setAttribute('aria-hidden', 'true');
  const phone = Math.min(innerWidth, innerHeight) < 600, view = await createView(canvas, { phone, order });
  if (!view) return null;

  let plan = null, W = 0, H = 0, S = 1; // W and H in units, S: pixels per unit
  let fit = null, R = 0, wide = 0, open = WHEEL.open, edge = 0, first = true, dirty = true, rows = 0, many = 0;
  let sea = 0, seaTo = 0, seaSpeed = 6, time = 0, awake = 0, shake = 0;
  const cam = { yaw: 0.075, pitch: 0.035, x: 0, y: 0, zoom: 1, sy: 0 }, goal = { ...cam }, base = { yaw: 0.075, pitch: 0.035 }, point = { x: 0, y: 0, tx: 0, ty: 0 };
  const pace = { sum: 0, n: 0, step: 0, before: 0, tries: 0, skip: 0 };
  let fine = false, soon = 0; // fine: a machine that is slow shows the wall as sharp as any other, because nothing moves

  const dots = (step) => Math.min(devicePixelRatio || 1, 2, Math.sqrt((phone ? 1.9e6 : 5.2e6) / (W * H * S * S))) * STEPS[step] * S; // pixels per unit
  function size() {
    plan = view.arrange(W, H, S, dots(pace.step), (phone ? 1.3 : Math.min(1.25, Math.sqrt(2.9e6 / (W * H)))) * (pace.step > 1 ? 0.7 : 1));
    fine = false;
    doors.size(plan.doors.length); fit = null; dirty = true;
    letters.clear(); small(true); lights();
  }

  // The letters of the word that the small locks are given
  const letters = new Map(), spot = (c) => { if (!letters.has(c)) letters.set(c, view.letters.find(c)); return letters.get(c); };

  /* ---------- the big lock ---------- */

  const off = () => Math.abs(fit.R - R) > 0.05 || Math.abs(fit.w - wide) > 0.03 || Math.abs(fit.open - open) > 0.002 || Math.abs(fit.edge - edge) > 0.03;
  function big(dt, shape) {
    const main = plan.main, { area, edge: rim } = inside(main, plan.phone), n = Math.max(1, wheels.length), gap = plan.phone ? 7 : 9, ring = plan.phone ? 3 : 5;
    if (!fit || fit.count !== n) { fit = wheelsIn(n, area.x1 - area.x0 - 2 * ring - 2, area.h - 2 * ring, rim, gap); fit.count = n; shape = true; }
    if (first) { open = fit.open; edge = fit.edge; }
    const k = first || reduced ? 1 : 1 - Math.exp(-dt * Math.max(13, wheels.soon - 2));
    if (off()) { R += (fit.R - R) * k; wide += (fit.w - wide) * k; open += (fit.open - open) * k; edge += (fit.edge - edge) * k; shape = true; if (!off()) { R = fit.R; wide = fit.w; open = fit.open; edge = fit.edge; } }
    first = false;
    const stack = fit.rows.length, tall = (area.h - 2 * ring - (stack - 1) * gap) / stack;
    R = Math.min(R, (tall - 2 * edge) / 2 / Math.sin(open) - 1.5); // a second row comes at once: both have to fit into the door from the first picture on
    const cx = (area.x0 + area.x1) / 2, face = faceOf(main, plan.phone), up = plan.phone ? 6 : 10, high = 2 * (R * Math.sin(open) + 1.5 + edge), A = view.big.array;
    const cell = R * Math.PI / 4, slim = clamp(wide / (R * 0.88), 0.62, 1), band = wide - 2 * (WHEEL.rim + WHEEL.step) * R * slim, letter = clamp(band / (0.66 * cell), 0.6, 1);
    const room = area.x1 - area.x0 - 2 * ring - 2 - 2 * edge;
    let i = 0, at = 0;
    for (let r = 0; r < fit.rows.length; r++) {
      // wheels that are leaving stay in their row until they are gone
      let end = i, left = fit.rows[r]; while (end < wheels.all.length && (left > 0 || wheels.all[end].gone || r === fit.rows.length - 1)) { if (!wheels.all[end].gone) left--; end++; }
      let sum = 0; for (let j = i; j < end; j++) sum += wheels.all[j].wide;
      const each = Math.min(wide, room / sum); sum *= each; // while some of them leave the others wait for their room, or the lock would burst out of its door
      const y = area.y + (fit.rows.length * high + (fit.rows.length - 1) * gap) / 2 - high / 2 - r * (high + gap), z = face + 0.6 - R * Math.cos(open);
      if (shape) view.lock(r, { x: cx, y, z: face + up, w: Math.max(sum, wide * 0.5) + 2 * edge, h: high, edge, ring, round: plan.phone ? 7 : 10 });
      let x = cx - sum / 2;
      for (; i < end; i++) {
        const w = wheels.all[i], ww = w.wide * each, [, other] = w.char ? spot(w.char) : [0, 0], k12 = at++ * 12, rise = 1 - (1 - w.wide) * (1 - w.wide);
        A[k12] = x + ww / 2; A[k12 + 1] = y; A[k12 + 2] = z - (1 - rise) * R * 0.52; A[k12 + 3] = R;
        A[k12 + 4] = Math.max(1, ww * 0.985); A[k12 + 5] = w.from; A[k12 + 6] = w.p; A[k12 + 7] = other;
        A[k12 + 8] = w.ink; A[k12 + 9] = 0; A[k12 + 10] = letter; A[k12 + 11] = open;
        x += ww;
      }
    }
    view.big.count = at;
    if (shape) { view.locked(fit.rows.length); rows = fit.rows.length; }
    view.sendWheels(shape);
  }

  /* ---------- the small ones ---------- */

  function small(all) {
    const word = [...doors.word], n = clamp(word.length, 8, SMALL), B = view.small.array;
    let c = 0;
    if (n !== many) { many = n; all = true; }
    plan.doors.forEach((d, i) => {
      if (d.main) return;
      const s = doors.all[i];
      if (all || s.dial !== s.dialFrom || s.was || s.dirty) {
        const L = inside(d, plan.phone).lock, e = L.edge, r = (L.h - 2 * e) / 2 / Math.sin(WHEEL.open) - 0.8, ww = (L.w - 2 * e) / n, cell = r * Math.PI / 4, size = clamp((ww - 0.27 * r) / (0.6 * cell), 0.55, 1);
        for (let j = 0; j < n; j++) {
          const k = (c + j) * 12, char = word[j], [at, other] = char ? spot(char) : [0, 0], [from, to] = doors.dialed(s, j, at, wheels.N);
          B[k] = d.x + L.x - L.w / 2 + e + (j + 0.5) * ww; B[k + 1] = d.y + L.y; B[k + 2] = faceOf(d, plan.phone) + 0.4 - r * Math.cos(WHEEL.open); B[k + 3] = r;
          B[k + 4] = ww * 0.94; B[k + 5] = from; B[k + 6] = to; B[k + 7] = s.dial > 0.5 ? other : 0; B[k + 8] = s.dial > 0.55 ? 1 : 0; B[k + 9] = i; B[k + 10] = size; B[k + 11] = WHEEL.open;
        }
        s.dirty = s.was;
      }
      c += n;
    });
    view.small.count = c; view.sendSmall(all);
  }

  /* ---------- doors, and the light that comes out of them ---------- */

  function lights() {
    let b = 0, g = 0;
    plan.doors.forEach((d, i) => {
      const s = doors.all[i], k = i * 4, open = clamp(s.a / 0.22, 0, 1);
      view.hang[k] = d.x - d.w / 2 - SLIT; view.hang[k + 1] = faceOf(d, plan.phone) * 0.6; view.hang[k + 2] = Math.cos(s.a); view.hang[k + 3] = Math.sin(s.a);
      view.mood[k] = s.latch; view.mood[k + 1] = Math.max(s.red, s.heat); view.mood[k + 2] = d.main ? sea : 0; view.mood[k + 3] = open;
      if (s.a > 0.002) {
        const B = view.boxes.array, G = view.glows.array, o = b++ * 8, q = g++ * 8, free = clamp(1 - Math.cos(s.a) + 0.14, 0, 1);
        B[o] = d.x; B[o + 1] = d.y; B[o + 2] = d.w / 2 + SLIT + 1.2; B[o + 3] = d.h / 2 + SLIT + 1.2; B[o + 4] = 0; B[o + 5] = d.main ? 150 : 90; B[o + 6] = i; B[o + 7] = 0.5;
        // the light sits where the door leaves the box open
        G[q] = d.x + d.w * (0.5 - free / 2); G[q + 1] = d.y; G[q + 2] = d.w * free * 0.40; G[q + 3] = d.h * 0.36; G[q + 4] = 6; G[q + 5] = s.red * open * 0.40; G[q + 6] = 0; G[q + 7] = d.main ? 210 : 110;
      }
    });
    const heat = doors.all[0].heat * clamp(1 - doors.all[0].a * 8, 0, 1);
    if (sea > 0.004 || heat > 0.004) {
      const { area } = inside(plan.main, plan.phone), G = view.glows.array, q = g++ * 8, sum = Math.max(...fit?.rows ?? [1]) * wide;
      G[q] = (area.x0 + area.x1) / 2; G[q + 1] = area.y; G[q + 2] = sum / 2 + 18; G[q + 3] = area.h / 2 - 2; G[q + 4] = faceOf(plan.main, plan.phone) + 11; G[q + 5] = heat * -0.36; G[q + 6] = sea * 0.42; G[q + 7] = plan.phone ? 52 : 96;
    }
    view.boxes.count = b; view.glows.count = g; view.sendLights();
  }

  /* ---------- the camera ---------- */

  function look(dt, busy = false) {
    const k = reduced ? 1 : 1 - Math.exp(-dt * 3.4);
    for (const key in cam) { const d = goal[key] - cam[key]; if (d) { cam[key] = Math.abs(d) < (key === 'sy' || key === 'x' || key === 'y' ? 0.05 : 0.00005) ? goal[key] : cam[key] + d * (key === 'sy' && !reduced ? 1 - Math.exp(-dt * 11) : k); busy = true; } }
    for (const [a, b] of [['x', 'tx'], ['y', 'ty']]) { const d = point[b] - point[a]; if (Math.abs(d) > 0.0008) { point[a] += d * (reduced ? 1 : 1 - Math.exp(-dt * 6)); busy = true; } }
    // it breathes while something goes on, and comes to rest a while after
    awake = Math.max(0, awake - dt);
    const breath = reduced ? 0 : clamp(awake / 2.5, 0, 1); if (breath > 0) busy = true;
    if (shake) { shake = Math.abs(shake) < 0.02 ? 0 : shake * Math.exp(-dt * 7); busy = true; }
    if (!busy) return false;
    const e = breath * breath * (3 - 2 * breath), far = farOf(W, plan.phone);
    view.look({
      x: cam.x + shake * Math.sin(time * 71), y: cam.y + shake * 0.5 * Math.sin(time * 53), far, zoom: cam.zoom, sx: W / 2, sy: plan.y0 + cam.sy,
      yaw: cam.yaw + e * 0.011 * Math.sin(time * 0.62) + point.x * 0.035, pitch: cam.pitch + e * 0.007 * Math.sin(time * 0.47 + 1) - point.y * 0.022,
    });
    follow();
    return true;
  }

  function paint() { dirty = false; view.draw({ time, patch: [W * (plan.phone ? 0.06 : -0.02), 0, Math.max(W * 0.5, plan.phone ? 300 : 460)] }); }

  /* ---------- a sheet of paper from the page, stuck to the wall ---------- */

  let paper = null;
  function follow() {
    if (!paper) return;
    // where its corners are now, and the one projection that takes a flat rectangle there
    const { el, x, y, w, h } = paper, r_ = x + w, b_ = y - h, c = [[x, y], [r_, y], [r_, b_], [x, b_]].map(([a, b]) => view.toScreen(a, b, 14).map((n) => n * S));
    const [p, q, r, s] = c, dx1 = q[0] - r[0], dx2 = s[0] - r[0], dx3 = p[0] - q[0] + r[0] - s[0], dy1 = q[1] - r[1], dy2 = s[1] - r[1], dy3 = p[1] - q[1] + r[1] - s[1], det = dx1 * dy2 - dx2 * dy1 || 1;
    const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
    el.style.transform = `matrix3d(${[(q[0] - p[0] + g * q[0]) / w, (q[1] - p[1] + g * q[1]) / w, 0, g / w, (s[0] - p[0] + k * s[0]) / h, (s[1] - p[1] + k * s[1]) / h, 0, k / h, 0, 0, 1, 0, p[0], p[1], 0, 1].map((n) => n.toFixed(7)).join(',')})`;
  }

  const scene = {
    canvas, view, cam,
    // x and y: its upper left corner on the wall. width: in units, like everything there
    pin(el, x, y, width) {
      if (x === null) { if (paper) { el.style.transform = el.style.width = ''; paper = null; } return; }
      el.style.width = `${Math.round(width)}px`;
      paper = el.hidden ? null : { el, x, y, w: el.offsetWidth, h: el.offsetHeight };
      follow();
    },
    get plan() { return plan; },
    get scale() { return S; },
    get rows() { return rows; },
    arrange(w, h) { const s = scaleOf(w, h); if (w / s === W && h / s === H) return; S = s; W = w / s; H = h / s; size(); first = true; big(0, true); awake = Math.max(awake, 0.4); Object.assign(cam, { x: goal.x, y: goal.y }); look(1, true); },
    // where the camera should go: yaw and pitch on top of its place at rest
    lean({ yaw = 0, pitch = 0, x = 0, y = 0, zoom = 1 } = {}) { Object.assign(goal, { yaw: base.yaw + yaw, pitch: base.pitch + pitch, x, y, zoom }); },
    lift(px) { goal.sy = px; },                              // the keyboard of a phone needs room
    pointer(x, y) { point.tx = x; point.ty = y; },
    wake(seconds) { awake = Math.max(awake, seconds + 2.5); },
    shake(by) { if (!reduced) shake = by; },
    sea(to, speed = 6) { seaTo = to; seaSpeed = speed; },
    // One step in time. Says whether the picture is another one now.
    step(dt) {
      time += dt;
      const w = wheels.step(dt), d = doors.step(dt), move = look(dt);
      const light = sea !== seaTo; if (light) { sea += (seaTo - sea) * (reduced ? 1 : 1 - Math.exp(-dt * seaSpeed)); if (Math.abs(seaTo - sea) < 0.003) sea = seaTo; }
      if (w.moving || w.shape || !fit || fit.count !== Math.max(1, wheels.length) || off() || w.moving !== scene.was) big(dt, w.shape);
      scene.was = w.moving;
      if (d.dialing) small(false);
      if (d.moving || light || (sea && w.shape)) lights();
      if (w.moving || w.shape || d.moving || move || light) dirty = true;
      return dirty;
    },
    draw(at = 0) {
      if (!dirty) { scene.last = 0; return false; }
      clearTimeout(soon);
      if (fine) { fine = false; pace.skip = 2; view.pixels(dots(pace.step)); }
      paint();
      // is it too slow? only pictures that follow one another count
      if (at) {
        const ms = scene.last ? at - scene.last : 0; scene.last = at;
        if (ms > 4) { if (pace.skip) pace.skip--; else { pace.sum += Math.min(ms, 1000); pace.n++; } if (pace.n >= WINDOW || (pace.n > 3 && pace.sum > 1200)) judge(pace.sum / pace.n); }
      }
      return true;
    },
    rest() {
      scene.last = 0; pace.n = pace.sum = 0;
      clearTimeout(soon);
      if (pace.step && !fine) soon = setTimeout(() => { if (dirty || document.hidden) return; fine = true; view.pixels(dots(0)); paint(); }, 400);
    },
    redraw() { dirty = true; },
    destroy() { clearTimeout(soon); view.dispose(); canvas.remove(); },
  };

  // Fewer pixels when it is slow. If that does not help, the pixels were not the reason: back to sharp, and leave it.
  function judge(ms) {
    const last = STEPS.length - 1, sharp = (step) => { pace.step = step; pace.skip = 2; size(); big(0, true); look(0, true); paint(); }; // at once: a new size empties the canvas, and without this the wall is black until the next picture
    pace.n = pace.sum = 0;
    if (ms > CRAWL && (pace.step === last || pace.tries >= 4)) { onslow(); return; }
    if (pace.tries >= 4) return;
    if (pace.before && ms > pace.before * 0.9 && ms < CRAWL && pace.step) { pace.tries = 9; pace.before = 0; sharp(0); return; }
    if (ms > SLOW && pace.step < last) { pace.before = ms; pace.tries++; sharp(ms > CRAWL ? last : pace.step + 1); } else pace.before = 0;
  }

  // Everything that can happen, once, as small as a stamp. A graphics chip makes a program ready when it is first used, and
  // that should not be the moment in which the door springs open.
  function rehearse() {
    W = innerWidth; H = innerHeight; plan = view.arrange(W, H, 1, 0.06, 0.08); doors.size(plan.doors.length);
    const d = doors.all[1]; Object.assign(d, { a: 0.6, red: 1, dial: 0.4 }); wheels.idle('hello'); sea = 0.5; awake = 1;
    small(true); lights(); big(0, true); look(0.01, true); paint();
    view.settle();
    Object.assign(d, { a: 0, red: 0, dial: 0 }); wheels.all.length = sea = awake = time = W = H = 0; fit = null; first = true; letters.clear();
  }
  rehearse();
  root.prepend(canvas);
  return scene;
}
