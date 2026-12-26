// Commands that look at bytes: base64, xxd, hexdump, od, strings and the checksums.
import { opts, usage, inputs, number, wholeText, wholeBytes, linesOf, toBytes, toText } from './kit.js';
import { FsError } from './fs.js';

/* ---------- letters for bytes ---------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function encode(bytes, alphabet, bits, group) {
  let out = '', acc = 0, n = 0;
  for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= bits) { n -= bits; out += alphabet[(acc >> n) & ((1 << bits) - 1)]; } acc &= (1 << n) - 1; }
  if (n) out += alphabet[(acc << (bits - n)) & ((1 << bits) - 1)];
  while (out.length % group) out += '=';
  return out;
}
export const toB64 = (text) => encode(toBytes(text), B64, 6, 4);
const baseN = (alphabet, bits, group) => async function* (c) {
  const { f, rest } = opts(c, 'dDiw:', { decode: 'd', 'ignore-garbage': 'i', wrap: 'w' });
  if (rest.length > 1) throw usage(c, `${c.name}: extra operand '${rest[1]}'\nTry '${c.name} --help' for more information.`);
  const data = await wholeBytes(c, rest);
  if (c.failed) return 1;
  if (!(f.d || f.D)) {
    const s = encode(data, alphabet, bits, group), w = f.w != null ? number(c, f.w, 'wrap size') : 76;
    yield w ? s.replace(new RegExp(`.{1,${w}}`, 'g'), '$&\n') : s;
    return 0;
  }
  let acc = 0, n = 0, bad = false, seen = 0;
  const out = [];
  const text = toText(data).replace(/\s/g, '');
  for (const ch of text.replace(/=+$/, '')) {
    const v = alphabet.indexOf(ch);
    if (v < 0) { if (f.i) continue; bad = true; break; }
    seen++;
    acc = (acc << bits) | v;
    n += bits;
    if (n >= 8) { n -= 8; out.push((acc >> n) & 255); acc &= (1 << n) - 1; }
  }
  // Real base64 prints what it could read before it complains.
  if (out.length) yield new Uint8Array(out);
  if (bad || (text.length % group !== 0) || (bits === 6 && seen % 4 === 1)) { c.err(`${c.name}: invalid input\n`); return 1; }
  c.box.decoded(toText(new Uint8Array(out)));
  return 0;
};

const hex = (n, w) => n.toString(16).padStart(w, '0');
const seeable = (b) => (b > 31 && b < 127 ? String.fromCharCode(b) : '.');
async function* xxd(c) {
  const { f, rest } = opts(c, 'rpl:s:c:g:ubi', { revert: 'r', plain: 'p', postscript: 'p' });
  if (rest.length > 1) c.fs.walk(c.s.user, c.s.cwd, rest[1]);
  if (f.r) {
    const text = await wholeText(c, rest.slice(0, 1));
    const digits = f.p ? text.replace(/0x|[^0-9a-fA-F]/g, '') : linesOf(text).map((l) => l.replace(/^[0-9a-fA-F]+:\s?/, '').split(/ {2}/)[0]).join('').replace(/[^0-9a-fA-F]/g, '');
    const out = new Uint8Array(digits.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(digits.substr(i * 2, 2), 16);
    yield out;
    return c.failed ? 2 : 0;
  }
  let data = await wholeBytes(c, rest.slice(0, 1));
  if (c.failed) return 2;
  const skip = f.s ? parseInt(f.s) || 0 : 0;
  data = data.slice(skip, f.l != null ? skip + (parseInt(f.l) || 0) : undefined);
  const w = f.c ? Math.min(256, Math.max(1, +f.c || 16)) : f.p ? 30 : c.tty && c.cols < 60 ? 8 : 16;
  for (let i = 0; i < data.length; i += w) {
    await c.breathe();
    const row = [...data.slice(i, i + w)];
    if (f.p) { yield row.map((b) => hex(b, 2)).join('') + '\n'; continue; }
    let h = '';
    for (let k = 0; k < w; k += 2) h += (k < row.length ? hex(row[k], 2) : '  ') + (k + 1 < row.length ? hex(row[k + 1], 2) : '  ') + ' ';
    yield `${hex(skip + i, 8)}: ${h} ${row.map(seeable).join('')}\n`;
  }
  return 0;
}
async function* hexdump(c) {
  const { f, rest } = opts(c, 'Cn:s:v', {});
  let data = await wholeBytes(c, rest);
  if (f.n) data = data.slice(0, +f.n);
  for (let i = 0; i < data.length; i += 16) {
    await c.breathe();
    const row = [...data.slice(i, i + 16)];
    if (f.C) yield `${hex(i, 8)}  ${[0, 8].map((o) => row.slice(o, o + 8).map((b) => hex(b, 2)).join(' ').padEnd(23)).join('  ')}  |${row.map(seeable).join('')}|\n`;
    else { let l = hex(i, 7); for (let k = 0; k < row.length; k += 2) l += ' ' + hex(((row[k + 1] ?? 0) << 8) | row[k], 4); yield l + '\n'; }
  }
  if (data.length) yield hex(data.length, f.C ? 8 : 7) + '\n';
  return c.failed ? 1 : 0;
}
// od -c, od -tx1, od -An -tu1 and the plain octal words
async function* od(c) {
  const { f, rest } = opts(c, 'A:t:cxbdoj:N:w:v', { 'address-radix': 'A', format: 't', 'skip-bytes': 'j', 'read-bytes': 'N' });
  let data = await wholeBytes(c, rest);
  if (c.failed && !data.length) return 1;
  const skip = +(f.j || 0), per = 16;
  data = data.slice(skip, f.N ? skip + +f.N : undefined);
  const spec = f.c ? 'c' : f.b ? 'o1' : f.x ? 'x2' : f.d ? 'u2' : f.t ?? 'o2', m = /^([acdoux])(\d*)(z?)$/.exec(spec);
  if (!m) throw usage(c, `od: invalid type string ‘${spec}’`);
  const kind = m[1], size = kind === 'c' || kind === 'a' ? 1 : +(m[2] || 4), base = { o: 8, x: 16, d: 10, u: 10 }[kind];
  const wide = kind === 'c' || kind === 'a' ? 3 : { x: size * 2, o: [0, 3, 6, 0, 11][size] ?? 22, u: [0, 3, 5, 0, 10][size] ?? 20, d: [0, 4, 6, 0, 11][size] ?? 20 }[kind];
  const ESC = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };
  const cell = (row, i) => {
    if (kind === 'c' || kind === 'a') return (ESC[row[i]] ?? (row[i] > 31 && row[i] < 127 ? String.fromCharCode(row[i]) : row[i].toString(8).padStart(3, '0'))).padStart(3);
    let v = 0n;
    for (let k = size - 1; k >= 0; k--) v = (v << 8n) | BigInt(row[i + k] ?? 0);
    if (kind === 'd') return String(BigInt.asIntN(size * 8, v)).padStart(wide);
    return kind === 'u' ? String(v).padStart(wide) : v.toString(base).padStart(wide, '0');
  };
  const place = (n) => (f.A === 'n' ? '' : f.A === 'x' ? hex(n, 6) : String(f.A === 'd' ? n : n.toString(8)).padStart(7, '0'));
  for (let i = 0; i < data.length; i += per) {
    await c.breathe();
    const row = data.slice(i, i + per), cells = [];
    for (let k = 0; k < row.length; k += size) cells.push(' ' + cell(row, k));
    const text = cells.join('');
    yield place(skip + i) + (m[3] ? text.padEnd((per / size) * (wide + 1)) + `  >${[...row].map(seeable).join('')}<` : text) + '\n';
  }
  if (f.A !== 'n') yield place(skip + data.length) + '\n';
  return c.failed ? 1 : 0;
}
async function* strings(c) {
  const { f, rest } = opts(c, 'n:at:', { bytes: 'n' });
  if (!rest.length && !c.stdin) throw usage(c, 'Usage: strings [option(s)] [file(s)]\n Display printable strings in [file(s)] (stdin by default)');
  const min = f.n ? +f.n : 4;
  for (const p of rest) if (!c.fs.exists(c.s.user, c.s.cwd, p)) { c.err(`strings: '${p}': No such file\n`); return 1; }
  let run = '';
  for (const b of await wholeBytes(c, rest)) {
    if ((b > 31 && b < 127) || b === 9 || b > 159) run += String.fromCharCode(b);
    else { if (run.length >= min) yield toText(Uint8Array.from(run, (x) => x.charCodeAt(0))) + '\n'; run = ''; }
  }
  if (run.length >= min) yield run + '\n';
  return c.failed ? 1 : 0;
}

/* ---------- checksums ---------- */

export const sum = async (algo, bytes) => (algo === 'MD5' ? md5(bytes) : globalThis.crypto?.subtle ? [...new Uint8Array(await crypto.subtle.digest(algo, bytes))].map((x) => hex(x, 2)).join('') : null);
const digest = (algo) => async function* (c) {
  const { f, rest } = opts(c, 'bctw', { check: 'c', binary: 'b', text: 't', warn: 'w' });
  const none = () => { c.err(`${c.name}: this browser keeps its hashing to itself on this page. Try md5sum\n`); return 1; };
  if (f.c) {
    let wrong = 0, seen = 0;
    for await (const { stream } of inputs(c, rest)) {
      for await (const l of stream.lines()) {
        const m = /^\\?([0-9a-fA-F]{32,128}) [ *](.+)$/.exec(l);
        if (!m) continue;
        seen++;
        let h;
        try { h = await sum(algo, toBytes(c.fs.read(c.s.user, c.s.cwd, m[2]))); } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`${c.name}: ${m[2]}: ${e.message}\n`); yield `${m[2]}: FAILED open or read\n`; c.failed = true; continue; }
        if (h == null) return none();
        if (h !== m[1].toLowerCase()) wrong++;
        yield `${m[2]}: ${h === m[1].toLowerCase() ? 'OK' : 'FAILED'}\n`;
      }
    }
    if (!seen) { c.err(`${c.name}: ${rest[0] ?? 'standard input'}: no properly formatted checksum lines found\n`); return 1; }
    if (wrong) c.err(`${c.name}: WARNING: ${wrong} computed checksum${wrong > 1 ? 's' : ''} did NOT match\n`);
    return wrong || c.failed ? 1 : 0;
  }
  for await (const { name, stream } of inputs(c, rest)) {
    const h = await sum(algo, await stream.bytes());
    if (h == null) return none();
    yield `${h}  ${name}\n`;
  }
  return c.failed ? 1 : 0;
};
function md5(bytes) {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const len = bytes.length, words = new Int32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[len >> 2] |= 0x80 << ((len % 4) * 8);
  words[words.length - 2] = len << 3;
  let [a, b, c, d] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let o = 0; o < words.length; o += 16) {
    let [A, B, C, D] = [a, b, c, d];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const F = r === 0 ? (B & C) | (~B & D) : r === 1 ? (D & B) | (~D & C) : r === 2 ? B ^ C ^ D : C ^ (B | ~D);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const x = (A + F + K[i] + words[o + g]) | 0, s = S[r * 4 + (i % 4)];
      [A, D, C, B] = [D, C, B, (B + ((x << s) | (x >>> (32 - s)))) | 0];
    }
    a = (a + A) | 0; b = (b + B) | 0; c = (c + C) | 0; d = (d + D) | 0;
  }
  return [a, b, c, d].map((v) => [0, 8, 16, 24].map((s) => hex((v >>> s) & 255, 2)).join('')).join('');
}

export const BYTES = {
  base64: { run: baseN(B64, 6, 4) }, base32: { run: baseN(B32, 5, 8) }, xxd: { run: xxd }, hexdump: { run: hexdump }, hd: { run: (c) => hexdump({ ...c, args: ['-C', ...c.args] }), hide: true }, od: { run: od }, strings: { run: strings },
  md5sum: { run: digest('MD5') }, sha1sum: { run: digest('SHA-1') }, sha256sum: { run: digest('SHA-256') }, sha512sum: { run: digest('SHA-512') },
};
