// A small Unix filesystem in memory: owners, modes, symlinks, paths and wildcards.
// It knows nothing about this particular box. The files themselves are in disk.js.
import { bracket } from './regex.js';

const MESSAGES = {
  ENOENT: 'No such file or directory',
  EACCES: 'Permission denied',
  EPERM: 'Operation not permitted',
  ENOTDIR: 'Not a directory',
  EISDIR: 'Is a directory',
  EPERM: 'Operation not permitted',
  EEXIST: 'File exists',
  ENOTEMPTY: 'Directory not empty',
  ELOOP: 'Too many levels of symbolic links',
  ENOSPC: 'No space left on device',
  EDQUOT: 'Disk quota exceeded',
  EFBIG: 'File too large',
  ENAMETOOLONG: 'File name too long',
  EINVAL: 'Invalid argument',
  ENOMEM: 'Cannot allocate memory',
};

export class FsError extends Error {
  constructor(code) {
    super(MESSAGES[code] || code);
    this.code = code;
  }
}

const full = ({ uid }) => new FsError(uid ? 'EDQUOT' : 'ENOSPC'); // there is no quota for root

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();
export const toBytes = (v) => (v instanceof Uint8Array ? v : utf8.encode(v));
export const toText = (v) => (typeof v === 'string' ? v : fromUtf8.decode(v));

let inode = 131;
const node = (type, mode, uid, gid, mtime) => ({ type, mode, uid, gid, mtime, ino: inode++ });

// A visitor can use up a share of the disk, but not the browser.
const MAX_FILE = 256 * 1024;
const MAX_DISK = 2 * 1024 * 1024;
const MAX_NAMES = 10000;
const MAX_DEEP = 1024; // letters in the whole path of something new
export const MAX_PATH = 4096; // these two are the kernel's own
const MAX_NAME = 255;
const MAX_STEPS = 1.5e6; // for one wildcard against one text

// What a file or a folder adds to the disk: names, bytes that a visitor wrote, and the longest path inside it.
// A file with several names is weighed under the last one of them.
function weigh(n) {
  const sum = { names: 1, bytes: n.links > 1 ? 0 : n.size ?? 0, deep: 0 };
  for (const [name, kid] of n.kids ?? []) { const k = weigh(kid); sum.names += k.names; sum.bytes += k.bytes; sum.deep = Math.max(sum.deep, name.length + 1 + k.deep); }
  return sum;
}

export class FS {
  // now() is injected so that the clock of the box is the visitor's clock.
  constructor(now = Date.now) {
    this.now = now;
    this.root = { ...node('d', 0o755, 0, 0, now()), kids: new Map() };
    this.used = 0; // bytes and names that a visitor has added
    this.names = 0;
    this.umask = 0o022;
    this.tell = null; // (what, path, user) => void: read, list, write, or shut when it was not allowed. So the box can notice
  }

  /* ---------- building ---------- */

  // Adds nodes from a plain description. See disk.js for the format.
  plant(path, spec) {
    const parts = path.split('/').filter(Boolean);
    let at = this.root;
    for (const p of parts.slice(0, -1)) {
      if (!at.kids.has(p)) at.kids.set(p, { ...node('d', 0o755, 0, 0, at.mtime), kids: new Map() });
      at = at.kids.get(p);
    }
    const n = { ...node(spec.type, spec.mode, spec.uid ?? 0, spec.gid ?? 0, spec.mtime ?? this.now()) };
    if (spec.type === 'd') n.kids = at.kids.get(parts.at(-1))?.kids || new Map();
    if (spec.type === 'l') n.target = spec.target;
    if (spec.type === 'f' || spec.type === 'c') { n.data = spec.data ?? ''; n.run = spec.run; n.bytes = spec.bytes; n.what = spec.what; n.endless = spec.endless; }
    at.kids.set(parts.at(-1), n);
    return n;
  }

  /* ---------- permissions ---------- */

  // bit: 4 read, 2 write, 1 execute or enter
  can(user, n, bit) {
    if (user.uid === 0) return bit !== 1 || n.type === 'd' || (n.mode & 0o111) !== 0;
    if (n.uid === user.uid) return ((n.mode >> 6) & bit) !== 0;
    if (user.gids.includes(n.gid)) return ((n.mode >> 3) & bit) !== 0;
    return (n.mode & bit) !== 0;
  }

  /* ---------- paths ---------- */

  // Absolute, with . and .. folded, without touching the disk.
  join(cwd, path) {
    const out = [];
    for (const p of (path.startsWith('/') ? path : `${cwd}/${path}`).split('/')) {
      if (p === '' || p === '.') continue;
      if (p === '..') out.pop();
      else out.push(p);
    }
    return '/' + out.join('/');
  }

  // Walks a path the way the kernel does, checking the x bit of every directory on the way.
  // -> { node, path, parent, name }. node is null when only the last part is missing.
  walk(user, cwd, path, { follow = true } = {}) {
    if (path === '') throw new FsError('ENOENT');
    if (path.length >= MAX_PATH) throw new FsError('ENAMETOOLONG');
    const todo = this.join(cwd, path).split('/').filter(Boolean);
    if (todo.some((p) => p.length > MAX_NAME)) throw new FsError('ENAMETOOLONG');
    const wantsDir = /\/\.{0,2}$/.test(path) && path !== '/';
    let at = this.root, real = [], hops = 0, parent = this.root, name = '';
    while (todo.length) {
      if (at.type !== 'd') throw new FsError('ENOTDIR');
      if (!this.can(user, at, 1)) throw Object.assign(new FsError('EACCES'), { at: '/' + real.join('/') });
      name = todo.shift();
      if (name === '..') { real.pop(); at = this.at(real); continue; } // only from inside a symlink target
      const next = at.kids.get(name);
      if (!next) {
        if (todo.length) throw new FsError('ENOENT');
        return { node: null, parent: at, name, path: '/' + [...real, name].join('/') };
      }
      if (next.type === 'l' && (todo.length || follow || wantsDir)) {
        if (++hops > 20) throw new FsError('ELOOP');
        const target = next.target.split('/').filter((p) => p && p !== '.');
        todo.unshift(...target);
        if (next.target.startsWith('/')) { real = []; at = this.root; }
        continue;
      }
      parent = at;
      at = next;
      real.push(name);
    }
    if (wantsDir && at.type !== 'd') throw new FsError('ENOTDIR');
    return { node: at, parent, name: real.at(-1) || '/', path: '/' + real.join('/') };
  }
  at(parts) {
    let n = this.root;
    for (const p of parts) n = n.kids.get(p);
    return n;
  }

  // Like walk, but the file has to be there.
  find(user, cwd, path, opts) {
    let r;
    try { r = this.walk(user, cwd, path, opts); } catch (e) { if (e.at) this.tell?.('shut', e.at, user); throw e; }
    if (!r.node) throw new FsError('ENOENT');
    return r;
  }
  // For whoever checked the permissions and has to turn somebody away.
  refuse(user, path) { this.tell?.('shut', path, user); return new FsError('EACCES'); }
  exists(user, cwd, path) {
    try { return this.walk(user, cwd, path).node; } catch { return null; }
  }

  /* ---------- reading ---------- */

  data(n) { return typeof n.data === 'function' ? n.data() : n.data; }
  size(n) {
    if (n.type === 'd') return 4096;
    if (n.type === 'l') return n.target.length;
    if (n.bytes) return n.bytes;
    if (n.size != null) return n.size;
    return toBytes(this.data(n)).length;
  }
  // whole: false gives a function instead of the text for what has no end, like /dev/zero. It returns the next piece.
  read(user, cwd, path, { whole = true } = {}) {
    const r = this.find(user, cwd, path);
    if (r.node.type === 'd') throw new FsError('EISDIR');
    if (!this.can(user, r.node, 4)) throw this.refuse(user, r.path);
    this.tell?.('read', r.path, user);
    return whole || !r.node.endless ? this.data(r.node) : r.node.data;
  }
  list(user, cwd, path) {
    const r = this.find(user, cwd, path);
    if (r.node.type !== 'd') throw new FsError('ENOTDIR');
    if (!this.can(user, r.node, 4)) throw this.refuse(user, r.path);
    this.tell?.('list', r.path, user);
    return [...r.node.kids.keys()].sort(byName);
  }

  /* ---------- writing ---------- */

  write(user, cwd, path, data, { append = false } = {}) {
    const r = this.walk(user, cwd, path);
    if (r.node?.type === 'd') throw new FsError('EISDIR');
    if (r.node ? !this.can(user, r.node, 2) : !this.can(user, r.parent, 2) || !this.can(user, r.parent, 1)) throw this.refuse(user, r.path);
    if (r.node?.type === 'c') return r; // /dev/null and friends swallow everything
    let next = data, size = toBytes(data).length;
    const n = r.node || { ...node('f', 0o666 & ~this.umask, user.uid, user.gid, this.now()) }, was = n.size ?? 0;
    if (append && r.node) {
      const old = this.data(n);
      next = typeof old === 'string' && typeof data === 'string' ? old + data : concat([toBytes(old), toBytes(data)]);
      size += n.size ?? toBytes(old).length;
    }
    if (size > MAX_FILE) throw new FsError('EFBIG');
    if (r.node && this.used + size - was > MAX_DISK) throw full(user);
    if (r.node) this.used += size - was;
    n.size = size; // only files that a visitor wrote have one
    n.data = next;
    n.bytes = undefined;
    n.run = undefined; // overwriting a program really does break it
    n.mtime = this.now();
    if (!r.node) this.enter(r, n);
    this.tell?.('write', r.path, user);
    return { ...r, node: n };
  }
  mkdir(user, cwd, path) {
    const r = this.walk(user, cwd, path.replace(/(.)\/+$/, '$1'));
    if (r.node) throw new FsError('EEXIST');
    if (!this.can(user, r.parent, 2)) throw new FsError('EACCES');
    this.enter(r, { ...node('d', 0o777 & ~this.umask, user.uid, user.gid, this.now()), kids: new Map() });
  }
  link(user, cwd, target, path) {
    const r = this.walk(user, cwd, path, { follow: false });
    if (r.node) throw new FsError('EEXIST');
    if (!this.can(user, r.parent, 2)) throw new FsError('EACCES');
    this.enter(r, { ...node('l', 0o777, user.uid, user.gid, this.now()), target });
  }
  // Every new name goes through here, so that there is an end to them. r: the place, as walk() found it.
  enter(r, n, { moved = false } = {}) {
    const { names, bytes, deep } = weigh(n);
    if (r.path.length + deep >= MAX_DEEP) throw new FsError('ENAMETOOLONG');
    if (!moved && (this.names + names > MAX_NAMES || this.used + bytes > MAX_DISK)) throw full(n);
    if (r.node) this.leave(r);
    this.names += names;
    this.used += bytes;
    r.parent.kids.set(r.name, n);
    r.parent.mtime = this.now();
  }
  leave(r) {
    const { names, bytes } = weigh(r.node);
    this.names -= names;
    this.used -= bytes;
    r.parent.kids.delete(r.name);
    r.parent.mtime = this.now();
  }
  // In a sticky directory (/tmp) you may only remove what is yours.
  mayRemove(user, r) {
    if (user.uid === 0) return true;
    if (!this.can(user, r.parent, 2) || !this.can(user, r.parent, 1)) return false;
    return !(r.parent.mode & 0o1000) || r.node.uid === user.uid || r.parent.uid === user.uid;
  }
  remove(user, cwd, path, { recursive = false } = {}) {
    const r = this.find(user, cwd, path, { follow: false });
    if (r.node.type === 'd' && !recursive) throw new FsError('EISDIR');
    if (!this.mayRemove(user, r)) throw new FsError('EACCES');
    this.leave(r);
    if (r.node.links > 1) r.node.links--;
    return r;
  }

  /* ---------- walking and matching ---------- */

  // Expands one shell pattern to the paths that exist. Empty when nothing matches. Stops looking after `most`.
  glob(user, cwd, pattern, most = Infinity) {
    const abs = pattern.startsWith('/'), parts = pattern.split('/').filter(Boolean);
    let found = [abs ? '/' : ''];
    for (const part of parts) {
      const next = [];
      for (const base of found) {
        if (next.length > most) return next;
        if (!/[*?[]/.test(part)) {
          const p = base + part.replace(/\\(.)/g, '$1');
          if (this.exists(user, cwd, p || '.')) next.push(p + '/');
          continue;
        }
        let names;
        try { names = this.list(user, cwd, base || '.'); } catch { continue; }
        const re = wildcard(part);
        const deeper = pattern.endsWith('/') || part !== parts.at(-1);
        for (const n of names) if (re.test(n) && (part.startsWith('.') || !n.startsWith('.')) && (!deeper || this.exists(user, cwd, base + n)?.type === 'd')) next.push(base + n + '/');
      }
      found = next;
    }
    return found.map((p) => (pattern.endsWith('/') ? p : p.replace(/(.)\/$/, '$1')));
  }
}

export const glue = (parts) => (parts.every((p) => typeof p === 'string') ? parts.join('') : concat(parts.map(toBytes)));
export function concat(list) {
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) { out.set(b, at); at += b.length; }
  return out;
}

// Shell wildcards: * ? [a-z] and \\ to take the next character as it is.
// -> { test(text), ends(chars, from), starts(chars) }. ends lists every place where a match that starts at `from`
// can stop, starts every place from which a match reaches the end of the text, both with the shortest match first.
// Walks all possibilities side by side, so no pattern is ever slow.
export function wildcard(glob, nocase = false) {
  const toks = [];
  const same = (ch) => (nocase ? (c) => c.toLowerCase() === ch.toLowerCase() : (c) => c === ch);
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') { if (toks.at(-1) !== '*') toks.push('*'); } else if (ch === '?') toks.push(() => true);
    else if (ch === '[') {
      let set = null;
      try { set = bracket(glob, i, { bang: true }); } catch { /* not a set after all */ }
      if (!set) { toks.push(same('[')); continue; }
      toks.push(nocase ? (c) => set.test(c.toLowerCase()) || set.test(c.toUpperCase()) : set.test);
      i = set.end - 1;
    } else toks.push(same(ch === '\\' && i + 1 < glob.length ? glob[++i] : ch));
  }
  const reader = (toks) => {
    const reach = (set, at) => { while (toks[at] === '*') set.add(at++); set.add(at); };
    return (chars, from = 0) => {
      const out = [];
      let on = new Set(), steps = 0;
      reach(on, 0);
      for (let i = from; ; i++) {
        if (on.has(toks.length)) out.push(i);
        if (i >= chars.length || !on.size) return out;
        if ((steps += on.size) > MAX_STEPS) throw new FsError('ENOMEM');
        const next = new Set();
        for (const at of on) { if (toks[at] === '*') reach(next, at); else if (toks[at]?.(chars[i])) reach(next, at + 1); }
        on = next;
      }
    };
  };
  const ends = reader(toks), back = reader([...toks].reverse());
  return { ends, starts: (chars) => back([...chars].reverse()).map((n) => chars.length - n), test: (text) => { const chars = [...text]; return ends(chars).at(-1) === chars.length; } };
}
export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

// The order of ls, sort and wildcards. The box runs in C.UTF-8, like most servers: plain character codes.
export const byName = (a, b) => (a < b ? -1 : +(a > b));

// 0o4755 -> rwsr-xr-x, with the file type in front
export function modeString(n) {
  const m = n.mode;
  const triple = (b, special, on, off) => (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (special ? (b & 1 ? on : off) : b & 1 ? 'x' : '-');
  return (n.type === 'f' ? '-' : n.type)
    + triple((m >> 6) & 7, m & 0o4000, 's', 'S')
    + triple((m >> 3) & 7, m & 0o2000, 's', 'S')
    + triple(m & 7, m & 0o1000, 't', 'T');
}
