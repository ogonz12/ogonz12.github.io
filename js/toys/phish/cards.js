// The cards at the end of a round, of the morning, of overtime, and when the building is lost.
import { h } from '../../core.js';
import { field } from './rules.js';
import { ink, tie } from './sheet.js';

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => NUMBER[n] ?? String(n);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const count = (n, one, more) => `${cap(word(n))} ${n === 1 ? one : more}`;

// What went wrong, in one short line each. Nothing went wrong: one line that says so.
function lines(sum, lost) {
  const out = [];
  if (sum.clicked.length) out.push(count(sum.clicked.length, 'person fell for it.', 'people fell for it.'));
  if (sum.missed.length) out.push(count(sum.missed.length, 'real message never arrived.', 'real messages never arrived.'));
  if (sum.blunt) out.push(count(sum.blunt, 'bait was reported for the wrong reason.', 'baits were reported for the wrong reason.'));
  if (sum.back) out.push(count(sum.back, 'window won back.', 'windows won back.'));
  if (lost) out.push(count(lost, 'window is still lost.', 'windows are still lost.'));
  if (sum.unread) out.push(count(sum.unread, 'label stayed closed on mail that you delivered.', 'labels stayed closed on mail that you delivered.'));
  if (!out.length) out.push('Nobody fell for anything, nothing got lost, and you looked under every label.');
  return h('ul', { class: 'phish-lines' }, out.map((t) => h('li', {}, tie(t))));
}

// One bait again: where it showed, why, and the name of the trick.
function again({ m, did, sharp }) {
  const [name, words] = m.tells[0], machine = ['address', 'link', 'qr', 'reply', 'file'].includes(name);
  return h('li', { class: 'phish-case tell' },
    h('p', { class: 'phish-case-top' }, h('b', {}, m.from), `, “${m.subject}”`),
    ink(h('p', { class: `phish-strip${machine ? ' mono' : ''}` }), field(m, name), [words], machine),
    h('p', {}, tie(m.why)),
    h('small', {}, [did === 'deliver' ? 'You delivered it.' : sharp ? 'You caught it.' : 'You reported it for another reason.', m.called && ` The name for it: ${m.called}.`]));
}
const cases = (sum) => sum.baits.length > 0 && [h('h3', {}, sum.baits.length === 1 ? 'The bait again' : 'The best baits again'), h('ul', { class: 'phish-cases' }, sum.baits.map(again))];
const life = (facts) => h('div', { class: 'phish-fact' }, facts.map((t, i) => h('p', {}, i === 0 && h('b', {}, 'In real life. '), tie(t))));
// A long card can be scrolled, with the keys too. As long as there is more below, its lower edge fades out.
function paper(...kids) {
  const el = h('section', { class: 'phish-card', tabindex: '0', role: 'group', 'aria-label': kids[1].textContent }, h('div', { class: 'phish-paper' }, kids)), more = () => el.classList.toggle('more', el.scrollHeight - el.clientHeight - el.scrollTop > 12);
  el.addEventListener('scroll', more, { passive: true });
  requestAnimationFrame(more);
  return el;
}

export const roundCard = ({ n, sum, lost, facts }) => paper(
  h('p', { class: 'phish-over' }, `Round ${n} is over`),
  h('h2', {}, `${sum.right} of ${sum.all} right`),
  lines(sum, lost),
  life(facts),
  cases(sum));

export const morningCard = ({ sum, lost, facts }) => paper(
  h('p', { class: 'phish-over' }, 'The morning is over'),
  h('h2', {}, `${sum.right} of ${sum.all} right`),
  lines(sum, lost),
  life(facts),
  cases(sum));

export const takenCard = ({ sum }) => paper(
  h('p', { class: 'phish-over' }, 'Too many windows'),
  h('h2', {}, 'The attacker has the building'),
  h('p', {}, 'Every lost account writes to the next one. In real life this is the moment to lock all of them at once.'),
  cases(sum));

export const overtimeCard = ({ streak, best, sum }) => paper(
  h('p', { class: 'phish-over' }, best.fresh ? 'Your best so far' : `Your best is ${best.streak}`),
  h('h2', {}, `${streak} right in overtime`),
  cases(sum));
