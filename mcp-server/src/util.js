'use strict';
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = (n) => String(n).padStart(2, '0');

/* ---- days ("YYYY-MM-DD" keys, as in the app) in a given time zone ---- */
function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}
const dayKey = (ms, tz) => { const o = parts(ms, tz); return o.year + '-' + o.month + '-' + o.day; };
const timeOf = (ms, tz) => { const o = parts(ms, tz); return o.hour + ':' + o.minute; };
const isDayKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && !isNaN(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10))) && new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10))).toISOString().slice(0, 10) === k;
const isTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const utcOfKey = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)));
const dowOf = (k) => utcOfKey(k).getUTCDay(); // 0 = Sunday, like Date.getDay() in the app
const addDaysKey = (k, n) => { const d = utcOfKey(k); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function offsetAt(ms, tz) { const o = parts(Math.floor(ms / 1000) * 1000, tz); return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second) - Math.floor(ms / 1000) * 1000; }
/* wall-clock time (day key + HH:MM) in tz -> epoch ms */
function zonedMs(key, hhmm, tz) {
  const [h, m] = hhmm.split(':').map(Number);
  const guess = Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), h, m);
  let ms = guess - offsetAt(guess, tz);
  ms = guess - offsetAt(ms, tz);
  return ms;
}

class UserError extends Error { constructor(msg, code) { super(msg); this.userError = true; this.code = code || 'user_error'; } }

module.exports = { b64u, unb64u, esc, p2, dayKey, timeOf, isDayKey, isTime, dowOf, addDaysKey, zonedMs, UserError };
