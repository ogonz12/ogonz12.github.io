// Small helpers shared by the command files.
import { Stream, Usage, quoted } from './bash.js';
import { toText, toBytes, concat, FsError } from './fs.js';
import { unescapeC } from './parse.js';
import { strip } from './ink.js';

/* ---------- color ---------- */

// Commands color their output with real ANSI codes. The terminal turns them into spans,
// so `echo -e "\e[33mhi"` works too, and pipes get plain text.
export const ansi = (code, s) => `\x1b[${code}m${s}\x1b[0m`;
export const link = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;

/* ---------- options, the way getopt does it ---------- */

// opts(c, 'lan:', { all: 'a', number: 'n' }) -> { f: { l: true, n: '5' }, rest: [...] }
// A colon after a letter means it takes a value. Long names map to a letter.
// many: letters that may be given more than once. Their values are joined with line breaks.
export function opts(c, short, long = {}, { stop = false, status = 1, many = '' } = {}) {
  const f = {}, rest = [];
  const args = [...c.args];
  const keep = (k, v) => { f[k] = many.includes(k) && f[k] != null ? `${f[k]}\n${v}` : v; };
  const oops = (m) => new Usage(`${c.name}: ${m}\nTry '${c.name} --help' for more information.`, status);
  while (args.length) {
    const a = args.shift();
    if (a === '--') { rest.push(...args); break; }
    if (a.startsWith('--') && a.length > 2) {
      const [name, value] = a.slice(2).split(/=(.*)/s);
      const hits = Object.keys(long).filter((k) => k === name || k.startsWith(name));
      const key = long[name] !== undefined ? name : hits.length === 1 ? hits[0] : null;
      if (key == null) throw oops(`unrecognized option '--${name}'`);
      const letter = long[key];
      if (letter == null) continue; // accepted and ignored
      if (short.includes(letter + '?')) { keep(letter, value ?? ''); continue; }
      const v = short.includes(letter + ':') ? value ?? args.shift() : value ?? true;
      if (v == null) throw oops(`option '--${key}' requires an argument`);
      keep(letter, v);
      continue;
    }
    if (a[0] === '-' && a.length > 1) {
      if (/^-\d+$/.test(a) && short.includes('#')) { f.n = a.slice(1); continue; }
      for (let i = 1; i < a.length; i++) {
        const ch = a[i], at = short.indexOf(ch);
        if (at < 0 || ch === ':' || ch === '#' || ch === '?') throw oops(`invalid option -- '${ch}'`);
        if (short[at + 1] === ':') {
          const v = a.slice(i + 1) || args.shift();
          if (v == null) throw oops(`option requires an argument -- '${ch}'`);
          keep(ch, v);
          break;
        }
        if (short[at + 1] === '?') { keep(ch, a.slice(i + 1)); break; } // the value may only be attached, as in -i.bak
        f[ch] = true;
      }
      continue;
    }
    rest.push(a);
    if (stop) { rest.push(...args); break; }
  }
  return { f, rest };
}

export const usage = (c, text, status = 1) => new Usage(text ?? `${c.name}: missing operand\nTry '${c.name} --help' for more information.`, status);
export const number = (c, v, what = 'number of lines') => {
  const m = /^([+-]?\d+)([kKmM]?)$/.exec(String(v));
  if (!m) throw new Usage(`${c.name}: invalid ${what}: ‘${v}’`);
  return +m[1] * ({ k: 1024, m: 1048576 }[m[2].toLowerCase()] || 1);
};

/* ---------- input: files, or whatever comes down the pipe ---------- */

// Reads the keyboard line by line until Ctrl+D, for commands that were given nothing to read.
export function keyboard(c) {
  return new Stream((async function* () {
    for (;;) {
      const line = await c.term.readLine({ prompt: '', sig: c.sig, feed: true });
      if (line == null) return;
      yield line + '\n';
    }
  })());
}
export const stdin = (c) => c.stdin || (c.stdin = keyboard(c));

// Yields { name, stream } for each file, or for stdin. Complaints go to stderr and the loop goes on.
export async function* inputs(c, files, { verb = '' } = {}) {
  if (!files.length) files = ['-'];
  for (const name of files) {
    if (name === '-' || name === '/dev/stdin') { yield { name: '-', stream: stdin(c) }; continue; }
    try {
      yield { name, stream: Stream.file(c.fs.read(c.s.user, c.s.cwd, name, { whole: false })) };
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      c.failed = true;
      c.err(verb === 'open' && e.code !== 'EISDIR' ? `${c.name}: cannot open '${name}' for reading: ${e.message}\n`
        : verb === 'open' ? `${c.name}: error reading '${name}': ${e.message}\n`
          : `${c.name}: ${name}: ${e.message}\n`);
    }
  }
}
export async function wholeText(c, files) {
  let out = '';
  for await (const { stream } of inputs(c, files)) out += await stream.text();
  return out;
}
export async function wholeBytes(c, files) {
  const parts = [];
  for await (const { stream } of inputs(c, files)) parts.push(await stream.bytes());
  return concat(parts);
}
// A program of its own size, only fetched when somebody starts it.
export const later = (load, name) => async function* (c) {
  const mod = await c.until(load().catch(() => null));
  if (!mod) { c.err(`${c.name}: error while loading shared libraries: lib${name}.so.1: cannot open shared object file: No such file or directory\n`); return 127; }
  return yield* mod[name](c);
};
export const linesOf = (text) => { const l = text.split('\n'); if (l.at(-1) === '') l.pop(); return l; };

/* ---------- printf, for the shell and for awk ---------- */

// A number the way printf reads one: 42, 0x2a, 052, 'A. Anything else is worth a complaint.
function whole(v, bad) {
  if (typeof v === 'number') return Number.isFinite(v) ? BigInt(Math.trunc(v)) : 0n;
  const t = String(v).trim();
  if (/^['"]/.test(t)) return BigInt(t.codePointAt(1) ?? 0);
  const m = /^([+-]?)(0[xX][0-9a-fA-F]+|\d+)/.exec(t);
  if (t && m?.[0] !== t) bad.push(v);
  if (!m) return 0n;
  const n = BigInt(/^0[0-7]+$/.test(m[2]) ? '0o' + m[2] : m[2]);
  return m[1] ? BigInt(m[1] + '1') * n : n;
}
const real = (v, bad) => { if (typeof v === 'number') return v; if (/^['"]/.test(v)) return Number(whole(v, bad)); const t = String(v).trim(), n = Number(t || 0); if (Number.isNaN(n)) { bad.push(v); return parseFloat(t) || 0; } return n; };
const power = (s) => s.replace(/e([+-])(\d)$/, (_, sign, d) => `e${sign}0${d}`); // 1e+6 -> 1e+06
const fixed = (n, p) => (n < 1e21 ? n.toFixed(Math.min(100, p)) + '0'.repeat(Math.max(0, p - 100)) : BigInt(n) + (p ? '.' + '0'.repeat(p) : ''));
function general(n, prec, alt) {
  const p = prec === 0 ? 1 : Math.min(100, prec ?? 6);
  if (!Number.isFinite(n) || n === 0) return n === 0 ? '0' : String(n);
  const x = Number(n.toExponential(p - 1).split('e')[1]), small = x < -4 || x >= p;
  const s = small ? n.toExponential(p - 1) : n.toFixed(Math.min(100, p - 1 - x));
  return power(alt || !s.includes('.') ? s : s.replace(/\.?0+(?=e|$)/, ''));
}
// The pattern repeats while there are arguments left. -> { text, bad: [arguments that are no numbers], used: how many it asked for }
export function format(pattern, args, { once = false } = {}) {
  const bad = [];
  let text = '', i = 0, stop = false;
  do {
    const from = i;
    text += pattern.replace(/%(?:%|([-+ 0#']*)(\*|\d+)?(?:\.(\*|\d*))?(?:hh|h|ll|l|L|j|z|t)?([sdifFgGeExXocbqu])|\(([^)]*)\)T)/g, (all, flag, width, prec, k, time) => {
      if (stop) return '';
      if (all === '%%') return '%';
      if (time !== undefined) { const at = args[i++]; return strftime(time || '%X', at == null || +at < 0 ? new Date() : new Date(at * 1000)); }
      if (width === '*') { width = Number(whole(args[i++] ?? 0, bad)); if (width < 0) { flag += '-'; width = -width; } }
      if (prec === '*') prec = args[i++];
      const p = prec == null ? undefined : Math.min(500, Number(prec) || 0), v = args[i++] ?? '';
      let s, sign = '';
      if (k === 's') s = [...String(v)].slice(0, p).join('');
      else if (k === 'b') { const cut = /(?:^|[^\\])(?:\\\\)*\\c/.exec(v); s = unescapeC(cut ? v.slice(0, cut.index + cut[0].length - 2) : v); stop = !!cut; } else if (k === 'q') s = v === '' || /[\x00-\x1f\x7f]/.test(v) ? quoted(v) : v.replace(/[ '"\\|&;()<>!{}*[?\]^$`,]|^[#~]/g, '\\$&');
      else if (k === 'c') s = typeof v === 'number' ? String.fromCodePoint(Math.min(0x10ffff, Math.max(0, Math.trunc(v)))) : [...String(v)][0] ?? '';
      else {
        if (/[fFgGeE]/.test(k)) {
          const n = real(v, bad), a = Math.abs(n);
          s = !Number.isFinite(a) ? (Number.isNaN(a) ? 'nan' : 'inf') : /f/i.test(k) ? fixed(a, p ?? 6) : /e/i.test(k) ? power(a.toExponential(Math.min(100, p ?? 6))) : general(a, p, flag.includes('#'));
          if (n < 0 || Object.is(n, -0)) sign = '-';
        } else {
          const n = whole(v, bad), base = k === 'x' || k === 'X' ? 16 : k === 'o' ? 8 : 10;
          s = (/[di]/.test(k) ? (n < 0n ? -n : n) : BigInt.asUintN(64, n)).toString(base).padStart(p ?? 1, '0');
          if (/[di]/.test(k) && n < 0n) sign = '-';
          if (flag.includes('#') && base !== 10 && n) sign = base === 16 ? '0x' : '0';
        }
        if (/[XGEF]/.test(k)) { s = s.toUpperCase(); sign = sign.toUpperCase(); }
        if (!sign && /[difFgGeE]/.test(k)) sign = flag.includes('+') ? '+' : flag.includes(' ') ? ' ' : '';
      }
      const w = Math.min(2000, +width || 0), len = [...s].length + sign.length;
      if (flag.includes('-')) return sign + s + ' '.repeat(Math.max(0, w - len));
      return flag.includes('0') && !/[sbqc]/.test(k) && !(p != null && /[dioxXu]/.test(k)) ? sign + s.padStart(w - sign.length, '0') : ' '.repeat(Math.max(0, w - len)) + sign + s;
    });
    if (once || stop || i === from) break;
  } while (i < args.length && text.length < 400000);
  return { text, bad, used: i };
}

/* ---------- layout ---------- */

// Down, then across, like ls: as many columns as fit. Items may carry color codes.
export function columns(items, width) {
  const len = items.map((s) => [...strip(s)].length);
  if (!items.length) return '';
  let cols = Math.max(1, Math.min(items.length, Math.floor((width + 2) / 3))), rows, wide;
  for (; ; cols--) {
    rows = Math.ceil(items.length / cols);
    wide = Array(cols).fill(2);
    len.forEach((n, i) => { const k = Math.floor(i / rows); if (n + 2 > wide[k]) wide[k] = n + 2; });
    if (cols === 1 || wide.reduce((a, b) => a + b) - 2 <= width) break;
  }
  let out = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let k = 0; k < cols; k++) {
      const i = k * rows + r;
      if (i >= items.length) break;
      line += items[i] + (i + rows < items.length ? ' '.repeat(wide[k] - len[i]) : '');
    }
    out += line + '\n';
  }
  return out;
}
export const human = (n) => {
  if (n < 1024) return String(n);
  const u = ['K', 'M', 'G'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < 2);
  return (n < 10 ? (Math.ceil(n * 10) / 10).toFixed(1) : Math.ceil(n)) + u[i];
};

/* ---------- time: twelve hours, AM and PM ---------- */

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONGMON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LONGDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const p2 = (n) => String(n).padStart(2, '0');
export function zone(d) {
  const m = /\(([^)]+)\)/.exec(d.toString());
  const short = d.toLocaleTimeString('en-US', { timeZoneName: 'short' }).split(' ').pop();
  return /^[A-Z]{2,5}$/.test(short) ? short : m ? m[1].split(' ').map((w) => w[0]).join('') : 'UTC';
}
export function strftime(fmt, d) {
  const h12 = d.getHours() % 12 || 12, off = -d.getTimezoneOffset();
  const nth = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 1)) / 864e5); // day of the year
  const map = {
    Y: d.getFullYear(), y: p2(d.getFullYear() % 100), m: p2(d.getMonth() + 1), d: p2(d.getDate()), e: String(d.getDate()).padStart(2), H: p2(d.getHours()), I: p2(h12), l: String(h12).padStart(2),
    M: p2(d.getMinutes()), S: p2(d.getSeconds()), p: d.getHours() < 12 ? 'AM' : 'PM', P: d.getHours() < 12 ? 'am' : 'pm', a: DAY[d.getDay()], A: LONGDAY[d.getDay()], b: MON[d.getMonth()], h: MON[d.getMonth()], B: LONGMON[d.getMonth()],
    Z: zone(d), z: (off < 0 ? '-' : '+') + p2(Math.floor(Math.abs(off) / 60)) + p2(Math.abs(off) % 60), s: Math.floor(d / 1000), N: String(d.getMilliseconds()).padStart(3, '0') + '000000',
    n: '\n', t: '\t', '%': '%', j: String(nth + 1).padStart(3, '0'), U: p2(Math.floor((nth + 7 - d.getDay()) / 7)), W: p2(Math.floor((nth + 7 - (d.getDay() + 6) % 7) / 7)), u: d.getDay() || 7, w: d.getDay(), C: Math.floor(d.getFullYear() / 100),
  };
  const both = { F: '%Y-%m-%d', D: '%m/%d/%y', T: '%H:%M:%S', R: '%H:%M', r: '%I:%M:%S %p', c: '%a %b %e %l:%M:%S %p %Y', x: '%m/%d/%Y', X: '%I:%M:%S %p' };
  return fmt.replace(/%[-_0]?([a-zA-Z%])/g, (all, k) => (both[k] ? strftime(both[k], d) : k in map ? (all[1] === '-' ? String(map[k]).replace(/^[0 ](?=.)/, '') : map[k]) : all));
}
// The dates people type: 2024-02-29, 10:30 pm, yesterday, 3 days ago, next friday, @0. NaN when it makes no sense.
const UNIT = { sec: 1e3, second: 1e3, min: 6e4, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, fortnight: 12096e5 };
export function moment(text) {
  const at = /^\s*@(-?\d+(?:\.\d+)?)\s*$/.exec(text), d = new Date();
  if (at) return at[1] * 1000;
  let left = ` ${text.toLowerCase()} `, timed = false;
  const eat = (re, fn) => { left = left.replace(re, (...a) => { fn(...a); return ' '; }); };
  const step = (n, unit) => { if (unit === 'month') d.setMonth(d.getMonth() + n); else if (unit === 'year') d.setFullYear(d.getFullYear() + n); else d.setTime(+d + n * UNIT[unit]); };
  const midnight = () => { if (!timed) d.setHours(0, 0, 0, 0); };
  eat(/(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(am|pm)?/, (_, h, m, s, half) => { timed = true; d.setHours(half ? (h % 12) + (half === 'pm' ? 12 : 0) : h, m, s ?? 0, 0); });
  eat(/(\d{4})-(\d{1,2})-(\d{1,2})t?/, (_, y, m, day) => { midnight(); d.setFullYear(+y, m - 1, +day); });
  eat(/\b(now|today)\b/, () => {});
  eat(/\byesterday\b/, () => step(-1, 'day'));
  eat(/\btomorrow\b/, () => step(1, 'day'));
  eat(/\b(?:(next|last|this)\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/, (_, way, day) => { midnight(); step((DAY.findIndex((x) => x.toLowerCase() === day) - d.getDay() + 7) % 7 - (way === 'last' ? 7 : 0), 'day'); });
  eat(/([+-]?\s*\d+|\bnext|\blast|\ban?)\s*(sec|second|min|minute|hour|day|week|fortnight|month|year)s?\b(\s+ago)?/g, (_, n, unit, ago) => step((/^[+-]?\s*\d/.test(n) ? +n.replace(/\s/g, '') : n === 'last' ? -1 : 1) * (ago ? -1 : 1), unit));
  if (!text.trim()) midnight();
  return left.trim() ? +new Date(text) : +d;
}
export const clock = (d) => strftime('%-I:%M %p', d); // 9:41 PM

/* ---------- typing mistakes ---------- */

// Edit distance where swapping two neighbours counts as one mistake (sl -> ls).
export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
export function closest(word, names) {
  if (word.length > 24) return null; // no command is that long
  const w = word.toLowerCase();
  let best = null, score = Infinity;
  for (const n of names) {
    const s = distance(w, n) + (n[0] === w[0] ? 0 : 0.4);
    if (s < score) { best = n; score = s; }
  }
  return score <= (w.length < 4 ? 1.4 : w.length < 7 ? 2 : 2.6) ? best : null;
}

export { toText, toBytes, strip };
