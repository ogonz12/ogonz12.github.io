// Hashes guesses by the batch. Whoever makes guesses writes them into rows, one row of 64 bytes each, exactly as the
// hash wants to read them: two bytes per character, a closing 0x80, zeros, and the length in bits. Then scan() hashes
// all rows and says which one has the hash we are looking for.
//
// A guess may have 27 characters at most. That is one block of MD4, and longer than anything on a list.
import { md4 } from './hash.js';

export const ROWS = 256;
export const LONGEST = 27;

const block = new Int32Array(ROWS * 16);
export const units = new Uint16Array(block.buffer); // the same bytes, one character at a time
const used = new Uint8Array(ROWS);                  // how much of each row the guess before has filled

// Closes a row after its characters have been written to units[row * 32], units[row * 32 + 1] and so on.
export function seal(row, length) {
  const start = row * 32;
  units[start + length] = 0x80;
  for (let i = length + 1; i < used[row]; i++) units[start + i] = 0;
  used[row] = length + 1;
  block[row * 16 + 14] = length * 16;
}

const K2 = 0x5a827999, K3 = 0x6ed9eba1; // what MD4 adds in its second and third round
const A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476; // where it starts

// The first row whose guess has the hash `target`, or -1. Looks at rows 0 to n - 1.
//
// Undoing beats doing: the last seven of the 48 steps are taken back once on the target, not done on every guess, and
// then a single number is compared. Two rows are worked on side by side, because a processor can do more than one
// thing at a time if the two do not have to wait for each other.
export function scan(n, target) {
  const w = block;
  const b47 = (target[1] - B) | 0, c46 = (target[2] - C) | 0, d45 = (target[3] - D) | 0, a44 = (target[0] - A) | 0;
  const b43 = (((b47 >>> 15) | (b47 << 17)) - (c46 ^ d45 ^ a44) - K3) | 0;
  const c42 = (((c46 >>> 11) | (c46 << 21)) - (d45 ^ a44 ^ b43) - K3) | 0;
  const d41 = (((d45 >>> 9) | (d45 << 23)) - K3) | 0;
  const a40 = (((a44 >>> 3) | (a44 << 29)) - K3) | 0;
  for (let r = 0; r < n; r += 2) {
    const i = r * 16, j = i + 16;
    let a = A, b = B, c = C, d = D, e = A, f = B, g = C, h = D;
    for (let k = 0; k < 16; k += 4) {
      a = (a + w[i + k] + (d ^ (b & (c ^ d)))) | 0; a = (a << 3) | (a >>> 29);
      e = (e + w[j + k] + (h ^ (f & (g ^ h)))) | 0; e = (e << 3) | (e >>> 29);
      d = (d + w[i + k + 1] + (c ^ (a & (b ^ c)))) | 0; d = (d << 7) | (d >>> 25);
      h = (h + w[j + k + 1] + (g ^ (e & (f ^ g)))) | 0; h = (h << 7) | (h >>> 25);
      c = (c + w[i + k + 2] + (b ^ (d & (a ^ b)))) | 0; c = (c << 11) | (c >>> 21);
      g = (g + w[j + k + 2] + (f ^ (h & (e ^ f)))) | 0; g = (g << 11) | (g >>> 21);
      b = (b + w[i + k + 3] + (a ^ (c & (d ^ a)))) | 0; b = (b << 19) | (b >>> 13);
      f = (f + w[j + k + 3] + (e ^ (g & (h ^ e)))) | 0; f = (f << 19) | (f >>> 13);
    }
    for (let k = 0; k < 4; k++) {
      a = (a + w[i + k] + K2 + ((b & c) | (d & (b | c)))) | 0; a = (a << 3) | (a >>> 29);
      e = (e + w[j + k] + K2 + ((f & g) | (h & (f | g)))) | 0; e = (e << 3) | (e >>> 29);
      d = (d + w[i + k + 4] + K2 + ((a & b) | (c & (a | b)))) | 0; d = (d << 5) | (d >>> 27);
      h = (h + w[j + k + 4] + K2 + ((e & f) | (g & (e | f)))) | 0; h = (h << 5) | (h >>> 27);
      c = (c + w[i + k + 8] + K2 + ((d & a) | (b & (d | a)))) | 0; c = (c << 9) | (c >>> 23);
      g = (g + w[j + k + 8] + K2 + ((h & e) | (f & (h | e)))) | 0; g = (g << 9) | (g >>> 23);
      b = (b + w[i + k + 12] + K2 + ((c & d) | (a & (c | d)))) | 0; b = (b << 13) | (b >>> 19);
      f = (f + w[j + k + 12] + K2 + ((g & h) | (e & (g | h)))) | 0; f = (f << 13) | (f >>> 19);
    }
    for (let k = 0; k < 3; k += 2) {
      a = (a + w[i + k] + K3 + (b ^ c ^ d)) | 0; a = (a << 3) | (a >>> 29);
      e = (e + w[j + k] + K3 + (f ^ g ^ h)) | 0; e = (e << 3) | (e >>> 29);
      d = (d + w[i + k + 8] + K3 + (a ^ b ^ c)) | 0; d = (d << 9) | (d >>> 23);
      h = (h + w[j + k + 8] + K3 + (e ^ f ^ g)) | 0; h = (h << 9) | (h >>> 23);
      c = (c + w[i + k + 4] + K3 + (d ^ a ^ b)) | 0; c = (c << 11) | (c >>> 21);
      g = (g + w[j + k + 4] + K3 + (h ^ e ^ f)) | 0; g = (g << 11) | (g >>> 21);
      b = (b + w[i + k + 12] + K3 + (c ^ d ^ a)) | 0; b = (b << 15) | (b >>> 17);
      f = (f + w[j + k + 12] + K3 + (g ^ h ^ e)) | 0; f = (f << 15) | (f >>> 17);
    }
    a = (a + w[i + 1] + K3 + (b ^ c ^ d)) | 0; a = (a << 3) | (a >>> 29);
    e = (e + w[j + 1] + K3 + (f ^ g ^ h)) | 0; e = (e << 3) | (e >>> 29);
    // What the target asks for at this point. It depends a little on the guess, if that is a long one.
    const ci = (c42 - w[i + 7]) | 0, di = (d41 - (a44 ^ b43 ^ ci) - w[i + 11]) | 0;
    const cj = (c42 - w[j + 7]) | 0, dj = (d41 - (a44 ^ b43 ^ cj) - w[j + 11]) | 0;
    if (((a + w[i + 3] + (b43 ^ ci ^ di)) | 0) === a40 && right(r, target)) return r;
    if (((e + w[j + 3] + (b43 ^ cj ^ dj)) | 0) === a40 && r + 1 < n && right(r + 1, target)) return r + 1;
  }
  return -1;
}

// One matching number in four can be chance. This does the whole hash again, the plain way.
function right(row, target) {
  const length = block[row * 16 + 14] / 16, start = row * 32, bytes = new Uint8Array(length * 2);
  for (let i = 0; i < length; i++) { bytes[i * 2] = units[start + i]; bytes[i * 2 + 1] = units[start + i] >> 8; }
  const hash = md4(bytes);
  return hash[0] === target[0] && hash[1] === target[1] && hash[2] === target[2] && hash[3] === target[3];
}
