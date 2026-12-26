// The closing section: the same city the next afternoon. Whoever scrolled past the red window finds it still open here,
// and can close it. Then there is nothing left to find.
import { clamp, coarse, damp, h, incident, reduced, ticker } from '../core.js';
import { makeHunt } from '../city/hunt.js';
import { HALF } from '../city/pace.js';
import { getWorld } from '../city/world.js';
import { hear } from '../sound.js';

export default async function mount(section) {
  const $ = (q) => section.querySelector(q);
  copyButton($('.contact-mail a'), $('.contact-take'), $('#contact-said'));

  const view = $('.contact-view'), copy = $('.contact-copy');
  let world;
  try {
    world = await getWorld();
    await world.ready('day');
  } catch {
    section.classList.add('still'); // no WebGL: the still picture stands in
    return;
  }

  const S = { time: 0, x: 0, y: 0, still: false, scene: true };
  let W = 1, H = 1, look = null, last = 0, shown = false;
  const open = incident.open ? leftOpen(section, world) : null;

  function fit() {
    const box = view.getBoundingClientRect(), text = copy.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // towers stay below the text, and a little to the left of it too
    const clear = { left: Math.round(text.left - box.left) - 80, right: Math.round(text.right - box.left), bottom: Math.round(text.bottom - box.top) };
    if (!world.attach(view, 'day', { maxDpr: coarse() ? 1.5 : 1.75, clear })) return;
    room(clear.bottom);
    if (shown && world.slow && (box.width !== W || Math.abs(box.height - H) > 90)) { // a new window: the old picture would be stretched for seconds, with towers behind the address
      world.canvas.style.transition = 'none';
      gone();
    }
    W = box.width; H = box.height;
    S.scene = true;
    open?.fit(W, H, { right: text.right - box.left, bottom: text.bottom - box.top });
  }

  // Nothing in here moves fast, so 30 pictures a second are enough.
  function frame(tick) {
    const now = performance.now(), gap = now - last;
    if (gap < HALF || !world.mine(view)) return;
    fit();
    last = now;
    const dt = clamp(gap / 1000, 0.001, 0.25);
    S.still = world.pace(tick < 0.05 && gap > 100 ? 0 : gap, 33.3) || reduced(); // a long gap with a short tick is a pause
    if (S.still) S.x = S.y = 0;
    else {
      S.time += dt;
      const px = look ? (look[0] / W - 0.5) * 2 : 0, py = look ? (look[1] / H - 0.5) * 2 : 0;
      S.x = damp(S.x, Math.sin(S.time * 0.09) * 4 + px * 5, 1.4, dt);
      S.y = damp(S.y, Math.sin(S.time * 0.07 + 1) * 0.3 - py * 0.7, 1.4, dt);
      S.scene = true;
    }
    picture();
  }
  function picture() {
    if (!world.draw(S)) return;
    open?.follow();
    if (shown) return;
    shown = true;
    world.canvas.style.transition = world.slow ? 'none' : '';
    section.classList.remove('still');
    section.classList.add('live');
    open?.tell(true);
  }

  section.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { const b = view.getBoundingClientRect(); look = [e.clientX - b.left, e.clientY - b.top]; } });
  // the canvas moves in when this section comes near, and out again; see js/sections/city.js
  const room = (words) => view.style.setProperty('--words', `${words}px`); // the photo leaves them the same room, see css/contact.css
  const standIn = () => {
    if (!world.state.lost && !world.slow) return;
    room(Math.round(copy.getBoundingClientRect().bottom - view.getBoundingClientRect().top));
    section.classList.add('still');
    open?.tell(false);
  };
  const gone = () => { shown = false; section.classList.remove('live'); standIn(); };
  if (world.mine(view)) { fit(); await world.test(); }
  standIn();
  world.host(view, (on) => {
    if (!on) return gone();
    fit();
    picture();
  });
  ticker(section, frame);
}

// The window nobody closed: a button on top of the picture, exactly where the window is. The still picture has none.
function leftOpen(section, world) {
  const $ = (q) => section.querySelector(q), title = $('#contact-title'), lead = $('.lead'), line = lead.firstElementChild, copy = $('.contact-copy'), said = $('#contact-said');
  const clear = title.textContent, [first] = clear.split(' '), words = line.textContent;
  const press = () => {
    lead.style.minHeight = `${lead.getBoundingClientRect().height}px`; // the address under it stays where it is, and so does the city
    copy.style.minWidth = `min(100%, ${copy.getBoundingClientRect().width}px)`;
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'city.found', at: 'the_end' } }));
    const { left, right } = dot.getBoundingClientRect();
    hear('found', { where: (left + right) / innerWidth - 1 });
    incident.close();
  };
  const game = makeHunt(world), dot = h('button', { class: 'contact-open', type: 'button', hidden: true, 'aria-label': 'Isolate the machine that is still compromised', onclick: press }, h('i'), h('i'), h('b'));
  let at = null, told = null, done = false; // told: whether the window can be pressed down here
  $('.contact-top').after(dot);

  function write(word, text) {
    title.replaceChildren(h('span', { class: 'contact-word' }, word), clear.slice(first.length));
    line.textContent = text;
  }
  function tell(on) {
    if (done || told === (on = on && !!at)) return;
    told = on;
    dot.hidden = !on;
    write('Almost', on ? `One window is still red. ${coarse() ? 'Tap' : 'Click'} it to isolate that machine, then write to me.`
      : 'One window is still red, in the city at the top of this page. Write to me either way.');
  }
  addEventListener('incidentclosed', () => {
    done = true;
    if (!told) { write(first, words); return dot.remove(); }
    section.classList.add('closing');
    write(first, words);
    if (document.activeElement === dot) $('.contact-mail a').focus({ preventScroll: true });
    said.textContent = `Isolated. ${clear}`;
    setTimeout(() => { dot.remove(); section.classList.remove('closing'); title.textContent = clear; said.textContent = ''; }, 1600);
  }, { once: true });

  const inside = (p, b) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1;
  function follow() {
    if (done || !at) return;
    const p = world.project(at.x, at.y, at.z, at.tower);
    dot.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
  }
  // text: where the words end. The window is never behind them.
  function fit(W, H, text) {
    if (done) return;
    const box = W > 760 ? { x0: Math.max(text.right + 40, W * 0.42), x1: W - 70, y0: 110, y1: H - 150 } : { x0: 44, x1: W - 44, y0: text.bottom + 40, y1: H - 130 };
    if (!at || !inside(world.project(at.x, at.y, at.z, at.tower), box)) at = game.pick(box);
    if (!at) tell(false);
    follow();
  }
  return { fit, follow, tell };
}

function copyButton(link, button, said) {
  let timer = 0, now = 0; // 0 ready, 1 copied, 2 refused
  const draw = () => {
    button.textContent = ['Copy', 'Copied', 'Selected'][now];
    button.setAttribute('aria-label', ['Copy the email address', 'Copied', 'Selected'][now]);
  };
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link.textContent.trim()); now = 1; } catch {
      now = 2; // not allowed here: leave the address selected instead
      getSelection().selectAllChildren(link);
    }
    draw();
    if (now === 1) { dispatchEvent(new CustomEvent('note', { detail: { kind: 'mail.copy' } })); hear('copied'); }
    said.textContent = now === 1 ? 'Email address copied.' : 'The address is selected. Press copy.';
    clearTimeout(timer);
    timer = setTimeout(() => { now = 0; draw(); said.textContent = ''; }, 2400);
  });
  draw();
  button.hidden = false;
}
