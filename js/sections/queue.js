// The queue: a stack of five alerts to pick up and throw. Right means threat, left means fine.
// A thrown card turns over in the air and lands with the truth on its back. Throw it again to file it.
//
// What keeps it quick:
//   In the hand, a card is not on a spring. The spot you hold stays exactly under the finger, and the card leans around it.
//   While something moves, nothing is laid out and nothing is painted. Whatever moves is a finished sheet that the
//   graphics card only shifts. The next sheets are made ready in the calm between two throws.
//   Only two cards are ever really on the table, the top one and the one below it. The rest is one block of blank boards.
//   A card keeps its size from the first throw to the last, so the page around it never moves.
//   You can catch a card at any moment, also in mid-air. At rest nothing runs at all.
//
// The words live in queue-data.js, the large type is set by queue-type.js, the pictures are in img/queue.

import { reduced, store, clamp, onSize, h } from '../core.js';
import { breathe } from '../city/pace.js';
import { ME } from '../me.js';
import { hear } from '../sound.js';
import { ALERTS } from './queue-data.js';
import { learn, setTitle, setLines } from './queue-type.js';

const SIZE = 5;
const WIDE = 560;  // same breakpoint as the container query in queue.css
const SHORT = 860; // in a window lower than this a wide card is set tighter, so it fits together with its buttons
const EYE = 1900;  // how far the eye is from the table, in pixels
const RAD = Math.PI / 180;

/* ---------- springs ---------- */

// A spring that is solved, not stepped: it moves the same at 30, 60 or 120 pictures a second, and a late picture only
// means a later spot on the same path. `time` is one full swing in seconds, `damp` is 1 when it does not swing at all.
const spring = (v, time, damp, eps = 0.05) => ({ v, to: v, s: 0, time, damp, eps });

function step(p, dt) {
  const d = p.v - p.to;
  if (Math.abs(d) < p.eps && Math.abs(p.s) < p.eps * 12) {
    if (!d && !p.s) return false;
    p.v = p.to; p.s = 0;
    return true; // one last picture, exactly in place
  }
  const w = (2 * Math.PI) / p.time, z = Math.min(p.damp, 0.999), q = w * Math.sqrt(1 - z * z);
  const e = Math.exp(-z * w * dt), cos = Math.cos(q * dt), sin = Math.sin(q * dt), a = (p.s + z * w * d) / q;
  const now = e * (d * cos + a * sin);
  p.v = p.to + now;
  p.s = e * q * (a * cos - d * sin) - z * w * now;
  return true;
}

const place = (p, v) => { p.v = p.to = v; p.s = 0; };

// How things move here
const HOME = { time: 0.38, damp: 0.76 };  // let go: back to the stack
const RISE = { time: 0.42, damp: 0.84 };  // the next card comes up
const OUT = { time: 0.32, damp: 0.95 };   // thrown: a little further out
const BACK = { time: 0.42, damp: 0.86 };  // and home again, on its other face
const DEAL = { time: 0.54, damp: 0.86 };

/* ---------- small drawings ---------- */

const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  right: icon('M4 12h15M12.5 5l7 7-7 7'),
  left: icon('M20 12H5M11.5 5l-7 7 7 7'),
  check: icon('M5 12.8l4.4 4.4L19 7.6'),
  cross: icon('M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2'),
};

// The corner of a clue, folded over. The first shape is bare card and hides the corner that is no longer there.
const FOLD = '<svg class="q-fold" viewBox="0 0 40 40" aria-hidden="true"><g class="q-bare"><path d="M54 -14V38L38 54H-14z" fill="var(--board)"/><path d="M40 0Q37 37 0 40z" fill="url(#q-crease)"/></g><path d="M40 0L9 3Q3 3 3 9L0 40z" fill="url(#q-flap)"/></svg>';
const FOLD_DEFS =
  '<linearGradient id="q-flap" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="20" y2="20"><stop stop-color="#fff0d8"/><stop offset=".62" stop-color="#ffdfae"/><stop offset="1" stop-color="#e2b574"/></linearGradient>' +
  '<linearGradient id="q-crease" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="28.5" y2="28.5"><stop stop-color="#021a1f" stop-opacity=".34"/><stop offset="1" stop-color="#021a1f" stop-opacity="0"/></linearGradient>';

// The two shadows of a card, drawn once, very small, and stretched into place. They look the same as shadows drawn by
// the browser. The margins are the ones in queue.css.
function shadows(W, H) {
  const soft = (margin, grow, blur, radius, alpha, k) => {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.round((W + margin * 2) * k); c.height = Math.round((H + margin * 2) * k);
    const x = (margin - grow) * k, w = (W + grow * 2) * k, t = (H + grow * 2) * k, r = radius * k, away = c.width * 2;
    g.shadowColor = `rgba(2, 26, 31, ${alpha})`; g.shadowBlur = blur * k; g.shadowOffsetX = away;
    g.beginPath();
    g.moveTo(x - away + r, x);
    g.arcTo(x - away + w, x, x - away + w, x + t, r); g.arcTo(x - away + w, x + t, x - away, x + t, r);
    g.arcTo(x - away, x + t, x - away, x, r); g.arcTo(x - away, x, x - away + w, x, r);
    g.fill();
    return c;
  };
  return { near: soft(16, 0, 9, 26, 0.42, 0.4), far: soft(70, -2, 42, 40, 0.5, 0.2) };
}

// A canvas that only holds a finished bitmap goes to the graphics card as it is: as small as it was drawn, and the
// browser never has to draw it again, however it is stretched. Pictures and ordinary canvases do not get that.
const BITMAPS = 'ImageBitmapRenderingContext' in window && 'createImageBitmap' in window;
async function show(el, source) {
  const bitmap = BITMAPS && (await createImageBitmap(source));
  if (el.width !== source.width || el.height !== source.height) { el.width = source.width; el.height = source.height; }
  if (bitmap) el.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
  else { const g = el.getContext('2d'); g.clearRect(0, 0, el.width, el.height); g.drawImage(source, 0, 0); }
}

/* ---------- dealing ---------- */

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Two or three threats in every hand. The next hand is always the five left out of the last one,
// so the same alert never comes back twice in a row.
function pick(last) {
  if (last) return shuffle(ALERTS.filter((a) => !last.includes(a)));
  const threats = Math.random() < 0.5 ? 2 : 3;
  const bad = shuffle(ALERTS.filter((a) => a.threat)).slice(0, threats);
  const fine = shuffle(ALERTS.filter((a) => !a.threat)).slice(0, SIZE - threats);
  return shuffle([...bad, ...fine]);
}

// How big the large type may get on each kind of card
const TYPE = {
  phone: { title: { best: 38, min: 28, max: 50, lines: 3, narrowest: 84 }, verdict: 104, score: 64, slide: 58 },
  short: { title: { best: 48, min: 36, max: 60, lines: 2, narrowest: 90 }, verdict: 188, score: 128, slide: 56 },
  wide: { title: { best: 62, min: 40, max: 74, lines: 2, narrowest: 92 }, verdict: 188, score: 126, slide: 62 },
};
const STRIP = 46;  // on a phone, this much of the picture stays when the longest clue is open
const PLATE = 128; // and at least this much when none is

// What moves is written only when it has changed
const put = (el, t) => { if (el.t !== t) el.style.transform = el.t = t; };
const fade = (el, o) => { const s = o.toFixed(3); if (el.o !== s) el.style.opacity = el.o = s; };

// No single word on the last line, also in browsers that do not know text-wrap: pretty
const tied = CSS.supports('text-wrap', 'pretty') ? (text) => text : (text) => text.replace(/ (\S+)$/, '\u00a0$1');

/* ---------- the section ---------- */

export default async function mount(section) {
  const wrap = section.querySelector('.q-wrap');
  const game = section.querySelector('.q-game');
  const stack = section.querySelector('.q-stack');
  section.querySelector('.q-defs defs').insertAdjacentHTML('beforeend', FOLD_DEFS);

  let hand = pick();
  let cards = [];          // the five alerts, first to last, then the result card at the bottom of the stack
  let strays = [];         // cards of an old hand that are still flying off
  let at = 0;              // index of the card on top
  let calls = [];          // { alert, threat, right, looked } one per decision
  let phase = 'wait';      // wait > decide > read > decide > ... > result
  let landing = false;     // decided, but the card is still in the air
  let best = store.get('queue-best');
  let isBest = false;
  let touched = false;     // has the visitor moved a card yet
  let grab = null;         // the hand: which card, where it holds it, where it is
  let swallow = false;     // the click that follows a throw is not a click
  let stretches = true;    // false when the typeface has no width axis (fallback font)
  let view = { W: 0, H: 600, wide: true, short: false, type: TYPE.wide };

  const probe = h('div', { class: 'q-probe', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'q-bar' });
  const rail = h('div', { class: 'q-rail' }, bar);
  const live = h('p', { class: 'sr', role: 'status', 'aria-live': 'polite' });

  // Everything under the second card: blank boards in one sheet, and the wide shadow of the stack on the table
  const boards = Array.from({ length: SIZE }, () => h('i'));
  const pile = h('div', { class: 'q-pile', 'aria-hidden': 'true' }, boards);
  const ground = h('canvas', { class: 'q-far q-ground', 'aria-hidden': 'true' });
  const heap = { x: spring(0, 0.42, 0.84), y: spring(0, 0.42, 0.7), r: spring(0, 0.42, 0.7, 0.005) };

  stack.replaceChildren(ground, pile);
  game.classList.add('is-live');
  game.append(rail, live);
  wrap.append(probe);

  /* ---------- building ---------- */

  function clue(alert, c, i) {
    const id = `queue-${alert.id}-${i}`;
    const k = { open: false, seen: false, turn: spring(0, 0.4, 0.8, 0.002), slide: spring(0, 0.34, 0.92), held: 0 };
    k.ask = h('div', { class: 'q-ask', html: `<span>${c.ask}</span>${FOLD}`, 'aria-hidden': 'true' });
    k.find = h('div', { class: 'q-find', id, 'aria-hidden': 'true' }, h('p', { class: 'q-was', 'aria-hidden': 'true' }, c.ask), h('p', {}, tied(c.find)), c.log && h('p', { class: 'mono' }, c.log));
    k.button = h('button', { class: 'q-turn', type: 'button', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': c.ask, onclick: () => turnClue(k) });
    k.el = h('li', { class: 'q-clue' }, k.ask, k.button, k.find);
    return k;
  }


  function makeCard(alert, i) {
    const c = {
      alert, i, awake: false, flying: false, gone: false, out: false, past: false, mute: 0, clues: [],
      x: spring(0, 0.38, 0.76), y: spring(0, 0.38, 0.76), r: spring(0, 0.34, 0.66, 0.01),
      tx: spring(0, 0.26, 0.96, 0.02), ty: spring(0, 0.26, 0.96, 0.02),          // tilt
      turn: spring(0, 0.44, 0.84, 0.08),                                          // 0 is face up, 180 is the back
      lift: spring(0, 0.28, 0.96, 0.002), cast: spring(0, 0.4, 0.96, 0.004),      // height, and the wide shadow of the top card
      sheet: spring(0, 0.34, 0.92), peek: spring(0, 0.34, 0.92),                  // phones: the words slide over the picture
      // No two cards are ever put down quite the same way
      tip: (i % 2 ? 1 : -1) * (1 + Math.random() * 1.5), slip: (Math.random() - 0.5) * 12,
    };
    const id = `queue-card-${i}`;
    if (alert) {
      c.clues = alert.clues.map((k, n) => clue(alert, k, n));
      c.title = h('h3', { class: 'q-title', id });
      const slide = (way, words, arrow) => h('div', { class: 'q-slide', 'data-way': way }, h('div', { html: arrow }), h('div', { class: 'q-word', 'data-words': words }));
      c.slides = [slide('threat', 'Threat', ICON.right), slide('fine', 'It’s fine', ICON.left)];
      c.art = h('img', { class: 'q-art', alt: '', decoding: 'async', draggable: 'false' });
      c.artSmall = h('source', { type: 'image/avif' }); // half the size, for browsers that read it
      c.look = h('div', { class: 'q-look' }, h('picture', {}, c.artSmall, c.art), c.slides);
      c.plate = h('div', { class: 'q-plate', 'aria-hidden': 'true' }, c.look);
      c.words = h('div', { class: 'q-sheet' },
        h('p', { class: 'q-meta' }, h('span', {}, alert.from), h('span', { class: 'num' }, alert.time)),
        c.title, h('p', { class: 'q-text' }, tied(alert.text)),
        h('ul', { class: 'q-clues' }, c.clues.map((k) => k.el)));
      c.front = h('div', { class: 'q-face q-front' }, c.words, c.plate);
      c.verdicts = ['', 'is-off'].map((off, n) => h('h3', { class: `q-verdict ${off}`, id: `${id}-${n}` })); // what it says if you called it fine, and if you called it a threat
      c.back = h('div', { class: 'q-face q-back', 'data-kind': alert.threat ? 'threat' : 'fine' }, h('div', { class: 'q-said' }, c.verdicts),
        h('div', { class: 'q-words' },
          h('div', { class: 'q-why' }, h('h4', {}, 'What gave it away'), h('p', {}, tied(alert.why))),
          h('div', { class: 'q-note' }, h('h4', {}, 'What I would tell the partner'), h('p', {}, tied(alert.note)))));
      c.back.inert = true;
    } else {
      c.front = h('div', { class: 'q-face q-final' });
    }
    c.shade = h('div', { class: 'q-shade' });
    c.near = h('canvas', { class: 'q-near', 'aria-hidden': 'true' });
    c.far = h('canvas', { class: 'q-far', 'aria-hidden': 'true' });
    c.body = h('div', { class: 'q-body' }, c.back, c.front, c.shade);
    c.el = h('article', { class: 'q-card', tabindex: '-1', 'data-at': 'off', 'aria-labelledby': alert ? id : 'queue-score' }, c.far, c.near, c.body);
    return c;
  }

  // Where card c rests when d cards lie above it
  const rest = (c, d) => (d <= 0 ? [0, 0, 0] : view.wide ? [c.slip + d * 1.5, d * 6, c.tip] : [c.slip * 0.3, d * 6.5, c.tip * 0.42]);

  function settle(c, how = HOME) {
    const [x, y, r] = rest(c, c.i - at);
    Object.assign(c.x, how, { to: x });
    Object.assign(c.y, how, { to: y });
    c.r.to = r;
    c.awake = true;
    wake();
  }

  function build() {
    makeCards();
    layout();
  }
  function makeCards() {
    cards.forEach((c) => { if (!strays.includes(c)) c.el.remove(); });
    cards = [...hand, null].map(makeCard);
    // In the order of play, so a reader meets them the same way. Who lies on top is a matter of z-index.
    stack.append(...cards.map((c) => c.el));
    drawResult();
    order();
  }

  // Who is on the table, and who can be reached by pointer, keyboard or screen reader: only the top card
  function order() {
    cards.forEach((c, i) => {
      if (c.gone || c.flying) return;
      c.el.inert = i !== at;
      c.el.classList.toggle('is-top', i === at && !!c.alert);
      if (i === at) c.el.dataset.at = 'top';
      c.cast.to = i === at ? 1 : 0;
    });
  }

  // What the next move will need is put on the table and painted now, while nothing moves
  function ready() {
    const top = cards[at], next = cards[at + 1];
    top.el.classList.add('is-ready');
    if (next && next.el.dataset.at === 'off') {
      const [x, y, r] = rest(next, 1);
      place(next.x, x); place(next.y, y); place(next.r, r);
      paint(next);
      next.el.dataset.at = 'next';
    }
    boards.forEach((b, i) => { const d = i + 1 - at; b.dataset.d = d < 2 ? '' : d; }); // board i stands in for card i + 1
  }

  /* ---------- fitting ---------- */

  let tallest = { key: '', H: 0 };

  function layout() {
    const W = stack.clientWidth;
    if (!W) return;
    letGo();
    const wide = W >= WIDE, short = wide && innerHeight < SHORT;
    const type = TYPE[!wide ? 'phone' : short ? 'short' : 'wide'];
    Object.assign(view, { W, wide, short, type });
    game.classList.toggle('is-short', short);
    game.classList.add('is-measuring'); // every face takes its natural height, clues closed

    const left = cards.filter((c) => !c.gone && !c.flying);
    const pad = parseFloat(getComputedStyle(left[0].front).paddingLeft), measure = W - 2 * pad;
    const best = Math.min(type.title.best, wide ? Math.max(W * 0.084, type.title.min) : Infinity);
    const room = (wide ? left[0].plate?.clientWidth || measure * 0.34 : measure) - 40;
    for (const c of left) {
      if (!c.alert) { setScore(c, measure); continue; }
      const file = `img/queue/${c.alert.id}-${wide ? 'tall' : 'wide'}`;
      if (c.art.getAttribute('src') !== `${file}.webp`) { c.artSmall.srcset = `${file}.avif`; c.art.src = `${file}.webp`; }
      if (stretches) setTitle(c.title, c.alert.title, measure, { ...type.title, best });
      else c.title.textContent = c.alert.title;
      c.verdicts.forEach((el, threat) => {
        const words = verdictWords(c.alert, !!threat);
        if (stretches) setLines(el, words, measure, type.verdict);
        else el.replaceChildren(...words.map((w) => h('span', { class: 'q-line' }, w + ' ')));
      });
      for (const s of c.slides) {
        const word = s.lastChild, text = word.dataset.words;
        if (stretches) setLines(word, wide ? text.split(' ') : [text], room, type.slide, 112);
        else word.textContent = text;
      }
    }

    // How tall does a card have to be so that nothing on any side is ever cut off? All cards get that height, for good.
    let H = parseFloat(getComputedStyle(stack).getPropertyValue('--room')) || 600; // the same for every hand: see css/queue.css
    for (const c of left) {
      if (!c.alert) { H = Math.max(H, c.front.offsetHeight); continue; }
      let front;
      if (wide) front = c.front.offsetHeight;
      else {
        c.closed = c.words.offsetHeight;
        const more = Math.max(...c.clues.map((k) => k.find.offsetHeight - k.ask.offsetHeight));
        front = pad + c.closed + Math.max(PLATE, STRIP + more);
      }
      c.need = [front, c.back.offsetHeight];
      H = Math.max(H, ...c.need);
    }
    game.classList.remove('is-measuring');
    const key = `${W} ${short} ${stretches}`;
    if (tallest.key !== key) tallest = { key, H: 0 };
    H = tallest.H = Math.max(tallest.H, Math.ceil(H)); // a later hand never makes the page jump back
    view.H = H;
    stack.style.height = H + 'px';
    rail.style.setProperty('--rail', H - 110 + 'px');

    const cast = shadows(W, H);
    for (const c of left) { show(c.near, cast.near); show(c.far, cast.far); }
    show(ground, cast.far);
    boards.forEach((b, i) => {
      const c = cards[i + 1], [x, y, r] = rest(c, i + 1);
      b.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg)`;
      b.className = c.alert ? '' : 'is-last';
    });

    for (const c of left) {
      if (c.alert && !wide) c.plate.style.height = H - pad - c.closed + 'px';
      else if (c.alert) c.plate.style.height = '';
      for (const k of c.clues) { place(k.slide, 0); endTurn(k); put(k.el, ''); }
      if (!wide && c.clues.filter((k) => k.open).length > 1) c.clues.forEach((k, i) => showClue(k, k.open && !c.clues.slice(0, i).some((o) => o.open)));
      if (c.alert) { place(c.sheet, 0); place(c.peek, !wide && c.clues.some((k) => k.open) ? -(c.words.offsetHeight - c.closed) / 2 : 0); paintSheet(c); }
      if (phase === 'wait') continue;
      const [x, y, r] = rest(c, c.i - at);
      if (!landing || c.i !== at) { place(c.x, x); place(c.y, y); place(c.r, r); }
      paint(c);
    }
    restHeap();
    if (phase !== 'wait') { for (const p of [heap.x, heap.y, heap.r]) place(p, p.to); }
    paintHeap();
  }

  const restHeap = () => { heap.x.to = view.wide ? -at * 1.5 : 0; heap.y.to = -at * (view.wide ? 6 : 6.5); heap.r.to = 0; };

  /* ---------- words on the backs ---------- */

  function verdictWords(alert, threat) {
    if (alert.threat) return ['Threat.', threat ? 'You caught it.' : 'It got past you.'];
    return ['This one was fine.', threat ? 'False alarm.' : 'Good call.'];
  }

  const count = () => ({
    right: calls.filter((c) => c.right).length,
    missed: calls.filter((c) => c.alert.threat && !c.threat).length,
    alarms: calls.filter((c) => !c.alert.threat && c.threat).length,
    looked: calls.reduce((sum, c) => sum + c.looked, 0),
    all: calls.every((c) => c.threat) ? 'threat' : calls.every((c) => !c.threat) ? 'fine' : '',
  });

  function scoreWords({ right, missed, alarms }) {
    return [
      `${right} of ${SIZE} right.`,
      missed
        ? { cls: 'is-bad', text: (missed === 1 ? '1 threat missed.' : `${missed} threats missed.`) }
        : 'No threats missed.',
      alarms ? (alarms === 1 ? '1 false alarm.' : `${alarms} false alarms.`) : 'No false alarms.',
    ];
  }

  // One honest line about how it went. Missing a threat is always worse than raising a false alarm.
  function dryLine({ right, missed, alarms, looked, all }) {
    const word = (k) => ['no', 'one', 'two', 'three'][k], up = (s) => s[0].toUpperCase() + s.slice(1);
    if (right === 0) return 'Zero of five is surprisingly hard to do. Reverse every call and you would be excellent at this.';
    if (all === 'threat') return 'You called everything a threat. Nothing will ever get past you, and by Friday nobody will be reading your alerts.';
    if (all === 'fine') return 'You called everything fine. It is a very peaceful way to work, right up to the day somebody pays the wrong invoice.';
    if (right === SIZE && !looked) return 'Five of five without turning over a single clue. Either you do this for a living or you should buy a lottery ticket.';
    if (right === SIZE) return 'Nothing got past you, and nobody got a phone call they did not need.';
    if (!alarms) return `${up(word(missed))} got past you. A false alarm costs somebody a few minutes. A missed threat gives an attacker all the time they need, so this is the mistake that counts.`;
    if (!missed) return `You raised ${word(alarms)} false alarm${alarms === 1 ? '' : 's'} and missed nothing. A false alarm costs somebody a few minutes and a little patience. If you have to be wrong, be wrong in this direction.`;
    return `You missed ${word(missed)} and raised ${word(alarms)} false alarm${alarms === 1 ? '' : 's'}. A false alarm is an apology. A missed threat is an incident, so that is where I would look first.`;
  }

  const isDone = () => calls.length === SIZE;

  function setScore(c, measure) {
    const words = scoreWords(isDone() ? count() : { right: 3, missed: 1, alarms: 1 }); // the shortest lines are set the largest
    if (stretches) setLines(c.score, words, measure, view.short && view.W > 820 ? 104 : view.type.score);
    else c.score.replaceChildren(...words.map((w) => h('span', { class: `q-line ${w.cls || ''}` }, (w.text || w) + ' ')));
  }

  // The card at the bottom of the stack. Until the queue is clear it is blank, and only takes up the right amount of room.
  function drawResult() {
    const c = cards[SIZE], done = isDone(), r = count();
    c.score = h('h3', { class: 'q-score', id: 'queue-score' });
    c.prints = (done ? calls : hand.map((alert) => ({ alert, right: true }))).map((call, i) => {
      const told = call.alert.threat ? 'a threat' : 'fine';
      return h('li', { class: `q-print${call.right ? '' : ' is-off'}`, style: { transform: call.right ? '' : `rotate(${i % 2 ? 7 : -8}deg) translateY(5px)` } },
        h('picture', { class: 'q-photo' },
          h('source', { type: 'image/avif', srcset: `img/queue/${call.alert.id}-small.avif` }),
          h('img', { src: `img/queue/${call.alert.id}-small.webp`, alt: '', decoding: 'async', draggable: 'false' })),
        h('span', { class: 'q-mark', html: call.right ? ICON.check : ICON.cross }),
        h('p', { class: 'sr' }, `${call.alert.title} It was ${told}. ${call.right ? 'You got it right.' : 'You got it wrong.'}`));
    });
    c.front.classList.toggle('is-blank', !done);
    const top = best && `Your best: ${best.right} of ${SIZE}`;
    c.front.replaceChildren(
      h('p', { class: 'q-meta' }, h('span', {}, 'Queue clear'), h('span', { class: 'num' }, isBest ? 'Your best yet' : top || '')),
      c.score, h('ul', { class: 'q-prints' }, c.prints), h('p', { class: 'q-dry' }, dryLine(done ? r : { right: 2, missed: 0, alarms: 3 }))); // the longest there is
  }

  /* ---------- the buttons under the stack ---------- */

  const button = (id, text, on, { before = '', after = '', cls = '' }) =>
    h('button', { class: `q-call ${cls}`, type: 'button', 'data-call': id, hidden: true, onclick: on, html: `${before}<span>${text}</span>${after}` });
  const BUTTONS = {
    fine: button('fine', 'It’s fine', () => decide(false), { before: ICON.left }),
    threat: button('threat', 'Threat', () => decide(true), { after: ICON.right }),
    next: button('next', 'Next alert', () => next(), { after: ICON.right }),
    again: button('again', 'Another five', () => phase === 'result' && again(), { after: ICON.right }),
    copy: button('copy', 'Copy result', copy, { cls: 'is-quiet' }),
  };
  bar.append(...Object.values(BUTTONS));

  let lit = '';
  function light(which) { // the button of the side that the card is heading for
    if (which === lit) return;
    lit = which;
    for (const id of ['fine', 'threat']) BUTTONS[id].classList.toggle('is-picked', id === which);
  }

  function showButtons() {
    const now = { decide: ['fine', 'threat'], read: ['next'], result: ['again', 'copy'] }[phase] || [];
    light('');
    bar.classList.remove('is-decided');
    BUTTONS.next.firstChild.textContent = at === SIZE - 1 ? 'See how you did' : 'Next alert';
    for (const [id, b] of Object.entries(BUTTONS)) b.hidden = !now.includes(id);
    if (!reduced()) bar.animate?.([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }

  let saying = 0;
  function announce(text) {
    live.textContent = '';
    clearTimeout(saying);
    saying = setTimeout(() => { live.textContent = text; }, 120);
  }

  // Is the keyboard in here? Ask before changing the page, because hiding a focused button drops the focus.
  // If it was, it moves on to whatever matters next. If not, it is left alone.
  let byKeys = false;
  function hasKeyboard() {
    const yes = byKeys || section.contains(document.activeElement);
    byKeys = false;
    return yes;
  }
  const focusOn = (el) => el?.focus({ preventScroll: true });

  /* ---------- clues ---------- */

  function showClue(k, open) {
    k.open = open;
    if (open) k.seen = true;
    k.el.classList.toggle('is-open', open);
    k.el.classList.toggle('is-seen', k.seen);
    k.button.setAttribute('aria-expanded', open);
    k.find.setAttribute('aria-hidden', !open);
  }

  // A wide card has room for either side of every clue. A phone has not, so there the words slide up over the picture,
  // and opening one clue closes the other. The page is laid out once, at the start; the rest is only movement.
  function turnClue(k, open = !k.open) {
    const c = cards[at];
    if (swallow || phase !== 'decide' || !c.clues.includes(k)) return;
    touched = true;
    const turned = [k, ...(view.wide || !open ? [] : c.clues.filter((o) => o !== k && o.open))];
    const still = reduced();
    const read = () => ({ tall: c.words.offsetHeight, mid: c.clues.map((o) => o.el.offsetTop + o.el.offsetHeight / 2) });
    const old = !view.wide && read();
    if (old) for (const o of turned) o.held = (o.open ? o.find : o.ask).offsetHeight;
    for (const o of turned) { showClue(o, o === k && open); o.turn.to = o.open ? 1 : 0; }
    if (old) {
      const now = read();
      c.sheet.v += now.tall - old.tall;
      c.peek.to = -(now.tall - c.closed) / 2;
      c.clues.forEach((o, i) => { o.slide.v += old.mid[i] - now.mid[i]; });
    }
    if (open) announce([...k.find.children].slice(1).map((p) => p.textContent).join(' '));
    if (still) {
      for (const o of turned) place(o.turn, o.turn.to);
      for (const p of [c.sheet, ...c.clues.map((o) => o.slide)]) place(p, 0);
      place(c.peek, c.peek.to);
      paintSheet(c);
      return;
    }
    for (const o of turned) { o.turning = true; o.el.classList.add('is-turning'); paintClue(o); }
    if (old) { c.front.classList.add('is-sliding'); paintSheet(c); }
    c.busy = true;
    wake();
  }

  function paintClue(k) {
    const t = k.turn.v, first = t < 0.5, up = 1 + Math.sin(clamp(t) * Math.PI) * 0.05;
    const face = first ? k.ask : k.find, other = first ? k.find : k.ask;
    if (k.face !== face) {
      k.face = face;
      for (const [el, on] of [[face, true], [other, false]]) {
        el.style.visibility = on ? 'visible' : 'hidden';
        const rest = (el === k.find) === k.open; // the side that will be up in the end fills its place, the other keeps the size it had
        el.style.display = 'flex';
        if (!view.wide) el.style.cssText += rest ? ';position:relative;top:0;height:auto' : `;position:absolute;left:0;right:0;top:calc(50% - ${k.held / 2}px);height:${k.held}px`;
      }
    }
    put(face, `perspective(900px) rotateX(${(first ? t * 180 : t * 180 - 180).toFixed(2)}deg) scale(${up.toFixed(4)})`);
  }

  function endTurn(k) {
    k.turning = false;
    k.face = null;
    place(k.turn, k.open ? 1 : 0);
    k.el.classList.remove('is-turning');
    for (const el of [k.ask, k.find]) { el.style.cssText = ''; el.t = undefined; }
  }

  function paintSheet(c) {
    const still = !c.sheet.v && !c.sheet.s;
    put(c.words, still ? '' : `translate3d(0, ${c.sheet.v.toFixed(2)}px, 0)`);
    put(c.look, c.peek.v ? `translate3d(0, ${c.peek.v.toFixed(2)}px, 0)` : '');
    for (const k of c.clues) put(k.el, k.slide.v || k.slide.s ? `translate3d(0, ${k.slide.v.toFixed(2)}px, 0)` : '');
  }

  function moveClues(c, dt) {
    let busy = false;
    for (const k of c.clues) if (k.turning) { if (step(k.turn, dt)) { paintClue(k); busy = true; } else endTurn(k); }
    let slid = false;
    for (const p of [c.sheet, c.peek, ...c.clues.map((k) => k.slide)]) if (step(p, dt)) slid = true;
    if (slid) paintSheet(c);
    else c.front.classList.remove('is-sliding');
    c.busy = busy || slid;
    return c.busy;
  }

  /* ---------- playing ---------- */

  function decide(threat, vx = 0, vy = 0) {
    if (phase !== 'decide') return;
    bringUp();
    letGo();
    const c = cards[at], way = threat ? 1 : -1;
    touched = true;
    phase = 'read';
    landing = true;
    calls.push({ alert: c.alert, threat, right: threat === c.alert.threat, looked: c.clues.filter((k) => k.seen).length });
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'queue.call', alert: c.alert.id, said: threat ? 'threat' : 'fine', was: c.alert.threat ? 'threat' : 'fine', title: c.alert.title } }));
    c.verdicts.forEach((el, i) => el.classList.toggle('is-off', !!i !== threat));
    light(threat ? 'threat' : 'fine');
    bar.classList.add('is-decided');
    ready();
    const { right } = calls.at(-1), turn = calls.length;
    if (reduced()) {
      hear('call', { right });
      for (const p of [c.x, c.y, c.r, c.tx, c.ty, c.lift]) place(p, 0);
      place(c.turn, 180 * way);
      paint(c);
      landed();
      return;
    }
    hear('flick', { way });
    // On to the side, over, and home again on its other face
    const far = clamp(Math.abs(c.x.v) + Math.abs(vx) * 0.06, view.W * 0.3, view.W * 0.46);
    Object.assign(c.x, OUT, { to: way * far, s: vx || way * 300 });
    Object.assign(c.y, OUT, { to: clamp(c.y.v + vy * 0.05, -90, 60) - 20, s: vy });
    c.r.to = clamp(c.r.v * 1.4, -9, 9);
    c.tx.to = c.ty.to = c.lift.to = 0;
    c.turn.to = 180 * way;
    c.turn.s = way * clamp(Math.abs(vx) * 0.25, 260, 620);
    c.out = true;
    c.awake = true;
    after(0.36, () => { thud(1); if (calls.length === turn && phase === 'read') hear('call', { right }); }); // not if it has been thrown on already
    after(0.42, () => { if (calls.length === turn) landed(); });
    wake();
  }

  // The card is down. Also called when somebody is quicker than the card.
  function landed() {
    if (!landing) return;
    landing = false;
    const c = cards[at], here = hasKeyboard(), last = calls.at(-1);
    c.front.inert = true;
    c.back.inert = false;
    c.el.setAttribute('aria-labelledby', c.verdicts[+last.threat].id);
    showButtons();
    if (here) focusOn(BUTTONS.next);
    announce(`${verdictWords(c.alert, last.threat).join(' ')} ${c.alert.why}`);
    if (isDone()) finish();
  }

  // The cards underneath feel the landing
  function thud(force) {
    const under = cards[at + 1];
    if (under && under.el.dataset.at === 'next') { under.y.s += 90 * force; under.r.s += (Math.random() - 0.5) * 26 * force; under.awake = true; }
    heap.y.s += 60 * force;
    heap.awake = true;
    wake();
  }

  // If the visitor has scrolled down over the card, its top comes back into view with the next face
  function bringUp() {
    const y = stack.getBoundingClientRect().top;
    if (y < 56) scrollBy({ top: y - 84, behavior: reduced() ? 'instant' : 'smooth' });
  }

  function next(vx = 0, vy = 0, way = vx ? Math.sign(vx) : 0) {
    if (phase !== 'read') return;
    bringUp();
    letGo();
    if (landing) landed();
    const here = hasKeyboard();
    const c = cards[at];
    way ||= c.alert.threat ? 1 : -1;
    ready();
    at++;
    phase = at < SIZE ? 'decide' : 'result';
    c.el.classList.remove('is-top');
    c.el.inert = true;
    if (reduced()) { c.gone = true; c.el.dataset.at = 'off'; }
    else { launch(c, way, vx, vy); hear('flick', { way, loud: 0.6 }); }
    order();
    const top = cards[at];
    settle(top, RISE);
    restHeap();
    heap.awake = true;
    if (reduced()) {
      for (const p of [top.x, top.y, top.r, top.cast, heap.x, heap.y, heap.r]) place(p, p.to);
      paint(top); paintHeap(); ready();
    } else after(0.4, ready);
    showButtons();
    if (here) focusOn(top.el);
    if (phase === 'result') announce(`${here ? '' : scoreWords(count()).map((w) => w.text || w).join(' ')} ${dryLine(count())}`);
    else sayAlert(here);
  }

  const sayAlert = (here) => announce(`Alert ${at + 1} of ${SIZE}. ${here ? '' : cards[at].alert.title} ${cards[at].alert.text}`);

  // Free flight from here: no spring, just speed, spin and gravity
  function launch(c, way, vx = 0, vy = 0) {
    c.flying = true;
    c.awake = true;
    c.out = false;
    c.x.s = way * Math.max(1300 + innerWidth * 0.55, Math.abs(vx));
    c.y.s = clamp(vy, -1200, 900) - 260;
    c.r.s = way * (50 + Math.random() * 60) + c.r.s;
    c.tx.to = c.ty.to = 0;
    c.lift.to = 1;
    c.el.dataset.at = 'air';
    wake();
  }

  // The last call is made, so the result can be written, under the card that still lies on it
  function finish() {
    const r = count();
    const beats = !best || r.right > best.right || (r.right === best.right && r.missed < best.missed);
    isBest = beats && !!best;
    if (beats) { best = { right: r.right, missed: r.missed, alarms: r.alarms }; store.set('queue-best', best); }
    const c = cards[SIZE];
    drawResult();
    setScore(c, view.W - 2 * parseFloat(getComputedStyle(c.front).paddingLeft));
  }

  function again(list = pick(hand)) {
    bringUp();
    const old = cards[at];
    if (old && !reduced()) { strays.push(old); old.el.inert = true; launch(old, 1); }
    hand = list;
    calls = [];
    at = 0;
    isBest = false;
    landing = false;
    later = [];
    phase = 'wait';
    build();
    deal();
  }

  // The block of boards comes in from the right, then the second card, then the first
  function deal() {
    const start = () => {
      const here = hasKeyboard();
      phase = 'decide';
      showButtons();
      if (here) { focusOn(cards[0].el); sayAlert(true); }
      if (!touched) setTimeout(nudge, 1500);
    };
    const [top, under] = cards;
    ready();
    if (reduced()) {
      place(top.x, 0); place(top.y, 0); place(top.r, 0); place(top.cast, 1); paint(top);
      restHeap(); for (const p of [heap.x, heap.y, heap.r]) place(p, p.to); paintHeap();
      stack.classList.add('is-dealt');
      start();
      return;
    }
    const away = innerWidth * (view.wide ? 0.8 : 1.15);
    const from = (o, r) => { place(o.x, away); place(o.y, -view.H * 0.24); place(o.r, r); };
    from(heap, 13); from(under, 20); from(top, 26);
    top.mute = 1; // it comes from the right, but nobody has said "threat"
    place(top.lift, 0.7); place(under.lift, 0.5);
    paintHeap(); paint(under); paint(top);
    stack.classList.add('is-dealt');
    Object.assign(heap.x, DEAL); Object.assign(heap.y, DEAL); restHeap();
    heap.awake = true;
    after(0.08, () => { settle(under, DEAL); under.lift.to = 0; });
    after(0.16, () => { settle(top, DEAL); top.lift.to = 0; });
    after(0.36, start);
    after(0.44, () => thud(0.6));
    after(0.7, () => { Object.assign(heap.x, RISE); Object.assign(heap.y, RISE, { damp: 0.7 }); });
    wake();
  }

  // The first card leans and comes back once, so it is obvious that it moves
  function nudge() {
    const c = cards[0];
    if (touched || grab || phase !== 'decide' || at || c.awake || document.hidden) return;
    c.x.s = 820;
    c.r.s = 26;
    c.awake = true;
    wake();
  }

  async function copy(e) {
    const b = e.currentTarget;
    const words = scoreWords(count()).map((w) => w.text || w).join(' ');
    let turn = '';
    // Framed by another site, or a page that opens only with the key in its address, which is not the visitor's to hand on: no link.
    try { if (window.top === window && location.protocol.startsWith('http') && !document.getElementById('me')) turn = ` Your turn. ${location.origin}${location.pathname}#queue`; } catch { /* framed */ }
    const text = `I tried the practice alerts on ${ME.name}’s site. ${words}${turn}`;
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch { ok = false; }
    const said = ok ? 'Copied' : 'Copying is blocked here';
    b.lastChild.textContent = said;
    announce(said);
    setTimeout(() => { b.lastChild.textContent = 'Copy result'; }, 2200);
  }

  /* ---------- hands ---------- */

  const reach = () => clamp(view.W * 0.26, 84, 180); // how far a card must go to count as thrown

  function down(e) {
    swallow = false;
    if (grab || e.button || e.ctrlKey || !e.isPrimary || (phase !== 'decide' && phase !== 'read')) return;
    const c = cards[at];
    if (!c?.alert || !c.el.contains(e.target)) return;
    const g = grab = { c, id: e.pointerId, mouse: e.pointerType === 'mouse', on: false, moved: false, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, trail: [] };
    // The card hangs from this very spot from now on
    const box = stack.getBoundingClientRect();
    g.homeX = box.left + box.width / 2;
    g.homeY = box.top + box.height / 2;
    g.scroll = g.now = scrollY;
    const x = g.x - g.homeX - c.x.v, y = g.y - g.homeY - c.y.v, a = -c.r.v * RAD, s = 1 + height(c) * 0.03;
    g.ax = (x * Math.cos(a) - y * Math.sin(a)) / s;
    g.ay = (x * Math.sin(a) + y * Math.cos(a)) / s;
    // Held near the top it swings one way, near the bottom the other
    const high = -g.ay / (view.H / 2);
    g.hold = (high < -0.1 ? -1 : 1) * clamp(Math.abs(high) * 1.2, 0.35, 1);
    if (Math.abs(c.x.s) + Math.abs(c.y.s) > 60) pickUp(g); // caught in the air
  }

  function drag(e) {
    const g = grab;
    if (!g || e.pointerId !== g.id) return;
    if (g.mouse && !(e.buttons & 1)) { letGo(); return; } // the button came up where nobody could tell us
    g.x = e.clientX;
    g.y = e.clientY;
    if (!g.moved) {
      const dx = Math.abs(g.x - g.x0), dy = Math.abs(g.y - g.y0);
      // A finger has to move sideways on purpose. Everything else belongs to the page.
      if (g.mouse ? Math.hypot(dx, dy) < 4 : dx < 7 || dx < dy * 1.15) return;
      g.moved = touched = swallow = true;
      if (!g.on) pickUp(g);
    }
    g.trail.push([g.x, g.y, e.timeStamp]);
    while (e.timeStamp - g.trail[0][2] > 90) g.trail.shift();
    wake();
  }

  function pickUp(g) {
    const c = g.c;
    ready();
    g.on = true;
    // It took a few pixels to be sure this is a drag. The card makes up for them in the next few pictures.
    g.lateX = g.x - g.x0; g.lateY = g.y - g.y0;
    g.lx = g.x; g.ly = g.y; g.vx = g.vy = 0;
    c.out = false;
    c.lift.to = 0.62;
    c.el.classList.add('is-held');
    try { c.el.setPointerCapture(g.id); } catch { /* the pointer is already gone */ }
    wake();
  }

  // Puts the card where the spot in the hand is exactly under the finger, however the card leans around it.
  // The same sums as the transform in paint().
  function hang(c) {
    const g = grab, s = 1 + height(c) * 0.03, tx = c.tx.v * RAD, ty = c.ty.v * RAD, r = c.r.v * RAD;
    const px = g.ax * s * Math.cos(ty), pz = -g.ax * s * Math.sin(ty);
    const py = g.ay * s * Math.cos(tx) - pz * Math.sin(tx), z = g.ay * s * Math.sin(tx) + pz * Math.cos(tx);
    const near = EYE / (EYE - z), qx = px * near, qy = py * near;
    place(c.x, g.x - g.lateX - g.homeX - (qx * Math.cos(r) - qy * Math.sin(r)));
    place(c.y, g.y - g.lateY - g.homeY + (g.now - g.scroll) - (qx * Math.sin(r) + qy * Math.cos(r)));
  }

  function follow(c, dt) {
    const g = grab, k = 1 - Math.exp(-dt / 0.045), late = Math.exp(-dt / 0.03);
    const vx = (g.x - g.lx) / dt, vy = (g.y - g.ly) / dt;
    g.vx += (vx - g.vx) * k; g.vy += (vy - g.vy) * k;
    g.lx = g.x; g.ly = g.y;
    g.lateX *= late; g.lateY *= late;
    if (!reduced()) {
      c.r.to = g.hold * 15 * clamp(c.x.v / view.W, -1, 1);
      c.ty.to = clamp(g.vx * 0.006, -9, 9);
      c.tx.to = clamp(-g.vy * 0.005, -6, 6);
    }
    hang(c);
    return Math.abs(g.vx) + Math.abs(g.vy) > 3 || Math.abs(g.lateX) + Math.abs(g.lateY) > 0.05;
  }

  // How fast the hand was moving when it let go, in pixels per second. Zero if it had stopped.
  function speed(trail, now) {
    const a = trail[0], b = trail.at(-1);
    if (!a || b[2] - a[2] < 6 || now - b[2] > 70) return [0, 0];
    return [clamp((b[0] - a[0]) / (b[2] - a[2]) * 1000, -3200, 3200), clamp((b[1] - a[1]) / (b[2] - a[2]) * 1000, -2400, 2400)];
  }

  function drop(e) {
    const g = grab;
    if (!g || e.pointerId !== g.id) return;
    const { c, moved } = g, up = e.type === 'pointerup';
    const [vx, vy] = up ? speed(g.trail, e.timeStamp) : [0, 0];
    if (up && moved) hang(c); // a quick flick may be over before the next picture
    const x = c.x.v, land = x + vx * 0.16; // where it would slide to
    letGo(vx, vy);
    if (!up || !moved || Math.abs(land) < reach() || Math.sign(land) !== Math.sign(x)) return;
    if (phase === 'decide') decide(land > 0, vx, vy);
    else next(vx, vy, Math.sign(land));
  }

  // Opens the hand. Without a throw the card goes back where it belongs, with the speed it had.
  function letGo(vx = 0, vy = 0) {
    const g = grab;
    grab = null;
    if (!g?.on) return;
    const c = g.c;
    if (g.moved) setTimeout(() => { swallow = false; }, 80); // by then the click that follows a drag has come and gone
    c.el.classList.remove('is-held');
    light('');
    c.tx.to = c.ty.to = c.lift.to = 0;
    settle(c);
    c.x.s = vx; c.y.s = vy;
    if (reduced()) { for (const p of [c.x, c.y, c.r, c.tx, c.ty, c.lift]) place(p, p.to); paint(c); }
  }

  function keys(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if ((phase !== 'decide' && phase !== 'read') || landing || e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // Not while something lies on top of the page, or while the keys belong to a field somewhere else
    if (document.documentElement.classList.contains('staged') || document.querySelector('dialog[open]')) return;
    const el = document.activeElement;
    if (el && !section.contains(el) && !el.matches('body, main, a, button')) return;
    // Only when the stack is what the visitor is looking at
    const box = stack.getBoundingClientRect();
    const seen = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
    if (seen < Math.min(box.height, innerHeight) * 0.55) return;
    e.preventDefault();
    byKeys = true;
    const way = e.key === 'ArrowRight' ? 1 : -1;
    if (phase === 'decide') decide(way > 0);
    else next(0, 0, way);
  }

  /* ---------- moving and drawing ---------- */

  // 0 on the table, 1 as high as it gets. A card that turns over has to rise.
  const height = (c) => Math.max(c.lift.v, Math.abs(Math.sin(c.turn.v * RAD)) * 0.9);

  function paint(c) {
    const turn = c.turn.v, past = Math.abs(turn) > 90, up = height(c);
    // Past the edge the other face is up, and it is drawn the right way round
    const angle = turn - (past ? 180 * Math.sign(turn) : 0) + c.ty.v;
    if (past !== c.past) {
      c.past = past;
      c.body.classList.toggle('is-back', past);
      if (past) lean(c, 0);
    }
    put(c.el, `translate3d(${c.x.v.toFixed(2)}px, ${c.y.v.toFixed(2)}px, 0) rotate(${c.r.v.toFixed(3)}deg)`);
    put(c.body, `perspective(${EYE}px) rotateX(${c.tx.v.toFixed(2)}deg) rotateY(${angle.toFixed(2)}deg) scale(${(1 + up * 0.03).toFixed(4)})`);

    // Shadows fall to the lower right, further the higher the card is, and narrow as it turns edge on
    const w = Math.max(0.08, Math.abs(Math.cos((turn + c.ty.v) * RAD)));
    // They lie far below the card, which nobody can see. But Safari sorts by depth, and a tilted card would sink into them.
    put(c.near, `translate3d(3px, 5px, -600px) scale(${w.toFixed(3)}, 1)`);
    fade(c.near, clamp(1 - up * 1.6));
    put(c.far, `translate3d(${(12 + up * 40).toFixed(1)}px, ${(18 + up * 66).toFixed(1)}px, -600px) scale(${(w * (1 + up * 0.03)).toFixed(3)}, ${(1 + up * 0.02).toFixed(3)})`);
    fade(c.far, 0.6 * clamp(c.cast.v) * clamp(0.1 + w * 1.6)); // edge on there is hardly any
    fade(c.shade, clamp(Math.pow(Math.abs(Math.sin(turn * RAD)), 1.5) * 0.42 + clamp(-c.ty.v, 0, 20) * 0.006));
  }

  // The answer slides into the picture's window as the card is pulled to its side: p runs from -1 (fine) to 1 (threat)
  function lean(c, p) {
    put(c.slides[0], `translate3d(${((clamp(p) - 1) * 101).toFixed(2)}%, 0, 0)`);
    put(c.slides[1], `translate3d(${((1 - clamp(-p)) * 101).toFixed(2)}%, 0, 0)`);
  }

  function move(c, dt) {
    if (c.flying) {
      c.y.s += 1500 * dt;
      c.x.v += c.x.s * dt;
      c.y.v += c.y.s * dt;
      c.r.v += c.r.s * dt;
      for (const p of [c.turn, c.lift, c.tx, c.ty]) step(p, dt);
      paint(c);
      if (Math.abs(c.x.v) < innerWidth * 1.05 && c.y.v < innerHeight + view.H) return true;
      c.gone = true;
      c.flying = c.awake = false;
      c.el.dataset.at = 'off';
      if (strays.includes(c)) { strays = strays.filter((o) => o !== c); c.el.remove(); }
      return false;
    }
    const held = !!grab?.on && grab.c === c;
    let busy = false;
    for (const p of [c.turn, c.lift, c.cast, c.tx, c.ty, c.r]) if (step(p, dt)) busy = true;
    if (held) { if (follow(c, dt)) busy = true; }
    else for (const p of [c.x, c.y]) if (step(p, dt)) busy = true;
    if (c.out && Math.abs(c.turn.v) > 100) { c.out = false; settle(c, BACK); }
    paint(c);
    if (c.alert && c.i === at && !c.past) {
      const p = c.x.v / reach();
      if (held || c.out) c.mute *= Math.exp(-dt / 0.05); // taken out of the air: now it does answer
      lean(c, p * (1 - c.mute));
      if (held && phase === 'decide') light(p >= 1 ? 'threat' : p <= -1 ? 'fine' : '');
    }
    c.awake = busy;
    if (!busy) c.mute = 0;
    return busy;
  }

  function paintHeap() {
    const at3 = `translate3d(${heap.x.v.toFixed(2)}px, ${heap.y.v.toFixed(2)}px, 0) rotate(${heap.r.v.toFixed(3)}deg)`;
    put(pile, at3);
    put(ground, `translate3d(28px, 44px, 0) ${at3}`);
  }

  // Runs only while something moves. A still hand is still, too.
  let raf = 0, last = 0, clock = 0;
  let later = []; // [{ at, fn }] things that happen part way through a move, on the clock of the movement
  const after = (sec, fn) => { later.push({ at: clock + sec, fn }); wake(); };

  function wake() {
    if (raf) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = last ? clamp((now - last) / 1000, 0.001, 0.05) : 1 / 60;
    last = now;
    clock += dt;
    if (later.length) {
      const due = later.filter((l) => l.at <= clock);
      if (due.length) { later = later.filter((l) => l.at > clock); due.forEach((l) => l.fn()); }
    }
    let busy = later.length > 0;
    if (grab?.on) grab.c.awake = true;
    for (const c of [...strays, ...cards]) {
      if (c.awake && move(c, dt)) busy = true;
      if (c.busy && moveClues(c, dt)) busy = true;
    }
    if (heap.awake) {
      let moved = false;
      for (const p of [heap.x, heap.y, heap.r]) if (step(p, dt)) moved = true;
      if (moved) { paintHeap(); busy = true; } else heap.awake = false;
    }
    if (!busy && !later.length) { cancelAnimationFrame(raf); raf = 0; }
  }

  /* ---------- start ---------- */

  function learnType() {
    const words = ALERTS.flatMap((a) => a.title.split(' '));
    words.push(...'Threat. You caught it. It got past you. This one was fine. False alarm. Good call.'.split(' '));
    words.push(...'Threat It’s fine'.split(' '));
    words.push(...'0 1 2 3 4 5 of right. No threat threats missed. false alarm. alarms.'.split(' '));
    const got = learn(probe, words);
    stretches = got.stretches;
    return got.changed;
  }

  const complete = document.fonts?.status === 'loaded'; // then there is nothing to wait for, and nothing to measure twice
  learnType();
  await breathe(); // scrolling gets its turn in between
  makeCards();
  await breathe();
  layout();

  stack.addEventListener('pointerdown', down);
  addEventListener('pointermove', drag, { passive: true });
  addEventListener('pointerup', drop);
  addEventListener('pointercancel', drop);
  addEventListener('blur', () => letGo());
  addEventListener('scroll', () => { if (grab?.on) { grab.now = scrollY; wake(); } }, { passive: true });
  // A drag that ends over a clue must not also turn it
  stack.addEventListener('click', (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } }, true);
  stack.addEventListener('dragstart', (e) => e.preventDefault());
  addEventListener('keydown', keys);

  const refit = () => { if (view.W !== stack.clientWidth || (view.wide && view.short !== innerHeight < SHORT)) layout(); };
  onSize(stack, refit);
  matchMedia(`(max-height: ${SHORT - 1}px)`).addEventListener('change', refit);
  const typed = () => { if (learnType()) layout(); };
  document.fonts?.addEventListener?.('loadingdone', typed);
  if (!complete) document.fonts?.ready.then(typed); // Safari never sends the event

  // Deal when the table comes into view
  const eye = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    eye.disconnect();
    deal();
  }, { threshold: 0.25 });
  eye.observe(stack);

  // For the test scripts and the console
  return {
    get state() {
      const c = cards[at];
      return { phase, landing, at, hand: hand.map((a) => a.id), calls: calls.map((o) => ({ id: o.alert.id, said: o.threat, right: o.right })), best, view: { ...view },
        moving: !!raf, held: !!grab?.on, top: c && { x: c.x.v, y: c.y.v, r: c.r.v, turn: c.turn.v }, table: cards.map((o) => o.el.dataset.at), strays: strays.length };
    },
    decide, next, again: (ids) => again(ids ? ids.map((id) => ALERTS.find((a) => a.id === id)) : undefined),
    clue: (i) => turnClue(cards[at].clues[i]),
    needs: () => cards.map((c) => (c.alert ? [c.alert.id, ...c.need.map(Math.round)] : ['result', c.front.offsetHeight])),
  };
}
