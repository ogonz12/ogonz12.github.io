// The building: 45 lit rooms with somebody in each of them. Knows how to look at one window or all of them, and what can happen there.
import { h, rng, clamp, lerp, damp } from '../../core.js';
import { openGL } from './gl.js';
import { createMould, STRIDE, cross, unit } from './mesh.js';
import { SHADERS, ROW, TILES } from './looks.js';
import { createPlan, PANE } from './plan.js';
import { createCamera } from './camera.js';
import { furnish } from './rooms.js';
import { buildFront, buildGlass, buildHall, LEAF, SASH } from './front.js';

const TILE = 256, MOST = 64; // shadow map of one room, papers in the air
const light = (hex, k = 1) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2 * k);
const ease = (k) => k * k * (3 - 2 * k);
const VERMILION = [1, 0.17, 0.07];
const SIGN = '700 92px "Mona Sans", system-ui, sans-serif';

// The sky from the first round to the last, and after hours: top, middle, horizon; city lights, stars, where the sun will come up, its glow
const DAY = {
  1: ['#0d3542', '#2d6f7a', '#e0a988', [1, 0.35, 0.2, 0.3], 1.1],
  2: ['#0f3b48', '#357a83', '#ecb18e', [0.95, 0.12, 0.2, 0.4], 1.1],
  3: ['#144451', '#43868c', '#f4b993', [0.85, 0, 0.2, 0.5], 1.1],
  4: ['#1c5662', '#5b999b', '#ffc69c', [0.6, 0, 0.2, 0.7], 1.1],
  5: ['#2a6d79', '#84b7b4', '#ffd6aa', [0.35, 0, 0.2, 0.9], 1.1],
  late: ['#05161d', '#0c313c', '#1f5560', [1, 1, 0.3, 0.05], 1],
};

export async function createHouse({ people, name, still, phone = false, steady = false, onLost }) {
  const canvas = h('canvas', { class: 'phish-view', 'aria-hidden': 'true' }), gpu = openGL(canvas);
  if (!gpu) return null;
  const { gl } = gpu, count = people.length, HALL = count, NONE = count + 1;
  let dead = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!dead) { dead = true; onLost?.(); } });
  const rest = () => new Promise((r) => setTimeout(r)); // lets the page breathe while the rooms are being furnished

  const building = gpu.build(SHADERS);
  const lettering = Promise.race([document.fonts.load(SIGN, name), new Promise((r) => setTimeout(r, 1500))]).catch(() => {}); // the sign is painted with a font of the page

  /* ---------- the rooms: built once ---------- */

  const flat = createPlan(people, true), rooms = [];
  // Twice: with few corners for the whole building, and with many for looking into one room. The second comes while the first is already on show.
  async function furnishAll(fine, each) {
    const m = createMould(fine);
    for (let i = 0; i < count; i++) {
      m.room = i;
      const from = m.indices, info = furnish(m, i, people[i], flat.windows[i].x / flat.width);
      each(i, [from, m.indices], info);
      if (fine || i % 4 === 3) await rest();
      if (dead) return null;
    }
    return load(m.finish());
  }
  const slots = [[0, 3, gl.FLOAT, 0, 0], [1, 3, gl.BYTE, 12, 'unit'], [2, 4, gl.UNSIGNED_BYTE, 16, 'unit'], [3, 4, gl.UNSIGNED_BYTE, 20, 'int'], [4, 2, gl.SHORT, 24, 0]];
  const load = (made) => { const v = gpu.buffer(made.vertices), x = gpu.buffer(made.index, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER), mesh = gpu.mesh([[v, STRIDE, slots]], x); return { vao: mesh.vao, free() { for (const o of [v, x, mesh]) o.free(); } }; };
  const coarse = await furnishAll(false, (i, part, info) => {
    rooms.push({
      i, part, ...info, actor: info.makeActor([0, 0, 0]), hinge: info.side,
      power: 1, alarm: 0, bad: 0, mail: 0, form: 0, mark: 0, open: 0, flash: 0, glow: 0,
      want: { power: 1, alarm: 0, bad: 0, mail: 0, form: 0, mark: 0, open: 0 }, todo: [], flicker: 0, busy: 2,
    });
  });
  const P = await building;
  await lettering;
  if (dead) return null;
  let sharp = null;

  /* ---------- tables, textures ---------- */

  const table = gpu.table(ROW, count + 2), bones = gpu.table((SASH + 1) * 3, count + 2), shade = gpu.shadows(TILE * TILES, TILE * TILES);
  const noise = gpu.picture(grain(), 256, 256, true), sign = gpu.picture(letters(name), 0, 0);
  const paper = (() => { const g = [], N = 8; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (a, b) => g.push((a / N) * 2 - 1, (b / N) * 2 - 1); q(i, j); q(i + 1, j); q(i + 1, j + 1); q(i, j); q(i + 1, j + 1); q(i, j + 1); } return new Float32Array(g); })();
  const flying = new Float32Array(MOST * 8), flyBuffer = gpu.buffer(flying, gl.DYNAMIC_DRAW), paperMesh = gpu.mesh([[gpu.buffer(paper), 8, [[0, 2, gl.FLOAT, 0, 0]]], [flyBuffer, 32, [[1, 4, gl.FLOAT, 0, 0], [2, 4, gl.FLOAT, 16, 0]], true]]);

  let plan = null, front = null, hall = null, fresh = true, size = [1, 1], targets = null, scale = 1, box = { x: 0, y: 0, w: 1, h: 1 };
  function lay(tall) {
    plan = createPlan(people, tall);
    front?.free();
    const f = createMould();
    f.room = HALL;
    const inside = buildHall(f, plan), hallEnd = f.indices;
    buildFront(f, plan, rooms.map((o) => o.hinge), HALL, NONE);
    const frontEnd = f.indices;
    buildGlass(f, plan, rooms.map((o) => o.hinge), HALL);
    front = Object.assign(load(f.finish()), { hall: [0, hallEnd], front: [hallEnd, frontEnd], glass: [frontEnd, f.indices] });
    hall = inside;
    for (const o of rooms) { const w = plan.windows[o.i]; o.x = w.x; o.y = w.y - PANE.h / 2 - PANE.sill; }
    fresh = true;
    settle();
  }

  /* ---------- numbers for the shaders ---------- */

  // What stays as it is for as long as the building has this shape
  function settle() {
    const d = table.data, put = (row, k, x, y, z, w) => { const q = (row * ROW + k) * 4; d[q] = x; d[q + 1] = y; d[q + 2] = z; d[q + 3] = w; };
    for (const { i, x, y, lamp, screen, wall } of rooms) {
      const F = unit([0, 1, 2].map((q) => lamp.look[q] - lamp.at[q])), R = unit(cross(F, Math.abs(F[1]) > 0.96 ? [0, 0, -1] : [0, 1, 0])), c = lamp.color, paint = light(wall);
      put(i, 0, x + lamp.at[0], y + lamp.at[1], lamp.at[2], lamp.power);
      put(i, 1, ...c, 1);
      put(i, 2, ...c.map((v, q) => v * (0.13 + 0.45 * paint[q]) * lamp.power), 0);
      put(i, 3, x + screen.at[0], y + screen.at[1], screen.at[2], screen.wide * screen.high);
      put(i, 4, screen.normal[0], 0, screen.normal[2], lamp.soft ?? 1.05);
      put(i, 6, ...F, 0.53);
      put(i, 7, ...R, 0);
      put(i, 9, 0, lamp.down ? 1 : 0, 0, 1);
      put(i, 10, x, y, 1.17, -3.05);
      put(i, 11, 2.12, 1, 0, 0);
    }
    put(HALL, 0, ...hall.lamp, 2.6); put(HALL, 1, 1, 0.8, 0.55, 1); put(HALL, 2, 0.42, 0.33, 0.22, 0); put(HALL, 3, 0, -9, 0, 0); put(HALL, 4, 0, 0, 1, 1.05);
    put(HALL, 6, 0, -1, 0, 0.5); put(HALL, 7, 1, 0, 0, 0); put(HALL, 9, 0, 0, 0, 0.6); put(HALL, 10, 0, 0, hall.half, hall.back); put(HALL, 11, hall.high, 0, 0, 0);
  }
  // What can be different in every picture
  function write() {
    const d = table.data, b = bones.data;
    for (const o of rooms) {
      const at = o.i * ROW * 4, k = o.bad, s = Math.max(o.mail * 0.9, o.form);
      d[at + 7] = o.power * (1 + o.glow * 0.35);
      d[at + 20] = o.mail; d[at + 21] = o.form; d[at + 22] = k;
      d[at + 32] = lerp(0.62 + s * 0.7, 6.5, k); d[at + 33] = lerp(0.86 + s * 0.8, 6.5 * VERMILION[1], k); d[at + 34] = lerp(0.9 + s * 0.8, 6.5 * VERMILION[2], k);
      d[at + 36] = o.alarm; d[at + 38] = clamp(o.mark + o.flash);
      // the part of the window that opens: out to the street, around its outer edge
      const q = (o.i * bones.w + SASH * 3) * 4, a = o.open * 1.15, c = Math.cos(a), n = Math.sin(a), hs = o.hinge, w = plan.windows[o.i];
      b[q] = -hs * c; b[q + 1] = 0; b[q + 2] = -n; b[q + 3] = w.x + hs * (PANE.w / 2 - 0.05);
      b[q + 4] = 0; b[q + 5] = 1; b[q + 6] = 0; b[q + 7] = w.y;
      b[q + 8] = n; b[q + 9] = 0; b[q + 10] = -hs * c; b[q + 11] = -0.2;
      o.actor.write(b, o.i * bones.w * 4);
    }
  }

  /* ---------- the camera ---------- */

  const cam = createCamera(still), eye = { x: 0, y: 0, z: 30 }, lean = { x: 0, y: 0, tx: 0, ty: 0 };
  const sky = { now: null, want: null };
  const paint = (k) => { const [a, b, c, d, e] = DAY[k]; return { top: light(a), mid: light(b), low: light(c), city: [...d], open: e }; };
  function aimEye() {
    const [w, hh] = size, mx = (box.x + box.w / 2 - cam.x) / cam.unit, my = (cam.y - box.y - box.h / 2) / cam.unit;
    eye.z = Math.max(3.4, (1.3 * Math.min(w * 1.1, hh)) / cam.unit);
    eye.x = mx + lean.x * eye.z * 0.17;
    eye.y = my + lean.y * eye.z * 0.1;
  }

  /* ---------- what is in the air ---------- */

  const papers = [];
  // from a place in a room, out through the part of the window that opens, up in the air with all the others, and down to a point of the screen
  function send(i, to, wait, each, n, land) {
    const o = rooms[i], w = plan.windows[i], hs = o.hinge, r = Math.random, desk = o.screen.at;
    papers.push({ i, t: -wait, n, each, land, gone: false, spin: [(r() - 0.5) * 4, (r() - 0.5) * 5, (r() - 0.5) * 6], turn: [(r() - 0.5) * 3, (r() - 0.5) * 3, (r() - 0.5) * 3], long: 1.7 + r() * 0.5, bend: (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.6),
      from: [w.x + hs * 0.8 + (r() - 0.5) * 1.6, w.y + 0.9 + r() * 1.5, 2.2 + r() * 2.2], path: [[o.x + desk[0], o.y + desk[1] + 0.1, desk[2] + 0.3], [w.x + hs * (PANE.w / 2 - LEAF / 2), w.y + (r() - 0.5) * 0.7, 0.15], [0, 0, 0], null], to });
  }
  const spot = (p, k) => { // Catmull-Rom through the four points, the last one follows the camera
    const [a, b, c, d] = p, q = k * 3, s = Math.min(2, Math.floor(q)), t = q - s, at = [a, a, b, c, d, d], P0 = at[s], P1 = at[s + 1], P2 = at[s + 2], P3 = at[s + 3];
    return [0, 1, 2].map((j) => 0.5 * (2 * P1[j] + (P2[j] - P0[j]) * t + (2 * P0[j] - 5 * P1[j] + 4 * P2[j] - P3[j]) * t * t + (3 * P1[j] - P0[j] - 3 * P2[j] + P3[j]) * t * t * t));
  };
  // The point in space that shows at a place of the screen, z meters before the front
  const space = (x, y, z) => { const w = (eye.z - z) / eye.z, qx = (x - cam.x) / cam.unit, qy = (cam.y - y) / cam.unit; return [eye.x + (qx - eye.x) * w, eye.y + (qy - eye.y) * w, z]; };

  /* ---------- one step ---------- */

  let time = 0, looked = -1, turn = 0, stir = 1; // stir: for how long there is something to see
  const was = { x: 0, y: 0 };
  const later = (o, t, fn) => o.todo.push({ t, fn });
  function step(dt) {
    time += dt;
    const calm = still();
    cam.step(dt);
    if (phone && !calm) { lean.tx = Math.sin(time * 0.31) * 0.32; lean.ty = Math.sin(time * 0.23 + 1) * 0.25; }
    lean.x = damp(lean.x, calm ? 0 : lean.tx, 2.6, dt); lean.y = damp(lean.y, calm ? 0 : lean.ty, 2.6, dt);
    aimEye();
    let busy = papers.length > 0 || cam.unit > 110 || Math.abs(cam.x - was.x) + Math.abs(cam.y - was.y) > 0.02 || (!phone && Math.abs(lean.tx - lean.x) + Math.abs(lean.ty - lean.y) > 0.01);
    was.x = cam.x; was.y = cam.y;
    for (const o of rooms) {
      for (let q = 0; q < o.todo.length; q++) { const j = o.todo[q]; if ((j.t -= dt) <= 0) { o.todo.splice(q--, 1); j.fn(); } }
      for (const key in o.want) { o[key] = damp(o[key], o.want[key], calm ? 1e9 : key === 'open' ? 7 : key === 'power' ? 14 : key === 'mark' ? 9 : key === 'alarm' ? 4.5 : 11, dt); busy ||= Math.abs(o[key] - o.want[key]) > 0.01; }
      o.flash = damp(o.flash, 0, 4, dt); o.glow = damp(o.glow, 0, 1.6, dt);
      if (o.flicker > 0) { o.flicker -= dt; o.want.power = o.flicker <= 0 ? 0 : Math.sin(time * 47 + o.i) > 0.1 ? 0.75 : 0.1; }
      o.actor.step(dt, time, calm);
      busy ||= o.todo.length > 0 || o.glow > 0.03 || (o.actor.doing !== '' && o.actor.doing !== 'caught');
    }
    stir = busy ? 0.3 : stir - dt;
    for (let q = papers.length - 1; q >= 0; q--) {
      const p = papers[q], o = rooms[p.i];
      p.t += dt;
      if (p.t < -0.28) continue;
      if (!p.up) { p.up = true; o.want.open = 1; if (o.actor.doing === '') o.actor.act('read'); }
      if (p.t < 0) continue;
      if (!p.gone) { p.gone = true; o.flash = 0.55; o.want.mail = 0; later(o, 0.55, () => { o.want.open = 0; }); if (o.actor.doing === 'read') later(o, 0.2, () => o.actor.act('')); p.each(p.n); }
      if (p.t > p.long) { papers.splice(q, 1); p.land(); }
    }
    if (sky.want) for (const q of ['top', 'mid', 'low', 'city']) for (let j = 0; j < sky.want[q].length; j++) sky.now[q][j] = damp(sky.now[q][j], sky.want[q][j], calm ? 1e9 : 0.9, dt);
  }

  /* ---------- one picture ---------- */

  const inView = [], cast = [];
  const seen = (o) => { const x = cam.x + (o.x - 1.1) * cam.unit, y = cam.y - (o.y + 2.2) * cam.unit; return x < size[0] && x + 2.2 * cam.unit > 0 && y < size[1] && y + 2.2 * cam.unit > 0; };
  function shadowsOf(list) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, shade.fbo);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE);
    P.shadow.use().tex('uRooms', table).tex('uBones', bones);
    gl.bindVertexArray(coarse.vao);
    for (const o of list) {
      const x = (o.i % TILES) * TILE, y = Math.floor(o.i / TILES) * TILE;
      gl.viewport(x, y, TILE, TILE); gl.scissor(x, y, TILE, TILE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, o.part[1] - o.part[0] - 30, gl.UNSIGNED_INT, (o.part[0] + 30) * 4); // without walls, floor and ceiling
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  // since: how long ago the last one was
  function draw(since = 0) {
    if (dead || !plan || size[0] < 2) return;
    const at = performance.now(), gap = since < 0.05 ? since : (at - speed.at) / 1000; // the steps of the game end at 0.05, however long a picture takes
    speed.at = at;
    govern(gap);
    if (!targets) makeTargets();
    write();
    table.send(); bones.send();
    inView.length = 0;
    for (const o of rooms) if (seen(o)) inView.push(o);
    if (fresh) { fresh = false; shadowsOf(rooms); }
    else if (inView.length) { // three rooms in every picture: those where something happens, then the others in turn
      cast.length = 0;
      for (const o of inView) if (o.actor.doing && cast.length < 3) cast.push(o);
      while (cast.length < Math.min(3, inView.length)) { turn = (turn + 1) % inView.length; cast.push(inView[turn]); }
      shadowsOf(cast);
    }

    const [w, hh] = size, t = targets, { now } = sky;
    const dress = (p) => p.use().tex('uRooms', table).tex('uBones', bones).tex('uNoise', noise).tex('uShadows', shade).tex('uBefore', t.scene).tex('uSign', sign).set('uEye', eye.x, eye.y, eye.z, 0).set('uView', (2 * cam.unit) / w, (2 * cam.unit) / hh, (2 * cam.x) / w - 1, 1 - (2 * cam.y) / hh).set('uTime', time)
      .set('uTop', now.top).set('uMid', now.mid).set('uLow', now.low).set('uCity', now.city).set('uDusk', now.mid[0] * 0.7 + 0.01, now.mid[1] * 0.7 + 0.01, now.mid[2] * 0.7 + 0.01, 1);
    t.scene.open();
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(front.vao);
    const part = ([a, b]) => gl.drawElements(gl.TRIANGLES, b - a, gl.UNSIGNED_INT, a * 4);
    const glow = lerp(0.22, 0.09, clamp((cam.unit - 40) / 120));
    dress(P.front).set('uOwn', 0).set('uGlow', glow);
    part(front.front);
    dress(P.rooms).set('uOwn', 0).set('uGlow', glow);
    part(front.hall);
    P.rooms.set('uOwn', 1);
    const close = sharp && cam.unit * scale > 125;
    gl.bindVertexArray((close ? sharp : coarse).vao);
    for (const o of inView) part(close ? o.close : o.part);
    gl.disable(gl.CULL_FACE);
    const n = fly();
    if (n) { dress(P.paper); gl.bindVertexArray(paperMesh.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, paper.length / 2, n); }
    dress(P.back); gpu.fill();
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    dress(P.glass); gl.bindVertexArray(front.vao); part(front.glass);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    t.scene.close();

    let from = t.scene;
    t.down.forEach((d, i) => { gpu.into(d); P.shrink.use().tex('uFrom', from).set('uFirst', i ? 0 : 1); gpu.fill(); from = d; });
    for (let i = t.down.length - 2; i >= 0; i--) { gpu.into(t.up[i]); P.grow.use().tex('uFrom', i === t.down.length - 2 ? t.down[i + 1] : t.up[i + 1]).tex('uAdd', t.down[i]).set('uMix', 0.62); gpu.fill(); }
    gpu.into(null);
    P.finish.use().tex('uFrom', t.scene).tex('uBloom', t.up[0]).set('uGrade', 0.95, 0.34, 1.6 / 255, 0).set('uSeed', still() ? 1 : (time * 60) % 61);
    gpu.fill();
  }

  // where the papers are now, in a form for the graphics card
  function fly() {
    let n = 0;
    for (const p of papers) {
      if (p.t <= 0 || n === MOST) continue;
      const goal = p.path[3] = space(p.to.x, p.to.y, eye.z * 0.36), mid = p.path[2];
      mid[0] = lerp(p.from[0], goal[0], 0.3); mid[1] = lerp(p.from[1], goal[1], 0.22); mid[2] = p.from[2];
      const k = clamp(p.t / p.long), e = k < 0.24 ? k * 1.3 : lerp(0.312, 1, ease((k - 0.24) / 0.76) * 0.7 + ((k - 0.24) / 0.76) * 0.3), at = spot(p.path, e), s = lerp(0.17, 0.4, clamp(k * 1.7)), q = n * 8, quiet = Math.min(1, k * 4) * (1 - 0.85 * ease(clamp((k - 0.5) / 0.45)));
      flying[q] = at[0]; flying[q + 1] = at[1]; flying[q + 2] = at[2]; flying[q + 3] = s;
      for (let j = 0; j < 3; j++) flying[q + 4 + j] = (p.turn[j] + p.spin[j] * p.t) * quiet * 0.7;
      flying[q + 7] = p.bend + Math.sin(p.t * 15 + p.n) * 0.25;
      n++;
    }
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, flyBuffer.id); gl.bufferSubData(gl.ARRAY_BUFFER, 0, flying, 0, n * 8); }
    return n;
  }

  /* ---------- size and speed ---------- */

  const LEVELS = [1, 0.82, 0.68, 0.56]; // parts of the sharpest picture that this screen gets
  const CRAWL = 0.11; // seconds per picture with which nobody can play
  let level = 0, crawls = false;
  const speed = { gaps: [], sum: 0, before: 0, back: 0, wait: 0.3, at: 0, calm: false, locked: false };
  function makeTargets() {
    for (const o of targets ? [targets.scene, ...targets.down, ...targets.up] : []) o.free();
    const [w, hh] = size, dpr = devicePixelRatio || 1, most = phone ? 2.4e6 : dpr > 1.4 ? 3e6 : 3.7e6; // the last one: every pixel of a 2560 x 1440 display
    scale = Math.max(Math.min(dpr, 2, Math.sqrt(most / (w * hh))) * LEVELS[level], Math.min(dpr, 0.66));
    const W = Math.max(2, Math.round(w * scale)), H = Math.max(2, Math.round(hh * scale)), down = [], up = [];
    canvas.width = W; canvas.height = H;
    for (let k = 2; Math.min(W, H) / k > 10 && k <= 64; k *= 2) { down.push(gpu.target(Math.ceil(W / k), Math.ceil(H / k))); up.push(gpu.target(Math.ceil(W / k), Math.ceil(H / k))); }
    targets = { scene: gpu.target(W, H, 4), down, up };
  }
  // Fewer pixels when the pictures come too slowly. 30 a second is fine: some phones never show more to save power.
  // It looks at a good second at a time, and there at the picture in the middle: a single hiccup says nothing.
  // A step that does not make it faster is taken back, and that is the end of it. While the rooms are still being
  // furnished pictures take longer anyway, so it only steps in when nothing moves any more.
  function govern(gap) {
    const s = speed, last = LEVELS.length - 1, calm = stir <= 0;
    if (steady || s.locked) return;
    if (calm !== s.calm) { s.calm = calm; s.before = s.sum = s.gaps.length = 0; } // calm: every other picture is left out on purpose
    if ((s.wait -= gap) > 0) return;
    s.sum += gap;
    if (s.gaps.push(gap) < 4 || s.sum < 1.2) return;
    const mid = s.gaps.sort((a, b) => a - b)[s.gaps.length >> 1], most = sharp ? CRAWL : CRAWL * 2, vain = sharp && s.before > 0 && mid > s.before * 0.9;
    s.before = s.sum = s.gaps.length = 0;
    if (mid > most && (vain || level === last)) { s.locked = crawls = true; return; }
    if (vain) { level = s.back; s.locked = true; }
    else if (mid > (!sharp ? most : calm ? 0.06 : 0.036) && level < last) { s.back = level; s.before = mid; s.wait = 0.3; level = mid > CRAWL ? last : level + 1; } else return;
    if (targets) makeTargets();
  }

  /* ---------- what the game can ask for ---------- */

  const house = {
    el: canvas, kind: 'solid', rooms, cam, eye,
    get plan() { return plan; },
    resize(w, hh, tall) { size = [w, hh]; if (!plan || plan.tall !== tall) lay(tall); if (targets) makeTargets(); },
    view(where, i, k, slow) { box = where; cam.aim(plan, box, i, k, slow); },
    rect: cam.rect, pick: cam.pick, jump: cam.jump,
    lean(x, y) { lean.tx = clamp(x * 2, -1, 1) * 0.5; lean.ty = clamp(-y * 2, -1, 1) * 0.5; },
    mark(i) { for (const o of rooms) o.want.mark = o.i === i ? 1 : 0; },
    look(i) { if (i !== null && i !== looked && rooms[i].alarm < 0.3) rooms[i].actor.act('look'); looked = i ?? -1; },
    read(i) { const o = rooms[i]; o.want.mail = 1; o.actor.act('read'); },
    good(i) { const o = rooms[i]; o.actor.act('glad'); o.glow = 1; later(o, 1.1, () => { o.want.mail = 0; }); },
    // the screen first, then the room
    click(i) { const o = rooms[i]; o.actor.act('press'); o.want.form = 1; later(o, still() ? 0 : 0.36, () => { o.want.bad = 1; o.want.mail = o.want.form = 0; o.actor.act('caught'); }); },
    lose(i) { const o = rooms[i]; o.want.bad = 1; o.want.alarm = 1; o.want.mail = o.want.form = 0; if (still()) o.want.power = 0; else o.flicker = 0.4; if (o.actor.doing !== 'caught') o.actor.act('caught'); },
    restore(i) { const o = rooms[i]; o.todo.length = 0; o.flicker = 0; Object.assign(o.want, { power: 1, alarm: 0, bad: 0, mail: 0, form: 0 }); o.actor.act('glad'); o.glow = 1; },
    // copies come out of these windows one after the other. each(n): one is on its way, done: all of them have landed
    pull(list, to, each, done) { let left = list.length; const land = () => { if (--left === 0) done(); }; list.forEach((i, n) => { if (still()) { each(n); land(); return; } rooms[i].want.mail = 1; send(i, to, 0.3 + (n / list.length) * 1.7, each, n, land); }); },
    takeover() { const from = plan.windows[rooms.findLast?.((o) => o.alarm > 0.5)?.i ?? 0]; for (const o of rooms) { const w = plan.windows[o.i], t = still() ? 0 : Math.hypot(w.x - from.x, w.y - from.y) * 0.11; later(o, t, () => { o.want.bad = 1; o.actor.act('caught'); }); later(o, t + (still() ? 0 : 0.25), () => house.lose(o.i)); } },
    clear() { for (const o of rooms) { o.todo.length = 0; o.flicker = 0; Object.assign(o.want, { power: 1, alarm: 0, bad: 0, mail: 0, form: 0, open: 0 }); if (o.actor.doing === 'caught') o.actor.act(''); } papers.length = 0; },
    day(n) { sky.want = paint(n); sky.now ??= paint(n); },
    // Nothing but people at their desks: half as many pictures are enough for that.
    get calm() { return stir <= 0; },
    // Fewer than ten pictures a second, and fewer pixels did not help
    get crawls() { return crawls; },
    step, draw,
    destroy() { dead = true; papers.length = 0; gpu.dispose(); canvas.width = canvas.height = 1; canvas.remove(); },
  };
  house.day(1);
  house.ready = furnishAll(true, (i, part) => { rooms[i].close = part; }).then((mesh) => { sharp = mesh; });
  return house;
}

// Noise for surfaces: big spots, fine grain, grain of wood
function grain() {
  const n = 256, r = rng(12), out = new Uint8Array(n * n * 4);
  const layer = (cx, cy) => { const g = Float32Array.from({ length: cx * cy }, r); return (x, y) => { const u = (x / n) * cx, v = (y / n) * cy, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j), q = (p, s) => g[(s % cy) * cx + (p % cx)]; return lerp(lerp(q(i, j), q(i + 1, j), a), lerp(q(i, j + 1), q(i + 1, j + 1), a), b); }; };
  const big = [4, 8, 16, 32, 64].map((k) => layer(k, k)), fine = [64, 128].map((k) => layer(k, k)), wood = [[4, 32], [8, 64], [16, 128]].map(([a, b]) => layer(a, b));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    let a = 0, w = 0; big.forEach((f, k) => { const s = 0.55 ** k; a += f(x, y) * s; w += s; });
    out[i] = clamp((a / w - 0.5) * 1.7 + 0.5) * 255;
    out[i + 1] = (fine[0](x, y) * 0.5 + fine[1](x, y) * 0.5) * 255;
    out[i + 2] = clamp((wood[0](x, y) * 0.45 + wood[1](x, y) * 0.35 + wood[2](x, y) * 0.2 - 0.5) * 1.6 + 0.5) * 255;
    out[i + 3] = r() * 255;
  }
  return out;
}
// The name over the door
function letters(name) {
  const c = h('canvas', { width: 1024, height: 104 }), g = c.getContext('2d'), text = name.toUpperCase();
  g.font = SIGN; g.textBaseline = 'alphabetic'; g.fillStyle = '#ffffff';
  const gap = 14, wide = [...text].reduce((a, ch) => a + g.measureText(ch).width + gap, -gap), k = Math.min(1.35, 1000 / wide);
  g.translate(512 - (wide * k) / 2, 88); g.scale(k, 1);
  let x = 0; for (const ch of text) { g.fillText(ch, x, 0); x += g.measureText(ch).width + gap; }
  // textures begin at the bottom
  const f = h('canvas', { width: 1024, height: 104 }), q = f.getContext('2d');
  q.translate(0, 104); q.scale(1, -1); q.drawImage(c, 0, 0);
  return f;
}
