// Numbers, times and lists as a person would write them, and the raw lines as a machine does. No page in here.

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export const num = (n) => SMALL[n] ?? n.toLocaleString('en-US');
export const many = (n, one, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
export const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${num(n)} times`);
export const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// Seconds up to a hundred as they are, then whole minutes, hours, days.
export function span(ms) {
  const s = Math.round(ms / 1000), m = Math.round(s / 60), h = Math.round(s / 3600);
  if (s < 1) return 'less than a second';
  if (s < 100 && s !== 60) return many(s, 'second');
  if (m < 100 && m !== 60) return many(m, 'minute');
  if (h < 48) return many(h, 'hour');
  return many(Math.round(h / 24), 'day');
}

const two = (n, l = 2) => String(n).padStart(l, '0');
// 10:14 PM, or 10:14:03.512 PM with exact
export function clock(t, exact = false) {
  const d = new Date(t), h = d.getHours();
  return `${h % 12 || 12}:${two(d.getMinutes())}${exact ? `:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
export const between = (a, b) => (clock(a) === clock(b) ? clock(a) : `${clock(a)} to ${clock(b)}`);
export const day = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

// A line of the raw log, in parts: 1,204  10:21:40.103 PM  coin.turn  coin=oscp side=back
export const raw = ({ n, t, kind, data }) => ({
  n: n.toLocaleString('en-US'), at: clock(t, true), kind,
  data: Object.entries(data || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, `${v}`.replace(/\s+/g, ' ')]).map(([k, v]) => `${k}=${v.includes(' ') ? `"${v}"` : v}`).join(' '),
});
export const flat = (line) => { const r = raw(line); return `${r.n}  ${r.at}  ${r.kind}  ${r.data}`.trimEnd(); };
