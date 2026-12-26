// The app's own pop-up for every date, month and time field. The real field stays and keeps its value: this only replaces the phone's pop-up.
import { today } from './logic.js';

const $ = s => document.querySelector(s);
// The old Japanese month names, January first.
const OLD_NAMES = [['睦月', 'Mutsuki'], ['如月', 'Kisaragi'], ['弥生', 'Yayoi'], ['卯月', 'Uzuki'], ['皐月', 'Satsuki'], ['水無月', 'Minazuki'],
  ['文月', 'Fumizuki'], ['葉月', 'Hazuki'], ['長月', 'Nagatsuki'], ['神無月', 'Kannazuki'], ['霜月', 'Shimotsuki'], ['師走', 'Shiwasu']];
// The old Japanese clock names two hours after each animal, starting with the Rat at 11 PM.
const ANIMALS = [['子', 'Rat'], ['丑', 'Ox'], ['寅', 'Tiger'], ['卯', 'Rabbit'], ['辰', 'Dragon'], ['巳', 'Snake'],
  ['午', 'Horse'], ['未', 'Goat'], ['申', 'Monkey'], ['酉', 'Rooster'], ['戌', 'Dog'], ['亥', 'Boar']];
const WEEK = ['日Sun', '月Mon', '火Tue', '水Wed', '木Thu', '金Fri', '土Sat'];
let field, year, month; // the field being filled and the month on show, 0 to 11
let minutes; // the time on show, counted from midnight

const months = () => field.type === 'month', times = () => field.type === 'time';
const name = (options, m = month, d = 1) => new Date(year, m, d).toLocaleDateString(undefined, options);
const written = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const read = time => time.split(':').reduce((h, m) => h * 60 + Number(m), 0);
function drawTime() {
  const hour = Math.floor(minutes / 60), minute = minutes % 60, noon = hour >= 12 ? 720 : 0;
  const [kanji, animal] = ANIMALS[Math.floor((hour + 1) % 24 / 2)];
  const cell = (at, text, label, extra = '') => `<button type="button" data-at="${at}" aria-label="${label}" aria-pressed="${at === minutes}" class="${extra}">${text}</button>`;
  $('#cal-title').textContent = new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  $('#cal-old').innerHTML = `<span lang="ja" aria-hidden="true">${kanji}の刻</span> Hour of the ${animal}`;
  $('#calendar').classList.toggle('night', hour < 6 || hour >= 18);
  $('#cal-days').innerHTML = cell(minutes % 720, '<span lang="ja">午前</span> AM', 'AM', 'half') + cell(minutes % 720 + 720, '<span lang="ja">午後</span> PM', 'PM', 'half')
    + '<h3><span lang="ja" aria-hidden="true">時</span> Hour</h3>' + Array.from({ length: 12 }, (_, h) => cell(noon + h * 60 + minute, h || 12, `${h || 12} o’clock`)).join('')
    + '<h3><span lang="ja" aria-hidden="true">分</span> Minute</h3>' + Array.from({ length: 12 }, (_, i) => cell(hour * 60 + i * 5, String(i * 5).padStart(2, '0'), `${i * 5} minutes`)).join('');
}
function draw() {
  $('#cal-days').className = field.type;
  $('#cal-week').hidden = field.type !== 'date';
  $('#cal-done').hidden = !times();
  $('#cal-clear').textContent = times() ? 'Clear Time' : 'Clear Date';
  $('#cal-prev use').setAttribute('href', times() ? '#i-minus' : '#i-chevron');
  $('#cal-next use').setAttribute('href', times() ? '#i-plus' : '#i-chevron');
  $('#cal-prev').ariaLabel = times() ? 'One minute earlier' : months() ? 'Previous year' : 'Previous month';
  $('#cal-next').ariaLabel = times() ? 'One minute later' : months() ? 'Next year' : 'Next month';
  $('#cal-today').textContent = times() ? 'Now' : months() ? 'This Month' : 'Today';
  $('#calendar').classList.remove('night');
  if (times()) return drawTime();
  const now = today(), cell = (value, text, label, extra = '') => `<button type="button" data-pick="${value}" aria-label="${label}" aria-pressed="${value === field.value}"
    ${now.startsWith(value) ? 'aria-current="date"' : ''} class="${extra}">${text}</button>`;
  $('#cal-title').textContent = months() ? year : name({ month: 'long', year: 'numeric' });
  $('#cal-old').innerHTML = months() ? '' : `<span lang="ja" aria-hidden="true">${OLD_NAMES[month][0]}</span> ${OLD_NAMES[month][1]}`;
  if (months()) {
    $('#cal-days').innerHTML = OLD_NAMES.map(([kanji], m) => cell(today(new Date(year, m, 1)).slice(0, 7),
      `${name({ month: 'short' }, m)}<span lang="ja">${kanji}</span>`, name({ month: 'long', year: 'numeric' }, m))).join('');
    return;
  }
  const first = new Date(year, month, 1).getDay(), days = new Date(year, month + 1, 0).getDate();
  $('#cal-days').innerHTML = '<span></span>'.repeat(first) + Array.from({ length: days }, (_, i) =>
    cell(today(new Date(year, month, i + 1)), i + 1, name({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }, month, i + 1), ['sun-day', '', '', '', '', '', 'sat-day'][(first + i) % 7])).join('');
}

function open(input) {
  field = input;
  if (times()) minutes = read(input.value || '09:00');
  else {
    const [y, m] = (input.value || today()).split('-').map(Number);
    [year, month] = [y, m - 1];
  }
  $('#cal-clear').hidden = input.required || months();
  draw();
  $('#calendar').showModal();
}
function pick(value) {
  field.value = value;
  // The app listens for these, as it does when the phone's own pop-up is used.
  for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
  $('#calendar').close();
}

// Stopping the label's click keeps the phone's pop-up shut (style.css sends taps on the field to its label).
document.addEventListener('click', e => {
  const input = e.target.closest('label')?.querySelector('input[type=date], input[type=month], input[type=time]');
  if (!input) return;
  e.preventDefault();
  document.activeElement.blur(); // closes the keyboard
  open(input);
});
$('#cal-week').innerHTML = WEEK.map(d => `<span><span lang="ja">${d[0]}</span>${d.slice(1)}</span>`).join('');
$('#calendar').addEventListener('click', e => {
  if (e.target === $('#calendar')) return $('#calendar').close(); // outside the card
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.pick) return pick(b.dataset.pick);
  if (b.id === 'cal-done') return pick(written(minutes));
  if (b.dataset.at || (times() && (b.dataset.step || b.id === 'cal-today'))) {
    const place = [...$('#cal-days').querySelectorAll('button')].indexOf(b), now = new Date();
    minutes = b.dataset.at ? Number(b.dataset.at) : b.dataset.step ? (minutes + Number(b.dataset.step) + 1440) % 1440 : now.getHours() * 60 + now.getMinutes();
    drawTime();
    if (place >= 0) $('#cal-days').querySelectorAll('button')[place].focus(); // redrawing took the focus away
    return;
  }
  if (b.dataset.step) {
    const d = new Date(year, month + b.dataset.step * (months() ? 12 : 1), 1);
    [year, month] = [d.getFullYear(), d.getMonth()];
    draw();
  } else if (b.id === 'cal-today') pick(today().slice(0, months() ? 7 : 10));
  else if (b.id === 'cal-clear') pick('');
  else $('#calendar').close();
});
