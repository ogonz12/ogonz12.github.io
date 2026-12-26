// Wires the page together: nav, sections, the shelf of games, the résumé sheet, addresses.
import { root, h, clamp, goOnFrom, hold, reduced, whenNear } from './core.js';
import { TOYS } from './toys/index.js';
import { openToy, closeToy } from './stage.js';

const $ = (id) => document.getElementById(id);
root.dataset.on = 'true';
const late = root.classList.contains('lost');
if (late) { // the page had gone back to plain text by now: whoever is reading stays where they are
  const here = [...document.querySelectorAll('main > section')].find((s) => s.getBoundingClientRect().bottom > innerHeight * 0.4), top = () => here?.getBoundingClientRect().top || 0, was = top();
  root.style.overflowAnchor = 'none';
  $('resume')?.remove();
  queueMicrotask(() => { scrollBy({ top: top() - was, behavior: 'instant' }); root.style.overflowAnchor = ''; }); // once this file is through
}
root.classList.remove('lost');
root.classList.add('js');

// Safari on a Mac counts the zoom of the page twice in letters that are measured in the width of the window. --z takes it out
// again. Both lengths are read from an element that is not shown: that needs no layout. Without a zoom like that nothing is
// written, because the browser would have to go through the styles of the whole page.
const probe = document.createElement('i');
probe.style.cssText = 'display:none;font-size:10vw;text-indent:10vw';
let z = '1.000';
function zoom() {
  root.append(probe);
  const c = getComputedStyle(probe), now = (parseFloat(c.fontSize) / parseFloat(c.textIndent) || 1).toFixed(3);
  probe.remove();
  if (now !== z) root.style.setProperty('--z', z = now);
}
zoom();
addEventListener('resize', zoom);

/* ---------- opening statement: words light up as they are read ---------- */

const say = document.querySelector('.say');
let words = 0;

function splitSay() {
  if (reduced()) return;
  const wrap = (node) => {
    for (const kid of [...node.childNodes]) {
      if (kid.nodeType !== 3) { wrap(kid); continue; }
      const out = document.createDocumentFragment();
      for (const part of kid.textContent.split(/(\s+)/)) {
        if (!part.trim()) { out.append(part); continue; }
        const s = h('span', {}, part);
        s.style.setProperty('--i', words++);
        out.append(s);
      }
      kid.replaceWith(out);
    }
  };
  wrap(say);
  say.classList.add('live');
}

/* ---------- the shelf ---------- */

const GO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10-6.8c.6-.4.6-1.2 0-1.6l-10-6.8c-.7-.5-1.6 0-1.6.8z"/></svg>';
$('shelf').append(...TOYS.map((toy) =>
  h('button', { class: 'toy-card', type: 'button', 'data-toy': toy.id, onclick: () => go(toy.id) },
    // 60vw on a phone is less than the card is wide: its screen is so fine that nobody sees the difference, and it loads half as much.
    // The first card is a tall one, so its picture is drawn wider than the card.
    h('picture', { class: 'toy-pic' },
      h('source', { type: 'image/avif', srcset: `img/toys/${toy.id}-small.avif 800w, img/toys/${toy.id}.avif 1600w`, sizes: `(max-width: 900px) 60vw, ${toy === TOYS[0] ? 1080 : 720}px` }),
      h('img', { class: 'toy-poster', src: `img/toys/${toy.id}.jpg`, alt: '', loading: 'lazy', decoding: 'async', width: 1600, height: 1200, onerror: (e) => e.target.remove() })),
    h('span', { class: 'toy-text' }, h('span', { class: 'd3' }, toy.name), h('span', { class: 'blurb' }, toy.blurb), h('span', { class: 'toy-go', html: GO })))));

// Whoever rests the mouse on a card is about to open it, so its files come now. Not for a finger, and not for a mouse that only passes.
for (const card of $('shelf').querySelectorAll('.toy-card')) {
  let rest = 0;
  card.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') rest = setTimeout(() => import(`./toys/${card.dataset.toy}.js`).catch(() => {}), 90); });
  card.addEventListener('pointerleave', () => clearTimeout(rest));
}

/* ---------- résumé sheet ---------- */

const sheet = $('sheet');
function resumeText() {
  const out = [];
  const walk = (el) => {
    for (const n of el.children) {
      const s = n.textContent.replace(/\s+/g, ' ').trim(); // not innerText: a phone hides the dot between the addresses
      if (n.matches('header, section, ul')) walk(n);
      else if (n.matches('h3')) out.push('', s.toUpperCase());
      else if (n.matches('h4')) out.push('', [...n.children].map((c) => c.innerText.trim()).join(' | '));
      else if (n.matches('li')) out.push('- ' + s);
      else out.push(s);
    }
  };
  walk($('cv'));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
const copyBtn = $('sheet-copy');
let copied = 0;
copyBtn.addEventListener('click', async () => {
  let ok = true;
  try { await navigator.clipboard.writeText(resumeText()); } catch {
    ok = false;
    getSelection().selectAllChildren($('cv')); // copying was refused: leave it selected instead
  }
  copyBtn.style.minWidth = getComputedStyle(copyBtn).width; // the buttons next to it stay where they are
  copyBtn.textContent = ok ? 'Copied' : 'Selected';
  $('sheet-said').textContent = ok ? 'Copied' : 'The text is selected. Press copy.';
  clearTimeout(copied);
  copied = setTimeout(() => { copyBtn.textContent = 'Copy as text'; copyBtn.style.minWidth = $('sheet-said').textContent = ''; }, 2200);
});
$('sheet-x').addEventListener('click', () => sheet.close());
// On the screen a name stays on one line. On paper the spaces in it are plain ones, because a program that reads a PDF looks for those.
addEventListener('beforeprint', () => {
  const text = document.createTreeWalker($('cv'), NodeFilter.SHOW_TEXT);
  while (text.nextNode()) for (let i; (i = text.currentNode.data.indexOf('\u00a0')) >= 0;) text.currentNode.replaceData(i, 1, ' ');
});
// The typeface for paper has to be here before somebody prints: it comes with the résumé, or with the first half of Ctrl+P.
const ink = () => { for (const cut of ['400', '660', '660 expanded']) document.fonts?.load(`${cut} 16px Paper`).catch(() => {}); };
addEventListener('keydown', (e) => { if (e.key === 'Control' || e.key === 'Meta') ink(); });
if (window.self === window.top) { $('sheet-print').hidden = false; $('sheet-print').addEventListener('click', () => print()); } // frames may not print
// A press beside the paper closes it. Not one that began in the text: whoever marks a line and goes too far wants to keep it.
// Nor the second half of a double click: the first has opened the paper under it, or closed it over the button that opens it.
let began = null, last = null, second = false; // last: the press before this one. A key has no place, so nothing is the second press after it
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, (e) => { second = !!last && e.timeStamp - last.timeStamp < 500 && Math.hypot(e.clientX - last.clientX, e.clientY - last.clientY) < 40; last = e; }, { passive: true, capture: true });
const twice = () => second && performance.now() - last.timeStamp < 500;
sheet.addEventListener('pointerdown', (e) => { began = e.target; });
sheet.addEventListener('click', (e) => { if (e.target === sheet && began === sheet && !twice()) sheet.close(); });
let sent = false; // the address closed it, not the visitor. That event comes a frame later, and by then Forward may have brought the address back
sheet.addEventListener('close', () => {
  setTimeout(() => { if (!sheet.open) hold('held', false); }, 200); // once it has faded
  if (!sent && location.hash === '#resume') leave();
  sent = false;
});

/* ---------- addresses: #resume opens the sheet, #shell (and so on) opens a game ---------- */

// What is opened from the page gets its own step in the browser's history, and closing it takes that step back. So the back
// button never has to be pressed twice. What came with the address had no such step.
function go(id) {
  try {
    history.scrollRestoration = 'manual'; // the page behind stays where it is, so closing brings no old place back
    history.pushState({ over: true }, '', `#${id}`);
    history.scrollRestoration = 'auto';
  } catch { location.hash = id; return; } // sandboxed
  dispatchEvent(new HashChangeEvent('hashchange')); // which a browser only sends for its own steps
}
function leave() {
  try { if (history.state?.over) history.back(); else history.replaceState(null, '', '#'); } catch { /* sandboxed: harmless */ }
}
function route() {
  const id = location.hash.slice(1);
  if (id === 'resume' && !sheet.open) {
    hold('held', true); sheet.showModal(); sheet.scrollTop = 0;
    if ($('sheet-print').offsetWidth) ink();
    $('sheet-bar').focus({ preventScroll: true }); // not on the first button: Space and the arrows are to move the paper
  } else if (id !== 'resume' && sheet.open) { sent = true; sheet.close(); }
  const toy = TOYS.find((x) => x.id === id);
  if (toy) openToy(id, document.querySelector(`.toy-card[data-toy="${id}"]`));
  else closeToy();
  // Nothing in front any more: whoever leaves now and comes back later is to find the place again.
  if (!toy && id !== 'resume') setTimeout(() => { try { if (!history.state?.over) history.scrollRestoration = 'auto'; } catch { /* sandboxed */ } }, 600);
}
addEventListener('hashchange', route);
addEventListener('toyclosed', (e) => { if (location.hash === '#' + e.detail.id) leave(); });

/* ---------- jumps: a short way is scrolled, a long one is a cut. Both stay on their target while the sections around it
   finish loading, until the visitor moves ---------- */

let jump = 0, aim = null; // aim: the section that is held in its place right now
const letGo = () => { jump++; aim = null; root.style.overflowAnchor = ''; };
for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(ev, letGo, { passive: true, capture: true });
// Back and Forward: the browser knows the place, so nothing holds on to the last one. And it is a cut, because a flight ends where a section
// starts on the way. A link on the page sends this event as well, with the address of the section it leads to.
addEventListener('popstate', () => {
  if (aim && location.hash === '#' + aim.id) return;
  letGo();
  root.style.scrollBehavior = 'auto';
  setTimeout(() => { root.style.scrollBehavior = ''; }, 300);
});
function land(el, there = false) {
  const mine = ++jump;
  let y = scrollY, still = 0, grown;
  aim = el;
  root.style.overflowAnchor = 'none'; // the browser would correct as well, and twice is too far
  setTimeout(() => { if (mine === jump) letGo(); }, 12000);
  const align = () => {
    if (mine !== jump) return grown?.disconnect();
    const off = el.getBoundingClientRect().top - parseFloat(getComputedStyle(root).scrollPaddingTop) - parseFloat(getComputedStyle(el).scrollMarginTop);
    if (Math.abs(off) > 2 && (off < 0 || root.scrollHeight - innerHeight - scrollY > 1)) el.scrollIntoView({ behavior: 'instant', block: 'start' });
  };
  const look = () => {
    if (mine !== jump) return;
    still = scrollY === y ? still + 1 : 0;
    y = scrollY;
    if (still < 5 && !there) return requestAnimationFrame(look);
    align(); // the scroll has ended; from here on only a change in the page's height can move the target
    grown = new ResizeObserver(align);
    grown.observe(document.querySelector('main'));
  };
  there ? look() : requestAnimationFrame(look);
}
// The screen takes the colour of the section that was asked for and opens again on it. Nothing flies past, and nothing on
// the way has to start.
const cover = h('div', { class: 'cover', 'aria-hidden': 'true' });
document.body.append(cover);
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
async function cut(el) {
  const mine = ++jump, up = Promise.race([start(el.id), wait(700)]);
  if (!reduced()) {
    cover.style.background = getComputedStyle(el).backgroundColor;
    cover.classList.add('on');
    await wait(170);
  }
  if (mine === jump) {
    el.scrollIntoView({ behavior: 'instant', block: 'start' });
    land(el, true);
    await up;
    await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)));
  }
  cover.classList.remove('on');
}
const section = (id) => { const el = id ? $(id) : null; return el?.matches('main > section') ? el : null; };
addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#"]'), el = a && section(a.hash.slice(1)), other = e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
  if (a?.hash === '#resume' && !other) { e.preventDefault(); return twice() || go('resume'); }
  if (!el) return;
  if (other || Math.abs(el.getBoundingClientRect().top) < innerHeight * 2.5) return land(el);
  e.preventDefault();
  try { history.pushState(null, '', a.hash); } catch { /* sandboxed: harmless */ }
  goOnFrom(el);
  cut(el);
});

/* ---------- nav: current section and menu ---------- */

const nav = $('nav');
const links = [...document.querySelectorAll('#nav-links a')];
const menu = $('nav-menu');
const setMenu = (on) => { nav.classList.toggle('open', on); menu.setAttribute('aria-expanded', on); };
menu.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
$('nav-links').addEventListener('click', () => setMenu(false));
let beside = false; // a tap beside the open menu closes it, and does nothing to what lies under the finger
addEventListener('pointerdown', (e) => { beside = nav.classList.contains('open') && menu.offsetWidth > 0 && !nav.contains(e.target); if (beside) setMenu(false); }); // a tablet turned on its side has no menu any more
addEventListener('click', (e) => { if (beside && e.detail) { e.preventDefault(); e.stopPropagation(); } beside = false; }, true);
nav.addEventListener('focusout', (e) => { if (e.relatedTarget && !nav.contains(e.relatedTarget)) setMenu(false); }); // Tab has left it
addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); menu.focus(); } });

// The menu shows where on the page you are. A few sections have no link of their own and count to the one before.
const parts = [...document.querySelectorAll('main > section[id]')].reverse();

function tick() {
  const mid = innerHeight * 0.4, at = (parts.find((s) => s.getBoundingClientRect().top <= mid) || $('city')).id;
  const here = at === 'about' || at === 'queue' ? 'two-sides' : at === 'report' ? 'play' : at;
  for (const l of links) l.getAttribute('href') === '#' + here ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current');

  if (words) {
    const r = say.getBoundingClientRect();
    if (r.bottom < -200 || r.top > innerHeight + 200) return;
    const low = innerHeight * 0.86, rest = r.top - say.closest('section').getBoundingClientRect().top; // all of it is lit once the section fills the window
    say.style.setProperty('--p', (clamp((low - r.top) / Math.min(r.height + innerHeight * 0.1, low - rest)) * (words + 3)).toFixed(2));
  }
}
let queued = false;
const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; tick(); }); } };
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);

/* ---------- the place on the page: whoever turns the phone or pulls at the window goes on where they were. Browsers keep the
   number of pixels from the top instead, and once the text wraps in another way that is somewhere else ---------- */

const text = document.querySelector('main'); // its width, because behind a game the scroll bar is gone but its room is kept
let mark = null, wide = text.clientWidth, held = false, noted = 0, rest = 0, sized;
const eyes = () => innerHeight * 0.4;
// Where something lies on the page. Not where it is seen at this moment, because it may be on its way there.
const lies = (e) => { let top = 0; for (let n = e; n; n = n.offsetParent) top += n.offsetTop; return { top, height: e.offsetHeight }; };
// The words nearest to the height of the eyes, of two columns the headline or the wider one, then the section around them. Nothing that is
// pinned to the window or laid on top of something: that says little about the place.
function note() {
  const y = scrollY + eyes(), here = parts.find((s) => lies(s).top <= y);
  if (!here || scrollY < 8) return;
  const flows = (n) => { for (let e = n; e !== here; e = e.parentElement) if (!/static|relative/.test(getComputedStyle(e).position)) return false; return true; };
  const near = [...here.querySelectorAll('h2, h3, h4, p, li, dt, dd, figure, button, article')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).map((e) => {
    const { top, height } = lies(e), off = y < top ? y - top : Math.max(0, y - top - height);
    return { e, off, step: Math.round(Math.abs(off) / 40), part: clamp((y - top) / height), height, width: e.offsetWidth };
  }).filter((m) => m.height && m.width && m.step < innerHeight / 100);
  const words = near.filter((m) => !near.some((n) => n !== m && n.step <= m.step && m.e.contains(n.e))).sort((a, b) => a.step - b.step || b.e.matches('h2') - a.e.matches('h2') || b.width - a.width);
  const { top, height } = lies(here);
  mark = [...words.filter(({ e }) => flows(e)).slice(0, 5), { e: here, off: 0, part: (y - top) / height }];
}
function keep() {
  const at = !aim && mark?.find(({ e }) => e.isConnected && e.offsetHeight);
  if (!at) return;
  const { top, height } = lies(at.e), off = top + height * at.part + at.off - eyes() - scrollY;
  if (Math.abs(off) > 1) scrollBy({ top: off, behavior: 'instant' });
}
const free = () => { held = false; sized?.disconnect(); };
function changed() {
  if (text.clientWidth === wide) return false; // on a phone, only the bar of the browser came or went
  wide = text.clientWidth;
  held = true;
  sized?.disconnect();
  // The newest observer is asked last, when the sections have laid themselves out. It stays until the page has stopped changing.
  sized = new ResizeObserver(() => { keep(); clearTimeout(rest); rest = setTimeout(free, 500); });
  sized.observe(text);
  return true;
}
addEventListener('resize', changed);
addEventListener('scroll', () => {
  if (held) return keep();
  if (mark && changed()) return; // Safari moves a page that got shorter before it says that the window has changed
  mark = null;
  clearTimeout(noted);
  noted = setTimeout(note, 200);
}, { passive: true });
for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(ev, free, { passive: true, capture: true });

/* ---------- start ---------- */

splitSay();
tick();

// A section starts when it comes near, or earlier, when the browser has a moment to spare.
const LIVE = ['city', 'two-sides', 'queue', 'history', 'coins', 'labs', 'report', 'contact'].filter($), started = new Map();
// If one cannot start, its plain text is there to read. The same if its styles did not arrive: it would draw itself in a size nobody has set.
function styled(id) {
  const css = document.querySelector(`link[rel="stylesheet"][href="css/${id}.css"]`);
  try { return !css || css.sheet?.cssRules.length > 0; } catch { return true; } // in a sandbox nobody may look
}
function start(id) {
  if (LIVE.includes(id) && !started.has(id)) started.set(id, (styled(id) ? import(`./sections/${id}.js`) : Promise.reject(new Error(`css/${id}.css is missing`))).then((m) => m.default($(id))).catch((err) => { $(id).classList.add('plain'); console.error(id, err); }));
  return started.get(id);
}
// What the visitor looks at first starts first, and alone: the hero, or the section in the address. The others wait until
// it runs smoothly, but not for anybody who scrolls on.
const spare = () => new Promise((go) => { window.requestIdleCallback ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 120); });
const asked = section(location.hash.slice(1)), first = !asked ? 'city' : LIVE.includes(asked.id) ? asked.id : null;
// The browser would fly to the section in the address, and start everything on the way.
if (asked && !late) { asked.scrollIntoView({ behavior: 'instant', block: 'start' }); land(asked, true); }
const calm = first ? start(first).then((made) => made?.calm) : Promise.resolve();
const scrolled = new Promise((go) => addEventListener('scroll', function look() {
  if (asked && Math.abs(asked.getBoundingClientRect().top) < innerHeight / 5) return; // only on the way to it, or kept in place
  removeEventListener('scroll', look);
  go();
}, { passive: true }));
for (const id of LIVE) if (id !== first) whenNear($(id), async () => { await Promise.race([calm, scrolled]); start(id); }, '90% 0px');
calm.then(async () => {
  for (const id of ['city', 'two-sides', 'queue', 'history', 'labs']) { await spare(); await start(id); }
  await spare();
  (1e4).toLocaleString('en-US'); // the first number with a comma makes the browser load its language data: better now than while somebody scrolls
});
route();

console.log('%cLooking where developers look. Worth it.%c\nT0d7bmljZV9jb25zb2xlfQ==', 'font: 600 15px sans-serif', 'font: 13px monospace');
