// Reads reminders written in plain English, on the phone. Nothing is sent anywhere.
const pad = n => String(n).padStart(2, '0');
// Local wall-clock time as text: it sorts correctly and never shifts with the time zone.
export const stamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const PERIODS = { morning: 9, afternoon: 14, evening: 18, night: 20 };
const ASKED = /\b(remind|reminder|alarm|alert|wake|remember|don['’]?t forget)\b/i;
const TODO = /^\s*(call|text|message|email|buy|bring|send|pay|confirm|order|pack|pick|meet|follow|check|book|clean|get|prepare|ask|visit)\b/i;
const PAST = /\b(yesterday|ago|last (night|week|month|year|\w+day))\b/i;
const COMMAND = /^(?:please )?(?:remind me|reminder|set (?:an? )?(?:alarm|reminder|alert)|alarm|alert me|wake me(?: up)?|don['’]?t forget|remember)\b(?: (?:to|about|for|that))?[:,]?\s*/i;
// First names that are also ordinary words only count when capitalised.
export const WORDS = new Set(['will', 'may', 'mark', 'rose', 'grace', 'hope', 'joy', 'art', 'bill', 'april', 'june']);

export function findClient(text, clients) {
  const has = name => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    WORDS.has(name.toLowerCase()) ? 'u' : 'iu').test(text);
  const full = clients.filter(c => has(c.name)).sort((a, b) => b.name.length - a.name.length);
  if (full.length) return full[1]?.name.length === full[0].name.length ? null : full[0];
  const first = clients.filter(c => has(c.name.split(/\s+/)[0]));
  return first.length === 1 ? first[0] : null;
}

// Returns { text, at, clientId, repeats, asked }. `at` is '' for a plain note. With an `at`, `dated` and `timed` tell which part was said, not assumed.
export function parseNote(raw, { now = new Date(), clients = [], dayFirst = false } = {}) {
  const original = raw.replace(/\s+/g, ' ').trim();
  const asked = ASKED.test(original);
  const plain = {
    text: original, at: '', asked, clientId: findClient(original, clients)?.id ?? '',
    repeats: /\b(every|each|daily|weekly|monthly)\b/i.test(original),
  };
  if (PAST.test(original)) return plain;

  let text = ` ${original} `;
  const take = (re, ok = () => true) => {
    const m = text.match(re);
    if (!m || !ok(m)) return null;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
    return m;
  };
  const done = (at, dated = true, timed = true) => {
    let t = text.replace(/\s+/g, ' ').replace(/ ([,.!?])/g, '$1').trim();
    t = t.replace(COMMAND, '').replace(/^(?:to|about|for|that)\s+/i, '');
    t = t.replace(/^[\s,.:;-]+|[\s,:;-]+$/g, '').replace(/(?:\s(?:at|on|by|for|around))+$/i, '');
    if (/^(?:(?:every|each) \w+|daily|weekly|monthly)$/i.test(t)) t = '';
    t ||= /\bwake\b/i.test(original) ? 'Wake up' : /\balarm\b/i.test(original) ? 'Alarm' : 'Reminder';
    return { ...plain, text: t[0].toUpperCase() + t.slice(1), at: stamp(at), dated, timed };
  };

  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let dayWord = '';
  const plus = n => date.setDate(date.getDate() + n);
  const isDate = (y, m, d) => { const t = new Date(y, m, d); return t.getMonth() === m && t.getDate() === d; };
  const setDate = (y, m, d) => {
    const year = y ? (y < 100 ? 2000 + y : y) : now.getFullYear();
    const past = !y && new Date(year, m, d) < date;
    date.setFullYear(past ? year + 1 : year, m, d);
    dayWord = 'date';
  };

  // "in 20 minutes", "in half an hour", "in 3 days"
  let m = take(new RegExp(`\\bin (half an?|an?|\\d+(?:\\.\\d+)?|${NUMBERS.join('|')}) ?(minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\\b`, 'i'));
  if (m) {
    const word = m[1].toLowerCase();
    const n = word.startsWith('half') ? 0.5 : /^an?$/.test(word) ? 1 : NUMBERS.includes(word) ? NUMBERS.indexOf(word) : Number(word);
    const unit = m[2][0].toLowerCase() === 'm' && /^mo/i.test(m[2]) ? 'month' : m[2][0].toLowerCase();
    if (unit === 'm' || unit === 'h') return done(new Date(now.getTime() + n * (unit === 'm' ? 60000 : 3600000)));
    if (unit === 'month') date.setMonth(date.getMonth() + n); else plus(Math.round(n * (unit === 'w' ? 7 : 1)));
    dayWord = 'later';
  } else if (take(/\b(?:the )?day after tomorrow\b/i)) { plus(2); dayWord = 'later';
  } else if (take(/\b(?:tomorrow|tomorow|tmrw|tmr)\b/i)) { plus(1); dayWord = 'later';
  } else if (take(/\btonight\b/i)) { dayWord = 'tonight';
  } else if (take(/\btoday\b/i)) { dayWord = 'today';
  } else if (take(/\bnext week\b/i)) { plus(7); dayWord = 'later';
  } else if ((m = take(/\b(?:on |by )?(\d{4})-(\d\d)-(\d\d)\b/i, x => isDate(+x[1], x[2] - 1, +x[3])))) { setDate(+m[1], m[2] - 1, +m[3]);
  } else if ((m = take(new RegExp(`\\b(?:on |by )?${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (20[2-9]\\d))?\\b(?!:|\\s?[ap]\\.?m\\b)`, 'i'),
    x => isDate(+x[3] || 2028, MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()), +x[2])))) {
    setDate(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), +m[2]);
  } else if ((m = take(new RegExp(`\\b(?:on |by )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}\\b(?: (20[2-9]\\d)\\b)?`, 'i'),
    x => isDate(+x[3] || 2028, MONTHS.indexOf(x[2].slice(0, 3).toLowerCase()), +x[1])))) {
    setDate(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1]);
  } else if ((m = take(/(?:\b(on|by) )?\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/i,
    x => (x[1] || x[4] || asked) && isDate(2028, (dayFirst ? x[3] : x[2]) - 1, +(dayFirst ? x[2] : x[3]))))) {
    setDate(+m[4], (dayFirst ? m[3] : m[2]) - 1, +(dayFirst ? m[2] : m[3]));
  } else if ((m = take(/\b(?:(on|this|next|by) )?(sun|mon|tues|wednes|thurs|fri|satur)day\b/i)
    ?? take(/\b(on|this|next|by) (sun|mon|tues?|wed|thur?s?|fri|sat)\b/i))) {
    const want = DAYS.indexOf(m[2].slice(0, 3).toLowerCase()), have = date.getDay(), how = m[1]?.toLowerCase();
    // "next Friday" is the one in next week, with weeks starting on Monday.
    if (how === 'next') plus(7 - (have + 6) % 7 + (want + 6) % 7);
    else plus((want - have + 7) % 7 || (how === 'this' ? 0 : 7));
    dayWord = 'weekday';
  }

  let hour = null, minute = 0, unsure = false, clock = true, nextDay = false;
  if ((m = take(/ (?:at |by |@ ?)?(1[0-2]|0?[1-9])(?:[:.]([0-5]\d))? ?([ap])\.?m\b\.?/i))) {
    hour = m[1] % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0); minute = +(m[2] ?? 0);
  } else if ((m = take(/ (?:at |by |@ ?)?([01]?\d|2[0-3]):([0-5]\d)\b/i))) {
    hour = +m[1]; minute = +m[2]; unsure = !m[1].startsWith('0') && hour >= 1 && hour <= 12;
  } else if (take(/\b(?:at )?(?:12 )?(?:noon|midday)\b/i)) { hour = 12;
  } else if (take(/\b(?:at )?(?:12 )?midnight\b/i)) { hour = 0; nextDay = true;
  } else if ((m = take(/ (?:at |@ ?)(1\d|2[0-3]|[1-9])(?: o['’]?clock)?(?=[\s,.!?])(?!\s+\w+\s+(?:st|street|ave|avenue|rd|road|blvd|lane|ln|drive|dr)\b)/i))) {
    hour = +m[1]; unsure = hour <= 12;
  } else clock = false;

  m = take(/\b(in the|this|at) (morning|afternoon|evening|night)\b/i)
    ?? (dayWord ? take(/\b()(morning|afternoon|evening|night)\b/i) : null);
  const period = m?.[2].toLowerCase() ?? (dayWord === 'tonight' ? 'night' : '');
  if (m?.[1].toLowerCase() === 'this' && !dayWord) dayWord = 'today';

  const at = () => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);
  if (clock) {
    if (unsure && period) hour = hour % 12 + (period === 'morning' ? 0 : 12);
    else if (unsure && hour < 12) {
      const said = hour;
      if (hour < 7) hour += 12;
      if (at() <= now && said + 12 > hour) { hour = said + 12; if (at() <= now) hour = said < 7 ? said + 12 : said; }
    }
  } else if (period) hour = PERIODS[period];
  else if (!dayWord || !(asked || dayWord === 'later' || (TODO.test(original)))) return plain;
  else {
    hour = 9;
    if (dayWord === 'today' && at() <= now) { hour = Math.min(now.getHours() + 1, 23); minute = hour === now.getHours() ? 59 : 0; }
  }
  if (nextDay) plus(1);
  else if (!dayWord && at() <= now) plus(1);
  return done(at(), Boolean(dayWord), clock || Boolean(period));
}

// One calendar event with an alert at its start time.
export function calendarFile({ id, text, at }, who = '', now = new Date()) {
  const safe = s => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const title = safe(who && !text.includes(who) ? `${text} (${who})` : text);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glam Book//EN', 'BEGIN:VEVENT', `UID:${id}@glam-book`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${at.replace(/[-:]/g, '')}00`, 'DURATION:PT15M', `SUMMARY:${title}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  // The format allows 75 bytes a line, counted in UTF-8.
  const fold = l => (new TextEncoder().encode(l).length <= 75 ? l : [...l].reduce((out, ch) => {
    if (new TextEncoder().encode(out.at(-1) + ch).length > 74) out.push(' ');
    out[out.length - 1] += ch;
    return out;
  }, ['']).join('\r\n'));
  return lines.map(fold).join('\r\n') + '\r\n';
}
