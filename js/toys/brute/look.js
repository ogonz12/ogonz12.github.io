// The shaders: how the wall is lit and what everything on it is made of.
//
// The light is worked out on the wall itself. Seen straight from the front the wall is a landscape of heights; one pass
// draws that landscape, a second one walks through it towards the sun and towards the sky and writes down how much of
// each gets to every point. That gives soft shadows and dark corners for the price of one look-up later on.
// It is done with all doors shut, so a door that swings takes its light along. What an open door throws on its neighbours
// is a rectangle in the way of the sun: that is worked out exactly, in a second, small map, with the light from inside.
import { FULL } from './gl.js';
import { REACH } from './letters.js';
import { WHEEL } from './shapes.js';
import { LOOK } from './wall.js';

export const DOORS = 72;                    // the most doors there can be
const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
const SUN = unit([-0.75, 0.50, 0.44]);      // low, from the upper left
const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (v) => `vec3(${v.map((c) => c.toFixed(5)).join(', ')})`;

export const UNITS = { uRoom: 0, uLight: 1, uHigh: 2, uGrain: 3, uAtlas: 4, uTable: 5, uWords: 6, uCast: 7, uStreak: 8 };

/* ---------- where things are ---------- */

const PLACE = `
uniform mat4 uCam;
uniform vec4 uDoor[${DOORS}];   // where it hangs (x, z), and how far it is open (cos, sin)
uniform vec4 uMood[${DOORS}];   // the knob, red light inside, sea glass, how far it is open (0 to 1)
void swing(float door, inout vec3 p, inout vec3 n) {
  if (door < -0.5) return;
  vec4 d = uDoor[int(door + 0.5)];
  vec2 q = p.xz - d.xy;
  p.xz = d.xy + vec2(q.x * d.z - q.y * d.w, q.x * d.w + q.y * d.z);
  n.xz = vec2(n.x * d.z - n.z * d.w, n.x * d.w + n.z * d.z);
}`;

export const SLAB = `${PLACE}
layout(location = 0) in vec4 aCorner;
layout(location = 1) in vec4 aRow;
layout(location = 2) in vec4 aAt;
layout(location = 3) in vec4 aSize;
layout(location = 4) in vec4 aHole;
layout(location = 5) in vec4 aKind;
layout(location = 6) in vec4 aTint;
centroid out vec3 vPos, vNormal, vRest, vRestN;
centroid out vec2 vAt;
flat out vec4 vSize, vHole, vKind, vTint, vMood;
void main() {
  float cut = mod(aKind.w, 2.0), latch = mod(floor(aKind.w / 2.0), 2.0), flip = step(3.5, aKind.w), over = max(aRow.y, 0.0) * 1.5707963;
  bool hole = aRow.x > 0.5 && aRow.x < 1.5;
  vec4 size = hole ? aHole : aSize;
  float back = size.w * mix(1.0 - cos(over), max(aRow.y, 0.0), cut), down = size.w * mix(1.0 - sin(over), 1.0 - max(aRow.y, 0.0), cut);
  float tilt = (size.w < 0.02 ? 1.0 : mix(aRow.z, aRow.w, cut)) * 1.5707963;
  vec2 p = aCorner.xy * (size.xy - size.z) + aCorner.zw * (size.z + (hole ? back : -back));
  if (aRow.x > 1.5) p = vec2(0.0);
  float z = aRow.y < -0.5 ? (size.w < 0.02 ? 0.0 : -aAt.w) : -down; // the tiles of the wall have no outer sides: they would only shimmer through
  vec3 n = vec3(aCorner.zw * cos(tilt) * (hole ? -1.0 : 1.0), sin(tilt));
  if (flip > 0.5) { z = -z; n.z = -n.z; }
  float owner = aKind.x < -0.5 ? aKind.z : aKind.x;
  vMood = owner < -0.5 || owner >= ${f(DOORS)} ? vec4(0.0) : uMood[int(owner + 0.5)];
  float a = latch * vMood.x + (abs(aKind.y - ${f(LOOK.paper)}) < 0.5 ? aHole.x : 0.0);
  mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 pos = vec3(aAt.xy + r * p, aAt.z + z);
  n.xy = r * n.xy;
  vRest = pos; vRestN = n;
  swing(aKind.x, pos, n);
  vPos = pos; vNormal = n; vAt = p; vSize = aSize; vHole = aHole; vKind = aKind; vTint = aTint;
  gl_Position = uCam * vec4(pos, 1.0);
}`;

const TURN = Math.PI * 2 / WHEEL.rows, TOOTH = TURN / WHEEL.teeth;
// fine: with milled rims. The mesh only ever turns by one tooth, then it starts again: nobody can tell.
export const wheelPlace = (fine, steps) => `${PLACE}
layout(location = 0) in vec4 aCorner;
layout(location = 1) in vec3 aFace;
layout(location = 2) in vec4 aAt;      // middle of the axle, radius
layout(location = 3) in vec4 aTurn;    // width, where the strip stands at the start and at the end of the picture, what the blank shows
layout(location = 4) in vec4 aState;   // ink, door, size of the letters, how far round it can be seen
centroid out vec3 vPos, vNormal, vRest, vRestN;
out vec3 vOn;                          // angle, across, 1 on the rims
flat out vec4 vAxle, vTurn, vState;
flat out float vOpen, vHeat;           // of its door: how far it is open, and the red light behind it
void main() {
  float R = aAt.w, slim = clamp(aTurn.x / (R * 0.88), 0.62, 1.0), fast = clamp(abs(aTurn.z - aTurn.y) * 5.0 - 0.25, 0.0, 1.0);
  float turn = aCorner.x * ${fine ? f(steps / 6 / 2 * TOOTH) : f(WHEEL.open + 0.06)}, low = aCorner.w;
  ${fine ? `turn += (fract(aTurn.z * ${f(WHEEL.teeth)}) - 0.5) * ${f(TOOTH)} * (1.0 - step(0.999, fast));
  float k = mod(floor((aCorner.x * 0.5 + 0.5) * ${f(steps)} + 0.5), 6.0);
  low += aFace.z * (1.0 - fast) * ${f(WHEEL.tooth)} * (k > 2.5 && k < 4.5 ? 1.0 : 0.0);` : ''}
  turn = clamp(turn, -aState.w - 0.08, aState.w + 0.08); // the rest is behind the plate
  float r = R * (1.0 - low), x = aCorner.y * (aTurn.x * 0.5 - aCorner.z * R * slim);
  vec3 n = normalize(vec3(aFace.x, aFace.y * sin(turn), aFace.y * cos(turn))), pos = aAt.xyz + vec3(x, r * sin(turn), r * cos(turn));
  vRest = pos; vRestN = n; vOpen = uMood[int(aState.y + 0.5)].w; vHeat = uMood[int(aState.y + 0.5)].y;
  swing(aState.y, pos, n);
  vPos = pos; vNormal = n; vOn = vec3(turn, x, aFace.z);
  vAxle = vec4(aAt.xyz, R); vTurn = aTurn; vState = aState;
  gl_Position = uCam * vec4(pos, 1.0);
}`;

export const BOX = `${PLACE}
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aFace;
layout(location = 2) in vec4 aAt;      // middle, half width, half height
layout(location = 3) in vec4 aState;   // front, depth, door, dice
centroid out vec3 vPos, vNormal, vRest, vRestN, vIn;
flat out vec4 vMood, vState;
void main() {
  vec3 pos = vec3(aAt.xy + aCorner.xy * aAt.zw, aState.x - aCorner.z * aState.y);
  vPos = vRest = pos; vNormal = vRestN = aFace; vIn = aCorner; vMood = uMood[int(aState.z + 0.5)]; vState = vec4(aAt.zw, aState.yw);
  gl_Position = uCam * vec4(pos, 1.0);
}`;

// A soft light in the air, or on the wall.
export const CARD = `${PLACE}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aAt;      // middle, half size
layout(location = 2) in vec4 aState;   // in front of the wall, red, sea glass, how much larger than the thing that shines
out vec2 vOn;
flat out vec4 vAt, vState;
void main() {
  vOn = aCorner * (aAt.zw + aState.w); vAt = aAt; vState = aState;
  gl_Position = uCam * vec4(aAt.xy + vOn, aState.x, 1.0);
}`;

/* ---------- the light on the wall ---------- */

export const HEIGHT = 'centroid in vec3 vRest;\nout vec4 o;\nvoid main() { o = vec4(vRest.z, 0.0, 0.0, 1.0); }';

export const lightPass = (steps, ways) => `
uniform sampler2D uHigh;
uniform vec3 uGrid;                    // units to texture (x, y), texels per unit
in vec2 vUv;
out vec4 o;
float high(vec2 at, float wide) { return textureLod(uHigh, at, log2(max(1.0, wide * uGrid.z))).r; }
void main() {
  float here = textureLod(uHigh, vUv, 0.0).r;
  // towards the sun: the further away something stands in its way, the softer its shadow
  const vec3 sun = ${v3(SUN)};
  vec2 way = normalize(sun.xy);
  float rise = sun.z / length(sun.xy), top = -9.0, t = 1.0, there = 1.0, wide = 1.0;
  for (int i = 0; i < ${steps}; i++) {
    float soft = 0.42 + t * 0.055, over = (high(vUv + way * t * uGrid.xy, soft) - here - 0.35 - t * rise) / soft, on = max(1.1, t * ${f(steps > 50 ? 0.046 : 0.062)});
    if (over > top) { top = over; there = t; wide = on; }
    if (top > 1.0 || t > 165.0) break; // with all doors shut no shadow is longer
    t += on;
  }
  // what stood highest between two looks may have been missed: closer and closer around it
  if (top > -2.5 && top < 1.0) for (int i = 0; i < 4; i++) {
    wide *= 0.5;
    for (int k = -1; k < 2; k += 2) {
      float near = max(0.5, there + float(k) * wide), soft = 0.42 + near * 0.055, over = (high(vUv + way * near * uGrid.xy, soft) - here - 0.35 - near * rise) / soft;
      if (over > top) { top = over; t = near; }
    }
    there = mix(there, t, step(abs(t - there), wide * 1.01));
  }
  float lit = 1.0 - smoothstep(-1.0, 1.0, top);
  // towards the sky, in every direction
  float open = 0.0;
  for (int k = 0; k < ${ways}; k++) {
    float a = (float(k) + 0.37) * ${f(Math.PI * 2 / ways)}, most = 0.0, far = 2.2;
    vec2 d = vec2(cos(a), sin(a));
    for (int i = 0; i < 6; i++) {
      float up = (high(vUv + d * far * uGrid.xy, far * 0.42) - here - 0.4) / far;
      most = max(most, up * (1.0 - float(i) * 0.11));
      far *= 2.35;
    }
    open += 1.0 / (1.0 + most * most);
  }
  open /= ${f(ways)};
  o = vec4(lit, open, 0.0, 0.0);
}`;

// What open doors keep away from the wall: the sun (exactly: where does the ray go through the door?) and some of the sky.
// Not from themselves: the map is read where a point is while its door is shut, and the front of a door faces the light.
export const SHADE = `
uniform vec4 uLeaf[${DOORS * 2}];      // of every open door: where it hangs (x, z), cos, sin; and its middle (y), half height, width
uniform int uOpen;
uniform vec4 uField;                   // from the texture to units: scale, offset
in vec2 vUv;
out vec4 o;
void main() {
  const vec3 sun = ${v3(SUN)};
  vec2 p = vUv * uField.xy + uField.zw;
  float lit = 1.0, open = 1.0;
  for (int i = 0; i < uOpen; i++) {
    vec4 d = uLeaf[i * 2], e = uLeaf[i * 2 + 1];
    vec2 q = vec2(d.x - p.x, d.y - 8.0);
    float det = d.z * sun.z - sun.x * d.w, t = (d.z * q.y - d.w * q.x) / det, u = (sun.x * q.y - sun.z * q.x) / det, y = p.y + t * sun.y - e.x;
    float soft = 1.6 + max(t, 0.0) * 0.045;
    float cover = smoothstep(-soft, soft, u) * (1.0 - smoothstep(-soft, soft, u - e.z)) * (1.0 - smoothstep(-soft, soft, abs(y) - e.y)) * smoothstep(0.0, 6.0, t);
    float other = 1.0 - step(d.x, p.x) * step(p.x, d.x + e.z + 4.0) * step(abs(p.y - e.x), e.y + 2.0);
    lit = min(lit, 1.0 - cover * other);
    float high = e.z * d.w, away = max(p.x - d.x - e.z * d.z, 4.0), k = high / away;
    open *= 1.0 - 0.42 * k * k / (1.0 + k * k) * (1.0 - smoothstep(-0.4, 0.7, (abs(p.y - e.x) - e.y) / (high + 1.0))) * step(d.x, p.x) * other;
  }
  o = vec4(lit, open, 0.0, 0.0);
}`;

// Red light from an open door, or from around the big lock (less than zero), and the light of the sea glass, laid over that map.
export const SPILL = `
in vec2 vOn;
flat in vec4 vAt, vState;
out vec4 o;
void main() {
  vec2 q = abs(vOn) - vAt.zw;
  float away = length(max(q, 0.0)), k = max(0.0, 1.0 - away / vState.w);
  float sea = max(0.0, 1.0 - abs(max(q.x, q.y) < 0.0 ? max(q.x, q.y) * 2.6 : away) / vState.w);
  o = vec4(0.0, 0.0, max(vState.y * k * k * k, -vState.y * sea * sea * sea), vState.z * sea * sea * sea);
}`;

/* ---------- what the metal reflects ---------- */

// A room of soft boxes. Every smaller copy of it is softer, for rougher metal.
export const ROOM = `
uniform int uSide;
uniform float uSoft;
in vec2 vUv;
out vec4 o;
float box(vec3 d, vec3 to, vec3 right, vec2 size) {
  vec3 z = normalize(to), x = normalize(right - z * dot(right, z)), y = cross(z, x);
  float ahead = dot(d, z);
  if (ahead < 0.03) return 0.0;
  vec2 q = vec2(dot(d, x), dot(d, y)) / ahead, w = vec2(uSoft + 0.025), e = smoothstep(-w, w, q + size) - smoothstep(-w, w, q - size);
  return e.x * e.y * smoothstep(0.03, 0.3, ahead);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec3 d = uSide == 0 ? vec3(1.0, -p.y, -p.x) : uSide == 1 ? vec3(-1.0, -p.y, p.x) : uSide == 2 ? vec3(p.x, 1.0, p.y) : uSide == 3 ? vec3(p.x, -1.0, -p.y) : uSide == 4 ? vec3(p.x, -p.y, 1.0) : vec3(-p.x, -p.y, -1.0);
  d = normalize(d);
  const vec3 X = vec3(1.0, 0.0, 0.0), Y = vec3(0.0, 1.0, 0.0);
  vec3 c = mix(vec3(0.115, 0.085, 0.060), vec3(0.075, 0.105, 0.120), smoothstep(-0.7, 0.7, d.y));
  c += vec3(1.00, 0.80, 0.56) * 7.5 * box(d, ${v3(SUN)}, Y, vec2(0.46, 0.24));          // the window with the sun
  c += vec3(1.00, 0.95, 0.88) * 2.7 * box(d, vec3(-0.25, 0.58, 0.82), X, vec2(2.4, 0.15)); // a long light over the head of the viewer
  c += vec3(1.00, 0.94, 0.86) * 0.78 * box(d, vec3(-0.22, -0.02, 1.0), X, vec2(1.05, 0.30)); // the bright wall behind him
  c += vec3(1.00, 0.70, 0.44) * 0.62 * box(d, vec3(-0.1, -0.86, 0.5), X, vec2(1.9, 0.30));  // sun on the floor
  c += vec3(0.42, 0.72, 0.78) * 1.25 * box(d, vec3(0.93, 0.10, 0.36), Y, vec2(1.2, 0.20));   // sky in a window on the right
  c = mix(c, vec3(0.52, 0.395, 0.265) * (0.75 + 0.35 * d.y), 1.0 - smoothstep(-0.30 - uSoft * 0.5, 0.05 + uSoft * 0.5, d.z)); // the wall itself, in the sun
  o = vec4(c, 1.0);
}`;

/* ---------- light and matter ---------- */

const MATTER = `
centroid in vec3 vPos, vNormal, vRest, vRestN;
uniform samplerCube uRoom;
uniform sampler2D uLight, uHigh, uGrain, uCast;
uniform vec3 uEye;
uniform vec4 uMap;                     // units to light map: scale, offset
uniform vec4 uDay;                     // where the patch of sun is (x, y), its scale, how strong the sun is
uniform vec3 uTime;                    // one pixel in units, seconds, how much of the room is left (0 to 1)
out vec4 o;
const vec3 TO_SUN = ${v3(SUN)}, SUNLIGHT = vec3(1.00, 0.850, 0.655) * 1.52;
const vec3 RED = vec3(1.0, 0.085, 0.020), AQUA = vec3(0.22, 0.92, 0.80), INK = vec3(0.0060, 0.0260, 0.0330), SIGNAL = vec3(0.92, 0.052, 0.014);

float openNow = 0.0;                   // how far the door that this point is on stands open
float square(float x) { return x * x; }
float hash(float n) { return fract(sin(n * 12.9898) * 43758.547); }

// The sun comes through a tall window with bars.
float pane(vec3 p) {
  vec2 g = (p.xy - TO_SUN.xy / TO_SUN.z * p.z - uDay.xy) / uDay.z;
  float u = g.x, v = g.y - TO_SUN.y / TO_SUN.x * g.x, s = 0.045;
  float a = smoothstep(-1.0 - s, -1.0 + s, u) - smoothstep(1.0 - s, 1.0 + s, u), b = smoothstep(-0.74 - s, -0.74 + s, v) - smoothstep(0.74 - s, 0.74 + s, v);
  float bars = 1.0 - 0.80 * exp(-square((abs(u) - 0.36) / 0.026)) , across = 1.0 - 0.80 * exp(-square((v + 0.17) / 0.026));
  return a * b * min(bars, across);
}

vec3 room(vec3 d, float blur) { return textureLod(uRoom, normalize(d * 5.0 + vec3(vPos.xy / 700.0, 0.0)), blur).rgb; }

// What a point is made of
struct Stuff { vec3 n, paint, metal, across, glow; float spread, blur, coat, pit, spark, most; }; // spark, most: how bright the sun and the room may shine in it

vec3 develop(vec3 c) {
  float low = min(c.r, min(c.g, c.b)), off = low < 0.08 ? low - 6.25 * low * low : 0.04;
  c -= off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak > 0.76) { float d = 0.24, to = 1.0 - d * d / (peak + d - 0.76); c *= to / peak; c = mix(vec3(to), c, 1.0 / (0.15 * (peak - to) + 1.0)); }
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, step(0.0031308, c));
}

vec3 light(Stuff s, vec3 face) {
  vec3 v = normalize(uEye - vPos), n = normalize(s.n);
  if (dot(n, v) < 0.02) n = normalize(n + v * (0.02 - dot(n, v)));
  // the light is looked up where this point is while the door is shut. Beside a wall it is read there, not in the gap below
  float side = 1.0 - max(vRestN.z, 0.0);
  vec2 at = (vRest.xy + vRestN.xy * (0.8 + 6.5 * side * side)) * uMap.xy + uMap.zw;
  // the edge of an open door has nothing beside it any more, and what swings in from beyond the window is not on the map
  float bare = openNow * smoothstep(0.02, 0.35, side), off = smoothstep(1.0 - 8.0 * uMap.x, 1.0, at.x);
  vec4 map = mix(mix(texture(uLight, at), vec4(1.0), off), vec4(1.0, 0.82, 0.0, 0.0), bare), door = texture(uCast, at);
  door = mix(door, vec4(1.0, 1.0, 0.0, 0.0), openNow);
  // behind something, seen from the side: the map only knows what is in front
  float under = smoothstep(5.0, 16.0, textureLod(uHigh, at, 0.0).r - vRest.z);
  under = max(under, (1.0 - smoothstep(-5.0, -1.0, vRest.z)) * side) * (1.0 - max(bare, off));
  float sun = map.r * door.r * (1.0 - under) * pane(vPos) * uDay.w, sky = mix(map.g, 0.20, under) * door.g * s.pit;
  float ndl = dot(n, TO_SUN), ndv = max(dot(n, v), 0.03);
  vec3 day = SUNLIGHT * max(ndl, 0.0) * sun, air = (textureLod(uRoom, n, 5.0).rgb * 0.44 + vec3(0.070, 0.108, 0.150)) * sky * uTime.z;
  vec3 red = RED * door.b * 1.5 * (0.45 + 0.55 * max(n.z, 0.0)), sea = AQUA * door.a * 1.2;
  vec3 c = s.paint * (day + air + red + sea) + s.glow;

  float dim = mix(0.12, 1.0, sky) * uTime.z;
  if (s.metal.g > 0.0) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      float k = (float(i) - 2.0) * 0.5;
      sum += room(reflect(-v, normalize(n + s.across * k * s.spread)), s.blur) * (1.0 - 0.36 * abs(k));
    }
    sum *= dim / ${f(5 - 0.36 * 3)};
    sum *= min(1.0, s.most / max(sum.r, 0.001)); // a flat plate that catches the window whole would only be white
    // the sun itself, drawn out across the brush marks
    vec3 h = normalize(TO_SUN + v), along = cross(n, s.across);
    float nh = max(dot(n, h), 0.05), a = 0.11 + s.spread * 1.15, b = 0.055 + s.blur * 0.055;
    float glint = exp(-(square(dot(h, s.across) / a) + square(dot(h, along) / b)) / (nh * nh)) / (a * b * 22.0 * max(ndv, 0.25)) * smoothstep(-0.04, 0.22, ndl);
    c += s.metal * (sum + SUNLIGHT * sun * (min(glint, s.spark) + 0.16 * max(ndl, 0.0)) + red * 0.75 + sea * 0.6);
  }
  if (s.coat > 0.0) {
    float f = s.coat * (0.045 + 0.955 * pow(clamp(1.0 - ndv, 0.0, 1.0), 5.0));
    vec3 h = normalize(TO_SUN + v);
    float a = 0.10 + s.blur * 0.06, g = exp(-(1.0 - square(dot(n, h))) / (a * a)) / (a * a * 12.6) * step(0.0, ndl);
    c += f * (room(reflect(-v, n), s.blur) * dim * 1.25 + SUNLIGHT * sun * g);
  }
  return c;
}

void finish(vec3 c) {
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  o = vec4(develop(c) + (grain - 0.5) / 255.0, 1.0);
}

// Letters cut into metal and filled with ink. d: how far inside the outline, rise: which way that grows, wide: width of the slope.
void engrave(inout Stuff s, float d, vec2 rise, vec3 right, vec3 up, float wide, vec3 ink, float inShade) {
  float px = uTime.x * 0.75, inside = clamp(d / px * 0.5 + 0.5, 0.0, 1.0), floor_ = clamp((d - wide) / px * 0.5 + 0.5, 0.0, 1.0);
  float slope = inside * (1.0 - floor_);
  float l = length(rise), facing = l > 0.001 ? dot(rise / l, vec2(-0.832, 0.555)) : 0.0;
  s.n = normalize(s.n + (right * rise.x + up * rise.y) * slope * 0.9);
  s.paint = mix(s.paint, ink * (1.0 - 0.62 * inShade), floor_);
  s.metal *= mix(1.0, mix(0.10, 1.15, smoothstep(-0.1, 0.85, facing)), slope) * (1.0 - floor_);
  s.coat = mix(s.coat, 0.55, floor_);
}`;

const PARTS = `
centroid in vec2 vAt;
flat in vec4 vSize, vHole, vKind, vTint, vMood;
uniform sampler2D uWords;
float edge(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec2 outward(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return (q.x > 0.0 && q.y > 0.0 ? normalize(q) : q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) * sign(p); }
float brushed(vec2 p) { return texture(uGrain, p * vec2(0.00012, 0.0075)).r + texture(uGrain, p * vec2(0.00031, 0.0032) + 0.37).r - 1.0; }
`;

export const PART = `${MATTER}${PARTS}
void main() {
  int look = int(vKind.y + 0.5);
  vec3 face = normalize(vNormal), n = face;
  float own = vKind.x < -0.5 ? 0.0 : vKind.x + 1.0;
  Stuff s = Stuff(n, vec3(0.0), vec3(0.0), vec3(0.0, 1.0, 0.0), vec3(0.0), 0.2, 1.0, 0.0, 1.0, 0.22, 0.66);
  bool top = vRestN.z > 0.9;
  if (vKind.x > -0.5) openNow = vMood.w;
  // no door hangs perfectly flat
  if (own > 0.5) s.n += vec3((hash(own) - 0.5) * 0.020, (hash(own + 7.0) - 0.5) * 0.014, 0.0);

  if (look == ${LOOK.paper}) {
    // an envelope with a red lamp behind it: the back with its flap, or the front with a stamp
    vec2 q = vAt / vSize.xy;
    float line = 0.0, light_ = 0.0;
    if (vHole.y < 0.5) {
      float d = (q.y - mix(-0.02, 1.0, abs(q.x))) * vSize.y;
      line = exp(-square(d / 0.9)) * 0.55; light_ = 0.16 * smoothstep(0.0, 1.2, d) + 0.22 * exp(-square((d - 1.7) / 0.8));
    } else {
      vec2 stamp = abs(q - vec2(0.76, 0.58)) - vec2(0.13, 0.24);
      light_ = 0.55 * (1.0 - smoothstep(0.0, 0.03, max(stamp.x, stamp.y)));
      vec2 row = vec2(abs(q.x + 0.10), abs(abs(q.y + 0.22) - 0.16));
      line = 0.42 * (1.0 - smoothstep(0.36, 0.38, row.x)) * (1.0 - smoothstep(0.035, 0.055, row.y));
    }
    float rim = top ? smoothstep(0.80, 1.0, q.y) * 0.35 : 0.9, lamp = 0.34 + 0.22 * q.y + rim + light_;
    vec3 warm = mix(vec3(0.40, 0.010, 0.002), vec3(1.05, 0.155, 0.042), clamp(lamp, 0.0, 1.0)) * (0.35 + 0.85 * lamp) * (1.0 - line) * vMood.y;
    finish(warm + vec3(0.11, 0.095, 0.075) * (0.4 + 0.6 * lamp) * (1.0 - line) * (1.0 - 0.8 * vMood.y));
    return;
  }
  if (look == ${LOOK.wall}) {
    float g = brushed(vPos.yx);
    s.metal = vTint.rgb * (0.88 + 0.16 * g); s.across = vec3(1.0, 0.0, 0.0); s.spread = 0.26; s.blur = 2.0;
    s.n += vec3(g * 0.05, 0.0, 0.0);
    if (!top) { float in_ = 1.0 - smoothstep(-26.0, 2.0, vPos.z); s.pit = 1.0 - 0.75 * in_; s.glow = RED * vMood.y * vMood.w * 1.0 * (0.35 + 0.65 * smoothstep(-60.0, 0.0, vPos.z)); s.metal *= 1.0 - 0.5 * vMood.w * vMood.y; }
  } else if (look == ${LOOK.enamel}) {
    float d = -edge(vAt, vSize.xy, vSize.z), at = vSize.z * 0.80, w = vSize.w * 0.42;
    vec2 out_ = outward(vAt, vSize.xy, vSize.z);
    float dent = (d - at) / w, deep = exp(-dent * dent);
    s.n += vec3(out_ * deep * 0.72, 0.0) * (top ? 1.0 : 0.0);
    s.n += vec3(texture(uGrain, vAt * 0.021).r - 0.5, texture(uGrain, vAt * 0.021 + 0.5).r - 0.5, 0.0) * 0.012;
    s.paint = vTint.rgb * (0.985 + 0.03 * texture(uGrain, vAt * 0.0031 + own * 0.17).r); s.coat = 1.0; s.blur = 0.8;
    s.pit = 1.0 - 0.22 * exp(-square((d - at + w * 1.4) / w)) * (top ? 1.0 : 0.0);
  } else if (look == ${LOOK.plate}) {
    float g = brushed(vAt);
    s.metal = vTint.rgb * (0.92 + 0.17 * g); s.spread = 0.24; s.blur = 1.5;
    s.n += vec3(0.0, g * 0.07, 0.0);
  } else if (look == ${LOOK.turned} || look == ${LOOK.screw}) {
    float r = length(vAt); vec2 to = r > 0.001 ? vAt / r : vec2(1.0, 0.0);
    float ring = texture(uGrain, vec2(r * 0.0085, 0.3 + own * 0.013)).r - 0.5;
    s.metal = vTint.rgb * (0.95 + 0.30 * ring); s.across = vec3(to, 0.0); s.spread = 0.22; s.blur = 1.1; s.n += vec3(to * ring * 0.16, 0.0);
    if (look == ${LOOK.screw}) {
      float t = vKind.z, l = abs(dot(vAt, vec2(cos(t), sin(t)))), w = vSize.x * 0.16, slot = 1.0 - smoothstep(w - uTime.x * 0.6, w + uTime.x * 0.6, l);
      s.n += vec3(-to * 0.16 * r / vSize.x, 0.0) * -1.0;
      s.pit = 1.0 - 0.86 * slot; s.metal *= 1.0 - 0.80 * slot;
    }
  } else if (look == ${LOOK.barrel}) {
    float k = abs(vAt.y) / vSize.y, line = exp(-square((k - 0.34) * vSize.y / 0.75));
    s.metal = vTint.rgb * (1.0 - 0.72 * line); s.across = vec3(0.0, 1.0, 0.0); s.spread = 0.10; s.blur = 0.7; s.pit = 1.0 - 0.6 * line; s.spark = 1.15; s.most = 9.0;
  } else if (look == ${LOOK.name}) {
    float g = brushed(vAt + own * 31.0);
    s.metal = vTint.rgb * (0.94 + 0.22 * g); s.spread = 0.22; s.blur = 1.5; s.n += vec3(0.0, g * 0.08, 0.0);
    if (top) {
      vec2 size = vec2(textureSize(uWords, 0)), at = vHole.xy + (vec2(144.0, 24.0) + vec2(vAt.x, -vAt.y) * vHole.z) / size, e = vec2(0.7) / size;
      if (abs(vAt.x) * vHole.z < 143.0 && abs(vAt.y) * vHole.z < 23.0) {
        float far = ${f(REACH * 2)} / vHole.z, d = (texture(uWords, at).r - 0.5) * far;
        vec2 rise = vec2(texture(uWords, at + vec2(e.x, 0.0)).r - texture(uWords, at - vec2(e.x, 0.0)).r, texture(uWords, at - vec2(0.0, e.y)).r - texture(uWords, at + vec2(0.0, e.y)).r) * ${f(REACH / 0.7)};
        float shade = 1.0 - smoothstep(-0.2, 0.7, (texture(uWords, at + vec2(TO_SUN.x, -TO_SUN.y) * 1.3 * vHole.z / size).r - 0.5) * far);
        engrave(s, d, rise, vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), 0.35, INK, shade);
      }
    }
  } else if (look == ${LOOK.glass}) {
    float hot = min(1.0, vMood.y * 2.0), on = max(vMood.z, hot);
    s.paint = mix(vec3(0.16, 0.36, 0.33), vec3(0.05), on); s.coat = 1.6 - hot; s.blur = 0.3;
    s.glow = AQUA * vMood.z * 1.1 + RED * hot * 0.90;
  } else if (look == ${LOOK.well}) {
    s.metal = vec3(0.16, 0.15, 0.14); s.spread = 0.3; s.blur = 2.5; s.pit = 0.5 - 0.4 * vMood.y; s.glow = RED * vMood.y * 0.80;
  } else if (look == ${LOOK.back}) {
    s.metal = vec3(0.40, 0.39, 0.38); s.spread = 0.3; s.blur = 2.0; s.pit = 0.35;
    float far = (vAt.x + vSize.x) / (2.0 * vSize.x);
    s.glow = RED * vMood.y * mix(1.5, 0.35, far) * (1.0 - 0.45 * square(vAt.y / vSize.y));
  } else {
    s.metal = vTint.rgb; s.across = vec3(1.0, 0.0, 0.0); s.spread = 0.05; s.blur = 0.5; s.spark = 1.15; s.most = 9.0;
  }
  finish(light(s, face));
}`;

/* ---------- the letters ---------- */

export const wheelLook = (fine, count, taps) => `${MATTER}
in vec3 vOn;
flat in vec4 vAxle, vTurn, vState;
uniform sampler2D uAtlas, uTable, uStreak;
const float STRIP = ${f(count)}, ROW = ${f(TURN)};

flat in float vOpen, vHeat;

// How far inside a letter: strip position s, x in cells
float field(float s, float x, float room_, out vec2 rise) {
  float i = floor(s + 0.5), y = s - i, c = mod(i, STRIP);
  if (c < 0.5) c = vTurn.w;
  rise = vec2(0.0);
  if (c < 0.5) return -1.0;
  float wide = texelFetch(uTable, ivec2(int(c + 0.5), 0), 0).r * vState.z, squeeze = min(1.0, room_ / max(wide, 0.01));
  vec2 uv = vec2(x / squeeze, y) / vState.z + 0.5;
  if (uv.x < 0.02 || uv.x > 0.98 || uv.y < 0.02 || uv.y > 0.98) return -1.0;
  vec2 grid = vec2(16.0, 8.0), at = (vec2(mod(c, 16.0), floor(c / 16.0)) + uv) / grid, size = vec2(textureSize(uAtlas, 0));
  float level = max(0.0, log2(uTime.x / (vAxle.w * ROW * vState.z) * size.x / 16.0));
  float d = textureLod(uAtlas, at, level).r - 0.5;
  ${fine ? `vec2 e = vec2(1.0) / size;
  rise = vec2(textureLod(uAtlas, at + vec2(e.x, 0.0), level).r - textureLod(uAtlas, at - vec2(e.x, 0.0), level).r, textureLod(uAtlas, at - vec2(0.0, e.y), level).r - textureLod(uAtlas, at + vec2(0.0, e.y), level).r) * ${f(REACH)};` : ''}
  return d * ${f(REACH * 2)} * 16.0 / size.x * vState.z;
}

void main() {
  float R = vAxle.w, cell = R * ROW, turn = vOn.x, x = vOn.y / cell, fast = abs(vTurn.z - vTurn.y), smear = clamp(fast * 5.0 - 0.25, 0.0, 1.0);
  float slim = clamp(vTurn.x / (R * 0.88), 0.62, 1.0), band = (vTurn.x * 0.5 - ${f(WHEEL.rim + WHEEL.step)} * R * slim) / cell;
  vec3 face = normalize(vNormal), n = face;
  ${fine ? `if (vOn.z > 0.5 && smear < 1.0) { vec3 q = cross(dFdx(vPos), dFdy(vPos)); float l = length(q); if (l > 1e-9) { q /= l; if (dot(q, vNormal) < 0.0) q = -q; n = normalize(mix(q, n, smear * 0.9 + 0.1)); } }` : ''}
  Stuff s = Stuff(n, vec3(0.0), vec3(0.830, 0.815, 0.790), vec3(1.0, 0.0, 0.0), vec3(0.0), 0.24, 1.45, 0.0, 1.0, 1.15, 9.0);
  openNow = vOpen;
  vec3 up = normalize(vec3(0.0, cos(turn), -sin(turn)));
  float turned = texture(uGrain, vec2(vOn.y * 0.0088 + vAxle.x * 0.013, 0.12 + vAxle.x * 0.0071)).r + texture(uGrain, vec2(vOn.y * 0.0036 + vAxle.x * 0.031, 0.62)).r - 1.0;
  bool on = abs(x) < band;
  if (on) {
    s.metal *= 0.965 + 0.20 * turned; s.n += vec3(turned * 0.09, 0.0, 0.0);
    vec3 ink = mix(INK, SIGNAL, vState.x);
    float where = turn / ROW, at0 = vTurn.y - where, at1 = vTurn.z - where, room_ = band * 1.80;
    if (fast < 0.035) {
      vec2 rise, no; float d = field(at1, x, room_, rise), wide = 0.021;
      // the cut is deep: its floor lies further back and the edge towards the sun throws a shadow on it
      float shade = d > -0.05 ? 1.0 - smoothstep(-0.004, 0.020, field(at1 + TO_SUN.y * 0.055, x + TO_SUN.x * 0.055, room_, no)) : 0.0;
      if (d > -0.05) { engrave(s, d * cell, rise * 0.9, vec3(1.0, 0.0, 0.0), up, wide * cell * vState.z, ink, shade); s.glow += ink * vState.x * 0.42 * clamp((d - wide) / 0.02, 0.0, 1.0); }
    } else {
      // moving: many looks along the way that it turned while the picture was taken
      float sum = 0.0, px = uTime.x / cell; vec2 no;
      float still = 1.0 - 0.72 * smoothstep(1.1, 2.6, fast), jitter = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
      {
        for (int i = 0; i < ${taps}; i++) sum += clamp(field(mix(at0, at1, (float(i) + 0.5 + jitter * smoothstep(0.5, 1.2, fast)) / ${f(taps)}), x, room_, no) / max(px, 0.02) * 0.5 + 0.5, 0.0, 1.0);
        sum /= ${f(taps)};
      }
      float streak = texture(uStreak, vec2(clamp(x / vState.z / min(1.0, room_ / (0.62 * vState.z)) + 0.5, 0.0, 1.0), 0.5)).r;
      sum = mix(min(streak * 1.45, 0.9), sum * mix(1.0, 1.7, smoothstep(0.7, 2.0, fast)), still);
      sum = min(sum, 1.0); s.paint = ink * sum; s.metal *= 1.0 - sum; s.coat = sum * 0.6;
    }
  } else if (abs(x) * cell > vTurn.x * 0.5 - R * 0.004) s.metal *= 0.5;
  s.pit = mix(1.0, 0.72, on ? smoothstep(band - 0.05, band, abs(x)) : 0.0);
  s.glow += RED * vHeat * 0.50 * square(smoothstep(vState.w * 0.66, vState.w + 0.02, abs(turn))); // it comes out around the wheels
  finish(light(s, face));
}`;

/* ---------- behind the doors ---------- */

export const INSIDE = `${MATTER}
centroid in vec3 vIn;
flat in vec4 vMood, vState;
void main() {
  // bare sheet metal, and a red lamp at the back that lights it
  vec3 n = normalize(vNormal);
  float depth = vIn.z, back = step(0.5, n.z), corner = min(1.0 - abs(vIn.x), 1.0 - abs(vIn.y));
  vec2 q = vIn.xy * vec2(0.85, 1.05);
  float shine = mix(0.10 + 0.75 * depth * depth, 0.30 + 0.90 * exp(-dot(q, q) * 1.3), back) * mix(0.55, 1.0, smoothstep(0.0, 0.30, corner + 1.0 - back));
  vec3 c = mix(vec3(0.42, 0.010, 0.002), vec3(1.05, 0.135, 0.034), smoothstep(0.05, 1.05, shine)) * (0.25 + 1.0 * shine) * vMood.y;
  c += vec3(0.050, 0.045, 0.040) * (0.3 + 0.7 * (1.0 - depth)) * (1.0 - 0.7 * vMood.y);
  c += SUNLIGHT * max(dot(n, TO_SUN), 0.0) * 0.04 * vMood.w * (1.0 - depth);
  finish(c);
}`;

export const GLOW = `
in vec2 vOn;
flat in vec4 vAt, vState;
out vec4 o;
void main() {
  vec2 e = abs(vOn) - vAt.zw, q = max(e, 0.0) / vState.w;
  float in_ = min(max(e.x, e.y), 0.0) / vState.w, k = max(0.0, 1.0 - length(q)), sea = max(0.0, 1.0 - length(q) + in_ * 2.6), g = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
  k = k * k * k; sea = sea * sea * sea;
  o = vec4(vec3(1.0, 0.200, 0.085) * max(k * vState.y, -sea * vState.y) + vec3(0.42, 0.95, 0.86) * sea * vState.z + g / 255.0, 0.0);
}`;

// The average of all letters on the strip, from the left edge of a cell to the right one.
export const streakPass = (count) => `
uniform sampler2D uAtlas;
in vec2 vUv;
out vec4 o;
void main() {
  float sum = 0.0;
  for (int c = 1; c < ${count}; c++) for (int y = 0; y < 20; y++) {
    vec2 uv = vec2(vUv.x, (float(y) + 0.5) / 20.0);
    sum += smoothstep(-0.02, 0.02, textureLod(uAtlas, (vec2(float(c % 16), float(c / 16)) + uv) / vec2(16.0, 8.0), 0.0).r - 0.5);
  }
  o = vec4(sum / ${f((count - 1) * 20)} * 2.0);
}`;

export { FULL };
