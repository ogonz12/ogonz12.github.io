// The NT hash: how Windows keeps a password. MD4 of the text in UTF-16, one round of it, no salt.
// That makes it a real example of a fast hash, and the reason a stolen list of them is worth stealing.
//
// This is the plain, readable version. It is what a typed password goes through, and every hit the fast code
// reports is checked against it.

const F = (b, c, d) => (b & c) | (~b & d);
const G = (b, c, d) => (b & c) | (b & d) | (c & d);
const H = (b, c, d) => b ^ c ^ d;

export const START = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const ROUNDS = [
  { mix: F, add: 0, turn: [3, 7, 11, 19], order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
  { mix: G, add: 0x5a827999, turn: [3, 5, 9, 13], order: [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15] },
  { mix: H, add: 0x6ed9eba1, turn: [3, 9, 11, 15], order: [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15] },
];

// MD4 of an array of bytes, as four 32-bit numbers.
export function md4(bytes) {
  const n = bytes.length, words = new Int32Array((((n + 8) >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << ((i & 3) * 8);
  words[n >> 2] |= 0x80 << ((n & 3) * 8);
  words[words.length - 2] = n * 8;
  let [a, b, c, d] = START.map((x) => x | 0);
  for (let at = 0; at < words.length; at += 16) {
    const before = [a, b, c, d];
    for (const { mix, add, turn, order } of ROUNDS) {
      for (let i = 0; i < 16; i++) {
        const x = (a + mix(b, c, d) + words[at + order[i]] + add) | 0, s = turn[i & 3];
        a = d; d = c; c = b; b = (x << s) | (x >>> (32 - s));
      }
    }
    a = (a + before[0]) | 0; b = (b + before[1]) | 0; c = (c + before[2]) | 0; d = (d + before[3]) | 0;
  }
  return Int32Array.of(a, b, c, d);
}

export function ntHash(text) {
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); bytes[i * 2] = c; bytes[i * 2 + 1] = c >> 8; }
  return md4(bytes);
}

// Four 32-bit numbers as the 32 characters everybody knows.
export function hex(hash) {
  let out = '';
  for (const x of hash) for (let k = 0; k < 4; k++) out += ((x >>> (k * 8)) & 255).toString(16).padStart(2, '0');
  return out;
}

export const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
