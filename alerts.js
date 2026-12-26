// What the phone notifies about. A classic script, because both the page and sw.js load it.
const PUSH_URL = 'https://glam-book-push.glambook.workers.dev'; // the sender's address (push/worker.js); empty hides notifications in Settings
const PUSH_KEY = 'BJ4Dr7DTyMeyCmhN-zTZ1WofCkaz8KXoPBj2kro7KVydqgdTo2aRFFA6JgHU9Y3oXJNqHpCXKk6PUw5ZqBOKBdU';
const JOB_NOTICE = 60; // minutes before a job
const PACK_HOUR = 20; // the evening before a job

const startOf = j => new Date(`${j.date}T${j.time}`);
const clockOf = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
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
      title: `Pack for ${clients.find(c => c.id === first.clientId)?.name ?? 'your job'}, tomorrow ${clockOf(startOf(first))}`,
      body: `Not packed: ${left.slice(0, 3).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}` }] : [];
  });
}

function alerts({ notes, jobs, clients, kit }) {
  const name = id => clients.find(c => c.id === id)?.name;
  return [
    ...notes.filter(n => n.at).map(n => ({ key: `${n.id} ${n.at}`, at: +new Date(n.at), until: +new Date(n.at) + 86400000, title: n.text, body: name(n.clientId) ?? 'Reminder' })),
    ...jobs.map(j => ({
      key: `${j.id} ${j.date}T${j.time}`, at: startOf(j) - JOB_NOTICE * 60000, until: +startOf(j),
      title: `${name(j.clientId) ?? 'Job'} at ${clockOf(startOf(j))}`,
      body: [j.service, j.address].filter(Boolean).join(', ') || 'Job in 1 hour',
    })),
    ...packAlerts({ jobs, clients, kit }),
  ].filter(a => a.at); // a job without a time has no moment to notify
}
// 30 seconds of slack for clocks that differ; a minute would announce the next minute's alert too. A late alert is dropped once its job has started, or a day after a reminder.
const dueAlerts = (data, shown, now = Date.now()) =>
  alerts(data).filter(a => a.at <= now + 30000 && a.until > now && !shown.includes(a.key));
