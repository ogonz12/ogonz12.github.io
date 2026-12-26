// The camera in front of the building. It looks straight at it, so the front is a flat drawing on the screen: a place and a scale, for the solid building and for the flat one alike.
import { fit } from './plan.js';

const KEYS = ['x', 'y', 'z', 'bx', 'by']; // what it looks at in meters, logarithm of the scale, where on the screen that shows

export function createCamera(still) {
  const at = {}, goal = {}, speed = { x: 0, y: 0, z: 0, bx: 0, by: 0 };
  let plan = null, set = false, pace = 5;

  const cam = {
    x: 0, y: 0, unit: 1, // where the foot of the building stands on the screen, pixels per meter
    // box: the part of the screen that belongs to the building. i: whose window to look at, null for all of them, k: how much of the box it fills
    aim(p, box, i = null, k = 0.5, slow = 0) {
      const all = fit(p, box), w = i === null ? null : p.windows[i], unit = w ? Math.max(all.unit, Math.min((box.w * k) / w.w, (box.h * 0.78) / w.h)) : all.unit;
      plan = p;
      goal.bx = box.x + box.w / 2; goal.by = box.y + box.h / 2;
      goal.x = w ? w.x : (goal.bx - all.x) / all.unit; goal.y = w ? w.y : (all.y - goal.by) / all.unit;
      goal.z = Math.log(unit);
      pace = slow || 5.2;
      if (!set || still()) cam.jump();
    },
    jump() { set = true; for (const q of KEYS) { at[q] = goal[q]; speed[q] = 0; } place(); },
    // a spring that never swings over, exact for any length of a frame
    step(dt) {
      if (!set) return;
      const e = Math.exp(-pace * dt);
      for (const q of KEYS) { const d = at[q] - goal[q], v = speed[q] + pace * d; at[q] = goal[q] + (d + v * dt) * e; speed[q] = (speed[q] - pace * v * dt) * e; }
      place();
    },
    rect(i) { const w = plan.windows[i]; return { x: cam.x + (w.x - w.w / 2) * cam.unit, y: cam.y - (w.y + w.h / 2) * cam.unit, w: w.w * cam.unit, h: w.h * cam.unit }; },
    pick(x, y) { return plan.windows.findIndex((_, i) => { const r = cam.rect(i); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }); },
  };
  function place() { cam.unit = Math.exp(at.z); cam.x = at.bx - at.x * cam.unit; cam.y = at.by + at.y * cam.unit; }
  return cam;
}
