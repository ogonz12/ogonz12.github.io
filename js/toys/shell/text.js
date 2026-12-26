// Commands that take text in and give text out. All of them read files or a pipe.
import { opts, usage, ansi, inputs, number, wholeText, wholeBytes, linesOf, stdin, toText, columns, format, strftime, later } from './kit.js';
import { FsError, wildcard, byName, toBytes, glue } from './fs.js';
import { Usage, Stream, quoted } from './bash.js';
import { unescapeC } from './parse.js';
import { compile } from './regex.js';
import { walkTree } from './files.js';
import { plainly } from './pack.js';

const awk = later(() => import('./awk.js'), 'awk');

/* ---------- grep ---------- */

const grep = (preset = {}) => async function* (c) {
  const { f, rest } = opts(c, 'ivnclLoqrRwxEFPGhHse:f:m:A:B:C:aIzby+:!:/:#', { 'ignore-case': 'i', 'invert-match': 'v', 'line-number': 'n', count: 'c', 'files-with-matches': 'l', 'files-without-match': 'L', 'only-matching': 'o', quiet: 'q', silent: 'q', recursive: 'r', 'dereference-recursive': 'r', 'word-regexp': 'w', 'line-regexp': 'x', 'extended-regexp': 'E', 'fixed-strings': 'F', 'perl-regexp': 'P', regexp: 'e', file: 'f', color: null, color: null, include: '+', exclude: '!', 'exclude-dir': '/', 'max-count': 'm', 'after-context': 'A', 'before-context': 'B', context: 'C', 'no-messages': 's', 'no-filename': 'h', 'with-filename': 'H', text: 'a' }, { status: 2, many: 'e' });
  const { fs, s } = c;
  let pattern = f.e;
  if (f.f) pattern = (pattern == null ? '' : pattern + '\n') + toText(fs.read(s.user, s.cwd, f.f)).replace(/\n$/, '');
  pattern ??= rest.shift();
  if (pattern == null) throw new Usage(`Usage: ${c.name} [OPTION]... PATTERNS [FILE]...\nTry '${c.name} --help' for more information.`, 2);
  if (/^\[:\w+:\]$/.test(pattern)) throw new Usage(`${c.name}: character class syntax is [[:space:]], not [:space:]`, 2);
  let re;
  try { re = compile(pattern, { fixed: f.F || preset.F, basic: !(f.E || f.P || preset.E), perl: !!f.P, word: !!f.w, line: !!f.x, icase: !!(f.i || f.y) }); } catch (e) { throw new Usage(`${c.name}: ${f.P ? PCRE[e.message] ?? e.message : /^Unmatched \[/.test(e.message) ? 'Invalid regular expression' : e.message}`, 2); }

  const deep = f.r || f.R, sources = [];
  if (deep) {
    const wants = (name) => (!f['+'] || wildcard(f['+']).test(name)) && !(f['!'] && wildcard(f['!']).test(name));
    const enter = f['/'] == null ? null : (name) => !wildcard(f['/'].replace(/\/$/, '')).test(name);
    for (const p of rest.length ? rest : ['.']) {
      const top = fs.exists(s.user, s.cwd, p);
      if (top?.kids && enter?.(p.replace(/\/$/, '').split('/').pop()) === false) continue;
      if (!top) { if (!f.s) c.err(`${c.name}: ${p}: No such file or directory\n`); c.failed = true; continue; }
      for (const e of walkTree(fs, s.user, top, rest.length ? p : '', enter)) {
        await c.breathe();
        if (e.denied) { fs.refuse(s.user, fs.join(s.cwd, e.path)); if (!f.s) c.err(`${c.name}: ${e.path}: Permission denied\n`); c.failed = true; } else if (e.node.type === 'f' && wants(e.path.split('/').pop())) sources.push(rest.length ? e.path : e.path.slice(1));
      }
    }
  }
  const named = !f.h && (f.H || deep || rest.length > 1);
  const before = +(f.B ?? f.C ?? 0), after = +(f.A ?? f.C ?? 0);
  const paint = (code, x) => (c.tty ? ansi(code, x) : x);
  let any = false;
  const run = async function* (name, stream) {
    let n = 0, count = 0, tail = 0, last = 0;
    const held = [];
    if (preset.z) stream = Stream.of(await plainly(await stream.bytes()));
    // One line of output. mark is ":" for a match and "-" for the lines around it.
    const show = (line, at, mark) => (named ? paint('35', name) + paint('36', mark) : '') + (f.n ? paint('32', String(at)) + paint('36', mark) : '') + line + '\n';
    const light = (line) => { let out = '', at = 0; for (const m of re.all(line)) { out += line.slice(at, m.index) + (m.end > m.index ? ansi('1;33', m.groups[0]) : ''); at = m.end; } return out + line.slice(at); };
    for await (const line of stream.lines()) {
      n++;
      await c.breathe();
      if (n === 1 && /^\x7fELF/.test(line) && !f.a) {
        if ([line, ...linesOf(await stream.text())].some((l) => re.test(l)) !== !!f.v) { any = true; if (f.l) yield name + '\n'; else if (f.c) yield (named ? name + ':' : '') + '1\n'; else if (!f.q) c.err(`${c.name}: ${name}: binary file matches\n`); }
        return;
      }
      if (re.test(line) === !f.v) {
        any = true;
        count++;
        if (f.q || f.l) { if (!f.q) yield paint('35', name) + '\n'; stream.close(); return; }
        if (!f.L && !f.c) {
          if (f.o) { if (!f.v) for (const m of re.all(line)) if (m.end > m.index) yield show(paint('1;33', m.groups[0]), n, ':'); } else {
            if (last && (held[0]?.n ?? n) > last + 1 && (before || after)) yield paint('36', '--') + '\n';
            for (const x of held.splice(0)) yield show(x.line, x.n, '-');
            yield show(c.tty && !f.v ? light(line) : line, n, ':');
            last = n;
            tail = after;
          }
        }
        if (f.m && count >= +f.m) { while (tail-- > 0) { const l = await stream.line(); if (l == null) break; yield show(l, ++n, '-'); } stream.close(); break; }
      } else if (tail > 0) { tail--; yield show(line, n, '-'); last = n; } else if (before) { held.push({ line, n }); if (held.length > before) held.shift(); }
    }
    if (f.c) yield (named ? paint('35', name) + paint('36', ':') : '') + count + '\n';
    if (f.L && !count) yield name + '\n';
  };
  if (deep) {
    for (const p of sources) {
      let data;
      try { data = fs.read(s.user, s.cwd, p); } catch (e) { if (!(e instanceof FsError)) throw e; if (!f.s) c.err(`${c.name}: ${p}: ${e.message}\n`); c.failed = true; continue; }
      yield* run(p, Stream.of(data));
    }
  } else {
    const cc = f.s ? { ...c, err() {} } : c;
    for await (const { name, stream } of inputs(cc, rest)) yield* run(name === '-' ? '(standard input)' : name, stream);
    c.failed ||= cc.failed;
  }
  return c.failed && !(f.q && any) ? 2 : any ? 0 : 1;
};
// How grep -P says it.
const PCRE = { 'Unmatched ( or \\(': 'missing closing parenthesis', 'Unmatched ) or \\)': 'unmatched closing parenthesis', 'Unmatched [, [^, [:, [., or [=': 'missing terminating ] for character class', 'Trailing backslash': '\\ at end of pattern', 'Invalid back reference': 'reference to non-existent subpattern', 'Invalid range end': 'range out of order in character class' };

/* ---------- sed ---------- */

// The script is read once into a flat list of commands. A block or a branch is a jump.
function sedScript(src, wide, oops) {
  let i = 0;
  const cmds = [], blocks = [], labels = {};
  const re = (p, icase) => { try { return p === '' ? null : compile(p, { basic: !wide, icase }); } catch (e) { throw oops(e.message, i); } };
  const until = (sep, what) => {
    let out = '';
    for (;; i++) {
      const ch = src[i];
      if (ch === undefined || (ch === '\n' && what !== 's')) throw oops(what === 'address' ? 'unterminated address regex' : `unterminated \`${what}' command`, i);
      if (ch === sep) { i++; return out; }
      if (ch !== '\\') { out += ch; continue; }
      i++;
      out += src[i] === sep ? (/[.*[\]^$+?(){}|]/.test(sep) ? '\\' + sep : sep) : '\\' + (src[i] ?? '');
    }
  };
  const address = () => {
    if (src[i] === '$') { i++; return { last: true }; }
    const m = /^(\d+)(?:~(\d+))?/.exec(src.slice(i));
    if (m) { i += m[0].length; if (m[0] === '0' && !/^,[/\\]/.test(src.slice(i))) throw oops('invalid usage of line address 0', i); return m[2] ? { from: +m[1], step: +m[2] } : { line: +m[1] }; }
    if (src[i] !== '/' && src[i] !== '\\') return null;
    const sep = src[i] === '\\' ? src[++i] : '/';
    i++;
    const p = until(sep, 'address'), icase = src[i] === 'I';
    if (icase) i++;
    return { re: re(p, icase) };
  };
  const word = () => { const m = /^[^\S\n]*([^\s;}]*)/.exec(src.slice(i)); i += m[0].length; return m[1]; };
  const line = () => { const m = /^[^\S\n]*(?:\\\n)?((?:[^\n\\]|\\[\s\S])*)/.exec(src.slice(i)); i += m[0].length; return m[1].replace(/\\([\s\S])/g, '$1'); };
  for (;;) {
    while (/[\s;]/.test(src[i] ?? '')) i++;
    if (i >= src.length) break;
    if (src[i] === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    const cmd = { a: address() };
    if (cmd.a && src[i] === ',') {
      i++;
      const m = /^\+(\d+)/.exec(src.slice(i));
      if (m) { i += m[0].length; cmd.b = { plus: +m[1] }; } else if (!(cmd.b = address())) throw oops("unexpected `,'", i);
    }
    while (/\s/.test(src[i] ?? '')) i++;
    if (src[i] === '!') { cmd.not = true; i++; while (/\s/.test(src[i] ?? '')) i++; }
    const k = src[i++];
    cmd.k = k;
    if (k === undefined) throw oops('missing command', i - 1);
    if (k === '{') blocks.push(cmd);
    else if (k === '}') { const open = blocks.pop(); if (!open) throw oops("unexpected `}'", i); open.end = cmds.length; continue; } else if (k === ':') { labels[word()] = cmds.length; continue; } else if (k === 's' || k === 'y') {
      const sep = src[i++];
      if (!sep || sep === '\n' || sep === '\\') throw oops(`unterminated \`${k}' command`, i);
      const from = until(sep, k), to = until(sep, k);
      if (k === 'y') {
        const [x, y] = [from, to].map((t) => [...unescapeC(t)]);
        if (x.length !== y.length) throw oops("strings for `y' command are different lengths", i);
        cmd.map = new Map(x.map((ch, n) => [ch, y[n]]));
      } else {
        const flags = /^[gpIiMm\d]*/.exec(src.slice(i))[0];
        i += flags.length;
        if (src[i] === 'w') { i++; cmd.file = line(); }
        if (/[a-zA-Z\d]/.test(src[i] ?? '')) throw oops("unknown option to `s'", i + 1);
        const groups = (wide ? from.replace(/\\./g, '').match(/\(/g) : from.match(/\\\(/g))?.length ?? 0, far = Math.max(0, ...[...to.replace(/\\\\/g, '').matchAll(/\\(\d)/g)].map((m) => +m[1]));
        if (from !== '' && far > groups) throw oops(`invalid reference \\${far} on \`s' command's RHS`, i);
        cmd.re = re(from, /i/i.test(flags));
        cmd.to = to;
        cmd.all = flags.includes('g');
        cmd.nth = +(/\d+/.exec(flags)?.[0] ?? 1);
        cmd.show = flags.includes('p');
      }
    } else if (k === 'a' || k === 'i' || k === 'c') { cmd.text = line(); if (cmd.text === '' && i >= src.length) throw oops('expected \\ after `a\', `c\' or `i\'', i); } else if (k === 'b' || k === 't' || k === 'T') cmd.to = word();
    else if (k === 'q' || k === 'Q') cmd.code = +word() || 0;
    else if (k === 'r' || k === 'w') cmd.file = line();
    else if (!'pPdDnNhHgGxz=l'.includes(k)) throw oops(`unknown command: \`${k}'`, i);
    cmds.push(cmd);
    while (/[^\S\n]/.test(src[i] ?? '')) i++;
    if (i < src.length && !/[\n;}#]/.test(src[i]) && k !== '{') throw oops('extra characters after command', i + 1);
  }
  if (blocks.length) throw oops("unmatched `{'", 0);
  for (const x of cmds) if (/^[btT]$/.test(x.k)) { if (x.to && !(x.to in labels)) throw oops(`can't find label for jump to \`${x.to}'`); x.go = x.to ? labels[x.to] : cmds.length; }
  return cmds;
}

async function* sed(c) {
  const { f, rest } = opts(c, 'nEre:f:i?szul:', { quiet: 'n', silent: 'n', 'regexp-extended': 'E', expression: 'e', file: 'f', 'in-place': 'i', separate: 's', 'null-data': 'z', unbuffered: 'u', debug: null, posix: null }, { many: 'e' });
  const src = f.f ? toText(c.fs.read(c.s.user, c.s.cwd, f.f)) : f.e ?? rest.shift();
  if (src == null) throw usage(c, 'Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...');
  const cmds = sedScript(src, !!(f.E || f.r), (m, at) => new Usage(`sed: -e expression #1, char ${at ?? src.length}: ${m}`));

  // feed() gives the next line, or null at the end. One line is read ahead, because $ means the last one.
  const work = async function* (feed) {
    let hold = '', line = null, ahead = await feed(), i = -1, lastRe = null, swapped = false, status = 0;
    const live = new Map(cmds.filter((x) => x.b && x.a.line === 0).map((x) => [x, null])); // ranges that have started
    const end = () => ahead == null, next = async () => { const l = ahead; ahead = await feed(); i++; return l; };
    const hit = (a) => { if (a.last) return end(); if (a.line != null) return i + 1 === a.line; if (a.step != null) return a.step ? i + 1 >= a.from && (i + 1 - a.from) % a.step === 0 : i + 1 === a.from; lastRe = a.re || lastRe; return lastRe.test(line); };
    const on = (x) => {
      if (!x.a) return true;
      if (!x.b) return hit(x.a);
      if (live.has(x)) { const stop = live.get(x); if (stop != null ? i + 1 >= stop : hit(x.b)) live.delete(x); return stop == null || i + 1 <= stop; }
      if (!hit(x.a)) return false;
      const stop = x.b.plus != null ? i + 1 + x.b.plus : x.b.line ?? null;
      if (stop == null ? !x.b.last || !end() : stop > i + 1) live.set(x, stop);
      return true;
    };
    const say = (t) => t + (feed.open && end() ? '' : f.z ? '\0' : '\n'); // a file without a last line break keeps it that way
    let again = false, quit = false;
    while (!quit && (again || !end())) {
      if (!again) line = await next();
      again = false;
      swapped = false;
      const later = [];
      let gone = false;
      for (let pc = 0; pc < cmds.length; pc++) {
        const x = cmds[pc];
        await c.breathe();
        if (on(x) === !!x.not) { if (x.k === '{') pc = x.end - 1; continue; }
        if (x.k === 'p') yield say(line);
        else if (x.k === 'P') yield line.split('\n')[0] + '\n';
        else if (x.k === 'd') { gone = true; break; } else if (x.k === 'D') { gone = true; if (line.includes('\n')) { line = line.slice(line.indexOf('\n') + 1); again = true; } break; } else if (x.k === 'q') { quit = true; status = x.code; break; } else if (x.k === 'Q') { quit = gone = true; status = x.code; break; } else if (x.k === '=') yield `${i + 1}\n`;
        else if (x.k === 'a') later.push(x.text + '\n');
        else if (x.k === 'i') yield x.text + '\n';
        else if (x.k === 'c') { if (!x.b || x.not || !live.has(x)) yield x.text + '\n'; gone = true; break; } else if (x.k === 'r') { try { later.push(toText(c.fs.read(c.s.user, c.s.cwd, x.file))); } catch { /* sed says nothing about these */ } } else if (x.k === 'w') yield* note(x.file, line);
        else if (x.k === 'n') { if (end()) { quit = true; break; } if (!f.n) yield say(line); line = await next(); } else if (x.k === 'N') { if (end()) { quit = true; break; } line += '\n' + await next(); } else if (x.k === 'h') hold = line;
        else if (x.k === 'H') hold += '\n' + line;
        else if (x.k === 'g') line = hold;
        else if (x.k === 'G') line += '\n' + hold;
        else if (x.k === 'x') [line, hold] = [hold, line];
        else if (x.k === 'z') line = '';
        else if (x.k === 'l') yield line.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n') + '$\n';
        else if (x.k === 'y') line = [...line].map((ch) => x.map.get(ch) ?? ch).join('');
        else if (x.k === 'b' || (x.k === 't' && swapped) || (x.k === 'T' && !swapped)) { swapped = false; pc = x.go - 1; } else if (x.k === 's') {
          lastRe = x.re || lastRe;
          if (!lastRe) throw new Usage('sed: no previous regular expression');
          let out = '', at = 0, n = 0;
          for (const m of lastRe.all(line)) {
            if (++n < x.nth) continue;
            out += line.slice(at, m.index) + replacement(x.to, m.groups);
            at = m.end;
            swapped = true;
            if (!x.all) break;
          }
          if (at || out) line = out + line.slice(at);
          if (n >= x.nth && x.show) yield say(line);
          if (n >= x.nth && x.file) yield* note(x.file, line);
        }
        if (line.length > 256 * 1024) throw new FsError('ENOMEM');
      }
      if (!gone && !f.n) yield say(line);
      for (const t of later) yield t;
    }
    return status;
  };
  // The files that w writes to start empty, as in the real one.
  const { fs, s } = c, note = function* (path, line) { if (path === '/dev/stdout') yield line + '\n'; else if (path !== '/dev/stderr') fs.write(s.user, s.cwd, path, line + '\n', { append: true }); else c.err(line + '\n'); };
  for (const path of new Set(cmds.map((x) => x.k !== 'r' && x.file).filter(Boolean))) if (!/^\/dev\/std/.test(path)) fs.write(s.user, s.cwd, path, '');
  if (f.i != null) {
    for (const p of rest) {
      if (!fs.exists(s.user, s.cwd, p)) { c.err(`sed: can't read ${p}: No such file or directory\n`); c.failed = true; continue; }
      if (fs.exists(s.user, s.cwd, p).type === 'd') { c.err(`sed: couldn't edit ${p}: not a regular file\n`); c.failed = true; continue; }
      let out = '';
      for await (const l of work(feeder(c, [p], f.z))) out += l;
      if (f.i) fs.write(s.user, s.cwd, f.i.includes('*') ? f.i.replaceAll('*', p) : p + f.i, fs.read(s.user, s.cwd, p));
      fs.write(s.user, s.cwd, p, out);
    }
    return c.failed ? 4 : 0;
  }
  let st = 0;
  if (f.s) for (const p of rest.length ? rest : ['-']) st = yield* work(feeder(c, [p], f.z));
  else st = yield* work(feeder(c, rest, f.z));
  return c.failed ? 2 : st;
}
// The lines of all the files, one at a time. open: the last one had no line break.
function feeder(c, files, zero) {
  const cc = { ...c, err: (m) => c.err(m.replace(/^sed: (.*): (No such file or directory|Permission denied)$/m, "sed: can't read $1: $2").replace(/^sed: (.*): Is a directory$/m, "sed: couldn't read $1: Is a directory")) }, all = inputs(cc, files);
  let stream = null, whole = null;
  const feed = async () => {
    if (zero) { // -z: lines end with a zero byte
      if (!whole) { const text = await wholeText(cc, files); whole = text.split('\0'); c.failed ||= cc.failed; if (whole.at(-1) === '') whole.pop(); else feed.last = true; }
      const l = whole.shift() ?? null;
      feed.open = !!feed.last && !whole.length;
      return l;
    }
    for (;;) {
      if (!stream) { const r = await all.next(); if (r.done) { c.failed ||= cc.failed; return null; } stream = r.value.stream; }
      const l = await stream.line();
      if (l != null) { feed.open = stream.open; return l; }
      stream = null;
    }
  };
  return feed;
}
// The right half of s///: & \1 \n and the case switches \U \L \u \l \E
function replacement(to, groups) {
  let mode = '', once = '';
  return to.replace(/\\([\s\S])|&|[^\\&]+/g, (all, k) => {
    if (k && 'ULE'.includes(k)) { mode = k === 'E' ? '' : k; return ''; }
    if (k === 'u' || k === 'l') { once = k; return ''; }
    let t = k === undefined ? (all === '&' ? groups[0] : all) : k === 'n' ? '\n' : k === 't' ? '\t' : /\d/.test(k) ? groups[+k] ?? '' : k;
    if (mode) t = mode === 'U' ? t.toUpperCase() : t.toLowerCase();
    if (once && t) { t = (once === 'u' ? t[0].toUpperCase() : t[0].toLowerCase()) + t.slice(1); once = ''; }
    return t;
  });
}

/* ---------- sort, uniq, cut, tr, wc and friends ---------- */

// -k 2,3nr: from field 2 to field 3, as numbers, largest first
function sortKey(c, spec) {
  const m = /^(\d+)(?:\.(\d+))?([bdfghiMnRrV]*)(?:,(\d+)(?:\.(\d+))?([bdfghiMnRrV]*))?$/.exec(spec);
  if (!m) throw new Usage(`sort: invalid number at field start: invalid count at start of ‘${spec}’`, 2);
  if (m[1] === '0') throw new Usage(`sort: field number is zero: invalid field specification ‘${spec}’`, 2);
  return { from: +m[1], at: +(m[2] || 1), to: +(m[4] || 0), end: +(m[5] || 0), how: m[3] + (m[6] || '') };
}
function pickKey(line, k, sep) {
  const at = []; // where each field starts and ends. Without -t the blanks before a word belong to it
  if (sep != null) { let p = 0; for (const x of line.split(sep)) { at.push([p, p + x.length]); p += x.length + sep.length; } } else for (const m of line.matchAll(/\s*\S+|\s+$/g)) at.push([m.index, m.index + m[0].length]);
  if (!at[k.from - 1]) return '';
  let [from] = at[k.from - 1];
  if (/b/.test(k.how)) while (/\s/.test(line[from] ?? '')) from++;
  const stop = at[k.to - 1];
  return line.slice(from + k.at - 1, !stop ? line.length : k.end ? stop[0] + k.end : stop[1]);
}
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const amount = (v) => +(/^\s*(-?\d*\.?\d*)/.exec(v)[1] || 0) || 0;
const compare = (how) => {
  const by = (fn) => (a, b) => fn(a) - fn(b);
  if (/h/.test(how)) return by((v) => amount(v) * 1024 ** ('KMGTP'.indexOf(/^\s*-?[\d.]+([KMGTP])/i.exec(v)?.[1]?.toUpperCase() ?? '-') + 1));
  if (/n/.test(how)) return by(amount);
  if (/g/.test(how)) return by((v) => parseFloat(v) || 0);
  if (/M/.test(how)) return by((v) => MONTHS.indexOf(v.trim().slice(0, 3).toUpperCase()));
  if (/V/.test(how)) return (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const turn = (v) => { if (/d/.test(how)) v = v.replace(/[^\p{L}\p{N}\s]/gu, ''); return /f/.test(how) ? v.toUpperCase() : v; };
  return (a, b) => byName(turn(a), turn(b));
};
async function* sort(c) {
  const { f, rest } = opts(c, 'rnuk:t:hfbdgiMVRso:cCzS:T:', { reverse: 'r', 'numeric-sort': 'n', unique: 'u', key: 'k', 'human-numeric-sort': 'h', 'ignore-case': 'f', 'random-sort': 'R', 'version-sort': 'V', 'month-sort': 'M', 'field-separator': 't', output: 'o', stable: 's', check: 'c', 'dictionary-order': 'd', 'general-numeric-sort': 'g', 'ignore-leading-blanks': 'b' }, { status: 2, many: 'k' });
  if (f.t != null) { f.t = f.t === '\\0' ? '\0' : f.t; if (f.t === '') throw new Usage('sort: empty tab', 2); if (f.t.length > 1) throw new Usage(`sort: multi-character tab ‘${f.t}’`, 2); }
  const all = [...'nhgMVfdbr'].filter((x) => f[x]).join('');
  const keys = f.k ? f.k.split('\n').map((k) => { const key = sortKey(c, k); if (!key.how) key.how = all; return key; }) : [{ how: all }];
  for (const k of keys) { k.cmp = compare(k.how); k.sign = /r/.test(k.how) ? -1 : 1; }
  let lines;
  try { lines = linesOf(await wholeText({ ...c, err: (m) => c.err(m.replace(/^sort: /, 'sort: cannot read: ')) }, rest)); } finally { /* the first file that cannot be read ends it */ }
  if (rest.some((p) => p !== '-' && !c.fs.exists(c.s.user, c.s.cwd, p))) return 2;
  const rows = lines.map((line) => ({ line, v: keys.map((k) => (k.from ? pickKey(line, k, f.t) : /b/.test(k.how) ? line.trimStart() : line)) }));
  const same = (a, b) => { for (const [i, k] of keys.entries()) { const d = k.cmp(a.v[i], b.v[i]); if (d) return d * k.sign; } return 0; };
  const order = (a, b) => same(a, b) || (f.s || f.u ? 0 : byName(a.line, b.line) * (f.r ? -1 : 1));
  if (f.c || f.C) {
    const at = rows.findIndex((r, i) => i && (f.u ? same(rows[i - 1], r) >= 0 : order(rows[i - 1], r) > 0));
    if (at > 0 && !f.C) c.err(`sort: ${rest[0] ?? '-'}:${at + 1}: disorder: ${rows[at].line}\n`);
    return at > 0 ? 1 : 0;
  }
  if (f.R) for (const r of rows) r.v = [String(Math.random())];
  rows.sort(order);
  lines = rows.filter((r, i) => !f.u || !i || same(rows[i - 1], r)).map((r) => r.line);
  const text = lines.length ? lines.join('\n') + '\n' : '';
  if (f.o) c.fs.write(c.s.user, c.s.cwd, f.o, text); else yield text;
  return 0;
}
async function* uniq(c) {
  const { f, rest } = opts(c, 'cdDuif:s:w:', { count: 'c', repeated: 'd', 'all-repeated': 'D', unique: 'u', 'ignore-case': 'i', 'skip-fields': 'f', 'skip-chars': 's', 'check-chars': 'w' });
  const key = (l) => { let v = f.f ? l.replace(new RegExp(`^(\\s*\\S+){0,${+f.f || 0}}`), '') : l; v = v.slice(+(f.s || 0), f.w ? +(f.s || 0) + +f.w : undefined); return f.i ? v.toLowerCase() : v; };
  let prev = null, n = 0, all = '';
  const out = () => (prev == null || ((f.d || f.D) && n < 2) || (f.u && n > 1) ? '' : f.D ? all : (f.c ? String(n).padStart(7) + ' ' : '') + prev + '\n');
  for await (const { stream } of inputs(c, rest)) {
    for await (const l of stream.lines()) {
      if (prev != null && key(l) === key(prev)) { n++; if (f.D) all += l + '\n'; continue; }
      yield out();
      prev = l;
      all = l + '\n';
      n = 1;
    }
  }
  yield out();
  return c.failed ? 1 : 0;
}
async function* cut(c) {
  const { f, rest } = opts(c, 'd:f:c:b:snO:C', { delimiter: 'd', fields: 'f', characters: 'c', bytes: 'b', 'only-delimited': 's', 'output-delimiter': 'O', complement: 'C' });
  const list = f.f ?? f.c ?? f.b;
  if (list == null) throw usage(c, "cut: you must specify a list of bytes, characters, or fields\nTry 'cut --help' for more information.");
  if (f.d && [...f.d].length !== 1) throw usage(c, "cut: the delimiter must be a single character\nTry 'cut --help' for more information.");
  const ranges = list.split(',').map((r) => { const m = /^(\d*)(-?)(\d*)$/.exec(r); if (!m || !(m[1] || m[3])) throw usage(c, `cut: invalid ${f.f ? 'field' : 'byte, character or field'} list\nTry 'cut --help' for more information.`); return [m[1] ? +m[1] : 1, m[2] ? (m[3] ? +m[3] : Infinity) : +m[1]]; });
  const want = (i) => ranges.some(([a, b]) => i >= a && i <= b) !== !!f.C;
  const d = f.d ?? '\t';
  for await (const { stream } of inputs(c, rest)) {
    for await (const l of stream.lines()) {
      if (f.f != null) { if (!l.includes(d)) { if (!f.s) yield l + '\n'; continue; } yield l.split(d).filter((_, i) => want(i + 1)).join(f.O ?? d) + '\n'; } else yield [...l].filter((_, i) => want(i + 1)).join('') + '\n';
    }
  }
  return c.failed ? 1 : 0;
}
async function* tr(c) {
  const { f, rest } = opts(c, 'dscC', { delete: 'd', 'squeeze-repeats': 's', complement: 'c' });
  if (!rest.length) throw usage(c);
  if (rest.length < 2 && !f.d && !f.s) throw usage(c, `tr: missing operand after ‘${rest[0]}’\nTwo strings must be given when translating.\nTry 'tr --help' for more information.`);
  const CLASS = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digit: '0123456789', space: ' \t\n\r\f\v', alpha: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', alnum: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~' };
  const set = (s) => {
    s = unescapeC(s.replace(/\[:(\w+):\]/g, (all, k) => CLASS[k] ?? all));
    const ch = [...s], out = [];
    for (let i = 0; i < ch.length; i++) {
      if (ch[i + 1] === '-' && ch[i + 2] && ch[i] <= ch[i + 2]) { for (let k = ch[i].codePointAt(0); k <= Math.min(ch[i + 2].codePointAt(0), ch[i].codePointAt(0) + 500); k++) out.push(String.fromCodePoint(k)); i += 2; } else out.push(ch[i]);
    }
    return out;
  };
  const a = set(rest[0]), b = rest[1] != null ? set(rest[1]) : [], comp = f.c || f.C;
  const inA = new Set(a), has = (x) => inA.has(x) !== !!comp, squeeze = new Set(f.d ? b : b.length ? b : a);
  const map = new Map(a.map((x, i) => [x, b[Math.min(i, b.length - 1)]]));
  let last = '';
  for await (const chunk of stdin(c).chunks()) {
    let out = '';
    for (const x of toText(chunk)) {
      let y = x;
      if (f.d) { if (has(x)) continue; } else if (b.length && has(x)) y = comp ? b.at(-1) : map.get(x);
      if (f.s && y === last && (b.length || f.d ? squeeze.has(y) : has(y))) continue;
      out += y;
      last = y;
    }
    yield out;
  }
  return 0;
}
async function* wc(c) {
  const { f, rest } = opts(c, 'lwcmL', { lines: 'l', words: 'w', bytes: 'c', chars: 'm', 'max-line-length': 'L' });
  const pick = f.l || f.w || f.c || f.m || f.L ? f : { l: 1, w: 1, c: 1 };
  const rows = [];
  let known = true;
  // Counted piece by piece, so that it does not matter how much comes. A word or a line may go on in the next piece.
  for await (const { name, stream } of inputs(c, rest)) {
    const r = { name: name === '-' && !rest.length ? '' : name, l: 0, w: 0, c: 0, m: 0, L: 0 }, letters = new TextDecoder();
    let word = false, line = 0;
    for await (const x of stream.chunks()) {
      await c.breathe();
      const text = typeof x === 'string' ? x : letters.decode(x, { stream: true });
      r.c += toBytes(x).length;
      if (!text) continue;
      r.w += (text.match(/\S+/g)?.length ?? 0) - +(word && /\S/.test(text[0]));
      r.m += text.length - (text.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);
      word = /\S/.test(text.at(-1));
      text.split('\n').forEach((l, i) => { if (i) { r.l++; line = 0; } line += l.length; r.L = Math.max(r.L, line); });
    }
    known &&= stream.size != null;
    rows.push(r);
  }
  const total = rows.reduce((n, r) => n + r.c, 0);
  if (rows.length > 1) rows.push(rows.reduce((t, r) => ({ name: 'total', l: t.l + r.l, w: t.w + r.w, c: t.c + r.c, m: t.m + r.m, L: Math.max(t.L, r.L) })));
  const keys = ['l', 'w', 'm', 'c', 'L'].filter((k) => pick[k]);
  const wide = keys.length === 1 && rows.length === 1 ? 0 : Math.max(String(total).length, known ? 0 : 7);
  for (const r of rows) yield keys.map((k) => String(r[k]).padStart(wide)).join(' ') + (r.name ? ` ${r.name}` : '') + '\n';
  return c.failed ? 1 : 0;
}
async function* tee(c) {
  const { f, rest } = opts(c, 'ai', { append: 'a' });
  let st = 0, parts = [], size = 0;
  const write = (p, data, append) => { try { c.fs.write(c.s.user, c.s.cwd, p, data, { append }); return true; } catch (e) { c.err(`tee: ${p}: ${e.message}\n`); st = 1; return false; } };
  let files = rest.filter((p) => write(p, '', !!f.a));
  const save = () => { const data = glue(parts); parts = []; size = 0; files = files.filter((p) => write(p, data, true)); };
  try {
    for await (const chunk of stdin(c).chunks()) { parts.push(chunk); if ((size += chunk.length) > 16384) save(); yield chunk; }
  } finally { save(); }
  return st;
}
const perLine = (fn) => async function* (c) {
  for await (const { stream } of inputs(c, opts(c, '', {}).rest)) for await (const l of stream.lines()) yield fn(l) + (stream.open ? '' : '\n');
  return c.failed ? 1 : 0;
};
async function* tac(c) { for await (const { stream } of inputs(c, c.args)) yield (await stream.text()).match(/[^\n]*\n|[^\n]+$/g)?.reverse().join('') ?? ''; return c.failed ? 1 : 0; }
async function* fold(c) {
  const { f, rest } = opts(c, 'w:s', { width: 'w', spaces: 's' });
  const w = Math.max(1, f.w ? number(c, f.w, 'number of columns') : 80);
  for await (const { stream } of inputs(c, rest)) {
    for await (const l of stream.lines()) {
      const ch = [...l];
      let at = 0, out = '';
      while (ch.length - at > w) {
        const piece = ch.slice(at, at + w), blank = f.s ? piece.findLastIndex((x) => x === ' ' || x === '\t') : -1;
        if (blank >= 0) piece.length = blank + 1;
        out += piece.join('') + '\n';
        at += piece.length;
        if (out.length > 2000) { await c.breathe(); yield out; out = ''; }
      }
      yield out + ch.slice(at).join('') + (stream.open ? '' : '\n');
    }
  }
  return c.failed ? 1 : 0;
}
async function* paste(c) {
  const { f, rest } = opts(c, 'd:sz', { delimiters: 'd', serial: 's' });
  const all = [], files = rest.length ? rest : ['-'], d = [...unescapeC((f.d ?? '\t').replace(/\\0/g, '\x01'))].map((x) => (x === '\x01' ? '' : x));
  let shared = null; // `paste - -` takes turns reading the same input
  for (const p of files) {
    if (p === '-') { all.push(shared ??= linesOf(await stdin(c).text())); continue; }
    all.push(linesOf(await wholeText(c, [p])));
    if (c.failed) return 1;
  }
  const join = (list) => list.reduce((out, x, i) => out + (i ? d[(i - 1) % d.length] ?? '' : '') + x, '') + '\n';
  if (f.s) { for (const l of all) yield join(l.splice(0)); return 0; }
  while (all.some((l) => l.length)) yield join(all.map((l) => l.shift() ?? ''));
  return 0;
}
async function* nl(c) {
  const { f, rest } = opts(c, 'b:w:s:n:v:i:h:f:', { 'body-numbering': 'b', 'number-width': 'w', 'number-separator': 's', 'number-format': 'n', 'starting-line-number': 'v', 'line-increment': 'i' });
  const w = f.w ? number(c, f.w, 'line number field width') : 6, sep = f.s ?? '\t', step = +(f.i ?? 1), all = f.b?.[0] === 'a';
  let n = +(f.v ?? 1);
  for await (const { stream } of inputs(c, rest)) {
    for await (const l of stream.lines()) {
      if (f.b === 'n' || (l === '' && !all)) { yield `${' '.repeat(w + sep.length)}${l}\n`; continue; }
      const t = String(n);
      yield (f.n === 'ln' ? t.padEnd(w) : t.padStart(w, f.n === 'rz' ? '0' : ' ')) + sep + l + '\n';
      n += step;
    }
  }
  return c.failed ? 1 : 0;
}
async function* comm(c) {
  const { f, rest } = opts(c, '123i', {});
  if (rest.length !== 2) throw usage(c, rest.length ? `comm: missing operand after ‘${rest.at(-1)}’\nTry 'comm --help' for more information.` : undefined);
  const [a, b] = [linesOf(await wholeText(c, [rest[0]])), linesOf(await wholeText(c, [rest[1]]))];
  if (c.failed) return 1;
  const tab = { 1: '', 2: f['1'] ? '' : '\t', 3: (f['1'] ? '' : '\t') + (f['2'] ? '' : '\t') }, say = (k, l) => (f[k] ? '' : tab[k] + l + '\n');
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    await c.breathe();
    const d = i >= a.length ? 1 : j >= b.length ? -1 : byName(a[i], b[j]);
    if (d < 0) yield say(1, a[i++]); else if (d > 0) yield say(2, b[j++]); else { yield say(3, a[i++]); j++; }
  }
  return 0;
}
async function* shuf(c) {
  const { f, rest } = opts(c, 'n:i:ero:z', { 'head-count': 'n', 'input-range': 'i', echo: 'e', repeat: 'r' });
  let list;
  if (f.i) { const m = /^(\d+)-(\d+)$/.exec(f.i); if (!m || +m[2] - +m[1] > 1e5) throw usage(c, `shuf: invalid input range: ‘${f.i}’`); list = Array.from({ length: Math.max(0, +m[2] - +m[1] + 1) }, (_, i) => String(+m[1] + i)); } else list = f.e ? rest : linesOf(await wholeText(c, rest));
  if (c.failed) return 1;
  const max = f.n ? number(c, f.n, 'line count') : list.length;
  for (let i = 0; i < max && list.length; i++) { await c.breathe(); const k = Math.floor(Math.random() * list.length); yield (f.r ? list[k] : list.splice(k, 1)[0]) + '\n'; }
  return 0;
}
async function* split(c) {
  const { f, rest } = opts(c, 'l:b:da:n:', { lines: 'l', bytes: 'b', 'numeric-suffixes': 'd', 'suffix-length': 'a' });
  const text = await wholeText(c, rest.slice(0, 1)), size = f.b ? number(c, f.b, 'number of bytes') : 0, each = f.l ? number(c, f.l) : 1000, wide = +(f.a ?? 2);
  if (c.failed) return 1;
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [], parts = [];
  if (size) for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size)); else for (let i = 0; i < lines.length; i += Math.max(1, each)) parts.push(lines.slice(i, i + Math.max(1, each)).join(''));
  if (parts.length > 600) { c.err('split: output file suffixes exhausted\n'); return 1; }
  parts.forEach((p, i) => { let name = ''; for (let k = 0, n = i; k < wide; k++, n = Math.floor(n / (f.d ? 10 : 26))) name = (f.d ? String(n % 10) : String.fromCharCode(97 + (n % 26))) + name; c.fs.write(c.s.user, c.s.cwd, (rest[1] ?? 'x') + name, p); });
  return 0;
}
// expr 1 + 2, expr length word, expr text : pattern
async function* expr(c) {
  const args = [...c.args], bad = (m) => new Usage(`expr: ${m}`, 2);
  if (!args.length) throw usage(c, undefined, 2);
  let i = 0;
  const int = (v) => { if (!/^-?\d+$/.test(v)) throw bad('non-integer argument'); return BigInt(v); };
  const next = () => { if (i >= args.length) throw bad(`syntax error: missing argument after ‘${args.at(-1)}’`); return args[i++]; };
  const atom = () => {
    const a = next();
    if (a === '(') { const v = or(); if (args[i] !== ')') throw bad(i < args.length ? `syntax error: expecting ')' instead of ‘${args[i]}’` : `syntax error: expecting ')' after ‘${args.at(-1)}’`); i++; return v; }
    if (a === 'length' && i < args.length) return String([...atom()].length);
    if (a === 'substr' && i + 2 < args.length) { const t = atom(), from = +atom(), n = +atom(); return from > 0 && n > 0 ? [...t].slice(from - 1, from - 1 + n).join('') : ''; }
    if (a === 'index' && i + 1 < args.length) { const t = [...atom()], set = atom(); return String(t.findIndex((ch) => set.includes(ch)) + 1); }
    if (a === 'match' && i + 1 < args.length) return match(atom(), atom());
    return a;
  };
  const match = (t, p) => { let m; try { m = compile(`^${p.replace(/^\^/, '')}`, { basic: true }).exec(t); } catch (e) { throw bad(e.message); } return m?.groups.length > 1 ? m.groups[1] ?? '' : m ? String([...m.groups[0]].length) : /\\\(/.test(p) ? '' : '0'; };
  const chain = (deeper, ops) => () => { let v = deeper(); while (Object.hasOwn(ops, args[i] ?? '')) v = ops[args[i++]](v, deeper()); return v; };
  const maths = (fn) => (a, b) => String(fn(int(a), int(b))), whole = (fn) => maths((a, b) => { if (!b) throw bad('division by zero'); return fn(a, b); });
  const than = (fn) => (a, b) => (fn(/^-?\d+$/.test(a) && /^-?\d+$/.test(b) ? Number(BigInt(a) - BigInt(b)) : byName(a, b)) ? '1' : '0');
  const colon = chain(atom, { ':': match });
  const mul = chain(colon, { '*': maths((a, b) => a * b), '/': whole((a, b) => a / b), '%': whole((a, b) => a % b) });
  const add = chain(mul, { '+': maths((a, b) => a + b), '-': maths((a, b) => a - b) });
  const cmp = chain(add, { '=': than((d) => d === 0), '==': than((d) => d === 0), '!=': than((d) => d !== 0), '<': than((d) => d < 0), '<=': than((d) => d <= 0), '>': than((d) => d > 0), '>=': than((d) => d >= 0) });
  const none = (v) => v === '' || /^-?0+$/.test(v);
  const and = chain(cmp, { '&': (a, b) => (none(a) || none(b) ? '0' : a) }), or = chain(and, { '|': (a, b) => (none(a) ? (none(b) ? '0' : b) : a) });
  const v = or();
  if (i < args.length) throw bad(`syntax error: unexpected argument ‘${args[i]}’`);
  yield v + '\n';
  return none(v) ? 1 : 0;
}
async function* column(c) {
  const { f, rest } = opts(c, 'ts:', {});
  const lines = linesOf(await wholeText(c, rest));
  if (!f.t) { yield columns(lines, c.cols); return 0; }
  const rows = lines.map((l) => (f.s ? l.split(f.s) : l.trim().split(/\s+/)));
  const w = [];
  for (const r of rows) r.forEach((x, i) => { w[i] = Math.max(w[i] || 0, x.length); });
  for (const r of rows) yield r.map((x, i) => (i < r.length - 1 ? x.padEnd(w[i] + 2) : x)).join('') + '\n';
  return 0;
}

/* ---------- the rest ---------- */

async function* seq(c) {
  const args = [...c.args], f = {}, bad = (m) => usage(c, `seq: ${m}\nTry 'seq --help' for more information.`);
  while (/^-[^\d.]/.test(args[0] ?? '')) { const a = args.shift(); if (a === '--') break; if (/^-[sf]/.test(a)) f[a[1]] = a.slice(2) || (args.shift() ?? ''); else if (a === '-w') f.w = true; else throw bad(`invalid option -- '${a[1]}'`); }
  if (!args.length) throw bad('missing operand');
  if (args.length > 3) throw bad(`extra operand ‘${args[3]}’`);
  for (const a of args) if (a === '' || Number.isNaN(Number(a))) throw bad(`invalid floating point argument: ‘${a}’`);
  const [first, step, last] = args.length === 1 ? ['1', '1', args[0]] : args.length === 2 ? [args[0], '1', args[1]] : args;
  if (!+step) throw bad(`invalid Zero increment value: ‘${step}’`);
  const places = Math.max(...[first, step].map((x) => (x.split('.')[1] || '').length));
  const text = (v) => (f.f ? format(f.f, [v], { once: true }).text : v.toFixed(places));
  const wide = f.w ? Math.max(text(+first).length, text(+last).length) : 0;
  let any = false, out = '';
  for (let i = 0, v = +first; +step > 0 ? v <= +last + 1e-10 : v >= +last - 1e-10; v = +first + ++i * step) {
    const t = text(v);
    out += (any ? f.s ?? '\n' : '') + (t[0] === '-' ? '-' + t.slice(1).padStart(wide - 1, '0') : t.padStart(wide, '0'));
    any = true;
    if (out.length > 2000) { await c.breathe(); yield out; out = ''; }
  }
  if (any) yield out + '\n';
  return 0;
}
async function* yes(c) { const l = (c.args.length ? c.args.join(' ') : 'y') + '\n', many = l.repeat(Math.max(1, Math.min(500, Math.floor(4000 / l.length)))); for (;;) { await c.breathe(); yield many; } }
async function* xargs(c) {
  const { f, rest } = opts(c, '0n:I:rtpd:P:L:s:x', { null: '0', 'max-args': 'n', replace: 'I', 'no-run-if-empty': 'r', delimiter: 'd', 'max-procs': 'P', verbose: 't' }, { stop: true });
  const text = await stdin(c).text();
  let items = [];
  if (f['0'] || f.d) items = text.split(f['0'] ? '\0' : unescapeC(f.d)).filter((x, i, l) => x !== '' || i < l.length - 1);
  else if (f.I) items = linesOf(text).map((l) => l.trim()).filter(Boolean);
  else {
    let word = null, q = '';
    for (let i = 0; i <= text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === undefined || ch === '\n') throw new Usage(`xargs: unmatched ${q === '"' ? 'double' : 'single'} quote; by default quotes are special to xargs unless you use the -0 option`); if (ch === q) q = ''; else word += ch; } else if (ch === undefined || /\s/.test(ch)) { if (word != null) items.push(word); word = null; } else if (ch === '"' || ch === "'") { q = ch; word ??= ''; } else word = (word ?? '') + (ch === '\\' ? text[++i] ?? '' : ch);
    }
  }
  const cmd = rest.length ? rest : ['echo'], cc = { ...c, stdin: Stream.of(), piped: true };
  if (!items.length && (f.r || f.I)) return 0;
  const each = f.I ? 1 : f.n || f.L ? Math.max(1, number(c, f.n || f.L, 'number')) : Math.max(1, items.length);
  let st = 0;
  for (let i = 0; i < Math.max(1, items.length); i += each) {
    await c.breathe();
    const argv = f.I ? cmd.map((w) => w.replaceAll(f.I, items[i])) : [...cmd, ...items.slice(i, i + each)];
    if (f.t) c.err(argv.map(quoted).join(' ') + '\n');
    const r = yield* c.sh.spawn(argv, cc, (name, what) => `xargs: ${name}: ${what}\n`);
    if (r > 125) return r;
    if (r) st = 123;
  }
  return st;
}
async function* diff(c) {
  const { f, rest } = opts(c, 'uqsriwbBU:yNac', { unified: 'u', brief: 'q', 'report-identical-files': 's', recursive: 'r', 'ignore-case': 'i', 'ignore-all-space': 'w', 'ignore-space-change': 'b', 'ignore-blank-lines': 'B', 'side-by-side': 'y', color: null }, { status: 2 });
  if (rest.length < 2) throw new Usage(`diff: missing operand after '${rest[0] ?? 'diff'}'\ndiff: Try 'diff --help' for more information.`, 2);
  if (rest.length > 2) throw new Usage(`diff: extra operand '${rest[2]}'\ndiff: Try 'diff --help' for more information.`, 2);
  const { fs, s } = c, look = (p) => (p === '-' ? null : fs.find(s.user, s.cwd, p).node);
  let st = 0;
  const pair = async function* (p, q, title) {
    let a, b;
    try { [a, b] = [look(p), look(q)]; } catch (e) { if (!(e instanceof FsError)) throw e; for (const x of [p, q]) if (x !== '-' && !fs.exists(s.user, s.cwd, x)) c.err(`diff: ${x}: ${e.message}\n`); st = 2; return; }
    if (a?.type === 'd' && b?.type === 'd') {
      if (!a.kids.size && !b.kids.size) return;
      for (const k of [...new Set([...fs.list(s.user, s.cwd, p), ...fs.list(s.user, s.cwd, q)])].sort(byName)) {
        const x = a.kids.get(k), y = b.kids.get(k);
        if (!x || !y) { yield `Only in ${x ? p : q}: ${k}\n`; st ||= 1; } else if (x.type === 'd' && y.type === 'd' && !f.r) yield `Common subdirectories: ${p}/${k} and ${q}/${k}\n`;
        else yield* pair(`${p}/${k}`, `${q}/${k}`, true);
      }
      return;
    }
    if (a?.type === 'd') p = `${p}/${q.split('/').pop()}`; else if (b?.type === 'd') q = `${q}/${p.split('/').pop()}`;
    const was = c.failed, [t, u] = [await wholeText(c, [p]), await wholeText(c, [q])];
    if (c.failed && !was) { st = 2; return; }
    yield* compareTexts(t, u, p, q, title);
  };
  const same = (l) => { if (f.i) l = l.toLowerCase(); if (f.w) l = l.replace(/\s+/g, ''); else if (f.b) l = l.replace(/\s+/g, ' ').trimEnd(); return l; };
  const compareTexts = async function* (t, u, p, q, title) {
    const [a, b] = [linesOf(t), linesOf(u)], [x, y] = [a.map(same), b.map(same)], cut = [t !== '' && !t.endsWith('\n'), u !== '' && !u.endsWith('\n')];
    if (a.length * b.length > 4e6) { c.err('diff: memory exhausted\n'); st = 2; return; }
    if (cut[0] !== cut[1]) { if (cut[0]) x[x.length - 1] += '\n'; else y[y.length - 1] += '\n'; }
    const edits = changes(x, y).filter((e) => !f.B || [...a.slice(e.a, e.b), ...b.slice(e.c, e.d)].some((l) => l !== ''));
    if (!edits.length) { if (f.s) yield `Files ${p} and ${q} are identical\n`; return; }
    st ||= 1;
    if (f.q) { yield `Files ${p} and ${q} differ\n`; return; }
    if (title) yield `diff ${[...c.args.filter((v) => v[0] === '-'), p, q].join(' ')}\n`;
    const gone = (l) => (c.tty ? ansi('33', l) : l) + '\n', come = (l) => (c.tty ? ansi('36', l) : l) + '\n', NONE = '\\ No newline at end of file\n';
    const old = (mark, i) => gone(mark + a[i]) + (cut[0] && i === a.length - 1 ? NONE : ''), fresh = (mark, i) => come(mark + b[i]) + (cut[1] && i === b.length - 1 ? NONE : '');
    if (f.u || f.U || f.c) {
      const around = +(f.U ?? 3), stamp = (n) => (n === '-' ? strftime('%F %I:%M %p', new Date()) : strftime('%F %I:%M %p', new Date(fs.exists(s.user, s.cwd, n)?.mtime ?? Date.now())));
      yield `--- ${p}\t${stamp(p)}\n+++ ${q}\t${stamp(q)}\n`;
      for (let i = 0; i < edits.length;) {
        let k = i;
        while (edits[k + 1] && edits[k + 1].a - edits[k].b <= around * 2) k++;
        const from = Math.max(0, edits[i].a - around), to = Math.min(a.length, edits[k].b + around), off = edits[i].c - edits[i].a, end = to + edits[k].d - edits[k].b;
        const range = (n, m) => (m - n === 1 ? `${n + 1}` : `${m === n ? n : n + 1},${m - n}`);
        yield (c.tty ? ansi('35', `@@ -${range(from, to)} +${range(from + off, end)} @@`) : `@@ -${range(from, to)} +${range(from + off, end)} @@`) + '\n';
        let at = from;
        for (; i <= k; i++) {
          const e = edits[i];
          while (at < e.a) yield ` ${a[at++]}\n`;
          for (let n = e.a; n < e.b; n++) yield old('-', n);
          for (let n = e.c; n < e.d; n++) yield fresh('+', n);
          at = e.b;
        }
        while (at < to) yield ` ${a[at]}\n` + (cut[0] && at++ === a.length - 1 ? NONE : '');
      }
      return;
    }
    if (f.y) {
      const w = Math.floor((Math.min(c.cols, 130) - 3) / 2), row = (l, m, r) => `${(l ?? '').slice(0, w).padEnd(w)} ${m} ${(r ?? '').slice(0, w)}`.trimEnd() + '\n';
      let i = 0;
      for (const e of [...edits, { a: a.length, b: a.length, c: b.length, d: b.length }]) { for (; i < e.a; i++) yield row(a[i], ' ', b[i + e.c - e.a]); for (let n = 0; n < Math.max(e.b - e.a, e.d - e.c); n++) { const l = a[e.a + n], r = b[e.c + n], [hl, hr] = [e.a + n < e.b, e.c + n < e.d]; yield row(hl ? l : '', hl && hr ? '|' : hl ? '<' : '>', hr ? r : ''); } i = e.b; }
      return;
    }
    const span = (n, m) => (m - n > 1 ? `${n + 1},${m}` : `${m === n ? n : n + 1}`);
    for (const e of edits) {
      const out = e.b > e.a, add = e.d > e.c;
      yield `${span(e.a, e.b)}${out && add ? 'c' : out ? 'd' : 'a'}${span(e.c, e.d)}\n`;
      for (let n = e.a; n < e.b; n++) yield old('< ', n);
      if (out && add) yield '---\n';
      for (let n = e.c; n < e.d; n++) yield fresh('> ', n);
    }
  };
  yield* pair(rest[0], rest[1], false);
  return st;
}
// What has to change to turn a into b: [{ a, b, c, d }], lines a..b become lines c..d.
function changes(x, y) {
  let top = 0;
  while (top < x.length && top < y.length && x[top] === y[top]) top++;
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= top; i--) for (let j = y.length - 1; j >= top; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  for (let i = top, j = top; i < x.length || j < y.length;) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; continue; }
    const e = { a: i, c: j };
    while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) break; if (j >= y.length || (i < x.length && L[i + 1][j] >= L[i][j + 1])) i++; else j++; }
    out.push({ ...e, b: i, d: j });
  }
  return out;
}
async function* cmp(c) {
  const [p, q] = opts(c, 'ls', {}).rest;
  if (!q) throw usage(c, "cmp: missing operand\ncmp: Try 'cmp --help' for more information.");
  const a = await wholeBytes(c, [p]), b = await wholeBytes(c, [q]);
  if (c.failed) return 2;
  for (let i = 0, line = 1; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length || i >= b.length) { c.err(`cmp: EOF on ${i >= a.length ? p : q} after byte ${i}\n`); return 1; }
    if (a[i] !== b[i]) { yield `${p} ${q} differ: byte ${i + 1}, line ${line}\n`; return 1; }
    if (a[i] === 10) line++;
  }
  return 0;
}

export const TEXT = {
  grep: { run: grep() }, egrep: { run: grep({ E: true }) }, fgrep: { run: grep({ F: true }) }, zgrep: { run: grep({ z: true }), hide: true }, sed: { run: sed }, awk: { run: awk }, gawk: { run: awk, hide: true },
  sort: { run: sort }, uniq: { run: uniq }, cut: { run: cut }, tr: { run: tr }, wc: { run: wc }, tee: { run: tee }, tac: { run: tac }, fold: { run: fold }, paste: { run: paste }, column: { run: column },
  rev: { run: perLine((l) => [...l].reverse().join('')) }, nl: { run: nl }, comm: { run: comm }, shuf: { run: shuf }, split: { run: split }, expr: { run: expr },
  seq: { run: seq }, yes: { run: yes }, xargs: { run: xargs }, diff: { run: diff }, cmp: { run: cmp },
};
