// The doors: when each of them opens, and how heavy it is. No graphics in here.
import { clamp } from '../../core.js';

const DIAL = 0.30;               // seconds in which a small lock turns to the password that it was given
const LATCH = 0.09;              // seconds before a door opens in which its knob turns: first the latch, then the spring
const EASE = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;

export function createDoors({ reduced, onsound = () => {} }) {
  const all = [];
  const door = (i) => ({ i, a: 0, v: 0, to: 0, latch: 0, latchTo: 0, red: 0, redTo: 0, heat: 0, heatTo: 0, wait: -1, then: 0, stiff: 8, loose: 0.42, dial: 0, dialTo: 0, dialWait: 0, dialFrom: 0 });
  let word = '';

  return {
    all,
    get word() { return word; },
    // as many as there are on the wall now
    size(n) { while (all.length < n) { const d = door(all.length), like = all[1]; if (like && like.to) { d.a = d.to = like.to; d.red = d.redTo = 1; d.latch = d.latchTo = Math.PI / 2; d.dial = d.dialTo = 1; } all.push(d); } all.length = n; },
    // the wheels of door i turn to the password, then the latch snaps and it springs open
    open(i, wait, angle, { stiff = 8, loose = 0.42, text = '' } = {}) {
      const d = all[i]; if (!d) return;
      if (text) word = text;
      d.wait = wait; d.then = angle; d.stiff = stiff; d.loose = loose;
      d.dialTo = 1; d.dialWait = reduced ? wait : Math.max(0, wait - DIAL);
    },
    // a shut door glows through its lock, from 0 to 1
    glow(i, to) { if (all[i]) all[i].heatTo = to; },
    // all of them, in a wave. Returns how long that takes
    shut() {
      let last = 0;
      for (const d of all) { d.heatTo = 0; if (reduced) d.heat = 0; }
      for (const d of all) if (d.to || d.wait >= 0 || d.a) { d.wait = -1; d.to = 0; d.stiff = 13 - Math.min(4, d.i * 0.2); d.loose = 0.9; d.redTo = 0; d.latchTo = 0; d.dialTo = 0; d.dialWait = 0.1 + d.i * 0.012; last = Math.max(last, 0.5); if (reduced) { d.a = d.v = d.red = d.latch = d.dial = 0; d.anew = d.dirty = true; } } else { d.dialTo = 0; d.latchTo = 0; }
      return reduced ? 0 : last;
    },
    // the big one is tried and does not give
    rattle(by) { const d = all[0]; if (d && !reduced) d.latch = by; },
    get open_() { let n = 0; for (const d of all) if (d.to) n++; return n; },

    // One picture further. moving: a door or a light; dialing: small wheels
    step(dt) {
      let moving = false, dialing = false;
      for (const d of all) {
        if (d.wait >= 0) {
          d.wait -= dt; moving = true;
          if (d.wait <= (reduced ? 0 : LATCH)) d.latchTo = Math.PI / 2;
          if (d.wait <= 0) { d.wait = -1; d.to = d.then; d.redTo = 1; onsound(d.i ? 'small' : 'main', d.i); if (reduced) { d.a = d.to; d.red = 1; d.latch = d.latchTo; } }
        }
        if (d.anew) { d.anew = false; moving = dialing = true; } // shut at once
        d.dialFrom = d.dial;
        if (d.dial !== d.dialTo) {
          if (d.dialWait > 0) d.dialWait -= dt;
          else { const way = Math.sign(d.dialTo - d.dial); d.dial = reduced ? d.dialTo : clamp(d.dial + way * dt / DIAL, 0, 1); }
          dialing = moving = true;
        } else if (d.was) dialing = true; // one more picture, without a blur
        d.was = d.dial !== d.dialFrom;
        if (d.latch !== d.latchTo) { d.latch += (d.latchTo - d.latch) * (1 - Math.exp(-dt * 24)); if (Math.abs(d.latchTo - d.latch) < 0.004) d.latch = d.latchTo; moving = true; }
        if (d.a !== d.to || d.v) {
          for (let left = dt; left > 0; left -= 1 / 120) {
            const t = Math.min(left, 1 / 120);
            d.v += ((d.to - d.a) * d.stiff * d.stiff - 2 * d.loose * d.stiff * d.v) * t; d.a += d.v * t;
            if (d.a < 0) { if (d.v < -0.6) onsound('shut', d.i); d.a = 0; d.v = Math.max(0, -d.v * 0.22 - 0.05); if (!d.to && d.v < 0.12) d.v = 0; }
          }
          if (Math.abs(d.to - d.a) < 0.0008 && Math.abs(d.v) < 0.004) { d.a = d.to; d.v = 0; }
          moving = true;
        }
        const red = d.to ? d.redTo : d.redTo * clamp(d.a * 6, 0, 1);
        if (d.heat !== d.heatTo) { d.heat += (d.heatTo - d.heat) * (reduced ? 1 : 1 - Math.exp(-dt * 11)); if (Math.abs(d.heatTo - d.heat) < 0.004) d.heat = d.heatTo; moving = true; }
        if (d.red !== red) { d.red += (red - d.red) * (1 - Math.exp(-dt * (red ? 9 : 11))); if (Math.abs(red - d.red) < 0.004) d.red = red; moving = true; }
      }
      return { moving, dialing };
    },
    // where a small wheel stands on its strip while the lock dials, and where it stood a moment ago
    dialed(d, j, at, N) {
      const go = (x) => { const e = EASE(x * 1.45 - j * 0.05); return at ? at - (1 - e) * (N * 0.35 + at * 0.4 + j * 3) : -(1 - e) * 24 * (x < 1 ? 1 : 0); };
      return [d.dial <= 0 ? 0 : go(d.dialFrom), d.dial <= 0 ? 0 : go(d.dial)];
    },
  };
}
