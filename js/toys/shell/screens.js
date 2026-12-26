// Programs that take over the whole pane: less, more and man. vim has a file of its own.
import { h } from '../../core.js';
import { opts, toText, linesOf, inputs, ansi, later } from './kit.js';
import { FsError, byName } from './fs.js';
import { Usage } from './bash.js';
import { compile } from './regex.js';
import { MAN, MAN_ALIAS } from './manual.js';
import { Ink } from './ink.js';
import { wrapText } from './view.js';

const vim = later(() => import('./vim.js'), 'vim');

// Hands what the keys ask for (quit, run this, edit that) to the generator that waits for it.
export function mailbox() {
  const box = [];
  let wake = null;
  return {
    put: (x) => { box.push(x); wake?.(); },
    take: () => new Promise((ok) => { if (box.length) ok(box.shift()); else wake = () => { wake = null; ok(box.shift()); }; }),
  };
}
// The process that a pager or an editor is, so that pstree can show who started that shell.
export const asProcess = (c) => (c.s.program ? c.s : { ...c.s, up: c.s, by: null, pid: c.box.nextPid(), program: [c.name, ...c.args].join(' ') });

const HELP = `                   SUMMARY OF LESS COMMANDS

  h  H                 Show this help.
  q  :q  Q  ZZ         Leave.

                           MOVING

  j  Down  Enter       Forward one line.
  k  Up                Back one line.
  f  Space  PageDown   Forward one screen.
  b  PageUp            Back one screen.
  d  u                 Forward, back half a screen.
  g  Home              Go to the first line. 12g goes to line 12.
  G  End               Go to the last line.

                          SEARCHING

  /pattern             Search forward.
  ?pattern             Search backward.
  n  N                 Next match, the match before.
  &pattern             Show only the lines that match.

                         OTHER THINGS

  =                    Where am I.
  :e file              Read another file.
  :n  :p               Next file, the file before.
  -N  -S               Line numbers, cut long lines.
  v                    Edit this file.
  !command             Run a shell command. It runs as whoever started less.
`;

const MOST = { lines: 5000, size: 400000 }; // what one screen can hold
// What comes out of a pipe, up to there. `yes | less` would never show its first page otherwise.
async function some(c) {
  const parts = [];
  let size = 0, lines = 0;
  for await (const chunk of c.stdin.chunks()) {
    await c.breathe();
    const t = toText(chunk);
    parts.push(t);
    size += t.length;
    lines += t.split('\n').length - 1;
    if (size > MOST.size || lines > MOST.lines) { c.stdin.close(); break; }
  }
  return parts.join('');
}
const cutTo = (text) => { const all = linesOf(text.slice(0, MOST.size)), lines = all.slice(0, MOST.lines); return { lines, more: all.length > MOST.lines || text.length > MOST.size }; };

// names: the files to read. text: something to show that is not a file (a manual page, or a pipe).
async function* page(c, { names = [], text = null, title = '', more = false }) {
  const { term, fs } = c, mail = mailbox(), me = asProcess(c);
  const sheet = h('div', { class: 'page' }), aside = h('div', { class: 'aside', hidden: true });
  const stack = []; // the help lies on top of the file
  let at = 0, message = '', re = null, back = false, numbers = false, chop = false, filter = null, ran = '', before = '';

  const load = (name) => {
    const { node } = fs.find(c.s.user, c.s.cwd, name);
    if (node.type === 'd') throw new Error(`${name} is a directory`);
    let data;
    try { data = fs.read(c.s.user, c.s.cwd, name); } catch (e) { throw new Error(`${name}: ${e.message}`); }
    return { name, ...cutTo(toText(data)), top: 0 };
  };
  const doc = () => stack.at(-1);
  if (text != null) stack.push({ name: title, ...cutTo(text), top: 0, manual: !!title });
  else {
    let failed = false;
    for (; at < names.length && !stack.length; at += stack.length ? 0 : 1) {
      try { stack.push(load(names[at])); } catch (e) { c.err(`${e instanceof FsError ? `${names[at]}: ${e.message}` : e.message}\n`); failed = true; }
    }
    if (!stack.length) return failed ? 1 : 0;
    if (/^\x7fELF/.test(doc().lines[0] ?? '')) {
      const a = await term.readLine({ prompt: `"${doc().name}" may be a binary file.  See it anyway? `, sig: c.sig });
      if (!/^y/i.test(a ?? '')) return 0;
    }
  }

  // The terminal asks for the status line while it opens the screen, so everything that needs is already here.
  let screen = null;
  const row = () => parseFloat(getComputedStyle(sheet).lineHeight) || 22;
  const bottom = () => !screen || screen.el.scrollTop + screen.el.clientHeight >= screen.el.scrollHeight - 3;
  const first = () => { const { top } = screen.el.getBoundingClientRect(), i = [...sheet.children].findIndex((l) => l.getBoundingClientRect().bottom > top + 4); return Math.max(0, i); };
  const tell = (markup) => { aside.hidden = !markup; if (markup) aside.replaceChildren(markup.node); };

  const outer = c.box.paging;
  c.box.paging = c.s.user;
  screen = term.openScreen(title ? `Manual page: ${title}` : doc().name || 'Pager', {
    caret: true,
    status() {
      if (!screen) return '';
      if (message) return message;
      const d = doc(), end = bottom();
      if (d.manual) return `Manual page ${d.name} ${end ? '(END)' : `line ${first() + 1}`}${term.cols < 60 ? '' : ' (press h for help or q to quit)'}`;
      if (d.help) return end ? 'HELP -- END -- Press q when done' : `HELP -- ${term.cols < 60 ? 'q when done' : 'Press RETURN for more, or q when done'}`;
      if (more) return end ? '(END)' : `--More--(${Math.round(((screen.el.scrollTop + screen.el.clientHeight) / screen.el.scrollHeight) * 100)}%)`;
      return end ? (d.more ? `(END) ${d.lines.length.toLocaleString('en-US')} lines are enough for anybody` : '(END)') : d.fresh ? d.name || ':' : ':';
    },
    note: () => (c.box.touch || message || doc().manual || doc().help ? '' : 'Space for the next page, h for help, q to quit'),
    chips: () => [{ label: 'Next page', act: () => go('f') }, { label: 'Back', act: () => go('b') }, { label: 'Search', act: () => { term.value = '/'; term.focus(); } }, ...(c.box.pagerHint ? [c.box.hints.pager > 2 ? { label: '!sh', hot: true, act: () => command('!sh') } : { label: 'Hint', hot: bottom(), act: () => { tell(c.box.pagerHint()); term.refresh(); } }] : []), { label: 'Help', act: () => go('h') }, { label: 'Quit', key: true, hot: bottom() && !c.box.pagerHint, act: () => go('q') }],
    key(e, value) {
      const k = e.key;
      if (k === 'Escape') { if (value) term.value = ''; else if (!aside.hidden) tell(null); else go('q'); return true; }
      if (value) return false;
      const act = e.ctrlKey ? { f: 'f', b: 'b', d: 'd', u: 'u', e: 'j', y: 'k', n: 'j', p: 'k', g: '=', v: 'f' }[k.toLowerCase()] : { ArrowDown: 'j', ArrowUp: 'k', Enter: 'j', PageDown: 'f', PageUp: 'b', Home: 'g', End: 'G', Backspace: 'k' }[k];
      if (!act) return false;
      go(act);
      return true;
    },
    typed(value) {
      message = '';
      const [, n, rest] = /^(\d*)([\s\S]*)$/.exec(value);
      if (!rest || '/?!:&'.includes(rest[0]) || (/^[-Z]$/.test(rest))) return;
      term.input.value = '';
      go(rest, n);
    },
    enter(value) { command(value); },
    interrupt() { message = ''; },
    quit() { mail.put({ quit: true }); },
  });
  screen.el.append(sheet, aside);

  function draw() {
    const d = doc(), show = d.lines.map((l, i) => [l, i]).filter(([l]) => !filter || filter.test(l)), ink = new Ink();
    let marks = 0;
    sheet.classList.toggle('chop', chop);
    sheet.replaceChildren(...show.map(([l, i]) => {
      const el = h('div', { class: 'l' }, numbers ? h('i', {}, String(i + 1).padStart(7) + ' ') : null);
      const hits = [];
      if (re && marks < 2000) for (const m of re.all(l)) if (m.end > m.index && hits.push(m) && ++marks === 2000) break;
      if (!hits.length) ink.paint(el, l || ' ');
      else { let from = 0; for (const m of hits) { el.append(l.slice(from, m.index), h('mark', {}, l.slice(m.index, m.end))); from = m.end; } el.append(l.slice(from)); }
      el.dataset.n = i;
      return el;
    }));
    // Past the end of the file there is nothing, and less says so with a ~ on every line.
    const room = Math.floor((screen.el.clientHeight - sheet.offsetHeight) / row()) - 1;
    if (!d.manual && !d.help) for (let i = 0; i < room; i++) sheet.append(h('div', { class: 'l none', 'aria-hidden': 'true' }, '~'));
    screen.el.scrollTop = d.top;
  }
  function open(d) { stack.length = 0; stack.push(d); d.fresh = true; filter = null; draw(); term.refresh(); }
  function find(from, up) {
    if (!re) { message = 'No previous regular expression  (press RETURN)'; return; }
    const lines = [...sheet.querySelectorAll('.l:not(.none)')];
    const list = up ? lines.slice(0, Math.max(0, from)).reverse() : lines.slice(from);
    const hit = list.find((l) => re.test(doc().lines[l.dataset.n]));
    if (!hit) { message = 'Pattern not found  (press RETURN)'; return; }
    screen.el.scrollTop = hit.offsetTop - sheet.offsetTop;
  }
  // Single keys, with an optional number in front.
  function go(k, n = '') {
    const { el } = screen, d = doc(), by = (rows) => { el.scrollTop += rows * row(); }, line = (i) => { const l = sheet.children[Math.min(sheet.children.length, i) - 1]; return l ? l.offsetTop - sheet.offsetTop : 0; }, full = Math.max(1, Math.floor(el.clientHeight / row()) - 1);
    d.fresh = false;
    if (more && 'f j'.includes(k) && bottom()) { mail.put({ quit: true }); return; }
    if (k === 'q' || k === 'Q' || k === 'ZZ') { if (d.help) { stack.pop(); draw(); } else mail.put({ quit: true }); } else if (k === 'f' || k === ' ' || k === 'z') by(+n || full);
    else if (k === 'b' || k === 'w') by(-(+n || full));
    else if (k === 'd') by(+n || full / 2);
    else if (k === 'u') by(-(+n || full / 2));
    else if (k === 'j' || k === 'e' || k === '\r') by(+n || 1);
    else if (k === 'k' || k === 'y') by(-(+n || 1));
    else if (k === 'g' || k === '<' || k === 'p') el.scrollTop = line(+n);
    else if (k === 'G' || k === '>') el.scrollTop = n ? line(+n) : el.scrollHeight;
    else if (k === 'n' || k === 'N') { const up = back !== (k === 'N'); find(first() + (up ? 0 : 1), up); } else if (k === 'h' || k === 'H') { if (!d.help) { d.top = el.scrollTop; stack.push({ name: 'HELP', lines: linesOf(HELP), top: 0, help: true }); re = null; draw(); } } else if (k === '=') { const last = Math.min(d.lines.length, first() + full + 1); message = `${d.name ? d.name + ' ' : ''}lines ${first() + 1}-${last}/${d.lines.length} ${bottom() ? '(END)' : `${Math.round((last / d.lines.length) * 100)}%`}  (press RETURN)`; } else if (k === 'v') { if (d.manual || !d.name) message = 'Cannot edit standard input  (press RETURN)'; else if (!d.help) mail.put({ edit: d.name }); } else if (k === '-N' || k === '-n') { numbers = k === '-N' ? !numbers : false; d.top = el.scrollTop; draw(); } else if (k === '-S') { chop = !chop; draw(); } else if (k === 'r' || k === 'R') draw();
    else term.bell();
    d.top = el.scrollTop;
    term.refresh();
  }
  // Lines that end with Enter: /word ?word &word !command :command
  function command(line) {
    const [, n, k = '', rest = ''] = /^(\d*)([^\d]?)([\s\S]*)$/.exec(line);
    if (message) message = ''; else if (!k && n) go('g', n);
    if (k === '/' || k === '?' || k === '&') {
      try { if (rest) { const r = compile(rest); if (k === '&') filter = r; else re = r; } else if (k === '&') filter = null; } catch (e) { message = `${e.message}  (press RETURN)`; term.refresh(); return; }
      doc().top = screen.el.scrollTop;
      const from = first();
      draw();
      if (k !== '&') { back = k === '?'; find(from + (rest ? 0 : 1), back); }
    } else if (k === '!') {
      const cmd = (rest === '!' ? ran : rest).replace(/\\?%/g, (x) => (x === '%' ? doc().name : '%')).replace(/\\?#/g, (x) => (x === '#' ? before : '#'));
      ran = cmd;
      mail.put({ run: cmd });
    } else if (k === ':') {
      const [, w, name] = /^\s*(\w*)\s*(.*)$/.exec(rest);
      if (/^q/i.test(w)) mail.put({ quit: true });
      else if (w === 'e' && name) { try { before = doc().name; open(load(name.replace(/^~(?=\/|$)/, c.s.user.home))); } catch (e) { message = `${e instanceof FsError ? `${name}: ${e.message}` : e.message}  (press RETURN)`; } } else if (w === 'n' || w === 'p') { const to = at + (w === 'n' ? 1 : -1); if (!names[to]) message = `No ${w === 'n' ? 'next' : 'previous'} file  (press RETURN)`; else { try { before = doc().name; open(load(names[to])); at = to; } catch (e) { message = `${e.message}  (press RETURN)`; } } } else if (w === 'f' || w === '') go('=');
      else term.bell();
    }
    term.refresh();
  }

  doc().fresh = true;
  draw();
  term.refresh();
  try {
    for (;;) {
      const ask = await mail.take();
      if (ask.quit) return 0;
      screen.hide();
      const child = { ...c, s: me, stdin: null, tty: true };
      if (ask.edit) yield* vim({ ...child, name: 'vim', args: [ask.edit] });
      else {
        yield `!${ask.run}\n`;
        yield* c.sh.script(ask.run || (c.s.vars.SHELL ?? 'bash'), { ...child, s: { ...me, args: [], funcs: {} } });
        await term.readLine({ prompt: '!done  (press RETURN) ', sig: c.sig });
      }
      if (ask.edit) { try { const top = doc().top; open({ ...load(ask.edit), top }); } catch { /* it was moved or deleted in the meantime */ } }
      screen.show();
      draw();
    }
  } finally { c.box.paging = outer; screen.close(); }
}

async function* less(c) {
  if (/^(-V|--version)$/.test(c.args[0] ?? '')) { yield 'less 668 (GNU regular expressions)\n'; return 0; }
  const { rest } = opts({ ...c, args: c.args.filter((a) => !/^\+/.test(a)) }, 'NSRrFXiIeEgGmMsnfKqQp:P:x:#', { 'LINE-NUMBERS': 'N', 'chop-long-lines': 'S', 'RAW-CONTROL-CHARS': 'R', 'quit-if-one-screen': 'F', 'no-init': 'X', 'ignore-case': 'i' });
  if (!rest.length && !c.stdin) throw new Usage(c.name === 'more' ? "more: bad usage\nTry 'more --help' for more information." : 'Missing filename ("less --help" for help)');
  if (!c.tty) { for await (const { stream } of inputs(c, rest)) yield* stream.chunks(); return c.failed ? 1 : 0; } // in a pipe it is just cat
  if (!rest.length) return yield* page(c, { text: await some(c), more: c.name === 'more' });
  return yield* page(c, { names: rest, more: c.name === 'more' });
}

/* ---------- man ---------- */

export function manPage(name, width) {
  const key = MAN_ALIAS[name] ?? name;
  if (!Object.hasOwn(MAN, key)) return null;
  const [synopsis, what, body, examples] = MAN[key], w = Math.min(Math.max(30, width), 78), pad = w < 50 ? '  ' : '       ';
  const head = `${key.toUpperCase()}(1)`, mid = w < 50 ? '' : 'The tower manual';
  const B = (s) => ansi('1', s), fill = (t) => wrapText(t, w - pad.length).map((l) => pad + l).join('\n');
  const top = head + mid.padStart(Math.floor((w + mid.length) / 2) - head.length).padEnd(w - head.length * 2) + head;
  return `${top}\n\n${B('NAME')}\n${fill(`${key} - ${what}`)}\n\n${B('SYNOPSIS')}\n${synopsis.split(' | ').map((s) => wrapText(s, w - pad.length, '    ').map((l) => pad + l).join('\n')).join('\n')}\n\n${B('DESCRIPTION')}\n${[].concat(body).map(fill).join('\n\n')}\n${examples ? `\n${B('EXAMPLES')}\n${examples.map(([line, note]) => `${wrapText(line, w - pad.length, '  ').map((l) => pad + B(l)).join('\n')}\n${wrapText(note, w - pad.length - 4).map((l) => `${pad}    ${l}`).join('\n')}`).join('\n\n')}\n` : ''}`;
}
async function* man(c) {
  const { f, rest } = opts(c, 'kfaw', {}, { status: 2 });
  if (f.k || f.f || c.name === 'apropos' || c.name === 'whatis') {
    if (!rest.length) { c.err(`${c.name} what?\n`); return 1; }
    const exact = f.f || c.name === 'whatis';
    const hits = Object.keys(MAN).sort(byName).filter((k) => rest.some((w) => (exact ? k === w : `${k} ${MAN[k][1]}`.toLowerCase().includes(w.toLowerCase()))));
    for (const k of hits) yield `${`${k} (1)`.padEnd(20)} - ${MAN[k][1]}\n`;
    if (!hits.length) { c.err(`${rest[0]}: nothing appropriate.\n`); return 16; }
    return 0;
  }
  const names = rest.filter((a, i) => !(rest.length > 1 && i === 0 && /^\d$/.test(a)));
  if (!names.length) { c.err("What manual page do you want?\nFor example, try 'man man'.\n"); return 1; }
  let st = 0;
  for (const name of names) {
    const text = manPage(name, c.tty ? c.cols - 2 : 78);
    if (!text) { c.err(`No manual entry for ${name}\n`); st = 16; continue; }
    if (c.tty) yield* page(c, { text, title: `${MAN_ALIAS[name] ?? name}(1)` }); else yield text.replace(/\x1b\[\d*m/g, '');
  }
  return st;
}

export const SCREENS = {
  less: { run: less }, more: { run: less }, man: { run: man }, apropos: { run: man, hide: true }, whatis: { run: man, hide: true },
  vim: { run: vim }, vi: { run: vim, hide: true }, view: { run: vim, hide: true }, nvim: { run: vim, hide: true },
};
