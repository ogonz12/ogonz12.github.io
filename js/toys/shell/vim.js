// vim, small but honest: normal and insert mode, motions, d c y with counts, undo, registers,
// / n N, and the : commands people reach for first. The text sits in a real <textarea>, so typing,
// selecting, phones and screen readers work the way they do everywhere else.
import { h } from '../../core.js';
import { toText } from './kit.js';
import { FsError } from './fs.js';
import { compile } from './regex.js';
import { mailbox, asProcess } from './screens.js';

/* ---------- moving through text ---------- */

const kind = (ch, big) => (ch === undefined ? -1 : /\s/.test(ch) ? 0 : big || /[\p{L}\p{N}_]/u.test(ch) ? 1 : 2);
const bol = (t, p) => t.lastIndexOf('\n', p - 1) + 1;
const eol = (t, p) => { const i = t.indexOf('\n', p); return i < 0 ? t.length : i; };
const firstWord = (t, p) => { let i = bol(t, p); while (t[i] === ' ' || t[i] === '\t') i++; return i; };
const lineOf = (t, p) => t.slice(0, p).split('\n').length;
const lineAt = (t, n) => { let i = 0; for (let k = 1; k < n; k++) { const j = t.indexOf('\n', i); if (j < 0 || j === t.length - 1) break; i = j + 1; } return i; };

function word(t, p, big) {
  let i = p;
  const k = kind(t[i], big);
  if (k > 0) while (kind(t[i], big) === k) i++;
  while (kind(t[i], big) === 0) { i++; if (t[i - 1] === '\n' && t[i] === '\n') break; }
  return Math.min(i, t.length);
}
function wordBack(t, p, big) {
  let i = p - 1;
  while (i > 0 && kind(t[i], big) === 0 && !(t[i] === '\n' && t[i - 1] === '\n')) i--;
  const k = kind(t[i], big);
  if (k > 0) while (i > 0 && kind(t[i - 1], big) === k) i--;
  return Math.max(0, i);
}
function wordEnd(t, p, big) {
  let i = p + 1;
  while (i < t.length && kind(t[i], big) === 0) i++;
  const k = kind(t[i], big);
  while (i + 1 < t.length && kind(t[i + 1], big) === k) i++;
  return Math.min(i, Math.max(0, t.length - 1));
}
const PAIRS = { '(': ')', '[': ']', '{': '}' };
function partner(t, p) {
  let i = p;
  while (i < eol(t, p) && !'()[]{}'.includes(t[i])) i++;
  const ch = t[i], open = ch in PAIRS, other = open ? PAIRS[ch] : Object.keys(PAIRS).find((k) => PAIRS[k] === ch);
  if (!other) return null;
  for (let depth = 0, j = i; j >= 0 && j < t.length; j += open ? 1 : -1) { if (t[j] === ch) depth++; else if (t[j] === other && --depth === 0) return j; }
  return null;
}

// -> { to, line?, incl? } for a motion. line: whole lines. incl: the last character counts too.
function motion(m, t, p, n, col) {
  const times = n || 1, repeat = (fn, big) => { let i = p; for (let k = 0, was = -1; k < times && i !== was; k++) { was = i; i = fn(t, i, big); } return i; };
  const vertical = (d) => { let at = bol(t, p); for (let k = 0; k < times; k++) { if (d > 0) { const e = eol(t, at); if (e >= t.length || (e === t.length - 1)) break; at = e + 1; } else { if (!at) break; at = bol(t, at - 1); } } return Math.min(at + col, Math.max(at, eol(t, at) - 1)); };
  switch (m[0]) {
    case 'h': return { to: Math.max(bol(t, p), p - times) };
    case 'l': case ' ': return { to: Math.min(eol(t, p), p + times) };
    case 'j': return { to: vertical(1), line: true, col: true };
    case 'k': return { to: vertical(-1), line: true, col: true };
    case 'w': case 'W': return { to: repeat(word, m === 'W') };
    case 'b': case 'B': return { to: repeat(wordBack, m === 'B') };
    case 'e': case 'E': return { to: repeat(wordEnd, m === 'E'), incl: true };
    case '0': return { to: bol(t, p) };
    case '^': case '_': return { to: firstWord(t, p) };
    case '$': return { to: Math.max(bol(t, p), eol(t, p) - 1), incl: true, end: true };
    case 'g': return { to: lineAt(t, times), line: true };
    case 'G': return { to: lineAt(t, n || Infinity), line: true };
    case '%': { const to = partner(t, p); return to == null ? null : { to, incl: true }; }
    case 'f': case 't': { let i = p; for (let k = 0; k < times; k++) { i = t.indexOf(m[1], i + 1); if (i < 0 || i > eol(t, p)) return null; } return { to: m[0] === 't' ? i - 1 : i, incl: true }; }
    case 'F': { const i = t.lastIndexOf(m[1], p - 1); return i < bol(t, p) ? null : { to: i }; }
    case '}': { let i = p; while (t[i] === '\n') i++; const j = t.indexOf('\n\n', i); return { to: j < 0 ? Math.max(0, t.length - 1) : j + 1 }; }
    case '{': { let i = p - 1; while (t[i] === '\n') i--; const j = t.lastIndexOf('\n\n', i); return { to: j < 0 ? 0 : j + 1 }; }
  }
  return null;
}

const MOVE = '[hjklwbeWBEG0^$%_{} ]|gg|[ftF][\\s\\S]';
const NORMAL = new RegExp(`^([1-9]\\d*)?(?:([dcy])([1-9]\\d*)?(\\2|i[wW]|a[wW]|${MOVE})|(${MOVE}|[xXDCsSYpPuJ~iIaAoOnN*.]|ZZ|ZQ|r[\\s\\S]))$`);
const PARTIAL = /^([1-9]\d*)?(?:[dcy]([1-9]\d*)?(?:[iagftF])?|[gZrftF])?$/;

/* ---------- the program ---------- */

const MAX_TEXT = 400000; // letters in one file

export async function* vim(c) {
  const { term, fs } = c, me = asProcess(c), mail = mailbox();
  if (/^--version$/.test(c.args[0] ?? '')) { yield 'VIM - Vi IMproved 9.1. This copy knows about two percent of it.\n'; return 0; }
  if (!c.tty) { c.err('Vim: Warning: Output is not to a terminal\n'); return 1; }
  const names = c.args.filter((a) => !/^[-+]/.test(a));
  let path = names[0] ?? null, saved = '', undo = [], redo = [], reg = { text: '', line: false }, mode = 'normal', keys = '', col = 0, message = '', re = null, up = false, last = null, numbers = false, only = c.name === 'view', replaying = false, warned = false;

  const ta = h('textarea', { class: 'vi', spellcheck: 'false', autocapitalize: 'none', autocomplete: 'off', autocorrect: 'off', wrap: 'soft', maxlength: MAX_TEXT, readonly: true, 'data-gramm': 'false', 'aria-label': `vim ${path ?? ''}`.trim() });
  const gutter = h('div', { class: 'gutter', 'aria-hidden': 'true', hidden: true }), empty = h('div', { class: 'tildes', 'aria-hidden': 'true' });
  const text = () => ta.value;
  const pos = () => ta.selectionStart;

  /* files */
  const size = (t) => `${t ? t.replace(/\n$/, '').split('\n').length : 0}L, ${new TextEncoder().encode(t).length}B`;
  function load(name) {
    let t = '';
    try {
      const { node } = fs.find(c.s.user, c.s.cwd, name);
      if (node.type === 'd') { message = `"${name}" is a directory`; only = true; } else {
        t = toText(fs.read(c.s.user, c.s.cwd, name));
        const ro = !fs.can(c.s.user, node, 2);
        only ||= ro;
        message = `"${name}" ${ro ? '[readonly] ' : ''}${/\0/.test(t) ? '[converted] ' : ''}${size(t)}`;
        t = t.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd');
      }
    } catch (e) { if (!(e instanceof FsError)) throw e; message = e.code === 'ENOENT' ? `"${name}" [New]` : `"${name}" [${e.message}]`; }
    ta.value = saved = t;
    undo = [];
    redo = [];
    place(0);
  }
  function save(name = path, force = false) {
    if (!name) { message = 'E32: No file name'; return false; }
    if (only && !force && name === path) { message = "E45: 'readonly' option is set (add ! to override)"; return false; }
    if (name !== path && !force && fs.exists(c.s.user, c.s.cwd, name)) { message = 'E13: File exists (add ! to override)'; return false; }
    const t = text() && !text().endsWith('\n') ? text() + '\n' : text();
    const fresh = !fs.exists(c.s.user, c.s.cwd, name);
    try { fs.write(c.s.user, c.s.cwd, name, t); } catch (e) { if (!(e instanceof FsError)) throw e; message = `"${name}" E212: Can't open file for writing: ${e.message}`; return false; }
    path ??= name;
    if (name === path) { saved = text(); ta.setAttribute('aria-label', `vim ${path}`); }
    message = `"${name}" ${fresh ? '[New] ' : ''}${size(t)} written`;
    return true;
  }

  /* the cursor: one selected character in normal mode */
  function place(p, keep) {
    const t = text(), end = eol(t, Math.min(p, t.length)), start = bol(t, Math.min(p, t.length));
    p = Math.max(start, Math.min(p, mode === 'insert' ? end : Math.max(start, end - 1), t.length));
    if (!keep) col = p - start;
    if (mode === 'insert') ta.setSelectionRange(p, p); else ta.setSelectionRange(p, Math.min(t.length, p + 1));
    show();
  }
  function show() {
    const t = text(), lines = t.replace(/\n$/, '').split('\n').length;
    if (numbers) { gutter.replaceChildren(h('pre', {}, Array.from({ length: lines }, (_, i) => String(i + 1).padStart(3)).join('\n'))); gutter.firstChild.style.transform = `translateY(${-ta.scrollTop}px)`; }
    // Below the last line vim draws a ~ for every line that does not exist.
    const row = parseFloat(getComputedStyle(ta).lineHeight) || 22, room = ta.clientHeight;
    ta.style.height = '0px';
    const used = Math.max(row, ta.scrollHeight);
    ta.style.height = '';
    empty.style.top = `${used}px`;
    empty.textContent = '~\n'.repeat(Math.max(0, Math.floor((room - used) / row)));
    const y = row * (lineOf(t, pos()) - 1); // good enough to keep the cursor on the screen
    if (mode !== 'insert' && (y < ta.scrollTop || y > ta.scrollTop + room - row)) ta.scrollTop = y - room / 2;
    term.refresh();
  }
  const enter = (m) => { mode = m; ta.readOnly = m !== 'insert'; if (m === 'insert') message = ''; screen.el.classList.toggle('inserting', m === 'insert'); };
  const change = (t, p) => {
    if (t.length > MAX_TEXT) { message = 'E342: Out of memory!'; show(); return; }
    undo.push({ text: text(), pos: pos() });
    while (undo.length > 1 && undo.length > Math.min(200, 4e6 / t.length)) undo.shift();
    redo = [];
    ta.value = t;
    place(p);
  };
  const back = (from, to) => { if (!from.length) { message = `Already at ${from === undo ? 'oldest' : 'newest'} change`; show(); return; } to.push({ text: text(), pos: pos() }); const s = from.pop(); ta.value = s.text; place(s.pos); };

  function insert(p) { undo.push({ text: text(), pos: pos() }); redo = []; enter('insert'); place(p); ta.focus({ preventScroll: true }); }
  function leaveInsert() { const p = pos(); enter('normal'); if (undo.at(-1)?.text === text()) undo.pop(); place(Math.max(bol(text(), p), p - 1)); }

  function cut(op, from, to, whole) {
    const t = text();
    if (whole) { from = bol(t, from); to = Math.min(t.length, eol(t, to) + 1); }
    reg = { text: t.slice(from, to) + (whole && t[to - 1] !== '\n' ? '\n' : ''), line: !!whole };
    if (op === 'y') { place(whole ? pos() : from, whole); const n = reg.text.split('\n').length - 1; if (whole && n > 2) message = `${n} lines yanked`; return; }
    if (op === 'c') { insert(from); const gone = whole && t[to - 1] === '\n' ? to - 1 : to; ta.value = t.slice(0, from) + t.slice(gone); place(from); return; }
    const rest = t.slice(0, from) + t.slice(to);
    change(rest, whole ? firstWord(rest, Math.min(from, Math.max(0, rest.length - 1))) : from);
    const n = reg.text.split('\n').length - 1;
    if (whole && n > 2) message = `${n} fewer lines`;
  }
  function look(dir, from = pos()) {
    if (!re) { message = 'E35: No previous regular expression'; show(); return; }
    const all = [...re.all(text().slice(0, 200000))].filter((m) => m.end > m.index).map((m) => m.index);
    if (!all.length) { message = `E486: Pattern not found: ${re.src}`; show(); return; }
    const fwd = dir !== up, hit = fwd ? all.find((i) => i > from) : all.findLast((i) => i < from);
    if (hit === undefined) message = fwd ? 'search hit BOTTOM, continuing at TOP' : 'search hit TOP, continuing at BOTTOM';
    place(hit ?? (fwd ? all[0] : all.at(-1)));
  }

  // One complete command of normal mode, like 3dw or x.
  function run(all) {
    const [, n1, op, n2, target, plain] = NORMAL.exec(all), t = text(), p = pos(), n = (+(n1 || 1) * +(n2 || 1)) * (n1 || n2 ? 1 : 0), times = n || 1;
    if (op) {
      if (op !== 'y' && !replaying) last = all;
      if (target === op) { let to = p; for (let k = 1; k < times && to < t.length; k++) to = Math.min(t.length, eol(t, to) + 1); cut(op, p, to, true); return; }
      if (/^[ia]w$/i.test(target)) { const big = target[1] === 'W', k = kind(t[p], big); let a = p, b = p; while (a > 0 && kind(t[a - 1], big) === k && t[a - 1] !== '\n') a--; while (kind(t[b], big) === k && t[b] !== '\n') b++; if (target[0] === 'a') while (t[b] === ' ') b++; cut(op, a, b); return; }
      let m = motion(target, t, p, n, col);
      if (op === 'c' && /^[wW]$/.test(target) && kind(t[p]) > 0) m = { to: wordEnd(t, p - (kind(t[p + 1], target === 'W') === kind(t[p], target === 'W') ? 0 : 1), target === 'W'), incl: true }; // cw stops at the end of the word
      if (!m) { term.bell(); return; }
      if (/^[wW]$/.test(target) && !m.incl && m.to > eol(t, p)) m.to = Math.max(p + 1, eol(t, p));
      const [a, b] = [Math.min(p, m.to), Math.max(p, m.to) + (m.incl && m.to >= p ? 1 : 0)];
      cut(op, a, b, m.line);
      return;
    }
    const m = /^([xXDCsSYpPuJ~iIaAoOnN*.]|ZZ|ZQ|r[\s\S])$/.test(plain) ? null : motion(plain, t, p, n, col);
    if (m) { place(m.to, m.col); if (m.end) col = Infinity; return; }
    if ('xXDCsSpPJ~r'.includes(plain[0]) && !replaying) last = all;
    const e = eol(t, p), b = bol(t, p);
    switch (plain[0]) {
      case 'x': if (e > p) cut('d', p, Math.min(e, p + times)); break;
      case 'X': if (p > b) cut('d', Math.max(b, p - times), p); break;
      case 'D': cut('d', p, e); break;
      case 'C': cut('c', p, e); break;
      case 's': cut('c', p, Math.min(e, p + times)); break;
      case 'S': cut('c', p, p, true); break;
      case 'Y': cut('y', p, p, true); break;
      case 'r': if (plain[1] && e > p) change(t.slice(0, p) + plain[1].repeat(Math.min(times, e - p)) + t.slice(Math.min(e, p + times)), p); break;
      case '~': { const part = t.slice(p, Math.min(e, p + times)); change(t.slice(0, p) + [...part].map((x) => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase())).join('') + t.slice(p + part.length), p + part.length); break; }
      case 'J': if (e < t.length - 1) { const rest = t.slice(e + 1).replace(/^[ \t]+/, ''); change(`${t.slice(0, e)} ${rest}`, e); } break;
      case 'p': case 'P': {
        const what = reg.text.repeat(Math.min(times, Math.ceil(MAX_TEXT / (reg.text.length || 1)) + 1));
        if (!what) break;
        if (reg.line) { const at = plain === 'P' ? b : Math.min(t.length, e + 1), pre = at && t[at - 1] !== '\n' ? '\n' : ''; change(t.slice(0, at) + pre + what + t.slice(at), at + pre.length); } else { const at = plain === 'P' || e === b ? p : p + 1; change(t.slice(0, at) + what + t.slice(at), at + what.length - 1); }
        break;
      }
      case 'u': back(undo, redo); break;
      case 'i': insert(p); break;
      case 'I': insert(firstWord(t, p)); break;
      case 'a': insert(Math.min(e, p + 1)); break;
      case 'A': insert(e); break;
      case 'o': insert(p); ta.value = `${t.slice(0, e)}\n${t.slice(e)}`; place(e + 1); break;
      case 'O': insert(p); ta.value = `${t.slice(0, b)}\n${t.slice(b)}`; place(b); break;
      case 'n': look(true); break;
      case 'N': look(false); break;
      case '*': { const w = /[\p{L}\p{N}_]+/u.exec(t.slice(b, e).slice(Math.max(0, p - b)))?.[0]; if (w) { re = search(`\\<${w}\\>`); up = false; look(true); } break; }
      case '.': if (last) { replaying = true; try { run(last); } finally { replaying = false; } if (mode === 'insert') leaveInsert(); } break;
      case 'Z': if (plain === 'ZZ') ex('x'); else ex('q!'); break;
    }
    show();
  }
  const search = (src) => { const r = compile(src, { basic: true }); r.src = src; return r; };

  // The commands after a colon.
  function ex(line) {
    const cmd = line.trim(), t = text(), dirty = t !== saved;
    let m;
    message = '';
    if (!cmd) return;
    if (/^\d+$/.test(cmd)) place(lineAt(t, +cmd));
    else if (cmd === '$') place(lineAt(t, Infinity));
    else if ((m = /^!(.*)$/s.exec(cmd))) mail.put({ run: m[1] });
    else if (/^(sh|shell|ter|term|terminal)$/.test(cmd)) mail.put({ run: '' });
    else if ((m = /^(?:w|write)(!)?(?:\s+(\S.*))?$/.exec(cmd))) save(m[2] ?? path, !!m[1]);
    else if ((m = /^(?:wq|x|xit|wqa|xa|exit)(!)?(?:\s+(\S+))?$/.exec(cmd))) { if ((/^x/.test(cmd) && !dirty) || save(m[2] ?? path, !!m[1])) mail.put({ quit: true }); } else if ((m = /^(?:q|quit|qa|qall)(!)?$/.exec(cmd))) { if (dirty && !m[1]) message = 'E37: No write since last change (add ! to override)'; else mail.put({ quit: true }); } else if ((m = /^(?:e|edit|vi|view|sp|vs|split|vsplit|tabe)(!)?(?:\s+(\S+))?$/.exec(cmd))) {
      if (dirty && !m[1]) message = 'E37: No write since last change (add ! to override)';
      else { path = (m[2] ?? path)?.replace(/^~(?=\/|$)/, c.s.user.home) ?? null; only = false; if (path) load(path); else message = 'E32: No file name'; }
    } else if ((m = /^r(?:ead)?\s+(!?)(.+)$/.exec(cmd))) {
      if (m[1]) mail.put({ read: m[2] });
      else { try { const add = toText(fs.read(c.s.user, c.s.cwd, m[2])); const at = Math.min(t.length, eol(t, pos()) + 1); change(t.slice(0, at) + add + t.slice(at), at); } catch (e) { if (!(e instanceof FsError)) throw e; message = `E484: Can't open file ${m[2]}`; } }
    } else if ((m = /^set?\s+(\S+)/.exec(cmd))) {
      if (/^(nu|number)$/.test(m[1])) numbers = true; else if (/^(nonu|nonumber)$/.test(m[1])) numbers = false; else if (/^(nu|number)!$/.test(m[1])) numbers = !numbers;
      else if (/^(ro|readonly)$/.test(m[1])) only = true; else if (/^(noro|noreadonly)$/.test(m[1])) only = false;
      else if (!/^(no)?(ic|ignorecase|hls|hlsearch|is|incsearch|wrap|paste|ai|autoindent|et|expandtab|ts|sw|list|mouse|compatible|cp|ruler|syntax|spell|cursorline|cul|rnu|relativenumber|scs|smartcase)(=.*)?$/.test(m[1])) message = `E518: Unknown option: ${m[1]}`;
      gutter.hidden = !numbers;
      screen.el.classList.toggle('numbered', numbers);
      ta.wrap = numbers ? 'off' : 'soft';
    } else if (/^(noh|nohlsearch|syntax.*|syn .*|colo.*|filetype.*)$/.test(cmd)) { /* nothing to see */ } else if ((m = /^(%|\d*(?:,(?:\d+|\$))?)?s([^\w\s])(.*)$/s.exec(cmd))) substitute(m[1] ?? '', m[2], m[3]);
    else if ((m = /^(%|\d+(?:,(?:\d+|\$))?)?d(?:elete)?$/.exec(cmd))) { const [a, b] = span(m[1] ?? ''); cut('d', lineAt(t, a), lineAt(t, b), true); } else if (/^u(ndo)?$/.test(cmd)) back(undo, redo);
    else if (/^red(o)?$/.test(cmd)) back(redo, undo);
    else if (/^(h|help)\b/.test(cmd)) message = 'Esc, then :q and Enter. That is the whole manual for most people.';
    else if (/^(f|file)$/.test(cmd)) message = `"${path ?? '[No Name]'}"${dirty ? ' [Modified]' : ''} line ${lineOf(t, pos())} of ${size(t).split('L')[0]}`;
    else message = `E492: Not an editor command: ${cmd}`;
    show();
  }
  const span = (r) => { const lines = text().replace(/\n$/, '').split('\n').length, here = lineOf(text(), pos()); if (r === '%') return [1, lines]; if (!r) return [here, here]; const [a, b = a] = r.split(','); return [+a || here, b === '$' ? lines : +b]; };
  function substitute(range, sep, body) {
    const parts = ['', '', ''];
    let k = 0;
    for (let i = 0; i < body.length; i++) { if (body[i] === '\\' && body[i + 1] === sep) parts[k] += body[++i]; else if (body[i] === '\\') parts[k] += body[i] + (body[++i] ?? ''); else if (body[i] === sep && k < 2) k++; else parts[k] += body[i]; }
    const [a, b] = span(range);
    try { if (parts[0]) { re = search(parts[0]); up = false; } } catch (e) { message = `E486: ${e.message}`; return; }
    if (!re) { message = 'E35: No previous regular expression'; return; }
    let n = 0, touched = 0, last = 0, size = 0;
    const lines = text().split('\n');
    for (let i = a - 1; i < Math.min(b, lines.length) && size <= MAX_TEXT; i++) {
      let out = '', from = 0, hit = false;
      for (const m of re.all(lines[i])) { out += lines[i].slice(from, m.index) + parts[1].replace(/\\([\s\S])|&/g, (x, g) => (x === '&' ? m.groups[0] : /\d/.test(g) ? m.groups[+g] ?? '' : g === 'r' || g === 'n' ? '\n' : g)); from = m.end; n++; hit = true; if (!parts[2].includes('g') || size + out.length > MAX_TEXT) break; }
      size += out.length;
      if (hit) { touched++; lines[i] = out + lines[i].slice(from); last = i; }
    }
    if (!n) { if (!parts[2].includes('e')) message = `E486: Pattern not found: ${parts[0]}`; return; }
    if (size > MAX_TEXT) { message = 'E342: Out of memory!'; return; }
    change(lines.join('\n'), lines.slice(0, last).join('\n').length + (last ? 1 : 0));
    if (n > 2) message = `${n} substitutions on ${touched} line${touched === 1 ? '' : 's'}`;
  }

  /* keys */
  function press(k) {
    message = '';
    if (k === ':' || k === '/' || k === '?') { keys = ''; term.value = k; term.input.focus({ preventScroll: true }); return; } // the line below takes over
    keys += k;
    if (NORMAL.test(keys)) { const all = keys; keys = ''; run(all); } else if (!PARTIAL.test(keys)) { keys = ''; term.bell(); }
    show();
  }
  const NAMED = { ArrowLeft: 'h', ArrowRight: 'l', ArrowUp: 'k', ArrowDown: 'j', Home: '0', End: '$', Backspace: 'h', Enter: 'j', Delete: 'x' };
  ta.addEventListener('keydown', (e) => {
    const k = e.key, stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.isComposing || e.metaKey) return;
    const esc = k === 'Escape' || (e.ctrlKey && (k === '[' || k.toLowerCase() === 'c'));
    if (mode === 'insert') {
      if (esc) { stop(); leaveInsert(); } else if (k === 'Tab' && !e.shiftKey) { stop(); ta.setRangeText('\t', ta.selectionStart, ta.selectionEnd, 'end'); show(); } else if (e.ctrlKey && k.toLowerCase() === 'w') { stop(); const p = pos(); ta.setRangeText('', wordBack(text(), p), p, 'end'); }
      e.stopPropagation();
      return;
    }
    if (esc && (keys || message)) { stop(); keys = ''; message = ''; show(); return; }
    if (esc && k === 'Escape') return; // nothing left to cancel: the window may close. The file is still open next time.
    if (k === 'Tab') return;
    if (e.ctrlKey) {
      const page = { d: 0.5, u: -0.5, f: 1, b: -1 }[k.toLowerCase()], row = parseFloat(getComputedStyle(ta).lineHeight) || 22;
      if (page) { stop(); const rows = Math.max(1, Math.round(Math.abs(page) * (ta.clientHeight / row - 2))); run(`${rows}${page > 0 ? 'j' : 'k'}`); } else if (k.toLowerCase() === 'r') { stop(); back(redo, undo); } else if (esc) { stop(); message = 'Type  :qa  and press <Enter> to exit Vim'; show(); }
      return;
    }
    if (e.altKey) return;
    if (k.length === 1 || NAMED[k]) { stop(); press(NAMED[k] ?? k); }
  });
  ta.addEventListener('input', () => { if (mode === 'insert') show(); });
  ta.addEventListener('mouseup', () => { if (mode !== 'insert' && ta.selectionEnd - ta.selectionStart < 2) place(pos()); });
  ta.addEventListener('focus', () => { if (mode !== 'insert') place(pos(), true); term.refresh(); });
  ta.addEventListener('scroll', () => { empty.style.transform = `translateY(${-ta.scrollTop}px)`; if (numbers && gutter.firstChild) gutter.firstChild.style.transform = `translateY(${-ta.scrollTop}px)`; });

  const screen = term.openScreen(`vim ${path ?? ''}`.trim(), {
    get caret() { return document.activeElement !== ta && term.input.value !== ''; },
    status: () => (document.activeElement !== ta && term.input.value ? '' : mode === 'insert' ? '-- INSERT --' : message || (keys ? keys : '')),
    note: () => (mode === 'insert' ? 'Esc leaves insert mode' : message || keys ? '' : warned ? ':q and Enter leaves' : 'i to write, :wq to save and leave, :q! to leave without saving'),
    focus: () => ta.focus({ preventScroll: true }),
    chips: () => (mode === 'insert' ? [{ label: 'Esc', key: true, act: () => { leaveInsert(); } }] : [{ label: 'i', act: () => press('i') }, { label: ':w', act: () => ex('w') }, { label: ':wq', act: () => ex('wq') }, { label: 'dd', act: () => { press('d'); press('d'); } }, { label: 'u', act: () => press('u') }, { label: ':q!', key: true, act: () => ex('q!') }]),
    key(e, value) {
      if (e.key === 'Escape') { if (!value) return false; term.value = ''; ta.focus({ preventScroll: true }); return true; }
      if (value) return false;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { ta.focus({ preventScroll: true }); press(e.key); return true; }
      if (NAMED[e.key]) { ta.focus({ preventScroll: true }); press(NAMED[e.key]); return true; }
      return false;
    },
    typed(value) { if (!value) ta.focus({ preventScroll: true }); else if (!/^[:/?]/.test(value)) { term.input.value = ''; for (const k of value) press(k); } },
    enter(value) {
      ta.focus({ preventScroll: true });
      if (value[0] === ':') { ex(value.slice(1)); return; }
      if (value[0] === '/' || value[0] === '?') { try { if (value.length > 1) re = search(value.slice(1)); up = value[0] === '?'; look(true); } catch (e) { message = `E486: ${e.message}`; show(); } }
    },
    interrupt() { if (mode === 'insert') leaveInsert(); keys = ''; message = 'Type  :qa  and press <Enter> to exit Vim'; warned = true; show(); ta.focus({ preventScroll: true }); },
    quit() { mail.put({ quit: true }); },
  });
  screen.el.append(h('div', { class: 'editor' }, gutter, ta, empty));
  if (path) load(path); else { message = 'No file name yet. :w name saves it as something'; place(0); }
  ta.focus({ preventScroll: true });
  const watch = new ResizeObserver(() => show());
  watch.observe(ta);

  try {
    for (;;) {
      const ask = await mail.take();
      if (ask.quit) return 0;
      const child = { ...c, s: { ...me, args: [], funcs: {} }, stdin: null, tty: true };
      if (ask.read) {
        let out = '';
        for await (const chunk of c.sh.script(ask.read, { ...child, tty: false })) out += toText(chunk?.node ? chunk.text : chunk);
        const t = text(), at = Math.min(t.length, eol(t, pos()) + 1);
        change(t.slice(0, at) + out + t.slice(at), at);
        continue;
      }
      screen.hide();
      yield `:!${ask.run}\n`;
      const st = yield* c.sh.script(ask.run || (c.s.vars.SHELL ?? 'bash'), child);
      if (st) yield `\nshell returned ${st}\n`;
      await term.readLine({ prompt: 'Press ENTER or type command to continue ', sig: c.sig });
      screen.show();
      place(pos());
      ta.focus({ preventScroll: true });
    }
  } finally { watch.disconnect(); screen.close(); }
}
