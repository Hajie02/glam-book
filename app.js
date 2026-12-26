import { today, balance, spent, monthTotals, splitJobs, validBackup, nearestCafes, tones } from './logic.js';
import { parseNote, stamp, calendarFile } from './notes.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const day = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// --- storage: everything stays in this phone's IndexedDB ---
const STORES = ['clients', 'jobs', 'kit', 'meta', 'notes'];
const db = await new Promise((resolve, reject) => {
  const r = indexedDB.open('glam-book', 2);
  r.onupgradeneeded = () => STORES.filter(s => !r.result.objectStoreNames.contains(s))
    .forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}).catch(e => {
  $('#view').textContent = 'Cannot open storage on this device. Turn off Private Browsing and try again.';
  throw e;
});

// Lets a newer version of the app, open elsewhere, upgrade the storage.
db.onversionchange = () => db.close();

// --- quiet messages: one small line that leaves by itself, never a pop-up ---
let toastTimer, toastRun;
function say(text, label, run) {
  const t = $('#toast');
  // An open sheet covers the page, so the message has to sit inside it.
  ($('dialog[open]') ?? document.body).append(t);
  $('#toast-text').textContent = text;
  $('#toast-action').textContent = label ?? '';
  $('#toast-action').hidden = !label;
  toastRun = run;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, run ? 8000 : 4000);
}

// shortcut: all photos load into memory, move them to their own store past a few hundred photos
let S = {};
async function load() {
  const t = db.transaction(STORES);
  const all = await Promise.all(STORES.map(s => new Promise((resolve, reject) => {
    const r = t.objectStore(s).getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  })));
  S = Object.fromEntries(STORES.map((s, i) => [s, all[i]]));
}

// All writes in one call succeed or fail together. Returns false when nothing was saved.
async function write(change) {
  try {
    await new Promise((resolve, reject) => {
      const t = db.transaction(STORES, 'readwrite');
      t.oncomplete = resolve;
      t.onabort = t.onerror = () => reject(t.error);
      change(s => t.objectStore(s));
    });
  } catch (e) {
    say(`Not saved. ${e?.message || 'Storage may be full.'}`);
    return false;
  }
  await load();
  render();
  syncPush();
  return true;
}

// --- screens ---
let tab = 'jobs';
let month = today().slice(0, 7);
let kitEditing = false;
const client = id => S.clients.find(c => c.id === id);
const byName = (a, b) => a.name.localeCompare(b.name);
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const allergy = c => (c.allergies ? `<span class="warn">${icon('warning')}<span>Allergies: ${esc(c.allergies)}</span></span>` : '');
const clock = t => new Date('2000-01-01T' + t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const when = at => {
  const d = at.slice(0, 10), next = new Date();
  next.setDate(next.getDate() + 1);
  return `${d === today() ? 'Today' : d === today(next) ? 'Tomorrow' : day(d)}, ${clock(at.slice(11))}`;
};
const isDue = n => n.at && n.at <= stamp(new Date());
const reminders = () => S.notes.filter(n => n.at).sort((a, b) => a.at.localeCompare(b.at));
let allNotes = false;
const noteRow = n => {
  const who = client(n.clientId)?.name;
  const sub = [n.at && (isDue(n) ? `Due ${when(n.at)}` : when(n.at)), who].filter(Boolean).join(', ');
  return `<div class="line">
    ${n.at ? `<button class="done" data-act="note-done" data-id="${esc(n.id)}" aria-label="Mark done: ${esc(n.text)}"></button>` : ''}
    <button class="grow" data-act="note" data-id="${esc(n.id)}"><span>${esc(n.text)}</span>
      ${sub ? `<span class="sub ${isDue(n) ? 'due' : ''}">${esc(sub)}</span>` : ''}</button></div>`;
};
const section = (title, rows) => (rows.length ? `<h2>${title}</h2><div class="group">${rows.join('')}</div>` : '');

const empty = (title, text) => `<div class="empty">${icon(tab)}<strong>${title}</strong>${text}</div>`;

const jobGroup = j => {
  const c = client(j.clientId);
  return `<div class="group">
    <button class="line" data-act="job" data-id="${esc(j.id)}">
      <span class="grow"><span class="name">${esc(c.name)}</span>
        ${j.service ? `<span class="sub aside">${esc(j.service)}</span>` : ''}
        ${j.address ? `<span class="sub">${esc(j.address)}</span>` : ''}
        ${allergy(c)}
        <span class="sub">${balance(j) ? `Balance ${money(balance(j))}` : 'Fully paid'}</span></span>
      <span class="trail">${esc(day(j.date))}<br>${esc(j.time)}</span>${icon('chevron')}
    </button>
    ${j.address || balance(j) ? `<div class="line pills">
      ${j.address ? `<a target="_blank" rel="noopener" href="https://maps.apple.com/?daddr=${encodeURIComponent(j.address)}">Directions</a>` : ''}
      ${balance(j) ? `<button data-act="paid" data-id="${esc(j.id)}">Mark Paid</button>` : ''}
    </div>` : ''}</div>`;
};

const titles = { jobs: 'Home', clients: 'Clients', money: 'Money', kit: 'Kit', settings: 'Settings' };
const addButton = (act, label) => `<button class="glass add" data-act="${act}" aria-label="${label}">${icon('plus')}</button>`;
const tools = {
  jobs: () => addButton('job', 'New job'),
  clients: () => addButton('client', 'New client'),
  money: () => '',
  settings: () => '',
  kit: () => (S.kit.length ? `<button class="glass" data-act="kit-edit">${kitEditing ? 'Done' : 'Edit'}</button>` : '')
    + addButton('kit-add', 'New kit item'),
};

const screens = {
  jobs() {
    if (!S.jobs.length && !S.notes.length) return empty('Nothing Yet', 'Tap + to add a booking, or write a note below.');
    const plain = S.notes.filter(n => !n.at).sort((a, b) => b.created - a.created);
    const g = splitJobs(S.jobs, today());
    return `${section('Reminders', reminders().map(noteRow))}
      <h2>Today</h2>${g.today.map(jobGroup).join('') || '<div class="group"><p class="line sub aside">No jobs today. Coffee time.</p></div>'}
      ${g.upcoming.length ? `<h2>Upcoming</h2>${g.upcoming.map(jobGroup).join('')}` : ''}
      ${section('Notes', [...plain.slice(0, allNotes ? undefined : 3).map(noteRow),
        ...(plain.length > 3 ? [`<button class="line tint" data-act="notes-all">${allNotes ? 'Show Less' : `Show All ${plain.length}`}</button>`] : [])])}
      ${g.past.length ? `<h2>Past</h2>${g.past.map(jobGroup).join('')}` : ''}`;
  },
  clients() {
    if (!S.clients.length) return empty('No Clients', 'Tap + to add a client.');
    return `<div class="group">${[...S.clients].sort(byName).map(c => `<button class="line" data-act="client" data-id="${esc(c.id)}">
        <span class="grow"><span class="name">${esc(c.name)}</span>
          ${c.skin ? `<span class="sub aside">${esc(c.skin)}</span>` : ''}${allergy(c)}</span>${icon('chevron')}
      </button>`).join('')}</div>`;
  },
  money() {
    const t = monthTotals(S.jobs, month);
    const line = (name, n, cls = '') => `<div class="line"><span class="grow">${name}</span><span class="trail ${cls}">${money(n)}</span></div>`;
    const jobs = splitJobs(S.jobs.filter(j => j.date.startsWith(month)), '').upcoming;
    return `<div class="group"><label class="line"><span>Month</span><input type="month" id="month" value="${month}"></label></div>
      <div class="group">${line('Collected', t.collected)}${line('Expenses', t.spent)}${line('Profit', t.profit, 'total')}${line('Still Unpaid', t.unpaid)}</div>
      ${jobs.length ? `<h2>Jobs This Month</h2><div class="group">${jobs.map(j => `<button class="line" data-act="job" data-id="${esc(j.id)}">
        <span class="grow"><span class="name">${esc(client(j.clientId).name)}</span>
          <span class="sub">Expenses ${money(spent(j))}, balance ${money(balance(j))}</span></span>
        <span class="trail">${money(j.price)}<br>${esc(day(j.date))}</span>${icon('chevron')}</button>`).join('')}</div>` : ''}`;
  },
  kit() {
    const next = S.jobs.filter(j => startOf(j) > Date.now()).sort((a, b) => startOf(a) - startOf(b))[0];
    const card = next ? `<h2>Next Job</h2><div class="group"><button class="line" data-act="job" data-id="${esc(next.id)}">
        <span class="grow"><span class="name">${esc(client(next.clientId).name)}</span>
          ${next.service ? `<span class="sub aside">${esc(next.service)}</span>` : ''}
          <span class="sub">${esc(when(`${next.date}T${next.time}`))}</span>
          ${allergy(client(next.clientId))}</span>${icon('chevron')}</button></div>` : '';
    if (!S.kit.length) return card + empty('Empty Kit', 'Tap + to add what you pack for a job.');
    return `${card}<h2>${S.kit.every(k => packed(k, S.jobs)) ? 'All Packed' : 'To Pack'}</h2><div class="group">${S.kit.map(k => `<div class="line">
        ${kitEditing ? `<button class="remove" data-act="kit-delete" data-id="${esc(k.id)}" aria-label="Remove ${esc(k.name)}">${icon('minus')}</button>` : ''}
        <label class="check"><input type="checkbox" data-kit="${esc(k.id)}" ${packed(k, S.jobs) ? 'checked' : ''}>${esc(k.name)}</label></div>`).join('')}</div>
      ${S.kit.some(k => packed(k, S.jobs)) ? '<div class="group"><button class="line tint" data-act="kit-reset">Uncheck All</button></div>' : ''}`;
  },
  settings() {
    const t = readTheme(), color = t.color ?? 'berry';
    const row = (act, id, name, on, art, cls = '') => `<button class="line" data-act="${act}" data-id="${id}" aria-pressed="${on}">
      <span class="art ${cls}">${icon(art)}</span><span class="grow">${name}</span>${on ? `<span class="tick">${icon('tick')}</span>` : ''}</button>`;
    return `<h2>Appearance</h2><div class="group">
        ${row('look', '', 'System', !t.look, 'half')}${row('look', 'light', 'Light', t.look === 'light', 'sun')}${row('look', 'dark', 'Dark', t.look === 'dark', 'moon')}</div>
      <h2>Main Color</h2><div class="group">
        ${row('color', 'berry', 'Berry', color === 'berry', 'lipstick', 'berry')}${row('color', 'aqua', 'Aqua Splash', color === 'aqua', 'drop', 'aqua')}${row('color', 'custom', 'Custom Color', color === 'custom', 'palette')}
        <label class="line"><span class="grow">Accent Color</span><input type="color" id="accent" value="${esc(t.custom ?? CUSTOM)}"></label></div>
      <p class="note">Your color adjusts for contrast in Light and Dark Mode.</p>
      ${PUSH_URL ? `<h2>Notifications</h2>
      <div class="group"><label class="line"><span class="grow">Reminders and Jobs</span><input type="checkbox" role="switch" id="push" ${pushOn() ? 'checked' : ''}></label></div>
      <p class="note">Alerts you when a reminder is due, 1 hour before each job, and at 8 PM if your kit is not packed for tomorrow. Works even when this app is closed. They can show client names on the Lock Screen. Only the times leave this phone.</p>` : ''}
      <h2>Backup</h2>
      <div class="group"><button class="line tint" data-act="backup">Save Backup</button><button class="line tint" data-act="restore">Restore Backup</button></div>
      <p class="note">Your clients, jobs and notes are stored only on this phone. Save a backup often. The file contains client details, so keep it private.</p>`;
  },
};
const AQUA = '#4fb3bf', CUSTOM = '#0a7d5a';
function setTheme(change) {
  const t = { ...readTheme(), ...change };
  t.tones = t.color === 'aqua' ? tones(AQUA) : t.color === 'custom' ? tones(t.custom ?? CUSTOM) : undefined;
  localStorage.setItem('glam-theme', JSON.stringify(t));
  applyTheme(t);
}


const coffees = () => S.meta.find(m => m.id === 'coffee' && m.date === today())?.count ?? 0;

function render() {
  if (!S.kit.length) kitEditing = false;
  $('#title').textContent = $('#bar-title').textContent = titles[tab];
  $('#tools').innerHTML = tools[tab]();
  $('#view').innerHTML = screens[tab]();
  $('#coffee').innerHTML = `${icon('cup')}${coffees()}`;
  $('#coffee').setAttribute('aria-label', `Find coffee. ${coffees()} today`);
  $('#coffee-count').textContent = coffees();
  $('#composer').hidden = !['jobs', 'clients'].includes(tab);
  $('nav [data-tab=jobs]').classList.toggle('dot', S.notes.some(isDue));
  document.querySelectorAll('nav button').forEach(b =>
    b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}
// The small bar title appears once the large title scrolls under the bar.
new IntersectionObserver(([e]) => $('#bar').classList.toggle('scrolled', !e.isIntersecting), { rootMargin: '-60px 0px 0px' })
  .observe($('#title'));

// --- forms ---
let onSave, photos;
function openForm(title, body, save, deleteAct, id) {
  onSave = save;
  $('#form').innerHTML = `<div class="sheet-bar">
      <button type="button" class="glass" data-act="close">Cancel</button>
      <h2 id="sheet-title">${title}</h2>
      <button class="glass save">Save</button></div>${body}
    ${id ? `<div class="group"><button type="button" class="line center red" data-act="${deleteAct}" data-id="${esc(id)}">Delete</button></div>` : ''}`;
  $('#sheet').showModal();
  $('#sheet').scrollTop = 0;
}
const field = (label, name, value = '', attrs = '') =>
  `<label class="line"><span>${label}</span><input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const NUM = 'type="number" inputmode="decimal" min="0" step="any" placeholder="0"';
const expenseRow = (e = {}) => `<div class="line expense">
  <input name="what" aria-label="Expense" placeholder="Gas, lashes" value="${esc(e.what)}">
  <input name="amount" aria-label="Amount" value="${esc(e.amount)}" ${NUM}></div>`;

function jobForm(j) {
  const options = [...S.clients].sort(byName)
    .map(c => `<option value="${esc(c.id)}" ${c.id === j?.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  openForm(j ? 'Edit Job' : 'New Job', `
    <div class="group">
      ${options ? `<label class="line"><span>Client</span><select name="clientId"><option value="">New Client</option>${options}</select></label>` : ''}
      <label class="line" id="new-client" ${j ? 'hidden' : ''}><span>Client Name</span><input name="newClient" placeholder="Required"></label>
    </div>
    <div class="group">${field('Date', 'date', j?.date ?? today(), 'type="date" required')}${field('Time', 'time', j?.time ?? '', 'type="time" required')}
      ${field('Service', 'service', j?.service, 'placeholder="Bridal makeup"')}${field('Address', 'address', j?.address, 'placeholder="Optional"')}</div>
    <div class="group">${field('Price', 'price', j?.price, NUM + ' required')}${field('Deposit', 'deposit', j?.deposit, NUM)}
      <label class="line"><span class="grow">Fully Paid</span><input type="checkbox" role="switch" name="paid" ${j?.paid ? 'checked' : ''}></label></div>
    <h2>Expenses</h2>
    <div class="group"><div id="expenses">${(j?.expenses.length ? j.expenses : [{}]).map(expenseRow).join('')}</div>
      <button type="button" class="line tint" data-act="expense-add">Add Expense</button></div>`,
  f => {
    const name = f.get('newClient').trim();
    const picked = f.get('clientId');
    const clientId = picked || crypto.randomUUID();
    if (!picked && !name) return void say('Pick a client or type a new client name.');
    const price = Number(f.get('price')), deposit = Number(f.get('deposit'));
    if (deposit > price) return void say('The deposit is higher than the price.');
    const amounts = f.getAll('amount');
    const expenses = f.getAll('what').map((what, i) => ({ what: what.trim(), amount: Number(amounts[i]) }))
      .filter(e => e.what || e.amount);
    return write(store => {
      if (!picked) store('clients').put({ id: clientId, name, photos: [] });
      store('jobs').put({
        id: j?.id ?? crypto.randomUUID(), clientId, date: f.get('date'), time: f.get('time'),
        service: f.get('service').trim(), address: f.get('address').trim(), price, deposit, paid: f.has('paid'), expenses,
      });
    });
  }, 'job-delete', j?.id);
}

function clientForm(c) {
  photos = [...(c?.photos ?? [])];
  openForm(c ? 'Edit Client' : 'New Client', `
    <div class="group">${field('Name', 'name', c?.name, 'required placeholder="Required"')}
      ${field('Phone', 'phone', c?.phone, 'type="tel" placeholder="Optional"')}</div>
    <div class="group">${field('Skin', 'skin', c?.skin, 'placeholder="Tone and type"')}
      ${field('Allergies', 'allergies', c?.allergies, 'placeholder="None"')}
      <label class="line stack"><span>Past Looks and Notes</span><textarea name="looks" rows="3">${esc(c?.looks)}</textarea></label></div>
    <h2>Notes and Reminders</h2>
    <div class="group">${S.notes.filter(n => c && n.clientId === c.id).map(n => `<div class="line"><span class="grow"><span>${esc(n.text)}</span>${n.at ? `<span class="sub">${esc(when(n.at))}</span>` : ''}</span></div>`).join('')}
      <label class="line stack"><span>Add a Note</span><input name="newNote" class="left" maxlength="1000" placeholder="Remind me Friday to send the invoice"></label></div>
    <h2>Photos</h2>
    <div class="group"><label class="line tint file"><span>Add Photos</span><input type="file" id="photo-files" accept="image/*" multiple></label></div>
    <div class="photos" id="photos"></div>`,
  async f => {
    const name = f.get('name').trim();
    if (!name) return void say('Type a name.');
    const id = c?.id ?? crypto.randomUUID();
    const note = f.get('newNote').trim() && { ...readNote(f.get('newNote')), clientId: id };
    const saved = await write(store => {
      if (note) store('notes').put(note);
      store('clients').put({
      id, name, phone: f.get('phone').trim(), skin: f.get('skin').trim(),
      allergies: f.get('allergies').trim(), looks: f.get('looks').trim(), photos,
      });
    });
    return saved && (() => note && noteSaved(note));
  }, 'client-delete', c?.id);
  showPhotos();
}

function showPhotos() {
  $('#photos').innerHTML = photos.map((p, i) =>
    `<div><img src="${esc(p)}" alt="Look ${i + 1}"><button type="button" class="remove" data-act="photo-delete" data-id="${i}" aria-label="Remove photo ${i + 1}">${icon('minus')}</button></div>`).join('');
}

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- notes and reminders ---
const dayFirst = new Intl.DateTimeFormat().formatToParts(new Date()).find(p => p.type === 'day' || p.type === 'month').type === 'day';
const parsed = text => parseNote(text, { clients: S.clients, dayFirst });
function readNote(text) {
  const { text: body, at, clientId } = parsed(text);
  return { id: crypto.randomUUID(), text: body, at, clientId, created: Date.now() };
}

function noteSaved(n) {
  if (n.at) say(`Set for ${when(n.at)}`, 'Add to Calendar', () => toCalendar(n));
  else say(n.clientId ? `Note saved for ${client(n.clientId)?.name}` : 'Note saved');
}

// Shows how the text was understood before anything is saved.
function hint() {
  const text = $('#note-text').value.trim(), h = $('#composer-hint');
  $('#note-send').disabled = !text;
  if (text) $('#toast').hidden = true;
  const n = text && parsed(text);
  h.textContent = !n ? '' : [
    n.at ? `Reminder: ${when(n.at)}` : n.asked ? 'Add a time, like “tomorrow 3pm”' : '',
    n.at && n.repeats ? 'once only' : '',
    client(n.clientId)?.name ?? '',
  ].filter(Boolean).join(', ');
  h.hidden = !h.textContent;
}

function noteForm(n) {
  const options = [...S.clients].sort(byName).map(c => `<option value="${esc(c.id)}" ${c.id === n.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  openForm(n.at ? 'Edit Reminder' : 'Edit Note', `
    <div class="group"><label class="line stack"><span>Note</span><textarea name="text" rows="3" required>${esc(n.text)}</textarea></label></div>
    <div class="group"><label class="line"><span>Client</span><select name="noteClient"><option value="">None</option>${options}</select></label>
      ${field('Date', 'date', n.at.slice(0, 10), 'type="date"')}${field('Time', 'time', n.at.slice(11), 'type="time"')}</div>
    ${n.at ? `<div class="group"><button type="button" class="line tint" data-act="calendar" data-id="${esc(n.id)}">Add to Calendar</button></div>
      <p class="note">Calendar alerts you even when this app is closed.</p>` : ''}`,
  f => {
    const text = f.get('text').trim(), date = f.get('date'), time = f.get('time');
    if (!text) return void say('Write something first.');
    if (time && !date) return void say('Pick a date too.');
    return write(s => s('notes').put({ ...n, text, clientId: f.get('noteClient'), at: date ? `${date}T${time || '09:00'}` : '' }));
  }, 'note-delete', n.id);
}

const toCalendar = n => shareFile(new File([calendarFile(n, client(n.clientId)?.name)], 'reminder.ics', { type: 'text/calendar' }));

// While the app is open, mention each reminder once as it comes due. No sound, no pop-up.
const told = new Set();
function checkDue(quiet) {
  const fresh = S.notes.filter(n => isDue(n) && !told.has(n.id + n.at));
  fresh.forEach(n => told.add(n.id + n.at));
  syncPush();
  if (quiet || !fresh.length) return;
  if (tab === 'jobs') render(); else $('nav [data-tab=jobs]').classList.add('dot');
  say(`Due now: ${fresh.map(n => n.text).join(', ')}`);
}

// --- notifications: the sender (push/worker.js) gets the due times and nothing else ---
const pushOn = () => localStorage.getItem('glam-push') === 'on';
let pushSent = '', pushBusy = false;
const sendTimes = async (endpoint, times) => {
  const r = await fetch(PUSH_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint, times }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Sender answered ${r.status}`);
};
// Runs after every change and every 15 seconds, so a change made offline goes out later.
async function syncPush() {
  if (!PUSH_URL || !pushOn() || pushBusy) return;
  const times = [...new Set(alerts(S).map(a => a.at))].filter(t => t > Date.now()).sort((a, b) => a - b).slice(0, 500);
  if (pushSent === String(times)) return;
  pushBusy = true;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!sub) { // turned off in iPhone Settings
      localStorage.removeItem('glam-push');
      if (tab === 'settings') render();
      return;
    }
    await sendTimes(sub.endpoint, times);
    pushSent = String(times);
  } catch { /* offline: the next run tries again */ } finally {
    pushBusy = false;
  }
}

async function setPush(on) {
  try {
    if (!on) {
      localStorage.removeItem('glam-push');
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      await sub?.unsubscribe();
      if (endpoint) sendTimes(endpoint, []).catch(() => {}); // unsubscribed already, so nothing can arrive
      return;
    }
    if (navigator.standalone === false) return say('Add Glam Book to your Home Screen first, then turn this on there.');
    if (!('PushManager' in window) || !navigator.serviceWorker) return say('This phone needs iOS 16.4 or later for notifications.');
    // Ask first: iPhone only allows the question straight after a tap.
    if (await Notification.requestPermission() !== 'granted') return say('Notifications are off. Allow them in iPhone Settings, under Glam Book.');
    const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH_KEY });
    const times = alerts(S).map(a => a.at).filter(t => t > Date.now()).slice(0, 500);
    await sendTimes(sub.endpoint, times);
    pushSent = '';
    localStorage.setItem('glam-push', 'on');
    say('Notifications are on');
  } catch {
    say(on ? 'Could not turn on notifications. Check your internet and try again.' : 'Could not turn off fully. Try again.');
  } finally {
    if (tab === 'settings') render();
  }
}

// --- coffee map: OpenStreetMap tiles, cafes from the Overpass API ---
// shortcut: free shared servers meant for light use, switch to a paid map service if this goes beyond a few people
let map, pins, cafes = [], cafeRun = 0;
const distance = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const pin = (name, cls, size) => L.divIcon({ html: name ? icon(name) : '', className: cls, iconSize: [size, size] });
const cafeStatus = (text, retry) => {
  $('#cafe-list').innerHTML = `<p class="cafe-status" role="status">${text}</p>${retry ? '<div class="group"><button class="line center tint" data-act="cafe">Try Again</button></div>' : ''}`;
};

async function findCafes(here) {
  for (const radius of [1000, 5000]) {
    // Three decimals is about 100 m: close enough to search without sending the exact spot.
    const near = `(around:${radius},${here.lat.toFixed(3)},${here.lon.toFixed(3)})`;
    const r = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: new URLSearchParams({ data: `[out:json][timeout:20];(nwr[amenity=cafe]${near};nwr[shop=coffee]${near};);out center tags 500;` }),
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw new Error(`Overpass ${r.status}`);
    const body = await r.json();
    if (body.remark) throw new Error(body.remark);
    const found = nearestCafes(body.elements, here);
    if (found.length >= 5 || radius === 5000) return found;
  }
}

async function openCafe() {
  const run = ++cafeRun;
  const stale = () => run !== cafeRun || !$('#cafe').open;
  if (!$('#cafe').open) $('#cafe').showModal();
  cafeStatus('Finding where you are…');
  let here;
  try {
    const p = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }));
    here = { lat: p.coords.latitude, lon: p.coords.longitude };
  } catch (e) {
    if (!stale()) cafeStatus(e.code === 1
      ? 'Location is off for this app. Allow it in Settings, under Privacy &amp; Security, Location Services, Safari Websites.'
      : 'Cannot find your location. Go near a window or outside.', true);
    return;
  }
  if (stale()) return;
  cafeStatus('Looking for coffee…');
  try {
    await import('./leaflet/leaflet.js');
    if (stale()) return;
    if (!map) {
      map = L.map('map', { zoomControl: false });
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(map);
      pins = L.layerGroup().addTo(map);
    }
    map.invalidateSize();
    map.setView([here.lat, here.lon], 16);
    pins.clearLayers();
    L.marker([here.lat, here.lon], { icon: pin('', 'me', 20), interactive: false, keyboard: false }).addTo(pins);
    const found = (await findCafes(here)).slice(0, 40);
    if (stale()) return;
    cafes = found;
  } catch {
    if (!stale()) cafeStatus('Cannot load coffee shops. The map service may be busy, or you may be offline.', true);
    return;
  }
  if (!cafes.length) return cafeStatus('No coffee shops on the map within 5 km.', true);
  cafes.forEach((c, i) => {
    c.marker = L.marker([c.lat, c.lon], { icon: pin('cup', 'pin', 36), title: c.name, alt: c.name }).on('click', () => pickCafe(i)).addTo(pins);
  });
  $('#cafe-list').innerHTML = `<div class="group">${cafes.map((c, i) => `<div class="line" id="cafe-${i}">
      <button class="grow" data-act="cafe-pick" data-id="${i}"><span class="name">${esc(c.name)}</span>
        <span class="sub">${distance(c.meters)}${c.address ? `, ${esc(c.address)}` : ''}</span>
        ${c.hours ? `<span class="sub aside">Hours: ${esc(c.hours)}</span>` : ''}</button>
      <a class="go" target="_blank" rel="noopener" aria-label="Directions to ${esc(c.name)}" href="https://maps.apple.com/?daddr=${c.lat},${c.lon}&dirflg=d">Go</a></div>`).join('')}</div>
    <p class="note">Shops and hours come from OpenStreetMap and may be out of date. Your location goes to OpenStreetMap services to load this map. Client details are never sent.</p>`;
  map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...cafes.slice(0, 5).map(c => [c.lat, c.lon])]), { padding: [36, 36], maxZoom: 17 });
}

function pickCafe(i) {
  cafes.forEach((c, n) => {
    c.marker.getElement()?.classList.toggle('picked', n === i);
    c.marker.setZIndexOffset(n === i ? 1000 : 0);
    $(`#cafe-${n}`).classList.toggle('picked', n === i);
  });
  map.panTo([cafes[i].lat, cafes[i].lon]);
  $(`#cafe-${i}`).scrollIntoView({ block: 'nearest' });
}

// --- actions ---
// Deletes straight away and offers Undo, instead of asking first.
const remove = async (store, id, text = 'Deleted') => {
  const record = S[store].find(r => r.id === id);
  if (!await write(s => s(store).delete(id))) return;
  $('#sheet').close();
  say(text, 'Undo', () => write(s => s(store).put(record)));
};
async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const actions = {
  job: id => jobForm(S.jobs.find(j => j.id === id)),
  client: id => clientForm(client(id)),
  close: () => $('#sheet').close(),
  async paid(id) {
    const j = S.jobs.find(j => j.id === id);
    if (await write(s => s('jobs').put({ ...j, paid: true }))) say('Marked paid', 'Undo', () => write(s => s('jobs').put(j)));
  },
  toast: () => { $('#toast').hidden = true; toastRun?.(); },
  note: id => noteForm(S.notes.find(n => n.id === id)),
  'note-done': id => remove('notes', id, 'Done'),
  'note-delete': id => remove('notes', id, 'Note deleted'),
  'notes-all': () => { allNotes = !allNotes; render(); },
  calendar: id => toCalendar(S.notes.find(n => n.id === id)),
  look: look => { setTheme({ look }); render(); },
  color: color => { setTheme({ color }); render(); },
  cafe: openCafe,
  'cafe-close': () => $('#cafe').close(),
  'cafe-pick': i => pickCafe(Number(i)),
  coffee: () => write(s => s('meta').put({ id: 'coffee', date: today(), count: coffees() + 1 })),
  'expense-add': () => $('#expenses').insertAdjacentHTML('beforeend', expenseRow()),
  'photo-delete': i => { photos.splice(Number(i), 1); showPhotos(); },
  'job-delete': id => remove('jobs', id, 'Job deleted'),
  'client-delete': id => S.jobs.some(j => j.clientId === id)
    ? say('This client still has jobs. Delete those jobs first.')
    : remove('clients', id, 'Client deleted'),
  'kit-add': () => openForm('New Kit Item', `<div class="group">${field('Item', 'name', '', 'required placeholder="Brushes"')}</div>`, f => {
    const name = f.get('name').trim();
    if (!name) return void say('Type an item.');
    return write(s => s('kit').put({ id: crypto.randomUUID(), name, done: false }));
  }),
  'kit-edit': () => { kitEditing = !kitEditing; render(); },
  'kit-delete': id => remove('kit', id, 'Item removed'),
  'kit-reset': () => write(s => S.kit.forEach(k => s('kit').put({ ...k, done: false }))),
  restore: () => $('#restore-file').click(),
  backup: () => shareFile(new File([JSON.stringify({ app: 'glam-book', ...S })], `glam-book-${today()}.json`, { type: 'application/json' })),
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b?.dataset.tab) {
    // Undo stays: deleting never asks first, so it is the only way back.
    if ($('#toast-action').textContent !== 'Undo') $('#toast').hidden = true;
    tab = b.dataset.tab; render(); scrollTo(0, 0);
  }
  else if (b?.dataset.act) actions[b.dataset.act](b.dataset.id);
});

$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  if (photosLoading) return say('Photos are still loading. Try again in a moment.');
  const button = e.submitter ?? $('#form .save');
  button.disabled = true;
  const saved = await onSave(new FormData(e.target));
  button.disabled = false;
  if (!saved) return;
  $('#sheet').close();
  if (typeof saved === 'function') saved();
});

$('#composer').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#note-text').value.trim();
  if (!text) return;
  const n = readNote(text);
  if (!await write(s => s('notes').put(n))) return;
  $('#note-text').value = '';
  hint();
  noteSaved(n);
});
$('#note-text').addEventListener('input', hint);

// Lift the note bar above the iPhone keyboard, which covers the bottom of the page.
const view = window.visualViewport;
const liftBar = () => {
  const kb = view ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
  document.body.classList.toggle('keyboard', kb > 100);
  document.body.style.setProperty('--kb', `${kb}px`);
};
view?.addEventListener('resize', liftBar);
view?.addEventListener('scroll', liftBar);

document.addEventListener('input', e => { if (e.target.id === 'accent') setTheme({ color: 'custom', custom: e.target.value }); });

let photosLoading = false;
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.name === 'clientId') $('#new-client').hidden = Boolean(el.value);
  else if (el.id === 'accent') render();
  else if (el.id === 'push') setPush(el.checked);
  else if (el.id === 'month' && el.value) { month = el.value; render(); }
  else if (el.dataset.kit) write(s => s('kit').put({ ...S.kit.find(k => k.id === el.dataset.kit), done: el.checked, doneAt: Date.now() }));
  else if (el.id === 'photo-files') {
    const target = photos;
    photosLoading = true;
    for (const file of el.files) {
      try { target.push(await shrink(file)); } catch { say(`Cannot read ${file.name}.`); }
    }
    photosLoading = false;
    el.value = '';
    if (target === photos && $('#photos')) showPhotos();
  } else if (el.id === 'restore-file' && el.files[0]) {
    let b;
    try { b = JSON.parse(await el.files[0].text()); } catch { /* rejected below */ }
    el.value = '';
    if (!validBackup(b)) return say('This is not a valid Glam Book backup. Nothing was changed.');
    if (!confirm(`Replace everything in the app with this backup (${b.clients.length} clients, ${b.jobs.length} jobs)? This cannot be undone.`)) return;
    if (await write(s => STORES.forEach(n => { s(n).clear(); (b[n] ?? []).forEach(r => s(n).put(r)); }))) say('Backup restored.');
  }
});

// A Home Screen app can stay open overnight, so refresh Today when it comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); checkDue(); } });
setInterval(checkDue, 15000);

await load();
render();
checkDue(true);
$('#install').hidden = navigator.standalone !== false;
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
