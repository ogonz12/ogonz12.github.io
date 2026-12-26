// The building as a flat drawing, for browsers without WebGL. It can do everything the game asks of a building.
import { h, rng, clamp } from '../../core.js';
import { createPlan, BAY, FLOOR, GROUND, PANE } from './plan.js';
import { createCamera } from './camera.js';

const U = 100; // units of the drawing per meter
const WALLS = ['#e8c48c', '#d9b98f', '#c9c79a', '#a9c4b4', '#e2cfa4', '#9dbcc0', '#d8c7ae', '#b7c08f'];
const SKIN = ['#f1cfb0', '#e0ae86', '#c68a5e', '#9b6440', '#734628', '#f4d9c4'];
const HAIR = ['#1d1a1c', '#3a2618', '#6b4526', '#a9793f', '#8c8c8e', '#d8c08a', '#2a2f3a'];
const CLOTH = ['#1f7a80', '#2f4a7a', '#3f6b4c', '#dcdcd2', '#7a6a9a', '#4b5b66', '#b59a4a', '#8fb4c4', '#25404a'];

// One room, drawn from the middle of its window
function room(i) {
  const r = rng(i * 977 + 11), pick = (a) => a[Math.floor(r() * a.length)];
  for (let k = 0; k < 3; k++) r();
  const W = PANE.w * U, H = PANE.h * U, side = r() < 0.5 ? -1 : 1, lamp = -side * (12 + r() * 40), wall = pick(WALLS), skin = pick(SKIN), hair = pick(HAIR), cloth = pick(CLOTH), hx = side * (18 + r() * 10), hy = -6 + r() * 8;
  let s = `<g clip-path="url(#phish-pane)"><rect x="${-W / 2}" y="${-H / 2}" width="${W}" height="${H}" fill="${wall}"/>`;
  s += `<circle cx="${lamp}" cy="${-H / 2 + 26}" r="150" fill="url(#phish-warm)"/>`;
  // on the wall behind
  const what = Math.floor(r() * 4), wx = side * (52 + r() * 18);
  if (what === 0) s += `<rect x="${wx - 26}" y="-44" width="52" height="36" fill="#f3efe4"/><rect x="${wx - 20}" y="-38" width="40" height="24" fill="${pick(CLOTH)}" opacity="0.7"/>`;
  else if (what === 1) for (let k = 0; k < 3; k++) { s += `<rect x="${wx - 34}" y="${-46 + k * 26}" width="68" height="3" fill="#5a4632"/>`; for (let b = 0; b < 7; b++) s += `<rect x="${wx - 30 + b * 9}" y="${-46 + k * 26 - 12 - r() * 6}" width="6" height="18" fill="${pick(CLOTH)}"/>`; }
  else if (what === 2) s += `<path d="M${wx} 30c-4-30-26-34-26-52c16 2 24 14 26 30c0-22 4-38 22-46c4 24-14 34-20 46c10-10 20-12 28-10c-4 18-20 18-28 32z" fill="#3f6b4c"/><path d="M${wx - 13} 30h28l-4 26h-20z" fill="#d8d3c4"/>`;
  else s += `<circle cx="${wx}" cy="-34" r="15" fill="#f6f3ea" stroke="#25404a" stroke-width="3"/><path d="M${wx} -34v-9M${wx} -34h6" stroke="#25404a" stroke-width="2.4" stroke-linecap="round"/>`;
  s += `<path d="M${lamp} ${-H / 2}v20" stroke="#25404a" stroke-width="2"/><path d="M${lamp - 15} ${-H / 2 + 32}q15 -26 30 0z" fill="#fff3d8"/>`;
  // somebody at a desk, seen from the side
  const f = -side;
  s += `<g class="who"><path d="M${hx - 25} 60q-2 -44 25 -44q27 0 25 44z" fill="${cloth}"/><path d="M${hx + f * 12} 30q${f * 22} 8 ${f * 34} 18" stroke="${cloth}" stroke-width="11" fill="none" stroke-linecap="round"/><circle cx="${hx + f * 47}" cy="49" r="5.5" fill="${skin}"/>`;
  s += `<rect x="${hx - 6}" y="${hy + 4}" width="12" height="18" fill="${skin}"/><circle cx="${hx}" cy="${hy - 6}" r="16" fill="${skin}"/><path d="M${hx - f * 1} ${hy - 25}c${-f * 26} -3 ${-f * 24} 26 ${-f * 13} ${r() < 0.4 ? 40 : 30}c${f * 6} -10 ${f * 2} -20 ${f * 12} -22c${f * 10} -1 ${f * 14} -6 ${f * 14} -8c${-f * 2} -7 ${-f * 8} -10 ${-f * 13} -10z" fill="${hair}"/></g>`;
  s += `<rect x="${-W / 2}" y="56" width="${W}" height="7" fill="#6d5238"/><rect x="${-W / 2}" y="63" width="${W}" height="40" fill="#3f3122" opacity="0.75"/>`;
  const mx = hx + f * 62;
  s += `<rect x="${mx - 2}" y="36" width="4" height="20" fill="#25404a"/><path class="screen" d="M${mx - f * 3} 0l${f * 9} -5v46l${-f * 9} -4z"/><path d="M${mx + f * 6} -5h${f * 4}v46h${-f * 4}z" fill="#14272d"/><path class="shine" d="M${mx - f * 3} 0L${hx + f * 14} -14V22L${mx - f * 3} 38z"/>`;
  s += `<rect class="alarm" x="${-W / 2}" y="${-H / 2}" width="${W}" height="${H}"/></g><path d="M0 ${-H / 2}V${H / 2}" stroke="#0f2a31" stroke-width="4"/><rect class="edge" x="${-W / 2}" y="${-H / 2}" width="${W}" height="${H}" fill="none"/>`;
  return s;
}

// The hall downstairs from a to b, with a counter, two lifts and a sofa behind the glass, and the name over the door
function hall(a, b, name) {
  const H = 240, W = b - a, mid = (a + b) / 2, at = [mid - W * 0.3, mid, mid + W * 0.3], [desk, , sofa] = at, panes = Math.round(W / 242) * 2;
  const box = (x, y, w, h, fill, round = 0) => `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" fill="${fill}" rx="${round}"/>`;
  const bush = (x) => box(x - 17, -40, 34, 40, '#0d242b', 5) + `<path d="M${x} -40v-16" stroke="#3a2a1c" stroke-width="6"/><circle cx="${x}" cy="-84" r="33" fill="#2f5a3d"/><circle cx="${x - 12}" cy="-94" r="15" fill="#47774f"/><circle cx="${x + 13}" cy="-78" r="11" fill="#3d6b47"/>`;
  let s = `<clipPath id="phish-hall"><path d="M${a} ${-H}h${W}V0H${a}z"/></clipPath><g clip-path="url(#phish-hall)">${box(a, -H, W, H, '#dfc797')}${box(a, -44, W, 44, '#a9987a')}`;
  s += at.map((x) => `<circle cx="${x}" cy="${-H + 60}" r="150" fill="url(#phish-warm)"/>`).join('');
  s += [mid - 43, mid + 43].map((x) => box(x - 39, -190, 78, 146, '#7f9592') + box(x - 33, -184, 32, 140, '#bccac6') + box(x + 1, -184, 32, 140, '#b0bfbb') + box(x - 8, -203, 16, 6, '#1f7a80', 3)).join('');
  s += box(desk - 66, -178, 64, 44, '#f3efe4', 3) + box(desk - 58, -170, 48, 28, '#1f7a80') + box(desk - 92, -112, 184, 82, '#27525c', 4) + box(desk - 100, -120, 200, 11, '#d2b184', 3) + box(desk + 24, -158, 50, 32, '#14272d', 3) + box(desk + 45, -126, 8, 8, '#14272d');
  s += box(sofa - 92, -108, 184, 62, '#41706e', 14) + box(sofa - 100, -76, 200, 38, '#4f7f7c', 13) + box(sofa - 66, -102, 44, 36, '#c2a552', 9) + box(sofa - 84, -40, 9, 12, '#2a3b3d') + box(sofa + 75, -40, 9, 12, '#2a3b3d');
  s += at.map((x) => `<path d="M${x} ${-H}v42" stroke="#22363d" stroke-width="3"/><circle cx="${x}" cy="${-H + 54}" r="13" fill="#fff6e2"/>`).join('') + '</g>';
  for (let k = 0; k <= panes; k++) s += box(a + (W * k) / panes - 4, -H, 8, H, '#0f2a31');
  s += box(a, -H, W, 9, '#0f2a31') + box(a, -7, W, 7, '#0f2a31') + box(mid - 19, -132, 6, 56, '#dff3f0', 3) + box(mid + 13, -132, 6, 56, '#dff3f0', 3);
  s += box(mid - 235, -H - 12, 470, 17, '#2f626c', 3) + box(mid - 222, -H + 5, 444, 4, '#ffe2ad', 2) + `<text x="${mid}" y="${-H - 19}" text-anchor="middle" fill="#fff3dc" font-size="37" font-weight="680" letter-spacing="9">${name.toUpperCase()}</text>`;
  return s + bush(mid - 250) + bush(mid + 250);
}
// Where the parcels arrive, x: its middle
const gate = (x) => `<rect x="${x - 112}" y="-226" width="224" height="226" fill="#0f2a31"/>` + Array.from({ length: 13 }, (_, k) => `<rect x="${x - 104}" y="${-218 + k * 16.7}" width="208" height="14.5" fill="${k % 2 ? '#24434b' : '#274952'}"/>`).join('')
  + `<rect x="${x - 34}" y="-122" width="68" height="20" rx="3" fill="#a9b7b4"/><rect x="${x - 17}" y="-246" width="34" height="8" rx="4" fill="#ffe2ad"/><path d="M${x - 17} -238h34l52 74h-138z" fill="#ffe2ad" opacity="0.1"/>`;

export function createFlat({ people, name, still }) {
  const el = h('div', { class: 'phish-view phish-flat' });
  let plan = null, svg = null, rooms = [];
  const cam = createCamera(still);

  function draw(tall) {
    plan = createPlan(people, tall);
    const W = plan.width * U, H = plan.height * U, wall = '#1c3f48';
    let s = '<defs><radialGradient id="phish-warm"><stop offset="0" stop-color="#fff2cf" stop-opacity="0.95"/><stop offset="0.5" stop-color="#ffe0a0" stop-opacity="0.35"/><stop offset="1" stop-color="#ffd890" stop-opacity="0"/></radialGradient>' + `<clipPath id="phish-pane"><rect x="${-PANE.w * U / 2}" y="${-PANE.h * U / 2}" width="${PANE.w * U}" height="${PANE.h * U}"/></clipPath></defs>`;
    s += `<rect x="${-W / 2}" y="${-H}" width="${W}" height="${H}" fill="${wall}"/><rect x="${-W / 2 - 16}" y="${-H - 10}" width="${W + 32}" height="26" fill="#2b5a63"/>`;
    for (let f = 0; f <= plan.rows; f++) s += `<rect x="${-W / 2}" y="${-(GROUND + f * FLOOR) * U - 5}" width="${W}" height="9" fill="#2b5a63"/>`;
    const half = (tall ? 1.45 : 3.4) * BAY * U;
    s += (tall ? gate(3 * BAY * U) : '') + hall(-half, half, name);
    s += plan.windows.map((w) => `<g class="room" data-i="${w.i}" transform="translate(${w.x * U} ${-w.y * U})">${room(w.i)}</g>`).join('');
    svg?.remove();
    // As large as its own units. Laid out small and enlarged a hundred times, it would leave its right edge standing behind it in Safari:
    // what is rounded off the box of an element is not cleared when it moves, and it would be enlarged too.
    const holder = h('div', { html: `<svg viewBox="${-W / 2 - 20} ${-H - 20} ${W + 40} ${H + 20}" width="${W + 40}" height="${H + 20}" aria-hidden="true">${s}</svg>` });
    svg = holder.firstChild;
    const old = rooms.map((n) => n.className.baseVal);
    rooms = plan.windows.map((w) => svg.querySelector(`[data-i="${w.i}"]`));
    old.forEach((c, i) => rooms[i].setAttribute('class', c));
    el.append(svg);
  }

  const cls = (i, name, on) => rooms[i]?.classList.toggle(name, on);
  const papers = new Set(), soon = new Set();

  const house = {
    el,
    kind: 'flat',
    get plan() { return plan; },
    resize(w, height, tall) {
      if (!plan || plan.tall !== tall) draw(tall);
    },
    view(box, i, k, slow) { cam.aim(plan, box, i, k, slow); place(); },
    rect: cam.rect, pick: cam.pick, jump() { cam.jump(); place(); },
    mark(i) { rooms.forEach((_, k) => cls(k, 'mark', k === i)); },
    look(i) { rooms.forEach((_, k) => cls(k, 'look', k === i)); },
    read(i) { cls(i, 'read', true); },
    good(i) { cls(i, 'read', false); cls(i, 'glad', true); soon.add({ t: 1.6, fn: () => cls(i, 'glad', false) }); },
    click(i) { cls(i, 'click', true); },
    lose(i) { cls(i, 'lost', true); cls(i, 'click', true); cls(i, 'read', false); },
    restore(i) { cls(i, 'lost', false); cls(i, 'click', false); cls(i, 'read', false); },
    // copies leave these windows one after the other and gather behind the sheet
    pull(list, to, each, done) {
      let left = list.length;
      const land = () => { if (--left === 0) done(); };
      list.forEach((i, n) => {
        const t = still() ? 0 : 0.12 + (n / list.length) * 1.5;
        papers.add({ i, t: -t, to, each, n, land, el: null });
      });
    },
    step(dt) {
      cam.step(dt);
      for (const j of [...soon]) if ((j.t -= dt) <= 0) { soon.delete(j); j.fn(); }
      for (const p of papers) {
        p.t += dt;
        if (p.t < 0) continue;
        if (!p.el) { if (still()) { p.each(p.n); p.land(); papers.delete(p); continue; } p.el = h('i', { class: 'phish-copy' }); el.append(p.el); p.from = house.rect(p.i); p.each(p.n); cls(p.i, 'read', false); }
        const q = clamp(p.t / 0.95), e = q * q * (3 - 2 * q), x = p.from.x + p.from.w / 2 + (p.to.x - p.from.x) * e, y = p.from.y + p.from.h / 2 + (p.to.y - p.from.y) * e - Math.sin(q * Math.PI) * 90;
        p.el.style.transform = `translate(${x}px, ${y}px) rotate(${(p.n % 2 ? 1 : -1) * q * 200}deg) scale(${0.5 + Math.sin(q * Math.PI) * 1.1})`;
        if (q >= 1) { p.el.remove(); papers.delete(p); p.land(); }
      }
      place();
    },
    takeover() { rooms.forEach((_, i) => { rooms[i].style.setProperty('--wait', `${still() ? 0 : (i % 11) * 0.09}s`); cls(i, 'lost', true); }); },
    clear() { soon.clear(); rooms.forEach((n) => { n.setAttribute('class', 'room'); }); },
    day() {},
    draw() {},
    destroy() { papers.clear(); soon.clear(); el.remove(); },
  };

  function place() {
    if (!svg) return;
    const W = plan.width + 0.4, H = plan.height + 0.2;
    svg.style.transform = `translate(${cam.x - (W / 2) * cam.unit}px, ${cam.y - H * cam.unit}px) scale(${cam.unit / U})`;
  }
  return house;
}
