// A thin layer over WebGL2: programs, textures to draw into, tables of numbers for the shaders. Knows nothing about buildings.

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;
// One triangle that covers the target, without a vertex buffer
const SCREEN = `
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2. - 1., 0., 1.);
}`;

// null without WebGL, and without a graphics chip: the flat house is there at once, this one would take seconds
export function openGL(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const parallel = gl.getExtension('KHR_parallel_shader_compile'), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  const things = new Set(), screen = gl.createVertexArray();
  const keep = (free) => { const o = { free() { if (things.delete(o)) free(); } }; things.add(o); return o; };

  /* ---------- textures ---------- */

  const wrap = (s, t = s) => { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, s); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, t); };
  const filter = (min, mag) => { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag); };

  // A picture that can be drawn into. samples: smooth edges and a depth test, open() before drawing and close() after it
  function target(w, h, samples = 0) {
    const tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    wrap(gl.CLAMP_TO_EDGE);
    filter(gl.LINEAR, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!samples) return Object.assign(keep(() => { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); }), { tex, fbo, w, h });
    const n = Math.min(samples, gl.getParameter(gl.MAX_SAMPLES)), soft = gl.createFramebuffer(), colour = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, soft);
    for (const [b, format, at] of [[colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b);
    }
    return Object.assign(keep(() => { gl.deleteTexture(tex); for (const f of [fbo, soft]) gl.deleteFramebuffer(f); for (const b of [colour, depth]) gl.deleteRenderbuffer(b); }), {
      tex, fbo, w, h,
      open() { gl.bindFramebuffer(gl.FRAMEBUFFER, soft); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); },
      close() {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, soft);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
      },
    });
  }

  // Depth as a texture that answers "is this point in the light", smoothly between texels
  function shadows(w, h) {
    const tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    wrap(gl.CLAMP_TO_EDGE);
    filter(gl.LINEAR, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    return Object.assign(keep(() => { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); }), { tex, fbo, w, h });
  }

  // Numbers for the shaders, four to a texel, read with texelFetch
  function table(w, h) {
    const tex = gl.createTexture(), data = new Float32Array(w * h * 4);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
    wrap(gl.CLAMP_TO_EDGE);
    filter(gl.NEAREST, gl.NEAREST);
    return Object.assign(keep(() => gl.deleteTexture(tex)), {
      tex, w, h, data,
      send() { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, data); },
    });
  }

  // A picture that is only read: bytes (RGBA) or a canvas
  function picture(from, w, h, repeat = false) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (from instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, from);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, from);
    gl.generateMipmap(gl.TEXTURE_2D);
    wrap(repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    filter(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return Object.assign(keep(() => gl.deleteTexture(tex)), { tex, w, h });
  }

  /* ---------- programs ---------- */

  function start({ frag, vert = SCREEN }) {
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, HEAD + src); gl.compileShader(s); return s; };
    const id = gl.createProgram(), v = make(gl.VERTEX_SHADER, vert), f = make(gl.FRAGMENT_SHADER, frag);
    gl.attachShader(id, v);
    gl.attachShader(id, f);
    gl.linkProgram(id);
    return { id, v, f };
  }
  function finish(name, { id, v, f }) {
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Phish shader "${name}": ${gl.getShaderInfoLog(v) || ''}${gl.getShaderInfoLog(f) || ''}${gl.getProgramInfoLog(id) || ''}`);
    gl.deleteShader(v);
    gl.deleteShader(f);
    const at = {}, unit = {}, size = {};
    let units = 0;
    gl.useProgram(id);
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name: raw, type } = gl.getActiveUniform(id, i), key = raw.replace('[0]', '');
      at[key] = gl.getUniformLocation(id, raw);
      if (type === gl.SAMPLER_2D || type === gl.SAMPLER_2D_SHADOW) { unit[key] = units; gl.uniform1i(at[key], units++); }
      size[key] = { [gl.FLOAT]: 1, [gl.FLOAT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4, [gl.INT]: 9 }[type] || 0;
    }
    const mine = keep(() => gl.deleteProgram(id));
    // Both setters skip names that this shader does not use, so callers can offer everything.
    const p = Object.assign(mine, {
      id,
      use() { gl.useProgram(id); return p; },
      tex(key, t) {
        if (unit[key] === undefined || !t) return p;
        gl.activeTexture(gl.TEXTURE0 + unit[key]);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.activeTexture(gl.TEXTURE0);
        return p;
      },
      set(key, x, y, z, w) {
        const u = at[key], n = size[key];
        if (u === undefined) return p;
        if (Array.isArray(x)) [x, y, z, w] = x;
        if (n === 1) gl.uniform1f(u, x);
        else if (n === 2) gl.uniform2f(u, x, y);
        else if (n === 3) gl.uniform3f(u, x, y, z);
        else if (n === 9) gl.uniform1i(u, x);
        else gl.uniform4f(u, x, y, z, w);
        return p;
      },
    });
    return p;
  }
  // Compiles everything at once and waits without blocking the page where the browser allows it.
  async function build(sources) {
    const jobs = Object.entries(sources).map(([name, s]) => [name, start(s)]);
    if (parallel) while (!gl.isContextLost() && jobs.some(([, j]) => !gl.getProgramParameter(j.id, parallel.COMPLETION_STATUS_KHR))) await new Promise((r) => setTimeout(r, 8));
    return Object.fromEntries(jobs.map(([name, j]) => [name, finish(name, j)]));
  }

  /* ---------- meshes ---------- */

  function buffer(data, usage = gl.STATIC_DRAW, kind = gl.ARRAY_BUFFER) {
    const id = gl.createBuffer();
    gl.bindBuffer(kind, id);
    gl.bufferData(kind, data, usage);
    return Object.assign(keep(() => gl.deleteBuffer(id)), { id });
  }
  // layout: [[buffer, stride, [[slot, count, type, offset, 'unit' | 'int' | 0], …], once per instance?], …]
  function mesh(layout, index) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [buf, stride, slots, each] of layout) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.id);
      for (const [slot, count, type, offset, how] of slots) {
        gl.enableVertexAttribArray(slot);
        if (how === 'int') gl.vertexAttribIPointer(slot, count, type, stride, offset);
        else gl.vertexAttribPointer(slot, count, type, how === 'unit', stride, offset);
        if (each) gl.vertexAttribDivisor(slot, 1);
      }
    }
    if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index.id);
    gl.bindVertexArray(null);
    return Object.assign(keep(() => gl.deleteVertexArray(vao)), { vao });
  }

  /* ---------- drawing ---------- */

  function into(t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height);
  }
  function fill() { gl.bindVertexArray(screen); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  function dispose() {
    for (const t of [...things]) t.free();
    gl.deleteVertexArray(screen);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return { gl, canvas, target, shadows, table, picture, build, buffer, mesh, into, fill, dispose };
}
