// Which window is wrong. Picks one that the visitor can really see: on screen, facing the bay, not behind a palm,
// a neighbour or part of its own tower.
export function makeHunt(world) {
  const { city } = world, { pos, idx, win } = city.mesh, P = pos.a, I = idx.a, W = win.a, total = win.n / 7;

  // Does anything stand between the camera and this point?
  function blocked(x, y, z, cam) {
    const dx = x - cam.x, dy = y - cam.y, dz = z;
    for (const t of city.towers) {
      if (t.layer > 1 || !t.i1 || t.z < z - 24 || t.id === 0) continue;
      const ox = t.dx || 0, oy = -(t.down || 0), at = cam.x + dx * (t.z / dz);
      if (Math.abs(at - t.x - ox) > 48) continue;
      for (let i = t.i0; i < t.i1; i += 3) {
        // Moeller-Trumbore, ray from the camera to the point
        const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
        const ax = P[a] + ox - cam.x, ay = P[a + 1] + oy - cam.y, az = P[a + 2];
        const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-7) continue;
        const u = -(ax * px + ay * py + az * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = -(ay * e1z - az * e1y), qy = -(az * e1x - ax * e1z), qz = -(ax * e1y - ay * e1x), v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const k = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (k > 0.05 && k < 0.9985) return true;
      }
    }
    return false;
  }

  function at(i) {
    const o = i * 7, [x, y, z, facing, tower, col, row] = W.subarray(o, o + 7);
    return { x, y, z, facing, tower, col, row };
  }

  // box: { x0, x1, y0, y1 } in CSS pixels that the window has to fall into; far(p) rejects spots that are too easy.
  function visible(w, box) {
    const t = city.towers[w.tower];
    if (t.layer !== 1 || t.needle || w.y - t.down < 34) return false; // the windows of the needle are only slits
    const p = world.project(w.x, w.y, w.z, w.tower);
    if (p.x < box.x0 || p.x > box.x1 || p.y < box.y0 || p.y > box.y1) return false;
    const cam = world.eye();
    // look at both halves of the window, so it is never just a sliver behind a fin
    return ![-0.9, 0, 0.9].some((s) => blocked(w.x + s + t.dx, w.y - t.down, w.z + 0.2, cam));
  }

  function pick(box, far = () => true, random = Math.random) {
    for (let relax = 0; relax < 3; relax++) {
      for (let n = 0; n < 900; n++) {
        const w = at(Math.floor(random() * total));
        if (w.facing < 0.72 - relax * 0.2) continue;
        if (relax < 2 && !far(world.project(w.x, w.y, w.z, w.tower))) continue;
        if (visible(w, box)) return w;
      }
    }
    return null;
  }

  return { pick, visible, total };
}
