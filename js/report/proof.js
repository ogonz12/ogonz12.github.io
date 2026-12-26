// What is behind a sentence: its lines of the log, marked, with what stood around them.
// Wide pages show it next to the sentence, over the wall. Narrow ones open it under the sentence.
import { h, reduced } from '../core.js';
import { lineOf } from './sheet.js';
import { ROW, wide } from './wall.js';

const MOST = 6, NEAR = 2; // lines shown at most, and how many of their neighbours
const DAWN = 600; // so far above the end of the section it is still night: see .r-desk::before in css/report.css

function fill(el, { evidence }, lines) {
  const hits = evidence.slice(0, evidence.length > MOST ? MOST - 1 : MOST), rest = evidence.length - hits.length, out = [], spots = [];
  const plain = (from, to) => { for (let i = Math.max(0, from); i < Math.min(to, lines.length); i++) out.push(lineOf(lines[i])); };
  const say = (text) => out.push(h('p', { class: 'r-line r-gap' }, ' '.repeat(17), text));
  plain(hits[0] - NEAR, hits[0]);
  hits.forEach((i, k) => {
    const gap = i - hits[k - 1] - 1;
    if (gap > NEAR + 1) say(`${gap.toLocaleString('en-US')} lines in between`);
    else if (gap > 0) plain(hits[k - 1] + 1, i);
    spots.push(out.length);
    out.push(lineOf(lines[i], 'r-hit'));
  });
  if (rest) say(`and ${rest.toLocaleString('en-US')} more like ${hits.length > 1 ? 'these' : 'this'}`);
  else plain(hits.at(-1) + 1, hits.at(-1) + 1 + NEAR);
  el.replaceChildren(...out);
  return spots;
}

// rows: which sentence is in which row, and the lines it was made from
export function proofs(section, sheet, rows) {
  const words = section.querySelector('.r-hint'), free = (row, k = NEAR) => row.getBoundingClientRect().top - k * ROW - 36 > words.getBoundingClientRect().bottom; // it does not touch the words on the left
  // read: opened on purpose, not only pointed at. over: it lies on the words on the left. home: the one that is open by itself
  let shown = null, read = false, over = false, home = null, shut = null, where = Infinity, timer = 0;
  const parts = (row) => [row.querySelector('.r-proof'), row.querySelector('.r-say')];
  const paint = () => section.classList.toggle('has-proof', !!shown);

  function open(row, move = true) {
    const [proof] = parts(row), { s, lines } = rows.get(row), spots = fill(proof, s, lines);
    proof.hidden = false;
    row.classList.add('on');
    if (!wide.matches) return;
    // One marked line stands level with its sentence: the first one, or a later one if the end would be below the screen.
    // The sentence that is open by itself leaves the words on the left alone.
    const top = row.getBoundingClientRect().top, fits = (k) => top + (proof.childElementCount - k) * ROW < innerHeight - 12;
    const k = row === home ? spots[0] : spots.find(fits) ?? spots.at(-1), from = s.evidence[0] < where ? -1 : 1; // older lines come from above, newer ones from below
    proof.style.setProperty('--k', k);
    proof.classList.toggle('r-cut', top + (proof.childElementCount - k) * ROW > section.getBoundingClientRect().bottom - DAWN); // where the morning begins there is no wall to be a part of
    section.classList.toggle('r-over', over = !free(row, k)); // the words on the left make way, but not for longer than it takes: see leave()
    where = s.evidence[0];
    if (move && !reduced()) proof.animate([{ transform: `translateY(${from * 30}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }
  function close(row) {
    const [proof, say] = parts(row);
    row.classList.remove('on');
    proof.hidden = true;
    proof.replaceChildren();
    say.setAttribute('aria-expanded', 'false');
    section.classList.remove('r-over');
    over = false;
  }
  // On a wide page one sentence at a time, and it stays until another one is pointed at
  function show(row, onPurpose = false, move = true) {
    clearTimeout(timer);
    if (row !== shown) {
      if (shown) close(shown);
      shown = row;
      if (row) open(row, move);
      paint();
    }
    read = !!row && (onPurpose || !wide.matches);
    if (!row) return;
    const [proof, say] = parts(row);
    say.setAttribute('aria-expanded', read);
    proof.toggleAttribute('inert', !read); // what is only pointed at is not read out
  }

  const leave = () => { if (over && wide.matches) show(home); };

  const rowAt = (e) => e.target.closest?.('.r-row');
  sheet.addEventListener('pointerover', (e) => {
    const row = wide.matches && e.pointerType === 'mouse' && rowAt(e);
    clearTimeout(timer);
    if (row !== shut) shut = null;
    if (row && row !== shown && row !== shut) timer = setTimeout(show, 60, row);
  });
  sheet.addEventListener('pointerleave', () => { clearTimeout(timer); shut = null; if (!read) timer = setTimeout(leave, 450); });
  section.addEventListener('pointerdown', (e) => { if (!sheet.contains(e.target)) leave(); });
  sheet.addEventListener('focusout', (e) => { if (e.relatedTarget && !sheet.contains(e.relatedTarget)) leave(); });
  sheet.addEventListener('focusin', (e) => { if (wide.matches && e.target.matches('.r-say:focus-visible') && rowAt(e) !== shown) show(rowAt(e)); });
  sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown && wide.matches) { shut = shown; show(null); } });
  sheet.addEventListener('click', (e) => {
    const row = e.target.closest('.r-say') && rowAt(e);
    if (!row) return;
    if (wide.matches) { if (row === shown && read) { shut = row; show(null); } else show(row, true); return; }
    if (row.classList.contains('on')) return close(row);
    open(row);
    const [proof, say] = parts(row);
    say.setAttribute('aria-expanded', 'true');
    if (reduced()) return;
    // everything below makes room: it is there at once and only looks as if it moved
    const far = proof.offsetHeight + 16, later = [...sheet.querySelectorAll('.r-row, .r-part h4, .r-take, .r-end')].filter((el) => row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !el.parentNode.closest('.r-end'));
    proof.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    for (const el of later) el.animate([{ transform: `translateY(${-far}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  });

  function clear() {
    clearTimeout(timer);
    for (const row of sheet.querySelectorAll('.r-row.on')) close(row);
    shown = home = shut = null;
    read = false;
    where = Infinity;
    paint();
  }
  wide.addEventListener('change', clear);
  return { clear, free, rest(row, move) { home = row; show(row, false, move); }, showing: () => shown };
}
