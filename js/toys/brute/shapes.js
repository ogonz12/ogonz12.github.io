// The solids that the wall is made of. There are three, and every copy is stretched by its own numbers in the shader:
//   slab    a plate with rounded corners and a rounded or cut edge
//   frame   the same with a hole in it
//   wheel   the part of a letter wheel that can be seen: milled rims, and between them the band with the letters

// Corner of a slab: which corner (x, y), its direction round that corner (x, y),
//                   then: outer edge 0, hole 1 or middle 2 | how far over the bevel, -1 at the foot | tilt of a round edge | of a cut one
const OUTER = [[0, -1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0.5], [0, 0.5, 0.5, 0.5], [0, 1, 1, 0.5], [0, 1, 1, 1]];
const INNER = OUTER.map(([, ...r]) => [1, ...r]).reverse();

export function slabShape(round, hole = false) {
  const rows = hole ? [...OUTER, ...INNER] : [...OUTER, [2, 1, 1, 1]], strips = [[0, 1], [2, 3], [3, 4], [5, 6], ...(hole ? [[7, 8], [8, 9], [10, 11]] : [])];
  const data = [], index = [], across = 4 * (round + 1);
  for (const row of rows) for (let c = 0; c < 4; c++) for (let i = 0; i <= round; i++) {
    const a = (c + i / round) * Math.PI / 2, m = (c + 0.5) * Math.PI / 2;
    data.push(Math.sign(Math.cos(m)), Math.sign(Math.sin(m)), Math.cos(a), Math.sin(a), ...row);
  }
  for (const [a, b] of strips) for (let i = 0; i < across; i++) {
    const j = (i + 1) % across, p = a * across, q = b * across;
    index.push(p + i, p + j, q + j);
    if (rows[b][0] !== 2) index.push(p + i, q + j, q + i);
  }
  return { data: new Float32Array(data), index: new Uint16Array(index), layout: [4, 4] };
}

// How a wheel is cut. Lengths are parts of its radius.
export const WHEEL = {
  rows: 8,          // letters around it
  teeth: 10,        // cuts in the rim per letter
  open: 1.03,       // how far round it shows, up and down, in radians
  rim: 0.112, step: 0.022, cut: 0.026, sunk: 0.030, tooth: 0.032,
};

// Corner of a wheel: angle (-1 to 1) | side (-1, 1) | distance from that side | how far below the rim | direction across and out | does it have teeth
export function wheelShape(fine, many = 12) {
  const { rim, step, cut, sunk } = WHEEL, c = 0.7071;
  const half = fine
    ? [[0, 0.34, 1, 0, 0], [0, cut, 1, 0, 1], [0, cut, c, c, 1], [cut, 0, c, c, 1], [cut, 0, 0, 1, 1], [rim, 0, 0, 1, 1], [rim, 0, -c, c, 1], [rim + step, sunk, -c, c, 0], [rim + step, sunk, 0, 1, 0]]
    : [[0, 0.34, 1, 0, 0], [0, 0, 1, 0, 0], [0, 0, 0, 1, 0]];
  const rows = [...half.map((r) => [-1, ...r]), ...half.map((r) => [1, ...r]).reverse()], strips = fine ? [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15], [16, 17]] : [[0, 1], [2, 3], [4, 5]];
  // Six steps per tooth and two teeth more than are seen, because the corners turn with the teeth
  const steps = fine ? Math.ceil((WHEEL.open * 2) / (Math.PI * 2) * WHEEL.rows * WHEEL.teeth + 2) * 6 : many;
  const data = [], index = [];
  for (const [side, off, low, across, out, teeth] of rows) for (let i = 0; i <= steps; i++) data.push(i / steps * 2 - 1, side, off, low, across * side, out, teeth);
  for (const [a, b] of strips) for (let i = 0; i < steps; i++) {
    const p = a * (steps + 1) + i, q = b * (steps + 1) + i;
    index.push(p, p + 1, q + 1, p, q + 1, q);
  }
  return { data: new Float32Array(data), index: new Uint16Array(index), layout: [4, 3], steps };
}

// A box seen from inside, open towards the viewer: corner (x, y from -1 to 1, depth 0 or 1), direction
export function boxShape() {
  const data = [], index = [], side = (p, n) => { const f = data.length / 6; for (const q of p) data.push(...q, ...n); index.push(f, f + 1, f + 2, f, f + 2, f + 3); };
  side([[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1]);
  side([[-1, -1, 0], [-1, -1, 1], [-1, 1, 1], [-1, 1, 0]], [1, 0, 0]);
  side([[1, -1, 0], [1, -1, 1], [1, 1, 1], [1, 1, 0]], [-1, 0, 0]);
  side([[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]], [0, 1, 0]);
  side([[-1, 1, 0], [1, 1, 0], [1, 1, 1], [-1, 1, 1]], [0, -1, 0]);
  return { data: new Float32Array(data), index: new Uint16Array(index), layout: [3, 3] };
}

export const cardShape = () => ({ data: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), index: new Uint16Array([0, 1, 2, 0, 2, 3]), layout: [2] });
