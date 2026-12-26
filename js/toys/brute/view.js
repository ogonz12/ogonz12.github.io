// Draws the wall. It knows where things are and how they look, not why they move: show.js and wheels.js decide that.
//
// draw() bakes the light again only when something has moved that throws a shadow, then paints one picture in seven or
// eight calls. Nobody calls it while nothing moves.
import { rng } from '../../core.js';
import { openGL, createKit, FULL } from './gl.js';
import { slabShape, wheelShape, boxShape, cardShape } from './shapes.js';
import { createLetters, fontsReady } from './letters.js';
import { SLAB, BOX, CARD, HEIGHT, PART, INSIDE, GLOW, SHADE, SPILL, ROOM, DOORS, UNITS, wheelPlace, wheelLook, lightPass, streakPass } from './look.js';
import { MINE, NAMES, MOST, build, layout, SLIT } from './wall.js';

const EACH = [4, 4, 4, 4, 4];               // numbers per slab: place, size, hole, kind, tint
const WHEEL_ROW = 12;                       // numbers per wheel
export const SMALL = 10;                    // the most wheels a small lock has
export const ROWS = 5;                      // the most rows of wheels in the big one
const ROOM_SIZE = 64, ROOM_SOFT = [0.012, 0.06, 0.13, 0.28, 0.55, 1.0];

export async function createView(canvas, { phone, order }) {
  const gl = openGL(canvas);
  if (!gl) return null;
  const kit = createKit(gl), rough = phone;

  /* ---------- programs: all start compiling at once ---------- */

  const mesh = { slab: slabShape(4), disc: slabShape(9), frame: slabShape(4, true), fine: wheelShape(true), light: wheelShape(false), box: boxShape(), card: cardShape() };
  const plain = { slab: slabShape(2), disc: slabShape(4), frame: slabShape(2, true), wheel: wheelShape(false, 40) }; // for the light, and for what is far behind
  const taps = rough ? 8 : 12, count = order.length + 1;
  const run = {
    high: kit.program('height', SLAB, HEIGHT), highWheel: kit.program('wheel height', wheelPlace(false), HEIGHT), light: kit.program('light', FULL, lightPass(rough ? 44 : 64, rough ? 9 : 12)),
    spill: kit.program('spill', CARD, SPILL), part: kit.program('part', SLAB, PART), wheel: kit.program('wheel', wheelPlace(true, mesh.fine.steps), wheelLook(true, count, taps)),
    small: kit.program('small wheel', wheelPlace(false), wheelLook(false, count, 5)), inside: kit.program('inside', BOX, INSIDE), glow: kit.program('glow', CARD, GLOW), room: kit.program('room', FULL, ROOM),
    shade: kit.program('shade', FULL, SHADE), streak: kit.program('streak', FULL, streakPass(count)),
  };
  await fontsReady();
  const letters = createLetters(kit, order, [MINE, ...NAMES], phone ? 88 : 128);
  for (const p of Object.values(run)) p.ready(UNITS);

  /* ---------- what never changes ---------- */

  const to = kit.target(), room = kit.texture(ROOM_SIZE, ROOM_SIZE, gl.RGBA16F, { mips: ROOM_SOFT.length, kind: gl.TEXTURE_CUBE_MAP });
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  run.room.use();
  ROOM_SOFT.forEach((soft, level) => {
    for (let side = 0; side < 6; side++) {
      to.into(ROOM_SIZE >> level, ROOM_SIZE >> level, room, level, gl.TEXTURE_CUBE_MAP_POSITIVE_X + side);
      gl.uniform1i(run.room.u.uSide, side); gl.uniform1f(run.room.u.uSoft, soft); kit.fill();
    }
  });
  const streak = kit.texture(128, 1, gl.R8);
  letters.atlas.bind(UNITS.uAtlas); to.into(128, 1, streak); run.streak.use(); kit.fill();
  const grain = kit.texture(128, 128, gl.R8, { mips: 8, repeat: true }), dust = new Uint8Array(128 * 128), r = rng(5);
  for (let i = 0; i < dust.length; i++) dust[i] = 128 + 127 * (r() + r() + r() - 1.5) / 1.5;
  grain.bind(0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, 128, gl.RED, gl.UNSIGNED_BYTE, dust); gl.generateMipmap(gl.TEXTURE_2D);

  /* ---------- the things on the wall ---------- */

  const slabs = kit.crowd(mesh.slab, EACH, DOORS * 8 + ROWS), discs = kit.crowd(mesh.disc, EACH, DOORS * 2), frames = kit.crowd(mesh.frame, EACH, DOORS * 2 + ROWS * 2), inner = kit.crowd(plain.slab, EACH, DOORS * 4);
  const big = kit.crowd(mesh.fine, [4, 4, 4], MOST + 2), small = kit.crowd(mesh.light, [4, 4, 4], DOORS * SMALL);
  // the same things once more, plainer, for the light
  const high_ = { slabs: kit.crowd(plain.slab, EACH, 0, slabs), discs: kit.crowd(plain.disc, EACH, 0, discs), frames: kit.crowd(plain.frame, EACH, 0, frames), big: kit.crowd(plain.wheel, [4, 4, 4], 0, big) }, near = { slabs: 0, discs: 0, frames: 0 };
  const boxes = kit.crowd(mesh.box, [4, 4], DOORS), glows = kit.crowd(mesh.card, [4, 4], DOORS + 2);
  const hang = new Float32Array(DOORS * 4), mood = new Float32Array(DOORS * 4), cam = new Float32Array(16), flat = new Float32Array(16), leaf = new Float32Array(DOORS * 8), shut = new Float32Array(DOORS * 4), calm = new Float32Array(DOORS * 4);
  for (let i = 0; i < DOORS; i++) shut[i * 4 + 2] = 1;
  const eye = [0, 0, 2000], map = [1, 1, 0, 0], stat = { calls: 0, triangles: 0, bakes: 0, draws: 0, bytes: 0 };
  let plan = null, part = null, high = null, lit = null, cast = null, depth = null, per = 1, plateRow = 0, wellRow = 0, stale = 2, staleCast = true; // stale: 1 the big door, 2 the whole wall

  const put = (crowd, rows) => { for (const numbers of rows) { crowd.array.set(numbers, crowd.count * crowd.stride); crowd.count++; } };

  // A new size of the window: everything finds its place again. ratio: how many pixels of the canvas a unit gets
  function arrange(W, H, S, ratio, mapRatio) {
    canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
    plan = layout(W, H, S);
    plan.doors.length = Math.min(plan.doors.length, DOORS);
    slabs.count = frames.count = discs.count = inner.count = 0;
    wellRow = slabs.count; slabs.count += ROWS; slabs.array.fill(0, 0, ROWS * slabs.stride);           // the dark behind the wheels of the big lock
    plateRow = frames.count; frames.count += ROWS * 2; frames.array.fill(0, 0, ROWS * 2 * frames.stride); // its plates, and the sea glass around them
    const list = { slab: [], frame: [], disc: [], inner: [] }, into = (rows) => (numbers) => rows.push(numbers);
    build(plan, letters, { slab: into(list.slab), frame: into(list.frame), disc: into(list.disc), inner: into(list.inner) });
    // What stands where the shadow of the big lock can fall goes first: the light is made again there while somebody types
    const { main } = plan, m = plan.phone ? 6 : 8;
    part = { x0: main.x - main.w / 2 - m, x1: main.x + main.w / 2 + (plan.phone ? 40 : m), y0: main.y - main.h / 2 - (plan.phone ? 34 : m), y1: main.y + main.h / 2 + m };
    const close = (n) => n[0] - n[4] < part.x1 && n[0] + n[4] > part.x0 && n[1] - n[5] < part.y1 && n[1] + n[5] > part.y0;
    for (const [crowd, rows, key] of [[slabs, list.slab, 'slabs'], [frames, list.frame, 'frames'], [discs, list.disc, 'discs']]) { put(crowd, rows.filter(close)); near[key] = crowd.count; put(crowd, rows.filter((n) => !close(n))); crowd.send(); }
    put(inner, list.inner); inner.send();
    small.count = big.count = 0;
    plan.doors.forEach((d, i) => { hang.set([d.x - d.w / 2 - SLIT, 6, 1, 0], i * 4); mood.fill(0, i * 4, i * 4 + 4); });

    high?.free(); lit?.free(); cast?.free(); depth?.free();
    const { x0, x1, y0, y1 } = plan.seen, w = Math.round((x1 - x0) * mapRatio), h = Math.round((y1 - y0) * mapRatio);
    per = mapRatio;
    high = kit.texture(w, h, gl.R16F, { mips: Math.min(9, 1 + Math.floor(Math.log2(Math.max(w, h)))) });
    lit = kit.texture(w, h, gl.RG8);
    cast = kit.texture(Math.round((x1 - x0) * 0.6), Math.round((y1 - y0) * 0.6), gl.RGBA8);
    depth = kit.target([w, h]);
    map[0] = 1 / (x1 - x0); map[1] = 1 / (y1 - y0); map[2] = -x0 * map[0]; map[3] = -y0 * map[1];
    flat.fill(0); flat[0] = 2 * map[0]; flat[5] = 2 * map[1]; flat[10] = -1 / 1500; flat[12] = 2 * map[2] - 1; flat[13] = 2 * map[3] - 1; flat[15] = 1;
    stat.bytes = w * h * (2 * 4 / 3 + 2 + 2) + cast.w * cast.h * 4 + letters.atlas.w * letters.atlas.h * 4 / 3 + letters.words.w * letters.words.h * 4 / 3 + ROOM_SIZE ** 2 * 6 * 8 * 4 / 3 + 128 * 128 * 4 / 3;
    stale = 2; staleCast = true;
    return plan;
  }

  // More or fewer pixels for the same wall. The light on it stays as it is.
  function pixels(ratio) { canvas.width = Math.round(plan.W * ratio); canvas.height = Math.round(plan.H * ratio); }

  // The plate around one row of wheels of the big lock, the ring of sea glass around that, and the dark behind.
  function lock(k, { x, y, z, w, h, edge, ring, round }) {
    const bevel = plan.phone ? 1.6 : 2.6, glass = plan.phone ? 3.4 : 5.5, F = frames.array, S = slabs.array;
    const write = (to, at, ...numbers) => { for (let i = 0; i < numbers.length; i++) to[at + i] = numbers[i]; };
    write(F, (plateRow + k * 2) * frames.stride, x, y, z, 14, w / 2, h / 2, round, bevel, w / 2 - edge, h / 2 - edge, 3, bevel * 0.7, 0, 2, 0, 1, 0.80, 0.79, 0.77, 0.3);
    write(F, (plateRow + k * 2 + 1) * frames.stride, x, y, z - glass, 8, w / 2 + ring, h / 2 + ring, round + ring, ring * 0.45, w / 2 - 3, h / 2 - 3, round - 3, 0.1, 0, 7, 0, 0, 0.80, 0.79, 0.77, 0.3);
    write(S, (wellRow + k) * slabs.stride, x, y, z - bevel - 6, 1, w / 2 - edge + 2, h / 2 - edge + 2, 3, 0.1, 0, 0, 0, 0, 0, 10, 0, 0, 0.80, 0.79, 0.77, 0.3);
  }
  function locked(rows) {
    frames.array.fill(0, (plateRow + rows * 2) * frames.stride, (plateRow + ROWS * 2) * frames.stride); slabs.array.fill(0, (wellRow + rows) * slabs.stride, (wellRow + ROWS) * slabs.stride);
    frames.send(); slabs.send(); stale = Math.max(stale, 1);
  }

  function look(view) {
    const { x, y, yaw, pitch, far, zoom, sx, sy } = view, W = plan.W, H = plan.H, ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
    const Z = [sa * cb, sb, ca * cb], X = [ca, 0, -sa], Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
    eye[0] = x + far * Z[0]; eye[1] = y + far * Z[1]; eye[2] = far * Z[2];
    const at = (u) => -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]), near = far * 0.45, end = far * 1.5, A = (end + near) / (near - end), B = 2 * end * near / (near - end);
    const kx = 2 * far * zoom / W, ky = 2 * far * zoom / H, ox = 2 * sx / W - 1, oy = 1 - 2 * sy / H, X3 = at(X), Y3 = at(Y), Z3 = at(Z);
    for (let c = 0; c < 4; c++) {
      const a = c < 3 ? X[c] : X3, b = c < 3 ? Y[c] : Y3, d = c < 3 ? Z[c] : Z3;
      cam[c * 4] = kx * a - ox * d; cam[c * 4 + 1] = ky * b - oy * d; cam[c * 4 + 2] = A * d + (c === 3 ? B : 0); cam[c * 4 + 3] = -d;
    }
  }

  // Where a point of the wall is in the picture, in CSS pixels
  function toScreen(x, y, z = 0) {
    const w = cam[3] * x + cam[7] * y + cam[11] * z + cam[15];
    return [((cam[0] * x + cam[4] * y + cam[8] * z + cam[12]) / w * 0.5 + 0.5) * plan.W, (0.5 - (cam[1] * x + cam[5] * y + cam[9] * z + cam[13]) / w * 0.5) * plan.H];
  }

  const places = (u, m, still) => { gl.uniformMatrix4fv(u.uCam, false, m); if (u.uDoor) gl.uniform4fv(u.uDoor, still ? shut : hang); if (u.uMood) gl.uniform4fv(u.uMood, still ? calm : mood); };
  const paint = (crowd, many = crowd.count) => { if (!many) return; crowd.draw(many); stat.calls++; stat.triangles += many * crowd.triangles; };

  function bake(all) {
    // Only the big lock ever changes its shape, so later on only that part of the map is made again
    if (!all) {
      const x = Math.max(0, Math.floor((part.x0 * map[0] + map[2]) * high.w)), y = Math.max(0, Math.floor((part.y0 * map[1] + map[3]) * high.h));
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, Math.min(high.w, Math.ceil((part.x1 * map[0] + map[2]) * high.w)) - x, Math.min(high.h, Math.ceil((part.y1 * map[1] + map[3]) * high.h)) - y);
    }
    const some = (key) => (all ? { slabs, frames, discs }[key].count : near[key]);
    depth.into(high.w, high.h, high);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
    gl.clearColor(-40, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    places(run.high.use(), flat, true); for (const key of ['slabs', 'frames', 'discs']) paint(high_[key], some(key));
    places(run.highWheel.use(), flat, true); paint(high_.big, big.count); if (all) paint(small);
    high.bind(UNITS.uHigh); gl.generateMipmap(gl.TEXTURE_2D);
    gl.disable(gl.DEPTH_TEST);
    to.into(lit.w, lit.h, lit);
    gl.uniform3f(run.light.use().uGrid, map[0], map[1], per); kit.fill(); stat.calls++;
    gl.disable(gl.SCISSOR_TEST);
    stat.bakes++;
  }

  function bakeCast() {
    let n = 0;
    plan.doors.forEach((d, i) => { if (hang[i * 4 + 3] > 0.002) leaf.set([hang[i * 4], hang[i * 4 + 1], hang[i * 4 + 2], hang[i * 4 + 3], d.y, d.h / 2, d.w, 0], n++ * 8); });
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    to.into(cast.w, cast.h, cast);
    const u = run.shade.use();
    if (n) gl.uniform4fv(u.uLeaf, leaf, 0, n * 8);
    gl.uniform1i(u.uOpen, n); gl.uniform4f(u.uField, 1 / map[0], 1 / map[1], -map[2] / map[0], -map[3] / map[1]); kit.fill(); stat.calls++;
    if (glows.count) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); places(run.spill.use(), flat); paint(glows); gl.disable(gl.BLEND); }
  }

  function draw({ time = 0, sun = 1, patch = [0, 0, 700], room: lamp = 1 } = {}) {
    stat.calls = stat.triangles = 0;
    gl.colorMask(true, true, true, true); gl.depthMask(true);
    if (stale) { bake(stale > 1); stale = 0; }
    if (staleCast) { bakeCast(); staleCast = false; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
    gl.clearColor(0.1, 0.08, 0.06, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    room.bind(UNITS.uRoom); lit.bind(UNITS.uLight); high.bind(UNITS.uHigh); grain.bind(UNITS.uGrain); letters.atlas.bind(UNITS.uAtlas); letters.table.bind(UNITS.uTable); letters.words.bind(UNITS.uWords); cast.bind(UNITS.uCast); streak.bind(UNITS.uStreak);
    const start = (p) => {
      const u = p.use(); places(u, cam);
      gl.uniform3f(u.uEye, eye[0], eye[1], eye[2]); gl.uniform4f(u.uMap, map[0], map[1], map[2], map[3]);
      gl.uniform4f(u.uDay, patch[0], patch[1], patch[2], sun); gl.uniform3f(u.uTime, plan.W / canvas.width, time, lamp);
    };
    start(run.wheel); paint(big);
    start(run.small); paint(small);
    start(run.part); paint(frames); paint(slabs); paint(discs); if (boxes.count) paint(inner);
    if (boxes.count) { start(run.inside); paint(boxes); }
    if (glows.count) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); gl.depthMask(false);
      places(run.glow.use(), cam); paint(glows);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    stat.draws++;
  }

  return {
    gl, arrange, pixels, lock, locked, look, toScreen, draw, letters, stat, big, small, boxes, glows, hang, mood, WHEEL_ROW,
    get plan() { return plan; },
    get eye() { return eye; },
    // wheels have moved; shadows: their shape has changed too, not only the letters on them
    sendWheels(shadows) { big.send(); if (shadows) stale = Math.max(stale, 1); },
    sendSmall(shadows) { small.send(); if (shadows) stale = 2; },
    sendLights() { boxes.send(); glows.send(); staleCast = true; },
    // a door has moved
    move() { staleCast = true; },
    // waits until everything that was asked for has been painted
    settle() { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
    dispose() { kit.dispose(); if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
