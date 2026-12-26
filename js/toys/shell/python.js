// A small Python, for the one-liners that people bring along: numbers of any size, text, bytes, lists, if, for,
// while and a few modules. No def, class, lambda or try. It says so when somebody asks for them.
import { opts, linesOf } from './kit.js';
import { FsError, concat, toBytes, toText, byName } from './fs.js';
import { toB64, sum } from './bytes.js';

class PyError extends Error {}
class TooSmall extends Error {} // something the real one has and this one does not
class Leave { constructor(what, status = 0) { this.what = what; this.status = status; } } // break, continue, exit()
class Tuple extends Array { static of(list) { const t = new Tuple(); for (const x of list) t.push(x); return t; } }
class Module { constructor(name, kids) { this.name = name; Object.assign(this, { kids: { __proto__: null, ...kids } }); } }
const oops = (kind, m) => new PyError(m ? `${kind}: ${m}` : kind);
const syntax = (m = 'invalid syntax') => oops('SyntaxError', m);
const MOST = 1 << 20, BIG = 1n << 80000n; // letters or items, and the largest number
const full = (n) => { if (n > MOST) throw oops('MemoryError'); };

/* ---------- values ---------- */

const isBytes = (v) => v instanceof Uint8Array, isInt = (v) => typeof v === 'bigint' || typeof v === 'boolean', isNum = (v) => isInt(v) || typeof v === 'number';
const latin = (b) => Array.from(b, (x) => String.fromCharCode(x)).join('');
const typeOf = (v) => (v === null ? 'NoneType' : typeof v === 'boolean' ? 'bool' : typeof v === 'bigint' ? 'int' : typeof v === 'number' ? 'float' : typeof v === 'string' ? 'str' : isBytes(v) ? 'bytes' : v instanceof Tuple ? 'tuple' : Array.isArray(v) ? 'list' : v instanceof Map ? 'dict' : v instanceof Set ? 'set' : v instanceof Module ? 'module' : 'builtin_function_or_method');
const inner = (v, bytes) => { const q = v.includes("'") && !v.includes('"') ? '"' : "'"; return q + v.replace(/[\\\n\r\t\x00-\x1f\x7f]|['"]/g, (x) => (x === q || x === '\\' ? `\\${x}` : /['"]/.test(x) ? x : { '\n': '\\n', '\r': '\\r', '\t': '\\t' }[x] ?? `\\x${x.charCodeAt(0).toString(16).padStart(2, '0')}`)).replace(/[\x80-\xff]/g, (x) => (bytes ? `\\x${x.charCodeAt(0).toString(16)}` : x)) + q; };
const float = (v) => (!Number.isFinite(v) ? (Number.isNaN(v) ? 'nan' : v < 0 ? '-inf' : 'inf') : v && (Math.abs(v) >= 1e16 || Math.abs(v) < 1e-4) ? v.toExponential().replace(/e([+-])(\d)$/, 'e$10$2') : Number.isInteger(v) ? v.toFixed(1) : String(v));
// left: how much may still be written down, because x = [x, x] a hundred times over has no end.
function repr(v, left = { n: 2e5 }) {
  const deeper = (x) => repr(x, left);
  if (!left.n--) throw oops('MemoryError');
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'bigint') { const x = String(v); if (x.length > 4300) throw oops('ValueError', 'Exceeds the limit (4300 digits) for integer string conversion; use sys.set_int_max_str_digits() to increase the limit'); return x; }
  if (typeof v === 'number') return float(v);
  if (typeof v === 'string') return inner(v);
  if (isBytes(v)) return `b${inner(latin(v), true)}`;
  if (v instanceof Tuple) return `(${[...v].map(deeper).join(', ')}${v.length === 1 ? ',' : ''})`;
  if (Array.isArray(v)) return `[${v.map(deeper).join(', ')}]`;
  if (v instanceof Set) return v.size ? `{${[...v].map(deeper).join(', ')}}` : 'set()';
  if (v instanceof Map) return `{${[...v].map(([k, x]) => `${deeper(k)}: ${deeper(x)}`).join(', ')}}`;
  if (v instanceof Module) return /^class/.test(v.name) ? `<${v.name}>` : `<module '${v.name}'>`;
  return `<built-in function ${v.py ?? '?'}>`;
}
const str = (v) => (typeof v === 'string' ? v : repr(v));
const truth = (v) => (Array.isArray(v) || typeof v === 'string' || isBytes(v) ? v.length > 0 : v instanceof Map || v instanceof Set ? v.size > 0 : !!v);
const same = (a, b) => (isNum(a) && isNum(b) ? Number(a) === Number(b) && (typeof a === 'number' || typeof b === 'number' || BigInt(a) === BigInt(b)) : typeOf(a) === typeOf(b) && (a === b || repr(a) === repr(b)));
const whole = (v, what = 'an integer is required') => { if (!isInt(v)) throw oops('TypeError', `'${typeOf(v)}' object cannot be interpreted as an integer`, what); return Number(v); };
const each = (v) => { if (typeof v === 'string') return [...v]; if (isBytes(v)) return Array.from(v, (x) => BigInt(x)); if (Array.isArray(v)) return v; if (v instanceof Map || v instanceof Set) return [...v.keys()]; throw oops('TypeError', `'${typeOf(v)}' object is not iterable`); };
const digits = (v, radix, sign) => { const n = BigInt(whole(v) === v ? v : v); return (n < 0n ? '-' : '') + sign + (n < 0n ? -n : n).toString(radix); };

/* ---------- operators ---------- */

const limited = (v) => { if (v > BIG || v < -BIG) throw oops('MemoryError'); return v; };
const floor = (a, b) => { if (typeof a === 'number' || typeof b === 'number') return Math.floor(Number(a) / Number(b)); const q = a / b; return a % b && (a < 0n) !== (b < 0n) ? q - 1n : q; };
const MATH = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '//': floor, '%': (a, b) => a - b * floor(a, b), '/': (a, b) => Number(a) / Number(b) };
const BITS = { '&': (a, b) => a & b, '|': (a, b) => a | b, '^': (a, b) => a ^ b, '<<': (a, b) => { if (b > 80000n) throw oops('MemoryError'); return a << b; }, '>>': (a, b) => a >> b };
function binary(op, a, b) {
  if (op === '%' && typeof a === 'string') return percent(a, b);
  if (op === '*' && isInt(a)) [a, b] = [b, a];
  if (op === '*' && isInt(b) && !isNum(a) && a?.length != null) { const n = Math.max(0, Number(b)); full(n * a.length); return typeof a === 'string' ? a.repeat(n) : isBytes(a) ? concat(Array(n).fill(a)) : (a instanceof Tuple ? Tuple.of : (x) => x)(Array(n).fill([...a]).flat()); }
  if (op === '+' && !isNum(a) && a?.length != null && typeOf(a) === typeOf(b)) { full(a.length + b.length); return typeof a === 'string' ? a + b : isBytes(a) ? concat([a, b]) : (a instanceof Tuple ? Tuple.of : (x) => x)([...a, ...b]); }
  if (isInt(a) && isInt(b)) {
    if (BITS[op]) { if (typeof a === 'boolean' && typeof b === 'boolean' && op.length === 1) return op === '&' ? a && b : op === '|' ? a || b : a !== b; if (op.length === 2 && b < 0n) throw oops('ValueError', 'negative shift count'); return BITS[op](BigInt(a), BigInt(b)); }
    a = BigInt(a);
    b = BigInt(b);
    if (op === '**') { if (b < 0n) return Number(a) ** Number(b); if (a.toString(2).length * Number(b) > 80000 && (a > 1n || a < -1n)) throw oops('MemoryError'); return a ** b; }
  } else if (isNum(a) && isNum(b)) { a = Number(a); b = Number(b); if (op === '**') return a ** b; }
  if (isNum(a) && isNum(b) && MATH[op]) { if (/[/%]/.test(op) && !Number(b)) throw oops('ZeroDivisionError', typeof a === 'bigint' && op !== '/' ? (op === '%' ? 'integer modulo by zero' : 'integer division or modulo by zero') : typeof a === 'bigint' ? 'division by zero' : op === '/' ? 'float division by zero' : 'float floor division by zero'); const v = MATH[op](a, b); return typeof v === 'bigint' ? limited(v) : v; }
  if (op === '+' && (typeof a === 'string' || Array.isArray(a))) throw oops('TypeError', `can only concatenate ${typeOf(a)} (not "${typeOf(b)}") to ${typeOf(a)}`);
  throw oops('TypeError', `unsupported operand type(s) for ${op}${op === '**' ? ' or pow()' : ''}: '${typeOf(a)}' and '${typeOf(b)}'`);
}
const holds = (box, x) => (typeof box === 'string' ? box.includes(str(x)) : isBytes(box) ? (isBytes(x) ? latin(box).includes(latin(x)) : box.includes(Number(x))) : each(box).some((y) => same(x, y)));
function compare(op, a, b) {
  if (op === '==') return same(a, b);
  if (op === '!=') return !same(a, b);
  if (op === 'in' || op === 'not in') return holds(b, a) === (op === 'in');
  if (op === 'is' || op === 'is not') return (a === b || (isInt(a) && same(a, b))) === (op === 'is');
  if (!(isNum(a) && isNum(b)) && typeOf(a) !== typeOf(b)) throw oops('TypeError', `'${op}' not supported between instances of '${typeOf(a)}' and '${typeOf(b)}'`);
  if (Array.isArray(a)) { const i = a.findIndex((x, k) => k >= b.length || !same(x, b[k])); return i >= 0 && i < b.length ? compare(op, a[i], b[i]) : compare(op, BigInt(a.length), BigInt(b.length)); }
  return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
}

// {:>8}, {:02x}, %5.2f: the small language for numbers and columns
function layout(v, spec) {
  const m = /^(?:(.)?([<>^=]))?([+ ])?(#)?(0)?(\d+)?(,)?(?:\.(\d+))?([a-zA-Z%])?$/.exec(spec);
  if (!m) throw oops('ValueError', `Invalid format specifier '${spec}' for object of type '${typeOf(v)}'`);
  let [, pad, side, plus, sharp, zero, width, comma, dot, kind] = m, sign = '', x;
  if (isNum(v) && kind !== 's') {
    if (typeof v === 'boolean') v = BigInt(v);
    if (Number(v) < 0) { sign = '-'; v = -v; } else sign = plus ?? '';
    const base = { x: 16, X: 16, o: 8, b: 2 }[kind];
    if (base) { x = BigInt(whole(v) + '').toString(base); if (kind === 'X') x = x.toUpperCase(); if (sharp) sign += `0${kind}`; } else if (kind === 'c') x = String.fromCodePoint(Number(v));
    else if (kind === '%') x = `${(Number(v) * 100).toFixed(dot ?? 6)}%`; else if (/[eE]/.test(kind ?? '')) x = Number(v).toExponential(dot ?? 6).replace(/e([+-])(\d)$/, 'e$10$2'); else if (/[fF]/.test(kind ?? '') || (dot && kind !== 'd')) x = Number(v).toFixed(dot ?? 6); else x = repr(kind === 'd' && typeof v === 'number' ? BigInt(Math.trunc(v)) : v);
    if (comma) x = x.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ','));
  } else x = dot ? str(v).slice(0, dot) : str(v);
  const room = Math.min(+(width ?? 0), 5000) - sign.length - x.length;
  if (room <= 0) return sign + x;
  if (zero && !side) return sign + '0'.repeat(room) + x;
  const fill = pad ?? ' ', how = side ?? (isNum(v) ? '>' : '<');
  return how === '=' ? sign + fill.repeat(room) + x : how === '<' ? sign + x + fill.repeat(room) : how === '^' ? fill.repeat(room >> 1) + sign + x + fill.repeat(room - (room >> 1)) : fill.repeat(room) + sign + x;
}
function percent(text, v) {
  const list = v instanceof Tuple ? [...v] : [v];
  let i = 0;
  const out = text.replace(/%(?:%|([-+ 0#]*)(\d+)?(?:\.(\d+))?([a-zA-Z]))/g, (all, flags, width, dot, kind) => {
    if (all === '%%') return '%';
    if (i >= list.length) throw oops('TypeError', 'not enough arguments for format string');
    const x = list[i++];
    if (/[sr]/.test(kind)) { const t = (kind === 'r' ? repr(x) : str(x)).slice(0, dot); return flags.includes('-') ? t.padEnd(+(width ?? 0)) : t.padStart(+(width ?? 0)); }
    if (!isNum(x) && kind !== 'c') throw oops('TypeError', `%${kind} format: a real number is required, not ${typeOf(x)}`);
    return layout(kind === 'i' ? x : x, `${flags.includes('-') ? '<' : ''}${flags.includes('+') ? '+' : ''}${flags.includes('0') ? '0' : ''}${width ?? ''}${dot ? `.${dot}` : ''}${kind === 'i' ? 'd' : kind}`);
  });
  if (i < list.length && !(v instanceof Map)) throw oops('TypeError', 'not all arguments converted during string formatting');
  return out;
}

/* ---------- text -> tokens -> tree ---------- */

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is', 'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'pass', 'import', 'from', 'as', 'with', 'True', 'False', 'None', 'def', 'class', 'lambda', 'try', 'except', 'finally', 'raise', 'return', 'yield', 'global', 'nonlocal', 'del', 'assert', 'async', 'await']);
const ESC = { n: '\n', t: '\t', r: '\r', 0: '\0', a: '\x07', b: '\b', f: '\f', v: '\v', '\n': '' };
const unescape = (t) => t.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([0-7]{1,3})|([^]))/g, (_, x, u, o, ch) => (x || u ? String.fromCharCode(parseInt(x || u, 16)) : o ? String.fromCharCode(parseInt(o, 8)) : ESC[ch] ?? (/['"\\]/.test(ch) ? ch : `\\${ch}`)));

function tokens(src) {
  const out = [], dents = [0];
  let i = 0, depth = 0, line = 1, fresh = true;
  const put = (t, v) => out.push({ t, v, line });
  const TEXT = /([rbfuRBFU]{0,2})('''|"""|'|")/y, REST = /(0[xX][\da-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)|([A-Za-z_]\w*)|(\*\*=?|\/\/=?|<<=?|>>=?|[-+*/%&|^<>=!]=|[-+*/%&|^~<>()[\]{},:.;=@])/y;
  while (i < src.length) {
    if (fresh && !depth) {
      const deep = /^[ \t]*/.exec(src.slice(i))[0];
      if (/^[ \t]*(#[^\n]*)?(\n|$)/.test(src.slice(i))) { const end = src.indexOf('\n', i); if (end < 0) break; i = end + 1; line++; continue; }
      if (deep.length > dents.at(-1)) { dents.push(deep.length); put('in'); }
      while (deep.length < dents.at(-1)) { dents.pop(); put('out'); }
      if (deep.length !== dents.at(-1)) throw oops('IndentationError', 'unindent does not match any outer indentation level');
      i += deep.length;
      fresh = false;
    }
    const ch = src[i];
    if (ch === '\n') { if (!depth) { put('nl'); fresh = true; } line++; i++; continue; }
    if (/[ \t\r]/.test(ch)) { i++; continue; }
    if (ch === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
    if (ch === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    TEXT.lastIndex = REST.lastIndex = i;
    const q = TEXT.exec(src);
    if (q) {
      let j = i + q[0].length;
      while (j < src.length && !src.startsWith(q[2], j)) { if (q[2].length === 1 && src[j] === '\n') break; j += src[j] === '\\' ? 2 : 1; }
      if (!src.startsWith(q[2], j)) throw syntax(q[2].length === 1 ? `unterminated string literal (detected at line ${line})` : 'unterminated triple-quoted string literal');
      const how = q[1].toLowerCase(), raw = src.slice(i + q[0].length, j), text = how.includes('r') ? raw : unescape(raw);
      out.push({ t: 'str', v: how.includes('b') ? Uint8Array.from(text, (x) => x.charCodeAt(0)) : text, form: how.includes('f'), line });
      line += raw.split('\n').length - 1;
      i = j + q[2].length;
      continue;
    }
    const m = REST.exec(src);
    if (!m) throw syntax(/[\u2018\u2019\u201c\u201d]/.test(ch) ? `invalid character '${ch}' (U+${ch.charCodeAt(0).toString(16).toUpperCase()})` : undefined);
    if (m[1]) { const v = m[1].replace(/_/g, ''); put('num', /^0[xbo]/i.test(v) || /^\d+$/.test(v) ? BigInt(v) : Number(v)); } else put(m[2] ? (KEYWORDS.has(m[2]) ? 'key' : 'name') : 'op', m[2] ?? m[3]);
    if (/^[([{]$/.test(m[3] ?? '')) depth++; else if (/^[)\]}]$/.test(m[3] ?? '')) depth--;
    i += m[0].length;
  }
  if (depth > 0) throw syntax("'(' was never closed");
  if (!fresh) put('nl');
  while (dents.length > 1) { dents.pop(); put('out'); }
  put('end');
  return out;
}

function parse(src) {
  const toks = tokens(src);
  let p = 0, deep = 0;
  const at = (v) => (toks[p].t === 'op' || toks[p].t === 'key') && toks[p].v === v, eat = (v) => at(v) && !!++p;
  const need = (v) => { if (!eat(v)) throw syntax(v === ':' ? "expected ':'" : undefined); };
  const name = () => { if (toks[p].t !== 'name') throw syntax(); return toks[p++].v; };
  const level = (next, ops) => () => { let a = next(); while (toks[p].t === 'op' && ops.includes(toks[p].v)) a = { k: 'bin', op: toks[p++].v, a, b: next() }; return a; };

  const test = () => {
    if (++deep > 60) throw oops('MemoryError');
    if (at('lambda')) throw new TooSmall('lambda');
    let a = or();
    if (eat('if')) { const cond = or(); need('else'); a = { k: 'if', cond, a, b: test() }; }
    deep--;
    return a;
  };
  const or = () => { let a = and(); while (eat('or')) a = { k: 'or', a, b: and() }; return a; };
  const and = () => { let a = not(); while (eat('and')) a = { k: 'and', a, b: not() }; return a; };
  const not = () => (eat('not') ? { k: 'not', a: not() } : order());
  const order = () => {
    const first = bits(), list = [];
    for (;;) {
      let op = null;
      if (toks[p].t === 'op' && /^([<>]=?|[=!]=)$/.test(toks[p].v)) op = toks[p++].v; else if (eat('in')) op = 'in'; else if (at('not') && toks[p + 1].v === 'in') { p += 2; op = 'not in'; } else if (eat('is')) op = eat('not') ? 'is not' : 'is';
      if (!op) return list.length ? { k: 'cmp', a: first, list } : first;
      list.push([op, bits()]);
    }
  };
  const unary = () => { if (++deep > 200) throw oops('MemoryError'); let v; if (toks[p].t === 'op' && /^[-+~]$/.test(toks[p].v)) { const op = toks[p++].v; v = { k: 'un', op, a: unary() }; } else v = power(); deep--; return v; };
  const power = () => { const a = reach(atom()); return eat('**') ? { k: 'bin', op: '**', a, b: unary() } : a; };
  const bits = level(level(level(level(level(level(unary, ['*', '/', '//', '%', '@']), ['+', '-']), ['<<', '>>']), ['&']), ['^']), ['|']);
  // f(x, y=1), x[1], x[::-1], x.name
  const reach = (a) => {
    for (;;) {
      if (eat('(')) {
        const args = [], named = {};
        while (!eat(')')) {
          if (toks[p].t === 'name' && toks[p + 1].t === 'op' && toks[p + 1].v === '=') { const key = name(); p++; named[key] = test(); } else { const star = eat('*'), x = test(); args.push(at('for') ? spread(x) : star ? { k: 'star', a: x } : x); }
          if (!eat(',') && !at(')')) throw syntax('invalid syntax. Perhaps you forgot a comma?');
        }
        a = { k: 'call', a, args, named };
      } else if (eat('[')) {
        const parts = [];
        let cut = false;
        for (;;) { parts.push(at(':') || at(']') ? null : test()); if (!eat(':')) break; cut = true; }
        need(']');
        a = { k: 'at', a, parts, cut };
      } else if (eat('.')) a = { k: 'dot', a, name: name() }; else return a;
    }
  };
  // x for x in list if x
  const spread = (a) => { need('for'); const names = targets(); need('in'); const list = or(), cond = eat('if') ? or() : null; if (at('for')) throw new TooSmall('two loops in one list'); return { k: 'each', a, names, list, cond }; };
  const targets = () => { const list = [name()]; while (eat(',')) { if (at('in')) break; list.push(name()); } return list; };
  const row = (end) => { const list = []; while (!at(end)) { list.push(test()); if (list.length === 1 && at('for')) { list[0] = spread(list[0]); break; } if (!eat(',') && !at(end)) throw syntax('invalid syntax. Perhaps you forgot a comma?'); } need(end); return list; };
  const atom = () => {
    const t = toks[p++];
    if (t.t === 'num') return { k: 'is', v: t.v };
    if (t.t === 'str') {
      const parts = [t];
      while (toks[p].t === 'str') parts.push(toks[p++]);
      const list = parts.map((x) => (x.form ? form(x.v) : { k: 'is', v: x.v }));
      return list.reduce((a, b) => ({ k: 'bin', op: '+', a, b }));
    }
    if (t.t === 'name') return { k: 'name', v: t.v };
    if (t.t === 'key' && ['True', 'False', 'None'].includes(t.v)) return { k: 'is', v: { True: true, False: false, None: null }[t.v] };
    if (t.t === 'op' && t.v === '(') { const lone = toks[p], list = row(')'); return list.length === 1 && !(toks[p - 2].t === 'op' && toks[p - 2].v === ',') ? list[0].k === 'each' ? { k: 'list', list } : list[0] : { k: 'tuple', list, lone }; }
    if (t.t === 'op' && t.v === '[') return { k: 'list', list: row(']') };
    if (t.t === 'op' && t.v === '{') {
      const pairs = [];
      while (!eat('}')) { const key = test(); need(':'); pairs.push([key, test()]); if (!eat(',') && !at('}')) throw syntax(); }
      return { k: 'dict', pairs };
    }
    if (t.t === 'key' && /^(lambda|await|yield)$/.test(t.v)) throw new TooSmall(t.v);
    throw syntax();
  };
  // f'{x} and {y:>8}'
  const form = (text) => {
    const list = [];
    let i = 0, plain = '';
    while (i < text.length) {
      if ((text[i] === '{' || text[i] === '}') && text[i + 1] === text[i]) { plain += text[i]; i += 2; continue; }
      if (text[i] === '}') throw syntax("f-string: single '}' is not allowed");
      if (text[i] !== '{') { plain += text[i++]; continue; }
      const end = text.indexOf('}', i), m = /^([^]*?)(?:!([rs]))?(?::([^:]*))?$/.exec(text.slice(i + 1, end));
      if (end < 0) throw syntax("f-string: expecting '}'");
      if (!m?.[1].trim()) throw syntax("f-string: valid expression required before '}'");
      const label = /[^=!<>]=\s*$/.test(m[1]); // f'{x=}' says what it shows
      if (label) plain += m[1];
      if (plain) list.push({ k: 'is', v: plain });
      plain = '';
      list.push({ k: 'form', a: parse((label ? m[1].replace(/=\s*$/, '') : m[1]).trim())[0].a, how: m[2] ?? (label && !m[3] ? 'r' : undefined), spec: m[3] ?? '' });
      i = end + 1;
    }
    if (plain) list.push({ k: 'is', v: plain });
    return { k: 'text', list };
  };

  const row1 = () => { const list = [test()]; let many = false; while (eat(',')) { many = true; if (toks[p].t === 'nl' || at('=') || at(';')) break; list.push(test()); } return many ? { k: 'tuple', list } : list[0]; };
  const block = () => {
    need(':');
    if (toks[p].t !== 'nl') return simple();
    p++;
    if (toks[p].t !== 'in') throw oops('IndentationError', 'expected an indented block');
    p++;
    const list = [];
    while (toks[p].t !== 'out') list.push(...statement());
    p++;
    return list;
  };
  const simple = () => { const list = [small()]; while (eat(';')) { if (toks[p].t === 'nl') break; list.push(small()); } if (toks[p].t !== 'nl') throw syntax(); p++; return list; };
  const path = () => { let v = name(); while (eat('.')) v += `.${name()}`; return v; };
  const small = () => {
    const { line } = toks[p], t = toks[p];
    if (t.t === 'name' && t.v === 'print' && !(toks[p + 1].t === 'op' && toks[p + 1].v === '(') && toks[p + 1].t !== 'nl' && toks[p + 1].t !== 'op') throw syntax("Missing parentheses in call to 'print'. Did you mean print(...)?");
    if (eat('pass')) return { k: 'pass', line };
    if (eat('break')) return { k: 'leave', what: 'break', line };
    if (eat('continue')) return { k: 'leave', what: 'continue', line };
    if (eat('import')) { const list = []; do { const m = path(); list.push([m, eat('as') ? name() : null]); } while (eat(',')); return { k: 'import', list, line }; }
    if (eat('from')) { const from = path(), list = []; need('import'); if (eat('*')) return { k: 'from', from, list: null, line }; do { const m = name(); list.push([m, eat('as') ? name() : m]); } while (eat(',')); return { k: 'from', from, list, line }; }
    if (t.t === 'key' && /^(def|class|try|raise|return|yield|global|nonlocal|del|assert|async|except|finally)$/.test(t.v)) throw new TooSmall(t.v);
    const a = row1();
    if (toks[p].t === 'op' && /^(\*\*|\/\/|<<|>>|[-+*/%&|^])=$/.test(toks[p].v)) { const op = toks[p++].v.slice(0, -1); return { k: 'set', to: [a], v: { k: 'bin', op, a, b: row1() }, line }; }
    const to = [];
    let v = a;
    while (eat('=')) { to.push(v); v = row1(); }
    for (const x of to) if (!['name', 'at', 'tuple'].includes(x.k)) throw syntax(`cannot assign to ${x.k === 'is' ? 'literal' : 'expression'} here. Maybe you meant '==' instead of '='?`);
    return to.length ? { k: 'set', to, v, line } : { k: 'do', a, line };
  };
  const statement = () => {
    const { line } = toks[p];
    if (toks[p].t === 'in') throw oops('IndentationError', 'unexpected indent');
    if (eat('if')) {
      const arms = [[test(), block()]];
      let other = [];
      while (eat('elif')) arms.push([test(), block()]);
      if (eat('else')) other = block();
      return [{ k: 'when', arms, other, line }];
    }
    if (eat('while')) return [{ k: 'while', cond: test(), body: block(), line }];
    if (eat('for')) { const names = targets(); need('in'); return [{ k: 'for', names, list: row1(), body: block(), line }]; }
    if (eat('with')) { const v = test(), to = eat('as') ? name() : null; return [{ k: 'with', v, to, body: block(), line }]; }
    return simple();
  };
  const program = [];
  while (toks[p].t !== 'end') program.push(...statement());
  return program;
}

/* ---------- what comes with it ---------- */

const text = (v) => { if (typeof v !== 'string') throw oops('TypeError', `expected str, got ${typeOf(v)}`); return v; };
const raw = (v) => (isBytes(v) ? v : typeof v === 'string' ? toBytes(v) : (() => { throw oops('TypeError', `a bytes-like object is required, not '${typeOf(v)}'`); })());
const like = (v, fn) => (isBytes(v) ? Uint8Array.from(fn(latin(v)), (x) => x.charCodeAt(0)) : fn(v));
const number = (v, base = 10n) => {
  if (isInt(v)) return BigInt(v);
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw oops('OverflowError', 'cannot convert float infinity to integer'); return BigInt(Math.trunc(v)); }
  const t = str(isBytes(v) ? latin(v) : v).trim().toLowerCase().replace(/_/g, ''), m = /^([+-]?)(0[xbo])?([0-9a-z]+)$/.exec(t), radix = Number(base) || { '0x': 16, '0b': 2, '0o': 8 }[m?.[2]] || 10, long = m && ((m[2] && Number(base) !== 10 ? '' : m[2] ?? '') + m[3]);
  if (!m || [...long].some((x) => !(parseInt(x, 36) < radix))) throw oops('ValueError', `invalid literal for int() with base ${base}: ${repr(v)}`);
  let n = 0n;
  for (const x of long.slice(0, 5000)) n = n * BigInt(radix) + BigInt(parseInt(x, 36));
  return m[1] === '-' ? -n : n;
};
const strip = (l, r) => (v, set) => like(v, (t) => { const no = set == null ? ' \t\n\r\v\f' : isBytes(set) ? latin(set) : set; let i = 0, j = t.length; while (l && i < j && no.includes(t[i])) i++; while (r && j > i && no.includes(t[j - 1])) j--; return t.slice(i, j); });
const ranks = (list, up) => [...list].sort((a, b) => (compare('<', a, b) ? -1 : compare('<', b, a) ? 1 : 0) * (up ? 1 : -1));

const TEXT = {
  __proto__: null,
  upper: (v) => like(v, (t) => t.toUpperCase()), lower: (v) => like(v, (t) => t.toLowerCase()), strip: strip(true, true), lstrip: strip(true, false), rstrip: strip(false, true),
  title: (v) => v.toLowerCase().replace(/(^|[^a-z])([a-z])/g, (_, a, b) => a + b.toUpperCase()), capitalize: (v) => v.slice(0, 1).toUpperCase() + v.slice(1).toLowerCase(), swapcase: (v) => [...v].map((x) => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase())).join(''),
  split: (v, sep, most) => { const t = isBytes(v) ? latin(v) : v, by = sep == null ? null : isBytes(sep) ? latin(sep) : sep, back = (x) => (isBytes(v) ? Uint8Array.from(x, (y) => y.charCodeAt(0)) : x); if (by === '') throw oops('ValueError', 'empty separator'); const all = by == null ? t.trim().split(/\s+/).filter(Boolean) : t.split(by), n = most == null ? Infinity : Number(most); return (all.length > n + 1 ? [...all.slice(0, n), all.slice(n).join(by ?? ' ')] : all).map(back); },
  splitlines: (v) => linesOf(v), join: (v, list) => { const all = each(list); all.forEach((x, i) => { if (typeOf(x) !== typeOf(v)) throw oops('TypeError', `sequence item ${i}: expected ${typeOf(v)} instance, ${typeOf(x)} found`); }); full(all.reduce((n, x) => n + x.length + v.length, 0)); return isBytes(v) ? concat(all.flatMap((x, i) => (i ? [v, x] : [x]))) : all.join(v); },
  replace: (v, a, b) => { const t = isBytes(v) ? [latin(v), latin(a), latin(b)] : [v, text(a), text(b)]; full(t[0].length * (1 + t[2].length / Math.max(1, t[1].length))); return like(v, () => t[0].split(t[1]).join(t[2])); },
  encode: (v) => toBytes(v), decode: (v, how) => { if (typeof v === 'string') throw oops('AttributeError', "'str' object has no attribute 'decode'. Did you mean: 'encode'?"); const t = toText(v); if (t.includes('\ufffd') && !/^(latin|iso)/i.test(how ?? '')) throw oops('UnicodeDecodeError', "'utf-8' codec can't decode byte in position 0: invalid start byte"); return /^(latin|iso)/i.test(how ?? '') ? latin(v) : t; },
  hex: (v) => Array.from(raw(v), (x) => x.toString(16).padStart(2, '0')).join(''), startswith: (v, x) => like(v, (t) => t) && (isBytes(v) ? latin(v).startsWith(latin(x)) : v.startsWith(x)), endswith: (v, x) => (isBytes(v) ? latin(v).endsWith(latin(x)) : v.endsWith(x)),
  find: (v, x) => BigInt(v.indexOf(x)), count: (v, x) => BigInt(v.split(x).length - 1), index: (v, x) => { const i = v.indexOf(x); if (i < 0) throw oops('ValueError', 'substring not found'); return BigInt(i); },
  isdigit: (v) => /^\d+$/.test(v), isalpha: (v) => /^\p{L}+$/u.test(v), isalnum: (v) => /^[\p{L}\p{N}]+$/u.test(v), isupper: (v) => v !== v.toLowerCase() && v === v.toUpperCase(), islower: (v) => v !== v.toUpperCase() && v === v.toLowerCase(), isspace: (v) => /^\s+$/.test(v),
  zfill: (v, n) => layout(v, `0>${n}`), ljust: (v, n, x = ' ') => v.padEnd(Math.min(whole(n), 5000), x), rjust: (v, n, x = ' ') => v.padStart(Math.min(whole(n), 5000), x), center: (v, n) => layout(v, `^${n}`),
  format: (v, ...args) => { let i = 0; return v.replace(/\{\{|\}\}|\{(\d*)(?::([^}]*))?\}/g, (all, n, spec) => (all.length === 2 && all !== '{}' ? all[0] : layout(args[n ? +n : i++] ?? null, spec ?? ''))); },
};
const LIST = {
  __proto__: null,
  append: (v, x) => { full(v.length); v.push(x); return null; }, extend: (v, x) => { for (const y of each(x)) v.push(y); full(v.length); return null; }, insert: (v, i, x) => { v.splice(whole(i), 0, x); return null; }, pop: (v, i) => { if (!v.length) throw oops('IndexError', 'pop from empty list'); return i == null ? v.pop() : v.splice(whole(i), 1)[0]; }, reverse: (v) => { v.reverse(); return null; }, sort: (v) => { v.splice(0, v.length, ...ranks(v, true)); return null; },
  index: (v, x) => { const i = v.findIndex((y) => same(x, y)); if (i < 0) throw oops('ValueError', `${repr(x)} is not in list`); return BigInt(i); }, count: (v, x) => BigInt(v.filter((y) => same(x, y)).length),
};
const DICT = { __proto__: null, get: (v, k, other = null) => (v.has(k) ? v.get(k) : other), keys: (v) => [...v.keys()], values: (v) => [...v.values()], items: (v) => [...v].map(Tuple.of) };

// Everything that starts out with a name. c: the command it runs in, say: where print goes.
function world(c, say, src) {
  const { fs, s } = c, errno = (e, path) => oops({ EACCES: 'PermissionError', ENOENT: 'FileNotFoundError', EISDIR: 'IsADirectoryError', ENOTDIR: 'NotADirectoryError' }[e.code] ?? 'OSError', `[Errno ${{ EACCES: 13, ENOENT: 2, EISDIR: 21, ENOTDIR: 20, EEXIST: 17 }[e.code] ?? 5}] ${e.message}: ${repr(path)}`);
  const safe = (path, fn) => { try { return fn(); } catch (e) { throw e instanceof FsError ? errno(e, path) : e; } };
  const calm = (name, ...what) => { throw oops(name, ...what); };
  const file = (path, how = 'r') => {
    let left = '';
    const bin = how.includes('b'), out = /[wa]/.test(how);
    if (out) safe(path, () => fs.write(s.user, s.cwd, path, '', { append: how.includes('a') })); else { const b = toBytes(safe(path, () => fs.read(s.user, s.cwd, path))); left = bin ? b : toText(b); }
    const lines = () => { const all = left.match(/[^\n]*\n|[^\n]+$/g) ?? []; left = ''; return all; };
    return new Module('file', { lines, read: () => { const v = left; left = bin ? new Uint8Array(0) : ''; return v; }, readlines: lines, readline: () => { const [l = ''] = lines0(left); left = left.slice(l.length); return l; }, write: (x) => { safe(path, () => fs.write(s.user, s.cwd, path, bin ? raw(x) : text(x), { append: true })); return BigInt(x.length); }, close: () => null });
  };
  const lines0 = (t) => /^[^\n]*\n?/.exec(t);
  // Runs a command line. Without `into` it talks to the screen, as in os.system.
  const shell = async (words, into) => {
    const line = Array.isArray(words) ? words.map((x) => `'${str(x).replace(/'/g, "'\\''")}'`).join(' ') : text(words), parts = [];
    const st = await say.run(c.sh.script(line, { ...c, stdin: into ? undefined : c.stdin, tty: into ? false : c.tty, s: { ...s, vars: { __proto__: null, ...s.vars } } }), into && parts);
    return into ? concat(parts.map(toBytes)) : BigInt(st);
  };
  const hash = (algo) => (v) => { const data = raw(v); return new Module('hash', { hexdigest: () => sum(algo, data), digest: async () => Uint8Array.from((await sum(algo, data)).match(/../g), (x) => parseInt(x, 16)) }); };
  const away = () => { c.note?.('revshell'); throw oops('OSError', '[Errno 101] Network is unreachable'); };
  const b64 = (v) => { const t = (isBytes(v) ? latin(v) : text(v)).replace(/[^A-Za-z0-9+/=]/g, ''); if (t.length % 4) throw oops('binascii.Error', 'Incorrect padding'); const b = Uint8Array.from(atob(t), (x) => x.charCodeAt(0)); c.box.decoded(toText(b)); return b; };
  const become = (id) => { if (s.user.uid !== 0 && whole(id) !== s.user.uid) throw oops('PermissionError', '[Errno 1] Operation not permitted'); return null; };
  const started = async (path) => { await shell(str(path)); throw new Leave('exit'); };
  const MODULES = {
    os: () => ({ system: (x) => shell(x), popen: async (x) => { const t = toText(await shell(x, true)); return new Module('file', { read: () => t, readlines: () => t.match(/[^\n]*\n/g) ?? [] }); }, getuid: () => BigInt(s.user.uid), geteuid: () => BigInt(s.user.uid), getgid: () => BigInt(s.user.gid), setuid: become, setgid: become, seteuid: become, getcwd: () => s.cwd, listdir: (p = '.') => safe(p, () => fs.list(s.user, s.cwd, p)), getpid: () => BigInt(c.box.pid(s) + 1), execl: started, execv: started, execvp: started, execve: started, execlp: started, dup2: () => null, environ: new Map([...s.exported].filter((k) => k in s.vars).map((k) => [k, String(s.vars[k])])), name: 'posix', getenv: (k) => (s.exported.has(k) ? String(s.vars[k]) : null) }),
    sys: () => ({ version: '3.13.5 (main)', platform: 'linux', argv: src.argv, exit: (n = 0n) => { throw new Leave('exit', typeof n === 'string' ? 1 : Number(n ?? 0)); }, stdin: new Module('file', { read: async () => (c.stdin ? c.stdin.text() : ''), readline: async () => { const l = await c.stdin?.line(); return l == null ? '' : `${l}\n`; }, lines: async () => (c.stdin ? (await c.stdin.text()).match(/[^\n]*\n|[^\n]+$/g) ?? [] : []) }), stdout: new Module('file', { write: (x) => { say(text(x)); return BigInt(x.length); }, flush: () => null }) }),
    base64: () => ({ b64decode: b64, b64encode: (v) => { if (typeof v === 'string') throw oops('TypeError', "a bytes-like object is required, not 'str'"); return toBytes(toB64(v)); } }),
    binascii: () => ({ hexlify: (v) => toBytes(TEXT.hex(raw(v))), unhexlify: (v) => unhex(isBytes(v) ? latin(v) : v), a2b_base64: b64 }),
    hashlib: () => ({ md5: hash('MD5'), sha1: hash('SHA-1'), sha256: hash('SHA-256'), sha512: hash('SHA-512') }),
    codecs: () => ({ decode: (v, how) => turned(v, how), encode: (v, how) => turned(v, how) }),
    math: () => ({ pi: Math.PI, e: Math.E, ...Object.fromEntries(['sqrt', 'log2', 'log10', 'sin', 'cos', 'tan', 'exp'].map((k) => [k, (x) => { if (k !== 'exp' && Number(x) < 0 && /^(sqrt|log)/.test(k)) throw oops('ValueError', 'math domain error'); return Math[k](Number(x)); }])), log: (x, b) => Math.log(Number(x)) / (b == null ? 1 : Math.log(Number(b))), floor: (x) => BigInt(Math.floor(Number(x))), ceil: (x) => BigInt(Math.ceil(Number(x))) }),
    random: () => ({ randint: (a, b) => a + BigInt(Math.floor(Math.random() * Number(b - a + 1n))), random: () => Math.random(), choice: (x) => { const all = each(x); return all[Math.floor(Math.random() * all.length)]; } }),
    string: () => ({ ascii_lowercase: 'abcdefghijklmnopqrstuvwxyz', ascii_uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ascii_letters: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', punctuation: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~' }),
    time: () => ({ time: () => Date.now() / 1000, sleep: async (n) => { await c.sleep(Math.min(Number(n), 3600) * 1000); return null; } }),
    pty: () => ({ spawn: () => { c.say('Habit, right? You already have a proper terminal.'); return 0n; } }),
    subprocess: () => ({ run: async (x) => new Module('CompletedProcess', { returncode: await shell(x) }), call: (x) => shell(x), check_output: (x) => shell(x, true), getoutput: async (x) => toText(await shell(x, true)).replace(/\n$/, ''), Popen: async (x) => new Module('Popen', { returncode: await shell(x), wait: () => 0n }), PIPE: -1n }),
    socket: () => ({ AF_INET: 2n, SOCK_STREAM: 1n, gethostname: () => 'tower', socket: () => new Module('socket', { connect: away, bind: () => null, listen: () => null, accept: away, send: away, fileno: () => 3n, close: () => null }), create_connection: away }),
    this: () => { say('Beautiful is better than ugly.\nExplicit is better than implicit.\nSimple is better than complex.\n'); return {}; },
  };
  const loaded = {};
  const load = (name) => {
    if (loaded[name]) return loaded[name];
    if (/^(requests|numpy|pandas|scapy|pwn|impacket|paramiko|flask|django|yaml|Crypto)(\.|$)/.test(name)) throw oops('ModuleNotFoundError', `No module named '${name.split('.')[0]}'`);
    if (!Object.hasOwn(MODULES, name)) { if (/^(re|json|datetime|struct|collections|itertools|functools|argparse|threading|urllib|http|ftplib|telnetlib|platform|getpass|pathlib|shutil|glob|ctypes|secrets|zlib|gzip|csv|io|typing|traceback|signal|select|ssl|email|smtplib|ipaddress|pwd|grp|uuid|calendar|operator|textwrap|types|asyncio)(\.|$)/.test(name)) throw new TooSmall(`the ${name.split('.')[0]} module`); throw oops('ModuleNotFoundError', `No module named '${name}'`); }
    const kids = MODULES[name]();
    for (const [k, v] of Object.entries(kids)) if (typeof v === 'function') v.py = k;
    return loaded[name] = new Module(name, kids);
  };
  const range = (...a) => { const [from, to, step] = a.length === 1 ? [0, whole(a[0]), 1] : [whole(a[0]), whole(a[1]), a[2] == null ? 1 : whole(a[2])]; if (!step) throw oops('ValueError', 'range() arg 3 must not be zero'); const n = Math.max(0, Math.ceil((to - from) / step)); full(n); return Array.from({ length: n }, (_, i) => BigInt(from + i * step)); };
  const best = (up) => (...a) => { const list = a.length === 1 ? each(a[0]) : a; if (!list.length) throw oops('ValueError', `${up ? 'max' : 'min'}() iterable argument is empty`); return list.reduce((x, y) => (compare('<', up ? x : y, up ? y : x) ? y : x)); };
  const calls = {
    print: { named: (args, o) => { say(args.map(str).join(o.sep == null ? ' ' : o.sep) + (o.end ?? '\n')); return null; } },
    len: (v) => { if (v?.length == null && v?.size == null) throw oops('TypeError', `object of type '${typeOf(v)}' has no len()`); return BigInt(typeof v === 'string' ? [...v].length : v.length ?? v.size); },
    int: (v = 0n, base) => number(v, base), float: (v = 0) => { const n = Number(typeof v === 'string' ? v.trim().replace(/^([+-]?)inf(inity)?$/i, '$1Infinity') || 'x' : v); if (Number.isNaN(n) && !/^nan$/i.test(v)) throw oops('ValueError', `could not convert string to float: ${repr(v)}`); return n; }, str: (v = '') => str(v), repr, bool: (v = false) => truth(v),
    bytes: Object.assign((v, how) => (typeof v === 'string' ? (how == null ? calm('TypeError', 'string argument without an encoding') : toBytes(v)) : isInt(v) ? (full(Number(v)), new Uint8Array(Number(v))) : v == null ? new Uint8Array(0) : Uint8Array.from(each(v), (x) => { if (whole(x) < 0 || whole(x) > 255) throw oops('ValueError', 'bytes must be in range(0, 256)'); return Number(x); })), { kids: { fromhex: (v) => unhex(v) } }), bytearray: (v) => Uint8Array.from(each(v), Number),
    list: (v = []) => [...each(v)], tuple: (v = []) => Tuple.of(each(v)), dict: (v = []) => new Map(v instanceof Map ? v : each(v).map((x) => [x[0], x[1]])), set: (v = []) => { const all = new Map(); for (const x of each(v)) { const k = isNum(x) ? String(Number(x)) : typeOf(x) + repr(x); if (!all.has(k)) all.set(k, x); } return new Set(all.values()); }, range,
    chr: (v) => { if (whole(v) < 0 || whole(v) > 0x10ffff) throw oops('ValueError', 'chr() arg not in range(0x110000)'); return String.fromCodePoint(Number(v)); }, ord: (v) => { const all = isBytes(v) ? v : [...text(v)]; if (all.length !== 1) throw oops('TypeError', `ord() expected a character, but string of length ${all.length} found`); return BigInt(isBytes(v) ? v[0] : v.codePointAt(0)); },
    hex: (v) => digits(v, 16, '0x'), bin: (v) => digits(v, 2, '0b'), oct: (v) => digits(v, 8, '0o'), abs: (v) => (Number(v) < 0 ? -v : v), min: best(false), max: best(true), sum: (v) => each(v).reduce((a, b) => binary('+', a, b), 0n), round: (v, n) => (n == null ? BigInt(Math.round(Number(v))) : +Number(v).toFixed(Number(n))), pow: (a, b, m) => { if (m == null) return binary('**', a, b); let out = 1n, x = a % m, e = b; while (e > 0n) { if (e & 1n) out = out * x % m; x = x * x % m; e >>= 1n; } return out; }, divmod: (a, b) => Tuple.of([binary('//', a, b), binary('%', a, b)]),
    sorted: { named: (args, o) => ranks(each(args[0]), !o.reverse) }, reversed: (v) => [...each(v)].reverse(), enumerate: (v, n = 0n) => each(v).map((x, i) => Tuple.of([n + BigInt(i), x])), zip: (...v) => { const all = v.map(each); return Array.from({ length: Math.min(...all.map((x) => x.length)) }, (_, i) => Tuple.of(all.map((x) => x[i]))); }, map: async (fn, v) => { const out = []; for (const x of each(v)) out.push(await fn(x)); return out; }, any: (v) => each(v).some(truth), all: (v) => each(v).every(truth),
    open: { named: ([path, how], o) => file(text(path), how ?? o.mode) }, input: async (prompt = '') => { const l = c.stdin ? await c.stdin.line() : await c.term.readLine({ prompt: str(prompt), sig: c.sig }); if (l == null) throw oops('EOFError', 'EOF when reading a line'); return l; }, type: (v) => new Module(`class '${typeOf(v)}'`, { __name__: typeOf(v) }), exit: (n) => { throw new Leave('exit', Number(n ?? 0)); }, quit: (n) => { throw new Leave('exit', Number(n ?? 0)); }, __import__: load, format: (v, spec = '') => layout(v, spec), id: () => 140234567890n, dir: () => [...vars.keys()].sort(byName), help: () => { say('Type help() on paper. This one is a small copy.\n'); return null; },
  };
  const vars = new Map([['__name__', '__main__']]);
  const known = (name) => { if (vars.has(name)) return vars.get(name); if (Object.hasOwn(calls, name)) { const f = calls[name], fn = f.named ? (...a) => f.named(a, {}) : f; fn.named ??= f.named; fn.py ??= name; return fn; } if (/^(exec|eval|compile|globals|locals|getattr|setattr|isinstance|filter|iter|next|vars|super|object)$/.test(name)) throw new TooSmall(`${name}()`); if (Object.hasOwn(MODULES, name)) throw oops('NameError', `name '${name}' is not defined. Did you forget to import '${name}'?`); throw oops('NameError', `name '${name}' is not defined`); };
  return { vars, known, load };
}
const unhex = (v) => { const t = text(v).replace(/\s/g, ''); if (t.length % 2 || /[^0-9a-f]/i.test(t)) throw oops('ValueError', `non-hexadecimal number found in fromhex() arg at position ${Math.max(0, t.search(/[^0-9a-f]/i))}`); return Uint8Array.from(t.match(/../g) ?? [], (x) => parseInt(x, 16)); };
const turned = (v, how) => { if (/rot.?13/i.test(how)) return v.replace(/[a-z]/gi, (x) => { const a = x <= 'Z' ? 65 : 97; return String.fromCharCode((x.charCodeAt(0) - a + 13) % 26 + a); }); if (/hex/i.test(how)) return unhex(isBytes(v) ? latin(v) : v); throw oops('LookupError', `unknown encoding: ${how}`); };

/* ---------- running it ---------- */

function runner(c, w) {
  const attr = (v, name) => {
    const own = v instanceof Module || v?.kids ? v.kids?.[name] : undefined;
    if (own !== undefined) return own;
    const table = typeof v === 'string' || isBytes(v) ? TEXT : v instanceof Map ? DICT : Array.isArray(v) && !(v instanceof Tuple) ? LIST : null, fn = table?.[name];
    if (!fn || (name === 'encode' && isBytes(v)) || (name === 'hex' && !isBytes(v))) throw oops('AttributeError', v instanceof Module ? `module '${v.name}' has no attribute '${name}'` : `'${typeOf(v)}' object has no attribute '${name}'`);
    return Object.assign((...a) => fn(v, ...a), { py: name });
  };
  const spot = (v, i) => { const n = whole(i), k = n < 0 ? n + v.length : n; if (k < 0 || k >= v.length) throw oops('IndexError', `${typeOf(v) === 'str' ? 'string' : typeOf(v)} index out of range`); return k; };
  const pick = (v, i) => { if (v instanceof Map) { for (const [k, x] of v) if (same(k, i)) return x; throw oops('KeyError', repr(i)); } if (v?.length == null) throw oops('TypeError', `'${typeOf(v)}' object is not subscriptable`); const x = v[spot(v, i)]; return isBytes(v) ? BigInt(x) : x; };
  const slice = (v, [a, b, s]) => {
    if (v?.length == null) throw oops('TypeError', `'${typeOf(v)}' object is not subscriptable`);
    const step = s == null ? 1 : whole(s), n = v.length, fix = (x, other) => (x == null ? other : Math.max(step < 0 ? -1 : 0, Math.min(step < 0 ? n - 1 : n, whole(x) < 0 ? whole(x) + n : whole(x)))), from = fix(a, step < 0 ? n - 1 : 0), to = fix(b, step < 0 ? -1 : n), out = [];
    if (!step) throw oops('ValueError', 'slice step cannot be zero');
    for (let i = from; step < 0 ? i > to : i < to; i += step) out.push(v[i]);
    return typeof v === 'string' ? out.join('') : isBytes(v) ? Uint8Array.from(out) : v instanceof Tuple ? Tuple.of(out) : out;
  };
  const bind = (names, v) => { if (names.length === 1) { w.vars.set(names[0], v); return; } const all = each(v); if (all.length !== names.length) throw oops('ValueError', all.length > names.length ? `too many values to unpack (expected ${names.length})` : `not enough values to unpack (expected ${names.length}, got ${all.length})`); names.forEach((k, i) => w.vars.set(k, all[i])); };
  const items = async (v) => (v instanceof Module && v.kids.lines ? v.kids.lines() : each(v));
  const ev = async (n) => {
    switch (n.k) {
      case 'is': return n.v;
      case 'name': return w.known(n.v);
      case 'bin': return binary(n.op, await ev(n.a), await ev(n.b));
      case 'un': { const v = await ev(n.a); if (!isNum(v) || (n.op === '~' && !isInt(v))) throw oops('TypeError', `bad operand type for unary ${n.op}: '${typeOf(v)}'`); const x = typeof v === 'boolean' ? BigInt(v) : v; return n.op === '-' ? -x : n.op === '~' ? ~x : x; }
      case 'cmp': { let a = await ev(n.a); for (const [op, x] of n.list) { const b = await ev(x); if (!compare(op, a, b)) return false; a = b; } return true; }
      case 'and': { const a = await ev(n.a); return truth(a) ? ev(n.b) : a; }
      case 'or': { const a = await ev(n.a); return truth(a) ? a : ev(n.b); }
      case 'not': return !truth(await ev(n.a));
      case 'if': return ev(truth(await ev(n.cond)) ? n.a : n.b);
      case 'form': { const v = await ev(n.a); return n.how === 'r' ? layout(repr(v), n.spec) : layout(v, n.spec); }
      case 'text': { let out = ''; for (const x of n.list) out += await ev(x); return out; }
      case 'tuple': case 'list': { const out = n.k === 'tuple' ? new Tuple() : []; for (const x of n.list) if (x.k === 'each') return ev(x); else out.push(await ev(x)); return out; }
      case 'dict': { const out = new Map(); for (const [k, v] of n.pairs) out.set(await ev(k), await ev(v)); return out; }
      case 'each': { const out = []; for (const x of await items(await ev(n.list))) { await c.breathe(); bind(n.names, x); if (!n.cond || truth(await ev(n.cond))) out.push(await ev(n.a)); full(out.length); } return out; }
      case 'dot': return attr(await ev(n.a), n.name);
      case 'at': { const v = await ev(n.a), parts = []; for (const x of n.parts) parts.push(x && await ev(x)); if (n.cut) return slice(v, parts); if (n.parts[0] == null) throw syntax(); return pick(v, parts[0]); }
      case 'call': {
        const f = await ev(n.a), args = [], named = {};
        for (const x of n.args) if (x.k === 'star') args.push(...each(await ev(x.a))); else args.push(await ev(x));
        for (const [k, x] of Object.entries(n.named)) named[k] = await ev(x);
        if (typeof f !== 'function') throw oops('TypeError', `'${typeOf(f)}' object is not callable`);
        return (await (f.named ? f.named(args, named) : f(...args))) ?? null;
      }
    }
    throw syntax();
  };
  const store = async (to, v) => {
    if (to.k === 'name') w.vars.set(to.v, v);
    else if (to.k === 'tuple') { const all = each(v); if (all.length !== to.list.length) throw oops('ValueError', `not enough values to unpack (expected ${to.list.length}, got ${all.length})`); for (const [i, x] of to.list.entries()) await store(x, all[i]); } else if (to.k === 'at') { const box = await ev(to.a), i = await ev(to.parts[0]); if (box instanceof Map) box.set(i, v); else if (Array.isArray(box) && !(box instanceof Tuple)) box[spot(box, i)] = v; else throw oops('TypeError', `'${typeOf(box)}' object does not support item assignment`); } else throw syntax('cannot assign to expression');
  };
  const loop = async (body) => { await c.breathe(); try { await run(body); } catch (e) { if (!(e instanceof Leave) || e.what === 'exit') throw e; return e.what === 'break'; } return false; };
  let echo = null; // the prompt prints what an expression is worth
  const run = async (list) => {
    for (const n of list) {
      w.line = n.line;
      switch (n.k) {
        case 'do': { const v = await ev(n.a); if (echo && v !== null) echo(`${repr(v)}\n`); break; }
        case 'set': { const v = await ev(n.v); for (const to of n.to) await store(to, v); break; }
        case 'import': for (const [m, as] of n.list) { const x = w.load(m); w.vars.set(as ?? m.split('.')[0], x); } break;
        case 'from': { const m = w.load(n.from); for (const [k, as] of n.list ?? Object.keys(m.kids).map((x) => [x, x])) { if (m.kids[k] === undefined) throw oops('ImportError', `cannot import name '${k}' from '${n.from}'`); w.vars.set(as, m.kids[k]); } break; }
        case 'when': { let done = false; for (const [cond, body] of n.arms) if (truth(await ev(cond))) { await run(body); done = true; break; } if (!done) await run(n.other); break; }
        case 'while': while (truth(await ev(n.cond))) if (await loop(n.body)) break; break;
        case 'for': for (const x of await items(await ev(n.list))) { bind(n.names, x); if (await loop(n.body)) break; } break;
        case 'with': { const v = await ev(n.v); if (n.to) w.vars.set(n.to, v); await run(n.body); break; }
        case 'leave': throw new Leave(n.what);
      }
    }
  };
  return (list, say = null) => { echo = say; return run(list); };
}

/* ---------- the command ---------- */

export async function* python(c) {
  const { f, rest } = opts(c, 'c:m:iuVBEsSOq', { version: 'V' }, { stop: true });
  if (f.V) { yield 'Python 3.13.5\n'; return 0; }
  // Output goes out as it comes: python itself does not have to be a generator for that.
  const queue = [], quiet = () => { if (gone) throw new Leave('exit'); };
  let wake = null, gone = false; // gone: nobody reads any more, as in `python3 x.py | head -1`
  const say = (x) => { quiet(); queue.push(x); wake?.(); };
  say.run = async (gen, into) => { for (;;) { const r = await gen.next(); if (r.done) return r.value ?? 0; if (into) into.push(r.value?.node ? r.value.text : r.value); else say(r.value); } };
  const flow = async function* (work) {
    let over = false, failed = null, value;
    work.then((v) => { value = v; }, (e) => { failed = e; }).then(() => { over = true; wake?.(); });
    try {
      for (;;) {
        for (const x of queue.splice(0)) yield x;
        if (queue.length) continue;
        if (over) break;
        await new Promise((done) => { wake = done; });
        wake = null;
      }
    } finally { gone = !over; }
    if (failed) throw failed;
    return value;
  };
  const src = { argv: f.c != null ? ['-c', ...rest] : [...rest.length ? rest : ['']] }, cc = { ...c, breathe: () => { quiet(); return c.breathe(); } }, w = world(cc, say, src), run = runner(cc, w);
  const play = async (code, from, echo) => {
    try { await run(parse(code), echo); return 0; } catch (e) {
      if (e instanceof Leave) { if (e.what === 'exit') return -1 - e.status; c.err(`  File "${from}", line 1\nSyntaxError: '${e.what}' outside loop\n`); return 1; }
      if (e instanceof TooSmall) { c.say(`This copy of Python is a small one: ${e.message} is not in it.`); return 1; }
      if (e instanceof RangeError) e = oops('MemoryError');
      if (!(e instanceof PyError)) throw e;
      const early = /^(Syntax|Indentation)Error/.test(e.message);
      c.err(early ? `  File "${from}", line 1\n${e.message}\n` : `Traceback (most recent call last):\n  File "${from}", line ${w.line ?? 1}, in <module>\n${e.message}\n`);
      return 1;
    }
  };
  const once = async function* (code, from) { const st = yield* flow(play(code, from)); return st < 0 ? (-1 - st) & 255 : st; };
  if (f.c != null) return yield* once(f.c, '<string>');
  if (f.m) { c.err(`/usr/bin/python3: No module named ${f.m}\n`); if (f.m === 'http.server') c.say('Nobody could reach it anyway. There is no cable.'); return 1; }
  if (rest.length && rest[0] !== '-') {
    let code;
    try { code = toText(c.fs.read(c.s.user, c.s.cwd, rest[0])); } catch (e) { c.err(`python3: can't open file '${c.fs.join(c.s.cwd, rest[0])}': [Errno ${e.code === 'EACCES' ? 13 : 2}] ${e.message}\n`); return 2; }
    return yield* once(code, rest[0]);
  }
  if (c.stdin) return yield* once(await c.stdin.text(), '<stdin>');
  yield 'Python 3.13.5 (main) on linux\nType "exit()" when you have had enough.\n';
  for (;;) {
    let line = await c.term.readLine({ prompt: '>>> ', sig: c.sig });
    if (line == null || /^\s*(exit|quit)\s*$/.test(line)) return 0;
    // A line that ends with a colon goes on until an empty one.
    if (/:\s*(#.*)?$/.test(line)) for (;;) { const more = await c.term.readLine({ prompt: '... ', sig: c.sig }); if (more == null || !more.trim()) break; line += `\n${more}`; }
    const st = yield* flow(play(line, '<python-input>', say));
    if (st < 0) return (-1 - st) & 255;
  }
}
