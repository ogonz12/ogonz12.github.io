// Everything the terminal draws that is not a plain line of text: his voice, tables,
// the five signal flags and the building in letters. Nothing here ever receives text typed by a visitor.
import { h } from '../../core.js';
import { FLOORS, placeOf, floorOf } from './plan.js';

/* ---------- his voice ---------- */

// "Type `help` to start" -> text with a button in it. Tapping the button runs the command.
// [text](mailto:...) becomes a link, and so does an address of the web. Nothing else does.
export function rich(markup) {
  const out = [];
  for (const part of markup.split(/(`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)]+\))/)) {
    if (part[0] === '`') out.push(h('button', { class: 'run', type: 'button', 'data-run': part.slice(1, -1) }, part.slice(1, -1)));
    else if (/^\[.*\]\((https?|mailto):.*\)$/.test(part)) { const [, text, url] = /^\[(.*?)\]\((.*)\)$/.exec(part); out.push(h('a', { href: url, ...(url.startsWith('http') ? { target: '_blank', rel: 'noopener' } : {}) }, text)); } else if (part) out.push(part);
  }
  return out;
}
export const bare = (markup) => markup.replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

export const voice = (markup) => ({ node: h('div', { class: 'voice' }, markup.split('\n').map((p) => h('p', {}, rich(p)))), text: bare(markup) + '\n' });

/* ---------- tables that turn into plain text in a pipe ---------- */

export function wrapText(text, width, indent = '') {
  const lines = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && line.length + 1 + w.length > width) { lines.push(line); line = indent + w; } else line = line ? `${line} ${w}` : w;
  }
  lines.push(line);
  return lines;
}

// rows: [label, content markup or array of them]
export function sheet(rows, { cls = '' } = {}) {
  const node = h('dl', { class: `sheet ${cls}` }, rows.map(([label, body]) => [
    h('dt', {}, label), h('dd', {}, [].concat(body).map((b) => h('p', {}, rich(b)))),
  ]));
  const wide = Math.max(...rows.map(([l]) => l.length)) + 2;
  const text = rows.map(([label, body]) => [].concat(body).flatMap((b) => wrapText(bare(b), 78 - wide)).map((l, i) => (i ? ' '.repeat(wide) : label.padEnd(wide)) + l).join('\n')).join('\n') + '\n';
  return { node, text };
}

/* ---------- the five flags ---------- */

// Real flags from the International Code of Signals, in the colors of this site.
// From left to right they read C, L, E, A, R.
export const HOIST = [
  { id: 'source', letter: 'C' },
  { id: 'console', letter: 'L' },
  { id: 'lens', letter: 'E' },
  { id: 'coin', letter: 'A' },
  { id: 'root', letter: 'R' },
];
// Cloth that has been in the sun for a while. The red is wine and not vermilion: on this site that one means trouble.
export const DYE = { blue: '#2b7f88', white: '#eef8f6', red: '#a8485a', yellow: '#ffd58a', black: '#10313a' };

export const SHAPES = {
  C: `<path fill="${DYE.blue}" d="M0 0h60v48H0z"/><path fill="${DYE.white}" d="M0 9.6h60v28.8H0z"/><path fill="${DYE.red}" d="M0 19.2h60v9.6H0z"/>`,
  L: `<path fill="${DYE.yellow}" d="M0 0h60v48H0z"/><path fill="${DYE.black}" d="M30 0h30v24H30zM0 24h30v24H0z"/>`,
  E: `<path fill="${DYE.blue}" d="M0 0h60v24H0z"/><path fill="${DYE.red}" d="M0 24h60v24H0z"/>`,
  A: `<path fill="${DYE.blue}" d="M0 0h60L46 24l14 24H0z"/><path fill="${DYE.white}" d="M0 0h28v48H0z"/>`,
  R: `<path fill="${DYE.red}" d="M0 0h60v48H0z"/><path fill="${DYE.yellow}" d="M24 0h12v18h24v12H36v18H24V30H0V18h24z"/>`,
};
// A found flag flies. One that is still missing is rolled up and tied to its pole.
export function flagSVG(id, found, cls = '') {
  const { letter } = HOIST.find((f) => f.id === id);
  const body = found
    ? `<g class="cloth">${SHAPES[letter]}<path fill="#fff" opacity=".16" d="M0 0h9c5 16-5 32 0 48H0z"/><path fill="#05171c" opacity=".2" d="M20 0c7 16-7 32 0 48h11c-7-16 7-32 0-48z"/><path fill="#fff" opacity=".12" d="M42 0c6 16-6 32 0 48h6c-6-16 6-32 0-48z"/></g>`
    : '<rect x="1" y="2" width="11" height="44" rx="5.5" fill="#1d464f"/><rect x="2.5" y="4" width="2.6" height="40" rx="1.3" fill="#7fb4b4" opacity=".5"/><path stroke="#c9b48f" stroke-width="2" d="M.5 14h12M.5 34h12"/>';
  const el = h('span', { class: `flag ${found ? 'up' : 'furled'} ${cls}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 60 48">${body}</svg>` });
  el.dataset.id = id;
  return el;
}

/* ---------- the building, in letters ---------- */

// at: the folder the visitor is in, whose window is lit. As root they all are, and the top floor has the wrong color.
// names: with the folders next to the floors. -> rows of [ansi code or '', text]
export function facade({ at = '/', root = false, names = false } = {}) {
  const here = placeOf(at), rows = [[['2', '        |        ']], [['2', '  ______|______  ']]];
  for (let f = FLOORS.length - 1; f > 0; f--) {
    const { left, right, all, sign } = FLOORS[f], lit = root ? (all ? '1;31' : '1;33') : '1;33';
    const windows = [left, `stairs:${f}`, right].map((id) => { const on = root || here === id || (all && here === all); return [on ? lit : '2', on ? '[:]' : '[ ]']; });
    rows.push([['2', ' | '], windows[0], ['', ' '], windows[1], ['', ' '], windows[2], ['2', ' | '], ...(names ? [[lit, ` ${sign}`]] : [])]);
  }
  rows.push([['2', ' |_____'], [root || floorOf(here) === 0 ? '1;33' : '2', '| |'], ['2', '_____| ']]);
  return rows;
}
// The same as something to look at: the lights go on floor by floor, from the street up.
export function lights() {
  const rows = facade({ root: true, names: true });
  return h('div', { class: 'lights', 'aria-hidden': 'true' }, rows.map((row, y) => h('div', {}, row.map(([k, text]) => (
    k === '' || k === '2' ? h('span', {}, text) : h('span', { class: k === '1;31' ? 'on wrong' : 'on', style: { animationDelay: `${(rows.length - y) * 110}ms` } }, text))))));
}

