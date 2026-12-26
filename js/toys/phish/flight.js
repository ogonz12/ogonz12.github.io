// The sheet folds once and flies into a window. Two halves of a copy do it, so that the text stays sharp until it is folded away.
import { h, clamp, lerp } from '../../core.js';

const ease = (k) => k * k * (3 - 2 * k);

// sheet: the element on the desk, air: the layer it flies in, target(): the window's box in CSS pixels
export function createFlight(sheet, air, target) {
  const from = sheet.getBoundingClientRect(), home = air.getBoundingClientRect(), half = from.height / 2;
  const print = (shift) => { const c = sheet.cloneNode(true); c.removeAttribute('aria-label'); c.inert = true; Object.assign(c.style, { position: 'absolute', left: 0, top: `${-shift}px`, width: `${from.width}px`, animation: 'none', transform: 'none' }); return c; };
  const low = h('div', { class: 'phish-half low' }, h('div', { class: 'phish-face-side' }, print(half)), h('div', { class: 'phish-back-side' }));
  const top = h('div', { class: 'phish-half top' }, print(0));
  const el = h('div', { class: 'phish-flyer', style: { left: `${from.left - home.left}px`, top: `${from.top - home.top}px`, width: `${from.width}px`, height: `${from.height}px` } }, top, low);
  air.append(el);
  let t = 0;
  return {
    // true while it is in the air
    step(dt) {
      t += dt;
      const fold = ease(clamp(t / 0.3)), k = clamp((t - 0.2) / 0.62), e = k ** 1.7, to = target();
      low.style.transform = `rotateX(${fold * 179}deg)`;
      if (fold === 1) top.remove(); // it is covered now, and in Safari a line of its print would show through at the fold
      const x = lerp(0, to.x + to.w / 2 - (from.left - home.left + from.width / 2), e), y = lerp(0, to.y + to.h / 2 - (from.top - home.top + half / 2), e) - Math.sin(k * Math.PI) * 70, s = lerp(1, (to.w * 0.62) / from.width, ease(k) * 0.35 + e * 0.65);
      el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s}) rotateZ(${Math.sin(k * Math.PI) * -9}deg) rotateY(${Math.sin(k * Math.PI) * 34}deg)`;
      el.style.opacity = String(clamp((1 - k) / 0.07));
      return k < 1;
    },
    end() { el.remove(); },
  };
}
