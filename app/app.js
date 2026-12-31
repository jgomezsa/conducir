'use strict';
// Spaced repetition with a real interval per card, same rules as the "translate" study app.
const GOOD_MIN = 1.5, GOOD_MAX = 2.5;   // growth for a right answer: slowest ... fastest
const FUZZ = 0.12;                      // random +-12% so cards spread over different days
const BAD_DIV = 4, MIN_IV = 1;          // wrong: interval / 4, at least 1 day
const LEARNED_DAYS = 64;
const SPEED_DEFAULT = 1, SPEED_MIN_SAMPLES = 15;
const KEY = 'teorico-b-v1';
const CATS = [['1d', 1, '#d1453b'], ['3d', 3, '#e8833a'], ['1s', 7, '#e3b21e'], ['1m', 30, '#8bc34a'], ['3m', 90, '#2e9d57'], ['+3m', Infinity, '#5b6fd6']];

const $ = (id) => document.getElementById(id);
const byId = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));
let state = load(), session = null;

// ---------- storage ----------
function defaultState() {
  return { cards: {}, settings: { newPerDay: 20, official: true, extra: true, mix: false }, daily: { day: today(), newDone: 0, more: 0 } };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.cards) return { ...defaultState(), ...s, settings: { ...defaultState().settings, ...s.settings } };
  } catch (e) { /* storage unavailable or corrupt: start fresh */ }
  return defaultState();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('could not save', e); }
}
function today() {                       // local calendar day number
  const d = new Date();
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
}
function rollDay() {
  if (state.daily.day !== today()) state.daily = { day: today(), newDone: 0, more: 0 };
}

// ---------- cards ----------
const enabled = (q) => (q.official ? state.settings.official : state.settings.extra);
function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
// fixed pseudo-random order, so topics are mixed
const ordered = [...QUESTIONS].sort((a, b) => hash(a.id) - hash(b.id));
function unstarted() {
  const u = ordered.filter((q) => enabled(q) && !state.cards[q.id]);
  return state.settings.mix ? u : u.sort((a, b) => b.official - a.official);
}
const dueCards = () => Object.entries(state.cards)
  .filter(([id, c]) => byId[id] && enabled(byId[id]) && (c.due <= today() || c.again))
  .sort((a, b) => (b[1].again || 0) - (a[1].again || 0) || a[1].due - b[1].due || a[1].iv - b[1].iv)
  .map(([id]) => id);
const newLeft = () => Math.max(0, state.settings.newPerDay + state.daily.more - state.daily.newDone);

// ---------- scheduling ----------
// Answer time is divided by the length of the text, then compared with the learner's own median.
function pace(q, seconds) { return seconds / (3 + (q.q.length + q.options.join('').length) / 15); }
function goodFactor(p) {
  const a = Object.values(state.cards).map((c) => c.p).filter(Boolean).sort((x, y) => x - y);
  const med = a.length < SPEED_MIN_SAMPLES ? SPEED_DEFAULT : a[a.length >> 1];
  const k = Math.min(1, Math.max(0, 0.5 + Math.log2(Math.max(0.05, p) / med) / 2));
  return GOOD_MAX - k * (GOOD_MAX - GOOD_MIN);
}
function grade(q, result, seconds) {     // result: 'good' | 'unsure' | 'bad'
  const t = today();
  let c = state.cards[q.id];
  if (!c) { c = state.cards[q.id] = { iv: MIN_IV, due: t, seen: 0, lapses: 0 }; state.daily.newDone++; }
  const fz = 1 + (Math.random() * 2 - 1) * FUZZ;
  if (result === 'good') { const p = pace(q, seconds); c.iv *= goodFactor(p) * fz; c.p = Math.round(p * 100) / 100; }
  if (result === 'bad') { c.iv = Math.max(MIN_IV, (c.iv / BAD_DIV) * fz); c.lapses++; }
  c.seen++;
  c.last = Date.now();
  delete c.again;
  c.due = t + Math.max(1, Math.round(c.iv));
}

// ---------- home ----------
function showView(v) {
  for (const s of document.querySelectorAll('.view')) s.classList.toggle('hidden', s.id !== v);
}
function renderHome() {
  session = null;
  rollDay();
  const due = dueCards().length, left = unstarted().length, nw = Math.min(newLeft(), left);
  $('due-count').textContent = due;
  $('new-count').textContent = nw;
  $('learned-count').textContent = Object.values(state.cards).filter((c) => c.iv >= LEARNED_DAYS).length;
  $('start').classList.toggle('hidden', due + nw === 0);
  $('done-msg').classList.toggle('hidden', due + nw > 0);
  const step = Math.min(state.settings.newPerDay || 10, left);
  $('more-new').textContent = `+ ${step} preguntas nuevas más hoy`;
  $('more-new').classList.toggle('hidden', left === 0);
  renderChart();
  renderForecast();
  renderGoogle();
  showView('home');
}
function renderChart() {
  const legend = '<div class="legend">' + CATS.map((c) => `<span><i style="background:${c[2]}"></i>${c[0]}</span>`).join('') + '<span><i style="background:var(--line)"></i>sin ver</span></div>';
  const rows = [['Oficiales', true], ['No oficiales', false]].map(([label, official]) => {
    const list = QUESTIONS.filter((q) => q.official === official), counts = CATS.map(() => 0);
    for (const q of list) { const c = state.cards[q.id]; if (c) counts[CATS.findIndex((k) => c.iv <= k[1])]++; }
    const seen = counts.reduce((a, b) => a + b, 0);
    const segs = counts.map((n, i) => (n ? `<div style="width:${(100 * n) / list.length}%;background:${CATS[i][2]}" title="${CATS[i][0]}: ${n}"></div>` : '')).join('');
    return `<div class="row"><span>${label}</span><div class="track">${segs}</div><span class="muted">${seen} / ${list.length}</span></div>`;
  });
  $('chart').innerHTML = legend + rows.join('');
}
function renderForecast() {
  const t = today(), n = Array(10).fill(0);
  for (const [id, c] of Object.entries(state.cards)) {
    if (!byId[id] || !enabled(byId[id])) continue;
    const d = Math.max(0, c.due - t);
    if (d < 10) n[d]++;
  }
  const max = Math.max(1, ...n);
  $('forecast').innerHTML = n.map((v, i) => `<span>${v || ''}<div style="height:${Math.round((60 * v) / max)}px"></div>${i === 0 ? 'hoy' : '+' + i}</span>`).map((h) => `<div>${h}</div>`).join('');
}

// ---------- study ----------
function startSession() {
  rollDay();
  const queue = [...dueCards(), ...unstarted().slice(0, newLeft()).map((q) => q.id)]
    .map((id) => {                       // only a repetition if its scheduled day has not come yet
      const c = state.cards[id];
      return { id, practice: !!(c && c.again && c.due > today()) };
    });
  if (!queue.length) return renderHome();
  session = { queue, pos: 0, repeated: new Set(queue.filter((i) => i.practice).map((i) => i.id)) };
  showCard();
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function showCard() {
  const item = session.queue[session.pos], q = byId[item.id], c = state.cards[q.id];
  Object.assign(session, { answered: false, t0: Date.now() });
  showView('study');
  $('bar').style.width = `${(100 * session.pos) / session.queue.length}%`;
  $('pos').textContent = `${session.pos + 1} / ${session.queue.length}`;
  $('tag').textContent = q.official ? 'Oficial DGT' : 'No oficial';
  $('interval').textContent = item.practice ? 'repaso extra' : c ? `intervalo ${Math.round(c.iv)} d` : 'nueva';
  $('photo').classList.toggle('hidden', !q.img);
  if (q.img) $('photo').src = q.img; else $('photo').removeAttribute('src');
  $('credit').textContent = q.credit || '';
  $('question').textContent = q.q;
  $('options').replaceChildren(...shuffle(q.options.map((text, i) => ({ text, i }))).map((o, n) => {
    const b = document.createElement('button');
    b.dataset.i = o.i;
    b.textContent = o.text;
    b.insertAdjacentHTML('beforeend', `<kbd>${n + 1}</kbd>`);
    b.onclick = () => answer(o.i);
    return b;
  }));
  $('unsure').setAttribute('aria-pressed', 'false');
  $('unsure').disabled = false;
  $('result').classList.add('hidden');
  window.scrollTo(0, 0);
}
function answer(i) {
  if (!session || session.answered) return;
  session.answered = true;
  const item = session.queue[session.pos], q = byId[item.id];
  const unsure = $('unsure').getAttribute('aria-pressed') === 'true';
  const result = i !== q.answer ? 'bad' : unsure ? 'unsure' : 'good';
  if (!item.practice) grade(q, result, (Date.now() - session.t0) / 1000);
  const c = state.cards[q.id];
  if (item.practice) { delete c.again; c.last = Date.now(); }
  else if (result !== 'good' && !session.repeated.has(q.id)) {      // once more at the end of the session
    session.repeated.add(q.id);
    session.queue.push({ id: q.id, practice: true });
    c.again = 1;
  }
  save();
  for (const b of $('options').children) {
    b.disabled = true;
    const k = Number(b.dataset.i);
    if (k === q.answer) b.classList.add('right'); else if (k === i) b.classList.add('wrong');
  }
  $('unsure').disabled = true;
  const next = item.practice ? '' : ` Vuelve en ${c.due - today()} d.`;
  $('verdict').textContent = { good: 'Correcto.', unsure: 'Correcto, pero con dudas.', bad: 'Incorrecto.' }[result] + next;
  $('explanation').textContent = q.explanation || '';
  $('source').textContent = q.source || '';
  $('result').classList.remove('hidden');
  $('next').focus({ preventScroll: true });
}
function nextCard() {
  if (!session || !session.answered) return;
  session.pos++;
  if (session.pos >= session.queue.length) { renderHome(); sync(); } else showCard();   // finished: save to Google
}
function toggleUnsure() {
  if (!session || session.answered) return;
  $('unsure').setAttribute('aria-pressed', String($('unsure').getAttribute('aria-pressed') !== 'true'));
}

// ---------- start and exit ----------
// The first press after opening the page downloads the progress from Google before building the session.
async function afterSync(then) {
  if (googleReady() && !synced && !offline) {
    await sync();
    if (!synced) return renderHome();               // stay here: the error is shown
  }
  then();
}
function moreNew() { rollDay(); state.daily.more += state.settings.newPerDay || 10; save(); startSession(); }
function exitToHome() {
  const studying = !!session;
  renderHome();
  if (studying) sync();
}

// ---------- settings ----------
function renderSettings() {
  session = null;
  const s = state.settings;
  $('set-new').value = s.newPerDay;
  $('set-off').checked = s.official;
  $('set-extra').checked = s.extra;
  $('set-mix').checked = s.mix;
  $('n-off').textContent = QUESTIONS.filter((q) => q.official).length;
  $('n-extra').textContent = QUESTIONS.filter((q) => !q.official).length;
  renderGoogle();
  showView('settings');
}
$('set-new').onchange = (e) => { state.settings.newPerDay = Math.min(200, Math.max(0, Math.round(Number(e.target.value) || 0))); state.settingsAt = Date.now(); save(); };
for (const [id, k] of [['set-off', 'official'], ['set-extra', 'extra'], ['set-mix', 'mix']])
  $(id).onchange = (e) => { state.settings[k] = e.target.checked; state.settingsAt = Date.now(); save(); };
$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
  a.download = 'progreso-teorico-b.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async (e) => {
  try {
    const s = JSON.parse(await e.target.files[0].text());
    if (!s.cards) throw new Error('no cards');
    if (!confirm('¿Sustituir el progreso actual por el del archivo?')) return;
    state = { ...defaultState(), ...s };
    save(); renderHome();
  } catch (err) { alert('Ese archivo no es una copia del progreso.'); }
  e.target.value = '';
};

// ---------- wiring ----------
$('start').onclick = () => afterSync(startSession);
$('more-new').onclick = () => afterSync(moreNew);
$('start-offline').onclick = () => { offline = true; startSession(); };
$('sync-now').onclick = () => sync();
$('unsure').onclick = toggleUnsure;
$('next').onclick = nextCard;
$('quit').onclick = $('nav-home').onclick = exitToHome;
$('nav-settings').onclick = renderSettings;
document.addEventListener('keydown', (e) => {
  if (!session || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n' || e.key === 'N') toggleUnsure();
  else if (!session.answered && /^[1-3]$/.test(e.key)) $('options').children[e.key - 1].click();
  else if (session.answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nextCard(); }
});
renderHome();
if (googleReady()) loadGsi().catch(() => {});   // ready before the first press
