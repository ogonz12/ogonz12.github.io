// The raw log. Only the lines that are on screen exist. New ones come in at most five times a second, and while nothing
// happens, or nobody can see it, nothing runs.
import { h, reduced, root } from '../core.js';
import { book } from '../notes.js';
import { lineOf, put } from './sheet.js';

export const ROW = 22, wide = matchMedia('(min-width: 1100px)'); // both as in css/report.css
const PITCH = 600; // from one column to the next

// told(total): called when new lines have come in
export function wallOf(el, told) {
  const now = h('div', { class: 'r-col r-now' }), view = h('div', { class: 'r-view' }, now);
  let rows = [], timer = 0, shown = 0, seen = false, on = false;
  el.append(view);

  // The newest lines are in the first column of the page. What came before stands in the others, and does not change.
  // On a wide page there is none where the sheet lies.
  function build() {
    const { clientWidth: W, clientHeight: H } = view, n = Math.ceil(H / ROW) + 3, x = now.offsetLeft, { lines } = book;
    if (!H) return;
    const column = (from) => Array.from({ length: n }, (_, i) => lineOf(lines[from + i]));
    let from = lines.length - n;
    now.replaceChildren(...(rows = column(from)));
    shown = book.total;
    const others = [];
    for (let c = wide.matches ? 2 : 1; x + c * PITCH < W; c++) others.push(h('div', { class: 'r-col', style: { left: `${x + c * PITCH}px` } }, column(from -= n)));
    for (let c = 1; x - (c - 1) * PITCH > 0; c++) others.push(h('div', { class: 'r-col', style: { left: `${x - c * PITCH}px` } }, column(from -= n)));
    view.replaceChildren(...others, now);
  }

  function flush() {
    timer = 0;
    const fresh = Math.min(book.total - shown, rows.length);
    if (!on || !fresh) return;
    for (const line of book.lines.slice(-fresh)) { const row = put(rows.shift(), line); now.append(row); rows.push(row); }
    shown = book.total;
    if (!reduced()) now.animate([{ transform: `translateY(${Math.min(fresh, 3) * ROW}px)` }, { transform: 'none' }], { duration: 190, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    told(shown);
  }
  const soon = () => { timer ||= setTimeout(flush, 200); };

  function sync() {
    const want = seen && !document.hidden && !root.classList.contains('staged') && !document.querySelector('dialog[open]');
    if (want === on) return;
    on = want;
    book.ear = on ? soon : null;
    if (on) { build(); soon(); }
  }
  new IntersectionObserver((es) => { seen = es.pop().isIntersecting; sync(); }).observe(el);
  let size = '';
  new ResizeObserver(() => { const now = `${view.clientWidth} ${view.clientHeight}`; if (now !== size) { size = now; if (on) build(); } }).observe(view);
  document.addEventListener('visibilitychange', sync);
  addEventListener('stagechange', sync);
  for (const d of document.querySelectorAll('dialog')) new MutationObserver(sync).observe(d, { attributeFilter: ['open'] });
  return { view, now };
}
