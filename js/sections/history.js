// The work section. Everything is readable without this file; it brings the three pictures to life.
import { whenNear } from '../core.js';
import { mountRiver } from '../history/river.js';
import { mountRig } from '../history/rig.js';
import { mountLaptop } from '../history/laptop.js';

export default async function mount(section) {
  const find = (s) => section.querySelector(s), laptop = find('.laptop');
  laptop.classList.add('live');
  whenNear(find('.river'), () => mountRiver(find('.river')));
  whenNear(find('.rig'), () => mountRig(find('.rig')));
  // if a picture does not arrive, the still and the plain list are there to read
  whenNear(laptop, () => mountLaptop(laptop).catch((e) => { laptop.classList.remove('live', 'ready'); laptop.classList.add('plain'); console.warn('laptop', e); }), '150% 0px');
}
