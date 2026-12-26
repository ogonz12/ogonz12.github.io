// The terminal itself: the log, the line you type on, history, completion, chips and full-screen
// programs. It knows nothing about Linux. The machine (machine.js) decides what a line means.
//
// Whatever a visitor types is only ever put on the page as text nodes.
import { h, coarse } from '../../core.js';
import { Interrupt } from './bash.js';
import { Ink } from './ink.js';
import { columns, strip } from './kit.js';
import { voice } from './view.js';

const MAX_BLOCKS = 260, MAX_LETTERS = 1.5e6; // of old output
const ARROW = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
const plain = (a) => !a.ctrlKey && !a.metaKey && !a.altKey;
const MAC = /^(Mac|iP)/.test(navigator.platform ?? '');
// Phone keyboards like to set type: curly quotes, long dashes. A command line wants what was meant.
const SMART = { '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u2014': '--', '\u2013': '-', '\u2026': '...', '\u00a0': ' ' };
const typewriter = (t) => t.replace(/[\u201c-\u201e\u2018-\u201a\u2013\u2014\u2026\u00a0]/g, (x) => SMART[x]);

export class Term {
  // host: { past, prompt(), chips(mode), complete(text), interrupt(), forget(), cancelled() }
  constructor(host) {
    this.host = host;
    this.past = host.past;
    this.mode = 'busy'; // busy, command, line (a program asks something) or screen
    this.queue = []; // lines typed, pasted or tapped ahead of time: { text, raw }
    this.at = null; // position while walking through history
    this.draft = '';
    this.kill = ''; // what Ctrl+K, Ctrl+U and Ctrl+W took, for Ctrl+Y
    this.ink = new Ink({ bell: () => this.bell(), clear: () => { const { kind } = this.out.dataset; this.clear(); return this.pre(kind); } });
    this.cols = 80;
    this.off = [];
    this.heard = ''; // for a screen reader
    this.missed = 0; // lines that came when that was full
    this.rang = -1e9;
    this.hand = -1e9; // when the reader last touched the log
    this.build();
  }

  /* ---------- parts ---------- */

  build() {
    this.log = h('div', { class: 'log', role: 'log', 'aria-live': 'off', 'aria-label': 'Terminal output', tabindex: '0' });
    this.alt = h('div', { class: 'alt', role: 'region', tabindex: '-1', hidden: true });
    this.more = h('button', { class: 'more', type: 'button', hidden: true, 'aria-label': 'Scroll to the end', html: ARROW });
    this.chips = h('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Suggestions' });
    this.ps1 = h('span', { class: 'ps1' });
    this.echo = h('span', { class: 'echo' });
    this.note = h('span', { class: 'note' });
    this.input = h('input', {
      type: 'text', class: 'key', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', maxlength: '4000',
      'data-1p-ignore': '', 'data-lpignore': 'true', 'data-gramm': 'false', 'aria-label': 'Command line', 'aria-describedby': 'shell-keys',
    });
    this.line = h('div', { class: 'line' }, h('span', { class: 'mirror', 'aria-hidden': 'true' }, this.ps1, this.echo, this.note), this.input);
    this.live = h('div', { class: 'sr', 'aria-live': 'polite' });
    this.ruler = h('span', { class: 'ruler', 'aria-hidden': 'true' }, 'mmmmmmmmmmmmmmmmmmmm');
    this.el = h('div', { class: 'term' },
      h('div', { class: 'view' }, this.log, this.alt, this.more),
      h('div', { class: 'deck' }, this.chips, this.line),
      h('p', { class: 'sr', id: 'shell-keys' }, 'Enter runs the command. Tab completes a word, the up arrow repeats, Control C stops. Shift Tab leaves this field and Escape closes the window.'),
      this.live, this.ruler);
    this.newBlock();

    const { input, log, el } = this;
    input.addEventListener('keydown', (e) => this.keydown(e));
    input.addEventListener('beforeinput', (e) => { if (e.inputType === 'insertLineBreak') { e.preventDefault(); this.enter(); } });
    input.addEventListener('input', (e) => {
      if (e.inputType === 'insertFromPaste') this.verbatim = true; // pasted text stays as it is
      else if (coarse() && !this.verbatim && !e.isComposing && typewriter(input.value) !== input.value) {
        const at = typewriter(input.value.slice(0, input.selectionStart)).length;
        input.value = typewriter(input.value);
        input.setSelectionRange(at, at);
      }
      this.typed();
    });
    input.addEventListener('paste', (e) => this.paste(e));
    for (const ev of ['keyup', 'select']) input.addEventListener(ev, () => this.draw());
    for (const ev of ['focus', 'blur']) input.addEventListener(ev, () => { el.classList.toggle('focused', document.activeElement === input); this.draw(); });
    input.addEventListener('click', (e) => this.aim(e));
    el.addEventListener('click', (e) => this.click(e));
    // A tap on a chip must not close the phone's keyboard, or open it.
    for (const ev of ['pointerdown', 'mousedown']) el.addEventListener(ev, (e) => { if (e.target.closest('.chip, .run, .more')) e.preventDefault(); });
    this.chips.addEventListener('focusin', (e) => e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })); // a browser is content with half of it
    for (const ev of ['wheel', 'touchmove', 'pointerdown', 'keydown']) log.addEventListener(ev, () => { this.hand = performance.now(); }, { passive: true });
    // Not every scroll event is the reader's doing. Some only report where stick() went, and some come
    // from a window that was resized or a phone that was turned (measure() follows right after those).
    // Safari and Firefox also report a log that got a line shorter before it grew, just before stick() has its turn.
    log.addEventListener('scroll', () => {
      if (this.pinned !== false && (Math.abs(log.scrollTop - this.stuck) < 2 || this.size !== this.room() || (this.frame && performance.now() - this.hand > 1000))) return;
      this.pinned = this.atBottom();
      this.more.hidden = this.pinned || !!this.screen;
    }, { passive: true });
    this.alt.addEventListener('scroll', () => this.draw(), { passive: true });
    this.more.addEventListener('click', () => { this.pinned = true; if (this.mode === 'busy') this.stick(); else log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' }); }); // the end of a running command moves away
  }

  // The terminal outlives its window: close the toy, open it again, and everything is still there.
  wake() {
    const on = (target, type, fn) => { target.addEventListener(type, fn); this.off.push(() => target.removeEventListener(type, fn)); };
    on(document, 'selectionchange', () => { if (document.activeElement === this.input) this.draw(); });
    // Typing or pasting goes to the line wherever the focus is, like in a real terminal, and Ctrl+C always stops what runs.
    on(document, 'keydown', (e) => {
      if (e.defaultPrevented || e.target.closest('input, textarea')) return;
      const paste = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v';
      const c = e.ctrlKey && e.key.toLowerCase() === 'c';
      if (c && !MAC && String(getSelection())) this.unselect(); else if (c) { e.preventDefault(); this.focus(); this.interrupt(); } else if (paste || (e.key.length === 1 && plain(e) && !(e.key === ' ' && e.target.closest('button, a')))) this.focus();
    });
    const size = new ResizeObserver(() => this.measure());
    size.observe(this.log);
    this.off.push(() => size.disconnect());
    const hello = setTimeout(() => this.tell(), 700); // the greeting. A screen reader misses what is there from the start
    this.off.push(() => clearTimeout(hello));
    const again = () => { if (this.off.length) this.measure(); };
    document.fonts?.ready.then(again);
    document.fonts?.load?.('400 14px "Martian Mono"').then(again, () => {});
    this.measure();
    this.refresh();
  }
  sleep() {
    for (const f of this.off.splice(0)) f();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.chipWait);
    this.frame = 0;
  }

  room() { return `${this.log.clientWidth} ${this.log.clientHeight}`; }
  measure() {
    this.size = this.room();
    const w = this.ruler.getBoundingClientRect().width / 20, pad = parseFloat(getComputedStyle(this.log).paddingLeft) || 0, before = this.cols;
    if (w && this.log.clientWidth) this.cols = Math.max(24, Math.floor((this.log.clientWidth - pad * 2) / w));
    if (this.cols !== before) requestAnimationFrame(() => { if (this.off.length) this.draw(); }); // the prompt has a short form for narrow screens
    this.stick();
  }

  /* ---------- printing ---------- */

  newBlock() {
    this.block = h('div', { class: 'block' });
    this.block.letters = 0;
    this.out = null;
    this.ink.fresh();
    this.log.append(this.block);
    const blocks = [...this.log.children];
    for (let i = blocks.length - 1, n = 0, letters = 0; i >= 0; i--) if (++n > MAX_BLOCKS || (letters += blocks[i].letters) > MAX_LETTERS) blocks[i].remove();
  }
  pre(kind) {
    this.out = h('pre', { class: `out ${kind}`.trim() });
    this.out.dataset.kind = kind;
    this.ink.fresh();
    this.block.append(this.out);
    return this.out;
  }

  // kind: '' or 'err'
  print(chunk, kind = '') {
    if (chunk?.node) { this.add(chunk.node); return; }
    const text = typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
    if (!text) return;
    if (!this.out || this.out.dataset.kind !== kind) this.pre(kind);
    this.block.letters += text.length;
    this.ink.paint(this.out, text);
    this.hear(strip(text));
    this.stick();
  }
  add(node) {
    this.trim();
    this.block.append(node);
    this.out = null;
    if (node.getAttribute?.('aria-hidden') !== 'true') this.hear(`\n${node.innerText ?? ''}\n`);
    this.stick();
  }
  // quiet: smaller. big: the first thing to read.
  say(markup, how = {}) {
    const { node } = voice(markup);
    for (const k of ['quiet', 'big']) if (how[k]) node.classList.add(k);
    this.add(node);
  }
  // A block element after a <pre> does not need the last line break of that <pre>.
  trim() {
    const last = this.out?.lastChild;
    if (last?.nodeType === 3 && last.data.endsWith('\n')) last.data = last.data.slice(0, -1);
    if (last?.nodeType === 3 && !last.data) last.remove();
    if (this.out && !this.out.childNodes.length) this.out.remove();
  }
  // Tells a screen reader what came out: the first lines, and how many more there are.
  hear(text) { if (this.heard.length < 4000) this.heard += text; else this.missed += text.split('\n').length - 1; }
  tell() {
    const lines = this.heard.split('\n').map((l) => l.trim()).filter(Boolean), more = lines.length - 16 + this.missed;
    this.heard = '';
    this.missed = 0;
    if (lines.length) this.live.replaceChildren(h('p', {}, lines.slice(0, 16).join('\n').slice(0, 1400) + (more > 0 ? `\nand ${more} more lines` : '')));
  }

  clear() {
    this.log.replaceChildren();
    this.newBlock();
    this.pinned = true;
    this.more.hidden = true;
  }
  forget() { this.at = null; this.host.forget(); }

  bell() {
    const now = performance.now();
    if (now - this.rang < 300) return; // a loop of them is one long bell
    this.rang = now;
    this.el.classList.remove('bell');
    void this.el.offsetWidth; // start the animation again
    this.el.classList.add('bell');
  }

  /* ---------- scrolling ---------- */

  atBottom() { const l = this.log; return l.scrollHeight - l.scrollTop - l.clientHeight < 24; }
  // Follows the output, once per frame no matter how much of it there is.
  stick() {
    if (this.pinned === false || this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; if (this.pinned === false) return; this.log.scrollTop = this.log.scrollHeight; this.stuck = this.log.scrollTop; this.more.hidden = true; });
  }
  // Called when a command has finished. Things to read start at their first line.
  settle(reading) {
    const l = this.log, b = this.block;
    this.tell();
    if (this.pinned === false) return; // somebody has scrolled back, and is reading there
    if (reading && b.offsetHeight > l.clientHeight - 8) { this.pinned = false; this.opened = true; l.scrollTop = b.offsetTop - l.offsetTop - 9; this.more.hidden = false; } else { this.pinned = true; this.stick(); }
  }

  /* ---------- the line ---------- */

  get value() { return this.input.value; }
  set value(v) { this.input.value = v; this.input.setSelectionRange(v.length, v.length); this.typed(); }

  // Mirrors the real input: same text, same selection, with a block for a caret.
  draw() {
    const { input } = this, spec = this.spec();
    const v = spec.hidden ? '' : this.search ? this.search.hit ?? '' : input.value;
    this.ps1.replaceChildren(...spec.ps1);
    const a = spec.hidden ? 0 : Math.min(input.selectionStart ?? v.length, v.length), b = spec.hidden ? 0 : Math.min(input.selectionEnd ?? v.length, v.length);
    const ahead = !this.search && a === b && b === v.length ? this.ghost || '' : '';
    const under = b < v.length ? String.fromCodePoint(v.codePointAt(b)) : ahead ? ahead[0] : ' ';
    const parts = [];
    if (a > 0) parts.push(v.slice(0, a));
    if (b > a) parts.push(h('span', { class: 'sel' }, v.slice(a, b)));
    if (spec.caret !== false) parts.push(h('span', { class: ahead && b === v.length ? 'caret ghosted' : 'caret' }, under));
    if (b < v.length) parts.push(v.slice(b + under.length));
    if (ahead.length > 1) parts.push(h('span', { class: 'ghost' }, ahead.slice(1)));
    this.echo.replaceChildren(...parts);
    this.note.textContent = (spec.hidden || !input.value) && !this.search ? spec.note || '' : '';
    this.line.classList.toggle('long', this.line.scrollHeight > this.line.clientHeight + 2);
    if (this.line.classList.contains('long') && b === v.length) this.line.scrollTop = this.line.scrollHeight;
  }
  spec() {
    if (this.search) return { ps1: [`(reverse-i-search)\`${this.input.value}': `] };
    if (this.mode === 'line') return { ps1: [this.ask.prompt], hidden: this.ask.hidden, note: this.ask.note };
    if (this.mode === 'screen') return { ps1: [h('span', { class: 'status' }, this.input.value ? '' : this.screen.status())], note: this.screen.note?.(), caret: this.screen.caret };
    if (this.mode === 'busy') return { ps1: [] };
    return this.host.prompt();
  }
  // A click on the line puts the caret under the pointer. The input itself is invisible.
  aim(e) {
    if (!e.detail || this.input.selectionStart !== this.input.selectionEnd || this.search || this.spec().hidden) { this.draw(); return; }
    this.input.style.pointerEvents = 'none';
    const spot = document.caretPositionFromPoint?.(e.clientX, e.clientY), range = spot ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY);
    this.input.style.pointerEvents = '';
    const node = spot?.offsetNode ?? range?.startContainer, offset = spot?.offset ?? range?.startOffset ?? 0;
    if (!node || !this.echo.contains(node)) { this.draw(); return; }
    let at = offset;
    for (let n = node; n !== this.echo; n = n.parentNode) for (let p = n.previousSibling; p; p = p.previousSibling) at += p.textContent.length;
    at = Math.min(at, this.input.value.length);
    this.input.setSelectionRange(at, at);
    this.draw();
  }

  typed() {
    if (this.mode === 'screen') { this.screen.typed(this.input.value); this.draw(); return; }
    if (this.search) this.find(0);
    this.tabbed = false;
    this.refresh();
  }
  // The most recent command that starts like this one, or the only way to finish the word.
  guess() {
    const v = this.input.value;
    if (this.search || !v.trim() || this.input.selectionStart !== v.length) return '';
    for (let i = this.past.length - 1; i >= 0; i--) if (this.past[i].startsWith(v) && this.past[i] !== v && !this.past[i].includes('\n')) return this.past[i].slice(v.length);
    const c = this.host.complete(v);
    return c.options.length === 1 && c.options[0].value.startsWith(c.typed) ? c.options[0].value.slice(c.typed.length) : '';
  }

  refresh() { this.ghost = this.mode === 'command' ? this.guess() : ''; this.draw(); this.drawChips(); }

  // Most commands are done within a frame or two. Until one turns out to take longer the row stays as it is, and
  // only then the machine is asked what goes with it: the key that stops it, which a phone does not have.
  drawChips(late) {
    const v = this.input.value;
    clearTimeout(this.chipWait);
    if (this.mode === 'busy' && !late) { this.chipWait = setTimeout(() => this.drawChips(true), 150); return; }
    if (this.chipWait) { this.chipWait = 0; this.chipAt = performance.now(); }
    let list;
    if (this.search) list = [];
    else if (this.mode === 'screen') list = this.screen.chips?.() ?? [];
    else if (this.mode === 'command' && v.trim()) {
      const c = this.host.complete(v);
      list = c.options.slice(0, 12).map((o) => ({ label: o.label, fill: () => { this.value = v.slice(0, c.from) + o.value + (o.open ? '' : ' '); } }));
      if (coarse()) list.unshift({ label: 'Return', key: true, act: () => this.enter() }); // the keyboard may be away
    } else list = this.host.chips(this.mode);
    const key = JSON.stringify(list.map((x) => [x.label, !!x.fill, !!x.key, !!x.hot]));
    this.chipList = list;
    if (key === this.chipKey) return;
    this.chipKey = key;
    this.chipAt = performance.now();
    this.chips.replaceChildren(...list.map((x, i) => h('button', { type: 'button', class: `chip${x.fill ? ' fill' : ''}${x.key ? ' key' : ''}${x.hot ? ' hot' : ''}`, 'data-i': i, title: x.label.length > 38 ? x.label : null }, h('span', {}, x.label))));
    this.chips.scrollLeft = 0;
  }

  click(e) {
    const chip = e.target.closest('.chip');
    if (chip) {
      const before = this.tapAt ?? 0;
      this.tapAt = performance.now();
      if (this.chipWait || (this.tapAt - before < 400 && this.chipAt > before)) return; // the second half of a double tap: by now another chip is under the finger
      const x = this.chipList[chip.dataset.i];
      if (x?.fill) x.fill(); else if (x?.act) x.act(); else if (x) this.run(x.run ?? x.label);
      return;
    }
    const run = e.target.closest('[data-run]');
    if (run) { this.run(run.dataset.run); return; }
    // On a phone the input lets the first tap through to the line (see .key in the styles). Focused from
    // here and not by the tap itself, the browser does not push the page up to show it.
    if (this.line.contains(e.target) && e.target !== this.input) { this.focus(); return; }
    // A click on empty space puts the caret back, unless somebody is selecting text.
    if (e.target.closest('a, button, input, textarea') || String(getSelection())) return;
    if (matchMedia('(pointer: fine)').matches) this.focus();
  }

  // Runs a command as if it had been typed. Leaves a question or a pager first if there is one.
  run(text) {
    if (this.mode === 'command') { this.input.value = ''; this.submit(text); return; }
    this.queue.unshift({ text });
    this.pinned = true;
    if (this.screen) this.screen.quit(); else if (this.mode === 'line') this.interrupt(true);
  }

  /* ---------- asking for input ---------- */

  // -> the next command line, or null for Ctrl+D
  readCommand() {
    this.mode = 'command';
    this.at = null;
    return new Promise((ok) => { this.done = ok; if (this.queue.length) this.submit(this.queue.shift().text, true); else this.refresh(); });
  }
  // waiting: it was typed or pasted earlier, and what is on the line now belongs to the next command.
  submit(text, waiting) {
    this.newBlock();
    if (!waiting || this.opened) this.pinned = true;
    this.opened = false;
    this.block.append(this.quote(text));
    this.stick();
    this.finish(text, waiting);
  }
  quote(text, end = null) { return h('div', { class: 'cmd' }, h('span', { class: 'ps1' }, ...this.host.prompt().ps1), h('span', { class: 'typed' }, text), end); }
  finish(value, waiting) {
    const { done } = this;
    this.done = null;
    this.mode = 'busy';
    this.search = null;
    if (!waiting) { this.input.value = ''; this.verbatim = false; }
    this.refresh();
    done?.(value);
  }

  // A question from a program. hidden: nothing is shown, like a password. -> the line, or null for Ctrl+D
  readLine({ prompt = '', hidden = false, note, sig, feed } = {}) {
    if (sig?.aborted) return Promise.reject(new Interrupt());
    this.mode = 'line';
    this.ask = { prompt, hidden, note: note ?? (hidden ? 'nothing shows while you type' : feed ? 'Ctrl+D when you are done' : '') };
    this.input.setAttribute('aria-label', `${prompt || 'Input'} ${this.ask.note}`.trim());
    this.refresh();
    return new Promise((ok, no) => {
      const off = () => { sig?.removeEventListener('abort', stop); this.input.setAttribute('aria-label', 'Command line'); };
      const stop = () => { off(); this.done = null; this.mode = 'busy'; no(new Interrupt()); };
      sig?.addEventListener('abort', stop);
      this.done = (v) => { off(); if (v === Interrupt) no(new Interrupt()); else ok(v); };
      if (this.queue[0]?.raw) this.answer(this.queue.shift().text, true); // pasted lines feed whoever reads next
    });
  }
  answer(v, waiting) {
    const { prompt, hidden } = this.ask;
    this.print(prompt + (hidden ? '' : v) + '\n');
    this.finish(v, waiting);
  }

  /* ---------- keys ---------- */

  enter() {
    if (this.search) { const { hit } = this.search; this.search = null; this.input.value = hit || this.input.value; }
    const v = this.input.value;
    if (this.mode === 'command') this.submit(v);
    else if (this.mode === 'line') this.answer(v);
    else if (this.mode === 'screen') { this.input.value = ''; this.screen.enter(v); this.refresh(); } else { this.queue.push({ text: v, raw: true }); this.input.value = ''; this.pinned = true; this.draw(); }
  }

  interrupt(keep = false) {
    const v = this.input.value;
    this.input.value = '';
    if (this.search) { this.search = null; this.refresh(); return; }
    if (this.mode === 'screen') { this.screen.interrupt(); this.refresh(); return; }
    if (!keep) this.queue.length = 0;
    if (this.mode === 'command') {
      this.newBlock();
      this.block.append(this.quote(v, h('span', { class: 's2' }, '^C')));
      this.pinned = true;
      this.stick();
      this.at = null;
      this.host.cancelled();
      this.refresh();
      return;
    }
    this.pinned = true;
    if (this.mode === 'line') this.print(`${this.ask.prompt}${this.ask.hidden ? '' : v}^C\n`); else this.print('^C\n');
    if (!this.host.interrupt() && this.done) this.finish(Interrupt); // nothing is running, only the question itself
  }

  keydown(e) {
    const { input } = this, k = e.key, low = k.toLowerCase(), mod = e.ctrlKey && !e.altKey && !e.metaKey;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.isComposing) return;
    const a = input.selectionStart, b = input.selectionEnd, v = input.value;

    if (mod && low === 'c' && !e.shiftKey) {
      if (!MAC && (a !== b || String(getSelection()))) { this.unselect(); return; } // copying, which a Mac does with another key
      stop();
      this.interrupt();
      return;
    }
    if (this.mode === 'screen') {
      if (this.screen.key(e, v)) stop(); else if (k === 'Enter') { stop(); this.enter(); }
      this.draw();
      return;
    }
    if (mod && low === 'l') { stop(); if (this.mode === 'command') { this.clear(); this.draw(); } return; }
    if (k === 'Enter') { stop(); this.enter(); return; }

    if (this.search) {
      if (mod && low === 'r') { stop(); this.find(this.search.skip + 1); return; }
      if (k === 'Escape' || k === 'Tab' || k.startsWith('Arrow') || (mod && low === 'g')) { stop(); const { hit } = this.search; this.search = null; this.value = mod ? '' : hit ?? ''; }
      return;
    }
    if (mod && !e.shiftKey) {
      const set = (text, at) => { input.value = text; input.setSelectionRange(at, at); this.typed(); };
      const go = (at) => input.setSelectionRange(at, at);
      const word = v.slice(0, a).replace(/\S+\s*$/, '').length;
      const done = {
        a: () => go(0),
        e: () => { if (this.ghost && a === v.length) this.value = v + this.ghost; else go(v.length); },
        b: () => go(Math.max(0, a - 1)),
        f: () => { if (this.ghost && a === v.length) this.value = v + this.ghost; else go(Math.min(v.length, a + 1)); },
        u: () => { this.kill = v.slice(0, a); set(v.slice(b), 0); },
        k: () => { this.kill = v.slice(a); set(v.slice(0, a), a); },
        w: () => { this.kill = v.slice(word, a); set(v.slice(0, word) + v.slice(b), word); },
        y: () => set(v.slice(0, a) + this.kill + v.slice(b), a + this.kill.length),
        h: () => set(v.slice(0, Math.max(0, a - (a === b ? 1 : 0))) + v.slice(b), Math.max(0, a - (a === b ? 1 : 0))),
        t: () => { if (a > 0 && v.length > 1) { const i = Math.min(a, v.length - 1); set(v.slice(0, i - 1) + v[i] + v[i - 1] + v.slice(i + 1), i + 1); } },
        p: () => this.walk(-1),
        n: () => this.walk(1),
        r: () => { if (this.mode === 'command') { this.search = { skip: 0 }; input.value = ''; this.typed(); } },
        d: () => { if (v) set(v.slice(0, a) + v.slice(a + 1), a); else if (this.mode === 'command' || this.mode === 'line') this.finish(null); },
      }[low];
      if (done) { stop(); done(); this.draw(); }
      return;
    }
    if (e.altKey && !e.ctrlKey && ['b', 'f', 'd', '.', 'backspace'].includes(low)) {
      stop();
      const from = v.slice(0, a).replace(/\S+\s*$/, '').length, to = a + /^\s*\S*/.exec(v.slice(a))[0].length;
      if (k === '.') { const last = this.past.at(-1)?.trim().split(/\s+/).at(-1) ?? ''; input.setRangeText(last, a, b, 'end'); this.typed(); } else if (low === 'd') { this.kill = v.slice(a, to); input.setRangeText('', a, to, 'end'); this.typed(); } else if (k === 'Backspace') { this.kill = v.slice(from, a); input.setRangeText('', from, b, 'end'); this.typed(); } else input.setSelectionRange(low === 'b' ? from : to, low === 'b' ? from : to);
      this.draw();
      return;
    }
    if (e.metaKey && low === 'k') { stop(); if (this.mode === 'command') { this.clear(); this.draw(); } return; } // the Mac way to clear
    if (e.metaKey || e.altKey) return;

    // With nothing typed, Tab does what it does everywhere else: it moves on.
    if (k === 'Tab') { if (!e.shiftKey && this.mode === 'command' && v) { stop(); this.complete(); } return; }
    if (k === 'ArrowUp' || k === 'ArrowDown') { stop(); this.walk(k === 'ArrowUp' ? -1 : 1); return; }
    if ((k === 'ArrowRight' || k === 'End') && this.ghost && a === v.length && a === b) { stop(); this.value = v + this.ghost; return; }
    if (k === 'PageUp' || k === 'PageDown') { stop(); this.hand = performance.now(); this.log.scrollBy({ top: (k === 'PageUp' ? -1 : 1) * this.log.clientHeight * 0.85 }); return; }
    if (k === 'Escape' && this.mode === 'line') { stop(); this.interrupt(); return; }
    requestAnimationFrame(() => this.draw());
  }

  // After a copy nothing is selected any more, so that the next Ctrl+C stops the program.
  unselect() { setTimeout(() => { const { input } = this; getSelection().removeAllRanges(); input.setSelectionRange(input.selectionEnd, input.selectionEnd); this.draw(); }); }

  walk(d) {
    if (this.mode !== 'command' || !this.past.length) return;
    if (this.at == null) { if (d > 0) return; this.draft = this.input.value; this.at = this.past.length; }
    const next = this.at + d;
    if (next < 0) { this.bell(); return; }
    const at = next >= this.past.length ? null : next;
    this.value = at == null ? this.draft : this.past[at];
    this.at = at;
  }

  // Ctrl+R: the newest line that contains what is typed. Again for the one before.
  find(skip) {
    const q = this.input.value, hits = [...new Set([...this.past].reverse())].filter((p) => q && p.includes(q));
    if (skip && skip >= hits.length) { this.bell(); return; }
    this.search = { skip, hit: hits[skip] ?? '' };
    this.draw();
  }

  complete() {
    const v = this.input.value, at = this.input.selectionStart, head = v.slice(0, at), tail = v.slice(at);
    const { from, options, typed } = this.host.complete(head);
    if (!options.length) { this.bell(); return; }
    let text = options[0].value;
    for (const o of options) while (!o.value.startsWith(text)) text = text.slice(0, -1);
    if (options.length === 1 && !options[0].open) text += ' ';
    if (text.length > typed.length || options.length === 1) {
      this.input.value = head.slice(0, from) + text + tail;
      const p = from + text.length;
      this.input.setSelectionRange(p, p);
      this.typed();
      return;
    }
    if (!this.tabbed) { this.tabbed = true; this.bell(); return; }
    // The second Tab shows the choices, then the same line again.
    this.newBlock();
    this.block.append(this.quote(v));
    this.print(columns(options.slice(0, 200).map((o) => o.label), this.cols));
    this.tell();
    this.pinned = true;
    this.stick();
  }

  // Several lines pasted at once run one after the other. The last one waits for Enter.
  paste(e) {
    const text = (e.clipboardData?.getData('text/plain') ?? '').slice(0, 400000);
    if (!/[\r\n]/.test(text) || this.mode === 'screen') return;
    e.preventDefault();
    const { input } = this, all = input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd);
    const lines = all.replace(/\r\n?/g, '\n').split('\n').slice(0, 200).map((l) => l.slice(0, input.maxLength)), last = lines.pop();
    this.queue.push(...lines.map((l) => ({ text: l, raw: true })));
    input.value = '';
    if (this.mode === 'command') this.submit(this.queue.shift().text); else if (this.mode === 'line') this.answer(this.queue.shift().text);
    if (last) this.value = last;
  }

  /* ---------- full-screen programs ---------- */

  // Covers the log until close(). handler: { status(), note(), chips(), key(e, value), typed(value),
  // enter(value), interrupt(), quit(), focus?(), caret }
  openScreen(label, handler) {
    const before = this.screen;
    this.alt.replaceChildren();
    this.alt.setAttribute('aria-label', label);
    this.show(handler);
    return {
      el: this.alt,
      hide: () => this.show(null),
      show: () => this.show(handler),
      close: () => { this.show(before ?? null); if (!before) this.alt.replaceChildren(); },
    };
  }
  show(handler) {
    const on = !!handler, active = document.activeElement, hides = on ? this.log : this.alt;
    this.screen = handler;
    this.alt.hidden = !on;
    this.log.inert = on;
    this.el.classList.toggle('in-screen', on);
    this.more.hidden = true;
    this.mode = on ? 'screen' : 'busy';
    this.input.value = '';
    this.refresh();
    if (hides.contains(active)) this.focus(); // it cannot keep the focus where nobody sees it
    if (!on) this.stick();
  }

  focus() { if (this.screen?.focus) this.screen.focus(); else this.input.focus({ preventScroll: true }); }
}
