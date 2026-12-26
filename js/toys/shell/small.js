// Small helpers people reach for in scripts: timeout, nohup, nice, mktemp, truncate, factor, join, expand and tput.
import { opts, usage, inputs, number, wholeText, linesOf, stdin, toBytes, toText } from './kit.js';
import { FsError, byName, concat } from './fs.js';
import { Usage, Interrupt } from './bash.js';

/* ---------- running something else ---------- */

const cannot = (c) => (name, what) => `${c.name}: failed to run command ‘${name}’: ${what}\n`;

// Gives a command its own stop button, pressed when the time is up. Ctrl+C still reaches it.
async function* timeout(c) {
  const { rest } = opts(c, 'k:s:vf', { 'kill-after': 'k', signal: 's', verbose: 'v', foreground: 'f', 'preserve-status': null }, { stop: true, status: 125 });
  if (rest.length < 2) throw usage(c, rest.length ? undefined : `Try '${c.name} --help' for more information.`, 125);
  const m = /^(\d*\.?\d+)([smhd]?)$/.exec(rest[0]);
  if (!m) throw usage(c, `timeout: invalid time interval ‘${rest[0]}’\nTry 'timeout --help' for more information.`, 125);
  const own = new AbortController(), pass = () => own.abort();
  let over = false;
  const check = () => { if (own.signal.aborted) throw new Interrupt(); };
  const until = (p) => c.until(Promise.race([p, new Promise((_, no) => { own.signal.addEventListener('abort', () => no(new Interrupt()), { once: true }); })]));
  const timer = +m[1] ? setTimeout(() => { over = true; own.abort(); }, m[1] * { s: 1e3, m: 6e4, h: 36e5, d: 864e5, '': 1e3 }[m[2]]) : 0;
  c.sig.addEventListener('abort', pass, { once: true });
  try {
    return yield* c.sh.spawn(rest.slice(1), { ...c, sig: own.signal, until, sleep: (ms) => until(c.sleep(ms)), breathe: async () => { check(); await c.breathe(); check(); } }, cannot(c));
  } catch (e) {
    if (e instanceof Interrupt && over && !c.sig.aborted) return 124;
    throw e;
  } finally { clearTimeout(timer); c.sig.removeEventListener('abort', pass); }
}
async function* nice(c) {
  const args = [...c.args];
  while (args[0]?.startsWith('-')) { const a = args.shift(); if (a === '-n') args.shift(); }
  if (!args.length) { yield '0\n'; return 0; }
  return yield* c.sh.spawn(args, c, cannot(c));
}
async function* nohup(c) {
  if (!c.args.length) throw usage(c, undefined, 125);
  if (!c.tty) return yield* c.sh.spawn(c.args, c, cannot(c));
  c.err("nohup: ignoring input and appending output to 'nohup.out'\n");
  const run = c.sh.spawn(c.args, { ...c, tty: false }, cannot(c));
  for (;;) { const { value, done } = await run.next(); if (done) return value; if (typeof value === 'string' || value instanceof Uint8Array) c.fs.write(c.s.user, c.s.cwd, 'nohup.out', value, { append: true }); }
}

/* ---------- files ---------- */

async function* mktemp(c) {
  const { f, rest } = opts(c, 'dup:tq', { directory: 'd', 'dry-run': 'u', tmpdir: 'p', quiet: 'q' });
  const shape = rest[0] ?? 'tmp.XXXXXXXXXX', m = /^(.*?)(X{3,})([^X/]*)$/.exec(shape);
  if (!m) throw usage(c, `mktemp: too few X's in template ‘${shape}’`);
  const dir = f.p ?? (rest.length && !f.t ? '' : c.s.vars.TMPDIR || '/tmp'), abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const path = (dir ? `${dir.replace(/(.)\/$/, '$1')}/` : '') + m[1] + m[2].replace(/X/g, () => abc[Math.floor(Math.random() * abc.length)]) + m[3];
  if (!f.u) {
    try { if (f.d) c.fs.mkdir(c.s.user, c.s.cwd, path); else c.fs.write(c.s.user, c.s.cwd, path, ''); } catch (e) { throw new Usage(`mktemp: failed to create ${f.d ? 'directory' : 'file'} via template ‘${path.replace(/[^/]*$/, shape)}’: ${e.message}`); }
    c.fs.find(c.s.user, c.s.cwd, path).node.mode = f.d ? 0o700 : 0o600;
  }
  yield path + '\n';
  return 0;
}
async function* truncate(c) {
  const { f, rest } = opts(c, 's:cr:o', { size: 's', 'no-create': 'c', reference: 'r' });
  if (f.s == null && f.r == null) throw usage(c, "truncate: you must specify either ‘--size’ or ‘--reference’\nTry 'truncate --help' for more information.");
  if (!rest.length) throw usage(c, "truncate: missing file operand\nTry 'truncate --help' for more information.");
  const { fs, s } = c, want = f.r != null ? fs.size(fs.find(s.user, s.cwd, f.r).node) : number({ ...c, name: 'truncate' }, f.s, 'number');
  for (const p of rest) {
    const n = fs.exists(s.user, s.cwd, p);
    if (!n && f.c) continue;
    const old = n ? toBytes(fs.read(s.user, s.cwd, p)) : new Uint8Array(0), size = Math.max(0, /^[+-]/.test(f.s ?? '') ? old.length + want : want);
    if (size > 262144) throw new FsError('ENOSPC');
    fs.write(s.user, s.cwd, p, size > old.length ? concat([old, new Uint8Array(size - old.length)]) : toText(old.slice(0, size)));
  }
  return 0;
}

/* ---------- text ---------- */

async function* factor(c) {
  let st = 0;
  for (const w of c.args.length ? c.args : (await stdin(c).text()).split(/\s+/).filter(Boolean)) {
    if (!/^\+?\d+$/.test(w)) { c.err(`factor: ‘${w}’ is not a valid positive integer\n`); st = 1; continue; }
    let n = BigInt(w), out = '';
    if (n > 10n ** 14n) { c.err(`factor: ‘${w}’ is too large\n`); st = 1; continue; } // it would only warm up the phone
    for (let d = 2n; d * d <= n; d += d === 2n ? 1n : 2n) { if (d % 1001n === 0n) await c.breathe(); while (n % d === 0n) { out += ` ${d}`; n /= d; } }
    yield `${BigInt(w)}:${out}${n > 1n ? ` ${n}` : ''}\n`;
  }
  return st;
}
async function* expand(c) {
  const back = c.name === 'unexpand', { f, rest } = opts(c, 't:ia', { tabs: 't', initial: 'i', all: 'a' }), w = Math.max(1, f.t ? number(c, f.t, 'tab size') : 8);
  for await (const { stream } of inputs(c, rest)) {
    for await (const line of stream.lines()) {
      let out = '', col = 0;
      if (!back) for (const ch of line) { const n = ch === '\t' ? w - (col % w) : 1; out += ch === '\t' ? ' '.repeat(n) : ch; col += n; }
      else {
        let gap = 0, lead = true;
        for (const ch of line) {
          col++;
          if (ch === ' ' && (lead || f.a || f.t)) { gap++; if (col % w === 0) { out += gap > 1 ? '\t' : ' '; gap = 0; } continue; }
          out += ' '.repeat(gap) + ch;
          gap = 0;
          lead = false;
        }
        out += ' '.repeat(gap);
      }
      yield out + (stream.open ? '' : '\n');
    }
  }
  return c.failed ? 1 : 0;
}
async function* join(c) {
  const { f, rest } = opts(c, 't:1:2:j:a:v:i', {});
  if (rest.length !== 2) throw usage(c, rest.length ? `join: missing operand after ‘${rest.at(-1)}’\nTry 'join --help' for more information.` : undefined);
  const sep = f.t ?? ' ', read = async (p, key) => linesOf(await wholeText(c, [p])).map((l) => { const all = f.t ? l.split(f.t) : l.trim().split(/\s+/); return { key: all[key - 1] ?? '', rest: all.filter((_, i) => i !== key - 1) }; });
  const a = await read(rest[0], +(f[1] ?? f.j ?? 1)), b = await read(rest[1], +(f[2] ?? f.j ?? 1));
  if (c.failed) return 1;
  const alone = f.v ?? f.a, line = (x) => [x.key, ...x.rest].join(sep) + '\n';
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    await c.breathe();
    const d = i >= a.length ? 1 : j >= b.length ? -1 : byName(a[i].key, b[j].key);
    if (d) { const x = d < 0 ? a[i++] : b[j++]; if (alone === (d < 0 ? '1' : '2')) yield line(x); continue; }
    const key = a[i].key, from = j;
    for (; i < a.length && a[i].key === key; i++) for (j = from; j < b.length && b[j].key === key; j++) if (!f.v) { await c.breathe(); yield [key, ...a[i].rest, ...b[j].rest].join(sep) + '\n'; }
  }
  return 0;
}

/* ---------- the terminal ---------- */

async function* tput(c) {
  const [what, n = ''] = c.args, sgr = { bold: 1, dim: 2, smul: 4, rmul: 24, rev: 7, sitm: 3, ritm: 23, smso: 7, rmso: 27, sgr0: 0 };
  if (!what) throw usage(c, 'usage: tput [-V] [-S] [-T term] capname', 2);
  if (what === 'cols' || what === 'co') yield c.cols + '\n';
  else if (what === 'lines' || what === 'li') yield '24\n';
  else if (what === 'colors') yield '256\n';
  else if (what === 'clear' || what === 'reset') yield '\x1b[2J';
  else if (Object.hasOwn(sgr, what)) yield `\x1b[${sgr[what]}m`;
  else if ((what === 'setaf' || what === 'setab') && +n >= 0 && +n < 16) yield `\x1b[${(what === 'setaf' ? 30 : 40) + (+n % 8) + (+n > 7 ? 60 : 0)}m`;
  else if (!/^(civis|cnorm|cup|el|ed|sc|rc|home|bel)$/.test(what)) { c.err(`tput: unknown terminfo capability '${what}'\n`); return 4; }
  return 0;
}
async function* stty(c) {
  if (c.args[0] === 'size') yield `24 ${c.cols}\n`;
  else if (!c.args.length || c.args[0] === '-a') yield `speed 38400 baud; rows 24; columns ${c.cols};\nintr = ^C; erase = ^?; kill = ^U; eof = ^D; werase = ^W; lnext = ^V;\n`;
  return 0;
}

export const SMALL = {
  timeout: { run: timeout }, nice: { run: nice }, nohup: { run: nohup }, mktemp: { run: mktemp }, truncate: { run: truncate },
  factor: { run: factor }, expand: { run: expand }, unexpand: { run: expand }, join: { run: join }, tput: { run: tput, hide: true }, stty: { run: stty, hide: true },
};
