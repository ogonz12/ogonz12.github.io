// The coin press: turns the flat art of art.js into relief, on the GPU.
//
// First it measures, for every point of a face, how far it is from the nearest edge of the metal. Once that is known,
// any shape can be given a wall, a shoulder and a rounded top, the way an engraver would cut it. Then it works out
// how much of the room each point can see. A face comes out as two textures:
//   relief  RGBA16F  the slope in x and y, the height above the field, and the slope squared (for the mipmaps:
//                    from far away a surface full of steep little slopes has to look rough, not flat)
//   look    RGBA8    main enamel, accent enamel (on a back: the letters), polish, and how open to the light it is
import { DEPTH, LIP, WALL } from './metal.js';

const FLAT = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Distance to the edge of the metal, exact, in two passes. Along the rows first: how far to the nearest crossing.
const ROWS = `
  uniform sampler2D tArt; uniform int uLod;
  const int FAR = 24;
  float metal(ivec2 p) { return texelFetch(tArt, clamp(p, ivec2(0), textureSize(tArt, uLod) - 1), uLod).r; }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    float here = metal(p), l = here, r = here, best = float(FAR);
    bool inside = here >= 0.5;
    for (int i = 1; i <= FAR; i++) {
      float a = metal(p - ivec2(i, 0)), b = metal(p + ivec2(i, 0));
      if ((a >= 0.5) != inside) best = min(best, float(i - 1) + (l - 0.5) / (l - a));
      if ((b >= 0.5) != inside) best = min(best, float(i - 1) + (r - 0.5) / (r - b));
      if (best < float(i)) break;
      l = a; r = b;
    }
    gl_FragColor = vec4(best, here, 0.0, 1.0);
  }`;
// Then down the columns, which finishes the job. Positive inside the metal, in coin radii.
const COLUMNS = `
  uniform sampler2D tMap;
  const int FAR = 24;
  vec2 row(ivec2 p) { return texelFetch(tMap, clamp(p, ivec2(0), textureSize(tMap, 0) - 1), 0).rg; }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec2 here = row(p), up = here, down = here;
    bool inside = here.g >= 0.5;
    float best = here.r * here.r;
    for (int i = 1; i <= FAR; i++) {
      float y = float(i);
      if (y * y > best + 2.0 * y) break;
      vec2 a = row(p + ivec2(0, i)), b = row(p - ivec2(0, i));
      if ((a.g >= 0.5) == inside) best = min(best, a.r * a.r + y * y);
      else { float k = y - 1.0 + ((up.g >= 0.5) == inside ? abs(up.g - 0.5) / max(abs(up.g - a.g), 1e-3) : 1.0); best = min(best, k * k); }
      if ((b.g >= 0.5) == inside) best = min(best, b.r * b.r + y * y);
      else { float k = y - 1.0 + ((down.g >= 0.5) == inside ? abs(down.g - 0.5) / max(abs(down.g - b.g), 1e-3) : 1.0); best = min(best, k * k); }
      up = a; down = b;
    }
    gl_FragColor = vec4((inside ? 1.0 : -1.0) * sqrt(best) * 2.0 / float(textureSize(tMap, 0).x), 0.0, 0.0, 1.0);
  }`;

const NOISE = `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

// The engraver. Heights are in coin radii above the field; the rim stands ${DEPTH} above it, and nothing goes past that.
const CARVE = `
  uniform sampler2D tArt, tNear, tWide;
  uniform int uEmblem;             // which emblem is in the middle, 0 for a back
  uniform vec3 uForm;              // how round its metal is (the radius of the shoulder), how high, and the shoulder of the name
  varying vec2 vUv;
  float quarter(float d, float r) { float k = clamp(d / r, 0.0, 1.0); return sqrt(k * (2.0 - k)); }     // a quarter circle

  void main() {
    vec2 p = vUv * 2.0 - 1.0;                                      // y is up here
    float r = length(p);
    vec4 art = texture2D(tArt, vUv);
    float d = texture2D(tNear, vUv).r, far = 0.0;
    vec2 t = 1.6 / vec2(textureSize(tWide, 0));                    // softened, or the ridge down the middle of a shape shows
    for (int i = 0; i < 9; i++) far += texture2D(tWide, vUv + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * t).r / 9.0;
    float w = smoothstep(0.024, 0.034, abs(d)) * step(0.0, d * far);
    float deep = mix(d, far, w);                                   // near the edge the fine map, further in the wide one

    // lettering: a steep wall, a rounded shoulder and a top that swells a little
    float ring = smoothstep(0.744, 0.752, r);
    float wall = mix(smoothstep(-0.0035, 0.0095, d), quarter(d + 0.001, uForm.z), 0.45);
    wall = mix(wall, smoothstep(-0.0025, 0.0050, d), ring);         // the small letters are cut crisper, with flat tops
    float yard = 0.0;                                               // a floor above the field
    float metal = mix(0.0265, 0.0215, ring) * wall + mix(0.0055, 0.0022, ring) * (1.0 - exp(-max(deep, 0.0) / 0.016)) * step(0.0, d);

    // The emblem stands above the name and has a shape of its own. Only the radar goes on beside the name and under it.
    vec2 e = vec2(p.x, -p.y);                                      // as art.js draws it: y down
    bool above = e.y < 0.185 || (uEmblem == 4 && (abs(e.x) > 0.605 || e.y > 0.504));
    if (uEmblem > 0 && above && r < 0.735) {
      float R = uForm.x, H = uForm.y;
      metal = H * mix(quarter(d + 0.0008, R), quarter(deep, R), step(0.02, R));
      if (uEmblem == 1) {                                          // maze: the way in ends at a jewel
        float l = length(e - vec2(0.0, -0.205));
        if (l < 0.062) metal = 0.006 * smoothstep(0.054, 0.048, l) + 0.030 * sqrt(max(0.0, 1.0 - l * l / 0.00260));
      } else if (uEmblem == 2) {                                   // knight: muscle under the skin
        vec2 k = (e - vec2(0.0, -0.195)) / 0.0077;                 // the units of the drawing
        if (k.y > 30.6) metal = 0.032 * quarter(deep, k.y > 37.5 ? 0.030 : 0.018);   // the foot is a turned moulding
        else {
          vec2 a = (k - vec2(-13.0, -4.0)) / vec2(9.5, 9.5), b = (k - vec2(-27.5, 5.5)) / vec2(6.0, 5.0), c = (k - vec2(-16.0, -19.5)) / vec2(6.0, 3.4), g = (k - vec2(-2.0, 14.0)) / vec2(9.0, 15.0);
          float muscle = 0.0080 * exp(-dot(a, a)) + 0.0050 * exp(-dot(b, b)) + 0.0040 * exp(-dot(c, c)) + 0.0045 * exp(-dot(g, g));
          metal = (0.0110 * quarter(d + 0.0008, 0.0085) + 0.0165 * quarter(far, 0.070) + muscle) * step(0.0, d + 0.0008);
        }
      } else if (uEmblem == 3) {                                   // lighthouse: a tower is a cylinder, a rock is not
        vec2 q = e - vec2(0.0, -0.238);
        float half_ = mix(0.053, 0.084, clamp((q.y + 0.086) / 0.386, 0.0, 1.0));
        if (q.y > -0.086 && q.y < 0.302 && abs(q.x) < half_ + 0.004) {
          metal = (0.011 + 0.0245 * sqrt(max(0.0, 1.0 - q.x * q.x / (half_ * half_)))) * smoothstep(-0.002, 0.007, d);
        } else if (q.y < -0.086) {
          float x = abs(q.x) / 0.09;
          metal = (0.015 + 0.020 * sqrt(max(0.0, 1.0 - x * x))) * smoothstep(-0.002, 0.007, d);
        } else if (abs(q.x) < 0.216) {
          float a = abs(fract(q.x * 7.0 + q.y * 3.0) - 0.5), b = abs(fract(q.x * 5.0 - q.y * 8.0 + 0.3) - 0.5);
          metal = (0.0225 + 0.0130 * min(1.0, far / 0.04) * (0.35 + a + b * 0.8)) * smoothstep(-0.002, 0.007, d);
        } else metal = 0.0285 * quarter(d + 0.0012, 0.0095);       // the crest of the wave is a wire
      } else if (uEmblem == 4) {                                   // radar: thin wires, and the echoes are drops
        metal += 0.0095 * quarter(d - 0.0088, 0.0125);
      } else if (uEmblem == 5) {                                   // fort: ramparts with a ridge along the top, around a yard
        vec2 q = abs(e - vec2(0.0, -0.205));
        float keep = max(q.x, q.y);
        if (keep < 0.235) metal = (0.0245 + 0.0125 * min(1.0, max(deep, 0.0) / 0.044)) * smoothstep(-0.002, 0.006, d);
        yard = 0.0175 * smoothstep(0.0585, 0.0570, keep);
      }
    }
    if (uEmblem == 0) metal = 0.0085 * quarter(d + 0.0010, 0.0070);  // on the back the letters are low, with round shoulders
    float edge = d;                                                // distance to whatever metal is nearest

    // the wire around the middle, and the pearls inside the rim
    float wire = r - 0.7365;
    metal = max(metal * step(0.020, abs(wire)), 0.031 * sqrt(max(0.0, 1.0 - wire * wire / 0.000225)));
    edge = max(edge, 0.015 - abs(wire));
    float a = atan(p.y, p.x) / 6.2831853 * 132.0;
    vec2 pearl = p - 0.8815 * vec2(cos(floor(a + 0.5) / 132.0 * 6.2831853), sin(floor(a + 0.5) / 132.0 * 6.2831853));
    metal = max(metal, 0.027 * sqrt(max(0.0, 1.0 - dot(pearl, pearl) / 0.000272)));
    edge = max(edge, 0.0165 - length(pearl));

    // Enamel is poured almost level and climbs the walls a little. The accent is poured fuller, so it stands proud.
    float gap = max(0.0, -edge), cover = clamp(art.g + art.b, 0.0, 1.0) * step(r, 0.7365);
    float bead = smoothstep(0.35, 1.0, textureLod(tArt, vUv, log2(float(textureSize(tArt, 0).x) / 1024.0) + 3.0).b);
    float climb = max(0.0, 1.0 - gap / 0.0130), pool = 0.0150 + 0.0034 * climb * climb + 0.0030 * (1.0 - r * r / 0.54) + 0.0055 * bead;
    float glass = cover * smoothstep(0.0012, -0.0012, metal - pool);
    // the lettered ring is hollowed out slightly, and so is a bare middle
    float hollow = ring * 0.0032 * (1.0 - pow(abs(r - 0.812) / 0.075, 2.0)) * step(r, 0.89) + (1.0 - ring) * 0.0040 * (1.0 - r * r / 0.54);
    float bare = smoothstep(0.0025, -0.0008, metal);
    float height = max(yard, mix(max(metal, 0.0), max(metal, pool), cover) - hollow * bare * (1.0 - cover));
    float second = smoothstep(0.25, 0.75, art.b);
    if (uEmblem == 0) second = smoothstep(-0.0012, 0.0012, d);     // on the back: the letters themselves
    gl_FragColor = vec4(height, glass, second, smoothstep(0.0008, 0.0060, metal - yard) * (1.0 - glass));
  }`;

const SLOPE = `${NOISE}
  uniform sampler2D tMap;
  uniform float uSmooth;            // inside this radius the field is turned, not blasted
  varying vec2 vUv;
  float at(ivec2 p) { return texelFetch(tMap, clamp(p, ivec2(0), textureSize(tMap, 0) - 1), 0).r; }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); ivec2 e = ivec2(1, 0);
    vec4 here = texelFetch(tMap, p, 0);
    float size = float(textureSize(tMap, 0).x);
    // a Sobel filter: smoother than the plain difference, and curves come out round
    vec2 s = vec2(
      2.0 * (at(p + e.xy) - at(p - e.xy)) + at(p + e.xx) - at(p + ivec2(-1, 1)) + at(p + ivec2(1, -1)) - at(p - e.xx),
      2.0 * (at(p + e.yx) - at(p - e.yx)) + at(p + e.xx) - at(p + ivec2(1, -1)) + at(p + ivec2(-1, 1)) - at(p - e.xx)) * size / 16.0;
    s /= sqrt(1.0 + dot(s, s) * 0.16);                             // no wall is steeper than about seventy degrees
    vec2 q = vUv * 2.0 - 1.0;
    float bare = (1.0 - here.g) * (1.0 - here.a) * (1.0 - here.b) * step(uSmooth, length(q));
    vec2 grain = vec2(noise(q * 390.0) + noise(q * 215.0 + 7.0), noise(q * 390.0 + 31.0) + noise(q * 215.0 + 53.0)) - 1.0;
    vec2 swell = vec2(noise(q * 6.0 + 3.0), noise(q * 6.0 + 71.0)) - 0.5;
    s += grain * 0.13 * bare + swell * 0.022 * here.a;            // polished tops keep the unevenness of a hand finish
    gl_FragColor = vec4(s, here.r, dot(s, s));
  }`;

// How much of the room a point sees: in twelve directions, how high does the metal stand in the way?
const LOOK = `
  uniform sampler2D tMap; uniform float uBack;
  varying vec2 vUv;
  float height(vec2 p) {
    float k = clamp((length(p) - ${LIP.toFixed(4)}) / ${WALL.toFixed(4)}, 0.0, 1.0);
    return max(textureLod(tMap, p * 0.5 + 0.5, 0.0).r, ${DEPTH.toFixed(4)} * k * k * (3.0 - 2.0 * k));
  }
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    vec4 here = texture2D(tMap, vUv);
    float open = 0.0;
    for (int i = 0; i < 12; i++) {
      float a = (float(i) + 0.37) * 0.5235988, high = 0.0, reach = 0.0055;
      vec2 way = vec2(cos(a), sin(a));
      for (int j = 0; j < 7; j++) { high = max(high, (height(p + way * reach) - here.r - 0.0006) / reach); reach *= 1.62; }
      open += 1.0 - high * high / (1.0 + high * high);
    }
    gl_FragColor = vec4(here.g * (1.0 - here.b), max(here.g, uBack) * here.b, here.a, open / 12.0);
  }`;

export function createPress(THREE, renderer) {
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const material = (fragmentShader, uniforms) =>
    new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const rows = material(ROWS, { tArt: { value: null }, uLod: { value: 0 } });
  const columns = material(COLUMNS, { tMap: { value: null } });
  const carve = material(CARVE, { tArt: { value: null }, tNear: { value: null }, tWide: { value: null }, uEmblem: { value: 0 }, uForm: { value: new THREE.Vector3() } });
  const slope = material(SLOPE, { tMap: { value: null }, uSmooth: { value: 0 } });
  const look = material(LOOK, { tMap: { value: null }, uBack: { value: 0 } });

  const target = (size, options = {}) => new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...options,
  });
  const run = (mat, to) => { quad.material = mat; renderer.setRenderTarget(to); renderer.render(quad, camera); };

  return {
    materials: [rows, columns, carve, slope, look],
    // Strikes one face, in a few blows, so that a frame never has to wait for all of them: call it until it is done.
    // canvas is the art and as large as the finished textures; form is { emblem, round, high, name }.
    * strike(canvas, size, form = {}, smooth = 0) {
      const mine = [];                                // everything made along the way
      const target_ = (...a) => { const t = target(...a); mine.push(t); return t; };
      const at = (work) => { const before = renderer.getRenderTarget(); work(); renderer.setRenderTarget(before); };
      let kept = false, relief, looks;
      try {
        const art = new THREE.CanvasTexture(canvas);
        mine.push(art);
        art.colorSpace = THREE.NoColorSpace;
        art.minFilter = THREE.LinearMipmapLinearFilter;
        const near = target_(size), wide = target_(size / 4), tmp = target_(size), small = target_(size / 4), shape = target_(size);
        at(() => { rows.uniforms.tArt.value = art; rows.uniforms.uLod.value = 0; run(rows, tmp); });      // uploads the art: from here on the canvas is free
        yield;
        at(() => {
          columns.uniforms.tMap.value = tmp.texture; run(columns, near);
          rows.uniforms.tArt.value = art; rows.uniforms.uLod.value = 2; run(rows, small);
          columns.uniforms.tMap.value = small.texture; run(columns, wide);
        });
        yield;
        const fine = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) };
        relief = target(size, fine);
        at(() => {
          const c = carve.uniforms;
          c.tArt.value = art; c.tNear.value = near.texture; c.tWide.value = wide.texture;
          c.uEmblem.value = form.emblem || 0;
          c.uForm.value.set(form.round || 0.01, form.high || 0.03, form.name || 0.013);
          run(carve, shape);
          slope.uniforms.tMap.value = shape.texture;
          slope.uniforms.uSmooth.value = smooth;
          run(slope, relief);
        });
        yield;
        looks = target(size, { type: THREE.UnsignedByteType, ...fine });
        at(() => { look.uniforms.tMap.value = shape.texture; look.uniforms.uBack.value = form.emblem ? 0 : 1; run(look, looks); });
        kept = true;
        return { relief: relief.texture, look: looks.texture, size, dispose() { relief.dispose(); looks.dispose(); } };
      } finally {
        for (const it of mine) it.dispose();
        if (!kept) { relief?.dispose(); looks?.dispose(); }
      }
    },
  };
}
