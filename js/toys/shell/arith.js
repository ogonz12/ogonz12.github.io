// $(( )), (( )) and let: 64-bit whole numbers with variables, assignments and ?:, the way bash
// counts. A small parser that works out the value as it reads. Never touches eval.
import { BashError } from './parse.js';

const TOKEN = /\s*(0[xX][0-9a-fA-F]+|\d+#[0-9a-zA-Z@_]+|\d+|[A-Za-z_]\w*|<<=|>>=|\*\*|\+\+|--|&&|\|\||<<|>>|<=|>=|==|!=|[-+*/%&|^]=|[-+*/%()<>!&|^~?:=,[\]])/y;
const LEVELS = [['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const MAX_WORK = 300000; // letters read for one answer. Variables that hold each other twice would take forever
const bit = (b) => (b ? 1n : 0n);

// vars: { get(name, index) -> string or undefined, set(name, index, text) }
export function arith(src, vars, depth = 0) {
  const text = src.trim();
  if (!text) return 0n;
  const fail = (what, tok) => new BashError(`${text}: ${what}${tok ? ` (error token is "${tok}")` : ''}`);
  if (depth > 50 || (vars.work = (vars.work ?? 0) + text.length) > MAX_WORK) throw fail('expression recursion level exceeded', text);

  const toks = [], from = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) {
      const left = text.slice(at).trim();
      if (!left) break;
      throw fail(/^\d/.test(left) ? 'value too great for base' : 'syntax error: operand expected', left);
    }
    toks.push(m[1]);
    from.push(TOKEN.lastIndex - m[1].length);
  }

  let i = 0;
  let idle = 0; // above zero while reading a part that must not run, like the b in 1 || b=2
  const left = (n = i) => text.slice(from[n] ?? text.length);
  const wrap = (v) => BigInt.asIntN(64, v);

  const DO = {
    '|': (a, b) => a | b, '^': (a, b) => a ^ b, '&': (a, b) => a & b, '==': (a, b) => bit(a === b), '!=': (a, b) => bit(a !== b),
    '<': (a, b) => bit(a < b), '>': (a, b) => bit(a > b), '<=': (a, b) => bit(a <= b), '>=': (a, b) => bit(a >= b),
    '<<': (a, b) => a << (b & 63n), '>>': (a, b) => a >> (b & 63n), '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b,
    '/': (a, b, at) => { if (!b) { if (idle) return 0n; throw fail('division by 0', left(at)); } return a / b; },
    '%': (a, b, at) => { if (!b) { if (idle) return 0n; throw fail('division by 0', left(at)); } return a % b; },
    '**': (a, b, at) => { if (b < 0n) throw fail('exponent less than 0', left(at)); let r = 1n; for (; b > 0n; b >>= 1n, a = wrap(a * a)) if (b & 1n) r = wrap(r * a); return r; },
  };

  const comma = () => { let v = assign(); while (toks[i] === ',') { i++; v = assign(); } return v; };

  const assign = () => {
    const at = i;
    if (/^[A-Za-z_]/.test(toks[i] ?? '')) {
      const spot = place();
      const op = toks[i];
      if (op === '=' || /^(<<|>>|[-+*/%&|^])=$/.test(op ?? '')) {
        i++;
        const here = i, v = assign();
        const r = wrap(op === '=' ? v : DO[op.slice(0, -1)](load(spot), v, here));
        if (!idle) vars.set(spot.name, spot.index, String(r));
        return r;
      }
      i = at;
    }
    return choose();
  };
  const choose = () => {
    const test = either();
    if (toks[i] !== '?') return test;
    i++;
    if (!test) idle++;
    const a = comma();
    if (!test) idle--;
    if (toks[i] !== ':') throw fail("`:' expected for conditional expression", left() || text.at(-1));
    i++;
    if (test) idle++;
    const b = choose();
    if (test) idle--;
    return test ? a : b;
  };
  const either = () => { let a = both(); while (toks[i] === '||') { i++; if (a) idle++; const b = both(); if (a) idle--; a = bit(a || b); } return a; };
  const both = () => { let a = level(0); while (toks[i] === '&&') { i++; if (!a) idle++; const b = level(0); if (!a) idle--; a = bit(a && b); } return a; };
  const level = (n) => {
    if (n === LEVELS.length) return power();
    let a = level(n + 1);
    while (LEVELS[n].includes(toks[i])) { const op = toks[i++], at = i; a = wrap(DO[op](a, level(n + 1), at)); }
    return a;
  };
  const power = () => { const a = unary(); if (toks[i] !== '**') return a; const at = ++i; return DO['**'](a, power(), at); };
  const unary = () => {
    const t = toks[i];
    if (t === '-') { i++; return wrap(-unary()); }
    if (t === '+') { i++; return unary(); }
    if (t === '!') { i++; return bit(!unary()); }
    if (t === '~') { i++; return ~unary(); }
    if (t === '++' || t === '--') { i++; const spot = place(), v = wrap(load(spot) + (t === '++' ? 1n : -1n)); if (!idle) vars.set(spot.name, spot.index, String(v)); return v; }
    return atom();
  };
  const atom = () => {
    const t = toks[i];
    if (t === '(') {
      i++;
      const v = comma();
      if (toks[i] !== ')') throw fail("missing `)'", left() || text.at(-1));
      i++;
      return v;
    }
    if (/^\d/.test(t ?? '')) { i++; return value(t); }
    if (/^[A-Za-z_]/.test(t ?? '')) {
      const spot = place(), v = load(spot), op = toks[i];
      if (op === '++' || op === '--') { i++; if (!idle) vars.set(spot.name, spot.index, String(wrap(v + (op === '++' ? 1n : -1n)))); }
      return v;
    }
    throw fail('syntax error: operand expected', left() || left(i - 1) || text);
  };
  const value = (t) => {
    if (/^0[xX]/.test(t)) return wrap(BigInt(t));
    const own = /^(\d+)#(.+)$/.exec(t);
    if (own || /^0\d/.test(t)) {
      const base = own ? +own[1] : 8, digits = own ? own[2] : t;
      if (base < 2 || base > 64) throw fail('invalid arithmetic base', t);
      let v = 0n;
      for (const ch of digits) {
        const d = /\d/.test(ch) ? +ch : ch === '@' ? 62 : ch === '_' ? 63 : ch >= 'a' ? ch.charCodeAt(0) - 87 : ch.charCodeAt(0) - (base <= 36 ? 55 : 29);
        if (d >= base) throw fail('value too great for base', t);
        v = BigInt.asUintN(64, v * BigInt(base) + BigInt(d));
      }
      return wrap(v);
    }
    return wrap(BigInt(t));
  };
  // A variable, or one item of a list.
  const place = () => {
    const name = toks[i++];
    if (!/^[A-Za-z_]/.test(name ?? '')) throw fail('syntax error: operand expected', left(i - 1) || text);
    if (toks[i] !== '[') return { name, index: null };
    i++;
    const v = comma();
    if (toks[i] !== ']') throw fail('syntax error: operand expected', left() || text);
    i++;
    return { name, index: Number(v) };
  };
  const load = ({ name, index }) => {
    const v = vars.get(name, index);
    if (v == null || v === '') return 0n;
    return /^-?[1-9]\d{0,17}$/.test(v) ? BigInt(v) : arith(v, vars, depth + 1); // a variable may hold a sum of its own
  };

  const v = comma();
  if (i < toks.length) throw fail(/^[A-Za-z_\d(]/.test(toks[i]) ? 'syntax error in expression' : 'syntax error: operand expected', left());
  return v;
}
