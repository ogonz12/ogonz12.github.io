// What a browser tells every website that asks, without the visitor being asked. Each answer becomes a line in the notes.
// Nothing in here opens a permission question: the last lines only look up that none was ever answered.

const APPS = [[/LinkedInApp/, 'LinkedIn'], [/Instagram/, 'Instagram'], [/FBA[NV]/, 'Facebook'], [/GSA\//, 'Google'], [/Teams\//, 'Teams'], [/Slack/, 'Slack']];
const BROWSERS = [[/Edg(A|iOS)?\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/DuckDuckGo|Ddg\//, 'DuckDuckGo'], [/Chrome|CriOS/, 'Chrome'], [/Version\/[\d.]+.*Safari/, 'Safari']];
const SYSTEMS = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/Android/, 'Android'], [/CrOS|Chrome OS/, 'ChromeOS'], [/Mac/, 'macOS'], [/Linux|X11/, 'Linux']];
const BRANDS = { 'Google Chrome': 'Chrome', 'Microsoft Edge': 'Edge', Opera: 'Opera', Brave: 'Brave', Vivaldi: 'Vivaldi', 'Samsung Internet': 'Samsung Internet', DuckDuckGo: 'DuckDuckGo' };
const first = (list, text) => list.find(([test]) => test.test(text))?.[1];

// text: the user agent. brands, platform: what newer browsers say on top of it.
export function agent(text, brands = [], platform = '') {
  return {
    browser: brands.map((b) => BRANDS[b.brand]).find(Boolean) ?? first(BROWSERS, text) ?? 'unknown',
    system: first(SYSTEMS, platform) ?? first(SYSTEMS, text) ?? 'unknown',
    ...(first(APPS, text) && { app: first(APPS, text) }),
  };
}

// The rules of the content policy that say where a page may send something.
export const rules = (policy) => policy.split(';').map((r) => r.trim()).filter((r) => /^(connect-src|form-action) /.test(r));

export async function look(note) {
  const n = navigator, prefers = (q) => matchMedia(`(${q})`).matches;
  // A frame or a careful browser may refuse any of these. Then that line is missing, and so is the sentence.
  const ask = (fn) => { try { return fn(); } catch { return null; } };

  ask(() => note('client.agent', agent(n.userAgent, n.userAgentData?.brands, n.userAgentData?.platform)));
  ask(() => note('client.agent', { text: n.userAgent }));
  ask(() => n.webdriver && note('client.driver', { webdriver: true }));
  ask(() => note('client.screen', { width: screen.width, height: screen.height, scale: Math.round(devicePixelRatio * 100) / 100 }));
  ask(() => note('client.clock', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  ask(() => note('client.languages', { list: [...n.languages].slice(0, 6).join(',') }));
  ask(() => n.hardwareConcurrency && note('client.processors', { count: n.hardwareConcurrency }));
  ask(() => n.deviceMemory && note('client.memory', { gb: n.deviceMemory }));
  ask(() => note('client.pointer', { by: prefers('pointer: fine') ? 'mouse' : prefers('pointer: coarse') ? 'finger' : 'none', touch_points: n.maxTouchPoints }));
  ask(() => note('client.prefers', { scheme: prefers('prefers-color-scheme: dark') ? 'dark' : 'light', motion: prefers('prefers-reduced-motion: reduce') ? 'less' : 'full' }));
  ask(() => n.globalPrivacyControl && note('client.privacy', { do_not_sell: true }));
  ask(() => n.connection?.effectiveType && note('client.network', { like: n.connection.effectiveType, rtt_ms: n.connection.rtt }));
  if (window.self !== window.top) note('page.frame', { inside: 'another page' });
  ask(() => note('page.cookies', { count: document.cookie.split(';').filter((c) => c.trim()).length }));
  ask(() => note('page.storage', { kept: Object.keys(localStorage).filter((k) => k.startsWith('og:')).length }));
  ask(() => { for (const rule of rules(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content)) note('page.policy', { rule }); });

  const later = [
    ask(() => n.getBattery?.().then((b) => { if (b.level < 1 || !b.charging) note('client.battery', { percent: Math.round(b.level * 100), charging: b.charging }); })), // full and charging: most likely there is none
    ...['geolocation', 'camera', 'microphone'].map((name) => ask(() => n.permissions?.query({ name }).then((p) => note('client.permission', { name, state: p.state })))),
  ];
  await Promise.race([Promise.allSettled(later), new Promise((go) => { setTimeout(go, 400); })]);
}
