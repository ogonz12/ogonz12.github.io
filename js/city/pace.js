// Keeping the page smooth: long work in short pieces, how often a picture is drawn, and how many pixels it may have.
// The city, the coins and the two-sided lens share this. Nothing in here changes the page or needs three.js.

/* ---------- long work in short pieces ---------- */

const PIECE = 7; // milliseconds of work before scrolling, clicks and typing get their turn
let began = 0;

function makeTurn() {
  if (globalThis.scheduler?.yield) return () => scheduler.yield();
  const { port1, port2 } = new MessageChannel(), waiting = [];
  port1.onmessage = () => waiting.shift()();
  return () => new Promise((go) => { waiting.push(go); port2.postMessage(0); });
}
let turn = null;

// Between two steps of a long job: await breathe(). Goes straight on until the piece is used up.
export async function breathe() {
  if (performance.now() - began < PIECE) return;
  turn ??= makeTurn();
  await turn();
  began = performance.now();
}
// The same for a generator: it is stopped at one of its yields and picked up again. Resolves with what it returns.
export async function inPieces(work) {
  for (let step = work.next(); ; step = work.next()) {
    if (step.done) return step.value;
    await breathe();
  }
}

// Resolves when the graphics driver has done everything it was asked so far. Asking it for a result directly would hold
// up the whole page until then.
export function drained(gl) {
  if (!gl) return Promise.resolve(); // a flat picture is finished when it is drawn
  const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), until = performance.now() + 5000;
  gl.flush();
  return new Promise((go) => {
    const look = () => {
      if (!mark || gl.isContextLost() || performance.now() > until) return go();
      if (gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED) return setTimeout(look, 8);
      gl.deleteSync(mark);
      go();
    };
    setTimeout(look, 4);
  });
}

// Resolves when these shader programs are ready, and throws with the driver's own words when it refuses one. Most
// browsers compile in the background and say when they are done; the others are at least asked for one at a time.
export async function linked(gl, programs) {
  const { COMPLETION_STATUS_KHR: done } = gl.getExtension('KHR_parallel_shader_compile') || {}, until = performance.now() + 20000;
  await drained(gl);
  for (const p of programs) {
    while (done && !gl.isContextLost() && !gl.getProgramParameter(p, done) && performance.now() < until) await new Promise((go) => setTimeout(go, 12));
    if (!gl.isContextLost() && !gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Shader refused: ' + gl.getProgramInfoLog(p));
    await breathe();
  }
}

// How long the graphics card needs for one draw(), in milliseconds. The best of three, because a card has other work too;
// `good` is good enough. The answer itself is a few milliseconds late: a `batch` of pictures at once shows how much of it
// was work. When two in a row are hopeless, that is that.
export async function cost(gl, draw, { good = 9, batch = 1 } = {}) {
  let best = 1e9;
  for (let i = 0; i < 3 && best > good && !(i > 1 && best > 90); i++) {
    if (i) await new Promise((go) => setTimeout(go, Math.min(best, 120)));
    const n = i && best < 60 ? batch : 1, from = performance.now();
    for (let k = 0; k < n; k++) draw();
    await drained(gl);
    best = Math.min(best, (performance.now() - from) / n);
  }
  return best;
}

// For machines that rest (see makePace): one picture at a time, and after each a pause twice as long as it took. Whatever
// happens on screen, two thirds of the time are left for scrolling and typing. And nothing is drawn while the page scrolls.
export function makePurse(gl) {
  let busy = false, free = 0;
  return {
    open: (now = performance.now()) => !busy && now >= free && now - scrolled > 200,
    // Resolves when the picture is done, with the milliseconds it took.
    async pay(draw) {
      const from = performance.now();
      busy = true;
      draw();
      await drained(gl);
      const took = performance.now() - from;
      busy = false;
      free = from + took * 3;
      return took;
    },
  };
}

/* ---------- how often ---------- */

// Shortest time between two slow pictures, in milliseconds. A little less than 1000 / 30, so that every second frame of a
// 60 Hz display counts, and every third or fourth of a faster one. (ticker() in core.js sees to it that nothing that
// moves by itself runs at more than about 60.)
export const HALF = 26;

let touched = 0, scrolled = -1e9;
for (const ev of ['pointermove', 'pointerdown', 'touchmove', 'wheel', 'scroll', 'keydown', 'resize']) {
  globalThis.addEventListener?.(ev, () => { touched = performance.now(); if (ev === 'scroll') scrolled = touched; }, { passive: true, capture: true });
}
// Has nobody touched anything for so many milliseconds?
export const quiet = (ms) => performance.now() - touched > ms;

/* ---------- how many pixels ---------- */

const LOOK = 24; // frames judged together
const LEAST = 0.3; // never fewer than this share of the pixels
const SOME = 1e6; // below a megapixel a steady 30 frames a second is the display's choice, not a lack of power
const WEAK = 22; // milliseconds for a small test picture. A graphics chip needs one or two

const snap = (share) => (share > 0.88 ? 1 : share); // a hair below sharp is only blurred

// Picks the share of the full number of pixels (0..1) that this machine draws in time, from nothing but the time between
// frames. One late frame in five is ignored: single hiccups are somebody else's fault. It steps to the size that should
// fit, checks that it helped, and climbs again when there is room. Where fewer pixels change nothing (a phone that saves
// power at 30 frames a second, a busy page) it returns to sharp. Nothing it decides is for ever.
//
// Some machines have no graphics chip at all (remote desktops, virtual machines, hardware acceleration switched off). When
// even the smallest size is far too slow, or the test picture says so before the first real one, `slow` is set: then nothing
// moves by itself any more, and a picture is drawn only when somebody does something with it. Now and then it tries again.
// `enough` is what the test picture may take, in milliseconds.
export function makePace(enough = WEAK) {
  const strict = enough / 2;
  let pixels = 0, gaps = [], goal = 0, skip = 0, clock = 0, trial = null, doubt = 0;
  let thirty = false; // this display runs at 30, and that is fine
  let roof = 1, roofGoal = 0, roofUntil = 0, patience = 20000; // the largest size known to fit, and for how long to believe it
  let lessFrom = 0; // fewer pixels did not help: do not try again before this time
  let nap = 3000, next = 0;

  const pace = {
    share: 1,
    slow: false,
    // full: how many pixels a sharp picture has. first: how many to begin with
    size(full, first = full) {
      if (Math.abs(full - pixels) < pixels * 0.02) return;
      const had = pixels * (trial?.less ? trial.back : pace.share);
      if (!pixels || pace.share < 1 || full > pixels * 1.5) pace.share = snap(Math.max(LEAST, (had || first) / full));
      trial = null;
      pixels = full;
      pace.forget();
    },
    // The load has changed for good, because the opening is over, say: what was too much before may be fine now.
    forget() {
      if (trial?.less) pace.share = trial.back;
      trial = null;
      gaps.length = doubt = 0;
      roof = 1;
      lessFrom = clock;
      patience = 20000;
      skip = 2;
    },
    // Time to try again? Only while nobody is doing anything, because the answer takes a moment.
    due(now) {
      if (pace.slow && !next) next = now + nap;
      return pace.slow && now > next && quiet(1500);
    },
    // ms: what the test picture took. True when that has changed anything.
    result(ms) {
      const was = pace.slow;
      pace.slow = ms > enough;
      next = 0;
      if (was || pace.slow) nap = Math.min(nap * 3, 120000);
      if (was && !pace.slow) { pace.share = 0.5; pace.forget(); }
      return was !== pace.slow;
    },
    // Once per picture. gap: milliseconds since the last one. want: what it should be (16.7 or 33.3). Returns true when
    // share or slow has changed.
    frame(gap, want = 16.7) {
      if (!(gap > 0) || pace.slow) return false;
      clock += gap;
      if (want !== goal) { goal = want; gaps.length = doubt = 0; }
      if (skip > 0 && gap < 400) { skip--; return false; }
      gaps.push(gap);
      if (gaps.length < LOOK && !(gap > 110 && gaps.length > 5 && clock > 1200)) return false;
      gaps.sort((a, b) => a - b);
      const n = gaps.length, keep = Math.ceil(n * 0.8), quickest = gaps[n >> 3];
      let mean = 0, late = 0;
      for (let i = 0; i < n; i++) { if (i < keep) mean += gaps[i] / keep; if (gaps[i] > goal * 1.4) late++; }
      gaps.length = 0;
      return judge(mean, late / n, quickest);
    },
  };

  // Takes on a new size. With a trial it is looked at again when the next frames are in.
  function take(share, next = null) {
    trial = next;
    pace.share = share;
    gaps.length = doubt = 0;
    skip = 3; // new buffers take a moment
    return true;
  }
  function believe(share) { roof = share; roofGoal = goal; roofUntil = clock + patience; patience = Math.min(patience * 2, 120000); }

  function judge(mean, late, quickest) {
    if (goal < 20 && mean < 20) thirty = false;
    if (mean > 110) return giveUp();
    const fine = thirty && mean < 36, smooth = late <= 0.1 || fine, was = trial;
    trial = null;
    if (was && !was.less && late > 0.15 && !fine) { believe(was.back); return take(was.back); } // one size too large
    if (was?.less && mean > was.mean * 0.88) {
      // fewer pixels, hardly faster: something else sets the pace, so sharp again
      if (was.steady) thirty = true;
      else { lessFrom = clock + patience; patience = Math.min(patience * 2, 120000); }
      return take(was.back);
    }
    if (smooth) {
      doubt = 0;
      // this fits and the last size did not, so the right one is at most halfway back up
      if (was?.less) believe(Math.sqrt(pace.share * was.back));
      else if (clock > roofUntil && goal <= roofGoal) roof = 1;
      if (pace.share > roof * 0.9) return false;
      const more = Math.min(roof, pace.share * 1.4);
      return take(snap(more), { back: pace.share });
    }
    if (late <= 0.2 || fine || clock < lessFrom) return false;
    if (mean < goal * 1.5 && !doubt++) return false; // a little late: look twice
    // 33 milliseconds every single time looks like a display that runs at 30. Only a large picture is worth asking.
    const steady = goal < 20 && quickest > 28 && mean < 36, least = pace.share <= LEAST;
    if (steady && (least || pixels * pace.share < SOME)) { thirty = true; return false; }
    if (least) return mean > 45 ? giveUp() : false;
    const aim = mean > 36 && thirty ? 30 : goal * 0.9;
    return take(Math.max(LEAST, pace.share * Math.min(0.8, Math.max(0.35, aim / mean))), { back: pace.share, less: true, mean, steady });
  }

  function giveUp() {
    pace.slow = true;
    next = 0;
    enough = strict; // the test picture was fine and the real ones are not
    return true;
  }

  return pace;
}
