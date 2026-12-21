'use strict';
/* The app's data model (see www/index.html), re-implemented on the server.
   tasks: [{ id, title, cat:'work'|'home', due:ms|null, hasTime, done, doneAt, note, subs:[{id,text,done}] }]
   goals: { goals:[{ id, title, type:'check'|'number', dir:'min'|'max', target, unit, kind:'daily'|'days'|'week', days:[0-6], perWeek, created:'YYYY-MM-DD', paused }],
            log: { 'YYYY-MM-DD': { <goalId>: { ok, n? } } }, set: {...} }
   Unknown fields are always preserved, so a newer version of the app keeps working. */
const { dayKey, timeOf, dowOf, addDaysKey, zonedMs } = require('./util');

const normGoals = (g) => {
  const G = g && typeof g === 'object' && Array.isArray(g.goals) ? g : Object.assign({}, g || {}, { goals: [] });
  G.log = G.log || {};
  G.set = Object.assign({ on: true, time: '08:00', eveOn: true, eveTime: '20:00' }, G.set || {});
  return G;
};

function weekKeys(k) { const s = addDaysKey(k, -dowOf(k)); return [0, 1, 2, 3, 4, 5, 6].map((i) => addDaysKey(s, i)); }
function scheduled(g, k) {
  if (g.paused || k < (g.kind === 'week' ? weekKeys(g.created)[0] : g.created)) return false;
  if (g.kind === 'days') return (g.days || []).includes(dowOf(k));
  return true;
}
const entry = (G, g, k) => (G.log[k] || {})[g.id];
function status(G, g, k) {
  if (!scheduled(g, k)) return 'off';
  const e = entry(G, g, k);
  return !e ? 'pending' : e.ok ? 'ok' : 'no';
}
const weekCount = (G, g, k) => weekKeys(k).filter((x) => { const e = entry(G, g, x); return e && e.ok; }).length;
const targetText = (g) => (g.type !== 'number' ? '' : (g.dir === 'max' ? 'עד ' : 'לפחות ') + g.target + (g.unit ? ' ' + g.unit : ''));
const freqText = (g) => (g.kind === 'week' ? g.perWeek + ' פעמים בשבוע' : g.kind === 'days' ? 'בימים ' + (g.days || []).slice().sort().map((d) => 'אבגדהוש'[d] + '׳').join(' ') : 'כל יום');

function goalOut(g) {
  const o = { id: g.id, title: g.title, type: g.type, schedule: g.kind || 'daily', description: [targetText(g), freqText(g)].filter(Boolean).join(' · '), created: g.created, paused: !!g.paused };
  if (g.type === 'number') { o.target = g.target; o.direction = g.dir === 'max' ? 'max' : 'min'; o.unit = g.unit || ''; }
  if (g.kind === 'days') o.days = (g.days || []).slice().sort();
  if (g.kind === 'week') o.per_week = g.perWeek;
  return o;
}
function goalDayOut(G, g, k) {
  const e = entry(G, g, k), o = { id: g.id, title: g.title, type: g.type, status: status(G, g, k), description: [targetText(g), freqText(g)].filter(Boolean).join(' · ') };
  if (e && e.n != null) o.value = e.n;
  if (g.kind === 'week') o.week_progress = weekCount(G, g, k) + '/' + g.perWeek;
  return o;
}
function taskOut(t, tz) {
  const o = { id: t.id, title: t.title, category: t.cat === 'work' ? 'work' : 'home', done: !!t.done, date: t.due ? dayKey(t.due, tz) : null, time: t.due && t.hasTime ? timeOf(t.due, tz) : null };
  if (t.done && t.doneAt) o.done_at = new Date(t.doneAt).toISOString();
  if (t.note) o.note = t.note;
  if (t.subs && t.subs.length) o.subtasks = t.subs.map((s) => ({ id: s.id, text: s.text, done: !!s.done }));
  return o;
}
const byDue = (a, b) => (!!a.done - !!b.done) || ((a.due || 0) - (b.due || 0));
/* a unique id, like the app's Date.now() ids */
function newId(existing, now) { let id = now; const used = new Set(existing.map((x) => x.id)); while (used.has(id)) id++; return id; }
/* due timestamp from day + optional time, the way the app stores it (date only = 09:00 and hasTime:false) */
const dueFrom = (key, time, tz) => ({ due: zonedMs(key, time || '09:00', tz), hasTime: !!time });

module.exports = { normGoals, weekKeys, scheduled, entry, status, weekCount, targetText, goalOut, goalDayOut, taskOut, byDue, newId, dueFrom };
