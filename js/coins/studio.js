// The photo studio around the coins. Nothing here is ever seen directly: it is what the metal reflects.
// +x is right, +y is up, +z is towards the camera. One unit is a coin's radius and the origin is the coin's own centre:
// every coin gets its own set of lamps, close enough that a flat face runs from light to dark, as it does in a hand.

const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Soft boxes, each facing the coin: where it hangs, half its width and height, how it is turned, how soft its edge is.
const BOXES = [
  { at: [-6.4, 7.6, 7.4], size: [3.0, 2.1], roll: 0.32, soft: 0.55, light: [5.6, 5.4, 5.0] },         // key, up and to the left
  { at: [1.5, 11.0, -1.2], size: [8.5, 2.0], roll: 0.0, soft: 0.7, light: [4.2, 4.35, 4.5] },          // a bank overhead
  { at: [8.6, 2.6, 4.6], size: [0.62, 5.2], roll: -0.08, soft: 0.22, light: [4.0, 4.5, 4.7] },         // a tall strip on the right, cooler
  { at: [-4.6, 0.9, 8.4], size: [0.20, 2.0], roll: 0.30, soft: 0.30, light: [4.6, 4.55, 4.4] },        // two low ones either side of the lens: what a face
  { at: [3.4, 0.4, 9.1], size: [0.15, 2.3], roll: -0.24, soft: 0.26, light: [4.6, 4.65, 4.7] },        // catches as it turns, and what makes the glass look wet
  { at: [-9.6, -0.2, 1.2], size: [1.0, 3.4], roll: 0.0, soft: 0.6, light: [2.0, 1.42, 1.05] },         // a kicker low on the left, off the peach end of the palette
];
export const KEY = unit(BOXES[0].at);

const n = (x) => x.toFixed(4), vec = (v) => `vec${v.length}(${v.map(n).join(', ')})`;
const box = ({ at, size, roll, soft, light }) => {
  const z = unit(at), x0 = unit(cross([0, 1, 0.02], z)), y0 = cross(z, x0), c = Math.cos(roll), s = Math.sin(roll);
  const x = x0.map((v, i) => v * c + y0[i] * s), y = y0.map((v, i) => v * c - x0[i] * s);
  return `  col += ${vec(light)} * box(o, d, a, ${vec(at)}, ${vec(z)}, ${vec(x)}, ${vec(y)}, ${vec(size)}, ${n(soft)});`;
};

// What a ray sees that leaves the point o in direction d; a is how far the surface scatters it, as a tangent.
// The boxes are worked out exactly for every pixel, so polished metal shows their edges as sharp as they are.
export const STUDIO = `
float box(vec3 o, vec3 d, float a, vec3 at, vec3 z, vec3 x, vec3 y, vec2 size, float soft) {
  float f = dot(d, z);
  if (f < 0.03) return 0.0;
  float t = dot(at - o, z) / f;
  vec3 h = o + d * t - at;
  vec2 q = vec2(dot(h, x), dot(h, y)), w = vec2(soft + a * t);
  vec2 e = smoothstep(-w, w, q + size) - smoothstep(-w, w, q - size);
  return e.x * e.y;
}
vec3 studio(vec3 o, vec3 d, float a) {
  vec3 s = normalize(d * 6.5 + o);
  // Behind the coins a white wall that fades upwards. The sides of the set are black: that is what draws a crisp line
  // around bright metal on a white page.
  vec3 wall = mix(vec3(0.84, 0.86, 0.86), vec3(0.20, 0.235, 0.25), smoothstep(-0.05 - a, 0.70 + a, s.y));
  wall *= mix(1.0, 0.045, smoothstep(0.36 - a, 0.74 + a, abs(s.x)));
  // The camera's side is dim. A grey card runs from light on the left to dark on the right, so that flat polished
  // metal is silver on one side and deep on the other, and changes as it turns.
  float card = smoothstep(0.92 + a, -0.52 - a, s.x + s.y * 0.12);
  vec3 front = mix(vec3(0.185, 0.200, 0.208), vec3(1.34, 1.31, 1.25), card * (0.35 + 0.65 * card));
  front *= mix(0.10, 1.0, smoothstep(1.00 + a * 0.4, 0.76 - a, abs(s.x)));
  vec3 col = mix(wall, front, smoothstep(-0.12 - a, 0.42 + a, s.z));
  // the table: white, and darker towards the coin's own foot
  vec3 table = vec3(0.86, 0.87, 0.86) * mix(0.55, 1.0, smoothstep(-1.0, -0.55, s.y));
  col = mix(col, table, smoothstep(-0.20 + a * 0.6, -0.46 - a * 0.6, s.y));
${BOXES.map(box).join('\n')}
  return col;
}`;

// The shadow of a coin standing on its edge, worked out once by firing rays from the table towards the lights.
// The texture covers 4.8 x 4.8 coin radii, squeezed so that the texels crowd around the point of contact.
//   r, g  what the coin blocks of the whole room and of the key light, standing on the table
//   b, a  the same with the coin lifted 0.7 radii off it
const SHADOW = `
  varying vec2 vUv;
  const float HALF = 0.1;
  float blocked(vec3 o, vec3 d, float lift) {
    // the coin is a short cylinder lying along z, resting on y = 0
    vec2 p = vec2(o.x, o.y - 1.0 - lift), q = d.xy;
    float a = dot(q, q), b = dot(p, q), c = dot(p, p) - 1.0, k = b * b - a * c;
    if (k <= 0.0) return 0.0;
    k = sqrt(k);
    float t0 = (-b - k) / a, t1 = (-b + k) / a;
    float iz = 1.0 / (abs(d.z) < 1e-4 ? 1e-4 : d.z);
    float s0 = (-HALF - o.z) * iz, s1 = (HALF - o.z) * iz;
    return max(max(t0, min(s0, s1)), 0.0) < min(t1, max(s0, s1)) ? 1.0 : 0.0;
  }
  void main() {
    vec2 u = vUv * 2.0 - 1.0;
    vec2 p = sign(u) * u * u * 2.4;
    vec3 o = vec3(p.x, 0.0005, p.y);
    vec4 sum = vec4(0.0);
    vec3 key = normalize(vec3(-0.55, 0.86, 0.34)), kx = normalize(cross(key, vec3(0, 0, 1))), ky = cross(kx, key);
    for (int i = 0; i < 640; i++) {                                // fewer, and the soft part shows brush strokes
      float f = (float(i) + 0.5) / 640.0, a = float(i) * 2.39996323;
      float r = sqrt(f);
      vec3 sky = vec3(r * cos(a), sqrt(1.0 - f), r * sin(a));
      vec3 lamp = normalize(key + (kx * cos(a) + ky * sin(a)) * r * 0.42);
      sum += vec4(blocked(o, sky, 0.0), blocked(o, lamp, 0.0), blocked(o, sky, 0.7), blocked(o, lamp, 0.7));
    }
    gl_FragColor = sum / 640.0;
  }`;

export function createShadow(THREE, renderer) {
  const SIZE = 160, STRIP = 20, eye = new THREE.Camera();
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  target.scissorTest = true;
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: SHADOW, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  return {
    materials: [material], texture: target.texture,
    // one strip a step; once is enough, and once more when the graphics card was away
    *bake() {
      for (let y = 0; y < SIZE; y += STRIP) {
        target.scissor.set(0, y, SIZE, STRIP);
        renderer.setRenderTarget(target);
        renderer.render(quad, eye);
        renderer.setRenderTarget(null);
        yield;
      }
    },
  };
}
