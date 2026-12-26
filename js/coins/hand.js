// How a coin behaves in the hand. Plain numbers, no three.js and no page, so it can be tested on its own.
//
// Axes belong to the viewer: x right, y up, z towards you. Lengths are coin radii, angles radians.
// q is the coin's orientation as a quaternion [x, y, z, w]; identity shows the front, upright.

const PULL = 58;           // how strongly it wants to show you a face
const UPRIGHT = 34;        // and to stand the right way up
const GLIDE = 0.55;        // friction while it spins freely
const CATCH = 4.4;         // friction once a face has caught it
const GRAVITY = 21;
const FASTEST = 34;

const wrap = (x) => Math.max(-1, Math.min(1, x));

export function createHand({ onLand = () => {}, random = Math.random } = {}) {
  const hand = {
    q: [0, 0, 0, 1], w: [0, 0, 0],
    y: 0, vy: 0,             // height above where it is held, during a toss
    side: 1,                 // 1 the front is showing, -1 the back
    turn: [1, 1],            // is the art on the front and on the back upside down in the coin (-1)
    goal: 0,                 // a side asked for by turnOver(), 0 when it may choose
    grabbed: false, flying: false, calm: false,
    stirred: false,          // did the finger turn it since the last step?
  };
  const n = [0, 0, 1], u = [0, 1, 0];

  // where the coin's own z (n) and y (u) point
  function axes() {
    const [x, y, z, w] = hand.q;
    n[0] = 2 * (x * z + w * y); n[1] = 2 * (y * z - w * x); n[2] = 1 - 2 * (x * x + y * y);
    u[0] = 2 * (x * y - w * z); u[1] = 1 - 2 * (x * x + z * z); u[2] = 2 * (y * z + w * x);
  }

  // turns the coin by a small rotation vector given in the viewer's axes
  function rotate(rx, ry, rz) {
    const a = Math.hypot(rx, ry, rz);
    if (a < 1e-9) return;
    const s = Math.sin(a / 2) / a, x = rx * s, y = ry * s, z = rz * s, w = Math.cos(a / 2);
    const [X, Y, Z, W] = hand.q, q = hand.q;
    q[0] = w * X + x * W + y * Z - z * Y;
    q[1] = w * Y - x * Z + y * W + z * X;
    q[2] = w * Z + x * Y - y * X + z * W;
    q[3] = w * W - x * X - y * Y - z * Z;
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    for (let i = 0; i < 4; i++) q[i] /= l;
  }

  // The side you cannot see has no fixed way up until it comes round. Deciding it at the moment the coin is
  // edge on means whichever way you turn it, the words arrive the right way up.
  function comeRound() {
    axes();
    const side = n[2] >= 0 ? 1 : -1;
    if (side === hand.side) return;
    hand.side = side;
    hand.turn[side > 0 ? 0 : 1] = u[1] >= 0 ? 1 : -1;
  }

  function advance(dt) {
    const w = hand.w;
    // up and down
    if (hand.y > 0 || hand.vy) {
      hand.vy -= GRAVITY * dt;
      hand.y += hand.vy * dt;
      if (hand.y <= 0 && hand.vy < 0) {
        const hit = -hand.vy;
        hand.y = 0;
        hand.vy = hit > 1.5 ? hit * 0.36 : 0;
        if (hand.flying) {
          // it comes down not quite flat, and rattles
          hand.flying = false;
          const k = Math.min(1, hit / 9);
          w[0] = Math.sign(w[0]) * 5.2 * k; w[1] = (random() - 0.5) * 9 * k; w[2] = (random() - 0.5) * 3.4 * k;
        }
        if (hit > 1.5) onLand(Math.min(1, hit / 9));
      }
    }
    if (hand.grabbed) return;
    if (!hand.flying) {
      axes();
      const s = hand.goal || hand.side, art = hand.turn[hand.side > 0 ? 0 : 1];
      const energy = 0.5 * (w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) + PULL * (1 - s * n[2]);
      const caught = hand.goal ? 1 : 1 - Math.min(1, Math.max(0, (energy / PULL - 0.35) / 0.95));
      // like a magnet behind the coin: it pulls the nearer face towards you, and the words upright
      w[0] += PULL * n[1] * s * dt;
      w[1] -= PULL * n[0] * s * dt;
      const lean = u[1] * art < 0 ? Math.sign(u[0] * art || 1) : wrap(u[0] * art);
      w[2] += UPRIGHT * lean * n[2] * n[2] * dt;
      const c = hand.calm ? 13 : GLIDE + (CATCH - GLIDE) * caught, keep = Math.exp(-c * dt);
      w[0] *= keep; w[1] *= keep; w[2] *= Math.exp(-(c + 1.5) * dt);
      if (hand.goal && hand.side === hand.goal && energy < 3) hand.goal = 0;
    }
    rotate(w[0] * dt, w[1] * dt, w[2] * dt);
    comeRound();
  }

  Object.assign(hand, {
    // starts over: front showing, at rest
    reset() {
      hand.q.splice(0, 4, 0, 0, 0, 1);
      hand.w.fill(0);
      hand.turn.fill(1);
      hand.y = hand.vy = hand.goal = 0;
      hand.side = 1;
      hand.grabbed = hand.flying = false;
    },
    grab() {
      hand.grabbed = true;
      hand.flying = false;
      hand.goal = 0;
      hand.w.fill(0);
    },
    // the finger moved by dx, dy on the screen (y down), in coin radii
    drag(dx, dy) { rotate(dy * 1.15, dx * 1.15, 0); comeRound(); hand.stirred = true; },
    // let go with the finger moving at vx, vy radii a second
    release(vx, vy) {
      hand.grabbed = false;
      const v = Math.hypot(vx, vy) * 1.15, k = v > FASTEST ? FASTEST / v : 1;
      hand.w[0] = vy * 1.15 * k; hand.w[1] = vx * 1.15 * k; hand.w[2] = 0;
    },
    // shows the other side
    turnOver(direction = 1) {
      hand.goal = -(hand.goal || hand.side);
      hand.w[1] += 7.5 * direction;
      hand.w[0] += 0.9;
    },
    // Up it goes. rise is the height in radii, flips how many half turns; which side lands is a coin toss.
    toss(rise, flips = 7) {
      hand.grabbed = false;
      hand.flying = true;
      hand.goal = 0;
      const v = Math.sqrt(2 * GRAVITY * Math.max(0.4, rise - hand.y)), time = (v + Math.sqrt(v * v + 2 * GRAVITY * hand.y)) / GRAVITY;
      axes();
      const now = Math.atan2(-n[1], n[2]), halves = Math.round(flips) + (random() < 0.5 ? 1 : 0);
      const end = Math.round(now / Math.PI - halves) * Math.PI + 0.16;
      hand.vy = v;
      hand.w[0] = (end - now) / time; hand.w[1] = (random() - 0.5) * 0.7; hand.w[2] = 0;
    },
    step(dt) {
      const steps = Math.max(1, Math.ceil(dt * 240));
      for (let i = 0; i < steps; i++) advance(dt / steps);
      hand.stirred = false;
    },
    // true while there is anything to watch: a finger that holds the coin still is not
    moving() {
      axes();
      const w = hand.w;
      if (hand.stirred || hand.flying || hand.y > 0 || hand.vy !== 0) return true;
      return !hand.grabbed && (hand.goal !== 0 || w[0] * w[0] + w[1] * w[1] + w[2] * w[2] > 1e-4 || 1 - Math.abs(n[2]) > 1e-5 || Math.abs(u[0]) > 2e-3);
    },
  });
  return hand;
}
