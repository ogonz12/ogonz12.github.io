// Brute Force. Somebody types a password, and a machine attacks it for real, in the browser, on a wall of post boxes.
//
//   brute/attack.js   the machine: what it tries, in which order, with which words
//   brute/show.js     the director: gives every trick its moment and says what happens on the wall
//   brute/wheels.js   the letter wheels       brute/doors.js   the doors       brute/wall.js   where everything is
//   brute/scene.js    the wall in WebGL (view.js draws it, look.js lights it)  brute/flat.js   the same without WebGL
//   brute/panel.js    everything to read      brute/sound.js   everything to hear
//
// What is typed stays in this file's memory. It is never stored, sent, logged or put in the address.
import { h, clamp, coarse, store } from '../core.js';
import * as brain from './brute/attack.js';
import { createDoors } from './brute/doors.js';
import { createFlat } from './brute/flat.js';
import { createPanel } from './brute/panel.js';
import { createScene } from './brute/scene.js';
import { createShow } from './brute/show.js';
import { createSound } from './brute/sound.js';
import { inside } from './brute/wall.js';
import { createWheels } from './brute/wheels.js';

const ICON = (d) => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.2L11.5 18V6L7.2 9.5z"/>${d}</svg>`;
const ON = ICON('<path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8"/>'), OFF = ICON('<path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>');

export default async function mount(root, ctx) {
  const reduced = ctx.reduced(), quit = new AbortController(), listen = (to, type, run, more = {}) => to?.addEventListener(type, run, { signal: quit.signal, ...more });
  const phone = coarse() && Math.min(innerWidth, innerHeight) < 620;
  let stage = null, show = null, raf = 0, last = 0, quiet = 0, dead = false, byHand = false, muted = store.get('brute.mute', false), W = 0, H = 0, keys = false, covered = 0, above = 0, first;
  const ready = new Promise((go) => { first = go; }); // the first picture of the wall is on the screen

  /* ---------- what there is ---------- */

  const sound = createSound(ctx.audio);
  sound.mute(muted);
  const wheels = createWheels({ order: brain.CHARS, reduced, onclick: (what, i) => sound[what]?.(i) });
  const doors = createDoors({ reduced, onsound: (what, i) => { if (what === 'main') sound.main(); else if (what === 'small') sound.small(i, clamp((stage?.plan.doors[i]?.x ?? 0) / (stage.plan.W / 2), -1, 1)); } });
  const live = h('p', { class: 'sr', role: 'status' });
  const speaker = h('button', { class: 'bf-sound', type: 'button', onclick: () => { muted = !muted; store.set('brute.mute', muted); sound.mute(muted); speak(); if (!muted) sound.set(); } });
  const speak = () => { speaker.innerHTML = muted ? OFF : ON; speaker.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off'); };
  speak();

  // A touch screen has no keyboard until somebody taps the field, so nothing opens by itself.
  const panel = createPanel(root, { reduced, touch: () => coarse(), onwrite: (text) => { show.write(text); wake(); }, onsubmit: () => { if (!show.submit()) panel.input.focus({ preventScroll: true }); wake(); }, onnext: () => { show.next(); wake(); }, onstop: () => { show.stop(); wake(); } });
  root.append(speaker, live);

  const flat = () => createFlat(root, { order: brain.CHARS, wheels, doors, reduced });
  // The graphics chip is gone, or there is none: the plain wall takes over where this one stopped
  const plain = () => { if (dead || stage.flat) return; const lost = stage; stage = flat(); lost.destroy(); W = 0; fit(); wake(); };
  try { stage = await createScene(root, { order: brain.CHARS, wheels, doors, reduced, onslow: () => queueMicrotask(plain) }); } catch (err) { console.warn('Brute Force: no WebGL wall, using the plain one.', err); }
  stage ??= flat();
  if (stage.canvas) listen(stage.canvas, 'webglcontextlost', (e) => { e.preventDefault(); plain(); });

  /* ---------- the size of the window, and the keyboard of a phone ---------- */

  function fit() {
    if (dead) return;
    const w = root.clientWidth, hh = root.clientHeight, vv = window.visualViewport;
    if (!w || !hh) return;
    const zoomed = vv && vv.scale > 1.05;
    covered = vv && !zoomed ? Math.max(0, hh - vv.offsetTop - vv.height) : 0; above = vv && !zoomed ? Math.max(0, vv.offsetTop) : 0; keys = covered > 110;
    root.classList.toggle('typing', keys);
    root.style.setProperty('--covered', `${Math.round(covered)}px`);
    W = w; H = hh; stage.arrange(w, hh);
    place(); wake();
  }
  // The big door stays in sight, whatever the panel needs.
  function place() {
    const plan = stage.plan; if (!plan) return;
    root.dataset.mode = plan.mode; root.classList.toggle('note-slim', keys || H < 720);
    note(plan);
    const near = stage.scale, card = panel.tall * near, away = ['falling', 'broken', 'end'].includes(show.phase), panelH = card + (!panel.note.hidden && !away && root.classList.contains('note-low') ? panel.note.offsetHeight + 12 : 0);
    root.style.setProperty('--near', near); root.style.setProperty('--panel-h', `${panel.card.offsetHeight * near}px`);
    // all of it in units of the wall
    const { main } = plan, S = stage.scale, low = (H - covered - panelH - (plan.low || keys ? 16 : 28)) / S, high = (above + (keys ? 10 : plan.low ? 48 : 78)) / S, up = low - main.h / 2 - plan.y0 - (['falling', 'broken'].includes(show.phase) ? main.h * 0.11 : 0); // an open door is closer, so it is larger
    let lift = up;
    if (keys) { // little room: what counts is the lock. It stays clear of the buttons at the top, or at least its letters are in the middle of what is left
      const { y, h: tall } = inside(main, plan.phone).area, at = y - plan.y0, top = (above + 56) / S + tall / 2, floor = low + 10 / S - tall / 2;
      lift = top < floor ? clamp(Math.min(up, (high + low) / 2 - plan.y0), top + at, floor + at) : (high + low + 10 / S) / 2 + at;
    }
    lift = Math.min(0, lift); stage.lift(lift); root.classList.toggle('lifted', (plan.head + plan.g / 2 + lift) * S < 48); // the doors have come up to the title
  }
  // The note hangs beside the big door if there is room, else it lies above the card. It comes off when the doors open.
  function note(plan) {
    const side = (plan.W - plan.main.w) / 2, wide = Math.min(226, side - 48), wall = plan.mode === 'desk' && wide > 208 && H >= 720;
    root.classList.toggle('note-low', !wall);
    if (wall) stage.pin(panel.note, plan.main.w / 2 + (side - wide) * 0.24, plan.main.h / 2 + 30, wide); else stage.pin(panel.note, null);
  }
  const eyes = new ResizeObserver(() => { if (stage?.plan) { place(); wake(); } });
  listen(window, 'resize', fit); listen(window.visualViewport, 'resize', fit); listen(window.visualViewport, 'scroll', fit);

  /* ---------- one picture after the other, as long as something moves ---------- */

  // Where a picture takes long the show still keeps its time: it goes on in small steps
  function advance(dt) {
    const steps = Math.max(1, Math.ceil(dt * 30 - 0.2)); let busy = false;
    for (let i = 0; i < steps; i++) { busy = show.step(dt / steps) || busy; busy = stage.step(dt / steps) || busy; }
    return busy;
  }
  function frame(t) {
    raf = 0;
    if (dead || byHand || !W) return; // without a size there is no wall yet, fit() wakes it
    const dt = last ? clamp((t - last) / 1000, 0.001, 1.5) : 1 / 60; last = t;
    const busy = advance(dt), drawn = stage.draw(t);
    if (drawn && first) { const go = first; first = null; requestAnimationFrame(() => requestAnimationFrame(go)); }
    quiet = busy || drawn ? 0 : quiet + 1;
    if (quiet < 3) raf = requestAnimationFrame(frame); else { last = 0; stage.rest(); }
  }
  function wake() { quiet = 0; if (!raf && !dead && !byHand) raf = requestAnimationFrame(frame); }
  listen(document, 'visibilitychange', () => { last = 0; stage.rest(); if (!document.hidden) wake(); });

  /* ---------- the game ---------- */

  const attack = brain.createAttack({ phone });
  show = createShow({
    brain, attack, wheels, doors, sound, panel, reduced,
    // the doors that can be seen, the nearest first
    seen: () => { const { doors: all, y0, W: w, H: hh, seen: at } = stage.plan; return all.filter((d) => !d.main && d.x - d.w * 0.35 < w / 2 && d.x + d.w * 0.38 > at.x0 && y0 - d.y > 0 && y0 - d.y - d.h * 0.3 < hh).map((d) => d.i); },
    lean: (to) => stage.lean(to), wake: (s) => stage.wake(s), shake: (by) => stage.shake(by), sea: (to, speed) => stage.sea(to, speed),
    say: (text) => { live.textContent = text; }, onphase: () => { queueMicrotask(() => { if (!dead && stage.plan) place(); }); wake(); }, // when the card has its new text too
  });

  fit(); eyes.observe(panel.card);
  show.start(0);
  listen(root, 'pointermove', (e) => { if (e.pointerType === 'mouse' && !reduced) { stage.pointer(clamp(e.clientX / W * 2 - 1, -1, 1), clamp(e.clientY / H * 2 - 1, -1, 1)); wake(); } }, { passive: true });
  // a click on the wall gives the keyboard back to the field
  listen(root, 'click', (e) => { if (show.phase === 'type' && !e.target.closest('button, input, a')) panel.input.focus({ preventScroll: true }); });
  // Enter goes on, wherever the focus is. Letters go into the field, also while the last answer is still there.
  listen(root.closest('.stage') ?? root, 'keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key === 'Enter' && e.repeat) return e.preventDefault(); // a key that is held down does not play the game
    const on = e.target.closest?.('button, a, input');
    if (e.key === 'Enter' && !on) { if (show.next() || (show.submit(), true)) { e.preventDefault(); wake(); } } else if (e.key.length === 1 && e.key !== ' ' && on !== panel.input) {
      if (['broken', 'held'].includes(show.phase)) { show.next(); wake(); }
      if (show.phase === 'type') panel.input.focus({ preventScroll: true });
    }
  });
  wake();

  const toy = {
    get phase() { return show.phase; }, get round() { return show.round; }, get mode() { return attack.mode; }, get stat() { return stage.view?.stat; }, get flat() { return !!stage.flat; }, get running() { return !!raf; },
    type(text) { panel.input.value = text; show.write(text); wake(); },
    submit() { show.submit(); wake(); }, next() { show.next(); wake(); }, start(r) { show.start(r); wake(); },
    // for tests: the clock stands still and only moves when it is told to
    hold(on = true) { byHand = on; if (on) { cancelAnimationFrame(raf); raf = 0; } else wake(); },
    run(seconds, draw = true) { for (let t = 0; t < seconds - 1e-6; t += 1 / 60) advance(1 / 60); if (draw) { stage.redraw(); stage.draw(); } return show.phase; },
    lose() { stage.view?.gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
  window.__toy = toy;

  return {
    ready,
    destroy() {
      dead = true;
      cancelAnimationFrame(raf); quit.abort(); eyes.disconnect();
      show.destroy(); attack.destroy(); sound.destroy(); stage.destroy(); panel.destroy();
      speaker.remove(); live.remove();
      if (window.__toy === toy) delete window.__toy;
    },
  };
}
