// The last screen: how long this password would stand against real equipment, stored well and stored badly.
//
// Published speeds, guesses per second. hashcat v6.2.6 on one NVIDIA RTX 5090:
//   NTLM 340.1 GH/s, bcrypt 304.8 kH/s at cost 5 (32 turns). Sites use cost 10 or more, and every step doubles the
//   work, so cost 10 is 32 times slower than the figure in the table.
//   https://gist.github.com/Chick3nman/09bac0775e6393468c2925c1e1363d5c
const CARD_FAST = 340.1e9;
const CARD_SLOW = 304.8e3 / 2 ** (10 - 5);
const RACK = 8;
const BROWSER_SLOW = 40; // bcrypt at cost 10 in a browser, all workers together, roughly

const LIST = 27000; // words an attacker would glue together

const pool = (text) => (/[a-z]/.test(text) ? 26 : 0) + (/[A-Z]/.test(text) ? 26 : 0) + (/[0-9]/.test(text) ? 10 : 0) + (/[ -/:-@[-`{-~]/.test(text) ? 33 : 0) + (/[^ -~]/.test(text) ? 100 : 0) || 1;

const YEAR = 365.25 * 86400;
const some = (n, unit) => { const v = n < 10 ? Math.round(n) : Number(n.toPrecision(2)); return `${v.toLocaleString('en-US')} ${unit}${v === 1 || unit.endsWith('s') ? '' : 's'}`; };

// Seconds, given as a power of ten, in words.
export function span(log) {
  if (log < 0) return 'less than a second';
  const s = 10 ** Math.min(log, 300);
  if (s < 99) return some(s, 'second');
  if (s < 5400) return some(s / 60, 'minute');
  if (s < 129600) return some(s / 3600, 'hour');
  if (s < 354 * 86400) return some(s / 86400, 'day'); // above that two figures would say 360 or 370 days: a year
  const y = log - Math.log10(YEAR), tip = Math.log10(0.995); // from here on two figures round up to the next unit
  if (y < 6 + tip) return some(10 ** y, 'year');
  if (y < 9 + tip) return some(10 ** (y - 6), 'million years');
  if (y < 12 + tip) return some(10 ** (y - 9), 'billion years');
  return 'longer than the universe is old';
}

// → { rows: [{ who, fast, slow }], random: what the figures take for granted }
export function verdict(password, rate) {
  const chars = [...password], random = chars.length * Math.log10(pool(password)) - Math.log10(2);
  const words = password.split(/[^A-Za-z\u00c0-\u024f]+/).filter((w) => w.length > 2);
  const spoken = words.length > 1 && words.join('').length > password.length * 0.7 ? words.length * Math.log10(LIST) - Math.log10(2) : Infinity;
  const log = Math.min(random, spoken);
  const row = (who, fast, slow) => ({ who, fast: span(log - Math.log10(fast)), slow: span(log - Math.log10(slow)) });
  return {
    rows: [
      row('This browser', Math.max(1, rate), BROWSER_SLOW),
      row('One gaming card', CARD_FAST, CARD_SLOW),
      row('A rack of eight', CARD_FAST * RACK, CARD_SLOW * RACK),
    ],
    random: spoken < random ? `${words.length} random words out of ${LIST.toLocaleString('en-US')}` : chars.length === 1 ? 'one random character' : `${chars.length} random characters`,
  };
}
