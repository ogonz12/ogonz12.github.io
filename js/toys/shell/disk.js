// What is on the disk: users, files and the small story they tell.
// Anything long, or that depends on the time, is a function that runs when the file is read.
import { toB64 } from './bytes.js';
import { strftime } from './kit.js';
import { walkTree } from './files.js';
import { archive, wrap } from './pack.js';
import { rng } from '../../core.js';
import { ME } from '../../me.js';

const DAY = 864e5;
export const HOST = 'tower', SYSTEM_NAME = 'Tower OS 1.0 (Mezzanine)', KERNEL = '6.12.0-tower-amd64';

/* ---------- people ---------- */

// The password is only ever stored the way the story stores it: badly.
export const LEAKED = 'a2V5LXVuZGVyLXRoZS1tYXQ=';
const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

// The hashes in /etc/shadow are real ones (yescrypt), for whoever takes them home to a cracker.
export const USERS = {
  __proto__: null,
  root: { name: 'root', uid: 0, gid: 0, gids: [0], home: '/root', shell: '/bin/bash', gecos: 'root' },
  daemon: { name: 'daemon', uid: 1, gid: 1, gids: [1], home: '/usr/sbin', shell: '/usr/sbin/nologin', gecos: 'daemon' },
  mail: { name: 'mail', uid: 8, gid: 8, gids: [8], home: '/var/mail', shell: '/usr/sbin/nologin', gecos: 'mail' },
  'www-data': { name: 'www-data', uid: 33, gid: 33, gids: [33], home: '/var/www', shell: '/usr/sbin/nologin', gecos: 'www-data' },
  sshd: { name: 'sshd', uid: 101, gid: 65534, gids: [65534], home: '/run/sshd', shell: '/usr/sbin/nologin', gecos: '' },
  analyst: { name: 'analyst', uid: 1000, gid: 1000, gids: [1000, 4], home: '/home/analyst', shell: '/bin/bash', gecos: ME.name, password: (pw) => pw.trim() === decode(LEAKED), hash: '$y$j9T$3vN1cQ0u8mRk2sXwYb5Ze/$aLLdsqBx.COWezAk/zoMp6/FYwQpIwBaJCni4hIHd07' },
  guest: { name: 'guest', uid: 1001, gid: 1001, gids: [1001], home: '/home/guest', shell: '/bin/bash', gecos: 'You', password: (pw) => pw.trim() === 'guest', hash: '$y$j9T$Tk7wq2Zr0NfLc4HsVd8Bm.$6UTm0I0rT/INUQPCBhS1mdoDCSFejK.p/Kyvh4fct/C' },
  nobody: { name: 'nobody', uid: 65534, gid: 65534, gids: [65534], home: '/nonexistent', shell: '/usr/sbin/nologin', gecos: 'nobody' },
};
export const GROUPS = { __proto__: null, root: 0, daemon: 1, adm: 4, mail: 8, 'www-data': 33, shadow: 42, crontab: 105, analyst: 1000, guest: 1001, nogroup: 65534 };

// The one flag that lives here. Shifted, so that View Source does not spoil it.
export const rootFlag = () => [82, 77, 132, 126, 126, 129, 137, 119, 127, 127, 143, 135, 140, 167].map((n, i) => String.fromCharCode(n - 3 * (i + 1))).join('');

/* ---------- programs ---------- */

// Bytes that look enough like a compiled program for file, strings and xxd.
function elf(name, size, extra = []) {
  const head = [0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0x3e, 0, 1, 0, 0, 0, 0x40, 0x10, 0, 0, 0, 0, 0, 0, 0x40];
  const words = ['/lib64/ld-linux-x86-64.so.2', 'libc.so.6', '__libc_start_main', '__cxa_finalize', 'GLIBC_2.34', ...extra, `Usage: ${name} [OPTION]... [FILE]...`, '.shstrtab', '.interp', '.dynsym', '.dynstr', '.text', '.rodata', '.data', '.bss', '.comment'];
  let seed = 7;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const random = rng(seed), out = new Uint8Array(size);
  // Mostly unprintable, so that strings finds the words and very little else.
  for (let i = head.length; i < size; i++) { const r = random(); out[i] = r < 0.45 ? 0 : r < 0.8 ? 128 + ((r * 997) & 31) : (r * 9973) & 31; }
  out.set(head);
  const enc = new TextEncoder();
  words.forEach((w, i) => { const b = enc.encode(w); const at = Math.min(size - b.length - 2, 0x1c0 + Math.floor((i / words.length) * (size - 0x200)) + i * 3); out[at - 1] = 0; out.set(b, at); out[at + b.length] = 0; });
  return out;
}

/* ---------- the files ---------- */

// The last time it was 3:00 AM, when the jobs run. An hour later the night is over and its log is complete.
export const lastNight = (now) => { const d = new Date(now); d.setHours(3, 0, 0, 0); if (+d + 36e5 > now) d.setDate(d.getDate() - 1); return +d; };
export const REPAIR = 444e5; // so long before that, at 2:40 PM, analyst gave himself the sudo rule

export function fillDisk(fs, { commands, now, authLog, past, motd }) {
  const born = now - 214 * DAY; // when the box was installed
  const three = lastNight(now);
  // People change files in the afternoon. Only the jobs run at night, and those bring their own time.
  const day = (age, path) => { if (age < 1) return now - age * DAY; const d = new Date(now - age * DAY); d.setHours(14, 5 + (path.length * 7) % 110, (path.length * 13) % 60, 0); return +d; };
  const own = (o) => { const [u, g = u] = o.split(':'); return { uid: USERS[u].uid, gid: GROUPS[g] }; };
  const put = (path, type, mode, owner, rest = {}, age = 214) => fs.plant(path, { type, mode, ...own(owner), mtime: day(age, path), ...rest });
  const dir = (path, mode = 0o755, owner = 'root', age) => put(path, 'd', mode, owner, {}, age);
  const file = (path, data, mode = 0o644, owner = 'root', age) => put(path, 'f', mode, owner, { data }, age);
  const link = (path, target) => put(path, 'l', 0o777, 'root', { target });
  const story = (path, text, ...rest) => file(path, () => text + '\n', ...rest);

  for (const d of ['/boot', '/dev', '/etc', '/home', '/media', '/mnt', '/opt', '/proc', '/run', '/srv', '/sys', '/usr', '/usr/bin', '/usr/sbin', '/usr/lib', '/usr/local', '/usr/local/bin', '/usr/local/sbin', '/usr/share', '/usr/share/doc', '/var', '/var/lib', '/var/log', '/var/cache', '/var/spool']) dir(d);
  dir('/tmp', 0o1777, 'root', 0);
  dir('/dev/shm', 0o1777, 'root', 0);
  dir('/lost+found', 0o700);
  for (const [a, b] of [['/bin', 'usr/bin'], ['/sbin', 'usr/sbin'], ['/lib', 'usr/lib'], ['/lib64', 'usr/lib'], ['/var/run', '/run']]) link(a, b);

  /* programs: one file per command */
  for (const [name, cmd] of Object.entries(commands)) {
    const at = `${cmd.dir || '/usr/bin'}/${name}`;
    const size = 18000 + ((name.length * 7919 + name.charCodeAt(0) * 613) % 160) * 904;
    if (cmd.link) link(at, cmd.link);
    else if (cmd.script) put(at, 'f', 0o755, 'root', { run: name, data: () => '#!/bin/bash\n# This one is not really on the disk. It lives in the page, next to the rest of the site.\n' });
    else put(at, 'f', cmd.suid ? 0o4755 : 0o755, 'root', { run: name, bytes: size, data: () => elf(name, size, cmd.strings || []) });
  }
  // The usual set-uid programs, so that find -perm -4000 looks right.
  for (const p of ['/usr/bin/chfn', '/usr/bin/chsh', '/usr/bin/gpasswd', '/usr/bin/newgrp', '/usr/bin/umount', '/usr/lib/openssh/ssh-keysign']) put(p, 'f', 0o4755, 'root', { run: 'stub', bytes: 52880, data: () => elf(p, 52880) });

  /* /etc */
  const E = '/etc/';
  file(E + 'hostname', HOST + '\n');
  file(E + 'hosts', `127.0.0.1\tlocalhost\n127.0.1.1\t${HOST}\n# 192.0.2.10 is this box too, once somebody plugs it back in\n`);
  file(E + 'os-release', `PRETTY_NAME="${SYSTEM_NAME}"\nNAME="Tower OS"\nVERSION_ID="1.0"\nVERSION="1.0 (Mezzanine)"\nID=tower\nID_LIKE=debian\n`);
  file(E + 'issue', 'Tower OS 1.0 \\n \\l\n');
  file(E + 'motd', motd, 0o644, 'root', 0);
  file(E + 'passwd', Object.values(USERS).map((u) => `${u.name}:x:${u.uid}:${u.gid}:${u.gecos}:${u.home}:${u.shell}\n`).join(''));
  file(E + 'group', Object.entries(GROUPS).map(([g, id]) => `${g}:x:${id}:${g === 'adm' ? 'analyst' : ''}\n`).join(''));
  put(E + 'shadow', 'f', 0o640, 'root:shadow', { data: Object.values(USERS).map((u) => `${u.name}:${u.hash ?? '*'}:${Math.floor(born / DAY)}:0:99999:7:::\n`).join('') });
  file(E + 'shells', '/bin/sh\n/bin/bash\n/bin/dash\n');
  file(E + 'resolv.conf', () => `# It was DNS.\nnameserver 127.0.0.53\n`);
  file(E + 'fstab', '/dev/vda1  /         ext4   defaults,errors=remount-ro  0 1\ntmpfs      /dev/shm  tmpfs  defaults,nosuid,nodev       0 0\n');
  file(E + 'profile', 'PATH="/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/usr/sbin"\nexport PATH\numask 022\n');
  file(E + 'crontab', '# m h  dom mon dow  user  command\n17 *  *   *   *    root  run-parts /etc/cron.hourly\n');
  dir(E + 'cron.hourly');
  put('/var/spool/cron/crontabs', 'd', 0o1730, 'root:crontab');
  file(E + 'cron.d/backup', '# m h  dom mon dow  user  command\n0  3  *   *   *    root  /usr/local/sbin/backup.sh\n30 3  *   *   *    root  /usr/local/sbin/report.sh\n');
  put(E + 'sudoers', 'f', 0o440, 'root', { data: () => `Defaults\tenv_reset\nDefaults\tmail_badpass\nDefaults\tsecure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"\nDefaults\tuse_pty\n\nroot\tALL=(ALL:ALL) ALL\n\n# So I can read one log. Only less. What could less do.\nanalyst\tALL=(root) NOPASSWD: /usr/bin/less /var/log/backup.log\n`, mtime: three - REPAIR - 6e4 });
  file(E + 'ssh/sshd_config', () => `Port 22\nPermitRootLogin prohibit-password\nPasswordAuthentication yes   # I know.\nX11Forwarding no\nSubsystem sftp /usr/lib/openssh/sftp-server\n\nMatch User root\n    PasswordAuthentication no\n`);
  const conf = () => `# /etc/backup.conf\n# Settings for the jobs that cron runs.\n\n[jobs]\nbackup   = 3:00 AM\nreport   = 3:30 AM\nkeep     = 3 copies\n\n[account]\nuser     = analyst\n# Encrypted, so this is fine.\npassword = ${LEAKED}\n`;
  put(E + 'backup.conf', 'f', 0o640, 'root:analyst', { data: conf }, 31);

  /* the jobs */
  file('/usr/local/sbin/backup.sh', () => `#!/bin/bash\n# Copies the config somewhere safe.\n# "Safe" is doing a lot of work in that sentence.\ncp /etc/backup.conf /var/backups/backup.conf.bak\nchmod 644 /var/backups/backup.conf.bak\ntar czf /var/backups/home-$(date +%F).tar.gz /home\n`, 0o755);
  file('/usr/local/sbin/report.sh', () => `#!/bin/bash\n# Writes a report. Reports are written so that they exist.\necho "report: done" >> /var/log/backup.log\n`, 0o755);

  /* /var */
  put('/var/backups', 'd', 0o755, 'root', { mtime: three + 4000 });
  put('/var/backups/backup.conf.bak', 'f', 0o644, 'root', { data: conf, mtime: three + 4000 });
  story('/var/backups/passwords.txt',
    'If you are reading this, hello.\n\nThis file is a canary. There are no passwords in it. Nobody has an honest reason to open it, so when somebody does, an alert goes off and I know which file, which account and which minute.\n\nIt is the cheapest detection I know. Put one on your own file server.\n\nYou can keep going. I will pretend I did not see it.', 0o644, 'root', 96);
  put('/var/log/backup.log', 'f', 0o600, 'root', { data: () => nightLog(three), mtime: three + 30 * 6e4 });
  put('/var/log/auth.log', 'f', 0o640, 'root:adm', { data: authLog }, 0);
  put('/var/log/syslog', 'f', 0o640, 'root:adm', { data: () => sysLog(three), mtime: three + 30 * 6e4 });
  file('/var/log/web.log', webLog(), 0o644, 'root', 0);
  dir('/var/mail', 0o2775, 'root:mail');
  put('/var/mail/guest', 'f', 0o660, 'guest:mail', { data: () => phish(now) }, 0.3);
  file('/var/www/html/index.html', () => `<!doctype html>\n<html>\n<head><title>It works</title></head>\n<body>\n<h1>It works</h1>\n<p>That is all it does.</p>\n<!-- You read page source. Good. Now do it to the big page, the one this terminal lives in. -->\n</body>\n</html>\n`);
  file('/var/www/html/robots.txt', () => `User-agent: *\nDisallow: /admin\n# Please do not look there.\n`);
  file('/var/www/html/.env', () => `APP_ENV=production\nDB_PASSWORD=you-are-not-the-first-to-look-here-today\n`);

  /* guest */
  const G = '/home/guest/';
  dir('/home/guest', 0o755, 'guest', 0);
  story(G + 'note.txt',
    'Hi, whoever you are.\n\nThe guest account is for looking around. Break what you like.\n\nOne thing really is broken: the job that copies the config every night leaves the copy in the backups folder, where anybody can read it. It is on my list. The list is long.\n\n' + ME.name.split(' ')[0], 0o644, 'guest', 12);
  file(G + 'resume.txt', () => commands.resume.text(), 0o644, 'guest', 12);
  story(G + '.not_a_flag', 'This is not a flag. But you look for hidden files, so we will get along.', 0o644, 'guest', 12);
  file(G + '.bashrc', () => `# If you came here for a flag: no. For an alias: yes.\nalias ll='ls -l'\nalias la='ls -la'\nalias l='ls -CF'\n`, 0o644, 'guest', 12);
  file(G + '.profile', '[ -f ~/.bashrc ] && . ~/.bashrc\n', 0o644, 'guest', 12);
  file(G + '.bash_history', () => past('guest'), 0o600, 'guest', 0);
  dir(G + '.ssh', 0o700, 'guest', 12);
  file(G + '.ssh/id_rsa_old', () => `-----BEGIN OPENSSH PRIVATE KEY-----\n${toB64('Nice find, but this key opens nothing. It has not since I changed the locks. The note in the home folder is a better use of your time.').replace(/.{1,64}/g, '$&\n')}-----END OPENSSH PRIVATE KEY-----\n`, 0o644, 'guest', 12);

  /* analyst */
  const O = '/home/analyst/';
  put('/home/analyst', 'd', 0o750, 'analyst', { mtime: three - REPAIR + 72e4 });
  put(O + 'todo.txt', 'f', 0o644, 'analyst', { mtime: three - REPAIR - 3e4, data: () => '[ ] take my password out of backup.conf.bak\n[ ] change my password, in case somebody got there first\n[x] let myself read backup.log with sudo. Only with less. less is harmless.\n[ ] look up what less can do\n' });
  put(O + '.bash_history', 'f', 0o600, 'analyst', { mtime: three - REPAIR + 72e4, data: () => `cd /var/backups\nls -l\ncat backup.conf.bak\ncd\nvim todo.txt\n:q\n:q!\nsudo less /var/log/backup.log\nman less\nexit\n${past('analyst')}` });
  file(O + '.bashrc', "alias ll='ls -l'\nalias la='ls -la'\n", 0o644, 'analyst', 200);
  dir(O + 'notes', 0o755, 'analyst', 40);
  story(O + 'notes/README.txt', 'One page per trick. How it is done, then how it gets caught. Both halves or it does not count.', 0o644, 'analyst', 40);
  for (const [name, text] of NOTES) story(`${O}notes/${name}.txt`, text, 0o644, 'analyst', 40);

  // What backup.sh packed on the last three nights. todo.txt is only in the newest one.
  const homes = [...walkTree(fs, { uid: 0 }, fs.at(['home']), '/home')].map(({ node, path }) => ({ path, node: { ...node } }));
  const names = { nameOf: (id) => Object.values(USERS).find((u) => u.uid === id).name, groupOf: (id) => Object.keys(GROUPS).find((g) => GROUPS[g] === id) };
  for (const n of [0, 1, 2]) {
    const night = three - n * DAY;
    let b;
    const data = () => b ??= wrap(archive(homes.filter(({ node }) => node.type === 'd' || node.mtime <= night).map(({ node, path }) => ({ path, node: { ...node, mtime: Math.min(node.mtime, night) } })), names));
    put(`/var/backups/home-${strftime('%F', new Date(night))}.tar.gz`, 'f', 0o600, 'root', { data, what: 'gzip compressed data, from Unix', mtime: night + 4000 });
  }

  /* root */
  dir('/root', 0o700, 'root', 6);
  put('/root/flag.txt', 'f', 0o600, 'root', { data: () => rootFlag() + '\n' }, 6);
  put('/root/why.txt', 'f', 0o600, 'root', { data: () => 'I built this box because I like both sides of the screen. Breaking in is the quickest way to learn what to look for. You just did the loud version.\n\nThree things would have stopped you: a copy that only root can read, one password for the job and another for the person, and a log that the group adm may read, so that nobody needs sudo for it. NOEXEC in front of less would have stopped the shell, but not :e and this folder.\n' }, 6);
  put('/root/.bashrc', 'f', 0o600, 'root', { data: "alias ls='ls --color=auto'\n" });

  /* devices and /proc */
  const dev = (name, data) => put('/dev/' + name, 'c', 0o666, 'root', { data, endless: typeof data === 'function' }, 0);
  dev('null', '');
  dev('zero', () => new Uint8Array(4096));
  for (const t of ['tty', 'tty1']) dev(t, '');
  for (const r of ['random', 'urandom']) dev(r, () => { const b = new Uint8Array(4096); for (let i = 0; i < b.length; i++) b[i] = Math.random() * 256; return b; });
  dir('/dev/pts', 0o755, 'root', 0);
  const proc = (name, data) => put('/proc/' + name, 'f', 0o444, 'root', { data }, 0);
  proc('version', `Linux version ${KERNEL} (one browser tab) #1 SMP PREEMPT_DYNAMIC\n`);
  proc('uptime', () => { const s = (Date.now() - (now - 4.2 * DAY)) / 1000; return `${s.toFixed(2)} ${(s * 0.99).toFixed(2)}\n`; });
  proc('loadavg', '0.08 0.03 0.01 1/64 2231\n');
  proc('cmdline', 'quiet splash please\n');
  proc('cpuinfo', () => Array.from({ length: navigator.hardwareConcurrency || 2 }, (_, i) => `processor\t: ${i}\nmodel name\t: Borrowed from your device\n\n`).join(''));
  proc('meminfo', 'MemTotal:         524288 kB\nMemFree:          206233 kB\nMemAvailable:     363520 kB\n');
  put(`/boot/vmlinuz-${KERNEL}`, 'f', 0o600, 'root', { data: new Uint8Array(0), bytes: 9187328, what: 'Linux kernel x86 boot executable bzImage' });
  story('/usr/share/doc/tower/README', 'tower is a practice box. The three mistakes on it are common ones: a readable backup, an encoding used as a lock, and one sudo rule that was a little too kind.');
  file('/usr/share/wordlists/rockyou.txt', '123456\n12345\n123456789\npassword\niloveyou\nprincess\n1234567\nrockyou\n12345678\nabc123\n', 0o644);
  fs.root.mtime = born;
}

/* ---------- longer texts ---------- */

// Notes in /home/analyst/notes: how it is done, how it gets caught.
const NOTES = [
  ['kerberoasting',
    'How it is done\nAny user in the domain may ask for a service ticket. Part of that ticket is encrypted with a key made from the service account\'s password. Take it home and guess the password there. Nobody sees the guessing.\n\nHow it gets caught\nEvent 4769: one user asking for many services in a short time, often with RC4 (0x17) on a network where everything else uses AES. A decoy service account that nobody should ever ask for makes it easy. Long random service passwords, or managed accounts, make it pointless.'],
  ['dcsync',
    'How it is done\nWith the right permissions, an account can ask a domain controller for password hashes the way another domain controller would. Nothing is installed on the server and no file is copied.\n\nHow it gets caught\nReplication should only come from domain controllers, and from the account that syncs the directory to the cloud if there is one. Event 4662 naming the replication rights, from anybody else, is a very bad day. Check who holds those rights before somebody else does.'],
  ['inbox-rules',
    'How it is done\nSomebody gets into a mailbox. The first thing many of them do is create an inbox rule: anything with the word invoice goes to RSS Feeds and is marked as read. The owner sees a quiet morning.\n\nHow it gets caught\nNew-InboxRule and Set-InboxRule in the audit log. Look at names like a single dot, folders nobody uses, and rules that delete. Then look at the sign-in that came just before.'],
  ['lolbins',
    'How it is done\nWhy bring a tool when Windows comes with so many. certutil downloads, mshta runs scripts, rundll32 runs nearly anything. All signed, all already there.\n\nHow it gets caught\nThe file is clean, so judge the behavior: who started it, with what command line, and what it did on the network. certutil talking to the internet is rarely about certificates.'],
  ['impossible-travel',
    'How it is done\nA stolen session cookie signs in from another country ten minutes after its owner signed in from home. No password needed, no second factor asked.\n\nHow it gets caught\nThe distance is only the doorbell. Most of the time it is a VPN or a phone network. Compare the device, the browser and the session, then read what the account did in the next hour. The next hour tells you.'],
];

// /var/log/backup.log: nine days in the life of a small server. Newest last.
function nightLog(now) {
  const nights = [
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', '214 files copied. 212 of them are screenshots.'], ['3:00:05', 'backup', 'made the copy readable for everybody. Nobody remembers why.'], ['3:30:00', 'report', '0 problems, 3 opinions.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:03', 'backup', 'nothing has changed since last night. Copied it anyway.'], ['3:12:41', 'clock', 'adjusted by 0.4 seconds. Two logs that disagree about the time are a long afternoon for somebody.'], ['3:30:00', 'report', 'guest logged in, typed ls eleven times and left.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:15:00', 'disk', '61 percent full. Most of it is logs about the disk.'], ['3:30:00', 'report', 'the disk is worried about the disk.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:22:10', 'net', '1204 login attempts from strangers. The favorite password is still 123456.'], ['3:22:11', 'net', 'one of them tried "please". Admired, and denied.'], ['3:30:00', 'report', 'manners are not a credential.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:05:00', 'backup', 'restored one file as a test. It worked. Writing this down because nobody ever writes this down.'], ['3:30:00', 'report', 'a backup nobody has restored is a rumor.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:18:00', 'cron', 'ran test2_final. It has run every night since the beginning. Nobody knows what it does.'], ['3:18:01', 'cron', 'nobody will be the one to turn it off.'], ['3:30:00', 'report', '0 problems that we know of.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:09:30', 'canary', 'somebody opened passwords.txt. It has no passwords in it, only a bell.'], ['3:30:00', 'report', 'one curious person. The bell works.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done'], ['3:14:00', 'update', '14 packages can be upgraded. They have been told to wait.'], ['3:30:00', 'report', 'strangers can read the list of what has not been upgraded, too.'], ['2:40:00 PM', 'sudo', 'analyst may now read this log with less. What could less do.']],
    [['3:00:00', 'backup', 'starting'], ['3:00:04', 'backup', 'done. backup.conf.bak is in the usual place.'], ['3:30:00', 'report', 'quiet night.']],
  ];
  let out = '';
  nights.forEach((lines, i) => {
    out += `== ${strftime('%a %b %e %Y', new Date(now - (nights.length - 1 - i) * DAY))} ==\n`;
    for (const [at, who, what] of lines) out += `${/M$/.test(at) ? at : at + ' AM'}  ${who}: ${what}\n`;
    out += '\n';
  });
  return out + 'That is the whole log. Most people never read this far. Most people are not analysts.\n';
}

function sysLog(now) {
  const day = strftime('%b %e', new Date(now));
  return [['03:00:00', 'CRON[2104]', '(root) CMD (/usr/local/sbin/backup.sh)'], ['03:00:04', 'backup[2106]', 'copied /etc/backup.conf to /var/backups/backup.conf.bak (mode 0644)'], ['03:14:00', 'updates[2113]', '14 packages can be upgraded, none was'], ['03:30:00', 'CRON[2119]', '(root) CMD (/usr/local/sbin/report.sh)'], ['03:41:00', 'kernel', 'eth0: Link is Down']].map(([a, p, m]) => `${day} ${a} AM ${HOST} ${p}: ${m}\n`).join('');
}

// Good for: cut -d' ' -f3 /var/log/web.log | sort | uniq -c | sort -rn
// The line that happens once is the one worth reading.
function webLog() {
  const random = rng(41), ips = ['203.0.113.77', '203.0.113.77', '198.51.100.9', '203.0.113.140', '192.0.2.201'], paths = ['/wp-login.php', '/wp-login.php', '/.env', '/phpmyadmin/', '/robots.txt', '/', '/favicon.ico', '/admin'];
  const lines = Array.from({ length: 58 }, () => { const p = paths[Math.floor(random() * paths.length)]; return `${ips[Math.floor(random() * ips.length)]} GET ${p} ${{ '/': 200, '/robots.txt': 200, '/.env': 200, '/admin': 403 }[p] ?? 404}`; });
  lines.splice(37, 0, '198.51.100.23 GET /backups/backup.conf.bak 404');
  return lines.join('\n') + '\n';
}

function phish(now) {
  return `Return-Path: <bounce-4471@mailer.invoice-portal.example>\nReceived-SPF: fail\nFrom: "IT Helpdesk" <helpdesk@invoice-portal.example>\nTo: guest@${HOST}\nSubject: URGENT: your mailbox will be deleted today\nDate: ${strftime('%a, %e %b %Y', new Date(now - 0.3 * DAY))}\n\nDear valued guest,\n\nWe found a problem with your mailbox. To avoid losing your messages, confirm your password in the next 30 minutes:\n\n  https://tower-login.invoice-portal.example/confirm\n\nPlease do not share this email with your security team.\n\nRegards,\nThe IT Helpdesk\n`;
}
