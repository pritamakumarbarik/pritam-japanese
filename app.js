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
const LESSONS = [...new Set(WORDS.map((w) => w.lesson))];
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
    if (byId[id] && r) out.words[id] = { level: LEVELS.includes(r.level) ? r.level : '', ok: num(r.ok), no: num(r.no), last: isDate(r.last) ? r.last : '' };
  }
  for (const [id, r] of Object.entries(raw.revision || {})) {
    if (byId[id] && r) out.revision[id] = { added: isDate(r.added) ? r.added : today(), next: isDate(r.next) ? r.next : today(), step: Math.min(num(r.step), 4), note: String(r.note ?? '').slice(0, 200) };
  }
  for (const [d, r] of Object.entries(raw.history || {})) if (isDate(d) && r) out.history[d] = { done: num(r.done), ok: num(r.ok) };
  const s = raw.session;
  if (s && Array.isArray(s.cards) && s.cards.length && Array.isArray(s.res) && s.res.length < s.cards.length &&
      s.cards.every((c) => c && byId[c.id] && (!c.opts || (Array.isArray(c.opts) && c.opts.every((o) => byId[o])))) && ['card', 'choice', 'type'].includes(s.mode) &&
      (s.mode !== 'choice' || s.cards.every((c) => c.opts))) {
    out.session = { title: String(s.title), mode: s.mode, timer: num(s.timer), cards: s.cards, res: s.res.map((x) => (x ? 1 : 0)) };
  }
  if (raw.prefs && typeof raw.prefs === 'object') for (const k in PREF_DEFAULT) if (typeof raw.prefs[k] === 'string') out.prefs[k] = raw.prefs[k];
  return out;
}
const PREF_DEFAULT = { theme: 'system', romaji: 'on', count: '20', timer: '0', lesson: '1' };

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
const kana = new Map(WORDS.map((w) => [w.id, [...new Set(forms(w.jp).map(toHira).filter(Boolean))]]));
const meaningWords = new Map(WORDS.map((w) => [w.id, new Set((w.en.toLowerCase().match(/[a-z]+/g) || []).filter((t) => !SKIP.has(t)))]));

// True when two words could both be a correct answer.
function clash(a, b) {
  if (a.en === b.en || kana.get(a.id).some((k) => kana.get(b.id).includes(k))) return true;
  const other = meaningWords.get(b.id);
  return [...meaningWords.get(a.id)].some((t) => other.has(t));
}
function makeOptions(w) {
  const ok = WORDS.filter((x) => x.id !== w.id && !clash(w, x)), known = (x) => x.lesson <= w.lesson + 2, same = (x) => x.type === w.type;
  const list = [...shuffle(ok.filter((x) => same(x) && known(x))), ...shuffle(ok.filter((x) => same(x) && !known(x))), ...shuffle(ok.filter((x) => !same(x)))];
  const pick = [];
  for (const x of list) { if (pick.every((p) => !clash(p, x))) pick.push(x); if (pick.length === 3) break; }
  return shuffle([w, ...pick]).map((x) => x.id);
}
const LONG = { 'ā': '(?:ā|aa|a)', 'ī': '(?:ī|ii|i)', 'ū': '(?:ū|uu|u)', 'ē': '(?:ē|ee|ei|e)', 'ō': '(?:ō|ou|oo|o)' };
function typedOk(w, dir, input) {
  if (!plain(input)) return false;
  if (dir === 'je') {
    const tidy = (s) => plain(s.trim().replace(/^(to|a|an|the)\s+/i, ''));
    const all = forms(w.en).flatMap((f) => [f, ...f.split(',')]).map(tidy).filter(Boolean);
    return all.includes(tidy(input)) || tidy(w.en) === tidy(input);
  }
  if (kana.get(w.id).includes(toHira(input))) return true;
  return forms(w.romaji).map(plain).filter(Boolean).some((r) => new RegExp('^' + [...r].map((c) => LONG[c] || c.replace(/[^\p{L}\p{N}]/u, '')).join('') + '$').test(plain(input)));
}
// Hides the answer if the English hint contains it.
const enPrompt = (w) => { const base = w.jp.replace(/［.*?］|（.*?）|[～。]/g, '').trim(); const text = base.length > 1 ? w.en.split(base).join('＿＿') : w.en; return text.replace(/＿/g, '').trim() ? text : w.en; };

/* =====================================================================
   6. PRACTICE SESSION
   ===================================================================== */
const setup = { from: 'lessons', lessons: [], level: 'all', type: 'all', script: 'all', order: 'random', mode: 'choice', dir: 'mix' };
let result = null, answered = null, undo = null, ticker = 0, flipped = false;

function matches() {
  return WORDS.filter((w) => (setup.from === 'random' || setup.lessons.includes(w.lesson)) &&
    (setup.level === 'all' || (levelOf(w.id) || 'none') === setup.level) &&
    (setup.type === 'all' || w.type === setup.type) && (setup.script === 'all' || w.script === setup.script));
}
function startSession(words, title, opts = {}) {
  const mode = opts.mode || setup.mode, count = opts.count ?? 0, order = opts.order || 'random';
  let list = shuffle(words); if (count) list = list.slice(0, count);
  if (order === 'lesson') list.sort((a, b) => (a.id < b.id ? -1 : 1));
  data.session = { title, mode, timer: Number(pref('timer')), res: [], cards: list.map((w) => {
    const dir = setup.dir === 'mix' ? (Math.random() < 0.5 ? 'je' : 'ej') : setup.dir;
    return { id: w.id, dir, ...(mode === 'choice' ? { opts: makeOptions(w) } : {}) };
  }) };
  save(); answered = null; flipped = false; go('play');
}
function answer(ok, info = {}) {
  if (answered) return;
  clearInterval(ticker);
  const s = data.session, c = s.cards[s.res.length];
  undo = JSON.stringify([data.words[c.id] ?? null, data.revision[c.id] ?? null, data.history[today()] ?? null]);
  answered = { ok, card: c, ...info };
  score(c.id, ok); s.res.push(ok ? 1 : 0);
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
function next() { answered = null; flipped = false; data.session ? render() : go('result'); }

/* =====================================================================
   7. SCREENS
   ===================================================================== */
const seg = (name, value, items) => `<div class="seg">${items.map(([v, t]) => `<button type="button" data-act="set" data-k="${name}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${t}</button>`).join('')}</div>`;
const field = (label, html) => `<fieldset><legend>${label}</legend>${html}</fieldset>`;
const marksInner = (id) => LEVELS.map((l) => `<button class="${l}" data-act="level" data-id="${id}" data-v="${l}" aria-pressed="${levelOf(id) === l}">${LEVEL_NAME[l]}</button>`).join('') +
  `<button data-act="rev" data-id="${id}" aria-pressed="${!!data.revision[id]}">${data.revision[id] ? '✓ In revision' : '+ Revision'}</button>`;
const marks = (id) => `<div class="marks" data-marks="${id}">${marksInner(id)}</div>`;
const say = (id) => `<button class="say" data-act="say" data-id="${id}" aria-label="Hear ${esc(byId[id].jp)}"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6"/></svg></button>`;
const row = (w, extra = '') => `<div class="row"><div><span class="jp">${esc(w.jp)}</span> <span class="ro">${esc(w.romaji)}</span><div>${esc(w.en)} <span class="mut small">· L${w.lesson}${w.group ? ' · Group ' + w.group : ''}</span></div></div>${marks(w.id)}${extra}</div>`;
let levelTab = 'hard', query = '', revQuery = '', shown = 50, confirmBox = '', pending = null, backup = '';
const filter = { lesson: 'all', level: 'all', type: 'all', script: 'all' };

const SCREENS = {
  home() {
    const due = dueWords().length, s = data.session, seen = WORDS.filter((w) => data.words[w.id]?.ok).length;
    return `<div class="hero"><div class="due"><b>${due}</b><span>${due === 1 ? 'word' : 'words'} to revise today</span></div>
      <div class="btns">${due ? '<button class="btn" data-act="revise">Revise now</button>' : ''}${s ? `<button class="btn${due ? ' ghost' : ''}" data-act="resume">Continue: ${esc(s.title)} (${s.res.length} of ${s.cards.length})</button>` : ''}
      <button class="btn${due || s ? ' ghost' : ''}" data-act="mode-lessons">Practise by lesson</button><button class="btn ghost" data-act="mode-random">Random practice</button><a class="btn ghost" href="#revision">Revision list</a></div></div>
      <div class="stats"><div><b>${WORDS.filter((w) => data.words[w.id]?.last === today()).length}</b>practised today</div><div><b>${streak()}</b>day streak</div><div><b>${seen}</b>of ${WORDS.length} words known</div></div>
      <div><div class="head"><h2>Choose a lesson</h2><span class="mut small">Green shows how much you know</span></div><div class="less" style="margin-top:12px">${LESSONS.map((l) => { const a = WORDS.filter((w) => w.lesson === l), k = a.filter((w) => data.words[w.id]?.ok).length; return `<button data-act="lesson" data-v="${l}" style="--p:${Math.round(k / a.length * 100)}%">L${l}<small>${k}/${a.length}</small></button>`; }).join('')}</div></div>`;
  },
  practice() {
    const n = matches().length, c = Number(pref('count')), q = c ? Math.min(c, n) : n;
    return `<h1>Practice</h1>${field('Words from', seg('from', setup.from, [['lessons', 'Lessons I choose'], ['random', 'Random, all lessons']]))}
      ${setup.from === 'lessons' ? field('Lessons', `<div class="seg">${LESSONS.map((l) => `<button data-act="pick" data-v="${l}" aria-pressed="${setup.lessons.includes(l)}">${l}</button>`).join('')}</div><div class="btns" style="margin-top:10px"><button class="btn" data-act="all">Select all</button><button class="btn" data-act="none">Clear</button></div>`) : ''}
      ${field('How to practise', seg('mode', setup.mode, [['choice', '4 options'], ['card', 'Flashcard'], ['type', 'Type the answer']]))}
      ${field('Direction', seg('dir', setup.dir, [['mix', 'Mixed'], ['je', 'Japanese → English'], ['ej', 'English → Japanese']]))}
      ${field('Level', seg('level', setup.level, [['all', 'Any'], ['hard', 'Hard'], ['medium', 'Medium'], ['low', 'Low'], ['none', 'Not marked']]))}
      ${field('Kind of word', seg('type', setup.type, [['all', 'All'], ['word', 'Words'], ['verb', 'Verbs'], ['expression', 'Expressions']]))}
      ${field('Script', seg('script', setup.script, [['all', 'Both'], ['hiragana', 'Hiragana'], ['katakana', 'Katakana']]))}
      ${field('Number of questions', seg('p-count', c, [[10, '10'], [20, '20'], [50, '50'], [0, 'All']]))}
      ${field('Order', seg('order', setup.order, [['random', 'Random'], ['lesson', 'Lesson order']]))}
      ${field('Timer', seg('p-timer', pref('timer'), [[0, 'Off'], [10, '10 seconds'], [20, '20 seconds']]))}
      <div><p class="mut" style="margin-bottom:8px">${n} ${n === 1 ? 'word matches' : 'words match'} your choices.${data.session ? ' Starting now replaces your unfinished practice.' : ''}</p><button class="btn main wide" data-act="start" ${n ? '' : 'disabled'}>${n ? `Start ${q} ${q === 1 ? 'question' : 'questions'}` : 'No words match'}</button></div>`;
  },
  play() {
    const s = data.session || answered?.last; if (!s) return go('home');
    const i = answered ? s.res.length - 1 : s.res.length, c = s.cards[i], w = byId[c.id], je = c.dir === 'je', front = je ? w.jp : enPrompt(w), jpBack = !je;
    let body = '';
    const face = (text, jp, ask) => `<span class="big${jp ? '' : ' en'}">${esc(text)}</span><span class="mut">${ask}</span>`;
    if (s.mode === 'card') {
      body = flipped ? `<div class="face">${face(je ? w.en : w.jp, jpBack, '')}<span class="ro">${esc(w.romaji)}</span><span class="mut">${esc(je ? w.jp : w.en)}</span>${say(w.id)}</div><div class="btns"><button class="btn" style="flex:1" data-act="knew" data-v="0">I did not know it</button><button class="btn main" style="flex:1" data-act="knew" data-v="1">I knew it</button></div>`
        : `<button class="face" data-act="flip">${face(front, je, 'Tap or press Space to turn the card')}</button>`;
    } else {
      body = `<div class="face">${face(front, je, je ? 'What does it mean?' : 'Say it in Japanese')}${je ? say(w.id) : ''}</div>`;
      if (s.mode === 'choice') body += `<div class="opts">${c.opts.map((o, k) => `<button data-act="opt" data-v="${k}" ${answered ? 'disabled' : ''} class="${answered ? (o === c.id ? 'ok' : k === answered.pick ? 'no' : '') : ''}"><b>${k + 1}</b><span>${esc(je ? byId[o].en : byId[o].jp)}</span></button>`).join('')}</div>`;
      else if (!answered) body += `<form class="type" id="typeform"><input class="field" id="typed" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your answer" placeholder="${je ? 'Type the English meaning' : 'Type in kana or rōmaji'}"><button class="btn main">Check</button></form>`;
      if (answered) {
        const p = answered.pick >= 0 && !answered.ok ? byId[c.opts[answered.pick]] : null;
        body += `<div class="fb ${answered.ok ? 'low' : 'hard'}" role="status"><span class="st">${answered.ok ? 'Correct' : answered.late ? 'Time is up' : 'Not correct'}</span><span class="jp">${esc(w.jp)}</span><span class="ro">${esc(w.romaji)}</span><span>${esc(w.en)}</span>${p ? `<span class="mut">You chose ${esc(p.jp)} = ${esc(p.en)}</span>` : ''}${answered.typed ? `<span class="mut">You typed: ${esc(answered.typed)}</span>` : ''}</div>
          <div class="btns">${s.mode === 'type' && !answered.ok && !answered.late ? '<button class="btn" data-act="accept">My answer was right</button>' : ''}<button class="btn main" id="next" style="flex:1" data-act="next">${s.res.length < s.cards.length ? 'Next' : 'See result'}</button></div>`;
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
    return `<div><p class="mut">${esc(r.title)}</p><p class="score">${r.ok} / ${r.total}</p><p>${pc === 100 ? 'All correct. すごい！' : pc >= 80 ? 'Very good. Finish the missed words.' : 'Practise the missed words again.'}</p></div>
      <div class="btns">${r.missed.length ? '<button class="btn main" data-act="missed">Practise missed words</button><button class="btn" data-act="missed-rev">Add all missed words to revision</button>' : ''}<a class="btn" href="#practice">New practice</a><a class="btn" href="#home">Home</a></div>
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
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px">${sel('lesson', 'Lesson', [['all', 'All lessons'], ...LESSONS.map((l) => [l, 'Lesson ' + l])])}${sel('level', 'Level', [['all', 'Any level'], ['hard', 'Hard'], ['medium', 'Medium'], ['low', 'Low'], ['none', 'Not marked']])}${sel('type', 'Kind', [['all', 'All kinds'], ['word', 'Words'], ['verb', 'Verbs'], ['expression', 'Expressions']])}${sel('script', 'Script', [['all', 'Both'], ['hiragana', 'Hiragana'], ['katakana', 'Katakana']])}</div><div id="found">${found()}</div>`;
  },
  options() {
    return `<h1>Settings</h1>${field('Theme', seg('p-theme', pref('theme'), [['system', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']]))}${field('Rōmaji', seg('p-romaji', pref('romaji'), [['on', 'Show'], ['off', 'Hide']]))}
      ${field('Usual number of questions', seg('p-count', pref('count'), [[10, '10'], [20, '20'], [50, '50'], [0, 'All']]))}${field('Usual timer', seg('p-timer', pref('timer'), [[0, 'Off'], [10, '10 seconds'], [20, '20 seconds']]))}
      <div style="display:grid;gap:10px"><h2>Backup</h2><p>Your data stays in this browser only. Clearing browser data deletes it, so export a backup sometimes, and import it on another phone or computer.</p>
      <div class="btns"><button class="btn main" data-act="export">Export my data</button><label class="btn">Import a file<input type="file" id="file" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;height:1px"></label></div>
      <label class="lab" for="backup" style="margin:0">Backup text</label><textarea class="field" id="backup" placeholder="Export puts your backup here. You can also paste a backup here." spellcheck="false">${esc(backup)}</textarea>
      <div class="btns"><button class="btn" data-act="copy">Copy text</button><button class="btn" data-act="paste">Import this text</button></div>
      ${confirmBox === 'import' ? `<div class="empty"><p><b>Replace your data with this backup?</b> It has ${Object.values(pending.words).filter((w) => w.level).length} words with a level and ${Object.keys(pending.revision).length} revision words.</p><div class="btns" style="margin-top:10px"><button class="btn main" data-act="import-yes">Replace my data</button><button class="btn" data-act="cancel">Cancel</button></div></div>` : ''}</div>
      <div style="display:grid;gap:10px;justify-items:start"><h2>Reset</h2>${confirmBox === 'reset' ? '<div class="empty"><p><b>Delete all levels, revision words and scores?</b> You cannot undo this.</p><div class="btns" style="margin-top:10px"><button class="btn bad" data-act="reset-yes">Delete everything</button><button class="btn" data-act="cancel">Cancel</button></div></div>' : '<button class="btn bad" data-act="reset">Reset all data</button>'}</div>`;
  },
};

// Search ignores spaces, kana type and long-vowel marks.
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function search(text) {
  const h = toHira(text), l = flat(plain(text)), e = text.trim().toLowerCase();
  return WORDS.filter((w) => toHira(w.jp).includes(h) || flat(plain(w.romaji)).includes(l) || w.en.toLowerCase().includes(e));
}
const revFound = () => { if (!plain(revQuery)) return ''; const a = search(revQuery); return a.length ? a.slice(0, 12).map((w) => row(w)).join('') + (a.length > 12 ? `<p class="mut small">${a.length - 12} more. Type more letters to narrow it down.</p>` : '') : '<p class="mut">No word found.</p>'; };
function found() {
  const a = (plain(query) ? search(query) : WORDS).filter((w) => (filter.lesson === 'all' || w.lesson === Number(filter.lesson)) && (filter.level === 'all' || (levelOf(w.id) || 'none') === filter.level) && (filter.type === 'all' || w.type === filter.type) && (filter.script === 'all' || w.script === filter.script));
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
  if (!html) return;
  $('#app').innerHTML = html;
  document.querySelectorAll('#nav a').forEach((a) => (a.hash === '#' + r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (r === 'play') { if (answered) $('#next')?.focus({ preventScroll: true }); else { $('#typed')?.focus({ preventScroll: true }); startClock(); } $('#next')?.scrollIntoView({ block: 'nearest' }); }
}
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
   9. BUTTONS AND KEYS
   ===================================================================== */
function speak(id) {
  try { const u = new SpeechSynthesisUtterance(byId[id].jp.split(' / ')[0].replace(/[［\[（(].*?[］\]）)]/g, '').replace(/[～。]/g, '')); u.lang = 'ja-JP'; u.rate = 0.85; u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('ja')) || null; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* no voice */ }
}
function checkVoice() { try { document.documentElement.classList.toggle('voice', speechSynthesis.getVoices().some((v) => v.lang.startsWith('ja'))); } catch (e) { /* none */ } }
function checkBackup(text) {
  try { pending = cleanData(JSON.parse(text)); } catch (e) { pending = null; }
  confirmBox = pending ? 'import' : ''; if (!pending) toast('This is not a backup from this app.'); render();
}
function chooseLessons(list) { setup.lessons = list.sort((a, b) => a - b); setPref('lesson', setup.lessons.join('.')); render(); }
function lessonTitle() {
  const l = setup.lessons, base = setup.from === 'random' ? 'Random' : l.length === 1 ? 'Lesson ' + l[0] : l.length === LESSONS.length ? 'All lessons' : l.length + ' lessons';
  return base + (LEVEL_NAME[setup.level] ? ', ' + LEVEL_NAME[setup.level] : '');
}
const ACTIONS = {
  set(b) { const k = b.dataset.k, v = b.dataset.v; if (k.startsWith('p-')) setPref(k.slice(2), v); else setup[k] = v; render(); document.querySelector(`[data-k="${k}"][data-v="${v}"]`)?.focus({ preventScroll: true }); },
  pick(b) { const l = Number(b.dataset.v); chooseLessons(setup.lessons.includes(l) ? setup.lessons.filter((x) => x !== l) : [...setup.lessons, l]); },
  all() { chooseLessons(LESSONS.slice()); }, none() { chooseLessons([]); },
  start() { startSession(matches(), lessonTitle(), { count: Number(pref('count')), order: setup.order }); },
  'mode-lessons'() { setup.from = 'lessons'; setup.level = 'all'; go('practice'); }, 'mode-random'() { setup.from = 'random'; setup.level = 'all'; go('practice'); },
  lesson(b) { Object.assign(setup, { from: 'lessons', level: 'all', type: 'all', script: 'all', lessons: [Number(b.dataset.v)] }); setPref('lesson', b.dataset.v); go('practice'); },
  resume() { answered = null; flipped = false; go('play'); },
  flip() { flipped = true; render(); }, knew(b) { answer(b.dataset.v === '1'); next(); },
  opt(b) { const c = data.session.cards[data.session.res.length], k = Number(b.dataset.v); answer(c.opts[k] === c.id, { pick: k }); render(); },
  next, accept: acceptTyped, say(b) { speak(b.dataset.id); },
  level(b) { setLevel(b.dataset.id, b.dataset.v); route() === 'levels' ? render() : refreshMarks(b.dataset.id, b); },
  rev(b) { const id = b.dataset.id; toggleRevision(id); toast(data.revision[id] ? 'Added to revision' : 'Removed from revision'); route() === 'revision' ? render() : refreshMarks(id, b); },
  tab(b) { levelTab = b.dataset.v; render(); },
  section() { Object.assign(setup, { from: 'random', level: levelTab, type: 'all', script: 'all' }); go('practice'); },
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
document.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.id !== 'typeform') return; const text = $('#typed').value; if (!text.trim()) return; const c = data.session.cards[data.session.res.length]; answer(typedOk(byId[c.id], c.dir, text), { typed: text }); render(); });
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { query = t.value; shown = 50; $('#found').innerHTML = found(); }
  if (t.id === 'revq') { revQuery = t.value; $('#revfound').innerHTML = revFound(); }
  if (t.id === 'backup') backup = t.value;
  if (t.dataset.note && data.revision[t.dataset.note]) { data.revision[t.dataset.note].note = t.value; save(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.filter) { filter[t.dataset.filter] = t.value; shown = 50; $('#found').innerHTML = found(); }
  if (t.id === 'file' && t.files[0]) t.files[0].text().then(checkBackup, () => toast('The file could not be read.'));
});
document.addEventListener('keydown', (e) => {
  if (route() !== 'play' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input')) return;
  const s = data.session, onButton = e.target.closest('button,a');
  if (s?.mode === 'choice' && !answered && /^[1-4]$/.test(e.key)) document.querySelector(`[data-act=opt][data-v="${e.key - 1}"]`)?.click();
  else if (e.key === ' ' && s?.mode === 'card' && !flipped && !onButton) { e.preventDefault(); ACTIONS.flip(); }
  else if (e.key === 'Enter' && answered && !onButton) { e.preventDefault(); next(); }
});
window.addEventListener('hashchange', () => { if (route() !== 'play' || !data.session) { if (route() !== 'play') answered = null; } flipped = false; confirmBox = ''; render(); scrollTo(0, 0); });
// Another tab changed the data: use the newest copy.
window.addEventListener('storage', (e) => { if (e.key === KEY && route() !== 'play') { load(); render(); } });

/* =====================================================================
   10. START
   ===================================================================== */
load(); applyPrefs(); checkVoice();
try { speechSynthesis.addEventListener('voiceschanged', checkVoice); } catch (e) { /* none */ }
setup.lessons = pref('lesson').split('.').map(Number).filter((l) => LESSONS.includes(l));
render();
}
