// What the phone notifies about. A classic script, because both the page and sw.js load it.
const PUSH_URL = 'https://glam-book-push.glambook.workers.dev'; // the sender's address (push/worker.js); empty hides notifications in Settings
const PUSH_KEY = 'BJ4Dr7DTyMeyCmhN-zTZ1WofCkaz8KXoPBj2kro7KVydqgdTo2aRFFA6JgHU9Y3oXJNqHpCXKk6PUw5ZqBOKBdU';
const JOB_NOTICE = 60; // minutes before a job
const PACK_HOUR = 20; // the evening before a job

const REPEAT_AHEAD = 60 * 86400000; // how far ahead repeating reminders are sent to the sender. Opening the app adds more.

// The next time a repeating reminder comes up. `day` brings a monthly one back to the 31st after a shorter month.
function nextAt({ at, repeat, day }) {
  const [y, m, d] = at.slice(0, 10).split('-').map(Number), months = { month: 1, year: 12 }[repeat];
  const next = months ? new Date(y, m - 1 + months, Math.min(day ?? d, new Date(y, m + months, 0).getDate()))
    : new Date(y, m - 1, d + ({ week: 7, fortnight: 14 }[repeat] ?? 1));
  if (repeat === 'weekday') while (next.getDay() % 6 === 0) next.setDate(next.getDate() + 1);
  const pad = n => String(n).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}${at.slice(10)}`;
}
// One that was not ticked off moves to its latest time, so it never piles up.
function latestAt(n, now = Date.now()) {
  while (n.repeat && +new Date(nextAt(n)) <= now) n = { ...n, at: nextAt(n) };
  return n;
}
// Ticked off: the first time still to come.
function afterNow(n, now = Date.now()) {
  do n = { ...n, at: nextAt(n) }; while (+new Date(n.at) <= now);
  return n;
}
function timesOf(n, now) {
  const times = [n];
  for (let next; n.repeat; times.push(next)) {
    next = { ...n, at: nextAt(times.at(-1)) };
    if (+new Date(times.at(-1).at) > now && +new Date(next.at) > now + REPEAT_AHEAD) break;
  }
  return times;
}

// "Ana Reyes + 3" when others are in the same booking.
const bookedAs = (j, name = 'Job') => name + (j.people?.length ? ` + ${j.people.length}` : '');
const startOf = j => new Date(`${j.date}T${j.time}`);
const clockOf = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
// When to ask if a job is done. `ask` is hours after the start, 0 for never. Bookings from before this existed get the usual 3.
const ASK_AFTER = 3, ASK_DAYS = 7;
const owed = j => (j.paid ? 0 : j.price - j.deposit);
const askAt = j => (j.ask === 0 ? NaN : +startOf(j) + (j.ask ?? ASK_AFTER) * 3600000);
// Past its time with no answer: not marked done, not paid. After a week it stops asking and stays under Past.
const isLate = (j, now = Date.now()) => !j.done && owed(j) > 0 && askAt(j) <= now && now < askAt(j) + ASK_DAYS * 86400000;
// The first alert goes away with Done or Mark Paid. The second, 10 AM the next day, only when it is paid.
function askAlerts(j, name) {
  if (!(owed(j) > 0) || !askAt(j)) return [];
  const at = askAt(j), next = new Date(at), who = bookedAs(j, name), sum = owed(j).toLocaleString(undefined, { maximumFractionDigits: 2 });
  next.setDate(next.getDate() + 1);
  next.setHours(10, 0, 0, 0);
  return [
    ...(j.done ? [] : [{ key: `ask ${j.id} ${at}`, at, until: +next, title: `Is ${who} done?`, body: `Balance ${sum}. Open to tap Done or Mark Paid.` }]),
    { key: `owed ${j.id} ${at}`, at: +next, until: +next + 86400000, title: `${who} still owes ${sum}`, body: 'Open to tap Mark Paid.' },
  ];
}
// A tick lasts until the last job of a day starts, so the list is fresh for the next day without a reset.
const packed = (item, jobs, at = Date.now()) => item.done && !jobs.some(j => {
  const start = +startOf(j);
  return start > (item.doneAt ?? 0) && start <= at && !jobs.some(o => o.date === j.date && +startOf(o) > start);
});
// One per day with jobs, at 8 PM the day before. Nothing when all is packed.
function packAlerts({ jobs, clients, kit }) {
  return [...new Set(jobs.map(j => j.date))].flatMap(date => {
    const first = jobs.filter(j => j.date === date && j.time).sort((a, b) => a.time.localeCompare(b.time))[0];
    if (!first) return [];
    const midnight = new Date(`${date}T00:00`);
    const at = +new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1, PACK_HOUR);
    const left = kit.filter(k => !packed(k, jobs, at)).map(k => k.name);
    return left.length ? [{ key: `pack ${date}`, at, until: +midnight,
      title: `Pack for ${bookedAs(first, clients.find(c => c.id === first.clientId)?.name ?? 'your job')}, tomorrow ${clockOf(startOf(first))}`,
      body: `Not packed: ${left.slice(0, 3).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}` }] : [];
  });
}

function alerts({ notes, jobs, clients, kit }, now = Date.now()) {
  const name = id => clients.find(c => c.id === id)?.name;
  return [
    ...notes.filter(n => n.at).flatMap(n => timesOf(n, now)).map(n => ({ key: `${n.id} ${n.at}`, at: +new Date(n.at), until: +new Date(n.at) + 86400000, title: n.text, body: name(n.clientId) ?? 'Reminder' })),
    ...jobs.map(j => ({
      key: `${j.id} ${j.date}T${j.time}`, at: startOf(j) - JOB_NOTICE * 60000, until: +startOf(j),
      title: `${bookedAs(j, name(j.clientId))} at ${clockOf(startOf(j))}`,
      body: [j.service, j.address].filter(Boolean).join(', ') || 'Job in 1 hour',
    })),
    ...jobs.flatMap(j => askAlerts(j, name(j.clientId))),
    ...packAlerts({ jobs, clients, kit }),
  ].filter(a => a.at); // a job without a time has no moment to notify
}
// 30 seconds of slack for clocks that differ; a minute would announce the next minute's alert too. A late alert is dropped once its job has started, or a day after a reminder.
const dueAlerts = (data, shown, now = Date.now()) =>
  alerts(data, now).filter(a => a.at <= now + 30000 && a.until > now && !shown.includes(a.key));
