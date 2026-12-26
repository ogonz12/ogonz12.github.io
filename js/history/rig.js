// One watch, two receivers: its server, and somebody at the next table who listens on the same network.
// The day is made up. The messages are not a trick: every reading becomes JSON, with wss:// it is encrypted (cipher.js) with a key that
// only the watch and the server have, and each receiver draws what it can read from the bytes it got. Noise is what the bytes look like.
import { chacha20 } from './cipher.js';
import { clamp, lerp, onSize, reduced, rng, smooth, ticker } from '../core.js';

const RATE = 4;                 // packets per second
const GRAINS = 4;               // dots of noise per packet

// The day. Hours, heart rate, steps, and the way on the map or the place where nothing moves. `says`: the sentence it proves.
const DAY = [
  { from: 6.9, to: 7.62, way: 'run', n: 44, bpm: 151, steps: 5900, says: 0 },
  { from: 7.67, to: 8.4, at: 'home', n: 5, bpm: 78, steps: 300, says: 1 },
  { from: 8.5, to: 8.95, way: 'there', n: 14, bpm: 104, steps: 2900, says: 2 },
  { from: 9.1, to: 17.2, at: 'work', n: 7, bpm: 69, steps: 2100, says: 2 },
  { from: 17.4, to: 17.98, way: 'back', n: 18, bpm: 101, steps: 3600, says: 2 },
  { from: 18.3, to: 22.6, at: 'home', n: 6, bpm: 66, steps: 700, says: 3 },
  { from: 22.85, to: 23.9, at: 'home', n: 6, bpm: 51, steps: 0, says: 3 },
];
const PLACE = { home: [112, 268], work: [343.1, 261.8] };
const DEGREE = 7.8e-5;          // one unit of the map, in degrees. The town lies at 0, 0, where there is only a buoy

// One heartbeat, x in seconds from the beat: a dip, the spike, a second dip and a soft wave after it.
const bump = (x, at, w) => Math.exp(-(((x - at) / w) ** 2));
const beat = (x) => 0.62 * bump(x, 0, 0.026) - 0.12 * bump(x, -0.07, 0.03) - 0.24 * bump(x, 0.07, 0.03) + 0.11 * bump(x, 0.25, 0.07);
const clock = (h) => { const m = Math.round(h * 60) % 1440, hh = Math.floor(m / 60); return `${hh % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`; };

export function mountRig(el) {
  if (reduced()) return;        // the still version is complete, and its switch is css
  const air = el.querySelector('.air'), c = air.getContext('2d');
  const watch = el.querySelector('.watch'), screen = watch.querySelector('canvas'), s = screen.getContext('2d');
  const ends = [el.querySelector('.server'), el.querySelector('.stranger')], maps = ends.map((e) => e.querySelector('.map svg'));
  const ways = Object.fromEntries(['run', 'there', 'back'].map((k) => [k, el.querySelector(`#hm-way .${k}`)]));
  const line = new Path2D(Object.values(ways).map((p) => p.getAttribute('d')).join(''));

  /* ---------- the readings ---------- */

  const R = rng(5), day = [], long = Object.fromEntries(Object.entries(ways).map(([k, p]) => [k, p.getTotalLength()]));
  let walked = 0;
  for (const p of DAY) for (let i = 0; i < p.n; i++) {
    const k = i / (p.n - 1), way = p.way && ways[p.way], q = way ? way.getPointAtLength(long[p.way] * k) : { x: PLACE[p.at][0] + R() * 3 - 1.5, y: PLACE[p.at][1] + R() * 3 - 1.5 };
    walked += p.steps / p.n;
    day.push({
      time: clock(lerp(p.from, p.to, k)), bpm: Math.round(p.bpm - (p.way === 'run' ? 46 * (1 - smooth(k, 0, 0.16)) : 0) + R() * 5 - 2.5),
      steps: Math.round(walked), x: q.x, y: q.y, moves: !!way, says: p.says,
    });
  }
  const N = day.length;

  /* ---------- the wire ---------- */

  const key = crypto.getRandomValues(new Uint32Array(8)), nonce = new Uint32Array(3), to = new TextEncoder(), from = new TextDecoder();
  const inputs = [...el.querySelectorAll('.talk input')];
  let secret = inputs[1].checked, sent = 0; // some browsers remember the switch over a reload

  const cipher = (bytes, n) => { nonce[0] = n; return chacha20(key, nonce, bytes); }; // every message counts one up, and both ends count along
  const read = (bytes) => { try { return JSON.parse(from.decode(bytes)); } catch { return null; } };
  // A TLS record as it goes over the air: application data, version, length, and then nothing anybody can read.
  // The length counts what TLS and the WebSocket frame add around the message.
  const record = (bytes) => { const n = bytes.length + 23; return [0x17, 3, 3, n >> 8, n & 255, ...bytes.subarray(0, 24)].map((b) => b.toString(16).padStart(2, '0')).join(' '); };

  // wire[i]: packet i as it was last sent. If it is encrypted, the bare bytes are all there is to draw: `aim` is where the listener puts them.
  const wire = [], aim = new Float32Array(N * GRAINS * 2), noise = new Float32Array(N * GRAINS * 2);
  function send(i) {
    const d = day[i], bytes = to.encode(JSON.stringify({ bpm: d.bpm, steps: d.steps, at: [+((344 - d.y) * DEGREE).toFixed(5), +(d.x * DEGREE).toFixed(5)] })), n = secret ? ++sent : 0;
    if (n) { cipher(bytes, n); for (let g = 0, a = i * GRAINS * 2; g < GRAINS; g++) { aim[a + g * 2] = 4 + bytes[8 + g * 2] / 255 * 392; aim[a + g * 2 + 1] = 18 + bytes[9 + g * 2] / 255 * 322; } }
    wire[i] = { bytes, n };
  }

  /* ---------- words ---------- */

  const show = (p, o) => JSON.stringify(o).match(/[^,]+,?/g).forEach((t, i) => { p.children[i].textContent = t; }); // four pieces, so the lines always break in the same places

  // The large numbers: every digit has the same room, so the word behind them keeps still. Only a 1 in front is as narrow as it looks.
  const WIDE = [617, 409, 570, 588, 640, 600, 625, 577, 604, 625]; // thousandths of the size, as the typeface has them
  const nums = [...ends[0].querySelectorAll('.num')].map((e) => { e.setAttribute('aria-hidden', 'true'); e.insertAdjacentHTML('afterend', '<b class="sr"></b>'); return e; });
  const count = (e, n) => {
    const text = e.nextSibling.textContent = String(n).replace(/\B(?=(\d{3})+$)/g, ','); // read aloud, it is one number
    e.innerHTML = text.replace(/\d/g, (d, i) => (i || d !== '1' ? `<i style="margin-inline:${(605 - WIDE[d]) / 2000}em">${d}</i>` : d));
  };

  const raws = [ends[0].querySelector('.raw'), ends[1].querySelector('.raw .ws'), ends[1].querySelector('.raw .wss')];
  const says = [...ends[1].querySelectorAll('.facts .ws span')], seen = ends[1].querySelectorAll('.facts .num');
  function land(i) { // packet i has arrived at both ends
    const d = day[i], { bytes, n } = wire[i], got = read(n ? cipher(bytes.slice(), n) : bytes), heard = read(bytes);
    count(nums[0], got.bpm); count(nums[1], got.steps); show(raws[0], got);
    if (heard) { show(raws[1], heard); says.forEach((e, k) => e.classList.toggle('now', k === d.says)); }
    else { noise.set(aim.subarray(i * GRAINS * 2, (i + 1) * GRAINS * 2), i * GRAINS * 2); raws[2].textContent = record(bytes); seen[0].textContent = d.time + '.'; seen[1].textContent = bytes.length + 28; }
  }

  let mix = secret ? 1 : 0;     // 0: the listener reads, 1: noise
  function turn() { // the same packets once more, in the other way
    secret = inputs[1].checked; el.dataset.wire = secret ? 'wss' : 'ws';
    for (let i = 0; i < N; i++) send(i);
    if (secret) noise.set(aim);
    land(last);
  }
  for (const i of inputs) i.addEventListener('change', turn);

  /* ---------- where things are ---------- */

  let W = 0, H = 0, dpr = 1, small = false, below = false, trip = 1.25; // trip: seconds from the watch to a receiver
  const view = [{ x: 0, y: 0, k: 1 }, { x: 0, y: 0, k: 1 }], start = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  function measure() {
    const b = air.getBoundingClientRect(); if (!b.width) return;
    W = b.width; H = b.height; dpr = Math.min(devicePixelRatio || 1, 2); small = W < 540;
    air.width = Math.round(W * dpr); air.height = Math.round(H * dpr);
    screen.width = Math.round(screen.clientWidth * dpr); screen.height = Math.round(screen.clientHeight * dpr);
    maps.forEach((m, i) => { const r = m.getBoundingClientRect(); view[i].k = r.width / 400; view[i].x = r.left - b.left; view[i].y = r.top - b.top - 14 * view[i].k; });
    const u = watch.offsetWidth / 600, x = watch.offsetLeft + 300 * u, y = watch.offsetTop + 610 * u;
    below = view[0].y > y;      // the maps are under the watch: the packets leave further out and go round the number on the glass
    const out = below ? 148 * u + (small ? 22 : 26) : 178 * u;
    start[0].x = x - out; start[1].x = x + out; start[0].y = start[1].y = y;
    // Beside the watch a map can be near. Then the way takes less time, so that the packets do not lie on each other.
    trip = below ? 1.25 : clamp(Math.min(x - out - view[0].x - 349 * view[0].k, view[1].x + 58 * view[1].k - x - out) / 44 / RATE, 0.6, 1.25);
  }

  /* ---------- drawing ---------- */

  const GREY = [127, 152, 157], RED = [207, 44, 18];
  const dust = Array.from({ length: 13 }, (_, i) => { const k = smooth(i / 12, 0.25, 0.9); return `rgb(${RED.map((v, j) => Math.round(lerp(v, GREY[j], k))).join()})`; }); // red on the way out of the line, grey as noise
  const COLOR = ['#1f7a80', '#cf2c12'];

  function drawMap(side, now, pulse) {
    const v = view[side], m = side ? mix : 0, solid = 1 - smooth(m, 0, 0.2);
    if (solid > 0) {
      c.save(); c.translate(v.x, v.y); c.scale(v.k, v.k); c.globalAlpha = solid; c.lineJoin = c.lineCap = 'round';
      c.strokeStyle = '#fff'; c.lineWidth = (small ? 5 : 7) / v.k; c.stroke(line);
      c.strokeStyle = COLOR[side]; c.lineWidth = (small ? 2.6 : 3.8) / v.k; c.stroke(line); c.restore();
    }
    if (side && m > 0) { // the packets leave the line, first the ones from the morning
      const r = small ? 1.7 : 2.4;
      for (let i = 0; i < N; i++) {
        const e = smooth(m * 1.5 - (i / N) * 0.5, 0.06, 1), d = day[i];
        c.fillStyle = dust[Math.round(e * 12)]; c.beginPath();
        for (let g = 0; g < GRAINS; g++) {
          const j = (i * GRAINS + g) * 2, x = v.x + lerp(d.x, noise[j], e) * v.k, y = v.y + lerp(d.y, noise[j + 1], e) * v.k;
          c.moveTo(x + r, y); c.arc(x, y, r, 0, 7);
        }
        c.globalAlpha = Math.min(1, m * 8) * (i === last ? 1 : 0.86); c.fill();
      }
      c.globalAlpha = 1;
    }
    if (solid > 0) { // home and work, and where the person is now
      const q = small ? 3 : 4.5;
      c.globalAlpha = solid; for (const p in PLACE) { const x = v.x + PLACE[p][0] * v.k, y = v.y + PLACE[p][1] * v.k; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, q + 2, 0, 7); c.fill(); c.fillStyle = COLOR[side]; c.beginPath(); c.arc(x, y, q, 0, 7); c.fill(); }
      const x = v.x + now.x * v.k, y = v.y + now.y * v.k, r = small ? 5 : 7.5;
      c.globalAlpha = solid * (1 - pulse) * 0.45; c.fillStyle = COLOR[side]; c.beginPath(); c.arc(x, y, r * (1 + pulse * 2.2), 0, 7); c.fill();
      c.globalAlpha = solid; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r + 2.5, 0, 7); c.fill();
      c.fillStyle = COLOR[side]; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.globalAlpha = 1;
    }
  }

  // One packet on its way. Open: the reading can be seen. Encrypted: a closed capsule, and only the server opens it.
  function drawPacket(side, i, t) {
    const d = day[i], v = view[side], a = start[side], g = i * GRAINS * 2, lost = side && mix > 0.5;
    const ex = v.x + (lost ? aim[g] : d.x) * v.k, ey = v.y + (lost ? aim[g + 1] : d.y) * v.k, mx = below ? a.x + (side ? 60 : -60) : (a.x + ex) / 2, my = Math.min(a.y, ey) - (below ? 10 : 64);
    const q = 1 - t, x = q * q * a.x + 2 * q * t * mx + t * t * ex, y = q * q * a.y + 2 * q * t * my + t * t * ey;
    const size = smooth(t, 0, 0.14) * (1 - smooth(t, 0.84, 1)), w = (small ? 17 : 21) * size, h = (small ? 9.5 : 11.5) * size;
    const shut = mix * (side ? 1 : 1 - smooth(t, 0.66, 0.78));
    c.fillStyle = 'rgba(5,40,48,0.16)'; c.beginPath(); c.roundRect(x - w + 1, y - h + 5, w * 2, h * 2, h); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(x - w, y - h, w * 2, h * 2, h); c.fill(); c.strokeStyle = 'rgba(5,40,48,0.2)'; c.lineWidth = 1; c.stroke();
    if (shut < 1 && size > 0.7) { c.globalAlpha = 1 - shut; c.fillStyle = side ? '#cf2c12' : '#05171c'; c.fillText(d.bpm, x, y + 0.5); c.globalAlpha = 1; }
    if (shut > 0) {
      c.globalAlpha = shut; c.fillStyle = '#14474f'; c.beginPath(); c.roundRect(x - w, y - h, w * 2, h * 2, h); c.fill();
      c.fillStyle = 'rgba(190,235,232,0.5)'; c.beginPath(); c.roundRect(x - w * 0.62, y - h * 0.66, w * 1.24, h * 0.3, h * 0.15); c.fill();
      c.fillStyle = 'rgba(4,20,25,0.55)'; c.fillRect(x - 0.9, y - h, 1.8, h * 2); c.globalAlpha = 1;
    }
  }

  const ink = s.createLinearGradient(0, 0, 320, 0); // the trace fades before it reaches the edge of the glass
  ink.addColorStop(0, 'rgba(127,224,216,0)'); ink.addColorStop(0.1, '#7fe0d8'); ink.addColorStop(0.9, '#7fe0d8'); ink.addColorStop(1, 'rgba(127,224,216,0)');
  function drawScreen(d, phase) { // in watch units, origin at the top left of the display (140, 370)
    const k = screen.width / 320, note = small ? 41 : 32; // the small words stay readable on a phone
    s.setTransform(k, 0, 0, k, 0, 0); s.clearRect(0, 0, 320, 360); s.textBaseline = 'alphabetic'; s.textAlign = 'left';
    s.font = `560 ${note}px "Mona Sans", sans-serif`; s.fillStyle = '#7fd6d0'; s.fillText(d.time, 18, note + 1);
    s.font = '600 88px "Mona Sans", sans-serif'; s.fillStyle = '#eaf7f5'; s.textAlign = 'center';
    let e = 14; // every figure has a field of its own, so neither the number nor the word behind it wobbles. The first 1 of three figures is narrow
    for (const n of String(d.bpm)) { const w = d.bpm > 99 && e === 14 ? 32 : 51; s.fillText(n, e + w / 2, 346); e += w; }
    s.font = `560 ${note}px "Mona Sans", sans-serif`; s.fillStyle = '#8fb0b1'; s.textAlign = 'left'; s.fillText('bpm', e + 9, 346);
    s.beginPath(); // newest on the left
    for (let x = 0; x <= 320; x += 2) { const f = (((phase - x / 138) % 1) + 1) % 1; s.lineTo(x, 175 - beat((f - 0.35) * 0.9) * 150); }
    s.strokeStyle = ink; s.lineWidth = 5.5; s.lineJoin = 'round'; s.stroke();
  }

  /* ---------- run ---------- */

  let head = 16, left = 16, last = 16, phase = 0.9; // head: packets that have left the watch. It starts where the still picture stands
  const at = (n) => ((Math.floor(n) % N) + N) % N;
  const now = { x: 0, y: 0 };
  function draw() {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const f = head - trip * RATE, i = at(f), d = day[i], e = day[(i + 1) % N], k = f - Math.floor(f);
    now.x = d.moves || e.moves ? lerp(d.x, e.x, k) : d.x; now.y = d.moves || e.moves ? lerp(d.y, e.y, k) : d.y;
    const pulse = ((phase % 1) + 1) % 1;
    drawMap(0, now, pulse); drawMap(1, now, pulse);
    c.font = `640 ${small ? 13 : 14}px "Mona Sans", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let j = Math.floor(head); j > head - trip * RATE; j--) { const t = (head - j) / (trip * RATE), n = at(j); if (t > 0 && t < 1) { drawPacket(0, n, t); drawPacket(1, n, t); } }
    drawScreen(day[at(head)], phase);
  }
  function tick(dt) {
    head += dt * RATE; const leaving = at(head), arrived = at(head - trip * RATE);
    phase += dt * day[arrived].bpm / 60;
    if (leaving !== left) { left = leaving; send(leaving); }
    if (arrived !== last) { last = arrived; land(arrived); }
    mix = clamp(mix + (secret ? dt : -dt) / 0.95);
    draw();
  }

  const redraw = () => { measure(); draw(); };
  const complete = document.fonts.status === 'loaded';
  measure(); head += trip * RATE; left = at(head); turn(); mix = secret ? 1 : 0;
  el.classList.add('live');
  draw();
  onSize(el, () => { const b = air.getBoundingClientRect(); if (b.width !== W || b.height !== H) redraw(); });
  if (!complete) document.fonts.ready.then(redraw);
  ticker(el, tick);
}
