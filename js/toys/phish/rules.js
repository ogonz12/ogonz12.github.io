// The rules, without a page: which message comes next, what a decision does, what a round was worth.
// Nothing in here knows about windows, paper or sound, so it also runs in node.

// The first round teaches to look at the address. A player who never looks at anything else has to get stuck after that,
// so every round brings a few that the address book gets wrong: bait from a right address, and real mail from a stranger. tricky: [baits, real]
export const ROUNDS = [
  { name: 'Look-alikes', line: 'A name is only a label. Look at the address under it.', size: 6, tricky: [0, 0] },
  { name: 'Attachments', line: 'What a file calls itself and what it is can be two things.', size: 7, tricky: [1, 0] },
  { name: 'Nothing to click', line: 'No link and no file. Look at what it asks for.', size: 7, tricky: [2, 1] },
  { name: 'Sign in here', line: 'Some pages are real, and the trap is what you allow there.', size: 8, tricky: [3, 0] },
  { name: 'From the inside', line: 'Right name, right address. The wrong person can still be writing.', size: 8, tricky: [4, 0] },
];
export const TOO_MANY = 4; // with this many lost windows the attacker has the building

// The parts of a message that can be pointed at, and the fields that show there.
export const PARTS = {
  sender: ['from', 'address', 'seen'],
  subject: ['subject'],
  text: ['text'],
  link: ['button', 'link'],
  file: ['file', 'really'],
  qr: ['qr'],
  path: ['reply', 'note'],
};
// What can be lifted, in the order of the sheet.
export const liftable = (m) => ['sender', m.link && 'link', m.file && 'file', m.qr && 'qr', 'path'].filter(Boolean);
export const field = (m, name) => (name === 'reply' || name === 'note' ? m.path[name] : m[name]) ?? '';

// A text in its sentences. A dot inside a number or an address does not end one.
export const sentences = (text) => text.match(/.+?[.?!…]+["”)]*(?=\s|$)\s*|.+$/g) ?? [];

// What the address book alone would say: does the address belong to us, or to somebody we know?
export const familiar = (address, domains) => { const d = address.split('@')[1]; return domains.some((k) => d === k || d.endsWith(`.${k}`)); };

// Does a pin here sit on something that gives the message away? line: which sentence of the text
export function hits(m, { part, line = 0 }) {
  if (m.real) return false;
  return m.tells.some(([name, words]) => {
    if (!PARTS[part].includes(name)) return false;
    if (name !== 'text') return true;
    const all = sentences(m.text), from = all.slice(0, line).join('').length, at = m.text.indexOf(words);
    return at < from + all[line].length && at + words.length > from;
  });
}

const shuffle = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// seen: ids from earlier visits, they come last. random: replaceable, so that a test can repeat a game.
// domains: ours, and those in the address book
export function createGame({ mail, people, inside, domains, seen = [], random = Math.random }) {
  const byId = new Map(people.map((p) => [p.id, p]));
  const tricky = (m) => m.real !== familiar(m.address, domains);
  // How mail from a colleague looks. A stolen mailbox writes from the very same place, so it has to say the very same words.
  const usual = mail.find((m) => m.real && people.some((p) => p.address === m.address)).path;
  const old = new Set(seen), used = new Set(), templates = [];
  const lost = new Map(); // person → how many more messages until the thief writes in that name
  const morning = [];     // every decision so far
  let round = 0, plan = [], log = [], now = null, calm = 0, strikes = 0, streak = 0;

  const free = (m) => {
    if (used.has(m.id) || lost.has(m.to)) return false;
    const colleague = people.find((p) => p.address === m.address);
    return !colleague || !lost.has(colleague.id); // mail from a lost window comes from INSIDE only
  };

  // Takes count messages out of a pool, as evenly over the three grades as it has them. traps: so many of them have to be tricky
  function take(pool, count, grades, traps = 0) {
    const left = shuffle(pool.filter(free), random), out = [];
    for (let i = 0; i < count && left.length; i++) {
      const want = grades[i % grades.length], need = out.filter(tricky).length < traps;
      const score = (m) => Math.abs(m.hard - want) + (old.has(m.id) ? 1.5 : 0) + (out.some((x) => x.to === m.to) ? 4 : 0) - (need && tricky(m) ? 9 : 0);
      const m = left.reduce((a, b) => (score(b) < score(a) ? b : a));
      left.splice(left.indexOf(m), 1);
      used.add(m.id);
      out.push(m);
    }
    return out;
  }

  function lay(n, newcomer) {
    const { size, tricky: traps } = ROUNDS[n - 1], mixed = n === 1 ? 0 : n < 4 ? 1 : 2; // old tricks come back
    const baits = size % 2 && random() < 0.5 ? (size + 1) / 2 : Math.floor(size / 2);
    const first = [], rest = [];
    for (const real of [false, true]) {
      const count = real ? size - baits : baits, extra = real ? mixed >> 1 : mixed - (mixed >> 1);
      const own = mail.filter((m) => m.round === n && m.real === real), before = mail.filter((m) => m.round < n && m.real === real);
      // the very first message of a newcomer is one where the address gives it away
      first.push(...take(own.filter((m) => !newcomer || real || m.tells.some((t) => t[0] === 'address')), 1, [0]));
      const mine = take(own, count - 1 - extra, [1, 2, 0], traps[+real]), more = traps[+real] - mine.filter(tricky).length;
      const from = more > 0 && !before.some((m) => free(m) && tricky(m)) ? own : before;
      rest.push(...mine, ...take(from, extra, [2, 1], more));
    }
    // easy ones first, and never more than three of a kind in a row
    for (let go = 0; go < 40; go++) {
      const start = newcomer || random() < 0.5 ? first : [...first].reverse();
      plan = [...start, ...rest.map((m) => [m.hard + random() * (1.6 + go * 0.1), m]).sort((x, y) => x[0] - y[0]).map((x) => x[1])];
      if (!plan.some((m, i) => i > 2 && plan.slice(i - 3, i).every((x) => x.real === m.real))) break;
    }
  }

  // Overtime never ends, so messages come back once all of them have been seen.
  function deal() {
    const want = plan.streak >= 2 ? !plan.kind : random() < 0.5;
    let pool = mail.filter((m) => m.real === want && free(m));
    if (!pool.length) { for (const m of mail) if (m.id !== now?.id) used.delete(m.id); pool = mail.filter((m) => m.real === want && free(m)); }
    const [m] = take(pool, 1, [Math.min(2, Math.floor(log.length / 5 + random()))]);
    plan.streak = plan.kind === want ? plan.streak + 1 : 1;
    plan.kind = want;
    return m;
  }

  // A message in the name of somebody whose window is lost. Everything about it is right, except what it asks for.
  function fromInside() {
    const due = [...lost].filter(([, wait]) => wait <= 0).sort((a, b) => a[1] - b[1])[0];
    if (!due || calm < 1) return null;
    if (!templates.length) templates.push(...shuffle(inside, random));
    const thief = byId.get(due[0]), recent = new Set(log.slice(-3).map((e) => e.m.to));
    const others = people.filter((p) => !lost.has(p.id) && !recent.has(p.id)), to = others[Math.floor(random() * others.length)];
    const names = { name: thief.name, first: thief.name.split(' ')[0], job: thief.job, to: to.name.split(' ')[0] };
    const fill = (v) => (typeof v === 'string' ? v.replace(/\{(name|first|job|to)\}/g, (_, k) => names[k]) : Array.isArray(v) ? v.map(fill) : v);
    const m = Object.fromEntries(Object.entries(templates.pop()).map(([k, v]) => [k, fill(v)]));
    const n = [...thief.id].reduce((a, c) => a * 7 + c.charCodeAt(0), 3);
    lost.set(thief.id, 3);
    return {
      round: 5, hard: 1, real: false, called: 'account takeover', path: usual,
      ...m, id: `${m.id}:${thief.id}`, thief: thief.id, to: to.id, from: thief.name, address: thief.address,
      seen: mail.find((x) => x.address === thief.address)?.seen ?? `${40 + (n % 560)} messages since ${2016 + (n % 8)}.`,
    };
  }

  function decided(entry) {
    log.push(entry);
    morning.push(entry);
    for (const [id, wait] of lost) lost.set(id, wait - 1);
    calm = entry.m.thief ? 0 : calm + 1;
    streak = entry.right ? streak + 1 : streak;
    if (!entry.right) strikes++;
    return { ...entry, taken: lost.size >= TOO_MANY, over: round === 'overtime' && strikes > 1 };
  }

  const game = {
    get round() { return round; },
    get lost() { return [...lost.keys()]; },
    get streak() { return streak; },
    get strikes() { return strikes; },
    get waiting() { return round === 'overtime' ? 3 : plan.length; }, // sheets still on the pile
    get log() { return log; },
    get morning() { return morning; },

    // n: 1 to 5, or 'overtime'. clean: all windows back, for a second try
    begin(n, { newcomer = false, clean = false } = {}) {
      if (clean) for (const { id } of [...log.map((e) => e.m), ...plan]) { used.delete(id); old.add(id); } // may come again, but last
      if (clean || n === 'overtime') lost.clear();
      round = n;
      log = [];
      now = null;
      calm = strikes = streak = 0;
      if (n === 'overtime') { plan = []; plan.streak = 0; plan.kind = null; } else lay(n, newcomer);
    },
    next() {
      now = null;
      if (round === 'overtime') now = strikes > 1 ? null : fromInside() ?? deal();
      else if (plan.length) now = fromInside() ?? planned();
      return now;
    },
    // lifted: the parts that were looked under
    deliver(lifted = []) {
      const m = now, closed = liftable(m).filter((p) => !lifted.includes(p));
      if (!m.real) lost.set(m.to, 2);
      return decided({ m, did: 'deliver', right: m.real, sharp: m.real, closed, lost: m.real ? null : m.to, back: null });
    },
    report(spot, lifted = []) {
      const m = now, sharp = hits(m, spot), closed = liftable(m).filter((p) => !lifted.includes(p));
      const back = m.thief && lost.delete(m.thief) ? m.thief : null;
      return decided({ m, did: 'report', right: !m.real, sharp, spot, closed, lost: null, back });
    },
    sum: (list = log) => ({
      all: list.length,
      right: list.filter((e) => e.right).length,
      clicked: list.filter((e) => e.did === 'deliver' && !e.right),
      missed: list.filter((e) => e.did === 'report' && !e.right),
      blunt: list.filter((e) => e.did === 'report' && e.right && !e.sharp).length, // right, but for the wrong reason
      back: list.filter((e) => e.back).length,
      unread: list.filter((e) => e.did === 'deliver').reduce((n, e) => n + e.closed.length, 0),
      baits: best(list),
    }),
    seen: () => [...new Set([...seen.filter((id) => !used.has(id)), ...used])],
  };

  // The planned message may be for somebody, or from somebody, whose window is lost by now. Then another one of its kind takes its place.
  function planned() {
    while (plan.length) {
      const m = plan.shift();
      used.delete(m.id);
      const fine = free(m);
      used.add(m.id);
      if (fine) return m;
      const [other] = take(mail.filter((x) => x.real === m.real && x.round <= round), 1, [m.hard], +tricky(m));
      if (other) return other;
    }
    return null;
  }

  // Three baits worth another look: the ones that worked first, then those with the wrong pin, then the hardest.
  function best(list) {
    const worth = (e) => (e.did === 'deliver' ? 10 : e.sharp ? 0 : 5) + e.m.hard;
    return list.filter((e) => !e.m.real).sort((a, b) => worth(b) - worth(a)).slice(0, 3);
  }

  return game;
}
