// Commands about the machine: who you are, what runs, the network, and the ways to become somebody else.
import { opts, usage, ansi, human, strftime, moment, clock, number, columns, inputs, toText, linesOf, link, strip } from './kit.js';
import { FsError, escapeRe } from './fs.js';
import { Usage, session, fork, Interrupt, Stream } from './bash.js';
import { compile } from './regex.js';
import { BUILTINS as INSIDE, echo, printf, pwd, test } from './builtins.js';
import { HOST, SYSTEM_NAME, KERNEL, REPAIR, lastNight } from './disk.js';
import { facade } from './view.js';

/* ---------- the environment ---------- */

async function* env(c) {
  const args = [...c.args], { s } = c;
  if (c.name === 'printenv' && args.length) { let st = 0; for (const k of args) if (s.exported.has(k) && s.vars[k] !== undefined) yield s.vars[k] + '\n'; else st = 1; return st; }
  let vars = Object.fromEntries([...s.exported].filter((k) => s.vars[k] !== undefined || k === 'PWD').map((k) => [k, k === 'PWD' ? s.cwd : String(s.vars[k])]));
  while (/^-./.test(args[0] ?? '')) { const a = args.shift(); if (a === '-i' || a === '-') vars = {}; else if (a === '-u') delete vars[args.shift()]; else if (a === '--') break; else throw usage(c, `env: invalid option -- '${a[1]}'\nTry 'env --help' for more information.`); }
  while (/^[A-Za-z_]\w*=/.test(args[0] ?? '')) { const [k, v] = args.shift().split(/=(.*)/s); vars[k] = v; }
  if (args.length) return yield* c.sh.spawn(args, { ...c, s: { ...fork(s), vars: { PATH: s.vars.PATH, ...vars }, exported: new Set(Object.keys(vars)) } }, (name, what) => `env: ‘${name}’: ${what}\n`);
  for (const k in vars) yield `${k}=${vars[k]}\n`;
  return 0;
}
async function* sleep(c) {
  if (!c.args.length) throw usage(c);
  let ms = 0;
  for (const a of c.args) { const m = /^(\d*\.?\d+)([smhd]?)$/.exec(a); if (!m) throw usage(c, `sleep: invalid time interval ‘${a}’\nTry 'sleep --help' for more information.`); ms += m[1] * { s: 1e3, m: 6e4, h: 36e5, d: 864e5, '': 1e3 }[m[2]]; }
  await c.sleep(ms);
  return 0;
}
// bash -c '...', bash script.sh, bash
async function* bash(c) {
  const { f, rest } = opts(c, 'c:ilpxeus', { norc: null, noprofile: null, login: 'l' }, { stop: true });
  const kind = /^(sh|dash)$/.test(c.name) ? 'sh' : 'bash';
  const lent = c.s.real && f.p; // a set-uid copy gives up what it was lent, unless it is told not to
  const s = session(lent || !c.s.real ? c.s.user : c.s.real, c.s.cwd, { real: lent ? c.s.real : undefined, vars: Object.fromEntries([...c.s.exported].filter((k) => k in c.s.vars).map((k) => [k, c.s.vars[k]])), exported: new Set(c.s.exported), shell: kind, up: c.s });
  if (f.c != null) return yield* c.sh.script(f.c, { ...c, s: { ...s, args: rest.slice(1), zero: rest[0] } });
  if (rest.length) {
    let text;
    try { text = toText(c.fs.read(c.s.user, c.s.cwd, rest[0])); } catch (e) { c.err(`${kind}: ${rest[0]}: ${e.message}\n`); return e.code === 'ENOENT' ? 127 : 126; }
    if (/^\x7fELF/.test(text)) { c.err(`${kind}: ${rest[0]}: cannot execute binary file\n`); return 126; }
    return yield* c.sh.script(text, { ...c, s: { ...s, args: rest.slice(1), zero: rest[0] } });
  }
  if (c.stdin) return yield* c.sh.script(await c.stdin.text(), { ...c, s, stdin: Stream.of() });
  if (!c.tty) return 0;
  s.vars.PS1 = lent ? `${c.name}-5.2\\$ ` : c.box.sign(s.user); // the way /etc/bash.bashrc sets it, whatever the shell before had
  if (lent) c.once('suid', 'A copy of the shell that runs as its owner. That is how somebody who was root once stays root, and why `find / -perm -4000 2>/dev/null` is on every checklist.');
  return await c.box.interactive(s);
}

/* ---------- identity ---------- */

const groupsOf = (c, u) => [c.box.gids.find((g) => g.id === u.gid), ...c.box.gids.filter((g) => g.id !== u.gid && u.gids.includes(g.id))].filter(Boolean);
async function* id(c) {
  const { f, rest } = opts(c, 'ugGnr', { user: 'u', group: 'g', groups: 'G', name: 'n' });
  const lent = !rest[0] && !f.u && c.s.real, u = lent || (rest[0] ? c.box.users[rest[0]] || c.box.uids.find((x) => String(x.id) === rest[0]) : c.s.user);
  if (!u) { c.err(`id: ‘${rest[0]}’: no such user\n`); return 1; }
  const g = groupsOf(c, u);
  if (f.u) yield (f.n ? u.name : u.uid) + '\n';
  else if (f.g) yield (f.n ? g[0].name : g[0].id) + '\n';
  else if (f.G) yield g.map((x) => (f.n ? x.name : x.id)).join(' ') + '\n';
  else yield `uid=${u.uid}(${u.name}) gid=${g[0].id}(${g[0].name}) ${lent ? `euid=${c.s.user.uid}(${c.s.user.name}) ` : ''}groups=${g.map((x) => `${x.id}(${x.name})`).join(',')}\n`;
  return 0;
}
async function* whoami(c) {
  if (c.args.length) throw usage(c, `whoami: extra operand ‘${c.args[0]}’\nTry 'whoami --help' for more information.`);
  yield c.s.user.name + '\n';
  if (c.s.user.name === 'guest') c.once('whoami', 'You are a visitor. That can change.');
  return 0;
}
// The visitor sits at the console: this box has no cable. ssh to localhost gets a line of its own.
const tty = (c) => { for (let x = c.s; x; x = x.up) if (/^ssh /.test(x.by)) return 'pts/0'; return 'tty1'; };
const since = (c) => strftime('%b %e %l:%M %p', new Date(c.box.began));
async function* who(c) {
  if (/^-\w*b/.test(c.args[0] ?? '')) { yield `         system boot  ${strftime('%b %e %l:%M %p', new Date(c.box.boot))}\n`; return 0; }
  yield `guest    tty1         ${since(c)}\n`;
  return 0;
}
async function* w(c) {
  yield uptimeLine(c) + 'USER     TTY      FROM             LOGIN@     IDLE  WHAT\n';
  yield `guest    tty1     -                ${clock(new Date(c.box.began)).padEnd(9)}  0.00s ${c.name}\n`;
  return 0;
}
async function* last(c) {
  if (c.name === 'lastb') { // the attempts that failed, newest first
    if (c.s.user.uid !== 0) { c.err('lastb: cannot open /var/log/btmp: Permission denied\n'); return 1; }
    const tries = [...c.box.auth.matchAll(/^(\w+ +\d+) (\d\d:\d\d):\d\d (AM|PM) .*Failed password for (?:invalid user )?(\S+) from (\S+)/gm)].reverse();
    yield tries.map(([, day, time, half, name, ip]) => `${name.slice(0, 8).padEnd(8)} ssh:notty    ${ip.padEnd(16)} ${day} ${time} ${half}\n`).join('') + '\nbtmp begins ' + (tries.at(-1)?.slice(1, 4).join(' ') ?? 'now') + '\n';
    return 0;
  }
  const noon = lastNight(c.box.began) - REPAIR;
  yield `guest    tty1                          ${strftime('%a %b %e %l:%M %p', new Date(c.box.began))}   still logged in\n${noon > c.box.boot ? `analyst  pts/0        192.0.2.7        ${strftime('%a %b %e %l:%M %p', new Date(noon - 9e4))} - ${strftime('%-I:%M %p', new Date(noon + 72e4))}  (00:13)\n` : ''}reboot   system boot  6.12.0-tower ${strftime('%a %b %e %l:%M %p', new Date(c.box.boot))}   still running\n\nwtmp begins ${strftime('%a %b %e %l:%M:%S %p %Y', new Date(c.box.boot))}\n`;
  return 0;
}

/* ---------- becoming somebody else ---------- */

const pause = (c) => c.sleep(700);

// Somebody who was written into /etc/passwd by hand. No password there means that none is asked for.
function added(c, name) {
  const p = linesOf(toText(c.fs.data(c.fs.exists(c.box.users.root, '/', '/etc/passwd') ?? { data: '' }))).map((l) => l.split(':')).find((x) => x[0] === name && x.length === 7);
  if (!p) return null;
  const known = Object.values(c.box.users).find((u) => u.uid === +p[2]); // the first name with that number wins
  return { ...known ?? { name, uid: +p[2] || 65534, gid: +p[3] || 65534, gids: [], home: p[5] || '/', shell: p[6] || '/bin/sh' }, password: null, open: !p[1] };
}
async function* su(c) {
  const args = [...c.args];
  let login = false, cmd = null, name = 'root';
  while (args.length) { const a = args.shift(); if (a === '-' || a === '-l' || a === '--login') login = true; else if (a === '-c') cmd = args.shift() ?? ''; else if (a[0] === '-' && a !== '-') throw usage(c, `su: invalid option -- '${a.replace(/^-+/, '')[0]}'\nTry 'su --help' for more information.`); else name = a; }
  const to = c.box.users[name] ?? added(c, name);
  if (!to) { c.err(`su: user ${name} does not exist or the user entry does not contain all the required fields\n`); return 1; }
  if (!c.tty || c.stdin) { c.err('su: must be run from a terminal\n'); return 1; }
  if (to.open && !to.uid) c.once('passwd0', 'A line of your own in `/etc/passwd`. Whoever has user id 0 is root, whatever the name in front of it. This finds them: `awk -F: \'$3 == 0\' /etc/passwd`');
  if (c.s.user.uid !== 0 && !to.open) {
    const pw = await c.term.readLine({ prompt: 'Password: ', hidden: true, sig: c.sig });
    await pause(c);
    if (pw == null || !to.password || !to.password(pw)) {
      c.box.log('su', `pam_unix(su:auth): authentication failure; logname=guest uid=${c.s.user.uid} euid=0 tty=/dev/${tty(c)} ruser=${c.s.user.name} rhost=  user=${name}`);
      c.box.log('su', `FAILED SU (to ${name}) ${c.s.user.name} on ${tty(c)}`);
      c.err('su: Authentication failure\n');
      c.box.wrongPassword(name, pw ?? '');
      return 1;
    }
  }
  if (/nologin|false/.test(to.shell)) { yield 'This account is currently not available.\n'; return 1; }
  c.box.log('su', `(to ${name}) ${c.s.user.name} on ${tty(c)}`);
  c.box.log('su', `pam_unix(su:session): session opened for user ${name}(uid=${to.uid}) by guest(uid=${c.s.user.uid})`);
  c.box.became(to, 'su');
  const s = c.box.loginSession(to, { cwd: login ? to.home : c.s.cwd, login, cmd: ['su', ...c.args].join(' ') });
  if (cmd != null) return yield* c.sh.script(cmd, { ...c, s });
  const st = await c.box.interactive(s);
  c.box.log('su', `pam_unix(su:session): session closed for user ${name}`);
  return st;
}

const SUDOERS = ['/usr/bin/less', '/var/log/backup.log'];
const SUDO_USAGE = 'usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]\nusage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]\nusage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-u user] [VAR=value] [-i | -s] [command [arg ...]]\nusage: sudo -e [-ABkNnS] [-r role] [-t type] [-u user] file ...\n';
const SUDO_LONG = { list: 'l', user: 'u', 'other-user': 'U', group: 'g', login: 'i', shell: 's', version: 'V', help: 'h', edit: 'e', validate: 'v', 'non-interactive': 'n', 'preserve-env': 'E', 'reset-timestamp': 'k', 'remove-timestamp': 'K', prompt: 'p', stdin: 'S' };
const KEPT = /^(COLORS|COLORTERM|DISPLAY|HOSTNAME|KRB5CCNAME|LANG|LANGUAGE|LC_\w+|LINGUAS|LS_COLORS|PATH|PS[12]|TERM|TZ|XAUTHORITY)$/; // variables that sudo lets anybody set
const rights = (name, what = name === 'root' ? '(ALL : ALL) ALL' : `(root) NOPASSWD: ${SUDOERS.join(' ')}`) => `Matching Defaults entries for ${name} on ${HOST}:\n    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin, use_pty\n\nUser ${name} may run the following commands on ${HOST}:\n    ${what}\n`;
// A line somebody added to /etc/sudoers, as root: may this one do everything? -> { free } or null
function granted(c, name) {
  const n = c.fs.exists(c.box.users.root, '/', '/etc/sudoers');
  for (const l of n && !n.kids ? linesOf(toText(c.fs.data(n))) : []) { const m = /^\s*(\S+)\s+\w+\s*=\s*(?:\(\s*(?:ALL|root)\s*(?::\s*\w+\s*)?\))?\s*(NOPASSWD:)?\s*ALL\s*$/.exec(l); if (m && (m[1] === name || m[1] === 'ALL')) return { free: !!m[2] }; }
  return null;
}
async function* sudo(c) {
  const me = c.s.user;
  let f, args;
  try { ({ f, rest: args } = opts(c, 'ABbEeHhiKklNnPSsVvC:D:g:p:R:r:T:t:U:u:', SUDO_LONG, { stop: true })); } catch (e) { if (!(e instanceof Usage)) throw e; throw new Usage(`${e.message.split('\n')[0]}\n${SUDO_USAGE.trimEnd()}`, 1); }
  if (c.name === 'sudoedit') f.e = true;
  if (f.V) { yield 'Sudo version 1.9.16p2\n'; return 0; }
  if (f.h) { yield `sudo - execute a command as another user\n\n${SUDO_USAGE}`; return 0; }
  if (f.k || f.K) { c.box.sudoOk = false; if (!args.length) return 0; }
  const vars = [];
  while (/^\w+=/.test(args[0] ?? '')) vars.push(args.shift().split('=')[0]);
  const list = f.l || f.v, shell = !args.length && (f.i || f.s);
  if (!args.length && !list && !shell) { c.err(SUDO_USAGE); return 1; }
  const target = f.u ?? (f.g ? me.name : 'root'), to = /^#\d+$/.test(target) ? Object.values(c.box.users).find((u) => u.uid === +target.slice(1)) : c.box.users[target];
  if (!to) { c.err(`sudo: unknown user ${target}\nsudo: error initializing audit plugin sudoers_audit\n`); return 1; }
  const root = c.box.users.root;
  const asRoot = (cmd) => ({ ...c, s: c.box.loginSession(to, { cwd: f.i ? to.home : c.s.cwd, login: !!f.i, cmd: `sudo ${cmd.join(' ')}` }) });
  if (me.uid === 0) {
    if (f.v) return 0;
    if (f.l) { const who = f.U ?? 'root'; yield /^(root|analyst)$/.test(who) ? rights(who) : `User ${who} is not allowed to run sudo on ${HOST}.\n`; return 0; }
    if (shell) return await c.box.interactive(asRoot(['-i']).s);
    return yield* c.sh.exec(f.e ? ['vim', ...args] : args, asRoot(args));
  }

  const where = list || f.e ? {} : f.i || f.s ? { path: '/bin/bash' } : c.sh.locate(args[0], c.box.loginSession(root, { cwd: c.s.cwd }), { builtins: false });
  const what = f.v ? 'validate' : f.l ? 'list' : f.e ? `sudoedit ${args.join(' ')}` : f.i || f.s ? ['/bin/bash', ...(args.length ? ['-c', ...args] : [])].join(' ') : `${where.path || args[0]}${args.length > 1 ? ' ' + args.slice(1).join(' ') : ''}`;
  const log = (how) => c.box.log('sudo', `${me.name.padStart(8)} : ${how ? how + ' ; ' : ''}TTY=${tty(c)} ; PWD=${c.s.cwd} ; USER=${to.name} ; COMMAND=${what}`);
  const all = granted(c, me.name);
  if (all) {
    if (f.l) { yield rights(me.name, `(ALL : ALL) ${all.free ? 'NOPASSWD: ' : ''}ALL`); return 0; }
    if (!all.free && !c.box.sudoOk) {
      const pw = await c.term.readLine({ prompt: `[sudo] password for ${me.name}: `, hidden: true, sig: c.sig });
      await pause(c);
      if (pw == null || !me.password(pw)) { log('1 incorrect password attempt'); c.err('sudo: 1 incorrect password attempt\n'); return 1; }
      c.box.sudoOk = true;
    }
    if (f.v) return 0;
    if (!shell && !f.e && !where.path) { c.err(`sudo: ${args[0]}: command not found\n`); return 1; }
    log();
    c.once('sudoers', 'One added line, and the way back in is open for good. On a watched machine a change to `/etc/sudoers` rings a bell.');
    if (shell) return await c.box.interactive(asRoot(['-i']).s);
    return yield* c.sh.exec(f.e ? ['vim', ...args] : args, asRoot(args));
  }
  if (me.name !== 'analyst') {
    log(list ? 'command not allowed' : 'user NOT in sudoers');
    if (list) c.err(`Sorry, user ${me.name} may not run sudo on ${HOST}.\n`);
    else {
      c.err(`${me.name} is not in the sudoers file.\nThis incident has been reported to the administrator.\n`);
      c.once('sudo', 'That is me. Hello.');
    }
    c.box.triedSudo();
    return 1;
  }
  if (f.v) return 0; // nothing to ask: every rule there is says NOPASSWD
  const same = (path) => c.fs.exists(root, '/', path) === c.fs.exists(root, '/', SUDOERS[0]);
  if (f.l) {
    // No line in the log: the real one (tried with 1.9.15) writes down a list that it refuses, not one that it gives.
    if (f.U && f.U !== me.name) { c.err(`Sorry, user analyst is not allowed to execute 'list' as ${f.U} on ${HOST}.\n`); return 1; }
    if (args.length) { const { path } = c.sh.locate(args[0], c.box.loginSession(root, { cwd: c.s.cwd }), { builtins: false }); if (!path || !same(path) || args.slice(1).join(' ') !== SUDOERS[1]) return 1; yield `${path} ${SUDOERS[1]}\n`; return 0; }
    c.box.sawSudo();
    yield rights('analyst');
    return 0;
  }
  if (!f.e && !where.path) {
    log('command not allowed');
    c.err(`sudo: ${args[0]}: command not found\n`);
    return 1;
  }
  const real = !f.e && !f.g && !f.i && !f.s && to === root && same(where.path) && args.slice(1).join(' ') === SUDOERS[1];
  if (!real) {
    if (!c.box.sudoOk && f.n) { c.err('sudo: a password is required\n'); return 1; }
    if (!c.box.sudoOk && c.tty) {
      for (let i = 1; ; i++) {
        const pw = await c.term.readLine({ prompt: f.p ?? '[sudo] password for analyst: ', hidden: true, sig: c.sig });
        await pause(c);
        if (pw != null && me.password(pw)) { c.box.sudoOk = true; break; }
        if (i === 3 || pw == null) { const n = `${i} incorrect password attempt${i > 1 ? 's' : ''}`; log(n); c.err(`sudo: ${n}\n`); return 1; }
        c.err('Sorry, try again.\n');
      }
    }
    log('command not allowed');
    c.err(`Sorry, user analyst is not allowed to execute '${what}' as ${to.name}${f.g ? `:${f.g}` : ''} on ${HOST}.\n`);
    if (/^less\b/.test(args[0]) || /\/less$/.test(where.path || '')) c.once('sudoargs', `Close. sudo wants it word for word: \`sudo less ${SUDOERS[1]}\``);
    return 1;
  }
  const bad = vars.filter((k) => !KEPT.test(k));
  if (f.E || bad.length) { c.err(`sudo: sorry, you are not allowed to ${f.E ? 'preserve the environment' : `set the following environment variables: ${bad.join(', ')}`}\n`); return 1; }
  log();
  c.box.log('sudo', `pam_unix(sudo:session): session opened for user root(uid=0) by guest(uid=${me.uid})`);
  const cc = asRoot(args);
  const st = yield* c.sh.exec(args, cc);
  c.box.log('sudo', 'pam_unix(sudo:session): session closed for user root');
  return st;
}
async function* passwd(c) {
  const who = c.args.find((a) => a[0] !== '-') || c.s.user.name;
  if (who !== c.s.user.name && c.s.user.uid !== 0) { c.err(`passwd: You may not view or modify password information for ${who}.\n`); return 1; }
  if (!c.tty) return 1;
  yield `Changing password for ${who}.\n`;
  if (c.s.user.uid !== 0) {
    await c.term.readLine({ prompt: 'Current password: ', hidden: true, sig: c.sig });
    await pause(c);
    c.err('passwd: Authentication token manipulation error\npasswd: password unchanged\n');
    return 10;
  }
  await c.term.readLine({ prompt: 'New password: ', hidden: true, sig: c.sig });
  await c.term.readLine({ prompt: 'Retype new password: ', hidden: true, sig: c.sig });
  c.err('passwd: password unchanged\n');
  c.once('passwd', 'You are root for a few minutes and the first thing you do is lock me out of my own box. Noted.');
  return 10;
}

/* ---------- processes ---------- */

function processes(c) {
  const began = c.box.began, start = (ms) => strftime(Date.now() - ms < 72e6 ? '%-I:%M%p' : '%b%d', new Date(ms)); // 5:35AM, then Dec21
  const fixed = [
    ['root', 1, 0.0, 1.9, '/sbin/init'], ['root', 2, 0, 0, '[kthreadd]'], ['root', 11, 0, 0, '[kworker/0:1-events]'], ['root', 212, 0, 2.6, '/usr/lib/systemd/systemd-journald'], ['root', 386, 0, 0.5, '/usr/sbin/cron -f'],
    ['root', 401, 0, 1.4, 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups'], ['root', 418, 0, 0.4, 'nginx: master process /usr/sbin/nginx'], ['www-data', 419, 0, 0.8, 'nginx: worker process'],
    ['nobody', 501, 0, 0.1, '/usr/local/bin/decoy --port 23'], ['root', 1822, 0, 1.1, '/bin/login -p --'],
  ];
  const mine = c.box.chain().map((p) => [p.user, p.pid, 0, 0.9, p.cmd]), shell = mine.at(-1)?.[1] ?? 1822, calm = { 2: 'S', 11: 'I', 419: 'S', 1831: 'S' }, on = tty(c);
  const jobs = c.box.jobs.filter((j) => !j.done).map((j) => [j.user, j.pid, 0, 0.3, j.text, shell]);
  const me = [c.s.user.name, c.box.nextPid(), 0, 0.8, [c.name, ...c.args].join(' '), shell];
  return [...fixed, ...mine, ...jobs, me].map(([user, pid, cpu, mem, cmd, by], i, all) => ({ user, pid, cpu, mem, cmd, ppid: by ?? (pid < 10 ? 0 : pid < 100 ? 2 : pid <= 1822 ? 1 : all[i - 1][1]), tty: pid < 1822 ? '?' : pid === 1822 ? 'tty1' : on, stat: calm[pid] ?? (i === all.length - 1 ? 'R+' : pid <= 1822 ? 'Ss' : 'S'), start: start(pid > 1831 ? Date.now() : pid > 1000 ? began : c.box.boot) }));
}
async function* ps(c) {
  const a = c.args.join(' '), list = processes(c);
  const full = /e|-A|x/.test(a.replace(/--\w+/g, '')), slim = c.tty && c.cols < 60;
  if (/aux|u/.test(a) && !/-u\b/.test(a) && full) {
    yield slim ? 'USER       PID COMMAND\n' : 'USER         PID %CPU %MEM TTY      STAT START     TIME COMMAND\n';
    for (const p of list) yield slim ? `${p.user.padEnd(8)} ${String(p.pid).padStart(5)} ${p.cmd}\n` : `${p.user.padEnd(8)} ${String(p.pid).padStart(7)} ${p.cpu.toFixed(1).padStart(4)} ${p.mem.toFixed(1).padStart(4)} ${p.tty.padEnd(8)} ${p.stat.padEnd(4)} ${p.start.padEnd(7)}   0:00 ${p.cmd}\n`;
    return 0;
  }
  if (/f|l/.test(a) || full) {
    yield slim ? 'UID        PID  PPID CMD\n' : 'UID          PID    PPID  C STIME   TTY          TIME CMD\n';
    for (const p of full ? list : list.filter((x) => x.pid > 1830)) yield slim ? `${p.user.padEnd(8)} ${String(p.pid).padStart(5)} ${String(p.ppid).padStart(5)} ${p.cmd}\n` : `${p.user.padEnd(8)} ${String(p.pid).padStart(7)} ${String(p.ppid).padStart(7)}  0 ${p.start.padEnd(7)} ${p.tty.padEnd(8)} 00:00:00 ${p.cmd}\n`;
    return 0;
  }
  yield '    PID TTY          TIME CMD\n';
  for (const p of list.filter((x) => x.pid > 1830 && x.user === c.s.user.name)) yield `${String(p.pid).padStart(7)} ${p.tty.padEnd(8)} 00:00:00 ${p.cmd.split(' ')[0].replace(/^-/, '')}\n`;
  return 0;
}
// The view an analyst would open first: who started what.
async function* pstree(c) {
  const chain = [{ user: 'root', cmd: 'login' }, ...c.box.chain()];
  if (c.name === 'pstree' && !c.args.length) chain.push({ user: c.s.user.name, cmd: 'pstree' });
  const wide = Math.max(...chain.map((p, i) => i * 3 + p.cmd.length)) + 4;
  for (const [i, p] of chain.entries()) {
    const line = `${i ? '   '.repeat(i - 1) + '`- ' : ''}${p.cmd}`;
    const wrong = p.user === 'root' && /^(sh|bash)\b/.test(p.cmd);
    yield (c.tty && wrong ? ansi('1;31', line) : line) + ' '.repeat(Math.max(2, Math.min(wide, c.cols - 10) - line.length)) + (c.tty ? ansi(wrong ? '1;31' : '2', p.user) : p.user) + '\n';
  }
  return 0;
}
async function* top(c) {
  const list = processes(c).sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
  yield uptimeLine(c).replace(/^ /, 'top - ');
  yield `Tasks: ${list.length} total,   1 running, ${list.length - 1} sleeping,   0 stopped,   0 zombie\n%Cpu(s):  0.3 us,  0.2 sy, 99.5 id\nMiB Mem :    512.0 total,    201.4 free,    142.9 used,    167.7 buff/cache\n\n`;
  yield ansi('7', '    PID USER      %CPU  %MEM  COMMAND'.padEnd(Math.min(c.cols, 60))) + '\n';
  for (const p of list.slice(0, 12)) yield `${String(p.pid).padStart(7)} ${p.user.padEnd(8)} ${p.cpu.toFixed(1).padStart(5)} ${p.mem.toFixed(1).padStart(5)}  ${p.cmd.split(' ')[0].split('/').pop()}\n`;
  c.once('top', 'One frame is enough. Very little happens here, and that is what a healthy server looks like.');
  return 0;
}
async function* kill(c) {
  if (c.args[0] === '-l') { yield ' 1) SIGHUP   2) SIGINT   3) SIGQUIT  9) SIGKILL  15) SIGTERM\n'; return 0; }
  const mine = c.box.jobs.filter((j) => !j.done), pids = c.args.filter((a) => /^(\d+|%.+)$/.test(a));
  if (!pids.length) { c.err(`${c.name === 'kill' ? `${c.sh.sign(c.s)}kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]` : `${c.name}: no matching criteria specified\nTry '${c.name} --help' for more information.`}\n`); return 2; }
  const list = processes(c);
  for (const pid of pids) {
    const job = pid === '%%' || pid === '%+' ? mine.at(-1) : mine.find((j) => (pid[0] === '%' ? j.n === +pid.slice(1) : j.pid === +pid));
    if (job) { job.stop(); await job.end; continue; }
    if (pid[0] === '%') { c.err(`${c.sh.sign(c.s)}kill: ${pid}: no such job\n`); return 1; }
    const p = list.find((x) => x.pid === +pid);
    if (!p) c.err(`${c.sh.sign(c.s)}kill: (${pid}) - No such process\n`);
    else if (p.user !== c.s.user.name && c.s.user.uid !== 0) c.err(`${c.sh.sign(c.s)}kill: (${pid}) - Operation not permitted\n`);
    else if (p.cmd.includes('decoy')) c.say('Without the decoy nobody hears who knocks. It starts itself again, luckily for me.');
    else if (p.pid === 1) c.say('Killing process 1 is how you turn a computer into a paperweight. I will pretend you did not.');
    else if (p.pid >= 1822) c.say('That is the process you are sitting on.');
    else return 0;
    return 1;
  }
  return 0;
}
async function* pgrep(c) {
  const { f, rest } = opts(c, 'lafu:x', {});
  if (!rest.length) throw usage(c, `${c.name}: no matching criteria specified\nTry '${c.name} --help' for more information.`, 2);
  let re;
  try { re = compile(rest[0]); } catch { return 2; }
  const hits = processes(c).slice(0, -1).filter((p) => re.test(f.f ? p.cmd : p.cmd.split(' ')[0]));
  if (c.name === 'pgrep') for (const p of hits) yield p.pid + (f.l || f.a ? ` ${p.cmd}` : '') + '\n';
  else for (const p of hits) if (p.user !== c.s.user.name && c.s.user.uid !== 0) c.err(`${c.name}: killing pid ${p.pid} failed: Operation not permitted\n`);
  return hits.length ? 0 : 1;
}

/* ---------- the machine ---------- */

async function* hostname(c) {
  const [a] = c.args;
  if (a && a[0] !== '-') { c.err(c.s.user.uid ? 'hostname: you must be root to change the host name\n' : 'hostname: the name is over the front door. It stays\n'); return 1; }
  yield /I/.test(a || '') ? '192.0.2.10 \n' : HOST + '\n';
  return 0;
}
async function* uname(c) {
  const { f } = opts(c, 'asnrvmpio', { all: 'a', 'kernel-name': 's', 'kernel-release': 'r', machine: 'm', nodename: 'n', 'operating-system': 'o' });
  const v = { s: 'Linux', n: HOST, r: KERNEL, v: '#1 SMP PREEMPT_DYNAMIC (one browser tab)', m: 'x86_64', o: 'GNU/Linux' };
  const keys = f.a ? ['s', 'n', 'r', 'v', 'm', 'o'] : ['s', 'n', 'r', 'v', 'm', 'o'].filter((k) => f[k]);
  yield (keys.length ? keys : ['s']).map((k) => v[k]).join(' ') + '\n';
  return 0;
}
export const upFor = (c) => { const m = Math.floor((Date.now() - c.box.boot) / 6e4); return { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60), m: m % 60 }; };
const many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const uptimeLine = (c) => { const u = upFor(c); return ` ${clock(new Date())}  up ${u.d ? `${many(u.d, 'day')}, ` : ''}${u.h ? `${String(u.h).padStart(2)}:${String(u.m).padStart(2, '0')}` : `${u.m} min`},  1 user,  load average: 0.08, 0.03, 0.01\n`; };
async function* uptime(c) {
  const u = upFor(c);
  if (c.args[0] === '-p' || c.args[0] === '--pretty') yield `up ${[u.d && many(u.d, 'day'), u.h && many(u.h, 'hour'), (u.m || !(u.d + u.h)) && many(u.m, 'minute')].filter(Boolean).join(', ')}\n`;
  else if (c.args[0] === '-s' || c.args[0] === '--since') yield strftime('%Y-%m-%d %I:%M:%S %p\n', new Date(c.box.boot));
  else yield uptimeLine(c);
  return 0;
}
async function* date(c) {
  const args = [...c.args];
  let d = new Date(), fmt = '%a %b %e %I:%M:%S %p %Z %Y', utc = false;
  const value = (a, k, long) => (a.startsWith(long) ? a.slice(long.length) : a.length > 2 ? a.slice(2) : args.shift() ?? (() => { throw usage(c, `date: option requires an argument -- '${k}'\nTry 'date --help' for more information.`); })());
  while (args.length) {
    const a = args.shift();
    if (a === '-u' || a === '--utc') utc = true;
    else if (/^-d|^--date=/.test(a)) { const v = value(a, 'd', '--date='), at = moment(v); d = new Date(at); if (Number.isNaN(+d)) { c.err(Number.isNaN(at) ? `date: invalid date ‘${v}’\n` : `date: time ‘${v.trim().slice(1)}’ is out of range\n`); return 1; } } else if (/^-r|^--reference=/.test(a)) { const v = value(a, 'r', '--reference='); try { d = new Date(c.fs.find(c.s.user, c.s.cwd, v).node.mtime); } catch (e) { c.err(`date: ${v}: ${e.message}\n`); return 1; } } else if (a[0] === '+') fmt = a.slice(1);
    else if (/^-I|^--iso-8601/.test(a)) fmt = '%Y-%m-%d';
    else if (a === '-R') fmt = '%a, %d %b %Y %I:%M:%S %p %z';
    else if (/^-s|^--set/.test(a)) { c.err('date: cannot set date: Operation not permitted\n'); return 1; } else if (a[0] === '-') throw usage(c, `date: invalid option -- '${a[1]}'\nTry 'date --help' for more information.`);
    else { c.err(`date: invalid date ‘${a}’\n`); return 1; }
  }
  if (utc) { fmt = fmt.replace(/%Z/g, 'UTC').replace(/%z/g, '+0000').replace(/%s/g, Math.floor(d / 1000)); d = new Date(+d + d.getTimezoneOffset() * 6e4); }
  yield strftime(fmt, d) + '\n';
  return 0;
}
async function* free(c) {
  const h = /h/.test(c.args.join('')), f = (mb) => (h ? `${mb}Mi` : String(mb * 1024)).padStart(12);
  yield `               total        used        free      shared  buff/cache   available\nMem:   ${f(512)}${f(143)}${f(201)}${f(1)}${f(168)}${f(355)}\nSwap:  ${f(0)}${f(0)}${f(0)}\n`;
  return 0;
}
async function* mount(c) {
  if (c.args.length && c.s.user.uid !== 0) { c.err('mount: must be superuser to use mount.\n'); return 32; }
  yield '/dev/vda1 on / type ext4 (rw,relatime)\nproc on /proc type proc (rw,nosuid,nodev,noexec,relatime)\ntmpfs on /run type tmpfs (rw,nosuid,nodev,size=52428k,mode=755)\ntmpfs on /dev/shm type tmpfs (rw,nosuid,nodev)\n';
  return 0;
}
async function* lsblk() { yield 'NAME   MAJ:MIN RM SIZE RO TYPE MOUNTPOINTS\nvda    254:0    0   8G  0 disk \n`-vda1 254:1    0   8G  0 part /\n'; return 0; }
async function* lscpu() { const n = navigator.hardwareConcurrency || 4; yield `Architecture:             x86_64\nCPU(s):                   ${n}\nVendor ID:                Yours\nModel name:               Borrowed from your device, ${n} threads\n`; return 0; }
async function* dmesg(c) {
  if (c.s.user.uid !== 0) { c.err('dmesg: read kernel buffer failed: Operation not permitted\n'); return 1; }
  const pulled = (lastNight(c.box.began) + 246e4 - c.box.boot) / 1000; // the cable, last night
  yield `[    0.000000] Linux version ${KERNEL} (built in one browser tab)\n[    0.000000] Command line: quiet splash please\n[    0.412090] random: crng init done\n[    1.204411] eth0: Link is ${pulled > 0 ? 'Up' : 'Down'}\n[    2.018823] systemd[1]: Reached target multi-user.target\n${pulled > 0 ? `[${pulled.toFixed(6).padStart(12)}] eth0: Link is Down\n` : ''}`;
  return 0;
}
async function* journalctl(c) {
  if (c.s.user.name === 'guest') { c.err("Hint: You are currently not seeing messages from other users and the system.\n      Users in groups 'adm', 'systemd-journal' can see all messages.\n      Pass -q to turn off this notice.\nNo journal files were opened due to insufficient permissions.\n"); return 1; }
  const { f } = opts(c, 'n:u:t:rfexbkqp:S:U:o:g:', { lines: 'n', unit: 'u', identifier: 't', reverse: 'r', follow: 'f', boot: 'b', dmesg: 'k', quiet: 'q', since: 'S', until: 'U', priority: 'p', output: 'o', grep: 'g', 'no-pager': null });
  const who = (f.t ?? f.u ?? '').replace(/\.service$/, '').replace(/^sshd?$/, 'sshd').replace(/^cron$/, 'CRON'), key = (l) => { const [, day, time] = /^(\w+ +\d+) (\S+ [AP]M)/.exec(l), at = new Date(`${day} ${new Date().getFullYear()} ${time}`); return at > Date.now() + 864e5 ? at - 365 * 864e5 : +at; }; // the last days of December are in the year before
  let all = ['syslog', 'auth.log'].flatMap((n) => linesOf(toText(c.fs.data(c.fs.find(c.box.users.root, '/', `/var/log/${n}`).node)))).filter((l) => l && (!who || new RegExp(`tower ${escapeRe(who)}\\[`).test(l)));
  all = all.map((l) => [key(l), l]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  if (f.g) { const re = compile(f.g, { icase: f.g === f.g.toLowerCase() }); all = all.filter((l) => re.test(l)); }
  if (f.n || f.f) all = all.slice(-(f.n === 'all' ? all.length : +(f.n ?? 10) || 10));
  yield (all.length ? (f.r ? all.reverse() : all).join('\n') : '-- No entries --') + '\n';
  return 0;
}
async function* systemctl(c) {
  const [verb = 'list-units', unit] = c.args.filter((a) => a[0] !== '-');
  const units = { __proto__: null, ssh: 'OpenBSD Secure Shell server', cron: 'Regular background program processing daemon', nginx: 'A small web server with a small page', decoy: 'Looks like telnet, rings a bell', updates: 'Security updates' };
  const down = (k) => k === 'updates'; // 14 of them are waiting, see backup.log
  if (verb === 'list-units') { yield '  UNIT             LOAD   ACTIVE SUB     DESCRIPTION\n' + Object.entries(units).map(([k, v]) => { const line = `${down(k) ? '*' : ' '} ${(k + '.service').padEnd(16)} loaded ${down(k) ? 'failed failed ' : 'active running'} ${v}`; return (c.tty && down(k) ? ansi('31', line) : line) + '\n'; }).join(''); return 0; }
  if (verb === 'list-timers') { yield 'NEXT  LEFT  LAST  PASSED  UNIT  ACTIVATES\n\n0 timers listed.\n'; if (c.tty) c.once('timers', 'No timers here. cron does that job: `cat /etc/cron.d/backup`'); return 0; }
  const name = unit?.replace(/\.service$/, '').replace('sshd', 'ssh');
  if (/^is-(active|enabled)$/.test(verb) && units[name]) { yield verb === 'is-enabled' ? 'enabled\n' : down(name) ? 'failed\n' : 'active\n'; return verb === 'is-active' && down(name) ? 3 : 0; }
  if (verb === 'status' && !unit) { yield `* ${HOST}\n    State: degraded\n    Units: ${Object.keys(units).length} loaded\n   Failed: 1 units\n    Since: ${strftime('%a %Y-%m-%d', new Date(c.box.boot))}; ${upFor(c).d} days ago\n`; return 0; }
  if (!unit) { c.err('Too few arguments.\n'); return 1; }
  if (!units[name]) { c.err(verb === 'status' ? `Unit ${unit}.service could not be found.\n` : `Failed to ${verb} ${unit}.service: Unit ${unit}.service not found.\n`); return 4; }
  if (verb === 'status' && down(name)) { yield `${c.tty ? ansi('1;31', '*') : '*'} ${name}.service - ${units[name]}\n     Loaded: loaded (/usr/lib/systemd/system/${name}.service; enabled)\n     Active: ${c.tty ? ansi('1;31', 'failed') : 'failed'} (Result: not today) since ${strftime('%a %Y-%m-%d', new Date(c.box.boot))}; ${upFor(c).d} days ago\n`; return 3; }
  if (verb === 'status') { yield `${c.tty ? ansi('1;32', '*') : '*'} ${name}.service - ${units[name]}\n     Loaded: loaded (/usr/lib/systemd/system/${name}.service; enabled)\n     Active: ${c.tty ? ansi('1;32', 'active (running)') : 'active (running)'} since ${strftime('%a %Y-%m-%d', new Date(c.box.boot))}; ${upFor(c).d} days ago\n   Main PID: ${{ ssh: 401, cron: 386, nginx: 418, decoy: 501 }[name]} (${name})\n`; return 0; }
  if (c.s.user.uid !== 0) { c.err(`Failed to ${verb} ${name}.service: Interactive authentication required.\nSee system logs and 'systemctl status ${name}.service' for details.\n`); return 1; }
  return 0;
}
async function* crontab(c) {
  const { name, uid } = c.s.user, path = `/var/spool/cron/crontabs/${name}`, { f, rest } = opts(c, 'lreiu:'), had = c.fs.exists(c.box.users.root, '/', path);
  if (uid !== 0) { c.err(`You (${name}) are not allowed to use this program (crontab)\nSee crontab(1) for more information\n`); return 1; }
  if ((f.l || f.r) && !had) { c.err(`no crontab for ${name}\n`); return 1; }
  if (f.l) { yield toText(c.fs.data(had)); return 0; }
  if (f.r) { c.fs.remove(c.s.user, '/', path); return 0; }
  if (f.e) yield* c.sh.exec(['vim', path], c);
  else c.fs.write(c.s.user, '/', path, rest[0] && rest[0] !== '-' ? c.fs.read(c.s.user, c.s.cwd, rest[0]) : c.stdin ? await c.stdin.text() : '');
  const n = c.fs.exists(c.s.user, '/', path);
  if (!n) return 0;
  n.mode = 0o600;
  if (f.e) yield 'crontab: installing new crontab\n';
  c.once('cron', 'That is how somebody who broke in comes back tomorrow, so it is one of the first places to look. On this box the jobs wait until 3:00 AM.');
  return 0;
}
async function* getcap() { yield '/usr/bin/ping cap_net_raw=ep\n'; return 0; }
async function* power(c) {
  if (c.s.user.uid !== 0) { c.err(`Failed to set wall message, ignoring: Interactive authentication required.\nCall to ${c.name === 'reboot' ? 'Reboot' : 'PowerOff'} failed: Interactive authentication required.\n`); return 1; }
  yield `Broadcast message from root@${HOST} on ${tty(c)} (${strftime('%a %Y-%m-%d %I:%M:%S %p %Z', new Date())}):\n\nThe system will ${c.name === 'reboot' ? 'reboot' : 'power off'} now!\n`;
  await c.sleep(900);
  c.box.reboot();
  throw new Interrupt();
}

/* ---------- network: there is none, and it behaves accordingly ---------- */

const LOCAL = /^(localhost|127(\.\d+){3}|tower|192\.0\.2\.10|::1|0\.0\.0\.0|0)$/;
const isIp = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
const noCable = (c) => c.once('cable', 'This box has no cable. Nothing you type here leaves the page.');

async function* ping(c) {
  const { f, rest } = opts(c, 'c:i:W:w:s:nq46', {}, { status: 2 });
  const host = rest[0];
  if (!host) throw usage(c, 'ping: usage error: Destination address required', 2);
  if (!LOCAL.test(host)) { c.err(isIp(host) ? 'ping: connect: Network is unreachable\n' : `ping: ${host}: Temporary failure in name resolution\n`); noCable(c); return 2; }
  const ip = isIp(host) ? host : '127.0.0.1', max = f.c ? number(c, f.c, 'argument') : Infinity, t0 = performance.now(), times = [];
  yield `PING ${host} (${ip}) 56(84) bytes of data.\n`;
  try {
    for (let i = 1; i <= max; i++) {
      const ms = 0.024 + Math.random() * 0.03;
      times.push(ms);
      yield `64 bytes from ${host} (${ip}): icmp_seq=${i} ttl=64 time=${ms.toFixed(3)} ms\n`;
      if (i < max) await c.sleep(1000 * (f.i ? Math.max(0.2, +f.i) : 1));
    }
  } catch (e) {
    if (!(e instanceof Interrupt) || !c.tty) throw e;
    c.term.print(summary()); // stopped with Ctrl+C, and it still says how it went
    throw e;
  }
  yield summary();
  return 0;
  function summary() {
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    return `\n--- ${host} ping statistics ---\n${times.length} packets transmitted, ${times.length} received, 0% packet loss, time ${Math.round(performance.now() - t0)}ms\nrtt min/avg/max/mdev = ${Math.min(...times).toFixed(3)}/${avg.toFixed(3)}/${Math.max(...times).toFixed(3)}/0.006 ms\n`;
  }
}

const PORTS = [[22, 'ssh', 'OpenSSH 9.6p1 (protocol 2.0)'], [23, 'telnet', 'Linux telnetd'], [80, 'http', 'nginx 1.26.3']];
async function* nmap(c) {
  const { args } = c;
  const takes = /^-(p|oN|oX|oG|oA|T|iL|D|S|e|g)$|^--(top-ports|script|min-rate|max-rate|max-retries)$/;
  const targets = args.filter((a, i) => a[0] !== '-' && !takes.test(args[i - 1] || ''));
  const has = (re) => args.some((a) => re.test(a));
  if (!targets.length) { yield 'Nmap 7.95 ( https://nmap.org )\nUsage: nmap [Scan Type(s)] [Options] {target specification}\nTry: nmap localhost\n'; return 255; }
  if (has(/^-s[SUANFXMO]$|^-O$/) && c.s.user.uid !== 0) { c.err('You requested a scan type which requires root privileges.\nQUITTING!\n'); return 1; }
  yield `Starting Nmap 7.95 ( https://nmap.org ) at ${strftime('%Y-%m-%d %I:%M %p %Z', new Date())}\n`;
  const here = LOCAL.test(targets[0]) || /^192\.0\.2\.\d+(\/\d+)?$/.test(targets[0]) || /^127\./.test(targets[0]);
  await c.sleep(here ? 450 : 1600);
  if (!here) {
    if (!/^[\d./-]+$/.test(targets[0])) c.err(`Failed to resolve "${targets[0]}".\nWARNING: No targets were specified, so 0 hosts scanned.\n`);
    else yield 'Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn\n';
    yield `Nmap done: ${isIp(targets[0]) ? '1 IP address' : '0 IP addresses'} (0 hosts up) scanned in 1.61 seconds\n`;
    noCable(c);
    return 0;
  }
  const i = args.findIndex((a) => /^-p/.test(a)), spec = i < 0 ? '' : args[i].slice(2) || args[i + 1] || '';
  const inSpec = (p) => !spec || spec === '-' || spec.split(',').some((r) => { const m = /^(\d*)(-?)(\d*)$/.exec(r); return m && (m[2] ? p >= (+m[1] || 1) && p <= (+m[3] || 65535) : p === +m[1]); });
  const open = PORTS.filter(([p]) => inSpec(p)), ver = has(/^-(sV|sCV|sVC|A)$/), total = spec === '-' ? 65535 : spec ? spec.split(',').reduce((n, r) => { const [a, b] = r.split('-'); return n + (b === undefined ? 1 : (+b || 65535) - (+a || 1) + 1); }, 0) : 1000;
  yield `Nmap scan report for ${targets[0] === 'localhost' ? 'localhost (127.0.0.1)' : targets[0]}\nHost is up (0.000040s latency).\n`;
  if (open.some(([p]) => p === 23)) knock(c);
  if (total > open.length) yield `Not shown: ${total - open.length} closed tcp ports (${c.s.user.uid ? 'conn-refused' : 'reset'})\n`;
  if (open.length) yield `${'PORT'.padEnd(8)} STATE SERVICE${ver ? ' VERSION' : ''}\n` + open.map(([p, s, v]) => `${`${p}/tcp`.padEnd(8)} open  ${ver ? s.padEnd(7) + ' ' + v : s}\n`).join('');
  if (has(/^-(sC|sCV|sVC|A)$/) && open.some(([p]) => p === 80)) yield '|_http-title: It works\n| http-robots.txt: 1 disallowed entry \n|_/admin\n';
  yield `\nNmap done: 1 IP address (1 host up) scanned in ${(0.05 + Math.random() * 0.05).toFixed(2)} seconds\n`;
  return 0;
}

// The web server on port 80 serves /var/www/html, plus a few answers of its own.
function http(c, path) {
  const clean = path.split(/[?#]/)[0] || '/';
  if (/^\/admin\/?$/.test(clean)) return { code: 403, reason: 'Forbidden', body: '403. The admin panel moved. It did not leave an address.\n' };
  try {
    const file = c.fs.join('/', '/var/www/html' + c.fs.join('/', clean)) + (clean.endsWith('/') ? '/index.html' : '');
    return { code: 200, reason: 'OK', body: toText(c.fs.read(c.box.users['www-data'], '/', file)) };
  } catch { return { code: 404, reason: 'Not Found', body: '<html>\n<head><title>404 Not Found</title></head>\n<body><center><h1>404 Not Found</h1></center></body>\n</html>\n' }; }
}
function parseUrl(u) { const m = /^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(u); return m && { scheme: m[1] || 'http', host: m[2], port: +(m[3] || (m[1] === 'https' ? 443 : 80)), path: m[4] || '/' }; }
async function* curl(c) {
  const { f, rest } = opts(c, 'sSILvko:OX:H:A:d:u:fiL', { silent: 's', head: 'I', location: 'L', verbose: 'v', insecure: 'k', output: 'o', include: 'i', 'user-agent': 'A', data: 'd', request: 'X', header: 'H', user: 'u' }, { status: 2 });
  if (!rest.length) throw new Usage("curl: try 'curl --help' or 'curl --manual' for more information", 2);
  const u = parseUrl(rest[0]);
  if (!u) { c.err('curl: (3) URL rejected: Malformed input to a URL function\n'); return 3; }
  if (!LOCAL.test(u.host)) { c.err(isIp(u.host) ? `curl: (7) Failed to connect to ${u.host} port ${u.port} after 0 ms: Couldn't connect to server\n` : `curl: (6) Could not resolve host: ${u.host}\n`); noCable(c); return isIp(u.host) ? 7 : 6; }
  if (u.port === 22 || u.port === 23) { if (u.port === 23) knock(c); c.err('curl: (1) Received HTTP/0.9 when not allowed\n'); return 1; }
  if (u.port !== 80 || u.scheme === 'https') { c.err(`curl: (7) Failed to connect to ${u.host} port ${u.port} after 0 ms: Couldn't connect to server\n`); return 7; }
  const r = http(c, u.path), size = new TextEncoder().encode(r.body).length;
  const head = `HTTP/1.1 ${r.code} ${r.reason}\nServer: nginx/1.26.3\nContent-Type: ${/^\s*</.test(r.body) ? 'text/html' : 'text/plain'}\nContent-Length: ${size}\nX-Hello: you read headers, good\n\n`;
  if (f.v) c.err(`* Connected to ${u.host} (127.0.0.1) port 80\n> ${f.X || 'GET'} ${u.path} HTTP/1.1\n> Host: ${u.host}\n> User-Agent: ${f.A || 'curl/8.12.1'}\n> Accept: */*\n>\n${head.trimEnd().split('\n').map((l) => '< ' + l).join('\n')}\n<\n`);
  if (f.I) { yield head; return 0; }
  const out = f.O ? u.path.split('/').pop() || 'index.html' : f.o;
  if (out) { c.fs.write(c.s.user, c.s.cwd, out, r.body); return 0; }
  yield (f.i ? head : '') + r.body;
  return 0;
}
async function* wget(c) {
  const { f, rest } = opts(c, 'qO:o:P:cr', { quiet: 'q', 'output-document': 'O' });
  if (!rest.length) throw usage(c, "wget: missing URL\nUsage: wget [OPTION]... [URL]...\n\nTry `wget --help' for more options.");
  const u = parseUrl(rest[0]), stamp = strftime('%Y-%m-%d %I:%M:%S %p', new Date());
  if (!f.q) c.err(`--${stamp}--  http://${rest[0].replace(/^https?:\/\//, '')}\n`);
  if (!u || !LOCAL.test(u.host)) { c.err(`Resolving ${u?.host}... failed: Temporary failure in name resolution.\nwget: unable to resolve host address ‘${u?.host}’\n`); noCable(c); return 4; }
  if (u.port !== 80) { c.err(`Connecting to ${u.host}|127.0.0.1|:${u.port}... failed: Connection refused.\n`); return 4; }
  const r = http(c, u.path);
  if (r.code !== 200) { c.err(`Connecting to ${u.host}|127.0.0.1|:80... connected.\nHTTP request sent, awaiting response... ${r.code} ${r.reason}\n${stamp} ERROR ${r.code}: ${r.reason}.\n`); return 8; }
  const name = f.O || u.path.split('/').pop() || 'index.html';
  if (name === '-') { yield r.body; return 0; }
  c.fs.write(c.s.user, c.s.cwd, name, r.body);
  if (!f.q) c.err(`Connecting to ${u.host}|127.0.0.1|:80... connected.\nHTTP request sent, awaiting response... 200 OK\nSaving to: ‘${name}’\n\n${stamp} (12.4 MB/s) - ‘${name}’ saved [${r.body.length}]\n\n`);
  return 0;
}
async function* nc(c) {
  const { f, rest } = opts(c, 'lvnp:zuw:ke:c:q:', {});
  if (f.e || f.c) { c.err(`${c.name}: invalid option -- '${f.e ? 'e' : 'c'}'\n`); c.once('nce', 'They always take that option out. You knew that, and you tried anyway. Good.'); return 1; }
  if (f.l) {
    const port = f.p || rest.at(-1);
    if (!port) throw usage(c, 'usage: nc [-lnuvz] [-p source_port] [destination] [port]');
    if (+port < 1024 && c.s.user.uid !== 0) { c.err('nc: Permission denied\n'); return 1; }
    yield f.v ? `Listening on 0.0.0.0 ${port}\n` : '';
    await c.sleep(6000);
    c.say('Nobody is going to call. This box has no cable. Ctrl+C when you are ready.');
    for (;;) await c.sleep(1e6);
  }
  const [host, port = c.name === 'telnet' ? '23' : undefined] = rest;
  if (!host || !port) throw usage(c, 'usage: nc [-lnuvz] [-p source_port] [destination] [port]');
  if (!LOCAL.test(host)) { c.err(isIp(host) ? `nc: connect to ${host} port ${port} (tcp) failed: Network is unreachable\n` : `nc: getaddrinfo for host "${host}" port ${port}: Temporary failure in name resolution\n`); noCable(c); return 1; }
  if (f.z || /-/.test(port)) {
    const [a, b = a] = port.split('-').map(Number);
    for (const [p, s] of PORTS) if (p >= a && p <= b) { if (p === 23) knock(c); c.err(`Connection to ${host} (127.0.0.1) ${p} port [tcp/${s}] succeeded!\n`); }
    return 0;
  }
  if (!PORTS.some(([p]) => p === +port)) { c.err(`nc: connect to ${host} (127.0.0.1) port ${port} (tcp) failed: Connection refused\n`); return 1; }
  if (c.name === 'telnet') yield `Trying 127.0.0.1...\nConnected to ${host}.\nEscape character is '^]'.\n`;
  if (f.v) c.err(`Connection to ${host} (127.0.0.1) ${port} port [tcp/${PORTS.find(([p]) => p === +port)[1]}] succeeded!\n`);
  if (+port === 22) { yield 'SSH-2.0-OpenSSH_9.6p1\n'; if (!c.stdin) await c.term.readLine({ prompt: '', sig: c.sig }); yield 'Invalid SSH identification string.\n'; return 0; }
  if (+port === 80) {
    const line = c.stdin ? await c.stdin.text() : await c.term.readLine({ prompt: '', sig: c.sig });
    const m = /^(\w+)\s+(\S+)/.exec(line || '');
    const r = m ? http(c, m[2]) : { code: 400, reason: 'Bad Request', body: '400 Bad Request\n' };
    yield `HTTP/1.1 ${r.code} ${r.reason}\nServer: nginx/1.26.3\nConnection: close\n\n${r.body}`;
    return 0;
  }
  // Port 23 is a decoy: a login that never works. Nothing on this box has a reason to talk to it, so whoever does is worth a line in the log.
  knock(c);
  yield SYSTEM_NAME.replace(/ \(.*/, '') + '\n';
  const typed = c.stdin ? (await c.stdin.text()).split('\n') : null;
  for (let i = 0; i < 3; i++) {
    const ask = (prompt, hidden) => (typed ? typed.shift() || null : c.term.readLine({ prompt, hidden, sig: c.sig }));
    if (typed) yield `${HOST} login: `;
    const name = await ask(`${HOST} login: `, false);
    if (name == null) { if (typed) yield '\n'; break; }
    if (typed) yield 'Password: ';
    await ask('Password: ', true);
    await pause(c);
    c.box.log('decoy', `login attempt as ${JSON.stringify(name.trim().slice(0, 40))}, from ${c.s.user.name}`);
    yield (typed ? '\n' : '') + 'Login incorrect\n';
    if (c.tty) c.once('decoy', 'No name works here. This port is a decoy: nobody has an honest reason to knock on it, so when somebody does, I get a line in the log. It is cheap, and it is hardly ever wrong.');
  }
  yield 'Connection closed by foreign host.\n';
  return 1;
}
function knock(c) { c.box.log('decoy', `connection on port 23, from ${c.s.user.name}`); }
async function* dns(c) {
  const name = c.args.find((a) => !/^[-+@]/.test(a));
  if (!name) return 0;
  await c.sleep(300);
  if (/^(localhost|tower)$/.test(name)) { yield c.name === 'host' ? `${name} has address 127.0.0.1\n` : c.name === 'dig' ? (c.args.includes('+short') ? '127.0.0.1\n' : `;; ANSWER SECTION:\n${name}.\t\t0\tIN\tA\t127.0.0.1\n`) : `Server:\t\t127.0.0.53\nAddress:\t127.0.0.53#53\n\nName:\t${name}\nAddress: 127.0.0.1\n`; return 0; }
  c.err(c.name === 'host' ? `;; connection timed out; no servers could be reached\n` : ';; communications error to 127.0.0.53#53: timed out\n;; no servers could be reached\n');
  noCable(c);
  return 9;
}
async function* traceroute(c) { const h = c.args.find((a) => a[0] !== '-'); if (!h) throw usage(c, 'Usage: traceroute host'); if (LOCAL.test(h)) { yield `traceroute to ${h} (127.0.0.1), 30 hops max, 60 byte packets\n 1  localhost (127.0.0.1)  0.021 ms  0.006 ms  0.005 ms\n`; return 0; } c.err('traceroute: Network is unreachable\n'); noCable(c); return 1; }
async function* ip(c) {
  const what = c.args.find((a) => a[0] !== '-') || '';
  if (/^r/.test(what)) { yield 'default via 192.0.2.1 dev eth0 linkdown \n192.0.2.0/24 dev eth0 proto kernel scope link src 192.0.2.10 linkdown \n'; return 0; }
  if (/^n/.test(what)) return 0;
  yield '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN\n    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <NO-CARRIER,BROADCAST,MULTICAST,UP> mtu 1500 qdisc fq_codel state DOWN\n    link/ether 02:00:5e:00:53:0a brd ff:ff:ff:ff:ff:ff\n    inet 192.0.2.10/24 brd 192.0.2.255 scope global eth0\n';
  return 0;
}
async function* ifconfig() { yield 'eth0: flags=4099<UP,BROADCAST,MULTICAST>  mtu 1500\n        inet 192.0.2.10  netmask 255.255.255.0  broadcast 192.0.2.255\n        ether 02:00:5e:00:53:0a  txqueuelen 1000  (Ethernet)\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n'; return 0; }
async function* ss(c) {
  const root = c.s.user.uid === 0, flags = c.args.filter((a) => a[0] === '-').join(''), who = { 22: [401, 'sshd'], 23: [501, 'decoy'], 80: [418, 'nginx'] }, slim = c.tty && c.cols < 60;
  const names = /p/.test(flags) && root, udp = /u/.test(flags) && !/t|a/.test(flags);
  // Without -l or -a the real ones show connections. There are none, unless somebody used ssh to come back in.
  const rows = [...(/[la]/.test(flags) || !flags ? PORTS.map(([p]) => ['LISTEN', `0.0.0.0:${p}`, '0.0.0.0:*', who[p]]) : []), ...(/l/.test(flags) || tty(c) === 'tty1' ? [] : [['ESTAB', '127.0.0.1:51892', '127.0.0.1:22', [c.box.pids - 1, 'ssh']], ['ESTAB', '127.0.0.1:22', '127.0.0.1:51892', [c.box.pids, 'sshd']]])].filter(() => !udp);
  if (c.name === 'netstat') {
    if (names || !/p/.test(flags)) { /* everything it was asked for */ } else c.err('(Not all processes could be identified, non-owned process info\n will not be shown, you would have to be root to see it all.)\n');
    yield `Active Internet connections (${/l/.test(flags) ? 'only servers' : /a/.test(flags) ? 'servers and established' : 'w/o servers'})\n`;
    yield (slim ? 'Proto Local Address    State' : 'Proto Recv-Q Send-Q Local Address           Foreign Address         State      ') + (/p/.test(flags) && !slim ? ' PID/Program name' : '') + '\n';
    for (const [state, a, b, [pid, cmd]] of rows) { const st = state === 'ESTAB' ? 'ESTABLISHED' : state; yield (slim ? `tcp   ${a.padEnd(16)} ${st}` : `tcp        0      0 ${a.padEnd(23)} ${b.padEnd(23)} ${st.padEnd(11)}${/p/.test(flags) ? ` ${names ? `${pid}/${cmd}` : '-'}` : ''}`).trimEnd() + '\n'; }
    return 0;
  }
  const net = !/t/.test(flags) || /u/.test(flags); // which protocol is only worth a column when there may be two
  yield (net ? 'Netid ' : '') + (slim ? 'State  Local Address:Port' : 'State  Recv-Q Send-Q  Local Address:Port       Peer Address:Port') + (names && !slim ? '  Process' : '') + '\n';
  for (const [state, a, b, [pid, cmd]] of rows) yield (net ? 'tcp   ' : '') + (slim ? `${state.padEnd(6)} ${a}` : `${state.padEnd(6)} 0      ${(state === 'LISTEN' ? '128' : '0').padEnd(6)} ${a.padStart(19)} ${b.padStart(23)}${names ? `  users:(("${cmd}",pid=${pid},fd=3))` : ''}`).trimEnd() + '\n';
  return 0;
}

async function* ssh(c) {
  const { f, rest } = opts(c, 'i:p:l:o:vVNTfL:R:D:J:Aqt', {}, { status: 255, stop: true });
  if (f.V) { c.err('OpenSSH_9.6p1, OpenSSL 3.0.13 30 Jan 2024\n'); return 0; }
  if (!rest.length) { c.err('usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-i identity_file] [-l login_name]\n           [-p port] destination [command [argument ...]]\n'); return 255; }
  const [, user = f.l || c.s.user.name, host] = /^(?:ssh:\/\/)?(?:([^@]+)@)?([^/:]+)/.exec(rest[0]) || [];
  if (!host) { c.err('ssh: Could not resolve hostname : Name or service not known\n'); return 255; }
  if (!LOCAL.test(host)) { c.err(isIp(host) ? `ssh: connect to host ${host} port ${f.p || 22}: Network is unreachable\n` : `ssh: Could not resolve hostname ${host}: Temporary failure in name resolution\n`); noCable(c); return 255; }
  if (f.p && f.p !== '22') { c.err(`ssh: connect to host ${host} port ${f.p}: Connection refused\n`); return 255; }
  if (!c.tty) { c.err('Host key verification failed.\n'); return 255; }
  if (f.i) {
    try {
      const { node } = c.fs.find(c.s.user, c.s.cwd, f.i);
      if (!c.fs.can(c.s.user, node, 4)) throw new FsError('EACCES');
      if (node.mode & 0o077) {
        const bar = '@'.repeat(Math.min(59, c.cols - 1));
        c.err(`${bar}\n@${'WARNING: UNPROTECTED PRIVATE KEY FILE!'.padStart((bar.length + 37) >> 1).padEnd(bar.length - 2)}@\n${bar}\nPermissions ${(node.mode & 0o777).toString(8).padStart(4, '0')} for '${f.i}' are too open.\nIt is required that your private key files are NOT accessible by others.\nThis private key will be ignored.\nLoad key "${f.i}": bad permissions\n`);
        c.once('keymode', 'Everybody meets this message once. `man chmod` if it is your first time.');
      } else {
        c.err(`Load key "${f.i}": error in libcrypto\n`);
        c.once('keybad', 'Permissions fixed, very proper. It is still a bad key. Read what is inside it: `base64 -d` helps.');
      }
    } catch (e) { c.err(`Warning: Identity file ${f.i} not accessible: ${e.message}.\n`); }
  }
  const to = c.box.users[user];
  if (user === 'root') { c.box.refused('root'); c.box.log('sshd', `Connection closed by authenticating user root 127.0.0.1 port 51890 [preauth]`); c.err(`${user}@${host}: Permission denied (publickey).\n`); return 255; }
  for (let i = 0; i < 3; i++) {
    const pw = await c.term.readLine({ prompt: `${user}@${host}'s password: `, hidden: true, sig: c.sig });
    await pause(c);
    if (pw != null && to?.password?.(pw)) {
      c.box.log('sshd', `Accepted password for ${user} from 127.0.0.1 port 51892 ssh2`);
      c.box.log('sshd', `pam_unix(sshd:session): session opened for user ${user}(uid=${to.uid}) by ${user}(uid=0)`);
      c.box.became(to, 'ssh');
      if (rest.length > 1) return yield* c.sh.script(rest.slice(1).join(' '), { ...c, s: c.box.loginSession(to, { cwd: to.home, login: true, cmd: `ssh ${rest[0]}` }) });
      yield c.box.motd();
      const st = await c.box.interactive(c.box.loginSession(to, { cwd: to.home, login: true, cmd: `ssh ${rest[0]}` }));
      yield `Connection to ${host} closed.\n`;
      return st;
    }
    c.box.log('sshd', `Failed password for ${to ? '' : 'invalid user '}${user} from 127.0.0.1 port 51892 ssh2`);
    if (i < 2) c.err('Permission denied, please try again.\n');
    c.box.wrongPassword(user, pw ?? '');
  }
  c.err(`${user}@${host}: Permission denied (publickey,password).\n`);
  return 255;
}

/* ---------- things people type out of habit ---------- */

async function* neofetch(c) {
  const u = upFor(c), n = navigator.hardwareConcurrency, root = c.s.user.uid === 0;
  const art = facade({ at: c.s.cwd, root }).map((l) => l.map(([k, text]) => (k ? ansi(k, text) : text)).join(''));
  const info = [
    ansi(root ? '1;31' : '1;33', `${c.s.user.name}@${HOST}`), '-'.repeat(c.s.user.name.length + HOST.length + 1), ['OS', SYSTEM_NAME], ['Host', 'one browser tab'], ['Kernel', KERNEL], ['Uptime', `${u.d} days, ${u.h} hours`],
    ['Shell', c.s.shell], ['Screen', `${innerWidth}x${innerHeight}`], ['Terminal', `${c.cols} columns`], ['CPU', `yours${n ? `, ${n} threads` : ''}`], ['Network', 'no cable'], ['Updates', '14, told to wait'],
  ].map((x) => (typeof x === 'string' ? x : `${ansi('1;36', x[0])}: ${x[1]}`));
  const side = c.cols >= 62;
  const wide = Math.max(...art.map((l) => strip(l).length));
  if (side) for (let i = 0; i < Math.max(art.length, info.length); i++) { const l = art[i] ?? ''; yield `${l}${' '.repeat(wide - strip(l).length)}   ${info[i] ?? ''}\n`; }
  else yield art.join('\n') + '\n\n' + info.join('\n') + '\n';
  return 0;
}

export const SYSTEM = {
  id: { run: id }, whoami: { run: whoami }, groups: { run: async function* (c) { const u = c.args[0] ? c.box.users[c.args[0]] : c.s.user; if (!u) { c.err(`groups: ‘${c.args[0]}’: no such user\n`); return 1; } yield (c.args[0] ? `${u.name} : ` : '') + groupsOf(c, u).map((g) => g.name).join(' ') + '\n'; return 0; } }, who: { run: who }, w: { run: w }, last: { run: last }, lastb: { run: last }, users: { run: async function* () { yield 'guest\n'; return 0; } }, tty: { run: async function* (c) { yield `/dev/${tty(c)}\n`; return 0; } },
  su: { run: su, suid: true }, sudo: { run: sudo, suid: true }, sudoedit: { run: sudo, link: 'sudo', hide: true }, passwd: { run: passwd, suid: true }, ssh: { run: ssh }, bash: { run: bash }, sh: { run: bash }, dash: { run: bash, hide: true },
  ps: { run: ps }, pstree: { run: pstree }, top: { run: top }, htop: { run: top, hide: true }, pgrep: { run: pgrep }, pkill: { run: pgrep }, killall: { run: pgrep, hide: true },
  hostname: { run: hostname }, uname: { run: uname }, arch: { run: async function* () { yield 'x86_64\n'; return 0; }, hide: true }, nproc: { run: async function* () { yield (navigator.hardwareConcurrency || 1) + '\n'; return 0; }, hide: true }, uptime: { run: uptime }, date: { run: date }, free: { run: free }, mount: { run: mount, suid: true }, lsblk: { run: lsblk }, lscpu: { run: lscpu }, dmesg: { run: dmesg }, journalctl: { run: journalctl }, systemctl: { run: systemctl }, service: { run: (c) => systemctl({ ...c, args: c.args[0] === '--status-all' ? [] : [c.args[1] || 'status', c.args[0]].filter(Boolean) }), dir: '/usr/sbin', hide: true }, crontab: { run: crontab },
  getcap: { run: getcap, dir: '/usr/sbin' }, reboot: { run: power, dir: '/usr/sbin' }, shutdown: { run: power, dir: '/usr/sbin' }, poweroff: { run: power, dir: '/usr/sbin', hide: true }, halt: { run: power, dir: '/usr/sbin', hide: true },
  ping: { run: ping }, nmap: { run: nmap }, curl: { run: curl }, wget: { run: wget }, nc: { run: nc }, netcat: { run: nc, hide: true }, ncat: { run: nc, hide: true }, telnet: { run: nc, hide: true }, dig: { run: dns }, nslookup: { run: dns }, host: { run: dns, hide: true }, traceroute: { run: traceroute }, ip: { run: ip }, ifconfig: { run: ifconfig, dir: '/usr/sbin' }, ss: { run: ss }, netstat: { run: ss },
  neofetch: { run: neofetch }, fastfetch: { run: neofetch, hide: true }, env: { run: env }, printenv: { run: env }, sleep: { run: sleep }, echo: { run: echo }, printf: { run: printf }, test: { run: test }, '[': { run: test, hide: true }, pwd: { run: pwd, hide: true }, kill: { run: kill, hide: true }, true: { run: async function* () { return 0; } }, false: { run: async function* () { return 1; } },
};

export const BUILTINS = { ...INSIDE, kill };
export { linesOf, inputs, columns, human, link };
