'use strict';
{
/* =====================================================================
   1. HELPERS
   ===================================================================== */
const $ = (sel) => document.querySelector(sel);
// Turns any text into safe text, so notes and imported data never become HTML.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const shuffle = (list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
// Dates are local YYYY-MM-DD text, never UTC.
const dateText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => dateText(new Date());
const addDays = (text, n) => { const [y, m, d] = text.split('-').map(Number); return dateText(new Date(y, m - 1, d + n)); };
const isDate = (t) => typeof t === 'string' && /^\d{4}-\d\d-\d\d$/.test(t);
const niceDate = (t) => { const [y, m, d] = t.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };

/* =====================================================================
   2. WORD DATA (from words.js)
   ===================================================================== */
const LEVELS = ['hard', 'medium', 'low'];
const LEVEL_NAME = { hard: 'Hard', medium: 'Medium', low: 'Low' };
const LESSONS = [...new Set(WORDS.map((w) => w.lesson))].filter((l) => l <= 25);
// Premium sets use numbers above 100. Only their names are here: the cards are locked in premium.js.
const SETS = [
  { id: 101, name: 'Greetings', about: 'Every greeting from class' },
  { id: 102, name: 'What do you say?', about: 'Replies and situations' },
  { id: 103, name: 'Names and self-introduction', about: 'さん, さま, requests, bows' },
  { id: 104, name: 'Numbers', about: '0 to 10 crore' },
  { id: 105, name: 'Time', about: 'O’clock, hours, minutes' },
  { id: 106, name: 'Calendar', about: 'Days, months, weeks, years' },
  { id: 107, name: 'Counters: no change', about: 'ばん だい まい にん つ' },
  { id: 108, name: 'Counters: K sounds', about: 'こ かい けん' },
  { id: 109, name: 'Counters: S sounds', about: 'さい さつ ちゃく そく' },
  { id: 110, name: 'Counters: H sounds', about: 'ほん はい ひき' },
];
const setInfo = Object.fromEntries(SETS.map((x) => [x.id, x]));
const isExtra = (w) => w.lesson > 25;
const lessonName = (l) => (setInfo[l] ? setInfo[l].name : 'Lesson ' + l);
const place = new Map(WORDS.map((w, i) => [w.id, i]));
const known = (id) => !!byId[id] || /^X1\d\d-\d{3}$/.test(id); // also keeps progress on premium cards while they are locked
const TOPICS = ['Introducing yourself', 'Things around you', 'Places and shopping', 'Time and daily routine', 'Going places', 'Eating and doing', 'Giving and tools', 'Describing things', 'Likes and reasons', 'Where things are',
  'Counting and family', 'Seasons, comparing', 'Wants and activities', 'Everyday actions', 'Using and knowing', 'Body, getting around', 'Health and duties', 'Hobbies, abilities', 'Experiences', 'Casual speech',
  'Opinions and news', 'Clothes and homes', 'On the street', 'Giving and helping', 'Plans and goodbyes'];
const byId = Object.fromEntries(WORDS.map((w) => [w.id, w]));

/* =====================================================================
   3. STORAGE: localStorage for learning data, cookies for preferences
   ===================================================================== */
const KEY = 'jpApp.v1';
const emptyData = () => ({ version: 1, words: {}, revision: {}, history: {}, session: null, prefs: {} });
let data = emptyData();

// Checks saved or imported data. Returns a clean copy, or null if it is not ours.
function cleanData(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || typeof raw.words !== 'object') return null;
  const out = emptyData(), num = (n) => (Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);
  for (const [id, r] of Object.entries(raw.words || {})) {
    if (known(id) && r) out.words[id] = { level: LEVELS.includes(r.level) ? r.level : '', ok: num(r.ok), no: num(r.no), last: isDate(r.last) ? r.last : '' };
  }
  for (const [id, r] of Object.entries(raw.revision || {})) {
    if (known(id) && r) out.revision[id] = { added: isDate(r.added) ? r.added : today(), next: isDate(r.next) ? r.next : today(), step: Math.min(num(r.step), 4), note: String(r.note ?? '').slice(0, 200) };
  }
  for (const [d, r] of Object.entries(raw.history || {})) if (isDate(d) && r) out.history[d] = { done: num(r.done), ok: num(r.ok) };
  const s = raw.session;
  if (s && Array.isArray(s.cards) && s.cards.length && Array.isArray(s.res) && s.res.length < s.cards.length &&
      s.cards.every((c) => c && known(c.id) && (!c.opts || (Array.isArray(c.opts) && c.opts.every(known)))) && ['card', 'choice', 'type'].includes(s.mode) &&
      (s.mode !== 'choice' || s.cards.every((c) => c.opts))) {
    out.session = { title: String(s.title), mode: s.mode, timer: num(s.timer), cards: s.cards, res: s.res.map((x) => (x ? 1 : 0)) };
  }
  if (raw.prefs && typeof raw.prefs === 'object') for (const k in PREF_DEFAULT) if (typeof raw.prefs[k] === 'string') out.prefs[k] = raw.prefs[k];
  return out;
}
const PREF_DEFAULT = { theme: 'system', romaji: 'on', count: '20', timer: '0', lesson: '1', voice: 'on', sound: 'on', motion: 'on' };

function notice(text) { $('#notice').textContent = text; $('#notice').hidden = !text; }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; }
  catch (e) { notice('This browser is blocking storage, so your progress will be lost when you close the page.'); return false; }
}
function load() {
  let text = null;
  try { text = localStorage.getItem(KEY); } catch (e) { notice('This browser is blocking storage, so your progress will be lost when you close the page.'); return; }
  if (!text) return;
  let clean = null;
  try { clean = cleanData(JSON.parse(text)); } catch (e) { /* broken text */ }
  if (clean) data = clean;
  else {
    try { localStorage.setItem(KEY + '.broken', text); } catch (e) { /* no space */ }
    notice('Your saved data could not be read, so the app started fresh. If you have a backup, import it in Settings.');
  }
}

function readCookie(name) {
  try { const m = document.cookie.split('; ').find((c) => c.startsWith('jpApp_' + name + '=')); return m ? decodeURIComponent(m.split('=')[1]) : null; }
  catch (e) { return null; }
}
function writeCookie(name, value, age = 31536000) {
  try { document.cookie = `jpApp_${name}=${encodeURIComponent(value)}; max-age=${age}; path=/; SameSite=Lax`; } catch (e) { /* cookies blocked */ }
}
// Preferences: a cookie first, localStorage if cookies do not work.
const pref = (name) => readCookie(name) ?? data.prefs[name] ?? PREF_DEFAULT[name];
function setPref(name, value) {
  value = String(value);
  writeCookie(name, value);
  if (readCookie(name) === value) delete data.prefs[name]; else data.prefs[name] = value;
  save(); applyPrefs();
}
function applyPrefs() {
  const t = pref('theme'), root = document.documentElement;
  if (t === 'light' || t === 'dark') { root.dataset.theme = t; root.dataset.mine = '1'; }
  else if (root.dataset.mine) { delete root.dataset.theme; delete root.dataset.mine; }
  root.classList.toggle('still', pref('motion') === 'off');
  root.classList.toggle('noro', pref('romaji') === 'off');
}

/* =====================================================================
   4. LEARNING LOGIC: levels, revision dates, scores
   ===================================================================== */
const GAP = [1, 3, 7, 14, 30]; // days between revisions
const levelOf = (id) => data.words[id]?.level || '';
const record = (id) => (data.words[id] ??= { level: '', ok: 0, no: 0, last: '' });
const withLevel = (lv) => WORDS.filter((w) => levelOf(w.id) === lv);
const revisionWords = () => WORDS.filter((w) => data.revision[w.id]);
const dueWords = () => revisionWords().filter((w) => data.revision[w.id].next <= today());

function setLevel(id, lv) { const r = record(id); r.level = r.level === lv ? '' : lv; save(); }
function addRevision(id) { data.revision[id] ??= { added: today(), next: today(), step: 0, note: '' }; }
function toggleRevision(id) { if (data.revision[id]) delete data.revision[id]; else addRevision(id); save(); }

// Records one answer. A due revision word moves on; a wrong answer goes back to 1 day.
function score(id, ok) {
  const t = today(), r = record(id), h = (data.history[t] ??= { done: 0, ok: 0 }), v = data.revision[id];
  r.last = t; ok ? r.ok++ : r.no++; h.done++; if (ok) h.ok++;
  if (v && !ok) { v.next = addDays(t, GAP[0]); v.step = 1; }
  else if (v && v.next <= t) { v.next = addDays(t, GAP[v.step]); v.step = Math.min(v.step + 1, GAP.length - 1); }
}
function streak() {
  let d = today(), n = 0;
  if (!data.history[d]) d = addDays(d, -1);
  while (data.history[d]) { n++; d = addDays(d, -1); }
  return n;
}

/* =====================================================================
   5. ANSWERS: wrong options and typed answers
   ===================================================================== */
const SKIP = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'is', 'be', 'my', 'someone', 'else', 's', 'for']);
// "Aか［B］" can be written with or without the part in brackets.
function forms(text) {
  const list = text.includes(' / ') ? [text.replace(/\//g, '')] : [];
  for (const part of text.split(/\s*\/\s*/)) {
    list.push(part.replace(/[［\[（(].*?[］\]）)]/g, ''), part.replace(/[［\[\]］（()）]/g, ''));
    for (const m of part.matchAll(/[（(](.*?)[）)]/g)) list.push(m[1]);
  }
  return list;
}
const plain = (s) => s.toLowerCase().normalize('NFC').replace(/[\s　、。，．.,!！?？…・·'’‘"“”~～〜\-［］\[\]（）()]/g, '');
const toHira = (s) => plain(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const kanaOf = (w) => [...new Set(forms(w.jp).map(toHira).filter(Boolean))];
const kana = new Map(WORDS.map((w) => [w.id, kanaOf(w)]));
const meaningOf = (w) => new Set((w.en.toLowerCase().match(/[a-z]+/g) || []).filter((t) => !SKIP.has(t)));
const meaningWords = new Map(WORDS.map((w) => [w.id, meaningOf(w)]));

// True when two words could both be a correct answer.
function clash(a, b) {
  if (a.en === b.en || kana.get(a.id).some((k) => kana.get(b.id).includes(k))) return true;
  if (a.same && a.same === b.same) return true;
  if (a.pool || b.pool) return false;
  const other = meaningWords.get(b.id);
  return [...meaningWords.get(a.id)].some((t) => other.has(t));
}
// Greetings and counters get close wrong options: the same counter with another number, or the same number with another counter.
function extraOptions(w) {
  const ok = shuffle(WORDS.filter((x) => isExtra(x) && x.id !== w.id && !clash(w, x))), set = ok.filter((x) => x.lesson === w.lesson);
  if (!w.pool) return [...set, ...ok];
  const mates = ok.filter((x) => x.pool === w.pool);
  if (!w.n) return [...mates, ...set, ...ok];
  const far = new Map(mates.map((x) => [x.id, Math.abs(x.n - w.n) + Math.random() * 3]));
  mates.sort((a, b) => far.get(a.id) - far.get(b.id));
  const twin = ok.filter((x) => x.pool !== w.pool && x.n === w.n && x.pool !== 'num' && (w.lesson >= 107 ? x.lesson >= 107 : x.lesson === w.lesson));
  return [...mates.slice(0, 2), ...twin, ...mates.slice(2), ...set];
}
function makeOptions(w) {
  const ok = WORDS.filter((x) => !isExtra(x) && x.id !== w.id && !clash(w, x)), known = (x) => x.lesson <= w.lesson + 2, same = (x) => x.type === w.type;
  const list = [...shuffle(ok.filter((x) => same(x) && known(x))), ...shuffle(ok.filter((x) => same(x) && !known(x))), ...shuffle(ok.filter((x) => !same(x)))];
  const pick = [];
  for (const x of isExtra(w) ? extraOptions(w) : list) { if (pick.every((p) => !clash(p, x))) pick.push(x); if (pick.length === 3) break; }
  return shuffle([w, ...pick]).map((x) => x.id);
}
const LONG = { 'ā': '(?:ā|aa|a)', 'ī': '(?:ī|ii|i)', 'ū': '(?:ū|uu|u)', 'ē': '(?:ē|ee|ei|e)', 'ō': '(?:ō|ou|oo|o)' };
function typedOk(w, dir, input) {
  if (!plain(input)) return false;
  if (dir !== 'ej') {
    const tidy = (s) => plain(s.trim().replace(/^(to|a|an|the)\s+/i, ''));
    if (w.v !== undefined && /^[\d,\s]+$/.test(input)) return Number(input.replace(/\D/g, '')) === w.v;
    if (w.v !== undefined) return [w.en.replace(/\(.*\)/, ''), (w.en.match(/\((.*)\)/) || [])[1] || ''].some((t) => t && plain(t) === plain(input));
    if (w.pool && w.pool !== 'clock' && /^\d/.test(w.en) && w.v === undefined) {
      const got = input.toLowerCase().match(/\d+|[a-z]+/g) || [], one = (t) => t.replace(/s$/, '');
      return got[0] === w.en.match(/^\d+/)[0] && got.slice(1).some((t) => (w.en.toLowerCase().match(/[a-z]+/g) || []).map(one).includes(one(t)));
    }
    const all = (isExtra(w) ? [w.en.replace(/\(.*?\)/g, '')] : forms(w.en)).flatMap((f) => [f, ...f.split(',')]).map(tidy).filter(Boolean);
    return all.includes(tidy(input)) || tidy(w.en) === tidy(input);
  }
  if (kana.get(w.id).includes(toHira(input))) return true;
  input = input.toLowerCase().replace(/cch/g, 'tch').replace(/m(?=[bp])/g, 'n');
  return forms(w.romaji.replace(/cch/g, 'tch')).map(plain).filter(Boolean).some((r) => new RegExp('^' + [...r].map((c) => LONG[c] || c.replace(/[^\p{L}\p{N}]/u, '')).join('') + '$').test(plain(input)));
}
// Hides the answer if the English hint contains it.
const enPrompt = (w) => { const base = w.jp.replace(/［.*?］|（.*?）|[～。]/g, '').trim(); const text = base.length > 1 ? w.en.split(base).join('＿＿') : w.en; return text.replace(/＿/g, '').trim() ? text : w.en; };

/* =====================================================================
   6. PRACTICE SESSION
   ===================================================================== */
const setup = { from: 'lessons', lessons: [], level: 'all', type: 'all', script: 'all', order: 'random', mode: 'choice', dir: 'mix' };
let result = null, answered = null, undo = null, ticker = 0, flipped = false;

function matches() {
  return WORDS.filter((w) => (setup.from === 'random' ? !isExtra(w) || LEVELS.includes(setup.level) : setup.lessons.includes(w.lesson)) &&
    (setup.level === 'all' || (levelOf(w.id) || 'none') === setup.level) &&
    (setup.type === 'all' || w.type === setup.type) && (setup.script === 'all' || w.script === setup.script));
}
function startSession(words, title, opts = {}) {
  const mode = opts.mode || setup.mode, count = opts.count ?? 0, order = opts.order || 'random';
  let list = shuffle(words); if (count) list = list.slice(0, count);
  if (order === 'lesson') list.sort((a, b) => place.get(a.id) - place.get(b.id));
  data.session = { title, mode, timer: Number(pref('timer')), res: [], cards: list.map((w) => {
    const dir = mode === 'type' && w.pool === 'reply' ? 'ej' : opts.dir ? opts.dir : setup.dir === 'mix' || (setup.dir === 'li' && !japaneseVoice()) ? (Math.random() < 0.5 ? 'je' : 'ej') : setup.dir;
    return { id: w.id, dir, ...(mode === 'choice' ? { opts: makeOptions(w) } : {}) };
  }) };
  save(); answered = null; flipped = false; spoken = ''; go('play');
}
function answer(ok, info = {}) {
  if (answered) return;
  clearInterval(ticker);
  const s = data.session, c = s.cards[s.res.length];
  undo = JSON.stringify([data.words[c.id] ?? null, data.revision[c.id] ?? null, data.history[today()] ?? null]);
  answered = { ok, card: c, ...info };
  score(c.id, ok); s.res.push(ok ? 1 : 0);
  chime(ok ? 'ok' : 'no');
  finishIfDone(s); save();
}
function finishIfDone(s) {
  if (s.res.length < s.cards.length) return;
  result = { title: s.title, mode: s.mode, total: s.cards.length, ok: s.res.filter(Boolean).length, missed: s.cards.filter((c, i) => !s.res[i]).map((c) => c.id) };
  answered.last = s; data.session = null;
}
// "My answer was right": takes back a wrong mark for a typed answer.
function acceptTyped() {
  const s = data.session || answered.last, id = answered.card.id, [w, v, h] = JSON.parse(undo);
  const level = levelOf(id), stillIn = data.revision[id];
  if (w) data.words[id] = { ...w, level }; else data.words[id] = { level, ok: 0, no: 0, last: '' };
  if (stillIn && v) data.revision[id] = { ...v, note: stillIn.note };
  if (h) data.history[today()] = h; else delete data.history[today()];
  score(id, true); s.res[s.res.length - 1] = 1; answered.ok = true;
  finishIfDone(s); save(); render();
}
function next() { answered = null; flipped = false; howOpen = false; if (data.session) render(); else { chime('done'); go('result'); } }

/* =====================================================================
   7. SCREENS
   ===================================================================== */
const seg = (name, value, items) => `<div class="seg">${items.map(([v, t]) => `<button type="button" data-act="set" data-k="${name}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${t}</button>`).join('')}</div>`;
const field = (label, html) => `<fieldset><legend>${label}</legend>${html}</fieldset>`;
const marksInner = (id) => LEVELS.map((l) => `<button class="${l}" data-act="level" data-id="${id}" data-v="${l}" aria-pressed="${levelOf(id) === l}">${LEVEL_NAME[l]}</button>`).join('') +
  `<button data-act="rev" data-id="${id}" aria-pressed="${!!data.revision[id]}">${data.revision[id] ? '✓ In revision' : '+ Revision'}</button>`;
const marks = (id) => `<div class="marks" data-marks="${id}">${marksInner(id)}</div>`;
const say = (id) => `<button class="say" data-act="say" data-id="${id}" aria-label="Hear ${esc(byId[id].jp)}"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6"/></svg></button>`;
const row = (w, extra = '') => `<div class="row"><div class="with-say">${say(w.id)}<div><span class="jp">${esc(w.jp)}</span> <span class="ro">${esc(w.romaji)}</span><div>${esc(w.en)} <span class="mut small">· ${isExtra(w) ? lessonName(w.lesson) : 'L' + w.lesson}${w.group ? ' · Group ' + w.group : ''}</span></div>${w.note ? `<div class="note">${esc(w.note)}</div>` : ''}</div></div>${marks(w.id)}${extra}</div>`;
let levelTab = 'hard', query = '', revQuery = '', shown = 50, confirmBox = '', pending = null, backup = '';
const filter = { lesson: 'all', level: 'all', type: 'all', script: 'all' };

let moreOpen = false;
// A glass ball that fills with water. pc is 0 to 100.
const WAVE = 'M-100 3Q-87.5-3-75 3T-50 3T-25 3T0 3T25 3T50 3T75 3T100 3T125 3T150 3V120H-100z';
const orb = (pc, inside) => `<div class="orb"><svg viewBox="0 0 100 100" aria-hidden="true"><clipPath id="ball"><circle cx="50" cy="50" r="46"/></clipPath><circle class="glass" cx="50" cy="50" r="46"/><g clip-path="url(#ball)"><g transform="translate(0 ${pc ? 100 - Math.max(10, pc * 1.06) : 112})"><path class="w2" d="${WAVE}"/><path class="w1" d="${WAVE}"/></g></g><circle class="rim" cx="50" cy="50" r="46"/><path class="shine" d="M17 36A36 36 0 0 1 41 15"/></svg><div>${inside}</div></div>`;
const greeting = () => { const h = new Date().getHours(); return h >= 4 && h < 11 ? ['おはようございます', 'Good morning'] : h >= 11 && h < 18 ? ['こんにちは', 'Hello'] : ['こんばんは', 'Good evening']; };
// The same word all day, a new one tomorrow.
const wordOfDay = () => { const list = WORDS.filter((w) => w.type !== 'expression' && !isExtra(w) && !w.jp.includes('～')); let n = 7; for (const c of today()) n = (n * 31 + c.charCodeAt(0)) % 99991; return list[n % list.length]; };
function weekChart() {
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => addDays(today(), -n)), most = Math.max(10, ...days.map((d) => data.history[d]?.done || 0));
  return `<div class="week">${days.map((d) => { const n = data.history[d]?.done || 0, [y, m, x] = d.split('-').map(Number); return `<div class="${d === today() ? 'now' : ''}"><b>${n || ''}</b><i style="height:${Math.max(4, n / most * 64)}px"></i><span>${new Date(y, m - 1, x).toLocaleDateString('en-IN', { weekday: 'short' })}</span></div>`; }).join('')}</div>`;
}
const lockIcon = () => (premium ? '' : '<svg viewBox="0 0 24 24" aria-label="Premium"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>');
function tile(l, num, name, about = '') {
  const a = WORDS.filter((w) => w.lesson === l), k = a.filter((w) => data.words[w.id]?.ok).length;
  if (setInfo[l] && !premium) return `<button data-act="lesson" data-v="${l}" class="locked">${lockIcon()}<span>${name}<small>${about}</small></span></button>`;
  return `<button data-act="lesson" data-v="${l}">${num ? `<b>${num}</b>` : ''}<span>${name}<small>${about ? about + '<br>' : ''}${k} of ${a.length}</small></span><i><u style="width:${k / a.length * 100}%"></u></i></button>`;
}
const SCENE = `<svg class="scene" viewBox="0 0 1200 460" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><defs><pattern id="wave" width="64" height="32" patternUnits="userSpaceOnUse"><g fill="#15265f" stroke="#5f79c9" stroke-width="1.6"><circle cx="0" cy="32" r="30"/><circle cx="64" cy="32" r="30"/><circle cx="0" cy="32" r="21"/><circle cx="64" cy="32" r="21"/><circle cx="0" cy="32" r="12"/><circle cx="64" cy="32" r="12"/><circle cx="32" cy="48" r="30"/><circle cx="32" cy="48" r="21"/></g></pattern></defs>
  <circle cx="1040" cy="128" r="78" fill="#f6b9c6"/><g fill="#fff"><circle cx="690" cy="70" r="2"/><circle cx="800" cy="130" r="2.4"/><circle cx="905" cy="48" r="2"/><circle cx="1165" cy="52" r="2.4"/><circle cx="610" cy="150" r="1.8"/><circle cx="740" cy="190" r="1.6"/></g>
  <path d="M520 400C700 350 800 230 878 176q22-14 44 0C1000 230 1110 350 1290 400z" fill="#3c59b4"/><path d="M806 236q40-36 72-60 22-14 44 0 34 24 74 60l-30-8-22 22-26-26-20 32-22-30-26 26-20-26z" fill="#fff"/>
  <path d="M380 408q170-62 330-24t300-14 240 20v80H380z" fill="#24408f"/><rect class="sea" y="396" x="-1264" width="2600" height="64" fill="url(#wave)"/></svg>`;

const SCREENS = {
  home() {
    const due = dueWords().length, s = data.session, seen = WORDS.filter((w) => data.words[w.id]?.ok).length;
    const [hello, helloEn] = greeting(), wd = wordOfDay(), pc = seen / WORDS.length * 100;
    return `<div class="hero">${SCENE}<div class="hello"><p>${helloEn}</p><h1>${hello}</h1><p class="lead">${due ? `<b>${due}</b> ${due === 1 ? 'word is' : 'words are'} ready to revise today.` : 'No revision due. Learn some new words.'}</p>
      <div class="btns">${due ? '<button class="btn sun" data-act="revise">Revise now</button>' : ''}${s ? `<button class="btn ${due ? 'ghost' : 'sun'}" data-act="resume">Continue ${esc(s.title)}, ${s.res.length} of ${s.cards.length}</button>` : ''}
      <button class="btn ${due || s ? 'ghost' : 'sun'}" data-act="mode-lessons">Practise by lesson</button><button class="btn ghost" data-act="mode-random">Random</button></div></div></div>
      <div class="stats panel">${orb(pc, `<b>${seen}</b><span>of ${WORDS.length}</span>`)}<div class="nums"><div><b>${WORDS.filter((w) => data.words[w.id]?.last === today()).length}</b>words today</div><div><b>${streak()}</b>day streak</div></div>${weekChart()}</div>
      <div class="panel today"><div><p class="mut">Word of the day</p><p class="jpbig">${esc(wd.jp)} ${say(wd.id)}</p><p><span class="ro">${esc(wd.romaji)}</span> ${esc(wd.en)} <span class="mut">· Lesson ${wd.lesson}</span></p></div>${marks(wd.id)}</div>
      <div><div class="head"><h2>Greetings and counting</h2><div class="btns"><a class="btn" href="#greetings">${lockIcon()}Read greetings</a><a class="btn" href="#counting">${lockIcon()}Counting charts</a></div></div><div class="less sets">${SETS.map((x) => tile(x.id, '', x.name, x.about)).join('')}</div></div>
      <div><h2>Lessons</h2><div class="less">${LESSONS.map((l) => tile(l, l, TOPICS[l - 1])).join('')}</div></div>`;
  },
  practice() {
    const n = matches().length, c = Number(pref('count')), q = c ? Math.min(c, n) : n;
    return `<h1>Practice</h1><div class="panel form">${field('Words from', seg('from', setup.from, [['lessons', 'Lessons I choose'], ['random', 'Random, all lessons']]))}
      ${setup.from === 'lessons' ? field('Lessons', `<div class="seg">${LESSONS.map((l) => `<button data-act="pick" data-v="${l}" aria-pressed="${setup.lessons.includes(l)}">${l}</button>`).join('')}</div><div class="btns" style="margin-top:10px"><button class="btn" data-act="all">Select all</button><button class="btn" data-act="none">Clear</button></div>`) + field('Greetings and counting', !premium ? `<a class="btn" href="#sets">${lockIcon()}Sign in to open these</a>` : `<div class="seg">${SETS.map((x) => `<button data-act="pick" data-v="${x.id}" aria-pressed="${setup.lessons.includes(x.id)}">${x.name}</button>`).join('')}</div>`) : ''}
      ${field('How to practise', seg('mode', setup.mode, [['choice', '4 options'], ['card', 'Flashcard'], ['type', 'Type the answer']]))}
      ${field('Direction', seg('dir', setup.dir, [['mix', 'Mixed'], ['je', 'Japanese → English'], ['ej', 'English → Japanese'], ...(japaneseVoice() ? [['li', 'Listen → English']] : [])]))}
      ${field('Number of questions', seg('p-count', c, [[10, '10'], [20, '20'], [50, '50'], [0, 'All']]))}
      <button class="btn quiet" data-act="filters" aria-expanded="${moreOpen}">${moreOpen ? 'Fewer choices' : 'More choices: level, kind, timer'}</button>${moreOpen ? `
      ${field('Level', seg('level', setup.level, [['all', 'Any'], ['hard', 'Hard'], ['medium', 'Medium'], ['low', 'Low'], ['none', 'Not marked']]))}
      ${field('Kind of word', seg('type', setup.type, [['all', 'All'], ['word', 'Words'], ['verb', 'Verbs'], ['expression', 'Expressions']]))}
      ${field('Script', seg('script', setup.script, [['all', 'Both'], ['hiragana', 'Hiragana'], ['katakana', 'Katakana']]))}
      ${field('Order', seg('order', setup.order, [['random', 'Random'], ['lesson', 'Lesson order']]))}
      ${field('Timer', seg('p-timer', pref('timer'), [[0, 'Off'], [10, '10 seconds'], [20, '20 seconds']]))}` : ''}</div>
      <div class="startbar"><p>${n} ${n === 1 ? 'word matches' : 'words match'} your choices.${data.session ? ' Starting now replaces your unfinished practice.' : ''}</p><button class="btn main" data-act="start" ${n ? '' : 'disabled'}>${n ? `Start ${q} ${q === 1 ? 'question' : 'questions'}` : 'No words match'}</button></div>`;
  },
  play() {
    const s = data.session || answered?.last; if (!s) return go('home');
    if (sessionLocked()) return loginScreen();
    const i = answered ? s.res.length - 1 : s.res.length, c = s.cards[i], w = byId[c.id], je = c.dir !== 'ej', listen = c.dir === 'li', front = je ? w.jp : enPrompt(w), jpBack = !je;
    let body = '';
    const hidden = `<span class="tag">${lessonName(w.lesson)}</span><button class="play-big" data-act="say" data-id="${w.id}" aria-label="Hear the word again"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/></svg></button>`;
    const steps = (answered || flipped) && premium ? premium.steps(w) : '', how = steps ? `<button class="btn" data-act="how" aria-expanded="${howOpen}">${howOpen ? 'Hide the steps' : 'How is it formed?'}</button>` : '', howList = steps && howOpen ? steps : '';
    const face = (text, jp, ask) => `<span class="tag">${lessonName(w.lesson)}${w.group ? ' · Group ' + w.group : ''}</span><span class="big${jp ? '' : ' en'}">${esc(text)}</span><span class="mut">${ask}</span>`;
    if (s.mode === 'card') {
      body = flipped ? `<div class="face turn">${face(je ? w.en : w.jp, jpBack, '')}<span class="ro">${esc(w.romaji)}</span><span class="mut">${esc(je ? w.jp : w.en)}</span>${say(w.id)}</div><div class="btns"><button class="btn" style="flex:1" data-act="knew" data-v="0">I did not know it</button><button class="btn main" style="flex:1" data-act="knew" data-v="1">I knew it</button>${how}</div>${howList}`
        : listen ? `<div class="face">${hidden}<span class="mut">Listen, then turn the card</span><button class="btn main" data-act="flip">Turn the card</button></div>` : `<button class="face" data-act="flip">${face(front, je, 'Tap or press Space to turn the card')}</button>`;
    } else {
      body = listen && !answered ? `<div class="face">${hidden}<span class="mut">Listen. What does it mean?</span></div>` : `<div class="face">${face(front, je, je ? 'What does it mean?' : w.pool === 'reply' ? 'What do you say?' : 'Say it in Japanese')}${je ? say(w.id) : ''}</div>`;
      if (s.mode === 'choice') body += `<div class="opts">${c.opts.map((o, k) => `<button data-act="opt" data-v="${k}" ${answered ? 'disabled' : ''} class="${answered ? (o === c.id ? 'ok' : k === answered.pick ? 'no' : '') : ''}"><b>${k + 1}</b><span>${esc(je ? byId[o].en : byId[o].jp)}</span></button>`).join('')}</div>`;
      else if (!answered) body += `<form class="type" id="typeform"><input class="field" id="typed" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your answer" placeholder="${je ? 'Type the English meaning' : 'Type in kana or rōmaji'}"><button class="btn main">Check</button></form>`;
      if (answered) {
        const p = answered.pick >= 0 && !answered.ok ? byId[c.opts[answered.pick]] : null;
        body += `<div class="fb ${answered.ok ? 'low' : 'hard'}" role="status"><span class="st">${answered.ok ? 'Correct' : answered.late ? 'Time is up' : 'Not correct'}</span><span class="jp">${esc(w.jp)} ${say(w.id)}</span><span class="ro">${esc(w.romaji)}</span><span>${esc(w.en)}</span>${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}${p ? `<span class="mut">You chose ${esc(p.jp)} = ${esc(p.en)}</span>` : ''}${answered.typed ? `<span class="mut">You typed: ${esc(answered.typed)}</span>` : ''}</div>
          <div class="btns">${s.mode === 'type' && !answered.ok && !answered.late ? '<button class="btn" data-act="accept">My answer was right</button>' : ''}<button class="btn main" id="next" style="flex:1" data-act="next">${s.res.length < s.cards.length ? 'Next' : 'See result'}</button>${how}</div>${howList}`;
      }
    }
    return `<div class="play"><div class="head"><div><b>${i + 1} of ${s.cards.length}</b> <span class="mut">· ${esc(s.title)}</span></div><a class="btn" href="#home">Stop</a></div>
      <div class="track"><i style="width:${s.res.length / s.cards.length * 100}%"></i></div>${body}
      ${s.timer && !answered && !flipped ? '<div class="track time"><i id="clock" style="width:100%"></i></div>' : ''}
      <div><span class="lab">Mark this word</span>${marks(w.id)}</div></div>`;
  },
  result() {
    if (!result) return go('home');
    const r = result, pc = Math.round(r.ok / r.total * 100);
    return `<div class="panel done">${orb(pc, `<b class="score">${r.ok} / ${r.total}</b><span>${pc}%</span>`)}<div><p class="mut">${esc(r.title)}</p><p class="jpbig">${pc === 100 ? 'よくできました！' : pc >= 80 ? 'Very good' : 'Keep going'}</p><p>${pc === 100 ? 'Every answer was correct.' : pc >= 80 ? 'Only a few words left to learn.' : 'Practise the missed words again.'}</p>
      <div class="btns">${r.missed.length ? '<button class="btn main" data-act="missed">Practise missed words</button><button class="btn" data-act="missed-rev">Add all missed words to revision</button>' : ''}<a class="btn" href="#practice">New practice</a><a class="btn" href="#home">Home</a></div></div></div>
      ${r.missed.length ? `<div><h2>Missed words (${r.missed.length})</h2><div class="rows">${r.missed.map((id) => row(byId[id])).join('')}</div></div>` : ''}`;
  },
  levels() {
    const list = withLevel(levelTab);
    return `<h1>My levels</h1><div class="tabs">${LEVELS.map((l) => `<button class="${l}" data-act="tab" data-v="${l}" aria-pressed="${l === levelTab}"><b>${withLevel(l).length}</b>${LEVEL_NAME[l]}</button>`).join('')}</div>
      ${list.length ? `<div class="btns"><button class="btn main" data-act="section">Practise ${LEVEL_NAME[levelTab]} words</button></div><p class="mut small">Press another level to move a word. Press the same level again to take it out.</p><div class="rows">${list.map((w) => row(w)).join('')}</div>`
        : `<div class="empty">No words in ${LEVEL_NAME[levelTab]} yet. Press ${LEVEL_NAME[levelTab]} on any word while you practise, or in <a href="#words">Words</a>.</div>`}`;
  },
  revision() {
    const due = dueWords(), all = revisionWords(), later = all.filter((w) => !due.includes(w)).sort((a, b) => (data.revision[a.id].next < data.revision[b.id].next ? -1 : 1));
    const item = (w) => { const v = data.revision[w.id]; return row(w, `<div class="extra"><span class="mut small">Added ${niceDate(v.added)} · Next: ${v.next <= today() ? 'today' : niceDate(v.next)}</span><input class="field" data-note="${w.id}" maxlength="200" value="${esc(v.note)}" placeholder="Write a note" aria-label="Note for ${esc(w.jp)}"></div>`); };
    return `<div class="head"><h1>Revision</h1><div class="btns"><button class="btn main" data-act="revise" ${due.length ? '' : 'disabled'}>Revise due (${due.length})</button><button class="btn" data-act="revise-all" ${all.length ? '' : 'disabled'}>Revise all (${all.length})</button></div></div>
      <div><label class="lab" for="revq">Add a word</label><input class="field" id="revq" value="${esc(revQuery)}" placeholder="Search in Japanese, rōmaji or English"><div class="rows" id="revfound">${revFound()}</div></div>
      ${all.length ? `<div><h2>Due today (${due.length})</h2>${due.length ? `<div class="rows">${due.map(item).join('')}</div>` : '<p class="mut">Nothing left for today.</p>'}</div>${later.length ? `<div><h2>Coming later (${later.length})</h2><div class="rows">${later.map(item).join('')}</div></div>` : ''}`
        : '<div class="empty">Your revision list is empty. Search for a word above, or press “+ Revision” while you practise.</div>'}
      <p class="mut small">A word comes back after 1, 3, 7, 14 and then 30 days. A wrong answer brings it back the next day.</p>`;
  },
  words() {
    const sel = (k, label, items) => `<label><span class="lab">${label}</span><select class="field" data-filter="${k}">${items.map(([v, t]) => `<option value="${v}" ${String(filter[k]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    return `<h1>All words</h1><input class="field" id="q" value="${esc(query)}" placeholder="Search in Japanese, rōmaji or English" aria-label="Search words">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px">${sel('lesson', 'Lesson', [['all', 'All lessons'], ...LESSONS.map((l) => [l, 'Lesson ' + l]), ...(premium ? SETS.map((x) => [x.id, x.name]) : [])])}${sel('level', 'Level', [['all', 'Any level'], ['hard', 'Hard'], ['medium', 'Medium'], ['low', 'Low'], ['none', 'Not marked']])}${sel('type', 'Kind', [['all', 'All kinds'], ['word', 'Words'], ['verb', 'Verbs'], ['expression', 'Expressions']])}${sel('script', 'Script', [['all', 'Both'], ['hiragana', 'Hiragana'], ['katakana', 'Katakana']])}</div><div id="found">${found()}</div>`;
  },
  options() {
    return `<h1>Settings</h1><div class="panel form">${field('Theme', seg('p-theme', pref('theme'), [['system', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']]))}${field('Moving water and colours', seg('p-motion', pref('motion'), [['on', 'On'], ['off', 'Off']]))}${field('Rōmaji', seg('p-romaji', pref('romaji'), [['on', 'Show'], ['off', 'Hide']]))}
      ${field('Usual number of questions', seg('p-count', pref('count'), [[10, '10'], [20, '20'], [50, '50'], [0, 'All']]))}${field('Usual timer', seg('p-timer', pref('timer'), [[0, 'Off'], [10, '10 seconds'], [20, '20 seconds']]))}</div>
      <div class="panel form"><h2>Sound</h2>${field('Say Japanese words by themselves', seg('p-voice', pref('voice'), [['on', 'On'], ['off', 'Only when I press the speaker']]))}${field('Right and wrong answer sounds', seg('p-sound', pref('sound'), [['on', 'On'], ['off', 'Off']]))}
      ${japaneseVoice() ? '<div class="btns"><button class="btn" data-act="test-voice">Test the Japanese voice</button></div>' : '<div class="empty"><p><b>No Japanese voice was found on this device.</b> The speaker buttons appear once there is one.</p><p class="mut">Windows: Settings, Time and language, Speech, Add voices, Japanese. Android: install the Japanese voice in Text-to-speech settings. iPhone and Mac usually have one already. Then close the browser and open it again.</p></div>'}</div>
      <div class="panel form"><h2>Premium</h2>${premium ? `<p>You are signed in. Greetings and counting are open.</p><div class="btns"><button class="btn" data-act="sign-out">Sign out</button><button class="btn" data-act="pass-open" aria-expanded="${passOpen}">Change username or password</button></div>${passOpen ? `<form id="passform" class="form"><p>This makes a new <b>premium.js</b> file. Upload it to your website in place of the old one. The new password works after that.</p><label><span class="lab">New username</span><input class="field" id="newuser" autocomplete="off" autocapitalize="none" spellcheck="false" required></label><label><span class="lab">New password, 12 characters or more</span><input class="field" id="newpass" type="password" autocomplete="new-password" minlength="12" required></label><label><span class="lab">Type the new password again</span><input class="field" id="newpass2" type="password" autocomplete="new-password" required></label><p class="warn" id="passmsg" role="alert" hidden></p><button class="btn main">Make the new file</button><textarea class="field" id="passfile" aria-label="New premium.js file" readonly hidden></textarea><button type="button" class="btn" data-act="pass-copy" id="passcopy" hidden>Copy the file text</button></form>` : ''}` : '<p>Greetings, numbers, time, calendar and counters are locked.</p><div class="btns"><a class="btn main" href="#sets">Sign in</a></div>'}</div>
      <div class="panel form"><h2>Backup</h2><p>Your data stays in this browser only. Clearing browser data deletes it, so export a backup sometimes, and import it on another phone or computer.</p>
      <div class="btns"><button class="btn main" data-act="export">Export my data</button><label class="btn">Import a file<input type="file" id="file" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;height:1px"></label></div>
      <label class="lab" for="backup" style="margin:0">Backup text</label><textarea class="field" id="backup" placeholder="Export puts your backup here. You can also paste a backup here." spellcheck="false">${esc(backup)}</textarea>
      <div class="btns"><button class="btn" data-act="copy">Copy text</button><button class="btn" data-act="paste">Import this text</button></div>
      ${confirmBox === 'import' ? `<div class="empty"><p><b>Replace your data with this backup?</b> It has ${Object.values(pending.words).filter((w) => w.level).length} words with a level and ${Object.keys(pending.revision).length} revision words.</p><div class="btns" style="margin-top:10px"><button class="btn main" data-act="import-yes">Replace my data</button><button class="btn" data-act="cancel">Cancel</button></div></div>` : ''}</div>
      <div class="panel form"><h2>Reset</h2>${confirmBox === 'reset' ? '<div class="empty"><p><b>Delete all levels, revision words and scores?</b> You cannot undo this.</p><div class="btns" style="margin-top:10px"><button class="btn bad" data-act="reset-yes">Delete everything</button><button class="btn" data-act="cancel">Cancel</button></div></div>' : '<button class="btn bad" data-act="reset">Reset all data</button>'}</div>
      <div class="panel"><h2>About this app</h2><p style="margin-top:8px"><b>Built by Pritam</b> to learn the words of Minna no Nihongo I, Lessons 1–25, for JLPT N5, with class greetings, numbers and counters.</p></div>`;
  },
};

/* ---------- Premium pages: locked until you sign in (see section 9) ---------- */
let premium = null, howOpen = false;

// Search ignores spaces, kana type and long-vowel marks.
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function search(text) {
  const h = toHira(text), l = flat(plain(text)), e = text.trim().toLowerCase();
  return WORDS.filter((w) => toHira(w.jp).includes(h) || flat(plain(w.romaji)).includes(l) || w.en.toLowerCase().includes(e));
}
const revFound = () => { if (!plain(revQuery)) return ''; const a = search(revQuery); return a.length ? a.slice(0, 12).map((w) => row(w)).join('') + (a.length > 12 ? `<p class="mut small">${a.length - 12} more. Type more letters to narrow it down.</p>` : '') : '<p class="mut">No word found.</p>'; };
function found() {
  const a = (plain(query) ? search(query) : WORDS).filter((w) =>  (filter.lesson === 'all' || w.lesson === Number(filter.lesson)) && (filter.level === 'all' || (levelOf(w.id) || 'none') === filter.level) && (filter.type === 'all' || w.type === filter.type) && (filter.script === 'all' || w.script === filter.script));
  return `<p class="mut">${a.length} ${a.length === 1 ? 'word' : 'words'}</p><div class="rows">${a.slice(0, shown).map((w) => row(w)).join('')}</div>${a.length > shown ? '<button class="btn wide" data-act="more" style="margin-top:14px">Show more</button>' : ''}`;
}

/* =====================================================================
   8. NAVIGATION AND DRAWING
   ===================================================================== */
const route = () => { const r = location.hash.slice(1); return SCREENS[r] ? r : 'home'; };
function go(name) { if (route() === name && location.hash) render(); else location.hash = name; return ''; }
function render() {
  clearInterval(ticker);
  const r = route(), html = SCREENS[r]();
  if (r !== 'play') hush();
  document.body.classList.toggle('playing', r === 'play' && !sessionLocked());
  if (!html) return;
  $('#app').innerHTML = html;
  document.querySelectorAll('#nav a').forEach((a) => (a.hash === '#' + r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  moveDrop();
  if (r === 'play' && !sessionLocked()) { if (answered) $('#next')?.focus({ preventScroll: true }); else { $('#typed')?.focus({ preventScroll: true }); startClock(); } autoSpeak(data.session || answered.last); $('#next')?.scrollIntoView({ block: 'nearest' }); }
}
// The droplet behind the current menu item slides and stretches like water.
let dropAt = null;
function moveDrop() {
  const drop = $('#drop'), a = $('#nav a[aria-current]');
  drop.style.opacity = a ? 1 : 0;
  if (!a) { dropAt = null; return; }
  const spot = [a.offsetLeft, a.offsetTop, a.offsetWidth, a.offsetHeight].join();
  if (spot === dropAt) return;
  drop.style.transition = dropAt === null ? 'none' : '';
  Object.assign(drop.style, { left: a.offsetLeft + 'px', top: a.offsetTop + 'px', width: a.offsetWidth + 'px', height: a.offsetHeight + 'px' });
  if (dropAt !== null && pref('motion') === 'on' && !matchMedia('(prefers-reduced-motion:reduce)').matches) drop.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22,.78)' }, { transform: 'scale(.94,1.08)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
  dropAt = spot;
}
window.addEventListener('resize', () => { dropAt = null; moveDrop(); });
document.fonts?.ready.then(() => { dropAt = null; moveDrop(); });
// Light on the glass follows the mouse.
document.addEventListener('pointermove', (e) => {
  const b = e.pointerType === 'mouse' && e.target.closest?.('.btn,.less button,.opts button,.tabs button'); if (!b) return;
  const q = b.getBoundingClientRect(); b.style.setProperty('--mx', e.clientX - q.left + 'px'); b.style.setProperty('--my', e.clientY - q.top + 'px');
}, { passive: true });
function startClock() {
  const s = data.session; if (!s?.timer || flipped) return;
  const t0 = Date.now();
  ticker = setInterval(() => {
    const left = s.timer - (Date.now() - t0) / 1000, el = $('#clock');
    if (el) el.style.width = Math.max(0, left / s.timer * 100) + '%';
    if (left > 0) return;
    clearInterval(ticker);
    if (s.mode === 'card') flipped = true; else answer(false, { late: true });
    render();
  }, 100);
}
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2200); }

/* =====================================================================
   9. PREMIUM: sign in, unlock, sign out
   The locked pages are in premium.js, encrypted with AES-256. The key is made
   from the username and password (PBKDF2), so neither is written in any file.
   ===================================================================== */
let signMsg = '', checking = true, busy = false, passOpen = false, premiumText = '', afterSign = 0;
const LOCKED = ['greetings', 'counting', 'sets'], freeCount = WORDS.length;
const sessionLocked = () => !!data.session && data.session.cards.some((c) => !byId[c.id]);
const loginScreen = () => (checking ? '<p class="mut">Opening…</p>' : `<div class="panel login"><div class="lock"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg></div><h1>${{ counting: 'Counting charts', greetings: 'Read greetings' }[route()] || (route() === 'sets' && setInfo[afterSign]?.name) || 'Greetings and counting'}</h1><p class="mut">This is premium content. Sign in to open it.</p>
  <form id="signform" class="form"><label><span class="lab">Username</span><input class="field" id="user" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
  <label><span class="lab">Password</span><input class="field" id="pass" type="password" autocomplete="current-password" required></label>
  <div class="checks"><label><input type="checkbox" id="showpass"> Show password</label><label><input type="checkbox" id="keep" checked> Keep me signed in on this device</label></div>
  <p class="warn" id="signmsg" role="alert" ${signMsg ? '' : 'hidden'}>${signMsg}</p><button class="btn main wide" id="signbtn">Sign in</button></form><a href="#home">Back to home</a></div>`);
LOCKED.forEach((r) => { SCREENS[r] = loginScreen; });

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const base64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
async function makeKey(user, pass, salt, iter, use) {
  const start = await crypto.subtle.importKey('raw', new TextEncoder().encode(user.trim().toLowerCase() + '\n' + pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, start, { name: 'AES-GCM', length: 256 }, false, [use]);
}
// Throws when the key is wrong, because AES-GCM checks the text.
async function unlock(key) {
  const text = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(PREMIUM.iv) }, key, bytes(PREMIUM.data)));
  const { code, words } = JSON.parse(text);
  words.forEach((w) => { place.set(w.id, WORDS.length); WORDS.push(w); byId[w.id] = w; kana.set(w.id, kanaOf(w)); meaningWords.set(w.id, meaningOf(w)); });
  const tag = document.createElement('script'); tag.textContent = code; document.head.append(tag); tag.remove();
  premium = window.openPremiumPages({ esc, row, say, lessonName, startSession, sayText, keepPlace, render, $ });
  delete window.openPremiumPages;
  premiumText = text; Object.assign(SCREENS, premium.screens); Object.assign(ACTIONS, premium.actions);
  SCREENS.sets = () => { if (afterSign) { setup.from = 'lessons'; setup.level = setup.type = setup.script = 'all'; setup.lessons = [afterSign]; setPref('lesson', afterSign); afterSign = 0; } location.replace('#practice'); return ''; };
}
function lockAgain() {
  Object.keys(premium.actions).forEach((k) => delete ACTIONS[k]);
  WORDS.splice(freeCount).forEach((w) => { delete byId[w.id]; [place, kana, meaningWords].forEach((m) => m.delete(w.id)); });
  result = answered = null; dropLockedSets(); filter.lesson = 'all';
  LOCKED.forEach((r) => { SCREENS[r] = loginScreen; });
  premium = null; premiumText = ''; passOpen = false; howOpen = false;
}
function dropLockedSets() { setup.lessons = setup.lessons.filter((l) => l <= 25); if (!setup.lessons.length) setup.lessons = [1]; }
// "Keep me signed in" stores only the finished key, in a form the browser will not show. The password is never stored.
const keyBox = (mode, job) => new Promise((done, fail) => {
  const open = indexedDB.open('jpApp', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('keys');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => { const db = open.result, tx = db.transaction('keys', mode), ask = job(tx.objectStore('keys')); tx.oncomplete = () => { db.close(); done(ask.result); }; tx.onerror = () => { db.close(); fail(tx.error); }; };
});
async function signIn() {
  if (busy) return;
  const user = $('#user').value, pass = $('#pass').value, keep = $('#keep').checked, msg = $('#signmsg');
  if (!globalThis.crypto?.subtle) { msg.textContent = 'This browser can only open premium pages on a secure address that starts with https.'; msg.hidden = false; return; }
  busy = true; $('#signbtn').textContent = 'Checking…'; msg.hidden = true;
  try {
    const key = await makeKey(user, pass, bytes(PREMIUM.salt), PREMIUM.iter, 'decrypt');
    await unlock(key); signMsg = '';
    try { await (keep ? keyBox('readwrite', (s) => s.put(key, 'premium')) : keyBox('readwrite', (s) => s.delete('premium'))); } catch (e) { /* stays signed in until the page closes */ }
    busy = false; render(); toast('Signed in');
  } catch (e) {
    busy = false;
    if ($('#signform')) { $('#signbtn').textContent = 'Sign in'; msg.textContent = 'The username or password is not correct.'; msg.hidden = false; $('#pass').select(); }
  }
}
async function openSavedKey() {
  try { const key = await keyBox('readonly', (s) => s.get('premium')); if (key) await unlock(key); }
  catch (e) { try { await keyBox('readwrite', (s) => s.delete('premium')); } catch (e2) { /* no storage */ } }
  checking = false; if (!premium) dropLockedSets();
  if (route() !== 'play' || $('.play') === null) { const y = scrollY; render(); scrollTo(0, y); }
}
async function changePassword() {
  const user = $('#newuser').value, pass = $('#newpass').value, msg = $('#passmsg');
  msg.textContent = pass !== $('#newpass2').value ? 'The two passwords are not the same.' : user.trim() && pass.toLowerCase().includes(user.trim().toLowerCase()) ? 'Do not put your username inside the password. It is easy to guess.' : '';
  msg.hidden = !msg.textContent; if (msg.textContent) return;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 600000;
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await makeKey(user, pass, salt, iter, 'encrypt'), new TextEncoder().encode(premiumText));
  const file = `// Locked pages. Made by the app: do not edit.\nconst PREMIUM = ${JSON.stringify({ iter, salt: base64(salt), iv: base64(iv), data: base64(box) })};\n`;
  $('#passfile').value = file; $('#passfile').hidden = $('#passcopy').hidden = false; $('#newpass').value = $('#newpass2').value = '';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([file], { type: 'text/javascript' })); a.download = 'premium.js'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('New premium.js is ready');
}

/* =====================================================================
   10. BUTTONS AND KEYS
   ===================================================================== */
// The browser reads the word aloud with the device's own Japanese voice.
function japaneseVoice() { try { return speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('ja')) || null; } catch (e) { return null; } }
function speak(id) { sayText(byId[id].jp.split(' / ')[0].replace(/[［\[（(].*?[］\]）)]/g, '').replace(/[～]/g, '')); }
function sayText(text) {
  const voice = japaneseVoice(); if (!voice) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP'; u.rate = 0.85; u.voice = voice; speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) { /* no voice */ }
}
let hadVoice = null;
function checkVoice() {
  const has = !!japaneseVoice(); document.documentElement.classList.toggle('voice', has);
  if (hadVoice !== null && has !== hadVoice && ['practice', 'options'].includes(route())) render();
  hadVoice = has;
}
// Short notes made by the browser, so no sound files are needed.
let audio;
function chime(kind) {
  if (pref('sound') !== 'on') return;
  try {
    audio ??= new AudioContext(); audio.resume();
    const notes = { ok: [[659, 0], [988, 0.09]], no: [[247, 0], [208, 0.13]], done: [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]] }[kind];
    for (const [hz, at] of notes) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      o.type = 'sine'; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.35);
    }
  } catch (e) { /* no sound */ }
}
// Says the Japanese when it is on screen: with the question, or after the answer.
let spoken = '', speakTimer = 0;
function hush() { clearTimeout(speakTimer); try { speechSynthesis.cancel(); } catch (e) { /* no voice */ } }
function autoSpeak(s) {
  const n = answered ? s.res.length - 1 : s.res.length, c = s.cards[n], back = answered || flipped;
  if (!back && c.dir === 'ej') return;
  if (back && c.dir !== 'ej') return;
  const key = s.cards.length + c.id + n + !!back; if (key === spoken) return; spoken = key; hush();
  if (c.dir === 'li') speak(c.id); else if (pref('voice') === 'on') speakTimer = setTimeout(() => speak(c.id), answered ? 450 : 120);
}
function checkBackup(text) {
  try { pending = cleanData(JSON.parse(text)); } catch (e) { pending = null; }
  confirmBox = pending ? 'import' : ''; if (!pending) toast('This is not a backup from this app.'); render();
}
function chooseLessons(list) { setup.lessons = list.sort((a, b) => a - b); setPref('lesson', setup.lessons.join('.')); render(); }
function lessonTitle() {
  const l = setup.lessons, base = setup.from === 'random' ? 'Random' : l.length === 1 ? lessonName(l[0]) : l.some((x) => x > 25) ? 'Mixed practice' : l.length === LESSONS.length ? 'All lessons' : l.length + ' lessons';
  return base + (LEVEL_NAME[setup.level] ? ', ' + LEVEL_NAME[setup.level] : '');
}
const keepPlace = () => { const y = scrollY; render(); scrollTo(0, y); };
const ACTIONS = {
  set(b) { const k = b.dataset.k, v = b.dataset.v; if (k.startsWith('p-')) setPref(k.slice(2), v); else setup[k] = v; render(); document.querySelector(`[data-k="${k}"][data-v="${v}"]`)?.focus({ preventScroll: true }); },
  pick(b) { const l = Number(b.dataset.v); chooseLessons(setup.lessons.includes(l) ? setup.lessons.filter((x) => x !== l) : [...setup.lessons, l]); },
  all() { chooseLessons([...LESSONS, ...setup.lessons.filter((l) => l > 25)]); }, none() { chooseLessons([]); },
  filters() { moreOpen = !moreOpen; render(); $('[data-act=filters]').focus({ preventScroll: true }); },
  start() { startSession(matches(), lessonTitle(), { count: Number(pref('count')), order: setup.order }); },
  'mode-lessons'() { setup.from = 'lessons'; setup.level = 'all'; go('practice'); }, 'mode-random'() { setup.from = 'random'; setup.level = 'all'; go('practice'); },
  lesson(b) { if (Number(b.dataset.v) > 25 && !premium) { afterSign = Number(b.dataset.v); return void go('sets'); } Object.assign(setup, { from: 'lessons', level: 'all', type: 'all', script: 'all', lessons: [Number(b.dataset.v)] }); setPref('lesson', b.dataset.v); go('practice'); },
  resume() { spoken = ''; answered = null; flipped = false; go('play'); },
  flip() { flipped = true; render(); }, knew(b) { answer(b.dataset.v === '1'); next(); },
  opt(b) { const c = data.session.cards[data.session.res.length], k = Number(b.dataset.v); answer(c.opts[k] === c.id, { pick: k }); render(); },
  async 'sign-out'() { lockAgain(); try { await keyBox('readwrite', (s) => s.delete('premium')); } catch (e) { /* no storage */ } render(); toast('Signed out'); },
  'pass-open'() { passOpen = !passOpen; keepPlace(); }, 'pass-copy'() { const t = $('#passfile'); navigator.clipboard?.writeText(t.value).then(() => toast('Copied'), () => { t.select(); toast('Press Ctrl+C to copy'); }); },
  how() { howOpen = !howOpen; keepPlace(); $('[data-act=how]')?.focus({ preventScroll: true }); },
  'test-voice'() { speak('L01-001'); }, next, accept: acceptTyped, say(b) { speak(b.dataset.id); },
  level(b) { setLevel(b.dataset.id, b.dataset.v); route() === 'levels' ? render() : refreshMarks(b.dataset.id, b); },
  rev(b) { const id = b.dataset.id; toggleRevision(id); toast(data.revision[id] ? 'Added to revision' : 'Removed from revision'); route() === 'revision' ? render() : refreshMarks(id, b); },
  tab(b) { levelTab = b.dataset.v; render(); },
  section() { Object.assign(setup, { from: 'random', level: levelTab, type: 'all', script: 'all' }); moreOpen = true; go('practice'); },
  revise() { startSession(dueWords(), 'Revision'); }, 'revise-all'() { startSession(revisionWords(), 'Revision, all words'); },
  missed() { startSession(result.missed.map((id) => byId[id]), 'Missed words', { mode: result.mode }); },
  'missed-rev'() { result.missed.forEach(addRevision); save(); toast('Missed words added to revision'); render(); },
  more() { shown += 100; $('#found').innerHTML = found(); },
  export() {
    backup = JSON.stringify(data); render();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([backup], { type: 'application/json' })); a.download = `kotoba-backup-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Backup ready');
  },
  copy() { const t = $('#backup'); if (!t.value) return toast('Press Export first'); navigator.clipboard?.writeText(t.value).then(() => toast('Copied'), () => { t.select(); toast('Press Ctrl+C to copy'); }); },
  paste() { backup = $('#backup').value; checkBackup(backup); },
  'import-yes'() { data = pending; pending = null; confirmBox = ''; backup = ''; answered = null; notice(''); save(); applyPrefs(); toast('Backup imported'); render(); },
  reset() { confirmBox = 'reset'; render(); }, cancel() { confirmBox = ''; pending = null; render(); },
  'reset-yes'() { data = emptyData(); result = answered = null; confirmBox = backup = ''; Object.keys(PREF_DEFAULT).forEach((k) => writeCookie(k, '', 0)); setup.lessons = [1]; save(); applyPrefs(); toast('All data deleted'); render(); },
};
function refreshMarks(id, b) { document.querySelectorAll(`[data-marks="${id}"]`).forEach((m) => (m.innerHTML = marksInner(id))); document.querySelector(`[data-marks="${id}"] [data-act="${b.dataset.act}"]${b.dataset.v ? `[data-v="${b.dataset.v}"]` : ''}`)?.focus({ preventScroll: true }); }

document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) ACTIONS[b.dataset.act](b); });
document.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.id === 'signform') return void signIn(); if (e.target.id === 'passform') return void changePassword(); if (e.target.id !== 'typeform') return; const text = $('#typed').value; if (!text.trim()) return; const c = data.session.cards[data.session.res.length]; answer(typedOk(byId[c.id], c.dir, text), { typed: text }); render(); });
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { query = t.value; shown = 50; $('#found').innerHTML = found(); }
  if (t.id === 'revq') { revQuery = t.value; $('#revfound').innerHTML = revFound(); }
  premium?.input(t);
  if (t.id === 'backup') backup = t.value;
  if (t.dataset.note && data.revision[t.dataset.note]) { data.revision[t.dataset.note].note = t.value; save(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  premium?.change(t);
  if (t.id === 'showpass') $('#pass').type = t.checked ? 'text' : 'password';
  if (t.dataset.filter) { filter[t.dataset.filter] = t.value; shown = 50; $('#found').innerHTML = found(); }
  if (t.id === 'file' && t.files[0]) t.files[0].text().then(checkBackup, () => toast('The file could not be read.'));
});
document.addEventListener('keydown', (e) => {
  if (route() !== 'play' || sessionLocked() || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input')) return;
  const s = data.session, onButton = e.target.closest('button,a');
  if (s?.mode === 'choice' && !answered && /^[1-4]$/.test(e.key)) document.querySelector(`[data-act=opt][data-v="${e.key - 1}"]`)?.click();
  else if (e.key === ' ' && s?.mode === 'card' && !flipped && !onButton) { e.preventDefault(); ACTIONS.flip(); }
  else if (e.key === 'Enter' && answered && !onButton) { e.preventDefault(); next(); }
});
window.addEventListener('hashchange', () => { if (route() !== 'play' || !data.session) { if (route() !== 'play') answered = null; } flipped = false; confirmBox = ''; render(); scrollTo(0, 0); });
// Another tab changed the data: use the newest copy.
window.addEventListener('storage', (e) => { if (e.key === KEY && route() !== 'play') { load(); render(); } });

/* =====================================================================
   11. START
   ===================================================================== */
load(); applyPrefs(); checkVoice();
try { speechSynthesis.addEventListener('voiceschanged', checkVoice); } catch (e) { /* none */ }
setup.lessons = pref('lesson').split('.').map(Number).filter((l) => LESSONS.includes(l) || setInfo[l]);
render();
openSavedKey();
}
