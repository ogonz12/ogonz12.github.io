// The course of the game: a sheet lands, is looked under, and is delivered or reported. Then the building answers.
import { h, clamp } from '../../core.js';
import { ROUNDS, TOO_MANY } from './rules.js';
import { createSheet, TWICE } from './sheet.js';
import { createFlight } from './flight.js';
import { roundCard, morningCard, takenCard, overtimeCard } from './cards.js';

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const OPENING = 11; // whose window the first picture shows
const READ = 25;    // characters a second: what most people read without hurrying
const clockTime = (min) => { const hour = Math.floor(min / 60), m = Math.floor(min % 60); return `${((hour + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${hour % 24 < 12 ? 'AM' : 'PM'}`; };

export function createPlay({ game, mail, house, ui, sound, still, memory, view }) {
  const { PEOPLE, FACTS } = mail, seat = new Map(PEOPLE.map((p, i) => [p.id, i])), who = (id) => PEOPLE[seat.get(id)], first = (id) => who(id).name.split(' ')[0];
  const jobs = new Set();
  let phase = 'idle', sheet = null, m = null, flight = null, minutes = 420, card = null, taught = {}, dead = false, hovered = null, warned = false, eye = [null, 0, 0], away = null, fresh = true, began = 0, rush = false;

  // Time only passes while the game is on screen, so nothing here uses the clock of the page.
  const after = (t, fn) => { const j = { t, fn }; jobs.add(j); return j; };

  // Where the camera looks: at everything, or at one window. Without a place it stays with what it has.
  // away: the window that the player went to look into, until the game goes on
  function look(i, near, slow = 0) {
    if (i !== undefined) { eye = [i, near, slow]; if (away !== null) { away = null; ui.tag('visit', null); } }
    if (away === null) view(...eye); else view(away, 2);
  }
  // where a window is on the screen, for the ear: -1 left, 1 right
  const side = (i) => { const r = house.rect(i); return clamp(((r.x + r.w / 2) / (ui.root.clientWidth || 1)) * 2 - 1, -1, 1) * 0.8; };

  /* ---------- words that only show once ---------- */

  const teach = (name, title) => { if (taught[name]) return false; taught[name] = true; ui.words(null, title, null, 'hint'); return true; };

  function hint() {
    if (phase !== 'read') return;
    const closed = sheet.closed();
    sheet.parts.sender.cover.classList.toggle('hint', !memory.lifted && closed.includes('sender'));
    if (!memory.lifted) return void teach('lift', 'Lift the name. The real address is under it.');
    if (!taught.first && m.tells && game.round === 1 && game.log.length === 0 && !closed.includes('sender')) return void teach('first', `Our own mail ends in ${mail.COMPANY.domain}. This one does not. Report it.`);
    if (m.real && game.round === 1 && game.log.length === 1) return void teach('second', 'Look underneath. If all of it fits, deliver it.');
    if (m.file && memory.round <= 2) return void teach('file', 'Lift the file to see what it really is.');
    if (m.qr && memory.round <= 4) return void teach('qr', 'Lift the code to see where it goes.');
    if (m.thief) return;
    ui.words();
  }

  /* ---------- a round ---------- */

  function chip() {
    const n = game.round, open = phase === 'read' || phase === 'point' ? 1 : 0, done = game.log.length, lost = game.lost.length; // open: the sheet on the desk is not decided yet
    ui.chip(n === 'overtime' ? 'Overtime' : ROUNDS[n - 1].name, n === 'overtime' ? many(game.streak, 'right', 'right') : `${Math.max(1, done + open)} of ${done + open + game.waiting}`, lost > 0 && `${many(lost, 'window')} lost`);
    sound.unease(lost);
  }

  function start(n, options = {}) {
    clear();
    game.begin(n, options);
    if (options.clean || n === 'overtime') house.clear();
    minutes = n === 'overtime' ? 1050 : 420 + (n - 1) * 45;
    house.day(n === 'overtime' ? 'late' : n);
    phase = 'title';
    began = performance.now();
    chip();
    const r = ROUNDS[n - 1], newcomer = options.newcomer;
    card = h('div', { class: 'phish-title' }, ...(newcomer
      ? [h('h2', {}, 'You are the last look before the inbox.'), h('p', {}, `${PEOPLE.length} people work at ${mail.COMPANY.name}. Some of the mail for them is bait.`)]
      : n === 'overtime' ? [h('p', {}, 'After hours'), h('h2', {}, 'Overtime'), h('p', {}, 'Everything mixed, and it does not end. One mistake is allowed.')]
        : [h('p', {}, `Round ${n} of ${ROUNDS.length}`), h('h2', {}, r.name), h('p', {}, r.line)]));
    ui.spot.append(card);
    ui.words();
    ui.buttons([]);
    ui.pile(0);
    // The first thing to see is one room, and then how many of them there are.
    if (fresh && !still()) { look(OPENING, 2); house.jump(); look(null, 0, 1.5); } else look(null, 0);
    fresh = false;
    after(0.1, () => ui.tell(card.children)); // not at once: a screen reader speaks what changes, and at the very start all of this is new
    after(0.4 + card.textContent.length / READ, next); // a tap or a key is faster
    sound.round(n === 'overtime' ? 6 : n);
  }

  function next() {
    if (dead) return;
    clearSheet();
    m = game.next();
    if (!m) return finish();
    minutes += 2 + Math.random() * 5;
    phase = 'read';
    sheet = createSheet(m, { person: who(m.to), time: clockTime(minutes), still: still(), on: { lift: lifted, point } });
    ui.spot.append(sheet.el);
    ui.pile(game.waiting);
    ui.claim();
    ui.tag('who', seat.get(m.to), `For ${who(m.to).name}`);
    house.mark(seat.get(m.to));
    sheet.el.tabIndex = -1;
    sheet.el.focus({ preventScroll: true });
    ui.words();
    choose();
    hint();
    chip();
    look(seat.get(m.to), 1);
    after(still() ? 0 : 0.2, () => sound.land());
  }

  const choose = () => ui.buttons([{ label: 'Report', icon: 'report', do: report }, { label: 'Deliver', icon: 'deliver', main: true, do: deliver }], true);

  function lifted() {
    sound.peel();
    memory.lifted = true;
    if (phase === 'read') after(still() ? 0 : 0.45, hint);
  }

  function clearSheet() {
    ui.spot.classList.remove('watch');
    ui.spot.scrollTop = 0;
    sheet?.destroy();
    card?.remove();
    flight?.end();
    sheet = card = flight = null;
  }
  function clear() {
    jobs.clear();
    clearSheet();
    ui.clearTags();
    ui.book(false);
    ui.hand(null);
    house.mark(null);
  }

  /* ---------- deliver ---------- */

  function deliver() {
    if (phase !== 'read') return;
    sheet.settle();
    phase = 'sent';
    began = performance.now();
    rush = false;
    if (away !== null) look(seat.get(m.to), 1);
    const i = seat.get(m.to), r = game.deliver([...sheet.lifted]), letter = m;
    ui.book(false);
    ui.words();
    ui.buttons([]);
    ui.tag('who', null);
    ui.tag('was', null);
    sound.fold(side(i));
    if (!still()) { flight = createFlight(sheet.el, ui.air, () => house.rect(i)); flight.done = arrived; }
    sheet.el.style.visibility = 'hidden'; // it keeps its place, so that the pile below it stays
    if (still()) arrived();

    function arrived() {
      house.read(i);
      sound.arrive(house.plan.windows[i].floor, side(i));
      after(0.45, () => {
        if (letter.real) {
          house.good(i);
          chip();
          sound.good(house.plan.windows[i].floor, side(i));
          ui.tag('was', i, letter.after);
          house.mark(null);
          after(still() ? 1 : 0.5, next);
          return;
        }
        house.mark(null);
        house.click(i);
        sound.click(side(i));
        ui.spot.classList.add('watch'); // the pile steps back, this is about the window
        look(i, 2);
        after(0.55, () => { house.lose(i); sound.lost(side(i)); ui.tag('was', i, letter.after, 'bad'); chip(); });
        // Time to read the note. Beside the sheet it stays, on a narrow screen the sheet comes back in front of it.
        const stays = !r.taken && ui.root.classList.contains('side');
        after(Math.max(still() ? 1.2 : 2.3, stays ? 0 : 0.55 + letter.after.length / READ), () => (r.taken ? taken() : evidence(r)));
      });
    }
  }

  // It was bait and somebody clicked: the same sheet again, opened up, with the places marked.
  function evidence(r) {
    clearSheet();
    phase = 'judged';
    sheet = createSheet(m, { person: who(m.to), time: clockTime(minutes), still: true, on: { lift() {}, point() {} } });
    sheet.openAll();
    sheet.mark(m.tells);
    ui.spot.append(sheet.el);
    sound.land();
    ui.words('That was bait.', m.why, warned ? named() : `From now on, mail from ${first(m.to)} may come from somebody else. At ${TOO_MANY} lost windows the building is theirs.`, 'bad');
    warned = true;
    go(r);
    look(seat.get(m.to), 2);
  }
  const named = () => m.called && `The name for it: ${m.called}.`;
  function go(r) {
    const last = r.over || (game.round !== 'overtime' && !game.waiting);
    const [b] = ui.buttons([{ label: last ? 'See how it went' : 'Next message', icon: 'deliver', main: true, do: onward }]);
    b.focus({ preventScroll: true });
  }
  function onward() {
    if (phase !== 'judged') return;
    phase = 'gone';
    ui.buttons([]);
    ui.words();
    ui.tag('was', null);
    ui.tag('back', null);
    if (still()) return next();
    sheet.el.classList.add('filed');
    sound.file();
    after(0.3, next);
  }

  /* ---------- report ---------- */

  function report() {
    if (phase !== 'read') return;
    sheet.settle();
    phase = 'point';
    sheet.point(true);
    const shut = sheet.closed().length > 0;
    ui.words(null, taught.point ? 'What gives it away?' : `Pick what gives it away.${shut ? ' A part that is still closed has to be lifted first.' : ''}`, null, 'hint');
    taught.point ||= shut;
    ui.buttons([{ label: 'Back', do: back }], true);
    sound.pick();
  }
  function back() {
    if (phase !== 'point') return;
    phase = 'read';
    sheet.point(false);
    ui.hand(null);
    choose();
    hint();
  }

  function point(spot, at) {
    if (phase !== 'point') return;
    phase = 'judged';
    const i = seat.get(m.to), r = game.report(spot, [...sheet.lifted]), pin = sheet.pin(spot, at);
    sheet.point(false);
    ui.hand(null);
    ui.book(false);
    ui.buttons([]);
    ui.words();
    ui.tag('was', null);
    chip();
    sound.pin();
    after(still() ? 0 : 0.34, () => {
      ui.tag('who', null);
      house.mark(null);
      if (m.real) {
        pin.classList.add('false');
        sheet.mark(m.odd ? [m.odd] : [], 'fine');
        sound.wrong();
        ui.tag('was', i, m.cost ?? 'That one never arrived.', 'plain');
        ui.words('That one was real.', m.why, null, 'bad');
        return void go(r);
      }
      pin.classList.add(r.sharp ? 'true' : 'false');
      sheet.mark(m.tells);
      const others = near(i, shuffled(i).slice(0, Math.max(0, (m.copies ?? 1) - 1))), title = r.sharp ? 'Reported.' : 'Reported, though not for that.';
      sound[r.sharp ? 'right' : 'half']();
      if (others.length) {
        ui.words(`${title} Pulled back from 1 inbox.`, m.why, named(), 'good');
        ui.counting(true);
        look(null, 0);
        const box = sheet.el.getBoundingClientRect(), home = ui.root.getBoundingClientRect(), mine = sheet;
        house.pull(others, { x: box.left - home.left + box.width / 2, y: box.top - home.top + box.height / 2 }, (n) => {
          const line = ui.count();
          if (line && phase === 'judged') line.textContent = `${title} Pulled back from ${n + 2} inboxes.`;
          sound.copy(n, others.length, side(others[n]));
        }, () => {
          if (sheet !== mine || phase !== 'judged') return;
          ui.counting(false);
          sound.stack();
          if (!still()) mine.el.animate([{ transform: 'translateY(-4px)' }, { transform: 'translateY(1.5px)', offset: 0.6 }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
        });
      } else ui.words(`${title} It was written for ${first(m.to)} alone.`, m.why, named(), 'good');
      if (r.back) after(still() ? 0 : 0.5, () => { const b = seat.get(r.back); house.restore(b); ui.tag('back', b, 'New password, all sessions closed.', 'good'); sound.back(side(b)); chip(); });
      go(r);
    });
  }
  const shuffled = (not) => PEOPLE.map((p, i) => [Math.random(), i]).filter(([, i]) => i !== not && !game.lost.includes(PEOPLE[i].id)).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  // sorted by how far away they are, so that the windows open in a growing ring
  const near = (i, list) => { const at = house.plan.windows, far = (j) => Math.hypot(at[j].x - at[i].x, at[j].y - at[i].y); return list.sort((a, b) => far(a) - far(b)); };

  /* ---------- ends ---------- */

  function end(el, buttons) {
    clearSheet();
    ui.pile(0);
    ui.words();
    card = el;
    ui.spot.append(card);
    const all = ui.buttons(buttons);
    all[all.length - 1]?.focus({ preventScroll: true });
    ui.tell(el.querySelectorAll('.phish-paper > p, h2, .phish-lines li'));
    phase = 'end';
    look(null, 0);
  }
  // What happened, written on the windows, one after the other as soon as the whole building is in the picture
  function written(sum) {
    ui.clearTags();
    const notes = [...sum.clicked.filter((e) => game.lost.includes(e.m.to)).slice(0, 4).map((e) => [e.m.to, 'fell for it', 'bad end']), ...sum.missed.slice(0, 3).map((e) => [e.m.to, 'is still waiting', 'plain end'])];
    notes.forEach(([id, what, mood], n) => after(still() ? 0 : 0.95 + n * 0.16, () => ui.tag(`note${n}`, seat.get(id), `${first(id)} ${what}`, mood)));
  }

  function finish() {
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'phish', end: 'round', fell_for: game.sum().clicked.length } }));
    const n = game.round;
    house.mark(null);
    memory.save(game.seen());
    if (n === 'overtime') {
      const best = memory.best(game.streak), all = game.sum();
      written(all);
      sound.end(false);
      return end(overtimeCard({ streak: game.streak, best, sum: all, first }), [{ label: 'Once more', main: true, do: () => start('overtime') }]);
    }
    const last = n === ROUNDS.length, sum = game.sum();
    written(sum);
    memory.reached(last ? n : n + 1);
    sound.end(true);
    if (last) end(morningCard({ round: sum, sum: game.sum(game.morning), lost: game.lost.length, facts: [FACTS[n], FACTS.end], first }), [{ label: 'New morning', do: () => start(1, { clean: true }) }, { label: 'Overtime', main: true, do: () => start('overtime') }]);
    else end(roundCard({ n, sum, lost: game.lost.length, facts: [FACTS[n]], first }), [{ label: `Next: ${ROUNDS[n].name.toLowerCase()}`, main: true, do: () => start(n + 1) }]);
  }

  function taken() {
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'phish', end: 'taken' } }));
    phase = 'taken';
    began = performance.now();
    rush = false;
    clearSheet();
    ui.clearTags();
    look(null, 0);
    house.takeover();
    sound.taken();
    after(still() ? 0.4 : 2.6, () => end(takenCard({ sum: game.sum(), first }), [{ label: 'Try this round again', main: true, do: () => start(game.round, { clean: true }) }]));
  }

  const play = {
    start, look,
    get phase() { return phase; },
    get sheet() { return sheet; },
    get message() { return m; },
    get visiting() { return away !== null; },
    get busy() { return phase === 'title' || phase === 'sent' || phase === 'taken'; }, // the game is at work, and there is nothing to decide
    step(dt) {
      const t = rush && phase !== 'title' && play.busy ? dt * 6 : dt;
      if (flight && !flight.step(t)) { const { done } = flight; flight.end(); flight = null; done(); }
      sheet?.step(dt);
      for (const j of [...jobs]) if ((j.t -= t) <= 0) { jobs.delete(j); j.fn(); }
    },
    deliver, report, back, onward,
    // Nobody has to wait: a tap ends the title, and on the way of a sheet to its window it makes the rest go by quickly.
    // The first moment does not count, because some people click everything twice. at: when the finger came down
    skip(at) {
      if (at - began < TWICE) return;
      if (phase === 'title') { jobs.clear(); next(); } else rush = true;
    },
    // the pointer over the building: somebody looks up
    over(i) {
      if (i === hovered) return;
      hovered = i;
      house.look(i);
      ui.tag('look', i === seat.get(m?.to) && phase === 'read' ? null : i, i === null ? '' : `${PEOPLE[i].name}, ${PEOPLE[i].job.toLowerCase()}`, 'quiet');
    },
    // A tap on a window goes close to it, and whoever sits there waves. Another tap goes back.
    visit(i) {
      if (phase === 'idle' || phase === 'title' || phase === 'sent' || phase === 'taken') return;
      const goes = i !== null && i !== away && !(away === null && eye[1] === 2 && eye[0] === i);
      away = goes ? i : null;
      ui.tag('visit', goes ? i : null, goes ? `${PEOPLE[i].name}, ${PEOPLE[i].job.toLowerCase()}` : '', 'quiet');
      if (goes) { ui.tag('look', null); house.look(null); house.look(i); }
      look();
    },
    hint, chip,
    // another building took the place of the one on show: the same light, the same lost windows
    again() {
      if (phase === 'idle') return;
      house.day(game.round === 'overtime' ? 'late' : game.round);
      for (const id of game.lost) house.lose(seat.get(id));
      if (phase === 'read' || phase === 'point') house.mark(seat.get(m.to));
    },
    destroy() {
      // the report at the end of the page has to know about the bait in a round that was left halfway
      const bait = phase === 'end' || phase === 'taken' ? 0 : game.sum().clicked.length;
      if (bait) dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'phish', end: 'left', fell_for: bait } }));
      dead = true; clear();
    },
  };
  return play;
}
