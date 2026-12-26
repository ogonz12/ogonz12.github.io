// The word lists: passwords from real leaks, English and Spanish words, first names. See LICENSE-words.txt.
//
// leaked.txt    in the order of how often they were seen, so the number of the line is the rank. A line that starts
//               with a space is a word that has no place on this page. Only the first eight digits of its hash are
//               kept: the machine can still tell when somebody types it, and it is never shown.
// english.txt, spanish.txt, names.txt    the common ones first. Words with an accent are tried without it as well.
// pairs.txt     words that people glue together. One that starts with a space is tried, but not shown next to others:
//               two harmless words can read badly side by side.
//
// All of it ends up in one flat array of bytes. Every letter in it, á, ñ and ü included, has a code below 256.

const FILES = ['leaked', 'english', 'spanish', 'names', 'pairs'];

export async function loadWords(signal) {
  const text = await Promise.all(FILES.map(async (name) => {
    const answer = await fetch(new URL(`./${name}.txt`, import.meta.url), { signal });
    if (!answer.ok) throw new Error(`${name}.txt: ${answer.status}`);
    return answer.text();
  }));
  return packWords(text);
}

const ALONE = new Set(['año', 'años']); // without the wave on the n these are another word, and not a nice one
const bare = (word) => (ALONE.has(word) ? word : word.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
const lines = (text) => text.split('\n').filter(Boolean);

// Word number i of the packed lists, as text. A hidden word is empty.
export const wordAt = ({ bytes, start }, i) => String.fromCharCode(...bytes.subarray(start[i], start[i + 1]));

// → typed arrays only, so that they can be handed to a worker.
//   bytes, start      word number i is bytes[start[i]] up to bytes[start[i + 1]]
//   ends              where the leaked passwords, the English words, the Spanish words and the names stop
//   hidden, hashes    the numbers of the words that are not shown, and the first quarter of their hashes
//   pairs, quiet      the words for pairs, by number, and which of them are not shown
export function packWords([leaked, english, spanish, names, pairs]) {
  const all = [], number = new Map(), ends = [], hidden = [], hashes = [];
  const add = (word) => { if (!number.has(word)) { number.set(word, all.length); all.push(word); } return number.get(word); };
  for (const line of lines(leaked)) {
    if (line[0] !== ' ') { add(line); continue; }
    hidden.push(all.length); all.push('');
    hashes.push(Number('0x' + line.trim().match(/../g).reverse().join('')));
  }
  ends.push(all.length);
  for (const word of lines(english)) add(word);
  ends.push(all.length);
  for (const list of [spanish, names]) { for (const word of lines(list)) { add(word); add(bare(word)); } ends.push(all.length); }
  const glue = lines(pairs), ids = glue.map((word) => add(word.trim()));

  const start = new Uint32Array(all.length + 1);
  all.forEach((word, i) => { start[i + 1] = start[i] + word.length; });
  const bytes = new Uint8Array(start[all.length]);
  all.forEach((word, i) => { for (let k = 0; k < word.length; k++) bytes[start[i] + k] = word.charCodeAt(k); });
  return {
    bytes, start, ends: Uint32Array.from(ends), hidden: Uint16Array.from(hidden), hashes: Int32Array.from(hashes),
    pairs: Uint16Array.from(ids), quiet: Uint8Array.from(glue, (word) => (word[0] === ' ' ? 1 : 0)),
  };
}
