// Every sound of the game, made here with the Web Audio API, nothing loaded: wheels of steel, a latch, small heavy doors.
// Nothing has to be heard to play. Everything also shows.
import { clamp } from '../../core.js';

const NAMES = ['tick', 'set', 'snap', 'land', 'latch', 'main', 'small', 'shut', 'rattle', 'home', 'held'];

// audio(): the audio context of the page. It may still be asleep, a tap wakes it up. audio(false): nothing to hear for now.
export function createSound(audio) {
  let rig = null, muted = false, over = false;
  const wake = () => { if (over) return null; try { const ac = audio(); rig ??= build(ac); return ac; } catch { over = true; return null; } }; // no sound here: play on in silence
  const level = () => rig?.level(muted || document.hidden ? 0 : 0.8);
  document.addEventListener('visibilitychange', level);
  const sound = {
    mute(yes) { muted = yes; level(); if (yes) audio(false); },
    // guesses per second: the pitch follows the true speed. 0 for silence: the wheels run down in so many seconds
    whirr(rate, down) { if (!rate) rig?.whirr(0, down); else if (!muted && !document.hidden) { if (!rig) wake(); rig?.whirr(rate); } },
    destroy() { over = true; document.removeEventListener('visibilitychange', level); rig?.close(); rig = null; },
  };
  for (const name of NAMES) sound[name] = (...a) => {
    if (muted || document.hidden) return;
    const ac = wake(); if (!ac) return;
    const play = () => { level(); rig?.[name](...a); };
    // While the context sleeps its clock stands still, and everything asked for would sound at once when it wakes up.
    if (ac.state === 'running') return void play();
    const asked = performance.now();
    ac.resume().then(() => { if (!over && performance.now() - asked < 400) play(); }).catch(() => {});
  };
  return sound;
}

function build(ac) {
  const { sampleRate: rate } = ac, r = Math.random, now = () => ac.currentTime, live = new Set(), MOST = 80;
  const node = (type, set = {}) => { const n = ac[`create${type}`](); for (const [k, v] of Object.entries(set)) { if (n[k] instanceof AudioParam) n[k].value = v; else n[k] = v; } return n; };
  const buffer = (long, fill, channels = 1) => { const n = Math.floor(long * rate), b = ac.createBuffer(channels, n, rate); for (let c = 0; c < channels; c++) fill(b.getChannelData(c), n); return b; };

  /* ---------- the way out: a room with a stone floor ---------- */

  const out = node('Gain', { gain: 0 }), guard = node('DynamicsCompressor', { threshold: -14, knee: 8, ratio: 7, attack: 0.002, release: 0.16 }), dry = node('Gain', { gain: 1.3 }), wet = node('Gain', { gain: 0.55 });
  const hall = node('Convolver', { buffer: buffer(1.6, (d, n) => { let low = 0; for (let i = 0; i < n; i++) { const t = i / n; low += (r() * 2 - 1 - low) * (0.55 * (1 - t) ** 2 + 0.06); d[i] = low * (1 - t) ** 3.4 * Math.min(1, i / 240); } }, 2) });
  dry.connect(guard); wet.connect(hall).connect(guard); guard.connect(out).connect(ac.destination);

  const NOISE = buffer(1, (d, n) => { for (let i = 0; i < n; i++) d[i] = r() * 2 - 1; });
  const run = (source, from, to, ...tail) => { live.add(source); source.start(from); source.stop(to); source.onended = () => { live.delete(source); for (const n of tail) n.disconnect(); }; };
  const send = (g, where, echo) => { const side = node('StereoPanner', { pan: clamp(where, -0.8, 0.8) }), more = node('Gain', { gain: echo }); g.connect(side); side.connect(dry); side.connect(more); more.connect(wet); return [g, side, more]; };

  // A tone that dies away, from f to f2
  function tone(f, { f2 = f, life = 0.1, loud = 0.1, type = 'sine', at = 0, soft = 0.001, where = 0, echo = 0.2 } = {}) {
    if (live.size > MOST) return;
    const t = now() + at, o = node('Oscillator', { type }), g = node('Gain', { gain: 0 });
    o.frequency.setValueAtTime(f, t); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + life * 0.7);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + soft); g.gain.exponentialRampToValueAtTime(0.0001, t + soft + life);
    o.connect(g); run(o, t, t + soft + life + 0.02, ...send(g, where, echo));
  }
  // A burst of noise through a band
  function hiss(f, { q = 1, life = 0.03, loud = 0.2, at = 0, f2 = 0, type = 'bandpass', where = 0, echo = 0.15, soft = 0.0008 } = {}) {
    if (live.size > MOST) return;
    const t = now() + at, s = node('BufferSource', { buffer: NOISE, loop: true }), b = node('BiquadFilter', { type, frequency: f, Q: q }), g = node('Gain', { gain: 0 });
    if (f2) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + life); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + soft); g.gain.exponentialRampToValueAtTime(0.0001, t + soft + life);
    s.connect(b).connect(g); live.add(s); s.start(t, r() * 0.9); s.stop(t + soft + life + 0.02);
    const tail = send(g, where, echo); s.onended = () => { live.delete(s); for (const n of tail) n.disconnect(); };
  }
  // A piece of steel that is struck: a few tones that do not fit together, the high ones gone first
  const steel = (f, loud, { life = 0.16, at = 0, where = 0, echo = 0.25 } = {}) => [[1, 1], [2.32, 0.6], [4.25, 0.36], [6.63, 0.2]].forEach(([k, v]) => tone(f * k * (0.995 + r() * 0.01), { life: life / k ** 0.6, loud: loud * v, at, where, echo }));

  /* ---------- the wheels while they race ---------- */

  const saw = node('Oscillator', { type: 'sawtooth', frequency: 60 }), saw2 = node('Oscillator', { type: 'triangle', frequency: 121 }), wind = node('BufferSource', { buffer: NOISE, loop: true });
  const windBand = node('BiquadFilter', { type: 'bandpass', frequency: 900, Q: 0.9 }), sawBand = node('BiquadFilter', { type: 'bandpass', frequency: 620, Q: 0.7 }), whirrBy = node('Gain', { gain: 0 }), sawBy = node('Gain', { gain: 0.32 }), windBy = node('Gain', { gain: 0.24 });
  saw.connect(sawBand); saw2.connect(sawBand); sawBand.connect(sawBy).connect(whirrBy); wind.connect(windBand).connect(windBy).connect(whirrBy); whirrBy.connect(dry);
  for (const n of [saw, saw2, wind]) n.start();
  let whirring = false, hum = 60;

  let lastTick = 0;
  return {
    level(v) { out.gain.setTargetAtTime(v, now(), 0.02); },
    whirr(speed, down = 0.15) {
      const t = now();
      if (!speed) { if (whirring) { whirrBy.gain.setTargetAtTime(0, t, down / 3); for (const [n, k] of [[saw, 1], [saw2, 2.01], [sawBand, 6], [windBand, 9]]) n.frequency.setTargetAtTime(hum * 0.5 * k, t, down / 1.5); } whirring = false; return; }
      // a hundred thousand guesses a second is a low hum, ten times as many are a fifth higher
      const f = hum = 46 * 1.5 ** clamp(Math.log10(speed) - 4, 0, 6);
      saw.frequency.setTargetAtTime(f, t, 0.12); saw2.frequency.setTargetAtTime(f * 2.01, t, 0.12); sawBand.frequency.setTargetAtTime(f * 6, t, 0.12); windBand.frequency.setTargetAtTime(f * 9, t, 0.12);
      whirrBy.gain.setTargetAtTime(0.16, t, 0.09); whirring = true;
    },
    tick() { if (now() - lastTick < 0.03) return; lastTick = now(); hiss(3600, { q: 2.4, life: 0.010, loud: 0.13, echo: 0.05 }); tone(1750 + r() * 160, { life: 0.012, loud: 0.022, echo: 0.05 }); },
    // a wheel clicks into its place
    set(i = 0) { hiss(2900 + r() * 500, { q: 1.8, life: 0.014, loud: 0.30, echo: 0.1, where: (i - 5) * 0.05 }); tone(410 + r() * 40, { f2: 250, life: 0.05, loud: 0.12, echo: 0.1, where: (i - 5) * 0.05 }); steel(1480 + (i % 5) * 60, 0.016, { life: 0.08 }); },
    snap() { hiss(2300 + r() * 900, { q: 1.2, life: 0.024, loud: 0.17, echo: 0.08 }); tone(300 + r() * 60, { f2: 200, life: 0.03, loud: 0.05, echo: 0.05 }); },
    // found: every letter falls a little deeper into the ear
    land(i = 0) { hiss(1900, { q: 0.9, life: 0.03, loud: 0.42, echo: 0.2 }); tone(150 + i * 9, { f2: 78 + i * 4, life: 0.13, loud: 0.36, echo: 0.2 }); steel(620 + i * 46, 0.045, { life: 0.2, echo: 0.35 }); },
    latch() { hiss(3300, { q: 1.4, life: 0.016, loud: 0.5, echo: 0.3 }); steel(980, 0.07, { life: 0.12 }); hiss(1500, { q: 0.9, life: 0.035, loud: 0.6, at: 0.07, echo: 0.3 }); tone(190, { f2: 88, life: 0.12, loud: 0.4, at: 0.07 }); steel(540, 0.09, { life: 0.24, at: 0.07, echo: 0.4 }); },
    // the big door: a spring lets go, air, and iron that swings
    main() { tone(92, { f2: 38, life: 0.5, loud: 0.62, echo: 0.3 }); hiss(320, { q: 0.5, life: 0.55, loud: 0.42, f2: 90, type: 'lowpass', echo: 0.4, soft: 0.02 }); steel(212, 0.09, { life: 0.9, echo: 0.6 }); tone(690, { f2: 850, life: 0.34, loud: 0.012, at: 0.16, type: 'triangle', echo: 0.5, soft: 0.06 }); },
    small(i = 1, where = 0) { const k = 0.86 + ((i * 0.618) % 1) * 0.4; hiss(2700 * k, { q: 1.2, life: 0.02, loud: 0.34, where, echo: 0.3 }); tone(168 * k, { f2: 74, life: 0.14, loud: 0.30, where, echo: 0.25 }); steel(470 * k, 0.05, { life: 0.3, where, echo: 0.5 }); },
    shut() { for (let i = 0; i < 9; i++) { const at = 0.13 + i * 0.026 + r() * 0.012, where = r() * 1.2 - 0.6; hiss(1300 + r() * 900, { q: 0.8, life: 0.03, loud: 0.26, at, where, echo: 0.3 }); tone(110 + r() * 50, { f2: 60, life: 0.11, loud: 0.20, at, where, echo: 0.2 }); } steel(300, 0.05, { life: 0.5, at: 0.3, echo: 0.6 }); },
    rattle(k = 1) { for (const [at, v] of [[0, 1], [0.045, 0.6], [0.085, 0.75]]) { hiss(1700, { q: 1, life: 0.022, loud: 0.34 * v * k, at }); tone(155, { f2: 96, life: 0.06, loud: 0.26 * v * k, at }); steel(760, 0.02 * v * k, { life: 0.09, at }); } },
    home() { hiss(1200, { q: 0.8, life: 0.05, loud: 0.3, echo: 0.2 }); tone(130, { f2: 70, life: 0.16, loud: 0.34 }); },
    // it held: three glasses, struck softly
    held(all) { [[523.3, 0], [784, 0.10], [987.8, 0.20], ...(all ? [[1318.5, 0.32], [1568, 0.46]] : [])].forEach(([f, at]) => { tone(f, { life: 1.7, loud: 0.055, at, soft: 0.006, echo: 0.9 }); tone(f * 2.76, { life: 0.35, loud: 0.010, at, echo: 0.8 }); }); },
    close() { for (const n of [saw, saw2, wind]) { try { n.stop(); } catch { /* never started */ } } for (const n of live) { n.onended = null; try { n.stop(); } catch { /* already over */ } } live.clear(); const t = now(); out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0, t, 0.015); for (const n of [saw, saw2, wind, whirrBy, wet, hall]) n.disconnect(); dry.disconnect(); guard.disconnect(); out.disconnect(); },
  };
}
