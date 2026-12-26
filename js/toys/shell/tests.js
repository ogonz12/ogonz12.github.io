// The questions that [ ], test and [[ ]] can ask about files, words and numbers.
import { FsError } from './fs.js';

const node = (c, p) => c.fs.exists(c.s.user, c.s.cwd, p);
const may = (c, p, bit) => { const n = node(c, p); return !!n && c.fs.can(c.s.user, n, bit); };
const type = (c, p, t) => node(c, p)?.type === t;

export const UNARY = {
  '-e': (v, c) => !!node(c, v), '-a': (v, c) => !!node(c, v), '-f': (v, c) => type(c, v, 'f'), '-d': (v, c) => type(c, v, 'd'), '-c': (v, c) => type(c, v, 'c'), '-b': () => false, '-p': () => false, '-S': () => false,
  '-L': (v, c) => { try { return c.fs.find(c.s.user, c.s.cwd, v, { follow: false }).node.type === 'l'; } catch (e) { if (e instanceof FsError) return false; throw e; } },
  '-s': (v, c) => { const n = node(c, v); return !!n && c.fs.size(n) > 0; },
  '-r': (v, c) => may(c, v, 4), '-w': (v, c) => may(c, v, 2), '-x': (v, c) => may(c, v, 1),
  '-u': (v, c) => !!((node(c, v)?.mode ?? 0) & 0o4000), '-g': (v, c) => !!((node(c, v)?.mode ?? 0) & 0o2000), '-k': (v, c) => !!((node(c, v)?.mode ?? 0) & 0o1000),
  '-O': (v, c) => node(c, v)?.uid === c.s.user.uid, '-G': (v, c) => node(c, v)?.gid === c.s.user.gid,
  '-z': (v) => v === '', '-n': (v) => v !== '', '-v': (v, c) => { const [, k, at = '0'] = /^(\w+)(?:\[(.*)\])?$/.exec(v) ?? ['', ''], all = c.s.vars[k]; return (all instanceof Map ? all.get(at) : Array.isArray(all) ? all[at] : +at ? undefined : all) !== undefined; }, '-t': (v, c) => (v === '0' ? !c.stdin : !!c.tty), '-o': () => false,
};
UNARY['-h'] = UNARY['-L'];

const time = (c, p) => node(c, p)?.mtime;
export const BINARY = {
  '=': (a, b) => a === b, '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b,
  '-eq': (a, b) => a === b, '-ne': (a, b) => a !== b, '-lt': (a, b) => a < b, '-le': (a, b) => a <= b, '-gt': (a, b) => a > b, '-ge': (a, b) => a >= b,
  '-nt': (a, b, c) => time(c, a) > (time(c, b) ?? -Infinity), '-ot': (a, b, c) => (time(c, a) ?? -Infinity) < time(c, b), '-ef': (a, b, c) => !!node(c, a) && node(c, a) === node(c, b),
};
export const counts = (op) => /^-(eq|ne|lt|le|gt|ge)$/.test(op); // these compare numbers
