// Shared utilities. Every section and toy imports from here.

export const root = document.documentElement;

/* ---------- small maths ---------- */

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const map = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);
export const smooth = (v, a = 0, b = 1) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
// Frame-rate independent easing: x = damp(x, target, 8, dt)
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

// Seeded random, so procedural art looks the same on every visit.
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- environment ---------- */

const motion = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => motion.matches;
export const coarse = () => matchMedia('(pointer: coarse)').matches;

// localStorage that never throws (private windows, sandboxed frames).
export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem('og:' + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('og:' + key, JSON.stringify(value));
    } catch {
      /* not available here: carry on without it */
    }
  },
};

/* ---------- DOM ---------- */

// The next Tab goes on from here, as it would after an ordinary link. For jumps, and for when something in front has closed.
export function goOnFrom(el) {
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
  el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
}

// h('button', { class: 'btn', onclick: fn, 'aria-label': 'Close' }, 'text', node, ...)
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(9)) if (kid != null && kid !== false) el.append(kid);
  return el;
}

// The page stands still while a game or the résumé lies in front of it. Where a scroll bar takes room, its place is kept free
// (--bar in css/base.css): nothing moves sideways, and no section has to be laid out again.
export function hold(by, on) {
  const held = () => root.matches('.staged, .held');
  if (on && !held()) root.style.setProperty('--bar', `${Math.max(0, innerWidth - root.clientWidth)}px`);
  root.classList.toggle(by, on);
  if (!held()) root.style.removeProperty('--bar');
}

// Sizes a canvas's backing store to its CSS box. Returns { w, h, dpr } in CSS px.
export function fitCanvas(canvas, maxDpr = 2) {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, maxDpr);
  const w = Math.max(1, Math.round(r.width)), hh = Math.max(1, Math.round(r.height));
  const W = Math.round(w * dpr), H = Math.round(hh * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  return { w, h: hh, dpr };
}

/* ---------- the clock of every moving picture ---------- */

const pictures = new Set(); // for each of them, what decides whether it runs
const hand = { on: document, key: false, at: -1e9 }; // the last thing somebody pointed at, or typed into
let beat = 0; // when the pictures that nobody touches were last drawn
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  const look = () => { for (const sync of pictures) sync(); };
  document.addEventListener('visibilitychange', look);
  addEventListener('stagechange', look);
  for (const d of document.querySelectorAll('dialog')) new MutationObserver(look).observe(d, { attributeFilter: ['open'] });
  for (const type of ['pointermove', 'pointerdown', 'keydown']) {
    addEventListener(type, (e) => { hand.on = e.target.nodeType ? e.target : document; hand.key = type === 'keydown'; hand.at = performance.now(); }, { capture: true, passive: true });
  }
}

// Calls fn(dt, time) every frame, but only while el is on screen, the tab is visible and neither a toy nor the résumé
// covers it. dt is in seconds and capped at 1/20 s. Returns { stop() }.
//
// Many displays show 120 pictures a second or more. There, what moves by itself gets about 60, and only the picture
// that somebody is touching gets them all. They all skip the same frames, so that the browser has nothing to do in those.
export function ticker(el, fn) {
  let raf = 0, last = 0, time = 0, running = false, seen = false, dead = false;
  const touched = (now) => now - hand.at < 2500 && (el.contains(hand.on) || (hand.key && hand.on.contains(el)));
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    const gap = now - beat;
    if (gap > 0 && gap < 9.5) { if (!touched(now)) return; } // 120, 144 and 240 Hz become 60, 72 and 80. 100 and less stay
    else beat = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    time += dt;
    fn(dt, time);
  };
  const sync = () => {
    const sheet = document.querySelector('dialog[open]');
    const covered = (root.classList.contains('staged') && !el.closest('.stage')) || (sheet && !sheet.contains(el));
    const want = seen && !document.hidden && !covered && !dead;
    if (want === running) return;
    running = want;
    if (want) { last = performance.now(); raf = requestAnimationFrame(loop); }
    else cancelAnimationFrame(raf);
  };
  watch();
  pictures.add(sync);
  const seenObs = new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; sync(); }, { rootMargin: '10% 0px' });
  seenObs.observe(el);
  return {
    stop() {
      dead = true;
      sync();
      seenObs.disconnect();
      pictures.delete(sync);
    },
  };
}

// Calls fn when el (or one of the others) has another size: at once if somebody can see it, otherwise when the window has stopped changing.
export function onSize(el, fn, others = []) {
  let known = false, wait = 0;
  const watch = new ResizeObserver(() => {
    const r = el.getBoundingClientRect(), near = r.bottom > -innerHeight / 2 && r.top < innerHeight * 1.5;
    clearTimeout(wait);
    if (near || !known) { known = true; fn(); } else wait = setTimeout(fn, 160);
  });
  for (const e of [el, ...others]) watch.observe(e);
}

// Runs cb once, the first time el comes within a screen of the viewport.
export function whenNear(el, cb, margin = '100% 0px') {
  const nearObs = new IntersectionObserver((es) => {
    if (es.some((e) => e.isIntersecting)) { nearObs.disconnect(); cb(); }
  }, { rootMargin: margin });
  nearObs.observe(el);
}

/* ---------- the one library (pinned) ---------- */

export const loadThree = () => import('./lib/three.module.min.js');

/* ---------- the one incident on this page ---------- */

// It is open until somebody finds the window that is wrong: in the hero, or at the very end.
export const incident = {
  open: true,
  close() {
    if (!incident.open) return;
    incident.open = false;
    const icon = document.querySelector('link[rel="icon"]'); // the window in the tab is red until then
    if (icon) icon.href = icon.href.replace('%23ff4b2e', '%234fb0ae');
    dispatchEvent(new CustomEvent('incidentclosed'));
  },
};

/* ---------- the five hidden flags ---------- */

// Only hashes live here. The flags themselves are out on the page.
const HASHES = { source: '28u5usymdfh', console: '27ap03aw2j', lens: '160f0jbmkrv', coin: '1r535cz3mir', root: '3rva1fi8li' };

export function hash(str) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export const flags = {
  total: 5,
  ids: Object.keys(HASHES),
  found: () => store.get('flags', []),
  // -> { ok, id, already, count }
  submit(text) {
    const id = Object.keys(HASHES).find((k) => HASHES[k] === hash(String(text).trim()));
    const got = flags.found();
    if (!id) return { ok: false, count: got.length };
    const already = got.includes(id);
    if (!already) { got.push(id); store.set('flags', got); dispatchEvent(new CustomEvent('flagfound', { detail: { id, count: got.length } })); }
    return { ok: true, id, already, count: got.length };
  },
};
