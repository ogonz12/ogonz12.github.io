// The wheels of the big lock: what each of them shows and how it gets there. No graphics in here; the wall and the
// version without WebGL both read the same list.
//
// A wheel carries a strip: a blank, then every character in the order in which the machine counts. `p` says which one is
// in front, as a number that may lie between two of them. It grows while the strip moves up.
import { clamp } from '../../core.js';
import { MOST } from './wall.js';

const FAST = 210;            // letters per second. Above that nobody can tell, so no wheel is drawn faster
const RACE = 90;             // with fewer nobody would take it for racing
const TICKING = 14;          // below that a wheel shows the true letter and clicks from one to the next
const BRAKE = 0.09;          // seconds in which a racing wheel comes to a stand
const BITE = 12;             // letters per second that are left when it falls into its notch: it goes a hair too far and springs back
const CALM = 0.45;           // seconds that a word stays for somebody who asked for less motion

export function createWheels({ order, reduced, onclick = () => {} }) {
  const N = order.length + 1, place = new Map([...order].map((c, i) => [c, i + 1])), all = [];
  const near = (p, to) => p + ((to - p) % N + N * 1.5) % N - N / 2; // the same letter, the shortest way round
  const ahead = (p, to) => p + ((to - p) % N + N) % N;              // the same letter, further up
  let grown = 0, calm = 0;   // while it is attacked the lock never gets shorter than grown
  let soon = 15;             // how fast a wheel gets its width or loses it

  // mode: rest (a spring holds it on its letter), spin (it races), halt (it races and will brake in time), due (it stands there already and waits for its turn)
  const wheel = () => ({ p: 0, v: 0, to: 0, from: 0, char: '', next: null, mode: 'rest', wait: 0, brake: 0, speed: 0, ink: 0, inkTo: 0, wide: 0, gone: false, stiff: 26, loose: 0.6, landed: false });
  const alive = () => { let n = 0; for (const w of all) if (!w.gone) n++; return n; };

  // Makes the lock n wheels long. New ones come in at the end, or in front (an odometer grows there).
  function size(n) {
    n = clamp(n, 0, MOST);
    let have = alive();
    for (let i = all.length - 1; i >= 0 && have > n; i--) if (!all[i].gone) { all[i].gone = true; have--; }
    for (const w of all) if (have < n && w.gone) { w.gone = false; have++; }
    while (have < n) { const w = wheel(); if (reduced) w.wide = 1; all.push(w); have++; }
    return n;
  }

  // Turns one wheel to a character. stiff: how quickly, loose: how much it swings past (1 is not at all)
  function turn(w, char, { stiff = 26, loose = 0.6, up = false, ink = 0 } = {}) {
    const at = place.get(char) ?? 0;
    w.mode = 'rest'; w.stiff = stiff; w.loose = loose; w.inkTo = ink; w.landed = false;
    if (w.char !== char) { w.char = char; w.fresh = w.anew = true; }
    w.to = up ? ahead(w.p, at) : near(w.p, at);
    if (reduced) { w.p = w.from = w.to; w.v = 0; w.ink = w.inkTo; w.anew = true; }
  }
  // Lets a wheel race on and brakes it in time: it stands on the character exactly `at` seconds from now
  function halt(w, char, at, ink = 0) {
    if (reduced) return turn(w, char, { ink });
    const there = w.mode === 'rest' && w.char === char && Math.abs(w.p - w.to) < 0.2;
    w.speed = Math.max(RACE, w.mode === 'spin' ? w.speed : 0); w.mode = there ? 'due' : 'halt';
    w.next = char; w.wait = at; w.brake = Math.min(BRAKE, at); w.braking = false; w.inkTo = ink; w.landed = false;
  }
  // One picture of that. Braking evenly is one formula, so nothing depends on how long a picture takes
  function halting(w, dt, i) {
    w.wait -= dt;
    if (w.mode === 'halt') {
      const left = Math.max(w.wait, 0), way = BITE * left + (w.speed - BITE) / (2 * w.brake) * left * left; // letters that are still to come
      if (w.wait > w.brake) { w.p += w.speed * dt; return; }
      // Which of its turns it stops in is decided now, while nobody can read it
      if (!w.braking) { w.braking = w.fresh = true; w.char = w.next; w.to = near(w.p + w.speed * dt + way, place.get(w.char) ?? 0); w.from = w.to - way - w.speed * dt; }
      w.p = w.to - way; w.v = BITE + (w.speed - BITE) * left / w.brake;
    }
    if (w.wait > 0) return;
    w.mode = 'rest'; w.v = BITE; w.stiff = 64; w.loose = 0.5; w.landed = true;
    spring(w, -w.wait); onclick(w.inkTo ? 'land' : 'set', i);
  }
  function spring(w, dt) {
    for (let left = dt; left > 0; left -= 1 / 240) { // small steps: a stiff spring blows up in large ones
      const t = Math.min(left, 1 / 240);
      w.v += ((w.to - w.p) * w.stiff * w.stiff - 2 * w.loose * w.stiff * w.v) * t; w.p += w.v * t;
    }
  }

  const live = () => all.filter((w) => !w.gone), pace = (i) => FAST * (0.86 + 0.14 * ((i * 7) % 5) / 4); // no two of them quite alike
  function stop(text, due, ink) {
    const chars = [...text].slice(0, MOST);
    size(chars.length); grown = 0; soon = 28; // the wheels that it does not need are out of the way before the letters stand
    live().forEach((w, i) => halt(w, chars[i], due(i), ink));
  }

  return {
    all, N,
    get length() { return alive(); },
    get soon() { return soon; },
    get text() { return live().map((w) => w.char).join(''); },

    // nothing typed yet: a word that is only there to be looked at, or blanks
    idle(word) { const chars = [...word]; grown = 0; soon = 15; size(Math.max(5, chars.length)); live().forEach((w, i) => turn(w, chars[i] ?? '', { stiff: 16, loose: 0.7 })); },
    // what somebody types
    write(text) {
      const chars = [...text]; grown = 0; soon = 15;
      size(chars.length);
      live().forEach((w, i) => { if (w.char !== chars[i] || w.mode !== 'rest' || w.inkTo) turn(w, chars[i], { stiff: 22, loose: 0.52 }); });
    },
    // an attack begins: from now on the lock only grows
    brace(n) { grown = Math.max(1, n); calm = 0; size(grown); },
    // a word from a list: all wheels at once. false: the last one is still there to be read
    snap(text) {
      if (calm > 0) return false;
      if (reduced) calm = CALM;
      const chars = [...text].slice(0, MOST); grown = Math.max(grown, chars.length); size(grown);
      live().forEach((w, i) => turn(w, chars[i] ?? '', { stiff: 58, loose: 0.86 }));
      return true;
    },
    // counting: the last wheel turns fastest, and what has not been reached yet rests on its blank
    count(text, rate) {
      if (calm > 0) return;
      if (reduced) calm = CALM;
      const chars = [...text]; grown = Math.max(grown, chars.length); size(grown);
      const row = live(), first = row.length - chars.length;
      let speed = rate;
      for (let i = row.length - 1; i >= 0; i--, speed /= N - 1) {
        const w = row[i], char = chars[i - first];
        w.inkTo = 0;
        if (i < first) { if (w.char || w.mode !== 'rest') turn(w, '', { stiff: 20, loose: 0.8 }); continue; }
        if (speed > TICKING && !reduced) { w.mode = 'spin'; w.speed = Math.min(speed, pace(i)); w.char = char; w.fresh = true; } else if (w.char !== char || w.mode !== 'rest') { turn(w, char, { stiff: 44, loose: 0.7, up: true }); onclick('tick', i); }
      }
    },
    // counting begins, and nobody has said yet how far it is: the last wheels race, the others are blank
    race() {
      if (reduced) return;
      const row = live();
      row.forEach((w, i) => { if (i < row.length - 3) turn(w, '', { stiff: 20, loose: 0.8 }); else { w.mode = 'spin'; w.speed = pace(i); w.inkTo = 0; w.fresh = true; } });
    },
    // found: the letters fall into place and turn red. due(i): in how many seconds letter i stands
    land(text, due) { stop(text, due, 1); },
    // not found: back to the password in the same way
    home(text, due) { stop(text, due, 0); },
    red(on) { for (const w of all) w.inkTo = on ? 1 : 0; },

    // One picture further. Says whether letters moved, and whether the lock changed its shape.
    step(dt) {
      let moving = false, shape = false;
      if (calm > 0) calm -= dt;
      for (let i = 0; i < all.length; i++) {
        const w = all[i], aim = w.gone ? 0 : 1;
        w.from = w.p;
        if (w.anew) { w.anew = false; moving = true; } // it shows something else, even if it did not turn
        if (w.wide !== aim) {
          const d = aim - w.wide;
          w.wide = reduced || Math.abs(d) < 0.004 ? aim : w.wide + d * (1 - Math.exp(-dt * soon));
          shape = true;
          if (!w.wide && w.gone) { all.splice(i--, 1); continue; }
        }
        if (w.mode === 'halt' || w.mode === 'due') { halting(w, dt, i); moving = true; } else if (w.mode === 'spin') { w.p += w.speed * dt; w.v = w.speed; moving = true; } else if (w.p !== w.to || w.v) {
          spring(w, dt);
          if (!w.landed && Math.abs(w.to - w.p) < 0.35) { w.landed = true; onclick(w.inkTo ? 'land' : 'set', i); }
          if (Math.abs(w.to - w.p) < 0.0015 && Math.abs(w.v) < 0.05) { w.p = w.to; w.v = 0; }
          moving = true;
        } else if (!w.landed) { w.landed = true; if (w.fresh) onclick(w.inkTo ? 'land' : 'set', i); }
        const ink = w.mode === 'due' || (w.mode === 'halt' && !w.braking) ? 0 : w.inkTo; // it turns red while it brakes
        if (w.ink !== ink) { w.ink = Math.abs(ink - w.ink) < 0.01 ? ink : w.ink + (ink - w.ink) * (1 - Math.exp(-dt * (ink ? 26 : 13))); moving = true; }
        if (w.p > N * 8 && w.mode !== 'rest') { w.p -= N * 6; w.to -= N * 6; w.from -= N * 6; } else if (Math.abs(w.p) > N * 2 && w.p === w.to) { const k = Math.trunc(w.p / N) * N; w.p -= k; w.to -= k; w.from -= k; }
      }
      return { moving, shape };
    },
  };
}
