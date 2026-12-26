// Shell: a small Linux box to break into, and the tracker for the five flags hidden on this site.
//
// The whole machine is simulated in js/toys/shell/. It has no network and nothing typed here ever
// leaves the page. This file is only the window around it: the pane, the phone's keyboard, and the
// building next to the terminal, with the five flags on its roof.
//
//   machine.js   users, sessions, the story          bash.js, parse.js   the shell language
//   disk.js      every file on the box               fs.js               owners, modes, paths
//   files, text, bytes, small, system, builtins, about, screens, vim     the commands
//   term.js      the terminal                        plan.js             which room is which folder
//   tower.js     the building and who is in it       rooms.js            what stands in the rooms
import { h, clamp, coarse, flags } from '../core.js';
import { Machine } from './shell/machine.js';
import { USERS } from './shell/disk.js';
import { placeOf } from './shell/plan.js';
import { flagSVG, HOIST } from './shell/view.js';
import { tower, sharp } from './shell/tower.js';

// The machine keeps running between visits: close the toy, open it again, and you are where you were.
let machine = null, ui = null;
const host = { close: () => ui?.close(), changed: () => ui?.changed(), show: (what, detail) => ui?.show(what, detail) };

export default async function mount(root, { reduced, close }) {
  machine ??= new Machine(host);
  const { term } = machine, off = [];
  const on = (target, type, fn, opt) => { target?.addEventListener(type, fn, opt); off.push(() => target?.removeEventListener(type, fn, opt)); };

  /* ---------- the pane ---------- */

  const chain = h('ol', { class: 'chain', 'aria-label': 'Logged in as' });
  const tally = h('button', { class: 'tally', type: 'button', 'data-run': 'flags' });
  const pane = h('section', { class: 'pane', 'aria-label': 'Terminal' },
    h('header', { class: 'crown' }, chain, tally),
    term.el);

  /* ---------- the building ---------- */

  const scene = tower({ still: reduced() });
  const poles = HOIST.map(({ id }) => ({ id, el: h('button', { class: 'pole', type: 'button', 'data-run': `flags ${id}` }, h('span', { class: 'name' }, id)) }));
  const roof = h('div', { class: 'roof', role: 'group', 'aria-label': 'The five flags' }, poles.map((p) => p.el));
  root.append(...scene.skies, pane, scene.el, roof);
  let outside = !machine.visits; // whoever logs in comes in through the front door

  /* ---------- what the machine reports ---------- */

  const paint = () => {
    const people = machine.people(), found = flags.found();
    chain.replaceChildren(...people.map((name, i) => h('li', { class: name === 'root' ? 'who top' : 'who', 'aria-current': i === people.length - 1 ? 'true' : null }, name)));
    root.classList.toggle('as-root', machine.root);
    root.classList.toggle('daylight', found.length === flags.total);
    tally.replaceChildren(...HOIST.map(({ id }) => flagSVG(id, found.includes(id))), h('span', { class: 'num' }, `${found.length}/5`));
    tally.setAttribute('aria-label', `${found.length} of 5 flags`);
    for (const p of poles) {
      const has = found.includes(p.id);
      if (p.has === has) continue;
      p.has = has;
      p.el.classList.toggle('found', has);
      p.el.setAttribute('aria-label', `${p.id}, ${has ? 'found' : 'still hidden. Show the riddle'}`);
    }
    scene.set({ found, people, root: machine.root, open: mayEnter, all: found.length === flags.total });
    const here = machine.current()?.cwd;
    if (!here) outside = true; else if (outside !== null) { scene.enter(placeOf(here), outside); outside = null; } else scene.show('go', here);
  };
  // A room is open if the folder is, for whoever is typing. One that somebody has deleted has no door either.
  const mayEnter = (path) => {
    const { fs } = machine, user = machine.current()?.user ?? USERS.guest;
    return !fs.exists(USERS.root, '/', path) || !!fs.exists(user, '/', path) && fs.can(user, fs.exists(user, '/', path), 1);
  };
  ui = {
    close,
    changed: paint,
    show(what, detail) { if (what === 'root' || what === 'flag') paint(); scene.show(what, detail); },
  };

  /* ---------- fitting ---------- */

  // On a phone the keyboard covers the bottom of the page without making it shorter, and an iPhone may
  // also push the page up. What can still be seen is the visual viewport, so the pane is measured
  // against that. (After the keyboard closes an iPhone can report an old offset: with nothing covered
  // there is nothing to be pushed up, so the offset is limited to what is covered.)
  const vv = window.visualViewport;
  const fit = () => {
    const full = root.clientHeight, zoomed = (vv?.scale ?? 1) > 1.02;
    const height = zoomed || !vv ? full : Math.min(vv.height, full), top = clamp(vv?.offsetTop ?? 0, 0, full - height);
    root.style.setProperty('--vt', `${Math.round(top)}px`);
    root.style.setProperty('--vh', `${Math.round(height)}px`);
    const keys = full - height > 120;
    if (keys !== root.classList.contains('keys')) { root.classList.toggle('keys', keys); term.stick(); }
    root.classList.toggle('low', height < 460);
    root.classList.toggle('tiny', height < 300);
    place(full, height);
  };
  // Next to the pane there is room for the whole building. Without that the pane has a slice of it above
  // the text, one floor high, and none at all where every line counts. (Sizes from the layout, because
  // the stage is still growing when it opens.)
  const place = (full, height) => {
    const w = root.clientWidth, right = sharp(pane.offsetLeft + pane.offsetWidth, 1), beside = w - right > 200, slice = !beside && height > 655;
    pane.classList.toggle('sliced', slice);
    if (slice && scene.el.parentNode !== pane) term.el.before(scene.el); else if (!slice && scene.el.parentNode === pane) pane.after(scene.el);
    scene.el.classList.toggle('slice', slice);
    const spots = scene.fit(beside ? { mode: 'tower', w, h: full, right } : slice ? { mode: 'slice', w: pane.clientWidth, h: Math.round(clamp(full * 0.108, 78, 116)) } : null);
    scene.el.style.left = beside ? `${right}px` : '';
    roof.hidden = !spots;
    if (spots) roof.style.setProperty('--cell', `${spots[0].w}px`);
    spots?.forEach(({ x, y, w: wide, h: high, roof: edge }, i) => Object.assign(poles[i].el.style, { left: `${x}px`, top: `${y}px`, width: `${wide}px`, height: `${high}px`, lineHeight: `${edge}px` }));
  };
  on(vv, 'resize', fit);
  on(vv, 'scroll', fit);
  on(window, 'resize', fit);
  const watch = new ResizeObserver(fit);
  watch.observe(root);
  off.push(() => watch.disconnect());

  /* ---------- hands ---------- */

  on(root, 'click', (e) => { const b = e.target.closest('.tally, .pole'); if (b) { term.run(b.dataset.run); if (!coarse()) term.focus(); } });
  // A click on a room types what goes there.
  on(scene.el, 'click', (e) => { const path = scene.at(e.offsetX, e.offsetY); if (path) { term.run(`cd ${path}`); if (!coarse()) term.focus(); } });
  on(scene.el, 'pointermove', (e) => { if (e.pointerType === 'mouse') scene.over(e.offsetX, e.offsetY); }, { passive: true });
  on(scene.el, 'pointerleave', () => scene.over(-1, -1));
  for (const p of poles) for (const [type, up] of [['pointerenter', 1], ['focus', 1], ['pointerleave', 0], ['blur', 0]]) on(p.el, type, () => scene.point(up ? p.id : null));
  // A flag can also be handed in somewhere else on the page.
  on(window, 'flagfound', () => paint());

  root.classList.toggle('daylight', flags.found().length === flags.total); // before the first measuring: a morning that has already come does not dawn again
  fit();
  machine.open();
  paint();
  if (!coarse()) term.focus();

  return {
    destroy() {
      machine.shut();
      for (const f of off.splice(0)) f();
      scene.destroy();
      ui = null;
    },
  };
}
