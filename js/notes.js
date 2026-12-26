// The page's notebook: what a visitor does, written down as a security tool does it, for js/sections/report.js.
// Only in the memory of this tab: nothing is stored or sent. No handler reads the layout.
// To add a line: dispatchEvent(new CustomEvent('note', { detail: { kind: 'coin.turn' } }))

// lines: { n, t, kind, data }, oldest first. count: by kind
export const book = { lines: [], total: 0, count: {}, ear: null };
let last = 0;

export function note(kind, data = {}, t = Date.now()) {
  const { lines, count } = book, line = { n: ++book.total, t: last = Math.max(last, t), kind, data };
  count[kind] = (count[kind] || 0) + 1;
  if (lines.push(line) > 6000) { // full: a thousand of the dullest go
    let go = 1000;
    book.lines = lines.filter((l, i) => !i || !go || !/pointer.move|scroll|key/.test(l.kind) || !go--);
    book.lines.splice(1, go);
  }
  book.ear?.(line);
}

const on = (type, fn) => addEventListener(type, fn, { passive: true, capture: true });
const at = (e) => ({ x: e.clientX | 0, y: e.clientY | 0 });
const url = (s) => { try { return new URL(s); } catch { return {}; } };
const { host, pathname, hash } = location, clock = performance, [visit] = clock.getEntriesByType('navigation');
const born = clock.timeOrigin + (visit?.activationStart || 0), from = url(document.referrer).host;
note('page.open', { from: from === host ? 'this_site' : from || 'none', by: visit?.type, at: pathname + hash }, born);

// what this page fetched
const got = (r) => { const u = url(r.name); if (u.host) note('net.request', { to: u.host, file: u.pathname }, clock.timeOrigin + r.responseEnd); };
clock.getEntriesByType('resource').forEach(got);
new PerformanceObserver((l) => l.getEntries().forEach(got)).observe({ type: 'resource' });

// hands. Which key it was is nobody's business.
let moved = 0;
on('pointermove', (e) => { if (e.timeStamp - moved > 90) { moved = e.timeStamp; note('pointer.move', at(e)); } });
on('pointerdown', (e) => note('pointer.down', { by: e.pointerType, ...at(e) }));
on('contextmenu', (e) => { if (e.pointerType !== 'touch') note('pointer.menu', at(e)); });
on('keydown', (e) => { if (!e.repeat) note('key.down', { key: 'not_recorded' }); });
on('copy', () => note('text.copy', { text: 'not_recorded' }));
on('click', (e) => {
  const b = e.target.closest?.('a, button');
  if (!b) return;
  if (b.protocol === 'mailto:') note('mail.open');
  else if (b.host && b.host !== host) note('link.open', { to: b.host });
  else note('click', { on: (b.ariaLabel || b.dataset.toy || b.textContent).trim().slice(0, 32) });
});
on('change', ({ target: b }) => { if (/radio|range/.test(b.type)) note('input.change', { name: b.name || b.parentNode.textContent.trim(), value: b.value }); });

// this tab, and what opens in it
let left = document.hidden && born;
if (left) note('tab.hidden', { to: 'background' }, born);
on('visibilitychange', () => {
  if (document.hidden) { left = Date.now(); note('tab.hidden', { to: 'unknown' }); }
  else if (left) { note('tab.visible', { seconds_away: (Date.now() - left) / 1e3 }); left = 0; }
});
const resume = () => location.hash === '#resume' && note('resume.open');
resume();
on('hashchange', resume);
on('close', (e) => { if (e.target.id === 'sheet') note('resume.close'); });
on('stagechange', () => { if (document.querySelector('.staged')) note('game.open', { game: location.hash.slice(1) }); });
on('toyclosed', (e) => note('game.close', { game: e.detail.id }));
on('flagfound', (e) => note('flag.found', e.detail));
on('note', ({ detail: { kind, ...data } }) => note(kind, data));

// where they are
const watch = (els, fn, rootMargin, threshold) => { for (const el of document.querySelectorAll(els)) new IntersectionObserver((es) => fn(es.pop()), { root: document, rootMargin, threshold }).observe(el); };
watch('main > section', (e) => { if (e.isIntersecting) note('section.enter', { name: e.target.id }); }, '-50% 0px');
watch('main', ({ boundingClientRect: { top, height } }) => { if (top < 0) note('scroll', { y: -top | 0, of: height | 0 }); }, '0px 0px 999999px', [...Array(200)].map((_, i) => i / 200));
