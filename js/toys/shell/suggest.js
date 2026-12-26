// What to offer: how a half-typed word may go on, which chips fit the moment, and what to say
// when somebody types a command that does not exist.
import { flags } from '../../core.js';
import { ME } from '../../me.js';
import { splitForCompletion } from './parse.js';
import { FsError, byName, toText } from './fs.js';
import { closest } from './kit.js';
import { quoted } from './bash.js';
import { MAN, MAN_ALIAS } from './manual.js';
import { quip, quipNames, elsewhere } from './about.js';
import { BUILTINS } from './system.js';

const KEYWORDS = ['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function', 'select', 'time'];
const QUIET = new Set(['[', ':', '.', 'hash', 'trap', 'disown', 'bind', 'complete', 'enable', 'getopts', 'times', 'ulimit', 'dirs', 'typeset', 'readarray']); // work, but are not worth a suggestion
const NAMES = new Set(['which', 'type', 'command', 'builtin', 'sudo', 'xargs', 'time', 'watch', 'exec']); // take the name of a command

/* ---------- Tab ---------- */

// Every command this user can start by name.
export function commandNames(box, s) {
  const all = new Set([...Object.keys(s.aliases), ...Object.keys(s.funcs), ...Object.keys(BUILTINS).filter((k) => !QUIET.has(k)), ...KEYWORDS]);
  for (const dir of String(s.vars.PATH ?? '').split(':')) {
    for (const [k, n] of box.fs.exists(s.user, '/', dir)?.kids ?? []) if (n.type === 'f' && n.run !== 'stub' && !box.commands[k]?.hide && box.fs.can(s.user, n, 1)) all.add(k);
  }
  return [...all].sort(byName);
}

const SPECIAL = /[\s"'\\$&|;<>()`*?[\]#~!{}=]/g;
// How a name has to be typed. What is already there (a quote, a folder) stays as it is.
const written = (name, quote) => (quote === "'" ? name.replace(/'/g, "'\\''") : quote ? name.replace(/["\\$`]/g, '\\$&') : name.replace(SPECIAL, (x, i) => (x === '~' && i ? x : '\\' + x)));

function paths(box, s, word, typed, quote, only) {
  const cut = word.lastIndexOf('/') + 1, base = word.slice(0, cut), name = word.slice(cut), raw = typed.slice(0, typed.lastIndexOf('/') + 1) || (quote && typed[0] === quote ? quote : '');
  const home = /^~([^/]*)\//.exec(base), at = home && !quote ? ((home[1] ? box.users[home[1]]?.home : s.user.home) ?? '') + base.slice(home[0].length - 1) : base || '.';
  let dir;
  try { dir = box.fs.find(s.user, s.cwd, at); box.fs.list(s.user, s.cwd, at); } catch (e) { if (e instanceof FsError) return []; throw e; }
  const out = [];
  for (const [k, n] of [...dir.node.kids].sort((a, b) => byName(a[0], b[0]))) {
    if (!k.startsWith(name) || (k[0] === '.' && name[0] !== '.')) continue;
    const real = n.type === 'l' ? box.fs.exists(s.user, dir.path, k) ?? n : n, folder = real.type === 'd';
    if (only && !folder) continue;
    out.push({ value: raw + written(k, quote) + (folder ? '/' : quote), label: k + (folder ? '/' : ''), open: folder });
  }
  return out;
}

// -> { from, typed, options: [{ value, label, open }] }. open: do not put a space after it.
export function complete(box, s, text) {
  const { words, word, start, quote } = splitForCompletion(text), typed = text.slice(start);
  const names = (list) => list.filter((n) => n.startsWith(word)).map((n) => ({ value: n, label: n }));
  const done = (options) => ({ from: start, typed, options });
  let argv = words, sudo = false;
  while (/^[A-Za-z_]\w*=/.test(argv[0] ?? '')) argv = argv.slice(1);
  if (argv[0] === 'sudo' && argv.length > 1 && !argv[1].startsWith('-')) { argv = argv.slice(1); sudo = true; }
  if (/^\$\w*$/.test(typed)) return done(Object.keys(s.vars).sort(byName).filter((k) => k.startsWith(typed.slice(1))).map((k) => ({ value: '$' + k, label: '$' + k })));
  const last = argv.at(-1), file = (only) => done(paths(box, s, word, typed, quote, only));
  if (last === '<' || last === '>') return file();
  if (!argv.length || (argv.length === 1 && NAMES.has(last) && !word.startsWith('-'))) {
    if (word.includes('/') || quote) return file();
    return done(word ? names(commandNames(box, s)) : []);
  }
  if (word.startsWith('-')) return done([]);
  const n = argv.length;
  switch (argv[0]) {
    case 'cd': case 'pushd': case 'rmdir': return file(true);
    case 'man': case 'help': case 'whatis': case 'apropos': return done(word ? names([...Object.keys(MAN), ...Object.keys(MAN_ALIAS)].sort(byName)) : []);
    case 'su': case 'id': case 'groups': case 'passwd': if (n === 1) return done(names(Object.values(box.users).filter((u) => argv[0] !== 'su' || !/nologin/.test(u.shell)).map((u) => u.name).sort(byName))); break;
    case 'flags': case 'hint': if (n === 1) return done(names(flags.ids)); break;
    case 'submit': return done('OG{'.startsWith(word) ? [{ value: 'OG{', label: 'OG{...}', open: true }] : []);
    case 'systemctl': return done(names(n === 1 ? ['list-units', 'restart', 'start', 'status', 'stop'] : ['cron', 'decoy', 'nginx', 'ssh', 'updates']));
    case 'ping': case 'curl': case 'nmap': case 'ssh': case 'nc': if (!word.includes('/')) return done(word ? names(['localhost']) : []); break;
    case 'export': case 'unset': return done(names(Object.keys(s.vars).sort(byName)));
  }
  if (sudo && argv[0] === 'less' && !word) return done([]);
  return file();
}

/* ---------- chips ---------- */

const CHIPS = {
  start: ['ls', 'cat note.txt', 'resume', 'help', 'flags', 'hint'],
  backup: ['ls /var', "find / -name '*.bak' 2>/dev/null", 'hint', 'resume', 'flags'],
  decode: ['hint', 'man base64', 'cat /etc/passwd', 'resume'],
  su: ['su analyst', 'cat /etc/passwd', 'hint'],
  analyst: ['id', 'ls -la', 'cat todo.txt', 'sudo -l', 'hint'],
  sudo: ['sudo -l', 'man less', 'hint', 'ls notes'],
  root: ['cat /root/flag.txt', 'id', 'ls /root', 'pstree', 'tail /var/log/auth.log', 'hint'],
  submit: ['submit $(cat /root/flag.txt)', 'pstree', 'tail /var/log/auth.log', 'cat /root/why.txt'],
  done: ['flags', 'hint', 'resume', 'contact', 'tail /var/log/auth.log', 'neofetch'],
};

// After `ls`, whatever it listed is the next thing somebody wants to open.
function listed(box, s, argv) {
  if (argv?.[0] !== 'ls' && argv?.[0] !== 'll' && argv?.[0] !== 'la') return [];
  const where = argv.slice(1).find((a) => a[0] !== '-') ?? '.', all = argv.some((a) => /^-\w*a/.test(a)) || argv[0] === 'la';
  const dir = box.fs.exists(s.user, s.cwd, where);
  if (dir?.type !== 'd' || !box.fs.can(s.user, dir, 5)) return [];
  const at = where === '.' ? '' : where.replace(/\/*$/, '/');
  const files = [...dir.kids].filter(([k, n]) => n.type === 'f' && !n.run && !n.bytes && box.fs.can(s.user, n, 4) && (all || k[0] !== '.') && box.fs.size(n) < 20000 && !toText(box.fs.data(n)).includes('\0'));
  if (files.length) return files.sort((a, b) => byName(a[0], b[0])).slice(0, 5).map(([k]) => `cat ${written(at + k)}`);
  return [...dir.kids].filter(([k, n]) => n.type === 'd' && k[0] !== '.' && box.fs.can(s.user, n, 5)).map(([k]) => k).sort(byName).slice(0, 5).map((k) => `ls ${written(at + k)}`);
}

export function chips(box, s) {
  const stage = box.stage(), readable = (path) => { const n = box.fs.exists(s.user, '/', path); return !!n && box.fs.can(s.user, n, 4); };
  // Nothing that would be refused, and no hint before the first try. In a new place the first thing to do is to look around.
  const base = [...(box.lastArgv?.[0] === 'cd' ? ['ls'] : []), ...(CHIPS[stage] ?? CHIPS.sudo)].filter((c) => (!box.fresh || c !== 'hint') && (!c.startsWith('tail ') || readable(c.slice(5))));
  const own = { guest: /^(cat) (note\.txt)/, analyst: /^(cat|ls) (todo|notes)/ }[s.user.name]; // what lies in the home folder is found from anywhere, and su leaves you in the folder of whoever you were
  const usual = !own || s.cwd === s.user.home ? base : base.map((c) => c.replace(own, '$1 ~/$2'));
  const list = [...new Set([...box.offered, ...listed(box, s, box.lastArgv), ...usual])].filter((c) => c !== box.lastLine || c === 'hint').slice(0, 8);
  const out = list.map((label) => ({ label, hot: label === 'hint' && box.stuck > 5 }));
  if (box.touch && box.past.length) out.push({ label: '\u2191', key: true, act: () => box.term.walk(-1) });
  return out;
}

/* ---------- commands that do not exist ---------- */

const ABOUT = [
  [/^(resume|curriculum|experience|work|jobs?|career|bio|skills?|tools|stack|tech)$/i, '`resume` prints mine.'],
  [/^(certs?|certifications?|oscp|btl1|sal1)$/i, '`certs` lists them.'],
  [/^(contact|e?mail|phone|linkedin|reach)$/i, '`contact` has the ways to reach me.'],
  [new RegExp(`^(${ME.name.replace(' ', '|')}|name)$`, 'i'), 'That is my name, not a command. `resume` says more, and `su analyst` asks for a password.'],
  [/^(root|admin|administrator)$/i, 'Not that easily. `hint` if you want a push.'],
  [/^(start|play|begin|go|menu|options|commands|\?|info)$/i, '`help` is the place to start.'],
  [/^(stop|leave|close|bye|logoff)$/i, '`exit` closes the window. So does Escape.'],
  [/^(dir|folder|files?|look|list)$/i, 'Here that is called `ls`.'],
  [/^(open|read|type|show|view)$/i, 'Here that is called cat, as in `cat note.txt`'],
  [/^(del|delete|erase)$/i, 'Here that is called rm. `man rm` first.'],
  [/^(copy|move|rename|md|ren)$/i, 'Those are cp and mv here. `man cp`'],
  [/^(ipconfig)$/i, 'Wrong side of the fence. `ip a`'],
  [/^(systeminfo|ver|winver)$/i, 'Wrong side of the fence. `uname -a`'],
];

// Words of the visitor's for a button. Nothing in them can end it.
const again = (words) => words.map(quoted).join(' ').replace(/`/g, '');

export function unknown(box, name, args, c) {
  if (!c.s.live || !c.tty) return;
  const say = (text) => c.say(text);
  if (/^OG\{.*\}?$/i.test(name)) { say(`That looks like a flag. Hand it in: \`submit ${[name, ...args].join(' ').replace(/[`\x00-\x1f]/g, '')}\``); return; }
  if (/^(https?|mailto):/.test(name)) { say('An address on its own is not a command. `curl localhost` is, and it is the only site this box can reach.'); return; }
  const joke = quip(name);
  if (joke) { say(joke); return; }
  const known = ABOUT.find(([re]) => re.test(name));
  if (known) { say(known[1]); return; }
  if (elsewhere(name)) { c.once('elsewhere', 'A real tool, only not on this box. It was kept small on purpose.'); return; }
  const near = closest(name, [...commandNames(box, c.s).filter((n) => n.length > 1), ...quipNames().filter((n) => n.length > 4)]);
  if (near) { say(`Did you mean \`${again([near, ...args])}\`?`); return; }
  if (args.length > 1 && /^[a-z',.?]+$/i.test(name + args.join(''))) { c.once('english', 'This wants one command at a time, and it is very literal. `help` has a short list.'); return; }
  c.once('unknown', 'Nothing by that name here. `help` has a short list.');
}
