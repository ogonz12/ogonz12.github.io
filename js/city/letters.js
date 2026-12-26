// Turns the letter outlines in me.js into one flat mesh.
// Positions are in ems with y up; z carries the letter's index so the shader can switch letters on one by one.
import { NAME } from '../me.js';

const WORDS = Object.keys(NAME);
export const SPLIT = WORDS[0].length;
export const LETTERS = WORDS.join('').length;

// SVG path data (M L H V Q Z, absolute) -> closed contours of THREE.Path
function contours(THREE, d) {
  const out = [];
  let path = null, x = 0, y = 0;
  for (const [, cmd, rest] of d.matchAll(/([MLHVQZ])([^MLHVQZ]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+/g) || []).map(Number);
    if (cmd === 'M') { path = new THREE.Path(); out.push(path); [x, y] = n; path.moveTo(x, -y); }
    else if (cmd === 'L') { [x, y] = n; path.lineTo(x, -y); }
    else if (cmd === 'H') { [x] = n; path.lineTo(x, -y); }
    else if (cmd === 'V') { [y] = n; path.lineTo(x, -y); }
    else if (cmd === 'Q') { for (let i = 0; i < n.length; i += 4) { path.quadraticCurveTo(n[i], -n[i + 1], n[i + 2], -n[i + 3]); x = n[i + 2]; y = n[i + 3]; } }
  }
  return out;
}

export function* buildName(THREE) {
  const pos = [], idx = [];
  let letter = 0;
  for (const word of WORDS) {
    for (const { d } of NAME[word].letters) {
      const rings = contours(THREE, d).map((p) => p.getPoints(5));
      // the largest ring is the outline, the rest are counters
      rings.sort((a, b) => Math.abs(THREE.ShapeUtils.area(b)) - Math.abs(THREE.ShapeUtils.area(a)));
      for (const r of rings) if (r[0].equals(r[r.length - 1])) r.pop();
      const [outer, ...holes] = rings;
      if (THREE.ShapeUtils.isClockWise(outer)) outer.reverse();
      for (const r of holes) if (!THREE.ShapeUtils.isClockWise(r)) r.reverse();
      const base = pos.length / 3;
      for (const p of [outer, ...holes].flat()) pos.push(p.x / 1000, p.y / 1000, letter);
      for (const f of THREE.ShapeUtils.triangulateShape(outer, holes)) idx.push(base + f[0], base + f[1], base + f[2]);
      letter++;
      yield;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
