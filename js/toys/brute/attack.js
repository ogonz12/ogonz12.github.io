// The head of the machine: five rounds, a memory, and a crew of workers that does the hashing.
//
//   const attack = createAttack({ phone });
//   attack.start(round, password, { phase, tick, swept, caught, held });
//
// phase({ kind, name, count })               a trick begins. count: how many guesses it holds, Infinity for counting
// tick({ kind, guess, done, rate, seconds }) at most once per frame. guess: one that was hashed a moment ago
// swept({ kind, count, seconds, guesses })   the trick is through. guesses: a few that it tried, in order, to show
// caught({ kind, guess, number, seconds, rate, rank, how, skipped, done })       skipped: it worked out the end, after `done` guesses
// held({ done, seconds, rate, needs })       needs: how many seconds counting would take to get to it
//
// Nobody wants to wait for an answer. The words and everything made of them are over in no time. Counting is not, but it
// is steady and always goes in the same order: so it counts for a moment and works out the rest.
//
// The password is hashed here. The workers only ever get the hash, and find the password by hashing guesses until one
// has the same. Every trick is a fixed order of guesses, so a password has the same guess number on every machine.
//
//   lists.js    the words        habits.js, pairs.js, person.js, walks.js   what is made of them
//   batch.js    hashes guesses that are made of words        count.js   hashes guesses that are counted
//   work.js     one piece of work        hasher.js   a worker        crew.js   all of them
//   hash.js     the hash in plain        verdict.js  the last screen
import { ntHash } from './hash.js';
import { CHARS, FIRST, STEP, countAt, numberOf, wayOf } from './count.js';
import { createCrew } from './crew.js';
import { loadWords } from './lists.js';
import { CARD } from './person.js';
import { createTricks } from './tricks.js';
import { verdict } from './verdict.js';

export { CARD, CHARS, verdict };

export const ROUNDS = [
  { id: 'counts', name: 'It counts', says: 'It tries every combination there is, shortest first.', learned: 'It has started to read: real leaked passwords, then ordinary words in English and Spanish.' },
  { id: 'reads', name: 'It reads', says: 'It goes through leaked passwords and ordinary words before it counts.', learned: 'It has started to notice habits: a capital in front, a year behind, an @ for an a.' },
  { id: 'people', name: 'It knows people', says: 'It takes every word it has and does to it what people do.', learned: 'It has started to glue two words together.' },
  { id: 'glues', name: 'It glues words', says: 'It joins the most common words in pairs, with and without something in between.', learned: 'It has found a note about somebody.' },
  { id: 'you', name: 'It knows her', says: 'It has read this note. Write a password that this person would remember.', learned: 'It has nothing left to learn from you.' },
];

const TRICKS = [[], ['list'], ['list', 'habits'], ['list', 'habits', 'pairs'], ['list', 'habits', 'card', 'pairs']]; // before counting, by round
const NAMES = { memory: 'What it has broken before', list: 'Leaked passwords and words', habits: 'Habits', card: 'Everything on the note', pairs: 'Two words together', count: 'Counting' };
const SECONDS = 0.3;     // it counts for real for so long
const MINUTE = 60;       // what counting would find within a minute is broken
const PATIENCE = 8000;   // ms that a round waits for the word lists, if the connection is slow
const PIECE = 9;         // ms of work per piece, so that a stop is felt at once
const AHEAD = 2;         // pieces per worker that are waiting or being done
const SHOWN = 16;        // guesses to show from a trick that is over in no time

const wait = globalThis.requestAnimationFrame ? { frame: (fn) => requestAnimationFrame(fn), noFrame: (id) => cancelAnimationFrame(id) } : { frame: (fn) => setTimeout(fn, 16), noFrame: (id) => clearTimeout(id) };

// workers, seconds and words are for the tests
export function createAttack({ phone = false, workers = 0, seconds = SECONDS, words: given = null } = {}) {
  const cores = globalThis.navigator?.hardwareConcurrency || 4;
  const size = workers || (phone ? 2 : cores >= 10 ? Math.min(8, cores - 2) : Math.max(1, Math.min(4, cores - 1)));
  const memory = [];
  const speed = { list: 4000, habits: 4000, card: 4000, pairs: 4000, count: 8000 }; // guesses per ms and worker, measured as it goes
  const quit = new AbortController();
  let run = null, serial = 0, tricks = null, warm = 0, dead = false, tested = false;

  const crew = createCrew({ size, onresult, onlost });
  const lists = (given ? Promise.resolve(given) : loadWords(quit.signal)).then((words) => {
    if (dead) return;
    tricks = createTricks(words);
    crew.learn(words);
    warmUp(['habits', 'card']);
  });
  lists.catch(() => { warm = setTimeout(test, 400); }); // then it counts, and that is all it does

  // Makes the tricks one by one before they are needed, while nothing else is going on.
  function warmUp([kind, ...rest]) {
    warm = setTimeout(() => { if (!kind) test(); else { tricks.get(kind); warmUp(rest); } }, 400);
  }

  /* ---------- how fast it counts ---------- */

  // Guesses per ms, for every worker and each of the three speeds. While somebody is still typing, the workers try
  // themselves out on 5 and on 7 characters. Twice each: the first time is always slow. What they do later corrects it.
  const pace = new Map();
  function test() {
    if (tested || dead || !crew.members.length) return;
    tested = true;
    for (const m of crew.members) for (const n of [5, 5, 7, 7]) { const from = Math.ceil(FIRST[n] / STEP) * STEP; m.give({ id: 0, kind: 'count', from, to: from + STEP * 8000, target: [0, 0, 0, 0] }); }
  }
  function measured(member, { id, from, to, tried, ms }) {
    let n = 1; while (from >= FIRST[n + 1]) n++;
    if (ms < 0.5 || to > FIRST[n + 1]) return;
    const known = pace.get(member) ?? [0, 0, 0], way = wayOf(n), now = tried / ms;
    known[way] = id && known[way] ? known[way] + (now - known[way]) * 0.3 : now;
    pace.set(member, known);
  }
  // All of them together
  const together = (way) => crew.members.reduce((sum, m) => sum + (pace.get(m)?.[way] || speed.count), 0);
  // How many ms they need to count from one number to another
  function takes(from, to) {
    let ms = to < Infinity ? 0 : Infinity;
    for (let n = 1; FIRST[n] < to; n++) if (FIRST[n + 1] > from) ms += (Math.min(to, FIRST[n + 1]) - Math.max(from, FIRST[n])) / together(wayOf(n));
    return ms;
  }

  /* ---------- the clock stands still while the tab is hidden ---------- */

  const hidden = () => globalThis.document?.hidden || false;
  const clock = (r) => (r.stoppedAt || performance.now()) - r.t0;
  function onvisible() {
    const r = run;
    if (!r?.t0) return;
    if (hidden()) { clearTimeout(r.timer); if (!r.out) r.stoppedAt ||= performance.now(); return; } // else when the last piece is back
    if (r.stoppedAt) { const pause = performance.now() - r.stoppedAt; r.t0 += pause; r.trickAt += pause; r.stoppedAt = 0; }
    setTimer(r); feed(r);
  }
  globalThis.document?.addEventListener('visibilitychange', onvisible);

  /* ---------- a round ---------- */

  function start(round, password, on = {}) {
    stop();
    if (dead) return;
    const r = {
      id: ++serial, on, password, target: Array.from(ntHash(password)),
      plan: [...(memory.length ? ['memory'] : []), ...TRICKS[round], 'count'],
      kind: '', total: 0, next: 0, out: 0, before: 0, done: 0, found: -1, foundAt: 0, last: -1,
      t0: 0, trickAt: 0, limit: 0, stoppedAt: 0, over: false, timer: 0, frame: 0, pending: new Map(), marks: [],
    };
    run = r;
    const go = () => {
      if (run !== r || r.t0) return;
      clearTimeout(r.timer);
      if (!tricks) r.plan = r.plan.filter((kind) => kind === 'memory' || kind === 'count');
      r.t0 = performance.now();
      nextTrick(r);
      if (run === r) r.frame = wait.frame(() => tick(r));
    };
    crew.ready.then(() => {
      if (run !== r) return;
      test();
      if (tricks || !TRICKS[round].length) { go(); return; }
      r.timer = setTimeout(go, PATIENCE);
      lists.then(go, go);
    });
  }

  const countOf = (kind) => (kind === 'count' ? Infinity : kind === 'memory' ? memory.length : tricks.get(kind).count);
  const guessAt = (kind, i) => (kind === 'count' ? countAt(i) : kind === 'memory' ? memory[i] : tricks.get(kind).at(i));
  // A guess to look at: number i or, if that one is not for showing, one a little before it. All of them were tried.
  function shownAt(kind, i) {
    if (kind === 'count' || kind === 'memory') return guessAt(kind, i);
    const trick = tricks.get(kind);
    for (let k = i; k >= 0 && k > i - 400; k--) { const guess = trick.show(k); if (guess) return guess; }
    return '';
  }

  function nextTrick(r) {
    r.before += r.kind ? r.total : 0;
    r.kind = r.plan.shift();
    r.total = countOf(r.kind); r.next = 0; r.last = -1; r.trickAt = performance.now();
    r.marks = [{ t: clock(r), n: r.done }];
    r.on.phase?.({ kind: r.kind, name: NAMES[r.kind], count: r.total });
    if (run !== r) return;
    if (r.kind === 'count') { r.limit = clock(r) + seconds * 1000; setTimer(r); }
    feed(r);
  }

  function setTimer(r) {
    clearTimeout(r.timer);
    if (r.kind === 'count' && !r.over) r.timer = setTimeout(() => { if (run === r && !hidden()) { r.over = true; settle(r); } }, Math.max(0, r.limit - clock(r)));
  }

  /* ---------- pieces of work ---------- */

  const hand = (r, m, from, to) => {
    r.out++; r.pending.set(from, { m, to });
    m.give({ id: r.id, kind: r.kind, from, to, target: r.target, guesses: r.kind === 'memory' ? memory : undefined });
  };

  // Hands out pieces until everybody has something to do.
  function feed(r) {
    if (r !== run || r.over || r.found >= 0 || hidden()) return;
    for (let k = 0; k < AHEAD; k++) for (const m of crew.members) if (m.busy <= k && r.next < r.total) {
      let n = Math.max(1000, Math.round((speed[r.kind] || 1000) * PIECE));
      if (r.kind === 'count') n = Math.max(1, Math.round(n / STEP)) * STEP;
      const from = r.next;
      r.next = Math.min(r.total, from + n);
      hand(r, m, from, r.next);
    }
  }

  function onresult(member, result) {
    const { id, kind, from, to, hit, tried, ms } = result, r = run;
    if (kind === 'count') measured(member, result);
    if (kind in speed && ms > 0.5) speed[kind] += (tried / ms - speed[kind]) * 0.3;
    if (!r) return;
    if (r.id !== id) { feed(r); return; } // from a round that was stopped
    r.out--; r.pending.delete(from);
    r.done += tried;
    r.last = Math.max(r.last, hit >= 0 ? hit : to - 1);
    if (hit >= 0 && (r.found < 0 || hit < r.found)) { r.found = hit; r.foundAt = clock(r); }
    if (hidden() && !r.out) r.stoppedAt ||= performance.now();
    settle(r);
  }

  // A worker has died. Somebody else does what it had in hand.
  function onlost(member) {
    const r = run;
    if (!r) return;
    for (const [from, { m, to }] of [...r.pending]) if (m === member) { r.out--; hand(r, crew.members[0], from, to); }
  }

  function settle(r) {
    if (r !== run) return;
    if (r.found >= 0) {
      for (const from of r.pending.keys()) if (from < r.found) return; // an earlier guess may still turn out to be it
      caught(r);
    } else if (r.over) { if (!r.out) ahead(r); } else if (r.next >= r.total && !r.out) {
      const { kind, total } = r, guesses = [], n = Math.min(SHOWN, total);
      for (let k = 0; k < n; k++) guesses.push(shownAt(kind, Math.floor((k + 0.5) / n * total)));
      r.on.swept?.({ kind, count: total, seconds: (clock(r) - (r.trickAt - r.t0)) / 1000, guesses: guesses.filter(Boolean) });
      if (run === r) nextTrick(r);
    } else feed(r);
  }

  /* ---------- how it ends ---------- */

  function end(r) { clearTimeout(r.timer); wait.noFrame(r.frame); run = null; }

  function caught(r) {
    end(r);
    const guess = guessAt(r.kind, r.found) || r.password, s = r.foundAt / 1000, length = [...guess].length; // a word that is kept as a hash only has just been typed
    const how = r.kind === 'memory' ? 'one it has broken before' : r.kind === 'count' ? `counting through everything with ${length} character${length === 1 ? '' : 's'}` : tricks.get(r.kind).how(r.found);
    if (!memory.includes(guess)) memory.push(guess);
    r.on.caught?.({ kind: r.kind, guess, number: r.before + r.found + 1, seconds: s, rate: r.done / Math.max(s, 0.001), rank: tricks?.rank(guess) || 0, how, skipped: !!r.skipped, done: r.done });
  }

  // It has counted up to r.next. When would it get to the password?
  function ahead(r) {
    const now = clock(r), number = numberOf(r.password), then = now + takes(r.next, number);
    if (then < MINUTE * 1000) { r.found = number; r.foundAt = then; r.skipped = true; caught(r); return; }
    end(r);
    r.on.held?.({ done: r.done, seconds: now / 1000, rate: together(wayOf([...r.password].length)) * 1000, needs: then / 1000 });
  }

  function tick(r) {
    if (r !== run) return;
    r.frame = wait.frame(() => tick(r));
    if (r.last < 0 || hidden()) return;
    const now = clock(r);
    r.marks.push({ t: now, n: r.done });
    while (r.marks.length > 2 && now - r.marks[0].t > 500) r.marks.shift();
    const a = r.marks[0], rate = now - a.t > 20 ? (r.done - a.n) / (now - a.t) * 1000 : r.done / Math.max(1, now) * 1000;
    const guess = shownAt(r.kind, r.last);
    if (guess) r.on.tick?.({ kind: r.kind, guess, done: r.done, rate, seconds: now / 1000 });
  }

  function stop() { if (run) end(run); }

  return {
    start, stop,
    forget() { memory.length = 0; },
    destroy() {
      dead = true;
      stop();
      clearTimeout(warm);
      quit.abort();
      crew.dismiss();
      globalThis.document?.removeEventListener('visibilitychange', onvisible);
    },
    get mode() { return crew.mode; },
  };
}
