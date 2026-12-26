// The building. Every floor is a folder in /, the rooms on it are folders inside that folder, and the
// stairs are / itself: whoever goes from one floor to another passes through it, like every path does.
// Nothing here draws. tower.js does that, and rooms.js knows what stands in each room.

// From the street up. left, right: the rooms on both sides of the stairs. all: one room across the floor.
export const FLOORS = [
  { sign: '/', left: 'tmp', right: 'dev' },
  { sign: '/home', left: 'analyst', right: 'guest' },
  { sign: '/var', left: 'backups', right: 'log' },
  { sign: '/usr', left: 'bin', right: 'local' },
  { sign: '/etc', left: 'etc', right: 'cron' },
  { sign: '/root', all: 'root' },
];

// Which folder a room is, and what its sign says. The sign continues the one of the floor.
export const ROOMS = {
  tmp: { path: '/tmp', sign: 'tmp' }, dev: { path: '/dev', sign: 'dev' },
  analyst: { path: '/home/analyst', sign: 'analyst' }, guest: { path: '/home/guest', sign: 'guest' },
  backups: { path: '/var/backups', sign: 'backups' }, log: { path: '/var/log', sign: 'log' },
  bin: { path: '/usr/bin', sign: 'bin' }, local: { path: '/usr/local', sign: 'local' },
  etc: { path: '/etc', sign: '' }, cron: { path: '/etc/cron.d', sign: 'cron.d' },
  root: { path: '/root', sign: '' },
};
FLOORS.forEach((f, floor) => { for (const side of ['left', 'right', 'all']) if (f[side]) Object.assign(ROOMS[f[side]], { floor, side }); });

// Where a path is. The longest beginning wins. A folder without a room of its own is on the landing of
// its floor (stairs:2), or, for the ones that belong to the machine itself, next to the front door.
const WHERE = Object.entries({
  '/': 'stairs:0', '/tmp': 'tmp',
  '/dev': 'dev', '/proc': 'dev', '/sys': 'dev', '/boot': 'dev', '/run': 'dev', '/media': 'dev', '/mnt': 'dev', '/srv': 'dev', '/opt': 'dev', '/lost+found': 'dev',
  '/home': 'stairs:1', '/home/analyst': 'analyst', '/home/guest': 'guest',
  '/var': 'stairs:2', '/var/backups': 'backups', '/var/log': 'log', '/var/run': 'dev',
  '/usr': 'stairs:3', '/usr/bin': 'bin', '/usr/sbin': 'bin', '/usr/lib': 'bin', '/bin': 'bin', '/sbin': 'bin', '/lib': 'bin', '/lib64': 'bin', '/usr/local': 'local', '/usr/share': 'local',
  '/etc': 'etc', '/etc/cron.d': 'cron', '/etc/cron.hourly': 'cron', '/etc/crontab': 'cron', '/etc/ssh': 'cron',
  '/root': 'root',
}).sort((a, b) => b[0].length - a[0].length);
export const placeOf = (path) => WHERE.find(([p]) => path === p || path.startsWith(p === '/' ? p : p + '/'))[1];
export const floorOf = (place) => (place.startsWith('stairs:') ? +place.slice(7) : ROOMS[place].floor);

// The way from one place to another: out of the room, along the stairs, into the next room.
export function route(from, to) {
  if (from === to) return [];
  const a = floorOf(from), b = floorOf(to), way = [], stairs = (f) => `stairs:${f}`;
  if (from !== stairs(a)) way.push(stairs(a));
  for (let f = a; f !== b;) { f += Math.sign(b - a); way.push(stairs(f)); }
  if (to !== stairs(b)) way.push(to);
  return way;
}
