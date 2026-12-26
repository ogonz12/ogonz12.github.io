// ChaCha20 as in RFC 8439, the stream cipher in one of the TLS 1.3 suites. Turns bytes into noise, and noise back into the same bytes.
// key: 8 words, nonce: 3 words, bytes: changed in place.
export function chacha20(key, nonce, bytes, counter = 1) {
  const s = new Uint32Array(16), x = new Uint32Array(16), stream = new Uint8Array(x.buffer);
  s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]); s.set(key, 4); s[12] = counter; s.set(nonce, 13);
  const turn = (i, by) => { x[i] = (x[i] << by) | (x[i] >>> (32 - by)); };
  const quarter = (a, b, c, d) => {
    x[a] += x[b]; x[d] ^= x[a]; turn(d, 16); x[c] += x[d]; x[b] ^= x[c]; turn(b, 12);
    x[a] += x[b]; x[d] ^= x[a]; turn(d, 8); x[c] += x[d]; x[b] ^= x[c]; turn(b, 7);
  };
  for (let at = 0; at < bytes.length; at += 64) {
    x.set(s);
    for (let r = 0; r < 10; r++) {
      quarter(0, 4, 8, 12); quarter(1, 5, 9, 13); quarter(2, 6, 10, 14); quarter(3, 7, 11, 15);
      quarter(0, 5, 10, 15); quarter(1, 6, 11, 12); quarter(2, 7, 8, 13); quarter(3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) x[i] += s[i];
    s[12]++;
    for (let i = 0; i < 64 && at + i < bytes.length; i++) bytes[at + i] ^= stream[i];
  }
  return bytes;
}
