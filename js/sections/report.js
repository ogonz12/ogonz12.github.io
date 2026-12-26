// "This page took notes on you." The raw notes are the wall, the report is the sheet of paper on top of it.
//
// The report is written when the sheet is about to come into sight, and again when somebody comes back to it from another
// tab, a game or the résumé. While it is being read it stays as it is. Only its last line may turn over: when the red window
// in the city is dealt with while the sheet is on the screen.
import { h, reduced, root } from '../core.js';
import { book, note } from '../notes.js';
import { look } from '../report/see.js';
import { write } from '../report/write.js';
import { sheetOf } from '../report/sheet.js';
import { wallOf, wide } from '../report/wall.js';
import { counterOf } from '../report/count.js';
import { proofs } from '../report/proof.js';
import { streamOf, perform } from '../report/show.js';
import { textOf, printOf } from '../report/paper.js';

export default async function mount(section) {
  const $ = (q) => section.querySelector(q), sheet = $('.r-sheet'), rows = new WeakMap();
  await look(note);

  let state = reduced() ? 'shown' : 'waiting'; // waiting: only the log is there. showing: the sheet is being made out of it
  let report = [], lines = [], stream = null, moment = null, near = false, tall = 0, written = 0;
  const proof = proofs(section, sheet, rows), take = takeaway(() => [report, lines]);

  /* ---------- the number in the headline ---------- */

  const count = counterOf($('.r-count'), book.total);
  new IntersectionObserver((es, io) => { if (es.pop().isIntersecting) { io.disconnect(); count.run(book.total); } }, { rootMargin: '0px 0px -10% 0px', threshold: 0.3 }).observe($('.d1'));
  const wall = wallOf($('.r-wall'), count.set);

  /* ---------- the report ---------- */

  // Whatever changes in here, somebody who is already below the section does not see the page jump.
  function steady(change) {
    const end = () => section.getBoundingClientRect().bottom, was = end(), anchor = root.style.overflowAnchor;
    root.style.overflowAnchor = 'none'; // the browser would correct as well, and twice is too far
    change();
    const by = end() - was;
    if (was < innerHeight && Math.abs(by) > 0.5) scrollBy({ top: by, behavior: 'instant' });
    root.style.overflowAnchor = anchor;
  }
  function rewrite() {
    written = Date.now();
    lines = book.lines.slice();
    report = write(lines, book.count);
    count.say(book.total);
    return sheetOf(report, lines, rows);
  }
  function compose() {
    const places = () => [...sheet.querySelectorAll('.r-say, .r-take button')], had = places().indexOf(document.activeElement);
    if (state === 'waiting') tall = 0;
    steady(() => {
      proof.clear();
      sheet.replaceChildren(...rewrite());
      $('[data-part="where"]').append(take);
      if (state === 'waiting') stream = streamOf(sheet, lines);
      if (state === 'shown' || !wide.matches) example(false);
      sheet.style.minHeight = `${tall}px`;
      sheet.style.minHeight = `${tall = sheet.offsetHeight}px`; // once somebody has seen it, it does not get shorter again
    });
    if (had >= 0) places()[had]?.focus({ preventScroll: true }); // somebody was on a sentence, and it is a new one now
  }

  // One sentence shows what is behind it without being asked, so that everybody sees what the others can do.
  function example(move) {
    const said = [...sheet.querySelectorAll('.r-happened')], few = (row) => rows.get(row).s.evidence.length;
    const free = said.filter((row) => (wide.matches ? proof.free(row) : few(row) < 3)); // short enough for a phone
    const seen = free.filter((row) => row.getBoundingClientRect().bottom < innerHeight - 30), worth = (row) => rows.get(row).s.weight + (wide.matches && few(row) > 1 && few(row) < 7 ? 3 : 0);
    const [best] = (seen.length ? seen : free).sort((a, b) => worth(b) - worth(a));
    proof.rest(best ?? (wide.matches ? $('.r-seen') : said.at(-1)), move);
  }

  /* ---------- when ---------- */

  function settle() {
    state = 'shown';
    stream?.el.remove();
    stream = null;
    sheet.classList.remove('r-wait');
  }
  async function show() {
    if (state !== 'waiting') return;
    if (Date.now() - written > 5000) compose(); // they took their time to come down here
    state = 'showing';
    try { await perform({ sheet, stream, now: wall.now, behind: (row) => { const r = rows.get(row); return r && r.lines[r.s.evidence[0]]; } }); } catch (err) { console.error('report', err); }
    settle();
    if (wide.matches || !proof.showing()) example(wide.matches);
  }
  if (state === 'waiting') sheet.classList.add('r-wait');
  compose();

  // From above it is written well before it is seen. From below, where the email address is, just before.
  new IntersectionObserver((es) => {
    const { isIntersecting, boundingClientRect: { top } } = es.pop();
    near = isIntersecting;
    if (!near || state === 'showing') return;
    if (top < 0) settle(); // they come from below: it is simply there
    tall = 0;
    compose();
  }, { rootMargin: '20px 0px 30%' }).observe(sheet);
  new IntersectionObserver((es) => { if (es.pop().isIntersecting) moment ??= show(); }, { rootMargin: '0px 0px -50% 0px' }).observe(sheet);
  sheet.addEventListener('focusin', () => { if (state === 'waiting') { settle(); example(false); } }, true); // somebody came by keyboard. js/report/proof.js opens their sentence after this

  const back = () => { if (near && state !== 'showing' && !document.hidden && !root.classList.contains('staged')) compose(); };
  document.addEventListener('visibilitychange', back);
  addEventListener('stagechange', back);
  document.getElementById('sheet')?.addEventListener('close', back);

  // The lines behind a sentence start at the text margin of the page. With another width, what was measured is wrong.
  let width = sheet.offsetWidth, room = 0;
  const sizes = new ResizeObserver(() => {
    const now = sheet.offsetLeft - $('.lead').offsetLeft;
    if (now !== room) section.style.setProperty('--free', `${room = now}px`);
    if (sheet.offsetWidth === width) return;
    width = sheet.offsetWidth;
    tall = 0;
    sheet.style.minHeight = '';
  });
  sizes.observe(sheet);
  sizes.observe(section);
  wide.addEventListener('change', () => { if (state === 'shown') example(false); }); // js/report/proof.js has closed everything before this

  /* ---------- the one exception: the last line ---------- */

  // The red window can be pressed in the city, and right under the sheet as well. And for somebody who starts down here, the
  // city wakes up later than this. What is on the screen stays as it was read, the rest is written anew, and the last line turns over.
  addEventListener('note', async ({ detail }) => {
    if (detail?.kind !== 'city.found' && detail?.kind !== 'city.count') return;
    await moment; // somebody may be down there before it is over
    if (near && state === 'waiting') return compose();
    if (!near || state !== 'shown') return;
    const inSight = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }, end = $('.r-end');
    const next = rewrite(), last = next.at(-1), name = (el) => el.dataset.part ?? el.classList[1] ?? el.className, shown = proof.showing();
    steady(() => {
      if (shown && !inSight(shown)) proof.clear();
      for (const el of [...sheet.children].slice(0, -1)) {
        const twin = !inSight(el) && next.find((n) => name(n) === name(el));
        if (!twin) continue;
        if (el.contains(take)) twin.append(take);
        el.replaceWith(twin);
      }
      if (wide.matches && !proof.showing()) example(false);
      sheet.style.minHeight = `${sheet.offsetHeight}px`; // the last line gets shorter, and what is under the sheet stays where it is
    });
    if (inSight(end) && !reduced()) await end.animate([{ transform: 'none', opacity: 1 }, { transform: 'perspective(900px) rotateX(-70deg)', opacity: 0 }], { duration: 200, easing: 'ease-in' }).finished;
    if (!end.isConnected) return; // written anew in the meantime
    if (end.contains(proof.showing())) example(false);
    end.replaceWith(last);
    if (!reduced()) last.animate([{ transform: 'perspective(900px) rotateX(70deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  });

  return { compose, show };
}

/* ---------- to take away ---------- */

// what(): the report that is on the sheet, and its lines
function takeaway(what) {
  const status = h('span', { class: 'sr', role: 'status' }), box = h('textarea', { class: 'r-plain', readonly: true, hidden: true, rows: 7, 'aria-label': 'The report as plain text' });
  const copy = h('button', { class: 'btn', type: 'button' }, 'Copy as text');
  let copied = 0;
  copy.addEventListener('click', async () => {
    const words = textOf(...what());
    let ok = true;
    try { await navigator.clipboard.writeText(words); } catch { // not allowed here: put it where they can take it themselves
      ok = false;
      box.value = words;
      box.hidden = false;
      box.select();
    }
    copy.textContent = ok ? 'Copied' : 'Selected';
    status.textContent = ok ? 'Copied' : 'The report is selected. Press copy.';
    clearTimeout(copied);
    copied = setTimeout(() => { copy.textContent = 'Copy as text'; status.textContent = ''; }, 2200);
  });
  // a frame may not print
  const paper = window.self === window.top && h('button', { class: 'btn ghost r-print', type: 'button', onclick: () => { printOf(...what()); print(); } }, 'Print or save as PDF');
  return h('div', { class: 'r-take' }, h('div', { class: 'row' }, copy, paper), box, status);
}
