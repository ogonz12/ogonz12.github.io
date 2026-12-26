// The hero: dusk over Biscayne Bay, the glass lens, and the one window that is wrong.
// The picture itself lives in js/city/world.js. This file is everything the visitor does with it.
import { clamp, coarse, damp, flags, h, incident, lerp, reduced, smooth, ticker } from '../core.js';
import { makeHunt } from '../city/hunt.js';
import { HALF, quiet } from '../city/pace.js';
import { getWorld } from '../city/world.js';
import { hear } from '../sound.js';

const INTRO = 1.4; // seconds from dark city to everything on. The name is lit from the start: it was there before the city
const FLAG = 'OG{look_closer}';
const ZOOM = 1.9; // how much closer the lens looks once it has the window

// What was wrong with the window you just found. Made-up hosts, patterns every analyst knows.
const CASES = [
  'WS-2217 just started PowerShell from a Word document.',
  'LT-0846 just installed remote access software that nobody asked for.',
  'WS-1175 just scheduled a task that runs a script from a temp folder every ten minutes.',
  'SRV-03 just got a new service that runs an encoded command.',
  'WS-3390 just asked for a Kerberos ticket for every service account it could find.',
];

// Returns { calm }: a promise that resolves when the opening is over and the hero runs without effort.
export default async function mount(section) {
  const $ = (q) => section.querySelector(q);
  const view = $('.city-view'), grip = $('.city-lens'), copy = $('.city-copy'), card = $('.city-card'), note = $('.city-note');

  // Where the words at the bottom begin, for the heading (css/city.css). The scene keeps it up to date once it runs, but it
  // may still be loading when somebody turns the phone, or never come.
  const floors = new ResizeObserver(() => section.style.setProperty('--floor', `${copy.offsetTop}px`));
  floors.observe(section);
  floors.observe(copy);

  let world;
  try {
    world = await getWorld();
    await world.ready('dusk');
  } catch {
    // No WebGL: the still picture, the real heading and every link carry on without us.
    section.classList.add('still', 'plain');
    return;
  }

  const game = makeHunt(world);
  const lens = { x: 0, y: 0, vx: 0, vy: 0, r: 100, k: 0, warm: 0, beat: 0, zoom: 1 };
  const S = { time: 24, night: 0, intro: 0, on: new Array(15).fill(1), x: 0, y: 0, still: false, lens, wrong: null, scene: true };
  // who moves the lens: 'drift' by itself, 'hand' the visitor, 'found' held on the window
  let from = null, mode = 'drift', aim = { x: 0, y: 0 }, began = 0, hunting = 0, round = 0, found = false, asked = null, wrong = 0, dragged = false, W = 0, H = 0, copyTop = 0, top = 0;

  /* ---------- layout ---------- */

  function fit() {
    const box = view.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    top = box.top;
    const floor = Math.round(copy.getBoundingClientRect().top - top);
    if (floor !== copyTop) { copyTop = floor; section.style.setProperty('--floor', `${floor}px`); } // the heading depends on it as well, see css/city.css
    const changed = world.attach(view, 'dusk', { maxDpr: coarse() ? 1.5 : 1.75, floor: copyTop });
    if (!changed) return false;
    const sized = W !== box.width || H !== box.height;
    if (sized && shown && world.slow) { world.canvas.style.transition = 'none'; gone(); } // the old picture would be stretched for seconds
    W = box.width; H = box.height;
    lens.r = clamp(W * 0.09, 72, 132);
    if (mode !== 'drift') aim = limit(aim.x, aim.y);
    else { aim = path(S.time - 24); if (!lens.k) { lens.x = aim.x; lens.y = aim.y; } }
    S.scene = true;
    if (!S.wrong || !game.visible(S.wrong, field())) hideSoon();
    if (found) { settle(); if (sized) place(); }
    return true;
  }
  // Where a wrong window may be: clear of the edges, the text and the rooftop sign.
  const field = () => ({ x0: lens.r * 0.8, x1: W - lens.r * 0.8, y0: 96, y1: Math.min(world.state.frame.hy - 20, copyTop - 30) });

  function hide() {
    const { frame } = world.state, sign = signAt();
    const easy = lens.r * 2.2;
    S.wrong = game.pick(field(), (p) => Math.hypot(p.x - lens.x, p.y - lens.y) > easy && Math.hypot(p.x - sign.x, p.y - sign.y) > lens.r * 1.1 && p.y < frame.hy - 24);
    if (!slow) S.scene = true; // from outside only its light flickers, not worth seconds of work
    lens.warm = 0;
  }
  // Making sure that a window can really be seen takes a moment, so it is not done in the middle of a picture.
  let hiding = 0;
  function hideSoon() {
    S.wrong = null;
    clearTimeout(hiding);
    hiding = setTimeout(() => { hide(); if (found) { settle(); place(); } });
  }
  const wrongAt = () => { const w = S.wrong; return w ? world.project(w.x, w.y, w.z, w.tower) : null; };
  const signAt = () => { const s = world.city.sign; return world.project(s.x, s.y, s.z); };

  /* ---------- the lens ---------- */

  // The slow walk along the skyline while nobody is holding it. The upper half of the letters stays free, so the name can
  // always be read.
  function path(s) {
    const F = world.state.frame, l = F.letters.at(-1), low = F.hy - 75 * F.S, high = Math.min(low, Math.max(F.hy - 135 * F.S, F.hy - l.y - 0.45 * l.cap + lens.r));
    return { x: W * (0.5 + 0.35 * Math.sin(s * 0.17 + 0.62)), y: lerp(high, low, 0.5 + 0.5 * Math.sin(s * 0.29 + 1.1)) };
  }
  const limit = (x, y) => ({ x: clamp(x, 0, W), y: clamp(y, 60, copyTop - 8) });

  function take(x, y) {
    if (mode === 'found') return;
    if (mode === 'drift' && began) mode = 'hand';
    if (!hunting && S.intro >= 1) hunting = performance.now();
    aim = limit(x, y);
  }

  function moveLens(dt) {
    if (mode === 'found') settle();
    else if (mode === 'drift' && !S.still) aim = path(S.time - 24);
    if (S.still) { lens.x = aim.x; lens.y = aim.y; }
    else {
      // a soft spring, a little under critical damping, in small steps so slow devices stay stable
      const stiff = mode === 'hand' ? 150 : mode === 'found' ? 60 : 26, damping = 2 * Math.sqrt(stiff) * 0.82;
      for (let n = Math.ceil(dt / 0.008), i = 0, e = dt / n; i < n; i++) {
        lens.vx += ((aim.x - lens.x) * stiff - lens.vx * damping) * e; lens.vy += ((aim.y - lens.y) * stiff - lens.vy * damping) * e;
        lens.x += lens.vx * e; lens.y += lens.vy * e;
      }
    }
    const p = wrongAt();
    const near = p ? 1 - smooth(Math.hypot(p.x - lens.x, p.y - lens.y), lens.r * 0.45, lens.r * 2.7) : 0;
    lens.warm = S.still ? near : damp(lens.warm, near, 9, dt);
    lens.zoom = S.still ? (found ? ZOOM : 1) : damp(lens.zoom, found ? ZOOM : 1, found ? 2.6 : 7, dt); // found: look closer
    lens.beat = S.still ? 0.5 : 0.5 + 0.5 * Math.sin(S.time * 2.6);
    grip.style.transform = `translate3d(${lens.x - lens.r}px, ${lens.y - lens.r}px, 0)`;
  }

  /* ---------- picking ---------- */

  // The lens enlarges what is under it, so a press on its glass has to be traced back to the point that is seen there.
  function through(x, y) {
    const dx = x - lens.x, dy = y - lens.y, r = Math.hypot(dx, dy) / lens.r;
    if (r >= 1) return { x, y };
    const k = 0.6 + 0.04 * r * r + 0.36 * r ** 8;
    return { x: lens.x + dx * k, y: lens.y + dy * k };
  }

  function press(x, y, keyboard = false) {
    if (S.intro < 1 || mode === 'found') return;
    const p = wrongAt(), s = signAt(), seen = through(x, y), R = lens.r;
    const inside = Math.hypot(x - lens.x, y - lens.y) < R;
    const from = (q) => Math.min(Math.hypot(q.x - seen.x, q.y - seen.y), Math.hypot(q.x - x, q.y - y));
    const dw = p ? from(p) : 1e9, ds = from(s);
    if (inside && ds < Math.max(24, R * 0.34) && ds < dw) return capture();
    if (p && (dw < Math.max(26, R * 0.3) || (inside && Math.hypot(p.x - lens.x, p.y - lens.y) < R * 0.5))) return reveal(true, keyboard);
    if (inside && (keyboard || !dragged)) wrong++; // pressed on what is under the lens, and it was not that one
    if (keyboard) { // to be heard, not seen: a note that is still up fades first
      clearTimeout(sayTimer);
      const up = note.classList.contains('on');
      if (up) note.classList.remove('on'); else note.textContent = '';
      sayTimer = setTimeout(() => { note.textContent = 'Not that one.'; sayTimer = setTimeout(() => { note.textContent = ''; }, 2000); }, up ? 400 : 60);
    }
    take(x, y);
  }

  /* ---------- found ---------- */

  function reveal(byVisitor, keyboard) {
    const secs = Math.max(1, Math.round((performance.now() - (hunting || performance.now())) / 1000));
    if (!S.wrong) hide();
    found = { byVisitor, secs };
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'city.found', secs, wrong, shown: !byVisitor } }));
    wrong = 0;
    mode = 'found';
    incident.close();
    settle();
    if (byVisitor) hear('found', { where: 2 * aim.x / W - 1 });
    draw();
    card.hidden = false;
    section.classList.add('has-card');
    place();
    if (keyboard) { from = document.activeElement; card.focus({ preventScroll: true }); }
  }
  function settle() {
    const p = wrongAt();
    if (p) aim = { x: p.x, y: clamp(p.y, 84 + lens.r * 0.3, H - lens.r) };
  }

  const title = () => {
    if (!found.byVisitor) return 'Here it is.';
    const s = found.secs, m = Math.round(s / 60);
    if (s < 100) return `Found it in ${s} ${s === 1 ? 'second' : 'seconds'}.`;
    return `Found it in ${m} minutes.`;
  };

  function draw() {
    card.setAttribute('aria-describedby', 'city-card-text');
    card.replaceChildren(
      h('h2', { class: 'city-card-title', id: 'city-card-title' }, title()),
      h('p', { id: 'city-card-text' }, CASES[round % CASES.length], ' That is the window I look\u00a0for.'),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#two-sides', onclick: () => again(false, true) }, 'See both sides of an attack'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => again(true) }, 'Hide another one')),
      h('button', { class: 'city-x', type: 'button', 'aria-label': 'Close', onclick: () => again(false), html: '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>' }),
    );
  }

  // Next to the lens on wide screens, along the bottom on narrow ones (css). Where it fits on neither side of the lens it gets
  // narrower, so it never lies on what was found.
  function place() {
    card.style.width = card.style.transform = card.style.transformOrigin = '';
    if (W < 760) return;
    const gap = lens.r + 22, right = W - 20 - aim.x - gap, left = aim.x - gap - 16, most = card.offsetWidth;
    const toRight = right >= most || (left < most && right > left), cw = Math.min(most, Math.max(270, toRight ? right : left));
    if (cw < most) card.style.width = `${cw}px`;
    const ch = card.offsetHeight, x = Math.round(toRight ? aim.x + gap : aim.x - gap - cw), y = Math.round(clamp(aim.y - ch * 0.42, 84, Math.min(H, innerHeight - top) - ch - 20));
    card.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    card.style.transformOrigin = `${x + cw / 2}px ${y + ch / 2}px`; // it grows out of its own middle, not from the corner of the window
  }

  function again(next, leaving) {
    const focus = card.contains(document.activeElement);
    card.hidden = true;
    section.classList.remove('has-card');
    round++;
    found = false;
    mode = 'hand';
    aim = limit(lens.x, lens.y);
    hide();
    hunting = next ? performance.now() : 0;
    if (next) say('Another window went wrong. Find it.');
    if (focus && !leaving) (next || !from?.isConnected ? grip : from).focus({ preventScroll: true });
    from = null;
  }

  /* ---------- the hidden flag ---------- */

  function capture() {
    const r = flags.submit(FLAG);
    if (!r.ok) return;
    say(r.already ? `You already have ${FLAG}.` : `${FLAG} is yours. Hidden flag ${r.count} of ${flags.total}.`);
  }
  let sayTimer = 0;
  function say(text) {
    note.textContent = text;
    note.classList.add('on');
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { note.classList.remove('on'); sayTimer = setTimeout(() => { note.textContent = ''; }, 400); }, 4200);
  }

  /* ---------- input ---------- */

  const local = (e) => { const b = view.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const onPicture = (e) => !e.target.closest('.city-copy a, .city-copy button, .city-card');

  section.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { take(...local(e)); look = local(e); } });
  let down = [0, 0]; // where the last press began: a click that ends somewhere else moved the lens, and is no guess
  section.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }, { passive: true });
  section.addEventListener('click', (e) => { dragged = Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6; if (onPicture(e) && e.detail) press(...local(e)); });

  // Touch: only the lens itself is held, everything else scrolls the page as usual. And a swipe up scrolls it even if it
  // starts on the lens, so nobody gets stuck there. Pulled sideways, the lens is taken, and for as long as somebody plays with
  // it, it follows in every direction (.held in city.css).
  let held = null, rest = 0;
  const keep = (on) => { clearTimeout(rest); if (on) grip.classList.add('held'); else rest = setTimeout(() => grip.classList.remove('held'), 5000); };
  grip.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || mode === 'found') return;
    const [x, y] = local(e);
    held = { id: e.pointerId, dx: lens.x - x, dy: lens.y - y, x, y, moved: false };
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return;
    const [x, y] = local(e), dx = Math.abs(x - held.x), dy = Math.abs(y - held.y);
    if (!held.moved) {
      if (Math.hypot(dx, dy) < 6 || (dy > dx && !grip.classList.contains('held'))) return; // up and down is for the page
      held.moved = true;
      keep(true);
    }
    take(x + held.dx, y + held.dy);
  });
  const release = (e) => {
    if (!held || e.pointerId !== held.id) return;
    const { moved } = held;
    held = null;
    if (moved) keep(false);
    // letting go right on top of it counts
    const p = wrongAt();
    if (moved && p && Math.hypot(p.x - lens.x, p.y - lens.y) < lens.r * 0.5) reveal(true, false);
  };
  grip.addEventListener('pointerup', release);
  grip.addEventListener('pointercancel', release);

  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  grip.addEventListener('keydown', (e) => {
    if (STEP[e.key]) { e.preventDefault(); const k = e.shiftKey ? 80 : 26; take(aim.x + STEP[e.key][0] * k, aim.y + STEP[e.key][1] * k); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(lens.x, lens.y, true); }
  });
  section.addEventListener('keydown', (e) => { if (e.key === 'Escape' && found) again(false); });
  $('.city-show').addEventListener('click', (e) => { const keyboard = e.detail === 0; if (S.intro < 1) asked = { keyboard }; else if (!found) reveal(false, keyboard); });

  /* ---------- text that depends on the city ---------- */

  function words() {
    $('.city-count').textContent = `${String(game.total).replace(/\B(?=(\d{3})+$)/g, ',')} windows`; // toLocaleString would load a whole library first
    if (found) { draw(); place(); }
  }
  words();
  dispatchEvent(new CustomEvent('note', { detail: { kind: 'city.count', windows: game.total } })); // from here on there is one to find
  grip.hidden = false;

  /* ---------- the show ---------- */

  let look = null, last = 0, slow = false, sceneAt = 0, shown = false, faded = 0, smoothly = 0, calm = null;
  const over = new Promise((go) => { calm = () => { calm = null; go(); }; setTimeout(go, 5000); });

  function frame(tick) {
    if (!world.mine(view)) return;
    fit();
    const now = performance.now(), gap = now - last, opening = S.intro < 1;
    // Little of it is left on the screen, or nobody has touched anything for a long time: half as often is enough. Who only
    // watches gets every frame, because the lens drifts, and its edge is too bright to step.
    const idle = !opening && (-top > H * 0.6 || quiet(45000));
    if (idle && gap < HALF && !S.scene) return;
    last = now;
    const dt = clamp(gap / 1000, 0.001, 0.25);
    slow = world.pace(tick < 0.05 && gap > 100 ? 0 : gap, opening || idle ? 33.3 : 16.7); // a long gap with a short tick is a pause
    S.still = reduced() || slow;
    if (!began) began = section.classList.contains('still') ? now - INTRO * 1000 : now; // in the photo all windows are lit already
    const since = (now - began) / 1000;
    S.intro = S.still ? 1 : clamp(since / INTRO);
    if (!S.still) S.time += dt;
    if (opening && S.intro >= 1) world.settled();

    // the visitor scrolls out: night comes down
    const night = slow ? 0 : smooth(-top / H, 0.04, 0.8);
    if (Math.abs(night - S.night) > 0.02 || !S.still) { if (S.still && night !== S.night) S.scene = true; S.night = night; }

    // drift and a touch of parallax
    if (S.still) S.x = S.y = 0;
    else {
      const px = look ? (look[0] / W - 0.5) * 2 : 0, py = look ? (look[1] / H - 0.5) * 2 : 0;
      S.x = damp(S.x, Math.sin(S.time * 0.11) * 3.2 + px * 4.2, 1.6, dt);
      S.y = damp(S.y, Math.sin(S.time * 0.083 + 1) * 0.35 - py * 0.7, 1.6, dt);
    }

    if (asked && S.intro >= 1) { reveal(false, asked.keyboard); asked = null; }
    moveLens(dt);
    const want = S.intro >= 1 ? 1 : 0;
    lens.k = S.still ? want : damp(lens.k, want, 5, dt);
    if (lens.k > 0.995) lens.k = 1;
    if (calm && (slow ? shown : since > INTRO + 0.4 && (smoothly = gap < 40 ? smoothly + 1 : 0) > 12)) calm();

    // The city is redrawn at most 30 times a second, and only the lens in between.
    if (!S.still && (opening || now - sceneAt >= HALF)) S.scene = true;
    if (S.scene) sceneAt = now;
    picture();
  }

  function picture() {
    if (!world.draw(S) || shown) return;
    shown = true;
    world.canvas.style.transition = slow ? 'none' : '';
    section.classList.add('live');
    clearTimeout(faded);
    faded = setTimeout(() => section.classList.remove('still'), 600); // the photo stays until the city has come up in front of it
  }

  // The still picture stands in while the browser has taken the graphics card away, and where there is none, until the
  // real one is ready.
  const standIn = () => { if (world.state.lost || world.slow) { clearTimeout(faded); section.classList.add('still'); } };
  const gone = () => { shown = false; section.classList.remove('live'); standIn(); };
  if (world.mine(view)) { fit(); await world.test(); standIn(); }

  // The canvas lives in one section at a time, and gives its memory back when neither is near.
  world.host(view, (on) => {
    if (on) { if (began) { fit(); picture(); } return; }
    gone();
    if (world.state.lost && found) again(false);
  });
  const loop = ticker(section, frame);

  // For tests: __city.show(), __city.found(), __city.state
  window.__city = {
    world, game, S, loop,
    show: () => $('.city-show').click(),
    found: () => reveal(true, false),
    get state() { return { mode, found, round, slow, q: world.state.q, night: S.night, intro: S.intro, lens: { ...lens }, wrong: S.wrong && { ...S.wrong, at: wrongAt() }, sign: signAt(), windows: game.total, draw: world.info() }; },
  };
  return { calm: over };
}
