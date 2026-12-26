// The commands that live inside the shell itself: variables, options, tests, loops, jobs and aliases.
import { opts, format, toText, linesOf } from './kit.js';
import { FsError, byName } from './fs.js';
import { Usage, Exit, Unwind, BashError, cut, quoted, setting } from './bash.js';
import { unescapeC } from './parse.js';
import { symbolic } from './files.js';
import { UNARY, BINARY, counts } from './tests.js';

const NAME = /^[A-Za-z_]\w*$/;
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until', 'do', 'done', 'in', 'function', 'time', '{', '}', '!', '[[', ']]']);
const say = (c, m) => c.err(`${c.sh.sign(c.s)}${c.name}: ${m}\n`);
const status = (c, v, other) => { if (v == null) return other; if (!/^-?\d+$/.test(v)) { say(c, `${v}: numeric argument required`); return 2; } return ((+v % 256) + 256) % 256; };
const steady = (n) => async function* () { return n; };

/* ---------- where am I, and saying things ---------- */

async function* cd(c) {
  const { s, fs } = c, args = c.args.filter((a) => !/^-[PLe-]$/.test(a));
  let real; // -P: the place behind the links
  if (args.length > 1) { say(c, 'too many arguments'); return 1; }
  if (/^-./.test(args[0] ?? '')) { say(c, `${args[0]}: invalid option\ncd: usage: cd [-L|[-P [-e]] [-@]] [dir]`); return 2; }
  const back = args[0] === '-', to = back ? s.oldpwd : args[0] ?? s.vars.HOME;
  if (to === undefined) { say(c, 'HOME not set'); return 1; }
  try {
    const { node, path } = fs.find(s.user, s.cwd, to || '.');
    if (c.args.includes('-P')) real = path;
    if (node.type !== 'd') throw new FsError('ENOTDIR');
    if (!fs.can(s.user, node, 1)) throw fs.refuse(s.user, path);
  } catch (e) { if (!(e instanceof FsError)) throw e; say(c, `${to}: ${e.message}`); return 1; }
  s.oldpwd = s.cwd;
  s.cwd = real ?? fs.join(s.cwd, to || '.');
  c.box.went(s);
  if (back) yield s.cwd + '\n';
  return 0;
}
// pushd, popd and dirs: a pile of folders to come back to.
async function* stack(c) {
  const { s, fs } = c, pile = s.pile ??= [];
  if (c.name === 'pushd') {
    if (!c.args.length && !pile.length) { say(c, 'no other directory'); return 1; }
    const was = s.cwd, st = yield* cd({ ...c, args: [c.args[0] ?? pile.shift()] });
    if (st) return st;
    pile.unshift(was);
  } else if (c.name === 'popd') {
    if (!pile.length) { say(c, 'directory stack empty'); return 1; }
    const st = yield* cd({ ...c, args: [pile.shift()] });
    if (st) return st;
  }
  yield [s.cwd, ...pile].map((p) => fs.join('/', p).replace(new RegExp(`^${s.user.home}(?=/|$)`), '~')).join(' ') + '\n';
  return 0;
}
export async function* pwd(c) {
  const { s, fs } = c, real = c.args.includes('-P') && fs.exists(s.user, '/', s.cwd) && fs.walk(s.user, '/', s.cwd).path;
  yield (real || s.cwd) + '\n';
  return 0;
}
export async function* echo(c) {
  const args = [...c.args];
  let line = true, esc = c.s.shell === 'sh';
  while (/^-[neE]+$/.test(args[0] ?? '')) for (const ch of args.shift().slice(1)) if (ch === 'n') line = false; else esc = ch === 'e';
  let out = args.join(' ');
  if (esc) { const end = /(?:^|[^\\])(?:\\\\)*\\c/.exec(out); if (end) { out = out.slice(0, end.index + end[0].length - 2); line = false; } out = unescapeC(out); }
  yield out + (line ? '\n' : '');
  return 0;
}
export async function* printf(c) {
  const args = [...c.args];
  let name = null;
  if (args[0] === '-v') { args.shift(); name = args.shift(); }
  if (args[0] === '--') args.shift();
  if (!args.length) throw new Usage(`${c.name}: usage: printf [-v var] format [arguments]`, 2);
  const odd = /%[-+ 0#']*(?:\*|\d*)(?:\.(?:\*|\d*))?([^\s\d%sdifFgGeExXocbquhljzt(*.'#+ -])/.exec(args[0].replaceAll('%%', ''));
  const { text, bad } = format(unescapeC(odd ? args[0].slice(0, args[0].indexOf(odd[0])) : args[0]), args.slice(1), { once: !!odd });
  if (name) c.s.vars[name] = text; else if (text) yield text;
  for (const v of bad) say(c, `${v}: invalid number`);
  if (odd) say(c, `\`${odd[1]}': invalid format character`);
  return bad.length || odd ? 1 : 0;
}

/* ---------- test and [ ---------- */

export async function* test(c) {
  const args = [...c.args];
  const oops = (m) => new Usage(`${c.sh.sign(c.s)}${c.name}: ${m}`, 2);
  if (c.name === '[' && args.pop() !== ']') throw oops("missing `]'");
  const whole = (v) => { if (!/^\s*[+-]?\d+\s*$/.test(v)) throw oops(`${v}: integer expression expected`); return Number(v); };
  const two = (a, op, b) => (counts(op) ? BINARY[op](whole(a), whole(b)) : BINARY[op](a, b, c));
  // Up to four words the meaning follows from their number. That is why [ -n ] is true.
  const few = (e) => {
    if (e.length < 2) return !!e[0];
    if (e.length === 2) { if (e[0] === '!') return !e[1]; if (UNARY[e[0]]) return UNARY[e[0]](e[1], c); throw oops(`${e[0]}: unary operator expected`); }
    if (e.length === 3) { if (BINARY[e[1]]) return two(...e); if (e[1] === '-a') return !!(e[0] && e[2]); if (e[1] === '-o') return !!(e[0] || e[2]); if (e[0] === '!') return !few(e.slice(1)); if (e[0] === '(' && e[2] === ')') return !!e[1]; throw oops(`${e[1]}: binary operator expected`); }
    return null;
  };
  const many = (e) => {
    let i = 0;
    const or = () => { let a = and(); while (e[i] === '-o') { i++; const b = and(); a ||= b; } return a; };
    const and = () => { let a = not(); while (e[i] === '-a') { i++; const b = not(); a &&= b; } return a; };
    const not = () => {
      if (e[i] === '!') { i++; return !not(); }
      if (e[i] === '(') { i++; const a = or(); if (e[i++] !== ')') throw oops("`)' expected"); return a; }
      if (BINARY[e[i + 1]] && i + 2 < e.length) { i += 3; return two(e[i - 3], e[i - 2], e[i - 1]); }
      if (UNARY[e[i]] && i + 1 < e.length) { i += 2; return UNARY[e[i - 2]](e[i - 1], c); }
      if (i >= e.length) throw oops('argument expected');
      return !!e[i++];
    };
    const v = or();
    if (i < e.length) throw oops('too many arguments');
    return v;
  };
  return (few(args) ?? many(args)) ? 0 : 1;
}

/* ---------- variables ---------- */

const flagsOf = (s, k) => (Array.isArray(s.vars[k]) ? 'a' : s.vars[k] instanceof Map ? 'A' : '') + (s.fixed.has(k) ? 'r' : '') + (s.exported.has(k) ? 'x' : '');
const declared = (s, k) => `declare -${flagsOf(s, k) || '-'} ${k}${s.vars[k] === undefined ? '' : `=${typeof s.vars[k] === 'object' ? setting(s.vars[k]) : `"${String(s.vars[k]).replace(/[\\"$`]/g, '\\$&')}"`}`}\n`;

async function* declare(c) {
  const { s, sh, name } = c, on = new Set(name === 'export' ? 'x' : name === 'readonly' ? 'r' : ''), off = new Set(), names = [];
  if (name === 'local' && !s.frames.length) { say(c, 'can only be used in a function'); return 1; }
  for (const a of c.args) if (/^[-+][a-zA-Z]+$/.test(a) && !names.length) for (const ch of a.slice(1)) (a[0] === '-' ? on : off).add(ch); else if (a !== '--') names.push(a);
  if (name === 'export' && on.delete('n')) { on.delete('x'); off.add('x'); }
  const sets = c.sets ?? [];
  if (on.has('f') || on.has('F')) {
    for (const k of names.length ? names : Object.keys(s.funcs).sort(byName)) { if (!Object.hasOwn(s.funcs, k)) return 1; yield on.has('F') ? (names.length ? '' : 'declare -f ') + k + '\n' : s.funcs[k].text + '\n'; }
    return 0;
  }
  if (!names.length && !sets.length) {
    const want = { export: 'x', readonly: 'r' }[name] ?? ['x', 'r', 'a', 'A'].find((x) => on.has(x));
    for (const k of (name === 'local' ? [...s.frames.at(-1).keys()] : Object.keys(s.vars)).sort(byName)) if (!want || flagsOf(s, k).includes(want)) yield want || on.has('p') ? declared(s, k) : `${k}=${setting(s.vars[k])}\n`;
    return 0;
  }
  let st = 0;
  if (on.has('p')) { for (const k of names) if (s.vars[k] === undefined) { say(c, `${k}: not found`); st = 1; } else yield declared(s, k); return st; }

  // Inside a function these make a variable of its own, and the old one comes back afterwards.
  const cover = (k) => { const f = /^(local|declare|typeset)$/.test(name) && !on.has('g') && s.frames.at(-1); if (f && !f.has(k)) { f.set(k, s.vars[k]); delete s.vars[k]; } };
  const mark = (k) => {
    if (on.has('A') && !(s.vars[k] instanceof Map)) s.vars[k] = new Map();
    if (on.has('a') && !Array.isArray(s.vars[k])) s.vars[k] = s.vars[k] == null ? [] : [s.vars[k]];
  };
  const finish = (k) => {
    if (typeof s.vars[k] === 'string') { if (on.has('i')) s.vars[k] = String(sh.arith(s.vars[k], s)); if (on.has('u')) s.vars[k] = s.vars[k].toUpperCase(); if (on.has('l')) s.vars[k] = s.vars[k].toLowerCase(); }
    if (on.has('r')) s.fixed.add(k);
    if (on.has('x')) s.exported.add(k);
    if (off.has('x')) s.exported.delete(k);
    if (off.has('r')) { say(c, `${k}: readonly variable`); st = 1; }
  };
  for (const a of names) {
    const [k, v] = a.split(/=(.*)/s);
    if (!NAME.test(k)) { say(c, `\`${a}': not a valid identifier`); st = 1; continue; }
    if (v !== undefined && s.fixed.has(k)) throw new BashError(`${k}: readonly variable`);
    cover(k);
    mark(k);
    if (v !== undefined) s.vars[k] = v;
    finish(k);
  }
  for (const a of sets) {
    const v = a.word && !a.index && !a.add ? await sh.text(a.word, c) : null; // local x=$x reads the outer x first
    if (s.fixed.has(a.name)) throw new BashError(`${a.name}: readonly variable`);
    cover(a.name);
    mark(a.name);
    if (v == null || typeof s.vars[a.name] === 'object') await sh.assign(a, c); else s.vars[a.name] = v;
    finish(a.name);
  }
  return st;
}
async function* unset(c) {
  const { s } = c, { f, rest } = opts(c, 'fvn', {}, { status: 2 });
  let st = 0;
  for (const a of rest) {
    const m = /^([A-Za-z_]\w*)\[(.*)\]$/.exec(a), k = m ? m[1] : a, v = s.vars[k];
    if (s.fixed.has(k)) { say(c, `${k}: cannot unset: readonly variable`); st = 1; continue; }
    if (m) { if (v instanceof Map) v.delete(m[2]); else if (Array.isArray(v)) { const i = c.sh.spot(m[2], v, s); if (i === v.length - 1) v.pop(); else delete v[i]; } continue; }
    if (!f.f && v !== undefined) { delete s.vars[k]; s.exported.delete(k); } else if (!f.v) delete s.funcs[k];
  }
  return st;
}
// The options this shell knows, by letter and by name. The others are listed and change nothing.
const LETTER = { e: 'e', u: 'u', x: 'x', f: 'f', C: 'C', errexit: 'e', nounset: 'u', xtrace: 'x', noglob: 'f', noclobber: 'C', pipefail: 'pipefail' };
const ALWAYS = { braceexpand: 1, emacs: 1, hashall: 1, histexpand: 1, history: 1, 'interactive-comments': 1, monitor: 1 };
const OPTION = ['allexport', 'braceexpand', 'emacs', 'errexit', 'errtrace', 'functrace', 'hashall', 'histexpand', 'history', 'ignoreeof', 'interactive-comments', 'keyword', 'monitor', 'noclobber', 'noexec', 'noglob', 'nolog', 'notify', 'nounset', 'onecmd', 'physical', 'pipefail', 'posix', 'privileged', 'verbose', 'vi', 'xtrace'];
async function* set(c) {
  const { s } = c, args = [...c.args];
  if (!args.length) { for (const k of Object.keys(s.vars).sort(byName)) yield `${k}=${setting(s.vars[k])}\n`; for (const k of Object.keys(s.funcs).sort(byName)) yield s.funcs[k].text + '\n'; return 0; }
  while (args.length) {
    const a = args.shift();
    if (a === '--') { s.args = args; return 0; }
    if (!/^[-+]./.test(a)) { s.args = [a, ...args]; return 0; }
    for (const ch of a.slice(1)) {
      if (ch !== 'o') { if (LETTER[ch]) s.opt[ch] = a[0] === '-'; continue; }
      const long = args.shift();
      if (long === undefined) { for (const k of OPTION) { const on = LETTER[k] ? s.opt[LETTER[k]] : ALWAYS[k]; yield a[0] === '-' ? `${k.padEnd(15)}\t${on ? 'on' : 'off'}\n` : `set ${on ? '-' : '+'}o ${k}\n`; } return 0; }
      if (!OPTION.includes(long)) { say(c, `${long}: invalid option name`); return 2; }
      if (LETTER[long]) s.opt[LETTER[long]] = a[0] === '-';
      if (long === 'vi' && a[0] === '-') c.once('vi', 'This prompt only knows the emacs keys. The other ones work in vim.');
    }
  }
  return 0;
}
async function* shopt(c) {
  const { f, rest } = opts(c, 'supqo', {}, { status: 2 });
  for (const k of rest) if (f.s || f.u) c.s.opt[k] = !!f.s; else if (!f.q) yield `${k.padEnd(15)}\t${c.s.opt[k] ? 'on' : 'off'}\n`;
  return rest.length && !f.s && !f.u && !rest.every((k) => c.s.opt[k]) ? 1 : 0;
}

/* ---------- reading ---------- */

// Hands out the parts of a line. The last name gets all that is left, separators included.
function share(line, ifs, n) {
  const blank = [...ifs].filter((x) => /\s/.test(x)).join(''), out = [];
  const isBlank = (ch) => ch !== undefined && blank.includes(ch);
  let i = 0, end = line.length;
  while (i < end && isBlank(line[i])) i++;
  while (end > i && isBlank(line[end - 1])) end--;
  while (out.length < n - 1) {
    let j = i;
    while (j < end && !ifs.includes(line[j])) j++;
    out.push(line.slice(i, j));
    while (j < end && isBlank(line[j])) j++;
    if (j < end && ifs.includes(line[j]) && !isBlank(line[j])) { j++; while (j < end && isBlank(line[j])) j++; }
    i = j;
  }
  out.push(line.slice(i, end));
  return out;
}
async function* read(c) {
  const { s } = c, { f, rest } = opts(c, 'rsep:n:N:t:a:d:u:i:', {}, { status: 2 });
  for (const k of rest) if (!NAME.test(k)) { say(c, `\`${k}': not a valid identifier`); return 1; }
  let line, open = false;
  const from = +f.u > 2 ? (c.fds?.[f.u] ?? s.fds?.[f.u])?.stream : c.stdin;
  if (from === undefined) { say(c, `${f.u}: invalid file descriptor: Bad file descriptor`); return 1; }
  if (from) {
    line = await from.line(f.d === '' ? '\0' : f.d?.[0] ?? '\n');
    while (!f.r && line != null && /(^|[^\\])(\\\\)*\\$/.test(line)) line = line.slice(0, -1) + ((await from.line()) ?? ''); // a line that goes on
    open = from.open;
  } else line = await c.term.readLine({ prompt: f.p || '', hidden: !!f.s, sig: c.sig });
  const none = line == null;
  line ??= '';
  if (f.n || f.N) line = line.slice(0, +(f.n || f.N));
  if (!f.r) line = line.replace(/\\(.)/g, '$1');
  const ifs = s.vars.IFS ?? ' \t\n';
  if (f.a) s.vars[f.a] = line === '' ? [] : cut(line, ifs).filter((x) => x !== '').map((x) => x ?? '');
  else if (!rest.length) s.vars.REPLY = line;
  else share(line, ifs, rest.length).forEach((v, i) => { if (s.fixed.has(rest[i])) throw new BashError(`${rest[i]}: readonly variable`); s.vars[rest[i]] = v; });
  return none || open ? 1 : 0;
}
async function* mapfile(c) {
  const { f, rest } = opts(c, 'td:n:s:O:u:C:c:', {}, { status: 2 });
  const lines = c.stdin ? linesOf(await c.stdin.text()) : [];
  c.s.vars[rest[0] ?? 'MAPFILE'] = lines.slice(+(f.s || 0), f.n && +f.n ? +(f.s || 0) + +f.n : undefined).map((l) => (f.t ? l : l + '\n'));
  return 0;
}

/* ---------- names and what they stand for ---------- */

async function* alias(c) {
  const { s } = c, line = (k) => `alias ${k}='${s.aliases[k].replace(/'/g, "'\\''")}'\n`;
  if (!c.args.length || c.args[0] === '-p') { for (const k of Object.keys(s.aliases).sort(byName)) yield line(k); return 0; }
  let st = 0;
  for (const a of c.args) {
    const [k, v] = a.split(/=(.*)/s);
    if (v !== undefined) s.aliases[k] = v;
    else if (Object.hasOwn(s.aliases, k)) yield line(k);
    else { say(c, `${k}: not found`); st = 1; }
  }
  return st;
}
async function* unalias(c) {
  let st = 0;
  for (const k of c.args) if (k === '-a') c.s.aliases = {}; else if (!Object.hasOwn(c.s.aliases, k)) { say(c, `${k}: not found`); st = 1; } else delete c.s.aliases[k];
  return st;
}
// What a name would run. Used by type, command -v and which.
export function meaning(c, n, { files = false } = {}) {
  const { s } = c;
  if (!files) {
    if (Object.hasOwn(s.aliases, n)) return { kind: 'alias', long: `${n} is aliased to \`${s.aliases[n]}'`, short: `alias ${n}='${s.aliases[n]}'` };
    if (KEYWORDS.has(n)) return { kind: 'keyword', long: `${n} is a shell keyword`, short: n };
    if (Object.hasOwn(s.funcs, n)) return { kind: 'function', long: `${n} is a function\n${s.funcs[n].text}`, short: n };
    if (c.box.builtin(n)) return { kind: 'builtin', long: `${n} is a shell builtin`, short: n };
  }
  const hit = c.sh.locate(n, s, { builtins: false });
  return hit.error ? null : { kind: 'file', long: `${n} is ${n.includes('/') ? n : hit.path}`, short: n.includes('/') ? n : hit.path };
}
async function* type(c) {
  const { f, rest } = opts(c, 'taPpf', {}, { status: 2 });
  let st = 0;
  for (const n of rest) {
    const hits = [meaning(c, n, { files: !!f.P }), f.a ? meaning(c, n, { files: true }) : null].filter((x, i, all) => x && all.findIndex((y) => y?.long === x.long) === i);
    if (!hits.length) { if (!f.t && !f.p && !f.P) say(c, `${n}: not found`); st = 1; }
    for (const x of hits) if (f.t) yield x.kind + '\n'; else if (f.p || f.P) yield x.kind === 'file' ? x.short + '\n' : ''; else yield x.long + '\n';
  }
  return st;
}
async function* command(c) {
  const { f, rest } = opts(c, 'vVp', {}, { stop: true, status: 2 });
  if (!rest.length) return 0;
  if (!f.v && !f.V) return yield* c.sh.exec(rest, { ...c, s: Object.hasOwn(c.s.funcs, rest[0]) ? { ...c.s, funcs: {} } : c.s });
  let st = 1;
  for (const n of rest) { const hit = meaning(c, n); if (hit) { st = 0; yield (f.V ? hit.long : hit.short) + '\n'; } else if (f.V) say(c, `${n}: not found`); }
  return st;
}
async function* builtin(c) {
  if (!c.args.length) return 0;
  const run = c.box.builtin(c.args[0]);
  if (!run) { say(c, `${c.args[0]}: not a shell builtin`); return 1; }
  return yield* c.sh.call(run, c.args.slice(1), c, c.args[0]);
}
async function* compgen(c) {
  const { f, rest } = opts(c, 'abcfdvuA:', {}, { status: 2 }), { s } = c, all = new Set(), kind = f.A;
  if (f.a || f.c || kind === 'alias') Object.keys(s.aliases).forEach((k) => all.add(k));
  if (f.b || f.c || kind === 'builtin') Object.keys(BUILTIN).forEach((k) => all.add(k));
  if (f.c || kind === 'function') Object.keys(s.funcs).forEach((k) => all.add(k));
  if (f.v || kind === 'variable') Object.keys(s.vars).forEach((k) => all.add(k));
  if (f.u || kind === 'user') Object.keys(c.box.users).forEach((k) => all.add(k));
  if (f.c || kind === 'command') for (const dir of String(s.vars.PATH ?? '').split(':')) for (const k of c.fs.exists(s.user, '/', dir)?.kids?.keys() ?? []) all.add(k);
  if (f.f || f.d) for (const p of c.fs.glob(s.user, s.cwd, `${rest[0] ?? ''}*`)) if (!f.d || c.fs.exists(s.user, s.cwd, p)?.type === 'd') all.add(p);
  let any = false;
  for (const k of [...all].sort(byName)) if (k.startsWith(rest[0] ?? '')) { any = true; yield k + '\n'; }
  return any ? 0 : 1;
}
async function* history(c) {
  if (c.args[0] === '-c') { c.term.forget(); c.once('history', 'That clears your copy. `/var/log/auth.log` keeps one of its own.'); return 0; }
  if (/^-[awrn]$/.test(c.args[0] ?? '')) return 0;
  const all = c.term.past;
  if (c.args[0] === '-d') { all.splice(+c.args[1] - 1, 1); return 0; }
  const n = c.args[0] == null ? all.length : +c.args[0];
  if (!(n >= 0)) { say(c, `${c.args[0]}: numeric argument required`); return 1; }
  if (n) yield all.map((l, i) => `${String(i + 1).padStart(5)}  ${l}\n`).slice(-n).join('');
  return 0;
}

/* ---------- running things ---------- */

async function* source(c) {
  if (!c.args.length) { c.err(`${c.sh.sign(c.s)}${c.name}: filename argument required\n${c.name}: usage: ${c.name} filename [arguments]\n`); return 2; }
  const { s } = c, was = s.args;
  let text;
  try { text = toText(c.fs.read(s.user, s.cwd, c.args[0])); } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`${c.sh.sign(s)}${c.args[0]}: ${e.message}\n`); return 1; }
  if (c.args.length > 1) s.args = c.args.slice(1);
  try { return yield* c.sh.program(text.replace(/^#!.*/, ''), { ...c, sets: null }, `${c.args[0]}: maximum source nesting level exceeded`); } catch (e) { if (e instanceof Unwind && e.what === 'return') return e.status; throw e; } finally { if (c.args.length > 1) s.args = was; }
}
const leave = async function* (c) {
  if (c.args.length > 1) { say(c, 'too many arguments'); return 1; }
  throw new Exit(status(c, c.args[0], c.s.status));
};
const jump = (what) => async function* (c) {
  if (!c.s.loops) { say(c, "only meaningful in a `for', `while', or `until' loop"); return 0; }
  const n = c.args[0] == null ? 1 : +c.args[0];
  if (!(n >= 1)) { say(c, `${c.args[0]}: loop count out of range`); return 1; }
  throw new Unwind(what, 0, Math.min(n, c.s.loops));
};
async function* back(c) {
  if (!c.s.frames.length && !c.s.zero) { say(c, 'can only `return\' from a function or sourced script'); return 1; }
  throw new Unwind('return', status(c, c.args[0], c.s.status));
}
async function* shift(c) {
  const n = c.args[0] == null ? 1 : +c.args[0];
  if (!(n >= 0)) { say(c, `${c.args[0]}: numeric argument required`); return 1; }
  if (n > c.s.args.length) return 1;
  c.s.args = c.s.args.slice(n);
  return 0;
}
async function* let_(c) {
  if (!c.args.length && !c.sets?.length) { say(c, 'expression expected'); return 1; }
  let v = 0n;
  for (const a of c.args) { try { v = c.sh.arith(a, c.s); } catch (e) { if (!(e instanceof BashError)) throw e; say(c, e.message); return 1; } }
  return v ? 0 : 1;
}

/* ---------- jobs ---------- */

const pick = (c, a) => { const { jobs } = c.box, live = jobs.filter((j) => !j.told && !j.left); return a == null || /^%?[+%]?$/.test(a) ? live.at(-1) : a === '-' || a === '%-' ? live.at(-2) : /^%\d+$/.test(a) ? live.find((j) => j.n === +a.slice(1)) : live.find((j) => j.pid === +a); };
async function* jobs(c) {
  const live = c.box.jobs.filter((j) => !j.told && !j.left);
  for (const j of live) { yield c.args.includes('-p') ? `${j.pid}\n` : c.box.jobLine(j, c.args.includes('-l')); if (j.done) j.told = true; }
  return 0;
}
async function* wait(c) {
  const names = c.args.filter((a) => a[0] !== '-');
  let st = 0;
  const find = (a) => (/^\d+$/.test(a) ? c.box.jobs.find((x) => x.pid === +a) : pick(c, a));
  for (const j of names.length ? names.map((a) => [a, find(a)]) : c.box.jobs.map((x) => [x.pid, x])) {
    if (c.box.ended.has(+j[0]) && !j[1]) { st = c.box.ended.get(+j[0]); continue; }
    if (!j[1]) { say(c, /^%/.test(j[0]) ? `${j[0]}: no such job` : `pid ${j[0]} is not a child of this shell`); st = 127; continue; }
    st = await c.until(j[1].end);
  }
  return names.length ? st : 0;
}
async function* fg(c) {
  const j = pick(c, c.args[0]);
  if (!j || j.done) { say(c, `${c.args[0] ?? 'current'}: no such job`); return 1; }
  if (c.name === 'bg') { say(c, `job ${j.n} already in background`); return 0; }
  yield j.text + '\n';
  j.told = true;
  try { return await c.until(j.end); } catch (e) { j.stop(); throw e; }
}

/* ---------- the table ---------- */

// What one person may use up here. The time and the file size are real: machine.js and fs.js hold you to them.
const LIMITS = { c: ['core file size', 'blocks', '0'], f: ['file size', 'blocks', '256'], n: ['open files', '', '1024'], s: ['stack size', 'kbytes', '8192'], t: ['cpu time', 'seconds', '15'], u: ['max user processes', '', '20'], v: ['virtual memory', 'kbytes', 'unlimited'] };

const BUILTIN = {
  cd, pwd, pushd: stack, popd: stack, dirs: stack, echo, printf, test, '[': test, export: declare, declare, typeset: declare, local: declare, readonly: declare, unset, set, shopt, read, mapfile, readarray: mapfile,
  alias, unalias, type, command, builtin, compgen, history, source, '.': source, exit: leave, logout: leave, return: back, break: jump('break'), continue: jump('continue'), shift, let: let_, jobs, wait, fg, bg: fg,
  true: steady(0), false: steady(1), ':': steady(0), hash: steady(0), disown: steady(0), bind: steady(0), complete: steady(0), enable: steady(0),
  trap: async function* (c) {
    const [what, ...on] = c.args[0] === '--' ? c.args.slice(1) : c.args;
    if (what === undefined || what === '-p') { if (c.s.trap) yield `trap -- ${quoted(c.s.trap)} EXIT\n`; return 0; }
    if (on.some((x) => /^(EXIT|0)$/.test(x))) c.s.trap = what === '-' ? null : what; // the others never happen here
    return 0;
  },
  eval: async function* (c) { return yield* c.sh.program(c.args.join(' '), { ...c, sets: null }, 'eval: maximum eval nesting level exceeded'); },
  exec: async function* (c) { if (!c.args.length) return 0; throw new Exit(yield* c.sh.spawn(c.args, c, (name, what) => `${c.sh.sign(c.s)}exec: ${name}: ${what === 'No such file or directory' && !name.includes('/') ? 'not found' : what}\n`)); },
  umask: async function* (c) {
    const { s } = c, words = c.args.includes('-S'), how = c.args.find((a) => a[0] !== '-'), was = s.umask ?? 0o022;
    if (how != null) {
      const mask = /^[0-7]{1,4}$/.test(how) ? parseInt(how, 8) : /^\d/.test(how) ? null : symbolic(how, 0o777 & ~was);
      if (mask == null) { say(c, /^\d/.test(how) ? `${how}: octal number out of range` : `\`${how}': invalid symbolic mode operator`); return 1; }
      c.fs.umask = s.umask = (/^\d/.test(how) ? mask : ~mask) & 0o777;
    } else yield words ? `${['u', 'g', 'o'].map((who, i) => `${who}=${['r', 'w', 'x'].filter((_, k) => !((was >> (6 - i * 3)) & (4 >> k))).join('')}`).join(',')}\n` : `${was.toString(8).padStart(4, '0')}\n`;
    return 0;
  },
  ulimit: async function* (c) {
    const [a = '-f', more] = c.args.filter((x) => !/^-[HS]$/.test(x));
    if (a === '-a') { for (const [k, [what, unit, v]] of Object.entries(LIMITS)) yield `${what.padEnd(28)}${`(${unit ? unit + ', ' : ''}-${k})`.padStart(15)} ${v}\n`; return 0; }
    if (!Object.hasOwn(LIMITS, a[1] ?? '')) { say(c, `${a[0] === '-' ? `${a}: invalid option` : `${a}: invalid number`}`); return 2; }
    if (more != null) { say(c, `${LIMITS[a[1]][0]}: cannot modify limit: Operation not permitted`); return 1; }
    yield LIMITS[a[1]][2] + '\n';
    return 0;
  },
  times: async function* () { yield '0m0.021s 0m0.008s\n0m0.040s 0m0.012s\n'; return 0; },
  // getopts ab:c name: one option per call. s.opts remembers how far it is in a word like -abc.
  getopts: async function* (c) {
    const { s } = c, { vars } = s, [spec, name, ...rest] = c.args, words = rest.length ? rest : s.args;
    if (name === undefined) throw new Usage('getopts: usage: getopts optstring name [arg ...]', 2);
    let at = Math.max(1, +vars.OPTIND || 1), k = s.opts?.at === at ? s.opts.k : 1, found = '?', st = 0;
    const word = words[at - 1], quiet = spec[0] === ':', oops = (m, ch) => { if (quiet) vars.OPTARG = ch; else c.err(`${c.sh.lookup('0', s)}: ${m} -- ${ch}\n`); };
    delete vars.OPTARG;
    if (k === 1 && !/^-./.test(word ?? '')) st = 1;
    else if (k === 1 && word === '--') { at++; st = 1; } else {
      const ch = word[k++], i = spec.indexOf(ch, +quiet);
      if (ch === ':' || i < 0) oops('illegal option', ch);
      else if (spec[i + 1] !== ':') found = ch;
      else {
        const value = word.slice(k) || words[at];
        if (!word.slice(k)) at++;
        k = word.length;
        if (value === undefined) { found = quiet ? ':' : '?'; oops('option requires an argument', ch); at--; } else { found = ch; vars.OPTARG = value; }
      }
      if (k >= word.length) { at++; k = 1; }
    }
    s.opts = { at, k };
    vars.OPTIND = String(at);
    vars[name] = found;
    return st;
  },
};
export { BUILTIN as BUILTINS, quoted };
