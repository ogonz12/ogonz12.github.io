// One message as a sheet of paper. What it claims is printed on labels, and under every label is what is true.
// The text is ordinary HTML: sharp at any size, selectable, readable for a screen reader.
import { h, clamp, lerp } from '../../core.js';
import { sentences, field, PARTS } from './rules.js';
import { createPeel } from './peel.js';
import { qrPath } from './qr.js';

export const TWICE = 420; // ms: a click this soon after something new has come was meant for what was there before

const svg = (box, paths, cls = '') => `<svg viewBox="0 0 ${box}" class="${cls}" aria-hidden="true">${paths}</svg>`;
const ICON = {
  file: svg('24 28', '<path d="M3 1h12l6 6v20H3z" fill="#eef8f6" stroke="#1f7a80" stroke-width="1.6"/><path d="M15 1v6h6" fill="none" stroke="#1f7a80" stroke-width="1.6"/><path d="M7 13h10M7 17h10M7 21h6" fill="none" stroke="#1f7a80" stroke-width="1.6" stroke-linecap="round"/>', 'phish-icon'),
  path: svg('44 24', '<path d="M7 12h30" fill="none" stroke="#456168" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="0.1 5"/><path d="M10 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0M26 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0M42 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0" fill="#eef8f6" stroke="#456168" stroke-width="1.8"/>', 'phish-icon wide'),
  good: svg('16 16', '<path d="M3 8.5l3.4 3.4L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 'phish-tick'),
  poor: svg('16 16', '<path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 'phish-tick'),
};
export const PIN = svg('28 44', '<path class="needle" d="M13.2 18h1.6l-.5 24.6h-.6z"/><path class="head" d="M14 2a10 10 0 0 1 10 10a10 10 0 0 1-20 0A10 10 0 0 1 14 2z"/><path class="shine" d="M8.2 9.4a6.4 6.4 0 0 1 5.4-3.9a.9.9 0 0 1 .1 1.8a4.6 4.6 0 0 0-3.9 2.8a.9.9 0 0 1-1.6-.7z"/>', 'phish-pin');

const initials = (name) => name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// An address in the pieces between which it may break: after @ / ? and after dots, though a domain and its ending stay together.
const bits = (text) => { const out = ['']; [...text].forEach((c, i) => { out[out.length - 1] += c; if (/[@/?]/.test(c) || (c === '.' && !text.startsWith('example', i + 1))) out.push(''); }); return out.filter(Boolean); };

// The name of a file, which may break after an underscore
const soft = (name) => name.split('_').flatMap((w, i, all) => (i < all.length - 1 ? [`${w}_`, h('wbr')] : [w]));

// The last two words stay together, so that a short one is never alone on its line.
export const tie = (text) => text.replace(/ (?=\S{1,14}$)/, '\u00a0');

// Writes a text into an element. The words in tells are marked. breaks: it is an address
export function ink(el, text, tells = [], breaks = false) {
  el.replaceChildren();
  const on = new Array(text.length).fill(false);
  for (const words of tells) { const at = text.indexOf(words); if (at >= 0) on.fill(true, at, at + words.length); }
  if (!breaks) text = tie(text);
  for (let i = 0; i < text.length;) {
    let j = i;
    while (j < text.length && on[j] === on[i]) j++;
    const into = on[i] ? h('mark') : el;
    if (breaks) for (const bit of bits(text.slice(i, j))) into.append(bit.length < 32 ? h('span', { class: 'phish-bit' }, bit) : bit, h('wbr'));
    else into.append(text.slice(i, j));
    if (into !== el) el.append(into);
    i = j;
  }
  return el;
}

// on.lift(part), on.point(spot): what the player does. still: no flights
export function createSheet(m, { person, time, still = false, on }) {
  const parts = {}, lifted = new Set(), spots = [];
  let pointing = false, peel = null, pins = [];
  const born = performance.now();

  /* ---------- the paper ---------- */

  // A label over what is true. rows: [[class, field or text, is it machine text]]
  function covered(part, name, label, rows) {
    const under = h('div', { class: 'phish-under', tabindex: '-1', inert: true }, ...rows);
    const cover = h('button', { class: `phish-label ${part}`, type: 'button', 'aria-label': `${name} Lift it to see what is under it.` }, label, h('i', { class: 'phish-ear' }));
    const el = h('div', { class: `phish-part ${part}`, 'data-part': part }, under, cover);
    parts[part] = { el, under, cover };
    return el;
  }
  const row = (cls, name, machine = false) => ink(h('p', { class: `${cls}${machine ? ' mono' : ''}`, 'data-field': name }), field(m, name), [], machine);
  const says = (before, name) => h('p', { class: 'phish-says' }, before, h('b', { 'data-field': name }, field(m, name)));

  const checks = [['SPF', m.path.sent, 'fail'], ['DKIM', m.path.signed, 'none']]; // none: the message was never signed
  const lines = sentences(tie(m.text)).map((s, i) => h('span', { class: 'phish-line', 'data-line': i }, s));
  const subject = h('h2', { class: 'phish-subject' }, h('span', { 'data-field': 'subject' }, tie(m.subject)));
  const paper = h('div', { class: 'phish-paper' },
    h('header', { class: 'phish-to' }, h('span', {}, 'To ', h('b', {}, person.name), `, ${person.job}`), h('time', {}, time)),
    covered('sender', `From ${m.from}.`, [h('i', { class: 'phish-face' }, initials(m.from)), h('span', { class: 'phish-name' }, m.from)], [row('phish-true', 'address', true), row('phish-note', 'seen'), says('Calls itself ', 'from')]),
    subject,
    h('p', { class: 'phish-text' }, lines),
    m.link && covered('link', `Button: ${m.button}.`, h('span', { class: 'phish-name' }, m.button), [row('phish-true', 'link', true), says('The button says ', 'button')]),
    m.file && covered('file', `Attachment: ${m.file}.`, [h('i', { html: ICON.file }), h('span', { class: 'phish-name' }, soft(m.file))], [row('phish-true text', 'really'), says('Calls itself ', 'file')]),
    m.qr && covered('qr', 'A QR code.', [h('i', { class: 'phish-qr', html: svg('29 29', `<path d="${qrPath(m.qr)}" fill="#05171c"/>`) }), h('span', { class: 'phish-name' }, 'Scan with your phone')], [row('phish-true', 'qr', true), h('p', { class: 'phish-note' }, 'This is where the code goes.')]),
    covered('path', 'How it got here.', [h('i', { html: ICON.path }), h('span', { class: 'phish-name' }, 'How it got here')], [
      row('phish-note', 'note'),
      h('p', { class: 'phish-terms mono' }, checks.map(([k, good, bad]) => h('span', { html: good ? ICON.good : ICON.poor }, `${k} ${good ? 'pass' : bad}`)), m.path.reply && h('span', {}, 'Reply-To ', ink(h('b', { 'data-field': 'reply' }), m.path.reply, [], true))),
    ]),
  );
  const el = h('article', { class: `phish-sheet${m.qr ? ' tall' : ''}`, 'aria-label': `Message for ${person.name}` }, paper);

  /* ---------- lifting ---------- */

  function open(part) {
    const p = parts[part];
    p.el.classList.add('open');
    p.under.inert = false;
    p.cover.hidden = true;
  }

  // k: 0 to 1, how far the label is off. The way it comes off bends a little towards the end.
  const bend = (k) => lerp(0.66, 0.44, k);
  function finish() {
    if (!peel) return;
    peel.paper.el.remove();
    open(peel.part);
    peel = null;
  }

  function lift(part, keyboard = false) {
    const p = parts[part];
    if (!p || lifted.has(part)) return;
    finish();
    lifted.add(part);
    if (still) open(part);
    else {
      const wide = p.cover.classList.contains('link');
      peel = { part, t: 0, paper: createPeel(p.cover, el, wide ? '#7fb2b1' : '#d5e1de') };
      el.append(peel.paper.el);
      p.cover.style.visibility = 'hidden';
      p.under.inert = false;
      p.el.classList.add('open');
      peel.paper.draw(bend(0), 16);
    }
    if (keyboard) p.under.focus({ preventScroll: true });
    on.lift(part);
  }

  function step(dt) {
    if (!peel) return;
    const { paper: roll } = peel;
    peel.t += dt / (0.42 + roll.reach / 1900);
    const k = clamp(peel.t), e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
    roll.draw(bend(k), 16 + e * (roll.reach + 130));
    roll.el.style.opacity = String(clamp((1.02 - k) / 0.22));
    if (peel.t >= 1) finish();
  }

  /* ---------- pointing at something ---------- */

  const all = [...['sender', 'link', 'file', 'qr', 'path'].filter((p) => parts[p]).map((p) => ({ part: p, el: parts[p].el, from: parts[p].under })), { part: 'subject', el: subject.firstChild }, ...lines.map((line, i) => ({ part: 'text', line: i, el: line }))];
  for (const s of all) {
    const pick = (e) => {
      if (!pointing || (s.from && (!lifted.has(s.part) || peel?.part === s.part))) return; // not before it can be read
      if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
      e.stopPropagation();
      on.point({ part: s.part, line: s.line }, e.type === 'click' && e.detail ? [e.clientX, e.clientY] : null);
    };
    const target = s.from ?? s.el;
    target.addEventListener('click', pick);
    target.addEventListener('keydown', pick);
    spots.push({ ...s, target });
  }
  for (const [part, p] of Object.entries(parts)) p.cover.addEventListener('click', (e) => { if (!e.detail || e.timeStamp - born > TWICE) lift(part, !e.detail); });
  // A finger next to the words means the words.
  const gap = (r, [x, y]) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  const nearest = (s, at) => [...s.target.getClientRects()].reduce((a, b) => (gap(b, at) < gap(a, at) ? b : a));
  paper.addEventListener('click', (e) => {
    if (!pointing || e.target.closest('button')) return;
    const at = [e.clientX, e.clientY], close = spots.filter((s) => !s.from || (lifted.has(s.part) && peel?.part !== s.part)).map((s) => [gap(nearest(s, at), at), s]).sort((a, b) => a[0] - b[0])[0];
    if (close?.[0] < 26) on.point({ part: close[1].part, line: close[1].line }, at);
  });

  function point(yes) {
    pointing = yes;
    el.classList.toggle('pointing', yes);
    for (const s of spots) {
      if (yes) { s.target.setAttribute('role', 'button'); s.target.tabIndex = 0; } else { s.target.removeAttribute('role'); s.target.tabIndex = -1; }
    }
  }

  // A pin through the paper. at: where the finger was, or null for the end of the words. It sticks in that part, wherever the part goes.
  function pin(spot, at, kind = '') {
    const s = spots.find((x) => x.part === spot.part && (x.line ?? 0) === (spot.line ?? 0)), home = s.el.closest('.phish-part, .phish-subject, .phish-text'), box = home.getBoundingClientRect(), k = box.width / home.offsetWidth;
    const r = at ? nearest(s, at) : [...s.target.getClientRects()].at(-1);
    const x = at ? at[0] : r.right - Math.min(26, r.width / 2), y = at ? clamp(at[1], r.top + 5, r.bottom - 3) : r.top + r.height * 0.6;
    const n = h('i', { class: `phish-stuck ${kind}`, html: PIN, style: { left: `${(clamp(x, r.left + 4, r.right - 4) - box.left) / k}px`, top: `${(y - box.top) / k}px` } });
    home.append(n);
    pins.push(n);
    return n;
  }

  // After the decision: everything open, and the places that gave it away in vermilion.
  function mark(tells, cls = 'tell') {
    el.classList.add('judged', cls);
    for (const part of Object.keys(parts)) if (!lifted.has(part)) open(part);
    finish();
    const by = {};
    for (const [name, words] of tells) (by[name] ??= []).push(words);
    for (const [name, words] of Object.entries(by)) {
      if (name === 'text') {
        const from = m.text.indexOf(words[0]), ends = words.map((w) => [m.text.indexOf(w), m.text.indexOf(w) + w.length]);
        let at = 0;
        lines.forEach((line) => {
          const text = line.textContent, cut = ends.map(([a, b]) => text.slice(Math.max(0, a - at), Math.max(0, b - at))).filter(Boolean);
          if (from >= 0 && cut.length) ink(line, text, cut);
          at += text.length;
        });
      } else for (const node of el.querySelectorAll(`[data-field="${name}"]`)) ink(node, field(m, name), words, node.closest('.mono') !== null);
    }
    // small windows only keep the parts that had something to say
    for (const p of Object.values(parts)) p.el.classList.toggle('calm', !p.el.querySelector('mark, .phish-stuck'));
  }

  return {
    el, parts, lifted, m,
    lift, step, point, pin, mark, settle: finish,
    get pointing() { return pointing; },
    get busy() { return !!peel; },
    // the next closed label, for hints and the keyboard
    closed: () => Object.keys(parts).filter((p) => !lifted.has(p)),
    openAll() { for (const part of Object.keys(parts)) { lifted.add(part); open(part); } },
    partOf: (name) => Object.keys(PARTS).find((p) => PARTS[p].includes(name)),
    destroy() { peel = null; pins = []; el.remove(); },
  };
}
