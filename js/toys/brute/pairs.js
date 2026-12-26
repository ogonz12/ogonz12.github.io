// Two common words glued together, the way people do it: bluehorse, BlueHorse, blue-horse, blue7horse.
import { units, seal } from './batch.js';
import { plain, upper } from './habits.js';
import { wordAt } from './lists.js';

// What stands between them, what stands behind them, how many begin with a capital, and how many words are used: all
// of them for the common ways, only the first few hundred for the others.
const GLUE = [
  ['', '', 0, 1500], ['', '', 2, 1500], ['', '', 1, 1000],
  ...['1', '123', '!', '12', '01', '2024', '2025', '2026'].flatMap((back) => [['', back, 0, 300], ['', back, 2, 300]]),
  ...[' ', '-', '_', '.'].flatMap((glue) => [[glue, '', 0, 500], [glue, '', 2, 500]]),
  ...[...'0123456789'].flatMap((glue) => [[glue, '', 0, 200], [glue, '', 2, 200]]),
];
const NAMES = { ' ': 'a space', '-': 'a dash', _: 'an underscore', '.': 'a dot' };
const code = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function makePairs(words) {
  const { bytes, start, pairs, quiet } = words, text = (k) => wordAt(words, pairs[k]);
  const joints = [];
  let sum = 0;
  for (const [glue, back, big, most] of GLUE) {
    const n = Math.min(most, pairs.length);
    joints.push({ glue, back, big, n, from: sum, between: code(glue), behind: code(back) });
    sum += n * n;
  }
  // Guess number i → how the words are glued, the first word, the second word.
  const parts = (i) => { let j = joints.length - 1; while (joints[j].from > i) j--; const k = i - joints[j].from, { n } = joints[j]; return [joints[j], Math.floor(k / n), k % n]; };
  const capital = (w, yes) => (yes ? w[0].toUpperCase() + w.slice(1) : w);
  const at = (i) => { const [j, a, b] = parts(i); return capital(text(a), j.big > 0) + j.glue + capital(text(b), j.big > 1) + j.back; };
  return {
    count: sum, at,
    // Two small words with nothing between them can make a third one at the seam, and some words are better off alone.
    show(i) { const [j, a, b] = parts(i); return quiet[a] || quiet[b] || (!j.glue && j.big < 2) ? '' : at(i); },
    how(i) {
      const [j, a, b] = parts(i), extra = [];
      if (j.glue) extra.push(`${NAMES[j.glue] ?? 'a ' + j.glue} between them`);
      if (j.big) extra.push(j.big > 1 ? 'capitals' : 'a capital in front');
      if (j.back) extra.push(`${j.back} behind them`);
      return `the words ${text(a)} and ${text(b)}${extra.length ? ` with ${extra.join(' and ')}` : ', one behind the other'}`;
    },
    fill(from, n) {
      for (let row = 0; row < n;) {
        const [j, first, second] = parts(from + row), { between, behind } = j, headA = j.big > 0 ? upper : plain, headB = j.big > 1 ? upper : plain;
        const a = start[pairs[first]], b = start[pairs[first] + 1], stop = Math.min(n, row + j.n - second);
        for (let m = second; row < stop; row++, m++) {
          const c = start[pairs[m]], d = start[pairs[m] + 1];
          let u = row * 32;
          units[u++] = headA[bytes[a]]; for (let p = a + 1; p < b; p++) units[u++] = bytes[p];
          for (let p = 0; p < between.length; p++) units[u++] = between[p];
          units[u++] = headB[bytes[c]]; for (let p = c + 1; p < d; p++) units[u++] = bytes[p];
          for (let p = 0; p < behind.length; p++) units[u++] = behind[p];
          seal(row, u - row * 32);
        }
      }
    },
  };
}
