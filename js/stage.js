// The full-screen stage that toys open into.
import { goOnFrom, h, hold, reduced, store } from './core.js';
import { TOYS } from './toys/index.js';

let open = null; // { toy, api, el, card }
let actx = null, kind = 'auto', rest = 0, seen = [0, 0];

// Is some of it between these two heights of the screen?
const over = (n, from = 0, to = innerHeight) => { const r = n.getBoundingClientRect(); return r.bottom > from && r.top < to; };

// Scenes on the page underneath stop drawing while a toy is open (see ticker in core.js).
function staged(on) {
  hold('staged', on);
  dispatchEvent(new Event('stagechange'));
}

// One shared AudioContext for the games. An iPhone has two rules of its own:
// 1. On silent it mutes what a page plays, unless the page says that this is what somebody came for, as with a film. An open game says so.
//    The music of other apps stops for it, so the game takes it back as soon as it is muted or closed.
// 2. Sound starts only in a click, by a key or at the end of a touch, not when the finger goes down. The older ones do not even count what
//    a click has started. So the press on the card wakes it, and every press in the game looks whether it is still awake.
function session(type) {
  if (!navigator.audioSession || type === kind) return;
  kind = type;
  try { navigator.audioSession.type = type; } catch { /* then the switch decides */ }
}
export function audio(on = true) {
  session(on ? 'playback' : 'auto');
  clearTimeout(rest);
  if (!on) { rest = setTimeout(() => actx?.suspend().catch(() => {}), 300); return actx; } // not before the last sound has faded
  actx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state !== 'running') actx.resume().catch(() => {}); // suspended, or on iOS after a call: interrupted
  return actx;
}
const loud = () => open?.toy.sound && !store.get(open.toy.sound, false);
for (const press of ['touchend', 'click', 'keydown']) {
  addEventListener(press, () => {
    if (!loud()) return;
    const { state, currentTime: clock } = audio(), now = performance.now();
    // Back from another app, an iPhone may say that it is running while its clock stands still. Then only a pause helps.
    if (now - seen[0] > 600) { if (state === 'running' && clock === seen[1]) actx.suspend().then(() => actx.resume()).catch(() => {}); seen = [now, clock]; }
  }, { capture: true, passive: true });
}
// While the tab is in the background a game holds its breath: the clock of the sound stands still.
document.addEventListener('visibilitychange', () => { if (!open || !actx) return; if (document.hidden) actx.suspend().catch(() => {}); else if (loud()) audio(); });

function css(id) {
  const href = `css/toys/${id}.css`;
  if (document.querySelector(`link[data-toy="${id}"]`)) return Promise.resolve();
  return new Promise((done, fail) => {
    const l = h('link', { rel: 'stylesheet', href, 'data-toy': id });
    l.onload = done;
    l.onerror = () => { l.remove(); fail(new Error(`${href} did not load`)); }; // the next try asks for it again
    document.head.append(l);
  });
}

// A game is some twenty small files, and each one names the next: three or four ways to the server and back, one after the other.
// So all are asked for at once, but only when the stage is there, because the press has to be answered first.
const asked = new Set();
function fetchFiles(toy) {
  if (!toy.files || asked.has(toy)) return;
  asked.add(toy);
  document.head.append(...toy.files.split(' ').map((f) => h('link', { rel: 'modulepreload', href: `js/toys/${f}.js` })));
}

const X = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';

export async function openToy(id, from = null) {
  const toy = TOYS.find((x) => x.id === id), before = open;
  if (!toy || toy === before?.toy) return;

  const body = h('div', { class: `toy toy-${id}` });
  const close = h('button', { class: 'stage-x', type: 'button', html: X, 'aria-label': 'Close', onclick: () => closeToy() });
  const bar = h('div', { class: 'stage-bar' }, h('div', { class: 'stage-title' }, h('span', { class: 'stage-name' }, toy.name), h('span', { class: 'stage-how', id: 'stage-how' }, toy.how)), close);
  const wait = h('p', { class: 'stage-wait' }, h('span', {}, 'Loading'));
  // The picture on the card grows until it fills the screen, and stays until the game has drawn itself. A computer without
  // a graphics chip needs seconds for that.
  const poster = from?.querySelector?.('.toy-poster'), frame = poster?.parentElement;
  const cover = poster?.naturalWidth ? h('img', { class: 'stage-cover', src: poster.currentSrc, alt: '' }) : null;
  const el = h('div', { class: 'stage', role: 'dialog', 'aria-modal': 'true', 'aria-label': toy.name, 'aria-describedby': 'stage-how', tabindex: '-1', 'data-cover': !!cover }, body, cover, wait, bar);

  open = { toy, el, api: null, card: from && over(from) ? from : null }; // the card, if it was in sight
  if (before) shut(before, true); // somebody has changed the address
  staged(true);

  // A game measures the window it gets, so it has to wait until that window is on the page. In a view transition this
  // takes a moment, and it may have been closed again by then.
  const there = new Promise((go) => {
    const show = () => { if (open?.el === el) { document.body.append(el); el.focus({ preventScroll: true }); } go(); };
    if (document.startViewTransition && poster && !reduced()) {
      const nav = document.getElementById('nav');
      frame.style.viewTransitionName = 'toy';
      nav.style.viewTransitionName = 'bar'; // a card that lies half under the menu does not jump in front of it: the menu fades
      el.style.animation = 'none'; // it grows out of the card, that is enough
      const vt = document.startViewTransition(() => { frame.style.viewTransitionName = nav.style.viewTransitionName = ''; nav.style.visibility = 'hidden'; el.style.viewTransitionName = 'toy'; show(); });
      // Until the card has grown, a press reaches nothing on the stage. One that is meant for the X has to count all the same.
      const early = (e) => { const r = close.getBoundingClientRect(); if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) closeToy(); };
      addEventListener('click', early, true);
      vt.finished.finally(() => { el.style.viewTransitionName = nav.style.visibility = ''; removeEventListener('click', early, true); });
      vt.ready.catch(() => {});
    } else show();
  });
  if (loud()) audio(); else if (actx) audio(false); // still in the press on the card

  there.then(() => setTimeout(fetchFiles, 0, toy));

  const toast = (msg, ms = 2600) => {
    el.querySelector('.stage-toast')?.remove();
    const n = h('div', { class: 'stage-toast', role: 'status' }, msg);
    el.append(n);
    setTimeout(() => n.remove(), ms);
  };

  try {
    const [mod] = await Promise.all([import(`./toys/${id}.js`), css(id), there]);
    if (open?.el !== el) return; // closed while loading
    const api = await mod.default(body, { reduced, audio, toast, close: () => closeToy() });
    if (open?.el !== el) { api?.destroy?.(); return; }
    open.api = api;
    // api.ready, if there is one, is the moment from which there is something to see.
    const drawn = new Promise((go) => { requestAnimationFrame(() => requestAnimationFrame(go)); });
    await Promise.race([Promise.all([api?.ready, drawn]), new Promise((go) => { setTimeout(go, 9000); })]);
    wait.remove();
    if (open?.el !== el) return;
    if (cover && !reduced()) await cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-in-out' }).finished.catch(() => {});
    cover?.remove();
  } catch (err) {
    console.error(err);
    cover?.remove();
    wait.textContent = 'This one did not load. Close it and try again.';
  }
}

export function closeToy() {
  if (!open) return;
  const last = open;
  open = null;
  shut(last, reduced());
}
function shut({ el, api, toy, card }, atOnce) {
  try { api?.destroy?.(); } catch (err) { console.error(err); }
  dispatchEvent(new CustomEvent('toyclosed', { detail: { id: toy.id } }));
  const done = () => {
    el.remove();
    el.firstChild.replaceChildren(); // Shell keeps its terminal for the next visit, and with it everything around it
    if (open) return; // another game is on the stage by now
    staged(false);
    // Back to the card it came from. If the phone has been turned since, the page behind has another height, and the card is
    // elsewhere. A game that was opened by its address leaves you in the section that is on the screen.
    if (card && !over(card)) card.scrollIntoView({ block: 'center', behavior: 'instant' });
    const middle = innerHeight / 2, here = card || [...document.querySelectorAll('main > section')].find((s) => over(s, middle, middle));
    if (card) card.focus({ preventScroll: true });
    else if (here) goOnFrom(here);
    if (actx) audio(false);
  };
  if (atOnce) return done();
  el.classList.add('leaving');
  setTimeout(done, 260);
}

// Escape closes, Tab stays inside. A toy that uses Escape itself calls preventDefault().
addEventListener('keydown', (e) => {
  if (!open) return;
  if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closeToy(); return; }
  if (e.key === 'Tab') {
    const f = [...open.el.querySelectorAll('button, a[href], input, select, textarea, [tabindex="0"]')].filter((n) => !n.disabled && n.tabIndex >= 0 && n.offsetParent !== null && !n.closest('[inert]'));
    if (!f.length) return;
    const i = f.indexOf(document.activeElement), lost = !open.el.contains(document.activeElement); // what had the focus is gone
    if (e.shiftKey && (i <= 0 || lost)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || lost)) { e.preventDefault(); f[0].focus(); }
  }
});
