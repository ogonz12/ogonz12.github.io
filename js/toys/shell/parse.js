// Turns a line of bash into a tree: quotes, escapes, variables, $( ), $(( )), pipes, redirects,
// here documents, ; && || &, ( ), { }, [[ ]], (( )), if, for, while, until, case and functions.
// Nothing is run here.

export class BashError extends Error {} // the message is what bash prints
// More input is needed: the terminal shows "> ". want: the character that is missing. here: the word
// that ends a here document.
export class Incomplete extends Error { constructor(want, here = null) { super(want ? `unexpected EOF while looking for matching \`${want}'` : 'syntax error: unexpected end of file'); this.here = here; } }

const near = (tok) => new BashError(`syntax error near unexpected token \`${tok === '\n' ? 'newline' : tok}'`);
const OPS = ['&>>', '<<<', ';;&', '&&', '||', ';;', ';&', '|&', '&>', '|', ';', '&', '(', ')'];
const RESERVED = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', '}', 'esac', 'in']);
const OPENERS = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!', '{', 'time']);
const DECLARERS = new Set(['export', 'declare', 'typeset', 'local', 'readonly']);

/* ---------- words ---------- */

// A word is a list of segments:
//   { k: 's', v, q }         text (q: it was quoted, so no splitting and no globbing)
//   { k: 'v', name, q, ... } a variable: index, len, keys, ind (${!x}), op with arg and rep
//   { k: 'c', src, q }       $(command)
//   { k: 'a', segs, q }      $((arithmetic))
//   { k: 'p', src }          <(command)
//   { k: 'arr', words }      the list in name=( ... )

class Lexer {
  constructor(src) {
    this.src = src;
    this.i = 0;
    this.first = true; // is the next word the start of a command?
    this.heres = []; // here documents whose text starts on the next line
  }

  tokens() {
    const out = [];
    for (;;) {
      const t = this.token();
      t.at = this.from; // where it stands in the source, so that `type` and `jobs` can quote it
      t.end = this.i;
      out.push(t);
      if (t.t === 'eof') break;
      this.first = t.t === 'op' || (t.t === 'word' && t.plain && OPENERS.has(t.v));
    }
    if (this.heres.length) throw new Incomplete('', this.heres[0].end);
    return out;
  }

  blanks(also = '') {
    const { src } = this;
    for (;;) {
      const ch = src[this.i];
      if (ch === '\\' && src[this.i + 1] === '\n') this.i += 2;
      else if (ch !== undefined && (' \t\r\u00a0' + also).includes(ch)) this.i++;
      else return;
    }
  }

  token() {
    const { src } = this;
    this.blanks();
    this.from = this.i;
    if (this.i >= src.length) return { t: 'eof', v: 'newline' };
    const rest = src.slice(this.i, this.i + 12);
    if (rest[0] === '\n') { this.i++; this.bodies(); return { t: 'op', v: '\n' }; }
    if (rest[0] === '#') {
      while (this.i < src.length && src[this.i] !== '\n') this.i++;
      return this.token();
    }
    if (rest.startsWith('((')) {
      const end = matching(src, this.i);
      if (src[end - 1] === ')' && matching(src, this.i + 1) === end - 1) {
        const inner = src.slice(this.i + 2, end - 1);
        this.i = end + 1;
        return { t: 'arith', src: inner, v: '((' };
      }
    }
    const here = /^(\d*)<<(-?)(?!<)/.exec(rest);
    if (here) {
      this.i += here[0].length;
      this.blanks();
      const w = this.word();
      if (!w.v) throw near('newline');
      const doc = { end: w.segs.map((x) => x.v ?? '').join(''), quoted: w.segs.some((x) => x.q), strip: !!here[2], segs: [] };
      this.heres.push(doc);
      return { t: 'redir', op: '<<', fd: null, doc, v: '<<' };
    }
    const fd = /^(\d*)(>>|>&|<&|>\||<>|>(?!\()|<(?![<(]))/.exec(rest);
    if (fd) {
      this.i += fd[0].length;
      return { t: 'redir', op: fd[2], fd: fd[1] === '' ? null : +fd[1], v: fd[2] };
    }
    for (const op of OPS) {
      if (rest.startsWith(op)) {
        this.i += op.length;
        if (op === '<<<' || op === '&>' || op === '&>>') return { t: 'redir', op, fd: null, v: op };
        return { t: 'op', v: op };
      }
    }
    const w = this.word();
    return this.first && w.plain && w.v === '[[' ? this.condition() : w;
  }

  // The text of <<EOF documents, read once the line that asked for them is over.
  bodies() {
    const { src } = this;
    for (const doc of this.heres.splice(0)) {
      let text = '';
      for (;;) {
        if (this.i >= src.length) throw new Incomplete('', doc.end);
        const nl = src.indexOf('\n', this.i), end = nl < 0 ? src.length : nl;
        let line = src.slice(this.i, end);
        this.i = nl < 0 ? end : end + 1;
        if (doc.strip) line = line.replace(/^\t+/, '');
        if (line === doc.end) break;
        if (nl < 0) throw new Incomplete('', doc.end);
        text += line + '\n';
      }
      doc.segs = doc.quoted ? [{ k: 's', v: text, q: true }] : soft(text);
    }
  }

  // Everything between [[ and ]]
  condition() {
    const toks = [];
    for (;;) {
      this.blanks('\n');
      if (this.i >= this.src.length) throw new Incomplete();
      const two = this.src.substr(this.i, 2), one = two[0];
      if (two === '&&' || two === '||') { toks.push({ op: two }); this.i += 2; continue; }
      if ('()<>'.includes(one)) { toks.push({ op: one }); this.i++; continue; }
      const w = this.word({ regex: toks.at(-1)?.v === '=~' });
      if (w.plain && w.v === ']]') return { t: 'cond', toks, v: '[[' };
      if (!w.v) throw near(one);
      toks.push(w);
    }
  }

  // regex: the word after =~, where | and ( ) are part of the pattern.
  // whole: read to the end of the text, spaces included. q: the text sits inside double quotes.
  word({ regex = false, whole = false, q = false, single = true } = {}) {
    const { src } = this, from = this.i, segs = [];
    let lit = '', depth = 0;
    const flush = () => { if (lit) segs.push({ k: 's', v: lit, q }); lit = ''; };
    while (this.i < src.length) {
      const ch = src[this.i], next = src[this.i + 1];
      if ((ch === '<' || ch === '>') && next === '(' && !regex && !whole) {
        if (ch === '>') throw new BashError('>( ): this shell can only read from a command that way');
        const end = matching(src, this.i + 1);
        flush();
        segs.push({ k: 'p', src: src.slice(this.i + 2, end) });
        this.i = end + 1;
        continue;
      }
      if (ch === '(' && !segs.length && !regex && !whole && /^[A-Za-z_]\w*\+?=$/.test(lit)) {
        const end = matching(src, this.i), words = [];
        for (const t of new Lexer(src.slice(this.i + 1, end)).tokens()) {
          if (t.t === 'word') words.push(t);
          else if (t.t !== 'eof' && t.v !== '\n') throw near(t.v);
        }
        flush();
        segs.push({ k: 'arr', words });
        this.i = end + 1;
        break;
      }
      if (ch === '[' && !segs.length && !regex && !whole && /^[A-Za-z_]\w*$/.test(lit)) {
        const end = subscript(src, this.i);
        if (end > 0 && /^\+?=/.test(src.slice(end + 1, end + 3))) { lit += src.slice(this.i, end + 1); this.i = end + 1; continue; }
      }
      if (regex) {
        if (/\s/.test(ch) && !depth) break;
        if (ch === '(') depth++;
        if (ch === ')') { if (!depth) break; depth--; }
      } else if (!whole && /[\s|&;<>()\u00a0]/.test(ch)) break;

      if (ch === '\\') {
        if (this.i + 1 >= src.length) { if (whole) { lit += ch; this.i++; continue; } throw new Incomplete(); }
        if (regex) lit += ch + next;
        else if (q && !'$`"\\\n}'.includes(next)) lit += ch + next;
        else if (next !== '\n') { flush(); segs.push({ k: 's', v: next, q: true }); }
        this.i += 2;
      } else if (ch === "'" && single) {
        const end = src.indexOf("'", this.i + 1);
        if (end < 0) throw new Incomplete("'");
        flush();
        segs.push({ k: 's', v: src.slice(this.i + 1, end), q: true });
        this.i = end + 1;
      } else if (ch === '"' || (ch === '$' && next === '"' && !q)) {
        flush();
        this.i += ch === '"' ? 1 : 2;
        this.quoted(segs);
      } else if (ch === '$' && next === "'" && !q) {
        let end = this.i + 2;
        while (end < src.length && src[end] !== "'") end += src[end] === '\\' ? 2 : 1;
        if (end >= src.length) throw new Incomplete("'");
        flush();
        segs.push({ k: 's', v: unescapeC(src.slice(this.i + 2, end)), q: true });
        this.i = end + 1;
      } else if (ch === '$' || ch === '`') {
        const seg = this.dollar(q);
        if (seg) { flush(); segs.push(seg); } else { lit += '$'; this.i++; }
      } else { lit += ch; this.i++; }
    }
    flush();
    // plain: safe to compare with reserved words and aliases
    return { t: 'word', v: src.slice(from, this.i), segs, plain: segs.length === 1 && segs[0].k === 's' && !segs[0].q };
  }

  // The inside of "..." or, without an end, of a here document.
  quoted(segs, end = '"') {
    const { src } = this;
    let lit = '', any = false;
    const flush = () => { if (lit) { segs.push({ k: 's', v: lit, q: true }); any = true; } lit = ''; };
    while (this.i < src.length) {
      const ch = src[this.i];
      if (ch === end) {
        flush();
        if (!any) segs.push({ k: 's', v: '', q: true });
        this.i++;
        return;
      }
      if (ch === '\\' && this.i + 1 < src.length && `${end ?? ''}\\$\`\n`.includes(src[this.i + 1])) {
        if (src[this.i + 1] !== '\n') lit += src[this.i + 1];
        this.i += 2;
      } else if (ch === '$' || ch === '`') {
        const seg = this.dollar(true);
        if (seg) { flush(); segs.push(seg); any = true; } else { lit += '$'; this.i++; }
      } else { lit += ch; this.i++; }
    }
    if (end) throw new Incomplete(end);
    flush();
  }

  // $name ${name} $(cmd) $((1+1)) `cmd`. Returns null for a lone dollar sign.
  dollar(q) {
    const { src } = this;
    if (src[this.i] === '`') {
      let end = this.i + 1;
      while (end < src.length && src[end] !== '`') end += src[end] === '\\' ? 2 : 1;
      if (end >= src.length) throw new Incomplete('`');
      const inner = src.slice(this.i + 1, end).replace(/\\([`\\$])/g, '$1');
      this.i = end + 1;
      return { k: 'c', src: inner, q };
    }
    const next = src[this.i + 1];
    if (next === '(') {
      const end = matching(src, this.i + 1);
      const maths = src[this.i + 2] === '(' && src[end - 1] === ')' && matching(src, this.i + 2) === end - 1;
      const inner = maths ? src.slice(this.i + 3, end - 1) : src.slice(this.i + 2, end);
      this.i = end + 1;
      return maths ? { k: 'a', segs: soft(inner), q } : { k: 'c', src: inner, q };
    }
    if (next === '{') {
      const end = closing(src, this.i + 2, q);
      const inner = src.slice(this.i + 2, end);
      this.i = end + 1;
      return { k: 'v', q, ...parameter(inner, q) };
    }
    const m = /^([A-Za-z_]\w*|[?$!#@*0-9-])/.exec(src.slice(this.i + 1, this.i + 200));
    if (!m) return null;
    this.i += 1 + m[0].length;
    return { k: 'v', name: m[0], q };
  }
}

// Text where only $ and ` mean something: here documents and arithmetic.
function soft(text) {
  const segs = [];
  new Lexer(text).quoted(segs, null);
  return segs;
}
const whole = (text, q, single = !q) => new Lexer(text).word({ whole: true, q, single }).segs;

// What stands between ${ and }
function parameter(inner, q) {
  const bad = { bad: `\${${inner}}: bad substitution` }; // bash only complains when it gets there
  const at = (index) => (index === undefined || /^[@*]$/.test(index) ? index : whole(index, false));
  let m = /^#([A-Za-z_]\w*|[@*\d])(?:\[([^\]]*)\])?$/.exec(inner);
  if (m) return { name: m[1], index: at(m[2]), len: true };
  m = /^!([A-Za-z_]\w*)\[[@*]\]$/.exec(inner);
  if (m) return { name: m[1], keys: true };
  m = /^!([A-Za-z_]\w*|\d+|[#?@*$!-])$/.exec(inner);
  if (m) return { name: m[1], ind: true };
  m = /^([A-Za-z_]\w*|\d+|[?$!#@*-])(?:\[([^\]]*)\])?([\s\S]*)$/.exec(inner);
  if (!m) return bad;
  const seg = { name: m[1], index: at(m[2]) }, rest = m[3];
  if (!rest) return seg;
  if ((m = /^(:?[-=?+])([\s\S]*)$/.exec(rest))) return { ...seg, op: m[1], arg: whole(m[2], q) };
  if ((m = /^(##?|%%?|\^\^?|,,?)([\s\S]*)$/.exec(rest))) return { ...seg, op: m[1], arg: whole(m[2], q, true) };
  if ((m = /^(\/[/#%]?)([\s\S]*)$/.exec(rest))) {
    // The first / that is not quoted or escaped ends the pattern.
    let i = 0;
    for (; i < m[2].length && m[2][i] !== '/'; i++) {
      if (m[2][i] === '\\') i++;
      else if (m[2][i] === "'" || m[2][i] === '"') { const e = m[2].indexOf(m[2][i], i + 1); if (e > 0) i = e; }
    }
    return { ...seg, op: m[1], arg: whole(m[2].slice(0, i), q, true), rep: whole(m[2].slice(i + 1), q, true) };
  }
  if (rest[0] === ':' && rest.length > 1) {
    const [off, ...len] = rest.slice(1).split(':');
    return { ...seg, op: ':', off: soft(off), size: len.length ? soft(len.join(':')) : null };
  }
  if ((m = /^@([QULu])$/.exec(rest))) return { ...seg, op: '@' + m[1] };
  return bad;
}

// Index of the ) that closes the ( at `open`, minding quotes and comments.
function matching(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') i++;
    else if (ch === "'") { i = src.indexOf("'", i + 1); if (i < 0) break; }
    else if (ch === '"') i = pastQuote(src, i);
    else if (ch === '#' && /[\s;]/.test(src[i - 1] ?? '') && src.indexOf('\n', i) > 0) i = src.indexOf('\n', i);
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i;
  }
  throw new Incomplete(')');
}
// Index of the " that ends the string starting at i. "$(echo ")")" is one string.
function pastQuote(src, i) {
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === '"') return j;
    else if (src[j] === '$' && src[j + 1] === '(') j = matching(src, j + 1);
    else if (src[j] === '$' && src[j + 1] === '{') j = closing(src, j + 2, true);
  }
  throw new Incomplete('"');
}
// Index of the } that ends a ${ whose inside starts at i.
function closing(src, i, q) {
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') i++;
    else if (ch === '}') return i;
    else if (ch === "'" && !q) { i = src.indexOf("'", i + 1); if (i < 0) break; }
    else if (ch === '"') i = pastQuote(src, i);
    else if (ch === '$' && src[i + 1] === '{') i = closing(src, i + 2, q);
    else if (ch === '$' && src[i + 1] === '(') i = matching(src, i + 1);
  }
  throw new Incomplete('}');
}
// Index of the ] that closes the [ at `open`, or -1. The inside may hold quotes, spaces and brackets.
function subscript(src, open) {
  let depth = 0;
  for (let i = open; i < src.length && src[i] !== '\n'; i++) {
    const ch = src[i];
    if (ch === '\\') i++;
    else if (ch === "'" || ch === '"') { i = src.indexOf(ch, i + 1); if (i < 0) return -1; } else if (ch === '[') depth++;
    else if (ch === ']' && --depth === 0) return i;
  }
  return -1;
}

// \n \t \x41 \u00e1 \033 and so on: used by $'..', echo -e and printf
const utf8 = new TextDecoder();
export function unescapeC(s) {
  return s.replace(/(?:\\x[0-9a-fA-F]{1,2})+|\\(u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|0?[0-7]{1,3}|[\s\S])/g, (all, e) => {
    if (!e) return utf8.decode(Uint8Array.from(all.slice(2).split('\\x'), (x) => parseInt(x, 16))); // \xc3\xa9 is one letter
    if (/^[uU]./.test(e)) return String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(1), 16)));
    if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8) & 255);
    return { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"' }[e] ?? '\\' + e;
  });
}

/* ---------- grammar ---------- */

class Parser {
  constructor(src, aliases = {}) {
    this.src = src;
    this.toks = new Lexer(src).tokens();
    this.p = 0;
    this.aliases = aliases;
    this.grown = 0; // what aliases have added so far
  }
  get tok() { return this.toks[this.p]; }
  is(v) { return this.tok.t === 'op' && this.tok.v === v; }
  kw(v) { return this.tok.t === 'word' && this.tok.plain && this.tok.v === v; }
  oops() { return this.tok.t === 'eof' ? new Incomplete() : near(this.tok.v); }
  need(v) { if (!this.kw(v) && !this.is(v)) throw this.oops(); this.p++; }
  skipNewlines() { while (this.is('\n')) this.p++; }
  text(from) { return this.src.slice(this.toks[from].at, this.toks[this.p - 1].end); }

  program() {
    const list = this.list([]);
    if (this.tok.t !== 'eof') throw near(this.tok.v);
    return list;
  }

  // Commands joined by ; & and newlines, up to one of the closing words.
  // Each item is a chain of pipelines joined by && and ||.
  list(until, { empty = !until.length } = {}) {
    const items = [];
    this.skipNewlines();
    while (this.tok.t !== 'eof' && !until.some((u) => this.kw(u) || this.is(u))) {
      const from = this.p;
      const chain = [{ op: '', node: this.pipeline() }];
      while (this.is('&&') || this.is('||')) {
        const op = this.tok.v;
        this.p++;
        this.skipNewlines();
        chain.push({ op, node: this.pipeline() });
      }
      const item = { chain, bg: false, text: this.text(from) };
      items.push(item);
      if (!this.is(';') && !this.is('&') && !this.is('\n')) break;
      item.bg = this.is('&');
      const line = this.is('\n');
      this.p++;
      if (!line && (this.is(';') || this.is('&'))) throw near(this.tok.v);
      this.skipNewlines();
    }
    if (!items.length && !empty) throw this.oops();
    return { k: 'list', items };
  }

  pipeline() {
    let neg = false, timed = false;
    if (this.kw('time')) { timed = true; this.p++; }
    while (this.kw('!')) { neg = !neg; this.p++; }
    const cmds = [this.command()];
    while (this.is('|') || this.is('|&')) {
      const both = this.is('|&');
      this.p++;
      this.skipNewlines();
      if (both) (cmds.at(-1).redirs ||= []).push({ op: '>&', fd: 2, word: { segs: [{ k: 's', v: '1', q: false }] } });
      cmds.push(this.command());
    }
    return { k: 'pipe', cmds, neg, timed };
  }

  command() {
    const t = this.tok;
    if (t.t === 'eof') throw new Incomplete();
    if (this.is('(')) {
      this.p++;
      const body = this.list([')']);
      this.need(')');
      return this.redirs({ k: 'sub', body });
    }
    if (t.t === 'arith') { this.p++; return this.redirs({ k: 'arith', src: t.src, segs: soft(t.src) }); }
    if (t.t === 'cond') { this.p++; return this.redirs({ k: 'cond', expr: condition(t.toks) }); }
    if (t.t === 'op') throw near(t.v);
    if (t.t === 'word' && t.plain) {
      if (t.v === '{') { this.p++; const body = this.list(['}']); this.need('}'); return this.redirs({ k: 'group', body }); }
      if (t.v === 'if') return this.redirs(this.ifs());
      if (t.v === 'for' || t.v === 'select') return this.redirs(this.fors());
      if (t.v === 'case') return this.redirs(this.cases());
      if (t.v === 'while' || t.v === 'until') {
        this.p++;
        const cond = this.list(['do']);
        return this.redirs({ k: 'while', until: t.v === 'until', cond, body: this.block() });
      }
      const after = this.toks[this.p + 1];
      if (t.v === 'function' || (after.t === 'op' && after.v === '(' && this.toks[this.p + 2].v === ')')) return this.func();
      if (RESERVED.has(t.v) && t.v !== 'in') throw near(t.v);
    }
    return this.simple();
  }

  block() { this.need('do'); const body = this.list(['done']); this.need('done'); return body; }

  ifs() {
    const arms = [];
    let other = null;
    do {
      this.p++; // if, elif
      const cond = this.list(['then']);
      this.need('then');
      arms.push({ cond, body: this.list(['elif', 'else', 'fi']) });
    } while (this.kw('elif'));
    if (this.kw('else')) { this.p++; other = this.list(['fi']); }
    this.need('fi');
    return { k: 'if', arms, other };
  }

  fors() {
    this.p++;
    const menu = this.toks[this.p - 1].v === 'select', t = this.tok;
    if (t.t === 'arith' && !menu) {
      this.p++;
      const parts = t.src.split(';');
      if (parts.length !== 3) throw new BashError('syntax error: arithmetic expression required');
      if (this.is(';')) this.p++;
      this.skipNewlines();
      const [init, cond, step] = parts.map((x) => (x.trim() ? { src: x, segs: soft(x) } : null));
      return { k: 'cfor', init, cond, step, body: this.block() };
    }
    if (t.t !== 'word') throw this.oops();
    if (!/^[A-Za-z_]\w*$/.test(t.v)) throw new BashError(`\`${t.v}': not a valid identifier`);
    this.p++;
    this.skipNewlines();
    let words = null;
    if (this.kw('in')) {
      this.p++;
      words = [];
      while (this.tok.t === 'word') { words.push(this.tok); this.p++; }
      if (!this.is(';') && !this.is('\n')) throw this.oops();
    }
    if (this.is(';')) this.p++;
    this.skipNewlines();
    return { k: 'for', name: t.v, words, menu, body: this.block() };
  }

  cases() {
    this.p++;
    if (this.tok.t !== 'word') throw this.oops();
    const word = this.tok, arms = [];
    this.p++;
    this.skipNewlines();
    this.need('in');
    this.skipNewlines();
    while (!this.kw('esac')) {
      if (this.is('(')) this.p++;
      const pats = [];
      for (;;) {
        if (this.tok.t !== 'word') throw this.oops();
        pats.push(this.tok);
        this.p++;
        if (!this.is('|')) break;
        this.p++;
      }
      this.need(')');
      const body = this.list([';;', ';&', ';;&', 'esac'], { empty: true });
      const then = this.tok.v;
      arms.push({ pats, body, then });
      if (this.kw('esac')) break;
      if (this.tok.t !== 'op') throw this.oops();
      this.p++;
      this.skipNewlines();
      if (this.tok.t === 'eof') throw new Incomplete();
    }
    this.need('esac');
    return { k: 'case', word, arms };
  }

  func() {
    const from = this.p;
    if (this.kw('function')) this.p++;
    if (this.tok.t !== 'word') throw this.oops();
    const name = this.tok.v;
    this.p++;
    if (this.is('(')) { this.p++; this.need(')'); }
    this.skipNewlines();
    const body = this.command();
    body.text = this.text(from);
    return { k: 'func', name, body };
  }

  redirs(node) {
    while (this.tok.t === 'redir') (node.redirs ||= []).push(this.redir());
    if (this.tok.t === 'word' && !RESERVED.has(this.tok.v)) throw near(this.tok.v);
    return node;
  }
  redir() {
    const { op, fd, doc } = this.tok;
    this.p++;
    if (doc) return { op, fd, word: doc };
    if (this.tok.t !== 'word') throw near(this.tok.v);
    const word = this.tok;
    this.p++;
    return { op, fd, word };
  }

  simple() {
    const node = { k: 'cmd', assigns: [], words: [], redirs: [], sets: [] };
    for (;;) {
      const t = this.tok;
      if (t.t === 'redir') { node.redirs.push(this.redir()); continue; }
      if (t.t !== 'word') break;
      const lead = !node.words.length;
      if (lead || DECLARERS.has(node.words[0].v)) {
        const set = assignment(t);
        if (set) { (lead ? node.assigns : node.sets).push(set); this.p++; continue; }
      }
      // An alias is swapped for its own words. Those remember where they came from, so that `alias ls='ls -l'` ends.
      if ((lead || t.swap) && t.plain && Object.hasOwn(this.aliases, t.v) && !t.by?.includes(t.v)) {
        const text = this.aliases[t.v], by = [...t.by ?? [], t.v];
        if ((this.grown += text.length + 8) > 50000) throw new BashError('xrealloc: cannot allocate memory');
        if (/\s$/.test(text)) this.toks[this.p + 1].swap = true; // after `alias sudo='sudo '` the next word may be an alias too
        this.toks.splice(this.p, 1, ...new Lexer(text).tokens().slice(0, -1).map((x) => ({ ...x, by, at: t.at, end: t.end })));
        continue;
      }
      node.words.push(t);
      this.p++;
    }
    if (this.is('(')) throw near('(');
    if (!node.words.length && !node.assigns.length && !node.redirs.length) throw near(this.tok.v);
    return node;
  }
}

// name=word, name+=word, name[1]=word, name=( list ) -> { name, index, add, word } or null
function assignment(t) {
  const [head] = t.segs;
  if (!head || head.k !== 's' || head.q) return null;
  const [name] = /^[A-Za-z_]\w*/.exec(t.v) ?? [''];
  if (!name) return null;
  let i = name.length, index = null;
  if (t.v[i] === '[') { const end = subscript(t.v, i); if (end < 0) return null; index = t.v.slice(i + 1, end); i = end + 1; }
  const [sign] = /^\+?=/.exec(t.v.slice(i)) ?? [''];
  if (!sign || (index == null && !head.v.startsWith(name + sign))) return null;
  i += sign.length;
  const at = { name, index: index == null ? null : whole(index, false), add: sign === '+=' };
  if (t.segs[1]?.k === 'arr') return { ...at, list: t.segs[1].words };
  if (at.index) return { ...at, word: new Lexer(t.v.slice(i)).word({ whole: true }) };
  const first = head.v.slice(i);
  return { ...at, word: { segs: first ? [{ ...head, v: first }, ...t.segs.slice(1)] : t.segs.slice(1) } };
}

// [[ a == b && ! -f c ]] -> a small tree
function condition(toks) {
  let p = 0;
  const at = (op) => toks[p]?.op === op;
  const word = () => { const t = toks[p++]; if (!t || t.op) throw new BashError(t ? `syntax error in conditional expression: unexpected token \`${t.op}'` : 'syntax error in conditional expression'); return t; };
  const or = () => { let a = and(); while (at('||')) { p++; a = { k: 'or', a, b: and() }; } return a; };
  const and = () => { let a = not(); while (at('&&')) { p++; a = { k: 'and', a, b: not() }; } return a; };
  const not = () => {
    if (toks[p]?.plain && toks[p].v === '!') { p++; return { k: 'not', a: not() }; }
    if (at('(')) { p++; const a = or(); if (!at(')')) throw new BashError("syntax error in conditional expression: expected `)'"); p++; return a; }
    const a = word();
    const next = toks[p];
    if (a.plain && /^-[a-zA-Z]$/.test(a.v) && next && !next.op) return { k: 'un', op: a.v, a: word() };
    if (next?.op === '<' || next?.op === '>') { p++; return { k: 'bin', op: next.op, a, b: word() }; }
    if (next?.plain && /^(==?|!=|=~|-(eq|ne|lt|le|gt|ge|nt|ot|ef))$/.test(next.v)) { p++; return { k: 'bin', op: next.v, a, b: word() }; }
    return { k: 'str', a };
  };
  const tree = or();
  if (p < toks.length) throw new BashError(`syntax error in conditional expression: unexpected token \`${toks[p].op || toks[p].v}'`);
  return tree;
}

export const parse = (src, aliases) => new Parser(src, aliases).program();

// For completion: splits the text before the caret into finished words and the one being typed.
// -> { words: [...], word, start, quote }. words restarts after | ; && and so on.
export function splitForCompletion(text) {
  let words = [], word = '', start = 0, quote = '', open = false;
  const begin = (i) => { if (!open) start = i; open = true; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = '';
      else if (ch === '\\' && quote === '"' && i + 1 < text.length) word += text[++i];
      else word += ch;
    } else if (ch === '\\' && i + 1 < text.length) { begin(i); word += text[++i]; }
    else if (ch === '"' || ch === "'") { begin(i); quote = ch; }
    else if (/\s/.test(ch)) { if (open) words.push(word); word = ''; open = false; }
    else if (/[|;&()]/.test(ch)) { words = []; word = ''; open = false; }
    else if (/[<>]/.test(ch)) { if (open && !/^\d+$/.test(word)) words.push(word); words.push(ch); word = ''; open = false; }
    else { begin(i); word += ch; }
  }
  return { words, word, start: open ? start : text.length, quote };
}
