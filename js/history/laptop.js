// The laptop that comes apart, and what each part tells an investigator.
// Every part is a picture, rendered once with real light and soft shadows. Here it moves like a flat sheet in space: a matrix3d takes
// the plane it was rendered in to where that plane is now. That is true perspective without WebGL, and only the compositor has work.
import { clamp, damp, lerp, onSize, reduced, smooth, ticker } from '../core.js';
import { SHOT, SPRITES } from './laptop-sprites.js';

/* ---------- the machine, in millimetres ---------- */
// x runs along the keyboard, y towards the hinge, z up. 0, 0, 0 is the middle of the underside.

const HOME = { // where a part sits when the laptop is whole. The parts that are not here were modelled in place.
  lid: [0, 101.5, 12.4], ram: [-52, 63, 9], wifi: [-112.6, 27, 8.6], ssd: [-24.5, 23.5, 8.4], tpm: [-113, 62, 7.2],
  stick: [-171, 22, 3.2], plug: [-171, 22, 3.2], screws: [0, 0, 3.6],
};
const LEAN = 70 * Math.PI / 180;   // the lid stands, everything else lies flat
const ZERO = [0, 0, 0];

// What gets painted first is behind. A 0 at the end marks the same part as it looks in the closed machine; it fades out on the way.
const ORDER = ['lid', 'screws', 'bottom', 'battery', 'board', 'cooler', 'plug', 'ram', 'wifi', 'ssd', 'tpm', 'deck', 'deck0', 'pad', 'pad0', 'keys', 'keys0', 'stick'];
const PACE = { lid: 9, deck: 9, pad: 8, keys: 7, cooler: 9, board: 8, battery: 7, bottom: 6.5, screws: 5.5, ram: 7, wifi: 6, ssd: 6.5, tpm: 6, stick: 5.5, plug: 5.5 }; // heavy ones come later

// The witnesses, in the order an investigator asks them: what disappears first goes first. The box is their size on their own plane.
const ASK = ['ram', 'wifi', 'ssd', 'tpm', 'battery', 'keys', 'stick'];
const BOX = { ram: [-35, -15, 35, 15], wifi: [-31, -12, 15, 13], ssd: [-40, -11, 40, 11], tpm: [-10, -10, 10, 10], battery: [-133, -95, 133, -5], keys: [-122, -12, 122, 81], stick: [-26, -9, 38, 9] };

/* ---------- four compositions, not one picture at four sizes ---------- */
// w, h: the page they are drawn on, in px. s: px per mm. x, y: where the machine's 0, 0, 0 shows. shut: the same for the closed laptop.
// away: mm the parts of the body move. loose: where the small parts end up on the page, and how much larger they are shown.
// says: [x and y where the line under the words starts (x 0 and 1: the left and right edge of the text on the page), x where it bends, then the point on the part, in mm].
// grow: how much larger a part gets when it speaks, small ones and big ones.
const BODY = { lid: [0, 0, -14], deck: [0, 0, 52], pad: [0, 0, 68], keys: [0, 0, 84], cooler: [12, -26, -84], board: [0, 4, -100], battery: [0, -14, -122], bottom: [0, 0, -168], screws: [0, 0, -194] };
const PLANS = [
  { when: '(min-width: 1280px)', w: 1440, h: 800, s: 1.46, x: 720, y: 416, shut: { s: 1.86, x: 744, y: 552 }, away: BODY, grow: [1.2, 1.05],
    loose: { ram: [306, 196, 1.72], wifi: [350, 358, 2], stick: [330, 520, 1.5], tpm: [1072, 326, 2.4], ssd: [1106, 474, 1.72] },
    says: { ram: [0, 156, 236, -28, 14], wifi: [0, 318, 300, -5.8, 10.4], stick: [0, 480, 250, -20, 7], tpm: [1, 292, 1120, 9, 6], ssd: [1, 432, 1222, 37, 10], battery: [1, 616, 1016, 124, -62], keys: [1130, 172, 880, 104, 66] } },
  { when: '(min-width: 900px)', w: 1024, h: 700, s: 1.22, x: 512, y: 366, shut: { s: 1.56, x: 536, y: 478 }, away: BODY, grow: [1.2, 1.05],
    loose: { ram: [168, 172, 1.6], wifi: [186, 310, 1.8], stick: [182, 474, 1.4], tpm: [812, 296, 2.2], ssd: [842, 430, 1.55] },
    says: { ram: [0, 138, 110, -28, 14], wifi: [0, 279, 160, -5.8, 10.4], stick: [0, 442, 116, -20, 7], tpm: [1, 264, 852, 9, 6], ssd: [1, 394, 930, 37, 10], battery: [1, 560, 760, 124, -62], keys: [840, 156, 650, 104, 66] } },
  { when: '(min-width: 560px)', w: 720, h: 600, s: 1.12, x: 380, y: 312, shut: { s: 1.5, x: 384, y: 418 }, away: BODY, grow: [1.4, 1.06],
    loose: { ram: [90, 212, 1.4], wifi: [104, 340, 1.75], stick: [104, 460, 1.35], tpm: [652, 296, 2.1], ssd: [629, 398, 1.4] } },
  { when: 'all', w: 390, h: 580, s: 0.95, x: 206, y: 264, shut: { s: 0.98, x: 214, y: 368 }, grow: [1.7, 1.08],
    away: { ...BODY, cooler: [12, -26, -100], board: [0, 4, -122], battery: [0, -14, -204], bottom: [0, 0, -262], screws: [0, 0, -284] },
    loose: { ram: [68, 396, 1.2], wifi: [60, 464, 1.4], stick: [70, 556, 1.2], tpm: [344, 356, 1.8], ssd: [312, 546, 1.25] } },
];

/* ---------- looking at it ---------- */

const EYE = 2000; // the eye is this far away: a long lens, so nothing bulges
const eye = (s, x, y) => ({ s, x, y, c: [0, 0, 0], r: [0, 0, 0], u: [0, 0, 0] }); // s: px per mm. x, y: where 0, 0, 0 shows
function look(v, az, el) { // turns the view: c points to the eye, r to the right of the page, u up
  const a = az * Math.PI / 180, e = el * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
  v.c[0] = -sa * ce; v.c[1] = -ca * ce; v.c[2] = se; v.r[0] = ca; v.r[1] = -sa; v.u[0] = sa * se; v.u[1] = ca * se; v.u[2] = ce;
  return v;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// The point that shows at x, y on the page, 60 mm nearer to the eye than the middle.
function at(v, x, y) {
  const k = (EYE - 60) / EYE, a = (x - v.x) / v.s * k, b = (v.y - y) / v.s * k;
  return [0, 1, 2].map((i) => v.r[i] * a + v.u[i] * b + v.c[i] * 60);
}
// Writes the 3x3 matrix that takes a point on a plane (mm from o, along a and b) to the page.
function column(M, i, v, p, far) {
  const w = far - dot(p, v.c), f = v.s * EYE;
  M[i] = v.x * w + f * dot(p, v.r); M[i + 3] = v.y * w - f * dot(p, v.u); M[i + 6] = w;
}
function plane(M, v, o, a, b) { column(M, 0, v, a, 0); column(M, 1, v, b, 0); column(M, 2, v, o, EYE); return M; }
const times = (R, A, B) => { for (let i = 0; i < 9; i += 3) for (let j = 0; j < 3; j++) R[i + j] = A[i] * B[j] + A[i + 1] * B[j + 3] + A[i + 2] * B[j + 6]; return R; };
function inverse(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C;
  return [A / D, (c * h - b * i) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, (c * d - a * f) / D, C / D, (b * g - a * h) / D, (a * e - b * d) / D];
}

/* ---------- the running thing ---------- */

export async function mountLaptop(el) {
  const pic = el.querySelector('.lap-pic'), text = el.querySelector('.lap-text'), list = el.querySelector('.parts'), range = el.querySelector('input[type=range]'), still = reduced();
  const says = Object.fromEntries([...list.children].map((li) => [li.dataset.part, li]));

  // the view the pictures were rendered in, and each part's plane in it
  const cam = look(eye(SHOT.s, SHOT.x, SHOT.y), SHOT.az, SHOT.el), flatX = [1, 0, 0], flatY = [0, 1, 0], lidY = [0, Math.cos(LEAN), Math.sin(LEAN)];
  const scaled = (p, k) => [p[0] * k, p[1] * k, p[2] * k], plus = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const set = document.createElement('div'); set.className = 'lap-set'; set.setAttribute('role', 'img'); set.setAttribute('aria-label', pic.querySelector('img').alt);
  // Two formats of every photo. Browsers that read AVIF get that one, it is little more than half as large.
  const photo = (img, file) => {
    const both = document.createElement('picture'), small = document.createElement('source');
    small.type = 'image/avif'; small.srcset = `img/history/${file}.avif`;
    both.append(small, img); // before the src below, or the other format would be loaded as well
    img.src = `img/history/${file}.webp`; img.alt = '';
    return both;
  };
  const parts = ORDER.map((file, i) => {
    const name = file.replace('0', ''), [x, y, w, h] = SPRITES[file], shut = file !== name, img = new Image();
    img.draggable = false; img.decoding = 'async'; img.style.zIndex = i;
    const loose = SHOT.loose[name === 'plug' ? 'stick' : name], home = HOME[name] || ZERO, k = loose && !shut ? loose[2] : 1;
    const o = shut ? home : loose ? at(cam, loose[0], loose[1]) : plus(home, BODY[name] || ZERO);
    const back = inverse(plane([], cam, o, scaled(flatX, k), scaled(name === 'lid' ? lidY : flatY, k))); // page to plane, as rendered
    set.append(photo(img, file));
    return { file, name, img, shut, home, loose: !!loose, k, x, y, w, h, back, o: [0, 0, 0], a: [0, 0, 0], b: [0, 0, 0], pre: new Float64Array(9), now: new Float64Array(9), H: new Float64Array(9), i };
  });
  const part = Object.fromEntries(parts.filter((p) => !p.shut).map((p) => [p.name, p]));
  // the shadow it stands on while it is closed: 520 x 420 mm of floor, 1 mm per pixel
  const floor = new Image(), under = { pre: [1, 0, -260, 0, -1, 210, 0, 0, 1], now: [], H: [], f: 1 }; set.prepend(photo(floor, 'floor'));
  const veil = document.createElement('i'); veil.className = 'veil'; set.append(veil);
  const NS = 'http://www.w3.org/2000/svg', lines = document.createElementNS(NS, 'svg'), wires = {}; lines.setAttribute('aria-hidden', 'true');
  for (const n of ASK) { const g = document.createElementNS(NS, 'g'), l = document.createElementNS(NS, 'path'), d = document.createElementNS(NS, 'circle'); l.setAttribute('pathLength', 1); d.setAttribute('r', 3.2); g.dataset.part = n; g.append(l, d); lines.append(g); wires[n] = { g, l, d }; }
  set.append(lines);

  let W = 0, H = 0, unit = 1, left = 0, plan = null, dirty = true;
  const view = eye(1, 0, 0);

  /* ---------- how far apart ---------- */

  let apart = still ? 1 : 0, want = apart, speed = 0, stiff = 20, touched = false;
  const now = Object.fromEntries(Object.keys(PACE).map((n) => [n, apart])), grow = Object.fromEntries(ASK.map((n) => [n, 0]));
  function show() { // keep the slider in step with the picture
    const v = Math.round((stiff > 100 ? want : apart) * 100);
    if (range._v === v) return;
    range._v = v; range.value = v; range.style.setProperty('--v', v + '%'); range.setAttribute('aria-valuetext', `${v}% apart`);
  }
  function pull(to) { if (act) call(null); touched = true; stiff = 190; want = clamp(to); dirty = true; if (still) { apart = want; speed = 0; for (const n in now) now[n] = want; speak(); frame(); } }
  range.addEventListener('input', () => pull(range.value / 100));

  /* ---------- who is speaking ---------- */

  let act = null, nod = null, heard = still ? ASK.length : 0, wait = 0;
  function call(name) { // one part steps forward, the rest step back
    if (act === name) return;
    if (act) { for (const p of parts) if (p.name === act || (act === 'stick' && p.name === 'plug')) p.img.style.zIndex = p.i; says[act].classList.remove('act'); wires[act].g.classList.remove('act'); }
    act = name; el.classList.toggle('one', !!name);
    if (act) { for (const p of parts) if (p.name === act || (act === 'stick' && p.name === 'plug')) p.img.style.zIndex = 40 + p.i; says[act].classList.add('act'); wires[act].g.classList.add('act'); }
    if (still) for (const n of ASK) grow[n] = n === act ? 1 : 0;
    dirty = true; if (still) frame();
  }
  const speak = (dt = 9) => { // the words come up one after the other
    const n = apart > 0.94 ? (still ? ASK.length : heard) : apart < 0.85 ? 0 : heard;
    if (n < heard) { heard = 0; wait = 0; }
    if (apart > 0.94 && heard < ASK.length && (wait -= dt) <= 0) { nod = still || touched ? null : ASK[heard]; heard = still ? ASK.length : heard + 1; wait = touched ? 0.09 : 0.3; }
    else if (nod && heard === ASK.length && wait <= 0) nod = null;
    if (el._heard === heard) return;
    el._heard = heard; ASK.forEach((name, i) => { says[name].classList.toggle('on', i < heard); wires[name].g.classList.toggle('on', i < heard); });
  };

  /* ---------- drawing ---------- */

  let tx = 0, ty = 0, mx = 0, my = 0, roll = 0, rollTo = 0;

  const lay = (img, h) => { const q = 1 / h[8]; img.style.transform = `matrix3d(${h[0] * q},${h[3] * q},0,${h[6] * q},${h[1] * q},${h[4] * q},0,${h[7] * q},0,0,1,0,${h[2] * q},${h[5] * q},0,1)`; };
  const fade = (p, img, f) => { if (p.f !== f) { p.f = f; img.style.opacity = f; img.style.visibility = f ? 'visible' : 'hidden'; } };
  function frame() {
    const open = smooth(apart), { shut } = plan;
    look(view, SHOT.az + tx * 5 * (0.35 + 0.65 * open), SHOT.el + (ty * 3.5 + roll * 5) * (0.35 + 0.65 * open));
    view.s = lerp(shut.s, plan.s, open) * unit; view.x = left + lerp(shut.x, plan.x, open) * unit; view.y = lerp(shut.y, plan.y, open) * unit;
    const drop = plan.away.board, seat = smooth(clamp(now.board / 0.78));
    for (const p of parts) {
      const t = now[p.name], { o, a, b } = p;
      let k = 1;
      if (p.loose) { // rides down with the board, then leaves for its place on the page. The stick comes out of its port first.
        const m = smooth(clamp((t - 0.28) / 0.72)), to = p.to;
        if (p.name === 'stick' || p.name === 'plug') { const out = smooth(clamp(t / 0.34)); o[0] = lerp(p.home[0] - 46 * out, to[0], m); o[1] = lerp(p.home[1], to[1], m); o[2] = lerp(p.home[2] + plan.away.deck[2] * seat, to[2], m); }
        else for (let i = 0; i < 3; i++) o[i] = lerp(p.home[i] + drop[i] * seat, to[i], m);
        k = lerp(1, p.kTo, m);
      } else { const m = smooth(clamp(t / 0.78)), q = plan.away[p.name]; for (let i = 0; i < 3; i++) o[i] = p.home[i] + q[i] * m; }
      const up = p.name === 'lid' ? lidY : flatY, g = grow[p.name === 'plug' ? 'stick' : p.name] || 0;
      if (g) { // grows away from the point its line holds on to, so it does not cover its own words
        const n = p.name === 'plug' ? 'stick' : p.name, e = 1 + (plan.grow[p.loose ? 0 : 1] - 1) * g, B = BOX[n], c = plan.says?.[n];
        const cu = c ? c[3] : p.loose ? (plan.loose[n][0] < plan.w / 2 ? B[0] : B[2]) : (B[0] + B[2]) / 2, cv = c ? c[4] : (B[1] + B[3]) / 2;
        o[0] += cu * k * (1 - e); o[1] += cv * k * (1 - e); k *= e;
      }
      a[0] = k; b[1] = up[1] * k; b[2] = up[2] * k;
      lay(p.img, times(p.H, plane(p.now, view, o, a, b), p.pre));
      if (p.shut) fade(p, p.img, 1 - smooth(now.keys, 0.02, 0.4));
    }
    lay(floor, times(under.H, plane(under.now, view, ZERO, flatX, flatY), under.pre)); fade(under, floor, 1 - smooth(now.bottom, 0, 0.3));
    if (plan.says && heard) for (const n of ASK) { // the lines hold on to their parts
      const [, y, bend, u, v] = plan.says[n], M = part[n].now, w = M[6] * u + M[7] * v + M[8], X = (M[0] * u + M[1] * v + M[2]) / w, Y = (M[3] * u + M[4] * v + M[5]) / w, L = wires[n];
      L.l.setAttribute('d', `M${X.toFixed(1)} ${Y.toFixed(1)}L${(left + bend * unit).toFixed(1)} ${(y * unit).toFixed(1)}H${L.x.toFixed(1)}`);
      L.d.setAttribute('cx', X.toFixed(1)); L.d.setAttribute('cy', Y.toFixed(1));
    }
    show();
  }
  // Which part is under the pointer: every one is a rectangle on its own plane.
  function hit(x, y) {
    if (apart < 0.85) return null;
    let best = null;
    for (const p of parts) {
      const B = !p.shut && BOX[p.name]; if (!B) continue;
      const m = inverse(p.now), w = m[6] * x + m[7] * y + m[8], u = (m[0] * x + m[1] * y + m[2]) / w, v = (m[3] * x + m[4] * y + m[5]) / w;
      if (u > B[0] && v > B[1] && u < B[2] && v < B[3]) best = p.name; // the last one is in front
    }
    return best;
  }

  /* ---------- hands ---------- */

  let grip = null, moved = false;
  const spot = (e) => { const r = pic.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  pic.addEventListener('pointerdown', (e) => {
    if (!plan) return; // the parts are still loading
    const [, y] = spot(e); moved = false;
    grip = { x: e.clientX, y: e.clientY, from: want, side: y < H * 0.5 ? -1 : 1, mouse: e.pointerType === 'mouse' };
    try { pic.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  });
  pic.addEventListener('pointermove', (e) => {
    if (!plan) return;
    const [x, y] = spot(e);
    if (grip) { // a mouse pulls one half up or down; a finger moves sideways, because up and down scrolls the page (touch-action: pan-y)
      const d = grip.mouse ? (e.clientY - grip.y) * grip.side / (H * 0.34) : (e.clientX - grip.x) / (W * 0.6);
      if (moved || Math.abs(d) > 0.02) { if (!moved) { moved = true; pic.classList.add('held'); call(null); } pull(grip.from + d); }
    } else if (e.pointerType === 'mouse') { mx = clamp(x / W * 2 - 1, -1, 1); my = clamp(y / H * 2 - 1, -1, 1); if (plan.says) call(hit(x, y)); }
  });
  const drop = () => { grip = null; pic.classList.remove('held'); };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pic.addEventListener(ev, drop);
  pic.addEventListener('pointerleave', (e) => { mx = my = 0; if (e.pointerType === 'mouse' && plan?.says) call(null); });
  pic.addEventListener('click', (e) => { // a tap: the part under it takes the stand
    if (moved || !plan) return;
    const n = hit(...spot(e));
    if (plan.says) call(n === act && e.pointerType !== 'mouse' ? null : n);
    else if (n) says[n].scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  });

  // Narrow pages: the words are a row of cards, and swiping through them calls the parts.
  let queued = false;
  const cards = () => {
    queued = false; if (!plan || plan.says || apart < 0.85) return;
    const x = list.getBoundingClientRect().left + list.clientWidth * clamp(list.scrollLeft / Math.max(1, list.scrollWidth - list.clientWidth), 0.06, 0.94);
    let best = null, d = 1e9;
    for (const n of ASK) { const r = says[n].getBoundingClientRect(), e = Math.max(r.left - x, x - r.right, 0); if (e < d) { d = e; best = n; } } // from the first card at one end to the last at the other
    call(best);
  };
  list.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(cards); } }, { passive: true });

  // Shop talk or plain language
  const talk = () => { el.dataset.talk = el.querySelector('input[name=talk]:checked')?.value || 'plain'; };
  el.querySelectorAll('input[name=talk]').forEach((i) => i.addEventListener('change', talk));

  /* ---------- size ---------- */

  function measure() {
    W = pic.clientWidth; H = pic.clientHeight;
    const old = plan; plan = PLANS.find((p) => matchMedia(p.when).matches);
    unit = H / plan.h; left = (W - plan.w * unit) / 2;
    const flat = look(eye(plan.s, plan.x, plan.y), SHOT.az, SHOT.el);
    for (const p of parts) {
      const l = plan.loose[p.name === 'plug' ? 'stick' : p.name];
      if (l) { p.to = at(flat, l[0], l[1]); p.kTo = l[2]; }
      // drawn a little larger than it will ever be shown, so it never has to be blown up
      const big = unit * Math.max(plan.shut.s, plan.s * (p.kTo || 1) * (grow[p.name] === undefined ? 1 : plan.grow[p.loose ? 0 : 1])) / (SHOT.s * p.k);
      p.img.style.width = p.w * big + 'px'; p.img.style.height = p.h * big + 'px';
      times(p.pre, p.back, [1 / big, 0, p.x, 0, 1 / big, p.y, 0, 0, 1]);
    }
    const edge = text.getBoundingClientRect().left - pic.getBoundingClientRect().left + parseFloat(getComputedStyle(text).paddingLeft);
    for (const n of ASK) { // the words stand on their line
      const s = plan.says?.[n], li = says[n].style;
      if (!s) { li.left = li.right = li.bottom = ''; continue; }
      const x = wires[n].x = s[0] === 0 ? edge : s[0] === 1 ? W - edge : left + s[0] * unit, right = x > W / 2;
      li.left = right ? 'auto' : x + 'px'; li.right = right ? W - x + 'px' : 'auto'; li.bottom = H - s[1] * unit + 'px';
    }
    if (plan.says) list.removeAttribute('tabindex'); else list.tabIndex = 0; // a row that scrolls has to be reachable by keyboard
    if (old !== plan) { call(null); }
    dirty = true; frame();
  }

  /* ---------- run ---------- */

  talk();
  await Promise.all(parts.map((p) => p.img.decode()));
  const seen = pic.getBoundingClientRect();
  if (seen.top < innerHeight && seen.bottom > 0) { apart = want = 1; for (const n in now) now[n] = 1; } // somebody is already looking at the open picture
  pic.append(set); el.classList.add('ready');
  speak(); measure();
  onSize(pic, measure);
  if (still) return;

  // It opens by itself the first time it is properly on screen, unless somebody got there first.
  new IntersectionObserver((es, io) => {
    if (!es.some((e) => e.intersectionRatio > 0.55 || e.intersectionRect.height > innerHeight * 0.6)) return;
    io.disconnect(); if (!touched) want = 1;
  }, { threshold: [0.1, 0.2, 0.3, 0.4, 0.5, 0.56, 0.7] }).observe(pic);

  let shown = -1;
  ticker(pic, (dt) => {
    const box = pic.getBoundingClientRect(); // scrolling past changes the angle a little, so a phone sees the depth too
    rollTo = clamp((box.top + box.height / 2) / innerHeight - 0.5, -0.8, 0.8);
    tx = damp(tx, mx, 5, dt); ty = damp(ty, my, 5, dt); roll = damp(roll, rollTo, 9, dt);
    let gap = Math.abs(tx - mx) + Math.abs(ty - my) + Math.abs(roll - rollTo);
    if (Math.abs(want - apart) + Math.abs(speed) > 0.0005) { speed += ((want - apart) * stiff - speed * 2 * Math.sqrt(stiff)) * dt; apart += speed * dt; dirty = true; }
    for (const n in now) { now[n] = damp(now[n], apart, PACE[n] * (stiff > 100 ? 2.2 : 1), dt); gap = Math.max(gap, Math.abs(now[n] - apart)); }
    for (const n of ASK) { const to = n === act ? 1 : n === nod ? 0.55 : 0; if (grow[n] !== to) { grow[n] = damp(grow[n], to, 12, dt); if (Math.abs(grow[n] - to) < 0.002) grow[n] = to; dirty = true; } }
    speak(dt); if (shown !== heard) { shown = heard; dirty = true; }
    if (!dirty && gap < 0.0004) return;
    dirty = false; frame();
  });
}
