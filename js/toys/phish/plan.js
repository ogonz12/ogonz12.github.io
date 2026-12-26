// The plan of the building, in meters: x from its middle, y up from the street. Both the modeled building and the flat one follow it.
// Tall (wide windows): seven by six and three on the ground floor. Wide (phones): nine by five over a hall.

export const BAY = 2.5, FLOOR = 2.35, GROUND = 2.9, ROOF = 0.55;
export const PANE = { w: 2.0, h: 1.62, sill: 0.42 };

const DOWNSTAIRS = /reception|front desk|warehouse|shipping|facilit|post|mail ?room|driver|logistic/i;

// people: in the order of the list, from the top floor down. The three who work with doors and deliveries sit downstairs.
export function createPlan(people, tall) {
  const cols = tall ? 7 : 9, rows = tall ? 6 : 5, windows = new Array(people.length);
  const place = (i, bay, floor) => {
    const y = floor === 0 ? 0 : GROUND + (floor - 1) * FLOOR;
    windows[i] = { i, bay, floor, x: (bay - (cols - 1) / 2) * BAY, y: y + PANE.sill + PANE.h / 2 + (floor ? 0 : 0.12), w: PANE.w, h: PANE.h };
  };
  const order = people.map((p, i) => i), down = tall ? order.filter((i) => DOWNSTAIRS.test(people[i].job)).slice(0, 3) : [];
  if (tall) for (const i of order.slice().reverse()) if (down.length < 3 && !down.includes(i)) down.push(i);
  order.filter((i) => !down.includes(i)).forEach((i, n) => place(i, n % cols, rows - Math.floor(n / cols)));
  down.forEach((i, n) => place(i, [0, 1, 5][n], 0));
  return { tall, cols, rows, windows, width: cols * BAY + 0.5, height: GROUND + rows * FLOOR + ROOF, base: tall ? 0 : GROUND - 0.25 };
}

// The scale and the place that put the building into a box of the window (CSS pixels, y down).
export function fit(plan, box) {
  const w = plan.width, h = plan.height - plan.base, unit = Math.min(box.w / w, box.h / h);
  return { unit, x: box.x + box.w / 2, y: box.y + box.h / 2 + (h / 2 + plan.base) * unit }; // x, y: the foot of the building
}
