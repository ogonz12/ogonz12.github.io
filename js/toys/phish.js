// Phish: you are the last look before the inbox. Lift the parts of a message to see what is under them, then deliver it or report it.
//
//   phish/messages.js  the mail, the people, the address book      phish/sheet.js, peel.js, flight.js  one message as paper
//   phish/rules.js     which message comes next, what counts       phish/play.js, cards.js, ui.js      the course of a round
//   phish/plan.js      who sits where                              phish/house.js                      the building, with what it is made of:
//   phish/camera.js    which part of it shows where                  gl, mesh, front, rooms, people, looks
//   phish/flat.js      the building without WebGL                  phish/sound.js                      every sound
import { store, ticker, clamp, coarse } from '../core.js';
import * as mail from './phish/messages.js';
import { createGame, ROUNDS } from './phish/rules.js';
import { createUi } from './phish/ui.js';
import { createPlay } from './phish/play.js';
import { createFlat } from './phish/flat.js';
import { createHouse } from './phish/house.js';
import { createSound } from './phish/sound.js';
import { TWICE } from './phish/sheet.js';

const NOTE = 44; // what a note of two lines above a window takes on a narrow screen, less the bit with which it may stand in front of its frame

export default async function mount(root, ctx) {
  const still = () => ctx.reduced(), gone = new AbortController(), { signal } = gone;
  let muted = store.get('phish.mute', false), box = { x: 0, y: 0, w: 1, h: 1, end: 1 }, size = [0, 0], side = false;

  // The building can be exchanged while the game goes on: a phone may take the graphics memory away from a page at any time.
  let shown = null, tries = 0, over = false;
  const house = new Proxy({}, { get: (_, name) => shown[name], has: (_, name) => name in shown });
  const solid = () => createHouse({ people: mail.PEOPLE, name: mail.COMPANY.name, still, phone: coarse(), onLost: lost }).catch((err) => { console.warn(err); return null; });
  const flat = () => createFlat({ people: mail.PEOPLE, name: mail.COMPANY.name, still });
  function show(next) {
    shown?.destroy();
    shown = next;
    root.prepend(shown.el);
    if (size[0]) { shown.resize(...size, side); play.look(); play.again(); }
  }
  async function lost() {
    if (over) return;
    show(flat());
    if (++tries > 2) return;
    await new Promise((r) => setTimeout(r, 1500));
    const again = !over && await solid();
    if (!again) return;
    if (over) again.destroy(); else show(again);
  }
  const built = await solid();
  if (!root.isConnected) { built?.destroy(); return; } // closed again in the meantime
  show(built ?? flat());
  const sound = createSound(ctx.audio);
  sound.mute(muted);

  // Which line of the address book belongs to the name on a message. It goes by the name alone, so it gives nothing away.
  const inUse = new Map(mail.MESSAGES.filter((m) => m.real).map((m) => [m.from, m.address.split('@')[1]]));
  function claimed() {
    const from = play.message?.from ?? '';
    if (from.includes(mail.COMPANY.name) || mail.PEOPLE.some((p) => p.name === from)) return mail.COMPANY.domain;
    return inUse.get(from) ?? mail.KNOWN.find((k) => from.includes(k.name.split(' ')[0]))?.domain;
  }
  const ui = createUi(root, {
    company: mail.COMPANY, known: mail.KNOWN, still, claimed,
    onBook: () => sound.book(),
    onSound: () => { muted = !muted; store.set('phish.mute', muted); sound.mute(muted); ui.sound(muted); if (!muted) sound.pick(); },
  });
  ui.sound(muted);

  const memory = {
    round: store.get('phish.round', 0), // the furthest round so far, 0 for a newcomer
    lifted: store.get('phish.round', 0) > 0,
    reached(n) { if (n > memory.round) { memory.round = n; store.set('phish.round', n); } },
    save(ids) { store.set('phish.seen', ids.slice(-48)); },
    best(streak) { const old = store.get('phish.best', 0); if (streak > old) store.set('phish.best', streak); return { streak: Math.max(old, streak), fresh: streak > old && streak > 0 }; },
  };
  const game = createGame({ mail: mail.MESSAGES, people: mail.PEOPLE, inside: mail.INSIDE, domains: [mail.COMPANY, ...mail.KNOWN].map((k) => k.domain), seen: store.get('phish.seen', []) });
  const play = createPlay({ game, mail, house, ui, sound, still, memory, view });

  /* ---------- where the building may stand ---------- */

  const watching = () => ui.spot.classList.contains('watch');
  // Beside the sheet on wide windows. On narrow ones above it, in the room that the sheet of the moment leaves.
  function free() {
    const [w, height] = size;
    if (side) return { x: 18, y: 78, w: ui.desk.offsetLeft - 46, h: height - 78 - 26, end: height };
    // where the sheet lies once it has landed. While a window is being lost nothing lies there, and the building gets that room as well
    const top = watching() ? height * 0.6 : ui.desk.offsetTop + ui.spot.offsetTop;
    return { x: 6, y: 66, w: w - 12, h: clamp(top - 76, height * 0.16, height * 0.5), end: top }; // end: here the sheet begins
  }
  // Close to a window that stands above the sheet: the note goes over it and the sheet begins below it, and it gets all the room between
  // them. aim() leaves a part of its box free above and below, which is given back here. Without room for both the window comes first,
  // and where a long message leaves next to nothing of the building it stays as it was.
  function between(all) {
    const { x, y, w, h, end } = all, low = Math.min(y + h, end - 10), high = low - y - NOTE < 84 ? Math.max(y - 4, low - 84) : y + NOTE, tall = (low - high) / 0.78;
    return low - high < 48 ? all : { x, w, y: (high + low - tall) / 2, h: tall };
  }
  // The camera: the whole building, or the window of one person. near: 1 to read, 2 to watch what happens
  function view(i = null, near = 0, slow = 0) {
    if (size[0]) box = free();
    root.classList.toggle('near', near === 2);
    house.view(near === 2 && !side ? between(box) : box, near === 2 || (near === 1 && !side) ? i : null, near < 2 ? 0.23 : !side && watching() ? 0.6 : 0.46, slow);
  }
  function measure() {
    const w = root.clientWidth, height = root.clientHeight;
    if (!w || !height) return;
    size = [w, height];
    side = w / height > 1.05 && w >= 640;
    root.classList.toggle('side', side);
    ui.resized();
    house.resize(w, height, side);
    play.look();
  }

  let since = 1; // the last picture of the building was so long ago
  const loop = ticker(root, (dt) => {
    if (house.crawls) show(flat()); // this graphics chip is no help
    if (root.clientWidth !== size[0] || root.clientHeight !== size[1]) measure();
    play.step(dt);
    house.step(dt);
    since += dt;
    if (!house.calm || since > 0.024) { house.draw(since); since = 0; }
    ui.place((i) => house.rect(i), box);
  });

  /* ---------- pointer and keys ---------- */

  const at = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onBuilding = (e) => !e.target.closest('.phish-desk > *, .phish-book, button');
  root.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (e.pointerType === 'mouse') {
      ui.hand(play.phase === 'point' && e.target.closest('.phish-sheet') ? x : null, y);
      const i = onBuilding(e) ? house.pick(x, y) : -1;
      root.classList.toggle('on-window', i >= 0);
      play.over(i < 0 ? null : i);
    }
    house.lean?.(x / size[0] - 0.5, y / size[1] - 0.5);
  }, { signal });
  // A press ends a title, or hurries a sheet on its way. What comes then may already lie under the finger when it goes up, and that is
  // not meant: the press has done its work.
  let used = false;
  root.addEventListener('pointerdown', (e) => {
    sound.wake();
    used = play.busy && !e.target.closest('button');
    if (used) play.skip(e.timeStamp);
  }, { signal });
  root.addEventListener('click', (e) => { if (used && e.detail) e.stopPropagation(); used = false; }, { signal, capture: true });
  // a closer look at a window, and back. The second click of a double one counts for nothing, or it would lead straight back
  let went = -TWICE;
  root.addEventListener('click', (e) => {
    if (!onBuilding(e) || e.timeStamp - went < TWICE) return;
    went = e.timeStamp;
    const i = house.pick(...at(e));
    if (ui.bookOpen) ui.book(false); else play.visit(i < 0 ? null : i);
  }, { signal });
  root.addEventListener('pointerleave', () => { play.over(null); ui.hand(null); }, { signal });

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    sound.wake();
    const key = e.key.toLowerCase();
    if (key === 'escape' && (play.phase === 'point' || ui.bookOpen || play.visiting)) { e.preventDefault(); if (ui.bookOpen) ui.book(false); else if (play.visiting) play.visit(null); else play.back(); }
    else if ((key === 'enter' || key === ' ') && !e.repeat && play.busy && !e.target.closest?.('button')) { e.preventDefault(); play.skip(e.timeStamp); }
    else if (e.repeat && 'drb'.includes(key)) return; // a key that is held down decides only once
    else if (key === 'd') play.deliver();
    else if (key === 'r') play.report();
    else if (key === 'b') ui.book(!ui.bookOpen);
    else if ((key === 'arrowdown' || key === 'arrowup') && !e.target.closest?.('.phish-card')) { // these scroll a card that has the focus
      const all = [...ui.desk.querySelectorAll('button:not([hidden]), [role="button"]')].filter((n) => n.offsetParent && !n.closest('[inert]')), i = all.indexOf(document.activeElement);
      if (!all.length) return;
      e.preventDefault();
      all[(i + (key === 'arrowdown' ? 1 : i < 0 ? 0 : -1) + all.length) % all.length].focus();
    }
  }, { signal, capture: true });

  const watch = new ResizeObserver(measure);
  watch.observe(root);
  measure();
  play.start(memory.round > 1 ? Math.min(memory.round, ROUNDS.length) : 1, { newcomer: memory.round === 0 });
  measure();

  return {
    destroy() {
      gone.abort();
      over = true;
      loop.stop();
      watch.disconnect();
      play.destroy();
      sound.destroy();
      house.destroy();
      ui.destroy();
    },
  };
}
