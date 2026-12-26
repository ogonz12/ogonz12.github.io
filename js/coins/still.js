// A long exposure. While nothing moves the same picture is taken sixteen times, each shifted by a fraction of a pixel,
// and their average takes its place: small lettering comes out as smooth as on a screen with many times the pixels.
// Only the part of the canvas that is worth it is done, and one take a frame, so nothing ever has to wait for it.
export const TAKES = 16;

const FLAT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const ADD = 'uniform sampler2D tMap; void main() { gl_FragColor = texelFetch(tMap, ivec2(gl_FragCoord.xy), 0); }';
const PRINT = `
  uniform sampler2D tMap; uniform vec4 uPart;
  void main() {
    vec2 p = gl_FragCoord.xy - uPart.xy;
    if (min(p.x, p.y) < 0.0 || p.x >= uPart.z || p.y >= uPart.w) discard;
    gl_FragColor = texelFetch(tMap, ivec2(p), 0) / ${TAKES}.0;
  }`;

// evenly scattered over the pixel (a Halton sequence)
const scatter = (i, base) => { let f = 1, r = 0; for (let n = i + 1; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); } return r - 0.5; };
const SHIFT = Array.from({ length: TAKES }, (_, i) => [scatter(i, 2), scatter(i, 3)]);

export function createStill(THREE, renderer) {
  const camera = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const one = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const sum = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const plain = { vertexShader: FLAT, depthTest: false, depthWrite: false };
  const add = new THREE.ShaderMaterial({ ...plain, fragmentShader: ADD, uniforms: { tMap: { value: one.texture } }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const print = new THREE.ShaderMaterial({ ...plain, fragmentShader: PRINT, uniforms: { tMap: { value: sum.texture }, uPart: { value: new THREE.Vector4() } }, blending: THREE.NoBlending });

  return {
    materials: [add, print],
    // Take number i of the part [x, y, w, h] of the canvas, in its own pixels from the bottom left. draw(target) draws all of it.
    take(i, [x, y, w, h], lens, draw) {
      const { width, height } = renderer.domElement, e = lens.projectionMatrix.elements, [a, b] = [e[8], e[9]];
      if (w > one.width || h > one.height) for (const t of [one, sum]) t.setSize(Math.max(w, one.width), Math.max(h, one.height));
      one.viewport.set(-x, -y, width, height);
      e[8] = a + (2 * SHIFT[i][0]) / width;
      e[9] = b + (2 * SHIFT[i][1]) / height;
      draw(one);
      e[8] = a; e[9] = b;
      quad.material = add;
      sum.viewport.set(0, 0, sum.width, sum.height);
      renderer.setRenderTarget(sum);
      if (!i) renderer.clear();
      renderer.render(quad, camera);
      renderer.setRenderTarget(null);
    },
    // Puts the average on the canvas, over what has just been drawn there.
    print(part) {
      print.uniforms.uPart.value.fromArray(part);
      quad.material = print;
      renderer.render(quad, camera);
    },
    // Copies a finished picture of the canvas's size onto it.
    show(texture) {
      add.uniforms.tMap.value = texture;
      quad.material = add;
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(quad, camera);
      add.uniforms.tMap.value = one.texture;
    },
    // The pictures are as large as the canvas, so they are given back in between.
    free() { one.dispose(); sum.dispose(); },
  };
}
