// Runs what parse.js produces. Every command is an async generator that yields its output,
// so pipes stream, `yes | head` ends, and Ctrl+C can stop anything between two chunks.
// A chunk is a string, a Uint8Array, or { node, text } for output that is drawn when it
// reaches the screen and is plain text when it goes into a pipe.

import { parse, BashError, Incomplete } from './parse.js';
import { arith } from './arith.js';
import { compile, TooBig } from './regex.js';
import { FsError, toText, toBytes, concat, glue, wildcard, escapeRe } from './fs.js';
import { UNARY, BINARY, counts } from './tests.js';

export class Interrupt extends Error {}
export class Exit extends Error { constructor(status) { super('exit'); this.status = status; } }
// break, continue and return: they unwind to the loop or function that owns them.
export class Unwind extends Error { constructor(what, status = 0, levels = 1) { super(what); this.what = what; this.status = status; this.levels = levels; } }
// What a command throws to print a usage message and stop.
// Errors that end a script with 127: ${x:?} and set -u.
const fatal = (message) => Object.assign(new BashError(message), { status: 127 });
export class Usage extends Error { constructor(message, status = 1) { super(message); this.status = status; } }
export { BashError, Incomplete };

const PIPE = 64 * 1024; // what fits in a pipe when nobody reads it
const MEMORY = 4 * 1024 * 1024; // the most any command may hold at once
const VARIABLE = 256 * 1024;
const WORDS = 20000;
const DEEP = 120; // how often functions, scripts, eval and $( ) may start each other
const FORK = 'fork: retry: Resource temporarily unavailable', ALLOC = 'xrealloc: cannot allocate memory';

const plain = (chunk) => (chunk?.node ? chunk.text : chunk);

/* ---------- pipes ---------- */

// The read end of a pipe or a file. Two readers in a row share it, so `while read line` works.
export class Stream {
  constructor(gen) { this.gen = gen; this.left = ''; this.over = false; this.decoder = new TextDecoder(); }
  static of(...chunks) { return new Stream((async function* () { yield* chunks; })()); }
  // A file knows how long it is, and a function is asked for more for as long as anybody reads.
  static file(data) { return typeof data === 'function' ? new Stream((async function* () { for (;;) yield data(); })()) : Object.assign(Stream.of(data), { size: toBytes(data).length }); }

  // The next piece as it comes, or null at the end.
  async more() {
    if (this.left) { const x = this.left; this.left = ''; return x; }
    if (this.over) return null;
    const r = await this.gen.next();
    if (r.done) { this.over = true; return null; }
    return plain(r.value) ?? '';
  }
  // The next line without its line break, or null at the end.
  async line(end = '\n') {
    let text = '';
    this.open = false; // true when the last line had no line break
    for (;;) {
      const at = text.indexOf(end);
      if (at >= 0) { this.left = text.slice(at + 1); return text.slice(0, at); }
      const x = await this.more();
      if (x == null) { this.open = text !== ''; return text === '' ? null : text; }
      text += typeof x === 'string' ? x : this.decoder.decode(x, { stream: true });
      if (text.length > MEMORY) throw new FsError('ENOMEM');
    }
  }
  async *chunks() { for (let x; (x = await this.more()) != null;) yield x; }
  async *lines() { for (let l; (l = await this.line()) != null;) yield l; }
  async bytes() {
    const all = [];
    let size = 0;
    for await (const x of this.chunks()) {
      const b = toBytes(x);
      if ((size += b.length) > MEMORY) { this.close(); throw new FsError('ENOMEM'); }
      all.push(b);
    }
    return concat(all);
  }
  async text() { return toText(await this.bytes()); }
  close() { this.over = true; this.left = ''; this.gen.return?.(); }
  // Lets a command finish after the next one in the pipe has gone. True if it had to be cut off.
  async drain() {
    const t0 = performance.now();
    let size = 0;
    while (!this.over) {
      const x = await this.more();
      if (x == null) return false;
      if ((size += x.length) > PIPE || performance.now() - t0 > 60) { this.close(); return true; }
    }
    return false;
  }
}
async function* tally(gen, done) { done(yield* gen); }

/* ---------- sessions ---------- */

// A session is one shell with somebody in it: guest, analyst after su, root after !sh.
export function session(user, cwd, extra = {}) {
  return {
    user, cwd, oldpwd: cwd, status: 0, sub: null, args: [], shell: 'bash', login: false, opt: {},
    vars: { __proto__: null }, exported: new Set(), fixed: new Set(), aliases: {}, funcs: { __proto__: null }, frames: [], live: false, ...extra,
  }; // live: somebody is typing into it. real: who started it, when it runs as somebody else (set-uid)
}
export const setting = (v) => (Array.isArray(v) ? `(${v.map((x, i) => `[${i}]="${x}"`).join(' ')})` : v instanceof Map ? `(${[...v].map(([k, x]) => `[${k}]="${x}" `).join('')})` : quoted(String(v ?? '')));
const copy = (v) => (Array.isArray(v) ? v.slice() : v instanceof Map ? new Map(v) : v);
export const fork = (s) => ({
  ...s, live: false, vars: Object.assign({ __proto__: null }, Object.fromEntries(Object.entries(s.vars).map(([k, v]) => [k, copy(v)]))),
  exported: new Set(s.exported), fixed: new Set(s.fixed), funcs: { __proto__: null, ...s.funcs }, opt: { ...s.opt }, args: [...s.args], frames: [...s.frames],
});

// How a word has to be written so that the shell reads it back unchanged.
export const quoted = (v) => (v === '' ? "''" : /^[\w@%+=:,./~^-]+$/.test(v) && v[0] !== '~' ? v : /[\x00-\x1f\x7f]/.test(v)
  ? `$'${v.replace(/[\\']/g, '\\$&').replace(/[\x00-\x1f\x7f]/g, (x) => ({ '\n': '\\n', '\t': '\\t', '\r': '\\r' }[x] ?? '\\' + x.charCodeAt(0).toString(8).padStart(3, '0')))}'` : `'${v.replace(/'/g, "'\\''")}'`);

export class Bash {
  // host: { fs, users, pid(s), builtin(name), command(name), unknown(name, args, c), background(run, text, c, live) -> pid }
  constructor(host) {
    this.host = host;
    this.fs = host.fs;
    this.fd = 63;
  }

  // How this shell signs its own complaints.
  sign(s) { return s.shell === 'sh' ? 'sh: 1: ' : s.login ? '-bash: ' : 'bash: '; }

  /* ---------- control flow ---------- */

  // full: what to say when it has started itself too often.
  async *program(src, c, full = FORK) {
    const depth = (c.depth || 0) + 1;
    if (depth > DEEP) throw new BashError(full);
    return yield* this.list(parse(src, c.s.aliases), { ...c, depth });
  }

  async *list(node, c) {
    let st = c.s.status;
    for (const { chain, bg, text } of node.items) {
      if (bg) { c.s.bang = this.host.background((cc) => this.own(this.chain(chain, cc), cc), text, { ...c, s: fork(c.s), stdin: Stream.of(), sets: null }, c.s.live) ?? c.s.bang; st = c.s.status = 0; } else st = yield* this.chain(chain, c);
    }
    return st;
  }

  // One or more pipelines joined by && and ||
  async *chain(chain, c) {
    let st = 0;
    for (const [i, { op, node }] of chain.entries()) {
      if ((op === '&&' && st !== 0) || (op === '||' && st === 0)) continue;
      await c.breathe();
      const last = i === chain.length - 1;
      st = yield* this.pipeline(node, last ? c : { ...c, lenient: true });
      c.s.status = st;
      if (st && last && c.s.opt.e && !c.lenient && !node.neg) throw new Exit(st);
    }
    return st;
  }

  async *pipeline(p, c) {
    const t0 = performance.now(), all = [];
    let st;
    if (p.cmds.length === 1) all[0] = st = yield* this.command(p.cmds[0], c);
    else {
      const pipes = [];
      let input = c.stdin;
      for (const [i, cmd] of p.cmds.entries()) {
        const last = i === p.cmds.length - 1;
        const cc = { ...c, s: fork(c.s), stdin: input, tty: last && c.tty, piped: true };
        const gen = this.own(this.command(cmd, cc), cc);
        if (last) { try { all[i] = st = yield* gen; } finally { if (st === undefined) for (const x of pipes) x.close(); } } else pipes.push(input = new Stream(tally(gen, (v) => { all[i] = v; })));
      }
      // The commands further up still get to finish, as long as what they say fits in the pipe. One that
      // writes much later finds nobody at the other end, which is how `ping x | head -2` ends.
      for (let i = pipes.length - 1; i >= 0; i--) if (await pipes[i].drain() || all[i] === undefined) all[i] = 141;
      if (c.s.opt.pipefail) st = all.findLast((v) => v) ?? 0;
    }
    c.s.vars.PIPESTATUS = all.map(String);
    if (p.timed) {
      const t = (performance.now() - t0) / 1000, f = (x) => `${Math.floor(x / 60)}m${(x % 60).toFixed(3)}s`;
      c.err(`\nreal\t${f(t)}\nuser\t${f(t * 0.6)}\nsys\t${f(t * 0.2)}\n`);
    }
    return p.neg ? +!st : st;
  }

  // ( ), $( ) and each part of a pipeline have a shell of their own: exit only leaves that one.
  async *own(gen, c) {
    try { return yield* gen; } catch (e) {
      if (e instanceof Exit || e instanceof Unwind) return e.status;
      if (e instanceof BashError) { c.err(`${this.sign(c.s)}${e.message}\n`); return 1; }
      throw e;
    }
  }

  async *command(node, c) {
    if (!node.redirs?.length) return yield* this.bare(node, c);
    return yield* this.redirected(node, c);
  }

  async *bare(node, c) {
    const { s } = c, test = { ...c, lenient: true };
    switch (node.k) {
      case 'cmd': return yield* this.simple(node, c);
      case 'group': return yield* this.list(node.body, c);
      case 'sub': { const cc = { ...c, s: fork(s) }; return yield* this.own(this.list(node.body, cc), cc); }
      case 'func': s.funcs[node.name] = node.body; return 0;
      case 'arith': return await this.asks('((: ', c, async () => this.arith(await this.flat(node.segs, c), s) !== 0n);
      case 'cond': return await this.asks('[[: ', c, () => this.condition(node.expr, c));
      case 'if': {
        for (const arm of node.arms) if ((yield* this.list(arm.cond, test)) === 0) return yield* this.list(arm.body, c);
        return node.other ? yield* this.list(node.other, c) : 0;
      }
      case 'for': {
        const items = node.words ? await this.fields(node.words, c) : [...s.args];
        if (node.menu) return yield* this.select(node, items, c);
        let i = 0;
        return yield* this.loop(node, c, async () => { if (i >= items.length) return false; if (s.opt.x) c.err(`+ for ${node.name} in ${items.map(quoted).join(' ')}\n`); s.vars[node.name] = items[i++]; return true; });
      }
      case 'cfor': {
        const sum = async (x) => (x ? this.arith(await this.flat(x.segs, c), s) : 1n);
        await sum(node.init);
        return yield* this.loop(node, c, async () => (await sum(node.cond)) !== 0n, () => sum(node.step));
      }
      case 'while': return yield* this.loop(node, c, null);
      case 'case': {
        const text = await this.text(node.word, c);
        let st = 0, fall = false;
        for (const arm of node.arms) {
          let hit = fall;
          for (const p of arm.pats) hit ||= wildcard(await this.glob(p, c)).test(text);
          if (!hit) continue;
          st = yield* this.list(arm.body, c);
          if (arm.then !== ';&' && arm.then !== ';;&') return st;
          fall = arm.then === ';&';
        }
        return st;
      }
    }
    return 0;
  }

  // A question with yes or no for an answer. A mistake in it is printed and counts as no.
  async asks(sign, c, ask) {
    try { return (await ask()) ? 0 : 1; } catch (e) {
      if (!(e instanceof BashError)) throw e;
      c.err(`${this.sign(c.s)}${sign}${e.message}\n`);
      return 1;
    }
  }

  // next() answers whether there is another round. Without it, the loop asks its own condition.
  async *loop(node, c, next, after) {
    c.s.loops = (c.s.loops || 0) + 1;
    try { return yield* this.rounds(node, c, next, after); } finally { c.s.loops--; }
  }
  async *rounds(node, c, next, after) {
    let st = 0;
    for (;;) {
      await c.breathe();
      try {
        if (next ? !(await next()) : ((yield* this.list(node.cond, { ...c, lenient: true })) === 0) === node.until) return st;
        st = yield* this.list(node.body, c);
      } catch (e) {
        if (!(e instanceof Unwind) || e.what === 'return') throw e;
        if (e.levels > 1) throw new Unwind(e.what, 0, e.levels - 1);
        st = 0;
        if (e.what === 'break') return st;
      }
      await after?.();
    }
  }

  // select x in a b c: shows a numbered list and asks until the loop is left with break or Ctrl+D.
  async *select(node, items, c) {
    if (!items.length) return 0;
    const { s } = c, wide = Math.max(...items.map((x) => x.length)) + String(items.length).length + 4;
    const rows = Math.ceil(items.length / Math.max(1, Math.floor(c.cols / wide))), n = rows > 1 ? rows : items.length;
    const list = Array.from({ length: n }, (_, r) => items.map((x, i) => `${String(i + 1).padStart(String(items.length).length)}) ${x}`).filter((_, i) => i % n === r).map((x, i, all) => (i < all.length - 1 ? x.padEnd(wide) : x)).join('') + '\n').join('');
    let show = true, gone = false;
    const st = yield* this.loop(node, c, async () => {
      for (;;) {
        const prompt = String(s.vars.PS3 ?? '#? ');
        if (show) c.err(list);
        if (c.stdin) c.err(prompt);
        const line = await (c.stdin ? c.stdin.line() : c.term.readLine({ prompt, sig: c.sig }));
        if (line == null) { gone = true; return false; }
        s.vars.REPLY = line;
        if ((show = !line.trim())) continue;
        s.vars[node.name] = (/^\s*\d+\s*$/.test(line) && items[line - 1]) || '';
        return true;
      }
    });
    if (gone) yield '\n';
    return gone ? 1 : st;
  }

  async condition(n, c) {
    if (n.k === 'or') return (await this.condition(n.a, c)) || this.condition(n.b, c);
    if (n.k === 'and') return (await this.condition(n.a, c)) && this.condition(n.b, c);
    if (n.k === 'not') return !(await this.condition(n.a, c));
    const a = await this.text(n.a, c);
    if (n.k === 'str') return a !== '';
    if (n.k === 'un') { if (!UNARY[n.op]) throw new BashError(`${n.op}: unary operator expected`); return UNARY[n.op](a, c); }
    if (n.op === '=~') {
      let hit;
      try { hit = compile(await this.regex(n.b, c)).exec(a); } catch (e) { throw new BashError(`invalid regular expression \`${await this.text(n.b, c)}': ${e.message}`); }
      c.s.vars.BASH_REMATCH = hit ? hit.groups.map((g) => g ?? '') : [];
      return !!hit;
    }
    if (/^(==?|!=)$/.test(n.op)) return wildcard(await this.glob(n.b, c)).test(a) === (n.op !== '!=');
    const b = await this.text(n.b, c);
    return counts(n.op) ? BINARY[n.op](this.arith(a, c.s), this.arith(b, c.s)) : BINARY[n.op](a, b, c);
  }

  /* ---------- redirects ---------- */

  async *redirected(node, c) {
    const { fs } = this, { s } = c;
    const queue = [];
    const OUT = { put: (x) => queue.push(x) }, NONE = { put() {} };
    // What the numbers stand for: 0 in, 1 out, 2 mistakes, and whatever `exec 3> file` has opened.
    const fds = { 0: { stream: c.stdin, put: OUT.put }, 1: OUT, 2: { put: (x) => c.err(toText(plain(x))) } };
    for (const [k, v] of Object.entries({ ...s.fds, ...c.fds })) fds[k] = v === 'out' ? OUT : v;
    const keep = node.k === 'cmd' && node.words.length === 1 && node.words[0].v === 'exec'; // exec with nothing to run
    const files = [];
    const save = (f) => {
      const parts = f.parts.splice(0);
      f.size = 0;
      if (parts.length) fs.write(s.user, '/', f.path, glue(parts), { append: true });
    };
    const open = (path, append) => {
      const f = { parts: [], size: 0, put(x) { const b = plain(x); f.parts.push(b); if ((f.size += b.length) > PIPE || keep) save(f); } };
      // Emptied straight away, like the real thing: `sort x > x` eats the file.
      f.path = fs.write(s.user, s.cwd, path, '', { append }).path;
      files.push(f);
      return f;
    };
    for (const r of node.redirs) {
      const fd = r.fd ?? (r.op[0] === '<' ? 0 : 1);
      if (r.op === '<<') { fds[fd] = { stream: Stream.of(await this.flat(r.word.segs, c)) }; continue; }
      if (r.op === '<<<') { fds[fd] = { stream: Stream.of((await this.text(r.word, c)) + '\n') }; continue; }
      const names = await this.fields([r.word], c), [path] = names;
      if (names.length !== 1) { c.err(`${this.sign(s)}${r.word.v}: ambiguous redirect\n`); return 1; }
      const complain = (e) => { c.err(`${this.sign(s)}${path}: ${s.shell === 'sh' ? `cannot ${r.op === '<' ? 'open' : 'create'}: ` : ''}${e.message}\n`); return 1; };
      if (/^\/dev\/(tcp|udp)\//.test(path)) {
        c.err(`${this.sign(s)}connect: Network is unreachable\n${this.sign(s)}${path}: Network is unreachable\n`);
        c.note?.('revshell');
        return 1;
      }
      if (r.op === '<' || r.op === '<>') {
        try { fds[fd] = { stream: Stream.file(fs.read(s.user, s.cwd, path, { whole: false })) }; } catch (e) { return complain(e); }
        continue;
      }
      if (r.op === '<&' || (r.op === '>&' && /^(\d+|-)$/.test(path))) {
        if (path === '-') fds[fd] = fd > 2 ? undefined : { ...NONE, stream: Stream.of() }; else if (fds[path]?.[r.op === '<&' ? 'stream' : 'put'] === undefined) { c.err(`${this.sign(s)}${path}: Bad file descriptor\n`); return 1; } else fds[fd] = fds[path];
        continue;
      }
      const both = r.op === '&>' || r.op === '&>>' || (r.op === '>&' && r.fd == null), more = r.op === '>>' || r.op === '&>>';
      const special = { '/dev/null': NONE, '/dev/stdout': fds[1], '/dev/fd/1': fds[1], '/dev/stderr': fds[2], '/dev/fd/2': fds[2] }[path];
      if (s.opt.C && !special && !more && r.op !== '>|' && fs.exists(s.user, s.cwd, path)?.type === 'f') { c.err(`${this.sign(s)}${path}: cannot overwrite existing file\n`); return 1; }
      try { fds[fd] = special || open(path, more); } catch (e) { return complain(e); }
      if (both) fds[2] = fds[1];
    }
    const { 0: { stream: stdin = c.stdin }, 1: out, 2: err, ...others } = fds;
    if (keep) {
      s.fds = Object.fromEntries(Object.entries(others).map(([k, v]) => [k, v === OUT ? 'out' : v])); // exec 5>&1 means the screen, also later
      if (stdin === c.stdin && out === OUT && node.redirs.every((r) => r.fd !== 2)) return 0;
      c.err(`${this.sign(s)}exec: only 3 and up stay open here. For the rest: { commands; } > file\n`);
      return 1;
    }
    const cc = { ...c, stdin, fds: others, piped: c.piped || stdin !== c.stdin, tty: c.tty && out === OUT, err: (x) => err.put(x) };
    const gen = this.bare(node, cc);
    const full = (e) => { if (!(e instanceof FsError)) throw e; c.err(`${node.words?.[0]?.v ?? 'bash'}: write error: ${e.message}\n`); return 1; };
    try {
      for (;;) {
        const r = await gen.next();
        yield* queue.splice(0);
        if (r.done) { try { files.forEach(save); } catch (e) { return full(e); } return r.value; }
        out.put(r.value);
        yield* queue.splice(0);
      }
    } catch (e) { return full(e); } finally {
      gen.return?.();
      try { files.forEach(save); } catch { /* it has been said */ }
    }
  }

  /* ---------- one command ---------- */

  async *simple(node, c) {
    const { s } = c;
    s.sub = null;
    const argv = await this.fields(node.words, c);
    if (!argv.length) {
      for (const a of node.assigns) await this.assign(a, c);
      if (s.opt.x) for (const a of node.assigns) c.err(`+ ${a.name}=${quoted(String(s.vars[a.name]))}\n`);
      return s.sub ?? 0;
    }
    if (s.opt.x) c.err(`+ ${argv.map(quoted).join(' ')}\n`);
    s.last = argv.at(-1);
    const cc = { ...c, sets: node.sets };
    if (!node.assigns.length) return yield* this.exec(argv, cc);
    // NAME=value command: the variables are only there while it runs.
    const before = node.assigns.map(({ name }) => [name, s.vars[name], s.exported.has(name)]);
    try {
      for (const a of node.assigns) { await this.assign(a, c); s.exported.add(a.name); }
      return yield* this.exec(argv, cc);
    } finally {
      for (const [name, v, out] of before) { if (v === undefined) delete s.vars[name]; else s.vars[name] = v; if (!out) s.exported.delete(name); }
    }
  }

  // name=value, name+=value, name[2]=value and name=( a b c )
  async assign({ name, index, add, word, list }, c) {
    const { s } = c, old = s.vars[name];
    if (s.fixed.has(name)) throw new BashError(`${name}: readonly variable`);
    if (list) {
      const map = old instanceof Map, out = map ? new Map(add ? old : []) : add ? (Array.isArray(old) ? old.slice() : old == null ? [] : [old]) : [];
      for (const w of list) {
        const m = /^\[((?:[^\]\\]|\\.)*)\]=/.exec(w.v);
        if (!m) { if (map) throw new BashError(`${name}: ${w.v}: must use subscript when assigning associative array`); out.push(...await this.fields([w], c)); continue; }
        const [pair] = parse(`x${w.v}`).items[0].chain[0].node.cmds[0].assigns;
        const key = await this.flat(pair.index, c), value = await this.text(pair.word, c);
        if (map) out.set(key, value); else out[this.spot(key, out, s)] = value;
      }
      s.vars[name] = out;
      return;
    }
    const v = await this.text(word, c);
    const join = (x) => { const r = add ? (x ?? '') + v : v; if (r.length > VARIABLE) throw new BashError(ALLOC); return r; };
    if (index) {
      const key = await this.flat(index, c);
      if (old instanceof Map) { old.set(key, join(old.get(key))); return; }
      const out = Array.isArray(old) ? old : old == null ? [] : [old], i = this.spot(key, out, s);
      out[i] = join(out[i]);
      s.vars[name] = out;
    } else if (Array.isArray(old)) old[0] = join(old[0]);
    else if (old instanceof Map) old.set('0', join(old.get('0')));
    else s.vars[name] = join(old);
  }
  // A subscript of an indexed list, counting back from the end when it is negative.
  spot(key, list, s) {
    let i = Number(this.arith(key, s));
    if (i < 0) i += list.length;
    if (i < 0 || i > WORDS) throw new BashError(`[${key}]: bad array subscript`);
    return i;
  }

  // Finds and runs argv[0]. Also used by sudo, xargs, find -exec, time and friends.
  async *exec(argv, c) {
    const [name, ...args] = argv;
    const { s } = c;
    if (Object.hasOwn(s.funcs, name)) {
      if ((c.depth || 0) >= DEEP) throw new BashError(`${name}: maximum function nesting level exceeded (${DEEP})`);
      const saved = s.args, { loops } = s, frame = new Map();
      s.args = args;
      s.loops = 0;
      s.frames.push(frame);
      try { return yield* this.command(s.funcs[name], { ...c, sets: null, depth: (c.depth || 0) + 1 }); }
      catch (e) { if (e instanceof Unwind && e.what === 'return') return e.status; throw e; }
      finally {
        s.args = saved;
        s.loops = loops;
        s.frames.pop();
        for (const [k, v] of frame) if (v === undefined) delete s.vars[k]; else s.vars[k] = v; // what `local` covered up
      }
    }
    const found = this.locate(name, s);
    if (found.error) {
      c.err(`${this.sign(s)}${name}: ${s.shell === 'sh' && found.status === 127 ? 'not found' : found.error}\n`);
      if (found.status === 127 && !name.includes('/')) this.host.unknown?.(name, args, c);
      return found.status;
    }
    return yield* this.start(found, argv, c);
  }
  // For programs that start other programs: xargs, env, find -exec. They know no builtins and no
  // functions. say(name, what) words the complaint.
  async *spawn(argv, c, say) {
    const found = this.locate(argv[0], c.s, { builtins: false });
    if (!found.error) return yield* this.start(found, argv, c);
    c.err(say(argv[0], found.status === 127 ? 'No such file or directory' : found.error));
    return found.status;
  }
  async *start(found, [name, ...args], c) {
    if (found.as) c = { ...c, s: { ...c.s, user: found.as, real: c.s.real ?? c.s.user } };
    if (found.script != null) return yield* this.script(found.script, { ...c, s: { ...fork(c.s), args, zero: name, login: false, aliases: {} } });
    return yield* this.call(found.run, args, c, name);
  }

  async *call(run, args, c, name) {
    const cc = { ...c, name: name.split('/').pop(), args };
    try {
      const st = yield* run(cc);
      return typeof st === 'number' ? st : 0;
    } catch (e) {
      // Anything a command did not handle itself becomes the message it would print.
      if (e instanceof FsError || e instanceof TooBig) { c.err(`${cc.name}: ${e.message}\n`); return e instanceof FsError ? 1 : 2; }
      if (e instanceof Usage) { c.err(e.message + '\n'); return e.status; }
      throw e;
    }
  }

  async *script(text, c) {
    const who = c.s.zero || (c.s.shell === 'sh' ? 'sh' : 'bash');
    let st;
    try { st = yield* this.program(text.replace(/^#!.*/, ''), c); }
    catch (e) {
      if (e instanceof Incomplete && e.here != null) { c.err(`${who}: warning: here-document delimited by end-of-file (wanted \`${e.here}')\n`); return yield* this.script(`${text}\n${e.here}`, c); }
      if (e instanceof Exit || e instanceof Unwind) st = e.status;
      else if (e instanceof BashError || e instanceof Incomplete) { c.err(`${who}: line 1: ${e.message}\n`); st = e.status ?? (/syntax error|unexpected EOF/.test(e.message) ? 2 : 1); } else throw e;
    }
    // trap '...' EXIT
    const last = c.s.trap;
    c.s.trap = null;
    if (last) yield* this.script(last, c);
    return st;
  }

  // -> { run } | { script } | { error, status }, plus { path }
  locate(name, s, { builtins = true } = {}) {
    const { fs, host } = this;
    if (name === '') return { error: 'command not found', status: 127 };
    if (!name.includes('/')) {
      const b = builtins && host.builtin(name);
      if (b) return { run: b, builtin: true };
      for (const dir of String(s.vars.PATH ?? '').split(':')) {
        if (!dir) continue;
        const n = fs.exists(s.user, s.cwd, `${dir}/${name}`);
        if (n && n.type === 'f' && fs.can(s.user, n, 1)) return { ...this.runnable(n, s), path: `${dir}/${name}` };
      }
      return { error: 'command not found', status: 127 };
    }
    try {
      const { node: n, path } = fs.find(s.user, s.cwd, name);
      if (n.type === 'd') return { error: 'Is a directory', status: 126 };
      if (!fs.can(s.user, n, 1)) return { error: 'Permission denied', status: 126 };
      return { ...this.runnable(n, s), path };
    } catch (e) { return { error: e.message, status: e.code === 'EACCES' ? 126 : 127 }; }
  }
  runnable(n, s) {
    if (n.run) return { run: this.host.command(n.run), as: this.host.lent(n, s.user) };
    if (!this.fs.can(s.user, n, 4)) return { error: 'Permission denied', status: 126 };
    const text = toText(this.fs.data(n));
    if (/^\x7fELF/.test(text)) return { error: 'cannot execute binary file: Exec format error', status: 126 };
    const by = /^#!\s*(?:\S*\/env\s+)?(\S+)/.exec(text)?.[1];
    if (by && !/(^|\/)(ba|da)?sh$/.test(by)) return { error: `${by}: bad interpreter: No such file or directory`, status: 126 };
    return { script: text };
  }

  /* ---------- expansion ---------- */

  // Words -> the arguments a command sees.
  async fields(words, c) {
    const out = [];
    let size = 0;
    for (const w of words) {
      for (const segs of braced(w.segs)) {
        for (const f of await this.pieces(segs, c, true)) {
          if (!f.length) continue;
          const wild = !c.s.opt.f && f.some((p) => !p.q && /[*?[]/.test(p.v));
          const hits = wild ? this.fs.glob(c.s.user, c.s.cwd, f.map((p) => (p.q ? p.v.replace(/[*?[\]\\]/g, '\\$&') : p.v)).join(''), WORDS) : [];
          if (hits.length || (wild && c.s.opt.nullglob)) out.push(...hits); else size += out[out.push(f.map((p) => p.v).join('')) - 1].length;
          if (out.length > WORDS || size > MEMORY) throw new BashError(`${out[0].slice(0, 80)}: Argument list too long`);
          await c.breathe();
        }
      }
    }
    return out;
  }
  // One string: no splitting, no wildcards. For assignments, case and [[ ]].
  async text(word, c) { return this.flat(word.segs, c); }
  async flat(segs, c) { return (await this.pieces(segs, c, false)).map((f) => f.map((p) => p.v).join('')).join(' '); }
  // A string whose quoted parts have lost their special meaning.
  async glob(word, c) { return (await this.pieces(word.segs, c, false)).flat().map((p) => (p.q ? p.v.replace(/[*?[\]\\]/g, '\\$&') : p.v)).join(''); }
  async regex(word, c) { return (await this.pieces(word.segs, c, false)).flat().map((p) => (p.q ? escapeRe(p.v) : p.v)).join(''); }

  // Segments -> fields, each a list of { v, q } pieces.
  async pieces(segs, c, split) {
    const { s } = c, ifs = s.vars.IFS ?? ' \t\n';
    const list = [[]];
    let size = 0;
    const put = (v, q) => { if ((size += v.length) > MEMORY) throw new BashError(ALLOC); list.at(-1).push({ v, q }); };
    const spread = (v) => cut(v, ifs).forEach((p, n) => { if (n) list.push([]); if (p !== '') put(p ?? '', p == null); });
    for (const [i, seg] of segs.entries()) {
      if (seg.k === 's') {
        // ~ at the start, and in anything that looks like name=~
        const at = i || seg.q ? -1 : seg.v[0] === '~' ? 0 : /^[A-Za-z_]\w*=~/.exec(seg.v)?.[0].length - 1 || -1, home = at < 0 ? null : this.tilde(seg.v.slice(at), s);
        if (home) { if (at) put(seg.v.slice(0, at), false); put(home[0], true); if (home[1]) put(home[1], false); } else put(seg.v, seg.q);
        continue;
      }
      let v;
      if (seg.k === 'v') v = await this.variable(seg, c);
      else if (seg.k === 'a') v = String(this.arith(await this.flat(seg.segs, c), s));
      else if (seg.k === 'c') v = (await this.capture(seg.src, c)).replace(/\n+$/, '');
      else if (seg.k === 'p') { put(this.lend(await this.capture(seg.src, c), s), true); continue; } else continue;
      if (Array.isArray(v)) { // $@ and ${list[@]} are several fields, $* and ${list[*]} in quotes are one
        if (v.star && seg.q) { put(v.join(ifs[0] ?? ''), true); continue; }
        v.forEach((x, n) => { if (n) list.push([]); if (seg.q || !split) put(x, seg.q); else spread(x); });
      } else if (seg.q || !split) put(v, seg.q);
      else spread(v);
    }
    return list;
  }

  // ~ ~analyst ~+ ~- -> [folder, what follows]
  tilde(v, s) {
    const [head] = /^~[^/]*/.exec(v), who = head.slice(1);
    const home = who === '' ? s.vars.HOME ?? s.user.home : who === '+' ? s.cwd : who === '-' ? s.oldpwd : Object.hasOwn(this.host.users, who) ? this.host.users[who].home : null;
    return home ? [home, v.slice(head.length)] : null;
  }

  // What a name holds: a string, a list, a Map, or undefined.
  lookup(name, s) {
    if (/^\d+$/.test(name)) return name === '0' ? s.zero ?? (s.shell === 'sh' ? 'sh' : s.login ? '-bash' : 'bash') : s.args[name - 1];
    if (Object.hasOwn(s.vars, name)) return s.vars[name];
    switch (name) {
      case '?': return String(s.status);
      case '$': return String(this.host.pid(s));
      case '#': return String(s.args.length);
      case '!': return s.bang ? String(s.bang) : '';
      case '-': return `${s.opt.e ? 'e' : ''}himBHs${s.opt.x ? 'x' : ''}`;
      case '_': return s.last ?? '';
      case 'PWD': return s.cwd;
      case 'OLDPWD': return s.oldpwd;
      case 'UID': case 'EUID': return String(s.user.uid);
      case 'PPID': return String(this.host.pid(s) - 1);
      case 'RANDOM': return String(Math.floor(Math.random() * 32768));
      case 'SECONDS': return String(Math.floor(performance.now() / 1000));
      case 'EPOCHSECONDS': return String(Math.floor(Date.now() / 1000));
      case 'HOSTNAME': return this.host.name;
      case 'BASH_VERSION': return '5.2.37(1)-release';
    }
    return undefined;
  }

  async variable(seg, c) {
    const { s } = c, { name, op, index } = seg;
    if (seg.bad) throw new BashError(seg.bad);
    if (seg.keys) { const v = s.vars[name]; return v instanceof Map ? [...v.keys()] : Array.isArray(v) ? Object.keys(v) : v == null ? [] : ['0']; }
    if (seg.ind) return this.variable({ k: 'v', name: String((Array.isArray(s.vars[name]) ? s.vars[name][0] : this.lookup(name, s)) ?? ''), q: seg.q }, c);

    let v;
    if (name === '@' || name === '*') v = [...s.args];
    else {
      const all = this.lookup(name, s);
      const items = all instanceof Map ? [...all.values()] : Array.isArray(all) ? all.filter((x) => x !== undefined) : all == null ? [] : [all];
      if (index === '@' || index === '*') v = items;
      else if (index) { const key = await this.flat(index, c); v = all instanceof Map ? all.get(key) : Array.isArray(all) ? all[this.spot(key, all, s)] : this.spot(key, [], s) === 0 ? all : undefined; } else v = all instanceof Map ? all.get('0') : Array.isArray(all) ? all[0] : all;
    }
    const many = Array.isArray(v);
    if (many) v.star = name === '*' || index === '*';
    if (seg.len) return String(many ? v.length : [...(v ?? '')].length);
    if (v === undefined && s.opt.u && !/^:?[-=+?]$/.test(op ?? '')) throw fatal(`${name}: unbound variable`);
    if (!op) return v ?? '';

    if (/^:?[-=+?]$/.test(op)) {
      const none = many ? !v.length || (op[0] === ':' && v.join('') === '') : v == null || (op[0] === ':' && v === '');
      const what = op.at(-1);
      if (what === '+') return none ? '' : this.flat(seg.arg, c);
      if (!none) return v;
      const other = await this.flat(seg.arg, c);
      if (what === '?') throw fatal(`${name}: ${other || `parameter ${op[0] === ':' ? 'null or ' : ''}not set`}`);
      if (what === '=') s.vars[name] = other;
      return other;
    }
    if (op === ':') return this.slice(v ?? '', seg, c);
    const change = await this.change(seg, c);
    if (!many) return change(v ?? '');
    const out = [];
    for (const x of v) out.push(await change(x));
    out.star = v.star;
    return out;
  }
  // ${x:1:3}
  async slice(v, seg, c) {
    const { s } = c, args = seg.name === '@' || seg.name === '*', items = Array.isArray(v) ? (args ? [this.lookup('0', s), ...v] : v) : [...v];
    let from = Number(this.arith(await this.flat(seg.off, c), s));
    if (from < 0) from += items.length;
    if (from < 0) return Array.isArray(v) ? [] : '';
    let to = items.length;
    if (seg.size) {
      const n = Number(this.arith(await this.flat(seg.size, c), s));
      to = n < 0 ? items.length + n : from + n;
      if (to < from) throw new BashError(`${n}: substring expression < 0`);
    }
    const part = items.slice(from, to);
    if (!Array.isArray(v)) return part.join('');
    part.star = v.star;
    return part;
  }
  // The operators that turn one string into another: # % / ^ , and @Q
  async change({ op, arg, rep }, c) {
    if (op === '@Q') return (v) => (/^[^\x00-\x1f\x7f]*$/.test(v) ? `'${v.replace(/'/g, "'\\''")}'` : quoted(v));
    const up = (x) => x.toUpperCase(), down = (x) => x.toLowerCase();
    if (op[0] === '@') return op === '@U' ? up : op === '@L' ? down : (v) => up(v.slice(0, 1)) + v.slice(1);
    const pat = await this.glob({ segs: arg }, c), w = wildcard(pat || (/[\^,]/.test(op) ? '?' : ''));
    if (op[0] === '^' || op[0] === ',') {
      const turn = op[0] === '^' ? up : down;
      return (v) => [...v].map((ch, i) => ((i === 0 || op.length === 2) && w.test(ch) ? turn(ch) : ch)).join('');
    }
    if (op[0] === '#') return (v) => { const ch = [...v], e = w.ends(ch); return e.length ? ch.slice(op === '#' ? e[0] : e.at(-1)).join('') : v; };
    if (op[0] === '%') return (v) => { const ch = [...v], b = w.starts(ch); return b.length ? ch.slice(0, op === '%' ? b[0] : b.at(-1)).join('') : v; };
    // In the replacement an unquoted & stands for the text that was found.
    const into = (await this.pieces(rep, c, false)).flat();
    const put = (hit) => into.map((p) => (p.q ? p.v : p.v.replace(/\\&|&/g, (x) => (x === '&' ? hit : '&')))).join('');
    return async (v) => {
      if (!pat) return op === '/#' ? put('') + v : op === '/%' ? v + put('') : v;
      const ch = [...v];
      if (op === '/%') { const at = w.starts(ch).at(-1); return at == null ? v : ch.slice(0, at).join('') + put(ch.slice(at).join('')); }
      let out = '', i = 0;
      while (i <= ch.length) {
        await c.breathe();
        const end = w.ends(ch, i).at(-1) ?? -1;
        if (end > i || (end === i && ch.length === 0)) {
          out += put(ch.slice(i, end).join(''));
          if (out.length > MEMORY / 4) throw new BashError(ALLOC);
          i = end;
          if (op !== '//' || i >= ch.length) break;
          continue;
        }
        if (op === '/#' || i === ch.length) break;
        out += ch[i++];
      }
      return out + ch.slice(i).join('');
    };
  }

  // The output of a command as text. $(< file) is the file.
  async capture(src, c) {
    const { s } = c, tree = parse(src, s.aliases);
    const only = tree.items.length === 1 && tree.items[0].chain.length === 1 && tree.items[0].chain[0].node.cmds;
    if (only?.length === 1 && only[0].k === 'cmd' && !only[0].words.length && !only[0].assigns.length && only[0].redirs.length === 1 && only[0].redirs[0].op === '<') {
      const path = await this.text(only[0].redirs[0].word, c);
      try { s.sub = 0; return toText(this.fs.read(s.user, s.cwd, path)); } catch (e) { s.sub = 1; c.err(`${this.sign(s)}${path}: ${e.message}\n`); return ''; }
    }
    if ((c.depth || 0) >= DEEP) throw new BashError(FORK);
    const cc = { ...c, s: fork(s), tty: false, sets: null, depth: (c.depth || 0) + 1 }, parts = [];
    const gen = this.own(this.list(tree, cc), cc);
    let size = 0;
    for (;;) {
      const r = await gen.next();
      if (r.done) { s.sub = s.status = r.value; break; }
      const text = toText(plain(r.value));
      parts.push(text);
      if ((size += text.length) > MEMORY / 4) { gen.return(); throw new BashError(ALLOC); }
      await c.breathe();
    }
    return parts.join('').replaceAll('\0', '');
  }
  // <(command): the output waits in a file that a command can open.
  lend(text, s) {
    const path = `/dev/fd/${this.fd}`;
    this.fd = this.fd > 56 ? this.fd - 1 : 63;
    this.fs.plant(path, { type: 'f', mode: 0o600, uid: s.user.uid, gid: s.user.gid, data: text });
    return path;
  }

  // Whole numbers, as a BigInt.
  arith(src, s) {
    return arith(src, {
      get: (name, index) => { const v = this.lookup(name, s); return v instanceof Map ? v.get(String(index ?? 0)) : Array.isArray(v) ? v[index < 0 ? v.length + index : index ?? 0] : index ? undefined : v; },
      set: (name, index, text) => {
        if (s.fixed.has(name)) throw new BashError(`${name}: readonly variable`);
        const v = s.vars[name];
        if (v instanceof Map) v.set(String(index ?? 0), text);
        else if (Array.isArray(v) || index != null) { const list = Array.isArray(v) ? v : v == null ? [] : [v]; list[Math.min(WORDS, Math.max(0, index ?? 0))] = text; s.vars[name] = list; } else s.vars[name] = text;
      },
    });
  }
}

// Splits on $IFS. Blanks fold together. Any other separator can leave an empty field, given as null;
// '' at either end only means that there was a blank there.
export function cut(text, ifs) {
  if (!ifs) return [text];
  const blank = [...ifs].filter((x) => /\s/.test(x)).join(''), hard = [...ifs].filter((x) => !/\s/.test(x)).join('');
  const B = blank && `[${escapeRe(blank)}]`, H = hard && `[${escapeRe(hard)}]`;
  const parts = text.split(new RegExp(H ? (B ? `${B}*${H}${B}*|${B}+` : H) : `${B}+`));
  if (H) parts.forEach((p, i) => { if (p === '' && i < parts.length - 1 && (i > 0 || new RegExp(`^${B ? B + '*' : ''}${H}`).test(text))) parts[i] = null; });
  return parts;
}

/* ---------- a{1,2}b -> a1b a2b, {1..3} -> 1 2 3 ---------- */

function braced(segs) {
  if (!segs.some((x) => x.k === 's' && !x.q && x.v.includes('{'))) return [segs];
  // Single letters where braces count, whole segments where they do not.
  const toks = segs.flatMap((x) => (x.k === 's' && !x.q ? [...x.v] : [x]));
  return expand(toks).map((list) => {
    const out = [];
    for (const t of list) if (typeof t !== 'string') out.push(t); else if (out.at(-1)?.loose) out.at(-1).v += t; else out.push({ k: 's', v: t, q: false, loose: true });
    return out;
  });
}
function expand(toks) {
  for (let i = 0; i < toks.length; i++) {
    if (toks[i] !== '{') continue;
    const commas = [i];
    let depth = 0, end = -1;
    for (let j = i; j < toks.length && end < 0; j++) {
      if (toks[j] === '{') depth++;
      else if (toks[j] === '}' && --depth === 0) end = j;
      else if (toks[j] === ',' && depth === 1) commas.push(j);
    }
    if (end < 0) continue;
    const inside = commas.length > 1
      ? commas.flatMap((at, k) => expand(toks.slice(at + 1, commas[k + 1] ?? end)))
      : range(toks.slice(i + 1, end))?.map((v) => [...v]);
    if (!inside) continue;
    const head = toks.slice(0, i), tail = expand(toks.slice(end + 1));
    if (inside.length * tail.length > WORDS) throw new BashError('Argument list too long');
    return inside.flatMap((m) => tail.map((t) => [...head, ...m, ...t]));
  }
  return [toks];
}
function range(toks) {
  if (toks.some((t) => typeof t !== 'string')) return null;
  const m = /^(?:(-?\d+)\.\.(-?\d+)|([a-zA-Z])\.\.([a-zA-Z]))(?:\.\.(-?\d+))?$/.exec(toks.join(''));
  if (!m) return null;
  const [a, b] = m[1] != null ? [+m[1], +m[2]] : [m[3].charCodeAt(0), m[4].charCodeAt(0)], step = Math.abs(+(m[5] || 1)) || 1;
  if (Math.abs(b - a) / step > WORDS) throw new BashError('Argument list too long');
  const wide = m[1] != null && [m[1], m[2]].some((x) => /^-?0\d/.test(x)) ? Math.max(m[1].length, m[2].length) : 0;
  const pad = (n) => (n < 0 ? '-' + String(-n).padStart(wide - 1, '0') : String(n).padStart(wide, '0'));
  return Array.from({ length: Math.floor(Math.abs(b - a) / step) + 1 }, (_, i) => { const v = a + Math.sign(b - a) * i * step; return m[1] != null ? pad(v) : String.fromCharCode(v); });
}

/* ---------- history: !! !$ !cat !-2 ^old^new ---------- */

// -> { line, changed } or throws.
export function historyExpand(line, past) {
  const quick = /^\^([^^]+)\^([^^]*)(?:\^(.*))?$/.exec(line);
  if (quick) {
    const last = past.at(-1);
    if (!last?.includes(quick[1])) throw new BashError(`:s^${quick[1]}^${quick[2]}: substitution failed`);
    return { line: last.replace(quick[1], () => quick[2]) + (quick[3] || ''), changed: true };
  }
  let out = '', single = false, double = false, changed = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !double) single = !single;
    if (ch === '"' && !single) double = !double;
    if (ch === '\\' && !single && i + 1 < line.length) { out += ch + line[++i]; continue; }
    const free = ch !== '!' || single || (line[i - 1] === '[' && line.includes(']', i)) || line[i - 1] === '$' || (line[i - 1] === '{' && line[i - 2] === '$');
    const m = !free && /^!(?:(!|-?\d+|\?[^?\s]+\??|[A-Za-z_./~][^\s;|&"'():$^*]*)(?::?([$^*])|:(\d+))?|([$^*]))/.exec(line.slice(i));
    if (!m) { out += ch; continue; }
    const key = m[1] ?? '!', part = m[2] ?? m[3] ?? m[4];
    let hit;
    if (key === '!') hit = past.at(-1);
    else if (/^-?\d+$/.test(key)) hit = +key < 0 ? past.at(+key) : past[key - 1];
    else { const text = key.replace(/^\?|\?$/g, ''); hit = past.findLast((p) => (key[0] === '?' ? p.includes(text) : p.startsWith(text))); }
    if (hit != null && part != null) { const words = hit.trim().split(/\s+/); hit = part === '$' ? words.at(-1) : part === '^' ? words[1] : part === '*' ? words.slice(1).join(' ') : words[part]; }
    if (hit == null) throw new BashError(`${m[0]}: event not found`);
    out += hit;
    if (out.length > VARIABLE) throw new BashError(ALLOC);
    changed = true;
    i += m[0].length - 1;
  }
  return { line: out, changed };
}
