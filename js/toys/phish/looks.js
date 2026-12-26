// How everything looks: the shaders of the building. Light is computed in linear numbers, the picture is stored ready for the screen,
// and its fourth channel says how much a spot glows (for the bloom).
// Never a power, root or division of something that could be negative or zero: Apple's graphics cards answer with "not a number".

export const KIND = {
  PLAIN: 0, WOOD: 1, FLOOR: 2, WALL: 3, RUG: 4, CLOTH: 5, KNIT: 6, STRIPES: 7, SHIRT: 8, JACKET: 9, SKIN: 10, HAIR: 11, METAL: 12, LEAF: 13, PAPER: 14, ART: 15, BOARD: 16, BLIND: 17,
  SCREEN: 20, GLOW: 21, SHADE: 22, LED: 23,
  PANEL: 30, STONE: 31, FRAME: 32, REVEAL: 33, SIGN: 34, SLABS: 35, ROAD: 36, BARK: 37,
};
export const ROW = 12;   // texels per room in the table
export const TILES = 8;  // shadow maps per side of the atlas

const K = Object.entries(KIND).map(([k, v]) => `#define ${k} ${v}`).join('\n');

// The camera looks straight at the front of the building. A point on the front (z = 0) always lands on the same spot of the screen,
// however the eye moves; only what lies behind it or before it shifts. uEye: x, y, distance. uView: meters to clip space.
const PLACE = `
uniform vec4 uEye, uView;
const float NEAR = .12, FAR = 5.;
vec4 place(vec3 p) {
  float w = (uEye.z - p.z) / uEye.z;
  vec2 q = uEye.xy * w + (p.xy - uEye.xy);
  return vec4(q * uView.xy + uView.zw * w, w * (FAR + NEAR) / (FAR - NEAR) - 2. * FAR * NEAR / (FAR - NEAR), w);
}`;

const BODY = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;
layout(location = 3) in uvec4 aTag;
layout(location = 4) in vec2 aUv;
uniform sampler2D uBones;
// Where a point of the model is right now. Most stand still, some hang on a joint, some on a curve through three joints.
void pose(out vec3 p, out vec3 n) {
  p = aPos; n = aNormal;
  if (aTag.z == 255u) return;
  ivec2 at = ivec2(int(aTag.z) * 3, int(aTag.x));
  vec4 a = texelFetch(uBones, at, 0), b = texelFetch(uBones, at + ivec2(1, 0), 0), c = texelFetch(uBones, at + ivec2(2, 0), 0);
  if (aTag.w == 1u) {
    float t = aPos.y;
    vec3 q = mix(mix(a.xyz, b.xyz, t), mix(b.xyz, c.xyz, t), t), T = normalize(mix(b.xyz - a.xyz, c.xyz - b.xyz, t) + vec3(0., 1e-5, 0.)), S = vec3(a.w, b.w, c.w);
    S = normalize(S - T * dot(S, T) + vec3(1e-5, 0., 0.));
    vec3 D = cross(T, S);
    p = q + S * aPos.x + D * aPos.z + T * (aUv.x / 1024.);
    n = S * aNormal.x + D * aNormal.z + T * aNormal.y;
  } else {
    vec4 h = vec4(aPos, 1.);
    p = vec3(dot(a, h), dot(b, h), dot(c, h));
    n = vec3(dot(a.xyz, aNormal), dot(b.xyz, aNormal), dot(c.xyz, aNormal));
  }
}`;

const SOLID_VERT = `${PLACE}${BODY}
uniform sampler2D uRooms;
uniform float uOwn;      // 1: the point is measured from its own room, 0: from the middle of the building
flat out ivec3 vTag;
out vec3 vP, vN;
out vec4 vColor;
out vec4 vUv;
void main() {
  vec3 p, n;
  pose(p, n);
  p.xy += texelFetch(uRooms, ivec2(10, int(aTag.x)), 0).xy * uOwn;
  vP = p; vN = n; vColor = aColor;
  vUv = vec4(aUv / 1024., aPos.y, aPos.x);
  vTag = ivec3(aTag.x, aTag.y, aTag.w);
  gl_Position = place(p);
}`;

const COMMON = `
${K}
uniform sampler2D uNoise;
uniform float uTime;
// smoothstep, but one that may also run downwards. The one of the language is not defined for that.
float ramp(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
vec2 ramp(vec2 a, vec2 b, vec2 x) { vec2 t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float hash(float n) { return fract(sin(n * 12.9898 + 4.137) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 lin(vec3 c) { return c * c * (c * .305 + .695); }
vec3 film(vec3 x) { // a soft shoulder that keeps colours their colour, and lets very bright ones fade to a warm white
  float l = max(max(x.r, x.g), max(x.b, 1e-4)), t = l * (1. + l * .06) / (1. + l * .74) * (l + .012) / (l + .03);
  vec3 c = mix(x / l, vec3(1., .93, .82), ramp(1.2, 8., l) * .6) * min(t * 1.32, 1.);
  return pow(max(c, 0.), vec3(1. / 2.2));
}
float dither() { return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.; }
// a stripe of a given width every 1, soft by what one pixel covers, and gone when it is too fine to see
float stripe(float x, float wide) { float w = fwidth(x) + 1e-5, d = abs(fract(x) - .5); return ramp(.5 - wide * .5 - w, .5 - wide * .5 + w, d) * (1. - ramp(.3, .8, w)) + wide * ramp(.3, .8, w); }
float box(vec2 p, vec2 a, vec2 b) { vec2 w = fwidth(p) * .75 + 1e-5, s = ramp(a - w, a + w, p) * (1. - ramp(b - w, b + w, p)); return s.x * s.y; }
`;

/* ---------- what is on the screens ---------- */

const PAGES = `
vec3 page(vec2 u, int kind, float seed, float t) {
  vec3 white = vec3(.93, .96, .95), grey = vec3(.62, .7, .71), dark = vec3(.05, .13, .16), teal = vec3(.10, .45, .48), c = white;
  float row = floor((1. - u.y) * 12.), line = fract((1. - u.y) * 12.), h = hash(row + seed);
  if (kind == 0) { // a mailbox
    c = mix(white, dark, box(u, vec2(-1., -1.), vec2(.17, 2.)));
    c = mix(c, vec3(.78, .9, .88), box(u, vec2(.17, .72), vec2(2., .86)));
    c = mix(c, grey, box(vec2(u.x, line), vec2(.23, .3), vec2(.36 + h * .1, .62)) + .55 * box(vec2(u.x, line), vec2(.52, .3), vec2(.7 + h * .24, .62)));
    c = mix(c, vec3(.3, .55, .57), box(vec2(u.x, fract((1. - u.y) * 8.)), vec2(.03, .35), vec2(.13, .6)));
  } else if (kind == 1) { // a document
    c = mix(vec3(.66, .73, .74), white, box(u, vec2(.18, -.2), vec2(.82, .93)));
    c = mix(c, vec3(.35, .43, .46), box(vec2(u.x, fract((1. - u.y) * 16.)), vec2(.25, .3), vec2(.48 + hash(floor((1. - u.y) * 16.) + seed) * .27, .62)) * step(u.y, .82));
    c = mix(c, dark, box(u, vec2(.25, .83), vec2(.55, .87)));
  } else if (kind == 2) { // a table of numbers
    vec2 g = vec2(u.x * 7., (1. - u.y) * 13.), id = floor(g);
    c = mix(white, vec3(.7, .84, .82), step(id.y, .5) + .5 * step(id.x, .5));
    c = mix(c, vec3(.4, .5, .53), box(fract(g), vec2(.3 + hash2(id + seed) * .4, .3), vec2(.86, .66)) * step(.2, hash2(id * 1.7 + seed)));
    c = mix(c, vec3(.72, .79, .79), max(stripe(g.x, .05), stripe(g.y, .07)));
  } else if (kind == 3) { // code
    c = vec3(.045, .11, .14);
    float r = floor((1. - u.y) * 18.), l = fract((1. - u.y) * 18.), in1 = .08 + floor(hash(r + seed) * 4.) * .05;
    c = mix(c, vec3(.45, .78, .78), box(vec2(u.x, l), vec2(in1, .28), vec2(in1 + .08 + hash(r * 2.3 + seed) * .16, .66)));
    c = mix(c, vec3(.82, .84, .7), box(vec2(u.x, l), vec2(in1 + .27, .28), vec2(in1 + .3 + hash(r * 3.1 + seed) * .3, .66)) * step(.35, hash(r * 5.7 + seed)));
  } else if (kind == 4) { // a calendar
    vec2 g = vec2(u.x * 5., (1. - u.y) * 6.), id = floor(g);
    c = mix(white, dark, step(id.y, .5) * .85);
    float k = hash2(id + seed);
    c = mix(c, k > .72 ? teal : k > .5 ? vec3(.8, .72, .45) : vec3(.55, .58, .74), box(fract(g), vec2(.06, .1), vec2(.94, .5 + k * .45)) * step(.42, k) * step(.5, id.y));
    c = mix(c, grey, stripe(g.x, .03) * .6);
  } else if (kind == 5) { // a layout
    c = mix(vec3(.2, .3, .33), white, box(u, vec2(.14, .1), vec2(.8, .92)));
    c = mix(c, vec3(.2, .5, .52), box(u, vec2(.14, .5), vec2(.8, .92)));
    c = mix(c, vec3(.88, .78, .5), ramp(.13, .122, length((u - vec2(.47 + .1 * hash(seed), .7)) * vec2(1.6, 1.))));
    c = mix(c, grey, box(u, vec2(.2, .34), vec2(.6, .4)) + box(u, vec2(.2, .22), vec2(.72, .26)));
    c = mix(c, vec3(.55, .6, .8), box(vec2(u.x, fract(u.y * 7.)), vec2(.86, .15), vec2(.95, .8)));
  } else if (kind == 6) { // a chart
    float n = floor(u.x * 10.), v = .2 + .5 * hash(n + seed) * (.4 + n * .08);
    c = mix(white, teal, box(vec2(fract(u.x * 10.), u.y), vec2(.18, .1), vec2(.82, .1 + v)) * step(.5, n) * step(n, 8.5));
    c = mix(c, grey, box(u, vec2(.08, .86), vec2(.42, .92)) + stripe(u.y * 5., .02) * .4);
  } else { // a call with four people
    vec2 g = u * 2., id = floor(g), f = fract(g);
    c = mix(vec3(.3 + .3 * hash2(id + seed), .45, .5), vec3(.72, .55, .43), ramp(.17, .15, length((f - vec2(.5, .56)) * vec2(1.5, 1.))));
    c = mix(c, vec3(.16, .3, .4 + .2 * hash2(id * 3. + seed)), box(f, vec2(.24, -.1), vec2(.76, .3)));
    c *= 1. - max(stripe(g.x, .05), stripe(g.y, .06));
  }
  return c;
}
// what this window's screen shows: its own work, or the message that was just delivered. how: x mail, y form, z the attacker
vec3 shown(vec2 u, int kind, float seed, vec4 how, float t) {
  vec3 c = page(u, kind, seed, t);
  if (how.x > .001) {
    vec3 mail = mix(vec3(.72, .8, .8), vec3(1.), box(u, vec2(.1, .06), vec2(.9, .94)));
    mail = mix(mail, vec3(.2, .3, .33), box(u, vec2(.18, .78), vec2(.6, .85)) + .7 * box(vec2(u.x, fract((1. - u.y) * 11.)), vec2(.18, .3), vec2(.78, .58)) * step(.4, u.y) * step(u.y, .7));
    mail = mix(mail, vec3(.10, .45, .48), box(u, vec2(.18, .16), vec2(.55, .3)));
    c = mix(c, mail, ramp(0., .5, how.x) * step(1. - how.x, u.y + .0001));
  }
  if (how.y > .001) {
    vec3 form = mix(vec3(.8, .87, .87), vec3(1.), box(u, vec2(.22, .1), vec2(.78, .92)));
    form = mix(form, vec3(.6, .68, .69), box(u, vec2(.3, .58), vec2(.7, .68)) + box(u, vec2(.3, .4), vec2(.7, .5)));
    form = mix(form, vec3(.1, .2, .24), box(vec2(fract(u.x * 24.), u.y), vec2(.2, .43), vec2(.75, .47)) * step(.31, u.x) * step(u.x, .31 + .36 * how.y));
    form = mix(form, vec3(.10, .45, .48), box(u, vec2(.3, .2), vec2(.7, .31)));
    c = mix(c, form, ramp(0., .1, how.y));
  }
  if (how.z > .001) {
    vec3 bad = mix(vec3(1., .24, .13), vec3(1., .42, .3), box(u, vec2(.14, .16), vec2(.86, .84)) * .5);
    bad = mix(bad, vec3(1., .86, .8), box(vec2(u.x, fract((1. - u.y) * 9.)), vec2(.24, .3), vec2(.36 + .4 * hash(floor((1. - u.y) * 9.) + floor(t * 5.)), .62)) * step(.26, u.y) * step(u.y, .74));
    c = mix(c, bad, how.z);
  }
  return c;
}`;

/* ---------- the rooms ---------- */

const ROOM_FRAG = `
${COMMON}
flat in ivec3 vTag;
in vec3 vP, vN;
in vec4 vColor, vUv;
out vec4 oColor;
uniform sampler2D uRooms;
uniform sampler2DShadow uShadows;
uniform vec4 uEye;
uniform vec4 uDusk;      // light that comes in from the street, and how open the picture is
uniform float uGlow;     // how much a lit room shines out into the evening
#define R(k) texelFetch(uRooms, ivec2(k, vTag.x), 0)
${PAGES}

float shadow(vec3 p, vec3 n, vec3 lamp) {
  vec4 f = R(6), r = R(7);
  vec3 d = p + n * .035 - lamp;
  float w = dot(d, f.xyz);
  if (w < .1) return 1.;
  vec2 q = vec2(dot(d, r.xyz), dot(d, cross(r.xyz, f.xyz))) * (f.w / w);
  float edge = max(abs(q.x), abs(q.y));
  if (edge > .97) return 1.;
  float z = (4.6 + .1) / (4.6 - .1) - 2. * 4.6 * .1 / ((4.6 - .1) * w);
  z = z * .5 + .5 - .0006;
  vec2 tile = (vec2(float(vTag.x % ${TILES}), float(vTag.x / ${TILES})) + q * .5 + .5) / ${TILES}.;
  float s = texture(uShadows, vec3(tile, z)), k = (.8 + .55 * w) / 2048., a = 6.283 * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
  for (int i = 0; i < 8; i++) { float g = a + float(i) * 2.4, l = sqrt(float(i) + .6) * k; s += texture(uShadows, vec3(tile + vec2(cos(g), sin(g)) * l, z)); }
  return mix(s / 9., 1., ramp(.85, .97, edge));
}

void main() {
  int kind = vTag.y;
  vec3 p = vP, n = normalize(vN + vec3(0., 0., 1e-5)), eye = normalize(uEye.xyz - p);
  vec3 a = lin(vColor.rgb);
  vec2 u = vUv.xy;
  float gloss = vColor.a, wrap = .0, sheen = 0., extra = float(vTag.z), seed = float(vTag.x) * 7.3 + extra;
  vec4 lamp = R(0), tint = R(1), state = R(9), home = R(10);
  float on = tint.a, alarm = state.x;   // how bright the lamp burns, how far the attacker is
  vec3 warm = tint.rgb;

  /* ----- things that shine by themselves ----- */

  if (kind == SCREEN) {
    vec4 how = R(5);
    vec3 c = shown(u, int(extra + .5), seed, how, uTime) * state.w;
    float side = clamp(dot(n, eye), 0., 1.);
    c = lin(c) * mix(.8, 1.25, side) * 1.15;
    oColor = vec4(film(c) + dither(), mix(.3, .95, how.z) * state.w);
    return;
  }
  if (kind == GLOW) {
    vec3 c = mix(a, warm, .25) * (extra > 8. ? .55 : 2.6) * on + vec3(1., .2, .1) * alarm * .12;
    oColor = vec4(film(c) + dither(), (extra > 8. ? .2 : .95) * min(on, 1.));
    return;
  }
  if (kind == LED) {
    float k = step(.35, hash(floor(uTime * (1. + hash(seed) * 3.)) + seed));
    oColor = vec4(mix(vColor.rgb * (.4 + .6 * k), vec3(1., .3, .18), alarm), .5 * k);
    return;
  }

  /* ----- what things are made of ----- */

  if (kind == WALL) {
    vec2 m = u; float k = 0.;
    if (vTag.z == 1) k = stripe(m.x * 9., .5) * .11;
    else if (vTag.z == 2) { vec2 g = m * 7.; g.x += .5 * mod(floor(g.y), 2.); float d = length(fract(g) - .5), w = fwidth(d) + .001; k = ramp(.16 + w, .16 - w, d) * .22 * (1. - ramp(.1, .4, w)); }
    else if (vTag.z == 3) k = max(stripe(m.x * 2.6, .02), stripe(m.y * 1.45 + .27, .012)) * .28;
    else if (vTag.z == 4) { vec2 g = m * vec2(4.2, 11.); g.x += .5 * mod(floor(g.y), 2.); k = max(stripe(g.x, .05), stripe(g.y, .13)) * .3 - (hash2(floor(g)) - .5) * .14; }
    else if (vTag.z == 5) { vec2 g = abs(fract(m * vec2(4., 3.)) - .5); float d = abs(g.x + g.y - .5), w = fwidth(d) + .001; k = ramp(.05 + w, .05 - w, d) * .16 * (1. - ramp(.1, .4, w)); }
    a *= 1. - k;
    a *= .95 + .1 * texture(uNoise, m * .35).r;
  } else if (kind == FLOOR) {
    float row = floor(u.x / .13), len = u.y / 1.1 + hash(row * 3.7) * 7.;
    a *= .78 + .36 * hash2(vec2(row, floor(len)) + seed) + .2 * (texture(uNoise, vec2(u.x * 3., u.y * .22 + row * .37)).b - .5);
    a *= 1. - .5 * max(stripe(u.x / .13 + .5, .05), stripe(len + .5, .008));
    gloss = .42;
  } else if (kind == WOOD) a *= .8 + .42 * texture(uNoise, vec2(u.x * .22, u.y * 2.6) + hash(seed)).b;
  else if (kind == RUG) {
    vec2 g = min(u, vec2(1.9, 1.6) - u); float edge = min(g.x, g.y);
    float k = extra < 1. ? stripe(u.y * 6., .5) : extra < 2. ? stripe(u.x * 5. + u.y * 5., .5) : extra < 3. ? step(.2, fract(length(u - vec2(.95, .8)) * 4.)) : 0.;
    a = mix(a, lin(vec3(.93, .89, .8)), k * .5);
    a = mix(a, lin(vec3(.93, .89, .8)), step(.05, edge) * step(edge, .09));
    a *= .85 + .3 * texture(uNoise, u * 6.).g; wrap = .2;
  } else if (kind == BLIND) { wrap = 1.; a *= .93 + .07 * stripe(u.y * 14., .4); }
  else if (kind >= CLOTH && kind <= JACKET) {
    wrap = .22; sheen = .3;
    a *= .9 + .2 * texture(uNoise, vUv.zw * 5. + u * 3.).g;
    float t = vUv.z, around = abs(fract(u.y + .25) - .5); // 0 at the front of a body
    if (vTag.z == 1) {
      if (kind == KNIT) a *= .84 + .2 * stripe(t * 34., .5);
      else if (kind == STRIPES) a = mix(a, lin(vec3(.93, .92, .87)), stripe(t * 13., .5));
      else if (kind == SHIRT) { a *= 1. - .3 * ramp(.012, .008, abs(around - .024)) * step(.05, t); vec2 b = vec2(around * 1.1, (fract(t * 7.) - .5) / 14.); a = mix(a, vec3(.8), ramp(.009, .006, length(b)) * step(.1, t)); }
      else if (kind == JACKET) {
        float open = .012 + .085 * ramp(.45, 1., t);
        float in1 = ramp(open + .004, open - .004, around) * step(.42, t);
        a *= 1. - .35 * ramp(.014, .0, abs(around - open - .012)) * step(.4, t);
        a = mix(a, lin(vec3(.95, .94, .89)), in1);
        a = mix(a, lin(vec3(.17, .33, .38)), in1 * ramp(.0135, .0115, around) * step(fract(seed * .37), .6));
      }
    }
  } else if (kind == SKIN) { wrap = .34; sheen = .12; }
  else if (kind == HAIR) { a *= .72 + .5 * texture(uNoise, vec2(u.x * 5., u.y * .5) + seed).g; sheen = .35; wrap = .1; }
  else if (kind == LEAF) { wrap = .55; a *= .8 + .35 * ramp(.0, .5, abs(u.x - .5)); }
  else if (kind == ART) {
    float h = hash(seed), g = hash(seed + 3.); vec2 q = u - .5;
    vec3 one = lin(vec3(.93, .89, .78)), two = lin(vec3(.18, .36, .42)), three = lin(vec3(.83, .7, .4));
    float d = length(q - vec2(.12, .1) * (h - .3) * 2.);
    vec3 c = mix(one, a, step(u.y, .42 + .1 * sin(u.x * 5. + h * 6.)));
    c = mix(c, two, step(u.y, .22 + .12 * sin(u.x * 3.4 + g * 6.)));
    c = mix(c, three, ramp(.17, .165, d) * step(.4, u.y + .1 * g));
    if (h > .66) { c = mix(one, a, step(.5, fract(q.x * 2. + .5 * step(0., q.y)))); c = mix(c, two, ramp(.31, .305, length(vec2(q.x, abs(q.y) - .25)))); }
    else if (h > .4) { c = mix(one, two, step(.33, abs(q.y) + .3 * abs(q.x))); c = mix(c, a, ramp(.26, .255, length(q))); c = mix(c, three, step(length(q), .13)); }
    a = c;
  } else if (kind == BOARD) {
    vec2 g = vec2(u.x * 1.43, u.y);
    float w = .008 + fwidth(u.y), curve = abs(u.y - (.3 + .4 * ramp(.05, .5, u.x) + .04 * sin(u.x * 30. + seed)));
    vec3 ink = lin(vec3(.12, .32, .5));
    a = mix(a, ink, ramp(w, w * .3, curve) * step(.06, u.x) * step(u.x, .5) * .8);
    a = mix(a, lin(vec3(.1, .45, .42)), (box(u, vec2(.6, .55), vec2(.92, .85)) - box(u, vec2(.61, .57), vec2(.91, .83))) * .8);
    a = mix(a, lin(vec3(.2, .28, .32)), box(vec2(u.x, fract(u.y * 11.)), vec2(.6, .35), vec2(.68 + .22 * hash(floor(u.y * 11.) + seed), .6)) * step(u.y, .45) * step(.12, u.y) * .65);
  } else if (kind == PAPER) a = mix(a, lin(vec3(.45, .52, .54)), box(vec2(vUv.x * 6. + .5, fract(vUv.y * 60.)), vec2(.1, .3), vec2(.55 + .35 * hash(floor(vUv.y * 60.) + seed), .6)) * .6 * (1. - ramp(.2, .6, fwidth(vUv.y * 60.))));

  /* ----- light ----- */

  vec3 toLamp = lamp.xyz - p;
  float d2 = dot(toLamp, toLamp);
  vec3 l = toLamp / sqrt(d2 + 1e-4);
  float nl = dot(n, l);
  if (kind == LEAF || kind == BLIND) nl = mix(nl, abs(nl), .75);
  float direct = clamp((nl + wrap) / (1. + wrap), 0., 1.), s = direct > 0. ? shadow(p, n, lamp.xyz) : 0.;
  float cone = mix(1., .16 + 1.04 * ramp(-.1, .32, l.y), step(.5, state.y));   // a metal shade sends it all down
  float fall = lamp.w * 4.1 / (d2 + R(4).w);
  vec3 light = warm * on * fall * direct * s * cone;

  // corners and the places where walls meet are darker
  vec3 lo = vec3(home.x - home.z, home.y, home.w), hi = vec3(home.x + home.z, home.y + R(11).x, -.3);
  vec3 near1 = exp(-max(p - lo, 0.) * vec3(3.2, 3.6, 3.)), near2 = exp(-max(hi - p, 0.) * vec3(3.2, 3.6, 5.)), face = 1. - abs(n);
  vec3 dark = 1. - .58 * near1 * face;
  dark *= 1. - vec3(.5, .4, .0) * near2 * face;
  float ao = dark.x * dark.y * dark.z;
  vec3 bounce = R(2).rgb;
  light += bounce * on * ao * (.82 + .3 * n.y + .1 * n.z) * (.72 + .55 * exp(-d2 * .45));

  // the screen shines on whoever sits before it
  vec4 sp = R(3), sn = R(4), sc = R(8);
  vec3 toScreen = sp.xyz - p;
  float e2 = dot(toScreen, toScreen);
  vec3 v = toScreen / sqrt(e2 + 1e-4);
  float out1 = clamp(dot(-v, sn.xyz) * 1.1 + .08, 0., 1.);
  light += sc.rgb * sp.w * out1 * clamp(dot(n, v) * .8 + .2, 0., 1.) / (e2 + .12);

  // evening comes in through the window
  light += uDusk.rgb * clamp(n.z * .6 + .4, 0., 1.) * exp((p.z + .3) * .85) * (.5 + .5 * ao);

  // a window that is lost
  light += vec3(1., .17, .07) * alarm * (.34 + .5 * ao) * (.8 + .2 * n.z);

  vec3 c = a * light;
  if (kind == SKIN) c += a * vec3(.5, .13, .06) * fall * .12 * s * warm * on * clamp(1. - abs(nl) * 2.2, 0., 1.);
  if (kind == BLIND) c = a * (light * .55 + warm * on * .3) + a * uDusk.rgb;

  vec3 h = normalize(l + eye + vec3(0., 1e-4, 0.));
  float nh = clamp(dot(n, h), 0., 1.), rim = 1. - clamp(dot(n, eye), 0., 1.);
  float tight = mix(14., 180., gloss * gloss);
  c += warm * on * fall * s * step(0., nl) * pow(nh, tight) * gloss * gloss * (kind == METAL ? 2.6 : 1.5) * mix(vec3(1.), a, kind == METAL ? .7 : 0.);
  vec3 h2 = normalize(v + eye + vec3(0., 1e-4, 0.));
  c += sc.rgb * sp.w * out1 / (e2 + .3) * pow(clamp(dot(n, h2), 0., 1.), tight) * gloss * gloss * .7;
  c += a * sheen * rim * rim * rim * (bounce * on + uDusk.rgb);

  if (kind == SHADE) { // cloth and paper let light through, metal only shows its inside
    float up = u.y;
    c = extra > 1.5 ? mix(a, warm, .3) * on * (1.1 + .5 * (1. - abs(up - .4))) + c * .4 : c;
    c += vec3(1., .2, .1) * alarm * .1;
    oColor = vec4(film(c) + dither(), extra > 1.5 ? .5 * min(on, 1.) : 0.);
    return;
  }
  c *= uDusk.a;
  oColor = vec4(film(c) + dither(), uGlow * max(min(on, 1.), alarm * 1.6));
}`;

/* ---------- shadows: the same shapes, seen from the lamp ---------- */

const SHADOW_VERT = `
${BODY}
${K}
uniform sampler2D uRooms;
void main() {
  vec3 p, n;
  pose(p, n);
  int room = int(aTag.x), kind = int(aTag.y);
  p.xy += texelFetch(uRooms, ivec2(10, room), 0).xy;
  vec4 lamp = texelFetch(uRooms, ivec2(0, room), 0), f = texelFetch(uRooms, ivec2(6, room), 0), r = texelFetch(uRooms, ivec2(7, room), 0);
  vec3 d = p - lamp.xyz;
  float w = dot(d, f.xyz);
  gl_Position = vec4(dot(d, r.xyz) * f.w, dot(d, cross(r.xyz, f.xyz)) * f.w, w * (4.6 + .1) / (4.6 - .1) - 2. * 4.6 * .1 / (4.6 - .1), w);
  if (kind == GLOW || kind == SHADE || kind == BLIND) gl_Position = vec4(2., 2., 2., 1.);
}`;

/* ---------- the front of the building, and the street ---------- */

const SKY = `
uniform vec3 uTop, uMid, uLow;   // the sky from above to the horizon
uniform vec4 uCity;              // lights in the city, stars, where the glow is, how strong it is
vec3 sky(vec2 d) {
  float y = clamp(d.y * 1.5 + .02, -.2, 1.);
  vec3 c = mix(uLow, uMid, ramp(.0, .26, y));
  c = mix(c, uTop, ramp(.16, .85, y));
  float glow = exp(-abs(d.x - uCity.z) * 1.7) * exp(-max(y, 0.) * 5.);
  return c + uLow * glow * uCity.w;
}`;

const FRONT_FRAG = `
${COMMON}
${SKY}
flat in ivec3 vTag;
in vec3 vP, vN;
in vec4 vColor, vUv;
out vec4 oColor;
uniform sampler2D uRooms, uBefore, uSign;
uniform vec4 uEye, uView;
uniform vec4 uDusk;
uniform float uGlow;
#define R(k) texelFetch(uRooms, ivec2(k, vTag.x), 0)
void main() {
  int kind = vTag.y;
  vec3 p = vP, n = normalize(vN + vec3(0., 0., 1e-5)), eye = normalize(uEye.xyz - p), a = lin(vColor.rgb);
  vec4 tint = R(1), state = R(9), home = R(10), lamp = R(0);
  vec3 inside = tint.rgb * tint.a * (1. - state.x * .8) + vec3(1.1, .16, .06) * state.x * 1.5;   // the colour that this window gives off
  vec3 up = mix(uMid, uTop, .5) * 1.25, level = mix(uLow, uMid, .55), ground = uMid * .16;
  vec3 light = mix(level, up, clamp(n.y, 0., 1.)) * (.62 + .38 * clamp(n.z + n.y, 0., 1.));
  light = mix(light, ground, clamp(-n.y, 0., 1.) * .85);
  float glow = 0., haze = 0.;

  if (kind == SIGN) {
    float k = texture(uSign, vUv.xy).a;
    if (k < .5) discard;
    vec3 c = vec3(1., .86, .64) * 1.7 * uCity.x;
    oColor = vec4(film(c), .55);
    return;
  }
  if (kind == PANEL || kind == STONE) {
    // from the middle of the window: how far this bit of wall is from the light
    vec2 q = p.xy - vec2(home.x, home.y + ${(0.42 + 0.81).toFixed(2)});
    vec2 o = max(abs(q) - vec2(1., .81), 0.);
    float d = length(o);
    if (kind == PANEL) {
      vec2 g = vec2(p.x * 3.2, p.y * 1.7);
      float joint = max(stripe(g.x, .035), stripe(g.y + .22, .022)), v = hash2(floor(vec2(g.x + .5, g.y + .72)));
      a *= .86 + .22 * v + .16 * (texture(uNoise, p.xy * .21).r - .5) + .1 * (texture(uNoise, p.xy * 1.7).g - .5);
      a *= 1. - joint * .45;
      light *= .74 + .26 * ramp(0., .32, d);
      light += inside * exp(-d * 5.2) * .13 * R(11).y;
    } else a *= .9 + .2 * texture(uNoise, p.xz * .6 + p.xy * .3).r;
    haze = exp(-d * 4.) * uGlow * R(11).y * max(lamp.w * .55, state.x * 2.3);
    light += inside * exp(-max(abs(q.x) - 1., 0.) * 2.6) * exp(-abs(abs(q.y) - .95) * 2.) * (clamp(-n.y, 0., 1.) * .28 + clamp(n.y, 0., 1.) * .22) * R(11).y;
  } else if (kind == REVEAL) {
    // the cut through the wall: warm from inside, blue from outside
    float in1 = clamp(-p.z / .3, 0., 1.);
    light = light * (1. - in1 * .6) + inside * (.1 + .62 * in1 * in1) * (.8 + .5 * clamp(n.y, 0., 1.));
    light += vec3(.62, .9, .88) * state.z * 1.2 * (1. - in1 * .6);
  } else if (kind == FRAME) {
    light += inside * .1 * clamp(-n.z + .3, 0., 1.);
    a = mix(a, vec3(.72, .95, .92), state.z * .85);
    light += vec3(1.4) * state.z;
    glow = state.z * .35;
  } else if (kind == SLABS || kind == ROAD) {
    // wet ground: the front of the building stands in it upside down
    vec2 g = p.xz * vec2(1.25, 1.6); g.x += .5 * mod(floor(g.y), 2.);
    float joint = kind == SLABS ? max(stripe(g.x, .03), stripe(g.y, .035)) : 0., wet = ramp(.36, .62, texture(uNoise, p.xz * .11).r + (kind == ROAD ? .12 : 0.));
    a *= (kind == SLABS ? .8 + .3 * hash2(floor(g)) : .9) + .3 * (texture(uNoise, p.xz * 1.9).g - .5);
    a *= 1. - joint * .5;
    float w = (uEye.z - p.z) / uEye.z;
    vec2 q = uEye.xy + (p.xy - uEye.xy) / w, m = vec2(q.x, -q.y);
    vec2 bump = (texture(uNoise, p.xz * vec2(.5, .9) + vec2(0., uTime * .004)).rg - .5) * (kind == SLABS ? .16 : .22);
    vec3 back = vec3(0.);
    float far1 = m.y;
    for (int i = 0; i < 6; i++) {
      float k = (float(i) - 2.5) / 2.5;
      vec2 r = m + bump * (.35 + far1 * .3) + vec2(k * .05, k * .22) * (.3 + far1 * .55);
      vec2 s = (r * uView.xy + uView.zw) * .5 + .5;
      back += lin(texture(uBefore, clamp(s, .001, .999)).rgb);
    }
    back /= 6.;
    float flat1 = clamp(eye.y, .02, 1.), f = .06 + .94 * pow(1. - flat1, 5.);
    vec3 c = a * light * .55 + back * mix(.18, .62, wet) * (f * 1.5 + .25) * (1. - joint * .7);
    oColor = vec4(film(c * uDusk.a) + dither(), 0.);
    return;
  } else if (kind == LEAF) { a *= .8 + .4 * hash(floor(vUv.x * 7.)); light += vec3(.9, .6, .3) * .12; }
  else if (kind == GLOW) {
    float k = vTag.z == 0 ? 2.4 : float(vTag.z) * .01;
    if (vTag.z > 0 && vTag.z < 60) { // a window next door: somebody's lamp behind a curtain
      float h = hash(floor(p.x) + floor(p.y) * 7.), cloth = .72 + .28 * sin(vUv.x * 40.);
      k *= (.35 + .9 * ramp(1.1, .1, length((vUv.xy - vec2(.2 + .6 * h, .75)) * vec2(1., 1.2)))) * mix(1., cloth * .55, step(vUv.x, .22 + .2 * h) + step(.8, vUv.x));
      k *= 1. - .85 * box(vUv.xy, vec2(.47, -1.), vec2(.53, 2.)) - .85 * box(vUv.xy, vec2(-1., .66), vec2(2., .7));
    } oColor = vec4(film(mix(a, vec3(1., .8, .5), .2) * k * uCity.x), min(k * .4, .9) * min(uCity.x, 1.)); return; }

  vec3 c = a * light;
  float rim = 1. - clamp(dot(n, eye), 0., 1.);
  c += level * rim * rim * rim * vColor.a * .5;
  c += up * pow(clamp(dot(n, normalize(vec3(-.2, .9, .5) + eye + vec3(0., 1e-4, 0.))), 0., 1.), 24.) * vColor.a * .35;
  c += inside * vec3(.13, .078, .04) * haze; // the evening air in front of a lit window
  oColor = vec4(film(c * uDusk.a) + dither(), glow);
}`;

/* ---------- glass ---------- */

const GLASS_VERT = `${PLACE}${BODY}
flat out int vRoom;
out vec3 vP, vN;
out vec2 vUv;
void main() { vec3 p, n; pose(p, n); vP = p; vN = n; vUv = aUv / 1024.; vRoom = int(aTag.x); gl_Position = place(p); }`;
const GLASS_FRAG = `
${COMMON}
${SKY}
flat in int vRoom;
in vec3 vP, vN;
in vec2 vUv;
out vec4 oColor;
uniform vec4 uEye;
uniform vec4 uDusk;
void main() {
  // what stands across the street, upside right, a little crooked in every pane
  vec3 n = normalize(vN + vec3(hash(float(vRoom)) - .5, hash(float(vRoom) + 9.) - .5, 0.) * .022 + vec3((texture(uNoise, vP.xy * .12).rg - .5) * .012, 1e-5));
  vec3 to = normalize(vP - uEye.xyz), r = reflect(to, n);
  float f = .045 + .95 * pow(clamp(1. - abs(dot(to, n)), 0., 1.), 5.);
  vec2 d = r.xy / max(r.z, .15);
  float roof = .05 + .1 * hash(floor(d.x * 5. + 3.)) + .05 * hash(floor(d.x * 13.) + 5.);
  vec3 c = mix(sky(d + vec2(0., .02)), uTop * .3, ramp(.02, -.02, d.y - roof));
  // two slanted bands of light, so that one sees there is a pane
  float x = (vP.x - vP.y * .55) * .62 + hash(float(vRoom)) * 3. + (uEye.x - vP.x) * .035, w = fract(x);
  float slant = ramp(.0, .04, w) * ramp(.34, .3, w) + .6 * ramp(.4, .42, w) * ramp(.5, .48, w);
  float k = f * (1.1 + 1.5 * slant) + .02 * slant;
  c = film(c * uDusk.a * 1.6);
  oColor = vec4(c * k, k * .7);
}`;

/* ---------- what is behind it all ---------- */

const BACK_VERT = `
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2. - 1., 1., 1.); }`;
const BACK_FRAG = `
${COMMON}
${SKY}
in vec2 vUv;
out vec4 oColor;
uniform vec4 uEye, uView;
uniform vec4 uDusk;
float houses(float x, float wide, float seed, float low, float high, out vec2 at) {
  float i = floor(x / wide), h = low + (high - low) * hash(i + seed);
  at = vec2(fract(x / wide) * wide, i);
  float step1 = step(.55, hash(i * 1.7 + seed)) * step(.35, fract(x / wide)) * .12 * (high - low);
  return h + step1;
}
vec3 lights(vec2 p, vec2 size, float seed, float share) {
  vec2 g = p / size, id = floor(g), f = fract(g);
  float w = max(fwidth(g.x), fwidth(g.y));
  return mix(vec3(1., .74, .42), vec3(.75, .92, 1.), step(.86, hash2(id * 3.1 + seed))) * box(f, vec2(.26, .24), vec2(.74, .76)) * step(1. - share, hash2(id + seed)) * (.35 + .65 * hash2(id * 1.3 + seed)) * (1. - ramp(.45, 1.3, w));
}
void main() {
  vec2 q = ((vUv * 2. - 1.) - uView.zw) / uView.xy, d = (q - uEye.xy) / uEye.z;
  vec3 c = sky(d);
  float glow = 0.;
  // clouds, thin and long
  float cl = texture(uNoise, vec2(d.x * .32 + uTime * .0006, d.y * 1.5)).r * .6 + texture(uNoise, vec2(d.x * .9 - uTime * .0009, d.y * 3.7 + .3)).r * .4;
  c = mix(c, uLow * 1.15 + uMid * .2, ramp(.5, .78, cl) * ramp(.62, .06, d.y) * .5);
  // stars
  vec2 g = d * 46., id = floor(g); float s = hash2(id);
  c += vec3(.8, .92, 1.) * uCity.y * ramp(.085, .0, length(fract(g) - .2 - .6 * vec2(hash2(id + 3.), hash2(id + 7.)))) * step(.8, s) * ramp(.06, .3, d.y) * (.4 + .6 * sin(uTime * (1. + s) + s * 40.) * .5 + .3);
  // the city, three rows deep, each one darker
  for (int k = 0; k < 3; k++) {
    float z = float(k), wide = .062 + .022 * z; vec2 at;
    float roof = houses(d.x + z * 1.37, wide, 17. + z * 31., .02 - z * .045, .19 - z * .05, at), w = fwidth(d.y) + 1e-5, m = ramp(w, -w, d.y - roof);
    vec3 wall = mix(uMid * .62 + uLow * .1, uTop * .45, .25 + .33 * z);
    wall += lights(vec2(at.x, d.y + at.y * .013), vec2(.0052, .0086) * (1. + .22 * z), at.y + z * 9., .24 - .03 * z) * uCity.x * (.55 + .2 * z);
    c = mix(c, wall, m);
  }
  oColor = vec4(film(c * uDusk.a) + dither(), glow);
}`;

/* ---------- paper in the air ---------- */

const PAPER_VERT = `${PLACE}
layout(location = 0) in vec2 aAt;
layout(location = 1) in vec4 aPlace;  // where, and how big
layout(location = 2) in vec4 aTurn;   // three angles, and how much it bends
out vec3 vN, vP;
out vec2 vUv;
void main() {
  float bend = aTurn.w * aAt.x;
  vec3 p = vec3(sin(bend) / max(abs(aTurn.w), .001) * sign(aTurn.w + 1e-6), aAt.y * 1.38, (1. - cos(bend)) / (abs(aTurn.w) + .001)), n = vec3(-sin(bend), 0., cos(bend));
  p.x = abs(aTurn.w) < .01 ? aAt.x : p.x;
  vec3 c = cos(aTurn.xyz), s = sin(aTurn.xyz);
  mat3 X = mat3(1., 0., 0., 0., c.x, s.x, 0., -s.x, c.x), Y = mat3(c.y, 0., -s.y, 0., 1., 0., s.y, 0., c.y), Z = mat3(c.z, s.z, 0., -s.z, c.z, 0., 0., 0., 1.);
  mat3 M = Z * Y * X;
  vP = aPlace.xyz + M * p * aPlace.w; vN = M * n; vUv = aAt * .5 + .5;
  gl_Position = place(vP);
}`;
const PAPER_FRAG = `
${COMMON}
${SKY}
in vec3 vN, vP;
in vec2 vUv;
out vec4 oColor;
uniform vec4 uDusk;
uniform vec4 uEye;
void main() {
  vec3 n = normalize(vN + vec3(0., 0., 1e-5));
  if (!gl_FrontFacing) n = -n;
  vec3 light = mix(uMid, uTop, .3) * .7 + vec3(.34, .38, .38) + vec3(1.1) * clamp(dot(n, normalize(vec3(.25, .5, .85))), 0., 1.) + vec3(1., .75, .45) * .5 * clamp(-n.z, 0., 1.);
  vec3 a = vec3(.9, .93, .92);
  if (gl_FrontFacing) {
    a = mix(a, vec3(.2, .3, .33), box(vUv, vec2(.12, .8), vec2(.55, .85)));
    a = mix(a, vec3(.5, .57, .58), box(vec2(vUv.x, fract(vUv.y * 13.)), vec2(.12, .3), vec2(.8, .62)) * step(.42, vUv.y) * step(vUv.y, .72) * .7);
    a = mix(a, vec3(.1, .42, .45), box(vUv, vec2(.12, .2), vec2(.88, .32)));
  }
  oColor = vec4(film(a * light * uDusk.a) + dither(), 0.);
}`;

/* ---------- the last steps ---------- */

const SHRINK = `
in vec2 vUv; out vec4 oColor;
uniform sampler2D uFrom; uniform float uFirst;
void main() {
  vec2 e = 1. / vec2(textureSize(uFrom, 0));
  vec4 c = vec4(0.);
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; vec4 t = texture(uFrom, vUv + o * e); c += uFirst > .5 ? vec4(t.rgb * t.a, 1.) : t; }
  oColor = c / 4.;
}`;
const GROW = `
in vec2 vUv; out vec4 oColor;
uniform sampler2D uFrom, uAdd; uniform float uMix;
void main() {
  vec2 e = 1.2 / vec2(textureSize(uFrom, 0));
  vec4 c = texture(uFrom, vUv) * 4.;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; c += texture(uFrom, vUv + o * e) + texture(uFrom, vUv + vec2(o.x * float(i < 2), o.x * float(i > 1)) * e * 1.4) * 2.; }
  oColor = mix(texture(uAdd, vUv), c / 16., uMix);
}`;
const FINISH = `
in vec2 vUv; out vec4 oColor;
uniform sampler2D uFrom, uBloom; uniform vec4 uGrade; uniform float uSeed;
void main() {
  vec4 own = texture(uFrom, vUv);
  vec3 c = own.rgb, b = texture(uBloom, vUv).rgb * (1. - .7 * min(own.a * 4., 1.)); // a glow is for what lies around the light
  c = 1. - (1. - c) * (1. - min(b * uGrade.x, .9));
  vec2 q = vUv - .5;
  c *= 1. - uGrade.y * dot(q, q);
  c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - .5) * uGrade.z;
  oColor = vec4(c, 1.);
}`;

export const SHADERS = {
  rooms: { vert: SOLID_VERT, frag: ROOM_FRAG },
  front: { vert: SOLID_VERT, frag: FRONT_FRAG },
  shadow: { vert: SHADOW_VERT, frag: 'void main() {}' },
  glass: { vert: GLASS_VERT, frag: GLASS_FRAG },
  back: { vert: BACK_VERT, frag: BACK_FRAG },
  paper: { vert: PAPER_VERT, frag: PAPER_FRAG },
  shrink: { frag: SHRINK }, grow: { frag: GROW }, finish: { frag: FINISH },
};
