// All the shaders. Colours are worked out in display space on purpose: the palette in base.css goes in, the same
// palette comes out, and there is no tone mapping between them.
//
// Every pass looks through the same level camera and only differs in which rectangle of the picture it draws.
// "Frame pixels" below are CSS pixels measured from the point on the horizon straight ahead: x right, y up.

const COMMON = /* glsl */ `
precision highp float;
precision highp int;

uniform vec3 uCam;
uniform vec4 uCrop;       // this pass: left, bottom, size of one device pixel (all in frame pixels)
uniform vec2 uFrame;      // half the frame's width, height of the sky above the horizon
uniform float uFocal;     // frame pixels per metre at one metre
uniform float uTime, uNight, uGlow;
uniform sampler2D uRamp;  // sky colour by height: dusk, night, day
uniform sampler2D uNoise;

float sat(float x) { return clamp(x, 0., 1.); }
vec2 here() { return uCrop.xy + gl_FragCoord.xy * uCrop.zw; }
vec3 ramp(float t, float row) { return texture(uRamp, vec2((clamp(t, -.1, 1.3) + .1) / 1.4 * (255. / 256.) + .5 / 256., (row + .5) / 3.)).rgb; }

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(vec2 id, float seed) { return vec3(pcg(uvec3(ivec3(ivec2(floor(id)) + 4096, int(floor(seed + .5)) + 7))) >> 8u) / 16777215.; }
// Triangular noise of one 8-bit step: keeps the long gradients free of bands.
vec3 dither(vec3 c) {
  vec3 h = hash3(gl_FragCoord.xy, 3.);
  return c + (h.x + h.y - 1.) / 255.;
}

#ifdef DAY
vec3 sky(vec2 p) {
  float t = p.y / uFrame.y, x = (p.x - uGlow) / uFrame.x;
  vec3 c = ramp(t, 2.);
  float g = exp(-(x * x * .9 + max(t, 0.) * max(t, 0.) * 9.));
  return mix(c, vec3(1., .905, .76), g * .5);
}
#else
vec3 sky(vec2 p) {
  float t = p.y / uFrame.y, x = (p.x - uGlow) / uFrame.x, up = max(t, 0.);
  vec3 c = mix(ramp(t, 0.), ramp(t, 1.), uNight);
  // brightest where the sun went down, cooler and dimmer towards the edges
  float g = exp(-(x * x * 2.6 + up * up * 24.)), core = exp(-(x * x * 26. + up * up * 90.));
  c = mix(c, vec3(1., .70, .46), g * .62 * (1. - .8 * uNight));
  c = mix(c, vec3(1., .86, .62), core * .55 * (1. - .9 * uNight));
  return c * (1. - .13 * smoothstep(.35, 1.25, abs(x)) * (1. - uNight));
}
#endif
`;

/* ---------- sky ---------- */

export const SKY = {
  vert: /* glsl */ `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 1., 1.); }`,
  frag: COMMON + /* glsl */ `
uniform vec3 uMoon;        // x, y, radius in frame pixels
out vec4 o;
void main() {
  vec2 p = here();
  float t = p.y / uFrame.y;
#ifdef TELE
  vec3 c = mix(vec3(.050, .185, .215), vec3(.016, .080, .100), smoothstep(0., .9, t));
  // altitude lines, one every 25 m at the front row
  float a = p.y / uFocal * 900. / 25., w = fwidth(a);
  c += vec3(.31, .69, .68) * .10 * (1. - smoothstep(.6, 1.4, abs(fract(a - .5) - .5) / w)) * step(0., t);
#else
  vec3 c = sky(p);
  // a few long, thin veils of high cloud, lit from underneath
  vec2 a = p / uFocal;
  vec2 q = vec2(a.x * 1.05 + a.y * .5, a.y * 6.2);
  float n = texture(uNoise, q * .42 + vec2(uTime * .00035, .13)).r * .62 + texture(uNoise, q * vec2(1.3, 1.7) + .37).r * .38;
#ifdef DAY
  float veil = smoothstep(.50, .80, n) * smoothstep(-.02, .10, t) * (1. - smoothstep(.45, .92, t));
  c = mix(c, vec3(1., .965, .90), veil * .55);
#else
  // a thin young moon, lit from below by the sun that has just set
  vec2 mo = (p - uMoon.xy) / uMoon.z;
  float disc = 1. - smoothstep(1. - uCrop.z * 1.4 / uMoon.z, 1., length(mo)), dark = smoothstep(.985 - uCrop.z * 1.6 / uMoon.z, 1.0, length(mo - vec2(.20, .34)));
  c = mix(c, c + vec3(.035, .045, .045), disc);
  c = mix(c, vec3(1., .965, .88), disc * dark * .92);
  float veil = smoothstep(.46, .82, n) * smoothstep(.04, .22, t) * (1. - smoothstep(.62, 1., t));
  vec3 lit = mix(vec3(1., .70, .54), vec3(.42, .62, .64), smoothstep(.10, .50, t));
  c = mix(c, mix(lit, vec3(.10, .20, .24), uNight), veil * .34);
#endif
#endif
  o = vec4(dither(c), 1.);
}`,
};

/* ---------- the name ---------- */

export const NAME_SIGN = {
  vert: /* glsl */ `
in vec3 position;          // z holds the letter's index
uniform mat4 projectionMatrix, viewMatrix;
uniform vec4 uLine[2];     // per word: x, y, scale, distance
uniform float uSplit;      // first letter of the second word
out float vLetter; out vec2 vP;
void main() {
  vec4 l = position.z < uSplit - .5 ? uLine[0] : uLine[1];
  vLetter = position.z;
  vP = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(l.x + position.x * l.z, l.y + position.y * l.z, -l.w, 1.);
}`,
  frag: COMMON + /* glsl */ `
in float vLetter; in vec2 vP;
uniform float uOn[15];
out vec4 o;
void main() {
  float on = uOn[int(vLetter + .5)];
  vec3 off = sky(here()) * .72 + vec3(.05, .09, .10);
  // crisp and near white, with the faintest warmth where the afterglow reaches it
  vec3 lit = mix(vec3(1., .985, .955), vec3(.975, .995, .99), sat(vP.y * 1.5));
#ifdef TELE
  off = vec3(.10, .27, .30); lit = vec3(.955, 1., .99);
#endif
  o = vec4(mix(off, lit * mix(1., .93, uNight), on), 1.);
}`,
};

/* ---------- buildings, bridges, palms, boats ---------- */

export const CITY = {
  vert: /* glsl */ `
in vec3 position; in vec3 normal; in vec2 cell; in vec4 info;
uniform mat4 projectionMatrix, viewMatrix, modelMatrix;
uniform highp sampler2D uTowers;    // per tower, set by the layout and the plan
out vec3 vPos, vNor; out vec2 vCell; out vec4 vInfo, vA, vB, vC;
void main() {
  int id = int(info.x + .5);
  vA = texelFetch(uTowers, ivec2(id, 0), 0);   // lowered by, moved by, switch-on delay, seed
  vB = texelFetch(uTowers, ivec2(id, 1), 0);   // office, share lit, share cool, brightness
  vC = texelFetch(uTowers, ivec2(id, 2), 0);   // colour, how glassy
  vec4 p = modelMatrix * vec4(position, 1.);
  p.x += vA.y;
  p.y -= vA.x;
  vPos = p.xyz;
  vNor = mat3(modelMatrix) * normal;
  vCell = cell;
  vInfo = info;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
  frag: COMMON + /* glsl */ `
in vec3 vPos, vNor; in vec2 vCell; in vec4 vInfo, vA, vB, vC;
uniform vec4 uWrong;       // tower, column, row, how strongly it shows
uniform float uIntro;      // 0 dark city, 1 everything on
uniform float uStill;      // 1 when motion is reduced
out vec4 o;

// Share of this pixel covered by [a, b] of a cell, box filtered.
float cover(float f, float a, float b, float w) { return sat((min(b, f + w * .5) - max(a, f - w * .5)) / w); }

// The light in one window: rgb colour, a = how bright.
vec4 lampIn(vec2 id, float seed, float office, float share, float cool, float bright) {
  vec3 h = hash3(id, seed), u = hash3(vec2(id.x / 3., id.y), seed + 91.), fl = hash3(vec2(3., id.y), seed + 17.);
  // homes light up in twos and threes, offices floor by floor
  float homes = u.x * .74 + h.x * .26;
  float floors = fl.x * .52 + hash3(vec2(id.x / 5., id.y), seed + 40.).y * .33 + h.x * .15;
  float p = mix(homes, floors, office);
  float want = mix(share, min(.92, share * 1.35 + .16), uNight);
  if (id.y < .5) want = max(want, .78);      // lobbies and cafes
  // now and then somebody goes to bed, or gets home
  want += uStill > .5 ? 0. : .05 * sin(uTime * .05 + h.y * 40.);
  float on = smoothstep(0., .035, want - p);
  float t0 = vA.z * .62 + h.z * .30;
  on *= smoothstep(t0, t0 + .06, uIntro);
  float b = pow(mix(u.y, h.y, .45), mix(1.25, .7, office)) * bright;
  // like a dimmed filament: weak light is amber, strong light nearly white
  vec3 warm = mix(mix(vec3(.76, .425, .190), vec3(1., .760, .460), smoothstep(0., .45, b)), vec3(1., .935, .800), smoothstep(.40, 1., b));
  vec3 cold = mix(vec3(.38, .56, .62), vec3(.90, .975, .985), smoothstep(0., .8, b));
  vec3 c = fl.y * .5 + u.z * .5 < cool ? cold : warm;
  b = .55 + .45 * b;
  // a television in a dark room
  if (h.y > .972 && h.x < .7) {
    float s = uTime * 7. + h.z * 90.;
    b = on * (.46 + .16 * sin(s) + .12 * sin(s * 1.73 + 2.) + .10 * sin(s * .37));
    c = vec3(.60, .82, .95);
    return vec4(c, b);
  }
  return vec4(c, on * b);
}

// Where the glass sits in a cell, by kind of wall: x0, x1, y0, y1.
vec4 rectOf(int kind) {
  if (kind == 1) return vec4(.17, .83, .24, .82);
  if (kind == 2) return vec4(.05, .95, .33, .93);
  return vec4(.045, .955, .17, .965);
}

#ifndef DAY
// What a mirror-like surface sees in direction r: the dark east, or the afterglow in the west.
vec3 mirror(vec3 r) {
  float west = smoothstep(-.15, .8, -r.z), up = max(r.y, 0.);
  vec3 east = mix(vec3(.155, .285, .320), vec3(.040, .130, .165), smoothstep(0., .55, up));
  return mix(east, ramp(.06 + up * 1.5, 0.), west) * (1. - .62 * uNight);
}
// Light falling on a matt surface.
vec3 ambient(vec3 n) {
  float west = pow(sat(.5 - .5 * n.z), 1.35);
  vec3 l = mix(vec3(.165, .305, .345), vec3(1.02, .71, .56), west) + vec3(.03, .09, .11) * n.y;
  return l * (1. - .58 * uNight);
}
#endif

void main() {
  int kind = int(vInfo.y + .5);
  float tone = vInfo.z / 255., ext = vInfo.w / 255., seed = vA.w;
  vec3 N = normalize(vNor), d = vPos - uCam;
  float dist = length(d);
  vec3 V = d / dist;
  vec2 g = vCell, w = max(fwidth(g), 1e-4), id = floor(g), f = g - id;
  vec2 frame = vec2(d.x, d.y) / -d.z * uFocal;
  vec4 rc = rectOf(kind);
  // as windows shrink below a couple of pixels, fade to their average so nothing shimmers
  float far = smoothstep(.36, .85, max(w.x, w.y));
  bool wall = kind <= 2;
  bool dome = wall && vInfo.w > .5 && vInfo.w < 1.5;
  float pane = wall ? mix(cover(f.x, rc.x, rc.y, w.x) * cover(f.y, rc.z, rc.w, w.y), (rc.y - rc.x) * (rc.w - rc.z), far) : 0.;
  bool wrong = wall && uWrong.w > 0. && abs(vInfo.x - uWrong.x) < .5 && abs(id.x - uWrong.y) < .5 && abs(id.y - uWrong.z) < .5;
  vec3 c;

#if defined(TELE)
  /* ----- through the glass: volumes, floors and every window as an outlined cell ----- */
  float turn = .5 + .5 * N.x, depth = sat((dist - 860.) / 1500.);
  vec3 body = mix(vec3(.022, .105, .130), vec3(.055, .205, .240), turn * .75 + .25 * N.z);
  body = mix(body, vec3(.045, .170, .200), depth);
  vec3 aqua = vec3(.310, .690, .682), pale = vec3(.700, .925, .905);
  c = body;
  if (wall && !dome) {
    vec4 l = lampIn(id, seed, vB.x, vB.y, vB.z, vB.w);
    vec4 r = vec4(.10, .90, .16, .86);
    vec2 px = vec2(min(f.x - r.x, r.y - f.x) / w.x, min(f.y - r.z, r.w - f.y) / w.y);
    float e = min(px.x, px.y), inside = smoothstep(-.5, .5, e), line = inside * (1. - smoothstep(.9, 1.9, e));
    float lit = smoothstep(.02, .30, l.a);
    vec3 cellc = mix(body * .72, pale * (.60 + .40 * sat(l.a)), lit * .94);
    cellc = mix(cellc, mix(aqua * .72, pale, lit), line);
    c = mix(mix(body, cellc, inside), body + pale * .14, far);
    // floor lines
    float fl = min(f.y, 1. - f.y) / w.y;
    c += aqua * .22 * (1. - smoothstep(.4, 1.2, fl)) * (1. - far);
  } else if (kind == 3) {
    c = mix(body * 1.15, aqua * .62, smoothstep(.55, 1., ext));
  } else if (kind == 4) {
    c = body * .7;
  } else if (kind == 5) {
    c = mix(body * .8, aqua * .60 + .04, tone * tone * .8) * (.72 + .28 * N.z + .1 * N.x);
  } else if (kind == 6) {
    c = pale;
  } else if (kind == 7) {
    c = vec3(.035, .150, .165) * (.7 + .5 * tone);
  }
  c = mix(c, vec3(.045, .165, .195), depth * .75);
  if (uWrong.w > 0. && wall && abs(vInfo.x - uWrong.x) < .5) {
    float beat = uStill > .5 ? .5 : .5 + .5 * sin(uTime * 2.6);
    vec2 q = (g - uWrong.yz - .5) * vec2(1.1, 1.);
    float r = length(q);
    c = mix(c, vec3(1., .294, .180), (.50 + .22 * beat) * exp(-r * r * .20) * uWrong.w);
    // a ring that leaves it every few seconds, like a ping
    float wave = uStill > .5 ? 2.6 : fract(uTime * .38) * 9.;
    c = mix(c, vec3(1., .40, .28), .62 * exp(-(r - wave) * (r - wave) * 9.) * (1. - wave / 9.) * uWrong.w);
    if (wrong) c = mix(vec3(1., .294, .180), vec3(1., .56, .42), beat * .6 * smoothstep(.6, .1, length(f - .5)));
  }

#elif defined(DAY)
  /* ----- golden hour ----- */
  vec3 L = normalize(vec3(-.80, .30, .52)), sun = vec3(1.10, .88, .62);
  float nl = max(dot(N, L), 0.);
  vec3 shade = mix(vec3(.47, .60, .63), vec3(.62, .77, .79), .5 + .5 * N.y) + vec3(.10, .07, .02) * sat(-N.y);
  vec3 light = shade * (.92 + .08 * N.z) + sun * nl * .84;
  float fres = pow(sat(1. - dot(-V, N)), 5.);
  if (wall) {
    vec3 h = hash3(id, seed), n2 = normalize(N + (h - .5) * vec3(.10, .07, .10) * (1. - far));
    vec3 R = reflect(V, n2);
    vec3 seen = mix(mix(vec3(.93, .90, .80), vec3(.52, .76, .78), smoothstep(-.05, .55, R.y)), ramp(.08 + max(R.y, 0.) * 1.4, 2.), smoothstep(-.1, .7, -R.z));
    seen *= .80 + .32 * max(dot(n2, L), 0.);
    float hang = kind == 2 ? smoothstep(.50, .86, f.y) * (1. - far) + far * .3 : 0.;     // shade under the balcony above
    vec3 body = vC.rgb * light * (kind == 0 ? .84 : 1.);
    if (kind == 2) body = mix(body * .80, vC.rgb * light, step(f.y, .32) * (1. - far) + far * .3) * (1. - .30 * hang);
    vec3 room = mix(vec3(.17, .29, .32), vec3(.34, .42, .42), h.y * h.y);
    vec3 glass = mix(room, seen, .42 + .30 * vC.a + .3 * fres) * (1. - .34 * hang);
    // blinds here and there
    glass = mix(glass, vec3(.86, .84, .78) * light, step(.86, h.x) * .55 * (1. - far) * step(f.y, .55 + h.z * .4));
    // the last lamps of the night, going out one at a time
    vec3 k = hash3(id, seed + 63.);
    if (k.x > .984) {
      float s = fract(uTime / 210. + k.y), on = 1. - smoothstep(.60, .606, s) + smoothstep(.985, 1., s);
      glass = mix(glass, vec3(1., .87, .62), on * (.62 - .25 * k.z) * (1. - far));
    }
    c = mix(body, glass, dome ? .8 : pane);
  } else if (kind == 3) {
    c = vC.rgb * light * (.90 + .12 * ext);
  } else if (kind == 4) {
    c = vC.rgb * mix(vec3(.50, .54, .52), vec3(.70, .70, .65), ext);
  } else if (kind == 6) {
    c = vec3(.80, .92, .92) * (.7 + .3 * light);
  } else if (kind == 7) {
    c = mix(vec3(.13, .27, .22), vec3(.36, .47, .27), sat(.35 * tone + .55 * nl + .2 * N.y));
  } else {
    c = mix(vec3(.36, .47, .47), vec3(.98, .97, .93), tone) * light;
  }
  // warm air: everything loses contrast with distance
  float mist = 1. - exp(-max(dist - 820., 0.) / 1350.);
  c = mix(c, sky(vec2(frame.x, max(frame.y, .02 * uFrame.y))), mist * .94);

#else
  /* ----- dusk and night ----- */
  float ndv = sat(dot(-V, N)), fres = pow(1. - ndv, 4.);
  if (wall) {
    vec3 h = hash3(id, seed);
    vec3 n2 = normalize(N + (h - .5) * vec3(.13, .08, .06) * (1. - far));
    vec3 seen = mirror(reflect(V, n2));
    vec3 matt = vC.rgb * ambient(N);
    vec3 body = mix(matt * .74, seen * vC.rgb * .50, vC.a * .75);
    vec3 glass = vec3(.010, .044, .058) + seen * vC.rgb * (.26 + .66 * fres);
    if (kind == 2) {
      body = mix(matt * .50, matt * .94, (1. - far) * cover(f.y, 0., .30, w.y) + far * .3);
      glass *= .75;
    }
    vec4 l = lampIn(id, seed, vB.x, vB.y, vB.z, vB.w);
    if (dome) l.a *= .2;
    if (wrong) {
      // slightly out of rhythm: the only light in town that cannot make up its mind
      float s = uTime * 1.9, z = fract(s) < .16 ? .25 : fract(s * .618 + .3) < .10 ? .35 : 1.;
      l = vec4(1., .93, .80, uStill > .5 ? .8 : z);
      l.a *= smoothstep(.7, .8, uIntro);
    }
    // inside: brightest under the ceiling, a frame between the panes, the odd half-drawn curtain
    float room = mix(.74 + .34 * f.y, .92, far);
    if (h.x > .74 && !wrong) room *= mix(1., .52, step(f.x, .2 + h.z * .55) * (1. - far));
    float panes = kind == 1 ? 2. : 3.;
    float bar = mix(1. - .55 * (1. - cover(fract(f.x * panes), .06, .94, w.x * panes)), .93, smoothstep(.12, .34, w.x));
    c = mix(body, glass, dome ? .85 : pane);
    c = mix(c, l.rgb * room * bar, sat(l.a) * pane);
    // light spilling onto the wall around the window
    c += l.rgb * l.a * .05 * (1. - pane) * (1. - far * .5);
  } else if (kind == 3) {
    vec3 matt = vC.rgb * ambient(N);
    c = matt * mix(.80, 1.02, ext) + mirror(reflect(V, N)) * fres * .35;
  } else if (kind == 4) {
    // balcony ceilings glow where the room beside them is lit
    vec4 l = lampIn(id, seed, vB.x, vB.y, vB.z, vB.w);
    vec4 l2 = lampIn(id + vec2(f.x > .5 ? 1. : -1., 0.), seed, vB.x, vB.y, vB.z, vB.w);
    vec3 glow = mix(l.rgb * l.a, l2.rgb * l2.a, abs(f.x - .5) * .9);
    c = vC.rgb * vec3(.105, .195, .220) * (1. - .5 * uNight) + vC.rgb * glow * mix(.62, .16, ext);
  } else if (kind == 6) {
    c = vec3(.93, .985, 1.) * (.20 + .80 * tone) * smoothstep(.35, .7, uIntro);
  } else if (kind == 7) {
    c = mix(vec3(.018, .070, .080), vec3(.055, .125, .125), tone) * (.75 + .5 * sat(N.y)) * (1. - .45 * uNight);
    c += vec3(.95, .62, .42) * .10 * pow(sat(.5 - .5 * N.z + .5 * abs(N.x)), 3.) * (1. - uNight);
  } else {
    vec3 matt = mix(vec3(.10, .15, .16), vec3(.97, .97, .94), tone) * ambient(N);
    c = matt + mirror(reflect(V, N)) * fres * .30 * tone;
  }
  // street light washing up from the ground, on the city side of the water only
  float street = exp(-max(vPos.y, 0.) / 8.) * smoothstep(-820., -850., vPos.z);
  c += vec3(1., .69, .40) * (.05 + .22 * street) * street * (kind == 7 ? .5 : 1.) * smoothstep(0., .6, uIntro);
  // the haze is the sky itself, so far towers melt into it
  float mist = 1. - exp(-max(dist - 875., 0.) / mix(1250., 2100., uNight));
  c = mix(c, sky(vec2(frame.x, max(frame.y, .012 * uFrame.y))) * mix(1., .9, uNight), mist);
#endif
  o = vec4(c, 1.);
}`,
};

/* ---------- lamps, beacons, headlights ---------- */

export const LAMPS = {
  vert: /* glsl */ `
in vec3 position; in vec4 lamp;     // size in metres, tint, tower, phase
uniform mat4 projectionMatrix, viewMatrix;
uniform highp sampler2D uTowers;
uniform vec3 uCam;
uniform vec4 uCrop;
uniform float uFocal, uTime, uIntro, uStill, uNight, uBoost;
out vec4 vCol;
void main() {
  vec4 a = texelFetch(uTowers, ivec2(int(lamp.z + .5), 0), 0);
  vec3 p = position + vec3(a.y, -a.x, 0.);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  float px = lamp.x * (lamp.y > 2.5 ? 1. : uBoost) * uFocal / max(1., uCam.z - p.z) / uCrop.z, on = smoothstep(lamp.w * .7, lamp.w * .7 + .12, uIntro);
  int tint = int(lamp.y + .5);
  vec3 c = tint == 0 ? vec3(1., .80, .52) : tint == 1 ? vec3(.86, .955, 1.) : vec3(1., .96, .90);
  if (tint == 2 && uStill < .5) { float s = fract(uTime * .42 + lamp.w); on *= .22 + .78 * smoothstep(0., .06, s) * (1. - smoothstep(.10, .55, s)); }
  if (tint == 3) {                  // stars
    c = vec3(.80, .93, .96); px = 1.15 / uCrop.z * lamp.x;
    on = smoothstep(.2, .9, uIntro) * mix(.16, .8, uNight) * (.75 + (uStill > .5 ? 0. : .25 * sin(uTime * (1. + lamp.w * 2.) + lamp.w * 40.)));
  }
  gl_PointSize = clamp(px * (tint == 3 ? 3. : 9.), 3., 220.);
  vCol = vec4(c, on * min(1., px * 1.1 + .25) * (tint == 3 ? 1. : min(1.6, uBoost)));
}`,
  frag: /* glsl */ `
precision highp float;
in vec4 vCol;
out vec4 o;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  float k = exp(-r * r * 55.) + .20 * exp(-r * r * 9.) + .055 * max(0., 1. - r);
#ifdef TELE
  o = vec4(vec3(.62, .89, .87), k * .55 * vCol.a);
#else
  o = vec4(vCol.rgb, k * vCol.a);
#endif
}`,
};

/* ---------- the bay ---------- */

export const WATER = {
  vert: /* glsl */ `
in vec3 position;
uniform mat4 projectionMatrix, viewMatrix;
out vec3 vPos;
void main() { vPos = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
  frag: COMMON + /* glsl */ `
in vec3 vPos;
uniform sampler2D uMirror;   // the city seen from under the surface
uniform vec4 uMirrorCrop;    // left, bottom, 1 / width, 1 / height of that picture, in frame pixels
uniform vec2 uMirrorPx;      // one texel of it, in frame pixels
uniform sampler2D uRipple;
uniform vec4 uBoats[2];      // x, z, direction, strength of the wake
uniform float uSquash;       // reflections are shortened a little so the name lands inside the water
uniform float uDeep;         // height of the water in frame pixels
out vec4 o;

vec3 under(vec2 p, float lod) { return textureLod(uMirror, (p - uMirrorCrop.xy) * uMirrorCrop.zw, lod).rgb; }

void main() {
  vec2 p = here();
  float d = max(-p.y, .5), dist = length(vPos - uCam);
  vec2 q = vPos.xz;
  // three sizes of ripple drifting past each other; mip maps calm them down with distance
  vec2 s = (texture(uRipple, q / vec2(31., 24.) + uTime * vec2(.006, .010)).rg - .5) * .9
         + (texture(uRipple, q.yx / vec2(9.5, 11.) - uTime * vec2(.017, .012)).gr - .5) * .62
         + (texture(uRipple, q / vec2(118., 73.) + uTime * vec2(-.002, .003)).rg - .5) * .8;
  // breeze: long patches of slightly rougher water
  float breeze = texture(uNoise, q * vec2(.0011, .0042) + vec2(uTime * .0009, 0.)).r;
  float rough = mix(.62, 1.35, smoothstep(.32, .70, breeze));
  // wakes
  float foam = 0.;
  for (int i = 0; i < 2; i++) {
    vec4 b = uBoats[i];
    float back = (b.x - vPos.x) * b.z, side = abs(vPos.z - b.y);
    if (back > -4. && back < 210. && b.w > 0.) {
      float arm = side - back * .17 - 1.2, fade = exp(-back / 85.) * b.w;
      float v = exp(-arm * arm / (1.4 + back * .05)) * fade, tail = exp(-side * side / (3. + back * .03)) * exp(-back / 46.) * b.w;
      s += vec2(.5, .9) * (v * sin(arm * 2.4 + uTime * 2.) * .5 + tail * sin(back * .9) * .15);
      foam += v * .35 + tail * .30;
    }
  }
  s *= rough * .055;
  // Slopes tilt the reflection: a little sideways, a lot up and down. Waves too small to see become a vertical blur.
  float sideways = s.x * 2. * d, along = s.y * 2. * uFocal * smoothstep(0., 26., d);
  float blur = (5. + 15. * smoothstep(4., 90., d)) * rough;
  vec3 c = vec3(0.);
  float sum = 0., j = hash3(gl_FragCoord.xy, 11.).x - .5;
  for (int i = 0; i < 7; i++) {
    float k = (float(i) - 3. + j * .9) / 3., y = d / uSquash + along + k * blur * 1.7;
    vec3 t = under(vec2(p.x + sideways + k * s.x * 30., max(y, 6.)), 1.1 + abs(k) * .9);
    // bright lights win, which is what draws the long streaks
    float w = exp(-k * k * 1.6) * (1. + 2.4 * max(max(t.r, t.g), t.b));
    c += t * w; sum += w;
  }
  c /= sum;
#ifndef DAY
  // The lamps on the shore all hang at about the same height, so their long streaks come from one extra look at that line.
  float reach = max(d - 9., 0.) / uFocal * 1440.;
  vec3 row = under(vec2(p.x + s.x * d * 3.4, 23. / 1440. * uFocal), 1.2 + reach * .012);
  float broken = mix(1., smoothstep(-.35, .55, s.y / (rough * .055)), smoothstep(8., 70., reach));
  c += max(row - .34, 0.) * vec3(1.35, .98, .62) * exp(-reach / 95.) * broken * 1.1;
#endif
  float look = d / sqrt(d * d + uFocal * uFocal);           // sine of the angle to the surface
  float f = .04 + .96 * pow(1. - look, 5.);
#ifdef TELE
  float lum = dot(c, vec3(.3, .4, .3));
  c = mix(vec3(.018, .078, .098), vec3(.42, .78, .76), sat(lum * lum * 1.05) * .55) * mix(.72, 1., f);
  c = mix(c, vec3(.0196, .0902, .1098), smoothstep(.45, 1., d / uDeep));
#elif defined(DAY)
  vec3 body = mix(vec3(.46, .84, .82), vec3(.33, .76, .76), smoothstep(0., .9, d / uDeep));
  c = mix(body, c, f * .72);
  float glint = smoothstep(.62, .95, sat(.5 + s.y * 9.)) * smoothstep(6., 60., d);
  c += vec3(1., .95, .82) * glint * .10;
  c = mix(c, vec3(.95, .985, .97), sat(foam));
#else
  vec3 body = mix(vec3(.030, .125, .150), vec3(.0196, .0902, .1098), smoothstep(0., .6, d / uDeep));
  c = mix(body, c, f * mix(.96, .90, rough - .6));
  c = mix(c, c * 1.12 + vec3(.05, .07, .07), sat(foam * 1.3));
  // the bottom edge is exactly the colour of the next section
  c = mix(c, vec3(.0196, .0902, .1098), smoothstep(.42, .985, d / uDeep));
#endif
  o = vec4(dither(c), 1.);
}`,
};

/* ---------- signs that only exist inside the lens ---------- */

export const LABELS = {
  vert: /* glsl */ `
in vec3 position; in vec2 uv; in vec2 tag;   // tag: tower, 1 for the rooftop sign
uniform mat4 projectionMatrix, viewMatrix;
uniform highp sampler2D uTowers;
out vec2 vUv; out float vSign;
void main() {
  vec4 a = texelFetch(uTowers, ivec2(int(tag.x + .5), 0), 0);
  vUv = uv; vSign = tag.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(position + vec3(a.y, -a.x, 0.), 1.);
}`,
  frag: /* glsl */ `
precision highp float;
in vec2 vUv; in float vSign;
uniform sampler2D uText;
out vec4 o;
void main() {
  float a = texture(uText, vUv, -.6).r;
  o = vSign > .5 ? vec4(mix(vec3(.030, .130, .155), vec3(.965, 1., .99), a), 1.) : vec4(mix(vec3(.018, .085, .105), vec3(.800, .960, .945), a), mix(.86, 1., a));
}`,
};

/* ---------- final picture: the scene, its glow, and the glass lens ---------- */

export const FINAL = {
  vert: SKY.vert,
  frag: /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uMain, uTele;
uniform vec2 uSize;        // CSS pixels
uniform vec2 uSpan;        // horizon point in CSS pixels, y down
uniform float uDpr, uBloom;
uniform vec4 uLens;        // x, y (CSS pixels, y down), radius, presence 0..1
uniform float uTeleHalf;   // half the width the lens picture covers
uniform float uWarm;       // 1 = the wrong window is right here
uniform float uBeat;
out vec4 o;

float sat(float x) { return clamp(x, 0., 1.); }
uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v;
}
vec3 scene(vec2 p, float lod) { return textureLod(uMain, vec2(p.x, uSize.y - p.y) / uSize, lod).rgb; }
// Mip levels are blocky on their own. Four taps half a texel out turn them into a smooth veil.
vec3 veil(vec2 p, float lod) {
  float s = exp2(lod) * .5 / uDpr;
  return (scene(p + vec2(s, s), lod) + scene(p + vec2(-s, s), lod) + scene(p + vec2(s, -s), lod) + scene(p - vec2(s, s), lod)) * .25;
}

/* Thick glass with a gently domed face and a rounded shoulder. Given how far from the middle a ray enters (0 to 1),
   where does it land on the picture? Evenly enlarged over most of the face, then everything that was pushed aside is
   squeezed into the shoulder, so the picture meets the outside world again exactly at the edge.
   hue runs from -1 (red) to 1 (blue): the shoulder splits the colours a little, the face hardly at all. */
float land(float r, float hue) {
  float r2 = r * r, s = r2 * r2 * r2 * r2;                // r^8
  float face = r * (.600 + .040 * r2), push = .360 * r * s;
  return face + push - hue * (.0015 + .034 * r2 * r2 * r2 * (1. - .75 * s)) * r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  vec3 c = scene(p, 0.);
#ifndef DAY
  // glow: only where the surroundings are brighter than the pixel itself
  vec3 g = veil(p, 3.) * .5 + veil(p, 5.) * .5;
  c += max(g - c, 0.) * uBloom;
  if (uLens.w > .001) {
    vec2 v = p - uLens.xy;
    float R = uLens.z * mix(.72, 1., uLens.w), l = length(v), r = l / R;
    vec2 e = v / max(l, 1e-3);
    vec2 sun = normalize(vec2(-.62, -.78));                    // light comes from the upper left
    vec3 signal = vec3(1., .294, .180);
    float edge = (R - l) * uDpr;                                // device pixels inside the rim

    // soft shadow, thrown down and to the right
    float sh = length(v - vec2(.07, .13) * R) / R;
    float shade = (1. - smoothstep(.72, 1.42, sh)) * .46 + (1. - smoothstep(.98, 1.08, r)) * .16;
    c *= 1. - shade * uLens.w * smoothstep(-1., 1., -edge);

    if (edge > -1.) {
      float q = min(r, .9995);
      // seven steps through the spectrum, more spread towards the rim
      vec3 inside = vec3(0.), norm = vec3(0.);
      for (int i = 0; i < 7; i++) {
        float k = float(i) / 6.;
        vec3 w = vec3(sat(1.35 - abs(k - .10) * 2.7), sat(1.25 - abs(k - .5) * 2.7), sat(1.35 - abs(k - .90) * 2.7));
        float s = land(q, k * 2. - 1.);
        inside += texture(uTele, .5 + .5 * vec2(e.x, -e.y) * s * R / uTeleHalf).rgb * w;
        norm += w;
      }
      inside /= norm;

      float cosA = sqrt(1. - q * q), fres = .04 + .96 * pow(1. - cosA, 4.2);
      // thick glass swallows a little light near the rim and tints it
      inside *= mix(vec3(1.), vec3(.62, .80, .82), smoothstep(.72, 1., q));
      // the rim mirrors whatever lies beyond it
      vec3 around = veil(p + e * R * (.35 + 1.3 * (1. - q)), 4.5);
      inside = mix(inside, around * 1.12 + .03, sat(fres * 1.15) * .92);

      // a window of light on the dome, bent by its curvature
      vec2 n = v / R;
      vec2 m = vec2(dot(n, sun), dot(n, vec2(-sun.y, sun.x)));
      float lobe = length(vec2((length(n) - .80) / .070, atan(m.y, m.x) / .50));
      float key = (1. - smoothstep(.55, 1.05, lobe)) * step(0., m.x);
      float sheen = sat(1. - length(n - sun * .52) / .62);
      inside += vec3(1., .985, .95) * (key * .50 + sheen * sheen * .075);
      // and the light it gathers on the far side
      float cau = pow(sat(dot(e, -sun)), 5.) * smoothstep(.74, .97, q) * (1. - smoothstep(.97, 1., q));
      inside += mix(vec3(1., .86, .70), signal, uWarm) * cau * .34;

      // closer to the wrong window, the rim starts to glow
      float band = smoothstep(.74, 1., q);
      inside = mix(inside, signal, uWarm * band * band * (.74 + .16 * uBeat));

      // fine polished edge
      float lineW = 1.35 * uDpr, ring = smoothstep(0., .8, edge) * (1. - smoothstep(lineW, lineW + 1.2, edge));
      float lightOn = .38 + .62 * pow(abs(dot(e, sun)), 1.6);
      inside = mix(inside, mix(vec3(.93, 1., .99), vec3(1., .40, .27), uWarm * .9), ring * lightOn * .92);
      c = mix(c, inside, smoothstep(-.6, .6, edge) * smoothstep(0., .35, uLens.w));
    }
  }
#endif
  vec3 h = vec3(pcg(uvec3(uvec2(gl_FragCoord.xy), 19u)) >> 8u) / 16777215.;
  o = vec4(c + (h.x + h.y - 1.) * .5 / 255., 1.);
}`,
};
