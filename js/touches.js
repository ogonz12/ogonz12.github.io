// The seven small sounds of the page, made here with the Web Audio API, nothing loaded: silver, card, plastic, wood, glass.
// Played by js/sound.js. at: seconds from now. where: -1 is the left edge of the screen, 1 the right one. loud: 1 is as it was meant.
// Everything with a note is in D, so that nothing clashes.

const STEPS = [0, 2, 4, 7, 9]; // five notes that sound well in any order
const pitch = (n, root = 587.33) => root * 2 ** (Math.floor(n / 5) + STEPS[((n % 5) + 5) % 5] / 12);

// What a struck thing rings like: [times its lowest note, loudness, how long it lasts]
const DISC = [[1, 1, 1], [1.73, 0.36, 0.55], [2.33, 0.62, 0.66], [3.91, 0.24, 0.32], [4.11, 0.28, 0.28], [6.3, 0.12, 0.14]];
const TUMBLER = [[1, 1, 1], [2.32, 0.72, 0.6], [4.25, 0.42, 0.34], [6.63, 0.18, 0.2]];
const CHIME = [[1, 1, 1], [2.76, 0.3, 0.4], [5.4, 0.12, 0.2]];
const WOOD = [[1, 1, 1], [2.76, 0.42, 0.5], [5.4, 0.16, 0.28]];

// soon: when the browser has a moment to spare
const idle = (fn) => { window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(fn, 60); };

export function createTouches(ac, soon = idle) {
  const { sampleRate: rate } = ac, r = Math.random, now = () => ac.currentTime;
  const node = (type, set = {}) => { const n = ac[`create${type}`](); for (const [k, v] of Object.entries(set)) { if (n[k] instanceof AudioParam) n[k].value = v; else n[k] = v; } return n; };
  const buffer = (seconds, channels, fill) => { const n = Math.floor(seconds * rate), b = ac.createBuffer(channels, n, rate); for (let c = 0; c < channels; c++) fill(b.getChannelData(c), n, c); return b; };

  /* ---------- the way out: a small white studio ---------- */

  const dry = node('Gain'), wet = node('Gain', { gain: 0.55 }), guard = node('DynamicsCompressor', { threshold: -9, knee: 6, ratio: 10, attack: 0.001, release: 0.09 }), out = node('Gain');
  dry.connect(guard);
  guard.connect(out).connect(ac.destination);
  const NOISE = buffer(0.5, 1, (d, n) => { for (let i = 0; i < n; i++) d[i] = r() * 2 - 1; });
  // Its echo is most of the work, and nobody misses it in the very first sound: so it is made in two steps, when there is time.
  soon(() => {
    const echo = buffer(0.32, 2, (d, n, c) => {
      for (const [ms, v] of [[6.1, 0.8], [9.7, -0.62], [14.3, 0.5], [19.9, -0.42], [27.1, 0.32], [35.3, 0.24]]) d[Math.floor(((ms + c * 1.3) / 1000) * rate)] += v;
      const fade = Math.exp(-8 / rate);
      for (let i = Math.floor(0.01 * rate), low = 0, k = Math.exp(-0.08); i < n; i++, k *= fade) d[i] += (low += (r() * 2 - 1 - low) * (0.6 * k + 0.08)) * k * k * 0.45;
    });
    soon(() => wet.connect(node('Convolver', { buffer: echo })).connect(guard));
  });
  node('Oscillator'); // the first one makes the browser draw its wave: better now than in the middle of a throw

  // Where something is and how much of the room is heard with it. Nine places from left to right, each of them made once.
  const ways = new Map();
  function way(where, echo) {
    const side = Math.round(Math.max(-0.8, Math.min(0.8, where)) * 5), id = `${side} ${echo}`;
    let to = ways.get(id);
    if (!to) {
      const more = node('Gain', { gain: echo });
      ways.set(id, to = side ? node('StereoPanner', { pan: side / 5 }) : node('Gain', { gain: Math.SQRT1_2 })); // as loud in the middle as at the sides
      to.connect(dry); to.connect(more); more.connect(wet);
    }
    return to;
  }

  /* ---------- how something sounds ---------- */

  // The clock of the sound may tick on between two of these lines. So the time is asked for last, and everything dies away on a ramp:
  // with setTargetAtTime or a curve, a sound that is a moment late can be lost.
  const fade = (g, loud, t, soft, tau) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + soft);
    g.gain.exponentialRampToValueAtTime(loud * Math.exp(-8), t + soft + tau * 8);
  };
  const run = (s, from, to, last, more) => { s.start(from, ...(s.loop ? [r() * 0.45] : [])); s.stop(to); s.onended = () => { last.disconnect(); more?.disconnect(); }; };

  // A tone that dies away by itself. f to f2 in bend seconds; tau: a third of it is left after so many seconds
  function tone(f, { f2 = f, bend = 0.01, tau = 0.05, loud = 0.1, at = 0, soft = 0.0012, where = 0, echo = 0.2, into = way(where, echo) } = {}) {
    if (f > 17000) return;
    const o = node('Oscillator', { frequency: f }), g = node('Gain', { gain: 0 }), t = now() + at;
    if (f2 !== f) o.frequency.setTargetAtTime(f2, t, bend);
    fade(g, loud, t, soft, tau);
    o.connect(g).connect(into);
    run(o, t, t + soft + tau * 8, g);
  }
  // A burst of noise through a band. swell: it comes and goes instead of beginning at once, and moves over to a side
  function hiss(f, { f2 = f, q = 1, tau = 0.01, loud = 0.2, type = 'bandpass', at = 0, soft = 0.0008, swell = 0, where = 0, to = 0, echo = 0.15 } = {}) {
    const s = node('BufferSource', { buffer: NOISE, loop: true }), b = node('BiquadFilter', { type, Q: q }), g = node('Gain', { gain: 0 }), t = now() + at;
    b.frequency.setValueAtTime(f, t);
    if (f2 !== f) b.frequency.exponentialRampToValueAtTime(f2, t + (swell || tau * 3));
    s.connect(b).connect(g);
    if (swell) {
      const side = node('StereoPanner');
      g.gain.setValueAtTime(0, t);
      for (let i = 1; i <= 8; i++) g.gain.linearRampToValueAtTime(loud * Math.sin(Math.PI * (i / 8) ** 0.6) ** 2, t + swell * i / 8);
      side.pan.setValueAtTime(0, t);
      side.pan.linearRampToValueAtTime(to, t + swell);
      g.connect(side).connect(dry);
      run(s, t, t + swell + 0.01, g, side);
    } else {
      fade(g, loud, t, soft, tau);
      g.connect(way(where, echo));
      run(s, t, t + soft + tau * 8 + 0.01, g);
    }
  }
  // Something that is struck. split: every note is two that are not quite the same, so that it shimmers
  const struck = (f, rings, { loud = 0.1, tau = 0.1, split = 0, soft = 0.001, ...rest } = {}) => {
    for (const [ratio, v, life] of rings) for (const s of split ? [-1, 1] : [0]) tone(f * ratio + s * split * (1 + ratio * 0.6), { tau: tau * life, loud: loud * v * (split ? (s < 0 ? 0.7 : 0.3) : 1), soft, ...rest });
  };
  // A felt hammer on a wooden bar, as in the games
  const bar = (f, loud, { at = 0, tau = 0.16, where = 0, echo = 0.5 } = {}) => {
    tone(f, { tau, loud, at, where, echo, soft: 0.003 });
    tone(f * 3.98, { tau: tau * 0.2, loud: loud * 0.26, at, where, echo, soft: 0.0015 });
    tone(f * 2.01, { tau: tau * 0.45, loud: loud * 0.1, at, where, echo, soft: 0.002 });
    hiss(2400, { tau: 0.0025, loud: loud * 0.5, at, where, echo, q: 0.8 });
  };

  let flying = null; // the ring of the coin that is in the air
  // It rattles on the table, faster and faster, until it lies still. Each blow is made just before it is heard: all of them at once
  // would cost a picture.
  function rattle(note) {
    const from = now();
    for (let i = 0, t = 0.055, gap = 0.058; i < 11; i++, t += gap, gap *= 0.84) {
      const v = (1 - i / 11) ** 1.1, when = from + t;
      setTimeout(() => {
        const at = Math.max(0, when - now());
        struck(note * (0.99 + 0.02 * r()), DISC.slice(0, 5), { loud: 0.026 * v, tau: 0.013, at, echo: 0.3 });
        hiss(3900, { q: 0.9, tau: 0.0014, loud: 0.05 * v, at, echo: 0.3 });
        tone(610, { tau: 0.008, loud: 0.03 * v, at, echo: 0.3 });
      }, t * 1000 - 40);
    }
  }

  return {
    // 1. A thumb under a coin. It sings as long as it flies, and flickers as its two faces come round. turns: how often a second
    toss({ note = 2960, turns = 7.6 } = {}) {
      const t = now(), air = node('Gain'), flicker = node('Gain', { gain: 0.72 }), spin = node('Oscillator', { frequency: turns }), depth = node('Gain', { gain: 0.26 });
      this.hush();
      spin.connect(depth).connect(flicker.gain);
      flicker.connect(air).connect(way(0, 0.35));
      run(spin, t, t + 2.8, air, depth);
      for (const [ratio, v, life] of DISC) for (const [s, k] of [[-1, 0.7], [1, 0.3]]) tone(note * ratio + s * (1.2 + ratio), { tau: 0.34 * life, loud: 0.075 * v * k, into: flicker });
      hiss(5200, { type: 'highpass', q: 0.5, tau: 0.0012, loud: 0.06 });       // the nail
      tone(420, { f2: 250, bend: 0.008, tau: 0.011, loud: 0.07 });             // the thumb
      flying = air;
    },
    // It comes down on the table: short, because the table holds on to it. strength 0 to 1, last: from here on it only rattles
    drop({ note = 2960, strength = 1, last = false } = {}) {
      const k = strength ** 0.8;
      this.hush();
      struck(note * 0.995, DISC, { loud: 0.07 * k, tau: 0.045 + 0.02 * k, split: 2.2, echo: 0.35 });
      hiss(3400, { q: 0.7, tau: 0.0022, loud: 0.16 * k, echo: 0.35 });
      struck(560, WOOD, { loud: 0.11 * k, tau: 0.014, echo: 0.35 });
      tone(205, { f2: 150, tau: 0.022, loud: 0.15 * k, echo: 0.2 });
      if (last) rattle(note);
    },
    // Somebody has taken it out of the air
    hush() { flying?.gain.setTargetAtTime(0, now(), 0.012); flying = null; },

    // 2. The lens snaps on the one window that is wrong
    found({ where = 0 } = {}) {
      hiss(3600, { q: 1.6, tau: 0.0024, loud: 0.16, where });
      hiss(2700, { q: 1.6, tau: 0.0024, loud: 0.13, at: 0.045, where });
      bar(440, 0.055, { at: 0.09, tau: 0.17, where: where * 0.6 });
      bar(659.26, 0.055, { at: 0.2, tau: 0.3, where: where * 0.6, echo: 0.7 });
      tone(110, { tau: 0.16, loud: 0.05, at: 0.09, soft: 0.01 });
    },

    // 3. A card that is thrown to a side: a flick of the finger, and the air under it
    flick({ way: to = 1, loud = 1 } = {}) {
      hiss(3300, { q: 0.9, tau: 0.007, loud: 0.1 * loud, soft: 0.003 });
      hiss(1500, { f2: 3600, q: 1.3, swell: 0.15, loud: 0.12 * loud, at: 0.004, to: 0.55 * to });
      hiss(620, { f2: 900, q: 1.2, swell: 0.12, loud: 0.09 * loud, at: 0.01, to: 0.4 * to });
    },
    // It lies on its other face, and says what it was: a clear note for a right call, a dull one for a wrong one
    call({ right = true } = {}) {
      hiss(2100, { type: 'lowpass', q: 0.5, tau: 0.005, loud: 0.24, echo: 0.25 });
      tone(560, { f2: 400, bend: 0.006, tau: 0.012, loud: 0.1, echo: 0.25 });
      tone(195, { f2: 120, bend: 0.012, tau: 0.024, loud: 0.18, echo: 0.15 });
      if (right) { bar(587.33, 0.036, { at: 0.075, tau: 0.1 }); bar(880, 0.042, { at: 0.16, tau: 0.17 }); }
      else { bar(329.63, 0.07, { at: 0.09, tau: 0.04, echo: 0.2 }); struck(415, WOOD, { loud: 0.05, tau: 0.016, at: 0.09, echo: 0.2 }); }
    },

    // 4. The lid of a machine springs open. n: which note
    lid({ n = 0, at = 0, where = 0, loud = 1 } = {}) {
      const f = pitch(Math.round(n));
      tone(f * 0.62, { f2: f, bend: 0.007, tau: 0.028, loud: 0.07 * loud, at, where, soft: 0.002, echo: 0.3 });
      tone(f * 2, { tau: 0.01, loud: 0.01 * loud, at: at + 0.004, where, echo: 0.3 });
      hiss(4600, { q: 1.2, tau: 0.0012, loud: 0.03 * loud, at, where, echo: 0.3 });
    },
    // and snaps shut
    shut({ at = 0, where = 0, loud = 1 } = {}) {
      hiss(1900, { q: 0.7, tau: 0.0028, loud: 0.14 * loud, at, where, echo: 0.2 });
      tone(400 + 60 * r(), { f2: 290, bend: 0.005, tau: 0.01, loud: 0.07 * loud, at, where, echo: 0.2 });
    },
    // All of them have lined up: one note for each letter, and they are done
    lined() {
      [0, 2, 3, 5].forEach((n, i) => bar(pitch(n), 0.045, { at: i * 0.36, tau: i === 3 ? 0.4 : 0.22, where: -0.45 + i * 0.3 }));
      [146.83, 220, 293.66, 369.99, 440.49].forEach((f, i) => tone(f, { tau: 0.55, loud: [0.03, 0.03, 0.025, 0.02, 0.0033][i], at: 1.08, soft: 0.05, echo: 0.5 }));
    },

    // 5. A wooden piece is set down on the next square
    step({ at = 0, where = 0, loud = 1 } = {}) {
      struck(760 * (0.96 + 0.08 * r()), WOOD, { loud: 0.085 * loud, tau: 0.017, at, where, echo: 0.3 });
      hiss(2900, { q: 0.8, tau: 0.003, loud: 0.055 * loud, at, where, echo: 0.3 });
      tone(230, { f2: 180, tau: 0.018, loud: 0.06 * loud, at, where, echo: 0.1 });
    },
    // A drinking glass comes down over it, and once more, softly
    glass({ where = 0 } = {}) {
      for (const [at, k] of [[0, 1], [0.25, 0.3]]) {
        struck(2349, TUMBLER, { loud: 0.075 * k, tau: 0.11 * (0.55 + 0.45 * k), at, where, split: 2.6, echo: 0.6 });
        hiss(5600, { q: 0.7, tau: 0.0013, loud: 0.12 * k, at, where, echo: 0.3 });
        struck(470, WOOD, { loud: 0.1 * k, tau: 0.016, at, where, echo: 0.3 });
        tone(170, { f2: 130, tau: 0.03, loud: 0.12 * k, at, where, echo: 0.3 });
      }
    },

    // 6. A hidden flag: three small glasses, a fourth for the last one
    flag({ last = false } = {}) {
      [587.33, 739.99, 880, ...(last ? [1174.66] : [])].forEach((f, i) => struck(f, CHIME, { loud: 0.05, tau: 0.24 + i * 0.07, at: i * 0.085, where: -0.2 + i * 0.2, echo: 0.7, split: 0.7, soft: 0.002 }));
    },

    // 7. Copied: tick, tick
    copied() {
      hiss(3000, { q: 1.4, tau: 0.0028, loud: 0.2 }); tone(1174.66, { tau: 0.008, loud: 0.055 });
      hiss(4200, { q: 1.4, tau: 0.0028, loud: 0.24, at: 0.085 }); tone(1760, { tau: 0.014, loud: 0.06, at: 0.085 });
    },

    // Nothing more from here, not even what is still to come
    end() { out.gain.setTargetAtTime(0, now(), 0.008); setTimeout(() => out.disconnect(), 80); },
  };
}
