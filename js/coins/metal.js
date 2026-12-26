// What a coin is made of: its solid shape, and the shader for struck metal and enamel.
import { STUDIO, KEY } from './studio.js';

// All in coin radii. The struck relief is not in the mesh: the shader walks each ray down into it.
export const HALF = 0.1;       // half the thickness, up to the top of the rim
export const DEPTH = 0.0405;   // how far the field lies below the rim that protects it
export const LIP = 0.902;      // where the field ends and the inner wall of the rim starts
export const WALL = 0.022;     // how wide that wall is
const TOP = 0.0965;            // height of the pane through which the relief is seen: the top of the wall
const REEDS = 144;             // grooves in the edge
const GROOVE = 0.0125;         // and how deep they are

const groove = (a) => { const c = Math.cos(a * REEDS), k = Math.min(1, Math.max(0, (c + 0.25) / 1.15)); return k * k * (3 - 2 * k); };

// One lathe turned solid with a pane over each face. With reeds the grooves are really cut into the edge, which shows in
// the outline of a coin held up close; without them the shader only shades them, for the ones on the table.
// part: 2 for the pane, 0 for the rim, 1 for the reeded edge. A generator, so that it can be built in small pieces.
export function* coinGeometry(THREE, reeds = false, around = 192) {
  const half = [[LIP + WALL, TOP]];
  for (let i = 1; i <= 5; i++) {                                  // the crown of the rim, very slightly round
    const k = i / 5;
    half.push([0.924 + k * 0.036, TOP + (HALF - TOP) * Math.sin(k * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) * (k < 0.8 ? 1 : 1 - (k - 0.8) * 0.4)]);
  }
  for (let i = 1; i <= 8; i++) {                                  // outer bevel
    const a = (i / 8) * (Math.PI / 2);
    half.push([0.960 + 0.0365 * Math.sin(a), half[5][1] - 0.0285 + 0.0285 * Math.cos(a)]);
  }
  half.push([0.9975, 0.0672], [1.0, 0.0648]);

  const position = [], normal = [], part = [], index = [];
  // turns a profile, given as [radius, height], into a surface; what runs down it from front to back faces outwards
  const turn = (line, steps, kind, out, ends) => {
    const first = position.length / 3;
    line.forEach(([r, z], i) => {
      const [r0, z0] = line[Math.max(0, i - 1)], [r1, z1] = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(r1 - r0, z1 - z0) || 1;
      const [nr, nz] = ends?.[i] || [(z0 - z1) / l, (r1 - r0) / l];
      for (let j = 0; j <= steps; j++) {
        const a = (j / steps) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), q = out ? r - out(a) : r;
        position.push(q * c, q * s, z);
        normal.push(nr * c, nr * s, nz);
        part.push(kind);
        if (i && j) {
          const b = first + i * (steps + 1) + j, t = b - steps - 1;
          index.push(t - 1, b - 1, b, t - 1, b, t);
        }
      }
    });
  };
  turn(half, around, 0, null, { 0: [0, 1] });
  yield;
  turn([[1.0, 0.0648], [1.0, -0.0648]], reeds ? REEDS * 6 : around, 1, reeds ? (a) => GROOVE * groove(a) : null, { 0: [1, 0], 1: [1, 0] });
  yield;
  turn(half.map(([r, z]) => [r, -z]).reverse(), around, 0, null, { [half.length - 1]: [0, -1] });
  yield;
  for (const side of [1, -1]) {                                    // the two panes
    const centre = position.length / 3;
    position.push(0, 0, TOP * side); normal.push(0, 0, side); part.push(2);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      position.push((LIP + WALL) * Math.cos(a), (LIP + WALL) * Math.sin(a), TOP * side); normal.push(0, 0, side); part.push(2);
      if (j) index.push(centre, centre + (side > 0 ? j : j + 1), centre + (side > 0 ? j + 1 : j));
    }
  }
  yield;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

// Engine turning: the patterns a watchmaker's lathe cuts into the metal before the enamel goes on.
export const ENGINES = { none: 0, rays: 1, checks: 2, beams: 3, sweep: 4, studs: 5, waves: 6, spun: 7, brushed: 8 };

// The film: keeps colours true up to near white, then rolls the highlights off (after the Khronos neutral curve).
export const DEVELOP = `
  vec3 develop(vec3 c) {
    float low = min(c.r, min(c.g, c.b)), off = low < 0.08 ? low - 6.25 * low * low : 0.04;
    c -= off;
    float peak = max(c.r, max(c.g, c.b));
    if (peak > 0.76) {
      float d = 0.24, to = 1.0 - d * d / (peak + d - 0.76);
      c *= to / peak;
      c = mix(vec3(to), c, 1.0 / (0.15 * (peak - to) + 1.0));
    }
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, step(0.0031308, c));
  }`;

const VERTEX = `
  attribute float part;
  uniform vec3 uEye;
  varying vec3 vP, vN, vV; varying float vPart;
  void main() {
    vP = position; vN = normal; vV = uEye - position; vPart = part;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FRAGMENT = `
  varying vec3 vP, vN, vV; varying float vPart;
  uniform sampler2D tRelief, tLook;   // of the face that looks this way
  uniform mat3 uFrame;                // from the coin to the studio
  uniform vec3 uMetal, uEnamel, uAccent, uSpot, uSpotAt, uUp;
  uniform vec4 uEngine;               // pattern, its centre, its strength
  uniform float uBack;                // 1 when it is the back
  uniform float uFlip;                // -1 when the art on this face is turned by half a circle
  uniform float uHeight, uFade, uTone, uGlazed;
  uniform float uMilk;                // 1 when the accent is opaque enamel: it hides the metal under it

  const float LIP = ${LIP.toFixed(4)}, WALL = ${WALL.toFixed(4)}, DEPTH = ${DEPTH.toFixed(4)}, REEDS = ${REEDS.toFixed(1)};
  vec3 gSide;                         // turns the frame of this face into the frame of the coin
${STUDIO}
  vec3 lit(vec3 q, vec3 d, float a) { return studio(uFrame * (q * gSide), uFrame * (d * gSide), a); }

  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  // Height of the face above its field, with the inner wall of the rim around it.
  float surface(vec2 p, float lod) {
    float r = length(p);
    if (r > LIP) { float k = min((r - LIP) / WALL, 1.0); return DEPTH * k * k * (3.0 - 2.0 * k); }
    return max(textureLod(tRelief, p * uFlip * 0.5 + 0.5, lod).z, 0.0);
  }

  // Reflection off metal. open: how much of the room this point sees. What the reflection meets instead is near: the
  // coin's own metal or enamel.
  vec3 metal(vec3 q, vec3 n, vec3 v, vec3 tint, float rough, vec3 near, float open) {
    float nv = clamp(dot(n, v), 0.02, 1.0), f = pow(1.0 - nv, 5.0) * (1.0 - rough * 0.7);
    vec3 r = reflect(-v, n);
    float see = smoothstep(-0.26, 0.20, r.z - (1.0 - open) * 0.62);
    return mix(near, lit(q, r, rough * rough * 1.5), see) * (tint + (1.0 - tint) * f);
  }

  // The engraving at q: xy is the direction across the groove times its slope here, z is how well a pixel resolves it,
  // w how high on the ridge this is. Grooves too fine to see still spread the light, so the callers light both flanks when z falls.
  vec4 engrave(vec2 q, float px, out vec2 across) {
    int kind = int(uEngine.x + 0.5);
    vec2 d = q - uEngine.yz;
    float l = max(length(d), 1e-3), a = atan(d.y, d.x), step_ = 0.0, k, phase;
    vec2 radial = d / l, tangent = vec2(-radial.y, radial.x);
    if (kind == 1) {                                               // flaming rays
      float n = 108.0, bend = 0.085 * sin(l * 19.0), turn = 0.085 * 19.0 * cos(l * 19.0);
      phase = n * (a + bend);
      vec2 g = tangent * n / l + radial * n * turn;
      k = length(g); across = g / k;
    } else if (kind == 2) {                                        // a chessboard, each square cut the other way
      vec2 id = floor(q / 0.125 + 0.5);
      across = mod(id.x + id.y, 2.0) < 0.5 ? vec2(0.7071, 0.7071) : vec2(0.7071, -0.7071);
      k = 6.2832 / 0.0208; phase = dot(q, across) * k;
      step_ = mod(id.x + id.y, 2.0) < 0.5 ? 0.35 : -0.35;            // and every other square a little deeper
    } else if (kind == 3) {                                        // beams from the lamp
      float w = a * 13.0 / 3.14159265;
      bool beam = mod(floor(w), 2.0) < 0.5;
      across = beam ? tangent : radial;
      k = beam ? 156.0 / l : 6.2832 / 0.0250;
      phase = beam ? a * 156.0 : l * k;
    } else if (kind == 4) {                                        // rings around the radar
      across = radial; k = 6.2832 / 0.0235; phase = l * k;
    } else if (kind == 5) {                                        // hobnails
      vec2 m = mat2(0.7071, 0.7071, -0.7071, 0.7071) * q / 0.058, f = fract(m) - 0.5;
      vec2 s = abs(f.x) > abs(f.y) ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y));
      across = mat2(0.7071, -0.7071, 0.7071, 0.7071) * s;
      return vec4(across, 1.0 - smoothstep(0.014, 0.050, px), 1.0 - 4.0 * max(abs(f.x), abs(f.y)));
    } else if (kind == 6) {                                        // waves
      k = 6.2832 / 0.0265;
      phase = (q.y + 0.030 * sin(q.x * 13.0)) * k;
      vec2 g = vec2(0.39 * cos(q.x * 13.0), 1.0);
      k *= length(g); across = normalize(g);
    } else {                                                       // lathe marks, or a straight brush
      across = kind == 7 ? radial : vec2(0.0, 1.0);
      float x = kind == 7 ? l : q.y, y = kind == 7 ? abs(a) * 1.6 : q.x * 0.9;
      float s = (noise(vec2(x * 70.0, y)) - 0.5) * 0.55 * (1.0 - smoothstep(0.004, 0.012, px))
              + (noise(vec2(x * 190.0, y * 1.3 + 9.0)) - 0.5) * 0.75 * (1.0 - smoothstep(0.0016, 0.0050, px))
              + (noise(vec2(x * 430.0, y * 1.9 + 4.0)) - 0.5) * 0.60 * (1.0 - smoothstep(0.0007, 0.0022, px));
      return vec4(across * s, 0.0, s);
    }
    float sharp = 1.0 - smoothstep(0.7, 2.6, px * k);
    return vec4(across * sin(phase), sharp, cos(phase) * sharp + step_);
  }

  // Coloured glass poured over the engraving: light goes in, bounces off the cut metal below, and comes out dyed by
  // however much glass it went through. shade is the shadow the metal throws across it.
  vec3 enamel(vec3 glass, vec3 q, vec3 n, vec3 v, float open, float shade, float px, float rough, float milk, float calm) {
    float nv = clamp(dot(n, v), 0.05, 1.0);
    vec3 in_ = refract(-v, n, 0.654);
    float down = max(-in_.z, 0.3);
    vec2 deep = (q.xy + in_.xy / down * 0.017) * uFlip;            // the bed lies deeper and slides as the coin turns
    vec2 across; vec4 cut = engrave(deep, px, across);
    across *= uFlip; cut.xy *= uFlip; cut.w *= calm;
    vec3 col = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 s = mix(across * (i == 0 ? 0.7 : -0.7), cut.xy, cut.z) * uEngine.w * calm;
      vec3 r = reflect(in_, normalize(vec3(-s, 1.0)));
      vec3 out_ = refract(r, -n, 1.53);
      if (dot(out_, out_) < 0.5) out_ = r;
      float path = 0.5 / down + 0.5 / max(r.z, 0.3) - 0.24 * cut.w;   // the glass is thinner over a ridge
      vec3 back = lit(q, out_, 0.15);
      back *= mix(0.44, 1.0, smoothstep(0.10, 0.95, back.g));       // the darker half of the room hardly gets through
      col += 0.5 * back * 1.5 / (1.0 + back * 0.42) * pow(glass, vec3(path));   // and the glare is swallowed too
    }
    col = col * mix(0.42, 1.0, open) * shade + glass * lit(q, n, 0.9) * 0.10 * open;
    col = mix(col, glass * lit(q, n, 0.8) * 0.95 * mix(0.35, 1.0, open) * mix(0.5, 1.0, shade), milk);
    vec3 r = reflect(-v, n);
    float f = 0.044 + 0.956 * pow(1.0 - nv, 5.0);
    vec3 shine = lit(q, r, 0.004 + rough);
    shine *= mix(0.12, 1.0, smoothstep(0.9, 3.6, shine.g));        // as through a polariser: lamps yes, grey haze hardly
    float see = smoothstep(-0.10, 0.16, r.z - (1.0 - open) * 0.42);
    shine = mix(uMetal * 0.22, shine, see);
    return col * (1.0 - f) + shine * f;
  }

  // The back is all silver. The field is brushed outwards from its centre, like the dial of a watch, and the ring around it
  // is brushed along: lines too fine to see, but they smear what the metal reflects to either side, so it looks at the room
  // four times. The letters are frosted, which makes them lighter than the field from wherever you look.
  vec3 dial(vec3 q, vec2 slope, vec3 v, float px, float polish, float letter, float open) {
    float r = length(q.xy), fine = mix(smoothstep(0.0090, 0.0022, px), 1.0, polish * (1.0 - letter));   // a cut finer than a pixel would come out as steps
    vec2 away = q.xy / max(r, 1e-3), across = r > 0.735 ? away : vec2(-away.y, away.x) * smoothstep(0.0, 0.03, r);
    vec3 frost = letter > 0.0 ? uMetal * (0.34 + 0.60 * lit(q, normalize(vec3(-slope * fine, 1.0)), 0.7)) : vec3(0.0), col = vec3(0.0);
    if (letter > 0.999) return frost;
    for (int i = 0; i < 4; i++) {
      vec2 s = across * (float(i) - 1.5) * 0.22 * (1.0 - polish);
      col += 0.25 * metal(q, normalize(vec3(s - slope * fine, 1.0)), v, uMetal, mix(0.42, 0.24, polish), uMetal * 0.42, mix(open, 1.0, 0.5));
    }
    col = mix(col, uMetal * 0.32, 0.85 * smoothstep(0.4, 1.4, length(slope) * fine));   // steep walls mirror the dark sides of the set: keep them silver
    vec3 field = col * 0.80 * mix(0.8, 1.0, open);
    field /= 1.0 + 1.2 * field;                                    // the brightest rays stay below the letters
    return mix(mix(field, col, polish), frost, letter);
  }

${DEVELOP}
  vec3 finish(vec3 col) {
    col *= mix(0.62, 1.0, smoothstep(0.0, 0.5, uHeight + dot(vP, uUp)));      // the table is close to the foot of the coin and gives it less light
    return uTone > 0.5 ? develop(col) : col;
  }

  void main() {
    float side = vP.z >= 0.0 ? 1.0 : -1.0;
    gSide = vec3(side, 1.0, side);
    vec3 q = vP * gSide, v = normalize(vV) * gSide, col;           // on the face, as you look at it
    vec2 dx = dFdx(q.xy), dy = dFdy(q.xy);
    float px = length(fwidth(vP));
    vec3 nx = dFdx(vN), ny = dFdy(vN);
    float bend = max(dot(nx, nx), dot(ny, ny));                    // how far the rim turns within one pixel, squared

    if (vPart > 1.5) {
      // Through the pane and down: walk along the ray until it meets the relief, then close in on the spot.
      vec2 way = -v.xy / max(v.z, 0.06) * DEPTH;
      float wide = max(length(dx), length(dy)) * 0.5 * float(textureSize(tRelief, 0).x), lod = max(0.0, log2(wide) - 0.6);
      float steps = floor(mix(26.0, 6.0, smoothstep(0.12, 0.96, v.z))), k = 1.0 / steps;
      float t0 = 0.0, t1 = 0.0, g0 = DEPTH, g1 = DEPTH - surface(q.xy, lod);
      for (int i = 0; i < 26; i++) {
        if (g1 <= 0.0 || t1 > 0.999) break;
        t0 = t1; g0 = g1; t1 = min(t1 + k, 1.0);
        g1 = DEPTH * (1.0 - t1) - surface(q.xy + way * t1, lod);
      }
      if (g1 < 0.0) for (int i = 0; i < 3; i++) {
        float m = mix(t0, t1, clamp(g0 / max(g0 - g1, 1e-6), 0.04, 0.96)), g = DEPTH * (1.0 - m) - surface(q.xy + way * m, lod);
        if (g > 0.0) { t0 = m; g0 = g; } else { t1 = m; g1 = g; }
      }
      q = vec3(q.xy + way * t1, DEPTH * (1.0 - t1));
      float r = length(q.xy);

      if (r < LIP) {
        vec2 uv = q.xy * uFlip * 0.5 + 0.5, ux = dx * uFlip * 0.5, uy = dy * uFlip * 0.5;
        vec4 relief = textureGrad(tRelief, uv, ux, uy), look = textureGrad(tLook, uv, ux, uy);
        vec2 slope = relief.xy * uFlip;
        float lost = clamp(relief.w - dot(slope, slope), 0.0, 0.3) * 2.6;   // slopes too small to see: they roughen
        vec3 n = normalize(vec3(-slope, 1.0));
        float polish = look.b, open = look.a, glass = clamp(look.r + look.g, 0.0, 1.0);
        float cutIn = uEngine.x > 6.5 && r < 0.735 ? 1.0 : 0.0;             // engraved in the open

        // Does the key light reach this point, or is there metal in the way?
        vec3 key = vec3(${KEY.map((x) => x.toFixed(4)).join(', ')}) * uFrame * gSide;
        float dark = 0.0;
        if (key.z > 0.12 && uBack < 0.5) {
          vec2 s = key.xy / key.z;
          for (int i = 0; i < 6; i++) {
            float up = 0.0016 + 0.0056 * float(i);
            dark = max(dark, (surface(q.xy + s * up, lod) - q.z - up) / (0.0022 + up * 0.55));
          }
        }
        float shade = 1.0 - 0.72 * smoothstep(0.0, 0.8, dark);

        bool spot = length(q.xy * uFlip - uSpotAt.xy) < uSpotAt.z;
        vec3 accent = spot ? uSpot * 1.25 : uAccent;
        float second = clamp(look.g / max(glass, 0.004), 0.0, 1.0);        // the accent, which has a smoother bed
        vec3 colour = (uEnamel * look.r + accent * look.g) / max(glass, 0.004);

        // where a reflection that points down into the coin comes out: on the enamel or on bare metal
        vec3 m = reflect(-v, n);
        float wet = uGlazed * textureLod(tLook, (q.xy + m.xy / max(-m.z, 0.25) * max(q.z - 0.014, 0.0)) * uFlip * 0.5 + 0.5, lod + 1.0).r;
        vec3 near = mix(uMetal * 0.16, uEnamel * 0.55 + 0.012, wet);

        // Metal: polished where it stands up; blasted, and darkened by the years, where it does not.
        float field = 1.0 - polish;
        float rough = mix(0.54, 0.135, polish);
        vec3 worn = uMetal * 0.50;
        vec3 tint = mix(worn * mix(0.35, 1.0, open) * shade, uMetal, polish);
        if (uBack > 0.5) {
          col = dial(q, slope, v, px, polish, look.g, open);
        } else if (cutIn > 0.01) {                                   // a pattern in bare metal
          vec2 across; vec4 cut = engrave(q.xy * uFlip, px, across);
          float give = (uEngine.x > 7.5 ? 0.66 : 0.50) * (1.0 + 0.42 * cut.w);
          tint = mix(mix(worn, uMetal * give, cutIn) * mix(0.30, 1.0, open) * mix(0.55, 1.0, shade), uMetal, polish);
          rough = mix(mix(0.54, 0.20, cutIn), 0.135, polish);
          col = vec3(0.0);
          for (int i = 0; i < 4; i++) {                              // grooves smear the light sideways: light four flanks
            vec2 s = (across * (float(i) - 1.5) * mix(1.5, 0.34, cut.z) + cut.xy) * uFlip * uEngine.w * field * cutIn;
            col += 0.25 * metal(q, normalize(vec3(s - slope, 1.0)), v, tint, rough, near, open);
          }
        } else {
          rough = sqrt(sqrt(rough * rough * rough * rough + lost));
          col = metal(q, n, v, tint, rough, near, mix(open, 1.0, 0.35 * polish));
        }
        if (glass > 0.004 && uBack < 0.5) col = mix(col, enamel(colour, q, n, v, open, shade, px, 2.4 * sqrt(lost), (spot ? 1.0 : uMilk) * second, 1.0 - 0.75 * second), glass);
      } else {
        // The inner wall of the rim. From steep and dark to level and bright it takes less than a pixel, so this is the mean
        // of four points across the width of one: a single point makes the line a staircase while the coin moves.
        vec2 out_ = q.xy / r;
        float at = (r - LIP) / WALL, wide_ = length(vec2(dot(dx, out_), dot(dy, out_))) / WALL;
        vec3 mean = vec3(0.0);
        wide_ /= max(1.0 + dot(way, out_) * 6.0 * clamp(at, 0.0, 1.0) * (1.0 - clamp(at, 0.0, 1.0)) / WALL, 0.25);      // seen at an angle it is wider or narrower
        for (int i = 0; i < 4; i++) {
          float k = clamp(at + (float(i) - 1.5) / 4.0 * wide_, 0.0, 1.0), foot = smoothstep(0.05, 0.45, k);             // dirt and shadow gather where the wall meets the field
          vec3 n = normalize(vec3(-out_ * DEPTH / WALL * 6.0 * k * (1.0 - k), 1.0));
          mean += 0.25 * finish(metal(q, n, v, uMetal * mix(mix(0.10, 0.45, uBack), 1.0, foot), mix(0.5, mix(0.13, 0.24, uBack), foot), uMetal * mix(0.14, 0.42, uBack), mix(0.55, 1.0, k)));
        }
        gl_FragColor = vec4(mean * uFade, uFade);
        return;
      }
    } else {
      // the crown of the rim, its bevel, and the reeded edge
      vec3 n = normalize(vN) * gSide;
      float r = length(q.xy), edge = smoothstep(0.02, 0.6, vPart);
      if (edge > 0.0) {
        float a = atan(vP.y, vP.x) * REEDS, fine = 1.0 - smoothstep(0.9, 2.6, px * REEDS);
        float c = (cos(a) + 0.25) / 1.15, inside = step(0.0, c) * step(c, 1.0), g = clamp(c, 0.0, 1.0);
        float slant = 6.0 * g * (1.0 - g) * inside * sin(a) / 1.15 * ${(GROOVE * REEDS).toFixed(3)};
        vec3 t = vec3(-q.y, q.x, 0.0) / r;
        vec3 m = normalize(n - t * slant * edge * 0.62 * side);
        float low = g * g * (3.0 - 2.0 * g);
        vec3 sharp = metal(q, m, v, uMetal * mix(1.0, mix(0.92, 0.22, low), edge), 0.17, uMetal, 9.0);
        vec3 far = fine < 1.0 ? 0.5 * uMetal * (lit(q, reflect(-v, normalize(n - t * 0.75 * edge)), 0.12) + lit(q, reflect(-v, normalize(n + t * 0.75 * edge)), 0.12)) * 0.66 : vec3(0.0);
        col = mix(far, sharp, fine);
      } else {
        col = metal(q, n, v, uMetal, sqrt(sqrt(0.000244 + 0.75 * min(bend, 0.3))), uMetal, 9.0);
      }
    }

    gl_FragColor = vec4(finish(col) * uFade, uFade);
  }`;

export function coinMaterial(THREE) {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      tRelief: { value: null }, tLook: { value: null },
      uFrame: { value: new THREE.Matrix3() }, uEye: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) },
      uMetal: { value: new THREE.Vector3() }, uEnamel: { value: new THREE.Vector3() }, uAccent: { value: new THREE.Vector3() },
      uSpot: { value: new THREE.Vector3() }, uSpotAt: { value: new THREE.Vector3() },
      uEngine: { value: new THREE.Vector4() }, uFlip: { value: 1 }, uBack: { value: 0 },
      uGlazed: { value: 0 }, uMilk: { value: 0 }, uHeight: { value: 1 }, uFade: { value: 1 }, uTone: { value: 1 },
    },
  });
}
