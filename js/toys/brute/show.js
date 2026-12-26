// The director. The machine reports what it has done, often faster than anybody can see; this file gives every trick its
// moment, tells the wheels, the doors, the camera, the sound and the panel what to do, and keeps the score.
//
// Everything runs on the clock of the pictures: no timers, so nothing is left when the game is closed.
import { clamp } from '../../core.js';

// Somebody who has pressed Enter wants the answer. So nothing here takes longer than an eye needs to follow it, and
// everything that leads to the verdict is over when the verdict is there:
//   broken   the letters fall in one after the other, each with more red light, the latch turns, the verdict, the door swings
//   held     the letters are back, it tries the latch, it tries it again, the verdict with the green light
// Only what follows from it comes later: the big door, and behind it the other ones.
const MOMENT = 0.14;            // seconds that a trick stays on screen, however fast it was
const WORD = 0.07;              // seconds per word from a list
const COUNTS = 0.35;            // seconds that counting is shown at least
const USUAL = 2e7;              // guesses per second, for the sound of the wheels until the first report says how fast it really is
const DOOR = 0.50, SMALL = [0.95, 1.38]; // how far the doors swing open

export function createShow({ brain, attack, wheels, doors, sound, panel, seen, lean, wake, shake, sea, say, onphase, reduced = false }) {
  const { ROUNDS, CARD, verdict } = brain;
  let phase = 'type', round = 0, password = '', now = 0, plans = [], serial = 0;
  let queue = [], stage = null, tick = null, fast = 0, since = 0;
  const sway = reduced ? () => {} : lean; // the wall leans a little on the way to the verdict. Without motion that would be a jump

  /* ---------- the clock ---------- */

  const later = (seconds, run) => { plans.push({ at: now + seconds, run, id: serial }); };
  const drop = () => { plans = []; serial++; };

  function go(next) { phase = next; since = now; panel.phase(next); onphase(next); wake(4); }

  /* ---------- typing ---------- */

  function type(first = false) {
    drop(); attack.stop(); queue = []; stage = null; tick = null;
    password = '';
    const waves = doors.shut(); if (waves && !first) sound.shut();
    sea(0); lean({}); sound.whirr(0);
    wheels.red(false); wheels.idle(first ? 'hello' : '');
    panel.round(round, ROUNDS[round], round === 4 ? CARD : null);
    go('type');
    if (!first) say(`Round ${round + 1} of ${ROUNDS.length}. ${ROUNDS[round].name}. ${ROUNDS[round].says}${round === 4 ? CARD.map(([a, b]) => ` ${a}: ${b}.`).join('') : ''}`); // in the last round what the note says is heard too
  }
  function write(text) { if (phase !== 'type') return; password = text; if (text) wheels.write(text); else wheels.idle(''); wake(1.5); }

  /* ---------- the attack ---------- */

  // false: nothing has been typed yet
  function submit() {
    if (phase !== 'type') return true;
    if (!password) return false;
    drop(); queue = []; stage = null; tick = null;
    wheels.brace([...password].length);
    sway({ yaw: -0.012, zoom: 1.012 });
    go('attack');
    panel.attack(round, ROUNDS[round]); // after go(): in a low window its headline is hidden until then, and it takes the focus
    const mine = ++serial, take = (type) => (data) => { if (mine === serial && phase === 'attack') queue.push({ type, ...data }); };
    attack.start(round, password, {
      phase: take('phase'), swept: take('swept'), caught: take('caught'), held: take('held'),
      tick(data) { if (mine === serial) tick = data; },
    });
    return true;
  }

  function begin(event) {
    stage = { kind: event.kind, t: 0, word: WORD, words: [], shown: 0, last: '', number: 0, told: null, line: panel.line(event) };
    if (event.kind === 'count') { wheels.race(); sound.whirr(fast || USUAL); } else sound.whirr(0);
  }

  function run(dt) {
    if (!stage) { if (queue[0]?.type === 'phase') begin(queue.shift()); return; }
    const s = stage, next = queue[0]; s.t += dt;
    wake(2);
    if (s.kind === 'count') {
      if (tick?.kind === 'count') {
        s.told = tick; fast = tick.rate; tick = null;
        wheels.count(s.told.guess, fast); sound.whirr(fast);
      }
      // The number climbs from nothing to what has been done by then. A short word is found earlier: then it climbs to its place
      const share = clamp(s.t / COUNTS, 0, 1) ** 2, place = next?.type === 'caught' && !next.skipped ? next.number : 0;
      s.number = place ? Math.max(Math.min(s.number, place), place * share) : Math.max(s.number, (s.told?.done ?? 0) * share);
      if (s.number) s.line.counting(Math.max(1, s.number), s.told?.rate);
    } else {
      // a few of the words that it tried, one after the other
      if (next?.guesses && next.type === 'swept') s.words = next.guesses;
      else if (tick && tick.kind === s.kind && tick.guess !== s.last) s.words = [tick.guess];
      s.word += dt;
      if (s.word >= WORD && s.words.length && (!next || s.t < MOMENT - 0.04)) {
        const word = s.words[s.shown++ % s.words.length];
        if (word !== s.last) { s.last = word; if (wheels.snap(word)) sound.snap(); }
        s.word = 0;
      }
    }
    if (!next || next.type === 'phase') return;
    if (next.type === 'swept') { if (s.t < MOMENT) return; queue.shift(); s.line.done(next); if (queue[0]?.type === 'phase') begin(queue.shift()); else stage = null; return; }
    if (s.t < (s.kind === 'count' ? COUNTS : MOMENT)) return;
    queue.shift();
    if (next.type === 'caught') caught(next); else held(next);
  }

  /* ---------- broken ---------- */

  function caught(result) {
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'brute', end: 'broken', secs: +result.seconds.toFixed(2) } }));
    const n = [...result.guess].length, step = Math.min(0.04, 0.32 / n), mine = serial, line = stage?.line;
    const due = (i) => (reduced ? 0.1 : 0.02 + (i + 1) * step), falls = due(n - 1); // when a letter stands, and when the last one does
    go('falling'); sound.whirr(0, falls);
    wheels.land(result.guess, due);
    // what it did not have to count through rushes past
    if (result.skipped) for (let k = 0; k < 8; k++) later(falls * k / 8, () => line?.rushing(result.done + (result.number - result.done) * (k / 8) ** 2));
    later(result.skipped ? falls : 0, () => line?.found(result));
    for (let i = 0; i < n; i++) later(due(i), () => doors.glow(0, Math.sqrt((i + 1) / n))); // with every letter more red light comes through
    sway({ yaw: 0.02, zoom: 1.02 });
    const others = seen(), swing = reduced ? falls + 0.06 : falls; // without motion the wall, the doors and the text change in one picture
    later(swing, () => { sound.latch(); doors.open(0, reduced ? 0 : 0.09, DOOR, { stiff: 5.4, loose: 0.36 }); lean({ yaw: 0.15, pitch: 0.014 }); wake(9); });
    later(falls + 0.06, () => { go('broken'); panel.broken(result, others.length); say(panel.spoken()); });
    // the same password everywhere: one door after the other, faster and faster
    const rest = () => {
      let at = reduced ? 0 : falls + 0.55, gap = reduced ? 0 : 0.17;
      for (const i of others) {
        doors.open(i, at, SMALL[0] + (SMALL[1] - SMALL[0]) * ((i * 0.618) % 1), { stiff: 8.4, loose: 0.36, text: result.guess });
        at += gap; if (gap) gap = Math.max(0.055, gap * 0.9);
      }
      later(at + 1.2, () => { if (mine === serial) wake(3); });
    };
    if (reduced) later(swing, rest); else rest();
  }

  /* ---------- held ---------- */

  function held(result) {
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'brute', end: 'held' } }));
    stage?.line.held(result);
    const n = [...password].length, last = round === ROUNDS.length - 1;
    const all = reduced ? 0.16 : 0.18 + Math.min(0.022 * n, 0.18), back = all * 0.42; // until the verdict, and until the letters are back
    go('running back'); sound.whirr(0, back);
    wheels.home(password, (i) => 0.03 + (back - 0.03) * (i + 1) / n);
    sway({ zoom: 1.01 });
    later(back, () => sound.home());
    // it tries the latch, twice
    later(all * 0.47, () => { shake(3.4); doors.rattle(0.16); sound.rattle(); });
    later(all * 0.75, () => { shake(-2.2); doors.rattle(-0.10); sound.rattle(0.6); });
    later(all, () => {
      sea(1, 7); lean({}); sound.held(last); go(last ? 'end' : 'held');
      if (last) panel.end(result, verdict(password, result.rate || fast)); else panel.held(result, ROUNDS[round]);
      say(panel.spoken()); wake(4);
      later(1.6, () => sea(0.55, 1.4));
    });
  }

  return {
    get phase() { return phase; },
    get round() { return round; },
    get password() { return password; },
    start(r = 0) { round = clamp(r, 0, ROUNDS.length - 1); type(true); },
    write, submit,
    // the button under the verdict, or Enter. Somebody who still hits Enter from before gets half a second to see the verdict
    next() {
      if (now - since < 0.5 && phase !== 'type') return true;
      if (phase === 'broken') type();
      else if (phase === 'held') { round++; type(); } else if (phase === 'end') { round = 0; attack.forget(); type(); } else return false;
      return true;
    },
    // Enough of it: back to the field
    stop() { if (phase !== 'attack') return; attack.stop(); type(); },
    // One picture further. true: something is still to come
    step(dt) {
      now += dt;
      if (phase === 'attack') run(dt);
      for (let i = 0; i < plans.length; i++) if (plans[i].at <= now) { const { run: act } = plans.splice(i--, 1)[0]; act(); }
      return plans.length > 0 || phase === 'attack';
    },
    destroy() { drop(); attack.stop(); },
  };
}
