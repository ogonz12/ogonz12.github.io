// The table with the eight coins on it. Knows nothing about the page: coins.js tells it what happened, in pixels
// of the canvas, and calls tick() every frame. It draws only when something has moved, and at rest always with every
// pixel there is. wake() strikes the coins, sleep() gives back what they need, and nothing is drawn in between.
import { clamp, coarse, damp, smooth } from '../core.js';
import { breathe, cost, drained, HALF as THIRTY, inPieces, linked, makePace, makePurse, quiet } from '../city/pace.js';
import { COINS } from './data.js';
import { drawFront, drawBack, EMBLEM } from './art.js';
import { createPress } from './relief.js';
import { createShadow } from './studio.js';
import { coinGeometry, coinMaterial, ENGINES, HALF } from './metal.js';
import { LAYOUTS, stand, createView, fitGroup } from './table.js';
import { createFocus } from './focus.js';
import { createStill, TAKES } from './still.js';
import { createHand } from './hand.js';

const TAU = Math.PI * 2;
const TABLE = 0, HELD = 1;       // render layers
const LIFT = 0.17;               // how far a coin rises when you point at it
const MOST = 28;                 // degrees a standing coin may look away from you: past that its name is hard to read
const PASSING = 0.218;           // the entrance is a swing, and this far into it the coins pass their final place

// Shadow on the table under a standing coin, from the texture studio.js works out.
const FLOOR_VERTEX = `
  varying vec2 vAt; varying float vEdge;
  void main() {
    vAt = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, 0.0, position.y, 1.0);
    vEdge = gl_Position.y / gl_Position.w + 1.0;     // the lens is long, so this hardly bends across a patch
  }`;
const FLOOR_FRAGMENT = `
  varying vec2 vAt; varying float vEdge; uniform sampler2D tShadow; uniform float uYaw, uLift, uStrength, uTone;
  vec4 look(vec2 p) { return texture2D(tShadow, sign(p) * sqrt(min(abs(p) / 2.4, 1.0)) * 0.5 + 0.5); }
  void main() {
    float c = cos(uYaw), s = sin(uYaw), k = clamp(uLift / 0.7, 0.0, 1.0);
    vec4 room = look(vec2(c * vAt.x - s * vAt.y, s * vAt.x + c * vAt.y)), key = look(vAt);
    float dark = 1.0 - (1.0 - 0.62 * mix(room.r, room.b, k)) * (1.0 - 0.36 * mix(key.g, key.a, k));
    dark *= smoothstep(2.4, 1.2, length(vAt)) * smoothstep(0.0, 0.2, vEdge) * uStrength;   // gone before the canvas ends
    vec3 ink = vec3(0.02, 0.09, 0.11);
    gl_FragColor = vec4((uTone > 0.5 ? ink : ink * ink) * dark, dark);
  }`;
// Shadow under the coin in your hand, which can be at any angle: a soft oval.
const HAND_FRAGMENT = `
  varying vec2 vAt; uniform vec2 uSize; uniform float uStrength;
  void main() {
    vec2 p = vAt / uSize, c = vAt / (uSize * vec2(0.8, 0.34));
    float dark = (0.30 * exp(-dot(p, p) * 1.5) + 0.22 * exp(-dot(c, c) * 1.4)) * smoothstep(2.4, 1.5, length(vAt)) * uStrength;
    gl_FragColor = vec4(vec3(0.02, 0.09, 0.11) * dark, dark);
  }`;

// Texture size for a coin that is px pixels wide on the screen.
const textureFor = (px, most) => clamp(Math.ceil((px * 1.5) / 256) * 256, 512, most);
const BACK = 512;                // texture size of a back, while its coin is on the table
const SLOW_MOST = 2.6e6;         // pixels, where there is no graphics chip
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// gl: the canvas's own context. Throws when it cannot do this. calm: reduced motion.
export async function createScene(THREE, canvas, gl, { calm: reduced = false, size, onLand, onRest, onLost, onBack } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.debug.checkShaderErrors = false;                 // that would wait for the graphics driver; wake() asks it when it is done
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // metal.js develops its own picture; and one program serves both screen and blur
  if (!renderer.extensions.has('EXT_color_buffer_half_float') && !renderer.extensions.has('EXT_color_buffer_float')) {
    renderer.dispose();
    throw new Error('This browser cannot strike the coins');
  }
  await breathe();
  const press = createPress(THREE, renderer);
  const shadow = createShadow(THREE, renderer);
  const focus = createFocus(THREE, renderer);
  const still = createStill(THREE, renderer);
  const view = createView(THREE);
  const geometry = await inPieces(coinGeometry(THREE)), reeded = await inPieces(coinGeometry(THREE, true)), patch = new THREE.PlaneGeometry(4.8, 4.8);
  const scene = new THREE.Scene();
  const art = document.createElement('canvas');
  renderer.autoClear = false;

  const over = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const flat = { ...over, side: THREE.DoubleSide, depthTest: false, depthWrite: false, vertexShader: FLOOR_VERTEX };

  const coins = COINS.map((data) => {
    const material = coinMaterial(THREE), u = material.uniforms, none = [0, 0, 0];
    u.uMetal.value.fromArray(data.metal);
    u.uEnamel.value.fromArray(data.enamel || none);
    u.uAccent.value.fromArray(data.accent || none);
    if (data.spot) { u.uSpot.value.fromArray(data.spot[0]); u.uSpotAt.value.fromArray(data.spot, 1); }
    u.uGlazed.value = data.enamel ? 1 : 0;
    u.uMilk.value = data.milk || 0;
    u.uEngine.value.set(ENGINES[data.engine[0]], ...data.engine.slice(1));
    const mesh = new THREE.Mesh(geometry, material);
    const shade = new THREE.Mesh(patch, new THREE.ShaderMaterial({
      ...flat, fragmentShader: FLOOR_FRAGMENT,
      uniforms: { tShadow: { value: shadow.texture }, uYaw: { value: 0 }, uLift: { value: 0 }, uStrength: { value: 1 }, uTone: { value: 1 } },
    }));
    shade.renderOrder = -1;
    mesh.frustumCulled = shade.frustumCulled = false;
    scene.add(shade, mesh);
    return {
      data, mesh, shade, u, s: shade.material.uniforms,
      home: new THREE.Vector3(), at: [0, 0, 0],       // where it stands, and where that is on the canvas
      hover: 0, k: 0, v: 0,                            // pointed at, and picked up, both 0 to 1; how fast it goes up or back
      q: new THREE.Quaternion(), y: 0, turn: [1, 1],   // how it was let go of
      struck: [null, null], fine: [null, null],        // textures: front and back, and larger ones for the hand
      face: 0,                                         // the side that looks at the lens: only that one needs its textures
      intro: 1,
    };
  });
  const handShade = new THREE.Mesh(patch, new THREE.ShaderMaterial({
    ...flat, fragmentShader: HAND_FRAGMENT, uniforms: { uSize: { value: new THREE.Vector2(1, 1) }, uStrength: { value: 0 } },
  }));
  handShade.renderOrder = -1;
  handShade.frustumCulled = false;
  handShade.layers.set(HELD);
  scene.add(handShade);

  const hand = createHand({ onLand });
  let calm = hand.calm = reduced;    // nothing swings: things are where they are going

  let layout = LAYOUTS.wide, W = 1, H = 1, dpr = 1, restSize = 512, handSize = 1024;
  let held = -1, pointed = -1, rested = 0, blur = 0, introAt = -1, force = 2, wasMoving = false;
  let awake = false, visit = 0;  // can it draw, and the number of the last wake()
  const hold = { x: 0, y: 0, r: 100, ceiling: 1.8 };
  const aim = { x: 0, y: 0, on: 0, toX: 0, toY: 0, toOn: 0 };
  const jobs = [];               // textures still to be struck, one blow of the press a frame
  let blow = null;               // the one on the press now
  let takes = 0, late = 0, part = null;         // of the long exposure
  const pace = makePace(), purse = makePurse(gl), touch = coarse();
  const lit = { x: 0, y: 0, on: 0 };            // where the light was in the last picture
  let scaled = 0, drewAt = 0, drew = false;     // pixels per CSS pixel on the canvas now; the last picture, and was it one frame ago?
  let tableMoved = true;                        // since the soft picture of it was taken
  let bent = false;                             // the canvas has another shape than the picture on it
  let asked = size, ample = 1e9;                // what resize() was given last, and how many pixels this machine should manage while things move

  /* ---------- striking ---------- */

  // Hands the press one face. It comes back as a run of small steps; the last one gives the finished textures.
  function* strike(i, back, size) {
    const { data } = coins[i];
    if (back) drawBack(art, size, data); else drawFront(art, size, data);
    yield;
    const form = back ? {} : { emblem: EMBLEM[data.emblem], round: data.shape[0], high: data.shape[1], name: data.short.length > 5 ? 0.0065 : 0.0115 };
    return yield* press.strike(art, size, form, back ? 1 : data.enamel ? 0 : 0.735);
  }
  const dot = (a) => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, a]), 1, 1); t.needsUpdate = true; return t; };
  const blank = { relief: dot(0), look: dot(255) };   // a smooth face, for a back that is still on its way
  function wear(coin) {
    const f = coin.face, t = coin.fine[f] || coin.struck[f] || blank;
    coin.u.tRelief.value = t.relief;
    coin.u.tLook.value = t.look;
  }
  // Replaces one texture of one coin, one step at a time; size 0 just throws it away.
  function* put(i, back, set, size) {
    const c = coins[i], fresh = size ? yield* strike(i, back, size) : null, old = c[set][back];
    c[set][back] = fresh;
    old?.dispose();
    if (back !== c.face) return;                  // nobody sees that side
    wear(c);
    force = Math.max(force, 1);
    tableMoved ||= i !== held;
    wanted[i === held ? 'hand' : 'table']++;
  }
  // The next step of whatever is waiting to be done.
  function work() {
    blow ||= jobs.shift()?.();
    if (blow?.next().done !== false) blow = null;
  }
  // Puts a face on the list, unless the coin has one that is large enough.
  function need(i, back, set, size, still = () => true) {
    const small = () => !(coins[i][set][back]?.size >= size);
    if (small()) jobs.push(function* () { if (small() && still()) yield* put(i, back, set, size); });
  }
  // Large textures for a coin about to be held. The last two coins keep theirs.
  const recent = [];
  function prepare(i) {
    if (!awake) return;
    need(i, 1, 'struck', BACK);
    if (handSize <= Math.min(coins[i].struck[0].size, BACK)) return;
    if (recent.includes(i)) recent.splice(recent.indexOf(i), 1);
    recent.push(i);
    if (recent.length > 2) {
      const old = recent.shift();
      jobs.push(function* () { if (held !== old && !recent.includes(old)) { yield* put(old, 0, 'fine', 0); yield* put(old, 1, 'fine', 0); } });
    }
    for (const back of [0, 1]) need(i, back, 'fine', handSize, () => recent.includes(i));
  }

  /* ---------- layout ---------- */

  // The canvas has fewer pixels while something moves on a machine that is not quick enough. A new size empties it, so a
  // picture has to follow at once.
  function scale(share) {
    const to = dpr * Math.sqrt(share);
    if (to !== scaled) renderer.setDrawingBufferSize(W, H, scaled = to);
    bent = false;
  }

  // w, h, dpr of the canvas; layout is how the coins stand, box where the group goes; hold is where a picked up coin goes, all in CSS pixels
  function resize(next) {
    bent ||= next.w !== W || next.h !== H;
    ({ w: W, h: H, dpr } = next);
    if (pace.slow) dpr = Math.min(dpr, Math.sqrt(SLOW_MOST / (W * H)));
    scaled = 0;
    asked = next;
    Object.assign(hold, next.hold);
    focus.resize(W, H, next.blur);
    focus.veil.fromArray(next.veil);
    layout = LAYOUTS[next.layout];
    view.aim(layout);
    coins.forEach((coin, i) => stand(layout.coins[i], HALF, coin.home, Q, euler));
    fitGroup(view, coins.map((c) => c.home), next.box, W, H);
    let r = 0;
    for (const c of coins) { view.project(c.home, c.at); r = Math.max(r, c.at[2]); }
    restSize = textureFor(r * 2 * dpr, 1024);
    handSize = textureFor(hold.r * 2 * dpr, 1536);
    hold.ceiling = Math.max(0.7, (hold.y / hold.r - 1.12) * 1.12);
    force = 2;
    tableMoved = true;
    laid = ++wanted.table;
    wanted.hand++;
    if (awake) keepUp();
  }
  // A larger window or a sharper screen: the lettering gets the textures it needs.
  function keepUp() {
    for (let i = 0; i < coins.length; i++) { need(i, 0, 'struck', restSize); if (!pace.slow) need(i, 1, 'struck', BACK); }
    if (!pace.slow) pace.size(W * H * dpr * dpr, ample);
  }

  /* ---------- where everything is ---------- */

  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), spin = new THREE.Quaternion(), euler = new THREE.Euler();
  const axis = new THREE.Vector3(), place = [0, 0, 0, 0], normal = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), inverse = new THREE.Matrix4(), turned = new THREE.Matrix3();

  function pose(i) {
    const c = coins[i], { mesh, u, s } = c, [x, z, yaw, lean] = layout.coins[i];
    const near = aim.on * (1 - smooth(blur)), g = c.intro, e = c.k * c.k * c.k * (c.k * (c.k * 6 - 15) + 10);
    // on the table: it turns a little towards the pointer, and stands up to meet it
    place[0] = x; place[1] = z;
    place[2] = (yaw + near * 12 * clamp((aim.x - c.at[0]) / (W * 0.5), -1, 1)) * (1 - 0.4 * c.hover);
    place[3] = lean + near * 6 * clamp((c.at[1] - aim.y) / (H * 0.4), -1, 1) + 8 * c.hover;
    // the entrance: turned the other way at first, it swings through the light and comes to rest. The name on it
    // can be read all the while, so it never looks past MOST.
    if (g < 1) place[2] += (-Math.sign(yaw) * MOST - yaw) * Math.exp(-4.2 * g) * Math.cos(7.2 * g) * (1 - g * g);
    place[2] = clamp(place[2], -MOST, MOST);
    stand(place, HALF, mesh.position, mesh.quaternion, euler);
    const up = c.hover * LIFT;
    mesh.position.y += up;

    s.uYaw.value = (place[2] * Math.PI) / 180;
    s.uLift.value = up + e * 1.6;
    s.uStrength.value = 1 - smooth(c.k, 0, 0.55);

    if (c.k > 0) {
      // in the hand: in front of the lens, at whatever angle the hand has it
      const mine = i === held, y = mine ? hand.y : c.y;
      view.place(hold.x, hold.y, hold.r, P).addScaledVector(view.up, y).addScaledVector(view.back, -y * 0.55);
      if (mine) Q.fromArray(hand.q); else Q.copy(c.q);
      const tx = aim.on * clamp((aim.x - hold.x) / (W * 0.5), -1, 1), ty = aim.on * clamp((hold.y - aim.y) / (H * 0.5), -1, 1);
      spin.setFromEuler(euler.set(-ty * 0.15, tx * 0.2, 0));
      Q.premultiply(spin).premultiply(view.quaternion);
      mesh.position.lerp(P, e);
      mesh.position.y += Math.sin(Math.PI * e) * 0.35;
      mesh.quaternion.slerp(Q, e);
      // and one full turn on the way there and back
      if (e < 1 && !calm) mesh.quaternion.multiply(spin.setFromAxisAngle(Y, TAU * (1 - e)));
    }
    mesh.geometry = c.k > 0 ? reeded : geometry;

    mesh.updateMatrixWorld();
    u.uFrame.value.setFromMatrix4(mesh.matrixWorld);
    inverse.copy(mesh.matrixWorld).invert();
    u.uEye.value.copy(view.position).applyMatrix4(inverse);
    const face = u.uEye.value.z < 0 ? 1 : 0;
    if (face !== c.face) { c.face = face; wear(c); }
    u.uBack.value = face;
    u.uFlip.value = (i === held ? hand.turn : c.turn)[face];
    u.uUp.value.copy(Y).applyMatrix3(turned.copy(u.uFrame.value).transpose());
    u.uHeight.value = mesh.position.y + e * 3;
    c.shade.position.set(x, 0, z);
  }

  function poseHandShade() {
    const c = coins[held], u = handShade.material.uniforms;
    const k = c ? smooth(c.k, 0.45, 1) : 0;
    handShade.visible = k > 0;
    if (!k) return;
    u.uStrength.value = k / (1 + hand.y * 1.3);
    normal.set(0, 0, 1).applyQuaternion(Q.fromArray(hand.q));
    const spread = 1 + hand.y * 0.35;
    u.uSize.value.set((0.42 + 0.62 * Math.sqrt(Math.max(0, 1 - normal.x * normal.x))) * spread, (0.40 + 0.7 * Math.sqrt(Math.max(0, 1 - normal.z * normal.z))) * spread);
    view.place(hold.x, hold.y, hold.r, handShade.position).addScaledVector(view.up, -1.13);
  }

  /* ---------- drawing ---------- */

  // One layer, either developed for the screen or left as light for the blur to work on.
  function pass(layer, tone) {
    for (const c of coins) {
      // On its way up a coin is on both layers for a moment. The one in the hand is there before the one on the table goes:
      // two that fade at the same time let the white shine through.
      const a = layer === TABLE ? 1 - smooth(c.k, 0.2, 0.4) : smooth(c.k, 0.03, 0.2);
      c.mesh.layers.set(layer);
      c.mesh.visible = a > 0;
      c.shade.visible = layer === TABLE && c.s.uStrength.value > 0;
      c.u.uFade.value = a;
      c.u.uTone.value = c.s.uTone.value = tone;
    }
    view.camera.layers.set(layer);
    renderer.render(scene, view.camera);
  }

  function arrange() {
    for (let i = 0; i < coins.length; i++) pose(i);
    poseHandShade();
  }
  function soften() {
    focus.expose(() => pass(TABLE, 0));
    tableMoved = false;
  }

  function draw(target = null) {
    const b = smooth(blur), up = coins.some((c) => c.k > 0.03);
    arrange();
    if (b > 0 && tableMoved) soften();
    renderer.setRenderTarget(target);
    renderer.clear();
    if (b < 1) pass(TABLE, 1);
    if (b > 0) focus.lay(b);
    if (up) { renderer.clearDepth(); pass(HELD, 1); }
  }

  // The part of the canvas a long exposure is worth: the coin in the hand, or else all of them. In pixels from the bottom left.
  function worth() {
    const { width, height } = renderer.domElement, box = [1e9, 1e9, -1e9, -1e9];
    for (const [x, y, r] of held >= 0 ? [[hold.x, hold.y, hold.r * 1.16]] : coins.map((c) => [c.at[0], c.at[1], c.at[2] * 1.3])) {
      box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], y - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], y + r);
    }
    const l = Math.max(0, Math.floor(box[0] * dpr)), t = Math.max(0, Math.floor(box[1] * dpr)), r = Math.min(width, Math.ceil(box[2] * dpr)), b = Math.min(height, Math.ceil(box[3] * dpr));
    return [l, height - b, r - l, b - t];
  }
  // Nothing moves: one more take, and after the last one the average replaces the picture. A slow machine is left in peace.
  function linger(dt) {
    if (takes >= TAKES || blow || jobs.length || introAt >= 0) return false;
    if (scaled < dpr) { scale(1); draw(); return true; }
    if (dt > 0.036 && ++late > 3) { takes = TAKES; still.free(); return false; }
    if (!takes) part = worth();
    still.take(takes++, part, view.camera, draw);
    if (takes === TAKES) { draw(); still.print(part); still.free(); }
    return true;
  }

  // Moves everything on by dt seconds. Returns true if it had to draw.
  function tick(dt) {
    if (!awake) return false;
    if (pace.slow) return rest(dt);
    const now = performance.now(), gap = drew ? now - drewAt : 0;
    let table = false, near = false, settled = true;
    drew = false;

    if ((blow || jobs.length) && !hand.flying && purse.open(now)) purse.pay(work);

    if (introAt >= 0) {
      introAt += dt;
      let left = false;
      for (let i = 0; i < coins.length; i++) {
        coins[i].intro = Math.max(coins[i].intro, clamp((introAt - 0.09 * i) / 1.9));
        if (coins[i].intro < 1) left = true;
      }
      if (!left) introAt = -1;
      table = true;
    }

    for (let i = 0; i < coins.length; i++) {
      const c = coins[i], to = pointed === i && i !== held ? 1 : 0, goal = i === held ? 1 : 0;
      if (Math.abs(to - c.hover) > 4e-3) { c.hover = calm ? to : damp(c.hover, to, 11, dt); table = true; } else c.hover = to;
      if (c.k !== goal) {
        near = true;
        table ||= c.k < 0.56;                          // from there on it leaves nothing on the table, not even its shadow
        const rate = goal ? 1 / 0.95 : -1 / 0.8;
        c.v = c.k > 0 && c.k < 1 ? damp(c.v, rate, 12, dt) : rate;      // called back on its way, it slows down first
        c.k = calm ? goal : clamp(c.k + c.v * dt);
        table ||= c.k < 0.56;
        if (c.k === 0) { c.turn[0] = c.turn[1] = 1; c.y = 0; }
      }
    }
    // Only passing over a coin is no reason to strike new textures for it.
    if (pointed >= 0 && (rested += dt) > 0.12) { prepare(pointed); rested = -1e9; }

    const b = held >= 0 ? 1 : 0;
    if (blur !== b) { blur = calm ? b : clamp(blur + (b ? dt / 0.6 : -dt / 0.7)); near = true; table ||= aim.on > 0.01; }

    if (held >= 0) {
      if (hand.moving()) { hand.step(dt); near = wasMoving = true; }
      else if (wasMoving && !hand.grabbed) { wasMoving = false; onRest?.(hand.side); }
    }

    // The light goes where the pointer is. It counts once it has moved so far that anybody could see it (a coin turns by a
    // thirtieth of a degree), and under a scrolling thumb every second time.
    if (Math.abs(aim.toOn - aim.on) > 2e-3 || (aim.on > 0.01 && Math.hypot(aim.toX - aim.x, aim.toY - aim.y) > 0.4)) {
      const rate = calm ? 60 : 7;
      aim.x = damp(aim.x, aim.toX, rate, dt); aim.y = damp(aim.y, aim.toY, rate, dt); aim.on = damp(aim.on, aim.toOn, 5, dt);
      settled = false;
    }
    const only = !table && !near && !force, way = aim.on * Math.hypot(aim.x - lit.x, aim.y - lit.y) + Math.abs(aim.on - lit.on) * W * 0.5;
    if (way > 2) {
      if (only && touch && now - drewAt < THIRTY) { drew = gap > 0; return false; }
      table ||= blur < 1;
      near ||= held >= 0;
    }

    if (!settled) takes = 0;
    if (!table && !near && !force) return settled && linger(dt);
    takes = late = 0;
    tableMoved ||= table;
    if (pace.frame(gap, only && touch ? 33.3 : 16.7) && pace.slow) { slowDown(); return false; }
    scale(pace.share);
    draw();
    Object.assign(lit, { x: aim.x, y: aim.y, on: aim.on });
    drew = true;
    drewAt = now;
    if (force) force--;
    return true;
  }

  /* ---------- without a graphics chip ---------- */

  // A processor needs half a second or more for a picture of the table. So there nothing moves by itself: the table is drawn
  // once and kept, and a coin that is picked up is simply in the hand. While it turns it has few pixels, and when it stops
  // it is drawn once more with all of them.
  const wanted = { table: 1, hand: 1 }, done = { table: 0, hand: 0 };    // counts up when a picture is out of date; the count it was made for
  let laid = 1;                                   // the count since which everything on the table is where it is now
  const sheets = {};                              // the two pictures, as large as the canvas
  for (const name in wanted) sheets[name] = new THREE.WebGLRenderTarget(4, 4, { samples: 4, resolveDepthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  let onScreen = '', making = 0, testing = false, few = 0.2;             // what the canvas shows; the share of the pixels while a coin turns

  // Draws one of them in strips of about 40 milliseconds, with a pause after each. False when it was overtaken.
  async function make(name) {
    const to = sheets[name], mine = wanted[name], w = Math.floor(W * dpr), h = Math.floor(H * dpr), run = visit;
    const good = () => mine === wanted[name] && run === visit && (held >= 0) === (name === 'hand');   // or the rest of the strips would show something else
    making++;
    to.setSize(w, h);
    to.scissorTest = true;
    for (let y = 0, rows = 32; y < h && good();) {
      if (!purse.open()) { await pause(12); continue; }
      const n = Math.min(rows, h - y);
      to.scissor.set(0, y, w, n);
      const took = await purse.pay(() => draw(to));
      y += n;
      rows = Math.max(8, Math.round(n * clamp(40 / took, 0.3, 4)));
    }
    making--;
    if (!good()) return false;
    done[name] = mine;
    if (onScreen === name) onScreen = '';       // that was the one before
    return true;
  }
  function show(name) {
    scale(1);
    still.show(sheets[name].texture);
    onScreen = name;
  }

  let hurry = false;                              // somebody did something: show it at once, and sharp later
  function rest(dt) {
    const name = held >= 0 ? 'hand' : 'table';
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i], k = i === held ? 1 : 0;
      if (c.k !== k) { c.k = k; tableMoved = hurry = true; }
      if (!k) { c.turn[0] = c.turn[1] = 1; c.y = 0; }
    }
    blur = held >= 0 ? 1 : 0;
    if (held >= 0 && hand.moving()) { hand.step(dt); hurry = wasMoving = true; }
    else if (held >= 0 && wasMoving && !hand.grabbed) { wasMoving = false; onRest?.(hand.side); }
    if (held < 0) hurry = false; else if (hurry) wanted.hand++;
    if (testing) return false;
    // put back: the picture of the table is there at once, and if a coin on it has a new texture by now, the next one follows
    if (name === 'table' && onScreen !== name && done.table >= laid) { show(name); return true; }
    if (!purse.open()) return false;
    if (hurry || bent) {
      hurry = false;
      onScreen = '';
      purse.pay(() => { scale(few); draw(); }).then((took) => { if (took > 70 || took < 35) few = clamp(few * clamp(50 / took, 0.5, 1.5), 0.06, 0.5); });
    } else if (done[name] !== wanted[name]) { if (!making) make(name); }
    else if (onScreen !== name) purse.pay(() => show(name));
    else if (blow || jobs.length) purse.pay(work);
    else if (pace.due(performance.now())) test();
    else return false;
    return true;
  }

  // Times a small picture of the table. A graphics chip needs a millisecond or two for it.
  async function test() {
    testing = true;
    const run = visit, ms = await cost(gl, () => { arrange(); soften(); }, { good: 1.5, batch: 4 });
    testing = false;
    if (run !== visit) return;
    // what a sharp picture of everything would take, and how many pixels go into 14 milliseconds, so that a coin moves smoothly from the start
    const all = ms * 6.25 * dpr * dpr * 0.6;
    ample = W * H * dpr * dpr * (all > 20 ? 14 / all : 1);
    if (pace.result(ms)) pace.slow ? slowDown() : speedUp();
  }
  function slowDown() {
    calm = hand.calm = true;
    introAt = pointed = -1;
    aim.on = aim.toOn = 0;
    onScreen = '';
    for (const c of coins) { c.intro = 1; c.hover = 0; }
    resize(asked);
  }
  function speedUp() {
    calm = hand.calm = reduced;
    resize(asked);
  }

  /* ---------- what the page can do ---------- */

  const api = {
    get held() { return held; },
    get side() { return hand.side; },
    get awake() { return awake; },
    get slow() { return pace.slow; },
    hand, hold, coins, view, renderer, resize, tick,

    // The coin under a pixel, or -1. slop widens the coins for fingers.
    at(x, y, slop = 0) {
      view.ray(x, y, axis);
      let best = -1, first = 1e9;
      for (let i = 0; i < coins.length; i++) {
        const c = coins[i];
        if (i === held || c.k > 0.5) continue;
        normal.set(0, 0, 1).applyQuaternion(c.mesh.quaternion);
        const t = P.subVectors(c.mesh.position, view.position).dot(normal) / axis.dot(normal);
        P.copy(view.position).addScaledVector(axis, t).sub(c.mesh.position);
        if (t > 0 && t < first && P.length() < 1.03 + slop) { best = i; first = t; }
      }
      return best;
    },
    onHeld: (x, y) => held >= 0 && Math.hypot(x - hold.x, y - hold.y) < hold.r * 1.06,

    point(i) { if (i !== pointed) { pointed = i; rested = 0; } },
    aim(x, y) {
      if (aim.on < 0.01 && !aim.toOn) { aim.x = x; aim.y = y; }
      aim.toX = x; aim.toY = y; aim.toOn = 1;
    },
    unaim() { aim.toOn = 0; },

    pick(i) {
      if (i === held) return;
      if (held >= 0) api.put();
      const c = coins[i];
      held = i;
      pointed = -1;
      hand.reset();
      if (c.k > 0) { c.q.toArray(hand.q); hand.turn[1] = c.turn[1]; hand.drag(0, 0); }   // caught on its way back
      wasMoving = false;
      prepare(i);
    },
    put() {
      if (held < 0) return;
      const c = coins[held], over = hand.turn[0] < 0;
      held = -1;
      c.q.fromArray(hand.q);
      c.y = hand.y;
      // If the art on the front ended up upside down in the coin, spin the coin under it: it looks the same,
      // and it will stand on the table the right way up.
      if (over) c.q.multiply(spin.setFromAxisAngle(axis.set(0, 0, 1), Math.PI));
      c.turn[0] = 1;
      c.turn[1] = hand.turn[1] * (over ? -1 : 1);
    },

    grab() { hand.grab(); },
    drag(dx, dy) { hand.drag(dx / hold.r, dy / hold.r); },
    release(vx, vy) { hand.release(vx / hold.r, vy / hold.r); },
    turnOver(direction = 1) {
      if (!calm) { hand.turnOver(direction); return; }
      hand.grab(); hand.drag(Math.PI / 1.15, 0); hand.release(0, 0);
      force = 2; wasMoving = hurry = true;               // it is over at once, so nothing else would draw it or say so
    },
    // speed in pixels a second; the coin never leaves the picture. -> how often a second its faces come round, 0 if it does not fly
    toss(speed = 1700) {
      if (calm) { api.turnOver(); return 0; }
      const v = speed / hold.r;
      hand.toss(Math.min(hold.ceiling, 0.55 + v * 0.13), clamp(v * 0.7, 5, 9));
      return Math.abs(hand.w[0]) / Math.PI;
    },

    // the entrance, once
    enter() {
      if (calm || entered || !awake) return;
      entered = true;
      introAt = coins[0].intro * 1.9;
    },

    // Compiles, strikes and tries everything, in small steps with pauses: it takes a second or so, and the page goes on
    // living. True when open() may be called. Again after sleep(), or when the graphics card was away.
    async wake() {
      const mine = ++visit, gone = () => mine !== visit || gl.isContextLost();
      for (const m of materials) { speck.material = m; renderer.compile(speck, view.camera, scene); await breathe(); }
      await linked(gl, new Set(materials.map((m) => renderer.properties.get(m).currentProgram?.program)));
      if (gone()) return false;
      await through(shadow.bake(), gone);
      for (let i = 0; i < coins.length && !gone(); i++) await through(put(i, 0, 'struck', restSize), gone);
      if (gone()) return false;
      await test();
      if (!pace.slow) {                             // or else a back is struck when its coin is picked up
        for (let i = 0; i < coins.length && !gone(); i++) await through(put(i, 1, 'struck', BACK), gone);
        if (!gone()) await tryAll(gone);
      }
      if (gone()) return false;
      awake = true;
      keepUp();
      return true;
    },
    // Draws the first picture. seen: somebody has been looking at the photo of the coins, so they wake up as they stand in it.
    async open(seen) {
      const run = visit;
      if (!entered) for (const c of coins) c.intro = calm ? 1 : seen ? PASSING : 0;
      if (pace.slow) {
        while (run === visit && !(await make('table'))) await pause(12);
        if (run === visit) show('table');
      } else { scale(pace.share); draw(); }
      await drained(gl);
    },
    // Gives back everything but the shaders.
    sleep() {
      visit++;
      awake = false;
      blow?.return();
      blow = null;
      jobs.length = recent.length = takes = blur = scaled = 0;
      held = pointed = introAt = -1;
      aim.on = aim.toOn = 0;
      force = 2;
      tableMoved = true;
      onScreen = '';
      laid = ++wanted.table;
      wanted.hand++;
      for (const c of coins) {
        c.k = c.hover = 0;
        if (entered) c.intro = 1;
        for (const set of [c.struck, c.fine]) for (const f of [0, 1]) { set[f]?.dispose(); set[f] = null; }
      }
      focus.free();
      still.free();
      for (const name in sheets) sheets[name].dispose();
      renderer.setDrawingBufferSize(1, 1, 1);
    },
  };

  /* ---------- opening the workshop ---------- */

  const speck = new THREE.Mesh(patch);            // something to hand materials to the driver with
  speck.frustumCulled = false;
  const materials = [press, shadow, focus, still].flatMap((it) => it.materials).concat(coins.flatMap((c) => [c.mesh.material, c.shade.material]), handShade.material);
  let entered = false, many = 1;                  // blows of the press at once, for a quick card

  // Strikes one face. The card gets the next blow when it has done the last, and a slow card gets a pause as well: the page
  // can be scrolled all the while.
  async function through(steps, gone) {
    for (let done = false; !done;) {
      for (let n = 0; n < many && !done; n++) { done = steps.next().done; await breathe(); }
      const from = performance.now();
      await drained(gl);
      if (gone()) { steps.return(); return; }
      const took = performance.now() - from;
      many = took < 9 ? Math.min(6, many + 1) : took > 24 ? 1 : many;
      if (took > 24) await pause(quiet(1000) ? took : took * 2);
    }
  }
  // Uses everything once, unseen, so that the first coin anyone picks up does not have to wait for it.
  async function tryAll(gone) {
    const tiny = new THREE.WebGLRenderTarget(8, 8);
    const looks = [
      () => { scale(pace.share); renderer.setRenderTarget(null); focus.lay(0); handShade.visible = true; handShade.material.uniforms.uStrength.value = 0; pass(HELD, 1); },
      () => { speck.geometry = reeded; speck.material = coins[0].mesh.material; renderer.setRenderTarget(tiny); view.camera.layers.set(TABLE); renderer.render(speck, view.camera); renderer.setRenderTarget(null); },
      () => { still.take(0, [0, 0, 8, 8], view.camera, draw); still.print([0, 0, 0, 0]); still.free(); },
    ];
    for (const look of looks) {
      look();
      await drained(gl);
      if (gone()) break;
    }
    speck.geometry = patch;
    tiny.dispose();
  }

  canvas.addEventListener('webglcontextlost', () => { onLost?.(); api.sleep(); });
  canvas.addEventListener('webglcontextrestored', () => { renderer.setClearColor(0x000000, 0); onBack?.(); });
  resize(size);
  return api;
}
