// The commands that are about him and about the game, and a few small programs.
import { toText, later } from './kit.js';
import { sheet, voice, wrapText, flagSVG, HOIST, rich } from './view.js';
import { h, flags } from '../../core.js';
import { ME } from '../../me.js';

const EMAIL = ME.mail, LINKEDIN = ME.linkedin;
const mail = `[${EMAIL}](mailto:${EMAIL})`, linkedin = `[${LINKEDIN}](https://www.${LINKEDIN})`;

/* ---------- résumé ---------- */

const resumeData = () => ME;
const resumeText = () => {
  const r = resumeData();
  let out = `${r.name}\n${r.under.join('\n')}\n${EMAIL}\n${LINKEDIN}\n`;
  for (const [title, jobs] of r.parts) {
    out += `\n${title}\n${'-'.repeat(title.length)}\n`;
    for (const [when, what, where, lines] of jobs) out += (when ? `${what}, ${when}\n` : wrapText(what, 76).join('\n') + '\n') + (where ? where + '\n' : '') + lines.map((l) => wrapText('- ' + l, 76, '  ').join('\n') + '\n').join('') + (when ? '\n' : '');
  }
  return out.replace(/\n{3,}/g, '\n\n');
};
async function* resume(c) {
  const r = resumeData();
  const node = h('div', { class: 'paper' },
    h('div', { class: 'paper-top' }, h('strong', {}, r.name), r.under.map((l) => h('span', {}, l)), h('span', {}, rich(mail)), h('span', {}, rich(linkedin))),
    r.parts.map(([title, jobs]) => h('section', {}, h('h3', {}, title), jobs.map(([when, what, where, lines]) => h('div', { class: 'job' },
      h('span', { class: 'when' }, when), h('div', {}, h('strong', {}, what), where && h('span', { class: 'where' }, where), lines.length > 0 && h('ul', {}, lines.map((l) => h('li', {}, l)))))))));
  yield { node, text: resumeText() };
  if (c.tty) c.say('`certs` and `contact` have the rest. The full site is behind this window.');
  return 0;
}

async function* certs(c) {
  yield sheet([
    ['OSCP and OSCP+', 'OffSec Certified Professional, OffSec. One exam earned both.'],
    ['PJPT', 'Practical Junior Penetration Tester, TCM Security'],
    ['BTL1', 'Blue Team Level 1, Security Blue Team'],
    ['SAL1', 'Security Analyst Level 1, TryHackMe'],
    ['Security+', 'CompTIA'],
    ['Network+', 'CompTIA'],
    ['A+', 'CompTIA'],
    ['CC', 'Certified in Cybersecurity, ISC2'],
  ], { cls: 'tight' });
  if (c.tty) c.say('The ones at the top are about breaking in, the two after them about noticing. The rest is what both sides need to know. The coins on the site turn over, by the way.');
  return 0;
}

async function* contact(c) {
  yield sheet([
    ['Email', mail],
    ['LinkedIn', linkedin],
    ['Where', ME.where],
    ['Speaks', ME.speaks],
  ], { cls: 'tight' });
  if (flags.found().length === flags.total && c.tty) c.say(allClearLine());
  return 0;
}

/* ---------- help ---------- */

async function* help(c) {
  if (c.args[0]) return yield* c.box.command('man')({ ...c, name: 'man' });
  yield sheet([
    ['About me', '`resume`, `certs` and `contact`.'],
    ['Break in', 'You are guest. The goal is root, in three steps. Look around with `ls`, read things with `cat note.txt`, and ask for a `hint` whenever you want one.'],
    ['Flags', 'Five are hidden: four on the website, one on this box. `flags` keeps score.'],
    ['Shell', 'Pipes, quotes, redirects, loops and functions work the way they do in bash. `man ls` explains a command, and `compgen -c | column` lists them all.'],
    ['Keys', c.box.touch ? 'Tap a suggestion to run it.' : 'Tab completes, the up arrow repeats, Ctrl+R searches what you typed before, Ctrl+C\u00a0stops.'],
  ], { cls: 'prose' });
  return 0;
}

/* ---------- hints: a nudge, a push, the answer ---------- */

export const STEPS = {
  start: [
    'Look around first. `ls` shows what is in this folder.',
    'Somebody left you a note. `cat note.txt`',
  ],
  backup: [
    'The note talks about a job that copies a config every night. Copies have to end up somewhere.',
    'On Linux, backups usually live under /var. `ls -l /var/backups`',
    'Read the copy: `cat /var/backups/backup.conf.bak`',
  ],
  decode: [
    'The last line of that file says it is encrypted. The equals sign at the end says something else.',
    'That is base64. It turns bytes into letters, and anybody can turn them back. `man base64`',
    '`echo {leak} | base64 -d`',
  ],
  su: [
    'A password, and a user name a few lines above it. Try being that person.',
    'su means switch user. `su analyst`, then the password you just read. Nothing shows while you type it.',
  ],
  analyst: [
    'New person, new permissions. Ask the system what this one is allowed to do.',
    '`sudo -l` lists what you may run as root.',
  ],
  sudo: [
    'One program, as root, with no password. It only shows text. Or so I thought.',
    '`man less`, and read it to the end.',
    'Start it exactly as the list says: `sudo less /var/log/backup.log`. Once inside, type !sh and press Enter.',
  ],
  pager: [
    'less has commands of its own. Press h to read them.',
    'Look for the one that starts with an exclamation mark. This less is running as root.',
    'Type !sh and press Enter.',
  ],
  root: [
    'You are root. Whatever is worth taking is in /root. `ls /root`',
    '`cat /root/flag.txt`',
  ],
  submit: [
    'You have read the flag. Hand it in: `submit {flag}`',
  ],
};
export const FLAG_HINTS = {
  __proto__: null,
  source: [
    'Read the page the way a browser does.',
    'On a computer: right click, then View page source. Look for a comment.',
    'Search the page source for OG and an opening brace.',
  ],
  console: [
    'Look where developers look.',
    'Press F12 and open the tab called Console. I left a message there.',
  ],
  lens: [
    'On the first screen, look at the rooftops through the glass.',
    'Go back to the city at the top of the site and drag the lens slowly along the roofs.',
  ],
  coin: [
    'One of the coins took a day and a night to earn. Turn it over: the ring speaks hex.',
    'It is the one marked OSCP. Turn it over, copy the letters and numbers around the edge and bring them here. This is how you read them: `echo 4f 47 7b | xxd -r -p`',
  ],
  root: ['Own this box.'],
};

async function* hint(c) {
  const { box } = c, want = c.args[0]?.toLowerCase();
  if (want && !FLAG_HINTS[want] && want !== 'more') { c.err(`hint: ${c.args[0]}: no such flag. Try source, console, lens, coin or root\n`); return 1; }
  let list, key;
  if (want && FLAG_HINTS[want] && want !== 'root') { key = 'flag:' + want; list = FLAG_HINTS[want]; } else {
    key = box.stage();
    if (key === 'done') {
      const next = HOIST.find((f) => !flags.found().includes(f.id));
      if (!next) { c.say('Nothing left to find. ' + allClearLine()); return 0; }
      c.say(`This box is done. The next flag is called ${next.id}, and it is out on the website.`);
      key = 'flag:' + next.id;
      list = FLAG_HINTS[next.id];
    } else list = STEPS[key];
  }
  const n = box.nextHint(key, list.length);
  const text = list[n].replace('{leak}', box.leak).replace('{flag}', box.flagText());
  if (c.tty) for (const [, cmd] of text.matchAll(/`([^`]+)`/g)) box.offer(cmd);
  yield* sayText(c, text);
  if (n < list.length - 1) c.say('Still stuck? `hint` again.', { quiet: true });
  return 0;
}
// Voice on the screen, plain text in a pipe.
async function* sayText(c, markup) { if (c.tty) c.say(markup); else yield voice(markup).text; }

/* ---------- flags ---------- */

export const allClearLine = () => ('Put OG{all_clear} in the subject line when you write to me and I will know you did it. [Write to me](mailto:' + EMAIL + '?subject=OG%7Ball_clear%7D)');

async function* flagsCmd(c) {
  const got = flags.found(), arg = c.args[0];
  if (arg === 'reset') {
    c.box.resetFlags();
    c.say('All five are hidden again.');
    return 0;
  }
  if (arg && !FLAG_HINTS[arg]) { c.err(`flags: ${arg}: no such flag\n`); return 1; }
  const list = arg ? HOIST.filter((f) => f.id === arg) : HOIST;
  const rows = list.map(({ id }) => {
    const found = got.includes(id), text = found ? 'Found.' : FLAG_HINTS[id][0];
    return { id, found, text };
  });
  const node = h('div', { class: 'tracker' }, rows.map((r) => h('div', { class: r.found ? 'slot found' : 'slot' }, flagSVG(r.id, r.found), h('span', { class: 'id' }, r.id), h('span', { class: 'what' }, r.text))));
  yield { node, text: rows.map((r) => `${r.found ? '[x]' : '[ ]'} ${r.id.padEnd(9)}${r.text}\n`).join('') };
  if (!c.tty) return 0;
  if (got.length === flags.total) c.say(allClearLine());
  else if (arg) c.say(got.includes(arg) ? 'That one is flying already.' : `\`hint ${arg}\` says more.`);
  else c.say(`${got.length} of 5. When you find one, hand it in: submit OG{...}`);
  return 0;
}

const CHEERS = {
  source: 'You read the source. Old habit, good habit.',
  console: 'You open the console on other people\'s websites. Same here.',
  lens: 'You looked closer. That is most of the job.',
  coin: 'You turned over a coin and read hex off the edge. Nobody made you do that. I like it.',
  root: 'The box is yours. Please leave it the way you found it.',
};
async function* submit(c) {
  const text = c.args.join(' ').trim();
  if (!text) { c.err('submit: usage: submit OG{...}\n'); c.say('Paste a flag after it, braces included. `flags` shows which ones are missing.'); return 2; }
  const r = flags.submit(text);
  if (!r.ok) {
    c.err('submit: that is not one of mine\n');
    c.say(/^og\{.*\}$/i.test(text) ? 'Right shape, wrong words. Spelling and capitals count.' : 'They all look like OG{something}.');
    return 1;
  }
  if (r.already) { c.say('You already have that one. It still counts as one.'); return 0; }
  c.box.hoisted(r.id);
  yield { node: h('div', { class: 'win' }, flagSVG(r.id, true, 'new'), h('span', { class: 'id' }, r.id), h('span', { class: 'what' }, `${r.count} of 5`)), text: `${r.id} ${r.count}/5\n` };
  c.say(CHEERS[r.id]);
  if (r.id === 'root') await c.box.otherSide();
  if (r.count === flags.total) await c.box.allClear(c);
  return 0;
}

/* ---------- small programs ---------- */

// The message of the day, one further at every login.
export const SAYINGS = [
  'If it happens on one endpoint, it is a clue. If it happens on all of them, it is an update.',
  'Look at the parent process. It is always the parents.',
  'The quietest server is either very well run or not sending logs.',
  'Every suspicious file is called invoice.',
  'A scheduled task called Updater rarely updates anything.',
  'The alert you close without reading is the one you end up reading about.',
  'It was the VPN. It is the VPN nine times. Read the tenth one.',
  'Nobody types that fast.',
  'An intruder who deletes logs has just told you when to start looking.',
  'Write the report so that the person who pays for the lights understands it.',
];

// The program behind port 23. Good for a look with strings.
async function* decoy(c) {
  c.err('decoy: port 23 is already in use\n');
  c.once('decoyrun', 'It is running, and it is a decoy. `systemctl status decoy`');
  return 1;
}

async function* mailCmd(c) {
  const p = `/var/mail/${c.s.user.name}`;
  if (!c.fs.exists(c.s.user, '/', p)) { yield `No mail for ${c.s.user.name}\n`; return 1; }
  yield toText(c.fs.read(c.s.user, '/', p));
  if (c.s.user.name === 'guest') c.say('Count what is wrong: SPF failed, the sender is a stranger, there is a deadline, and the link has nothing to do with this box. Four out of four. Tell somebody, then delete it.');
  return 0;
}

// Tools people try out of habit, or for a laugh. One dry line each.
const QUIPS = {
  sl: 'The other way round: `ls`.',
  cmatrix: 'Not installed. This site has a rule about green rain.',
  hack: 'It does not work like in the movies. It starts with `ls`.',
  exploit: 'There is nothing to run. You only have to read. `ls`',
  msfconsole: 'This box is too small for that. Bring a smaller hammer: `find / -perm -4000 2>/dev/null`',
  linpeas: 'Eleven thousand lines of color to tell you one thing. `hint` says it in one.',
  pspy64: 'Nothing runs here while you watch. The jobs wait until 3:00 AM.',
  bloodhound: 'There is no domain here. It is one box and its stairs.',
  mimikatz: 'Wrong operating system. Right attitude.',
  hydra: 'No need to guess. Somebody wrote the password down.',
  john: 'The hashes are in `/etc/shadow`, and only root may read that. The password itself is closer.',
  gobuster: 'There are three pages. One of them lists what you are not supposed to look at: `curl localhost/robots.txt`',
  sqlmap: 'There is no database. There was never a budget for one.',
  wireshark: 'There is no traffic to look at. There is no cable.',
  emacs: 'This box has 512 MB of memory. Be reasonable.',
  nano: 'Not installed. There is `vim`, if you are feeling brave.',
  perl: 'Not installed. `python3` is, a small one.',
  pkexec: 'Not installed. The only door of that kind here is `sudo`, and it has a list.',
  mkfifo: 'Half of a very well known one-liner. The other half needs a network cable.',
  scp: 'There is nowhere to copy it to. This box has no network cable.',
  strace: 'Not installed. `file` and `strings` are.',
  useradd: 'Not installed. `/etc/passwd` is only a text file, though, and root may write to it.',
  visudo: 'Not installed. What it edits is `/etc/sudoers`, and only root may open that.',
  setfacl: 'Not installed. Plain permissions are all there is here: `ls -l`',
  lsof: 'Not installed. `ss -ltnp` shows who listens, and `ps aux` who runs.',
  iptables: 'No cable, no packets, nothing to filter.',
  openssl: 'Not installed. `base64` and `sha256sum` are.',
  bc: 'Not installed. The shell can count: `echo $((6 * 7))`',
  dd: 'Not installed. `head -c` and `cp` do most of what it does.',
  dpkg: 'This box was put together by hand. There is no list of packages.',
  tmux: 'One window is enough for today.',
  git: 'Nothing here is under version control, which explains a few things.',
  docker: 'It works on my machine. This is my machine.',
  make: 'Nothing to build things with on this box, and that is on purpose. Every tool that is missing is one an intruder has to bring along.',
  hello: 'Hello. `help` is a good place to start.',
  please: 'Politeness is appreciated and changes nothing.',
  thanks: 'You are welcome.',
  secret: 'If I told you, it would be a hint. `hint`',
};
const alike = (of) => Object.fromEntries(Object.entries(of).flatMap(([to, names]) => names.split(' ').map((n) => [n, to])));
const QUIP_NAMES = { hi: 'hello', hey: 'hello', gcc: 'make', cc: 'make', cmake: 'make', 'linpeas.sh': 'linpeas', pspy: 'pspy64', msfvenom: 'msfconsole', metasploit: 'msfconsole', crackmapexec: 'bloodhound', netexec: 'bloodhound', nxc: 'bloodhound', 'impacket-secretsdump': 'bloodhound', 'secretsdump.py': 'bloodhound', 'bloodhound-python': 'bloodhound', certipy: 'bloodhound', 'evil-winrm': 'mimikatz', powershell: 'mimikatz', pwsh: 'mimikatz', ffuf: 'gobuster', feroxbuster: 'gobuster', nikto: 'gobuster', dirb: 'gobuster', tcpdump: 'wireshark', tshark: 'wireshark', burpsuite: 'sqlmap', screen: 'tmux',
  ...alike({ john: 'hashcat unshadow', perl: 'ruby php lua node', pkexec: 'doas', mkfifo: 'mknod', scp: 'sftp rsync ftp tftp socat ssh-copy-id smbclient', strace: 'ltrace gdb objdump readelf ldd nm binwalk', setfacl: 'getfacl chattr lsattr setcap', useradd: 'adduser usermod userdel groupadd chpasswd vipw', lsof: 'fuser pidof', iptables: 'nft ufw', bc: 'dc', dpkg: 'dpkg-query apt-cache rpm yum dnf snap pacman brew' }) };
// Real tools that a full machine has and this one does not. No joke, and no guess at what was meant either.
const ELSEWHERE = new Set('at batch arp ausearch auditctl busybox bzip2 cal capsh chroot chkrootkit cpio ed fdisk flock getent hostnamectl install iostat jq last logger lsmod make mesg mysql newusers nsenter openssl pmap psql rkhunter route run-parts script setsid sqlite3 ssh-add ssh-agent ssh-keygen stdbuf sync sysctl timedatectl unshare unzip vmstat wall write xz yara zip'.split(' '));
export const elsewhere = (name) => ELSEWHERE.has(name);
export const quip = (name) => QUIPS[QUIP_NAMES[name] ?? name];
export const quipNames = () => [...Object.keys(QUIPS), ...Object.keys(QUIP_NAMES)];

const python = later(() => import('./python.js'), 'python');
async function* apt(c) {
  if (c.s.user.uid !== 0) { c.err('E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?\n'); return 100; }
  c.err('E: Unable to fetch some archives, maybe run apt-get update or try with --fix-missing?\n');
  c.say('No cable, no packages. 14 of them have been waiting for a while.');
  return 100;
}
export async function* stub(c) { c.err(`${c.name}: Permission denied\n`); return 1; }
async function* clear(c) { c.term.clear(); return 0; }
async function* watch(c) { c.err('watch: nothing changes here. That is the good news.\n'); return 1; }

export const ABOUT = {
  resume: { run: resume, script: true, text: resumeText, read: true }, cv: { run: resume, script: true, hide: true, read: true }, certs: { run: certs, script: true, read: true }, contact: { run: contact, script: true, read: true },
  help: { run: help, script: true, read: true }, hint: { run: hint, script: true }, flags: { run: flagsCmd, script: true, read: true }, submit: { run: submit, script: true },
  decoy: { run: decoy, dir: '/usr/local/bin', strings: ['listen', 'accept', 'syslog', 'login: ', 'Password: ', 'Login incorrect', 'TODO: never let anybody in', 'If you are reading this with strings, we would get along.'] },
  mail: { run: mailCmd }, python3: { run: python }, python: { run: python, hide: true },
  apt: { run: apt }, 'apt-get': { run: apt, hide: true }, clear: { run: clear }, reset: { run: clear, hide: true }, watch: { run: watch, hide: true },
};
// People may well type these. They work the same and stay out of the listings.
export const SYNONYMS = { cv: 'resume', quit: 'exit', cls: 'clear', hints: 'hint', flag: 'flags', email: 'contact', linkedin: 'contact', about: 'resume' };
