// Local date, not toISOString(): that is UTC and shows yesterday's jobs in the morning east of London.
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const collected = j => (j.paid ? j.price : j.deposit);
export const balance = j => j.price - collected(j);
export const spent = j => j.expenses.reduce((sum, e) => sum + e.amount, 0);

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

const amount = n => Number.isFinite(n) && n >= 0;
const list = (x, ok) => Array.isArray(x) && x.every(r => r && typeof r.id === 'string' && ok(r));

export function validBackup(b) {
  if (!b || b.app !== 'glam-book') return false;
  if (!list(b.clients, c => typeof c.name === 'string' && Array.isArray(c.photos)
    && c.photos.every(p => typeof p === 'string' && p.startsWith('data:image/jpeg;base64,')))) return false;
  const ids = new Set(b.clients.map(c => c.id));
  return list(b.jobs, j => ids.has(j.clientId) && /^\d{4}-\d\d-\d\d$/.test(j.date) && typeof j.time === 'string'
      && amount(j.price) && amount(j.deposit) && j.deposit <= j.price
      && Array.isArray(j.expenses) && j.expenses.every(e => e && amount(e.amount)))
    && list(b.kit, k => typeof k.name === 'string')
    && list(b.meta, m => m.id === 'coffee' && typeof m.date === 'string' && amount(m.count));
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
