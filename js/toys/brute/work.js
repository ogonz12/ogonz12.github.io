// Does one piece of work: hash the guesses from number `from` up to `to` and see whether one of them fits.
// Runs in a worker, or on the page itself where there are no workers.
import { scan, ROWS } from './batch.js';
import { countThrough } from './count.js';
import { ntHash, same } from './hash.js';
import { createTricks } from './tricks.js';

export function createWork() {
  let tricks = null;
  return {
    learn(words) { tricks = createTricks(words); },
    // Makes everything at once that would otherwise be made when it is needed.
    prepare() { for (const kind of ['habits', 'pairs', 'card']) tricks.get(kind); },
    // → the same piece with { hit: the number of the guess that fits, or -1, tried: how many were hashed, ms }
    run({ id, kind, from, to, target, guesses }) {
      const t0 = performance.now();
      let hit = -1;
      if (kind === 'count') hit = countThrough(from, to, target);
      else if (kind === 'memory') hit = guesses.findIndex((guess) => same(ntHash(guess), target));
      else {
        const trick = tricks.get(kind);
        for (let at = from; at < to && hit < 0; at += ROWS) {
          const n = Math.min(ROWS, to - at);
          trick.fill(at, n);
          const row = scan(n, target);
          if (row >= 0) hit = at + row;
        }
        // Some words are only known by a part of their hash.
        const other = trick.hiddenAt ? trick.hiddenAt(target) : -1;
        if (other >= from && other < to && (hit < 0 || other < hit)) hit = other;
      }
      return { id, kind, from, to, hit, tried: hit < 0 ? to - from : hit - from + 1, ms: performance.now() - t0 };
    },
  };
}
