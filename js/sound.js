// Everything that is heard comes through here: one AudioContext, one switch for all of it, and the speaker in the menu bar.
// The games play on the context themselves, js/stage.js hands them audio(). The page has seven small sounds, see js/touches.js:
//   hear('step', { where: 0.3 })
// They answer what somebody has just done. Nothing sounds by itself, and before the first press no browser would allow it.
//
// An iPhone has two rules of its own:
// 1. On silent it mutes what a page plays, unless the page says that this is what somebody came for, as with a film. An open game says so,
//    and a coin until it lies still. The music of other apps stops for it, so it is taken back as soon as the game is muted or closed.
//    The other small sounds never say it: they are heard when the phone rings, and the music goes on.
// 2. Sound starts only in a click, by a key or at the end of a touch, not when the finger goes down. The older ones do not even count what
//    a click has started. So the press itself wakes it, and every press looks whether it is still awake.
import { coarse, flags, h, store } from './core.js';

const PLACES = '#city, #queue, #coins, #labs, #contact'; // here a press may be followed by a sound
let ac = null, kind = 'auto', game = false, coin = 0, rest = 0, seen = [0, 0];
let muted = store.get('mute', false), button = null;
let make = null, kit = null, due = [], pressed = false;

/* ---------- awake or asleep ---------- */

function tell() {
  const type = !muted && (game || coin) ? 'playback' : 'auto';
  if (!navigator.audioSession || type === kind) return;
  kind = type;
  try { navigator.audioSession.type = type; } catch { /* then the switch on its side decides */ }
}
const sleep = () => ac?.suspend().catch(() => {});
function wake() {
  ac ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state !== 'running') ac.resume().then(play).catch(() => {}); // suspended, or on iOS after a call: interrupted
  clearTimeout(rest);
  if (!game) rest = setTimeout(sleep, 30000); // nobody has touched anything for a while: it costs a phone its battery
  return ac;
}

// For the games. audio(): the context, awake if the browser allows it. audio(false): nothing to hear for now.
export function audio(on = true) {
  game = on;
  tell();
  if (on) { speaker(); return wake(); }
  clearTimeout(rest);
  rest = setTimeout(sleep, 300); // not before the last sound has faded
  return ac;
}

for (const press of ['touchend', 'click', 'keydown']) {
  addEventListener(press, (e) => {
    if (press === 'touchend' && !e.cancelable) return; // the finger has scrolled
    pressed = true;
    if (muted || !(game || e.target.closest?.(PLACES) || (!ac && !coarse()))) return; // with a mouse the machines in the labs need no press to open
    fetchKit();
    try { wake(); } catch { return; }
    const { state, currentTime: clock } = ac, now = performance.now();
    // Back from another app, an iPhone may say that it is running while its clock stands still. Then only a pause helps.
    if (now - seen[0] > 600) { if (state === 'running' && clock === seen[1]) ac.suspend().then(() => ac.resume()).catch(() => {}); seen = [now, clock]; }
    if (!game && !kit) setTimeout(ready, 60); // when the press has been answered
  }, { capture: true, passive: true });
}
// Waking takes a moment, in Firefox half a second or more. Once it is allowed to wake at all, it gets a head start: when the mouse reaches
// something that can be heard, and when a finger or the mouse goes down on it.
for (const near of ['pointerover', 'pointerdown']) {
  addEventListener(near, ({ target, pointerType }) => {
    if (near === 'pointerdown' && (pointerType === 'mouse' || target.closest?.('button'))) fetchKit();
    if (!ac || muted || game || (near === 'pointerover' && (pointerType !== 'mouse' || ac.state === 'running'))) return;
    if (target.closest?.(PLACES) && target.closest('button, .grip, .q-card, .pawn, canvas')) wake();
  }, { capture: true, passive: true });
}

// While the tab is in the background a game holds its breath: the clock of the sound stands still. The small sounds are over then.
document.addEventListener('visibilitychange', () => {
  if (!ac) return;
  if (document.hidden) { end(); sleep(); } else if (game) audio();
});

/* ---------- the small sounds ---------- */

const fetchKit = () => { if (make === null) { make = 0; import('./touches.js').then((m) => { make = m.createTouches; play(); }, () => { make = null; }); } };
const ready = () => { try { if (make && ac && !muted) kit ??= make(ac); } catch { make = 0; } return kit; };
function end() { due = []; kit?.end(); kit = null; }

// aloud: for so many seconds it is also heard on an iPhone that is on silent. late: how many milliseconds late is still in time
export function hear(name, { aloud = 0, late = 350, ...how } = {}) {
  if (muted || document.hidden || !(navigator.userActivation?.hasBeenActive ?? pressed)) return;
  try {
    if (aloud) { clearTimeout(coin); coin = setTimeout(() => { coin = 0; tell(); }, aloud * 1000); tell(); }
    due.push([name, how, performance.now() + late]);
    fetchKit();
    wake();
    play();
  } catch { due = []; /* no sound here: the page goes on without */ }
}
// While the context sleeps its clock stands still, and everything asked for would sound at once when it wakes up.
function play() {
  if (!due.length || ac?.state !== 'running' || !ready()) return;
  for (const [name, how, until] of due.splice(0)) if (performance.now() < until) kit[name](how);
  speaker();
}
addEventListener('flagfound', (e) => hear('flag', { last: e.detail.count === flags.total }));

/* ---------- the switch ---------- */

export const isMuted = () => muted;
export function mute(on) {
  muted = on;
  store.set('mute', on);
  if (on) { end(); tell(); clearTimeout(rest); rest = setTimeout(sleep, 300); }
  draw();
}

// It comes with the first sound. Whoever has turned the sound off finds it there on the next visit.
function speaker() {
  const next = document.querySelector('.nav-cta');
  if (button || !next) return;
  button = h('button', {
    class: 'nav-sound', type: 'button', onclick: () => { mute(!muted); hear('lid', { n: 3, late: 1500 }); },
    html: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.2L11.5 18V6L7.2 9.5z"/><path class="on" d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8"/><path class="off" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>',
  });
  draw();
  next.before(button);
  document.getElementById('nav').classList.add('heard'); // the name makes room on a small phone
}
function draw() {
  button?.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  button?.classList.toggle('muted', muted);
}
if (muted) speaker();
