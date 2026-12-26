// Turns the notes into sentences: lines in, [{ part, text, evidence, t, weight }] out.
// evidence: the places in `lines` that prove the sentence, and what has none is not said. weight: how telling it is, among the
// things that happened. There is no page and no clock in here, so a test can feed it any visit. The kinds of
// lines are listed in js/notes.js, js/report/see.js and wherever the page dispatches a 'note'.

import { TOYS } from '../toys/index.js';
import { num, many, times, list, span } from './words.js';

export const PARTS = {
  summary: '', happened: 'What happened', seen: 'What this page could see without asking', verdict: 'Verdict',
  todo: 'What to do', where: 'Where these notes are', status: '',
};

const GAMES = Object.fromEntries(TOYS.map(({ id, name }) => [id, id === 'shell' ? `the ${name}` : name]));
const PLACES = { city: 'the city', about: 'the first few words', 'two-sides': 'the two sides of an attack', queue: 'the alerts', history: 'the jobs', coins: 'the certifications', labs: 'the lab machines', play: 'the games' };
const SEARCH = /^(google\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|startpage\.com|kagi\.com|search\.\w+\.com)$/;
const PHONE_APPS = { 'com.linkedin.android': 'LinkedIn', 'com.google.android.gm': 'Gmail', 'com.google.android.googlequicksearchbox': 'Google', 'com.slack': 'Slack' };
// A place where they stayed longest is not news if something that happened there is told anyway.
const THERE = { city: ['city'], 'two-sides': ['sides'], queue: ['queue'], history: ['gate', 'work', 'resume'], coins: ['coins'], labs: ['labs', 'path'], play: ['games', ...Object.keys(GAMES)] };
const DEVICES = { macOS: 'a Mac', iPhone: 'an iPhone', iPad: 'an iPad', ChromeOS: 'a Chromebook' };
const LOCK = { Windows: 'On Windows that is the Windows key and L', macOS: 'On a Mac that is Control, Command and Q', ChromeOS: 'On a Chromebook that is Search and L', Linux: 'On most Linux desktops that is Super and L' };

// The alerts of the queue: what a false alarm really was, and what to remember about a threat that got through.
const HARMLESS = { travel: 'It was the company VPN.', encoded: 'It was their own management tool.', task: 'It was a browser update.', lsass: 'It was their own security agent.', rename: 'It was somebody in finance, tidying up.' };
const LESSONS = {
  rule: 'If the invoices ever go quiet in your mailbox, look for an inbox rule you did not make.',
  oauth: 'Look at which apps may read your email, and remove the ones you do not know. A new password does not stop them.',
  word: 'If Word ever opens PowerShell on a real computer, take that computer off the network and leave it switched on. Then call whoever looks after your security.',
  wmi: 'If a front desk laptop ever gives orders to a server, take both off the network first and ask questions second.',
  remote: 'If somebody calls about a problem with your computer and wants to see your screen, hang up and call your own IT.',
};

export function write(lines, count = {}) {
  if (!lines.length) return [];
  const at = {};
  lines.forEach((l, i) => { (at[l.kind] ??= []).push(i); });
  const all = (kind, ok) => (at[kind] || []).filter((i) => !ok || ok(lines[i].data));
  const d = (i) => lines[i]?.data ?? {}, t = (i) => lines[i].t;
  const out = [], end = lines.length - 1;
  const say = (part, text, evidence, when, weight = 0) => {
    const proof = [...new Set(evidence)].filter((i) => i >= 0 && i <= end).sort((a, b) => a - b);
    if (proof.length) out.push({ part, text, evidence: proof, t: t(when ?? proof[0]), weight });
  };

  /* ---------- the visit in numbers ---------- */

  const [open = 0] = all('page.open'), [asleep] = all('tab.hidden', (x) => x.to === 'background');
  const [woke] = asleep === undefined ? [] : all('tab.visible');
  const began = woke === undefined ? t(open) : t(woke); // opened in a background tab: the visit starts when it is looked at
  const trips = all('tab.visible').filter((i) => i !== woke), away = trips.reduce((s, i) => s + d(i).seconds_away, 0) * 1000;
  const [here] = all('section.enter', (x) => x.name === 'report'), arrived = here ?? end;
  const stay = Math.max(1000, t(end) - began - away), trip = Math.max(1000, t(arrived) - began);
  const calls = all('queue.call'), turns = all('coin.turn'), tosses = all('coin.toss'), played = all('game.open'), found = all('city.found');
  const caught = all('work.catch'), changed = all('input.change'), clicks = [...all('click'), ...all('link.open'), ...all('mail.open')];
  const labs = [...all('labs.open'), ...all('labs.all'), ...all('labs.hop'), ...all('labs.caught')], sides = all('sides.turn'), read = all('resume.open');
  const used = [found, calls, [...turns, ...tosses], played, [...caught, ...changed], labs, sides].filter((a) => a.length).length;
  const idle = !used && !clicks.length && !read.length && !all('pointer.down', (x) => x.by === 'mouse').length && !['key.down', 'text.copy', 'pointer.menu', 'flag.found', 'mail.copy'].some((k) => at[k]);
  const fast = trip < 30000 && used < 2, fingers = all('pointer.down', (x) => x.by === 'touch');

  const [plan] = all('city.count'), windows = d(plan).windows?.toLocaleString('en-US');
  const red = !found.length && plan !== undefined; // the wrong window in the city is still talking to somebody
  const city = all('section.enter', (x) => x.name === 'city');

  /* ---------- in one sentence ---------- */

  const gist = fast && idle ? `You went from the top of the page to this report in ${span(trip)}.`
    : idle ? `You came down the page in ${span(stay)} and ${fingers.length ? 'tapped on' : 'touched'} nothing.`
      : used > 3 ? `You looked around for ${span(stay)}, tried nearly everything and broke nothing.`
        : `You looked around for ${span(stay)} and broke nothing.`;
  say('summary', gist + (red ? ' One window in the city is still red.' : found.length > 1 ? ' The bad windows in the city are dealt with.' : found.length ? ' The one bad window in the city is dealt with.' : ''), [open, ...found, ...(red ? [plan] : []), arrived], arrived);

  /* ---------- what happened: how they came, and then the most telling things ---------- */

  const { from = 'none', by } = d(open), host = from.replace(/^(www|m|l|lm|out)\./, '');
  say('happened', by === 'reload' ? 'You reloaded the page. The notes start over when you do that.'
    : by === 'back_forward' ? 'You came back through the history of your browser. The old notes were already gone.'
      : from === 'none' ? 'You arrived with no return address. That is normal for a link in an email or a PDF.'
        : from === 'this_site' ? 'You came from another page on this site.'
          : PHONE_APPS[from] ? `You came from the ${PHONE_APPS[from]} app. Your browser volunteered that.`
            : SEARCH.test(host) ? `You came from ${host}. What you searched for stayed there.`
              : `You came from ${host === 'lnkd.in' ? 'linkedin.com' : host}. Your browser volunteered that.`, [open], open);

  const told = []; // group: no two sentences about the same thing
  const maybe = (weight, group, text, evidence, when = evidence[0]) => { if (evidence.length) told.push({ weight, group, text, evidence, when }); };

  if (woke !== undefined) maybe(60, 'tab', `You opened this page in the background and looked at it ${span(t(woke) - t(open))} later. It waited.`, [asleep, woke], woke);

  // Whoever did not find the red window in the city can still press it at the end of the page. That is no hunt: nobody timed it.
  const hunted = found.filter((i) => d(i).at !== 'the_end');
  if (hunted.length) {
    const [i] = hunted, { secs = (t(i) - began) / 1000, wrong = 0, shown } = d(i), took = span(secs * 1000);
    maybe(shown ? 62 : 86, 'city', shown ? `You asked me to show you the wrong window in the city.${windows ? ` With ${windows} of them that is fair.` : ''}`
      : hunted.length > 1 ? `You found ${num(hunted.length)} wrong windows in the city, the first one in ${took}.`
        : `You found the one wrong window${windows ? ` out of ${windows}` : ' in the city'} in ${took}${wrong ? `, after ${many(wrong, 'wrong guess', 'wrong guesses')}` : ''}.`, hunted);
  } else maybe(84, 'city', 'You closed the red window at the very end of the page. It had been talking the whole time.', found);

  if (sides.length) maybe(46, 'sides', 'You turned a break-in around to see the other side of it.', sides);

  const missed = calls.filter((i) => d(i).was === 'threat' && d(i).said !== 'threat'), alarms = calls.filter((i) => d(i).was !== 'threat' && d(i).said === 'threat');
  if (calls.length) {
    const n = calls.length, left = 5 - n, title = (i) => `“${d(i).title.replace(/\.$/, '')}”`;
    const did = left > 0 ? `You answered ${num(n)} of the five alerts` : `You cleared ${many(n, 'alert')}`;
    const rest = left > 0 ? ` The other ${left > 1 ? `${num(left)} are` : 'one is'} still waiting.` : '';
    if (missed.length === 1) maybe(90, 'queue', `${did} and let ${title(missed[0])} through.`, [missed[0], ...calls], calls[n - 1]);
    else if (missed.length) maybe(90, 'queue', `${did} and let ${num(missed.length)} threats through, ${title(missed[0])} among them.`, [...missed, ...calls], calls[n - 1]);
    else if (alarms.length === 1) maybe(87, 'queue', `${did} and raised the alarm for ${title(alarms[0]).replace('”', '.”')} ${HARMLESS[d(alarms[0]).alert] ?? 'It was harmless.'}`, [alarms[0], ...calls], calls[n - 1]);
    else if (alarms.length) maybe(87, 'queue', `${did} and stopped ${num(alarms.length)} harmless ones. Better that than the reverse.`, [...alarms, ...calls], calls[n - 1]);
    else if (left > 0) maybe(64, 'queue', `${did}${n > 1 ? `, ${n > 2 ? 'all' : 'both'} of them right` : ' and got it right'}.${rest}`, calls, calls[n - 1]);
    else maybe(92, 'queue', `${did} and got every one of them right. Good eyes.`, calls, calls[n - 1]);
  }

  if (caught.length > 2) maybe(68, 'gate', `You slid the gate through the stream of events and lifted out ${num(caught.length)} bad ones.`, caught);
  const locked = changed.filter((i) => d(i).value === 'wss');
  if (locked.length) maybe(50, 'work', 'You encrypted the watch. The next table heard nothing useful after that.', locked);
  const shop = changed.filter((i) => d(i).value === 'shop');
  if (shop.length) maybe(40, 'work', 'You switched the laptop to shop talk.', shop);

  const several = (what) => new Set(what.map((i) => d(i).coin)).size > 1;
  if (turns.length > 1) maybe(turns.length > 4 ? 74 : 58, 'coins', several(turns) ? `You turned my certifications over ${times(turns.length)}. They still have two sides.` : `You turned a coin ${times(turns.length)}. It still has two sides.`, turns);
  else if (turns.length) maybe(36, 'coins', 'You turned a coin over to read the back.', turns);
  const oscp = tosses.filter((i) => d(i).coin === 'oscp');
  if (oscp.length) maybe(76, 'coins', `You tossed my OSCP in the air ${times(oscp.length)}. It has been through worse.`, oscp);
  else if (tosses.length) maybe(72, 'coins', `You tossed ${several(tosses) ? 'my certifications' : 'a certification'} in the air ${times(tosses.length)}. ${several(tosses) ? 'They are' : 'It is'} made of metal, so no harm done.`, tosses);

  const [every] = all('labs.all'), stops = all('labs.caught'), hops = all('labs.hop', (x) => +x.to === 4);
  if (every !== undefined) maybe(75, 'labs', 'You pressed one button and had all 200 lab machines open. It took me longer.', [every]);
  else if (all('labs.open').length) maybe(52, 'labs', `You opened lab machines by the dozen, with ${many(all('labs.open').length, 'click')}. It took me longer.`, all('labs.open'));
  if (stops.length) maybe(77, 'path', `You caught the attacker at hop ${num(+d(stops.at(-1)).hop)} of four.${+d(stops.at(-1)).hop < 4 ? ' The domain stayed shut.' : ' Late, but caught.'}`, stops, stops.at(-1));
  else if (hops.length) maybe(54, 'path', 'You walked the attacker all the way to the domain controller, and let it happen.', hops);

  const ends = (game, ...how) => all('game.result', (x) => x.game === game && (!how.length || how.includes(x.end)));
  const kinds = [...new Set(played.map((i) => d(i).game))].filter((g) => GAMES[g]);
  if (kinds.length === TOYS.length) maybe(89, 'games', `You played all ${num(TOYS.length)} games.`, kinds.map((g) => played.find((i) => d(i).game === g)), played.at(-1));

  const rounds = ends('phish', 'round', 'left'), taken = ends('phish', 'taken'), bait = rounds.filter((i) => d(i).fell_for), bites = bait.reduce((s, i) => s + d(i).fell_for, 0);
  if (taken.length) maybe(80, 'phish', rounds.some((i) => i > taken.at(-1)) ? 'You lost the whole building in Phish and went back in. That is the right instinct.' : 'You let so much bait through that the attacker got the whole building. It was a game.', [...taken, ...rounds.filter((i) => i > taken.at(-1))]);
  else if (bites) maybe(80, 'phish', `You let ${many(bites, 'piece')} of bait through, and somebody fell for ${bites === 1 ? 'it' : bites === 2 ? 'both' : 'all of them'}.`, bait);
  else maybe(80, 'phish', `You finished ${rounds.length === 1 ? 'a round' : `${num(rounds.length)} rounds`} of Phish and let no bait through.`, rounds);

  const tried = ends('brute'), broken = ends('brute', 'broken'), tries = tried.length;
  if (tries > 1) maybe(82, 'brute', broken.length ? `You gave Brute Force ${num(tries)} passwords. It broke ${broken.length < tries ? num(broken.length) : tries > 2 ? 'all' : 'both'} of them. They are not in these notes.` : `You gave Brute Force ${num(tries)} passwords and it could not break ${tries > 2 ? 'any' : 'either'} of them. They are not in these notes.`, tried, tried.at(-1));
  else maybe(82, 'brute', broken.length ? `You made up a password and the machine broke it in ${span(d(broken[0]).secs * 1000)}. It is not in these notes.` : 'You made up a password that the machine could not break. It is not in these notes.', tried);

  const [root] = ends('shell', 'root');
  if (root !== undefined) maybe(95, 'shell', 'You became root on a small computer that was there for exactly that.', [root]);
  for (const g of kinds) {
    if (ends(g).length) continue;
    const i = played.find((k) => d(k).game === g), shut = all('game.close', (x) => x.game === g).find((k) => k > i) ?? end;
    maybe(44, g, t(shut) - t(i) < 40000 ? `You opened ${GAMES[g]} and left again after ${span(t(shut) - t(i))}.` : `You spent ${span(t(shut) - t(i))} with ${GAMES[g]}.`, [i, shut]);
  }

  const flags = all('flag.found');
  if (flags.length) {
    const total = d(flags.at(-1)).count;
    maybe(total === 5 ? 96 : 73, 'flags', total === 5 ? 'You found all five hidden flags. There is no sixth. I checked.' : `You found ${num(total)} of the five hidden flags.`, flags, flags.at(-1));
  }

  const looked = read.map((i) => (all('resume.close').find((k) => k > i) ?? end)), reading = read.reduce((s, i, k) => s + t(looked[k]) - t(i), 0);
  if (read.length) maybe(reading > 20000 ? 79 : 64, 'resume', reading > 20000 ? `You had the résumé open for ${span(reading)}. It is one page, so that is thorough.` : reading < 6000 ? `You opened the résumé for ${span(reading)}. It is still there.` : 'You opened the résumé.', [...read, ...looked], read[0]);
  if (all('mail.copy').length) maybe(81, 'mail', 'You copied my email address. I will only know if you use it.', all('mail.copy'));
  else if (all('mail.open').length) maybe(81, 'mail', 'You clicked on my email address. The rest is between you and your mail program.', all('mail.open'));
  const linked = all('link.open', (x) => /linkedin/.test(x.to));
  if (linked.length) maybe(65, 'linkedin', 'You opened my LinkedIn page.', linked);

  const pairs = trips.flatMap((i) => [all('tab.hidden').filter((k) => k < i).at(-1), i]).filter((i) => i !== undefined);
  if (trips.length > 3) maybe(83, 'tab', `You left this tab ${times(trips.length)} and came back ${times(trips.length)}. I will take that.`, pairs);
  else if (trips.length > 1) maybe(70, 'tab', `You left this tab ${times(trips.length)}, for ${span(away)} in all.${away > 60000 ? ' I hope you locked the screen.' : ''}`, pairs);
  else if (trips.length) maybe(away > 60000 ? 77 : 34, 'tab', away > 3600000 ? `You left this tab for ${span(away)} and came back. It kept your place.` : away > 60000 ? `You left this tab for ${span(away)}. I hope you locked the screen.` : `You left this tab for ${span(away)}.`, pairs);

  if (all('pointer.menu').length) maybe(56, 'menu', 'You opened the right-click menu. The source is readable on purpose, so help yourself.', all('pointer.menu'));
  if (all('text.copy').length) maybe(55, 'copy', 'You copied some text. The page did not look at what.', all('text.copy'));
  if (count['key.down'] > 40) maybe(48, 'keys', `You pressed ${num(count['key.down'])} keys. The page counted them and did not write down which.`, all('key.down'));

  // where they stayed longest, without the time they were away, had the résumé on top or were in a game that was opened from there
  const stays = {}, enters = all('section.enter'), over = [...trips.map((i) => [t(i) - d(i).seconds_away * 1000, t(i)]), ...read.map((i, k) => [t(i), t(looked[k])])];
  const games = played.map((i) => [t(i), t(all('game.close').find((k) => k > i) ?? end)]);
  enters.forEach((i, k) => {
    const { name } = d(i), next = enters[k + 1] ?? end, s = (stays[name] ??= { ms: 0, lines: [] });
    let from = t(i);
    for (const [a, b] of [...over, ...(name === 'play' ? [] : games)].sort((x, y) => x[0] - y[0])) { s.ms += Math.max(0, Math.min(a, t(next)) - from); from = Math.max(from, b); }
    s.ms += Math.max(0, t(next) - from);
    s.lines.push(i, next);
  });
  const [longest] = Object.entries(stays).filter(([name]) => PLACES[name]).sort((a, b) => b[1].ms - a[1].ms);
  if (longest?.[1].ms > 15000) maybe(42, 'stay', `You stayed longest with ${PLACES[longest[0]]}: ${span(longest[1].ms)}.`, longest[1].lines);
  // the length of the way, if there is little else to tell
  const [down] = all('scroll').sort((a, b) => d(b).y - d(a).y);
  if (told.length < 3 && d(down).y > 4000) maybe(30, 'scroll', `You got ${num(d(down).y)} pixels down the page. On paper that would be ${num(Math.round(d(down).y / 96 / 12))} feet.`, [down]);

  const best = told.sort((a, b) => b.weight - a.weight).filter((x, i, a) => a.findIndex((y) => y.group === x.group) === i).slice(0, 5);
  const news = best.filter((x) => x.group !== 'stay' || !best.some((y) => THERE[longest[0]]?.includes(y.group)));
  for (const x of news.sort((a, b) => t(a.when) - t(b.when))) say('happened', x.text, x.evidence, x.when, x.weight);

  /* ---------- what a page sees without asking ---------- */

  const [agent] = all('client.agent', (x) => x.browser), clients = Object.keys(at).filter((k) => k.startsWith('client.') && k !== 'client.permission').flatMap((k) => at[k]);
  const { browser, system, app } = d(agent), [hand] = all('client.pointer'), [driver] = all('client.driver');
  const device = DEVICES[system] ?? system, name = `${browser} on ${device}`, proof = [...all('client.agent'), ...(driver === undefined ? [] : [driver])];
  const iPad = system === 'macOS' && d(hand).touch_points > 1; // it calls itself a Mac, the touch screen gives it away
  if (agent !== undefined) {
    say('seen', app ? `Your browser says it is the one inside the ${app} app${system === 'unknown' ? '' : `, on ${device}`}. A browser can say anything, so I would check.`
      : browser === 'unknown' ? (system === 'unknown' ? 'Your browser would not say what it is. I respect that.' : `Your browser would not say what it is, only that it runs on ${device}. I respect that.`)
        : driver !== undefined ? `Your browser says it is ${system === 'unknown' ? browser : name}, and that a script is driving it. At least it is honest.`
          : iPad ? `Your browser says it is ${name}, and that it has a touch screen. My guess is an iPad.`
            : `Your browser says it is ${system === 'unknown' ? browser : name}. A browser can say anything, so I would check.`, iPad ? [...proof, hand] : proof);
  }

  const facts = [], shown = [], [screen] = all('client.screen'), [zone] = all('client.clock', (x) => x.zone), [tongues] = all('client.languages', (x) => x.list), [cores] = all('client.processors');
  const fact = (i, text) => { if (i !== undefined) { facts.push(text(d(i))); shown.push(i); } };
  fact(screen, (x) => `your screen is ${x.width} by ${x.height}`); // as the browser tells it: not the real pixels of a sharp screen
  fact(zone, (x) => `your time zone is ${x.zone.split('/').pop().replaceAll('_', ' ')}`);
  fact(tongues, (x) => { const names = languages(x.list); return names.length > 1 ? `your languages are ${list(names)}` : `your language is ${names[0]}`; });
  fact(cores, (x) => `you have ${many(x.count, 'processor')}`);
  if (facts.length) say('seen', `${agent === undefined ? 'Your browser says' : browser === 'unknown' ? 'It did say' : 'It also says'} that ${facts.length > 2 ? `${facts.slice(0, -1).join(', ')}, and ${facts.at(-1)}` : list(facts)}.`, shown);

  const [battery] = all('client.battery'), [private_] = all('client.privacy'), [dark] = all('client.prefers', (x) => x.scheme === 'dark'), charge = d(battery);
  if (battery !== undefined) say('seen', `The battery is at ${charge.percent} percent${charge.charging ? ' and charging' : ''}. Yes, a website can see that.`, [battery]);
  else if (private_ !== undefined) say('seen', 'It asks every website not to sell your data. That one is easy: the notes stay in this tab.', [private_]);
  else if (dark !== undefined) say('seen', 'It even mentioned that you like your screens dark.', [dark]);

  say('seen', 'None of that needed your permission. Every website can have it, and together it can be enough to recognize a browser again without a cookie.', [...clients, ...all('page.cookies')]);
  const allowed = all('client.permission');
  say('seen', `It could not see your name, your files or your other tabs.${allowed.length ? ' It never asked for your location, your camera or your microphone.' : trips.length ? ' When you left, all it saw was that you were gone.' : ''}`, allowed.length ? [...allowed, ...all('tab.hidden')] : trips.length ? pairs : clients);

  /* ---------- verdict ---------- */

  const [level, why, because] = driver !== undefined ? ['low', 'Your browser says a script is driving it. If so, my regards to whoever wrote it.', [driver]]
    : turns.length > 1 ? ['high', 'Bots do not spin coins.', turns]
      : tosses.length ? ['high', 'Bots do not toss coins.', tosses]
        : root !== undefined ? ['high', 'You broke into one computer, with permission. That is the whole difference.', [root]]
          : missed.length ? ['high', `An attacker would have recognized ${missed.length > 1 ? 'those alerts' : 'that alert'}.`, missed]
            : calls.length > 4 ? ['high', 'You stopped every threat I gave you. Attackers rarely do.', calls]
              : caught.length > 2 ? ['high', 'An attacker would have let those events through.', caught]
                : played.length ? ['high', 'Malware does not stop to play a game.', played]
                  : trips.length > 2 ? ['high', 'Bots do not get distracted.', pairs]
                    : reading > 20000 ? ['high', `Bots read résumés too, but not for ${span(reading)}.`, [...read, ...looked]]
                      : fast ? ['medium', 'You came through so fast that I looked twice.', [open, arrived]]
                        : fingers.length ? ['high', 'Bots do not scroll with a thumb.', fingers]
                          : idle ? ['high', 'You clicked on nothing. I wish everybody did that with their email.', [open, arrived]]
                            : ['high', 'A bot would have been done in a second.', [open, arrived]];
  say('verdict', `${red ? 'You are benign' : 'Benign'}. Confidence: ${level}. ${why}${red ? ' The red window is another matter.' : ''}`, red ? [...because, plan] : because, because[0]);

  /* ---------- what to do: at most one thing ---------- */

  if (charge.percent <= 20 && !charge.charging) say('todo', `Plug in the charger.${red ? '' : ' That is the most urgent thing on this page.'}`, [battery]);
  else if (missed.length && LESSONS[d(missed[0]).alert]) say('todo', LESSONS[d(missed[0]).alert], [missed[0]]);
  else if (trips.some((i) => d(i).seconds_away > 60) && LOCK[system] && !iPad) say('todo', `Lock the screen when you get up. ${LOCK[system]}.`, [...pairs, agent]);
  else if (broken.length) say('todo', 'Let a password manager make up your passwords. It is better at it than people are.', broken);
  else if (bait.length || taken.length) say('todo', 'When an email is in a hurry, take your time.', [...bait, ...taken]);
  else if (red) say('todo', `${d(hand).by === 'finger' ? 'Tap' : 'Click on'} that window. Everything else can stay as it is.`, [plan]);
  else say('todo', 'Nothing. Most alerts end this way, and somebody still has to look.', [open, end]);

  /* ---------- where the notes are ---------- */

  say('where', 'In the memory of this tab. Close it and they are gone. Nobody else gets to read them, and that includes me.', [...all('page.storage'), ...all('page.cookies'), ...(at['page.storage'] || at['page.cookies'] ? [] : [open])]);
  const asked = all('net.request'), tally = {};
  for (const i of asked) tally[d(i).to] = (tally[d(i).to] || 0) + 1;
  const [own] = Object.keys(tally).sort((a, b) => tally[b] - tally[a]), others = asked.filter((i) => d(i).to !== own), policy = all('page.policy');
  if (asked.length) {
    say('where', `${policy.length ? 'The security policy of this page only lets it talk to the server it came from. The page is made of' : 'This page is made of'} ${many(tally[own], 'file')} from ${policy.length ? 'that' : 'its own'} server, and none of these notes went back.${others.length ? ` ${others.length > 1 ? `${num(others.length).replace(/^./, (c) => c.toUpperCase())} requests` : 'One request'} went elsewhere. The page may not do that, so ask your browser extensions.` : ''}`, [...policy, ...others, ...asked]);
    say('where', 'Whoever runs that server sees your IP address and which files you asked for. That is true of every website you open.', asked);
  }
  const [kept] = all('page.storage', (x) => x.kept > 0);
  if (kept !== undefined) say('where', 'Your scores and flags from the games stay in this browser, so you can continue another day. They are not sent either.', [kept]);

  /* ---------- the last line ---------- */

  say('status', red ? 'Status: one thing still open. The red window in the city is still talking to somebody.' : 'Status: closed.', red ? [...city.slice(0, 1), plan] : [...found.slice(-1), end], end);
  return out;
}

// 'en-US,es' -> ['English', 'Spanish']
function languages(text) {
  const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
  const known = [...new Set(text.split(',').map((x) => { try { return names.of(x.split('-')[0]); } catch { return ''; } }))].filter(Boolean);
  return known.length ? known.slice(0, 3) : [text];
}
