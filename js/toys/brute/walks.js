// Walks across the keyboard: rows, columns, zigzags, the number pad. Nobody has to remember them, the fingers do.
//
// They are made, not listed. The families were chosen by looking at which walks turn up among 100,000 leaked passwords.
// walks() → { all, short }: all of them, and how many at the beginning are short ones with letters. People put a
// number behind those.

const SIGNS = Object.fromEntries([...'1234567890'].map((c, i) => [c, '!@#$%^&*()'[i]]));
const shifted = (s) => [...s].map((c) => SIGNS[c] ?? c.toUpperCase()).join('');
const back = (s) => [...s].reverse().join('');
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function walks() {
  const all = new Set(), add = (w) => { if (w.length > 3 && w.length < 25) all.add(w); };

  // The rows, whole or in part, there and back, once or twice.
  for (const row of ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'qwertzuiop', 'azertyuiop']) {
    for (let n = row.length; n > 2; n--) for (let i = 0; i + n <= row.length; i++) {
      const piece = row.slice(i, i + n);
      for (const w of [piece, back(piece)]) { add(w); add(cap(w)); add(shifted(w)); add(w + w); }
      add(piece + back(piece)); add(piece + piece + piece);
    }
  }

  // The columns, down or up, with and without shift.
  const ways = [() => false, () => true, (i) => i % 2 === 1, (i) => i % 2 === 0];
  for (const columns of [['1qaz', '2wsx', '3edc', '4rfv', '5tgb', '6yhn', '7ujm'], ['qaz', 'wsx', 'edc', 'rfv', 'tgb', 'yhn', 'ujm']]) {
    for (let n = 4; n > 0; n--) for (let i = 0; i + n <= columns.length; i++) {
      const part = columns.slice(i, i + n);
      for (const order of [part, [...part].reverse()]) for (const up of ways) for (const shift of ways) add(order.map((c, k) => { const w = up(k) ? back(c) : c; return shift(k) ? shifted(w) : w; }).join(''));
    }
  }

  // Zigzags between two rows: 1q2w3e4r.
  const rows = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  for (const [a, b] of [[0, 1], [1, 0], [1, 2], [2, 1], [2, 3], [3, 2], [0, 2]]) for (let n = 2; n <= 10; n++) {
    const w = [...rows[a].slice(0, n)].map((c, i) => c + (rows[b][i] ?? '')).join('');
    for (const x of [w, w.slice(0, -1), back(w), cap(w), shifted(w)]) add(x);
  }
  for (const [a, b] of [['1234567890', '0987654321'], ['qwertyuiop', 'poiuytrewq']]) for (let n = 2; n <= 5; n++) add([...a.slice(0, n)].map((c, i) => c + b[i]).join(''));

  // Two or three pieces, one after the other.
  const pieces = ['1234', 'qwer', 'asdf', 'zxcv', '123', 'qwe', 'asd', 'zxc', '12345', 'qwert', 'asdfg', 'zxcvb', '123456', 'qwerty', 'asdfgh', 'zxcvbn', '321', '4321', 'qaz', 'wsx', 'edc'];
  for (const a of pieces) for (const b of pieces) {
    for (const w of [a + b, shifted(a) + b, a + shifted(b)]) { add(w); add(cap(w)); }
    if (a.length === b.length && a.length < 5) for (const c of pieces) if (c.length === a.length) { add(a + b + c); add(a + b + shifted(c)); }
  }

  // The number pad.
  const lines = ['147', '258', '369', '741', '852', '963', '159', '357', '753', '951', '123', '456', '789', '987', '654', '321', '0'];
  for (const a of lines) for (const b of lines) { add(a + b); for (const c of lines) add(a + b + c); }

  // The same two or three keys again and again: 121212, qwqwqw.
  for (const a of '0123456789') for (const b of '0123456789') for (let n = 2; n < 5; n++) add((a + b).repeat(n));
  for (const a of ['qw', 'as', 'zx', 'er', 'df', 'op', 'kl', 'ui', '1q', 'q1', 'a1', '1a', '2w', 'ty']) for (let n = 2; n < 5; n++) add(a.repeat(n));
  for (const c of '0123456789abcdefghijklmnopqrstuvwxyz') for (let n = 4; n < 13; n++) add(c.repeat(n));

  // Counting with one letter before or behind it: a123456.
  for (let n = 3; n < 11; n++) for (const c of 'abcdefghijklmnopqrstuvwxyz') { const w = '1234567890'.slice(0, n); add(c + w); add(w + c); add(c.toUpperCase() + w); add(w + c.toUpperCase()); }
  const list = [...all], isShort = (w) => w.length < 9 && /[a-z]/i.test(w), few = list.filter(isShort);
  return { all: [...few, ...list.filter((w) => !isShort(w))], short: few.length };
}
