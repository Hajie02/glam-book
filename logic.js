import { REPEATS } from './notes.js';

// Local date, not toISOString(): that is UTC and shows yesterday's jobs in the morning east of London.
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The first number typed, as a phone link needs it: digits and a leading +. '' when there is none to call.
export const dialable = phone => {
  const to = (phone ?? '').match(/\+?[\d(][\d\s().-]*/)?.[0].replace(/[^\d+]/g, '') ?? '';
  return to.length > 2 ? to : '';
};

// A link that starts driving. `to` is a street address, or { lat, lon }.
// Waze promises to start by itself only for a position, so an address opens there as a search.
// Apple Maps shows the route for 5 seconds before it starts. Its `start` needs iOS 18.4.
export const driveLink = (to, app) => {
  const place = encodeURIComponent(typeof to === 'string' ? to : `${to.lat},${to.lon}`);
  if (app === 'waze') return typeof to === 'string' ? `https://waze.com/ul?q=${place}` : `https://waze.com/ul?ll=${place}&navigate=yes`;
  return `https://maps.apple.com/directions?destination=${place}&mode=driving&start=5`;
};

// Places from a Photon answer, best first. It guesses freely, so with several words typed most of them must be in the result.
const plain = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function readPlaces(body, typed) {
  const words = plain(typed).match(/[\p{L}\p{N}]{3,}/gu) ?? [], seen = new Set();
  return body.features.flatMap(({ geometry: { coordinates: [lon, lat] }, properties: p }) => {
    const street = [p.housenumber, p.street].filter(Boolean).join(' '), title = p.name || street;
    // Voting districts are not part of an address.
    const rest = [...new Set([street, p.locality, p.district, p.city, p.state])].filter(x => x && x !== title && !/\bdistrict\b/i.test(x)).join(', ');
    const name = [title, rest].filter(Boolean).join(', '), parts = plain(name).split(/[^\p{L}\p{N}]+/u);
    if (!title || seen.has(name) || (words.length > 1 && words.filter(w => parts.some(x => x.startsWith(w))).length * 2 <= words.length)) return [];
    seen.add(name);
    return [{ title, rest, place: { name, lat, lon, exact: p.type === 'house' } }];
  }).slice(0, 4);
}

// One road route as the map needs it, from an OSRM answer. Its minutes ignore traffic and run low (13 where Apple Maps said 20), so they are "at least". Throws when there is no usable route.
export const readRoute = body => {
  const { distance, duration, geometry } = body.routes[0], minutes = Math.max(1, Math.round(duration / 60));
  if (!Number.isFinite(distance + duration) || geometry.coordinates.length < 2) throw new Error('No route');
  const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return { text: `${(distance / 1000).toFixed(1)} km by road, at least ${time}`, line: geometry.coordinates.map(([lon, lat]) => [lat, lon]) };
};

export const collected = j => (j.paid ? j.price : j.deposit);
export const balance = j => j.price - collected(j);
export const spent = j => j.expenses.reduce((sum, e) => sum + e.amount, 0);

// The people added to a booking. Names are optional, and the client is person 1.
export const others = j => (j.people ?? []).map((p, i) => ({ ...p, name: p.name || `Person ${i + 2}` }));

// Every allergy in a booking. With more than one person it says whose. Someone added to a group may be a saved client too.
export function allergiesIn(j, clients) {
  const main = clients.find(c => c.id === j.clientId), group = others(j);
  const saved = name => clients.find(c => c.name.trim().toLowerCase() === name.trim().toLowerCase())?.allergies;
  if (!group.length) return main?.allergies ?? '';
  return [main, ...group.map(p => ({ name: p.name, allergies: [...new Set([p.allergies, saved(p.name)].filter(Boolean))].join(', ') }))]
    .filter(p => p?.allergies).map(p => `${p.name} (${p.allergies})`).join(', ');
}

export function monthTotals(jobs, month) {
  const t = { collected: 0, unpaid: 0, spent: 0, profit: 0 };
  for (const j of jobs.filter(j => j.date.startsWith(month))) {
    t.collected += collected(j);
    t.unpaid += balance(j);
    t.spent += spent(j);
  }
  t.profit = t.collected - t.spent;
  return t;
}

export function splitJobs(jobs, day) {
  const sorted = [...jobs].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return {
    today: sorted.filter(j => j.date === day),
    upcoming: sorted.filter(j => j.date > day),
    past: sorted.filter(j => j.date < day).reverse(),
  };
}

export const greeting = (name, hour) =>
  (name ? `Hi, ${name}!` : `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}!`);

// Jobs on each of the seven days from `day`.
export function weekAhead(jobs, day) {
  const [y, m, d] = day.split('-').map(Number);
  return Array.from({ length: 7 }, (_, i) => {
    const date = today(new Date(y, m - 1, d + i));
    return { date, count: jobs.filter(j => j.date === date).length };
  });
}

// The day at a glance. `now` is local time as text, like a reminder's `at`. A job is done once he marks it, or once it has started and is fully paid. `late` are the jobs past their time with no answer.
// Finished reminders are deleted, so today's number of them comes in as `finished`.
export function dayTasks(jobs, notes, finished, now, late = []) {
  const day = now.slice(0, 10), rows = notes.filter(n => n.at);
  const jobsToday = jobs.filter(j => j.date === day);
  const jobsDone = jobsToday.filter(j => j.done || (`${j.date}T${j.time}` <= now && !balance(j))).length;
  const later = rows.filter(n => n.at > now);
  const done = jobsDone + finished, overdue = rows.length - later.length + late.length;
  const dueToday = jobsToday.length - jobsDone - late.filter(j => j.date === day).length + later.filter(n => n.at.startsWith(day)).length;
  return {
    done, overdue, dueToday,
    total: done + overdue + dueToday, // so a reminder left from an earlier day still counts
    upcoming: jobs.filter(j => j.date > day).length + later.filter(n => !n.at.startsWith(day)).length,
  };
}

const amount = n => Number.isFinite(n) && n >= 0;
const list = (x, ok) => Array.isArray(x) && x.every(r => r && typeof r.id === 'string' && ok(r));

const counter = m => typeof m.date === 'string' && amount(m.count);
// Small records the app keeps for itself. Unknown ones pass: a newer version may add some, and refusing them would lose the whole backup.
const META = new Map([['coffee', counter], ['finished', counter], ['profile', m => typeof m.name === 'string'], ['shown', m => Array.isArray(m.keys)]]);

export function validBackup(b) {
  if (!b || b.app !== 'glam-book') return false;
  if (!list(b.clients, c => typeof c.name === 'string' && Array.isArray(c.photos)
    && c.photos.every(p => typeof p === 'string' && p.startsWith('data:image/jpeg;base64,')))) return false;
  const ids = new Set(b.clients.map(c => c.id));
  return list(b.jobs, j => ids.has(j.clientId) && /^\d{4}-\d\d-\d\d$/.test(j.date) && typeof j.time === 'string'
      && amount(j.price) && amount(j.deposit) && j.deposit <= j.price
      && (j.ask === undefined || amount(j.ask))
      && (!j.place || (typeof j.place.name === 'string' && Number.isFinite(j.place.lat) && Number.isFinite(j.place.lon)))
      && Array.isArray(j.expenses) && j.expenses.every(e => e && amount(e.amount))
      && list(j.people ?? [], p => typeof p.name === 'string' && amount(p.price)) && (j.people ?? []).reduce((sum, p) => sum + p.price, 0) <= j.price + .005)
    && list(b.kit, k => typeof k.name === 'string')
    && list(b.notes ?? [], n => typeof n.text === 'string' && typeof n.clientId === 'string' && /^(\d{4}-\d\d-\d\dT\d\d:\d\d)?$/.test(n.at)
      && (!n.repeat || Object.hasOwn(REPEATS, n.repeat)) && (n.day === undefined || Number.isInteger(n.day)))
    && list(b.meta, m => META.get(m.id)?.(m) ?? true);
}

// Straight-line metres. Good to well under 1% at city distances.
export function metres(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}

// Overpass gives points a lat/lon and buildings a center.
export const nearestCafes = (elements, here) => elements
  .map(e => ({ at: e.center ?? e, tags: e.tags ?? {} }))
  .filter(({ at }) => Number.isFinite(at.lat) && Number.isFinite(at.lon))
  .map(({ at, tags }) => ({
    name: tags.name || tags.brand || 'Coffee shop',
    address: [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    hours: tags.opening_hours ?? '',
    lat: at.lat, lon: at.lon, meters: metres(here, at),
  }))
  .sort((a, b) => a.meters - b.meters);

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const luminance = c => c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Darkens a colour for light mode and lightens it for dark mode until text in it is readable (4.5 to 1).
export function tones(hex) {
  const shift = (target, on) => {
    for (let mix = 0; ; mix += 0.02) {
      const c = '#' + rgb(hex).map(v => Math.round(v + (target - v) * Math.min(mix, 1)).toString(16).padStart(2, '0')).join('');
      if (mix >= 1 || contrast(c, on) >= 4.5) return c;
    }
  };
  const label = c => (contrast(c, '#ffffff') >= contrast(c, '#000000') ? '#ffffff' : '#000000');
  // The hardest surfaces the tint sits on: a grey button in each mode.
  const light = shift(0, '#e4e4e8'), dark = shift(255, '#444447');
  return { light, 'light-on': label(light), dark, 'dark-on': label(dark) };
}
