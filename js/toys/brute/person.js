// The made-up person of the last round, and what somebody who has read the card would try. Nobody real.
//
// A guess is a front and a back glued together: a word or two from the card, then a number, a date or a sign.
import { units, seal } from './batch.js';
import { listed } from './habits.js';

export const CARD = [
  ['Name', 'Camila Reyes'],
  ['Born', 'September 23, 1991'],
  ['Partner', 'Mateo'],
  ['Daughter', 'Lucia, born 2019'],
  ['Dog', 'Nugget'],
  ['Team', 'Herons'],
  ['Street', 'Mango Street 48'],
  ['Town', 'Bayside'],
];

const LONGEST = 27; // characters, as in batch.js
const cap = (w) => w[0].toUpperCase() + w.slice(1), same = (w) => w, caps = (w) => w.toUpperCase();

/* ---------- the words, and what each of them is ---------- */

const WORDS = [
  ['camila', 'her name'], ['nugget', 'her dog'], ['lucia', 'her daughter'], ['mateo', 'her partner'], ['reyes', 'her last name'], ['herons', 'her team'],
  ['bayside', 'her town'], ['mango', 'her street'], ['cami', 'her nickname'], ['heron', 'her team'], ['mangostreet', 'her street'], ['lucía', 'her daughter'],
];
const MORE_WORDS = [
  ['mila', 'her nickname'], ['luci', 'her daughter'], ['mangost', 'her street'], ['nuggets', 'her dog'], ['september', 'the month she was born in'], ['septiembre', 'the month she was born in'], ['sept', 'the month she was born in'], ['libra', 'her sign'],
  ['cr', 'her initials'], ['creyes', 'her initial and last name'], ['c.reyes', 'her initial and last name'], ['reyesc', 'her last name and initial'], ['camilar', 'her name and initial'],
];

/* ---------- the numbers, and what each of them is ---------- */

const BORN = 'her year of birth', BIRTHDAY = 'her birthday', CHILD = "her daughter's year of birth", HOUSE = 'her house number', TWO = 'two numbers from the note';
const NUMBERS = [
  ['1991', BORN], ['2019', CHILD], ['91', BORN], ['19', CHILD], ['48', HOUSE], ['0923', BIRTHDAY], ['2309', BIRTHDAY], ['23', BIRTHDAY],
  ['1', '1'], ['123', '123'], ['12', '12'], ['2026', 'a year'], ['2025', 'a year'], ['2024', 'a year'],
  ['09231991', BIRTHDAY], ['23091991', BIRTHDAY], ['092391', BIRTHDAY], ['230991', BIRTHDAY], ['923', BIRTHDAY], ['239', BIRTHDAY],
];
const MORE_NUMBERS = [
  ...['9231991', '2391991', '19910923', '910923', '92391', '23991', '0991', '991', '2391', '9123', '9', '09', '091991', '199109', '9/23', '23/9', '9/23/91', '23/9/91', '9/23/1991', '23/9/1991', '09/23/1991', '23/09/1991', '09-23-1991', '23-09-1991', '09.23.1991', '23.09.1991', '09/23/91', '23/09/91', '09-23-91', '23-09-91', '09.23.91', '23.09.91'].map((n) => [n, BIRTHDAY]),
  ...['19912019', '9119', '1991-2019', '199148', '481991', '9148', '4891', '4819', '1948', '482019', '201948', '2319', '2348', '4823'].map((n) => [n, TWO]),
  ...['2', '3', '7', '0', '5', '01', '11', '21', '22', '99', '00', '007', '321', '1234', '12345'].map((n) => [n, n]), ...['2023', '2022', '2021', '2020', '2018', '26', '25', '24', '23', '20'].map((n) => [n, 'a year']),
];
const SIGNS = ['!', '.', '*', '#', '@', '?', '$'], BETWEEN = ['_', '-', '.', '@', '#', ' ', '*', '!', '+', '&'];

// Endings: [text, what it is made of]. Each number as it is, with signs behind it, with signs in front of it.
function endings(numbers, behind, between) {
  const out = new Map([['', []]]), add = (text, what) => { if (!out.has(text)) out.set(text, what); };
  for (const [n, what] of numbers) add(n, [what]);
  for (const s of [...behind, '!!', '-', '_', '+']) add(s, [s]);
  for (const s of behind) for (const [n, what] of numbers) add(n + s, [what, s]);
  for (const s of between) for (const [n, what] of numbers) add(s + n, [s, what]);
  return [...out];
}

/* ---------- the words, the way people write them ---------- */

const LOOKS = [[cap, ' with a capital'], [same, ''], [caps, ' in capitals']];
const SWAPS = [[{ a: '@' }, '@ for a'], [{ o: '0' }, '0 for o'], [{ e: '3' }, '3 for e'], [{ i: '1' }, '1 for i'], [{ s: '$' }, '$ for s'], [{ a: '4' }, '4 for a'], [{ a: '@', o: '0' }, '@ for a and 0 for o'], [{ a: '@', o: '0', e: '3', i: '1' }, 'numbers for letters'], [{ a: '4', o: '0', e: '3', i: '1' }, 'numbers for letters'], [{ a: '@', o: '0', e: '3', i: '1', s: '$' }, 'numbers and signs for letters']];

function collect(make) {
  const out = new Map();
  make((text, how) => { if (!out.has(text)) out.set(text, how); });
  return [...out];
}

// Blocks of { fronts, backs }, both of them lists of [text, what it is]. In a block, all fronts are tried with the first
// back, then all with the second one, and so on.
function blocks() {
  const every = [...WORDS, ...MORE_WORDS];
  const one = collect((add) => {
    for (const [look, say] of LOOKS) for (const [w, what] of every) add(look(w), what + say);
    add('cReyes', 'her initial and last name'); add('CReyes', 'her initial and last name'); add('C.Reyes', 'her initial and last name'); add('CamilaR', 'her name and initial'); add('MangoStreet', 'her street'); add('MangoSt', 'her street'); add('Mango Street', 'her street'); add('mango street', 'her street');
    for (const [map, say] of SWAPS) for (const [w, what] of WORDS) for (const [look, looks] of LOOKS.slice(0, 2)) add([...look(w)].map((c, i) => (i || look === same ? map[c] ?? c : c)).join(''), `${what}${looks}${looks ? ' and ' : ' with '}${say}`);
    for (const [w, what] of WORDS) { add(w + w, `${what}, twice`); add(cap(w) + cap(w), `${what}, twice`); add([...w].reverse().join(''), `${what}, backwards`); }
  });
  const two = collect((add) => {
    for (const glue of ['', '&', ' ', '.', '_', '-', 'and', 'y', '+', 'loves', 'ama', '<3']) for (const [a, first] of WORDS) for (const [b, second] of WORDS) if (a !== b) for (const [look, say] of [...LOOKS, [null, ' with one capital']]) {
      const text = look ? look(a) + (look === caps ? caps(glue) : glue) + look(b) : cap(a) + glue + b;
      add(text, a === 'camila' && b === 'reyes' ? `her whole name${say}` : `${first} and ${second}${say}`);
    }
  });
  const three = collect((add) => {
    const few = WORDS.slice(0, 9);
    for (const [look, say] of LOOKS.slice(0, 2)) for (const [a, x] of few) for (const [b, y] of few) for (const [c, z] of few) if (a !== b && b !== c && a !== c) add(look(a) + look(b) + look(c), `${x}, ${y} and ${z}${say}`);
  });
  const around = collect((add) => {
    for (const [look, say] of LOOKS.slice(0, 2)) for (const [n, number] of NUMBERS.slice(0, 8)) for (const [w, what] of every) {
      add(n + look(w), `${number} and ${what}${say}`);
      for (const [x, other] of WORDS) if (x !== w) add(look(w) + n + look(x), `${what}, ${number} and ${other}${say}`);
    }
    for (const [look, say] of LOOKS) for (const x of ['ilove', 'i love ', 'iluv', 'i<3', 'love', 'teamo', 'te amo ', 'amo', 'mi', 'my', 'go', 'vamos', 'our', 'hello', 'hola']) for (const [w, what] of WORDS) add(look(x) + look(w), `${what}${say} behind ${x.trim()}`);
    for (const [look, say] of LOOKS.slice(0, 2)) for (const x of ['fan', 'mom', 'mama', 'girl', 'forever', 'family', '<3', '4ever', 'love']) for (const [w, what] of WORDS) add(look(w) + look(x), `${what}${say} and ${x}`);
  });
  const short = NUMBERS.slice(0, 14);
  return [
    [one, endings([...NUMBERS, ...MORE_NUMBERS], SIGNS, BETWEEN)],
    [two, endings(short, ['!', '.', '*', '#', '@'], ['_', '@', '.', '-'])],
    [around, endings(short, ['!'], ['_'])],
    [three, endings(short.slice(0, 12), ['!'], [])],
  ].map(([fronts, backs]) => {
    // No guess may be longer than a guess can be.
    const room = LONGEST - Math.max(...backs.map(([text]) => text.length));
    return { fronts: fronts.filter(([text]) => text.length <= room), backs };
  });
}

// All texts of a list in one array of characters, and where each of them starts.
function flat(list) {
  const start = new Uint32Array(list.length + 1);
  list.forEach(([text], i) => { start[i + 1] = start[i] + text.length; });
  const codes = new Uint16Array(start[list.length]);
  list.forEach(([text], i) => { for (let k = 0; k < text.length; k++) codes[start[i] + k] = text.charCodeAt(k); });
  return { start, codes };
}

export function makeCard() {
  const parcels = [];
  let sum = 0;
  for (const { fronts, backs } of blocks()) { parcels.push({ from: sum, fronts, backs, n: fronts.length, front: flat(fronts), back: flat(backs) }); sum += fronts.length * backs.length; }
  const parcelOf = (i) => { let k = parcels.length - 1; while (parcels[k].from > i) k--; return parcels[k]; };
  const parts = (i) => { const p = parcelOf(i), k = i - p.from; return [p.fronts[k % p.n], p.backs[Math.floor(k / p.n)]]; };
  const at = (i) => { const [front, back] = parts(i); return front[0] + back[0]; };
  return {
    count: sum, at, show: at,
    how(i) { const [front, back] = parts(i); return `${listed([front[1], ...back[1]])}, straight from the note`; },
    fill(from, n) {
      for (let row = 0; row < n; row++) {
        const p = parcelOf(from + row), k = from + row - p.from, f = k % p.n, b = Math.floor(k / p.n), { front, back } = p;
        let u = row * 32;
        for (let c = front.start[f], end = front.start[f + 1]; c < end; c++) units[u++] = front.codes[c];
        for (let c = back.start[b], end = back.start[b + 1]; c < end; c++) units[u++] = back.codes[c];
        seal(row, u - row * 32);
      }
    },
  };
}
