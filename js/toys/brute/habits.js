// What people do to a word so that it counts as a password: a capital, a number, a year, an @ for an a. And what they
// use instead of a word: a date, a walk across the keyboard, six digits.
import { units, seal } from './batch.js';
import { wordAt } from './lists.js';
import { walks } from './walks.js';

/* ---------- the ways to write a word ---------- */

// One byte per letter of the lists, and a table says what becomes of it.
const table = (change) => Uint8Array.from({ length: 256 }, (_, c) => change(c));
const isLetter = (c) => (c >= 97 && c <= 122) || (c >= 224 && c !== 247), isDigit = (c) => c >= 48 && c <= 57;
export const plain = table((c) => c), upper = table((c) => (isLetter(c) && c !== 255 && c !== 223 ? c - 32 : c));

const SWAPS = { a: 'a@', o: 'o0', e: 'e3', s: 's$', i: 'i1', 4: 'a4', 5: 's5', 7: 't7' }; // name of the swap: what for what
const SWAPPED = 'aoesit';

// head, rest: the tables for the first letter and for the others. how, extra: the words for the last sentence.
// needs: the swapped letters, one bit each. A word that lacks one of them would come out the same as without.
const LOOKS = {
  plain: { head: plain, rest: plain, how: '', extra: [] },
  cap: { head: upper, rest: plain, how: '', extra: ['a capital'] },
  caps: { head: upper, rest: upper, how: ' in capitals', extra: [] },
  twice: { head: plain, rest: plain, twice: true, how: ' written twice', extra: [] },
  back: { head: plain, rest: plain, back: true, how: ' backwards', extra: [] },
};
// 'aoe' swaps those three, '^aoe' does it behind a capital.
function look(name) {
  if (LOOKS[name]) return LOOKS[name];
  const cap = name[0] === '^', swaps = [...name.replace('^', '')].map((x) => SWAPS[x]);
  const rest = table((c) => { const s = swaps.find((x) => x.charCodeAt(0) === c); return s ? s.charCodeAt(1) : c; });
  return (LOOKS[name] = { head: cap ? upper : rest, rest, cap, needs: swaps.reduce((bits, s) => bits | 1 << SWAPPED.indexOf(s[0]), 0), how: '', extra: [...(cap ? ['a capital'] : []), ...swaps.map((s) => `${s[1]} for ${s[0]}`)] });
}

/* ---------- the rules ---------- */

const span = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => String(from - i));
const NEW = span(2026, 2018), OLD = span(2017, 1950), SHORT = span(2026, 1950).map((y) => y.slice(2));
const BOTH = ['plain', 'cap'];
const ONE = ['a', 'o', 'e', 'i', 's'], TWO = ['ao', 'ae', 'as', 'ai', 'oe', 'os', 'oi', 'es', 'ei', 'is'], MORE = ['aos', 'aoe', 'oei', 'aes', 'aoes', 'aoeis'];
const capped = (names) => names.map((n) => '^' + n);

// Each rule: ways to write the word, what stands behind it, which words, what stands in front.
//   all: every word there is    known: words from leaked passwords, and names    top: the first of these
//
// The order is not a matter of taste. The list of leaked passwords goes on after the part that is used here, and
// every rule was tried on the next 89,000 of them: those that break the most per guess come first. All habits together
// break half of them. There are two exceptions. That list ends in 2015, so newer years have the place that the years
// before them had. And it has few dates with the month first, which is how half of the visitors will write theirs.
const FIRST = [[['plain'], ['1'], 'all']];
const BEST = [
  [['cap', 'caps'], [''], 'all'], [['plain'], ['123'], 'all'], [['cap'], ['1'], 'all'],
  [['plain'], ['s', '2'], 'all'], [['twice'], [''], 'all'], [['plain'], ['12'], 'all'], [['cap'], [''], 'all', '1'], [['back'], [''], 'all'],
  [['cap'], ['123', '!', '2', '12', 's'], 'all'], [['plain'], ['!'], 'all'],
  [BOTH, NEW, 'all'], [['cap'], NEW.map((y) => y + '!'), 'all'],
  [BOTH, ['1!', '11', '01', '7', '3', '99', '22', '5', '123!', '@123'], 'all'],
  [ONE, [''], 'all'], [capped(ONE), [''], 'all'], [TWO, [''], 'all'], [capped(TWO), [''], 'all'], [MORE, [''], 'all'], [capped(MORE), [''], 'all'],
];
const REST = [
  [BOTH, ['69', '9', '6', '13', '10', '4', '8', '21', '1234', '23', '0', '00', '77', '88', '666', '777', '12345', '111', '007', '100', '.', '*', '?', '#', '$', '@'], 'known'],
  [capped([...ONE, ...TWO, 'aos', 'aoe', 'aoes']), ['1', '123', '!', '1!', '123!', '12'], 'known'],
  [[...ONE, 'ao', 'as', 'oe', 'ei', 'aos'], ['1', '123', '!', '1!'], 'known'],
  [capped([...ONE, ...TWO, 'aos', 'aoe', 'aoes']), [...NEW, ...NEW.map((y) => y + '!')], 'top'],
  [['plain'], [''], 'known', '1'], [BOTH, [''], 'known', '123'],
  [['cap'], ['@1', '@1234', '#1', '#123', '_123', '.123', '-123', '1234!', ...['2026', '2025', '2024'].flatMap((y) => ['@' + y, '#' + y, '_' + y, '-' + y, '.' + y])], 'known'],
  [['cap'], ['2026', '2025', '2024'].flatMap((y) => ['@', '#', '$', '.', '*', '?'].map((x) => y + x)), 'top'],
  [['caps'], ['1', '123', '!', '12'], 'known'], [['plain'], NEW.map((y) => y + '!'), 'known'],
  [['4', '5', '4e', '4o', '4i', '4eo', '4ei', '4eio', '4o5', '4e5', '4eio5', '4eio57', 'e5', 'o5', 'i5'].flatMap((n) => [n, '^' + n]), [''], 'known'],
  [BOTH, OLD, 'top'], [BOTH, SHORT, 'top'],
];
const TAILS = ['1', '123', '12', '!', '2', '11', '1!', '123!', '1234', '12345', '@123', '!@#', '2024', '2025', '2026']; // behind a walk
const TOP = [3500, 1200];                   // so many words from leaked passwords, and so many names, are at the top
const LONGEST = 13;                         // longer words are only tried as they are
const READ = 200;                           // so many words have been read backwards and twice by a person
const QUIET = new Set(['69', '88', '666']); // tried, not shown

/* ---------- dates ---------- */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The ways to write one. D, M: two digits. d, m: without the zero. Y: the whole year. y: the end of it.
const DATES = { best: ['DMY', 'DMy'], next: ['dmy'], more: ['MDY', 'MDy', 'dmY', 'mdY', 'mdy'], rest: ['YMD', 'M/D/Y', 'D/M/Y', 'M-D-Y', 'D-M-Y', 'M.D.Y', 'D.M.Y'] };
const ORDER = { d: 'day', m: 'month', y: 'year' };

// Every day from 2026 back to 1950, three numbers each.
const DAYS = 28124, days = new Uint16Array(DAYS * 3);
for (let y = 2026, k = 0; y >= 1950; y--) for (let m = 1; m <= 12; m++) for (let d = 1, last = new Date(Date.UTC(y, m, 0)).getUTCDate(); d <= last; d++) { days[k++] = y; days[k++] = m; days[k++] = d; }

// Writes date number k into `to`, from place u on, and returns the place behind it.
function writeDate(k, form, to, u) {
  const y = days[k * 3], m = days[k * 3 + 1], d = days[k * 3 + 2];
  for (let i = 0; i < form.length; i++) {
    const c = form[i], n = c === 'D' || c === 'd' ? d : c === 'M' || c === 'm' ? m : c === 'Y' || c === 'y' ? y % 100 : -1;
    if (n < 0) { to[u++] = form.charCodeAt(i); continue; }
    if (c === 'Y') { to[u++] = y < 2000 ? 49 : 50; to[u++] = y < 2000 ? 57 : 48; }
    if (n > 9 || (c !== 'd' && c !== 'm')) to[u++] = 48 + Math.floor(n / 10);
    to[u++] = 48 + n % 10;
  }
  return u;
}

/* ---------- all of it, in one long line ---------- */

export const listed = (parts) => (parts.length < 3 ? parts.join(' and ') : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1));
const code = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function makeHabits(words) {
  const { bytes, start, ends } = words, text = (id) => wordAt(words, id);
  // What kind of thing a word is, for the sentence at the end.
  const kindOf = (id) => (id < ends[0] ? (/^\p{L}+$/u.test(text(id)) ? 'word' : 'password') : id < ends[2] ? 'word' : 'name');

  // The words that the rules work on: they begin with a letter, have no capitals and no digit at the end.
  const groups = { all: [], known: [], top: [] };
  const inside = new Uint8Array(ends[3]), later = new Uint8Array(ends[3]), bit = new Uint8Array(256); // which letters that can be swapped a word has, and which behind the first
  [...SWAPPED].forEach((c, i) => { bit[c.charCodeAt(0)] = 1 << i; });
  const count = [0, 0];
  for (let id = 0; id < ends[3]; id++) {
    const a = start[id], b = start[id + 1];
    if (b === a || b - a > LONGEST || !isLetter(bytes[a]) || isDigit(bytes[b - 1])) continue;
    let bits = 0, p = a + 1;
    for (; p < b && (bytes[p] < 65 || bytes[p] > 90); p++) bits |= bit[bytes[p]];
    if (p < b) continue;
    later[id] = bits; inside[id] = bits | bit[bytes[a]];
    groups.all.push(id);
    const which = id < ends[0] ? 0 : id >= ends[2] ? 1 : -1;
    if (which >= 0) { groups.known.push(id); if (count[which]++ < TOP[which]) groups.top.push(id); }
  }
  for (const name in groups) groups[name] = Uint16Array.from(groups[name]);
  const kept = new Map(), some = new Uint16Array(ends[3]);
  const wordsFor = (name, group) => {
    const { needs = 0, cap } = look(name), key = group + needs + (cap ? '^' : '');
    if (!needs) return groups[group];
    if (!kept.has(key)) {
      const from = groups[group], have = cap ? later : inside;
      let n = 0;
      for (let k = 0; k < from.length; k++) if ((have[from[k]] & needs) === needs) some[n++] = from[k];
      kept.set(key, some.slice(0, n));
    }
    return kept.get(key);
  };

  const plan = []; // blocks of guesses, one behind the other: { from, count, at(k), show(k), how(k), fill(k, row, rows) }
  let sum = 0;
  const block = (n, more) => { plan.push({ from: sum, count: n, ...more }); sum += n; };

  const strings = (n, at, how) => block(n, {
    at, show: at, how,
    fill(k, row, rows) { for (const stop = row + rows; row < stop; row++, k++) { const w = at(k); for (let i = 0; i < w.length; i++) units[row * 32 + i] = w.charCodeAt(i); seal(row, w.length); } },
  });

  const dates = (forms) => {
    for (const form of forms) {
      const at = (k) => { const to = []; writeDate(k, form, to, 0); return String.fromCharCode(...to); };
      block(DAYS, {
        at, show: at,
        how: (k) => `the date ${MONTHS[days[k * 3 + 1] - 1]} ${days[k * 3 + 2]}, ${days[k * 3]}, ${ORDER[form[0].toLowerCase()]} first`,
        fill(k, row, rows) { for (const stop = row + rows; row < stop; row++, k++) seal(row, writeDate(k, form, units, row * 32) - row * 32); },
      });
    }
  };

  const seen = new Set();
  const rules = (list) => {
    for (const [looks, backs, group, front = ''] of list) for (const back of backs) for (const name of looks) {
      const key = name + ' ' + back + ' ' + front;
      if (seen.has(key)) continue;
      seen.add(key);
      const way = look(name), ids = wordsFor(name, group), before = code(front), behind = code(back), { head, rest } = way;
      const at = (k) => {
        const w = [...bytes.subarray(start[ids[k]], start[ids[k] + 1])];
        if (way.back) w.reverse();
        const mid = String.fromCharCode(...w.map((c, i) => (i ? rest : head)[c]));
        return front + mid + (way.twice ? mid : '') + back;
      };
      // Backwards or twice, a harmless word can turn into another one. So only those that have been read are shown.
      const quietFrom = way.back || way.twice ? READ : QUIET.has(back) ? 0 : Infinity;
      block(ids.length, {
        at, show: (k) => (k < quietFrom ? at(k) : ''),
        how(k) {
          const extra = [...way.extra, ...(back ? [`${back === 's' ? 'an s' : back} behind it`] : []), ...(front ? [`${front} in front of it`] : [])];
          return `the ${kindOf(ids[k])} ${text(ids[k])}${way.how}${extra.length ? ` with ${listed(extra)}` : ''}`;
        },
        fill(k, row, rows) {
          for (const stop = row + rows; row < stop; row++, k++) {
            const a = start[ids[k]], b = start[ids[k] + 1];
            let u = row * 32;
            for (let p = 0; p < before.length; p++) units[u++] = before[p];
            if (way.back) { units[u++] = head[bytes[b - 1]]; for (let p = b - 2; p >= a; p--) units[u++] = rest[bytes[p]]; } else {
              units[u++] = head[bytes[a]]; for (let p = a + 1; p < b; p++) units[u++] = rest[bytes[p]];
              if (way.twice) for (let p = a; p < b; p++) units[u++] = bytes[p];
            }
            for (let p = 0; p < behind.length; p++) units[u++] = behind[p];
            seal(row, u - row * 32);
          }
        },
      });
    }
  };

  const { all: paths, short } = walks(), walk = 'a walk across the keyboard';
  dates(DATES.best);
  rules(FIRST);
  dates(DATES.next);
  strings(paths.length, (k) => paths[k], () => walk);
  dates(DATES.more);
  rules(BEST);
  strings(short * TAILS.length, (k) => paths[k % short] + TAILS[Math.floor(k / short)], (k) => `${walk} with ${TAILS[Math.floor(k / short)]} behind it`);
  dates(DATES.rest);
  const six = (k) => String(k).padStart(6, '0');
  block(1e6, {
    at: six, show: six, how: () => 'a number with six digits',
    fill(k, row, rows) { for (const stop = row + rows; row < stop; row++, k++) { for (let i = 5, left = k; i >= 0; i--) { units[row * 32 + i] = 48 + left % 10; left = Math.floor(left / 10); } seal(row, 6); } },
  });
  rules(REST);

  // Which block guess number i is in.
  const blockOf = (i) => { let a = 0, b = plan.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (plan[m].from <= i) a = m; else b = m - 1; } return plan[a]; };
  const ask = (what) => (i) => { const b = blockOf(i); return b[what](i - b.from); };
  return {
    count: sum, plan, at: ask('at'), show: ask('show'), how: ask('how'),
    fill(from, n) {
      for (let row = 0; row < n;) {
        const b = blockOf(from + row), k = from + row - b.from, rows = Math.min(n - row, b.count - k);
        b.fill(k, row, rows);
        row += rows;
      }
    },
  };
}
