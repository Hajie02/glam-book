// Answers questions from the app's own data and prepares bookings, on the phone. Fixed rules, not AI.
// It never saves anything: it returns a `confirm` and the app saves that after a Yes.
import { others, today, balance, monthTotals, splitJobs } from './logic.js';
import { parseNote, findClient, stamp, REPEATS, MONTH, MONTHS, WORDS as COMMON } from './notes.js';

const BOOK = /^\s*(?:please |can you |could you )?(?:book|schedule|(?:add|make|create|set up)(?: an?)?(?: new)? (?:job|booking|appointment)|new (?:job|booking|appointment))\b/i;
const PAID = /\bmark\b.*\bpaid\b|\b(?:has |have |already |just |fully )?paid\b(?: me)?(?: in full| fully| already)?[.!]?\s*$/i;
const WRITE = /^\s*(?:please |can you |could you |help me )*(?:write|draft|compose|rewrite|translate)\b/i;
const REACH = /^\s*(?:please |can you |could you |i (?:want|need) to )*(?:call|phone|ring|dial|text|message|sms|imessage|contact)\b/i;
const CHANGE = /\b(cancel|delete|remove|move|reschedule|postpone|change)\b/i;
const YES = /^\s*(?:yes|yep|yeah|yup|ok|okay|sure|correct|right|confirm|save(?: it)?|do it|go ahead|book it)\b[\s.!]*(?:please)?[\s.!]*$/i;
const NO = /^\s*(?:no|nope|cancel|stop|never ?mind|forget it|don['’]?t)[\s.!]*$/i;
const QUESTION = /^\s*(?:who|what|whats|when|where|which|how (?:much|many)|am i|do i|did i|is|are|does|show m[ey]|list m[ey])\b|\?\s*$/i;
// The first match wins.
const TOPICS = [
  ['unpaid', /\b(?:owes?|owed|owing|unpaid|balances?|(?:hasn['’]?t|has not|haven['’]?t|have not|didn['’]?t|did not|not|yet to|needs? to) (?:\w+ )?(?:paid|pay))\b/i],
  ['allergies', /\ballerg/i],
  ['phone', /\b(?:phone|number|contact)\b/i],
  ['skin', /\bskin\b/i],
  ['earned', /\b(?:earn(?:ed|ings?)?|income|profit|money|(?:i|we) made|did (?:i|we) make|how much (?:do|have|will) (?:i|we) (?:make|made)|collected?|spent|spend|expenses)\b/i],
  ['kit', /\b(?:kit|pack(?:ed|ing)?)\b/i],
  ['reminders', /\breminders?\b/i],
  ['next', /\bnext (?:job|booking|client|appointment)\b|\bwhat(?:['’]?s| is) next\b/i],
  ['jobs', /\b(?:jobs?|bookings?|booked|appointments?|schedule|(?:am i|are we|i['’]?m) (?:free|busy|available)|when am i free|do i have|(?:when|where) (?:is|am i))\b/i],
];
const topicOf = text => TOPICS.find(([, re]) => re.test(text))?.[0];
const matching = (text, clients) => clients.filter(c => findClient(text, [c]));

// True when words typed in the note bar are clearly for the assistant. Anything doubtful stays a note.
export const isAsk = (text, clients) => (QUESTION.test(text) && Boolean(topicOf(text)))
  || ((BOOK.test(text) || /^\s*mark\b.*\bpaid\b/i.test(text)) && matching(text, clients).length > 0);

const EXAMPLES = ['What’s my next job?', 'Who hasn’t paid?', 'How much did I make this month?', 'What’s left to pack?'];
export const hello = () => ({
  text: 'Ask me about your jobs, clients, money or kit. I can also book a job, mark one paid or set a reminder.', options: EXAMPLES,
});

const AMOUNT = '[₱$€£]?\\s?(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s?(k)?(?![\\w:/])';
const amount = m => Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
const FILLER = '(?:[\\s,.:;-]|\\b(?:for|with|an?|the|new|client|job|booking|appointment|on|at|and|please)\\b)+';
const trimmed = t => t.replace(new RegExp(`^${FILLER}`, 'i'), '').replace(new RegExp(`${FILLER}$`, 'i'), '').replace(/\s+/g, ' ');

// Several people, or none, can fit a name. Labels are unique, so a tap on one finds its id.
const choices = clients => clients.map((c, i) => ({
  label: clients.some(o => o !== c && o.name.toLowerCase() === c.name.toLowerCase()) ? `${c.name} (${i + 1})` : c.name, id: c.id }));

// Reads what the words say about a booking. `asked` is the question they answer, or 'fix' for a correction.
function fill(old, raw, ctx, asked) {
  const d = { ...old };
  let t = asked ? raw : raw.replace(BOOK, ' '), options;
  const take = re => {
    const m = t.match(re);
    if (m) t = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`;
    return m;
  };
  const read = s => parseNote(`book ${s}`, { now: ctx.now, dayFirst: ctx.dayFirst });
  if (asked === 'time') t = t.replace(/^\s*(\d{1,2})\s*$/, 'at $1');
  let r = asked === 'price' ? {} : read(t);
  if (r.at) {
    if (r.dated) d.date = r.at.slice(0, 10);
    else { // "at 9" means 9 in the morning on the day of the job, whatever the time is now
      const next = new Date(ctx.now);
      next.setDate(next.getDate() + 1);
      r = read(`${d.date ?? today(next)} ${t}`);
    }
    if (r.timed) d.time = r.at.slice(11);
    t = r.text.replace(/^book\s*/i, '');
  }
  let m = take(/\bservice(?: is| to|:)?\s+([^,]+)/i);
  if (m) d.service = m[1].trim();
  m = take(/\baddress(?: is| to|:)?\s+(.+)/i)
    ?? (asked ? null : take(new RegExp(`\\bat (?!${AMOUNT}\\s*(?:,|$))(.+?)(?=\\s*(?:,|$|\\b(?:for|price|deposit)\\b|[₱$€£]|\\d[\\d,.]*k?\\s*(?:,|$)))`, 'i')));
  if (m) d.address = m.at(-1).trim();
  t = t.replace(/\b(?:php|pesos?)\b/gi, ' ');
  m = take(new RegExp(`\\bdeposit(?: is| of| to|:)?\\s*${AMOUNT}`, 'i')) ?? take(new RegExp(`${AMOUNT}\\s*(?:deposit|down)\\b`, 'i'));
  if (m) d.deposit = amount(m);
  m = [...t.matchAll(new RegExp(AMOUNT, 'gi'))].find(x => asked === 'price' || amount(x) >= 100 || /[₱$€£]/.test(x[0]));
  if (m) {
    d.price = amount(m);
    t = t.replace(m[0], ' ').replace(/\b(?:price|fee|rate)(?: is| of| to|:)?/i, ' ');
  } else if (asked === 'price' && /\bfree\b/i.test(t)) d.price = 0;

  if (['date', 'time', 'price'].includes(asked)) return { d };
  const picked = /^\s*new client\s+\S/i.test(raw) ? null : findClient(t, ctx.clients);
  const several = picked || /^\s*new client\s+\S/i.test(raw) ? [] : matching(t, ctx.clients);
  if (picked) {
    const first = picked.name.split(/\s+/)[0], from = t.toLowerCase().indexOf(first.toLowerCase());
    const surname = t.slice(from + first.length).match(/^\s+(\p{Lu}[\p{L}'’-]+)/u)?.[1];
    // "Ana Cruz" is not the saved Ana Reyes.
    if (surname && !picked.name.toLowerCase().includes(surname.toLowerCase())) {
      options = [{ label: picked.name, id: picked.id }, { label: `New client ${t.slice(from, from + first.length)} ${surname}` }];
      t = t.replace(surname, ' ');
    } else {
      d.clientId = picked.id;
      d.name = picked.name;
    }
    const whole = t.toLowerCase().indexOf(picked.name.toLowerCase());
    t = whole >= 0 ? t.slice(0, whole) + t.slice(whole + picked.name.length) : t.slice(0, from) + t.slice(from + first.length);
  } else if (several.length > 1) {
    options = choices(several);
    t = t.replace(new RegExp(several[0].name.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  } else if (asked === 'client') {
    const name = trimmed(t.replace(/^\s*(?:it['’]?s|her name is|his name is)\b/i, '')).slice(0, 60);
    if (name) Object.assign(d, { name, clientId: '' });
    if (d.service?.toLowerCase() === name.toLowerCase()) d.service = '';
  } else if (!asked) {
    t = trimmed(t);
    const name = t.match(/^\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*)*/u)?.[0];
    if (name) {
      Object.assign(d, { name, clientId: '' });
      t = t.slice(name.length);
    }
  }
  if (!asked) d.service ||= trimmed(t.replace(/['’]s\b/, ' '));
  return { d, options };
}

function book({ d, options }, ctx) {
  const ask = (slot, text, options) => ({ text, options: options?.map(o => o.label), talk: { want: 'book', draft: d, ask: slot, options } });
  if (!d.name) return options ? ask('client', 'Which client?', options) : ask('client', 'Who is it for?');
  if (!d.date) return ask('date', 'What day?');
  if (!d.time) return ask('time', 'What time?');
  if (d.price === undefined) return ask('price', 'What is the price?');
  if ((d.deposit ?? 0) > d.price) return ask('price', `The deposit is ${ctx.money(d.deposit)}, more than the price. What is the price?`);
  const same = ctx.jobs.filter(j => j.date === d.date).map(j => `${nameOf(j, ctx)} at ${ctx.clock(j.time)}`);
  const text = ['Book this job?', `${d.date}T${d.time}` < stamp(ctx.now) && 'That time has already passed.',
    same.length && `That day you also have ${same.join(', ')}.`].filter(Boolean).join(' ');
  const allergies = ctx.clients.find(c => c.id === d.clientId)?.allergies;
  const confirm = { type: 'book', newClient: d.clientId ? '' : d.name, job: {
    clientId: d.clientId, date: d.date, time: d.time, service: d.service ?? '', address: d.address ?? '', price: d.price, deposit: d.deposit ?? 0, paid: false, expenses: [] } };
  return { text, confirm, talk: { confirm, draft: d }, card: [['Client', d.clientId ? d.name : `${d.name} (new)`], ['When', ctx.when(`${d.date}T${d.time}`)],
    ['Service', d.service], ['Address', d.address], ['Price', ctx.money(d.price)], ['Deposit', d.deposit && ctx.money(d.deposit)], ['Allergies', allergies]].filter(([, v]) => v) };
}

const nameOf = (j, ctx) => ctx.clients.find(c => c.id === j.clientId)?.name ?? 'Client';
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const some = (jobs, text) => ({ text: jobs.length > 5 ? `${text} Here are the first 5.` : text, jobs: jobs.slice(0, 5).map(j => j.id) });
const askWho = (want, options) => ({ text: 'Which client?', options: options.map(o => o.label), talk: { want, ask: 'client', options } });

function payJob(j, ctx) {
  const confirm = { type: 'paid', id: j.id };
  return { text: `Mark ${nameOf(j, ctx)} fully paid?`, confirm, talk: { confirm },
    card: [['Job', ctx.when(`${j.date}T${j.time}`)], ['Service', j.service], ['Balance', ctx.money(balance(j))]].filter(([, v]) => v) };
}
function pay(client, ctx) {
  const open = ctx.jobs.filter(j => j.clientId === client.id && balance(j));
  if (!open.length) return { text: `${client.name} has nothing left to pay.` };
  if (open.length === 1) return payJob(open[0], ctx);
  const options = open.map(j => ({ label: `${ctx.when(`${j.date}T${j.time}`)}: ${ctx.money(balance(j))}`, id: j.id }));
  return { text: `${client.name} has ${open.length} unpaid jobs. Which one?`, options: options.map(o => o.label), talk: { want: 'paid', ask: 'job', options } };
}

function remind(n, { repeats, more }, ctx) {
  const confirm = { type: 'note', note: n };
  return { text: n.at && repeats && !n.repeat ? 'Set this reminder? It reminds you once. I can repeat it every day, weekday, week, 2 weeks, month or year.' : more ? 'Set this reminder? It repeats on the first day only. Add another one for each other day.' : 'Set this reminder?', confirm, talk: { confirm },
    card: [['Task', n.text], ['When', ctx.when(n.at)], ['Repeat', REPEATS[n.repeat]], ['Client', ctx.clients.find(c => c.id === n.clientId)?.name]].filter(([, v]) => v) };
}

// The days a question is about: { from, to, name }, or null.
function daysIn(text, ctx) {
  const at = k => today(new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate() + k));
  const toSunday = (7 - ctx.now.getDay()) % 7;
  if (/\bthis week\b/i.test(text)) return { from: at(0), to: at(toSunday), name: 'this week' };
  if (/\bnext week\b/i.test(text)) return { from: at(toSunday + 1), to: at(toSunday + 7), name: 'next week' };
  if (/\bweekend\b/i.test(text)) return { from: at(Math.max(0, toSunday - 1)), to: at(toSunday), name: 'this weekend' };
  if (/\bthis month\b/i.test(text)) return { from: at(0), to: `${at(0).slice(0, 7)}-31`, name: 'this month' };
  const r = parseNote(`book ${text}`, { now: ctx.now, dayFirst: ctx.dayFirst });
  if (!r.at || !r.dated) return null;
  const day = r.at.slice(0, 10);
  return { from: day, to: day, name: day === at(0) ? 'today' : day === at(1) ? 'tomorrow' : `on ${ctx.day(day)}` };
}

function answer(topic, raw, ctx) {
  const who = findClient(raw, ctx.clients), several = who ? [] : matching(raw, ctx.clients), now = stamp(ctx.now);
  if (several.length > 1 && !['earned', 'kit', 'reminders', 'next'].includes(topic)) {
    return { text: 'Which client?', options: choices(several).map(o => o.label), talk: { want: 'answer', ask: 'client', topic, raw, options: choices(several) } };
  }
  return answerAbout(topic, raw, ctx, who, now);
}
function answerAbout(topic, raw, ctx, who, now) {
  const sorted = splitJobs(ctx.jobs, today(ctx.now)), coming = [...sorted.today, ...sorted.upcoming].filter(j => `${j.date}T${j.time}` > now);
  const detail = { allergies: 'allergies', phone: 'phone number', skin: 'skin type' }[topic];
  if (detail && who) {
    const value = who[topic];
    return { text: value ? `${who.name}’s ${detail}: ${value}` : `No ${detail} saved for ${who.name}.`, client: who.id, reach: topic === 'phone' };
  }
  if (topic === 'allergies') {
    const list = [...ctx.clients, ...ctx.jobs.flatMap(others)].filter(c => c.allergies).map(c => `${c.name}: ${c.allergies}`);
    return { text: list.length ? [...new Set(list)].join('. ') + '.' : 'No allergies saved for any client.' };
  }
  if (detail) return { text: `Whose ${detail}? Add the client’s name.`, chat: true };
  if (topic === 'unpaid') {
    const open = [...sorted.past.toReversed(), ...sorted.today, ...sorted.upcoming].filter(j => balance(j) && (!who || j.clientId === who.id));
    if (!open.length) return { text: who ? `${who.name} has nothing left to pay.` : 'Everyone has paid in full.' };
    const sum = ctx.money(open.reduce((s, j) => s + balance(j), 0));
    return some(open, who ? `${who.name} still has ${sum} to pay.` : `${sum} is still unpaid, from ${count(open.length, 'job')}.`);
  }
  if (topic === 'earned') {
    const m = raw.match(new RegExp(`\\b(?:in|for|during) ${MONTH}\\b`, 'i')), d = new Date(ctx.now.getFullYear(), ctx.now.getMonth(), 1);
    if (m) {
      const want = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
      if (want > d.getMonth()) d.setFullYear(d.getFullYear() - 1); // a month still to come means last year's
      d.setMonth(want);
    } else if (/\blast month\b/i.test(raw)) d.setMonth(d.getMonth() - 1);
    else if (/\b(?:today|week|year|yesterday|ever|total)\b/i.test(raw)) return { text: 'I can only add up whole months. Try “this month”, “last month” or “in November”.' };
    const key = today(d).slice(0, 7), t = monthTotals(ctx.jobs, key);
    const name = key === now.slice(0, 7) ? 'this month' : `in ${d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`;
    return { text: `Profit ${name}: ${ctx.money(t.profit)}. You collected ${ctx.money(t.collected)} and spent ${ctx.money(t.spent)}.${t.unpaid ? ` Still unpaid: ${ctx.money(t.unpaid)}.` : ''}` };
  }
  if (topic === 'kit') {
    if (!ctx.kit) return { text: 'Your kit list is empty. Add items on the Kit page.' };
    return { text: ctx.left.length ? `Not packed yet: ${ctx.left.join(', ')}.` : 'Everything is packed.' };
  }
  if (topic === 'reminders') {
    const list = ctx.notes.filter(n => n.at).sort((a, b) => a.at.localeCompare(b.at));
    return { text: list.length ? `You have ${count(list.length, 'reminder')}.${list.length > 5 ? ' Here are the first 5.' : ''}` : 'You have no reminders.', notes: list.slice(0, 5).map(n => n.id) };
  }
  if (topic === 'next') return coming.length ? { text: `Your next job is ${nameOf(coming[0], ctx)}, ${ctx.when(`${coming[0].date}T${coming[0].time}`)}.`, jobs: [coming[0].id] } : { text: 'No jobs coming up.' };
  const days = daysIn(raw, ctx);
  const list = (days ? [...sorted.today, ...sorted.upcoming].filter(j => j.date >= days.from && j.date <= days.to) : coming).filter(j => !who || j.clientId === who.id);
  const free = /\b(?:free|busy|available)\b/i.test(raw), where = days ? ` ${days.name}` : ' coming up';
  if (!list.length) return { text: who ? `${who.name} has no job${where}.` : free ? `You are free${days ? ` ${days.name}` : ''}. No jobs${where}.` : `No jobs${where}.` };
  return some(list, `${who ? `${who.name} has` : 'You have'} ${count(list.length, 'job')}${where}.`);
}

// ctx: { clients, jobs, notes, kit (number of items), left (names not packed), now, dayFirst, money, day, clock, when }.
// Returns { text, options, card, confirm, run, jobs, notes, client, reach, talk, chat }. `reach` adds Call and Message for that client. `chat` means the online chat may do better, when it is on. Pass `talk` back in with the next words.
export function reply(raw, ctx, talk) {
  if (talk?.confirm && YES.test(raw)) return { run: talk.confirm };
  if (talk && NO.test(raw)) return { text: 'Okay, nothing saved.' };
  const fresh = BOOK.test(raw) || (QUESTION.test(raw) && topicOf(raw)); // a new request ends the old one
  if (talk && !fresh) {
    const option = talk.options?.find(o => o.label === raw);
    if (talk.want === 'book') {
      if (option?.id) return book({ d: { ...talk.draft, clientId: option.id, name: ctx.clients.find(c => c.id === option.id)?.name } }, ctx);
      return book(fill(talk.draft, raw, ctx, talk.ask), ctx);
    }
    if (talk.draft) {
      const next = fill(talk.draft, raw, ctx, 'fix');
      if (next.options || JSON.stringify(next.d) !== JSON.stringify(talk.draft)) return book(next.options ? { d: { ...next.d, name: '' }, options: next.options } : next, ctx);
    }
    if (talk.want === 'remind') {
      const r = parseNote(`remind me ${raw.replace(/^\s*(\d{1,2})\s*$/, 'at $1')}`, ctx);
      return r.at ? remind({ ...talk.note, at: r.at, repeat: r.repeat, day: r.day }, r, ctx) : { text: 'I need a day or a time, like “tomorrow 3pm”.', talk };
    }
    if (talk.ask === 'job') {
      const day = daysIn(raw, ctx)?.from, j = ctx.jobs.find(j => j.id === (option?.id ?? talk.options.find(o => ctx.jobs.find(x => x.id === o.id)?.date === day)?.id));
      return j ? payJob(j, ctx) : { text: 'Tap one of these jobs.', options: talk.options.map(o => o.label), talk };
    }
    if (talk.ask === 'client') {
      const c = option ? ctx.clients.find(c => c.id === option.id) : findClient(raw, ctx.clients);
      if (!c) return { text: 'I can’t find that client.', options: talk.options?.map(o => o.label), talk };
      return talk.want === 'paid' ? pay(c, ctx) : answerAbout(talk.topic, talk.raw, ctx, c, stamp(ctx.now));
    }
  }

  const unknown = () => {
    const confirm = { type: 'note', note: { text: raw.trim(), at: '', clientId: findClient(raw, ctx.clients)?.id ?? '' } };
    return { chat: true, text: 'I didn’t understand that. Try one of these, or save it as a note.', options: EXAMPLES, confirm, yes: 'Save as Note', talk: { confirm } };
  };
  if (WRITE.test(raw)) return unknown(); // a message to write can mention jobs, money or allergies
  if (BOOK.test(raw)) return book(fill({}, raw, ctx), ctx);
  const topic = topicOf(raw), who = findClient(raw, ctx.clients), n = parseNote(raw, ctx);
  if (n.asked) {
    const note = { text: n.text, at: n.at, clientId: n.clientId };
    if (n.at) return remind({ ...note, repeat: n.repeat, day: n.day }, n, ctx);
    if (!QUESTION.test(raw) && !/^\s*(?:my )?reminders?[\s.!]*$/i.test(raw)) {
      const task = raw.replace(/^\s*(?:please )?(?:remind me|don['’]?t forget|remember)(?: (?:to|about|that))?\s*/i, '').trim() || 'Reminder';
      return { text: 'When should I remind you?', talk: { want: 'remind', ask: 'when', note: { ...note, text: task[0].toUpperCase() + task.slice(1) } } };
    }
  }
  if (REACH.test(raw) && !n.at && matching(raw, ctx.clients).length) return answer('phone', raw, ctx); // with a day or time it is a reminder
  if (PAID.test(raw) && !QUESTION.test(raw) && topic !== 'unpaid') {
    if (who) return pay(who, ctx);
    const several = matching(raw, ctx.clients);
    return several.length ? askWho('paid', choices(several)) : { text: 'Who paid?', talk: { want: 'paid', ask: 'client' } };
  }
  if (who && /\bpaid\b.*\d/i.test(raw)) return { ...some(ctx.jobs.filter(j => j.clientId === who.id && balance(j)), 'I can only mark a job fully paid. For part of it, tap the job and change its deposit.') };
  if (CHANGE.test(raw) && who) return some(splitJobs(ctx.jobs, today(ctx.now)).upcoming.concat(ctx.jobs.filter(j => j.date === today(ctx.now))).filter(j => j.clientId === who.id), 'I can’t change or cancel a booking. Tap the job to do it yourself.');
  if (topic) return answer(topic, raw, ctx);
  if (n.at && !QUESTION.test(raw)) return remind({ text: n.text, at: n.at, clientId: n.clientId, repeat: n.repeat, day: n.day }, n, ctx);
  if (who) return { chat: true, text: `${who.name}: what do you need?`, client: who.id, options: [`When is ${who.name}’s job?`, `Does ${who.name} owe me?`, `Is ${who.name} allergic to anything?`] };
  if (/^\s*(?:hi|hello|hey|help|thanks|thank you|what can you do)\b/i.test(raw)) return { ...hello(), chat: true };
  return unknown();
}

// Swaps saved client details for labels like "Person 1", and `unmask` swaps them back in the answer. `seen` keeps labels the same through a chat.
// shortcut: a name that is not saved as a client stays readable, so the app must say so before anything is sent
export function mask(text, { clients: saved, jobs }, seen = new Map()) {
  // People added to a group booking are hidden like clients. The same name twice is one person here.
  const clients = [...saved];
  for (const p of jobs.flatMap(j => j.people ?? [])) {
    const same = clients.find(c => c.name.toLowerCase() === p.name.toLowerCase());
    if (!same) clients.push({ id: `group ${p.name}`, name: p.name, allergies: p.allergies });
    else if (p.allergies) clients[clients.indexOf(same)] = { ...same, allergies: [same.allergies, p.allergies].filter(Boolean).join(',') };
  }
  const label = (kind, key, original) => {
    const id = `${kind} ${key.toLowerCase()}`;
    if (!seen.has(id)) seen.set(id, { label: `${kind} ${seen.size + 1}`, original });
    return seen.get(id).label;
  };
  const hide = (kind, words, key = words) => {
    if (!words?.trim()) return;
    const safe = words.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const flags = kind === 'Person' && COMMON.has(words.toLowerCase()) ? 'gu' : 'giu';
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${safe}(?![\\p{L}\\p{N}])`, flags), found => label(kind, key, found));
  };
  text = text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, found => label('Email', found, found));
  jobs.forEach(j => hide('Address', j.address));
  clients.forEach(c => hide('Phone', c.phone));
  text = text.replace(/\+?\d[\d\s().-]{5,}\d/g, found => label('Phone', found, found));
  clients.forEach(c => (c.allergies ?? '').split(/,|\band\b/i).forEach(a => hide('Allergy', a)));
  clients.forEach(c => hide('Person', c.name, c.id));
  for (const c of clients) {
    for (const part of c.name.split(/\s+/).filter(p => p.length > 1)) {
      const shared = clients.filter(o => o.name.toLowerCase().split(/\s+/).includes(part.toLowerCase())).length > 1;
      hide('Person', part, shared ? part : c.id);
    }
  }
  return text;
}
const LABEL = /\b(?:Person|Phone|Address|Allergy|Email) \d+\b/g;
export const hasLabel = text => text.search(LABEL) >= 0; // still there after unmask: the AI made that one up
export const unmask = (text, seen) => {
  const back = new Map([...seen.values()].map(s => [s.label, s.original]));
  return text.replace(LABEL, found => back.get(found) ?? found);
};
