// Counting: every combination there is, shortest first, like an odometer. The last character turns fastest.
//
// Guess 0 is "a", guess 1 is "b", guess 95 is "aa". CHARS holds the order in which every place turns.
import { units, seal, scan } from './batch.js';

// All 95 characters of an ordinary keyboard: small letters, digits, capitals, the space, then the signs.
export const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
const N = CHARS.length;
const CODES = Uint16Array.from(CHARS, (c) => c.charCodeAt(0));

// FIRST[n] is the number of the first guess with n characters. Up to 8 characters it is exact.
export const FIRST = [0, 0];
for (let n = 2; n <= 42; n++) FIRST[n] = FIRST[n - 1] + N ** (n - 1);

// The guess with this number, as text.
export function countAt(number) {
  let length = 1;
  while (number >= FIRST[length + 1]) length++;
  let left = number - FIRST[length], text = '';
  for (let i = 0; i < length; i++) { text = CHARS[left % N] + text; left = Math.floor(left / N); }
  return text;
}

// The number of this text. Infinity if it has a character that no ordinary keyboard has: counting never gets there.
export function numberOf(text) {
  const places = Array.from(text, (c) => CHARS.indexOf(c));
  return places.includes(-1) ? Infinity : FIRST[places.length] + places.reduce((sum, k) => sum * N + k, 0);
}

export const STEP = N; // guesses are handed out in multiples of this: one whole turn of the last wheel

// 5 and 6 characters are hashed in a faster way than the others, and more than 6 are more work than a few. So counting has
// three speeds, and this says which one it is.
export const wayOf = (length) => (length < 5 ? 0 : length < 7 ? 1 : 2);

const K2 = 0x5a827999, K3 = 0x6ed9eba1;
const A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476;
const wheel = new Uint8Array(9);         // where each wheel stands
const last = new Int32Array(N + 1);      // the hash's third word for every position of the last wheel

// Tries the guesses from number `from` up to, not including, `to`. Both are multiples of STEP.
// Returns the number of the one that has the hash `target`, or -1.
export function countThrough(from, to, target) {
  let length = 1;
  while (from >= FIRST[length + 1]) length++;
  let left = (from - FIRST[length]) / N;
  for (let i = length - 2; i >= 0; i--) { wheel[i] = left % N; left = Math.floor(left / N); }
  for (let at = from; at < to; at += N) {
    if (at >= FIRST[length + 1]) { length++; wheel.fill(0); }
    const hit = wayOf(length) === 1 ? turnFast(length, target) : turn(length, target);
    if (hit >= 0) return at + hit;
    for (let i = length - 2; i >= 0 && ++wheel[i] === N; i--) wheel[i] = 0;
  }
  return -1;
}

// One turn of the last wheel, for the short passwords that are over in no time.
function turn(length, target) {
  for (let row = 0; row < N; row++) {
    const start = row * 32;
    for (let i = 0; i < length - 1; i++) units[start + i] = CODES[wheel[i]];
    units[start + length - 1] = CODES[row];
    seal(row, length);
  }
  return scan(N, target);
}

// The same for 5 and 6 characters, which is where nearly all the time goes. Only the third word of the block changes
// here, so the first two of the 48 steps are done once per turn, and the last fifteen are undone once on the target.
// That leaves 31 steps for a guess, two guesses side by side.
function turnFast(length, target) {
  const w0 = CODES[wheel[0]] | CODES[wheel[1]] << 16, w1 = CODES[wheel[2]] | CODES[wheel[3]] << 16;
  const w3 = length === 6 ? 0x80 : 0, bits = length * 16;
  if (length === 5) for (let i = 0; i < N; i++) last[i] = CODES[i] | 0x80 << 16;
  else for (let i = 0, c = CODES[wheel[4]]; i < N; i++) last[i] = c | CODES[i] << 16;
  last[N] = last[N - 1]; // 95 is odd: the partner of the last one is the last one again

  // Back from the hash to what must stand in the first register after 33 steps.
  let b = (target[1] - B) | 0, c = (target[2] - C) | 0, d = (target[3] - D) | 0, a = (target[0] - A) | 0;
  b = (((b >>> 15) | (b << 17)) - (c ^ d ^ a) - K3) | 0;
  c = (((c >>> 11) | (c << 21)) - (d ^ a ^ b) - K3) | 0;
  d = (((d >>> 9) | (d << 23)) - (a ^ b ^ c) - K3) | 0;
  a = (((a >>> 3) | (a << 29)) - (b ^ c ^ d) - K3 - w3) | 0;
  b = (((b >>> 15) | (b << 17)) - (c ^ d ^ a) - K3) | 0;
  c = (((c >>> 11) | (c << 21)) - (d ^ a ^ b) - K3) | 0;
  d = (((d >>> 9) | (d << 23)) - (a ^ b ^ c) - K3) | 0;
  a = (((a >>> 3) | (a << 29)) - (b ^ c ^ d) - K3 - w1) | 0;
  b = (((b >>> 15) | (b << 17)) - (c ^ d ^ a) - K3 - bits) | 0;
  c = (((c >>> 11) | (c << 21)) - (d ^ a ^ b) - K3) | 0;
  d = (((d >>> 9) | (d << 23)) - (a ^ b ^ c) - K3) | 0;
  const want = (((a >>> 3) | (a << 29)) - (b ^ c ^ d) - K3) | 0;

  let a1 = (A + w0 + (D ^ (B & (C ^ D)))) | 0; a1 = (a1 << 3) | (a1 >>> 29);
  let d1 = (D + w1 + (C ^ (a1 & (B ^ C)))) | 0; d1 = (d1 << 7) | (d1 >>> 25);
  const hit = spin(a1, d1, (C + (B ^ (d1 & (a1 ^ B)))) | 0, (B + w3) | 0, bits, (bits + K2) | 0, (w0 + K2) | 0, (w1 + K2) | 0, (w3 + K2) | 0, (w0 + K3) | 0, want);
  // A matching number is one in four billion by chance: do the whole hash before believing it.
  return hit < 0 ? -1 : turn(length, target);
}

function spin(a1, d1, c1, b1, bits, bits2, w02, w12, w32, w03, want) {
  // Without this the engine carries these as general numbers, and all of it runs a third slower.
  a1 |= 0; d1 |= 0; c1 |= 0; b1 |= 0; bits |= 0; bits2 |= 0; w02 |= 0; w12 |= 0; w32 |= 0; w03 |= 0; want |= 0;
  const table = last;
  for (let i = 0; i < N; i += 2) {
    const m = table[i], n = table[i + 1];
    let a = a1, b = 0, c = 0, d = d1, e = a1, f = 0, g = 0, h = d1, s = 0, t = 0, u = 0, v = 0;
    c = (c1 + m) | 0; c = (c << 11) | (c >>> 21);
    g = (c1 + n) | 0; g = (g << 11) | (g >>> 21);
    b = (b1 + (a ^ (c & (d ^ a)))) | 0; b = (b << 19) | (b >>> 13);
    f = (b1 + (e ^ (g & (h ^ e)))) | 0; f = (f << 19) | (f >>> 13);
    a = (a + (d ^ (b & (c ^ d)))) | 0; a = (a << 3) | (a >>> 29);
    e = (e + (h ^ (f & (g ^ h)))) | 0; e = (e << 3) | (e >>> 29);
    d = (d + (c ^ (a & (b ^ c)))) | 0; d = (d << 7) | (d >>> 25);
    h = (h + (g ^ (e & (f ^ g)))) | 0; h = (h << 7) | (h >>> 25);
    c = (c + (b ^ (d & (a ^ b)))) | 0; c = (c << 11) | (c >>> 21);
    g = (g + (f ^ (h & (e ^ f)))) | 0; g = (g << 11) | (g >>> 21);
    b = (b + (a ^ (c & (d ^ a)))) | 0; b = (b << 19) | (b >>> 13);
    f = (f + (e ^ (g & (h ^ e)))) | 0; f = (f << 19) | (f >>> 13);
    a = (a + (d ^ (b & (c ^ d)))) | 0; a = (a << 3) | (a >>> 29);
    e = (e + (h ^ (f & (g ^ h)))) | 0; e = (e << 3) | (e >>> 29);
    d = (d + (c ^ (a & (b ^ c)))) | 0; d = (d << 7) | (d >>> 25);
    h = (h + (g ^ (e & (f ^ g)))) | 0; h = (h << 7) | (h >>> 25);
    c = (c + (b ^ (d & (a ^ b)))) | 0; c = (c << 11) | (c >>> 21);
    g = (g + (f ^ (h & (e ^ f)))) | 0; g = (g << 11) | (g >>> 21);
    b = (b + (a ^ (c & (d ^ a)))) | 0; b = (b << 19) | (b >>> 13);
    f = (f + (e ^ (g & (h ^ e)))) | 0; f = (f << 19) | (f >>> 13);
    a = (a + (d ^ (b & (c ^ d)))) | 0; a = (a << 3) | (a >>> 29);
    e = (e + (h ^ (f & (g ^ h)))) | 0; e = (e << 3) | (e >>> 29);
    d = (d + (c ^ (a & (b ^ c)))) | 0; d = (d << 7) | (d >>> 25);
    h = (h + (g ^ (e & (f ^ g)))) | 0; h = (h << 7) | (h >>> 25);
    c = (((c + bits) | 0) + (b ^ (d & (a ^ b)))) | 0; c = (c << 11) | (c >>> 21);
    g = (((g + bits) | 0) + (f ^ (h & (e ^ f)))) | 0; g = (g << 11) | (g >>> 21);
    b = (b + (a ^ (c & (d ^ a)))) | 0; b = (b << 19) | (b >>> 13);
    f = (f + (e ^ (g & (h ^ e)))) | 0; f = (f << 19) | (f >>> 13);
    // Second round: the majority of three, with half of the work kept from the step before.
    s = b ^ c; u = (s & (c ^ d)) ^ c; a = (((a + w02) | 0) + u) | 0; a = (a << 3) | (a >>> 29);
    t = f ^ g; v = (t & (g ^ h)) ^ g; e = (((e + w02) | 0) + v) | 0; e = (e << 3) | (e >>> 29);
    u = a ^ b; d = (((d + K2) | 0) + ((u & s) ^ b)) | 0; d = (d << 5) | (d >>> 27);
    v = e ^ f; h = (((h + K2) | 0) + ((v & t) ^ f)) | 0; h = (h << 5) | (h >>> 27);
    s = d ^ a; c = (((c + K2) | 0) + ((s & u) ^ a)) | 0; c = (c << 9) | (c >>> 23);
    t = h ^ e; g = (((g + K2) | 0) + ((t & v) ^ e)) | 0; g = (g << 9) | (g >>> 23);
    u = c ^ d; b = (((b + K2) | 0) + ((u & s) ^ d)) | 0; b = (b << 13) | (b >>> 19);
    v = g ^ h; f = (((f + K2) | 0) + ((v & t) ^ h)) | 0; f = (f << 13) | (f >>> 19);
    s = b ^ c; a = (((a + w12) | 0) + ((s & u) ^ c)) | 0; a = (a << 3) | (a >>> 29);
    t = f ^ g; e = (((e + w12) | 0) + ((t & v) ^ g)) | 0; e = (e << 3) | (e >>> 29);
    u = a ^ b; d = (((d + K2) | 0) + ((u & s) ^ b)) | 0; d = (d << 5) | (d >>> 27);
    v = e ^ f; h = (((h + K2) | 0) + ((v & t) ^ f)) | 0; h = (h << 5) | (h >>> 27);
    s = d ^ a; c = (((c + K2) | 0) + ((s & u) ^ a)) | 0; c = (c << 9) | (c >>> 23);
    t = h ^ e; g = (((g + K2) | 0) + ((t & v) ^ e)) | 0; g = (g << 9) | (g >>> 23);
    u = c ^ d; b = (((b + K2) | 0) + ((u & s) ^ d)) | 0; b = (b << 13) | (b >>> 19);
    v = g ^ h; f = (((f + K2) | 0) + ((v & t) ^ h)) | 0; f = (f << 13) | (f >>> 19);
    s = b ^ c; a = (((((a + m) | 0) + K2) | 0) + ((s & u) ^ c)) | 0; a = (a << 3) | (a >>> 29);
    t = f ^ g; e = (((((e + n) | 0) + K2) | 0) + ((t & v) ^ g)) | 0; e = (e << 3) | (e >>> 29);
    u = a ^ b; d = (((d + K2) | 0) + ((u & s) ^ b)) | 0; d = (d << 5) | (d >>> 27);
    v = e ^ f; h = (((h + K2) | 0) + ((v & t) ^ f)) | 0; h = (h << 5) | (h >>> 27);
    s = d ^ a; c = (((c + K2) | 0) + ((s & u) ^ a)) | 0; c = (c << 9) | (c >>> 23);
    t = h ^ e; g = (((g + K2) | 0) + ((t & v) ^ e)) | 0; g = (g << 9) | (g >>> 23);
    u = c ^ d; b = (((b + bits2) | 0) + ((u & s) ^ d)) | 0; b = (b << 13) | (b >>> 19);
    v = g ^ h; f = (((f + bits2) | 0) + ((v & t) ^ h)) | 0; f = (f << 13) | (f >>> 19);
    s = b ^ c; a = (((a + w32) | 0) + ((s & u) ^ c)) | 0; a = (a << 3) | (a >>> 29);
    t = f ^ g; e = (((e + w32) | 0) + ((t & v) ^ g)) | 0; e = (e << 3) | (e >>> 29);
    u = a ^ b; d = (((d + K2) | 0) + ((u & s) ^ b)) | 0; d = (d << 5) | (d >>> 27);
    v = e ^ f; h = (((h + K2) | 0) + ((v & t) ^ f)) | 0; h = (h << 5) | (h >>> 27);
    s = d ^ a; c = (((c + K2) | 0) + ((s & u) ^ a)) | 0; c = (c << 9) | (c >>> 23);
    t = h ^ e; g = (((g + K2) | 0) + ((t & v) ^ e)) | 0; g = (g << 9) | (g >>> 23);
    u = c ^ d; b = (((b + K2) | 0) + ((u & s) ^ d)) | 0; b = (b << 13) | (b >>> 19);
    v = g ^ h; f = (((f + K2) | 0) + ((v & t) ^ h)) | 0; f = (f << 13) | (f >>> 19);
    // One step into the third round, and the guess is out unless this fits.
    a = (((a + w03) | 0) + (b ^ c ^ d)) | 0; a = (a << 3) | (a >>> 29);
    e = (((e + w03) | 0) + (f ^ g ^ h)) | 0; e = (e << 3) | (e >>> 29);
    if (((a + m) | 0) === want || ((e + n) | 0) === want) return i;
  }
  return -1;
}
