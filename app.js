/* Notes a Day - piano note reading. Plain JS, no dependencies. All progress stays on this device (localStorage). */
(function () {
'use strict';

/* ---------- Constants ---------- */
const STORE_KEY = 'notesaday.v1';        // own localStorage namespace
const NEW_PER_DAY = 5;
const REVIEW_CAP = 12;                   // most reviews added to one day's plan
const INTERVALS = [0, 1, 2, 4, 7, 14];   // days until next review, by Leitner box 0..5
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/* ---------- Notes and the fixed learning order ---------- */
function dia(letter, octave) { return octave * 7 + LETTERS.indexOf(letter); }
const CLEF_BOTTOM = { treble: dia('E', 4), bass: dia('G', 2) };   // bottom staff line: E4 / G2
function makeNote(clef, d) {
  const letter = LETTERS[((d % 7) + 7) % 7], octave = Math.floor(d / 7);
  return {
    id: (clef === 'treble' ? 'T-' : 'B-') + letter + octave, clef: clef, letter: letter, octave: octave,
    label: letter + octave, step: d - CLEF_BOTTOM[clef], midi: (octave + 1) * 12 + LETTER_PC[letter],
  };
}
// Treble clef: middle C (C4) upward to C6. Bass clef: middle C (C4) downward to C2. 15 + 15 = 30 notes = 6 days.
const ORDER = [];
for (let d = dia('C', 4); d <= dia('C', 6); d++) ORDER.push(makeNote('treble', d));
for (let d = dia('C', 4); d >= dia('C', 2); d--) ORDER.push(makeNote('bass', d));
const BY_ID = {};
ORDER.forEach(function (n) { BY_ID[n.id] = n; });
function noteTitle(n) { return n.letter + (n.id === 'T-C4' || n.id === 'B-C4' ? ' (middle C)' : ''); }
function clefName(n) { return n.clef === 'bass' ? 'Bass clef' : 'Treble clef'; }

/* ---------- Dates (local midnight is the day boundary) ---------- */
function pad(n) { return (n < 10 ? '0' : '') + n; }
function dayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function keyToDate(k) { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0); } // noon: safe from DST shifts
function addDays(k, n) { const d = keyToDate(k); d.setDate(d.getDate() + n); return dayKey(d); }
function todayKey() { return dayKey(new Date()); }
function niceDate(k) { return keyToDate(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); }

/* ---------- Storage ---------- */
let memoryStore = null;
function freshData() { return { v: 1, cards: {}, days: {}, best: 0, settings: { sound: true }, totals: { answers: 0, correct: 0 } }; }
function loadData() {
  try {
    const raw = memoryStore || localStorage.getItem(STORE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.v === 1) { d.cards = d.cards || {}; d.days = d.days || {}; d.settings = d.settings || { sound: true }; d.totals = d.totals || { answers: 0, correct: 0 }; d.best = d.best || 0; return d; }
    }
  } catch (e) { /* fall through */ }
  return freshData();
}
let data = loadData();
function saveData() {
  const raw = JSON.stringify(data);
  try { localStorage.setItem(STORE_KEY, raw); memoryStore = null; } catch (e) { memoryStore = raw; }
}
function card(id) {
  if (!data.cards[id]) data.cards[id] = { box: 0, due: todayKey(), seen: 0, correct: 0, wrong: 0, learned: false, learnedOn: null };
  return data.cards[id];
}
function isLearned(id) { return !!(data.cards[id] && data.cards[id].learned); }

/* ---------- Daily plan ---------- */
function buildPlan(key) {
  const newIds = ORDER.filter(function (n) { return !isLearned(n.id); }).slice(0, NEW_PER_DAY).map(function (n) { return n.id; });
  const due = ORDER.filter(function (n) { return isLearned(n.id) && data.cards[n.id].due <= key && newIds.indexOf(n.id) < 0; })
    .sort(function (a, b) { const ca = data.cards[a.id], cb = data.cards[b.id]; return ca.due < cb.due ? -1 : ca.due > cb.due ? 1 : ca.box - cb.box; })
    .slice(0, REVIEW_CAP).map(function (n) { return n.id; });
  return { newIds: newIds, revIds: due, newDone: {}, revDone: {}, answers: 0, firstTry: 0, complete: false };
}
function ensurePlan() {
  const key = todayKey();
  let changed = false;
  if (!data.days[key]) { data.days[key] = buildPlan(key); changed = true; }
  if (checkComplete(key)) changed = true;
  if (changed) saveData();
  return data.days[key];
}
function checkComplete(key) {
  const p = data.days[key];
  if (!p || p.complete) return false;
  const ok = p.newIds.every(function (id) { return p.newDone[id]; }) && p.revIds.every(function (id) { return p.revDone[id]; });
  if (!ok) return false;
  p.complete = true;
  data.best = Math.max(data.best || 0, streakFor(key));
  return true;
}
function streakFor(fromKey) {
  let k = fromKey, n = 0;
  while (data.days[k] && data.days[k].complete) { n++; k = addDays(k, -1); }
  return n;
}
// Streak = consecutive completed days ending today (or yesterday, if today is not finished yet).
function currentStreak() {
  const t = todayKey();
  if (data.days[t] && data.days[t].complete) return streakFor(t);
  return streakFor(addDays(t, -1));
}
function counts(p) {
  return {
    newDone: p.newIds.filter(function (id) { return p.newDone[id]; }).length, newTotal: p.newIds.length,
    revDone: p.revIds.filter(function (id) { return p.revDone[id]; }).length, revTotal: p.revIds.length,
  };
}

/* ---------- Session (flash-card queue) ---------- */
let rng = Math.random;
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
// 4 letter answers: the right one plus 3 others, preferring letters near it (easy to confuse).
function makeChoices(note) {
  const ci = LETTERS.indexOf(note.letter);
  const others = LETTERS.filter(function (l) { return l !== note.letter; }).map(function (l) {
    const di = Math.abs(LETTERS.indexOf(l) - ci), dist = Math.min(di, 7 - di);
    return { l: l, s: dist + rng() * 1.6 };
  }).sort(function (a, b) { return a.s - b.s; }).slice(0, 3).map(function (x) { return x.l; });
  return shuffle(others.concat([note.letter]));
}
const state = {
  screen: 'home', tab: 'home', session: null, answered: null, choices: [], introDone: {}, timer: null, installEvt: null,
};
function startSession(kind) {
  const p = ensurePlan(), key = todayKey();
  let queue;
  if (kind === 'today') {
    queue = p.newIds.filter(function (id) { return !p.newDone[id]; })
      .concat(shuffle(p.revIds.filter(function (id) { return !p.revDone[id]; })));
  } else {
    const pool = ORDER.filter(function (n) { return isLearned(n.id); }).map(function (n) { return n.id; });
    queue = shuffle(pool).slice(0, 10);
  }
  if (!queue.length) { go('home'); return; }
  state.session = { kind: kind, day: key, queue: queue, total: queue.length, tries: {}, missed: {}, firstTry: 0, answers: 0, done: 0 };
  state.answered = null;
  prepareCard();
}
function currentId() { return state.session && state.session.queue.length ? state.session.queue[0] : null; }
function prepareCard() {
  const id = currentId();
  state.answered = null;
  if (!id) { finishSession(); return; }
  const n = BY_ID[id], c = card(id);
  const p = data.days[state.session.day];
  const isNew = state.session.kind === 'today' && p && p.newIds.indexOf(id) >= 0 && c.seen === 0 && !state.introDone[id];
  state.choices = makeChoices(n);
  state.screen = isNew ? 'intro' : 'card';
  render();
}
function answer(letter) {
  if (state.answered || !state.session) return;
  const s = state.session, id = currentId(), n = BY_ID[id], c = card(id);
  const ok = letter === n.letter, first = !s.tries[id];
  s.tries[id] = (s.tries[id] || 0) + 1;
  s.answers++; c.seen++; data.totals.answers++;
  const p = data.days[s.day];
  if (p && s.kind === 'today') p.answers++;
  s.queue.shift();
  if (ok) {
    c.correct++; data.totals.correct++;
    if (first) { s.firstTry++; if (p && s.kind === 'today') p.firstTry++; }
    if (s.kind === 'today') {
      if (!c.learned) { c.learned = true; c.learnedOn = s.day; }
      c.box = Math.min(5, c.box + 1);
      c.due = addDays(s.day, INTERVALS[c.box]);
      if (p) { if (p.newIds.indexOf(id) >= 0) p.newDone[id] = true; else p.revDone[id] = true; }
    }
    s.done++;
    playNote(n);
  } else {
    c.wrong++; c.box = 0; c.due = s.day; s.missed[id] = true;
    s.queue.splice(Math.min(s.queue.length, 3), 0, id);   // the missed note comes back a few cards later
    playWrong(n);
  }
  if (p && s.kind === 'today') checkComplete(s.day);
  saveData();
  state.fbNonce = (state.fbNonce || 0) + 1;
  state.answered = { letter: letter, ok: ok, id: id, nonce: state.fbNonce };
  render();
  if (ok) state.timer = setTimeout(nextCard, 1100);
}
function nextCard() { clearTimer(); if (!state.session) return; prepareCard(); }
function clearTimer() { if (state.timer) { clearTimeout(state.timer); state.timer = null; } }
function finishSession() {
  clearTimer();
  state.screen = 'summary';
  render();
}
function go(screen) { clearTimer(); state.screen = screen; if (screen === 'home' || screen === 'progress') { state.tab = screen; state.session = null; state.answered = null; } render(); }

/* ---------- Sound ---------- */
let audioCtx = null;
function ensureAudio() {
  if (!data.settings.sound) return null;
  try {
    if (!audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; audioCtx = new AC(); }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  } catch (e) { return null; }
}
function freq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function playMidi(m, dur, delay) {
  const ctx = ensureAudio(); if (!ctx) return;
  window.__lastSound = { kind: 'note', midi: m, t: Date.now() };
  dur = dur || 1.1;
  const t0 = ctx.currentTime + 0.02 + (delay || 0), f = freq(m);
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t0);
  ng.gain.exponentialRampToValueAtTime(0.3, t0 + 0.008);
  ng.gain.exponentialRampToValueAtTime(0.07, t0 + dur * 0.45);
  ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(8000, f * 8), t0);
  lp.frequency.exponentialRampToValueAtTime(Math.max(400, f * 2), t0 + dur);
  ng.connect(lp); lp.connect(out);
  [[1, 1.0, 1.0], [2, 0.45, 0.6], [3, 0.2, 0.4], [4, 0.1, 0.28]].forEach(function (pp) {
    [-4, 4].forEach(function (cents) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = pp[0] === 1 ? 'triangle' : 'sine';
      o.frequency.value = f * pp[0] * Math.pow(2, cents / 1200);
      g.gain.setValueAtTime(pp[1] * 0.5, t0);
      if (pp[0] > 1) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, pp[1] * 0.025), t0 + dur * pp[2]);
      o.connect(g); g.connect(ng); o.start(t0); o.stop(t0 + dur + 0.05);
    });
  });
}
function playNote(n) { playMidi(n.midi, 1.1, 0); }
// Wrong answer: a short low "bonk", then the correct note so the right sound is what she remembers.
function playWrong(n) {
  const ctx = ensureAudio(); if (!ctx) return;
  window.__lastSound = { kind: 'wrong', t: Date.now() };
  const t0 = ctx.currentTime + 0.02;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.setValueAtTime(170, t0); o.frequency.exponentialRampToValueAtTime(95, t0 + 0.22);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
  o.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + 0.3);
  playMidi(n.midi, 1.0, 0.4);
  window.__lastSound = { kind: 'wrong', t: Date.now() };
}

/* ---------- Staff drawing ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
const S = 18, HALF = S / 2, MIN_STEP = -6, MAX_STEP = 14, TOP_PAD = 30, BOT_PAD = 30;
const VB_W = 360, VB_H = TOP_PAD + (MAX_STEP - MIN_STEP) * HALF + BOT_PAD, NOTE_X = 236;
function yOf(step) { return TOP_PAD + (MAX_STEP - step) * HALF; }
function se(name, attrs, parent) { const e = document.createElementNS(SVGNS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
function drawStaff(n, color) {
  const svg = se('svg', { viewBox: '0 0 ' + VB_W + ' ' + VB_H, role: 'img', 'aria-label': clefName(n) + ' with a note on the staff' });
  const ink = '#1b1f2a';
  for (let s = 0; s <= 8; s += 2) se('line', { x1: 12, x2: VB_W - 12, y1: yOf(s), y2: yOf(s), stroke: ink, 'stroke-width': 1.6 }, svg);
  const lg = [];
  if (n.step <= -2) for (let s = -2; s >= n.step; s -= 2) lg.push(s);
  if (n.step >= 10) for (let s = 10; s <= n.step; s += 2) lg.push(s);
  lg.forEach(function (s) { se('line', { x1: NOTE_X - S * 1.4, x2: NOTE_X + S * 1.4, y1: yOf(s), y2: yOf(s), stroke: ink, 'stroke-width': 1.8 }, svg); });
  const clef = se('text', { x: 18, y: yOf(0), 'font-family': 'NotesMusic, serif', 'font-size': 4 * S, fill: ink }, svg);
  clef.textContent = n.clef === 'bass' ? '\uD834\uDD22' : '\uD834\uDD1E';
  const y = yOf(n.step), col = color || ink;
  const up = n.step < 4;
  if (up) se('line', { x1: NOTE_X + S * 0.62, x2: NOTE_X + S * 0.62, y1: y - 2, y2: y - 3.4 * S, stroke: col, 'stroke-width': 2.4 }, svg);
  else se('line', { x1: NOTE_X - S * 0.62, x2: NOTE_X - S * 0.62, y1: y + 2, y2: y + 3.4 * S, stroke: col, 'stroke-width': 2.4 }, svg);
  se('ellipse', { cx: NOTE_X, cy: y, rx: S * 0.68, ry: S * 0.5, transform: 'rotate(-22 ' + NOTE_X + ' ' + y + ')', fill: col, stroke: col, 'stroke-width': 1 }, svg);
  return svg;
}

/* ---------- Sarcastic Mode (optional, off by default; stored in data.settings.sarcastic) ---------- */
function isSarc() { return !!(data.settings && data.settings.sarcastic); }
const SARC = {
  title: ['Notes a Day. Obviously.', 'Notes a Day (brace yourself)', 'Oh good, Notes a Day', 'Notes a Day: the notes won\u2019t read themselves'],
  tagline: ['5 new notes a day. The piano insists.', 'Only 5 new notes today. How generous.', '5 notes a day. Pace yourself, virtuoso.', 'Today\u2019s assignment, from the music police: 5 notes'],
  streakZero: ['day streak. A bold start.', 'day streak. Fashionably late.', 'day streak. We believe in you. Mostly.', 'day streak. The flame is taking a nap.'],
  streakOne: ['day streak. Adorable.', 'day streak. Don\u2019t let it go to your head.', 'day streak. A streak in its infancy.'],
  streakMany: ['days in a row. Look who\u2019s committed.', 'days in a row. The piano is mildly impressed.', 'days in a row. Somebody\u2019s been showing up.', 'days in a row. Okay, okay, bravo.'],
  streakLbl: ['day streak (allegedly)', 'days in a row of glory', 'day streak. No pressure.', 'consecutive days of trying'],
  planTitle: ['Today\u2019s to-do list (sigh)', 'Today\u2019s grand agenda', 'What today demands of you', 'Today\u2019s homework. Yes, again.'],
  newNotesLbl: ['New notes (fresh arrivals)', 'Brand-new notes', 'New notes to befriend'],
  reviewsLbl: ['Reviews (they\u2019re back)', 'Old notes, returning', 'Reviews. They missed you.'],
  planSummary: ['Today\u2019s new notes: {list}. Lucky them.', 'Meet today\u2019s new notes: {list}. Try to act surprised.', 'Today\u2019s newcomers: {list}. Applause optional.'],
  allLearned: ['All 30 notes learned. Show-off. (Kidding. Mostly.)', 'All 30 notes learned. The staff has nothing left to teach you. Almost.', 'All 30 notes learned. Now it\u2019s just reviews forever. Yay?'],
  doneBanner: ['Today\u2019s goal: done. Go be smug about it.', 'Finished for today. The piano applauds politely.', 'All done. See you tomorrow, maestro.', 'Done! You may now accept your imaginary trophy.'],
  start: ['Fine, let\u2019s practice', 'Okay, okay, let\u2019s do this', 'Start practicing (if you must)', 'Summon today\u2019s notes'],
  cont: ['Back to it, I suppose', 'Resume the saga', 'Continue. The notes are waiting.', 'Keep going, maestro'],
  more: ['More practice? Glutton for punishment.', 'Encore! 10 more cards', 'Practice more (10 cards, lucky you)', 'Fine, 10 more cards'],
  install: ['Put me on your home screen. I won\u2019t be offended if you don\u2019t.', 'Add to home screen (I\u2019ll behave)'],
  introTag: ['A WILD NEW NOTE', 'NEW NOTE, DRAMATIC ENTRANCE', 'BEHOLD: A NEW NOTE', 'NEW NOTE ALERT'],
  introSub: ['{clef} \u00B7 {label} \u00B7 try to remember it', '{clef} \u00B7 {label} \u00B7 commit it to memory, please', '{clef} \u00B7 {label} \u00B7 it\u2019s new, be nice'],
  hear: ['Hear it (yes, it makes a sound)', '\u25B6  Listen, if you please', '\u25B6  Go on, hear it'],
  gotIt: ['Obviously I got it. Quiz me.', 'Sure, quiz me', 'Got it. Probably. Quiz me.', 'Fine, quiz me'],
  kindNew: ['New note (dramatic entrance)', 'New note. Act surprised.', 'A new note'],
  kindReview: ['Review (we meet again)', 'Review. Old friends.', 'Review: round two'],
  kindPractice: ['Bonus round', 'Extra practice. Overachiever.', 'Practice (for fun, allegedly)'],
  question: ['So\u2026 what note is this?', 'What note is this? No peeking.', 'Name that note. Take your time.', 'And this note would be\u2026?', 'Well? What note is this?'],
  correct: ['Correct! {L}. Look at you.', 'Nailed it. {L}.', 'Yes, {L}. Obviously.', '{L}! Correct. Cue the tiny parade.', 'Correct: {L}. The piano bows.', '{L}. Right! Who knew? (You did.)'],
  wrong: ['Plot twist: it\u2019s {L}.', 'Not quite. It\u2019s {L}. Happens to the best of us.', 'Bold choice. It\u2019s {L}.', 'So close. The note is {L}.', 'Nope, it\u2019s {L}. We\u2019ll get it next time.'],
  wrongSub: ['You said {X}. It\u2019ll be back. Like a boomerang with sheet music.', 'You picked {X}. This one will swing by again soon.', 'You said {X}. No hard feelings; it\u2019ll come back for a rematch.'],
  next: ['Onward', 'Next, please', 'Fine, next', 'Moving on'],
  homeBtnTop: ['Escape', 'Flee home', 'Home (for now)'],
  summaryComplete: ['Goal complete! Shocking. Wonderful.', 'Goal complete! Cue the applause.', 'You finished. Somebody get a confetti cannon.', 'Goal complete. The staff salutes you.'],
  summaryNice: ['Nice work! Don\u2019t let it go to your head.', 'Well, look who practiced.', 'Nice work. Mostly.', 'Not bad. Not bad at all.'],
  summaryCompleteSub: ['Every new note and review: done. Go brag, gently.', 'You finished today\u2019s new notes and reviews. Impressive, frankly.', 'All of today\u2019s notes handled. Take a bow.'],
  summaryPartialSub: ['Come back any time to finish. The notes aren\u2019t going anywhere.', 'Today\u2019s plan is still waiting. Patiently. Mostly.', 'Not finished yet. The staff will keep your seat.'],
  summaryPracticeSub: ['Extra practice done. Overachiever.', 'Bonus round complete. Look at you go.', 'Extra practice: conquered.'],
  statFirst: ['right first try', 'right on the first try (show-off)', 'first-try wins'],
  statRevisit: ['notes to revisit', 'notes asking for a rematch', 'notes wanting a do-over'],
  statStreak: ['day streak', 'day streak (allegedly)', 'days in a row'],
  statScore: ['first-try score', 'first-try score (fancy)', 'score, first try'],
  backHome: ['Back to the throne room', 'Return home', 'Fine, back home', 'Back home we go'],
  progressTitle: ['Behold: your progress', 'Your progress (cue dramatic music)', 'Your progress, in all its glory'],
  progressSub: ['Notes learned, streak and review levels. Riveting stuff.', 'Everything you\u2019ve learned. Prepare to be impressed.', 'A thrilling tour of your notes'],
  pStreak: ['day streak', 'day streak (sure)', 'streak'],
  pBest: ['best streak', 'best streak ever (so far)', 'record streak'],
  pLearned: ['notes learned', 'notes conquered', 'notes in the bag'],
  pAcc: ['answers correct', 'answers that were right', 'correct answers'],
  trebleTitle: ['Treble clef (middle C and up, up, up)', 'Treble clef: the high road', 'Treble clef (middle C and up)'],
  bassTitle: ['Bass clef (middle C and down, down, down)', 'Bass clef: the low road', 'Bass clef (middle C and down)'],
  legend: ['Grey = not learned yet \u00B7 yellow = new \u00B7 light green = learning \u00B7 dark green = basically famous. Dashed = next up.', 'Grey: strangers \u00B7 yellow: new friends \u00B7 light green: acquaintances \u00B7 dark green: best friends. Dashed: next in line.', 'Grey = not yet \u00B7 yellow = new \u00B7 light green = getting there \u00B7 dark green = well known. Dashed = you\u2019re up next.'],
  last14: ['The last 14 days, judged gently', 'Last 14 days (no pressure)', 'Last 14 days: the saga'],
  last14Fine: ['A day counts when its 5 new notes and its reviews are done. Midnight on this phone is the judge.', 'Finish the 5 new notes and the reviews to earn a green day. The day changes at midnight, because of course it does.'],
  sound: ['Sound (the musical kind)', 'Sound', 'Sound effects, maestro'],
  reset: ['Reset all progress (think twice)', 'Reset all progress. Dramatic, but okay.', 'Wipe the slate clean'],
  savedFine: ['Progress lives only on this phone, in Chrome. No cloud gossip. To install: Chrome menu \u22EE \u2192 Add to Home screen.', 'Saved only on this phone. Your secrets are safe. To install: Chrome menu \u22EE \u2192 Add to Home screen.'],
  resetTitle: ['Reset all progress? Really?', 'Wipe everything? Bold.', 'Reset all progress?'],
  resetBody: ['This clears learned notes, streak and history on this phone. Poof.', 'All learned notes, streak and history on this phone: gone. Just checking.', 'Bye-bye learned notes, streak and history on this phone.'],
  resetYes: ['Yes, wipe it', 'Do it. Poof.', 'Yes, reset it all'],
  resetNo: ['Never mind, keep my glory', 'Nope, keep it', 'Cancel, I changed my mind'],
  tabToday: ['Today (sigh)', 'Today, allegedly', 'Today\u2019s ordeal'],
  tabProgress: ['Progress report', 'The scoreboard', 'Bragging rights'],
};
const sarcMemo = {}, sarcLast = {};
function sarcPick(key, arr, vars) {
  if (!Array.isArray(arr)) return arr;
  let i = sarcMemo[key];
  if (i === undefined) {
    i = Math.floor(Math.random() * arr.length);
    if (arr.length > 1 && i === sarcLast[key]) i = (i + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length;
    sarcLast[key] = i; sarcMemo[key] = i;
  }
  let t = arr[i];
  if (vars) for (const k in vars) t = t.split('{' + k + '}').join(vars[k]);
  return t;
}
// sx(key, normal, vars): normal text unless sarcastic mode is on.
function sx(key, normal, vars) { return isSarc() ? sarcPick(key, SARC[key.split('#')[0]], vars) : normal; }
function clearSarcMemo(prefix) { for (const k in sarcMemo) if (!prefix || k.indexOf(prefix) === 0) delete sarcMemo[k]; }
function sarcButton(id) {
  return h('button', { class: 'btn sarc' + (isSarc() ? ' on' : ''), id: id, type: 'button', 'aria-pressed': String(isSarc()),
    text: isSarc() ? 'Fine, be nice again' : 'Be more Sarcastic Mode', onclick: toggleSarc });
}
function toggleSarc() {
  data.settings.sarcastic = !isSarc();
  clearSarcMemo();
  saveData();
  render();
}

/* ---------- UI helpers ---------- */
const app = document.getElementById('app');
const tabs = document.getElementById('tabs');
const overlay = document.getElementById('overlay');
function h(tag, attrs, kids) {
  const e = document.createElement(tag);
  for (const k in (attrs || {})) {
    const v = attrs[k];
    if (v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  (kids || []).forEach(function (c) { if (c == null || c === false) return; e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  return e;
}
function bar(frac, cls) { const b = h('div', { class: 'bar ' + (cls || '') }); const s = h('span'); s.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%'; b.appendChild(s); return b; }
function flame() {
  const w = document.createElement('div');
  w.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3c2 8 11 12 11 24a11 11 0 0 1-22 0c0-5 2-8 5-11 0 4 2 6 4 6 -2-7 0-13 2-19z" fill="#e8734a"/><path d="M24 24c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 3-5 5-11z" fill="#ffd166"/></svg>';
  return w.firstChild;
}
function render() {
  clearOverlay();
  app.innerHTML = '';
  const showTabs = state.screen === 'home' || state.screen === 'progress';
  tabs.hidden = !showTabs;
  document.getElementById('tabToday').classList.toggle('on', state.tab === 'home');
  document.getElementById('tabProgress').classList.toggle('on', state.tab === 'progress');
  document.getElementById('tabToday').textContent = sx('tabToday', 'Today');
  document.getElementById('tabProgress').textContent = sx('tabProgress', 'Progress');
  document.body.classList.toggle('sarc-on', isSarc());
  if (state.screen === 'home') renderHome();
  else if (state.screen === 'progress') renderProgress();
  else if (state.screen === 'intro') renderIntro();
  else if (state.screen === 'card') renderCard();
  else if (state.screen === 'summary') renderSummary();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tab').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-tab')); }); });
function clearOverlay() { overlay.hidden = true; overlay.innerHTML = ''; }

/* ---------- Home ("Today") ---------- */
function planSummary(p) {
  const notes = p.newIds.map(function (id) { return BY_ID[id]; });
  if (!notes.length) return sx('allLearned', 'You have learned all 30 notes. Keep them fresh with reviews.');
  const ts = notes.filter(function (n) { return n.clef === 'treble'; }), bs = notes.filter(function (n) { return n.clef === 'bass'; });
  const parts = [];
  if (ts.length) parts.push('Treble ' + ts[0].label + (ts.length > 1 ? '\u2013' + ts[ts.length - 1].label : ''));
  if (bs.length) parts.push('Bass ' + bs[0].label + (bs.length > 1 ? '\u2013' + bs[bs.length - 1].label : ''));
  return sx('planSummary', 'Today\u2019s new notes: ' + parts.join(' and '), { list: parts.join(' and ') });
}
function renderHome() {
  const p = ensurePlan(), c = counts(p), streak = currentStreak();
  const started = c.newDone + c.revDone > 0;
  app.appendChild(h('div', { class: 'head' }, [h('h1', { text: sx('title', 'Notes a Day') }), h('p', { text: sx('tagline', '5 new piano notes every day') + ' \u00B7 ' + niceDate(todayKey()) })]));
  app.appendChild(h('div', { class: 'card' }, [
    h('div', { class: 'streak' }, [flame(), h('div', {}, [h('div', { class: 'num', id: 'streakNum', text: String(streak) }),
      h('div', { class: 'lbl', text: sx(streak === 0 ? 'streakZero' : streak === 1 ? 'streakOne' : 'streakMany', streak === 1 ? 'day streak' : 'day streak', { n: String(streak) }) })])]),
  ]));
  const chips = p.newIds.map(function (id) { return h('span', { class: 'chip' + (p.newDone[id] ? ' done' : ''), text: BY_ID[id].label }); });
  const goalCard = h('div', { class: 'card', id: 'todayCard' }, [
    h('h2', { text: sx('planTitle', 'Today\u2019s plan') }),
    h('div', { class: 'goal' }, [
      h('div', { class: 'row' }, [h('span', { text: sx('newNotesLbl', 'New notes') }), h('b', { id: 'newProg', text: c.newDone + '/' + c.newTotal })]),
      bar(c.newTotal ? c.newDone / c.newTotal : 1),
      h('div', { class: 'chips' }, chips),
    ]),
    h('div', { class: 'goal' }, [
      h('div', { class: 'row' }, [h('span', { text: sx('reviewsLbl', 'Reviews') }), h('b', { id: 'revProg', text: c.revDone + '/' + c.revTotal })]),
      bar(c.revTotal ? c.revDone / c.revTotal : 1, 'rev'),
    ]),
    h('p', { class: 'fine', text: planSummary(p) }),
  ]);
  app.appendChild(h('div', { class: 'sarc-row' }, [sarcButton('sarcBtnHome')]));
  app.appendChild(goalCard);
  const learnedCount = ORDER.filter(function (n) { return isLearned(n.id); }).length;
  if (p.complete) {
    goalCard.appendChild(h('div', { class: 'complete-banner', id: 'doneBanner', text: sx('doneBanner', 'Today\u2019s goal is done. See you tomorrow!') }));
  }
  const actions = h('div', { class: 'card' });
  if (!p.complete) actions.appendChild(h('button', { class: 'btn accent', id: 'startBtn', type: 'button', text: started ? sx('cont', 'Continue today\u2019s practice') : sx('start', 'Start today\u2019s practice'), onclick: function () { startSession('today'); } }));
  if (learnedCount > 0) actions.appendChild(h('button', { class: p.complete ? 'btn accent' : 'btn light', id: 'moreBtn', type: 'button', text: sx('more', 'Practice more (10 cards)'), onclick: function () { startSession('practice'); } }));
  if (state.installEvt) actions.appendChild(h('button', { class: 'btn light small', id: 'installBtn', type: 'button', text: sx('install', 'Add to home screen'), onclick: function () { const e = state.installEvt; state.installEvt = null; e.prompt(); render(); } }));
  if (actions.childNodes.length) app.appendChild(actions);
}

/* ---------- Practice screens ---------- */
function topBar() {
  const s = state.session, p = data.days[s.day];
  let meta;
  if (s.kind === 'today' && p) { const c = counts(p); meta = h('div', { class: 'meta' }, ['New ', h('b', { text: c.newDone + '/' + c.newTotal }), ' \u00B7 Reviews ', h('b', { text: c.revDone + '/' + c.revTotal })]); }
  else meta = h('div', { class: 'meta' }, ['Practice ', h('b', { text: s.done + '/' + s.total })]);
  return h('div', { class: 'ptop' }, [h('button', { class: 'close', id: 'closeBtn', type: 'button', 'aria-label': 'Back to home', text: sx('homeBtnTop', 'Home'), onclick: function () { go('home'); } }), meta]);
}
function renderIntro() {
  const n = BY_ID[currentId()];
  app.appendChild(topBar());
  app.appendChild(h('div', { class: 'kind' }, [h('span', { class: 'newtag', text: sx('introTag', 'NEW NOTE') })]));
  app.appendChild(h('div', { class: 'staff-wrap' }, [drawStaff(n)]));
  app.appendChild(h('div', { class: 'intro-name', id: 'introName', text: noteTitle(n) }));
  app.appendChild(h('p', { class: 'intro-sub', text: sx('introSub', clefName(n) + ' \u00B7 ' + n.label, { clef: clefName(n), label: n.label }) }));
  app.appendChild(h('button', { class: 'btn light', id: 'hearBtn', type: 'button', text: sx('hear', '\u25B6  Hear it'), onclick: function () { playNote(n); } }));
  app.appendChild(h('button', { class: 'btn accent', id: 'gotItBtn', type: 'button', text: sx('gotIt', 'Got it \u2013 quiz me'), onclick: function () { state.introDone[n.id] = true; playNote(n); state.screen = 'card'; render(); } }));
}
function renderCard() {
  const a = state.answered, n = BY_ID[a ? a.id : currentId()];
  app.appendChild(topBar());
  const s = state.session, p = data.days[s.day];
  const isNew = s.kind === 'today' && p && p.newIds.indexOf(n.id) >= 0;
  app.appendChild(h('div', { class: 'kind', text: s.kind === 'practice' ? sx('kindPractice', 'Practice') : isNew ? sx('kindNew', 'New note') : sx('kindReview', 'Review') }));
  app.appendChild(h('div', { class: 'q', text: sx('question#' + n.id, 'What note is this?') }));
  app.appendChild(h('div', { class: 'staff-wrap' + (a && !a.ok ? ' shake' : ''), id: 'staffWrap' }, [drawStaff(n, a ? (a.ok ? '#1f7a4d' : '#b42318') : null)]));
  const ch = h('div', { class: 'choices', id: 'choices' });
  state.choices.forEach(function (l) {
    let cls = 'choice';
    if (a) { if (l === n.letter) cls += ' ok'; else if (l === a.letter) cls += ' bad'; }
    ch.appendChild(h('button', { class: cls, type: 'button', 'data-letter': l, 'aria-label': 'Note ' + l, text: l, disabled: a ? 'disabled' : null, onclick: function () { answer(l); } }));
  });
  if (a) Array.prototype.forEach.call(ch.children, function (b) { b.disabled = true; });
  app.appendChild(ch);
  if (a) {
    const fb = h('div', { class: 'feedback ' + (a.ok ? 'ok' : 'bad'), id: 'feedback' });
    const fk = '#fb' + a.nonce, fv = { L: n.letter, X: a.letter };
    if (a.ok) fb.appendChild(h('div', { class: 'msg', text: sx('correct' + fk, 'Correct! ' + n.letter, fv) }));
    else {
      fb.appendChild(h('div', { class: 'msg', text: sx('wrong' + fk, 'Not quite \u2013 that note is ' + n.letter, fv) }));
      fb.appendChild(h('div', { class: 'sub', text: sx('wrongSub' + fk, 'You said ' + a.letter + '. This one will come back soon.', fv) }));
    }
    fb.appendChild(h('button', { class: 'btn ' + (a.ok ? 'light' : 'accent') + ' small', id: 'nextBtn', type: 'button', text: sx('next#fb' + a.nonce, 'Next'), onclick: nextCard }));
    app.appendChild(fb);
  }
}
function renderSummary() {
  const s = state.session, p = data.days[s.day], today = s.kind === 'today';
  const streak = currentStreak();
  const acc = s.answers ? Math.round(100 * s.firstTry / s.total) : 0;
  const box = h('div', { class: 'card summary', id: 'summary' });
  box.appendChild(h('div', { class: 'big', text: today && p && p.complete ? sx('summaryComplete', 'Goal complete!') : sx('summaryNice', 'Nice work!') }));
  box.appendChild(h('p', { class: 'fine', text: today ? (p && p.complete ? sx('summaryCompleteSub', 'You finished today\u2019s new notes and reviews.') : sx('summaryPartialSub', 'Come back any time to finish today\u2019s plan.')) : sx('summaryPracticeSub', 'Extra practice done.') }));
  box.appendChild(h('div', { class: 'stats' }, [
    h('div', { class: 'stat' }, [h('b', { text: s.firstTry + '/' + s.total }), h('span', { text: sx('statFirst', 'right first try') })]),
    h('div', { class: 'stat' }, [h('b', { text: String(Object.keys(s.missed).length) }), h('span', { text: sx('statRevisit', 'notes to revisit') })]),
    h('div', { class: 'stat' }, [h('b', { text: String(streak) }), h('span', { text: sx('statStreak', 'day streak') })]),
    h('div', { class: 'stat' }, [h('b', { text: acc + '%' }), h('span', { text: sx('statScore', 'first-try score') })]),
  ]));
  box.appendChild(h('button', { class: 'btn accent', id: 'homeBtn', type: 'button', text: sx('backHome', 'Back to home'), onclick: function () { go('home'); } }));
  app.appendChild(box);
}

/* ---------- Progress ---------- */
function tileLevel(n) {
  const c = data.cards[n.id];
  if (!c || !c.learned) return 0;
  return c.box >= 4 ? 3 : c.box >= 2 ? 2 : 1;
}
function renderProgress() {
  const p = ensurePlan(), streak = currentStreak();
  const learned = ORDER.filter(function (n) { return isLearned(n.id); }).length;
  const t = data.totals, acc = t.answers ? Math.round(100 * t.correct / t.answers) : 0;
  const nextId = (ORDER.filter(function (n) { return !isLearned(n.id); })[0] || {}).id;
  app.appendChild(h('div', { class: 'head' }, [h('h1', { text: sx('progressTitle', 'Your progress') }), h('p', { text: sx('progressSub', 'Notes learned, streak and review levels') })]));
  app.appendChild(h('div', { class: 'card' }, [
    h('div', { class: 'stats' }, [
      h('div', { class: 'stat' }, [h('b', { id: 'pStreak', text: String(streak) }), h('span', { text: sx('pStreak', 'day streak') })]),
      h('div', { class: 'stat' }, [h('b', { id: 'pBest', text: String(Math.max(data.best || 0, streak)) }), h('span', { text: sx('pBest', 'best streak') })]),
      h('div', { class: 'stat' }, [h('b', { id: 'pLearned', text: learned + '/' + ORDER.length }), h('span', { text: sx('pLearned', 'notes learned') })]),
      h('div', { class: 'stat' }, [h('b', { id: 'pAcc', text: acc + '%' }), h('span', { text: sx('pAcc', 'answers correct') })]),
    ]),
    bar(learned / ORDER.length),
  ]));
  [['treble', sx('trebleTitle', 'Treble clef (middle C and up)')], ['bass', sx('bassTitle', 'Bass clef (middle C and down)')]].forEach(function (cl) {
    const g = h('div', { class: 'grid' });
    ORDER.filter(function (n) { return n.clef === cl[0]; }).forEach(function (n) {
      const lv = tileLevel(n);
      const day = Math.floor(ORDER.indexOf(n) / NEW_PER_DAY) + 1;
      g.appendChild(h('button', { class: 'tile l' + lv + (n.id === nextId ? ' next' : ''), type: 'button', 'data-id': n.id, 'aria-label': n.label + ', day ' + day, onclick: function () { if (lv > 0) playNote(n); } }, [n.label, h('small', { text: 'day ' + day })]));
    });
    app.appendChild(h('div', { class: 'card' }, [h('h2', { text: cl[1] }), g]));
  });
  app.appendChild(h('div', { class: 'card' }, [h('p', { class: 'fine', text: sx('legend', 'Grey = not learned yet \u00B7 yellow = new \u00B7 light green = learning \u00B7 dark green = well known. Dashed = next up.') })]));
  const days = h('div', { class: 'days' });
  for (let i = 13; i >= 0; i--) {
    const k = addDays(todayKey(), -i), on = data.days[k] && data.days[k].complete;
    days.appendChild(h('div', { class: 'day' + (on ? ' on' : '') + (i === 0 ? ' today' : ''), 'data-day': k, 'aria-label': k + (on ? ' done' : ''), text: String(keyToDate(k).getDate()) }));
  }
  app.appendChild(h('div', { class: 'card' }, [h('h2', { text: sx('last14', 'Last 14 days') }), days, h('p', { class: 'fine', text: sx('last14Fine', 'A day counts when its 5 new notes and its reviews are done. The day changes at midnight on this phone.') })]));
  app.appendChild(h('div', { class: 'card' }, [
    h('div', { class: 'toggle' }, [h('span', { text: sx('sound', 'Sound') }), h('button', { class: 'switch' + (data.settings.sound ? ' on' : ''), id: 'soundBtn', type: 'button', 'aria-pressed': String(!!data.settings.sound), text: data.settings.sound ? 'On' : 'Off', onclick: function () { data.settings.sound = !data.settings.sound; saveData(); render(); } })]),
    sarcButton('sarcBtnSettings'),
    h('button', { class: 'btn danger small', id: 'resetBtn', type: 'button', text: sx('reset', 'Reset all progress'), onclick: confirmReset }),
    h('p', { class: 'fine', text: sx('savedFine', 'Progress is saved only on this phone, in Chrome. To install: Chrome menu \u22EE \u2192 Add to Home screen.') }),
  ]));
}
function confirmReset() {
  overlay.innerHTML = '';
  overlay.appendChild(h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' }, [
    h('h3', { text: sx('resetTitle', 'Reset all progress?') }), h('p', { class: 'fine', text: sx('resetBody', 'This clears learned notes, streak and history on this phone.') }),
    h('button', { class: 'btn danger', id: 'confirmReset', type: 'button', text: sx('resetYes', 'Yes, reset'), onclick: function () { const keepSarc = isSarc(); data = freshData(); if (keepSarc) data.settings.sarcastic = true; saveData(); state.introDone = {}; go('home'); } }),
    h('button', { class: 'btn light', id: 'cancelReset', type: 'button', text: sx('resetNo', 'Cancel'), onclick: clearOverlay }),
  ]));
  overlay.hidden = false;
}

/* ---------- Boot ---------- */
let shownDay = todayKey();
function checkDayChange() {
  const t = todayKey();
  if (t !== shownDay) {
    shownDay = t;
    if (state.screen === 'home' || state.screen === 'progress') render();
  }
}
document.addEventListener('visibilitychange', function () { if (!document.hidden) checkDayChange(); });
window.addEventListener('focus', checkDayChange);
window.addEventListener('pageshow', checkDayChange);
setInterval(checkDayChange, 20000);
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); state.installEvt = e; if (state.screen === 'home') render(); });
window.addEventListener('appinstalled', function () { state.installEvt = null; if (state.screen === 'home') render(); });
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.__SINGLE_FILE) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
// Small hook for automated tests.
window.NotesADay = {
  ORDER: ORDER, STORE_KEY: STORE_KEY, todayKey: todayKey, getData: function () { return data; }, reload: function () { data = loadData(); }, state: state,
  setRng: function (f) { rng = f; }, currentId: currentId, currentStreak: currentStreak, render: render,
};
render();
})();
