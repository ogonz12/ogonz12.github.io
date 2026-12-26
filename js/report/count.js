// The number in the headline, as a counter: behind the window of every digit a strip of figures moves. A window ends where the
// next digit begins, as in any other word, and while the strip moves it gets wider and narrower with it.
import { h, reduced } from '../core.js';

const STRIP = Array.from({ length: 30 }, (_, i) => i % 10).join('\n'), at = (i) => `translateY(${(-i * 100) / 30}%)`;
const RUN = { duration: 1300, easing: 'cubic-bezier(0.3, 0.1, 0.1, 1)' }, STEP = { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }; // STEP: also in css/report.css, for the width

// How far it is from one figure to the next, in em, for 00 to 99: the typeface sets every pair a little differently.
function pairsIn(el) {
  const all = Array.from({ length: 110 }, (_, i) => h('i', { style: { fontStyle: 'normal', display: 'inline-block' } }, i < 100 ? String(i).padStart(2, '0') : i - 100));
  const box = h('span', { style: { position: 'absolute', visibility: 'hidden' } }, all), em = parseFloat(getComputedStyle(el).fontSize);
  el.append(box);
  const wide = all.map((e) => e.getBoundingClientRect().width / em); // the pairs, then every figure alone
  box.remove();
  return wide.slice(0, 100).map((w, i) => w - wide[100 + (i % 10)]);
}

export function counterOf(el, first) {
  let strips = [], text = '', latest = first, state = 'rest', far = null; // rest, run, live
  const said = h('span', { class: 'sr' }), wheels = h('span', { class: 'r-wheels', 'aria-hidden': 'true' });
  el.replaceChildren(said, wheels);

  const digits = (s) => [...s].filter((c) => c !== ',').map(Number);
  const wide = (strip, figure) => { const next = strip.parentNode.nextSibling?.firstChild; return far && next ? `${far[(figure % 10) * 10 + +next.data]}em` : ''; };
  const fit = () => digits(text).forEach((d, i) => { strips[i].parentNode.style.width = wide(strips[i], d); });
  const move = (strip, from, to, timing) => {
    strip.style.transform = at(to % 10);
    strip.previousSibling.data = to % 10;
    if (!reduced()) strip.animate([{ transform: at(from) }, { transform: at(to) }], timing);
  };
  function build(next, blank) {
    text = next;
    strips = [];
    wheels.replaceChildren(...[...next].map((c) => {
      if (c === ',') return c;
      const strip = h('b', { style: { transform: at(blank ? 0 : +c) } }, STRIP);
      strips.push(strip);
      return h('span', { class: 'r-wheel' }, blank ? '0' : c, strip); // the figure in front of the strip is not seen: it holds the window open
    }));
    if (!blank) fit();
  }
  function set(n) {
    latest = n;
    const next = n.toLocaleString('en-US'), old = digits(text);
    if (state !== 'live' || next === text) return;
    if (next.length !== text.length) return build(next);
    text = next;
    digits(next).forEach((d, i) => { if (d !== old[i]) move(strips[i], old[i], d < old[i] ? d + 10 : d, STEP); });
    fit();
  }
  build(first.toLocaleString('en-US'), !reduced());
  document.fonts?.ready.then(() => { far = pairsIn(el); if (state !== 'rest' || reduced()) fit(); });

  return {
    set,
    say(n) { said.textContent = n.toLocaleString('en-US'); }, // for people who listen: one number, not one for every new line
    // from nothing to n: the last figures go round twice, the first one just arrives
    run(n) {
      state = 'run';
      build(n.toLocaleString('en-US'));
      digits(text).forEach((d, i) => {
        const strip = strips[i], to = d + 10 * Math.min(2, i);
        move(strip, 0, to, RUN);
        if (to && wide(strip, d) && !reduced()) strip.parentNode.animate(Array.from({ length: to + 1 }, (_, k) => ({ width: wide(strip, k) })), RUN);
      });
      setTimeout(() => { state = 'live'; set(latest); }, reduced() ? 0 : RUN.duration);
    },
  };
}
