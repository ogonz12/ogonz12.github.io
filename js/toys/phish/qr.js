// The QR codes in the messages are real ones: point a phone at them and it shows the same address as the game.
// (.example addresses lead nowhere.) One size is enough here: version 3, 29 squares wide, up to 53 letters.

const SIZE = 29, DATA = 55, CHECK = 15, MASK = 2;

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function codewords(text) {
  const bytes = [...new TextEncoder().encode(text)], bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4);
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, DATA * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0; out.length < DATA; pad++) out.push(pad % 2 ? 0x11 : 0xec);
  // check digits: the remainder of a division over GF(256)
  let gen = [1];
  for (let i = 0; i < CHECK; i++) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, k) => { next[k] ^= g; next[k + 1] ^= times(g, EXP[i]); }); gen = next; }
  const rest = [...out, ...new Array(CHECK).fill(0)];
  for (let i = 0; i < DATA; i++) { const f = rest[i]; if (f) gen.forEach((g, k) => { rest[i + k] ^= times(g, f); }); }
  return [...out, ...rest.slice(DATA)];
}

export function qrGrid(address) {
  const text = address.length + 8 <= 53 ? `https://${address}` : address.slice(0, 53);
  const dark = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) dark[y][x] = v; };
  for (const [cx, cy] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d === 4 || d === 2 ? 0 : 1); }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(22 + x, 22 + y, Math.max(Math.abs(x), Math.abs(y)) === 1 ? 0 : 1);
  for (let i = 8; i < SIZE - 8; i++) { set(i, 6, (i + 1) % 2); set(6, i, (i + 1) % 2); }
  // format: correction level L and the mask, with its own check digits
  const word = (1 << 3) | MASK;
  let rest = word << 10;
  for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10);
  const format = ((word << 10) | rest) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const v = (format >> i) & 1;
    if (i < 6) set(8, i, v); else if (i < 8) set(8, i + 1, v); else set(8, SIZE - 15 + i, v);
    if (i < 8) set(SIZE - 1 - i, 8, v); else if (i < 9) set(7, 8, v); else set(14 - i, 8, v);
  }
  set(8, SIZE - 8, 1);
  // the message itself, up and down in columns of two from the lower right
  const bits = codewords(text).flatMap((c) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (c >> i) & 1));
  let n = 0, up = true;
  for (let x = SIZE - 1; x > 0; x -= 2, up = !up) {
    if (x === 6) x--;
    for (let k = 0; k < SIZE; k++) {
      const y = up ? SIZE - 1 - k : k;
      for (const q of [x, x - 1]) if (dark[y][q] === null) dark[y][q] = (bits[n++] ?? 0) ^ (q % 3 === 0 ? 1 : 0);
    }
  }
  return dark;
}

// The same as the outline of an SVG path, one unit per square
export function qrPath(address) {
  let d = '';
  qrGrid(address).forEach((row, y) => { for (let x = 0; x < SIZE; x++) { let n = 0; while (row[x + n]) n++; if (n) { d += `M${x} ${y}h${n}v1h-${n}z`; x += n; } } });
  return d;
}
