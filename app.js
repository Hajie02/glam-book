import { collected, allergiesIn, others, readPlaces, today, dialable, driveLink, readRoute, balance, spent, greeting, dayTasks, weekAhead, monthTotals, splitJobs, validBackup, nearestCafes, tones } from './logic.js';
import { parseNote, stamp, calendarFile, REPEATS } from './notes.js';
import { reply, isAsk, hello, mask, unmask, hasLabel } from './assistant.js';
import './calendar.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const day = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// --- first launch: the lipstick draws a line and the name follows it, then one question ---
let playWelcome = () => {};
if (document.documentElement.classList.contains('welcome')) {
  const root = document.documentElement, w = $('#welcome'), o = $('#onboard'), name = [...'Glam Book'];
  $('.letters').append(...name.map((c, i) => {
    const s = document.createElement('span'), x = i / name.length;
    s.textContent = c;
    // When the lipstick, easing in and out, passes this letter.
    s.style.animationDelay = `${.3 + 1.3 * (x < .5 ? Math.sqrt(x / 2) : 1 - Math.sqrt((1 - x) / 2))}s`;
    return s;
  }));
  const go = () => w.classList.add('play');
  // Called once the app has loaded: work or a font arriving midway would make it stutter.
  playWelcome = () => {
    // Someone who already has data is not new, so an update never greets them.
    if (!Object.values(S).some(rows => rows.length)) return document.fonts.load('850 3rem Allo').then(go, go);
    done();
    root.classList.remove('onboarding');
  };
  const done = (next = 'done') => {
    localStorage.setItem('glam-welcome', next);
    root.classList.remove('welcome');
  };
  const fade = el => el.animate({ opacity: [1, 0] }, { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350, easing: 'ease-out', fill: 'forwards' }).finished;
  setTimeout(go, 2500);
  w.addEventListener('click', () => {
    root.classList.add('onboarding');
    o.inert = true; // a double tap must not reach Continue underneath
    fade(w).then(() => {
      w.remove();
      o.inert = false;
      o.querySelector('h1').focus({ preventScroll: true });
    });
  }, { once: true });

  const finish = async typed => {
    o.inert = true;
    document.activeElement?.blur();
    if (typed && await saveName(typed)) render();
    done('tour');
    await fade(o);
    root.classList.remove('onboarding');
    startTour();
  };
  $('#skip').onclick = () => finish('');
  o.addEventListener('submit', e => { e.preventDefault(); finish($('#your-name').value.trim()); });
  // A tap outside the name closes the keyboard.
  o.addEventListener('click', e => { if (!e.target.closest('button, label')) $('#your-name').blur(); });
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(() => {
    if (document.activeElement === $('#your-name')) $('.ob-field').scrollIntoView({ block: 'center' });
  }));
}

// --- storage: everything stays in this phone's IndexedDB ---
const STORES = ['clients', 'jobs', 'kit', 'meta', 'notes'];
const db = await new Promise((resolve, reject) => {
  const r = indexedDB.open('glam-book', 2);
  r.onupgradeneeded = () => STORES.filter(s => !r.result.objectStoreNames.contains(s))
    .forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}).catch(e => {
  document.documentElement.classList.remove('welcome', 'onboarding'); // or it would hide this message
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
let S = {}, touring = false;
async function load() {
  if (touring) return; // the tour shows example data and loads the real data again when it ends
  const t = db.transaction(STORES);
  const all = await Promise.all(STORES.map(s => new Promise((resolve, reject) => {
    const r = t.objectStore(s).getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  })));
  S = Object.fromEntries(STORES.map((s, i) => [s, all[i]]));
  S.notes = S.notes.map(n => latestAt(n));
}

// All writes in one call succeed or fail together. Returns false when nothing was saved.
async function write(change, redraw = true) {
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
  if (redraw) render();
  syncPush();
  return true;
}

// Kept with the other data, so a backup includes it. No redraw: that would swallow the tap that left the field.
const myName = () => S.meta.find(m => m.id === 'profile')?.name ?? '';
async function saveName(name) {
  // Shown at once: the tap that left the field may draw the next page before the save ends.
  S.meta = [...S.meta.filter(m => m.id !== 'profile'), ...(name ? [{ id: 'profile', name }] : [])];
  if (await write(s => (name ? s('meta').put({ id: 'profile', name }) : s('meta').delete('profile')), false)) return true;
  await load();
  return false;
}

// --- backup: everything is on this phone only, so Home asks for a backup a week after the first job or note, then monthly ---
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };
const askBackup = days => localStorage.setItem('glam-backup-ask', inDays(days));
function backupCard() {
  if (touring) return '';
  if (!localStorage.getItem('glam-backup-ask')) askBackup(7);
  return today() < localStorage.getItem('glam-backup-ask') ? '' : `<div class="group" id="backup-card">
    <div class="line"><span class="grow"><span class="name">Time for a backup</span><span class="sub">Your clients and jobs are only on this phone.</span></span></div>
    <div class="line pills"><button data-act="backup">Save Backup</button><button data-act="backup-later">Later</button></div></div>`;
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
const lateJobs = () => (touring ? [] : S.jobs.filter(j => isLate(j)).sort((a, b) => startOf(a) - startOf(b)));
const reminders = () => S.notes.filter(n => n.at).sort((a, b) => a.at.localeCompare(b.at));
let allNotes = false, allPast = false;
const noteRow = n => {
  const c = client(n.clientId), who = c?.name;
  const sub = [n.at && (isDue(n) ? `Due ${when(n.at)}` : when(n.at)), REPEATS[n.repeat], who].filter(Boolean).join(', ');
  return `<div class="line">
    ${n.at ? `<button class="done" data-act="note-done" data-id="${esc(n.id)}" aria-label="Mark done: ${esc(n.text)}"></button>` : ''}
    <button class="grow" data-act="note" data-id="${esc(n.id)}"><span>${esc(n.text)}</span>
      ${sub ? `<span class="sub ${isDue(n) ? 'due' : ''}">${esc(sub)}</span>` : ''}</button>${n.at ? contact(c?.phone, who, true) : ''}</div>`;
};
const section = (title, rows) => (rows.length ? `<h2>${title}</h2><div class="group">${rows.join('')}</div>` : '');

const empty = (title, text, action, label) => `<div class="empty">${icon(tab)}<strong>${title}</strong>${text}
  <button data-act="${action}">${icon('plus')}${label}</button></div>`;

// The iPhone's own apps take over from here. Messages picks iMessage or SMS by itself.
// `round` gives two small icon buttons, for the end of a row.
const contact = (phone, name = '', round = false) => {
  const to = dialable(phone), who = name && ` ${esc(name)}`;
  const link = (app, label, art) => `<a href="${app}:${to}" ${round ? 'class="dial"' : ''} aria-label="${label}${who}">${round ? icon(art) : label}</a>`;
  return to && link('tel', 'Call', 'phone') + link('sms', 'Message', 'message');
};
const driveApp = () => localStorage.getItem('glam-drive') ?? 'apple';
// Everyone in a booking: the client first, then the people added to it.
const faces = j => [{ id: '', name: client(j.clientId).name, done: j.mainDone }, ...others(j)];
const withWhom = j => {
  const named = j.people.filter(p => p.name).map(p => p.name), more = j.people.length - named.length;
  return named.length ? `With ${named.join(', ')}${more ? ` and ${more} more` : ''}` : `${more + 1} people`;
};
const directions = j => (j.address ? `<a target="_blank" rel="noopener" href="${driveLink(j.place ?? j.address, driveApp())}">Directions</a>` : '');
const jobGroup = j => {
  const c = client(j.clientId), reach = contact(c.phone, c.name) || `<button data-act="client" data-id="${esc(c.id)}" aria-label="Add number for ${esc(c.name)}">Add Number</button>`;
  const group = j.people?.length ? faces(j) : null, late = !touring && isLate(j), ticks = group && (j.date === today() || late); // ticked off one by one on the day
  return `<div class="group">
    <button class="line" data-act="job" data-id="${esc(j.id)}">
      <span class="grow"><span class="name">${esc(bookedAs(j, c.name))}</span>
        ${j.service ? `<span class="sub aside">${esc(j.service)}</span>` : ''}
        ${group ? `<span class="sub">${ticks ? `${group.filter(p => p.done).length} of ${group.length} done` : esc(withWhom(j))}</span>` : ''}
        ${j.address ? `<span class="sub">${esc(j.address)}</span>` : ''}
        ${allergy({ allergies: allergiesIn(j, S.clients) })}
        <span class="sub">${j.done ? 'Done. ' : ''}${balance(j) ? `Balance ${money(balance(j))}` : 'Fully paid'}</span></span>
      <span class="trail">${esc(day(j.date))}<br>${esc(clock(j.time))}</span>${icon('chevron')}
    </button>
    ${ticks ? group.map(p => `<div class="line"><label class="check"><input type="checkbox" data-face="${esc(j.id)}" data-id="${esc(p.id)}" ${p.done ? 'checked' : ''}>
      <span class="grow"><span>${esc(p.name)}</span>${p.look ? `<span class="sub">${esc(p.look)}</span>` : ''}</span></label></div>`).join('') : ''}
    <div class="line pills">${reach}
      ${!j.done && balance(j) && startOf(j) <= Date.now() ? `<button data-act="job-done" data-id="${esc(j.id)}">Done</button>` : ''}
      ${late ? '' : directions(j)}
      ${balance(j) ? `<button data-act="paid" data-id="${esc(j.id)}">Mark Paid</button>` : ''}
    </div></div>`;
};

const titles = { jobs: 'Today', clients: 'Clients', money: 'Money', kit: 'Kit', settings: 'Settings' };
const addButton = (act, label) => `<button class="glass add" data-act="${act}" aria-label="${label}">${icon('plus')}</button>`;
const tools = {
  jobs: () => addButton('job', 'New job'),
  clients: () => addButton('client', 'New client'),
  money: () => '',
  settings: () => '',
  kit: () => (S.kit.length ? `<button class="glass" data-act="kit-edit">${kitEditing ? 'Done' : 'Edit'}</button>` : '')
    + addButton('kit-add', 'New kit item'),
};

const ring = (percent, text) => `<span class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="43"/>${
  percent ? `<circle cx="50" cy="50" r="43" pathLength="100" stroke-dasharray="${percent} 100"/>` : ''}</svg><span>${text}</span></span>`;
const finished = () => S.meta.find(m => m.id === 'finished' && m.date === today())?.count ?? 0;
function dayCard() {
  const t = dayTasks(S.jobs, S.notes, finished(), stamp(new Date()), lateJobs());
  const percent = t.total ? Math.round(t.done / t.total * 100) : 0;
  const stat = (n, name) => `<div><strong>${n}</strong>${name}</div>`;
  return `<section class="today" aria-label="Today at a glance">
    <div class="today-top"><div class="today-text"><p>${esc(greeting(myName(), new Date().getHours()))}</p>
        ${t.total ? `<strong>${t.done} of ${t.total}</strong>` : ''}<p>${t.total ? 'Tasks completed' : 'Nothing planned today'}</p></div>
      ${t.total ? ring(percent, `${percent}%`) : icon('branch')}</div>
    <div class="today-stats">${stat(t.overdue, 'Overdue')}${stat(t.dueToday, 'Due today')}${stat(t.upcoming, 'Upcoming')}</div></section>`;
}

const nextJob = () => S.jobs.filter(j => startOf(j) > Date.now()).sort((a, b) => startOf(a) - startOf(b))[0];
// Home shows its lists or these six widgets. The tour explains the lists, so it always shows those.
const showWidgets = () => !touring && localStorage.getItem('glam-home') === 'widgets';
function widgets() {
  const widget = (size, act, id, art, title, body) =>
    `<button class="widget ${size}" data-act="${act}" data-id="${esc(id)}"><span class="widget-head">${icon(art)}${title}</span>${body}</button>`;
  const job = nextJob(), who = job && client(job.clientId), t = monthTotals(S.jobs, today().slice(0, 7));
  const inKit = S.kit.filter(k => packed(k, S.jobs)).length, due = reminders(), week = weekAhead(S.jobs, today());
  const most = Math.max(1, ...week.map(d => d.count)), booked = week.reduce((n, d) => n + d.count, 0);
  return `<div class="widgets">
    ${widget('wide accent', 'job', job?.id, 'calendar', 'Next Job', job
      ? `<strong>${esc(bookedAs(job, who.name))}</strong><span>${esc([when(`${job.date}T${job.time}`), job.service].filter(Boolean).join(', '))}</span>${allergiesIn(job, S.clients) ? `<span class="widget-warn">${icon('warning')}Allergies: ${esc(allergiesIn(job, S.clients))}</span>` : ''}`
      : '<strong>Nothing booked</strong><span>Tap to add a job</span>')}
    ${widget('', 'go', 'money', 'money', 'This Month', `<strong>${money(t.profit)}</strong><span>Profit</span><span>${money(t.unpaid)} unpaid</span>`)}
    ${widget('tall', 'reminders', '', 'bell', 'Reminders', due.length
      ? due.slice(0, 4).map(n => `<span class="widget-row"><b>${esc(n.text)}</b><span class="${isDue(n) ? 'due' : ''}">${esc(when(n.at))}</span></span>`).join('') + (due.length > 4 ? `<span>${due.length - 4} more</span>` : '')
      : '<strong>None</strong><span>Tap to add one</span>')}
    ${widget('', 'go', 'kit', 'kit', 'Kit', S.kit.length ? ring(Math.round(inKit / S.kit.length * 100), `${inKit}/${S.kit.length}`) : '<strong>Empty</strong><span>Tap to add items</span>')}
    ${widget('large', 'home', 'list', 'calendar', 'Next 7 Days', `<strong>${booked} ${booked === 1 ? 'job' : 'jobs'}</strong><span class="week">${week.map((d, i) => {
      const date = new Date(`${d.date}T00:00`);
      return `<span class="${i ? '' : 'now'}"><span class="bar">${d.count ? `<b>${d.count}</b>` : ''}<i data-size="${d.count / most}"></i></span><span>${date.toLocaleDateString(undefined, { weekday: 'short' })}</span><b>${date.getDate()}</b></span>`;
    }).join('')}</span>`)}
    ${widget('wide', 'cafe', '', 'cup', 'Coffee', `<strong>${coffees()} today</strong><span>Find coffee shops near you</span><span class="cups">${icon('cup').repeat(Math.min(5, coffees()))}</span>`)}</div>`;
}

const screens = {
  jobs() {
    if (!S.jobs.length && !S.notes.length) {
      const shortcut = (action, art, label) => `<button class="line" data-act="${action}">
        <span class="art">${icon(art)}</span><span class="grow name">${label}</span>${icon('chevron')}</button>`;
      return `${dayCard()}<div class="group">
        ${shortcut('job', 'calendar', 'New Booking')}
        ${shortcut('client', 'person', 'Add Client')}
        ${shortcut('new-reminder', 'bell', 'Add Reminder')}</div>`;
    }
    const plain = S.notes.filter(n => !n.at).sort((a, b) => b.created - a.created);
    const late = lateJobs();
    const g = splitJobs(S.jobs.filter(j => !late.includes(j)), today()), older = g.past.filter((j, i) => i >= 5 && !balance(j)); // unpaid ones always show
    const choice = (id, name) => `<button data-act="home" data-id="${id}" aria-pressed="${showWidgets() === (id === 'widgets')}">${name}</button>`;
    const top = `${dayCard()}${backupCard()}<div class="segment" role="group" aria-label="Home view">${choice('list', 'List')}${choice('widgets', 'Widgets')}</div>
      ${late.length ? `<h2>${late.length === 1 ? 'Is This Done?' : 'Are These Done?'}</h2>${late.map(jobGroup).join('')}` : ''}`;
    if (showWidgets()) return top + widgets();
    return `${top}${section('Reminders', reminders().map(noteRow)).replace('<h2>', '<h2 id="reminders">')}
      <h2>Jobs Today</h2>${g.today.map(jobGroup).join('') || `<div class="group"><p class="line sub aside">${late.some(j => j.date === today()) ? 'No other jobs today.' : 'No jobs today. Coffee time.'}</p></div>`}
      ${g.upcoming.length ? `<h2>Upcoming</h2>${g.upcoming.map(jobGroup).join('')}` : ''}
      ${section('Notes', [...plain.slice(0, allNotes ? undefined : 3).map(noteRow),
        ...(plain.length > 3 ? [`<button class="line tint" data-act="notes-all">${allNotes ? 'Show Less' : `Show All ${plain.length}`}</button>`] : [])])}
      ${g.past.length ? `<h2>Past</h2>${g.past.filter(j => allPast || !older.includes(j)).map(jobGroup).join('')}` : ''}
      ${older.length ? `<div class="group"><button class="line tint" data-act="past-all">${allPast ? 'Show Less' : `Show All ${g.past.length}`}</button></div>` : ''}`;
  },
  clients() {
    if (!S.clients.length) return empty('No Clients', 'Save skin type, allergies and past looks here.', 'client', 'Add Client');
    return `<div class="group">${[...S.clients].sort(byName).map(c => {
      const reach = contact(c.phone, c.name, true), open = `data-act="client" data-id="${esc(c.id)}"`;
      const about = `<span class="name">${esc(c.name)}</span>${c.skin ? `<span class="sub aside">${esc(c.skin)}</span>` : ''}${allergy(c)}`;
      return reach ? `<div class="line"><button class="grow" ${open}>${about}</button>${reach}</div>`
        : `<button class="line" ${open}><span class="grow">${about}</span>${icon('chevron')}</button>`;
    }).join('')}</div>`;
  },
  money() {
    const t = monthTotals(S.jobs, month);
    const line = (name, n, cls = '') => `<div class="line"><span class="grow">${name}</span><span class="trail ${cls}">${money(n)}</span></div>`;
    const jobs = splitJobs(S.jobs.filter(j => j.date.startsWith(month)), '').upcoming;
    return `<div class="group"><label class="line"><span>Month</span><input type="month" id="month" value="${month}">${icon('calendar')}</label></div>
      <div class="group">${line('Collected', t.collected)}${line('Expenses', t.spent)}${line('Profit', t.profit, 'total')}${line('Still Unpaid', t.unpaid)}</div>
      ${jobs.length ? `<h2>Jobs This Month</h2><div class="group">${jobs.map(j => `<button class="line" data-act="job-view" data-id="${esc(j.id)}">
        <span class="grow"><span class="name">${esc(bookedAs(j, client(j.clientId).name))}</span>
          <span class="sub">${headCount(j)}${j.address ? `, ${esc(j.address)}` : ''}</span>
          <span class="sub ${balance(j) ? 'due' : ''}">${balance(j) ? `Unpaid ${money(balance(j))}` : 'Fully paid'}</span></span>
        <span class="trail">${money(j.price)}<br>${esc(day(j.date))}</span>${icon('chevron')}</button>`).join('')}</div>` : ''}`;
  },
  kit() {
    const next = nextJob();
    const card = next ? `<h2>Next Job</h2><div class="group"><button class="line" data-act="job" data-id="${esc(next.id)}">
        <span class="grow"><span class="name">${esc(bookedAs(next, client(next.clientId).name))}</span>
          ${next.service ? `<span class="sub aside">${esc(next.service)}</span>` : ''}
          <span class="sub">${esc(when(`${next.date}T${next.time}`))}</span>
          ${allergy({ allergies: allergiesIn(next, S.clients) })}</span>${icon('chevron')}</button></div>` : '';
    if (!S.kit.length) return card + empty('Empty Kit', 'Make a packing list for your next job.', 'kit-add', 'Add Item');
    return `${card}<h2>${S.kit.every(k => packed(k, S.jobs)) ? 'All Packed' : 'To Pack'}</h2><div class="group">${S.kit.map(k => `<div class="line">
        ${kitEditing ? `<button class="remove" data-act="kit-delete" data-id="${esc(k.id)}" aria-label="Remove ${esc(k.name)}">${icon('minus')}</button>` : ''}
        <label class="check"><input type="checkbox" data-kit="${esc(k.id)}" ${packed(k, S.jobs) ? 'checked' : ''}>${esc(k.name)}</label></div>`).join('')}</div>
      ${S.kit.some(k => packed(k, S.jobs)) ? '<div class="group"><button class="line tint" data-act="kit-reset">Uncheck All</button></div>' : ''}`;
  },
  settings() {
    const t = readTheme(), color = t.color ?? 'berry';
    const row = (act, id, name, on, art, cls = '') => `<button class="line" data-act="${act}" data-id="${id}" aria-pressed="${on}">
      <span class="art ${cls}">${icon(art)}</span><span class="grow">${name}</span>${on ? `<span class="tick">${icon('tick')}</span>` : ''}</button>`;
    return `<h2>Name</h2><div class="group"><label class="line"><span class="art">${icon('person')}</span>
        <input id="my-name" aria-label="Name" value="${esc(myName())}" placeholder="Enter your name" maxlength="60" autocomplete="name" autocapitalize="words" enterkeyhint="done"></label></div>
      <h2>Appearance</h2><div class="group">
        ${row('look', '', 'System', !t.look, 'half')}${row('look', 'light', 'Light', t.look === 'light', 'sun')}${row('look', 'dark', 'Dark', t.look === 'dark', 'moon')}</div>
      <h2>Main Color</h2><div class="group">
        ${row('color', 'berry', 'Berry', color === 'berry', 'lipstick', 'berry')}${row('color', 'aqua', 'Aqua Splash', color === 'aqua', 'drop', 'aqua')}${row('color', 'custom', 'Custom Color', color === 'custom', 'palette')}
        <label class="line"><span class="grow">Accent Color</span><input type="color" id="accent" value="${esc(t.custom ?? CUSTOM)}"></label></div>
      <p class="note">Your color adjusts for contrast in Light and Dark Mode.</p>
      ${PUSH_URL ? `<h2>Notifications</h2>
      <div class="group"><label class="line"><span class="grow">Reminders and Jobs</span><input type="checkbox" role="switch" id="push" ${pushOn() ? 'checked' : ''}></label></div>
      <p class="note">Alerts you when a reminder is due, 1 hour before each job, at 8 PM if your kit is not packed for tomorrow, and after a job until you tap Done or Mark Paid. Works even when this app is closed. They can show client names and balances on the Lock Screen. Only the times leave this phone.</p>` : ''}
      <h2>Reminders</h2>
      <div class="group"><button class="line" data-act="reminders"><span class="grow">${reminders().length ? 'See Reminders' : 'Add a Reminder'}</span>${reminders().length ? `<span class="trail">${reminders().length}</span>` : ''}${icon('chevron')}</button></div>
      ${PUSH_URL ? `<h2>Ask Glam Book</h2>
      <div class="group"><label class="line"><span class="grow">Online Chat</span><input type="checkbox" role="switch" id="chat" ${chatOn() ? 'checked' : ''}></label></div>
      <p class="note">${CHAT_NOTE} Questions about your jobs, clients and money are answered on this phone.</p>` : ''}
      <h2>Directions</h2><div class="group">
        ${row('drive', 'apple', 'Apple Maps', driveApp() !== 'waze', 'locate')}${row('drive', 'waze', 'Waze', driveApp() === 'waze', 'car')}</div>
      <p class="note">Coffee stops start the drive by themselves. So do job addresses in Apple Maps. Waze shows a typed job address first, so check it and tap Go. One picked from the list starts right away. Waze must be installed. To suggest places, what you type in Address goes to Photon, a free map search.</p>
      <h2>Haptics</h2>
      <div class="group"><label class="line"><span class="grow">Haptic Feedback</span><input type="checkbox" role="switch" id="haptics" ${hapticsOn() ? 'checked' : ''}></label></div>
      <p class="note">A light tap you can feel when you press a button. Needs iOS 18 or later, with System Haptics on in iPhone Settings.</p>
      <h2>Backup</h2>
      <div class="group"><button class="line tint" data-act="backup">Save Backup</button><button class="line tint" data-act="restore">Restore Backup</button></div>
      <p class="note">${localStorage.getItem('glam-backup') ? `Last backup: ${day(localStorage.getItem('glam-backup'))}.` : 'No backup yet.'} Your clients, jobs and notes are stored only on this phone. Save a backup often. The file contains client details, so keep it private.</p>
      <h2>Help</h2>
      <div class="group"><button class="line tint" data-act="tour">Take the Tour</button>
        <a class="line" href="mailto:${CONTACT}"><span class="grow"><span class="name">Contact</span><span class="sub contact">${CONTACT}</span></span></a></div>
      <p class="note">The tour shows what each part of the app does, with example data. Your own data is not changed.</p>`;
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

// Reminders due and jobs waiting for an answer: the dot on the Home tab, and the red number on the app icon (sw.js sets it while the app is closed).
function showDue() {
  const due = S.notes.filter(isDue).length + lateJobs().length;
  $('nav [data-tab=jobs]').classList.toggle('dot', due > 0);
  if (!touring) navigator.setAppBadge?.(due).catch(() => {}); // refused until notifications are allowed
}
function render() {
  if (!S.kit.length) kitEditing = false;
  $('#title').textContent = $('#bar-title').textContent = titles[tab];
  $('#date').hidden = tab !== 'jobs';
  $('#install').hidden = touring || navigator.standalone !== false || !['jobs', 'clients', 'settings'].includes(tab);
  $('#date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('#tools').innerHTML = tools[tab]();
  $('#view').innerHTML = screens[tab]();
  document.querySelectorAll('.week i').forEach(bar => { bar.style.height = `calc((100% - 1.5em) * ${bar.dataset.size})`; }); // the page's security rule bans style in markup
  $('#coffee').innerHTML = `${icon('cup')}${coffees()}`;
  $('#coffee').setAttribute('aria-label', `Find coffee. ${coffees()} today`);
  $('#coffee-count').textContent = coffees();
  $('#composer').hidden = !['jobs', 'clients'].includes(tab);
  showDue();
  document.querySelectorAll('nav button').forEach(b =>
    b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

// A page's parts rise into place one after another, and the tapped icon moves: the gear turns, the others hop.
// Only on a tap, never on a redraw, so ticking an item does not replay it. Only transform and opacity, to stay smooth.
function arrive(button, changed) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  button.querySelector('svg').animate({ transform: tab === 'settings' ? ['none', 'rotate(120deg)'] : ['none', 'translateY(-5px) scale(1.14)', 'translateY(1px) scale(.97)', 'none'] },
    { duration: 450, easing: 'cubic-bezier(.3, .7, .3, 1)' });
  // Safari can resize while the tour opens and measure a target mid-animation.
  if (changed && !touring) rise([$('#title'), $('#date'), ...$('#view').querySelectorAll(':scope > :not(.widgets), .widgets > *')]);
}
function rise(parts, wait = 0) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...parts].slice(0, 14).forEach((el, i) =>
    el.animate({ opacity: [0, 1], transform: ['translateY(16px)', 'none'] }, { duration: 380, delay: wait + i * 28, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'backwards' }));
}
// Text just written arrives word by word, each one sharpening out of a blur.
function stream(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const text = el.textContent, words = text.split(/(\s+)/).map((part, i) => {
    if (i % 2) return part; // the space between two words
    const s = document.createElement('span');
    s.className = 'word';
    s.textContent = part;
    return s;
  });
  el.replaceChildren(...words);
  const spans = [...el.children], step = Math.min(90, 1500 / spans.length); // a long note takes no longer than 2 seconds
  const all = spans.map((s, i) => s.animate({ opacity: [0, 1], filter: ['blur(8px)', 'blur(0)'], transform: ['translateY(4px)', 'none'] },
    { duration: 450, delay: i * step, easing: 'ease-out', fill: 'backwards' }).finished);
  Promise.allSettled(all).then(() => { el.textContent = text; });
}

// Pulling a page down past its top opens a blossom. Letting go of a full pull scatters small ones.
// It only watches the finger, so scrolling stays the phone's own.
let pullFrom = null, pulled = 0;
const pullAt = () => ({ opacity: Math.min(1, pulled * 1.4), transform: `translateY(${pulled * 22}px) rotate(${pulled * 216}deg) scale(${.3 + pulled * .7})` });
addEventListener('touchmove', e => {
  if (e.touches.length > 1 || document.querySelector('dialog[open], .welcome, .onboarding') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const y = e.touches[0].clientY;
  if (pullFrom === null || scrollY > 0) pullFrom = y; // counts from where the page reaches its top
  pulled = Math.max(0, Math.min(1, (y - pullFrom) / 130));
  Object.assign($('#pull').style, pullAt());
}, { passive: true });
const letGo = () => {
  pullFrom = null;
  if (!pulled) return;
  const flower = $('#pull'), from = pullAt(), full = pulled === 1;
  pulled = 0;
  flower.removeAttribute('style');
  flower.animate([from, { opacity: 0, transform: full ? 'translateY(22px) rotate(300deg) scale(1.5)' : 'none' }], { duration: 350, easing: 'ease-out' });
  if (full) [-120, -75, -30, 25, 70, 115].forEach((x, i) => {
    const small = flower.cloneNode(true);
    small.removeAttribute('id');
    small.classList.add('petal');
    flower.after(small);
    small.animate([
      { opacity: 1, transform: 'translateY(22px) scale(.5)' },
      { opacity: 1, transform: `translate(${x * .8}px, ${20 + i % 3 * 16}px) rotate(${x}deg) scale(.5)`, offset: .3, easing: 'ease-in' },
      { opacity: 0, transform: `translate(${x * 1.2}px, ${230 + i % 3 * 50}px) rotate(${x * 3}deg) scale(.4)` },
    ], { duration: 1300 + i % 3 * 200, easing: 'ease-out' }).finished.finally(() => small.remove());
  });
};
addEventListener('touchend', letGo);
addEventListener('touchcancel', letGo);

// The small bar title appears once the large title scrolls under the bar.
new IntersectionObserver(([e]) => $('#bar').classList.toggle('scrolled', !e.isIntersecting), { rootMargin: '-60px 0px 0px' })
  .observe($('#title'));

// --- forms ---
let onSave, photos;
function openForm(title, body, save, deleteAct, id) {
  onSave = save;
  delete $('#form').dataset.dated;
  $('#form').innerHTML = `<div class="sheet-bar">
      <button type="button" class="glass" data-act="close">Cancel</button>
      <h2 id="sheet-title">${title}</h2>
      <button class="glass save">Save</button></div>${body}
    ${id ? `<div class="group"><button type="button" class="line center red" data-act="${deleteAct}" data-id="${esc(id)}">Delete</button></div>` : ''}`;
  $('#sheet').showModal();
  $('#sheet').scrollTop = 0;
}
const field = (label, name, value = '', attrs = '') =>
  `<label class="line"><span>${label}</span><input name="${name}" value="${esc(value)}" ${attrs}>${attrs.includes('"date"') ? icon('calendar') : attrs.includes('"time"') ? icon('clock') : ''}</label>`;
const NUM = 'type="number" inputmode="decimal" min="0" step="any" placeholder="0"';
const phoneField = phone => `${field('Phone', 'phone', phone, 'type="tel" placeholder="Optional"')}<div class="line pills" id="reach">${contact(phone)}</div>`;
const expenseRow = (e = {}) => `<div class="line expense">
  <input name="what" aria-label="Expense" placeholder="Gas, lashes" value="${esc(e.what)}">
  <input name="amount" aria-label="Amount" value="${esc(e.amount)}" ${NUM}></div>`;

// Someone he knows something about gets a row in the form. The rest are only counted, and `unknown` holds their ids.
let unknown;
const isKnown = p => p.name || p.price || p.look || p.allergies;
const personRow = ({ id, ...p }) => {
  return `<div class="line person" data-person="${esc(id)}"><button type="button" class="remove" data-act="person-delete" data-id="${esc(id)}" aria-label="Remove ${esc(p.name || 'person')}">${icon('minus')}</button>
    <div class="grow"><input type="hidden" name="pId" value="${esc(id)}">
      <input name="pName" aria-label="Name" placeholder="Name (optional)" value="${esc(p.name)}">
      <input name="pPrice" aria-label="Price" value="${esc(p.price || '')}" ${NUM.replace('placeholder="0"', 'placeholder="Price"')}>
      <input name="pLook" aria-label="Look" placeholder="Look" value="${esc(p.look)}">
      <input name="pAllergies" aria-label="Allergies" placeholder="Allergies" value="${esc(p.allergies)}"></div></div>`;
};
const ownPrice = j => j && Number((j.price - (j.people ?? []).reduce((sum, p) => sum + p.price, 0)).toFixed(2)); // a job's price is for everyone in it
const showTotal = () => {
  const form = new FormData($('#form')), group = form.getAll('pPrice'), count = 1 + group.length + unknown.length;
  $('#people-count').textContent = count;
  $('#form [data-act=people-less]').disabled = count === 1;
  $('#total').hidden = count === 1;
  $('#total .trail').textContent = money([form.get('price'), ...group].reduce((sum, n) => sum + Number(n), 0));
};

// --- address suggestions: his own earlier addresses, then Photon's free map search ---
let place, places, placeTimer; // `place` is the spot he picked, saved with the job for Directions
function showPlaces(tip = '') {
  if (place) tip = place.exact ? 'Pinned on the map.' : 'Pinned to the area, not the exact house.';
  $('#places').innerHTML = places.map((p, i) => `<button type="button" class="line" data-act="place" data-id="${i}"><span class="grow"><span>${esc(p.title)}</span>${p.rest ? `<span class="sub">${esc(p.rest)}</span>` : ''}</span></button>`).join('')
    + (tip ? `<p class="line sub" role="status">${tip}</p>` : '');
}
function findPlaces(input) {
  clearTimeout(placeTimer);
  const typed = input.value.trim(), text = typed.toLowerCase();
  // Adding a house number or a landmark to a picked address keeps its spot.
  if (place && input.value.includes(place.name)) return;
  place = undefined;
  const used = new Map(S.jobs.filter(j => text.length > 1 && j.address.toLowerCase().includes(text)).map(j => [j.address, j]));
  places = [...used.values()].slice(0, 2).map(j => ({ title: j.address, rest: 'Used before', place: j.place }));
  showPlaces();
  if (typed.length < 3) return;
  placeTimer = setTimeout(async () => {
    const own = places;
    let found;
    try {
      // The Philippines only, Manila side first.
      const r = await fetch(`https://photon.komoot.io/api/?limit=8&lat=14.6&lon=121&bbox=116.9,4.5,126.7,21.2&q=${encodeURIComponent(typed)}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return;
      found = readPlaces(await r.json(), typed);
    } catch { return; } // offline or busy: what he typed still works
    if (!input.isConnected || input.value.trim() !== typed || places !== own) return;
    places = [...own, ...found.filter(p => !used.has(p.place.name))];
    showPlaces(found.length ? 'Places © OpenStreetMap, found by Photon.' : 'Not found on the map. Directions will search for what you typed.');
  }, 400);
}

const headCount = j => { const n = faces(j).length; return `${n} ${n === 1 ? 'person' : 'people'}`; };
// Money opens this instead of the form: the whole job at a glance, nothing to change by accident.
function jobView(j) {
  const c = client(j.clientId), pills = contact(c.phone, c.name) + directions(j) + (balance(j) ? `<button type="button" data-act="paid" data-id="${esc(j.id)}">Mark Paid</button>` : '');
  const row = (name, value, cls = '') => (value ? `<div class="line"><span>${name}</span><span class="grow trail ${cls}">${value}</span></div>` : '');
  openForm('Job', `<div class="group">${row('Client', esc(c.name))}
      ${row('How Many', headCount(j) + (j.people?.some(p => p.name) ? `<br>${esc(withWhom(j))}` : ''))}
      ${row('Date', esc(when(`${j.date}T${j.time}`)))}${row('Service', esc(j.service))}${row('Address', esc(j.address) || 'None')}</div>
    <div class="group">${row('Payment', balance(j) ? 'Unpaid' : 'Fully Paid', balance(j) ? 'red' : 'total')}${row('Price', money(j.price))}${row('Collected', money(collected(j)))}
      ${row('Still Unpaid', money(balance(j)))}${row('Expenses', money(spent(j)) + j.expenses.map(e => `<br>${esc(e.what) || 'Other'} ${money(e.amount)}`).join(''))}</div>
    ${pills && `<div class="group"><div class="line pills">${pills}</div></div>`}`,
  () => () => jobForm(j)); // the button on the right opens the form
  $('#form [data-act=close]').textContent = 'Done';
  $('#form .save').textContent = 'Edit';
}

function jobForm(j) {
  place = j?.place;
  places = [];
  unknown = (j?.people ?? []).filter(p => !isKnown(p)).map(p => p.id);
  const options = [...S.clients].sort(byName)
    .map(c => `<option value="${esc(c.id)}" ${c.id === j?.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  openForm(j ? 'Edit Job' : 'New Job', `
    <div class="group">
      ${options ? `<label class="line"><span>Client</span><select name="clientId"><option value="">New Client</option>${options}</select></label>` : ''}
      <label class="line" id="new-client" ${j ? 'hidden' : ''}><span>Client Name</span><input name="newClient" placeholder="Required"></label>
      ${phoneField(client(j?.clientId)?.phone)}
    </div>
    <div class="group">${field('Date', 'date', j?.date ?? today(), 'type="date" required')}${field('Time', 'time', j?.time ?? '', 'type="time" required')}
      <label class="line"><span>Ask If Done</span><select name="ask">${[1, 2, 3, 4, 5, 6, 8, 10, 12, 0].map(h => `<option value="${h}" ${h === (j?.ask ?? ASK_AFTER) ? 'selected' : ''}>${h ? `${h} ${h === 1 ? 'hour' : 'hours'} after` : 'Never'}</option>`).join('')}</select></label>
      ${field('Service', 'service', j?.service, 'placeholder="Bridal makeup"')}${field('Address', 'address', j?.address, 'placeholder="Optional" autocomplete="off"')}<div id="places"></div></div>
    <h2>People</h2>
    <div class="group"><div class="line"><span class="grow">How Many</span><span class="stepper">
        <button type="button" data-act="people-less" aria-label="One person less">${icon('minus')}</button><output id="people-count" aria-label="People"></output>
        <button type="button" data-act="people-more" aria-label="One person more">${icon('plus')}</button></span></div>
      <div id="people">${(j?.people ?? []).filter(isKnown).map(personRow).join('')}</div>
      <button type="button" class="line tint" data-act="person-add">Add Details (Optional)</button></div>
    <div class="group">${field('Price', 'price', ownPrice(j), NUM + ' required')}
      <div class="line" id="total" hidden><span class="grow">Total for Everyone</span><span class="trail total"></span></div>${field('Deposit', 'deposit', j?.deposit, NUM)}
      <label class="line"><span class="grow">Fully Paid</span><input type="checkbox" role="switch" name="paid" ${j?.paid ? 'checked' : ''}></label></div>
    <h2>Expenses</h2>
    <div class="group"><div id="expenses">${(j?.expenses.length ? j.expenses : [{}]).map(expenseRow).join('')}</div>
      <button type="button" class="line tint" data-act="expense-add">Add Expense</button></div>`,
  f => {
    const name = f.get('newClient').trim();
    const picked = f.get('clientId');
    const clientId = picked || crypto.randomUUID();
    if (!picked && !name) return void say('Pick a client or type a new client name.');
    const [names, prices, looks, reactions] = ['pName', 'pPrice', 'pLook', 'pAllergies'].map(k => f.getAll(k).map(v => v.trim()));
    const sameDay = j?.date === f.get('date'); // a booking moved to another day starts with no one done
    const people = [...f.getAll('pId'), ...unknown].map((id, i) => ({ id, name: names[i] ?? '', price: Number(prices[i] ?? 0), look: looks[i] ?? '', allergies: reactions[i] ?? '', done: Boolean(sameDay && j.people?.find(p => p.id === id)?.done) }));
    const price = Number((Number(f.get('price')) + people.reduce((sum, p) => sum + p.price, 0)).toFixed(2)), deposit = Number(f.get('deposit'));
    if (deposit > price) return void say('The deposit is higher than the price.');
    const amounts = f.getAll('amount');
    const expenses = f.getAll('what').map((what, i) => ({ what: what.trim(), amount: Number(amounts[i]) }))
      .filter(e => e.what || e.amount);
    return write(store => {
      // The number belongs to the client, so every job of theirs shows the same one.
      const phone = f.get('phone').trim(), old = client(picked);
      if (!picked) store('clients').put({ id: clientId, name, phone, photos: [] });
      else if (phone !== (old.phone ?? '')) store('clients').put({ ...old, phone });
      store('jobs').put({
        id: j?.id ?? crypto.randomUUID(), clientId, date: f.get('date'), time: f.get('time'),
        service: f.get('service').trim(), address: f.get('address').trim(), price, deposit, paid: f.has('paid'), expenses, people, mainDone: Boolean(sameDay && j.mainDone), done: Boolean(sameDay && j.done), ask: Number(f.get('ask')), place,
      });
    });
  }, 'job-delete', j?.id);
  showPlaces();
  showTotal();
}

function clientForm(c) {
  photos = [...(c?.photos ?? [])];
  openForm(c ? 'Edit Client' : 'New Client', `
    <div class="group">${field('Name', 'name', c?.name, 'required placeholder="Required"')}
      ${phoneField(c?.phone)}</div>
    <div class="group">${field('Skin', 'skin', c?.skin, 'placeholder="Tone and type"')}
      ${field('Allergies', 'allergies', c?.allergies, 'placeholder="None"')}
      <label class="line stack"><span>Past Looks and Notes</span><textarea name="looks" rows="3">${esc(c?.looks)}</textarea></label></div>
    <h2>Notes and Reminders</h2>
    <div class="group">${S.notes.filter(n => c && n.clientId === c.id).map(n => `<div class="line"><span class="grow"><span>${esc(n.text)}</span>${n.at ? `<span class="sub">${esc([when(n.at), REPEATS[n.repeat]].filter(Boolean).join(', '))}</span>` : ''}</span></div>`).join('')}
      <label class="line stack"><span>Add a Note</span><input name="newNote" class="left" maxlength="1000" placeholder="Remind me Friday to send the invoice"></label>
      ${field('Date', 'noteDate', '', 'type="date"')}${field('Time', 'noteTime', '', 'type="time"')}${repeatField('noteRepeat')}</div>
    <p class="note">Add a date to get a reminder. It fills in by itself when the note mentions a day or time.</p>
    <h2>Photos</h2>
    <div class="group"><label class="line tint file"><span>Add Photos</span><input type="file" id="photo-files" accept="image/*" multiple></label></div>
    <div class="photos" id="photos"></div>`,
  async f => {
    const name = f.get('name').trim();
    if (!name) return void say('Type a name.');
    const id = c?.id ?? crypto.randomUUID();
    const raw = f.get('newNote').trim(), date = f.get('noteDate'), time = f.get('noteTime'), repeat = f.get('noteRepeat');
    if (!raw && (date || time || repeat)) return void say('Write the note for this date.');
    if ((time || repeat) && !date) return void say('Pick a date too.');
    const read = raw && readNote(raw);
    const note = raw && { ...read, clientId: id, at: date ? `${date}T${time || '09:00'}` : '', repeat, day: monthDay(read, date) };
    if (note && !date) note.text = raw; // he removed the date, so keep the words it was read from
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
    `<div><button type="button" class="look" data-act="photo" data-id="${i}" aria-expanded="false" aria-label="Look ${i + 1}, full size"><img src="${esc(p)}" alt=""></button><button type="button" class="remove" data-act="photo-delete" data-id="${i}" aria-label="Remove photo ${i + 1}">${icon('minus')}</button></div>`).join('');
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
  const { text: body, at, clientId, repeat = '', day } = parsed(text);
  return { id: crypto.randomUUID(), text: body, at, clientId, repeat, day, created: Date.now() };
}
// The 31st stays the 31st when a shorter month moved the date, until he picks another date.
const monthDay = (n, date) => (/month|year/.test(n.repeat) && date === n.at.slice(0, 10) && n.day) || Number(date.slice(8));
const repeatField = (name, value = '') => `<label class="line"><span>Repeat</span><select name="${name}">${Object.entries({ '': 'Never', ...REPEATS })
  .map(([id, label]) => `<option value="${id}" ${id === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;

function noteSaved(n) {
  if (n.at) say(`Set for ${when(n.at)}${n.repeat ? `, ${REPEATS[n.repeat].toLowerCase()}` : ''}`, 'Add to Calendar', () => toCalendar(n));
  else say(n.clientId ? `Note saved for ${client(n.clientId)?.name}` : 'Note saved');
}

// Shows how the text was understood before anything is saved.
function hint() {
  const text = $('#note-text').value.trim(), h = $('#composer-hint');
  $('#note-send').disabled = !text;
  if (text) $('#toast').hidden = true;
  const n = text && parsed(text);
  h.textContent = !n ? '' : isAsk(text, S.clients) ? 'Ask Glam Book' : [
    n.at ? `Reminder: ${when(n.at)}` : n.asked ? 'Add a time, like “tomorrow 3pm”' : '',
    n.at ? REPEATS[n.repeat]?.toLowerCase() ?? (n.repeats ? 'once only' : '') : '',
    client(n.clientId)?.name ?? '',
  ].filter(Boolean).join(', ');
  h.hidden = !h.textContent;
}

// `heard`: the words just typed, when this checks a new reminder before it is saved.
function noteForm(n, heard) {
  const newReminder = n.id == null;
  const title = newReminder ? 'Add Reminder' : heard ? 'Review Reminder' : n.at ? 'Edit Reminder' : 'Edit Note';
  const required = newReminder ? ' required' : '';
  const options = [...S.clients].sort(byName).map(c => `<option value="${esc(c.id)}" ${c.id === n.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  openForm(title, `
    ${heard ? `<p class="heard">${esc(heard)}</p>` : ''}
    <div class="group"><label class="line stack"><span>${newReminder || heard ? 'Task' : 'Note'}</span><textarea name="text" rows="3" required>${esc(n.text)}</textarea></label></div>
    <div class="group"><label class="line"><span>Client</span><select name="noteClient"><option value="">None</option>${options}</select></label>
      ${field('Date', 'date', n.at.slice(0, 10), 'type="date"' + required)}${field('Time', 'time', n.at.slice(11), 'type="time"' + required)}${repeatField('repeat', n.repeat)}</div>
    ${heard ? `<p class="note">${!n.at ? 'Pick a date to get a reminder.' : parsed(heard).more ? 'This repeats on one day only. Add another reminder for each other day.'
      : parsed(heard).repeats && !n.repeat ? 'This reminds you once. To repeat it, pick how often under Repeat.' : ''}</p>`
      : n.at ? `<div class="group"><button type="button" class="line tint" data-act="calendar" data-id="${esc(n.id)}">Add to Calendar</button></div>
      <p class="note">Calendar alerts you even when this app is closed.</p>` : ''}`,
  async f => {
    const text = f.get('text').trim(), date = f.get('date'), time = f.get('time'), repeat = f.get('repeat');
    if (!text) return void say('Write something first.');
    if ((time || repeat) && !date) return void say('Pick a date too.');
    const note = { ...n, id: n.id ?? crypto.randomUUID(), text, clientId: f.get('noteClient'), at: date ? `${date}T${time || '09:00'}` : '', repeat, day: monthDay(n, date) };
    if (!await write(s => s('notes').put(note))) return false;
    if (newReminder) return () => noteSaved(note);
    return heard ? () => noteAdded(note) : true;
  }, 'note-delete', !heard && n.id);
  if (!heard) return;
  stream($('.heard'));
  rise($('#form').querySelectorAll('.group, .note'), 350);
}

const toCalendar = n => shareFile(new File([calendarFile(n, client(n.clientId)?.name)], 'reminder.ics', { type: 'text/calendar' }));

// While the app is open, mention each reminder once as it comes due. No sound, no pop-up.
const told = new Set();
function checkDue(quiet) {
  if (touring) return;
  S.notes = S.notes.map(n => latestAt(n));
  const fresh = S.notes.filter(n => isDue(n) && !told.has(n.id + n.at)), asked = lateJobs().filter(j => !told.has(j.id + askAt(j)));
  fresh.forEach(n => told.add(n.id + n.at));
  asked.forEach(j => told.add(j.id + askAt(j)));
  syncPush();
  if (quiet || !(fresh.length + asked.length)) return;
  if (tab === 'jobs') render(); else showDue();
  say(fresh.length ? `Due now: ${fresh.map(n => n.text).join(', ')}` : `Is ${asked.map(j => bookedAs(j, client(j.clientId).name)).join(', ')} done?`);
}

// --- notifications: the sender (push/worker.js) gets the due times and nothing else ---
const pushOn = () => localStorage.getItem('glam-push') === 'on';
let pushSent = '', pushBusy = false;
const sendTimes = async (endpoint, times) => {
  const r = await fetch(PUSH_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint, times }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Sender answered ${r.status}`);
};
const dueTimes = () => [...new Set(alerts(S).map(a => a.at))].filter(t => t > Date.now()).sort((a, b) => a - b).slice(0, 500);
// Runs after every change and every 15 seconds, so a change made offline goes out later.
async function syncPush() {
  if (!PUSH_URL || !pushOn() || pushBusy || touring) return;
  const times = dueTimes();
  if (pushSent === String(times)) return;
  pushBusy = true;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!sub) { // turned off in iPhone Settings
      localStorage.removeItem('glam-push');
      if (tab === 'settings') render();
      say('Alerts have stopped. Turn them on again.', 'Settings', () => $('nav [data-tab=settings]').click());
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
    await sendTimes(sub.endpoint, dueTimes());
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
let map, pins, cafes = [], cafeRun = 0, from, routeRun = 0, routeAt = 0, road;
const distance = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
// A pin taller than it is wide points at the place with its tip. A square one sits centered on it.
const pin = (name, cls, width, height = width) => L.divIcon({ html: name ? icon(name) : '', className: cls, iconSize: [width, height], iconAnchor: [width / 2, height > width ? height : height / 2] });
// Public on purpose: the free map and route servers require a visible contact email.
const CONTACT = 'alexishajiecaman@gmail.com';
const TRY_AGAIN = '<button class="line center tint" data-act="cafe">Try Again</button>';
const cafeStatus = (text, button) => {
  $('#cafe-list').innerHTML = `<p class="cafe-status" role="status">${text}</p>${button ? `<div class="group">${button}</div>` : ''}`;
};

async function searchCafes(here, radius) {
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
  return nearestCafes(body.elements, here);
}
// Looks farther out until there are five to choose from. He drives, so 30 km is still useful.
async function findCafes(here, stale) {
  let found = [];
  for (const radius of [1000, 5000, 15000, 30000]) {
    try {
      found = await searchCafes(here, radius);
    } catch (e) {
      if (!found.length) throw e; // a wider search failed, so show the few already found
      break;
    }
    if (found.length >= 5 || stale()) break;
    if (radius === 5000) cafeStatus('Few shops close by. Looking farther out…');
  }
  return found;
}

async function openCafe() {
  const run = ++cafeRun;
  routeRun++; // a route still loading belongs to the old list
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
      : 'Cannot find your location. Go near a window or outside.', TRY_AGAIN);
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
    from = here;
    map.invalidateSize();
    map.setView([here.lat, here.lon], 16);
    pins.clearLayers();
    L.marker([here.lat, here.lon], { icon: pin('', 'me', 20), interactive: false, keyboard: false }).addTo(pins);
    const found = (await findCafes(here, stale)).slice(0, 40);
    if (stale()) return;
    cafes = found;
  } catch {
    if (!stale()) cafeStatus('Cannot load coffee shops. The map service may be busy, or you may be offline.', TRY_AGAIN);
    return;
  }
  if (!cafes.length) return cafeStatus('No coffee shops on this map within 30 km. Apple Maps may list more.', '<a class="line center tint" target="_blank" rel="noopener" href="https://maps.apple.com/?q=coffee">Search Apple Maps</a>');
  cafes.forEach((c, i) => {
    c.marker = L.marker([c.lat, c.lon], { icon: pin('cup', 'pin', 36, 42), title: c.name, alt: c.name }).on('click', () => pickCafe(i)).addTo(pins);
  });
  $('#cafe-list').innerHTML = `<div class="group">${cafes.map((c, i) => `<div class="line" id="cafe-${i}">
      <button class="grow" data-act="cafe-pick" data-id="${i}"><span class="name">${esc(c.name)}</span>
        <span class="sub">${distance(c.meters)}${c.address ? `, ${esc(c.address)}` : ''}</span>
        ${c.hours ? `<span class="sub aside">Hours: ${esc(c.hours)}</span>` : ''}<span class="sub route" aria-live="polite"></span></button>
      <a class="go" target="_blank" rel="noopener" aria-label="Directions to ${esc(c.name)}" href="${driveLink(c, driveApp())}">Go</a></div>`).join('')}</div>
    <p class="note">Tap a shop to see the road there. Shops, hours and roads come from OpenStreetMap and may be out of date. <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/fixthemap">Report a map error</a>. Contact: <a href="mailto:${CONTACT}">${CONTACT}</a>. Your location goes to OpenStreetMap services to load this map and its routes. Client details are never sent.</p>`;
  map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...cafes.slice(0, 5).map(c => [c.lat, c.lon])]), { padding: [48, 48], maxZoom: 17 });
}

function pickCafe(i) {
  cafes.forEach((c, n) => {
    c.marker.getElement()?.classList.toggle('picked', n === i);
    c.marker.setZIndexOffset(n === i ? 1000 : 0);
    $(`#cafe-${n}`).classList.toggle('picked', n === i);
  });
  map.panTo([cafes[i].lat, cafes[i].lon]);
  $(`#cafe-${i}`).scrollIntoView({ block: 'nearest' });
  showRoute(i);
}

// Draws the road to a shop. Only a preview: Go opens the app that guides him.
// shortcut: a free shared server that allows one request a second and no heavy use, switch to a paid one if this goes beyond a few people
async function showRoute(i) {
  const c = cafes[i], run = ++routeRun, say = text => { $(`#cafe-${i} .route`).textContent = text; };
  road?.remove();
  cafes.forEach((other, n) => { $(`#cafe-${n} .route`).textContent = other.route?.text ?? ''; });
  try {
    if (!c.route) {
      say('Finding the road…');
      await new Promise(r => setTimeout(r, Math.max(0, routeAt + 1100 - Date.now())));
      if (run !== routeRun) return;
      routeAt = Date.now();
      const spot = p => `${p.lon.toFixed(3)},${p.lat.toFixed(3)}`; // about 100 m, as in the search
      const r = await fetch(`https://routing.openstreetmap.de/routed-car/route/v1/driving/${spot(from)};${c.lon.toFixed(5)},${c.lat.toFixed(5)}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`Route ${r.status}`);
      c.route = readRoute(await r.json());
    }
    if (run !== routeRun) return;
    say(c.route.text);
    road = L.polyline(c.route.line, { className: 'road', interactive: false }).addTo(pins);
    map.fitBounds(road.getBounds(), { padding: [48, 48], maxZoom: 17 });
    $(`#cafe-${i}`).scrollIntoView({ block: 'nearest' });
  } catch {
    if (run === routeRun) say('Cannot show the road now. Go still works.');
  }
}

// --- first-time tour: the real pages with example data, one part at a time. Nothing here is ever saved ---
const EXAMPLE_NOTE = 'Remind me to call Ana tomorrow at 3pm';
const TOUR = [
  ['jobs', '.today', 'Your day at a glance', 'See what is done, overdue, due today and coming up.'],
  ['jobs', '#tools .add', 'Add a booking', 'Tap + for a new job: client, date, address and price. For a group, set how many people.'],
  ['jobs', '.group:has(.pills)', 'Each job', 'Allergies show in red. Directions starts the drive, and Mark Paid clears the balance.'],
  ['jobs', '#composer', 'Notes and reminders', 'Write it like you say it. The app finds the day, the time and the client.'],
  ['jobs', '#coffee', 'Coffee nearby', 'Tap the cup for a map of coffee shops near you, and to count your cups today.'],
  ['clients', '#view .group', 'Clients', 'Keep skin type, allergies, past looks and photos. Tap a client to open them.'],
  ['money', '#view .group + .group', 'Money', 'See what you collected, spent and earned each month, and who still owes you.'],
  ['kit', '#view .group:has([data-kit])', 'Kit', 'Tick what you pack. The list unchecks itself when the day’s last job starts.'],
  ['settings', '#view .group:has(#push)', 'Notifications', 'Turn this on for reminders, a heads-up 1 hour before each job, an 8 PM packing check, and to ask if a job is done.'],
  ['settings', '#view .group:has([data-act=backup])', 'Backup', 'Everything stays on this phone only, so save a backup often.'],
];
function exampleData() {
  const job = (id, clientId, date, time, service, price, deposit, expenses) => ({ id, clientId, date, time, service, address: '12 Rose Street', price, deposit, paid: false, expenses });
  return {
    clients: [{ id: 'a', name: 'Ana Reyes', skin: 'Medium, oily', allergies: 'Latex', photos: [] }, { id: 'b', name: 'Bea Cruz', skin: 'Fair, dry', photos: [] }],
    jobs: [job('1', 'a', today(), '14:00', 'Bridal makeup', 8000, 3000, [{ what: 'Gas', amount: 350 }]), job('2', 'b', inDays(1), '10:00', 'Graduation look', 3500, 1000, [])],
    notes: [{ id: 'n', text: 'Confirm the time with Bea', at: `${inDays(1)}T08:00`, clientId: 'b', created: 1 }],
    kit: ['Brushes', 'Foundation', 'Lashes', 'Setting spray'].map((name, i) => ({ id: name, name, done: i < 2, doneAt: Date.now() })),
    meta: [...S.meta.filter(m => m.id === 'profile'), { id: 'finished', date: today(), count: 1 }],
  };
}
let tourStep, tourTimer, draft;
const tourTarget = () => $(TOUR[tourStep][1]);
function placeTour() {
  const card = $('#tour-card'), safe = getComputedStyle($('#tour')), gap = 18, target = tourTarget();
  const first = parseFloat(safe.paddingTop), last = innerHeight - parseFloat(safe.paddingBottom) - card.offsetHeight;
  scrollTo(0, 0);
  // No room for the card under it: move the part up to the top bar.
  if ($('#view').contains(target) && target.getBoundingClientRect().bottom + gap > last) target.scrollIntoView();
  const r = target.getBoundingClientRect(), below = r.bottom + gap;
  Object.assign($('#tour-hole').style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
  card.style.top = `${Math.max(first, Math.min(below <= last ? below : r.top - gap - card.offsetHeight, last))}px`;
}
function showTour(step) {
  clearInterval(tourTimer);
  tourStep = step;
  const [page, , title, text] = TOUR[step], changed = tab !== page, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  tab = page;
  $('#note-text').value = '';
  hint();
  render();
  $('#tour-count').textContent = `${step + 1} of ${TOUR.length}, with example data`;
  $('#tour-title').textContent = title;
  $('#tour-text').textContent = text;
  $('#tour-back').hidden = !step;
  $('#tour-skip').hidden = step === TOUR.length - 1;
  $('#tour-next').textContent = step === TOUR.length - 1 ? 'Done' : 'Next';
  placeTour();
  $('#tour-title').focus({ preventScroll: true });
  if (!still) $('#tour-card').animate({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, { duration: 300, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  if (changed) arrive($(`nav [data-tab=${page}]`), true);
  if (tourTarget().id !== 'composer') return;
  let typed = still ? EXAMPLE_NOTE.length - 1 : 0;
  tourTimer = setInterval(() => {
    $('#note-text').value = EXAMPLE_NOTE.slice(0, ++typed);
    hint();
    placeTour();
    if (typed >= EXAMPLE_NOTE.length) clearInterval(tourTimer);
  }, 45);
}
function startTour() {
  if (touring) return;
  touring = true;
  draft = $('#note-text').value;
  $('#toast').hidden = true;
  kitEditing = false;
  month = today().slice(0, 7);
  S = exampleData();
  $('#tour').showModal();
  showTour(0);
}
$('#tour-next').onclick = () => (tourStep < TOUR.length - 1 ? showTour(tourStep + 1) : $('#tour').close());
$('#tour-back').onclick = () => showTour(tourStep - 1);
$('#tour-skip').onclick = () => $('#tour').close();
$('#tour').addEventListener('close', async () => {
  clearInterval(tourTimer);
  localStorage.setItem('glam-welcome', 'done');
  touring = false;
  await load();
  $('#note-text').value = draft;
  hint();
  tab = 'jobs';
  render();
  scrollTo(0, 0);
  say('Tour is in Settings if you need it again');
});
addEventListener('resize', () => { if (touring) placeTour(); });

// --- actions ---
// Deletes straight away and offers Undo, instead of asking first.
const remove = async (store, id, text = 'Deleted') => {
  const record = S[store].find(r => r.id === id);
  if (!await write(s => s(store).delete(id))) return;
  $('#sheet').close();
  say(text, 'Undo', () => write(s => s(store).put(record)));
};
// Returns true once the file was handed over, false when he closed the share sheet.
async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
// --- assistant: assistant.js works out the answer, this shows it and saves after a Yes ---
let talk, asking = false, chatLog = [], seen = new Map();
const chatOn = () => PUSH_URL && localStorage.getItem('glam-chat') === 'on';
const CHAT_NOTE = 'What you type here goes to Cloudflare’s AI when this app can’t answer it alone. Cloudflare says it does not keep it or train AI with it. Saved client names, phone numbers, addresses and allergies are swapped for labels first. A name you have not saved as a client is sent as typed.';
// Only words he typed in this chat are sent, never the lists in the app.
async function chat(text, offline, ctx) {
  const wait = document.createElement('p');
  wait.className = 'thinking';
  wait.textContent = 'Thinking…';
  $('#ask-log').append(wait);
  $('#ask-log').scrollTo(0, $('#ask-log').scrollHeight);
  const mine = seen, log = [...chatLog, { role: 'user', content: mask(text, S, mine).slice(0, 2000) }].slice(-7);
  if (log[0].role !== 'user') log.shift();
  try {
    const send = () => fetch(`${PUSH_URL}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: log }), signal: AbortSignal.timeout(25000) });
    const r = await send().catch(e => { if (e.name === 'TimeoutError') throw e; return send(); }); // a dropped connection gets one more try
    if (r.status === 429) return { ...offline, text: 'Too many messages at once. Wait a minute, then try again.' };
    if (r.status === 503) return { ...offline, text: 'The online chat has stopped for now. It may have reached its free limit for today.' };
    if (!r.ok) throw new Error(`Chat answered ${r.status}`);
    const { text: said, command } = await r.json();
    if (command) { // the AI only rewords the request; the app answers it here and still asks before saving
      const words = unmask(command, mine), own = reply(words, ctx);
      return own.chat || own.run || hasLabel(words) ? offline : own;
    }
    if (mine === seen) chatLog = [...log, { role: 'assistant', content: said.slice(0, 2000) }];
    return { text: unmask(said, mine), long: true };
  } catch {
    return { ...offline, text: navigator.onLine ? 'I couldn’t reach the online chat. Try again.' : 'You are offline, so I can only answer about this app.' };
  } finally {
    wait.remove();
  }
}
const askRow = (store, id, title, sub) => `<button class="line" data-act="ask-row" data-id="${store} ${esc(id)}"><span class="grow"><span class="name">${esc(title)}</span><span class="sub">${esc(sub)}</span></span>${icon('chevron')}</button>`;
function answered(r) {
  talk = r.talk;
  const rows = [
    ...(r.jobs ?? []).map(id => S.jobs.find(j => j.id === id)).map(j => askRow('jobs', j.id, bookedAs(j, client(j.clientId).name),
      [when(`${j.date}T${j.time}`), j.service, balance(j) ? `Balance ${money(balance(j))}` : 'Fully paid'].filter(Boolean).join(', '))),
    ...(r.notes ?? []).map(id => S.notes.find(n => n.id === id)).map(n => askRow('notes', n.id, n.text, [when(n.at), REPEATS[n.repeat]].filter(Boolean).join(', '))),
    ...(r.client ? [askRow('clients', r.client, client(r.client).name, 'Open client')] : []),
    ...(r.reach && dialable(client(r.client).phone) ? [`<div class="line pills">${contact(client(r.client).phone, client(r.client).name)}</div>`] : []),
    ...(r.card ?? []).map(([k, v]) => `<div class="line"><span>${k}</span><span class="trail">${esc(v)}</span></div>`),
  ];
  const chip = (text, label = text, main = '') => `<button class="chip ${main}" data-act="ask-say" data-id="${esc(text)}">${esc(label)}</button>`;
  const chips = [r.confirm && chip('Yes', r.yes ?? 'Yes', 'main'), r.confirm && !r.yes && chip('No'), ...(r.options ?? []).map(o => chip(o))].filter(Boolean);
  const box = document.createElement('div');
  box.className = r.long ? 'answer long' : 'answer';
  box.innerHTML = `<p>${esc(r.text)}</p>${rows.length ? `<div class="group">${rows.join('')}</div>` : ''}${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}`;
  $('#ask-log').append(box);
  stream(box.firstChild);
  rise([...box.children].slice(1), 200);
  $('#ask-log').scrollTo(0, $('#ask-log').scrollHeight);
}
async function ask(text) {
  if (asking) return; // a double tap on Yes must not book twice
  asking = true;
  try {
    const said = document.createElement('p');
    said.className = 'said';
    said.textContent = text;
    $('#ask-log .chips')?.remove(); // only the newest answer can be tapped
    $('#ask-log').append(said);
    const now = new Date(), ctx = {
      clients: S.clients, jobs: S.jobs, notes: S.notes, kit: S.kit.length, left: S.kit.filter(k => !packed(k, S.jobs)).map(k => k.name),
      now, dayFirst, money, day, clock, when,
    };
    if (text === 'Turn On Online Chat') {
      localStorage.setItem('glam-chat', 'on');
      if (tab === 'settings') render();
      return answered({ text: 'Online chat is on. You can turn it off in Settings. What would you like to talk about?' });
    }
    let r = reply(text, ctx, talk);
    if (r.run) r = await runAsk(r.run);
    else if (r.chat && chatOn()) r = await chat(text, r, ctx);
    else if (r.chat && PUSH_URL && r.yes) r = { ...r, text: `I didn’t understand that. I can chat about anything if you turn on online chat. ${CHAT_NOTE}`, long: true, options: ['Turn On Online Chat', ...r.options.slice(0, 2)] };
    answered(r);
  } finally {
    asking = false;
  }
}
const askAgain = confirm => ({ text: 'That was not saved. Try again?', confirm, talk: { confirm } });
async function runAsk(c) {
  if (c.type === 'paid') {
    const j = S.jobs.find(j => j.id === c.id);
    if (!j) return { text: 'That job was deleted.' };
    if (!await write(s => s('jobs').put({ ...j, paid: true }))) return askAgain(c);
    say('Marked paid', 'Undo', () => write(s => s('jobs').put(j)));
    return { text: 'Done. Marked fully paid.', jobs: [j.id] };
  }
  if (c.type === 'note') {
    const n = { id: crypto.randomUUID(), created: Date.now(), ...c.note };
    if (!await write(s => s('notes').put(n))) return askAgain(c);
    noteSaved(n);
    return { text: n.at ? 'Done. Reminder set.' : 'Saved as a note.' };
  }
  const fresh = c.newClient && { id: crypto.randomUUID(), name: c.newClient, photos: [] };
  if (!fresh && !client(c.job.clientId)) return { text: 'That client was deleted, so nothing was booked.' };
  const j = { ...c.job, id: crypto.randomUUID(), clientId: fresh ? fresh.id : c.job.clientId };
  if (!await write(s => { if (fresh) s('clients').put(fresh); s('jobs').put(j); })) return askAgain(c);
  say('Job booked', 'Undo', () => write(s => { s('jobs').delete(j.id); if (fresh) s('clients').delete(fresh.id); }));
  return { text: 'Done. It’s booked.', jobs: [j.id] };
}
function openAsk(text) {
  talk = null;
  chatLog = [];
  seen = new Map();
  $('#ask-log').replaceChildren();
  $('#ask').showModal();
  if (text) ask(text); else answered(hello());
}
new ResizeObserver(() => $('#ask-log').scrollTo(0, $('#ask-log').scrollHeight)).observe($('#ask-log')); // the keyboard opening must not hide the newest answer
$('#ask').addEventListener('close', () => document.body.append($('#toast'))); // an Undo outlives the sheet
$('#ask-form').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#ask-text').value.trim();
  if (!text || asking) return;
  $('#ask-text').value = '';
  ask(text);
});

// --- haptics: iPhone gives web apps one, the tick of a real finger flipping a switch. iOS 26.5 ended doing it from code,
// so every button carries an invisible label that passes the tap on to a hidden switch, then presses the button. ---
const hapticsOn = () => localStorage.getItem('glam-haptics') !== 'off';
const canTick = 'switch' in HTMLInputElement.prototype;
function addTicks() {
  document.querySelectorAll('button:not(:has(> .tick-tap))').forEach(b => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.className = 'tick-tap';
    label.setAttribute('aria-hidden', 'true');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.addEventListener('click', e => e.stopPropagation());
    // Tick first, press after: pressing can redraw the page and remove the switch before it ticks.
    label.addEventListener('click', e => { e.stopPropagation(); setTimeout(() => b.click()); });
    label.append(input);
    b.append(label);
  });
  document.querySelectorAll('input[type=checkbox]:not([switch])').forEach(c => c.setAttribute('switch', ''));
}
const tickWatch = new MutationObserver(addTicks); // pages and sheets are redrawn all the time
function setHaptics() {
  if (!canTick) return;
  tickWatch.disconnect();
  if (hapticsOn()) {
    addTicks();
    return tickWatch.observe(document.body, { childList: true, subtree: true });
  }
  document.querySelectorAll('.tick-tap').forEach(e => e.remove());
  document.querySelectorAll('input[switch]').forEach(c => c.removeAttribute('switch'));
}
setHaptics();

const actions = {
  home(view) {
    localStorage.setItem('glam-home', view);
    render();
    if (view === 'widgets') rise($('.widgets').children); else scrollTo(0, 0);
  },
  go(page) {
    month = today().slice(0, 7);
    $(`nav [data-tab=${page}]`).click();
  },
  reminders() {
    localStorage.setItem('glam-home', 'list');
    $('nav [data-tab=jobs]').click();
    if (!reminders().length) return $('#note-text').focus();
    scrollTo(0, $('#reminders').offsetTop - $('#bar').offsetHeight - 8); // offsets, as the page is still sliding in
  },
  job: id => jobForm(S.jobs.find(j => j.id === id)),
  'job-view': id => jobView(S.jobs.find(j => j.id === id)),
  client: id => clientForm(client(id)),
  close: () => $('#sheet').close(),
  async paid(id) {
    const j = S.jobs.find(j => j.id === id);
    if (!await write(s => s('jobs').put({ ...j, paid: true }))) return;
    $('#sheet').close(); // when tapped in the overview
    say('Marked paid', 'Undo', () => write(s => s('jobs').put(j)));
  },
  async 'job-done'(id) {
    const j = S.jobs.find(j => j.id === id), done = { ...j, done: true, mainDone: true, people: (j.people ?? []).map(p => ({ ...p, done: true })) };
    if (await write(s => s('jobs').put(done))) say(`Done. ${money(balance(j))} still to collect.`, 'Undo', () => write(s => s('jobs').put(j)));
  },
  toast: () => { $('#toast').hidden = true; toastRun?.(); },
  'new-reminder': () => noteForm({ text: '', at: '', created: Date.now() }),
  note: id => noteForm(S.notes.find(n => n.id === id)),
  // Counted for the Today card, since a finished reminder is deleted, or moves to its next time.
  async 'note-done'(id) {
    const note = S.notes.find(n => n.id === id), count = finished(), next = note.repeat && afterNow(note);
    const save = (change, count) => write(s => { change(s('notes')); s('meta').put({ id: 'finished', date: today(), count }); });
    if (await save(s => (next ? s.put(next) : s.delete(id)), count + 1)) say(next ? `Done. Next: ${when(next.at)}` : 'Done', 'Undo', () => save(s => s.put(note), count));
  },
  'note-delete': id => remove('notes', id, 'Note deleted'),
  'notes-all': () => { allNotes = !allNotes; render(); },
  'past-all': () => { allPast = !allPast; render(); },
  calendar: id => toCalendar(S.notes.find(n => n.id === id)),
  drive: app => { localStorage.setItem('glam-drive', app); render(); },
  look: look => { setTheme({ look }); render(); },
  color: color => { setTheme({ color }); render(); },
  ask: () => openAsk(),
  'ask-close': () => $('#ask').close(),
  'ask-say': text => ask(text),
  // A row in an old answer can outlive its record.
  'ask-row'(key) {
    const [store, id] = key.split(' '), record = S[store].find(r => r.id === id);
    if (!record) return say('That was deleted.');
    ({ jobs: jobForm, notes: noteForm, clients: clientForm })[store](record);
  },
  cafe: openCafe,
  'cafe-close': () => $('#cafe').close(),
  'cafe-pick': i => pickCafe(Number(i)),
  coffee: () => write(s => s('meta').put({ id: 'coffee', date: today(), count: coffees() + 1 })),
  place: i => {
    const p = places[i];
    clearTimeout(placeTimer);
    $('#form').address.value = p.rest === 'Used before' ? p.title : p.place.name;
    place = p.place;
    places = [];
    showPlaces();
  },
  'people-more': () => { unknown.push(crypto.randomUUID()); showTotal(); },
  'people-less': () => { if (!unknown.length) return say('Remove someone with details below.'); unknown.pop(); showTotal(); },
  // Details go to someone already counted, if there is one, so the number stays right.
  'person-add': () => { $('#people').insertAdjacentHTML('beforeend', personRow({ id: unknown.shift() ?? crypto.randomUUID() })); showTotal(); $('#people').lastElementChild.querySelector('[name=pName]').focus(); },
  'person-delete': id => { $(`[data-person="${CSS.escape(id)}"]`).remove(); showTotal(); },
  'expense-add': () => $('#expenses').insertAdjacentHTML('beforeend', expenseRow()),
  photo: i => { const b = $('#photos').children[i].firstChild; b.setAttribute('aria-expanded', b.getAttribute('aria-expanded') === 'false'); },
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
  tour: () => startTour(),
  restore: () => $('#restore-file').click(),
  async backup() {
    if (!await shareFile(new File([JSON.stringify({ app: 'glam-book', ...S })], `glam-book-${today()}.json`, { type: 'application/json' }))) return;
    localStorage.setItem('glam-backup', today());
    askBackup(30);
    render();
  },
  'backup-later': () => { askBackup(7); render(); },
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b?.dataset.tab) {
    // Undo stays: deleting never asks first, so it is the only way back.
    if ($('#toast-action').textContent !== 'Undo') $('#toast').hidden = true;
    const changed = tab !== b.dataset.tab;
    tab = b.dataset.tab; render(); scrollTo(0, 0); arrive(b, changed);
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
  if (isAsk(text, S.clients)) {
    $('#note-text').value = '';
    hint();
    $('#note-text').blur();
    return openAsk(text);
  }
  const n = readNote(text);
  if (n.at || parsed(text).asked) {
    $('#note-text').blur(); // closes the keyboard
    return noteForm(n, text); // the bar keeps the words until he saves
  }
  if (await write(s => s('notes').put(n))) noteAdded(n);
});
function noteAdded(n) {
  $('#note-text').value = '';
  hint();
  noteSaved(n);
  const row = $(`[data-act=note][data-id="${n.id}"] > span`);
  if (!row) return; // the Clients page does not list notes
  const { top, bottom } = row.getBoundingClientRect();
  if (top < $('#bar').getBoundingClientRect().bottom || bottom > $('#toast').getBoundingClientRect().top) row.scrollIntoView({ block: 'center' });
  stream(row);
}
$('#note-text').addEventListener('input', hint);

// Lift the note bar above the iPhone keyboard, which covers the bottom of the page.
const view = window.visualViewport;
const liftBar = () => {
  const kb = view ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
  document.body.classList.toggle('keyboard', kb > 100);
  document.body.style.setProperty('--kb', `${kb}px`);
  document.body.style.setProperty('--vt', `${view?.offsetTop ?? 0}px`);
};
view?.addEventListener('resize', liftBar);
view?.addEventListener('scroll', liftBar);

document.addEventListener('input', e => { if (e.target.id === 'accent') setTheme({ color: 'custom', custom: e.target.value }); });

// The client form's note fills in its Date and Time, until they are set by hand.
document.addEventListener('input', ({ target: el }) => {
  if (['noteDate', 'noteTime', 'noteRepeat'].includes(el.name)) el.form.dataset.dated = 'hand';
  if (el.name !== 'newNote' || el.form.dataset.dated) return;
  const { at, repeat = '' } = parsed(el.value);
  [el.form.noteDate.value, el.form.noteTime.value] = (at || 'T').split('T');
  el.form.noteRepeat.value = repeat;
});

document.addEventListener('input', e => { if (['price', 'pPrice'].includes(e.target.name)) showTotal(); });
document.addEventListener('input', e => { if (e.target.name === 'address') findPlaces(e.target); });
document.addEventListener('focusin', e => { if (e.target.form && e.target.matches('input, select') && e.target.name !== 'address' && !e.target.closest('#places') && $('#places button')) { clearTimeout(placeTimer); places = []; showPlaces(); } });
document.addEventListener('input', e => { if (e.target.name === 'phone') $('#reach').innerHTML = contact(e.target.value); });

document.addEventListener('keydown', e => { if (e.target.id === 'my-name' && e.key === 'Enter') e.target.blur(); });

let photosLoading = false;
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.name === 'clientId') {
    $('#new-client').hidden = Boolean(el.value);
    el.form.phone.value = client(el.value)?.phone ?? ''; // never carry one client's number over to another
    $('#reach').innerHTML = contact(el.form.phone.value);
  }
  else if (el.id === 'accent') render();
  else if (el.id === 'my-name') saveName(el.value = el.value.trim());
  else if (el.id === 'push') setPush(el.checked);
  else if (el.id === 'chat') localStorage.setItem('glam-chat', el.checked ? 'on' : 'off');
  else if (el.id === 'haptics') {
    localStorage.setItem('glam-haptics', el.checked ? 'on' : 'off');
    setHaptics();
  }
  else if (el.id === 'month' && el.value) { month = el.value; render(); }
  else if (el.dataset.kit) write(s => s('kit').put({ ...S.kit.find(k => k.id === el.dataset.kit), done: el.checked, doneAt: Date.now() }));
  else if (el.dataset.face) {
    const j = S.jobs.find(j => j.id === el.dataset.face), id = el.dataset.id;
    const next = id ? { ...j, people: j.people.map(p => (p.id === id ? { ...p, done: el.checked } : p)) } : { ...j, mainDone: el.checked };
    write(s => s('jobs').put({ ...next, done: faces(next).every(p => p.done) })); // the last tick finishes the job
  }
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
requestAnimationFrame(() => setTimeout(playWelcome));
if (localStorage.getItem('glam-welcome') === 'tour') startTour(); // the app was closed halfway
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
