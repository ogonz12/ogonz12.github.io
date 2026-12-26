// Every sound of the game, made here with the Web Audio API, nothing loaded: paper, a pin, lamps, and a building in the evening air.
// Nothing has to be heard to play. Everything also shows.
//
//   where: -1 is the left edge of the screen, 1 the right one
import { clamp, lerp } from '../../core.js';

const STEPS = [0, 2, 4, 7, 9]; // five notes that sound well in any order
const pitch = (n, root = 220) => root * 2 ** (Math.floor(n / 5) + STEPS[((n % 5) + 5) % 5] / 12);

const NAMES = ['round', 'land', 'peel', 'fold', 'arrive', 'good', 'click', 'lost', 'file', 'book', 'pick', 'pin', 'wrong', 'right', 'half', 'copy', 'stack', 'back', 'end', 'taken'];

// audio(): the audio context of the page. It may still be asleep, a tap wakes it up. audio(false): nothing to hear for now.
export function createSound(audio) {
  let rig = null, muted = false, over = false, uneasy = 0;
  const wake = () => {
    if (over) return null;
    try { const ac = audio(); rig ??= build(ac); return ac; } catch { over = true; return null; } // no sound here: play on in silence
  };
  const level = () => rig?.level(muted || document.hidden ? 0 : 0.86);
  const hidden = () => level();
  document.addEventListener('visibilitychange', hidden);
  const sound = {
    wake() { if (!muted && wake()) { level(); rig.unease(uneasy); } },
    mute(yes) { muted = yes; level(); if (yes) audio(false); },
    // how many windows are lost: a low hum that does not agree with itself
    unease(n) { uneasy = n; rig?.unease(n); },
    destroy() { over = true; document.removeEventListener('visibilitychange', hidden); rig?.close(); rig = null; },
  };
  for (const name of NAMES) sound[name] = (...a) => {
    if (muted || document.hidden) return;
    const ac = wake();
    if (!ac) return;
    const play = () => { level(); rig?.[name](...a); };
    // While the context sleeps its clock stands still, and everything asked for would sound at once when it wakes up.
    if (ac.state === 'running') return void play();
    const asked = performance.now();
    ac.resume().then(() => { if (!over && performance.now() - asked < 500) { rig.unease(uneasy); play(); } }).catch(() => {});
  };
  return sound;
}

function build(ac) {
  const { sampleRate: rate } = ac, r = Math.random, now = () => ac.currentTime;
  const node = (type, set = {}) => { const n = ac[`create${type}`](); for (const [k, v] of Object.entries(set)) { if (n[k] instanceof AudioParam) n[k].value = v; else n[k] = v; } return n; };
  const buffer = (seconds, channels, fill) => { const n = Math.floor(seconds * rate), b = ac.createBuffer(channels, n, rate); for (let c = 0; c < channels; c++) fill(b.getChannelData(c), n); return b; };

  /* ---------- the way out ---------- */

  const out = node('Gain', { gain: 0 }), guard = node('DynamicsCompressor', { threshold: -16, knee: 10, ratio: 6, attack: 0.003, release: 0.18 });
  const ceiling = node('WaveShaper', { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.2) * 0.9) });
  const dry = node('Gain', { gain: 1.45 }), wet = node('Gain', { gain: 0.7 });
  // the street in front of the building: one second of dark echo
  const street = node('Convolver', { buffer: buffer(1.3, 2, (d, n) => { let low = 0; for (let i = 0; i < n; i++) { const t = i / n; low += (r() * 2 - 1 - low) * (0.42 * (1 - t) ** 2 + 0.05); d[i] = low * (1 - t) ** 3.2 * Math.min(1, i / 500); } }) });
  dry.connect(guard);
  wet.connect(street).connect(guard);
  guard.connect(out).connect(ceiling).connect(ac.destination);

  /* ---------- what paper is made of ---------- */

  // Thousands of tiny cracks. dense(t): how many a second at time t (0 to 1), loud(t): how loud, air: the hiss between them
  const paper = (seconds, dense, loud, { crack = 0.0014, air = 0.12 } = {}) => buffer(seconds, 1, (d, n) => {
    let hiss = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, v = loud(t);
      if (r() < dense(t) / rate) {
        const a = v * (0.2 + 1.5 * r() ** 5), life = crack * (0.35 + 1.5 * r()) * rate, end = Math.min(n - i, life * 5);
        for (let k = 0; k < end; k++) d[i + k] += a * (r() * 2 - 1) * Math.exp(-k / life);
      }
      hiss += (r() * 2 - 1 - hiss) * 0.45;
      d[i] += hiss * air * v;
    }
  });
  // Glue lets go in little jerks that come faster and faster, then the label is free.
  const glue = (seconds) => buffer(seconds, 1, (d, n) => {
    for (let at = 0; at < n;) {
      const t = at / n, v = Math.min(1, t * 9) * (0.55 + 0.45 * t) * (0.35 + 0.65 * r()), f = lerp(1300, 3300, t) * (0.75 + 0.5 * r()), life = rate * 0.0016, end = Math.min(n - at, life * 6);
      for (let k = 0; k < end; k++) d[at + k] += v * Math.exp(-k / life) * (0.62 * Math.sin((2 * Math.PI * f * k) / rate) + 0.5 * (r() * 2 - 1));
      at += Math.floor((rate / lerp(85, 300, t ** 1.5)) * (0.55 + 0.9 * r()));
    }
  });
  // a few of each, so that no two in a row sound the same. Made when they are needed for the first time.
  const some = (make, n = 3) => { const all = []; let last = 0; return () => { last = (last + 1 + Math.floor(r() * (n - 1))) % n; return (all[last] ??= make()); }; };
  const bell = (t) => Math.sin(Math.PI * t), fade = (k) => (t) => (1 - t) ** k;
  const RUSTLE = some(() => paper(0.34, (t) => 900 * bell(t) + 60, (t) => bell(t ** 0.6)));
  const SLAP = some(() => paper(0.2, (t) => 2600 * (1 - t) ** 2, fade(3), { crack: 0.0022, air: 0.5 }));
  const FLAP = some(() => paper(0.11, (t) => 1500 * bell(t), (t) => bell(t ** 0.5), { crack: 0.0009, air: 0.7 }), 5);
  const CREASE = some(() => paper(0.16, (t) => 4200 * (t < 0.5 ? 1 : 0.4), (t) => (t < 0.08 ? t / 0.08 : (1 - t) ** 1.3), { crack: 0.0006, air: 0.2 }));
  const GLUE = some(() => glue(0.5));
  const AIR = buffer(2, 1, (d, n) => { let low = 0; for (let i = 0; i < n; i++) { low = low * 0.97 + (r() * 2 - 1) * 0.12; d[i] = low; } const m = Math.floor(rate * 0.2); for (let i = 0; i < m; i++) d[n - m + i] = d[n - m + i] * (1 - i / m) + d[i] * (i / m); });

  /* ---------- how something sounds ---------- */

  const live = new Set(); // everything that is sounding or about to
  const MOST = 90;
  function route(g, where, echo) {
    const side = node('StereoPanner', { pan: clamp(where, -0.85, 0.85) });
    g.connect(side).connect(dry);
    if (!echo) return side;
    const send = node('Gain', { gain: echo });
    side.connect(send).connect(wet);
    return { disconnect() { side.disconnect(); send.disconnect(); } };
  }
  const run = (n, from, to, tail) => { live.add(n); n.start(from); n.stop(to); n.onended = () => { live.delete(n); tail.disconnect(); }; };

  // A tone that dies away. f to f2, soft: how long it takes to come in
  function tone(f, { f2 = f, life = 0.5, loud = 0.1, type = 'sine', at = 0, soft = 0.006, where = 0, echo = 0.4, hold = 0 } = {}) {
    if (live.size > MOST) return;
    const t = now() + at, o = node('Oscillator', { type }), g = node('Gain', { gain: 0 });
    o.frequency.setValueAtTime(f, t);
    if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + life * 0.8);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + soft);
    if (hold) g.gain.setValueAtTime(loud, t + soft + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + soft + hold + life);
    o.connect(g);
    run(o, t, t + soft + hold + life + 0.03, route(g, where, echo));
  }
  // A piece of noise. band: [type, frequency, Q, frequency at the end], swell: rises and falls instead of beginning at once
  function rush(buf, { loud = 0.3, at = 0, speed = 1, where = 0, to = where, echo = 0.15, band = null, life = 0, swell = false } = {}) {
    if (live.size > MOST) return;
    const t = now() + at, s = node('BufferSource', { buffer: buf }), g = node('Gain', { gain: loud }), long = life || buf.duration / speed;
    s.playbackRate.value = speed;
    if (life) {
      g.gain.setValueAtTime(swell ? 0 : loud, t);
      if (swell) { g.gain.linearRampToValueAtTime(loud, t + life * 0.55); g.gain.linearRampToValueAtTime(0, t + life); } else g.gain.exponentialRampToValueAtTime(0.0001, t + life);
    }
    let last = s;
    if (band) {
      const f = node('BiquadFilter', { type: band[0], frequency: band[1], Q: band[2] ?? 0.7 });
      if (band[3]) { f.frequency.setValueAtTime(band[1], t); f.frequency.exponentialRampToValueAtTime(band[3], t + long); }
      last = last.connect(f);
    }
    last.connect(g);
    const side = node('StereoPanner', { pan: clamp(where, -0.85, 0.85) }), send = node('Gain', { gain: echo });
    if (to !== where) { side.pan.setValueAtTime(clamp(where, -0.85, 0.85), t); side.pan.linearRampToValueAtTime(clamp(to, -0.85, 0.85), t + long); }
    g.connect(side).connect(dry);
    side.connect(send).connect(wet);
    live.add(s);
    if (life) { s.loop = true; s.start(t, buf === AIR ? r() * 1.5 : 0); s.stop(t + life + 0.02); } else s.start(t);
    s.onended = () => { live.delete(s); side.disconnect(); send.disconnect(); };
  }
  // A felt hammer on a wooden bar
  function bar(f, loud = 0.09, { at = 0, where = 0, life = 0.9, echo = 0.6 } = {}) {
    tone(f, { life, loud, at, where, echo, soft: 0.004 });
    tone(f * 3.98, { life: life * 0.22, loud: loud * 0.22, at, where, echo: 0.2, soft: 0.002 });
    tone(f * 0.5, { life: life * 0.5, loud: loud * 0.18, at, where, echo: 0, soft: 0.004 });
  }
  const knock = (f, loud, { at = 0, where = 0, life = 0.12, echo = 0.2 } = {}) => { tone(f, { f2: f * 0.52, life, loud, at, where, echo, soft: 0.002 }); rush(AIR, { life: life * 0.5, loud: loud * 1.6, at, where, echo, band: ['lowpass', f * 5, 0.5] }); };
  const tick = (f, loud, at = 0, where = 0) => { rush(CREASE(), { life: 0.012, loud: loud * 2.4, at, where, echo: 0.05, band: ['bandpass', f, 1.6] }); tone(f * 0.5, { life: 0.018, loud: loud * 0.5, at, where, echo: 0, soft: 0.001 }); };
  // a lamp that loses its current: a hum in pieces
  function buzz(loud, { at = 0, life = 0.42, where = 0, f = 100 } = {}) {
    const t = now() + at, o = node('Oscillator', { type: 'sawtooth', frequency: f }), b = node('BiquadFilter', { type: 'bandpass', frequency: 740, Q: 0.8 }), g = node('Gain', { gain: 0 });
    for (let k = 0; k < life; k += 0.022 + r() * 0.05) g.gain.setTargetAtTime(r() < 0.5 ? loud * (0.4 + r()) : 0, t + k, 0.003);
    g.gain.setTargetAtTime(0, t + life, 0.004);
    o.connect(b).connect(g);
    run(o, t, t + life + 0.06, route(g, where, 0.3));
  }

  /* ---------- what is always there: the air over the street, and the hum of lost windows ---------- */

  const air = node('BufferSource', { buffer: AIR, loop: true }), airBand = node('BiquadFilter', { type: 'lowpass', frequency: 300 }), airBy = node('Gain', { gain: 0.018 }), sway = node('Oscillator', { frequency: 0.06 }), swayBy = node('Gain', { gain: 0.007 });
  air.connect(airBand).connect(airBy).connect(dry);
  sway.connect(swayBy).connect(airBy.gain);
  const humBy = node('Gain', { gain: 0 }), humBand = node('BiquadFilter', { type: 'lowpass', frequency: 420 });
  const hum = [[58.3, 0.5, 'sine'], [116.5, 0.3, 'triangle'], [123.5, 0.24, 'triangle']].map(([f, v, type]) => { const o = node('Oscillator', { type, frequency: f }), g = node('Gain', { gain: v }); o.connect(g).connect(humBand); return o; });
  humBand.connect(humBy).connect(dry);
  for (const n of [air, sway, ...hum]) n.start();

  const chord = (notes, loud, o = {}) => notes.forEach((f, i) => tone(f, { life: 2.2, loud: loud * [1, 0.7, 0.55, 0.4][i], soft: 0.35, echo: 0.8, at: i * 0.03, type: i ? 'sine' : 'triangle', ...o }));

  return {
    level(v) { out.gain.cancelScheduledValues(now()); out.gain.setTargetAtTime(v, now(), 0.05); },
    unease(n) { humBy.gain.setTargetAtTime(n ? 0.022 + 0.017 * Math.min(n, 5) : 0, now(), 0.7); },

    round(n) { const f = 110 * 2 ** ([0, 2, 4, 5, 7, -3][n - 1] / 12); chord([f, f * 1.5, f * 2, f * 2.5], 0.085); bar(f * 4, 0.05, { at: 0.25, life: 1.6 }); },
    end(good) { const f = 146.8; chord([f / 2, f, f * 1.5], 0.08); (good ? [5, 7, 9, 10] : [7, 5]).forEach((n, i) => bar(pitch(n, 146.8), 0.075, { at: 0.1 + i * 0.13, life: 1.5 })); },

    // the desk
    land() { rush(SLAP(), { loud: 0.36, speed: 0.8 + r() * 0.12, where: 0.3, band: ['lowpass', 3200, 0.4] }); knock(118, 0.24, { where: 0.3 }); rush(RUSTLE(), { loud: 0.07, at: 0.05, speed: 1.1, where: 0.3 }); },
    peel() { rush(GLUE(), { loud: 0.3, speed: 0.9 + r() * 0.2, where: 0.3, echo: 0.08, band: ['highpass', 500, 0.5] }); rush(FLAP(), { loud: 0.3, at: 0.5, speed: 0.75, where: 0.34, band: ['bandpass', 1500, 0.6] }); rush(FLAP(), { loud: 0.16, at: 0.6, speed: 0.66, where: 0.38, band: ['bandpass', 1100, 0.6] }); },
    file() { rush(RUSTLE(), { loud: 0.2, speed: 1.25, where: 0.3, band: ['bandpass', 1800, 0.5, 700] }); knock(96, 0.1, { at: 0.24, where: 0.3 }); },
    book() { rush(RUSTLE(), { loud: 0.17, speed: 0.95, where: 0.2, band: ['bandpass', 2300, 0.5] }); knock(170, 0.09, { at: 0.12, where: 0.2, life: 0.07 }); },
    pick() { tick(4200, 0.13, 0, 0.3); tone(1760, { life: 0.11, loud: 0.03, where: 0.3 }); },
    // through the paper, and into the wood under it
    pin() { rush(CREASE(), { loud: 0.4, life: 0.02, at: 0.18, where: 0.3, band: ['highpass', 1800, 0.6] }); knock(340, 0.34, { at: 0.188, where: 0.3, life: 0.06 }); knock(150, 0.3, { at: 0.19, where: 0.3, life: 0.11 }); },

    // a sheet on its way to a window
    fold(where) { rush(CREASE(), { loud: 0.24, at: 0.02, speed: 0.9, where: 0.3 }); rush(CREASE(), { loud: 0.34, at: 0.2, speed: 1.15, where: 0.28 }); rush(AIR, { life: 0.7, swell: true, loud: 0.55, at: 0.16, where: 0.3, to: where, echo: 0.3, band: ['bandpass', 520, 0.7, 1500] }); },
    arrive(floor, where) { knock(150 + floor * 9, 0.3 - floor * 0.014, { where, echo: 0.9, life: 0.13 }); rush(FLAP(), { loud: 0.12, speed: 0.6, where, echo: 0.8, band: ['lowpass', 1500, 0.5] }); [0, 2].forEach((k, i) => tone(pitch(floor + 3 + k), { life: 0.5, loud: 0.036, at: 0.22 + i * 0.09, where, echo: 0.9 })); },
    good(floor, where) { [0, 2, 4].forEach((k, i) => bar(pitch(floor + 3 + k), 0.05, { at: i * 0.075, where, life: 0.8 })); },

    // somebody clicked
    click(where) { tick(2600, 0.2, 0, where); tick(3300, 0.13, 0.085, where); rush(AIR, { life: 0.55, swell: true, loud: 0.42, at: 0.02, where, echo: 0.3, band: ['bandpass', 180, 0.8, 700] }); },
    lost(where) { buzz(0.2, { where }); knock(82, 0.55, { where, life: 0.34, echo: 0.6 }); [[92.5, 0.13], [98, 0.1], [138.6, 0.07]].forEach(([f, v]) => tone(f, { f2: f * 0.94, life: 1.7, loud: v, type: 'triangle', where: where * 0.5, echo: 0.7, soft: 0.02 })); },
    back(where) { tick(2000, 0.24, 0, where); knock(210, 0.14, { where, life: 0.05 }); [0, 2, 3, 5].forEach((k, i) => bar(pitch(k + 5), 0.065, { at: 0.06 + i * 0.09, where, life: 1.2 })); chord([146.8, 220, 293.7], 0.05, { at: 0.1, soft: 0.25 }); },
    taken() {
      for (let k = 0; k < 11; k++) { const at = 1.5 * (k / 10) ** 0.8, where = r() * 1.2 - 0.9; buzz(0.1, { at, where, life: 0.25, f: 100 - k * 2 }); knock(98 - k * 3, 0.3, { at: at + 0.05, where, life: 0.22 }); }
      [55, 58.3, 82.4].forEach((f, i) => tone(f * 2, { f2: f, life: 3, loud: 0.16 - i * 0.03, type: 'triangle', soft: 0.5, hold: 0.9, echo: 0.7 }));
    },

    // a report
    right() { chord([146.8, 220, 293.7, 440], 0.07, { life: 2.4, soft: 0.12 }); bar(293.7, 0.1); },
    half() { bar(pitch(3), 0.1); bar(pitch(3), 0.07, { at: 0.16 }); },
    wrong() { bar(196, 0.1, { life: 0.5 }); bar(174.6, 0.1, { at: 0.17, life: 0.7 }); [3140, 5230].forEach((f, i) => { tone(f, { life: 0.16, loud: 0.02 - i * 0.008, at: 1.12, where: 0.3, soft: 0.001 }); tone(f, { life: 0.1, loud: 0.01 - i * 0.004, at: 1.24, where: 0.3, soft: 0.001 }); }); },
    // Copy after copy comes back out of the windows: a run that climbs as long as they keep coming
    copy(n, of, where) {
      const k = of > 1 ? n / (of - 1) : 1, step = Math.floor(k * Math.min(17, of - 1)), thin = Math.min(1, 9 / of) ** 0.5; // many sheets rustle together
      bar(pitch(step, 146.8 * 2), 0.045 + 0.025 * k, { where, life: 0.55 + 0.5 * k, echo: 0.7 });
      rush(FLAP(), { loud: 0.16 * thin, speed: 0.85 + r() * 0.5, where, echo: 0.4, band: ['bandpass', 1300 + 1500 * k, 0.6] });
      rush(FLAP(), { loud: 0.13 * thin, at: 1.7 + r() * 0.5, speed: 0.7 + r() * 0.2, where: 0.3, band: ['lowpass', 1900, 0.5] });
    },
    // all of them are there, and the pile is knocked straight
    stack() {
      [10, 12, 14, 17].forEach((q, i) => bar(pitch(q, 146.8), 0.075, { at: i * 0.055, life: 1.9, where: 0.1 }));
      knock(190, 0.26, { where: 0.3, life: 0.08 }); knock(180, 0.2, { at: 0.19, where: 0.3, life: 0.08 });
    },
    // fades out, then takes everything away
    close() { out.gain.cancelScheduledValues(now()); out.gain.setTargetAtTime(0, now(), 0.03); setTimeout(() => { for (const n of [air, sway, ...hum, ...live]) { n.onended = null; try { n.stop(); } catch { /* it has ended already */ } n.disconnect(); } live.clear(); ceiling.disconnect(); }, 200); },
  };
}
