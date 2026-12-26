// The engraving. Letters are kept as distance fields: every point of the texture says how far it is from the outline. That
// one number gives a crisp edge at any size, the slope of the cut and the shadow in it, all from half a megabyte.
// The browser draws the text, and two small passes on the graphics chip measure the distances.
import { FULL } from './gl.js';

export const FACE = '"Mona Sans"';
const COLS = 16, CELLS = 128, NAME = [288, 48]; // letters per row of the texture, places in all (the last ones are for what is not on the strip), one name plate
export const REACH = 8;                           // how far the distances go, in pixels of the texture

export const fontsReady = () => Promise.race([
  Promise.all([document.fonts.load(`620 70px ${FACE}`, 'aÑ@4'), document.fonts.load(`660 30px ${FACE}`, 'MAIL')]).catch(() => {}),
  new Promise((go) => setTimeout(go, 1500)),
]);

const ALONG = `
uniform sampler2D uFrom;
out vec4 o;
float ink(ivec2 q) { return texelFetch(uFrom, clamp(q, ivec2(0), textureSize(uFrom, 0) - 1), 0).a - 0.5; }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  float near = ${REACH}.0, here = ink(q), right = here, left = here;
  for (int i = 1; i <= ${REACH}; i++) {
    float r = ink(q + ivec2(i, 0)), l = ink(q - ivec2(i, 0));
    if (r * right < 0.0) near = min(near, float(i - 1) + right / (right - r));
    if (l * left < 0.0) near = min(near, float(i - 1) + left / (left - l));
    right = r; left = l;
  }
  o = vec4(near / ${REACH}.0);
}`;
const ACROSS = `
uniform sampler2D uFrom, uAlong;
out vec4 o;
float ink(ivec2 q) { return texelFetch(uFrom, clamp(q, ivec2(0), textureSize(uFrom, 0) - 1), 0).a - 0.5; }
float along(ivec2 q) { return texelFetch(uAlong, clamp(q, ivec2(0), textureSize(uAlong, 0) - 1), 0).r * ${REACH}.0; }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  float here = ink(q), up = here, down = here, near = along(q);
  for (int i = 1; i <= ${REACH}; i++) {
    ivec2 d = ivec2(0, i);
    float u = ink(q + d), w = ink(q - d), y = float(i);
    if (u * up < 0.0) near = min(near, y - 1.0 + up / (up - u));
    if (w * down < 0.0) near = min(near, y - 1.0 + down / (down - w));
    up = u; down = w;
    float a = along(q + d), b = along(q - d), k = min(a, b);
    if (k < ${REACH}.0) near = min(near, sqrt(k * k + y * y));
  }
  o = vec4(0.5 + 0.5 * (here < 0.0 ? -near : near) / ${REACH}.0);
}`;

// order: the characters of the strip, in the order in which the machine counts. names: what is on the name plates.
export function createLetters(kit, order, names, cell = 88) {
  const { gl } = kit, chars = [...order], along = kit.program('along', FULL, ALONG), across = kit.program('across', FULL, ACROSS), into = kit.target();
  const place = new Map(chars.map((c, i) => [c, i + 1])), spare = new Map(), wide = new Uint8Array(CELLS);
  let started = false;

  const board = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); ctx.fillStyle = ctx.strokeStyle = '#fff'; ctx.textBaseline = 'alphabetic'; return ctx; };
  // One character in the middle of a square. Says how wide it is.
  function engrave(ctx, c, x, y) {
    const em = cell * 0.8, base = y + cell * 0.752, mid = x + cell / 2;
    if (c === ' ') { // a space you can see
      ctx.lineWidth = cell * 0.085; ctx.beginPath(); ctx.moveTo(mid - em * 0.26, base - em * 0.13); ctx.lineTo(mid - em * 0.26, base); ctx.lineTo(mid + em * 0.26, base); ctx.lineTo(mid + em * 0.26, base - em * 0.13); ctx.stroke();
      return 0.52 * 0.8;
    }
    ctx.font = `620 ${em}px ${FACE}`;
    const m = ctx.measureText(c), l = m.actualBoundingBoxLeft, r = m.actualBoundingBoxRight, w = Math.max(1, l + r), k = Math.min(1, cell * 0.84 / w);
    ctx.save(); ctx.translate(mid, base); ctx.scale(k, 1); ctx.fillText(c, (l - r) / 2, 0); ctx.restore();
    return w * k / cell;
  }

  // From a drawing to distances, for the square at x, y of `to`.
  function measure(ctx, to, x = 0, y = 0) {
    if (!started) { started = true; along.ready({ uFrom: 0 }); across.ready({ uFrom: 0, uAlong: 1 }); }
    const { canvas } = ctx, w = canvas.width, h = canvas.height, first = gl.createTexture(), half = kit.texture(w, h, gl.R8, { nearest: true });
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, first);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    into.into(w, h, half); along.use(); kit.fill();
    if (x || y || to.w !== w) { // only one square: through a texture of its own, then copied to where it belongs
      const one = kit.texture(w, h, gl.R8, { nearest: true });
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, first); // the new texture has just taken its place
      into.into(w, h, one); half.bind(1); across.use(); kit.fill();
      to.bind(0); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, y, 0, 0, w, h); one.free();
    } else { into.into(w, h, to); half.bind(1); across.use(); kit.fill(); to.bind(0); }
    if (to.mips > 1) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    half.free(); gl.deleteTexture(first);
  }

  // The strip
  const across_ = COLS * cell, high = CELLS / COLS * cell, atlas = kit.texture(across_, high, gl.R8, { mips: 5 }), ctx = board(across_, high);
  chars.forEach((c, i) => { wide[i + 1] = 255 * engrave(ctx, c, (i + 1) % COLS * cell, Math.floor((i + 1) / COLS) * cell); });
  measure(ctx, atlas);
  const table = kit.texture(CELLS, 1, gl.R8, { nearest: true });
  const send = () => { table.bind(0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CELLS, 1, gl.RED, gl.UNSIGNED_BYTE, wide); };
  send();

  // The name plates
  const [nw, nh] = NAME, plate = board(nw * 2, nh * Math.ceil(names.length / 2)), plates = {};
  plate.font = `660 32px ${FACE}`;
  names.forEach((name, i) => {
    const gap = 2.6, letters = [...name], sizes = letters.map((c) => plate.measureText(c).width), all = sizes.reduce((a, b) => a + b + gap, -gap);
    let x = (i % 2) * nw + (nw - all) / 2; const y = Math.floor(i / 2) * nh + nh / 2 + 11.6;
    letters.forEach((c, k) => { plate.fillText(c, x, y); x += sizes[k] + gap; });
    plates[name] = { u: (i % 2) / 2, v: Math.floor(i / 2) * nh / plate.canvas.height, w: all };
  });
  const words = kit.texture(plate.canvas.width, plate.canvas.height, gl.R8, { mips: 4 });
  measure(plate, words);

  return {
    atlas, words, table, plates, cell, count: chars.length + 1, cols: COLS, rows: CELLS / COLS, nameSize: NAME, nameRows: Math.ceil(names.length / 2),
    // Where a character sits: its place on the strip, or 0 (the blank) and a place in the texture that shows instead.
    find(c) {
      const at = place.get(c);
      if (at) return [at, 0];
      if (!spare.has(c)) {
        const free = CELLS - chars.length - 1, i = chars.length + 1 + spare.size % free;
        for (const [k, v] of spare) if (v === i) spare.delete(k); // the oldest one makes room
        const one = board(cell, cell);
        wide[i] = 255 * engrave(one, c, 0, 0); measure(one, atlas, i % COLS * cell, Math.floor(i / COLS) * cell); send();
        spare.set(c, i);
      }
      return [0, spare.get(c)];
    },
  };
}
