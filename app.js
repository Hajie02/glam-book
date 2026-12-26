import { today, balance, spent, monthTotals, splitJobs, validBackup, nearestCafes } from './logic.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const day = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// --- storage: everything stays in this phone's IndexedDB ---
const STORES = ['clients', 'jobs', 'kit', 'meta'];
const db = await new Promise((resolve, reject) => {
  const r = indexedDB.open('glam-book', 1);
  r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}).catch(e => {
  $('#view').textContent = 'Cannot open storage on this device. Turn off Private Browsing and try again.';
  throw e;
});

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
    alert(`Not saved. ${e?.message || 'Storage may be full.'}`);
    return false;
  }
  await load();
  render();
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

const titles = { jobs: 'Jobs', clients: 'Clients', money: 'Money', kit: 'Kit' };
const addButton = (act, label) => `<button class="glass add" data-act="${act}" aria-label="${label}">${icon('plus')}</button>`;
const tools = {
  jobs: () => addButton('job', 'New job'),
  clients: () => addButton('client', 'New client'),
  money: () => '',
  kit: () => (S.kit.length ? `<button class="glass" data-act="kit-edit">${kitEditing ? 'Done' : 'Edit'}</button>` : '')
    + addButton('kit-add', 'New kit item'),
};

const screens = {
  jobs() {
    if (!S.jobs.length) return empty('No Jobs', 'Tap + to add your first booking.');
    const g = splitJobs(S.jobs, today());
    return `<h2>Today</h2>${g.today.map(jobGroup).join('') || '<div class="group"><p class="line sub aside">No jobs today. Coffee time.</p></div>'}
      ${g.upcoming.length ? `<h2>Upcoming</h2>${g.upcoming.map(jobGroup).join('')}` : ''}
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
        <span class="trail">${money(j.price)}<br>${esc(day(j.date))}</span>${icon('chevron')}</button>`).join('')}</div>` : ''}
      <h2>Backup</h2>
      <div class="group"><button class="line tint" data-act="backup">Save Backup</button><button class="line tint" data-act="restore">Restore Backup</button></div>
      <p class="note">Everything is stored only on this phone. Save a backup often. The file contains client details, so keep it private.</p>`;
  },
  kit() {
    if (!S.kit.length) return empty('Empty Kit', 'Tap + to add what you pack for a job.');
    return `<div class="group">${S.kit.map(k => `<div class="line">
        ${kitEditing ? `<button class="remove" data-act="kit-delete" data-id="${esc(k.id)}" aria-label="Remove ${esc(k.name)}">${icon('minus')}</button>` : ''}
        <label class="check"><input type="checkbox" data-kit="${esc(k.id)}" ${k.done ? 'checked' : ''}>${esc(k.name)}</label></div>`).join('')}</div>
      ${S.kit.some(k => k.done) ? '<div class="group"><button class="line tint" data-act="kit-reset">Uncheck All</button></div>' : ''}`;
  },
};

const coffees = () => S.meta.find(m => m.id === 'coffee' && m.date === today())?.count ?? 0;

function render() {
  if (!S.kit.length) kitEditing = false;
  $('#title').textContent = $('#bar-title').textContent = titles[tab];
  $('#tools').innerHTML = tools[tab]();
  $('#view').innerHTML = screens[tab]();
  $('#coffee').innerHTML = `${icon('cup')}${coffees()}`;
  $('#coffee').setAttribute('aria-label', `Find coffee. ${coffees()} today`);
  $('#coffee-count').textContent = coffees();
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
    if (!picked && !name) return void alert('Pick a client or type a new client name.');
    const price = Number(f.get('price')), deposit = Number(f.get('deposit'));
    if (deposit > price) return void alert('The deposit is higher than the price.');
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
    <h2>Photos</h2>
    <div class="group"><label class="line tint file"><span>Add Photos</span><input type="file" id="photo-files" accept="image/*" multiple></label></div>
    <div class="photos" id="photos"></div>`,
  f => {
    const name = f.get('name').trim();
    if (!name) return void alert('Type a name.');
    return write(store => store('clients').put({
      id: c?.id ?? crypto.randomUUID(), name, phone: f.get('phone').trim(), skin: f.get('skin').trim(),
      allergies: f.get('allergies').trim(), looks: f.get('looks').trim(), photos,
    }));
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
const removeAfter = async (question, store, id) => {
  if (confirm(question) && await write(s => s(store).delete(id))) $('#sheet').close();
};
const actions = {
  job: id => jobForm(S.jobs.find(j => j.id === id)),
  client: id => clientForm(client(id)),
  close: () => $('#sheet').close(),
  paid: id => write(s => s('jobs').put({ ...S.jobs.find(j => j.id === id), paid: true })),
  cafe: openCafe,
  'cafe-close': () => $('#cafe').close(),
  'cafe-pick': i => pickCafe(Number(i)),
  coffee: () => write(s => s('meta').put({ id: 'coffee', date: today(), count: coffees() + 1 })),
  'expense-add': () => $('#expenses').insertAdjacentHTML('beforeend', expenseRow()),
  'photo-delete': i => { photos.splice(Number(i), 1); showPhotos(); },
  'job-delete': id => removeAfter('Delete this job? This cannot be undone.', 'jobs', id),
  'client-delete': id => S.jobs.some(j => j.clientId === id)
    ? alert('This client still has jobs. Delete those jobs first.')
    : removeAfter('Delete this client and their photos? This cannot be undone.', 'clients', id),
  'kit-add': () => openForm('New Kit Item', `<div class="group">${field('Item', 'name', '', 'required placeholder="Brushes"')}</div>`, f => {
    const name = f.get('name').trim();
    if (!name) return void alert('Type an item.');
    return write(s => s('kit').put({ id: crypto.randomUUID(), name, done: false }));
  }),
  'kit-edit': () => { kitEditing = !kitEditing; render(); },
  'kit-delete': id => write(s => s('kit').delete(id)),
  'kit-reset': () => write(s => S.kit.forEach(k => s('kit').put({ ...k, done: false }))),
  restore: () => $('#restore-file').click(),
  async backup() {
    const file = new File([JSON.stringify({ app: 'glam-book', ...S })], `glam-book-${today()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { return await navigator.share({ files: [file] }); }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b?.dataset.tab) { tab = b.dataset.tab; render(); scrollTo(0, 0); }
  else if (b?.dataset.act) actions[b.dataset.act](b.dataset.id);
});

$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  if (photosLoading) return alert('Photos are still loading. Try again in a moment.');
  const button = e.submitter ?? $('#form .save');
  button.disabled = true;
  if (await onSave(new FormData(e.target))) $('#sheet').close();
  button.disabled = false;
});

let photosLoading = false;
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.name === 'clientId') $('#new-client').hidden = Boolean(el.value);
  else if (el.id === 'month' && el.value) { month = el.value; render(); }
  else if (el.dataset.kit) write(s => s('kit').put({ ...S.kit.find(k => k.id === el.dataset.kit), done: el.checked }));
  else if (el.id === 'photo-files') {
    const target = photos;
    photosLoading = true;
    for (const file of el.files) {
      try { target.push(await shrink(file)); } catch { alert(`Cannot read ${file.name}.`); }
    }
    photosLoading = false;
    el.value = '';
    if (target === photos && $('#photos')) showPhotos();
  } else if (el.id === 'restore-file' && el.files[0]) {
    let b;
    try { b = JSON.parse(await el.files[0].text()); } catch { /* rejected below */ }
    el.value = '';
    if (!validBackup(b)) return alert('This is not a valid Glam Book backup. Nothing was changed.');
    if (!confirm(`Replace everything in the app with this backup (${b.clients.length} clients, ${b.jobs.length} jobs)? This cannot be undone.`)) return;
    if (await write(s => STORES.forEach(n => { s(n).clear(); b[n].forEach(r => s(n).put(r)); }))) alert('Backup restored.');
  }
});

// A Home Screen app can stay open overnight, so refresh Today when it comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

await load();
render();
$('#install').hidden = navigator.standalone !== false;
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
