// Type set to a measure.
//
// Mona Sans has a width axis. A headline here is broken into lines, then the letters of each line are made wider or
// narrower until every line is exactly as long as the card is wide, the way a poster printer locks up a block.

import { clamp, lerp, h } from '../core.js';

const TRACK = 0.032; // letter-spacing of .q-title, .q-verdict, .q-score, in ems
const WIDEST = 125;
const SPACE = '\u00a0';
const ems = new Map(); // word -> its width in ems at stretch 75, 100 and 125

// Measures every word that will be set. Says if the typeface has a width axis at all, and if anything has changed since
// the last time (it does once, when the real typeface arrives).
export function learn(probe, words) {
  const list = [...new Set([SPACE, ...words])];
  const cells = list.map((w) => [75, 100, 125].map((s) => h('span', { style: { fontStretch: s + '%' } }, w)));
  probe.replaceChildren(...cells.flat());
  const wide = cells.map((three) => three.map((c) => c.getBoundingClientRect().width / 100));
  probe.replaceChildren();
  let changed = false;
  list.forEach((w, i) => {
    const old = ems.get(w);
    if (!old || wide[i].some((v, k) => Math.abs(v - old[k]) > 0.001)) changed = true;
    ems.set(w, wide[i]);
  });
  const one = wide[1];
  return { changed, stretches: one[2] / one[0] > 1.15 };
}

const rowWidths = (words) => [0, 1, 2].map((k) => words.reduce((sum, w) => sum + ems.get(w)[k], 0) + (words.length - 1) * ems.get(SPACE)[k] + TRACK);
// The axis is straight between its masters, so two lerps are exact.
const widthAt = (row, s) => (s <= 100 ? lerp(row[0], row[1], (s - 75) / 25) : lerp(row[1], row[2], (s - 100) / 25));
const stretchFor = (row, em) => clamp(em <= row[1] ? 75 + (25 * (em - row[0])) / (row[1] - row[0]) : 100 + (25 * (em - row[1])) / (row[2] - row[1]), 75, WIDEST);

const lineOf = (text, size, stretch, cls = '') =>
  h('span', { class: `q-line ${cls}`, style: { fontSize: size.toFixed(2) + 'px', fontStretch: stretch.toFixed(2) + '%' } }, text + ' ');

// One size for the whole headline; the breaks are the ones that need the least stretching. A line that is still
// too short at its widest is set a touch larger.
export function setTitle(el, text, measure, { best, min, max, lines, narrowest }) {
  const words = text.split(' ');
  let win = null;
  for (let cuts = 0; cuts < 1 << (words.length - 1); cuts++) {
    const rows = [[words[0]]];
    for (let i = 1; i < words.length; i++) (cuts >> (i - 1)) & 1 ? rows.push([words[i]]) : rows[rows.length - 1].push(words[i]);
    if (rows.length > lines) continue;
    const w = rows.map(rowWidths);
    const small = Math.max(min, ...w.map((r) => measure / widthAt(r, WIDEST)));
    const large = Math.min(max, ...w.map((r) => measure / widthAt(r, narrowest)));
    const size = small <= large ? clamp(best, small, large) : large;
    const s = w.map((r) => stretchFor(r, measure / size));
    // Good: near the size we want, lines that match each other, letters on the wide side
    const cost = Math.abs(Math.log(size / best)) + (Math.max(...s) - Math.min(...s)) / 90 + Math.max(0, 106 - Math.min(...s)) / 60 + (small > large ? 1 + 3 * Math.log(small / large) : 0);
    if (!win || cost < win.cost) win = { cost, rows, w, size, s };
  }
  el.replaceChildren(...win.rows.map((r, i) => lineOf(r.join(' '), clamp(measure / widthAt(win.w[i], WIDEST), win.size, max), win.s[i])));
}

// The lines are given; each one gets the size that fills the measure, up to max. If a short line cannot reach that far,
// the whole block is set narrower, so the lines still end together. Returns how tall it came out, in sizes added up.
export function setLines(el, lines, measure, max, stretch = 118) {
  const set = lines.map((l) => (typeof l === 'string' ? { text: l } : l)).map((l) => ({ ...l, row: rowWidths(l.text.split(' ')) }));
  const width = Math.min(measure, ...set.map((l) => max * widthAt(l.row, WIDEST)));
  let tall = 0;
  el.replaceChildren(...set.map(({ text, cls, row }) => {
    const size = Math.min(max, width / widthAt(row, stretch));
    tall += size;
    return lineOf(text, size, stretchFor(row, width / size), cls);
  }));
  return tall;
}
