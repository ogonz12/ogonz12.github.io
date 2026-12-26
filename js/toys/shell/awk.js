// A small awk: patterns, fields, arrays, functions, printf, getline, and output into files and pipes.
// Statements and expressions are generators, so a long loop can pause for the page, be stopped with
// Ctrl+C, and run a command in the middle of an expression.

import { format, stdin, toText } from './kit.js';
import { Usage, Stream, fork } from './bash.js';
import { FsError } from './fs.js';
import { compile } from './regex.js';

const KEYS = new Set(['BEGIN', 'END', 'function', 'if', 'else', 'while', 'for', 'do', 'break', 'continue', 'next', 'nextfile', 'exit', 'return', 'delete', 'in', 'getline', 'print', 'printf']);
const BUILT = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'sprintf', 'sin', 'cos', 'atan2', 'exp', 'log', 'sqrt', 'int', 'rand', 'srand', 'tolower', 'toupper', 'system', 'close', 'fflush', 'systime']);
const OPS = ['**=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '^=', '**', '==', '<=', '>=', '!=', '!~', '>>', '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '>', '<', '|', '?', ':', '~', '$', '='];
const ASSIGN = { '=': '', '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%', '^=': '^', '**=': '^' };
const STARTS = new Set(['num', 'str', 'name', 'call', 'built', '$', '(', '!', '-', '+', '++', '--', 're']);

class Stop extends Error { constructor(what, status) { super(what); this.what = what; this.status = status; } }
const PAUSE = { pause: true };
const wrong = (line, m) => new Usage(`awk: line ${line}: ${m}`, 2);

/* ---------- text -> tokens ---------- */

function lex(src) {
  const toks = [];
  let i = 0, line = 1;
  const put = (t, v) => toks.push({ t, v, line });
  const quoted = (end) => {
    let out = '';
    for (i++; src[i] !== end; i++) {
      if (src[i] === undefined || src[i] === '\n') throw wrong(line, `runaway ${end === '/' ? 'regular expression' : 'string constant'} ${end}${out.slice(0, 20)} ...`);
      if (src[i] !== '\\') { out += src[i]; continue; }
      const next = src[++i] ?? '';
      if (end === '/') { out += next === '/' ? '/' : '\\' + next; continue; }
      const oct = /^[0-7]{1,3}/.exec(src.slice(i));
      if (oct) { out += String.fromCharCode(parseInt(oct[0], 8)); i += oct[0].length - 1; } else out += { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', '/': '/', '\n': '' }[next] ?? '\\' + next;
    }
    i++;
    return out;
  };
  while (i < src.length) {
    const ch = src[i], rest = src.slice(i, i + 200);
    let m;
    if (ch === '\n') { put('nl'); line++; i++; } else if (/\s/.test(ch)) i++;
    else if (ch === '\\' && src[i + 1] === '\n') { i += 2; line++; } else if (ch === '#') while (i < src.length && src[i] !== '\n') i++;
    else if ((m = /^0[xX][0-9a-fA-F]+|^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) { put('num', Number(m[0])); i += m[0].length; } else if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
      i += m[0].length;
      const w = m[0] === 'func' ? 'function' : m[0];
      put(KEYS.has(w) ? w : BUILT.has(w) ? 'built' : src[i] === '(' ? 'call' : 'name', w);
    } else if (ch === '"') put('str', quoted('"'));
    else if (ch === '/' && !['num', 'str', 'name', 'built', ')', ']', '$', '++', '--'].includes(toks.at(-1)?.t)) {
      const p = quoted('/');
      try { put('re', compile(p)); } catch (e) { throw wrong(line, `regular expression compile failed (${e.message})\n${p}`); }
    } else {
      const op = OPS.find((o) => src.startsWith(o, i));
      if (!op) throw wrong(line, `syntax error at or near ${ch}`);
      put(op === '**' ? '^' : op);
      i += op.length;
    }
  }
  put('eof');
  return toks;
}

/* ---------- tokens -> program ---------- */

function parseAwk(src) {
  const toks = lex(src);
  let i = 0, noIn = false, noGt = false;
  const is = (...t) => t.includes(toks[i].t);
  const fail = () => { const x = toks[i]; throw x.t === 'eof' ? wrong(x.line, depth ? 'missing } near end of file' : 'syntax error at or near end of line') : wrong(x.line, `syntax error at or near ${x.t === 'nl' ? 'end of line' : x.v && typeof x.v !== 'object' ? x.v : x.t}`); };
  const take = (t) => { if (toks[i].t !== t) return null; return toks[i++]; };
  const need = (t) => take(t) || fail();
  const nls = () => { while (is('nl')) i++; };
  const ends = () => { while (is('nl', ';')) i++; };
  let depth = 0;

  /* statements */
  const block = () => {
    need('{');
    depth++;
    const list = [];
    for (ends(); !is('}'); ends()) { if (is('eof')) fail(); list.push(statement()); }
    need('}');
    depth--;
    return { k: 'block', list };
  };
  const paren = () => { need('('); const e = open(expr); need(')'); return e; };
  const body = () => { if (take(';')) return { k: 'block', list: [] }; nls(); return statement(); };
  const statement = () => {
    if (is('{')) return block();
    if (take('if')) {
      const cond = paren(), yes = body(), at = i;
      ends();
      if (take('else')) return { k: 'if', cond, yes, no: body() };
      i = at;
      return { k: 'if', cond, yes };
    }
    if (take('while')) return { k: 'while', cond: paren(), body: body() };
    if (take('do')) { const b = body(); ends(); need('while'); return finish({ k: 'do', cond: paren(), body: b }); }
    if (take('for')) {
      need('(');
      if (is('name') && toks[i + 1].t === 'in' && toks[i + 2].t === 'name' && toks[i + 3].t === ')') { const name = toks[i].v, list = toks[i + 2].v; i += 4; return { k: 'each', name, list, body: body() }; }
      const init = is(';') ? null : simple();
      need(';'); nls();
      const cond = is(';') ? null : expr();
      need(';'); nls();
      const step = is(')') ? null : simple();
      need(')');
      return { k: 'for', init, cond, step, body: body() };
    }
    return finish(simple());
  };
  const finish = (n) => { if (!is('}') && !take(';') && !take('nl') && !is('eof')) fail(); return n; };
  const simple = () => {
    const line = toks[i].line;
    for (const k of ['next', 'nextfile', 'break', 'continue']) if (take(k)) return { k };
    for (const k of ['exit', 'return']) if (take(k)) return { k, v: is(';', 'nl', '}', 'eof') ? null : expr() };
    if (take('delete')) { const name = need('name').v; return { k: 'delete', name, at: is('[') ? index() : null }; }
    const k = is('print', 'printf') && toks[i++].t;
    if (!k) return { k: 'expr', e: expr() };
    const was = noGt;
    noGt = true;
    let args = [];
    if (!is(';', 'nl', '}', 'eof', '>', '>>', '|')) { args = list(); if (args.length === 1 && args[0].k === 'group') args = args[0].list; }
    let to = null, how = null;
    if (is('>', '>>', '|')) { how = toks[i++].t; to = join(); }
    noGt = was;
    if (k === 'printf' && !args.length) throw wrong(line, 'no arguments in call to printf');
    return { k, args, how, to };
  };

  /* expressions, from the loosest operator to the tightest */
  const open = (fn) => { const was = [noIn, noGt]; noIn = noGt = false; const r = fn(); [noIn, noGt] = was; return r; };
  const list = () => { const out = [expr()]; while (take(',')) { nls(); out.push(expr()); } return out; };
  const index = () => { need('['); const at = open(list); need(']'); return at; };
  const settable = (n) => ['var', 'item', 'field'].includes(n.k);
  const expr = () => {
    const left = choice();
    if (!(toks[i].t in ASSIGN) || !settable(left)) return left;
    const op = ASSIGN[toks[i++].t];
    nls();
    return { k: 'set', op, left, right: expr() };
  };
  const choice = () => {
    const cond = either();
    if (!take('?')) return cond;
    nls();
    const yes = expr();
    nls(); need(':'); nls();
    return { k: 'choice', cond, yes, no: expr() };
  };
  const chain = (next, ...ops) => () => { let a = next(); while (is(...ops)) { const op = toks[i++].t; nls(); a = { k: op, a, b: next() }; } return a; };
  const member = () => { let a = matching(); while (!noIn && is('in')) { i++; a = { k: 'in', at: a.k === 'group' ? a.list : [a], name: need('name').v }; } return a; };
  const both = chain(member, '&&'), either = chain(both, '||');
  const compare = () => {
    let a = join();
    if (is('<', '<=', '==', '!=', '>=') || (is('>') && !noGt)) { const op = toks[i++].t; a = { k: 'cmp', op, a, b: join() }; }
    while (is('|') && toks[i + 1].t === 'getline') { i += 2; a = { k: 'getline', cmd: a, into: place() }; }
    return a;
  };
  const matching = chain(compare, '~', '!~');
  const join = () => { let a = sum(); while (STARTS.has(toks[i].t) && !is('+', '-', '!', 're', '++', '--')) a = { k: 'join', a, b: sum() }; return a; };
  const unary = () => { for (const op of ['!', '-', '+']) if (take(op)) return { k: 'un', op, a: unary() }; return power(); };
  const power = () => { const a = postfix(); return take('^') ? { k: '^', a, b: is('-', '+', '!') ? unary() : power() } : a; };
  const product = chain(unary, '*', '/', '%'), sum = chain(product, '+', '-');
  const postfix = () => { const a = primary(); if (settable(a) && is('++', '--')) return { k: 'step', op: toks[i++].t[0], a, post: true }; return a; };
  const place = () => (is('name', '$') ? primary() : null);
  const primary = () => {
    const x = toks[i++];
    switch (x.t) {
      case 'num': case 'str': return { k: 'const', v: x.v };
      case 're': return { k: 're', re: x.v };
      case 'name': return is('[') ? { k: 'item', name: x.v, at: index() } : { k: 'var', name: x.v };
      case '$': return { k: 'field', a: is('++', '--', '-') ? unary() : primary() };
      case '++': case '--': { const a = primary(); if (!settable(a)) fail(); return { k: 'step', op: x.t[0], a }; }
      case '-': case '+': case '!': i--; return unary();
      case 'getline': { const into = place(); return { k: 'getline', into, file: take('<') ? primary() : null }; }
      case '(': {
        const l = open(list);
        need(')');
        return l.length > 1 || (is('in') && l[0].k === 'group') ? { k: 'group', list: l } : { k: 'paren', a: l[0] };
      }
      case 'call': case 'built': {
        let args = [];
        if (take('(')) { nls(); if (!is(')')) args = open(list); nls(); need(')'); } else if (x.v !== 'length') fail();
        return { k: x.t, name: x.v, args, line: x.line };
      }
    }
    i--;
    return fail();
  };

  const prog = { begin: [], end: [], rules: [], funcs: { __proto__: null } };
  for (ends(); !is('eof'); ends()) {
    if (take('function')) {
      const name = toks[i++].v, params = [];
      need('(');
      while (!is(')')) { params.push(need('name').v); if (!take(',')) break; nls(); }
      need(')'); nls();
      prog.funcs[name] = { params, body: block() };
    } else if (take('BEGIN')) prog.begin.push(block());
    else if (take('END')) prog.end.push(block());
    else {
      const from = is('{') ? null : expr(), to = from && take(',') ? (nls(), expr()) : null;
      prog.rules.push({ from, to, on: false, body: is('{') ? block() : null });
    }
  }
  return prog;
}

/* ---------- values ---------- */

// Text that came from outside and looks like a number is both: { s, n }.
const LOOKS = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;
const look = (s) => (LOOKS.test(s) ? { s, n: Number(s) } : s);
const num = (v) => (typeof v === 'number' ? v : v == null ? 0 : typeof v === 'object' ? v.n : Number(/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(v)?.[0] ?? 0));
const isNum = (v) => typeof v === 'number' || v == null || typeof v === 'object';
const truth = (v) => (typeof v === 'string' ? v !== '' : num(v) !== 0);

/* ---------- running it ---------- */

export async function* awk(c) {
  const args = [...c.args], set = [];
  let fs = ' ', src = null;
  while (/^-./.test(args[0] ?? '') && args[0] !== '--') {
    const a = args.shift(), value = () => a.slice(2) || (args.shift() ?? '');
    if (a.startsWith('-F')) fs = value();
    else if (a.startsWith('-v')) set.push(value());
    else if (a.startsWith('-f')) { const p = value(); try { src = (src == null ? '' : src + '\n') + toText(c.fs.read(c.s.user, c.s.cwd, p)); } catch (e) { throw new Usage(`awk: cannot open ${p} (${e.message})`, 2); } } else if (/^(-W|--version|-V)/.test(a)) { yield 'mawk 1.3.4 20250131\n'; return 0; } else throw new Usage(`awk: not an option: ${a}`, 2);
  }
  if (args[0] === '--') args.shift();
  src ??= args.shift();
  if (src == null) throw new Usage('Usage: awk [-F value] [-v var=value] [program | -f file] [file ...]', 2);

  const prog = parseAwk(src);
  const globals = new Map(Object.entries({ FS: fs === 't' ? '\t' : fs, OFS: ' ', ORS: '\n', RS: '\n', NR: 0, FNR: 0, SUBSEP: '\x1c', RSTART: 0, RLENGTH: -1, CONVFMT: '%.6g', OFMT: '%.6g', FILENAME: '' }));
  const plainText = (v) => look(v.replace(/\\([ntr\\"])/g, (_, k) => ({ n: '\n', t: '\t', r: '\r' }[k] ?? k)));
  globals.set('FS', str(plainText(str(globals.get('FS')))));
  globals.set('ENVIRON', new Map([...c.s.exported].map((k) => [k, look(String(c.s.vars[k] ?? ''))])));
  globals.set('ARGV', new Map(['awk', ...args].map((v, i) => [String(i), look(v)])));
  globals.set('ARGC', args.length + 1);
  for (const v of set) { const [k, t] = v.split(/=(.*)/s); if (t === undefined || !/^[A-Za-z_]\w*$/.test(k)) throw new Usage(`awk: improper assignment: -v ${v}`, 2); globals.set(k, plainText(t)); }

  let record = '', fields = [], stale = false, dirty = false; // stale: not split yet. dirty: $0 needs joining again
  let frame = null, calls = 0;
  const regs = new Map(), files = new Set(), pipes = new Map(), reading = new Map();

  function str(v) { return typeof v === 'string' ? v : v == null ? '' : typeof v === 'object' ? v.s : Number.isInteger(v) && Math.abs(v) < 2 ** 63 ? BigInt(v).toString() : format(globals.get('CONVFMT'), [v]).text; }
  const show = (v) => (typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v) ? format(str(globals.get('OFMT')), [v]).text : str(v));
  const regex = (p) => {
    if (!regs.has(p)) { if (regs.size > 200) regs.clear(); try { regs.set(p, compile(p)); } catch (e) { throw new Usage(`awk: run time error: regular expression compile failed (${e.message})\n${p}`, 2); } }
    return regs.get(p);
  };
  const cutUp = (text, sep) => {
    if (sep === ' ') return text.trim() ? text.trim().split(/\s+/) : [];
    if (text === '') return [];
    if (sep === '') return [...text];
    if (sep.length === 1 && sep !== '\\') return text.split(globals.get('RS') === '' && sep !== '\n' ? new RegExp(`[\\n${/[\]\\^-]/.test(sep) ? '\\' : ''}${sep}]`) : sep);
    const out = [];
    let at = 0;
    for (const m of regex(sep).all(text)) if (m.end > m.index) { out.push(text.slice(at, m.index)); at = m.end; }
    return [...out, text.slice(at)];
  };
  const load = (text) => { record = text; stale = true; dirty = false; };
  const split = () => { if (stale) { fields = cutUp(record, str(globals.get('FS'))); stale = false; } };
  const field = (n) => {
    if (n < 0) throw new Usage(`awk: run time error: negative field index $${n}`, 2);
    if (n === 0) { if (dirty) { record = fields.join(str(globals.get('OFS'))); dirty = false; } return look(record); }
    split();
    return n <= fields.length ? look(fields[n - 1]) : undefined;
  };
  const setField = (n, v) => {
    if (n === 0) { load(str(v)); return; }
    if (n < 0 || n > 20000) throw new Usage(`awk: run time error: ${n < 0 ? 'negative field index' : 'too many fields'} $${n}`, 2);
    split();
    while (fields.length < n) fields.push('');
    fields[n - 1] = str(v);
    dirty = true;
  };
  const scope = (name) => (frame?.has(name) ? frame : globals);
  const array = (name) => {
    const s = scope(name);
    let v = s.get(name);
    if (v === undefined) s.set(name, v = new Map());
    if (!(v instanceof Map)) throw new Usage(`awk: run time error: ${name} is not an array`, 2);
    return v;
  };
  const get = (name) => { if (name === 'NF') { split(); return fields.length; } return scope(name).get(name); };
  const put = (name, v) => {
    if (name === 'NF') { split(); const n = Math.max(0, Math.min(20000, Math.trunc(num(v)))); while (fields.length < n) fields.push(''); fields.length = n; dirty = true; return; }
    scope(name).set(name, v);
  };
  const math = (op, a, b) => {
    if ((op === '/' || op === '%') && b === 0) throw new Usage(`awk: division by zero${op === '%' ? ' in %' : ''}`, 2);
    return op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : op === '%' ? a % b : a ** b;
  };

  function* key(at) { const parts = []; for (const e of at) parts.push(str(yield* ev(e))); return parts.join(str(globals.get('SUBSEP'))); }
  // Where a value is stored: { get, set }
  function* ref(n) {
    if (n.k === 'paren') return yield* ref(n.a);
    if (n.k === 'var') return { get: () => get(n.name), set: (v) => put(n.name, v) };
    if (n.k === 'field') { const at = Math.trunc(num(yield* ev(n.a))); return { get: () => field(at), set: (v) => setField(at, v) }; }
    const list = array(n.name), at = yield* key(n.at);
    if (list.size > 100000) throw new Usage('awk: out of memory', 2);
    return { get: () => list.get(at), set: (v) => list.set(at, v) };
  }
  function* ev(n) {
    switch (n.k) {
      case 'const': return n.v;
      case 'paren': return yield* ev(n.a);
      case 'group': { let v; for (const e of n.list) v = yield* ev(e); return v; }
      case 'var': return get(n.name);
      case 'field': return field(Math.trunc(num(yield* ev(n.a))));
      case 'item': { const list = array(n.name), at = yield* key(n.at); if (!list.has(at)) list.set(at, undefined); return list.get(at); }
      case 're': return n.re.test(str(field(0))) ? 1 : 0;
      case 'set': {
        const v = yield* ev(n.right), to = yield* ref(n.left);
        const x = n.op ? math(n.op, num(to.get()), num(v)) : v;
        if (x instanceof Map) throw new Usage('awk: run time error: cannot use an array as a value', 2);
        to.set(x);
        return x;
      }
      case 'step': { const at = yield* ref(n.a), old = num(at.get()), now = old + (n.op === '+' ? 1 : -1); at.set(now); return n.post ? old : now; }
      case 'choice': return yield* ev(truth(yield* ev(n.cond)) ? n.yes : n.no);
      case '||': return truth(yield* ev(n.a)) || truth(yield* ev(n.b)) ? 1 : 0;
      case '&&': return truth(yield* ev(n.a)) && truth(yield* ev(n.b)) ? 1 : 0;
      case 'in': { const at = yield* key(n.at); return array(n.name).has(at) ? 1 : 0; }
      case '~': case '!~': { const s = str(yield* ev(n.a)), re = n.b.k === 're' ? n.b.re : regex(str(yield* ev(n.b))); return re.test(s) === (n.k === '~') ? 1 : 0; }
      case 'cmp': {
        let a = yield* ev(n.a), b = yield* ev(n.b);
        if (isNum(a) && isNum(b)) { a = num(a); b = num(b); } else { a = str(a); b = str(b); }
        return (n.op === '<' ? a < b : n.op === '<=' ? a <= b : n.op === '==' ? a === b : n.op === '!=' ? a !== b : n.op === '>' ? a > b : a >= b) ? 1 : 0;
      }
      case 'join': { const v = str(yield* ev(n.a)) + str(yield* ev(n.b)); if (v.length > 1e6) throw new Usage('awk: out of memory', 2); return v; }
      case 'un': { const v = yield* ev(n.a); return n.op === '!' ? +!truth(v) : n.op === '-' ? -num(v) : num(v); }
      case 'getline': return yield* getline(n);
      case 'call': return yield* call(n);
      case 'built': return yield* built(n);
    }
    return math(n.k, num(yield* ev(n.a)), num(yield* ev(n.b)));
  }
  function* getline({ cmd, file, into }) {
    let line;
    if (cmd || file) {
      const name = str(yield* ev(cmd || file));
      if (!reading.has(name)) {
        let text;
        if (cmd) text = yield { cmd: name, keep: true };
        else { try { text = toText(c.fs.read(c.s.user, c.s.cwd, name)); } catch (e) { if (!(e instanceof FsError)) throw e; return -1; } }
        reading.set(name, Stream.of(text));
      }
      line = yield { line: reading.get(name) };
      if (line == null) return 0;
      if (cmd) globals.set('NR', num(globals.get('NR')) + 1);
    } else { line = yield { next: true }; if (line == null) return 0; }
    if (into) (yield* ref(into)).set(look(line)); else load(line);
    return 1;
  }
  function* call({ name, args: given, line }) {
    const fn = prog.funcs[name];
    if (!fn) throw wrong(line, `function ${name} never defined`);
    if (given.length > fn.params.length) throw wrong(line, `too many arguments in call to ${name}`);
    if (++calls > 400) throw new Usage('awk: function calls nested too deeply', 2);
    const next = new Map(), late = [];
    for (const [i, p] of fn.params.entries()) {
      const a = given[i], v = a && (a.k === 'var' ? get(a.name) : yield* ev(a));
      next.set(p, v);
      if (a?.k === 'var' && v === undefined) late.push([a.name, p]);
    }
    const was = frame;
    frame = next;
    let back;
    try { back = yield* run(fn.body); } finally { frame = was; calls--; }
    for (const [outer, p] of late) if (next.get(p) instanceof Map) scope(outer).set(outer, next.get(p)); // the function made a list of it
    return back?.k === 'return' ? back.v : undefined;
  }
  function* built({ name, args: a, line }) {
    if (name === 'length') { const v = a[0] ? (a[0].k === 'var' ? get(a[0].name) : yield* ev(a[0])) : field(0); return v instanceof Map ? v.size : [...str(v)].length; }
    if (name === 'split') {
      const text = str(yield* ev(a[0])), sep = !a[2] ? str(globals.get('FS')) : a[2].k === 're' ? null : str(yield* ev(a[2])), list = array(a[1].name);
      let parts;
      if (sep == null) { parts = []; let at = 0; for (const m of a[2].re.all(text)) if (m.end > m.index) { parts.push(text.slice(at, m.index)); at = m.end; } parts = text === '' ? [] : [...parts, text.slice(at)]; } else parts = cutUp(text, sep);
      list.clear();
      parts.forEach((p, i) => list.set(String(i + 1), look(p)));
      return parts.length;
    }
    if (name === 'sub' || name === 'gsub') {
      const re = a[0].k === 're' ? a[0].re : regex(str(yield* ev(a[0]))), put_ = str(yield* ev(a[1])), at = yield* ref(a[2] ?? { k: 'field', a: { k: 'const', v: 0 } });
      if (a[2] && !['var', 'item', 'field'].includes(a[2].k)) throw wrong(line, `improper use of ${name}`);
      const text = str(at.get());
      let out = '', from = 0, n = 0;
      for (const m of re.all(text)) { out += text.slice(from, m.index) + put_.replace(/\\\\|\\&|&/g, (x) => (x === '&' ? m.groups[0] : x[1])); from = m.end; n++; if (name === 'sub') break; }
      if (n) at.set(out + text.slice(from));
      return n;
    }
    if (name === 'match') {
      const text = str(yield* ev(a[0])), m = (a[1].k === 're' ? a[1].re : regex(str(yield* ev(a[1])))).exec(text);
      globals.set('RSTART', m ? m.index + 1 : 0);
      globals.set('RLENGTH', m ? m.end - m.index : -1);
      return m ? m.index + 1 : 0;
    }
    const v = [];
    for (const e of a) v.push(yield* ev(e));
    switch (name) {
      case 'substr': { const ch = [...str(v[0])], from = Math.round(num(v[1])), to = v.length > 2 ? from + Math.round(num(v[2])) : Infinity; return ch.slice(Math.max(0, from - 1), Math.max(0, to - 1)).join(''); }
      case 'index': return str(v[0]).indexOf(str(v[1])) + 1;
      case 'sprintf': return printed(v);
      case 'tolower': return str(v[0]).toLowerCase();
      case 'toupper': return str(v[0]).toUpperCase();
      case 'int': return Math.trunc(num(v[0]));
      case 'atan2': return Math.atan2(num(v[0]), num(v[1]));
      case 'rand': return Math.random();
      case 'srand': return 0;
      case 'systime': return Math.floor(Date.now() / 1000);
      case 'fflush': return 0;
      case 'system': return yield { cmd: str(v[0]) };
      case 'close': { const f = str(v[0]); files.delete(f); reading.delete(f); if (pipes.has(f)) { const input = pipes.get(f); pipes.delete(f); return yield { cmd: f, input }; } return 0; }
    }
    return Math[name](num(v[0])); // sin cos exp log sqrt
  }
  const printed = ([p, ...rest]) => {
    const { text, used } = format(str(p), rest.map((x) => (x == null ? '' : typeof x === 'object' ? x.s : x)), { once: true });
    if (used > rest.length) throw new Usage('awk: not enough arguments to satisfy format string', 2);
    return text;
  };

  function* output({ how, to }, text) {
    if (!to) { yield text; return; }
    const name = str(yield* ev(to));
    if (how === '|') { const had = pipes.get(name) ?? ''; if (had.length > 1e6) throw new Usage('awk: out of memory', 2); pipes.set(name, had + text); return; }
    if (name === '/dev/stdout' || name === '-') { yield text; return; }
    if (name === '/dev/stderr') { c.err(text); return; }
    try { c.fs.write(c.s.user, c.s.cwd, name, text, { append: how === '>>' || files.has(name) }); } catch (e) { throw new Usage(`awk: cannot open "${name}" for output (${e.message})`, 2); }
    files.add(name);
  }
  // Returns a signal for break, continue and return. next and exit are thrown.
  function* run(n) {
    switch (n.k) {
      case 'block': for (const x of n.list) { const s = yield* run(x); if (s) return s; } return null;
      case 'expr': yield* ev(n.e); return null;
      case 'print': { const v = []; for (const e of n.args) v.push(show(yield* ev(e))); yield* output(n, (n.args.length ? v.join(str(globals.get('OFS'))) : str(field(0))) + str(globals.get('ORS'))); return null; }
      case 'printf': { const v = []; for (const e of n.args) v.push(yield* ev(e)); yield* output(n, printed(v)); return null; }
      case 'if': return truth(yield* ev(n.cond)) ? yield* run(n.yes) : n.no ? yield* run(n.no) : null;
      case 'each': for (const k of [...array(n.list).keys()]) { if (!array(n.list).has(k)) continue; put(n.name, k); const s = yield* run(n.body); if (s?.k === 'break') break; if (s?.k === 'return') return s; } return null;
      case 'for': case 'while': case 'do': {
        if (n.init) yield* run(n.init);
        for (let first = n.k === 'do'; first || !n.cond || truth(yield* ev(n.cond)); first = false) {
          yield PAUSE;
          const s = yield* run(n.body);
          if (s?.k === 'break') break;
          if (s?.k === 'return') return s;
          if (n.step) yield* run(n.step);
        }
        return null;
      }
      case 'delete': if (n.at) array(n.name).delete(yield* key(n.at)); else array(n.name).clear(); return null;
      case 'return': return { k: 'return', v: n.v ? yield* ev(n.v) : undefined };
      case 'exit': throw new Stop('exit', n.v ? Math.trunc(num(yield* ev(n.v))) & 255 : null);
      case 'next': case 'nextfile': throw new Stop(n.k);
    }
    return n; // break, continue
  }

  /* reading */
  let at = 1, current = null, opened = false;
  async function nextFile() {
    for (; at < num(globals.get('ARGC')); at++) {
      const name = str(array('ARGV').get(String(at)));
      const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(name);
      if (name === '') continue;
      if (m) { put(m[1], plainText(m[2])); continue; }
      at++;
      opened = true;
      globals.set('FILENAME', name);
      globals.set('FNR', 0);
      if (name === '-') return stdin(c);
      try { return Stream.of(c.fs.read(c.s.user, c.s.cwd, name)); } catch (e) { if (!(e instanceof FsError)) throw e; throw new Usage(`awk: cannot open ${name} (${e.message})`, 2); }
    }
    if (opened) return null;
    opened = true;
    return stdin(c);
  }
  async function nextRecord() {
    for (;;) {
      current ??= await nextFile();
      if (!current) return null;
      const rs = str(globals.get('RS'));
      let line;
      if (rs === '\n') line = await current.line();
      else {
        if (!current.parts) {
          const text = await current.text();
          current.parts = rs === '' ? text.replace(/^\n+|\n+$/g, '').split(/\n{2,}/) : rs.length === 1 ? text.split(rs) : (() => { const out = []; let from = 0; for (const m of regex(rs).all(text)) if (m.end > m.index) { out.push(text.slice(from, m.index)); from = m.end; } return [...out, text.slice(from)]; })();
          if (current.parts.at(-1) === '') current.parts.pop();
        }
        line = current.parts.shift();
      }
      if (line == null) { current = null; continue; }
      globals.set('NR', num(globals.get('NR')) + 1);
      globals.set('FNR', num(globals.get('FNR')) + 1);
      return line;
    }
  }
  async function* shell({ cmd, input, keep }) {
    const cc = { ...c, s: { ...fork(c.s), shell: 'sh', aliases: {} }, stdin: input != null ? Stream.of(input) : c.stdin, tty: c.tty && !keep };
    const gen = c.sh.script(cmd, cc);
    if (!keep) return yield* gen;
    let out = '';
    for (;;) { const r = await gen.next(); if (r.done) return out; out += toText(r.value?.node ? r.value.text : r.value); await c.breathe(); }
  }
  // Runs a generator and answers what it asks for.
  async function* drive(gen) {
    for (let back; ;) {
      const { done, value } = gen.next(back);
      back = undefined;
      if (done) return value;
      if (value === PAUSE) await c.breathe();
      else if (typeof value === 'string') yield value;
      else if (value.line) back = await value.line.line();
      else if (value.next) back = await nextRecord();
      else back = yield* shell(value);
    }
  }

  let status = 0;
  try {
    for (const b of prog.begin) yield* drive(run(b));
    if (prog.rules.length || prog.end.length) {
      for (let line; (line = await nextRecord()) != null;) {
        await c.breathe();
        load(line);
        try {
          for (const r of prog.rules) {
            if (r.to) {
              if (!r.on && !truth(yield* drive(ev(r.from)))) continue;
              r.on = !truth(yield* drive(ev(r.to)));
            } else if (r.from && !truth(yield* drive(ev(r.from)))) continue;
            if (r.body) yield* drive(run(r.body)); else yield str(field(0)) + str(globals.get('ORS'));
          }
        } catch (e) { if (!(e instanceof Stop) || e.what === 'exit') throw e; if (e.what === 'nextfile') current = null; }
      }
    }
  } catch (e) { if (!(e instanceof Stop)) throw e; status = e.status ?? 0; }
  try { for (const b of prog.end) yield* drive(run(b)); } catch (e) { if (!(e instanceof Stop)) throw e; status = e.status ?? status; }
  for (const [cmd, input] of pipes) yield* shell({ cmd, input });
  return status;
}
