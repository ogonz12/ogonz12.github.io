// Pulling focus: when a coin is picked up, the ones left on the table go soft and pale behind it.
// They are drawn small, blurred once, and that picture is reused until something on the table moves.
import { DEVELOP } from './metal.js';

const FLAT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const LENS = `
  uniform sampler2D tMap; uniform vec2 uRadius; varying vec2 vUv;
  void main() {
    // a round aperture: points of light spread into discs, as they do in a real lens
    vec4 sum = vec4(0.0); float total = 0.0;
    for (int i = 0; i < 44; i++) {
      float f = (float(i) + 0.5) / 44.0, a = float(i) * 2.39996323;
      vec4 c = textureLod(tMap, vUv + vec2(cos(a), sin(a)) * sqrt(f) * uRadius, 1.7);   // each tap covers its share of the disc
      float w = 1.0 + 0.35 * dot(c.rgb, vec3(0.333));
      sum += c * w; total += w;
    }
    gl_FragColor = sum / total;
  }`;

const PRINT = `
  uniform sampler2D tMap; uniform float uMix; uniform vec4 uVeil; varying vec2 vUv;
  ${DEVELOP}
  void main() {
    vec4 c = texture2D(tMap, vUv);
    float a = clamp(c.a, 0.0, 1.0);
    // uVeil: strength around the coin, strength behind the words, and where one becomes the other: from left to
    // right, or from top to bottom when those limits are negative
    float veil = mix(uVeil.x, uVeil.y, smoothstep(uVeil.z, uVeil.w, uVeil.z < 0.0 ? -vUv.y : vUv.x));
    gl_FragColor = vec4(develop(c.rgb / max(a, 1e-3)) * a, a) * veil * uMix;
  }`;

export function createFocus(THREE, renderer) {
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const options = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const sharp = new THREE.WebGLRenderTarget(4, 4, { ...options, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const soft = new THREE.WebGLRenderTarget(4, 4, { ...options, depthBuffer: false });
  const lens = new THREE.ShaderMaterial({
    vertexShader: FLAT, fragmentShader: LENS, depthTest: false, depthWrite: false,
    uniforms: { tMap: { value: sharp.texture }, uRadius: { value: new THREE.Vector2() } },
  });
  const print = new THREE.ShaderMaterial({
    vertexShader: FLAT, fragmentShader: PRINT, depthTest: false, depthWrite: false, transparent: true,
    // out = picture * mix + what is already there * (1 - mix)
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ConstantAlphaFactor,
    uniforms: { tMap: { value: soft.texture }, uMix: { value: 0 }, uVeil: { value: new THREE.Vector4(0.6, 0.3, 0.4, 0.6) } },
  });

  return {
    materials: [lens, print], veil: print.uniforms.uVeil.value,
    resize(w, h, radius) {
      const k = 1 / 2.5;
      sharp.setSize(Math.max(4, Math.round(w * k)), Math.max(4, Math.round(h * k)));
      soft.setSize(sharp.width, sharp.height);
      lens.uniforms.uRadius.value.set(radius / w, radius / h);
    },
    // draw() must render the table; it is called with the small target bound
    expose(draw) {
      renderer.setRenderTarget(sharp);
      renderer.clear();
      draw();
      quad.material = lens;
      renderer.setRenderTarget(soft);
      renderer.render(quad, camera);
      renderer.setRenderTarget(null);
    },
    // lays the soft picture over what has been drawn, mix = 1 replaces it
    lay(mix) {
      print.uniforms.uMix.value = mix;
      print.blendAlpha = 1 - mix;
      quad.material = print;
      renderer.render(quad, camera);
    },
    free() { sharp.dispose(); soft.dispose(); },   // the pictures' memory: it comes back with the next use
  };
}
