// Everything there is to read: the card at the bottom, the note on the wall, and one quiet line for screen readers.
import { h } from '../../core.js';
import { span } from './verdict.js';

const PRIVATE = 'Runs on this device. Nothing is sent or saved. Do not type one you really use.'; // the line at the top says it for the eyes
const LONGEST = 40;

const whole = (n) => Math.round(n).toLocaleString('en-US');
const million = (n) => (n < 1e6 ? whole(n) : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)} million` : `${(n / 1e9).toFixed(1)} billion`); // while it counts: 4.0 is as wide as 4.1
const about = (n) => million(n).replace('.0 ', ' '); // in a sentence
const SIGN = { '!': 'an exclamation mark', '?': 'a question mark', '.': 'a period', '*': 'a star', '#': 'a number sign', '@': 'an at sign', $: 'a dollar sign', _: 'an underscore', '-': 'a hyphen' };
const spelled = (how) => how.replace(/(^| )([!?.*#@$_-])(?=[ ,]|$)/g, (all, gap, sign) => gap + SIGN[sign]); // a sign that stands alone in a sentence is easily missed
const seconds = (s) => { if (s >= 99) return span(Math.log10(s)); const t = s < 0.0095 ? s.toFixed(3) : s < 0.95 ? s.toFixed(2) : s.toFixed(1); return Number(t) === 0 ? 'under 0.001 seconds' : `${t.replace(/\.?0+$/, '')} ${Number(t) === 1 ? 'second' : 'seconds'}`; };
const GLIDE = { duration: 260, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)' };
const SPOKEN = { ' ': 'space' };

export function createPanel(root, { onwrite, onsubmit, onnext, onstop, touch, reduced }) {
  const id = `f${Math.random().toString(36).slice(2, 9)}`; // a name that no password manager knows
  const count = h('p', { class: 'bf-count' }), name = h('h2', { class: 'bf-name', tabindex: '-1' }), says = h('p', { class: 'bf-says' });
  const rail = h('span', { class: 'bf-rail', 'aria-hidden': 'true' }, ...Array.from({ length: 5 }, () => h('i')));
  const input = h('input', { class: 'bf-input mono', id, name: id, type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', maxlength: LONGEST, enterkeyhint: 'go', placeholder: 'Make up a password', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '', 'data-form-type': 'other', 'aria-describedby': `${id}p` });
  const send = h('button', { class: 'btn bf-send', type: 'submit' }, 'Let it try');
  const form = h('form', { class: 'bf-form', novalidate: '', onsubmit: (e) => { e.preventDefault(); onsubmit(); } }, h('label', { class: 'sr', for: id }, 'Password to test'), input, send);
  const quiet = h('p', { class: 'sr', id: `${id}p` }, PRIVATE);
  const lines = h('ul', { class: 'bf-lines' }), stop = h('button', { class: 'bf-stop', type: 'button', onclick: () => onstop() }, 'Stop');
  const result = h('h2', { class: 'bf-result', tabindex: '-1' }), text = h('p', { class: 'bf-text' }), more = h('p', { class: 'bf-more' }), next = h('button', { class: 'btn bf-next', type: 'button', onclick: () => onnext() });
  const table = h('div', { class: 'bf-table' });
  const card = h('section', { class: 'bf-panel', 'aria-label': 'Brute Force' },
    h('div', { class: 'bf-head' }, h('div', { class: 'bf-where' }, count, rail), name, says),
    h('div', { class: 'bf-work' }, form, quiet),
    h('div', { class: 'bf-list' }, lines, stop),
    h('div', { class: 'bf-end' }, result, text, more, table, next));
  const facts = h('dl', {}), note = h('aside', { class: 'bf-note', 'aria-label': 'A note about somebody', hidden: '' }, h('p', { class: 'bf-note-top' }, 'Her password?'), facts);
  root.append(note, card);
  input.addEventListener('input', () => onwrite(input.value));
  // the field keeps the keyboard; on a phone nothing opens by itself
  const focus = (what) => { if (!touch() || what !== input) what.focus({ preventScroll: true }); };

  let spoken = '';
  const speak = (...parts) => { spoken = parts.filter(Boolean).join(' '); };
  const fill = (el, value) => { el.textContent = value; el.hidden = !value; };

  // The card does not jump to another height, it glides there. keep() goes before every change of what it shows, the way
  // starts when all of them are made and nothing has been painted yet.
  let from = 0, goal = 0, way = null;
  const keep = () => { if (reduced || from) return; from = card.offsetHeight; queueMicrotask(glide); };
  function glide() {
    const was = from; from = 0;
    way?.cancel(); way = null; card.style.overflow = '';
    goal = card.offsetHeight;
    if (!was || Math.abs(goal - was) < 2) return;
    card.style.overflow = 'hidden'; // no scroll bar on the way
    way = card.animate({ height: [`${was}px`, `${goal}px`], minHeight: ['0px', '0px'] }, GLIDE);
    way.onfinish = () => { way = null; card.style.overflow = ''; };
  }

  return {
    card, note, input, form,
    // how high the card is, or will be in a moment
    get tall() { return way ? goal : card.offsetHeight; },
    phase(p) { keep(); card.dataset.phase = p; root.dataset.phase = p; if (p === 'type') focus(input); },
    round(i, { name: title, says: line }, person) {
      keep(); card.classList.toggle('last', i === 4);
      count.textContent = `Round ${i + 1} of 5`; name.textContent = title; says.textContent = line;
      [...rail.children].forEach((pip, k) => { pip.className = k < i ? 'done' : k === i ? 'now' : ''; });
      input.value = ''; card.dataset.result = '';
      note.hidden = !person; root.classList.toggle('noted', !!person);
      if (person) facts.replaceChildren(...person.flatMap(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))));
    },
    // The field goes away. The focus waits on the name of the round, not on Stop: Enter twice would stop it
    attack() { keep(); lines.replaceChildren(); input.blur(); focus(name); },
    // One line per trick
    line({ name: title, count: holds, kind }) {
      const what = h('span', { class: 'bf-what' }, title), num = h('span', { class: 'bf-num' }), state = h('span', { class: 'bf-state' });
      const row = h('li', { 'data-kind': kind }, what, num, state), top = lines.offsetTop; keep(); lines.append(row);
      const up = top - lines.offsetTop; if (up && !reduced) lines.animate({ translate: [`0 ${up}px`, '0 0'] }, GLIDE); // the lines above make room
      if (Number.isFinite(holds)) { num.textContent = whole(holds); state.textContent = 'to try'; }
      return {
        counting(done, rate) { num.textContent = million(done); state.textContent = rate ? `${million(rate)} a second` : ''; },
        done({ count: n, seconds: s }) {
          const [, before, unit] = /^(.*) (\w+)$/.exec(seconds(s)); // on a phone the unit is short
          row.className = 'over'; num.textContent = whole(n); state.replaceChildren(`not there, ${before} `, h('span', { class: 'bf-full' }, unit), h('span', { class: 'bf-tiny' }, unit[0] === 's' ? 's' : 'min'));
        },
        rushing(n) { num.textContent = whole(n); state.textContent = 'skipping ahead'; },
        found({ number }) { row.className = 'found'; num.textContent = whole(number); state.textContent = 'found'; },
        held({ done }) { row.className = 'over'; num.textContent = done ? million(done) : ''; state.textContent = 'not there'; },
      };
    },
    broken({ guess, number, seconds: s, how, kind, skipped }, others) {
      const said = s < 0.0005 ? 'Broken at once.' : `Broken in ${seconds(s)}.`;
      keep(); result.textContent = said; card.dataset.result = 'broken';
      const on = /^number ([\d,]+) on (.+)$/.exec(how); // in round 2 its place on the list is the number of the guess
      fill(text, kind === 'count' ? `Guess number ${whole(number)}, found by ${how}.${skipped ? ' It always counts in the same order, so you did not have to wait.' : ''}` : on ? `Guess number ${whole(number)}. ${on[1] === whole(number) ? `That is its place on ${on[2]}` : `Its place on ${on[2]} is ${on[1]}`}.` : `Guess number ${whole(number)}: ${spelled(how)}.`);
      fill(more, `The same password opens ${others} more doors.`);
      table.replaceChildren(); next.textContent = 'Try another';
      speak(said, `The password ${[...guess].map((c) => SPOKEN[c] ?? c).join('').slice(0, 40)}.`, text.textContent, more.textContent, 'Press Enter to try another one.');
      focus(next);
    },
    held({ done, seconds: s, needs }, { learned }) {
      keep(); result.textContent = 'It held.'; card.dataset.result = 'held';
      // on a very slow machine the time can be over before the first guess is counted
      fill(text, `${done ? `${about(done)} guesses in ${seconds(s)}, and yours was not one of them. ` : ''}${needs < Infinity ? `Counting up to yours takes ${span(Math.log10(needs))}.` : 'It counts with the 95 characters of a keyboard. Yours has another one, so it never gets there.'}`);
      fill(more, learned); table.replaceChildren(); next.textContent = 'Next round';
      speak('It held.', text.textContent, learned, 'Press Enter for the next round.');
      focus(next);
    },
    end({ done, seconds: s }, { rows, random }) {
      keep(); result.textContent = 'It held all five.'; card.dataset.result = 'held';
      fill(text, `${about(done)} guesses in ${seconds(s)} did not find it either. With ${random} it would stand this long:`);
      fill(more, 'If you made it up yourself, it falls sooner.');
      const cell = (role, value, k = '') => h('span', { role, class: k }, value);
      table.replaceChildren(h('div', { role: 'table', 'aria-label': 'Time until this password is broken' },
        h('div', { role: 'row' }, cell('columnheader', h('span', { class: 'sr' }, 'Guessed by')), cell('columnheader', 'Fast hash (NTLM)'), cell('columnheader', 'Slow hash (bcrypt)')),
        ...rows.map((r) => h('div', { role: 'row' }, cell('rowheader', r.who), cell('cell', r.fast), cell('cell', r.slow)))));
      next.textContent = 'Play again';
      speak('It held all five rounds.', text.textContent, ...rows.map((r) => `${r.who}: ${r.fast} with a fast hash, ${r.slow} with a slow one.`), more.textContent);
      focus(next);
    },
    spoken: () => spoken,
    destroy() { way?.cancel(); card.remove(); note.remove(); },
  };
}
