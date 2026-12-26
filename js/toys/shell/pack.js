// tar and gzip. The archives are real ones: what is packed here opens on any other machine.
import { opts, usage, strftime } from './kit.js';
import { FsError, concat, modeString, toBytes, toText, wildcard } from './fs.js';
import { walkTree } from './files.js';

/* ---------- gzip ---------- */

const MOST = 4 << 20; // a small file can unpack into a very large one

async function press(bytes, Kind) {
  const reader = new Blob([bytes]).stream().pipeThrough(new Kind('gzip')).getReader(), parts = [];
  for (let size = 0; ;) {
    const { value, done } = await reader.read();
    if (done) return concat(parts);
    if ((size += value.length) > MOST) { reader.cancel().catch(() => {}); throw new FsError('ENOMEM'); }
    parts.push(value);
  }
}
const packed = (b) => b[0] === 0x1f && b[1] === 0x8b;
class Broken extends Error {}
async function unpack(b) {
  if (!packed(b)) throw new Broken('not in gzip format');
  try { return await press(b, DecompressionStream); } catch (e) { throw e instanceof FsError ? e : new Broken('unexpected end of file'); }
}
// What zgrep looks at: the text inside, or the file itself when it was never packed.
export const plainly = (b) => (packed(b) ? unpack(b).catch(() => new Uint8Array(0)) : b);

// The same without any squeezing, for the archives that are on the disk from the start: nobody waits for those.
export function wrap(b) {
  const parts = [new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3])], tail = new DataView(new ArrayBuffer(8));
  for (let at = 0; at < b.length; at += 65535) { const x = b.subarray(at, at + 65535), n = x.length; parts.push(new Uint8Array([+(at + n >= b.length), n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]), x); }
  let crc = -1;
  for (const x of b) { crc ^= x; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  tail.setInt32(0, ~crc, true);
  tail.setUint32(4, b.length, true);
  return concat([...parts, new Uint8Array(tail.buffer)]);
}

// how: d for gunzip, dc for zcat
const gzip = (how = '') => async function* (c) {
  const { f, rest } = opts(c, 'cdfklnqtv123456789', { stdout: 'c', 'to-stdout': 'c', decompress: 'd', uncompress: 'd', force: 'f', keep: 'k', list: 'l', quiet: 'q', test: 't', verbose: 'v', fast: '1', best: '9' });
  const { fs, s } = c, open = how.includes('d') || f.d || f.t || f.l, show = how.includes('c') || f.c;
  const saved = (small, big) => `${(big ? (1 - (small - 18) / big) * 100 : 0).toFixed(1)}%`;
  let st = 0, first = true;
  const say = (m, bad) => { st = Math.max(st, bad); if (!f.q) c.err(`gzip: ${m}\n`); };
  for (const name of rest.length ? rest : ['-']) {
    await c.breathe();
    const path = open && !/\.t?gz$/.test(name) && !fs.exists(s.user, s.cwd, name) ? `${name}.gz` : name;
    try {
      if (name === '-') {
        if (open ? !c.stdin : c.tty) { say(`compressed data not ${open ? 'read from' : 'written to'} a terminal. Use -f to force ${open ? 'de' : ''}compression.\nFor help, type: gzip -h`, 1); return st; }
        const b = await c.stdin?.bytes() ?? new Uint8Array(0), out = open ? await unpack(b) : await press(b, CompressionStream);
        if (!f.t) yield out;
        continue;
      }
      const { node } = fs.find(s.user, s.cwd, path), to = open ? path.replace(/\.tgz$/, '.tar').replace(/\.gz$/, '') : `${path}.gz`;
      if (node.type === 'd') { say(`${path} is a directory -- ignored`, 2); continue; }
      const stays = show || f.t || f.l; // the file on the disk is left alone
      if (!stays && open && to === path) { say(`${path}: unknown suffix -- ignored`, 2); continue; }
      if (!stays && !open && /\.t?gz$/.test(path)) { say(`${path} already has .gz suffix -- unchanged`, 0); continue; }
      const b = toBytes(fs.read(s.user, s.cwd, path)), out = open ? await unpack(b) : await press(b, CompressionStream);
      if (f.l) { yield `${first ? '         compressed        uncompressed  ratio uncompressed_name\n' : ''}${String(b.length).padStart(19)} ${String(out.length).padStart(19)}  ${saved(b.length, out.length)} ${to}\n`; first = false; continue; }
      if (f.t) { if (f.v) c.err(`${path}:\t OK\n`); continue; }
      if (show) { yield out; continue; }
      if (!f.f && fs.exists(s.user, s.cwd, to)) { say(`${to} already exists;\tnot overwritten`, 2); continue; }
      const made = fs.write(s.user, s.cwd, to, out).node;
      if (made.uid === s.user.uid) Object.assign(made, { mode: node.mode & 0o777, mtime: node.mtime });
      if (!f.k) fs.remove(s.user, s.cwd, path);
      if (f.v) c.err(`${path}:\t ${saved(open ? b.length : out.length, open ? out.length : b.length)} -- ${f.k ? 'created' : 'replaced with'} ${to}\n`);
    } catch (e) {
      if (e instanceof FsError) say(`${path}: ${e.message}`, 1); else if (e instanceof Broken) { if (!f.q) c.err('\n'); say(`${name === '-' ? 'stdin' : path}: ${e.message}`, 1); } else throw e;
    }
  }
  return st;
};

/* ---------- the format of tar ---------- */

// The fields of a header, where each one starts and how long it is.
const FIELD = { name: [0, 100], mode: [100, 8], uid: [108, 8], gid: [116, 8], size: [124, 12], mtime: [136, 12], sum: [148, 8], type: [156, 1], target: [157, 100], magic: [257, 8], user: [265, 32], group: [297, 32], prefix: [345, 155] };
const total = (h) => h.reduce((n, x, i) => n + (i >= 148 && i < 156 ? 32 : x), 0);
const rest512 = (n) => -n & 511; // everything comes in pieces of 512 bytes

function header(e) {
  const h = new Uint8Array(512);
  for (const [k, [at, long]] of Object.entries(FIELD)) if (e[k] != null) h.set(toBytes(typeof e[k] === 'number' ? e[k].toString(8).padStart(long - 1, '0') : e[k]).subarray(0, long), at);
  h.set(toBytes(`${total(h).toString(8).padStart(6, '0')}\0 `), 148);
  return h;
}
// One file. A name of more than 100 bytes travels in front of it, in a piece of its own.
function member(e, data = new Uint8Array(0)) {
  const name = toBytes(e.name), piece = (e, d) => [header({ ...e, size: d.length, magic: 'ustar  ' }), d, new Uint8Array(rest512(d.length))];
  return [...(name.length > 100 ? piece({ name: '././@LongLink', mode: 0, uid: 0, gid: 0, mtime: 0, type: 'L' }, concat([name, new Uint8Array(1)])) : []), ...piece(e, data)];
}
const finish = (parts) => { const n = parts.reduce((s, x) => s + x.length, 0) + 1024; return concat([...parts, new Uint8Array(1024 + (10240 - n % 10240) % 10240)]); };
const TYPE = { f: '0', l: '2', c: '3', d: '5' };
const about = (n, name, box) => ({ name: n.type === 'd' ? `${name}/` : name, mode: n.mode & 0o7777, uid: n.uid, gid: n.gid, mtime: Math.floor(n.mtime / 1000), type: TYPE[n.type], target: n.target, user: box.nameOf(n.uid), group: box.groupOf(n.gid) });
// An archive of [{ node, path }], without asking anybody for permission.
export const archive = (list, box) => finish(list.flatMap(({ node, path }) => member(about(node, path.replace(/^\/+/, ''), box), node.type === 'f' ? toBytes(typeof node.data === 'function' ? node.data() : node.data) : undefined)));

function* members(b) {
  let long = null;
  if (b.length && b.length < 512) throw new Broken('This does not look like a tar archive');
  for (let at = 0; at + 512 <= b.length;) {
    const h = b.subarray(at, at + 512), text = (k) => toText(h.slice(FIELD[k][0], FIELD[k][0] + FIELD[k][1])).replace(/\0[^]*$/, ''), num = (k) => parseInt(text(k).trim() || '0', 8);
    if (h.every((x) => !x)) return;
    if (num('sum') !== total(h)) throw new Broken('This does not look like a tar archive');
    const size = num('size'), data = b.subarray(at + 512, at + 512 + size), type = text('type') || '0';
    if (!(data.length >= size)) throw new Broken('Unexpected EOF in archive');
    at += 512 + size + rest512(size);
    if (type === 'L') { long = toText(data.slice()).replace(/\0[^]*$/, ''); continue; }
    if (!/[0-57]/.test(type)) continue; // extras that other programs add
    const front = text('magic') === 'ustar' ? text('prefix') : '';
    yield { name: long ?? (front ? `${front}/` : '') + text('name'), type, data, target: text('target'), mode: num('mode') & 0o7777, uid: num('uid'), gid: num('gid'), mtime: num('mtime') * 1000, user: text('user'), group: text('group') };
    long = null;
  }
}

/* ---------- tar ---------- */

const HELP = "\nTry 'tar --help' or 'tar --usage' for more information.";

async function* tar(c) {
  const { fs, s } = c, args = [...c.args];
  // The old way, without a dash: tar xzf file. Every letter that needs a word takes the next one.
  if (/^[a-zA-Z]+$/.test(args[0] ?? '')) args.unshift(...[...args.shift()].flatMap((x) => { if (!/[fC]/.test(x)) return `-${x}`; if (!args.length) throw usage(c, `tar: Old option '${x}' requires an argument.${HELP}`, 2); return [`-${x}`, args.shift()]; }));
  const { f, rest } = opts({ ...c, args }, 'cxtf:zjJaC:vpkOhPs:e:', { create: 'c', extract: 'x', get: 'x', list: 't', file: 'f', gzip: 'z', gunzip: 'z', bzip2: 'j', xz: 'J', 'auto-compress': 'a', directory: 'C', verbose: 'v', 'keep-old-files': 'k', 'to-stdout': 'O', 'absolute-names': 'P', 'strip-components': 's', exclude: 'e', 'same-permissions': 'p', 'preserve-permissions': 'p', 'no-same-owner': null, wildcards: null, totals: null }, { status: 2, many: 'e' });
  const jobs = [...'cxt'].filter((k) => f[k]), name = f.f === '-' ? null : f.f, dir = fs.join(s.cwd, f.C ?? '.');
  if (jobs.length !== 1) throw usage(c, `tar: ${jobs.length ? "You may not specify more than one '-Acdtrux', '--delete' or  '--test-label' option" : "You must specify one of the '-Acdtrux', '--delete' or '--test-label' options"}${HELP}`, 2);
  let bad = false;
  const oops = (m) => { c.err(`tar: ${m}\n`); bad = true; }, stop = (m) => { c.err(`tar: ${m}\ntar: Error is not recoverable: exiting now\n`); return 2; };
  const over = () => { if (bad) c.err('tar: Exiting with failure status due to previous errors\n'); return bad ? 2 : 0; };
  if (f.j || f.J) { c.err(`tar (child): ${f.j ? 'bzip2' : 'xz'}: Cannot exec: No such file or directory\ntar (child): Error is not recoverable: exiting now\n`); return stop('Child returned status 2'); }
  if (f.C) { try { if (fs.find(s.user, s.cwd, f.C).node.type !== 'd') throw new FsError('ENOTDIR'); } catch (e) { return stop(`${f.C}: Cannot open: ${e.message}`); } }
  const never = (f.e ?? '').split('\n').filter(Boolean).map((p) => wildcard(p)), left = (path) => never.some((w) => w.test(path) || path.split('/').some((x) => w.test(x)));
  // No name in an archive starts with / or climbs out with .., so that unpacking stays in one folder.
  const told = new Set(), inside = (path) => { const [front] = /^(\/|(.*\/)?\.\.(\/|$))+/.exec(path) ?? ['']; if (!front || f.P) return path; if (!told.has(front)) c.err(`tar: Removing leading \`${front}' from member names\n`); told.add(front); return path.slice(front.length); };

  if (f.c) {
    if (!rest.length) throw usage(c, `tar: Cowardly refusing to create an empty archive${HELP}`, 2);
    if (!name && c.tty) return stop('Refusing to write archive contents to terminal (missing -f option?)');
    const parts = [], self = name && fs.join(s.cwd, name), keep = (b) => { try { if (name) fs.write(s.user, s.cwd, name, b); return true; } catch (e) { if (!(e instanceof FsError)) throw e; stop(`${name}: Cannot ${b ? 'write' : 'open'}: ${e.message}`); return false; } };
    let size = 0;
    if (!keep('')) return 2;
    for (const p of rest) {
      let top;
      try { top = fs.find(s.user, dir, p, { follow: false }).node; } catch (e) { oops(`${p}: Cannot stat: ${e.message}`); continue; }
      for (const { node, path, denied } of walkTree(fs, s.user, top, p.replace(/(.)\/+$/, '$1'), (x) => !left(x))) {
        await c.breathe();
        if (left(path)) continue;
        if (self && fs.join(dir, path) === self) { c.err(`tar: ${path}: archive cannot contain itself; not dumped\n`); continue; }
        try {
          if (denied) throw fs.refuse(s.user, fs.join(dir, path));
          const data = node.type === 'f' ? toBytes(fs.read(s.user, dir, path)) : undefined, to = inside(path);
          if (!to) continue;
          if ((size += 1024 + (data?.length ?? 0)) > MOST) throw new FsError('ENOMEM');
          parts.push(...member(about(node, to, c.box), data));
          if (f.v) { const line = `${path}${node.type === 'd' ? '/' : ''}\n`; if (name) yield line; else c.err(line); }
        } catch (e) { if (!(e instanceof FsError)) throw e; if (e.code === 'ENOMEM') return stop(`${name ?? '-'}: Cannot write: ${e.message}`); oops(`${path}: Cannot open: ${e.message}`); }
      }
    }
    let b = finish(parts);
    if (f.z || (f.a && /\.t?gz$/.test(name ?? ''))) b = await press(b, CompressionStream);
    if (!name) yield b; else if (!keep(b)) return 2;
    return over();
  }

  if (!name && !c.stdin) return stop('Refusing to read archive contents from terminal (missing -f option?)');
  let b;
  try { b = name ? toBytes(fs.read(s.user, s.cwd, name)) : await c.stdin.bytes(); } catch (e) { if (!(e instanceof FsError)) throw e; return stop(`${name}: Cannot open: ${e.message}`); }
  try { if (f.z || packed(b)) b = await unpack(b); } catch (e) { c.err(`\ngzip: stdin: ${e.message}\n`); return stop('Child returned status 1'); }
  const seen = new Set(), later = [], root = s.user.uid === 0;
  const wanted = (n) => !rest.length || rest.some((r) => { const p = r.replace(/\/$/, ''); if (n.replace(/\/$/, '') !== p && !n.startsWith(`${p}/`)) return false; seen.add(r); return true; });
  try {
    for (const m of members(b)) {
      await c.breathe();
      if (!wanted(m.name) || left(m.name.replace(/\/$/, ''))) continue;
      if (f.t && f.v) yield `${modeString({ mode: m.mode, type: { 0: 'f', 2: 'l', 3: 'c', 5: 'd' }[m.type] ?? 'f' })} ${m.user || m.uid}/${m.group || m.gid} ${String(m.data.length).padStart(Math.max(1, 18 - `${m.user || m.uid}/${m.group || m.gid}`.length))} ${strftime('%Y-%m-%d %I:%M %p', new Date(m.mtime))} ${m.name}${m.type === '2' ? ` -> ${m.target}` : ''}\n`; else if (f.t) yield `${m.name}\n`;
      if (f.t) continue;
      if (f.O) { yield m.data.slice(); continue; }
      const to = inside(m.name).split('/').slice(+f.s || 0).join('/').replace(/\/+$/, '');
      if (!to) continue;
      if (f.v) yield `${m.name}\n`;
      try {
        const at = (p) => fs.walk(s.user, dir, p, { follow: false });
        for (const p of to.split('/').map((_, i, all) => all.slice(0, i + (m.type === '5')).join('/')).filter(Boolean)) if (!at(p).node) fs.mkdir(s.user, dir, p);
        if (m.type !== '5') {
          if (at(to).node) { if (f.k) throw new FsError('EEXIST'); fs.remove(s.user, dir, to); }
          if (m.type === '2') { fs.link(s.user, dir, m.target, to); continue; }
          if (m.type === '3') throw new FsError('EPERM');
          fs.write(s.user, dir, to, m.data.slice());
        }
        const { node } = at(to);
        if (node.uid === s.user.uid) later.push(() => Object.assign(node, { mode: root ? m.mode : m.mode & 0o777 & ~fs.umask, mtime: m.mtime }, root ? { uid: m.uid, gid: m.gid } : null));
      } catch (e) { if (!(e instanceof FsError)) throw e; oops(`${m.name}: Cannot open: ${e.message}`); }
    }
  } catch (e) { if (!(e instanceof Broken)) throw e; if (/EOF/.test(e.message)) return stop(e.message); oops(e.message); } finally { for (const set of later.reverse()) set(); }
  for (const r of rest) if (!seen.has(r)) oops(`${r}: Not found in archive`);
  return over();
}

export const PACK = { tar: { run: tar }, gzip: { run: gzip() }, gunzip: { run: gzip('d'), hide: true }, zcat: { run: gzip('dc'), hide: true } };
