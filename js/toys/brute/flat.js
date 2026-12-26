// The wall without WebGL: the same places, the same wheels and doors, made of boxes and gradients. Same face as scene.js.
import { h, clamp } from '../../core.js';
import { WHEEL } from './shapes.js';
import { layout, inside, scaleOf, wheelsIn } from './wall.js';

const TURN = Math.PI * 2 / WHEEL.rows, GREEN = ['PHOTOS', 'SCHOOL', 'MAPS', 'RENT', 'HEALTH', 'VIDEO', 'TICKETS'];
const px = (n) => `${Math.round(n * 10) / 10}px`;

export function createFlat(root, { order, wheels, doors, reduced }) {
  const wall = h('div', { class: 'bf-flat', 'aria-hidden': 'true' }), chars = ['', ...order], N = chars.length;
  root.prepend(wall);
  let plan = null, W = 0, H = 0, S = 1, parts = [], locks = [], cells = [], fit = null, dirty = true, sea = 0, seaTo = 0, seaSpeed = 6, shake = 0, time = 0, lift = 0, liftTo = 0;

  const box = (el, x, y, w, hh) => { Object.assign(el.style, { left: px(x), top: px(y), width: px(w), height: px(hh) }); return el; };
  const show = (c) => (c === ' ' ? '\u2423' : c);

  function build() {
    wall.replaceChildren(); locks = []; cells = []; fit = null;
    parts = plan.doors.map((d) => {
      const s = inside(d, plan.phone), hole = box(h('div', { class: 'bf-hole' }, h('i'), h('i'), h('i')), W / 2 + d.x - d.w / 2, plan.y0 - d.y - d.h / 2, d.w, d.h);
      const name = h('span', { class: 'bf-plate' }, d.name), knob = h('span', { class: 'bf-knob' }), leaf = h('div', { class: `bf-door${d.main ? ' main' : ''}${GREEN.includes(d.name) ? ' green' : ''}` }, name, knob);
      name.style.cssText = `left:${px(s.name.x + d.w / 2)};top:${px(d.h / 2 - s.name.y - s.name.h / 2)};height:${px(s.name.h)};font-size:${px(s.name.h * 0.6)};padding:0 ${px(s.name.h * 0.45)}`;
      box(knob, s.knob.x + d.w / 2 - s.knob.r, d.h / 2 - s.knob.y - s.knob.r, s.knob.r * 2, s.knob.r * 2);
      let small = null;
      if (s.lock) { small = box(h('span', { class: 'bf-small' }), s.lock.x + d.w / 2 - s.lock.w / 2, d.h / 2 - s.lock.y - s.lock.h / 2, s.lock.w, s.lock.h); small.style.fontSize = px(s.lock.h * 0.5); leaf.append(small); }
      hole.append(leaf); wall.append(hole);
      return { hole, leaf, knob, small, a: -1, latch: 9, word: null };
    });
  }

  function lock() {
    const main = plan.main, { area, edge: rim } = inside(main, plan.phone), n = Math.max(1, wheels.length), gap = 8;
    if (!fit || fit.count !== n) { fit = wheelsIn(n, area.x1 - area.x0 - 8, area.h - 8, rim, gap); fit.count = n; }
    const { high, edge } = fit, tall = high - 2 * edge, room = area.x1 - area.x0 - 8 - 2 * edge, hot = Math.max(doors.all[0].red, doors.all[0].heat), cx = main.w / 2 + (area.x0 + area.x1) / 2, leaf = parts[0].leaf;
    while (locks.length < fit.rows.length) { const el = h('div', { class: 'bf-lock' }); leaf.append(el); locks.push(el); }
    while (locks.length > fit.rows.length) locks.pop().remove();
    while (cells.length < wheels.all.length) cells.push({ el: null, now: -1 });
    while (cells.length > wheels.all.length) cells.pop().el?.remove();
    const cell = fit.R * TURN, slim = clamp(fit.w / (fit.R * 0.88), 0.62, 1), band = fit.w - 0.27 * fit.R * slim, size = clamp(band / (0.66 * cell), 0.6, 1) * cell * 0.8;
    let i = 0;
    fit.rows.forEach((many, r) => {
      let end = i, left = many, x = 0, sum = 0;
      while (end < wheels.all.length && (left > 0 || wheels.all[end].gone || r === fit.rows.length - 1)) { sum += wheels.all[end].wide; if (!wheels.all[end].gone) left--; end++; }
      const each = Math.min(fit.w, room / sum); // while some of them leave the others wait for their room
      for (; i < end; i++) {
        const w = wheels.all[i], c = cells[i], ww = w.wide * each;
        if (!c.el) { c.glyphs = [-1, 0, 1].map(() => h('b')); c.el = h('span', { class: 'bf-wheel' }, ...c.glyphs); c.at = []; }
        if (c.el.parentNode !== locks[r]) locks[r].append(c.el);
        box(c.el, edge + x, edge, ww, tall); c.el.style.fontSize = px(size); x += ww;
        const fast = Math.abs(w.p - w.from), base = Math.round(w.p);
        c.el.classList.toggle('fast', fast > 0.9);
        c.el.style.setProperty('--ink', w.ink > 0.5 ? '#d8351a' : '#0b2a31');
        c.glyphs.forEach((g, k) => {
          const at = base + k - 1, turn = (w.p - at) * TURN, char = ((at % N) + N) % N;
          if (c.at[k] !== `${char}${w.char}`) { c.at[k] = `${char}${w.char}`; g.textContent = char ? show(chars[char]) : w.char && !order.includes(w.char) ? w.char : ''; }
          g.style.transform = `translate(-50%, -50%) translateY(${px(-Math.sin(turn) * fit.R)}) scaleY(${Math.max(0.05, Math.cos(turn)).toFixed(3)})`;
        });
      }
      box(locks[r], cx - x / 2 - edge, main.h / 2 - area.y - (fit.rows.length * high + (fit.rows.length - 1) * gap) / 2 + r * (high + gap), Math.max(x, fit.w * 0.5) + 2 * edge, high);
      locks[r].style.setProperty('--glow', Math.max(sea, 0).toFixed(3)); locks[r].style.setProperty('--hot', hot.toFixed(3));
    });
  }

  function swing() {
    plan.doors.forEach((d, i) => {
      const s = doors.all[i], p = parts[i];
      if (p.a !== s.a) { p.a = s.a; p.leaf.style.transform = s.a ? `rotateY(${(-s.a * 57.3).toFixed(2)}deg)` : ''; p.hole.classList.toggle('open', s.a > 0.01); }
      if (p.latch !== s.latch) { p.latch = s.latch; p.knob.style.transform = `rotate(${(s.latch * 57.3).toFixed(1)}deg)`; }
      const word = s.dial > 0.5 ? doors.word.slice(0, 10) : '';
      if (p.small && p.word !== word) { p.word = word; p.small.textContent = word; }
    });
  }

  return {
    canvas: null, flat: true,
    get plan() { return plan; },
    get scale() { return S; },
    arrange(w, hh) {
      const s = scaleOf(w, hh); if (w / s === W && hh / s === H) return;
      S = s; W = w / s; H = hh / s; plan = layout(W, H, S); doors.size(plan.doors.length); build(); dirty = true;
      wall.style.width = px(W); wall.style.height = px(H);
    },
    lean() {}, pointer() {}, wake() {}, rest() {},
    pin(el, x, y, width) { el.style.width = x === null ? '' : px(width); el.style.transform = x === null ? '' : `translate(${px((W / 2 + x) * S)}, ${px((plan.y0 - y) * S)}) scale(${S})`; },
    lift(to) { liftTo = to; },
    shake(by) { if (!reduced) shake = by; },
    sea(to, speed = 6) { seaTo = to; seaSpeed = speed; },
    redraw() { dirty = true; },
    step(dt) {
      time += dt;
      const w = wheels.step(dt), d = doors.step(dt);
      if (sea !== seaTo) { sea = reduced || Math.abs(seaTo - sea) < 0.01 ? seaTo : sea + (seaTo - sea) * (1 - Math.exp(-dt * seaSpeed)); dirty = true; }
      if (lift !== liftTo) { lift = reduced || Math.abs(liftTo - lift) < 0.5 ? liftTo : lift + (liftTo - lift) * (1 - Math.exp(-dt * 11)); dirty = true; }
      if (shake) { shake = Math.abs(shake) < 0.05 ? 0 : shake * Math.exp(-dt * 7); dirty = true; }
      if (w.moving || w.shape || d.moving || d.dialing) dirty = true;
      return dirty;
    },
    draw() {
      if (!dirty) return false;
      dirty = false; lock(); swing();
      wall.style.transform = lift || shake || S !== 1 ? `scale(${S}) translate(${px(shake * Math.sin(time * 71))}, ${px(lift)})` : '';
      return true;
    },
    destroy() { wall.remove(); },
  };
}
