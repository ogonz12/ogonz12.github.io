// The sheet of paper: a row for every sentence, and behind the sentence the lines of the log that it was made from.
import { h, rng } from '../core.js';
import { PARTS } from './write.js';
import { between, clock, day, raw } from './words.js';

// One line of the log. The kinds stand under each other, so the eye can run down them.
export function lineOf(line, cls = '') {
  const el = h('p', { class: `r-line ${cls}`.trim() });
  el.append(document.createTextNode(''), document.createElement('b'), document.createTextNode(''));
  return line ? put(el, line) : el;
}
export function put(el, line) {
  const r = raw(line), [at, kind, data] = el.childNodes;
  at.data = `${r.at.padStart(15)}  `; kind.textContent = r.kind.padEnd(19); data.data = r.data;
  return el;
}

// A rubber stamp never takes ink everywhere: the specks are where it did not.
export function stampOf(id) {
  const rand = rng(11), n = (lo, hi) => (lo + rand() * (hi - lo)).toFixed(1);
  const dots = Array.from({ length: 110 }, () => `<circle cx="${n(0, 200)}" cy="${n(0, 90)}" r="${(0.3 + rand() ** 3 * 1.5).toFixed(2)}"/>`).join('');
  const thin = Array.from({ length: 9 }, () => { const x = +n(0, 190), y = +n(4, 86); return `<path d="M${x} ${y}l${n(6, 26)} ${n(-3, 3)}" stroke="#000" stroke-width="${n(0.3, 0.9)}"/>`; }).join('');
  return `<svg viewBox="0 0 200 90" aria-hidden="true"><mask id="${id}"><path fill="#fff" d="M0 0h200v90H0z"/>${dots}${thin}</mask><g mask="url(#${id})"><g fill="none" stroke="currentColor"><rect x="4" y="4" width="192" height="82" rx="15" stroke-width="5"/><rect x="12" y="12" width="176" height="66" rx="8" stroke-width="1.6"/></g><text x="100" y="59" text-anchor="middle" fill="currentColor" font-size="44" font-weight="820" letter-spacing="-1.6" style="font-stretch:118%">Benign</text></g></svg>`;
}

export const STATUS = /^(Status: [^.]+\.)\s*(.*)$/; // the last line: how it stands, and what is still open
let serial = 0;
const tied = (text) => text.replace(/ (seconds?|minutes?|hours?|days?|feet|pixels|AM|PM)\b/g, '\u00a0$1'); // a number and its unit stay on one line
const marked = (text) => { const [, start, end] = tied(text).match(/^(.+ )(\S+ \S+)$/) ?? [, tied(text)]; return h('span', { class: 'r-mark' }, start, end && h('span', { class: 'r-last' }, end)); }; // and no single word on the last

// report: what js/report/write.js made of `lines`. rows: remembers which sentence is in which row
export function sheetOf(report, lines, rows) {
  const of = (part) => report.filter((s) => s.part === part), refs = (s) => (s.evidence.length === 1 ? `line ${lines[s.evidence[0]].n.toLocaleString('en-US')}` : `${s.evidence.length.toLocaleString('en-US')} lines`);
  const row = (s, tag, text = s.text) => {
    const key = `r-proof-${++serial}`;
    const el = h(tag, { class: `r-row r-${s.part}` },
      h('div', { class: 'r-text' },
        s.part === 'happened' && h('span', { class: 'r-time' }, clock(s.t)),
        h('button', { class: 'r-say', type: 'button', 'aria-expanded': 'false', 'aria-controls': key }, h('span', {}, marked(text), '\u00a0', h('span', { class: 'r-ref' }, refs(s))))),
      h('div', { class: 'r-proof', id: key, hidden: true }));
    rows.set(el, { s, lines });
    return el;
  };
  const first = lines[0], last = lines[lines.length - 1], [sum] = of('summary'), [status] = of('status');
  const [, closing, rest] = status.text.match(STATUS);
  return [
    h('div', { class: 'r-paper' }),
    h('header', { class: 'r-head' },
      h('p', { class: 'r-meta' }, h('span', {}, 'Incident report'), h('span', {}, day(first.t))),
      h('h3', { class: 'r-title', id: 'r-title' }, 'Your visit.'),
      h('p', { class: 'r-when num' }, between(first.t, last.t), h('br'), 'Severity: informational'),
      h('div', { class: 'r-stamp', html: stampOf('r-ink') })),
    row(sum, 'div'),
    ...Object.keys(PARTS).filter((p) => PARTS[p] && of(p).length).map((p) => h('section', { class: 'r-part', 'data-part': p }, h('h4', {}, PARTS[p]), h(p === 'happened' ? 'ol' : 'ul', {}, of(p).map((s) => row(s, 'li'))))),
    h('footer', { class: `r-end${rest ? ' r-open' : ''}` }, row(status, 'div', closing),
      rest && h('p', { class: 'r-red' }, rest)),
  ];
}
