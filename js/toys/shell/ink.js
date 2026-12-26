// Text with ANSI color and link codes -> text nodes and spans. Whatever a visitor typed ends up
// here, and it only ever becomes text.
import { h } from '../../core.js';

const SAFE_LINK = /^(https?:\/\/|mailto:)/;
const MAX_SPANS = 5000; // colored pieces in one output. After that it is plain text, which costs nothing
// Colors and clearing, links, and then everything a bigger terminal would know: windows titles, the cursor.
const CODES = /\x1b\[([\d;]*)([A-Za-z])|\x1b\[[0-?]*[ -/]*[@-~]|\x1b\]8;[^;]*;([^\x07\x1b]*)(?:\x07|\x1b\\)|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][\dA-Z]|\x1b[c=>78DEHM]?/g;
export const strip = (s) => s.replace(CODES, '');

export class Ink {
  // on: { bell, clear }, both optional. clear returns the element that is empty now
  constructor(on = {}) { this.on = on; this.fresh(); }
  fresh() { this.style = null; this.spans = 0; }

  paint(el, text) {
    const re = new RegExp(CODES);
    let from = 0, m;
    while ((m = re.exec(text))) {
      this.put(el, text.slice(from, m.index));
      from = re.lastIndex;
      if (m[2] === 'm') this.color((m[1] || '0').split(';').map(Number));
      else if ((m[2] === 'J' && /^[23]$/.test(m[1])) || m[0] === '\x1bc') el = this.on.clear?.() ?? el;
      else if (m[3] !== undefined) this.set(this.style?.c, SAFE_LINK.test(m[3]) ? m[3] : null);
    }
    this.put(el, text.slice(from));
  }

  put(el, s) {
    s = s.replace(/\r\n?/g, (x) => (x === '\r' ? '' : '\n'));
    if (s.includes('\x07')) this.on.bell?.();
    s = s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    if (!s) return;
    const { style } = this;
    if (!style || ++this.spans > MAX_SPANS) { if (el.lastChild?.nodeType === 3) el.lastChild.appendData(s); else el.append(s); return; }
    const cls = [...style.c].map((k) => 's' + k).join(' '), { href } = style;
    const node = href ? h('a', { href, class: cls, ...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }) : h('span', { class: cls });
    node.textContent = s;
    el.append(node);
  }

  set(c, href) { this.style = c?.size || href ? { c: new Set(c), href } : null; }
  color(codes) {
    const c = new Set(this.style?.c), drop = (from, to) => { for (const k of c) if (k >= from && k <= to) c.delete(k); };
    for (let i = 0; i < codes.length; i++) {
      const k = codes[i];
      if (k === 0) c.clear();
      else if (k === 38 || k === 48) i += codes[i + 1] === 5 ? 2 : 4; // 256 colors: not in this palette
      else if (k === 22) { c.delete(1); c.delete(2); } else if (k > 22 && k < 30) c.delete(k - 20);
      else if (k === 39) { drop(30, 37); drop(90, 97); } else if (k === 49) drop(40, 47);
      else if ([1, 2, 3, 4, 7, 9].includes(k)) c.add(k);
      else if ((k >= 30 && k <= 37) || (k >= 90 && k <= 97)) { drop(30, 37); drop(90, 97); c.add(k); } else if (k >= 40 && k <= 47) { drop(40, 47); c.add(k); }
    }
    this.set(c, this.style?.href);
  }
}
