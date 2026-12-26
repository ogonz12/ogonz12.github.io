// The crew that does the hashing: a few workers, or, where a page may not have any, the page itself in small bites.
//
// Workers come from a file next to this one. In a sandboxed frame that is refused; a blob that imports the file
// often still works there. If that fails too, the work is done right here, a few milliseconds at a time.
import { createWork } from './work.js';

const PATIENCE = 6000; // ms until a worker that says nothing is given up

// onresult(member, result)   is called for every piece that is done
// onlost(member)             a worker has died, and what it was working on is lost
// mode                       'worker', 'blob' or 'main'
export function createCrew({ size, onresult, onlost }) {
  let members = [], mode = 'worker', gone = false, words = null, giveUp = null;
  const url = new URL('./hasher.js', import.meta.url).href;

  function member(worker) {
    const me = {
      busy: 0,
      give(piece) { me.busy++; worker.postMessage(piece); },
      learn(list) {
        const copy = Object.fromEntries(Object.entries(list).map(([name, array]) => [name, array.slice()]));
        worker.postMessage({ words: copy }, Object.values(copy).map((array) => array.buffer));
      },
      leave: () => worker.terminate(),
    };
    worker.onmessage = ({ data }) => { me.busy--; if (!gone) onresult(me, data); };
    worker.onerror = (e) => {
      e.preventDefault?.();
      if (gone || !members.includes(me)) return;
      worker.terminate();
      members = members.filter((m) => m !== me);
      if (!members.length) toPage();
      onlost(me);
    };
    return me;
  }

  // Starts `size` workers and waits until every one of them has said something.
  function hire(source) {
    return new Promise((yes, no) => {
      const workers = [];
      let ready = 0;
      const stop = () => { clearTimeout(timer); giveUp = null; }, timer = setTimeout(() => fail(new Error('no answer')), PATIENCE);
      const fail = (err) => { stop(); for (const w of workers) { w.onerror = w.onmessage = null; w.terminate(); } no(err); };
      giveUp = () => fail(new Error('gone'));
      try {
        for (let i = 0; i < size; i++) {
          const w = new Worker(source, { type: 'module' });
          workers.push(w);
          w.onerror = (e) => { e.preventDefault?.(); fail(e); };
          w.onmessage = () => { if (++ready === size) { stop(); yes(workers.map(member)); } };
        }
      } catch (err) { fail(err); }
    });
  }

  // The page works for itself. Between two bites there is time for everything else.
  function toPage() {
    const work = createWork(), me = {
      busy: 0,
      give(piece) { me.busy++; setTimeout(() => { if (gone) return; const result = work.run(piece); me.busy--; onresult(me, result); }); },
      learn: (list) => work.learn(list),
      leave() {},
    };
    mode = 'main';
    members = [me];
    if (words) me.learn(words);
  }

  const ready = (async () => {
    if (typeof Worker !== 'function') { toPage(); return; }
    try { members = await hire(url); } catch {
      if (gone) return;
      const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`], { type: 'text/javascript' }));
      mode = 'blob';
      try { members = await hire(blob); } catch { if (!gone) toPage(); } finally { URL.revokeObjectURL(blob); }
    }
    if (gone) for (const m of members) m.leave();
    else if (words && mode !== 'main') for (const m of members) m.learn(words);
  })();

  return {
    ready,
    get members() { return members; },
    get mode() { return mode; },
    learn(list) { words = list; for (const m of members) m.learn(list); },
    dismiss() { gone = true; giveUp?.(); for (const m of members) m.leave(); members = []; },
  };
}
