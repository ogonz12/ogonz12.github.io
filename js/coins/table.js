// Where the coins stand, and how they are looked at. World units are coin radii, the table is y = 0,
// +z is towards the camera.

const D = Math.PI / 180;

// One entry per coin, in the order of data.js: x, z of the foot, yaw (positive looks right), lean backwards.
// pitch is how far the camera looks down, far how long the lens is (a big number flattens the picture).
// A photo of each stands in until the coins are struck (img/coins*.jpg): after a change here they have to be taken again.
export const LAYOUTS = {
  // OSCP in front, then two loose rows, the foundations behind the rest
  wide: {
    pitch: 21, far: 19,
    coins: [
      [-3.75, 3.7, 8, 7], [-1.56, 2.2, -10, 5], [0.8, 2.6, 11, 8], [3.2, 2.0, -14, 6],
      [-3.5, -2.6, 13, 7], [-0.5, -2.35, -9, 4], [2.5, -2.75, 10, 8], [5.65, -2.3, -17, 5],
    ],
  },
  // Three, two, three. Read from the top, so OSCP is at the back; the long lens keeps it as large as the others.
  middle: {
    pitch: 32, far: 130,
    coins: [
      [-2.32, -5.0, 8, 7], [0.02, -4.5, -10, 6], [2.36, -5.1, 11, 8],
      [-1.2, -0.05, -12, 6], [1.26, 0.4, 12, 7],
      [-2.3, 4.7, 13, 8], [0.05, 5.3, -9, 6], [2.38, 4.75, -14, 7],
    ],
  },
  // two by four, for a phone, in the same order
  tall: {
    pitch: 34, far: 130,
    coins: [
      [-1.12, -6.35, 8, 7], [1.14, -5.75, -12, 8], [-1.14, -2.15, 11, 8], [1.12, -1.5, -11, 7],
      [-1.1, 2.1, -9, 8], [1.15, 2.75, 12, 7], [-1.13, 6.35, 10, 8], [1.13, 7.0, -12, 7],
    ],
  },
};


// A coin standing at its place: the centre of the coin and which way it faces.
export function stand([x, z, yaw, lean], half, position, quaternion, euler) {
  const l = lean * D, y = yaw * D;
  position.set(x - Math.sin(y) * Math.sin(l), Math.cos(l) + half * Math.sin(l), z - Math.cos(y) * Math.sin(l));
  quaternion.setFromEuler(euler.set(-l, y, 0, 'YXZ'));
}

// The camera, kept as plain numbers so that pixels turn into places and back without a matrix inverse.
// f is the focal length in pixels and (cx, cy) the pixel the lens is centred on.
export function createView(THREE) {
  const camera = new THREE.Camera();
  camera.matrixAutoUpdate = false;
  const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3(), rel = new THREE.Vector3();
  const view = {
    camera, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(),
    right, up, back, far: 27, f: 1, cx: 0, cy: 0, w: 1, h: 1,

    aim(layout) {
      const a = layout.pitch * D;
      view.far = layout.far;
      view.quaternion.setFromAxisAngle(rel.set(1, 0, 0), -a);
      view.position.set(0, 0.9 + Math.sin(a) * layout.far, Math.cos(a) * layout.far);
      camera.matrixWorld.compose(view.position, view.quaternion, rel.set(1, 1, 1));
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      camera.matrixWorld.extractBasis(right, up, back);
    },
    lens(w, h, f, cx, cy) {
      Object.assign(view, { w, h, f, cx, cy });
      const n = view.far * 0.12, r = view.far + 40;
      camera.projectionMatrix.set(
        (2 * f) / w, 0, 1 - (2 * cx) / w, 0,
        0, (2 * f) / h, (2 * cy) / h - 1, 0,
        0, 0, -(r + n) / (r - n), (-2 * r * n) / (r - n),
        0, 0, -1, 0,
      );
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
    // world point -> [x, y, pixels per unit there]
    project(p, out) {
      rel.subVectors(p, view.position);
      const d = -rel.dot(back);
      out[0] = view.cx + (view.f * rel.dot(right)) / d;
      out[1] = view.cy - (view.f * rel.dot(up)) / d;
      out[2] = view.f / d;
      return out;
    },
    // the place where something one unit big looks size pixels big, centred on (x, y)
    place(x, y, size, out) {
      const d = view.f / size;
      return out.copy(view.position)
        .addScaledVector(right, ((x - view.cx) / view.f) * d)
        .addScaledVector(up, (-(y - view.cy) / view.f) * d)
        .addScaledVector(back, -d);
    },
    // direction of the ray through a pixel
    ray(x, y, out) {
      return out.copy(back).negate().addScaledVector(right, (x - view.cx) / view.f).addScaledVector(up, -(y - view.cy) / view.f).normalize();
    },
  };
  return view;
}

// Fits the group into a box of pixels: works out how big everything may be, then centres it.
export function fitGroup(view, positions, box, w, h) {
  view.lens(w, h, 1, 0, 0);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const o = [0, 0, 0];
  for (const p of positions) {
    const [x, y, s] = view.project(p, o);
    x0 = Math.min(x0, x - s); x1 = Math.max(x1, x + s); y0 = Math.min(y0, y - s); y1 = Math.max(y1, y + s);
  }
  const f = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
  view.lens(w, h, f, box.x + box.w / 2 - (f * (x0 + x1)) / 2, box.y + box.h / 2 - (f * (y0 + y1)) / 2);
}
