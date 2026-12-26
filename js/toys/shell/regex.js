// A small POSIX regular expression engine for grep, sed, awk, find, less and [[ =~ ]].
//
// The browser's own engine needs exponential time for patterns like (a+)+$ and would freeze the page.
// This one looks at every state in every position once at most, so nothing typed here can hang it.
// It also follows POSIX where JavaScript does not: the longest match wins, and a backslash is an
// ordinary character inside [ ].

const isWord = (ch) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);
const CLASS = {
  alpha: (c) => /\p{L}/u.test(c), digit: (c) => c >= '0' && c <= '9', alnum: (c) => /[\p{L}\p{N}]/u.test(c), upper: (c) => /\p{Lu}/u.test(c), lower: (c) => /\p{Ll}/u.test(c),
  space: (c) => /\s/.test(c), blank: (c) => c === ' ' || c === '\t', punct: (c) => /[!-/:-@[-`{-~]/.test(c), xdigit: (c) => /[0-9a-fA-F]/.test(c), cntrl: (c) => c < ' ' || c === '\x7f', print: (c) => c >= ' ' && c !== '\x7f', graph: (c) => c > ' ' && c !== '\x7f',
};
// \d, \w, \s and \h of Perl, for grep -P.
const PERL = { d: CLASS.digit, w: isWord, s: CLASS.space, h: CLASS.blank };
const perlClass = (k) => PERL[k] ?? (PERL[k?.toLowerCase()] && ((c) => !PERL[k.toLowerCase()](c)));
// \x41, \x{41}, \t: the letter that stands for, and how long the escape was
const perlLetter = (src, i) => {
  const x = /^x(?:\{([0-9a-f]{1,4})\}|([0-9a-f]{0,2}))/i.exec(src.slice(i, i + 7));
  return x ? [String.fromCharCode(parseInt(x[1] ?? (x[2] || '0'), 16)), x[0].length] : [{ n: '\n', t: '\t', r: '\r', f: '\f', e: '\x1b', a: '\x07' }[src[i]] ?? src[i], 1];
};
const MAX_PROGRAM = 6000;
const MAX_GROUPS = 400;
const MAX_STEPS = 3e7;
const MAX_REFS = 400000; // for patterns with \1, which cannot use the shortcut above
const MAX_SEEN = 64 << 20;
export class TooBig extends Error { constructor() { super('Regular expression too big'); } }

// [abc], [^a-z], [[:digit:]]: the test for one character, and where the bracket ends.
// Shared with the shell's own wildcards, where ! also means "not".
export function bracket(src, at, { bang = false, perl = false } = {}) {
  let i = at + 1;
  const neg = src[i] === '^' || (bang && src[i] === '!');
  if (neg) i++;
  const tests = [];
  for (let first = true; ; first = false) {
    const ch = src[i];
    if (ch === undefined) return null;
    if (ch === ']' && !first) break;
    if (ch === '[' && /[:.=]/.test(src[i + 1] ?? '')) {
      const kind = src[i + 1], end = src.indexOf(kind + ']', i + 2);
      if (end < 0) return null;
      const name = src.slice(i + 2, end);
      if (kind === ':') { if (!CLASS[name]) throw new Error('Invalid character class name'); tests.push(CLASS[name]); } else tests.push((c) => c === name);
      i = end + 2;
      continue;
    }
    // Wildcards and Perl do have escapes in here.
    const one = () => { if (src[i] !== '\\' || !src[i + 1] || !(bang || perl)) return src[i++]; const [x, long] = perl ? perlLetter(src, i + 1) : [src[i + 1], 1]; i += 1 + long; return x; };
    if (perl && ch === '\\' && perlClass(src[i + 1])) { tests.push(perlClass(src[i + 1])); i += 2; continue; }
    const from = one();
    if (src[i] === '-' && src[i + 1] !== undefined && src[i + 1] !== ']') {
      i++;
      const to = one();
      if (to < from) throw new Error('Invalid range end');
      tests.push((c) => c >= from && c <= to);
    } else tests.push((c) => c === from);
  }
  const any = (c) => tests.some((t) => t(c));
  return { test: neg ? (c) => !any(c) : any, end: i + 1 };
}

/* ---------- pattern -> tree ---------- */

function read(src, basic, state, perl) {
  let i = 0;
  const op = (ch) => (basic ? src[i] === '\\' && src[i + 1] === ch : src[i] === ch); // is ch special here?
  const eat = () => { i += basic ? 2 : 1; };

  const either = () => {
    const list = [run()];
    while (op('|')) { eat(); list.push(run()); }
    return list.length > 1 ? { t: 'alt', list } : list[0];
  };
  const run = () => {
    const list = [];
    while (i < src.length && !op('|') && !op(')')) {
      let node = atom(!list.length);
      for (let q; (q = repeat(!list.length && node.t === 'bol')); ) node = { t: 'rep', node, ...q };
      list.push(node);
    }
    return { t: 'cat', list };
  };
  const repeat = (afterStart) => {
    const q = times(afterStart);
    if (q && perl && /[?+]/.test(src[i] ?? '')) q.lazy = src[i++] === '?'; // as little as possible
    return q;
  };
  const times = (afterStart) => {
    if (src[i] === '*' && !(basic && afterStart)) { i++; return { min: 0, max: Infinity }; }
    if (op('+')) { eat(); return { min: 1, max: Infinity }; }
    if (op('?')) { eat(); return { min: 0, max: 1 }; }
    if (!op('{')) return null;
    const m = (basic ? /^\\\{(\d*)(,?)(\d*)\\\}/ : /^\{(\d*)(,?)(\d*)\}/).exec(src.slice(i));
    if (!m || !(m[1] || m[2])) { if (basic) throw new Error(m ? 'Invalid content of \\{\\}' : 'Unmatched \\{'); return null; }
    i += m[0].length;
    const min = +(m[1] || 0), max = m[2] ? (m[3] ? +m[3] : Infinity) : min;
    if (max < min) throw new Error('Invalid content of \\{\\}');
    if (min > 1000) throw new TooBig();
    return { min, max };
  };
  const letter = (ch) => ({ t: 'char', test: (c) => c === ch, ch });
  const atom = (first) => {
    const ch = src[i];
    if (ch === '[') {
      const b = bracket(src, i, { perl });
      if (!b) throw new Error('Unmatched [, [^, [:, [., or [=');
      i = b.end;
      return { t: 'char', test: b.test };
    }
    if (op('(')) {
      eat();
      // (?:x) is not POSIX, but people type it. The others are for Perl only.
      const as = basic ? '' : (perl ? /^\?(?::|<?[=!]|P?<[a-z_]\w*>|i\))/i : /^\?:/).exec(src.slice(i, i + 40))?.[0] ?? '';
      if (perl && !as && src[i] === '?') throw new Error('unrecognized character after (? or (?-');
      i += as.length;
      if (as === '?i)') { state.icase = true; return { t: 'cat', list: [] }; }
      if (++state.opened > MAX_GROUPS) throw new TooBig();
      const n = !as || /\w/.test(as) ? ++state.groups : 0, node = either();
      if (!op(')')) throw new Error('Unmatched ( or \\(');
      eat();
      return n ? { t: 'cap', n, node } : as === '?:' ? node : { t: 'look', node, back: as.includes('<'), not: as.endsWith('!') };
    }
    if (ch === '\\') {
      const next = src[i + 1];
      if (next === undefined) throw new Error('Trailing backslash');
      i += 2;
      if (perl) {
        if (perlClass(next)) return { t: 'char', test: perlClass(next) };
        if (next === 'K') return { t: 'keep' };
        if (next === 'A') return { t: 'bol' };
        if (next === 'z' || next === 'Z') return { t: 'eol' };
        if (/[xrfea]/.test(next)) { const [x, long] = perlLetter(src, i - 1); i += long - 1; return letter(x); }
      }
      if (next === 'w') return { t: 'char', test: isWord };
      if (next === 'W') return { t: 'char', test: (c) => !isWord(c) };
      if (next === 's') return { t: 'char', test: CLASS.space };
      if (next === 'S') return { t: 'char', test: (c) => !CLASS.space(c) };
      if ('<>bB'.includes(next)) return { t: next };
      if (next >= '1' && next <= '9') { if (+next > state.groups) throw new Error('Invalid back reference'); state.refs = true; return { t: 'ref', n: +next }; }
      return letter(next === 'n' ? '\n' : next === 't' ? '\t' : next);
    }
    if (ch === '.') { i++; return { t: 'char', test: (c) => c !== '\n' }; }
    if (ch === '^' && (!basic || first)) { i++; return { t: 'bol' }; }
    if (ch === '$' && (!basic || i === src.length - 1 || /^\\[)|]/.test(src.slice(i + 1, i + 3)))) { i++; return { t: 'eol' }; }
    i++;
    return letter(ch); // a * with nothing before it is a plain star
  };

  const tree = either();
  if (i < src.length) throw new Error('Unmatched ) or \\)');
  return tree;
}

// The shortest and the longest text that a part can match.
function reach(n) {
  if (n.t === 'char') return [1, 1];
  if (n.t === 'ref') return [0, Infinity];
  const all = (n.list ?? (n.t === 'cap' || n.t === 'rep' ? [n.node] : [])).map(reach);
  if (n.t === 'alt') return [Math.min(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1]))];
  const sum = [0, 1].map((k) => all.reduce((s, x) => s + x[k], 0));
  return n.t === 'rep' ? [sum[0] * n.min, sum[1] && n.max && sum[1] * n.max] : sum;
}

/* ---------- tree -> program ---------- */

function build(tree) {
  const prog = [];
  let visits = 0; // a{0}{1000}{1000} is a lot of nothing
  const put = (op) => { prog.push(op); return op; };
  const go = (n) => {
    if (prog.length > MAX_PROGRAM || ++visits > MAX_PROGRAM * 4) throw new TooBig();
    if (n.t === 'cat') n.list.forEach(go);
    else if (n.t === 'alt') {
      const ends = [];
      n.list.forEach((x, k) => {
        if (k === n.list.length - 1) { go(x); return; }
        const split = put({ o: 'split', a: prog.length + 1 });
        go(x);
        ends.push(put({ o: 'jump' }));
        split.b = prog.length;
      });
      for (const e of ends) e.a = prog.length;
    } else if (n.t === 'rep') {
      for (let k = 0; k < n.min; k++) go(n.node);
      if (n.max === Infinity) {
        const at = prog.length, split = put({ o: 'split', a: at + 1 });
        go(n.node);
        put({ o: 'jump', a: at });
        split.b = prog.length;
        if (n.lazy) [split.a, split.b] = [split.b, split.a];
      } else {
        const splits = [];
        for (let k = n.min; k < n.max; k++) { splits.push(put({ o: 'split', a: prog.length + 1 })); go(n.node); }
        for (const s of splits) { s.b = prog.length; if (n.lazy) [s.a, s.b] = [s.b, s.a]; }
      }
    } else if (n.t === 'look') {
      const [min, max] = n.back ? reach(n.node) : [0, 0];
      if (max === Infinity) throw new Error('lookbehind assertion is not fixed length');
      put({ o: 'look', back: n.back, not: n.not, min, max, prog: build(n.back ? { t: 'cat', list: [n.node, { t: 'eol' }] } : n.node) });
    } else if (n.t === 'cap') { put({ o: 'save', n: n.n * 2 }); go(n.node); put({ o: 'save', n: n.n * 2 + 1 }); } else put({ o: n.t, test: n.test, n: n.n });
  };
  go(tree);
  put({ o: 'match' });
  return prog;
}

/* ---------- running it ---------- */

// Which states have been in which place. One sheet serves every search: `round` tells their marks apart.
// A look ahead or behind is a search inside a search and writes on a sheet of its own.
const sheets = [];
// how: { refs, fold, first }, the last one for Perl, where the first way that works wins, not the longest.
// work: how many steps this text has taken so far.
function search(prog, s, from, how, work, level = 0) {
  const { refs, fold, first } = how, n = s.length, w = n + 1, size = prog.length * w;
  if (!refs && size > MAX_SEEN) throw new TooBig();
  const page = sheets[level] ??= { marks: new Uint8Array(level ? 1 << 12 : 1 << 16), round: 0 };
  if (size > page.marks.length && !refs) page.marks = new Uint8Array(size);
  if (++page.round > 255) { page.marks.fill(0); page.round = 1; }
  const seen = refs ? null : page.marks, mark = page.round, most = refs ? MAX_REFS : MAX_STEPS;
  for (let start = from; start <= (level ? from : n); start++) {
    let best = null;
    const todo = [[0, start, null]];
    while (todo.length) {
      let [pc, i, saved] = todo.pop();
      for (;;) {
        if (++work.steps > most) throw new TooBig();
        if (seen) { const k = pc * w + i; if (seen[k] === mark) break; seen[k] = mark; }
        const { o, a, b, n: k, test } = prog[pc];
        if (o === 'char') { if (i < n && test(s[i])) { pc++; i++; continue; } } else if (o === 'split') { todo.push([b, i, saved]); pc = a; continue; } else if (o === 'jump') { pc = a; continue; } else if (o === 'save') { saved = { k, i, up: saved }; pc++; continue; } else if (o === 'keep') { saved = { k: -1, i, up: saved }; pc++; continue; } else if (o === 'match') { if (!best || i > best.end) best = { end: i, saved }; if (first) todo.length = 0; } else if (o === 'look') {
          if (peek(prog[pc], s, i, how, work, level + 1) !== prog[pc].not) { pc++; continue; }
        } else if (o === 'ref') {
          const text = group(s, saved, k) ?? '', here = s.slice(i, i + text.length);
          if (fold ? here.toLowerCase() === text.toLowerCase() : here === text) { pc++; i += text.length; continue; }
        } else {
          const before = isWord(s[i - 1]), after = isWord(s[i]);
          const ok = o === 'bol' ? i === 0 : o === 'eol' ? i === n : o === '<' ? !before && after : o === '>' ? before && !after : o === 'b' ? before !== after : o === 'B' ? before === after : o === 'open' ? !before : !after;
          if (ok) { pc++; continue; }
        }
        break;
      }
    }
    if (best) return { index: start, ...best };
  }
  return null;
}
// (?=x) looks ahead from here. (?<=x) looks for an x that ends right here.
function peek({ prog, back, min, max }, s, at, how, work, level) {
  if (!back) return search(prog, s, at, how, work, level) != null;
  const left = s.slice(0, at);
  for (let k = min; k <= max && k <= at; k++) if (search(prog, left, at - k, how, work, level)) return true;
  return false;
}
function group(s, saved, n) {
  let end = null;
  for (let x = saved; x; x = x.up) {
    if (x.k === n * 2 + 1 && end == null) end = x.i;
    if (x.k === n * 2 && end != null) return s.slice(x.i, end);
  }
  return undefined;
}

// basic: grep and sed without -E. fixed: no special characters. perl: grep -P. Several lines are several patterns.
// -> { exec(text, from) -> { index, end, groups } | null, test(text), all(text) }
export function compile(src, { basic = false, fixed = false, perl = false, icase = false, word = false, line = false } = {}) {
  const state = { groups: 0, opened: 0, refs: false };
  const lines = src.split('\n');
  const trees = lines.map((p) => (fixed ? { t: 'cat', list: [...p].map((ch) => ({ t: 'char', test: (c) => c === ch, ch })) } : read(p, basic, state, perl)));
  icase ||= !!state.icase;
  // Plain words do not need a machine.
  const plain = !icase && !word && !line && trees.length === 1 && trees[0].t === 'cat' && trees[0].list.every((x) => x.ch) ? trees[0].list.map((x) => x.ch).join('') : null;
  if (icase) {
    const fold = (n) => { if (n.test) { const t = n.test; n.test = (c) => t(c) || t(c.toLowerCase()) || t(c.toUpperCase()); } n.list?.forEach(fold); if (n.node) fold(n.node); };
    trees.forEach(fold);
  }
  let tree = trees.length > 1 ? { t: 'alt', list: trees } : trees[0];
  if (word) tree = { t: 'cat', list: [{ t: 'open' }, tree, { t: 'shut' }] };
  if (line) tree = { t: 'cat', list: [{ t: 'bol' }, tree, { t: 'eol' }] };
  const prog = build(tree);

  const exec = (text, from = 0, work = { steps: 0 }) => {
    if (plain != null) { const at = text.indexOf(plain, from); return at < 0 ? null : { index: at, end: at + plain.length, groups: [plain] }; }
    const hit = search(prog, text, from, { refs: state.refs, fold: icase, first: perl }, work);
    if (!hit) return null;
    let index = hit.index; // \K forgets what came before it
    for (let x = hit.saved; x; x = x.up) if (x.k === -1) { index = x.i; break; }
    return { index, end: hit.end, groups: Array.from({ length: state.groups + 1 }, (_, n) => (n ? group(text, hit.saved, n) : text.slice(index, hit.end))) };
  };
  return {
    exec,
    test: (text) => exec(text) != null,
    // Every match from left to right, none of them overlapping.
    *all(text) {
      const work = { steps: 0 };
      for (let at = 0, last = -1; at <= text.length;) {
        const m = exec(text, at, work);
        if (!m) return;
        if (m.end === m.index && m.index === last) { at = m.index + 1; continue; } // nothing, right after a match
        yield m;
        last = m.end;
        at = m.end > m.index ? m.end : m.end + 1;
      }
    },
  };
}
