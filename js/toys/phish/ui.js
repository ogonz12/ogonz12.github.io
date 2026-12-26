// Everything on the page that is not the building and not the sheet: the desk, the buttons, the words, the address book.
import { h, clamp } from '../../core.js';
import { PIN, TWICE } from './sheet.js';

const icon = (d, box = '24 24') => `<svg viewBox="0 0 ${box}" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  report: icon('<circle cx="12" cy="7.5" r="4.5"/><path d="M12 12v9"/>'),
  deliver: icon('<path d="M4 12h15M13 6l6 6l-6 6"/>'),
  book: icon('<path d="M5 4.5h11.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2zM5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h5.5"/>'),
  loud: icon('<path d="M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>'),
  mute: icon('<path d="M4 10v4h3.5L12 18V6L7.5 10zM16 9.5l5 5M21 9.5l-5 5"/>'),
};

export function createUi(root, { company, known, still, claimed, onBook, onSound }) {
  const tags = h('div', { class: 'phish-tags', 'aria-hidden': 'true' });
  const pile = h('div', { class: 'phish-pile', 'aria-hidden': 'true' });
  const spot = h('div', { class: 'phish-spot' }, pile);
  const say = h('div', { class: 'phish-say', role: 'status', 'aria-live': 'polite' });
  const acts = h('div', { class: 'phish-acts' });
  const desk = h('div', { class: 'phish-desk', role: 'group', 'aria-label': 'Your desk', tabindex: '-1' }, spot, say, acts);
  const heard = h('p', { class: 'sr', role: 'status' }); // what shows at a window, for those who listen
  const chip = h('div', { class: 'phish-chip' });
  const air = h('div', { class: 'phish-air', 'aria-hidden': 'true' });
  const pin = h('div', { class: 'phish-hand', 'aria-hidden': 'true', html: PIN });
  const tool = h('button', { class: 'phish-tool', type: 'button', onclick: () => onSound() });
  const list = h('ul', {}, h('li', { class: 'home', 'data-domain': company.domain }, h('b', {}, `${company.name}, that is us`), h('span', { class: 'mono' }, company.domain)),
    known.map((k) => h('li', { 'data-domain': k.domain }, h('b', {}, k.name), h('small', {}, k.what), h('span', { class: 'mono' }, k.domain))));
  const book = h('aside', { class: 'phish-book', 'aria-label': 'Address book', tabindex: '-1' }, h('h3', {}, 'Who we know'), list);
  book.inert = true;
  root.append(tags, desk, chip, book, tool, air, pin, heard);
  const bookButton = h('button', { class: 'btn phish-key', type: 'button', html: ICON.book, 'aria-label': 'Address book', 'aria-expanded': 'false', title: 'Address book', onclick: () => ui.book(!open) });
  let open = false;

  // On a very small phone a long message does not fit between the bar and the words. Then it can be scrolled,
  // and its lower edge fades out as long as there is more below. The address book does the same.
  const more = (el) => el.classList.toggle('more', el.scrollHeight - el.clientHeight - el.scrollTop > 8);
  for (const el of [spot, book]) el.addEventListener('scroll', () => more(el), { passive: true });
  function fit() {
    const sheet = spot.lastElementChild, at = spot.scrollTop;
    root.classList.remove('tight');
    if (sheet !== pile && !root.classList.contains('side') && desk.offsetTop + spot.offsetTop + sheet.offsetTop < 68) { root.classList.add('tight'); spot.scrollTop = at; }
    more(spot);
    more(book);
  }

  // Lets the sheet glide to its new place when the words under it take more or less room.
  function settle(change) {
    const el = spot.lastElementChild, before = el.getBoundingClientRect().top;
    change();
    fit();
    const by = before - el.getBoundingClientRect().top;
    if (Math.abs(by) > 1 && !still()) spot.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }

  const shown = new Map(); // tags by name
  // The style sheet breaks a note into lines of about the same length, and it becomes no wider than they are.
  function hug(t) {
    const words = t.el.firstChild, range = document.createRange();
    t.el.style.width = '';
    range.selectNodeContents(words);
    const lines = [...range.getClientRects()].map((r) => r.width);
    if (lines.length > 1) t.el.style.width = `${Math.ceil(Math.max(...lines) + 2 * parseFloat(getComputedStyle(words).paddingLeft))}px`;
    t.w = t.el.offsetWidth;
    t.h = t.el.offsetHeight;
  }
  // How badly a note stands at a place: never on top of an earlier note or in front of a lost window, and rather not in front of any window with a note
  const NO = 99, LEAN = [0.5, 0.9, 0.1], meets = (x, y, t, a, gap) => x < a.x + a.w + gap && a.x < x + t.w + gap && y < a.y + a.h + gap && a.y < y + t.h + gap;
  function crowd(t, x, y) {
    let cost = 0, earlier = true;
    for (const o of shown.values()) {
      if (o === t) { earlier = false; continue; }
      if (earlier && !o.off && meets(x, y, t, o, 4)) return NO;
      if (o.i !== t.i && meets(x, y, t, o.home, -5)) { if (o.bad) return NO; cost++; }
    }
    return cost;
  }
  const ui = {
    root, desk, spot, say, acts, air, tool,
    resized() { for (const t of shown.values()) hug(t); fit(); },

    // words: [title, text, small print], all optional. mood: 'hint', 'good' or 'bad'
    words(title, text, small, mood = '') {
      say.ariaBusy = 'false';
      settle(() => {
        say.className = `phish-say ${mood}`;
        say.replaceChildren(...[title && h('strong', {}, title), text && h('p', {}, text), small && h('small', {}, small)].filter(Boolean));
      });
    },
    // a title or a card, for those who listen: every line of it is a sentence
    tell(lines) { heard.textContent = [...lines].map((n) => n.textContent.replace(/[^.]$/, '$&.')).join(' '); },
    count: () => say.querySelector('strong'),
    counting(yes) { say.ariaBusy = String(yes); }, // a listener only wants to hear the last number

    // list: [{ label, icon, do, main, wide }], book: show the address book next to them
    // They take each other's place, so a second click right after the first one means the button that has just gone, not the new one.
    buttons(all, withBook = false) {
      const had = acts.contains(document.activeElement), since = performance.now(), on = (b) => (e) => { if (!e.detail || e.timeStamp - since > TWICE) b.do(); };
      settle(() => {
        acts.replaceChildren(...[withBook && bookButton, ...all.map((b) => h('button', { class: `btn phish-act${b.main ? ' main' : ''}`, type: 'button', onclick: on(b), html: `${b.icon ? ICON[b.icon] : ''}<span>${b.label}</span>` }))].filter(Boolean));
        acts.dataset.n = all.length;
        acts.classList.toggle('with-book', withBook);
      });
      if (had) desk.focus({ preventScroll: true }); // the button is gone, the keyboard stays here
      return [...acts.querySelectorAll('.phish-act')];
    },

    // how many sheets wait below the one on top
    pile(n) {
      const want = Math.min(n, 5);
      while (pile.children.length > want) pile.lastChild.remove();
      while (pile.children.length < want) pile.append(h('i'));
    },

    chip(name, small, lost) {
      chip.replaceChildren(...[h('b', {}, name), small && h('span', {}, small), lost && h('span', { class: 'lost' }, lost)].filter(Boolean));
    },

    // A line of text at a window. name: only one tag of each name at a time
    tag(name, i, text, mood = '') {
      shown.get(name)?.el.remove();
      shown.delete(name);
      if (i === null || i === undefined) return;
      if (name === 'was' || name === 'back') heard.textContent = text;
      const el = h('div', { class: `phish-tag ${mood}` }, h('span', {}, text)), t = { el, i, bad: mood.startsWith('bad') };
      tags.append(el);
      hug(t);
      shown.set(name, t);
    },
    clearTags() { for (const { el } of shown.values()) el.remove(); shown.clear(); },
    // rect: where a window is, box: the part of the page that belongs to the building, down to its end, where the sheet begins.
    // A note stands above its window, in front of a bit of the frame if it has to, or below it where the building is too close to the
    // edge. Next to another note it changes sides or leans to the left or to the right, and without any room at all it stays away.
    place(rect, box) {
      for (const t of shown.values()) t.home = rect(t.i);
      for (const t of shown.values()) {
        const r = t.home, mid = r.x + r.w / 2, high = r.y - t.h * 0.6 - 12 < box.y;
        const seen = r.x + r.w > box.x && r.x < box.x + box.w && r.y + r.h > box.y && r.y < box.y + box.h; // the camera may look somewhere else
        let best = NO, x = t.x ?? 0, y = t.y ?? 0, below = high;
        for (let n = 0; n < 6 && seen; n++) {
          const under = high !== (n % 2 === 1), want = under ? r.y + r.h + 10 : r.y - t.h - 10;
          if (n % 2 && (want < box.y || want + t.h > box.y + box.h)) continue;
          const px = Math.round(clamp(mid - t.w * LEAN[n >> 1], box.x + 2, Math.max(box.x + 2, box.x + box.w - t.w - 2))), py = Math.round(clamp(want, box.y, box.y + box.h - t.h));
          const over = Math.min(py + t.h, r.y + r.h) - Math.max(py, r.y); // in front of its own window
          const cost = py + t.h > box.end + 3 || over > t.h * 0.5 ? NO : n * 0.1 + crowd(t, px, py);
          if (cost < best) { best = cost; x = px; y = py; below = under; }
        }
        const at = Math.round(clamp(mid - x, 14, t.w - 14)), off = best === NO;
        if (t.x !== x || t.y !== y) t.el.style.transform = `translate(${x}px, ${y}px)`;
        if (t.at !== at) t.el.style.setProperty('--at', `${at}px`);
        if (t.below !== below) t.el.classList.toggle('below', below);
        if (t.off !== off) t.el.classList.toggle('off', off);
        t.x = x; t.y = y; t.at = at; t.below = below; t.off = off;
      }
    },

    // It opens at whoever the message says it is from, and follows when another message comes.
    book(yes) {
      open = yes;
      book.classList.toggle('open', yes);
      book.inert = !yes;
      bookButton.setAttribute('aria-expanded', String(yes));
      if (yes) { ui.claim(); more(book); onBook(); }
    },
    claim() {
      const domain = claimed();
      for (const li of list.children) {
        const hit = li.dataset.domain === domain;
        li.classList.toggle('hit', hit);
        if (hit && open) { const r = li.getBoundingClientRect(), b = book.getBoundingClientRect(); book.scrollTop += Math.max(0, r.bottom + 14 - b.bottom) - Math.max(0, b.top + 14 - r.top); }
      }
    },
    get bookOpen() { return open; },
    sound(muted) { tool.innerHTML = muted ? ICON.mute : ICON.loud; tool.title = muted ? 'Turn sound on' : 'Turn sound off'; tool.setAttribute('aria-label', tool.title); },

    // the pin in the hand, while something has to be pointed at with a mouse
    hand(x, y) { pin.classList.toggle('on', x !== null); if (x !== null) pin.style.transform = `translate(${x}px, ${y}px)`; },
    destroy() { root.replaceChildren(); },
  };
  return ui;
}
