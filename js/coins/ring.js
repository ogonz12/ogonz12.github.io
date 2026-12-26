// The sound of a tossed coin: a few inharmonic partials, each split in two so that they shimmer.
// Made only when a visitor has just tossed one, so the browser allows it, and kept quiet.

// A free disc rings at these multiples of its lowest note. [ratio, loudness, seconds to die away]
const PARTIALS = [[1, 1, 0.95], [1.74, 0.34, 0.5], [2.33, 0.6, 0.62], [3.91, 0.26, 0.3], [4.12, 0.3, 0.26], [6.3, 0.14, 0.14]];

let audio = null, idle = 0;

// strength 0 to 1. damped: it hit the table, so it is cut short.
export function ring(strength, { note = 2350, damped = false } = {}) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(() => {});
    const t = audio.currentTime + 0.005, out = audio.createGain();
    out.gain.value = 0.036 * strength;
    out.connect(audio.destination);
    let end = 0;
    for (const [ratio, loud, life] of PARTIALS) {
      const last = life * (damped ? 0.3 : 1);
      for (const split of [-1, 1]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = note * ratio + split * (2 + ratio * 1.3);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(loud * 0.5, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + last);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + last + 0.02);
      }
      end = Math.max(end, last);
    }
    clearTimeout(idle);
    idle = setTimeout(() => { out.disconnect(); audio.suspend().catch(() => {}); }, (end + 1.5) * 1000);
  } catch { /* no sound here: the coin still flies */ }
}
