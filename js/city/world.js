// One city, one WebGL context, two pictures of it: dusk (the hero) and the next day's golden hour (the closing section).
// Whoever is on screen claims the canvas with attach() and calls draw() every frame.
//
// Passes: 1. the city from under the water (half size, every second time)  2. the picture  3. glow and dither on top of it
// 4. the picture inside the lens, only as large as the lens  5. on screen: a copy of 3, and the glass where the lens is.
// Whatever moves in the city moves slowly, so 1 to 3 run at most 30 times a second and only 4 and 5 at 60.
// In daylight there is no lens. Without a graphics chip there is no motion either: see develop().
import { clamp, lerp, h, loadThree, rng } from '../core.js';
import { CAP, NAME, SPACE } from '../me.js';
import { buildName, LETTERS, SPLIT } from './letters.js';
import { pieces } from './mesh.js';
import { breathe, cost, drained, inPieces, linked, makePace, makePurse } from './pace.js';
import { buildBoat, buildCity, buildTaxi, buildTrain, buildWheel } from './plan.js';
import * as G from './glsl.js';

const ROW = 900; // the front row stands about this far away
const FAR_NAME = 4200; // the name stands behind everything
const EYE = 9; // metres above the water
const MAGNIFY = 1.6; // how much finer the lens picture is drawn, so it stays sharp when enlarged
const CLEAR = 0x05171c;

// Pixels. More than MOST is not worth the work, except where it means losing the display's own grid (then NATIVE).
// Every visit begins with FIRST and gets the rest as soon as the frames come in time (pace.js).
const MOST = 4e6, NATIVE = 5.2e6, FIRST = 2.1e6;

/* ---------- sky colours: height above the horizon (0) up to the top of the frame (1) ---------- */

const SKIES = [
  [[-0.1, '#ff9a76'], [0, '#ff9a76'], [0.07, '#fba783'], [0.15, '#f3b995'], [0.225, '#e3c4a4'], [0.295, '#b7c1ac'], [0.37, '#7dada7'], [0.44, '#5f9a9b'], [0.56, '#2f727c'], [0.68, '#1a5a68'], [0.78, '#14505f'], [1, '#06222b'], [1.3, '#041a21']],
  [[-0.1, '#9a6f5d'], [0, '#9a6f5d'], [0.06, '#6f6864'], [0.16, '#37545b'], [0.32, '#1b404b'], [0.55, '#0f2f39'], [1, '#05171c'], [1.3, '#05171c']],
  [[-0.1, '#fbd9ae'], [0, '#fbd9ae'], [0.1, '#fbe2bf'], [0.24, '#f3ead2'], [0.42, '#d6ebdf'], [0.66, '#b6e6e0'], [0.9, '#a6e3de'], [1.3, '#a6e3de']],
];

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function oklab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function rgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((c) => toGamma(clamp(c)));
}

/* ---------- small procedural textures ---------- */

function* noisePixels(n) {
  // four octaves of tileable value noise
  const r = rng(41), out = new Float32Array(n * n), data = new Uint8Array(n * n), col = new Uint8Array(n), soft = new Float64Array(n);
  let amp = 1, total = 0;
  for (let cells = 6; cells <= 48; cells *= 2) {
    const grid = Float32Array.from({ length: cells * cells }, () => r());
    for (let x = 0; x < n; x++) { const g = (x / n) * cells, f = g - Math.floor(g); col[x] = Math.floor(g); soft[x] = f * f * (3 - 2 * f); }
    for (let y = 0; y < n; y++) noiseRow(out, y * n, n, grid, cells, col[y] * cells, ((col[y] + 1) % cells) * cells, soft[y], col, soft, amp);
    total += amp;
    amp *= 0.52;
    yield;
  }
  for (let i = 0; i < out.length; i++) data[i] = clamp((out[i] / total - 0.5) * 1.9 + 0.5) * 255;
  return data;
}
function noiseRow(out, i, n, grid, cells, a, b, ky, col, soft, amp) {
  for (let x = 0; x < n; x++, i++) {
    const l = col[x], q = l + 1 < cells ? l + 1 : 0, k = soft[x];
    out[i] += amp * lerp(lerp(grid[a + l], grid[a + q], k), lerp(grid[b + l], grid[b + q], k), ky);
  }
}
function* ripplePixels(n) {
  // slopes of a sum of waves that all fit the tile a whole number of times; mostly rolling towards the viewer
  const r = rng(7), sx = new Float32Array(n * n), sz = new Float32Array(n * n), data = new Uint8Array(n * n * 2);
  const table = Float32Array.from({ length: n }, (_, i) => Math.cos((i / n) * Math.PI * 2)), tx = new Float64Array(n), tz = new Float64Array(n), turn = (v) => ((v % n) + n) % n;
  for (let w = 0; w < 46; w++) {
    const size = 2 + 15 * (w / 46) ** 1.15, dir = (r() + r() + r() - 1.5) * 1.35 + Math.PI / 2;
    const kx = Math.round(Math.cos(dir) * size), kz = Math.round(Math.sin(dir) * size) || 1, k = Math.hypot(kx, kz), a = k ** -0.62, ph = Math.floor(r() * n);
    for (let i = 0; i < n; i++) { const c = table[i] * a; tx[i] = c * (kx / k); tz[i] = c * (kz / k); }
    for (let z = 0; z < n; z++) rippleRow(sx, sz, z * n, n, tx, tz, turn(kz * z + ph), turn(kx));
    yield;
  }
  let m = 0;
  for (let i = 0; i < n * n; i++) m = Math.max(m, Math.abs(sx[i]), Math.abs(sz[i]));
  yield;
  for (let i = 0; i < n * n; i++) { data[i * 2] = 127.5 + (sx[i] / m) * 127; data[i * 2 + 1] = 127.5 + (sz[i] / m) * 127; }
  return data;
}
function rippleRow(sx, sz, i, n, tx, tz, at, step) {
  for (const end = i + n; i < end; i++) {
    sx[i] += tx[at]; sz[i] += tz[at];
    at += step;
    if (at >= n) at -= n;
  }
}

/* ---------- the world ---------- */

let world = null;
export function getWorld() {
  world ??= create().catch((e) => { world = null; throw e; });
  return world;
}

// Long, so it is done in short pieces with a pause between them: the page answers from its first moment.
async function create() {
  if (!window.WebGL2RenderingContext) throw new Error('no WebGL here'); // an iPhone in Lockdown Mode, for one: nothing to load then
  const fonts = document.fonts ? Promise.race([Promise.all([document.fonts.load('600 32px "Mona Sans"'), document.fonts.load('600 32px "Martian Mono"')]), new Promise((ok) => setTimeout(ok, 1500))]).catch(() => {}) : null;
  const THREE = await loadThree();
  await breathe();
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const gl = canvas.getContext('webgl2', { depth: false, stencil: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no WebGL here'); // three.js would write three errors into the console first
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl }), scene = new THREE.Scene(), camera = new THREE.Camera();
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  renderer.debug.checkShaderErrors = false; // that would ask the driver at once and wait for it; ready() asks when it is done
  renderer.setPixelRatio(1);
  renderer.setClearColor(CLEAR, 1);
  await breathe();

  /* uniforms: one shared set, so every pass sees the same time, camera and light */
  const U = {
    uCam: { value: new THREE.Vector3(0, EYE, 0) }, uCrop: { value: new THREE.Vector4() }, uFrame: { value: new THREE.Vector2(1, 1) },
    uFocal: { value: 1 }, uTime: { value: 0 }, uNight: { value: 0 }, uGlow: { value: 0 }, uIntro: { value: 1 }, uStill: { value: 0 }, uBoost: { value: 1 }, uMoon: { value: new THREE.Vector3() },
    uRamp: { value: null }, uNoise: { value: null }, uRipple: { value: null }, uTowers: { value: null },
    uWrong: { value: new THREE.Vector4(-1, 0, 0, 0) },
    uLine: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSplit: { value: SPLIT }, uOn: { value: new Array(LETTERS).fill(1) },
    uMirror: { value: null }, uMirrorCrop: { value: new THREE.Vector4() }, uMirrorPx: { value: new THREE.Vector2() },
    uBoats: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSquash: { value: 1 }, uDeep: { value: 1 },
    uText: { value: null },
    uMain: { value: null }, uTele: { value: null }, uSize: { value: new THREE.Vector2() }, uSpan: { value: new THREE.Vector2() }, uDpr: { value: 1 }, uBloom: { value: 0.3 },
    uLens: { value: new THREE.Vector4() }, uTeleHalf: { value: 1 }, uWarm: { value: 0 }, uBeat: { value: 0 },
  };

  /* materials: dusk, day and telemetry versions of the same shaders. "town" is the city once more: see inSight() */
  const make = (src, kind, o = {}) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: 'precision highp float; precision highp int;\n' + src.vert, fragmentShader: src.frag,
    uniforms: U, defines: kind ? { [kind]: 1 } : {}, ...o,
  });
  const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const backdrop = { depthWrite: false }, flat = { depthTest: false, depthWrite: false };
  const mats = {
    dusk: { town: make(G.CITY, ''), city: make(G.CITY, ''), sky: make(G.SKY, '', backdrop), name: make(G.NAME_SIGN, ''), water: make(G.WATER, ''), lamps: make(G.LAMPS, '', glow) },
    tele: { town: make(G.CITY, 'TELE'), city: make(G.CITY, 'TELE'), sky: make(G.SKY, 'TELE', backdrop), name: make(G.NAME_SIGN, 'TELE'), water: make(G.WATER, 'TELE'), lamps: make(G.LAMPS, 'TELE', glow), labels: make(G.LABELS, '', { transparent: true }) },
    day: { town: make(G.CITY, 'DAY'), city: make(G.CITY, 'DAY'), sky: make(G.SKY, 'DAY', backdrop), water: make(G.WATER, 'DAY') },
  };
  const finalMats = { dusk: make(G.FINAL, '', flat), day: make(G.FINAL, 'DAY', flat) };

  // Hands the shaders of a view to the driver, which works through them in the background. For the hero that happens
  // while the city is being built, which takes about as long.
  const needs = { dusk: [...Object.values(mats.dusk), ...Object.values(mats.tele), finalMats.dusk], day: [...Object.values(mats.day), finalMats.day] };
  const speck = new THREE.Mesh(new THREE.BufferGeometry()), handed = {};
  speck.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const compile = (view) => (handed[view] ??= (async () => {
    for (const m of needs[view]) { speck.material = m; renderer.compile(speck, camera, scene); await breathe(); }
  })());
  compile('dusk');

  const city = await inPieces(buildCity()), parts = await inPieces(pieces(city.mesh));

  /* textures */
  const tex = (data, w, hh, format, type, o = {}) => {
    const t = new THREE.DataTexture(data, w, hh, format, type);
    Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, unpackAlignment: 1, ...o });
    t.needsUpdate = true;
    return t;
  };
  await breathe();
  const tile = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) };

  await breathe();
  const rampData = new Uint16Array(256 * 3 * 4);
  for (const [row, stops] of SKIES.entries()) {
    const lab = stops.map(([at, hex]) => [at, oklab(hex)]);
    for (let i = 0; i < 256; i++) {
      const at = (i / 255) * 1.4 - 0.1;
      let j = 1;
      while (j < lab.length - 1 && lab[j][0] < at) j++;
      const [a0, a] = lab[j - 1], [b0, b] = lab[j], k = clamp((at - a0) / (b0 - a0));
      const c = rgb(a.map((v, n) => lerp(v, b[n], k)));
      for (let n = 0; n < 3; n++) rampData[(row * 256 + i) * 4 + n] = THREE.DataUtils.toHalfFloat(c[n]);
      rampData[(row * 256 + i) * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    await breathe();
  }

  const towerData = new Float32Array(256 * 3 * 4);
  const west = Math.min(...city.towers.map((t) => t.x)), east = Math.max(...city.towers.map((t) => t.x));
  city.towers.forEach((t, i) => {
    const { look } = t, put = (row, v) => towerData.set(v, (row * 256 + i) * 4);
    put(0, [0, 0, clamp((t.x - west) / (east - west) * 1.7 - 0.35), t.seed]);
    put(1, [look.office, look.lit, look.cool, look.bright]);
    put(2, [...look.tint, look.glass]);
  });
  const uTowers = tex(towerData, 256, 3, THREE.RGBAFormat, THREE.FloatType, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  U.uTowers.value = uTowers;
  U.uRamp.value = tex(rampData, 256, 3, THREE.RGBAFormat, THREE.HalfFloatType);
  U.uNoise.value = tex(await inPieces(noisePixels(256)), 256, 256, THREE.RedFormat, THREE.UnsignedByteType, tile);
  U.uRipple.value = tex(await inPieces(ripplePixels(256)), 256, 256, THREE.RGFormat, THREE.UnsignedByteType, tile);
  await breathe();

  /* geometry */
  const geometry = (m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos.done(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.nor.done(), 4, true));
    g.setAttribute('cell', new THREE.BufferAttribute(m.cell.done(), 2));
    g.setAttribute('info', new THREE.BufferAttribute(m.info.done(), 4));
    g.setIndex(new THREE.BufferAttribute(m.idx.done(), 1));
    return g;
  };
  // Drawn in the order they are added: front to back, so hidden pixels cost nothing. See-through things come last by themselves.
  renderer.sortObjects = false;
  // reach: how far a moving thing extends from its middle, in metres. After the last object of a pass nobody needs the depth
  // any more. Saying so before the pass ends saves phones and Macs from writing it out to memory.
  const DEPTH = [gl.DEPTH_ATTACHMENT];
  let last = null;
  const add = (obj, role, reach = 0) => {
    obj.frustumCulled = false;
    Object.assign(obj.userData, { role, reach });
    obj.onAfterRender = () => { if (obj === last) gl.invalidateFramebuffer(gl.FRAMEBUFFER, DEPTH); };
    scene.add(obj);
    return obj;
  };
  const town = add(new THREE.Mesh(geometry(city.mesh)), 'town');
  city.mesh.nor = city.mesh.cell = city.mesh.info = null; // positions stay: hunt.js looks along them
  await breathe();
  const train = add(new THREE.Mesh(geometry(buildTrain())), 'city', 31);
  const boatGeo = geometry(buildBoat()), boats = [0, 1].map(() => add(new THREE.Mesh(boatGeo), 'city', 11));
  const taxiGeo = geometry(buildTaxi()), taxis = [0, 1, 2, 3].map(() => add(new THREE.Mesh(taxiGeo), 'city', 9));
  const wheel = add(new THREE.Mesh(geometry(buildWheel())), 'city', 34);
  wheel.position.set(-272, 37, -866);
  await breathe();
  add(new THREE.Mesh(await inPieces(buildName(THREE))), 'name');
  const bay = new THREE.BufferGeometry();
  bay.setAttribute('position', new THREE.Float32BufferAttribute([-4000, 0, -2, 4000, 0, -2, 4000, 0, -851, -4000, 0, -851], 3));
  bay.setIndex([0, 1, 2, 0, 2, 3]);
  add(new THREE.Mesh(bay), 'water');
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  add(new THREE.Mesh(full), 'sky');

  /* lamps: the still ones, the stars, and a small buffer for everything that moves */
  const r = rng(99), still = city.lamps.map((l) => [l.x, l.y, l.z, l.size, l.tint, l.id, l.phase]);
  for (let i = 0; i < 170; i++) still.push([(r() - 0.5) * 9600, EYE + 1300 + r() * 2700, -9000, 0.5 + r() * r() * 1.1, 3, 0, r()]);
  const points = (list) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((l) => l.slice(0, 3)), 3));
    g.setAttribute('lamp', new THREE.Float32BufferAttribute(list.flatMap((l) => l.slice(3)), 4));
    return g;
  };
  add(new THREE.Points(points(still)), 'lamps');
  const CARS = 26, SPOKES = 30;
  const moving = [];
  for (let i = 0; i < CARS; i++) moving.push([0, 0, 0, 0.85, i % 2 ? 1 : 0, 0, 0.3]);
  for (let i = 0; i < SPOKES; i++) moving.push([0, 0, 0, 0.95, 0, 0, 0.2]);
  for (let i = 0; i < 4; i++) moving.push([0, 0, 0, 1.5, 1, 0, 0.5]);
  for (let i = 0; i < 2; i++) moving.push([0, 0, 0, 0.7, 0, 0, 0.4]);
  const movers = add(new THREE.Points(points(moving)), 'lamps'), movePos = movers.geometry.attributes.position;
  movePos.setUsage(THREE.DynamicDrawUsage);

  /* labels and the rooftop sign, drawn only through the lens */
  const tenants = city.towers.filter((t) => t.layer === 1).sort((a, b) => a.x - b.x);
  tenants.forEach((t, i) => { t.tenant = i + 1; });
  add(new THREE.Mesh(labelGeometry(THREE, tenants, city)), 'labels');
  await fonts;
  await breathe();
  U.uText.value = labelTexture(THREE, tenants.length, tile.anisotropy);

  /* targets. Nothing reads their depth afterwards, so it is not resolved */
  const target = (samples, mips, depthBuffer = true) => new THREE.WebGLRenderTarget(4, 4, { samples, depthBuffer, stencilBuffer: false, resolveDepthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const pictures = () => ({ mirror: target(0, true), main: target(4, true), whole: target(0, false, false) });
  const rt = { ...pictures(), tele: target(4, false) };
  U.uTele.value = rt.tele.texture;
  const finalScene = new THREE.Scene(), finalMesh = new THREE.Mesh(full, finalMats.dusk);
  finalMesh.frustumCulled = false;
  finalScene.add(finalMesh);

  // stale: the next attach() has to frame and size everything again. awake: rt.whole holds a picture for this frame.
  // onScreen: the view whose picture is on the canvas
  const state = { host: null, view: 'dusk', W: 0, H: 0, dpr: 1, q: 1, lost: false, frame: null, clear: null, floor: 0, stale: true, awake: false, onScreen: '' };
  const pace = makePace(), purse = makePurse(gl);

  /* ---------- framing ---------- */

  // Looks through a rectangle of the frame: left, bottom, width, height in frame pixels, drawn into pw x ph device pixels.
  function lookThrough(left, bottom, w, hh, pw, ph) {
    const f = U.uFocal.value, n = 8, z = 14000;
    camera.projectionMatrix.set((2 * f) / w, 0, (2 * left + w) / w, 0, 0, (2 * f) / hh, (2 * bottom + hh) / hh, 0, 0, 0, -(z + n) / (z - n), (-2 * z * n) / (z - n), 0, 0, -1, 0);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    U.uCrop.value.set(left, bottom, w / pw, hh / ph);
  }

  // Works out where the horizon, the name and the towers go for this size of screen.
  function compose(view, W, H, clear, floor) {
    const day = view === 'day', two = W / H < 1.1;
    const F = { W, H, view, two, cx: W / 2, camX: 0, slide: 0, lines: [], letters: [], clear: null };
    if (day) {
      F.S = two ? clamp(H * 0.00172, 1.0, 1.7) : clamp(Math.max(W / 900, H * 0.0016), 0.9, H * 0.0019);
      F.hy = H - clamp(H * 0.155, 96, 180);
      F.camX = two ? 26 : -120;
      if (clear) {
        F.clear = { x0: clear.left - W / 2, x1: clear.right - W / 2, y: Math.max(60, F.hy - clear.bottom) };
        // text across the whole width: a smaller city rather than a sawn-off one
        if (two) F.S = Math.min(F.S, Math.max(0.8, F.clear.y / 185));
      }
    } else {
      const words = Object.values(NAME).map((n) => n.w / 1000), cap = CAP / 1000, TOP = 92, LIFT = 142;
      F.hy = Math.round(Math.min(H * (two ? (W < 560 ? 0.585 : 0.63) : 0.615), floor - (two ? 44 : 60)));
      if (two) {
        // two lines, one above the other
        const k = Math.min((W * (W < 560 ? 0.905 : 0.88)) / words[1], (H * 0.15) / cap), pitch = k * 0.945;
        F.S = clamp((F.hy - TOP - pitch - cap * k) / LIFT, 0.7, Math.min(H * 0.00192, W / 200));
        F.k = k;
        F.lines = [{ x: -(words[0] * k) / 2, y: LIFT * F.S + pitch }, { x: -(words[1] * k) / 2, y: LIFT * F.S }];
      } else {
        // one line across the sky
        const total = words[0] + SPACE / 1000 + words[1], k = Math.min((W * 0.88) / total, (H * 0.17) / cap);
        F.S = clamp((F.hy - TOP - cap * k) / LIFT, 0.7, clamp(Math.max(W / 900, H * 0.0016), 0.9, H * 0.00215));
        F.k = k;
        F.lines = [{ x: (-total * k) / 2, y: LIFT * F.S }, { x: (-total * k) / 2 + (words[0] + SPACE / 1000) * k, y: LIFT * F.S }];
        F.gap = F.lines[1].x - 0.106 * k; // middle of the space between the words
      }
      F.camX = two ? 14 : 0;
      // The moon hangs free between the menu and the name, and beside them where there is no room (css/city.css does the same)
      const r = clamp(F.S * ROW * 0.0062, 7, 13), free = Math.max(F.hy * 0.2, 92), low = Math.min(free, F.hy - F.lines[0].y - cap * F.k - 6 * r), aside = two || (low - r < 80 && W < 1880);
      F.moon = [W * (two ? 0.44 : aside ? 0.47 : 0.335), F.hy - (aside ? free : low), r];
      // how much of each letter's foot may disappear behind a tower before it stops being that letter
      const HIDE = { O: 0.26, r: 0.36, l: 0.34, a: 0.17, n: 0.3, d: 0.2, o: 0.21, G: 0.25, z: 0.09, e: 0.17 };
      Object.values(NAME).forEach((word, i) => {
        for (const l of word.letters) {
          const ln = F.lines[i];
          F.letters.push({ ch: l.ch, x0: ln.x + (l.x / 1000) * F.k, x1: ln.x + ((l.x + l.w) / 1000) * F.k, y: ln.y, cap: CAP / 1000 * F.k, hide: HIDE[l.ch] ?? 0.2 });
        }
      });
    }
    F.f = F.S * ROW;
    settle(F);
    return F;
  }

  // Lowers towers that would cover too much of the name (or, by day, reach into the text).
  function settle(F) {
    const luck = rng(12);
    city.towers.forEach((t, i) => {
      const k = luck();
      if (t.fixed) return;
      const s = F.f / -t.z;
      let dx = 0, down = 0;
      if (t.needle && F.gap != null) dx = F.gap / s - t.x + F.camX;
      const at = (t.x + dx - F.camX) * s;
      for (const top of t.tops) {
        const a = at + top.x0 * s, b = at + top.x1 * s, y = (top.y - EYE) * s;
        for (const l of F.letters) {
          if (b < l.x0 + 1.5 || a > l.x1 - 1.5) continue;
          const share = top.mast ? 0.95 : top.slim ? 0.42 : top.open ? 0.62 : l.hide * (t.hero ? 1.12 : 0.45 + 0.6 * k);
          down = Math.max(down, (y - (l.y + l.cap * share)) / s);
        }
        if (F.clear && b > F.clear.x0 && a < F.clear.x1) down = Math.max(down, (y - (F.clear.y - 6 - 26 * k)) / s);
      }
      t.down = down; t.dx = dx;
      towerData[i * 4] = down;
      towerData[i * 4 + 1] = dx;
    });
    uTowers.needsUpdate = true;
  }

  function applyFrame() {
    const F = state.frame, { W, H, f } = F;
    U.uFocal.value = f;
    U.uCam.value.set(F.camX, EYE, 0); // project() has to be right before the first draw
    U.uFrame.value.set(W / 2, F.hy);
    U.uSize.value.set(W, H);
    U.uSpan.value.set(F.cx, F.hy);
    U.uDeep.value = H - F.hy;
    U.uGlow.value = F.view === 'day' ? W * 0.16 : (24 - F.camX) * F.S;
    if (F.moon) U.uMoon.value.set(...F.moon);
    U.uSquash.value = F.view === 'day' ? 1 : F.two ? 0.72 : 0.7;
    F.lines.forEach((l, i) => {
      const m = FAR_NAME / f;
      U.uLine.value[i].set(l.x * m + F.camX, l.y * m + EYE, F.k * m, FAR_NAME);
    });
    // the mirror picture only covers what the water can show
    F.mirror = { left: -W / 2, bottom: -14, w: W, h: (H - F.hy) / U.uSquash.value + 14 + 0.09 * f * 0.8 };
  }

  function sizeTargets(to) {
    const { W, H, dpr, q, frame: F } = state;
    to.main.setSize(Math.max(2, Math.round(W * dpr * q)), Math.max(2, Math.round(H * dpr * q)));
    to.whole.setSize(Math.round(W * dpr), Math.round(H * dpr));
    to.mirror.setSize(Math.max(2, Math.round((W * dpr * q) / 2)), Math.max(2, Math.round((F.mirror.h * dpr * q) / 2)));
  }
  function use(from) {
    const F = state.frame, { mirror } = from;
    U.uMirror.value = mirror.texture;
    U.uMain.value = from.main.texture;
    U.uMirrorCrop.value.set(F.mirror.left - F.slide, F.mirror.bottom, 1 / F.mirror.w, 1 / F.mirror.h);
    U.uMirrorPx.value.set(F.mirror.w / mirror.width, F.mirror.h / mirror.height);
  }
  /* ---------- moving parts ---------- */

  const TAXI = [
    { y: 118, z: -846, v: 11, from: -520, to: 560, phase: 0.62 }, { y: 141, z: -1000, v: -9, from: -640, to: 640, phase: 0.36 },
    { y: 92, z: -800, v: -13, from: -480, to: 480, phase: 0.2 }, { y: 268, z: -1300, v: 15, from: -900, to: 900, phase: 0.8 },
  ];
  const BOATS = [{ z: -520, v: 4.2, from: -330, to: 330, phase: 0.71 }, { z: -690, v: -3.2, from: -400, to: 400, phase: 0.66 }];
  const wrap = (v) => v - Math.floor(v);

  function animate(time) {
    const p = movePos.array;
    let n = 0;
    const put = (x, y, z) => { p[n++] = x; p[n++] = y; p[n++] = z; };
    const { deck } = city;
    for (let i = 0; i < CARS; i++) {
      const out = i % 2, u = wrap(i * 0.0773 + time * 0.0085 * (1 + (i % 5) * 0.04)), q = deck(out ? u : 1 - u);
      put(q[0] - (out ? 1.5 : 5), q[1] + 1.7, q[2] + 1);
    }
    const spin = time * 0.035;
    wheel.rotation.z = spin;
    for (let i = 0; i < SPOKES; i++) { const a = spin + (i / SPOKES) * Math.PI * 2; put(wheel.position.x + Math.cos(a) * 31, wheel.position.y + Math.sin(a) * 31, wheel.position.z + 2); }
    TAXI.forEach((t, i) => {
      const u = wrap(t.phase + (time * Math.abs(t.v)) / (t.to - t.from)), x = t.v > 0 ? lerp(t.from, t.to, u) : lerp(t.to, t.from, u), y = t.y + Math.sin(time * 0.3 + i * 2) * 1.2;
      taxis[i].position.set(x, y, t.z);
      put(x + Math.sign(t.v) * 3.2, y - 0.4, t.z + 1.4);
    });
    BOATS.forEach((b, i) => {
      const u = wrap(b.phase + (time * Math.abs(b.v)) / (b.to - b.from)), x = b.v > 0 ? lerp(b.from, b.to, u) : lerp(b.to, b.from, u), dir = Math.sign(b.v);
      boats[i].position.set(x, Math.sin(time * 0.9 + i) * 0.12, b.z);
      boats[i].scale.x = dir;
      U.uBoats.value[i].set(x - dir * 9, b.z, dir, 1);
      put(x - dir * 4.2, 7.3, b.z + 1.5);
    });
    movePos.needsUpdate = true;
    const lap = wrap(0.42 + time / 74);
    train.position.set(lerp(-800, 800, lap), city.rail.y, city.rail.z);
  }

  /* ---------- what a picture can see ---------- */

  // The town is one big mesh cut into pieces (mesh.js). One call draws the ranges listed here, which three.js offers
  // for its BatchedMesh; everything it asks of one is set, so it does not look its shader up again every time.
  const ranges = new Int32Array(parts.n), lengths = new Int32Array(parts.n);
  Object.assign(town, { isBatchedMesh: true, colorTexture: null, _colorsTexture: null, _multiDrawInstances: null, _multiDrawStarts: ranges, _multiDrawCounts: lengths, _multiDrawCount: 0 });
  // Firefox draws the ranges one by one. That is fine, and no reason for a warning in the console.
  function hush() {
    const { extensions } = renderer, { get } = extensions;
    extensions.get = (name) => (name === 'WEBGL_multi_draw' && !extensions.has(name) ? null : get(name));
  }
  hush();

  // rect: left, bottom, width, height in frame pixels. Lists the pieces whose box falls into it.
  function inSight(rect, eyeY) {
    const f = U.uFocal.value, camX = U.uCam.value.x, { box } = parts;
    const l = rect[0] - 2, r = rect[0] + rect[2] + 2, b = rect[1] - 2, t = rect[1] + rect[3] + 2;
    let n = 0, end = -1;
    for (let i = 0, j = 0; i < parts.n; i++, j += 6) {
      const tower = city.towers[parts.id[i]], dx = (tower.dx || 0) - camX, dy = -(tower.down || 0) - eyeY;
      const far = f / -box[j + 4], near = f / -box[j + 5]; // frame pixels per metre at the back and at the front of the box
      const x0 = box[j] + dx, x1 = box[j + 1] + dx, y0 = box[j + 2] + dy, y1 = box[j + 3] + dy;
      if (Math.max(x1 * far, x1 * near) < l || Math.min(x0 * far, x0 * near) > r || Math.max(y1 * far, y1 * near) < b || Math.min(y0 * far, y0 * near) > t) continue;
      if (parts.from[i] === end) lengths[n - 1] += parts.count[i];
      else { ranges[n] = parts.from[i] * 4; lengths[n++] = parts.count[i]; } // bytes, and four to an index
      end = parts.from[i] + parts.count[i];
    }
    town._multiDrawCount = n;
  }
  // The same for one of the moving things.
  function sees(rect, { x, y, z }, reach, eyeY) {
    const k = U.uFocal.value / -z, px = (x - U.uCam.value.x) * k, py = (y - eyeY) * k, far = reach * k * 1.1 + 2;
    return px + far > rect[0] && px - far < rect[0] + rect[2] && py + far > rect[1] && py - far < rect[1] + rect[3];
  }

  /* ---------- drawing ---------- */

  let bare = false; // true while taking the still pictures: the same city without the name in its sky
  let mirrorAt = 0, job = 0;
  const kindOf = () => (state.view === 'day' ? 'day' : 'dusk');

  // Draws the city into a target. rect: what the whole target shows. from, rows: only this part of it, in rows of pixels.
  function pass(to, under, kind, eyeY, rect, from = 0, rows = to.height) {
    const part = rows < to.height, k = rect[3] / to.height, see = part ? [rect[0], rect[1] + from * k, rect[2], rows * k] : rect;
    for (const o of scene.children) {
      const { role, reach } = o.userData, m = mats[kind][role];
      o.visible = !!m && !(under && role === 'water') && !(bare && role === 'name') && (!reach || sees(see, o.position, reach, eyeY));
      if (o.visible) last = o;
      if (m) o.material = m;
    }
    inSight(see, eyeY);
    U.uBoost.value = under ? 1.7 : 1;
    camera.position.set(U.uCam.value.x, eyeY, 0);
    lookThrough(rect[0], rect[1], rect[2], rect[3], to.width, to.height);
    onto(to, from, rows);
    renderer.clear();
    renderer.render(scene, camera);
  }
  function onto(to, from, rows) {
    to.scissor.set(0, from, to.width, rows);
    to.scissorTest = rows < to.height;
    renderer.setRenderTarget(to);
    // three.js gives a target with samples a second depth buffer without any, as large as the picture. Nobody uses it.
    const own = renderer.properties.get(to);
    if (!to.samples || !own.__webglDepthbuffer) return;
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, own.__webglFramebuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    gl.deleteRenderbuffer(own.__webglDepthbuffer);
    own.__webglDepthbuffer = undefined;
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, own.__webglMultisampledFramebuffer);
  }

  // The moment that is shown. s: { time, night, intro, on, x, y, still, lens: { x, y, r, k, warm, beat, zoom }, wrong, scene, bare }
  function moment(s) {
    bare = !!s.bare;
    U.uTime.value = s.time;
    U.uNight.value = s.night || 0;
    U.uIntro.value = s.intro ?? 1;
    U.uStill.value = s.still ? 1 : 0;
    if (s.on) for (let i = 0; i < LETTERS; i++) U.uOn.value[i] = s.on[i];
    if (s.wrong) U.uWrong.value.set(s.wrong.tower, s.wrong.col, s.wrong.row, 1); else U.uWrong.value.w = 0;
  }
  function place(s) {
    const F = state.frame, x = s.x || 0;
    U.uCam.value.set(F.camX + x, EYE + (s.y || 0), 0);
    F.slide = (x * F.f) / ROW; // the camera moves sideways while the front row stays put
    animate(s.time);
  }
  const below = (F) => [F.mirror.left - F.slide, F.mirror.bottom, F.mirror.w, F.mirror.h];
  const ahead = (F) => [-F.cx - F.slide, F.hy - F.H, F.W, F.H];

  // Glow and dither, for the whole picture. It is kept, so that a moving lens costs only the pixels around it.
  function finish(to, from = 0, rows = to.height) {
    U.uLens.value.w = 0;
    finalMesh.material = finalMats[kindOf()];
    onto(to, from, rows);
    renderer.render(finalScene, camera);
  }

  // s.scene: false redraws only the lens. The camera then stays where it was, so that both show the same city. s.still:
  // nothing moves by itself, so nothing is drawn unless the city or the lens has changed. Returns true when the canvas
  // shows what was asked for.
  const glass = { x: 0, y: 0, r: 0, k: 0, warm: 0, zoom: 0 }; // the lens on the canvas
  function draw(s) {
    const F = state.frame, kind = kindOf(), fresh = !state.awake;
    if (!F || state.lost) return false;
    if (s.still && !s.scene && !fresh && state.onScreen === state.view && (!s.lens || sameGlass(s.lens))) return true;
    if (pace.slow) return rest(s);
    renderer.info.reset();
    moment(s);
    if (s.scene !== false || fresh) {
      const now = performance.now(), eye = EYE + (s.y || 0);
      place(s);
      // Under ripples nobody can tell whether the reflection is one picture old, so it is drawn every second time.
      if (fresh || U.uIntro.value < 1 || now - mirrorAt > 50) {
        mirrorAt = now;
        pass(rt.mirror, true, kind, -eye, below(F));
      }
      U.uMirrorCrop.value.x = F.mirror.left - F.slide;
      pass(rt.main, false, kind, eye, ahead(F));
      finish(rt.whole);
      state.awake = true;
      s.scene = false;
    }
    show(s.lens);
    return true;
  }

  const sameGlass = (l) => l.x === glass.x && l.y === glass.y && l.r === glass.r && l.k === glass.k && l.warm === glass.warm && l.zoom === glass.zoom;

  // Puts the kept picture on the screen, and the lens on top of it.
  function show(lens) {
    const F = state.frame, { width: w, height: hh } = rt.whole, { state: bound } = renderer;
    const on = state.view !== 'day' && lens && lens.k > 0.001;
    if (on) {
      const half = lens.r + 2, near = half / (lens.zoom || 1), px = Math.min(1200, Math.max(8, Math.round(2 * half * state.dpr * MAGNIFY)));
      rt.tele.setSize(px, px);
      U.uTeleHalf.value = half;
      pass(rt.tele, false, 'tele', U.uCam.value.y, [lens.x - F.cx - F.slide - near, F.hy - lens.y - near, near * 2, near * 2]);
      U.uLens.value.set(lens.x, lens.y, lens.r, lens.k);
      U.uWarm.value = lens.warm || 0;
      U.uBeat.value = lens.beat || 0;
    }
    if (canvas.width !== w || canvas.height !== hh) renderer.setSize(w, hh, false);
    renderer.setRenderTarget(null);
    bound.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.properties.get(rt.whole).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, w, hh, 0, 0, w, hh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    bound.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    state.onScreen = state.view;
    if (lens) for (const k in glass) glass[k] = lens[k];
    if (!on) return;
    // the lens and its shadow, see FINAL in glsl.js
    const k = state.dpr, r = lens.r * 1.42 + 2, x = (lens.x + lens.r * 0.07 - r) * k, y = hh - (lens.y + lens.r * 0.13 + r) * k;
    finalMesh.material = finalMats.dusk;
    renderer.setScissor(Math.floor(x), Math.floor(y), Math.ceil(2 * r * k) + 1, Math.ceil(2 * r * k) + 1);
    renderer.setScissorTest(true);
    renderer.render(finalScene, camera);
    renderer.setScissorTest(false);
  }

  /* ---------- without a graphics chip ---------- */

  // The processor needs a second or two for a picture of the city. So the city is drawn once and then rests, and only the
  // lens moves, when somebody moves it.
  let running = false;
  function rest(s) {
    if (s.scene || !(state.awake || running)) { s.scene = false; develop(s); }
    if (!state.awake || testing || !purse.open()) return false;
    purse.pay(() => { moment(s); show(s.lens); });
    return true;
  }

  // Draws the whole picture in strips of about 40 milliseconds with a pause after each, next to the one that is on the
  // screen, and puts it there when it is done.
  async function develop(s) {
    const mine = ++job, F = state.frame, kind = kindOf(), next = pictures(), gone = () => mine !== job || state.lost;
    running = true;
    state.q = 1;
    sizeTargets(next);
    place(s);
    const strips = async (to, draw) => {
      const { texture } = to, mips = texture.generateMipmaps;
      for (let y = 0, rows = 16; y < to.height;) {
        while (!purse.open()) { await new Promise((go) => setTimeout(go, 12)); if (gone()) return false; }
        const from = y, n = Math.min(rows, to.height - y);
        y += n;
        texture.generateMipmaps = mips && y === to.height;
        const took = await purse.pay(() => { moment(s); use(next); draw(to, from, n); use(rt); });
        if (gone()) return false;
        rows = Math.max(4, Math.round(n * clamp(40 / took, 0.3, 4)));
      }
      return true;
    };
    const done = await strips(next.mirror, (to, y, n) => pass(to, true, kind, -EYE, below(F), y, n))
      && await strips(next.main, (to, y, n) => pass(to, false, kind, EYE, ahead(F), y, n))
      && await strips(next.whole, finish);
    for (const [name, t] of Object.entries(next)) { (done ? rt[name] : t).dispose(); if (done) rt[name] = t; }
    if (mine === job) running = false;
    if (!done) return;
    use(rt);
    state.awake = true;
    purse.pay(() => { moment(s); show(s.lens); });
  }

  // Draws one triangle of everything a view needs into targets of a few pixels. What is left to prepare after compiling
  // (buffers, textures, the last bit of every pipeline) then happens here, one thing at a time, and not in the first picture.
  async function warm(view) {
    const small = { half: target(0, false), full: target(4, false) };
    const jobs = view === 'day' ? [['day', 'full'], ['day', 'half']] : [['dusk', 'full'], ['dusk', 'half'], ['tele', 'full']];
    for (const [kind, size] of jobs) {
      for (const o of scene.children) {
        const m = mats[kind][o.userData.role];
        if (!m || gl.isContextLost()) continue;
        for (const other of scene.children) other.visible = other === o;
        o.material = m;
        o.geometry.setDrawRange(0, 3);
        ranges[0] = 0; lengths[0] = 3; town._multiDrawCount = 1;
        renderer.setRenderTarget(small[size]);
        renderer.render(scene, camera);
        o.geometry.setDrawRange(0, Infinity);
        await breathe();
      }
    }
    finalMesh.material = finalMats[view];
    renderer.setRenderTarget(state.frame ? small.half : null); // on the canvas itself, as long as nobody can see it
    renderer.render(finalScene, camera);
    renderer.setRenderTarget(null);
    small.half.dispose();
    small.full.dispose();
  }

  /* ---------- hosting ---------- */

  const hosts = new Map(), around = new Set(); // element -> what to call when its picture comes or goes; those near the screen
  const seen = (el) => { const b = el.getBoundingClientRect(); return Math.min(b.bottom, innerHeight) - Math.max(b.top, 0); };
  const tell = (on) => { for (const [el, turn] of hosts) if (!on || (around.has(el) && api.mine(el))) turn(on); };

  // The pictures take up most of the memory. When neither view has been near the screen for some seconds, they are given
  // back; shaders and buildings stay. The way back begins more than a screen before anybody can see it.
  let timer = 0;
  const near = new IntersectionObserver((es) => {
    for (const e of es) e.isIntersecting ? around.add(e.target) : around.delete(e.target);
    clearTimeout(timer);
    if (!around.size) timer = setTimeout(giveBack, 8000);
    else if (!state.awake && !state.lost) tell(true);
  }, { rootMargin: '150% 0px' });
  function giveBack() {
    if (!state.awake || pace.slow) return; // where it takes seconds to draw one, it is kept
    tell(false);
    for (const t of Object.values(rt)) t.dispose();
    renderer.setSize(1, 1, false);
    state.awake = false;
    state.onScreen = '';
    state.stale = true;
  }

  let tested = false, testing = false;
  const api = {
    canvas, city, state, renderer,

    // Sections announce themselves once; the one with the most of itself on screen owns the canvas.
    // turn(true): there is a picture to draw again, and now is a good time. turn(false): the canvas is empty or elsewhere.
    host(el, turn) { hosts.set(el, turn); near.observe(el); },
    mine: (el) => { if (state.lost) return false; const h = seen(el); for (const o of hosts.keys()) if (o !== el && seen(o) > h) return false; return true; },

    // Moves the canvas into host and frames the given view for its size. True when that changed anything.
    // floor: where the text begins, so the shoreline stays above it. clear: a text block the towers must not reach.
    attach(host, view, { maxDpr = 1.75, clear = null, floor = Infinity } = {}) {
      const box = host.getBoundingClientRect(), W = Math.max(1, Math.round(box.width)), H = Math.max(1, Math.round(box.height)), had = state.clear;
      const most = Math.max(Math.sqrt(MOST / (W * H)), Math.min(1, Math.sqrt(NATIVE / (W * H)))), dpr = Math.min(devicePixelRatio || 1, pace.slow ? 1 : maxDpr, most);
      if (canvas.parentNode !== host) { hosts.get(canvas.parentNode)?.(false); host.append(canvas); state.onScreen = ''; }
      const same = host === state.host && view === state.view && W === state.W && H === state.H && dpr === state.dpr && floor === state.floor
        && (clear ? had && clear.left === had.left && clear.right === had.right && clear.bottom === had.bottom : !had);
      if (same && !state.stale) return false;
      pace.size(W * H * dpr * dpr, FIRST);
      Object.assign(state, { host, view, W, H, dpr, clear, floor, q: Math.sqrt(pace.share), stale: false, awake: state.awake && same });
      state.frame = compose(view, W, H, clear, floor);
      applyFrame();
      U.uDpr.value = dpr;
      mirrorAt = 0;
      if (!pace.slow) sizeTargets(rt);
      use(rt);
      return true;
    },
    draw,

    // Call it once for every picture. gap: milliseconds since the last one (0 after a pause). want: what it should be, 16.7
    // or 33.3. When pictures come late the city loses resolution, never the lens. Returns true when nothing should move by
    // itself, because there is no graphics chip.
    pace(gap, want) {
      if (pace.frame(gap, want)) state.stale = true;
      if (!running && purse.open() && pace.due(performance.now())) api.test(true);
      return pace.slow;
    },
    // Times a small picture of the city, to find out about such machines before the first real one. Needs an attached view.
    async test(again = false) {
      if (testing || (tested && !again) || !state.frame) return;
      tested = testing = true;
      const small = target(4, false), F = state.frame;
      small.setSize(480, 300);
      const ms = await cost(gl, () => { moment({ time: 24, still: true }); pass(small, false, kindOf(), EYE, ahead(F)); });
      small.dispose();
      testing = false;
      if (!state.lost && pace.result(ms)) state.stale = true;
    },
    get slow() { return pace.slow; },
    // The opening is over: from now on the city is drawn half as often.
    settled() { pace.forget(); },

    // Resolves when a view can be drawn without a hitch. Throws when the graphics driver refuses a shader.
    async ready(view) {
      await compile(view);
      const programs = needs[view].map((m) => renderer.properties.get(m).currentProgram?.program);
      await linked(gl, programs);
      await warm(view);
      await drained(gl);
      if (gl.isContextLost()) throw new Error('The graphics card is gone.');
    },

    // Where a point of the city sits on screen, in CSS pixels.
    project(x, y, z, tower = 0) {
      const F = state.frame, t = city.towers[tower], k = F.f / (0 - z), cam = U.uCam.value;
      return { x: F.cx + F.slide + (x + (t.dx || 0) - cam.x) * k, y: F.hy - (y - (t.down || 0) - cam.y) * k };
    },
    eye: () => ({ x: U.uCam.value.x, y: U.uCam.value.y }),
    info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };

  // The browser may take the graphics card away (memory, a driver update). The sections show their still pictures, and
  // when it comes back everything is compiled again first, so that they do not come back with a jolt.
  canvas.addEventListener('webglcontextlost', () => { state.lost = true; state.awake = false; state.onScreen = ''; tell(false); });
  canvas.addEventListener('webglcontextrestored', async () => {
    const views = Object.keys(handed);
    renderer.setClearColor(CLEAR, 1);
    hush();
    for (const view of views) delete handed[view];
    try { for (const view of views) await api.ready(view); } catch { return; } // lost again: this starts over when it is back
    state.lost = false;
    state.stale = true;
    tell(true);
  });
  return api;
}

/* ---------- labels ---------- */

const ATLAS = 1024, CELL = [256, 60], SIGN_AT = [0, 600, 1024, 184];

function labelGeometry(THREE, tenants, city) {
  const pos = [], uv = [], tag = [], idx = [];
  const plate = (x, y, z, w, hh, [u, v, uw, vh], id, sign) => {
    const b = pos.length / 3;
    pos.push(x - w / 2, y - hh / 2, z, x + w / 2, y - hh / 2, z, x + w / 2, y + hh / 2, z, x - w / 2, y + hh / 2, z);
    const u0 = u / ATLAS, u1 = (u + uw) / ATLAS, v1 = 1 - v / ATLAS, v0 = 1 - (v + vh) / ATLAS;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let i = 0; i < 4; i++) tag.push(id, sign);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  tenants.forEach((t, i) => {
    const top = Math.min(...t.tops.filter((q) => !q.mast && !q.slim).map((q) => q.y));
    plate(t.x, top - 13, t.z + 21, 27, 27 * (CELL[1] / CELL[0]), [(i % 4) * CELL[0], Math.floor(i / 4) * CELL[1], ...CELL], t.id, 0);
  });
  const s = city.sign;
  plate(s.x, s.y, s.z, s.w, s.h, SIGN_AT, 0, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tag', new THREE.Float32BufferAttribute(tag, 2));
  g.setIndex(idx);
  return g;
}

function labelTexture(THREE, count, anisotropy) {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, ATLAS, ATLAS);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 41px "Mona Sans", sans-serif';
  for (let i = 0; i < count; i++) g.fillText(`Tenant ${String(i + 1).padStart(2, '0')}`, (i % 4) * CELL[0] + CELL[0] / 2, Math.floor(i / 4) * CELL[1] + CELL[1] / 2 + 2, CELL[0] - 24);
  g.font = '600 92px "Martian Mono", monospace';
  g.fillText('OG{look_closer}', SIGN_AT[0] + SIGN_AT[2] / 2, SIGN_AT[1] + SIGN_AT[3] / 2 + 6, SIGN_AT[2] - 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = anisotropy;
  return t;
}
