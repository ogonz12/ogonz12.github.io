// The first time the sheet comes on screen: the log runs through the place where it will be, the lines that matter are caught
// out of the stream, and each of them folds down into a sentence on paper. Then the verdict is stamped on it. Two seconds, once,
// and only transforms and opacity, so it stays smooth while the page has other work to do.
import { h } from '../core.js';
import { lineOf } from './sheet.js';
import { ROW, wide } from './wall.js';

const RUN = 1500, FOLD = 320, CATCH = 440; // milliseconds: the stream, one row of paper, one caught line
const FLOW = 'cubic-bezier(0.5, 0.05, 0.3, 1)', LAND = 'cubic-bezier(0.25, 0.9, 0.35, 1.08)';

// The lines that stand where the sheet will be, until it is there.
export function streamOf(sheet, lines) {
  const seen = Math.ceil((innerHeight * 1.1) / ROW), all = Math.min(lines.length, seen + Math.ceil(RUN / ROW)), rows = [];
  for (let i = 0; i < all; i++) rows.push(lineOf(lines[Math.floor((i / all) * lines.length)])); // from the first to the last
  const tape = h('div', { class: 'r-tape' }, rows), el = h('div', { class: 'r-stream', 'aria-hidden': 'true', style: { height: `${seen * ROW}px` } }, tape);
  sheet.append(el);
  return { el, tape, far: Math.max(0, all - seen) * ROW };
}

// behind(piece): the raw line that a row of the sheet was made from, if it is a sentence. Resolves when all is in its place.
export function perform({ sheet, stream, now, behind }) {
  const pieces = [...sheet.querySelectorAll('.r-head, .r-part h4, .r-row, .r-take, .r-end')].filter((el) => !el.parentNode.closest('.r-end'));
  const top = sheet.getBoundingClientRect().top, spots = pieces.map((el) => el.offsetTop + (el.offsetParent === sheet ? 0 : el.offsetParent.offsetTop));
  const first = pieces.map((el) => { const say = el.querySelector('.r-say'), css = say && getComputedStyle(say); return say ? parseFloat(css.paddingTop) + parseFloat(css.lineHeight) / 2 - 13 : 0; }); // a caught line stands where the first line of the sentence will be
  const inSight = spots.filter((y) => top + y < innerHeight + 140).length, beat = Math.min(95, 1000 / inSight);
  const stamp = sheet.querySelector('.r-stamp'), caught = h('div', { class: 'r-caught', 'aria-hidden': 'true' });
  const go = (el, frames, delay, duration, easing = 'linear') => el.animate(frames, { delay, duration, easing, fill: 'both' });

  sheet.append(caught);
  const running = [
    go(stream.tape, [{ transform: 'none' }, { transform: `translateY(${-stream.far}px)` }], 0, RUN, FLOW),
    ...(wide.matches ? [go(now, [{ transform: 'translateY(480px)' }, { transform: 'none' }], 0, RUN, FLOW)] : []), // the lines that are behind the headline
  ];
  let landed = 0;
  pieces.forEach((el, i) => {
    const at = 160 + (i < inSight ? i * beat : inSight * beat + (i - inSight) * 24), line = i < inSight && behind(el);
    if (line) {
      const strip = lineOf(line, 'r-hit');
      strip.style.top = `${spots[i] + first[i]}px`;
      caught.append(strip);
      running.push(go(strip, [
        { opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'none', offset: 0.24 },
        { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' },
      ], at, CATCH, 'ease-out'));
    }
    const down = at + (line ? 120 : 40);
    running.push(go(el, [{ opacity: 0, transform: 'perspective(1100px) rotateX(88deg)' }, { opacity: 1, offset: 0.12 }, { opacity: 1, transform: 'perspective(1100px) rotateX(0deg)' }], down, FOLD, LAND));
    if (i < inSight) landed = down + FOLD;
  });

  const hit = Math.max(landed + 60, RUN - 60), press = 210;
  running.push(
    go(sheet.querySelector('.r-paper'), [{ opacity: 0 }, { opacity: 1 }], landed - 160, 260),
    go(stream.el, [{ opacity: 1 }, { opacity: 0 }], landed - 260, 260),
    go(stamp, [{ opacity: 0, transform: 'scale(2.6) rotate(7deg)' }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: 'none' }], hit, press, 'cubic-bezier(0.6, 0, 0.9, 0.5)'),
  );
  // the weight of it: the paper gives way for a moment
  sheet.animate([{ transform: 'none' }, { transform: 'translateY(5px) rotate(0.22deg)', offset: 0.22 }, { transform: 'translateY(-1px)', offset: 0.6 }, { transform: 'none' }], { delay: hit + press, duration: 260, easing: 'ease-out' });

  return new Promise((done) => {
    setTimeout(() => {
      for (const a of running) a.cancel();
      stream.el.remove();
      caught.remove();
      done();
    }, hit + press + 280);
  });
}
