// Certifications: eight coins you can pick up, turn over and toss. The list under them is the same thing in words,
// and each entry is a button for its coin. three.js is only fetched when the visitor gets near, and a photo of the coins
// stands on the table until they are struck, or whenever the graphics card is away.
import { reduced, coarse, ticker, loadThree, clamp, h } from '../core.js';
import { hear } from '../sound.js';

const FLICK = 4.6;            // how fast, in coin radii a second, an upward flick has to be to toss the coin

export default async function mount(section) {
  const table = section.querySelector('.table');
  const words = section.querySelector('.words');
  const title = words.querySelector('.name');
  const live = section.querySelector('.table > .sr');
  const items = [...section.querySelectorAll('[data-coin]')];
  const buttons = items.map((li) => li.querySelector('button'));
  const photo = section.querySelector('.still');
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' });
  const grip = h('div', { class: 'grip', hidden: true });
  const pointer = { x: 0, y: 0 };
  let scene = null, box = null, cameFrom = null, facing = 1; // facing: the side that was last up, 0 while a tossed coin decides
  let there = false, later = null;            // are the coins on the table, and what somebody asked for before they were

  /* ---------- picking up and putting down ---------- */

  function fill(i) {
    const li = items[i], text = (k) => li.querySelector(k).textContent;
    // The coin already says its short name, so the title is the full one, except where the list says more than the coin.
    const named = li.hasAttribute('data-named'), long = words.querySelector('.long');
    title.textContent = text(named ? 'h4' : '.full');
    long.textContent = text('.full');
    long.hidden = !named;
    words.querySelector('.by').textContent = text('.by');
    words.querySelector('.what').textContent = text('.what');
  }

  // Whoever has set wider or larger letters gets a taller text. It then begins at the top of the table and not in the
  // headline, and the list makes room for what does not fit.
  function makeRoom() {
    words.style.transform = '';
    const t = table.getBoundingClientRect(), w = words.getBoundingClientRect(), down = Math.max(0, t.top - w.top);
    if (down) words.style.transform = `translateY(${down}px)`;
    table.style.marginBottom = `${Math.max(parseFloat(table.style.marginBottom) || 0, w.bottom + down + 12 - t.bottom)}px`;
  }

  function pick(i, from = null) {
    if (!there) { later = [i, from]; return; }
    if (scene.held < 0) cameFrom = from;
    hush();
    scene.pick(i);
    facing = 1;
    const on = words.contains(document.activeElement) && document.activeElement;
    fill(i);
    words.hidden = true;                      // restarts the entrance of the text
    void words.offsetWidth;
    words.hidden = grip.hidden = false;
    makeRoom();
    items.forEach((li, j) => li.classList.toggle('held', i === j));
    table.classList.remove('can-pick');
    (on || title).focus({ preventScroll: true });
    if (on) live.textContent = title.textContent;
    // the coin comes up on the table, which may be off screen if it was picked from the list
    const r = table.getBoundingClientRect();
    if (r.top < -40 || r.top + Math.min(r.height, 560) > innerHeight) {
      const top = scrollY + r.top - Math.max(76, (innerHeight - r.height) / 2);
      scrollTo({ top, behavior: reduced() ? 'auto' : 'smooth' });
    }
  }

  function put() {
    later = null;
    if (!scene || scene.held < 0) return;
    const back = cameFrom || buttons[scene.held], inside = words.contains(document.activeElement);
    hush();
    scene.put();
    live.textContent = '';
    words.hidden = grip.hidden = true;
    table.style.marginBottom = '';
    items.forEach((li) => li.classList.remove('held'));
    if (inside) back.focus({ preventScroll: true });
    cameFrom = null;
  }

  function toss(speed) {
    const turns = scene.toss(speed);
    if (turns) { singing = true; hear('toss', { note: note(), turns, aloud: 6 }); }
    facing = 0;
    dispatchEvent(new CustomEvent('note', { detail: { kind: 'coin.toss', coin: items[scene.held].dataset.coin } }));
  }

  const walk = (by) => { if (scene?.held >= 0) pick((scene.held + by + items.length) % items.length); };

  const actions = {
    turn: () => scene.turnOver(),
    toss: () => toss(),
    back: () => walk(-1),
    next: () => walk(1),
    put,
  };
  words.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (b) actions[b.dataset.do]();
  });

  // What is struck on the back, for people who are listening rather than looking.
  function tellSide(side) {
    if (side === -facing) dispatchEvent(new CustomEvent('note', { detail: { kind: 'coin.turn', coin: items[scene.held].dataset.coin } }));
    facing = side;
    const { data } = scene.coins[scene.held];
    live.textContent = side > 0
      ? `Front: ${items[scene.held].querySelector('h4').textContent}.`
      : `Back: ${data.full.join(' ')}. ${data.motto.replace('\n', ' ')} ${data.ring ? `Around the edge: ${data.ring.join(' ')}.` : ''}`;
  }

  /* ---------- sound ---------- */

  let singing = false;                       // a tossed coin that does not lie still yet
  const note = () => [2960, 3520, 2637, 3951][scene.held % 4];
  // It is down. A blow comes back with 0.36 of its speed, and one below 1.5 is none any more (js/coins/hand.js): from there on it rattles.
  function hit(strength) {
    if (!singing) return;
    singing = strength * 9 * 0.36 > 1.5;
    hear('drop', { note: note(), strength, last: !singing, aloud: singing ? 6 : 1.2 });
  }
  function hush() { if (singing) hear('hush', { aloud: 0.2 }); singing = false; }

  /* ---------- hands ---------- */

  const where = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    return pointer;
  };

  const over = new AbortController();         // takes every listener below away if the graphics card gives up
  function listen() {
    const on = (el, type, fn) => el.addEventListener(type, (e) => { if (there || el === grip) fn(e); }, { signal: over.signal, passive: type === 'scroll' });

    // pointing
    on(table, 'pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const { x, y } = where(e), i = words.contains(e.target) || e.target === grip ? -1 : scene.at(x, y);
      scene.aim(x, y);
      scene.point(scene.held < 0 ? i : -1);
      table.classList.toggle('can-pick', i >= 0);
    });
    on(table, 'pointerleave', () => { scene.unaim(); scene.point(-1); });
    on(table, 'pointerdown', (e) => {
      if (e.pointerType !== 'touch' || scene.held >= 0) return;
      const { x, y } = where(e);
      scene.point(scene.at(x, y, 0.08));
    });
    for (const type of ['pointerup', 'pointercancel']) on(table, type, (e) => { if (e.pointerType === 'touch') scene.point(-1); });

    // a click on a coin picks it up, a click on the table puts it back
    on(table, 'click', (e) => {
      if (words.contains(e.target) || e.target === grip) return;
      const { x, y } = where(e), i = scene.at(x, y, coarse() ? 0.1 : 0);
      if (i >= 0) pick(i); else put();
    });
    on(document, 'click', (e) => { if (scene.held >= 0 && !table.contains(e.target) && !e.target.closest('a, button, dialog, .stage')) put(); });

    // the coin in the hand
    const trail = [];                          // the last few moves, to know how fast it was let go
    let id = null;
    on(grip, 'pointerdown', (e) => {
      if (id !== null || e.button) return;
      id = e.pointerId;
      grip.setPointerCapture(id);
      trail.length = 0;
      trail.push([e.clientX, e.clientY, e.timeStamp]);
      hush();
      scene.grab();
      e.preventDefault();
    });
    on(grip, 'pointermove', (e) => {
      if (e.pointerId !== id) return;
      const last = trail[trail.length - 1];
      scene.drag(e.clientX - last[0], e.clientY - last[1]);
      trail.push([e.clientX, e.clientY, e.timeStamp]);
      if (trail.length > 8) trail.shift();
    });
    const drop = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      const recent = trail.filter((p) => e.timeStamp - p[2] < 90), a = recent[0], b = recent[recent.length - 1];
      const dt = a && b[2] > a[2] ? (b[2] - a[2]) / 1000 : 0;
      const vx = dt ? (b[0] - a[0]) / dt : 0, vy = dt ? (b[1] - a[1]) / dt : 0;
      if (-vy > FLICK * scene.hold.r && -vy > 1.6 * Math.abs(vx)) toss(-vy);
      else scene.release(vx, vy);
    };
    on(grip, 'pointerup', drop);
    on(grip, 'pointercancel', drop);

    // keys, which belong to whatever lies over the page
    on(window, 'keydown', (e) => {
      if (scene.held < 0 || e.defaultPrevented || document.querySelector('dialog[open], .staged .stage')) return;
      if (e.key === 'Escape') { put(); e.preventDefault(); }
      else if (section.contains(document.activeElement) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { walk(e.key === 'ArrowRight' ? 1 : -1); e.preventDefault(); }
    });

    // On a phone there is nothing to point with, so the light runs over the coins as the page scrolls.
    if (coarse()) {
      const roll = () => {
        const r = table.getBoundingClientRect(), k = clamp((r.top + r.height / 2) / innerHeight, -0.3, 1.3);
        scene.aim(box.w * (0.15 + 0.7 * k), box.h * (1.05 - 0.9 * k));
      };
      on(window, 'scroll', roll);
      roll();
    }
  }

  // the list
  items.forEach((li, i) => {
    buttons[i].addEventListener('click', () => pick(i, buttons[i]));
    buttons[i].addEventListener('focus', () => { if (scene?.held < 0 && buttons[i].matches(':focus-visible')) scene.point(i); });
    buttons[i].addEventListener('blur', () => scene?.point(-1));
    li.addEventListener('pointerenter', (e) => { if (scene?.held < 0 && e.pointerType === 'mouse') scene.point(i); });
    li.addEventListener('pointerleave', () => scene?.point(-1));
  });

  /* ---------- size ---------- */

  // The canvas covers the table and, above it, the headline, so that a tossed coin has room to fly.
  function measure() {
    const w = section.clientWidth, tall = table.clientHeight, wide = matchMedia('(min-width: 900px)').matches, phone = !matchMedia('(min-width: 560px)').matches; // the steps of css/coins.css
    const above = Math.round(Math.min(wide ? 300 : 230, table.offsetTop)), below = 44, high = above + tall + below;
    const r = wide ? Math.min(218, tall * 0.345, w * 0.17) : phone ? 140 : 172;
    const x = wide ? Math.max(w * 0.315, r + 40) : w / 2, y = wide ? tall * 0.5 : r + 14;
    const group = wide ? { w: Math.min(w * 0.94, 1500), h: tall * 0.86, y: tall * 0.07 } : { w: w * (phone ? 0.93 : 0.9), h: tall * 0.94, y: tall * 0.03 };
    const most = coarse() ? 2.2e6 : 5.2e6;     // pixels
    box = { w, h: high };
    canvas.style.cssText = `top:${-above}px;width:${w}px;height:${high}px`;
    table.style.setProperty('--x', `${x}px`);
    table.style.setProperty('--y', `${y}px`);
    table.style.setProperty('--r', `${r}px`);
    return {
      layout: wide ? 'wide' : phone ? 'tall' : 'middle', w, h: high, dpr: Math.min(devicePixelRatio || 1, 2, Math.sqrt(most / (w * high))),
      box: { x: (w - group.w) / 2, y: above + group.y, w: group.w, h: group.h },
      hold: { x, y: above + y, r },
      blur: wide ? 26 : 18,
      veil: wide ? [0.62, 0.2, 0.42, 0.62] : [0.5, 0.12, (above + y) / high - 1, (above + y + r) / high - 1],
    };
  }

  /* ---------- opening ---------- */

  let clock = null, near = true, inView = false, waking = false, patience = 0, away = 0;

  // Strikes the coins, which takes a second or so, and puts them where the photo was.
  async function wake() {
    if (waking) return;
    waking = true;
    while (scene && near && !scene.awake && !gl.isContextLost()) {
      if (!(await scene.wake())) continue;
      const { top, bottom } = table.getBoundingClientRect();
      await scene.open(Math.min(bottom, innerHeight) - Math.max(top, 0) > 0.1 * (bottom - top));
      if (!scene?.awake) continue;
      photo.style.transition = 'opacity 0.4s 0.2s'; // it goes when the coins are nearly there, so nothing shines through
      section.classList.add('live');
      there = true;
      if (inView) scene.enter();
      const { top: from, bottom: to } = section.getBoundingClientRect();
      if (later && to > 0 && from < innerHeight) pick(...later); // not for somebody who has gone on in the meantime
      later = null;
    }
    waking = false;
  }
  function sleep() {
    put();
    there = false;
    photo.style.transition = 'none';
    section.classList.remove('live');
  }
  // The browser took the graphics card away: memory, a driver update. Mostly it is back within a second. After ten that
  // somebody could see, the photo stays for good.
  function hope() {
    let left = 10;
    clearInterval(patience);
    patience = setInterval(() => { if (!document.hidden && !--left) settleForPicture(); }, 1000);
  }

  async function open() {
    const [THREE, { createScene }, { loadFonts }] = await Promise.all([loadThree(), import('../coins/scene.js'), import('../coins/art.js')]);
    await loadFonts();
    scene = await createScene(THREE, canvas, gl, {
      calm: reduced(), size: measure(),
      onLand: hit,
      onRest: tellSide,
      onLost: () => { sleep(); hope(); },
      onBack: () => { clearInterval(patience); wake().catch(give); },
    });
    table.prepend(canvas);
    table.append(grip);
    listen();
    let last = box;
    new ResizeObserver(() => {
      if (!scene) return;
      const size = measure();
      if (scene.held >= 0) { table.style.marginBottom = ''; makeRoom(); }
      if (box.w === last.w && box.h === last.h) return;
      last = box;
      scene.resize(size);
    }).observe(table);
    new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; if (inView) scene?.enter(); }, { threshold: 0.35 }).observe(table);
    await wake();
    clock = ticker(table, (dt) => scene.tick(dt));
    // The coins take a good part of the memory that a page may use. When nobody has been near them for a while, only the
    // shaders stay, and the coins are struck again on the way back. Not where that takes many seconds.
    new IntersectionObserver((es) => {
      near = es[es.length - 1].isIntersecting;
      clearTimeout(away);
      if (near) wake().catch(give);
      else away = setTimeout(() => { if (scene?.awake && !scene.slow) { sleep(); scene.sleep(); } }, 20000);
    }, { rootMargin: '150% 0px' }).observe(table);
    return scene;
  }

  // Without WebGL the picture stays and the entries are only text: a button that does nothing helps nobody.
  function settleForPicture() {
    put();
    there = false;
    over.abort();
    clearInterval(patience);
    clock?.stop();
    scene = null;
    canvas.remove();
    grip.remove();
    buttons.forEach((b) => {
      b.replaceWith(h('span', {}, ...b.childNodes));
    });
    section.classList.remove('live');
  }

  const give = (why) => { console.info('Coins: showing the picture.', why.message || why); settleForPicture(); return null; };
  const ready = gl ? open().catch(give) : Promise.resolve(give('No WebGL here.'));
  return { ready, calm: ready, pick, put, get scene() { return scene; } };
}
