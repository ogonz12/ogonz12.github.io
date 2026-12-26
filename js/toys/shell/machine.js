// The box: it ties the disk, the commands, the shell and the terminal together, runs what is
// typed, stops what would never end, and remembers how far the visitor has come.
import { store, flags, coarse, reduced } from '../../core.js';
import { FS, FsError, toText } from './fs.js';
import { Bash, BashError, Incomplete, Exit, Interrupt, Unwind, session, historyExpand } from './bash.js';
import { parse } from './parse.js';
import { USERS, GROUPS, LEAKED, HOST, SYSTEM_NAME, KERNEL, rootFlag, lastNight, REPAIR, fillDisk } from './disk.js';
import { ansi, strftime, clock } from './kit.js';
import { FILES } from './files.js';
import { TEXT } from './text.js';
import { BYTES } from './bytes.js';
import { PACK } from './pack.js';
import { SMALL } from './small.js';
import { SYSTEM, BUILTINS } from './system.js';
import { ABOUT, SYNONYMS, STEPS, SAYINGS, allClearLine, stub } from './about.js';
import { SCREENS } from './screens.js';
import { MAN, MAN_ALIAS } from './manual.js';
import { voice, sheet, lights } from './view.js';
import { Term } from './term.js';
import { Ink } from './ink.js';
import { complete, chips, unknown } from './suggest.js';

export const COMMANDS = { ...FILES, ...TEXT, ...BYTES, ...PACK, ...SMALL, ...SYSTEM, ...ABOUT, ...SCREENS };

// What --version says, for whoever checks that before anything else.
const VERSIONS = { __proto__: null };
for (const [what, names] of Object.entries({
  '# (GNU coreutils) 9.7': 'arch basename base32 base64 cat chgrp chmod chown comm cp cut date df dir dirname du env expand expr factor fold groups head id join ln ls md5sum mkdir mktemp mv nice nl nohup nproc od paste printenv pwd readlink realpath rm rmdir seq sha1sum sha256sum sha512sum shuf sleep sort split stat stty tac tail tee timeout touch tr truncate tty uname unexpand uniq unlink users wc who whoami yes',
  'grep (GNU grep) 3.11': 'grep egrep fgrep', '# (gzip) 1.13': 'gunzip zcat', '# (GNU findutils) 4.10.0': 'find xargs', '# (GNU diffutils) 3.10': 'diff cmp', '# from procps-ng 4.0.4': 'free pgrep pkill ps top uptime w watch', '# from util-linux 2.41': 'column dmesg last lsblk lscpu mount rev su umount whereis',
  'GNU bash, version 5.2.37(1)-release (x86_64-pc-linux-gnu)': 'bash', 'sed (GNU sed) 4.9': 'sed', 'tar (GNU tar) 1.35': 'tar', 'gzip 1.13': 'gzip', 'curl 8.14.1 (x86_64-pc-linux-gnu)': 'curl', 'GNU Wget 1.25.0 built on linux-gnu.': 'wget', 'file-5.46': 'file', 'systemd 257 (257.7-1)': 'systemctl journalctl', 'man 2.13.1': 'man',
})) for (const name of names.split(' ')) VERSIONS[name] = what.replace('#', name);

/* ---------- limits: nothing runs forever, nothing fills the page ---------- */

const SLICE = 12; // ms of work before the page gets a turn
const LIMIT = { lines: 5000, size: 400000, busy: 15000, idle: 300000, jobs: 8, deep: 5, shells: 16 };
const WHY = {
  lines: 'Stopped after 5,000 lines. Nobody was going to read them.',
  busy: 'Stopped after fifteen seconds. It was not going anywhere.',
  idle: 'Stopped after five minutes of waiting. That is long enough.',
};

// One command line at work, or one job in the background.
class Run {
  constructor() { this.ac = new AbortController(); this.sig = this.ac.signal; this.lines = 0; this.size = 0; this.busy = 0; this.idle = 0; this.lap = performance.now(); this.why = null; }
  stop(why = null) { if (!this.sig.aborted) { this.why = why; this.ac.abort(); } }
  check() { if (this.sig.aborted) throw new Interrupt(); }
  // Counts what is printed. False once there has been enough.
  count(text) {
    this.size += text.length;
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) this.lines++;
    if (this.lines > LIMIT.lines || this.size > LIMIT.size) this.stop(WHY.lines);
    return !this.sig.aborted;
  }
  // Lets the page draw and listen now and then, and notices Ctrl+C.
  async breathe() {
    this.check();
    const now = performance.now();
    if (now - this.lap < SLICE) return;
    this.busy += Math.min(SLICE * 4, now - this.lap);
    if (this.busy > LIMIT.busy) this.stop(WHY.busy);
    await turn();
    this.lap = performance.now();
    this.check();
  }
  // Waits for a promise. Ctrl+C ends the waiting.
  until(promise) {
    return new Promise((ok, no) => {
      const stop = () => no(new Interrupt());
      if (this.sig.aborted) { stop(); return; }
      this.sig.addEventListener('abort', stop, { once: true });
      Promise.resolve(promise).then(ok, no).finally(() => { this.sig.removeEventListener('abort', stop); this.lap = performance.now(); });
    });
  }
  sleep(ms) {
    const left = LIMIT.idle - this.idle;
    this.idle += ms;
    let timer;
    return this.until(new Promise((ok) => { timer = setTimeout(ms > left ? () => this.stop(WHY.idle) : ok, Math.min(ms, left)); })).finally(() => clearTimeout(timer));
  }
}
// One turn of the event loop. A message is quicker than a timer, which browsers slow down.
const channel = new MessageChannel(), waiting = [];
channel.port1.onmessage = () => waiting.shift()?.();
const turn = () => new Promise((ok) => { waiting.push(ok); channel.port2.postMessage(0); });

// The browser ran out of room, for example on a thousand brackets inside each other.
const tooBig = (e) => e instanceof RangeError || e.name === 'InternalError';

/* ---------- the prompt ---------- */

const PATH = '/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/usr/sbin';
const PS1 = (root) => `\\[\\e[1;${root ? 31 : 33}m\\]\\u@\\h\\[\\e[0m\\]:\\[\\e[1;36m\\]\\w\\[\\e[0m\\]\\$ `;
const STAMP = '%b %e %I:%M:%S %p';

function promptText(ps1, s, past) {
  const home = s.vars.HOME ?? s.user.home, d = new Date();
  const dir = s.cwd === home ? '~' : s.cwd.startsWith(home + '/') && home !== '/' ? '~' + s.cwd.slice(home.length) : s.cwd;
  const map = { u: s.user.name, h: HOST, H: HOST, w: dir, W: dir === '~' || dir === '/' ? dir : dir.split('/').pop(), $: s.user.uid ? '$' : '#', n: '\n', r: '', a: '', e: '\x1b', '[': '', ']': '', '\\': '\\', s: s.shell, v: '5.2', V: '5.2.37', '!': past.length + 1, '#': past.length + 1, j: 0, l: 'pts/0', t: strftime('%I:%M:%S', d), T: strftime('%I:%M:%S', d), '@': clock(d), A: strftime('%I:%M', d), d: strftime('%a %b %d', d) };
  return ps1.replace(/\\(0?[0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\([\s\S])/g, (all, k) => map[k] ?? all).slice(0, 400);
}

/* ---------- the machine ---------- */

export class Machine {
  // host: { close(), changed(), show(what, detail) }. What it can show: go, list, read, write and shut (with a path),
  // log, root, flag (with its name) and clear.
  constructor(host) {
    this.host = host;
    this.commands = COMMANDS;
    this.users = USERS;
    this.uids = Object.values(USERS).map((u) => ({ id: u.uid, name: u.name }));
    this.gids = Object.entries(GROUPS).map(([name, id]) => ({ id, name }));
    this.man = { ...MAN, ...Object.fromEntries(Object.entries(MAN_ALIAS).map(([a, b]) => [a, MAN[b]])) };
    this.touch = coarse();
    this.leak = LEAKED;
    this.past = [].concat(store.get('tower:past', [])).filter((l) => typeof l === 'string').slice(-300);
    this.typed = { guest: [...this.past], analyst: [], root: [] }; // what each of them finds in ~/.bash_history
    this.said = new Set();
    this.hints = {};
    this.seen = {}; // what the visitor has read and done, with the time
    this.visits = 0;
    this.saying = Math.floor(Date.now() / 864e5); // which sentence /etc/motd has, one further at every login
    this.noise = 0; // lines that this visitor has left in a log
    this.hush = false; // looking around on the visitor's behalf: nobody opened anything
    this.fresh = true; // nobody has typed anything yet
    this.stuck = 0; // commands since the story last moved
    this.offered = []; // what the last hint named or the last find found: the next thing to tap
    this.sessions = [];
    this.running = [];
    this.lines = [];
    this.build(Date.now(), Date.now() - 4.2 * 864e5);
    this.term = new Term({
      past: this.past,
      prompt: () => this.prompt(),
      chips: (mode) => this.chips(mode),
      complete: (text) => (this.current() ? this.quietly(() => complete(this, this.current(), text)) : { from: text.length, typed: '', options: [] }),
      interrupt: () => { if (this.hurry) { this.hurry(); return true; } const run = this.running.at(-1); run?.stop(); return !!run; },
      forget: () => this.forget(),
      cancelled: () => { this.lines = []; this.current().status = 130; },
    });
  }

  // A fresh disk. Also after a reboot, and after rm -rf.
  build(began, boot) {
    this.began = began;
    this.boot = boot;
    this.auth = this.oldLog(began);
    this.jobs = [];
    this.ended = new Map(); // pid -> exit status, for `wait`
    this.sudoOk = false;
    this.pids = 2231;
    this.fs = new FS();
    fillDisk(this.fs, { commands: COMMANDS, now: began, authLog: () => this.auth, past: (who) => (this.typed[who] ?? []).map((l) => l + '\n').join(''), motd: () => `${HOST}. ${SAYINGS[this.saying % SAYINGS.length]}\n` });
    this.fs.tell = (what, path, user) => this.sees(what, path, user);
    this.sh = new Bash({
      name: HOST, fs: this.fs, users: USERS, pid: (s) => (s.pid ??= this.nextPid()), builtin: (n) => this.builtin(n), command: (n) => this.command(n),
      unknown: (name, args, c) => unknown(this, name, args, c), background: (...a) => this.background(...a), lent: (n, user) => this.lent(n, user),
    });
  }
  builtin(name) { return Object.hasOwn(BUILTINS, name) ? BUILTINS[name] : Object.hasOwn(SYNONYMS, name) ? this.builtin(SYNONYMS[name]) ?? COMMANDS[SYNONYMS[name]].run : null; }
  command(name) {
    const cmd = COMMANDS[name] ?? { run: stub }, box = this;
    // --help works for everything, with the first line of the manual page. --version too.
    return async function* (c) {
      if (c.args.length === 1 && c.args[0] === '--version' && VERSIONS[c.name]) { yield VERSIONS[c.name] + '\n'; return 0; }
      if (c.args.length === 1 && c.args[0] === '--help' && Object.hasOwn(box.man, c.name)) { const [synopsis, what] = box.man[c.name]; yield `Usage: ${synopsis.replaceAll(' | ', '\n   or: ')}\n${what[0].toUpperCase()}${what.slice(1)}.\n\nMore in the manual: man ${c.name}\n`; return 0; }
      return yield* cmd.run(c);
    };
  }

  // A program with the set-uid bit runs as its owner. The ones the box came with ask for a password themselves.
  lent(n, user) { return n.mode & 0o4000 && n.uid !== user.uid && !COMMANDS[n.run]?.suid ? Object.values(USERS).find((u) => u.uid === n.uid) ?? null : null; }
  quietly(fn) { this.hush = true; try { return fn(); } finally { this.hush = false; } }

  /* ---------- people ---------- */

  nameOf(uid) { return this.uids.find((u) => u.id === uid)?.name ?? String(uid); }
  groupOf(gid) { return this.gids.find((g) => g.id === gid)?.name ?? String(gid); }
  current() { return this.sessions.at(-1); }
  get root() { return this.current()?.user.uid === 0; }
  // guest, analyst, root: who became whom, for the title bar.
  people() { return this.sessions.map((s) => s.user.name).filter((n, i, all) => n !== all[i - 1]); }

  // A session for somebody, as login, su, ssh or sudo set it up. cmd: how they got in.
  loginSession(user, { cwd = user.home, login = false, cmd = null } = {}) {
    const vars = { __proto__: null, HOME: user.home, USER: user.name, LOGNAME: user.name, SHELL: user.shell, PATH, LANG: 'C.UTF-8', TERM: 'xterm-256color', SHLVL: '1' };
    const by = this.current();
    if (cmd?.startsWith('sudo ')) Object.assign(vars, { SUDO_USER: by.user.name, SUDO_UID: String(by.user.uid), SUDO_GID: String(by.user.gid), SUDO_COMMAND: cmd.slice(5) });
    const exported = new Set([...Object.keys(vars), 'PWD']);
    vars.PS1 = this.sign(user);
    return session(user, cwd, { vars, exported, login, up: by ?? null, by: cmd, byPid: cmd ? this.nextPid() : 0 });
  }
  sign(user) { return PS1(user.uid === 0); }
  nextPid() { return (this.pids += 1 + Math.floor(Math.random() * 2)); }

  // Who started whom, from the first shell to the one in front of the visitor.
  chain() {
    const out = [];
    for (let x = this.current(); x; x = x.up) {
      if (x.program) out.unshift({ user: x.user.name, pid: x.pid, cmd: x.program });
      else if (x.live) out.unshift({ user: x.user.name, pid: x.pid, cmd: (x.login ? '-' : '') + x.shell });
      if (x.by) out.unshift({ user: /^ssh /.test(x.by) ? x.up.user.name : 'root', pid: x.byPid, cmd: x.by });
    }
    return out;
  }

  /* ---------- running ---------- */

  context(s, run) {
    const { term } = this, box = this;
    const c = {
      s, box, term, run, fs: this.fs, sh: this.sh, stdin: null, tty: true, piped: false, sig: run.sig, cols: term.cols, name: '', args: [], sets: null, lenient: false, depth: 0,
      err: (chunk) => { const t = toText(chunk); if (run.count(t)) term.print(t, 'err'); },
      say: (markup, how) => term.say(markup, how),
      once: (key, text) => { if (box.said.has(key)) return; box.said.add(key); term.say(text); },
      note: (what) => { if (what === 'revshell') c.once('revshell', 'Textbook, and in the right order. It would have worked too, if this box had a cable.'); },
      breathe: () => run.breathe(), sleep: (ms) => run.sleep(ms), until: (p) => run.until(p),
    };
    return c;
  }

  // Runs one line and prints what comes out. Throws Exit when the shell should end.
  async run(src, s) {
    const run = new Run(), c = this.context(s, run);
    this.skipping = false;
    this.fs.umask = s.umask ?? 0o022;
    this.running.push(run);
    let st = 0;
    try {
      const gen = this.sh.program(src, c);
      for (;;) {
        const r = await gen.next();
        if (r.done) { st = r.value ?? 0; break; }
        this.show(r.value, run);
        if (run.sig.aborted) await gen.return?.();
        await run.breathe();
      }
    } catch (e) {
      if (e instanceof Exit) throw e;
      if (e instanceof Interrupt) { st = 130; if (run.why) this.term.say(run.why, { quiet: true }); } else if (e instanceof BashError) { c.err(`${this.sh.sign(s)}${e.message}\n`); st = /syntax error|unexpected/.test(e.message) ? 2 : 1; } else if (e instanceof Unwind) st = e.status;
      else if (e instanceof FsError || tooBig(e)) { c.err(`${this.sh.sign(s)}${e instanceof FsError ? e.message : 'Cannot allocate memory'}\n`); st = 1; } else { console.error(e); c.err(`${this.sh.sign(s)}something broke on my side, not on yours\n`); st = 1; }
    } finally { run.stop(); this.running.splice(this.running.indexOf(run), 1); }
    s.status = st;
    return st;
  }
  show(chunk, run) {
    if (chunk === '' || chunk == null) return;
    if (chunk.node) this.term.print(chunk); else if (run.count(typeof chunk === 'string' ? chunk : toText(chunk))) this.term.print(chunk);
  }

  // A shell with somebody typing into it. Ends with exit or Ctrl+D. -> its exit status
  async interactive(s) {
    const { term } = this;
    if (this.sessions.length >= LIMIT.shells) { term.print(`${this.sh.sign(s)}fork: retry: Resource temporarily unavailable\n`, 'err'); return 254; }
    s.live = true;
    s.up ??= this.current() ?? null;
    s.pid ??= this.nextPid();
    if (s.shell === 'sh') s.vars.PS1 = '\\$ ';
    s.vars.SHLVL = String((+(s.up?.vars.SHLVL ?? 0) || 0) + 1);
    this.sessions.push(s);
    try {
      if (s.shell === 'bash' && !s.real) await this.settings(s);
      this.moved();
      if (s.user.uid === 0 && !this.seen.root) await this.gotRoot();
      for (;;) {
        this.report();
        const line = await this.read(s);
        if (this.halting) return 0;
        if (line == null) { term.print(s.shell === 'bash' ? (s.login ? 'logout\n' : 'exit\n') : '\n'); return s.status; }
        if (!line.trim()) continue;
        this.fresh = false;
        this.stuck++;
        this.offered = [];
        try { await this.run(line, s); } catch (e) {
          if (!(e instanceof Exit)) throw e;
          if (s.shell === 'bash') term.print(s.login ? 'logout\n' : 'exit\n');
          return e.status;
        }
        if (this.halting) return 0;
        this.lastLine = line;
        this.lastArgv = line.trim().split(/\s+/);
        if (!this.fs.exists(s.user, '/', s.cwd)) { s.cwd = this.fs.exists(s.user, '/', s.user.home) ? s.user.home : '/'; this.went(s); }
        term.settle(COMMANDS[SYNONYMS[this.lastArgv[0]] ?? this.lastArgv[0]]?.read);
      }
    } finally {
      this.sessions.splice(this.sessions.indexOf(s), 1);
      this.lines = [];
      this.moved();
    }
  }
  // ~/.bashrc is a real file here: what somebody puts into it works in the next shell.
  async settings(s) {
    try { await this.run(toText(this.quietly(() => this.fs.read(s.user, '/', `${s.user.home}/.bashrc`))), s); } catch (e) { if (!(e instanceof FsError || e instanceof Exit)) throw e; }
    s.status = 0;
  }

  // One complete command, which may take several lines. -> null for Ctrl+D
  async read(s) {
    this.lines = [];
    for (;;) {
      let line = await this.term.readCommand();
      if (this.halting) return null;
      if (line == null) {
        if (!this.lines.length) return null;
        this.term.print(`${this.sh.sign(s)}syntax error: unexpected end of file\n`, 'err');
        this.lines = [];
        s.status = 2;
        continue;
      }
      if (s.shell === 'bash' && (line.includes('!') || line[0] === '^')) {
        try { const x = historyExpand(line, this.past); if (x.changed) { line = x.line; this.term.print(line + '\n'); } } catch (e) { if (!(e instanceof BashError)) throw e; this.term.print(`${this.sh.sign(s)}${e.message}\n`, 'err'); this.lines = []; continue; }
      }
      this.lines.push(line);
      const src = this.lines.join('\n');
      try { parse(src, s.aliases); } catch (e) { if (e instanceof Incomplete) continue; } // a mistake shows up again when it runs, with its message
      this.keep(this.lines);
      this.lines = [];
      return src;
    }
  }
  // History, the way HISTCONTROL=ignoreboth keeps it.
  keep(lines) {
    if (/^\s/.test(lines[0]) || lines[0].includes('<<') && lines.length > 1) return;
    const line = lines.reduce((all, l) => (all ? `${all.trimEnd()}${/(^|[\s;])(do|then|else|in|\{)$|[|&;({]$/.test(all.trimEnd()) ? ' ' : '; '}${l.trim()}` : l), '').trim();
    if (!line || line.length > 20000 || line === this.past.at(-1)) return;
    this.past.push(line);
    if (this.past.length > 500) this.past.shift();
    const mine = (this.typed[this.current().user.name] ??= []);
    mine.push(line);
    if (mine.length > 500) mine.shift();
    this.remember();
  }
  forget() { this.past.length = 0; this.typed[this.current().user.name] = []; this.remember(); }
  remember() { store.set('tower:past', this.past.filter((l) => l.length < 2000).slice(-200)); }

  /* ---------- jobs ---------- */

  background(work, text, c, live) {
    const deep = (c.deep ?? 0) + 1;
    if (this.jobs.filter((j) => !j.done).length >= LIMIT.jobs || deep > LIMIT.deep) {
      c.err(`${this.sh.sign(c.s)}fork: retry: Resource temporarily unavailable\n`);
      if (deep > LIMIT.deep) c.once('fork', 'That was a fork bomb. A limit on how many processes one user may have is the whole defense, and most servers ship without one.');
      return null;
    }
    const run = new Run(), pid = this.nextPid(), open = this.jobs.filter((j) => !j.told && !j.left);
    const job = { n: Math.max(0, ...open.map((j) => j.n)) + 1, pid, text, user: c.s.user.name, done: false, told: false, left: !live, status: 0, stop: () => run.stop() };
    const cc = { ...this.context(c.s, run), deep, tty: false, stdin: c.stdin, depth: c.depth };
    cc.err = (chunk) => { const t = toText(chunk); if (run.count(t)) this.term.print(t, 'err'); };
    if (live) this.term.print(`[${job.n}] ${pid}\n`);
    job.end = (async () => {
      try {
        const gen = work(cc);
        for (;;) {
          const r = await gen.next();
          if (r.done) return r.value ?? 0;
          this.show(r.value, run);
          if (run.sig.aborted) await gen.return?.();
          await run.breathe();
        }
      } catch (e) {
        if (e instanceof Interrupt) { if (run.why) this.term.say(run.why, { quiet: true }); return 143; }
        if (e instanceof Exit || e instanceof Unwind) return e.status;
        if (e instanceof BashError) cc.err(`${this.sh.sign(c.s)}${e.message}\n`); else console.error(e);
        return 1;
      }
    })().then((st) => { job.done = true; job.status = st; this.ended.set(pid, st); return st; });
    this.jobs.push(job);
    return pid;
  }
  jobLine(j, long = false) {
    const live = this.jobs.filter((x) => !x.told && !x.left), mark = j === live.at(-1) ? '+' : j === live.at(-2) ? '-' : ' ';
    const what = !j.done ? 'Running' : j.status === 143 ? 'Terminated' : j.status ? `Exit ${j.status}` : 'Done';
    return `[${j.n}]${mark}  ${long ? `${j.pid} ` : ''}${what.padEnd(24)}${j.text}${j.done ? '' : ' &'}\n`;
  }
  // Before a prompt: which jobs have finished.
  report() {
    for (const j of this.jobs) if (j.done && !j.told) { if (!j.left) this.term.print(this.jobLine(j)); j.told = true; } // left: a script started it
    this.jobs = this.jobs.filter((j) => !j.done || !j.told);
  }

  /* ---------- what the terminal asks ---------- */

  prompt() {
    const s = this.current();
    if (!s) return { ps1: [] };
    if (this.lines.length) return { ps1: [s.vars.PS2 ?? '> '] };
    const ps1 = String(s.vars.PS1 ?? '\\s-\\v\\$ '), usual = ps1 === PS1(s.user.uid === 0);
    const text = promptText(usual && this.term.cols < 60 ? ps1.replace('\\u@\\h', '').replace(':', '') : ps1, s, this.past), at = document.createElement('span');
    new Ink().paint(at, s.shell === 'sh' && s.user.uid === 0 ? ansi('1;31', text) : text);
    return { ps1: [...at.childNodes], note: this.fresh ? (this.touch ? 'type here' : 'type here, or pick one above') : '' };
  }
  chips(mode) {
    const { term } = this, stop = { label: 'Ctrl+C', key: true, act: () => term.interrupt() };
    if (mode === 'busy') return this.hurry ? [{ label: 'Skip', key: true, act: () => this.hurry?.() }] : this.running.length ? [stop] : [];
    if (mode === 'line') {
      const { feed, hidden, prompt } = term.ask, answer = (label, v) => ({ label, key: true, act: () => term.answer(v) });
      if (feed) return [{ label: 'Done (Ctrl+D)', key: true, act: () => term.finish(null) }, stop];
      if (!hidden && /RETURN|ENTER/.test(prompt)) return [answer('Return', '')];
      if (hidden && this.secret && !/current|new/i.test(prompt)) return [answer(this.secret, this.secret), { ...stop, label: 'Cancel' }]; // decoded a moment ago: nobody has to type it on a phone
      return [...(!hidden && /\? $/.test(prompt) ? [answer('y', 'y'), answer('n', 'n')] : []), { ...stop, label: 'Cancel' }];
    }
    if (this.lines.length) return [{ ...stop, label: 'Cancel (Ctrl+C)' }];
    return this.current() ? chips(this, this.current()) : [];
  }

  /* ---------- the story ---------- */

  // What is opened, listed, written or refused on the disk, as it happens. The picture shows it.
  sees(what, path, user) {
    if (this.hush) return;
    if (what === 'read') this.noticed(path, user);
    this.host.show(what, path);
  }
  // cd in the shell in front of the visitor. In a script or in brackets nobody really moves.
  went(s) { if (s === this.current()) this.host.show('go', s.cwd); }
  // A wrong password, or a request that was turned down: the door that stayed shut.
  refused(name) { if (USERS[name]) this.host.show('shut', USERS[name].home); }

  noticed(path, user) {
    const { seen } = this, now = Date.now();
    if (path === '/home/guest/note.txt') seen.note ??= now;
    else if (path === '/var/backups/passwords.txt') { this.log('canary', `${path} was opened by ${user.name}`); return; }
    else if (/\/backup\.conf(\.bak)?$/.test(path)) seen.conf ??= now;
    else if (path === '/root/flag.txt' && user.uid === 0) { seen.flag ??= now; seen.rootFile ??= now; }
    else return;
    this.stuck = 0;
  }
  decoded(text) { if (USERS.analyst.password(text)) { this.seen.decoded ??= Date.now(); this.secret = text.trim(); this.stuck = 0; } }
  offer(cmd) { if (this.offered.length < 5) this.offered.push(cmd); }
  became(user) { if (user.name === 'analyst') { this.seen.analyst ??= Date.now(); this.stuck = 0; } }
  sawSudo() { this.seen.sudo ??= Date.now(); this.stuck = 0; }
  triedSudo() { this.seen.tried ??= Date.now(); this.refused('root'); }

  stage() {
    const { seen } = this;
    if (flags.found().includes('root')) return 'done';
    if (seen.flag) return 'submit';
    if (this.root) return 'root';
    if (this.paging?.uid === 0) return 'pager';
    if (this.sessions.some((s) => s.user.name === 'analyst')) return seen.sudo ? 'sudo' : 'analyst';
    return seen.decoded ? 'su' : seen.conf ? 'decode' : seen.note ? 'backup' : 'start';
  }
  nextHint(key, len) { const n = Math.min(this.hints[key] ?? 0, len - 1); this.hints[key] = n + 1; this.stuck = 0; return n; }
  get pagerHint() { return this.stage() === 'pager' ? () => voice(STEPS.pager[this.nextHint('pager', STEPS.pager.length)]) : null; }
  flagText() { return rootFlag(); }
  moved() { this.host.changed(); }

  wrongPassword(name, pw) {
    this.refused(name);
    const { term } = this, once = (key, text) => { if (!this.said.has(key)) { this.said.add(key); term.say(text); } };
    if (pw.trim() && LEAKED.startsWith(pw.trim().replace(/=+$/, '')) && pw.trim().length > 8) once('rawleak', 'Right line, wrong form. It still has to be turned back into something a person would type: `man base64`');
    else if (name === 'root') once('noroot', 'The root password is not written down anywhere on this box. I checked. There is another way up.');
    else if (name === 'analyst' && this.seen.conf && !this.seen.decoded) once('undecoded', 'The file has the password, though not in the form you type it. `hint` says more.');
  }
  removed(path, c) {
    if (path === '/home/guest/note.txt') c.once('rmnote', 'That was the only clue in this folder. `hint` remembers what it said.');
    else if (path === '/root/flag.txt') c.once('rmflag', 'You came all this way and deleted the flag. `reboot` brings it back.');
    else if (/^\/(usr\/)?s?bin\/|^\/(etc|usr|var)(\/|$)/.test(path)) c.once('rmsystem', 'Something will miss that. `reboot` puts everything back.');
  }

  // The first time somebody is root: every light in the building, and the same story from the other side.
  async gotRoot() {
    const { term, seen } = this;
    seen.root = Date.now();
    this.stuck = 0;
    this.skipping = false;
    this.host.show('root');
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'game.result', game: 'shell', end: 'root' } }));
    term.add(lights());
    await this.beat(1700);
    term.say('You are root.', { big: true });
    await this.beat(1300);
    await this.otherSide();
    if (!seen.flag) { await this.beat(700); term.say('What you came for is in `cat /root/flag.txt`'); }
    term.tell();
  }
  // A pause for effect. Ctrl+C, closing the window or a wish for less motion skips it.
  beat(ms) {
    if (reduced() || this.skipping) return null;
    return new Promise((ok) => {
      const go = () => { clearTimeout(id); this.hurry = null; this.term.refresh(); ok(); }, id = setTimeout(go, ms);
      this.hurry = () => { this.skipping = true; go(); };
      this.term.refresh();
    });
  }
  async otherSide() {
    const { term, seen } = this;
    if (seen.told || !(seen.root || seen.rootFile)) return;
    seen.told = true;
    const at = (t) => clock(new Date(t)), rows = [];
    if (seen.conf && seen.analyst && seen.conf < seen.analyst) rows.push([at(seen.conf), 'guest opened a backup that has a password in it.']);
    if (seen.analyst) rows.push([at(seen.analyst), seen.conf ? 'analyst logged in, from the terminal guest was using.' : 'guest became analyst on the first try, without reading anything first.']);
    rows.push([at(seen.root ?? seen.rootFile ?? Date.now()), 'a text reader, running as root, ' + (seen.root ? 'started a shell.' : 'opened a file that is not a log.')]);
    term.say('From my side of the screen that was:');
    // One after the other, the way they come in.
    for (const row of rows) { await this.beat(650); term.add(sheet([row], { cls: 'tight' }).node); }
    await this.beat(1000);
    term.say(rows.length > 2 ? 'The first one is a shrug. The second one is odd. The third one is a phone call.' : 'One of those is odd. Both of them together are a phone call.');
    await this.beat(1200);
    if (this.noise) {
      term.say(`On the way up you left ${this.noise === 1 ? 'one line in a log. It' : `${this.noise} lines in a log. Each one`} made the lamp in the log room blink. Breaking in makes noise, and somebody reads it: \`tail -n ${Math.min(this.noise, 20)} /var/log/auth.log\``);
      await this.beat(1400);
    }
    // Checked against the sudo project's own notes: only the command it starts is logged, unless log_subcmds is on.
    term.say('Real machines fall this way too: a password left in a copy, then a sudo rule that trusts a harmless reader. By default sudo writes down the reader and not the shell that comes out of it. What gives it away is a shell that was started by less.');
  }
  hoisted(id) {
    this.stuck = 0;
    this.host.show('flag', id);
    this.moved();
  }
  async allClear(c) {
    await c.sleep(700);
    c.term.say('That is all five. From left to right they are signal flags, and they read C, L, E, A, R.');
    c.term.say(allClearLine());
    this.host.show('clear');
  }
  resetFlags() { store.set('flags', []); this.hints = {}; delete this.seen.flag; this.moved(); }

  /* ---------- the end of the world, twice ---------- */

  // rm -rf --no-preserve-root /
  async* wipe(c) {
    const { fs } = this, root = c.s.user.uid === 0;
    const tops = [...fs.root.kids.keys()];
    if (!root) {
      for (const d of tops) c.err(`rm: cannot remove '/${d}': Permission denied\n`);
      fs.exists(c.s.user, '/', c.s.user.home)?.kids.clear();
      await c.sleep(900);
      c.say('That deleted your own home folder and nothing else, which is what permissions are for. I put it back.');
      this.restore();
      return 1;
    }
    for (const d of ['usr/bin', 'etc', 'home', 'var/log', 'root', 'boot']) {
      for (const k of [...fs.exists(c.s.user, '/', '/' + d)?.kids.keys() ?? []].slice(0, 14)) { yield `removed '/${d}/${k}'\n`; await c.sleep(14); }
    }
    for (const d of tops) if (!/^(dev|proc|sys)$/.test(d)) fs.root.kids.delete(d);
    c.err("rm: cannot remove '/proc': Device or resource busy\n");
    await c.sleep(1600);
    c.say('It is very quiet in here now.');
    await c.sleep(1800);
    this.restore();
    c.say('Everything is back, from the copy that was made last night. It worked because somebody had tested it. In real life that is the part people skip.');
    return 0;
  }
  restore() { const { auth, pids, boot, sudoOk } = this; this.build(this.began, boot); Object.assign(this, { auth, pids, sudoOk }); }
  reboot() { this.halting = true; for (const r of this.running) r.stop(); } // whatever is open goes down with it

  /* ---------- the log that defenders read ---------- */

  log(who, text) {
    this.auth += `${strftime(STAMP, new Date())} ${HOST} ${who}[${{ decoy: 501 }[who] ?? this.pids}]: ${text}\n`;
    this.noise++;
    this.host.show('log');
  }
  oldLog(began) {
    const night = lastNight(began), at = (ms, who, text) => `${strftime(STAMP, new Date(ms))} ${HOST} ${who}: ${text}\n`;
    const strange = [['admin', '203.0.113.77', 52110], ['oracle', '203.0.113.77', 52164], ['pi', '198.51.100.9', 40022], ['test', '203.0.113.77', 52209]];
    const noon = night - REPAIR;
    return at(noon - 9e4, 'sshd[1951]', 'Accepted password for analyst from 192.0.2.7 port 50122 ssh2') + at(noon - 9e4, 'sshd[1951]', 'pam_unix(sshd:session): session opened for user analyst(uid=1000) by analyst(uid=0)')
      + at(noon, 'sudo[1960]', ' analyst : TTY=pts/0 ; PWD=/home/analyst ; USER=root ; COMMAND=/usr/bin/less /var/log/backup.log') + at(noon, 'sudo[1960]', 'pam_unix(sudo:session): session opened for user root(uid=0) by analyst(uid=1000)')
      + at(noon + 54e4, 'sudo[1960]', 'pam_unix(sudo:session): session closed for user root') + at(noon + 72e4, 'sshd[1951]', 'pam_unix(sshd:session): session closed for user analyst')
      + at(night + 1000, 'CRON[2104]', 'pam_unix(cron:session): session opened for user root(uid=0) by root(uid=0)') + at(night + 4000, 'CRON[2104]', 'pam_unix(cron:session): session closed for user root')
      + strange.map(([u, ip, port], i) => at(night + 7.2e5 + i * 9000, `sshd[${2110 + i * 2}]`, `Failed password for invalid user ${u} from ${ip} port ${port} ssh2`)).join('')
      + at(night + 18e5, 'CRON[2119]', 'pam_unix(cron:session): session opened for user root(uid=0) by root(uid=0)') + at(night + 18e5 + 1000, 'CRON[2119]', 'pam_unix(cron:session): session closed for user root')
      + at(began, 'login[1822]', 'pam_unix(login:session): session opened for user guest(uid=1001) by guest(uid=0)') + at(began, 'login[1822]', 'LOGIN ON tty1 BY guest');
  }

  /* ---------- from the first prompt to the last exit ---------- */

  greet() {
    const { term } = this, got = flags.found().length;
    term.print(ansi('2', this.motd()));
    this.host.show('log'); // logging in leaves the first line
    if (this.visits++) { term.say('Welcome back. Everything is where you left it.'); return; }
    if (got || this.past.length > 3) {
      term.say(got === flags.total ? 'Welcome back. All five flags are up. `flags`' : `Welcome back. ${got ? `You have ${got} of 5 flags. ` : ''}\`flags\` shows what is missing, and \`help\` has the short version.`);
      return;
    }
    term.say('You are guest.\nBecome root.', { big: true });
    term.say('This computer is broken on purpose, and there is a way from one to the other. The building is its disk: every room is a folder, and the small light is you.');
    term.say('Start with `ls` and then `cat note.txt`\nStuck? `hint`. Here for the résumé? `resume`');
  }
  // The message of the day. Every login gets the next one.
  motd() { this.saying++; return toText(this.fs.data(this.fs.find(USERS.root, '/', '/etc/motd').node)); }
  // Runs until the page goes away. When the first shell ends, the window closes and the box waits.
  async live() {
    const { term } = this;
    this.greet();
    for (;;) {
      const s = this.loginSession(USERS.guest, { login: true });
      s.pid = 1831;
      // If something of mine breaks, whoever is logged in gets a new shell and not a dead window.
      try { await this.interactive(s); } catch (e) { console.error(e); term.print('Connection closed by a mistake of mine. Here is a new one.\n', 'err'); await new Promise((ok) => { setTimeout(ok, 500); }); continue; }
      if (this.halting) { await this.startAgain(); continue; }
      const back = new Promise((ok) => { this.reopened = ok; });
      this.host.close();
      await back;
      term.clear();
      this.greet();
    }
  }
  async startAgain() {
    const { term } = this, wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    for (const j of this.jobs) j.stop();
    term.clear();
    await wait(500);
    for (const l of [SYSTEM_NAME, `Loading Linux ${KERNEL} ...`, '/dev/vda1: clean, 214 files', '[  OK  ] Started cron.service', '[  OK  ] Started ssh.service', '[  OK  ] Started nginx.service', '[  OK  ] Started decoy.service', '[FAILED] Failed to start updates.service: not today']) { term.print(l.replace(/OK/, ansi('36', 'OK')).replace('FAILED', ansi('31', 'FAILED')) + '\n'); await wait(170); }
    await wait(500);
    this.halting = false;
    this.seen = {};
    this.noise = 0;
    this.build(Date.now(), Date.now() - 6000);
    term.clear();
    term.print(ansi('2', this.motd()));
    term.say('Good as new, and broken in the same three places.');
  }

  /* ---------- the window opens and closes ---------- */

  open() {
    this.touch = coarse();
    this.term.wake();
    if (!this.visits) this.live();
    else if (this.reopened) { const go = this.reopened; this.reopened = null; go(); }
  }
  shut() {
    if (this.hurry) this.hurry(); else if (this.term.mode === 'busy') for (const r of this.running) r.stop(); // a prompt, a pager and an editor can wait
    for (const j of this.jobs) j.stop();
    this.term.sleep();
  }
}
