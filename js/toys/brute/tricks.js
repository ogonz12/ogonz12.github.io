// The ways of guessing, each of them a fixed order of guesses. The same files run on the page and in the workers, so
// a number means the same guess everywhere.
//
// Every trick has:
//   count                 how many guesses there are
//   at(i)                 guess number i, as text. Empty if it is a word that is kept as a hash only
//   show(i)               the same, but empty as well if it could read badly on the wall
//   how(i)                in plain words, how that guess came about
//   fill(from, n)         writes n guesses, starting with number `from`, into the rows of batch.js
import { units, seal } from './batch.js';
import { makeHabits } from './habits.js';
import { ntHash } from './hash.js';
import { wordAt } from './lists.js';
import { makePairs } from './pairs.js';
import { makeCard } from './person.js';

/* the lists, one word after the other */
function makeList(words) {
  const { bytes, start, ends, hidden, hashes } = words, at = (i) => wordAt(words, i);
  return {
    count: ends[3], at, show: at,
    // The number of the hidden word with this hash, or -1. Hidden words are known by the first quarter of their hash.
    hiddenAt(hash) { const k = hashes.indexOf(hash[0]); return k < 0 ? -1 : hidden[k]; },
    how(i) {
      if (i < ends[0]) return `number ${(i + 1).toLocaleString('en-US')} on the list of leaked passwords`;
      return i < ends[1] ? `the word ${at(i)}` : i < ends[2] ? `the Spanish word ${at(i)}` : `the first name ${at(i)}`;
    },
    fill(from, n) {
      for (let row = 0; row < n; row++) {
        let u = row * 32;
        for (let p = start[from + row], end = start[from + row + 1]; p < end; p++) units[u++] = bytes[p];
        if (u === row * 32) units[u++] = 0; // a hidden word: something that nobody can type stands in for it
        seal(row, u - row * 32);
      }
    },
  };
}

// Each trick is made when somebody asks for it for the first time. That takes a few milliseconds.
export function createTricks(words) {
  const make = { list: makeList, habits: makeHabits, pairs: makePairs, card: makeCard }, made = {};
  const get = (kind) => (made[kind] ??= make[kind](words));
  let places = null;
  return {
    get,
    // The place of a password on the list of leaked ones, or 0.
    rank(word) {
      if (!places) { places = new Map(); for (let id = 0; id < words.ends[0]; id++) places.set(wordAt(words, id), id + 1); }
      return (word && places.get(word)) || get('list').hiddenAt(ntHash(word)) + 1;
    },
  };
}
