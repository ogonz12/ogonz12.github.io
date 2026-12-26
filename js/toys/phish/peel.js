// A label coming off the paper. The label itself is ordinary HTML. For the half second in which it curls and
// comes away, a canvas over the sheet draws it: the printed side in thin strips around a cylinder, the back as one shape.
import { clamp, lerp } from '../../core.js';

const ROUND = 24;                  // radius of the curl
const TURN = 2.62;                 // how far the paper bends back before it runs straight on, 150 degrees
const EDGE = (ROUND * Math.PI) / 2; // paper that has come this far stands on its edge: from here on its back is seen
const BENT = ROUND * TURN;         // and from here on it is straight again
const EYE = 1500;                  // distance of the eye, for the part that comes towards it
const STRIP = 2;                   // width of a strip

const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) });

// Draws an element as it stands in the page: backgrounds, text and the paths of its icons. Enough for a label, no more.
function copy(el, scale) {
  const box = el.getBoundingClientRect(), c = sheet(box.width * scale, box.height * scale), g = c.getContext('2d');
  g.scale(scale, scale);
  g.translate(-box.left, -box.top);
  const walk = (n) => {
    const s = getComputedStyle(n), r = n.getBoundingClientRect();
    if (n.tagName === 'svg') {
      const [, , vw, vh] = n.getAttribute('viewBox').split(' ').map(Number);
      g.save();
      g.translate(r.left, r.top);
      g.scale(r.width / vw, r.height / vh);
      for (const p of n.querySelectorAll('path')) {
        const t = getComputedStyle(p), d = new Path2D(p.getAttribute('d'));
        if (t.fill !== 'none') { g.fillStyle = t.fill; g.fill(d); }
        if (t.stroke !== 'none') { g.strokeStyle = t.stroke; g.lineWidth = parseFloat(t.strokeWidth); g.lineCap = t.strokeLinecap; g.lineJoin = 'round'; g.stroke(d); }
      }
      g.restore();
      return;
    }
    if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      const k = Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.height / 2);
      g.beginPath();
      g.roundRect(r.left, r.top, r.width, r.height, s.borderTopLeftRadius.endsWith('%') ? r.height / 2 : k);
      g.fillStyle = s.backgroundColor;
      g.fill();
    }
    for (const kid of n.childNodes) {
      if (kid.nodeType === 1) walk(kid);
      else if (kid.nodeType === 3 && kid.data.trim()) {
        const range = document.createRange();
        g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        g.fillStyle = s.color;
        // word by word, so that a wrapped line stays where it is
        for (const w of kid.data.matchAll(/\S+/g)) {
          range.setStart(kid, w.index);
          range.setEnd(kid, w.index + w[0].length);
          const at = range.getBoundingClientRect(), up = g.measureText(w[0]).fontBoundingBoxAscent ?? parseFloat(s.fontSize) * 0.95;
          g.fillText(w[0], at.left, at.top + up);
        }
      }
    }
  };
  walk(el);
  // the thin line around it, so that a white label on white paper keeps its edge
  const r = el.getBoundingClientRect(), k = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  g.beginPath();
  g.roundRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1, k);
  g.strokeStyle = 'rgba(5,23,28,0.17)';
  g.stroke();
  return c;
}

const flood = (from, colour) => {
  const c = sheet(from.width, from.height), g = c.getContext('2d');
  g.drawImage(from, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = colour;
  g.fillRect(0, 0, c.width, c.height);
  return c;
};

// label: the element, host: the positioned element that the drawing goes into, back: colour of the underside.
export function createPeel(label, host, back = '#dbe6e3') {
  const scale = Math.min(2, devicePixelRatio || 1);
  const box = label.getBoundingClientRect(), home = host.getBoundingClientRect(), w = box.width, h = box.height;
  // The paper swings far out to the upper left. The canvas goes as far as that, though not beyond the edge of the screen.
  const room = { left: clamp(w * 1.05 + h * 1.2 + 90, 30, Math.max(30, box.left)), right: 60, top: clamp(w * 1.06 + h * 0.1 + 40, 30, Math.max(30, box.top)), bottom: 60 };
  const el = sheet((w + room.left + room.right) * scale, (h + room.top + room.bottom) * scale), g = el.getContext('2d');
  el.className = 'phish-peel';
  Object.assign(el.style, { left: `${box.left - home.left - room.left}px`, top: `${box.top - home.top - room.top}px`, width: `${w + room.left + room.right}px`, height: `${h + room.top + room.bottom}px` });

  const front = copy(label, scale), radius = Math.min(parseFloat(getComputedStyle(label).borderTopLeftRadius) || 0, h / 2);
  const faces = { front, dark: flood(front, '#05171c') }, tone = [1, 3, 5].map((i) => parseInt(back.slice(i, i + 2), 16));
  let turned = null, angle = null, long = 0, across = 0, top = 0;

  // the outline of the label, seen from its lifted corner, in short pieces so that it can bend
  const rim = [];
  const to = (x, y) => {
    const [px, py] = rim[rim.length - 1] ?? [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 5));
    for (let k = 1; k <= n; k++) rim.push([lerp(px, x, k / n), lerp(py, y, k / n)]);
  };
  for (const [x, y, q] of [[radius, radius, 2], [w - radius, radius, 3], [w - radius, h - radius, 0], [radius, h - radius, 1]]) {
    for (let k = 0; k <= 8; k++) { const r = (q + k / 8) * (Math.PI / 2); to(x + Math.cos(r) * radius - w, y + Math.sin(r) * radius - h); }
  }
  to(...rim[0]);
  const S = new Float32Array(rim.length), Y = new Float32Array(rim.length); // the same along the way off, and across it

  // Everything turned so that the way the label comes off runs along x. The lifted corner is x = 0.
  function turn(a) {
    if (angle !== null && Math.abs(a - angle) < 0.01) return;
    angle = a;
    const cos = Math.cos(a), sin = Math.sin(a);
    long = w * cos + h * sin;
    across = w * sin + h * cos;
    top = -w * sin; // the paper lies between top and top + across
    rim.forEach(([x, y], i) => { S[i] = -x * cos - y * sin; Y[i] = x * sin - y * cos; });
    turned ??= Object.fromEntries(Object.keys(faces).map((k) => [k, sheet(1, 1)]));
    for (const k of Object.keys(faces)) {
      const c = turned[k], q = c.getContext('2d');
      c.width = Math.ceil(long * scale) + 4;
      c.height = Math.ceil(across * scale) + 4;
      q.translate(2, 2 - top * scale);
      q.rotate(Math.PI - a);
      q.translate(-w * scale, -h * scale);
      q.drawImage(faces[k], 0, 0);
    }
  }

  // One strip of the printed side between two distances from the corner, drawn between two places on the way.
  function strip(face, s0, s1, x0, x1, z, alpha = 1) {
    const a = Math.max(0, Math.min(s0, s1)), b = Math.min(long, Math.max(s0, s1));
    if (b <= a) return;
    const m = EYE / (EYE - z), mid = top + across / 2, l = long / 2 + (Math.min(x0, x1) - long / 2) * m, r = long / 2 + (Math.max(x0, x1) - long / 2) * m;
    g.globalAlpha = alpha;
    g.drawImage(turned[face], 2 + a * scale, 0, Math.max(1, (b - a) * scale), turned[face].height, l, mid + (top - 2 / scale - mid) * m, r - l + 0.6 / scale, (across + 4 / scale) * m);
  }

  return {
    el,
    get reach() { return w * Math.cos(0.5) + h * Math.sin(0.5); }, // how far it has to travel until all of it is off
    // a: direction in which it comes off (0 along the line, 90 degrees straight up). p: how much of it is off.
    draw(a, p) {
      turn(a);
      a = angle; // the one that the faces are turned by
      const spin = Math.PI + a;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, el.width, el.height);
      g.setTransform(scale, 0, 0, scale, (room.left + w) * scale, (room.top + h) * scale);
      g.rotate(spin);
      // x now runs from the corner along the way off, the rest of the drawing thinks in one direction only.
      // Where the paper is that has gone this far past the line where it leaves the sheet: along x, and how high
      const along = (l) => (l <= BENT ? p - ROUND * Math.sin(l / ROUND) : p - ROUND * Math.sin(TURN) - (l - BENT) * Math.cos(TURN));
      const high = (l) => (l <= BENT ? ROUND * (1 - Math.cos(l / ROUND)) : ROUND * (1 - Math.cos(TURN)) + (l - BENT) * Math.sin(TURN));
      const seen = (l) => long / 2 + (along(l) - long / 2) * (EYE / (EYE - high(l)));

      if (p < long) strip('front', p, long, p, long, 0);
      // shade on the ground below the curl
      const dim = g.createLinearGradient(p, 0, p - ROUND * 2.4, 0);
      dim.addColorStop(0, `rgba(3,14,18,${0.55 * clamp(p / 60)})`);
      dim.addColorStop(1, 'rgba(3,14,18,0)');
      g.save();
      g.rotate(-spin);
      g.beginPath();
      g.roundRect(-w, -h, w, h, radius);
      g.clip();
      g.rotate(spin);
      g.globalAlpha = 1;
      g.fillStyle = dim;
      g.fillRect(p - ROUND * 2.4, top - 40, ROUND * 2.4, across + 80);
      g.restore();

      // the printed side, up to where the paper stands on its edge
      const lip = Math.min(p, EDGE);
      for (let l = Math.max(0, p - long); l < lip; l += STRIP) {
        const n = Math.min(lip, l + STRIP), mid = (l + n) / 2;
        strip('front', p - l, p - n, along(l), along(n), high(mid));
        strip('dark', p - l, p - n, along(l), along(n), high(mid), 0.42 * (1 - Math.cos(mid / ROUND)));
      }
      g.globalAlpha = 1;
      if (p <= EDGE) return;

      // The back, from there on. fall: how far a shadow lies from the paper for every pixel of its height, 0 for the paper itself
      const cut = p - EDGE, mid = top + across / 2, dx = 0.55 * Math.cos(spin) + Math.sin(spin), dy = -0.55 * Math.sin(spin) + Math.cos(spin);
      const dot = (s, y, fall) => { const l = p - s, z = high(l), m = fall ? 1 : EYE / (EYE - z); g.lineTo(long / 2 + (along(l) - long / 2) * m + z * fall * dx, mid + (y - mid) * m + z * fall * dy); };
      const shape = (fall) => {
        g.beginPath();
        for (let k = 0, on = false; k < rim.length; k++) {
          const now = S[k] <= cut;
          if (k && now !== on) dot(cut, lerp(Y[k - 1], Y[k], (cut - S[k - 1]) / (S[k] - S[k - 1])), fall);
          if (now) dot(S[k], Y[k], fall);
          on = now;
        }
        g.closePath();
      };
      // its shadow, softer the higher it stands, and only as far as the sheet reaches
      g.save();
      g.rotate(-spin);
      g.beginPath();
      g.rect(home.left - box.right, home.top - box.bottom, home.width, home.height);
      g.clip();
      g.rotate(spin);
      g.fillStyle = 'rgba(3,14,18,0.052)';
      for (let k = 0; k < 7; k++) { shape(0.05 + k * 0.022); g.fill(); }
      g.restore();
      // lit from the upper left: darkest where it stands on its edge, a gleam on the bend, lighter towards its end
      const x0 = seen(EDGE), x1 = seen(p), span = x1 - x0 || 1, light = g.createLinearGradient(x0, 0, x0 + span, 0);
      const stop = (l) => {
        const t = Math.min(l, BENT) / ROUND, dark = 0.36 * clamp((Math.cos(t) - Math.cos(TURN)) / -Math.cos(TURN)) ** 1.4, white = l < BENT ? 0.55 * Math.exp(-((t - 2.15) ** 2) * 10) : Math.max(0.06, 0.5 * clamp((l - BENT) / 190));
        light.addColorStop(clamp((seen(l) - x0) / span), `rgb(${tone.map((v, i) => Math.round(lerp(lerp(v, [5, 23, 28][i], dark), 255, white))).join()})`);
      };
      for (let k = 0; k <= 8; k++) { const l = EDGE + ((BENT - EDGE) * k) / 8; if (l < p) stop(l); }
      for (let l = BENT + 40; l < p; l += 50) stop(l);
      stop(p);
      shape(0);
      g.fillStyle = light;
      g.fill();
    },
  };
}
