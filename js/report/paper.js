// The report on real paper, on one page, and as plain text. Who wrote it is read from the closing section.
import { h, coarse, root } from '../core.js';
import { PARTS } from './write.js';
import { STATUS, stampOf } from './sheet.js';
import { between, clock, day, flat, raw } from './words.js';

const text = (q) => document.querySelector(q)?.textContent.trim() || '';
const author = () => ({ name: text('#sheet-name'), job: 'SOC Analyst', mail: text('.contact-mail a'), link: text('.contact-in a') });
const about = (n) => `A website wrote this about one visit to it, from ${n} notes that never left the browser.`;
const said = (s) => s.text.replace('top of the page', 'top of the website'); // on paper the page would be this one
const short = (line) => { const r = raw(line); return `${r.n}  ${r.kind}  ${r.data}`; };
const more = (s) => (s.evidence.length > 1 ? `   +${(s.evidence.length - 1).toLocaleString('en-US')} more` : '');

export function textOf(report, lines) {
  const { name, job, mail, link } = author(), first = lines[0], last = lines[lines.length - 1], out = ['Incident report. Your visit.', `${day(first.t)}, ${between(first.t, last.t)}`, 'Severity: informational', ''];
  let part = 'summary';
  for (const s of report) {
    if (s.part !== part) { part = s.part; out.push('', ...(PARTS[part] ? [PARTS[part], ''] : [])); }
    out.push(`${part === 'happened' ? `${clock(s.t)}  ` : ''}${said(s)}`, `    ${flat(lines[s.evidence[0]])}${more(s)}`);
  }
  return `${[...out, '', about(last.n.toLocaleString('en-US')), ...[[name, job].filter(Boolean).join(', '), mail, link].filter(Boolean)].join('\n')}\n`;
}

// Printing the site gives the résumé (css/shell.css). While html has the class print-report it gives this page instead.
export function printOf(report, lines) {
  const { name, job, mail, link } = author(), first = lines[0], last = lines[lines.length - 1], title = document.title;
  const of = (part) => report.filter((s) => s.part === part), [, closing, rest] = said(of('status')[0]).match(STATUS);
  const row = (s) => h('li', {}, s.part === 'happened' && h('span', { class: 'p-time' }, clock(s.t)), h('p', {}, said(s)), h('p', { class: 'p-line' }, h('span', {}, short(lines[s.evidence[0]])), more(s)));
  const part = (p) => of(p).length > 0 && h('section', { class: `p-${p}` }, h('h3', {}, PARTS[p]), h('ul', {}, of(p).map(row)));
  const page = h('article', { id: 'report-print' },
    h('header', {},
      h('p', { class: 'p-meta' }, h('span', {}, 'Incident report'), h('span', {}, day(first.t))),
      h('h2', {}, 'Your visit.'),
      h('p', { class: 'p-when' }, `${between(first.t, last.t)}. Severity: informational.`),
      h('div', { class: 'p-stamp', html: stampOf('p-ink') })),
    h('p', { class: 'p-sum' }, said(of('summary')[0])),
    part('happened'),
    h('div', { class: 'p-two' }, h('div', {}, part('seen'), part('todo')), h('div', {}, part('verdict'), part('where'))),
    h('p', { class: 'p-status' }, h('b', {}, closing), rest),
    h('footer', {},
      h('p', {}, h('b', {}, name), name && ', ', job, h('br'), [mail, link].filter(Boolean).map((x) => h('span', {}, x))),
      h('p', {}, about(last.n.toLocaleString('en-US')), location.protocol === 'https:' && [h('br'), `${location.host}${location.pathname}`.replace(/\/(index\.html)?$/, '')])));
  const gone = () => {
    page.remove();
    root.classList.remove('print-report');
    document.title = title;
    for (const type of ['afterprint', 'pointerdown', 'keydown']) removeEventListener(type, gone, true);
  };
  document.body.append(page);
  root.classList.add('print-report');
  document.title = `Incident report, your visit, ${day(first.t)}`; // what the file is called when it is saved
  if (!coarse()) addEventListener('afterprint', gone, true); // some phones say so before they have looked at the page
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, gone, true);
  return page;
}
