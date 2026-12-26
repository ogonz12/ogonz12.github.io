// Commands about files and folders. Messages follow GNU coreutils and findutils.
import { opts, usage, ansi, columns, human, strftime, moment, inputs, number, toBytes, toText, strip } from './kit.js';
import { unescapeC } from './parse.js';
import { FsError, MAX_PATH, modeString, byName, wildcard } from './fs.js';
import { Usage, quoted } from './bash.js';
import { compile } from './regex.js';

/* ---------- helpers ---------- */

const HALF_YEAR = 182 * 864e5;
export const lsDate = (ms, now) => {
  const d = new Date(ms);
  return now - ms > HALF_YEAR || ms > now + 6e4 ? strftime('%b %e     %Y', d) : strftime('%b %e %l:%M %p', d);
};
const isScript = (n) => (n.mode & 0o111) !== 0;

// Names in color, like ls --color. Set-uid programs get the loud one.
export function paint(n, name) {
  if (n.type === 'd') return ansi((n.mode & 0o1002) === 0o1002 ? '1;34;4' : '1;34', name);
  if (n.type === 'l') return ansi('1;36', name);
  if (n.type === 'c') return ansi('1;33', name);
  if (n.mode & 0o4000) return ansi('37;41', name);
  if (isScript(n)) return ansi('1;32', name);
  return name;
}
const quote = (name) => (/^[\w@%+=:,./~-]+$/.test(name) ? name : `'${name.replace(/'/g, "'\\''")}'`);
const suffix = (n) => (n.type === 'd' ? '/' : n.type === 'l' ? '@' : isScript(n) ? '*' : '');

// Kilobytes on the disk, in steps of 4 as on ext4, and the number of names a file has.
const blocks = (fs, n) => (n.type === 'f' ? Math.ceil(fs.size(n) / 4096) * 4 : n.type === 'd' ? 4 : 0);
const links = (n) => (n.type === 'd' ? 2 + [...n.kids.values()].filter((k) => k.type === 'd').length : n.links ?? 1);

// May this user read the list of a folder (4), or go in as well (5)? Says so to whoever is watching.
export function opens(c, node, path, bits = 4) {
  const ok = [4, 1].every((b) => !(bits & b) || c.fs.can(c.s.user, node, b));
  c.fs.tell?.(ok ? 'list' : 'shut', c.fs.join(c.s.cwd, path), c.s.user);
  return ok;
}
// A folder, everything in it, and so on, in the order of the names. enter(name): shall it go into this folder?
export function* walkTree(fs, user, node, path, enter) {
  const todo = [{ node, path }];
  while (todo.length) {
    const e = todo.pop(), { kids } = e.node;
    yield e;
    if (kids && !fs.can(user, e.node, 4)) yield { ...e, denied: true };
    else if (kids && fs.can(user, e.node, 1)) for (const [name, kid] of [...kids].sort((a, b) => byName(b[0], a[0]))) if (!kid.kids || !enter || enter(name)) todo.push({ node: kid, path: `${e.path === '/' ? '' : e.path}/${name}` });
  }
}

/* ---------- ls ---------- */

async function* ls(c) {
  const { f, rest } = opts(c, 'lAahR1dtSrFCgoinGspxmUuckTwLHNQ', { all: 'a', 'almost-all': 'A', recursive: 'R', 'human-readable': 'h', reverse: 'r', directory: 'd', inode: 'i', classify: 'F', color: null, 'time-style': null, size: 's' }, { status: 2 });
  const { fs, s } = c;
  const names = rest.length ? rest : ['.'];
  const files = [], dirs = [];
  let status = 0;
  for (const name of names) {
    try {
      const { node } = fs.find(s.user, s.cwd, name, { follow: !(f.l || f.d || f.F) || name.endsWith('/') });
      (node.type === 'd' && !f.d ? dirs : files).push({ name, node });
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      c.err(`ls: cannot access '${name}': ${e.message}\n`);
      status = 2;
    }
  }
  const order = (a, b) => (f.S ? fs.size(b.node) - fs.size(a.node) : f.t ? b.node.mtime - a.node.mtime : 0) || byName(a.name, b.name);
  const render = (list, total) => {
    list = f.U ? list : [...list].sort(order);
    if (f.r) list.reverse();
    const plain = (e) => (c.tty ? paint(e.node, quote(e.name)) : e.name) + (f.F || f.p ? (f.p && !f.F && e.node.type !== 'd' ? '' : suffix(e.node)) : '');
    const label = (e) => (f.i ? `${e.node.ino} ` : '') + (f.s ? `${blocks(fs, e.node)} ` : '') + plain(e);
    if (!f.l && !f.g && !f.o && !f.n) {
      const top = total != null ? `total ${total}\n` : '';
      const width = c.tty ? c.cols : 80;
      if (f.m) {
        let at = 0;
        return top + list.map((e, i) => { const t = label(e) + (i < list.length - 1 ? ', ' : ''), n = strip(t).length, down = at && at + n > width; at = (down ? 0 : at) + n; return (down ? '\n' : '') + t; }).join('').replace(/ \n/g, '\n') + (list.length ? '\n' : '');
      }
      if (f['1'] || !(c.tty || f.C || f.x)) return top + list.map((e) => label(e) + '\n').join('');
      return top + columns(list.map(label), width);
    }
    const who = (id, map) => (f.n ? String(id) : map.find((x) => x.id === id)?.name || String(id));
    const rows = list.map((e) => ({
      mode: (f.i ? `${e.node.ino} ` : '') + (f.s ? `${blocks(fs, e.node)} ` : '') + modeString(e.node),
      links: String(links(e.node)),
      user: who(e.node.uid, c.box.uids),
      group: who(e.node.gid, c.box.gids),
      size: e.node.type === 'c' ? '1, 3' : f.h ? human(fs.size(e.node)) : String(fs.size(e.node)),
      date: lsDate(e.node.mtime, fs.now()),
      name: plain(e) + (e.node.type === 'l' ? ` -> ${e.node.target}` : ''),
    }));
    const w = (k) => Math.max(0, ...rows.map((r) => r[k].length));
    const [L, U, G, S] = ['links', 'user', 'group', 'size'].map(w);
    // On a narrow screen the link count and the date go, so that the name still fits.
    const slim = c.tty && c.cols < 60;
    let out = total != null ? `total ${total}\n` : '';
    for (const r of rows) {
      out += [r.mode, slim ? null : r.links.padStart(L), f.g ? null : r.user.padEnd(U), f.o ? null : r.group.padEnd(G), r.size.padStart(S), slim ? null : r.date, r.name].filter((x) => x != null).join(' ') + '\n';
    }
    return out;
  };
  if (files.length) yield render(files);
  const show = async function* (name, node, title) {
    if (title) yield `${title === 'first' ? '' : '\n'}${name}:\n`;
    if (!opens(c, node, name)) { c.err(`ls: cannot open directory '${name}': Permission denied\n`); status = 2; return; }
    let list = [...node.kids].map(([n, k]) => ({ name: n, node: k }));
    if (!f.a && !f.A) list = list.filter((e) => !e.name.startsWith('.'));
    if (f.a) list.unshift({ name: '.', node }, { name: '..', node: fs.exists(s.user, s.cwd, `${name}/..`) || node });
    const total = list.reduce((n, e) => n + blocks(fs, e.node), 0);
    yield render(list, f.l || f.g || f.o || f.n || f.s ? total : null);
    if (f.R) for (const e of list) if (e.node.type === 'd' && e.name !== '.' && e.name !== '..') yield* show(`${name === '/' ? '' : name}/${e.name}`, e.node, 'next');
  };
  let first = !files.length;
  for (const { name, node } of dirs) {
    yield* show(name, node, names.length > 1 || f.R ? (first ? 'first' : 'next') : null);
    first = false;
  }
  return status;
}

/* ---------- reading ---------- */

async function* cat(c) {
  const { f, rest } = opts(c, 'nbsAevEtTu', { number: 'n', 'number-nonblank': 'b', 'squeeze-blank': 's', 'show-all': 'A', 'show-ends': 'E', 'show-tabs': 'T' });
  let n = 0, blank = false;
  const fancy = f.n || f.b || f.s || f.A || f.E || f.e || f.t || f.T;
  for await (const { name, stream } of inputs(c, rest)) {
    if (!fancy) {
      for await (const chunk of stream.chunks()) {
        // A program on the screen is noise. Real terminals show all of it, this one shows a taste.
        if (c.tty && chunk instanceof Uint8Array && /^\x7fELF/.test(toText(chunk.slice(0, 4)))) {
          yield toText(chunk.slice(0, 700)).replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '\ufffd') + '\n';
          c.say(`That is a program, so it reads like this. \`strings ${quoted(name).replace(/`/g, '')}\` pulls out the parts made for people.`);
          continue;
        }
        yield chunk;
      }
      continue;
    }
    for await (let line of stream.lines()) {
      if (f.s && line === '' && blank) continue;
      blank = line === '';
      if (f.A || f.t || f.T) line = line.replace(/\t/g, '^I');
      if (f.A || f.e || f.v || f.t) line = line.replace(/[\x00-\x08\x0b-\x1f]/g, (x) => '^' + String.fromCharCode(x.charCodeAt(0) + 64));
      if ((f.A || f.E || f.e) && !stream.open) line += '$';
      yield (f.b ? (blank ? '' : String(++n).padStart(6) + '\t') : f.n ? String(++n).padStart(6) + '\t' : '') + line + (stream.open ? '' : '\n');
    }
  }
  return c.failed ? 1 : 0;
}

const headTail = (tail) => async function* (c) {
  const { f, rest } = opts(c, 'n:c:qvfF#', { lines: 'n', bytes: 'c', quiet: 'q', follow: 'f' });
  const many = rest.length > 1 && !f.q;
  const from = tail && String(f.n ?? '').startsWith('+');
  const n = f.n != null ? number(c, f.n) : 10;
  let first = true;
  for await (const { name, stream } of inputs(c, rest, { verb: 'open' })) {
    if (many || f.v) yield `${first ? '' : '\n'}==> ${name === '-' ? 'standard input' : name} <==\n`;
    first = false;
    if (f.c != null) {
      const k = number(c, f.c, 'number of bytes');
      if (!tail && k >= 0) {
        let left = k;
        if (left) for await (const x of stream.chunks()) { const b = toBytes(x).slice(0, left); yield b; if ((left -= b.length) <= 0) { stream.close(); break; } }
        continue;
      }
      const b = await stream.bytes();
      yield tail ? (String(f.c)[0] === '+' ? b.slice(k - 1) : k ? b.slice(-Math.abs(k)) : b.slice(b.length)) : b.slice(0, k);
      continue;
    }
    if (!tail && n >= 0) {
      let k = 0;
      if (n > 0) for await (const line of stream.lines()) { yield line + (stream.open ? '' : '\n'); if (++k >= n) { stream.close(); break; } }
      continue;
    }
    // tail holds on to the last lines only, head -n -3 to the last three.
    const keep = [], most = Math.abs(n);
    let k = 0;
    for await (const line of stream.lines()) {
      await c.breathe();
      const l = line + (stream.open ? '' : '\n');
      if (from) { if (++k >= n) yield l; continue; }
      if (keep.push(l) > 2e5) throw new FsError('ENOMEM');
      if (!tail && keep.length > most) yield keep.shift(); else if (keep.length > most * 2 + 100) keep.splice(0, keep.length - most);
    }
    if (tail && !from && most) yield keep.slice(-most).join('');
  }
  if (tail && (f.f || f.F) && rest.length) yield* follow(c, rest[0]);
  return c.failed ? 1 : 0;
};
// tail -f: waits for new lines until Ctrl+C. auth.log really does grow while you play.
async function* follow(c, path) {
  let seen = c.fs.size(c.fs.find(c.s.user, c.s.cwd, path).node);
  for (;;) {
    await c.sleep(400);
    const n = c.fs.exists(c.s.user, c.s.cwd, path);
    if (!n) continue;
    const b = toBytes(c.fs.data(n));
    if (b.length > seen) yield toText(b.slice(seen));
    seen = b.length;
  }
}

/* ---------- find ---------- */

async function* find(c) {
  const { fs, s } = c;
  const args = [...c.args];
  const paths = [];
  let see = '-P'; // -L looks at what a link points to, -H only for the paths on the command line
  while (/^-[LHP]$/.test(args[0] ?? '')) see = args.shift();
  while (args.length && !/^[-(!]/.test(args[0])) paths.push(args.shift());
  if (!paths.length) paths.push('.');
  let max = Infinity, min = 0, acts = false, depthFirst = false;
  const bad = (m) => new Usage(`find: ${m}`);
  const need = (flag) => { if (!args.length) throw bad(`missing argument to \`${flag}'`); return args.shift(); };
  // +3 is more than 3, -3 less than 3, 3 exactly that.
  const count = (v, flag) => { const k = +v.replace(/^[+-]/, ''); if (!/^[+-]?\d+$/.test(v)) throw bad(`invalid argument \`${v}' to \`${flag}'`); return (n) => (v[0] === '+' ? n > k : v[0] === '-' ? n < k : n === k); };
  const behind = (e) => { try { return fs.find(s.user, s.cwd, e.path).node; } catch { return e.node; } };
  const uid = (flag, list, v) => list.find((u) => u.name === v)?.id ?? (/^\d+$/.test(v) ? +v : (() => { throw bad(`‘${v}’ is not the name of a known ${flag}`); })());

  // Each test is async (entry) => boolean. The grammar is: or := and (-o and)*, and := not+, not := ! not | ( or ) | test
  const or = () => {
    const parts = [and()];
    while (args[0] === '-o' || args[0] === '-or') { args.shift(); parts.push(and()); }
    return async function* (e) { for (const p of parts) if (yield* p(e)) return true; return false; };
  };
  const and = () => {
    const parts = [];
    while (args.length && args[0] !== ')' && args[0] !== '-o' && args[0] !== '-or') { if (args[0] === '-a' || args[0] === '-and') { args.shift(); continue; } parts.push(not()); }
    return async function* (e) { for (const p of parts) if (!(yield* p(e))) return false; return true; };
  };
  const yes = (fn) => async function* (e) { return fn(e); };
  const not = () => {
    const a = args.shift();
    if (a === '!' || a === '-not') { const p = not(); return async function* (e) { return !(yield* p(e)); }; }
    if (a === '(') { const p = or(); if (args.shift() !== ')') throw bad("invalid expression; I was expecting to find a ')' somewhere but did not see one."); return p; }
    switch (a) {
      case '-name': case '-iname': { const w = wildcard(need(a), a === '-iname'); return yes((e) => w.test(e.path === '/' ? '/' : e.path.split('/').at(-1))); }
      case '-path': case '-ipath': case '-wholename': { const w = wildcard(need(a), a === '-ipath'); return yes((e) => w.test(e.path)); }
      case '-regex': case '-iregex': { const re = compile(need(a), { line: true, icase: a === '-iregex' }); return yes((e) => re.test(e.path)); }
      case '-regextype': need(a); return yes(() => true);
      case '-type': case '-xtype': { const v = need(a), at = a === '-type' ? (e) => e.node : behind; if (!/^[fdlcbps](,[fdlcbps])*$/.test(v)) throw bad(`Unknown argument to ${a}: ${v}`); return yes((e) => v.split(',').includes(at(e).type)); }
      case '-lname': case '-ilname': { const w = wildcard(need(a), a === '-ilname'); return yes((e) => e.node.type === 'l' && w.test(e.node.target)); }
      case '-inum': case '-links': { const is = count(need(a), a); return yes((e) => is(a === '-inum' ? e.node.ino : links(e.node))); }
      case '-samefile': { const ref = fs.find(s.user, s.cwd, need(a), { follow: false }).node; return yes((e) => e.node === ref); }
      case '-user': { const id = uid('user', c.box.uids, need(a)); return yes((e) => e.node.uid === id); }
      case '-group': { const id = uid('group', c.box.gids, need(a)); return yes((e) => e.node.gid === id); }
      case '-uid': { const v = +need(a); return yes((e) => e.node.uid === v); }
      case '-gid': { const v = +need(a); return yes((e) => e.node.gid === v); }
      case '-perm': {
        const v = need(a), how = /^[-/]/.test(v) ? v[0] : '', body = how ? v.slice(1) : v;
        const m = /^[0-7]+$/.test(body) ? parseInt(body, 8) : symbolic(body, 0);
        if (m == null) throw bad(`invalid mode ‘${v}’`);
        return yes(({ node }) => (how === '-' ? (node.mode & m) === m : how === '/' ? !m || (node.mode & m) !== 0 : node.mode === m) && node.type !== 'l');
      }
      case '-size': {
        const v = need(a), m = /^([+-]?)(\d+)([ckMGb]?)$/.exec(v);
        if (!m) throw bad(`invalid argument \`${v}' to \`-size'`);
        const unit = { c: 1, k: 1024, M: 1048576, G: 1073741824, b: 512, '': 512 }[m[3]];
        return yes((e) => { const k = Math.ceil(fs.size(e.node) / unit); return m[1] === '+' ? k > +m[2] : m[1] === '-' ? k < +m[2] : k === +m[2]; });
      }
      case '-mmin': case '-mtime': case '-cmin': case '-ctime': case '-amin': case '-atime': {
        const is = count(need(a), a), unit = a.endsWith('min') ? 6e4 : 864e5;
        return yes((e) => is(Math.floor((fs.now() - e.node.mtime) / unit)));
      }
      case '-newer': { const ref = fs.find(s.user, s.cwd, need(a)).node; return yes((e) => e.node.mtime > ref.mtime); }
      case '-newermt': case '-newerct': { const v = need(a), at = moment(v); if (at == null || Number.isNaN(at)) throw bad(`I cannot figure out how to interpret ‘${v}’ as a date or time`); return yes((e) => e.node.mtime > at); }
      case '-nouser': case '-nogroup': { const list = a === '-nouser' ? c.box.uids : c.box.gids, k = a === '-nouser' ? 'uid' : 'gid'; return yes((e) => !list.some((x) => x.id === e.node[k])); }
      case '-empty': return yes((e) => (e.node.type === 'd' ? !e.node.kids.size : e.node.type === 'f' && fs.size(e.node) === 0));
      case '-readable': return yes((e) => fs.can(s.user, e.node, 4));
      case '-writable': return yes((e) => e.node.type !== 'l' && fs.can(s.user, e.node, 2));
      case '-executable': return yes((e) => e.node.type !== 'l' && fs.can(s.user, e.node, 1));
      case '-maxdepth': max = +need(a); return yes(() => true);
      case '-mindepth': min = +need(a); return yes(() => true);
      case '-depth': depthFirst = true; return yes(() => true);
      case '-xdev': case '-mount': case '-noleaf': case '-daystart': case '-ignore_readdir_race': return yes(() => true);
      case '-follow': see = '-L'; return yes(() => true);
      case '-prune': return yes((e) => { e.prune = true; return true; });
      case '-true': return yes(() => true);
      case '-false': return yes(() => false);
      case '-print': acts = true; return async function* (e) { yield show(e); return true; };
      case '-printf': { const pattern = need(a); acts = true; return async function* (e) { yield detail(c, e, pattern); return true; }; }
      case '-print0': acts = true; return async function* (e) { yield e.path + '\0'; return true; };
      case '-quit': return yes(() => { quit = true; return true; });
      case '-ls': acts = true; return async function* (e) { yield `${String(e.node.ino).padStart(7)} ${String(Math.ceil(fs.size(e.node) / 1024)).padStart(4)} ${modeString(e.node)} ${c.box.nameOf(e.node.uid).padEnd(8)} ${c.box.groupOf(e.node.gid).padEnd(8)} ${String(fs.size(e.node)).padStart(7)} ${lsDate(e.node.mtime, fs.now())} ${e.path}\n`; return true; };
      case '-delete': acts = true; depthFirst = true; return async function* (e) {
        try { fs.remove(s.user, s.cwd, e.path, { recursive: false }); return true; }
        catch (err) { if (err.code === 'EISDIR' && !e.node.kids.size) { try { fs.remove(s.user, s.cwd, e.path, { recursive: true }); return true; } catch (e2) { err = e2; } } c.err(`find: cannot delete ‘${e.path}’: ${err.code === 'EISDIR' ? 'Directory not empty' : err.message}\n`); return false; }
      };
      case '-exec': case '-execdir': case '-ok': {
        const cmd = [];
        while (args.length && args[0] !== ';' && args[0] !== '+') cmd.push(args.shift());
        if (!args.length || !cmd.length) throw bad(`missing argument to \`${a}'`);
        const plus = args.shift() === '+';
        acts = true;
        if (plus) { batches.push({ cmd, paths: [] }); const b = batches.at(-1); return yes((e) => { b.paths.push(e.path); return true; }); }
        return async function* (e) { return (yield* c.sh.spawn(cmd.map((w) => w.replaceAll('{}', e.path)), c, sayNo)) === 0; };
      }
      default:
        throw bad(a?.startsWith('-') ? `unknown predicate \`${a}'` : `paths must precede expression: \`${a}'`);
    }
  };
  const show = (e) => {
    if (c.tty && !c.piped && e.node.type === 'f' && !e.node.run && !e.node.bytes && fs.can(s.user, e.node, 4)) c.box.offer(`cat ${quoted(e.path)}`);
    return e.path + '\n';
  }, sayNo = (name, what) => `find: ‘${name}’: ${what}\n`;
  const batches = [];
  let quit = false, status = 0, root = '';
  const test = or();
  if (args.length) throw bad(args[0] === ')' ? "you have too many ')'" : `paths must precede expression: \`${args[0]}'`);

  for (const start of paths) {
    let top;
    const above = []; // the folders on the way down, for links that lead back up
    try { top = fs.find(s.user, s.cwd, start, { follow: see !== '-P' }).node; } catch (e) { c.err(`find: ‘${start}’: ${e.message}\n`); status = 1; continue; }
    const visit = async function* (node, path, depth) {
      if (quit) return;
      if (see === '-L' && node.type === 'l') node = behind({ node, path });
      if (above.includes(node)) { c.err(`find: File system loop detected; ‘${path}’ is part of the same file system loop as ‘${start}’.\n`); status = 1; return; }
      const e = { node, path, depth, root };
      const check = async function* () { if (depth >= min && (yield* test(e)) && !acts && !quit) yield show(e); };
      await c.breathe();
      if (!depthFirst) yield* check();
      if (node.type === 'd' && depth < max && !e.prune) {
        if (!opens(c, node, path, 5)) { c.err(`find: ‘${path}’: Permission denied\n`); status = 1; }
        else { above.push(node); for (const [name, kid] of [...node.kids]) yield* visit(kid, `${path.replace(/\/$/, '')}/${name}`, depth + 1); above.pop(); }
      }
      if (depthFirst) yield* check();
    };
    root = start;
    yield* visit(top, start, 0);
  }
  for (const b of batches) if (b.paths.length) yield* c.sh.spawn(b.cmd.flatMap((w) => (w === '{}' ? b.paths : [w])), c, sayNo);
  return status;
}

// find -printf and stat -c. Both name the facts about a file with one letter each, but not the same letters.
const kinds = { d: 'directory', l: 'symbolic link', c: 'character special file' };
const octal = (n) => (n.mode & 0o7777).toString(8);
const stamp = (ms) => strftime('%Y-%m-%d %I:%M:%S %p %z', new Date(ms));
const fill = (text, facts) => text.replace(/%([-0]*)(\d*)(?:\.(\d+))?([ATC]?[a-zA-Z@%])/g, (all, flags, width, cut, k) => {
  let v = facts(k);
  if (v == null) return all;
  v = String(v);
  if (cut != null) v = v.slice(0, +cut);
  return flags.includes('-') ? v.padEnd(+width) : v.padStart(+width, flags.includes('0') ? '0' : ' ');
});
function detail(c, { node: n, path, depth, root }, pattern) {
  const facts = (k) => {
    if (/^[ATC]./.test(k)) return k[1] === '@' ? (n.mtime / 1000).toFixed(10) : k[1] === '+' ? stamp(n.mtime) : strftime(`%${k[1]}`, new Date(n.mtime));
    return {
      f: () => path.split('/').pop() || '/', p: () => path, P: () => path.slice(root.length).replace(/^\//, ''), h: () => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) || '/' : '.'), H: () => root,
      y: () => n.type, s: () => c.fs.size(n), m: () => octal(n), M: () => modeString(n), u: () => c.box.nameOf(n.uid), g: () => c.box.groupOf(n.gid), U: () => n.uid, G: () => n.gid,
      d: () => depth, i: () => n.ino, n: () => links(n), l: () => n.target ?? '', t: () => stamp(n.mtime), k: () => blocks(c.fs, n), b: () => blocks(c.fs, n) * 2, '%': () => '%',
    }[k]?.();
  };
  return fill(unescapeC(pattern), facts);
}

/* ---------- making and breaking ---------- */

async function* touch(c) {
  const { f, rest } = opts(c, 'acmd:t:r:h', { 'no-create': 'c', date: 'd', reference: 'r' });
  if (!rest.length) throw usage(c, `touch: missing file operand\nTry 'touch --help' for more information.`);
  const { fs, s } = c;
  let st = 0, when = fs.now();
  if (f.r) try { when = fs.find(s.user, s.cwd, f.r).node.mtime; } catch (e) { throw new Usage(`touch: failed to get attributes of '${f.r}': ${e.message}`); }
  else if (f.t || f.d) {
    const t = /^(\d\d)?(\d\d)?(\d\d)(\d\d)(\d\d)(\d\d)(?:\.(\d\d))?$/.exec(f.t ?? '');
    when = f.d ? moment(f.d) : t ? +new Date(t[2] ? +`${t[1] ?? '20'}${t[2]}` : new Date().getFullYear(), t[3] - 1, t[4], t[5], t[6], t[7] ?? 0) : NaN;
    if (Number.isNaN(when)) throw new Usage(`touch: invalid date format ‘${f.d ?? f.t}’`);
  }
  for (const p of rest) {
    try {
      let n = fs.walk(s.user, s.cwd, p).node;
      if (!n) { if (f.c) continue; n = fs.write(s.user, s.cwd, p, '').node; } else if (!fs.can(s.user, n, 2) && n.uid !== s.user.uid) throw new FsError('EACCES');
      n.mtime = when;
    } catch (e) { c.err(`touch: cannot touch '${p}': ${e.message}\n`); st = 1; }
  }
  return st;
}
async function* mkdir(c) {
  const { f, rest } = opts(c, 'pvm:', { parents: 'p', verbose: 'v', mode: 'm' });
  if (!rest.length) throw usage(c);
  const { fs, s } = c, mode = f.m == null ? null : modeFrom(f.m, 0o777);
  if (f.m != null && mode == null) throw new Usage(`mkdir: invalid mode ‘${f.m}’`);
  let st = 0;
  for (const p of rest) {
    try {
      if (p.length >= MAX_PATH) throw new FsError('ENAMETOOLONG');
      const steps = f.p ? p.split('/').map((x, i, all) => all.slice(0, i + 1).join('/')).filter((x) => x && !/(^|\/)\.{1,2}$/.test(x)) : [p];
      for (const at of steps) {
        const n = f.p ? fs.walk(s.user, s.cwd, at).node : null;
        if (n) { if (n.type !== 'd') throw new FsError(at === p ? 'EEXIST' : 'ENOTDIR'); continue; }
        fs.mkdir(s.user, s.cwd, at);
        if (f.v) yield `mkdir: created directory '${at}'\n`;
      }
      if (mode != null) fs.find(s.user, s.cwd, p).node.mode = mode;
    } catch (e) { c.err(`mkdir: cannot create directory ‘${p}’: ${e.message}\n`); st = 1; }
  }
  return st;
}
async function* unlink(c) {
  const [p, more] = c.args;
  if (p == null || more != null) throw usage(c, `unlink: ${p == null ? 'missing operand' : `extra operand '${more}'`}\nTry 'unlink --help' for more information.`);
  try {
    if (c.fs.find(c.s.user, c.s.cwd, p, { follow: false }).node.kids) throw new FsError('EISDIR');
    c.fs.remove(c.s.user, c.s.cwd, p);
  } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`unlink: cannot unlink '${p}': ${e.message}\n`); return 1; }
  return 0;
}
async function* rmdir(c) {
  const { f, rest } = opts(c, 'pv', { parents: 'p', verbose: 'v' });
  if (!rest.length) throw usage(c);
  let st = 0;
  for (const p of rest) {
    for (let at = p.replace(/(.)\/+$/, '$1'); at; at = f.p && at.includes('/') ? at.slice(0, at.lastIndexOf('/')) : '') {
      try {
        if (f.v) yield `rmdir: removing directory, '${at}'\n`;
        const { node } = c.fs.find(c.s.user, c.s.cwd, at, { follow: false });
        if (node.type !== 'd') throw new FsError('ENOTDIR');
        if (node.kids.size) throw new FsError('ENOTEMPTY');
        c.fs.remove(c.s.user, c.s.cwd, at, { recursive: true });
      } catch (e) { c.err(`rmdir: failed to remove ${at === p || !f.p ? '' : 'directory '}'${at}': ${e.message}\n`); st = 1; break; }
    }
  }
  return st;
}
async function* rm(c) {
  const { f, rest } = opts(c, 'rRfidvI', { recursive: 'r', force: 'f', verbose: 'v', interactive: 'i', dir: 'd', 'no-preserve-root': 'N', 'preserve-root': null });
  const r = f.r || f.R;
  if (!rest.length) { if (f.f) return 0; throw usage(c); }
  let st = 0;
  for (const p of rest) {
    const abs = c.fs.join(c.s.cwd, p);
    if (/(^|\/)\.{1,2}\/?$/.test(p) && r) { c.err(`rm: refusing to remove '.' or '..' directory: skipping '${p}'\n`); st = 1; continue; }
    if (abs === '/' || (r && /^\/\*$/.test(p))) {
      if (!r) { c.err(`rm: cannot remove '/': Is a directory\n`); return 1; }
      if (!f.N) { c.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n"); return 1; }
      return yield* c.box.wipe(c);
    }
    try {
      const hit = c.fs.find(c.s.user, c.s.cwd, p, { follow: false });
      if (hit.node.type === 'd' && !r && !(f.d && !hit.node.kids.size)) throw new FsError('EISDIR');
      // Everything inside has to be removable too, or the directory stays.
      if (hit.node.type === 'd') for (const e of walkTree(c.fs, c.s.user, hit.node, p)) if (e.node.type === 'd' && e.node.kids.size && !(c.fs.can(c.s.user, e.node, 2) && c.fs.can(c.s.user, e.node, 1))) { c.err(`rm: cannot remove '${e.path}': Permission denied\n`); throw new FsError('EACCES'); }
      if (f.i) {
        const a = await c.term.readLine({ prompt: `rm: remove ${hit.node.type === 'd' ? 'directory' : 'regular file'} '${p}'? `, sig: c.sig });
        if (!/^y/i.test(a || '')) continue;
      }
      c.fs.remove(c.s.user, c.s.cwd, p, { recursive: true });
      if (f.v) yield `removed '${p}'\n`;
      c.box.removed(hit.path, c);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      if (f.f && e.code === 'ENOENT') continue;
      c.err(`rm: cannot remove '${p}': ${e.message}\n`);
      st = 1;
    }
  }
  return st;
}

const copyNode = (fs, n, user, keep, deep) => {
  const m = { ...n, links: 1, ino: n.ino + 5000, uid: keep && user.uid === 0 ? n.uid : user.uid, gid: keep && user.uid === 0 ? n.gid : user.gid, mtime: keep ? n.mtime : fs.now(), mode: n.mode & (keep ? 0o7777 : 0o777 & ~fs.umask) };
  if (n.type === 'd') m.kids = new Map([...n.kids].map(([k, v]) => [k, copyNode(fs, v, user, keep, deep)]));
  if (n.type === 'c' && !deep) { // `cp /dev/null x` makes an empty file, `cp /dev/zero x` never ends
    if (n.endless) throw new FsError('EDQUOT');
    Object.assign(m, { type: 'f', mode: 0o666 & ~fs.umask });
  }
  if (m.type === 'f' && !n.run) m.data = fs.data(n);
  if (m.type === 'f' && !n.bytes) m.size = fs.size(m);
  return m;
};
const cpmv = (move) => async function* (c) {
  const { f, rest } = opts(c, 'rRafpvinTutx', { recursive: 'r', archive: 'a', force: 'f', verbose: 'v', preserve: 'p', interactive: 'i', 'no-clobber': 'n' });
  const { fs, s } = c, name = c.name;
  if (!rest.length) throw usage(c, `${name}: missing file operand\nTry '${name} --help' for more information.`);
  if (rest.length === 1) throw usage(c, `${name}: missing destination file operand after '${rest[0]}'\nTry '${name} --help' for more information.`);
  const dest = rest.pop();
  const into = fs.exists(s.user, s.cwd, dest)?.type === 'd';
  if (rest.length > 1 && !into) { c.err(`${name}: target '${dest}': ${fs.exists(s.user, s.cwd, dest) ? 'Not a directory' : 'No such file or directory'}\n`); return 1; }
  let st = 0;
  for (const p of rest) {
    let target = dest;
    try {
      let src;
      try { src = fs.find(s.user, s.cwd, p, { follow: !move && !f.a }); } catch (e) { c.err(`${name}: cannot stat '${p}': ${e.message}\n`); st = 1; continue; }
      const base = src.name;
      if (into) target = `${dest.replace(/\/$/, '')}/${base}`;
      if (src.node.type === 'd' && !move && !(f.r || f.R || f.a)) { c.err(`cp: -r not specified; omitting directory '${p}'\n`); st = 1; continue; }
      if (!move && !fs.can(s.user, src.node, 4)) { fs.refuse(s.user, src.path); c.err(`cp: cannot open '${p}' for reading: Permission denied\n`); st = 1; continue; }
      let to;
      try { to = fs.walk(s.user, s.cwd, target.replace(/(.)\/+$/, '$1')); if (!to.node && target.endsWith('/') && src.node.type !== 'd') throw new FsError('ENOTDIR'); } catch (e) { c.err(`${name}: cannot ${move ? `move '${p}' to '${target}'` : `create regular file '${target}'`}: ${e.message}\n`); st = 1; continue; }
      if (to.node === src.node) { c.err(`${name}: '${p}' and '${target}' are the same file\n`); st = 1; continue; }
      if ((to.path + '/').startsWith(src.path + '/') && src.node.type === 'd') { c.err(move ? `mv: cannot move '${p}' to a subdirectory of itself, '${target}'\n` : `cp: cannot copy a directory, '${p}', into itself, '${target}'\n`); st = 1; continue; }
      if (f.n && to.node) continue;
      if (move && !fs.mayRemove(s.user, src)) { c.err(`mv: cannot move '${p}' to '${target}': Permission denied\n`); st = 1; continue; }
      if (to.node && !move) { if (!fs.can(s.user, to.node, 2)) { c.err(`cp: cannot create regular file '${target}': Permission denied\n`); st = 1; continue; } }
      else if (!fs.can(s.user, to.parent, 2)) { c.err(`${name}: cannot ${move ? `move '${p}' to '${target}'` : `create regular file '${target}'`}: Permission denied\n`); st = 1; continue; }
      if (to.node && (to.node.type === 'd') !== (src.node.type === 'd')) { c.err(to.node.type === 'd' ? `${name}: cannot overwrite directory '${target}' with non-directory\n` : `${name}: cannot overwrite non-directory '${target}' with directory '${p}'\n`); st = 1; continue; }
      if (f.i && to.node && !/^y/i.test(await c.term.readLine({ prompt: `${name}: overwrite '${target}'? `, sig: c.sig }) || '')) continue;
      if (move) { fs.enter(to, src.node, { moved: true }); fs.leave(src); } else {
        const n = copyNode(fs, src.node, s.user, f.p || f.a, f.r || f.R || f.a);
        if (to.node?.type === 'f') { n.uid = to.node.uid; n.gid = to.node.gid; n.mode = to.node.mode; }
        fs.enter(to, n);
        fs.tell?.(src.node.type === 'd' ? 'list' : 'read', src.path, s.user);
        fs.tell?.('write', to.path, s.user);
      }
      if (f.v) yield `${move ? 'renamed ' : ''}'${p}' -> '${target}'\n`;
    } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`${name}: ${move ? `cannot move '${p}' to` : 'error writing'} '${target}': ${e.message}\n`); st = 1; }
  }
  return st;
};
async function* ln(c) {
  const { f, rest } = opts(c, 'sfvnT', { symbolic: 's', force: 'f', verbose: 'v', 'no-dereference': 'n' });
  if (rest.length < 1) throw usage(c, `ln: missing file operand\nTry 'ln --help' for more information.`);
  const [target, name = target.split('/').pop()] = rest;
  if (!f.s && !c.fs.exists(c.s.user, c.s.cwd, target)) { c.err(`ln: failed to access '${target}': No such file or directory\n`); return 1; }
  const at = (f.n ? c.fs.walk(c.s.user, c.s.cwd, name, { follow: false }).node : c.fs.exists(c.s.user, c.s.cwd, name))?.type === 'd' ? `${name}/${target.split('/').pop()}` : name;
  try {
    if (f.f && c.fs.walk(c.s.user, c.s.cwd, at, { follow: false }).node) c.fs.remove(c.s.user, c.s.cwd, at);
    if (f.s) c.fs.link(c.s.user, c.s.cwd, target, at);
    else {
      const { node } = c.fs.find(c.s.user, c.s.cwd, target);
      if (node.uid !== c.s.user.uid && c.s.user.uid !== 0) throw new FsError('EPERM');
      const to = c.fs.walk(c.s.user, c.s.cwd, at);
      if (to.node) throw new FsError('EEXIST');
      if (!c.fs.can(c.s.user, to.parent, 2)) throw new FsError('EACCES');
      if (node.type === 'd') { c.err(`ln: ${target}: hard link not allowed for directory\n`); return 1; }
      node.links = (node.links ?? 1) + 1;
      try { c.fs.enter(to, node); } catch (e) { node.links--; throw e; }
    }
    if (f.v) yield `'${at}' ${f.s ? '->' : '=>'} '${target}'\n`;
  } catch (e) { c.err(`ln: failed to create ${f.s ? 'symbolic' : 'hard'} link '${at}'${f.s ? '' : ` => '${target}'`}: ${e.message}\n`); return 1; }
  return 0;
}

// u+x, go-w, a=r, +s. Returns the new mode, or null when it makes no sense.
export function symbolic(text, mode) {
  for (const part of text.split(',')) {
    const m = /^([ugoa]*)([-+=])([rwxXst]*|[ugo])$/.exec(part);
    if (!m) return null;
    const from = /^[ugo]$/.test(m[3]) ? (mode >> { u: 6, g: 3, o: 0 }[m[3]]) & 7 : null; // g=u copies
    const who = m[1] === '' || m[1].includes('a') ? 'ugo' : m[1];
    let bits = 0, clear = 0;
    for (const w of who) {
      const sh = { u: 6, g: 3, o: 0 }[w];
      clear |= 7 << sh;
      if (from != null) bits |= from << sh;
      else for (const ch of m[3]) {
        if (ch === 'r') bits |= 4 << sh;
        if (ch === 'w') bits |= 2 << sh;
        if (ch === 'x' || ch === 'X') bits |= 1 << sh;
        if (ch === 's') bits |= w === 'u' ? 0o4000 : w === 'g' ? 0o2000 : 0;
        if (ch === 't') bits |= 0o1000;
      }
    }
    mode = m[2] === '+' ? mode | bits : m[2] === '-' ? mode & ~bits : (mode & ~clear) | bits;
  }
  return mode;
}
// 755, 4755 or u+x. A directory keeps its set-id bits unless all four digits are given, as in GNU chmod.
const modeFrom = (how, old, dir = false) => (/^[0-7]{1,5}$/.test(how) ? parseInt(how, 8) | (dir && how.length < 5 ? old & 0o6000 : 0) : symbolic(how, old));
async function* chmod(c) {
  // -x is a mode here, so options are read by hand.
  const FLAG = /^(-[Rvfc]+|--(recursive|verbose|changes|silent|quiet))$/, args = c.args.filter((a) => !FLAG.test(a)), flags = c.args.filter((a) => FLAG.test(a)).map((a) => (a[1] === '-' ? (a[2] === 'r' ? 'R' : a[2]) : a)).join('');
  const deep = flags.includes('R'), loud = flags.includes('v'), long = (m) => `${m.toString(8).padStart(4, '0')} (${modeString({ type: 'f', mode: m }).slice(1)})`;
  if (!args.length) throw usage(c);
  const [how, ...files] = args;
  if (!files.length) throw usage(c, `chmod: missing operand after ‘${how}’\nTry 'chmod --help' for more information.`);
  if (modeFrom(how, 0) == null) throw usage(c, `chmod: invalid mode: ‘${how}’\nTry 'chmod --help' for more information.`);
  let st = 0;
  for (const p of files) {
    try {
      const { node } = c.fs.find(c.s.user, c.s.cwd, p);
      for (const e of deep ? walkTree(c.fs, c.s.user, node, p) : [{ node, path: p }]) {
        if (e.node.uid !== c.s.user.uid && c.s.user.uid !== 0) { c.err(`chmod: changing permissions of '${e.path}': Operation not permitted\n`); st = 1; continue; }
        const was = e.node.mode;
        e.node.mode = modeFrom(how, was, e.node.type === 'd');
        if (was !== e.node.mode ? loud || flags.includes('c') : loud) yield was === e.node.mode ? `mode of '${e.path}' retained as ${long(was)}\n` : `mode of '${e.path}' changed from ${long(was)} to ${long(e.node.mode)}\n`;
      }
    } catch (e) { c.err(`chmod: cannot access '${p}': ${e.message}\n`); st = 1; }
  }
  return st;
}
const chown = async function* (c) {
  const { rest } = opts(c, 'Rvfh', { recursive: 'R' });
  if (rest.length < 2) throw usage(c, rest.length ? `${c.name}: missing operand after ‘${rest[0]}’\nTry '${c.name} --help' for more information.` : undefined);
  const [who, ...files] = rest;
  const [u, g] = c.name === 'chgrp' ? [null, who] : who.split(/[:.]/);
  const id = (list, v, kind) => { const hit = list.find((x) => x.name === v || String(x.id) === v); if (!hit) throw usage(c, `${c.name}: invalid ${kind}: ‘${who}’`); return hit.id; };
  const uid = u ? id(c.box.uids, u, 'user') : null, gid = g ? id(c.box.gids, g, 'group') : null;
  let st = 0;
  for (const p of files) {
    try {
      const { node } = c.fs.find(c.s.user, c.s.cwd, p);
      if (c.s.user.uid !== 0) throw new FsError('EPERM');
      if (uid != null) node.uid = uid;
      if (gid != null) node.gid = gid;
    } catch (e) { c.err(e.code === 'ENOENT' ? `${c.name}: cannot access '${p}': ${e.message}\n` : `${c.name}: changing ${c.name === 'chgrp' ? 'group' : 'ownership'} of '${p}': ${e.message}\n`); st = 1; }
  }
  return st;
};

/* ---------- looking at things ---------- */

export function describe(c, n) {
  if (n.type === 'd') return n.mode & 0o1000 ? 'sticky, directory' : 'directory';
  if (n.type === 'l') return `symbolic link to ${n.target}`;
  if (n.type === 'c') return 'character special (1/3)';
  if (n.what) return n.what;
  const d = c.fs.data(n);
  const head = toText(d instanceof Uint8Array ? d.slice(0, 64) : d.slice(0, 400));
  if (!d.length) return 'empty';
  if (/^\x7fELF/.test(head)) return `${n.mode & 0o4000 ? 'setuid ' : ''}ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2, for GNU/Linux 3.2.0, stripped`;
  if (/^#!.*\b(ba)?sh/.test(head)) return 'Bourne-Again shell script, ASCII text executable';
  if (/^#!.*python/.test(head)) return 'Python script, ASCII text executable';
  if (/^-----BEGIN OPENSSH PRIVATE KEY/.test(head)) return 'OpenSSH private key';
  if (/^\s*<!doctype html|^\s*<html/i.test(head)) return 'HTML document, ASCII text';
  if (d instanceof Uint8Array && /[\x00-\x08\x0e-\x1a]/.test(head)) return 'data';
  const text = toText(d);
  const long = Math.max(...text.split('\n').map((l) => l.length)) > 300 ? ', with very long lines' : '';
  return (/[^\x00-\x7f]/.test(text) ? 'Unicode text, UTF-8 text' : 'ASCII text') + long + (text.endsWith('\n') ? '' : ', with no line terminators');
}
async function* file(c) {
  const { f, rest } = opts(c, 'bLiz', { brief: 'b' });
  if (!rest.length) throw usage(c, 'Usage: file [-bchikLNnprsvz0] [--apple] [--mime-encoding] [--mime-type]\n            [-e testname] [-F separator] [-f namefile] [-m magicfiles] file ...');
  const wide = Math.max(...rest.map((r) => r.length)) + 2;
  for (const p of rest) {
    let what;
    try {
      const { node } = c.fs.find(c.s.user, c.s.cwd, p, { follow: false });
      what = node.type === 'f' && !c.fs.can(c.s.user, node, 4) ? 'regular file, no read permission' : describe(c, node);
    } catch (e) { what = `cannot open \`${p}' (${e.message})`; }
    yield (f.b ? '' : `${p}: `.padEnd(wide)) + what + '\n';
  }
  return 0;
}
async function* stat(c) {
  const { f, rest } = opts(c, 'c:LtfP:', { format: 'c', printf: 'P', dereference: 'L', terse: 't' });
  if (!rest.length) throw usage(c);
  let st = 0;
  for (const p of rest) {
    try {
      const { node: n } = c.fs.find(c.s.user, c.s.cwd, p, { follow: !!f.L }), size = c.fs.size(n), kind = n.type === 'f' && !size ? 'regular empty file' : kinds[n.type] ?? 'regular file';
      const facts = (k) => ({
        n: () => p, N: () => `'${p}'${n.type === 'l' ? ` -> '${n.target}'` : ''}`, F: () => kind, s: () => size, a: () => octal(n), A: () => modeString(n), f: () => (({ d: 0o040000, l: 0o120000, c: 0o020000 }[n.type] ?? 0o100000) | n.mode).toString(16),
        U: () => c.box.nameOf(n.uid), G: () => c.box.groupOf(n.gid), u: () => n.uid, g: () => n.gid, i: () => n.ino, h: () => links(n), b: () => blocks(c.fs, n) * 2, B: () => 512, o: () => 4096, m: () => '/', d: () => 65025, D: () => 'fe01', t: () => 0, T: () => 0,
        x: () => stamp(n.mtime), y: () => stamp(n.mtime), z: () => stamp(n.mtime), w: () => '-', X: () => Math.floor(n.mtime / 1000), Y: () => Math.floor(n.mtime / 1000), Z: () => Math.floor(n.mtime / 1000), W: () => 0, '%': () => '%',
      }[k]?.());
      if (f.c != null || f.P != null) { yield f.P != null ? fill(unescapeC(f.P), facts) : fill(f.c, facts) + '\n'; continue; }
      const id = (v, name) => `(${String(v).padStart(5)}/${name.padStart(8)})`, when = stamp(n.mtime);
      yield `  File: ${p}${n.type === 'l' ? ` -> ${n.target}` : ''}\n  Size: ${String(size).padEnd(10)}\tBlocks: ${String(blocks(c.fs, n) * 2).padEnd(10)} IO Block: 4096   ${kind}\n`
        + `Device: 254,1\tInode: ${String(n.ino).padEnd(11)} Links: ${links(n)}\nAccess: (${octal(n).padStart(4, '0')}/${modeString(n)})  Uid: ${id(n.uid, c.box.nameOf(n.uid))}   Gid: ${id(n.gid, c.box.groupOf(n.gid))}\nAccess: ${when}\nModify: ${when}\nChange: ${when}\n`;
    } catch (e) { if (!(e instanceof FsError)) throw e; c.err(`stat: cannot statx '${p}': ${e.message}\n`); st = 1; }
  }
  return st;
}
async function* tree(c) {
  const { f, rest } = opts(c, 'adL:fpugsh', {});
  const { fs, s } = c;
  let dirs = 0, files = 0;
  const max = f.L ? number(c, f.L, 'level') : Infinity;
  const go = function* (node, pad, depth, path) {
    if (depth >= max) return;
    if (!opens(c, node, path)) return;
    let kids = [...node.kids].sort((a, b) => byName(a[0], b[0]));
    if (!f.a) kids = kids.filter(([n]) => !n.startsWith('.'));
    if (f.d) kids = kids.filter(([, n]) => n.type === 'd');
    for (const [i, [name, kid]] of kids.entries()) {
      const last = i === kids.length - 1;
      const shut = kid.type === 'd' && !fs.can(s.user, kid, 4);
      yield `${pad}${last ? '`-- ' : '|-- '}${f.p ? `[${modeString(kid)}]  ` : ''}${c.tty ? paint(kid, f.f ? `${path}/${name}` : name) : name}${kid.type === 'l' ? ` -> ${kid.target}` : ''}${shut ? '  [error opening dir]' : ''}\n`;
      if (kid.type === 'd') { dirs++; yield* go(kid, pad + (last ? '    ' : '|   '), depth + 1, `${path}/${name}`); } else files++;
    }
  };
  for (const p of rest.length ? rest : ['.']) {
    const top = fs.exists(s.user, s.cwd, p);
    if (!top || top.type !== 'd') { yield `${p}  [error opening dir]\n`; continue; }
    yield (c.tty ? paint(top, p) : p) + '\n';
    yield* go(top, '', 0, p);
  }
  yield `\n${dirs} director${dirs === 1 ? 'y' : 'ies'}${f.d ? '' : `, ${files} file${files === 1 ? '' : 's'}`}\n`;
  return 0;
}
async function* du(c) {
  const { f, rest } = opts(c, 'shacd:k', { summarize: 's', 'human-readable': 'h', 'max-depth': 'd', all: 'a', total: 'c' });
  const { fs, s } = c, max = f.s ? 0 : f.d != null ? +f.d : Infinity;
  const fmt = (n) => (f.h ? human(n) : String(Math.ceil(n / 1024)));
  let all = 0;
  const sum = function* (node, path, depth) {
    let total = 4096;
    if (node.type !== 'd') return Math.ceil(fs.size(node) / 4096) * 4096;
    if (!opens(c, node, path, 5)) { c.err(`du: cannot read directory '${path}': Permission denied\n`); c.failed = true; return total; }
    for (const [name, kid] of node.kids) {
      const k = yield* sum(kid, `${path.replace(/\/$/, '')}/${name}`, depth + 1);
      if (f.a && kid.type !== 'd' && depth + 1 <= max) yield `${fmt(k)}\t${path}/${name}\n`;
      total += k;
    }
    if (depth <= max) yield `${fmt(total)}\t${path}\n`;
    return total;
  };
  for (const p of rest.length ? rest : ['.']) {
    const n = fs.exists(s.user, s.cwd, p);
    if (!n) { c.err(`du: cannot access '${p}': No such file or directory\n`); c.failed = true; continue; }
    const k = yield* sum(n, p, 0);
    if (n.type !== 'd') yield `${fmt(k)}\t${p}\n`;
    all += k;
  }
  if (f.c) yield `${fmt(all)}\ttotal\n`;
  return c.failed ? 1 : 0;
}
async function* df(c) {
  const { f, rest } = opts(c, 'hTiPka', { 'human-readable': 'h', portability: 'P', 'print-type': 'T' });
  const fmt = (k) => (f.h ? human(k * 1024) : String(k)), used = 5242880 + c.fs.used / 1024 | 0, rows = [['/dev/vda1', 'ext4', 8388608, used, '/'], ['tmpfs', 'tmpfs', 262144, 0, '/dev/shm'], ['tmpfs', 'tmpfs', 52428, 412, '/run']];
  let list = rows;
  if (rest.length) {
    list = [];
    for (const p of rest) { try { const at = c.fs.find(c.s.user, c.s.cwd, p).path; list.push([...rows].reverse().find((r) => r[4] === '/' || at === r[4] || at.startsWith(r[4] + '/'))); } catch (e) { c.err(`df: ${p}: ${e.message}\n`); c.failed = true; } }
    if (!list.length) return 1;
  }
  const table = [['Filesystem', 'Type', f.h ? 'Size' : f.P ? '1024-blocks' : '1K-blocks', 'Used', f.h ? 'Avail' : 'Available', f.P ? 'Capacity' : 'Use%', 'Mounted on'], ...list.map(([name, type, size, u, at]) => [name, type, fmt(size), fmt(u), fmt(size - u), `${Math.ceil((u / size) * 100)}%`, at])].map((r) => (f.T ? r : r.filter((_, i) => i !== 1)));
  const last = table[0].length - 1, w = table[0].map((_, i) => Math.max(i ? (i < last && !(f.T && i === 1) ? 4 : 0) : 14, ...table.map((r) => r[i].length)));
  yield table.map((r) => r.map((x, i) => (i === last ? x : i === 0 || (f.T && i === 1) ? x.padEnd(w[i]) : x.padStart(w[i]))).join(' ')).join('\n') + '\n';
  return c.failed ? 1 : 0;
}
async function* realpath(c) {
  const { f, rest } = opts(c, 'femsqn');
  if (!rest.length) throw usage(c);
  let st = 0;
  for (const p of rest) {
    try {
      if (c.name === 'readlink' && !f.f && !f.e && !f.m) {
        const { node } = c.fs.find(c.s.user, c.s.cwd, p, { follow: false });
        if (node.type !== 'l') { st = 1; continue; }
        yield node.target + '\n';
      } else yield c.fs.walk(c.s.user, c.s.cwd, p).path + '\n';
    } catch (e) { c.err(`${c.name}: ${p}: ${e.message}\n`); st = 1; }
  }
  return st;
}
async function* basename(c) {
  const { f, rest } = opts(c, 'as:z', { multiple: 'a', suffix: 's' }, { stop: true });
  if (!rest.length) throw usage(c);
  const many = f.a || f.s != null, ext = f.s ?? (many ? '' : rest[1] ?? '');
  if (!many && rest.length > 2) throw usage(c, `basename: extra operand ‘${rest[2]}’\nTry 'basename --help' for more information.`);
  for (const p of many ? rest : rest.slice(0, 1)) {
    const b = p.replace(/(.)\/+$/, '$1').split('/').pop() || (p ? '/' : '');
    yield (ext && b.endsWith(ext) && b !== ext ? b.slice(0, -ext.length) : b) + '\n';
  }
  return 0;
}
async function* dirname(c) {
  if (!c.args.length) throw usage(c);
  for (const p of c.args) { const d = p.replace(/(.)\/+$/, '$1').replace(/\/?[^/]*$/, ''); yield (d || (p.startsWith('/') ? '/' : '.')) + '\n'; }
  return 0;
}
async function* which(c) {
  const { f, rest } = opts(c, 'as');
  let st = 0;
  for (const n of rest) {
    const hit = c.sh.locate(n, c.s, { builtins: false });
    if (hit.path) { if (!f.s) yield hit.path + '\n'; } else st = 1;
  }
  return st;
}
async function* whereis(c) {
  for (const n of opts(c, 'bms').rest) {
    const hit = c.sh.locate(n, c.s, { builtins: false });
    yield `${n}:${hit.path ? ` ${hit.path}` : ''}${c.box.man[n] ? ` /usr/share/man/man1/${n}.1.gz` : ''}\n`;
  }
  return 0;
}
async function* locate(c) {
  const { rest } = opts(c, 'icb');
  if (!rest.length) throw usage(c, 'locate: no pattern to search for specified');
  let n = 0;
  for (const e of walkTree(c.fs, c.s.user, c.fs.root, '/')) if (!e.denied && e.path.includes(rest[0])) { yield e.path + '\n'; n++; }
  return n ? 0 : 1;
}

export const FILES = {
  ls: { run: ls }, dir: { run: ls, hide: true }, cat: { run: cat }, head: { run: headTail(false) }, tail: { run: headTail(true) }, find: { run: find },
  touch: { run: touch }, mkdir: { run: mkdir }, rmdir: { run: rmdir }, unlink: { run: unlink, hide: true }, rm: { run: rm }, cp: { run: cpmv(false) }, mv: { run: cpmv(true) }, ln: { run: ln },
  chmod: { run: chmod }, chown: { run: chown }, chgrp: { run: chown }, file: { run: file }, stat: { run: stat }, tree: { run: tree }, du: { run: du }, df: { run: df },
  realpath: { run: realpath }, readlink: { run: realpath }, basename: { run: basename }, dirname: { run: dirname }, which: { run: which }, whereis: { run: whereis }, locate: { run: locate },
};
export { strip };
