// Small helpers around WebGL2. Everything made through one kit is freed by its dispose().

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp samplerCube;\n';
// One triangle that covers the target. No vertex buffer needed.
export const FULL = 'out vec2 vUv;\nvoid main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }';

// null when the browser cannot do what this game needs. Also when it would have to paint without a graphics chip
// (failIfMajorPerformanceCaveat): one picture takes a second there, and the plain wall is ready at once.
export function openGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  return gl;
}

export function createKit(gl) {
  const made = new Set(); // functions that free something
  const keep = (free) => { made.add(free); return () => { if (made.delete(free)) free(); }; };

  // Starts compiling and does not ask how it went until ready(): the driver can then work on several at once.
  function program(name, vertex, fragment) {
    const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, HEAD + source);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    keep(() => gl.deleteProgram(p));
    const prog = {
      u: {},
      ready(units = {}) {
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${parts.map((s) => gl.getShaderInfoLog(s)).join('\n')} ${gl.getProgramInfoLog(p)}`);
        for (const s of parts) gl.deleteShader(s);
        gl.useProgram(p);
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < n; i++) {
          const key = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''), at = gl.getUniformLocation(p, key);
          prog.u[key] = at;
          if (key in units) gl.uniform1i(at, units[key]);
        }
        return prog;
      },
      use() { gl.useProgram(p); return prog.u; },
    };
    return prog;
  }

  // Corners of a shape plus one row of numbers per copy of it. layout: how many numbers each attribute takes, in order.
  // twin: another shape whose copies this one shares, for a simpler version of the same things.
  function crowd({ data, index, layout }, each, room, twin = null) {
    const vao = gl.createVertexArray(), corners = gl.createBuffer(), order = gl.createBuffer(), stride = each.reduce((a, b) => a + b, 0);
    const array = twin?.array ?? new Float32Array(room * stride), copies = twin?.copies ?? gl.createBuffer();
    const attributes = (sizes, first, per) => {
      const step = sizes.reduce((a, b) => a + b, 0) * 4; let at = 0;
      sizes.forEach((size, i) => { gl.enableVertexAttribArray(first + i); gl.vertexAttribPointer(first + i, size, gl.FLOAT, false, step, at); if (per) gl.vertexAttribDivisor(first + i, 1); at += size * 4; });
    };
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); attributes(layout, 0, false);
    gl.bindBuffer(gl.ARRAY_BUFFER, copies); if (!twin) gl.bufferData(gl.ARRAY_BUFFER, array.byteLength, gl.DYNAMIC_DRAW); attributes(each, layout.length, true);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const free = keep(() => { gl.deleteVertexArray(vao); gl.deleteBuffer(corners); gl.deleteBuffer(order); gl.deleteBuffer(copies); });
    return {
      array, copies, stride, count: 0, triangles: index.length / 3, free,
      send() { gl.bindBuffer(gl.ARRAY_BUFFER, copies); gl.bufferSubData(gl.ARRAY_BUFFER, 0, array, 0, this.count * stride); },
      draw(many = this.count) { if (!many) return; gl.bindVertexArray(vao); gl.drawElementsInstanced(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0, many); },
    };
  }

  function texture(w, h, format, { mips = 1, kind = gl.TEXTURE_2D, repeat = false, nearest = false } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(kind, t);
    gl.texStorage2D(kind, mips, format, w, h);
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(kind, k, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    const free = keep(() => gl.deleteTexture(t));
    return { t, w, h, mips, free, bind(unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, t); } };
  }

  // Something to draw into. attach(): puts a texture (or one side of a cube) and a depth buffer in it.
  function target(depth = null) {
    const f = gl.createFramebuffer(); let d = null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (depth) {
      d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, depth[0], depth[1]);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const free = keep(() => { gl.deleteFramebuffer(f); if (d) gl.deleteRenderbuffer(d); });
    return {
      free,
      into(w, h, tex, level = 0, side = gl.TEXTURE_2D) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, side, tex.t, level);
        gl.viewport(0, 0, w, h);
      },
    };
  }

  const empty = gl.createVertexArray();
  keep(() => gl.deleteVertexArray(empty));
  return {
    gl, program, crowd, texture, target,
    fill() { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    dispose() { for (const free of [...made]) free(); made.clear(); },
  };
}
