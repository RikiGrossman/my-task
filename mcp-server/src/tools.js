'use strict';
const { dayKey, timeOf, isDayKey, isTime, UserError } = require('./util');
const D = require('./data');

const DATE = { type: 'string', description: 'תאריך בפורמט YYYY-MM-DD (לפי שעון ישראל)' };
const TIME = { type: 'string', description: 'שעה בפורמט HH:MM (24 שעות). בלי שעה = משימה לכל היום' };
const CAT = { type: 'string', enum: ['work', 'home'], description: 'work = עבודה, home = בית (ברירת מחדל)' };
const GOAL_ID = { type: 'integer', description: 'מזהה היעד (מ-list_goals / get_day)' };
const TASK_ID = { type: 'integer', description: 'מזהה המשימה (מ-list_tasks / get_day)' };
const CONFIRM = { type: 'boolean', description: 'חובה true, ורק אחרי שהמשתמשת אישרה במפורש את המחיקה' };
const goalProps = {
  title: { type: 'string', description: 'שם היעד' },
  target: { type: 'number', description: 'ערך היעד (ליעד מספרי בלבד), גדול מאפס' },
  direction: { type: 'string', enum: ['min', 'max'], description: 'min = לפחות (ברירת מחדל, למשל חלבון), max = לכל היותר (למשל קלוריות)' },
  unit: { type: 'string', description: 'יחידה, למשל גרם, דקות, כוסות' },
  schedule: { type: 'string', enum: ['daily', 'days', 'week'], description: 'daily = כל יום, days = ימים מסוימים (days), week = N פעמים בשבוע (per_week)' },
  days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'ימים בשבוע עבור schedule=days. 0 = ראשון ... 6 = שבת' },
  per_week: { type: 'integer', minimum: 1, maximum: 7, description: 'כמה פעמים בשבוע עבור schedule=week' }
};
const RO = { readOnlyHint: true, openWorldHint: false };
const WR = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const DEL = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

const obj = (properties, required) => ({ type: 'object', properties, required: required || [], additionalProperties: false });
const need = (cond, msg) => { if (!cond) throw new UserError(msg); };
const isInt = (v) => Number.isInteger(v);

function dayArg(a, ctx, name) {
  const k = a[name || 'date'];
  if (k == null) return ctx.today;
  need(isDayKey(k), 'התאריך חייב להיות בפורמט YYYY-MM-DD.');
  return k;
}
function findTask(ctx, id) {
  need(isInt(id), 'חסר מזהה משימה.');
  const t = ctx.tasks().find((x) => x.id === id);
  need(t, 'לא נמצאה משימה עם המזהה ' + id + '.');
  return t;
}
function findGoal(ctx, id) {
  need(isInt(id), 'חסר מזהה יעד.');
  const g = ctx.goals().goals.find((x) => x.id === id);
  need(g, 'לא נמצא יעד עם המזהה ' + id + '.');
  return g;
}
function setDue(t, a, ctx) {
  // date / time given -> compute the stored due, the way the app does
  const hasDate = a.date !== undefined, hasTimeArg = a.time !== undefined;
  if (!hasDate && !hasTimeArg) return;
  if (hasDate && a.date !== null) need(isDayKey(a.date), 'התאריך חייב להיות בפורמט YYYY-MM-DD.');
  if (hasTimeArg && a.time !== null) need(isTime(a.time), 'השעה חייבת להיות בפורמט HH:MM.');
  if (hasDate && a.date === null) { t.due = null; t.hasTime = false; t.notified = false; return; }
  const key = hasDate ? a.date : (t.due ? dayKey(t.due, ctx.tz) : ctx.today);
  const time = hasTimeArg ? a.time : (t.hasTime && t.due ? timeOf(t.due, ctx.tz) : null);
  Object.assign(t, D.dueFrom(key, time, ctx.tz)); t.notified = false;
}
function goalFields(g, a, creating) {
  if (a.title !== undefined) { g.title = String(a.title).trim(); need(g.title, 'צריך שם ליעד.'); }
  if (g.type === 'number') {
    if (a.target !== undefined) { need(typeof a.target === 'number' && a.target > 0, 'ערך היעד חייב להיות מספר גדול מאפס.'); g.target = a.target; }
    if (a.direction !== undefined) g.dir = a.direction;
    if (a.unit !== undefined) g.unit = String(a.unit).trim();
    if (creating) { need(g.target > 0, 'ליעד מספרי חובה target.'); g.dir = g.dir || 'min'; }
  } else need(a.target === undefined && a.direction === undefined && a.unit === undefined, 'target / direction / unit מתאימים רק ליעד מספרי (type=number).');
  if (a.schedule !== undefined) g.kind = a.schedule;
  if (a.days !== undefined) g.days = [...new Set(a.days)].sort();
  if (a.per_week !== undefined) g.perWeek = a.per_week;
  g.kind = g.kind || 'daily';
  if (g.kind === 'days') need((g.days || []).length && g.days.every((d) => isInt(d) && d >= 0 && d <= 6), 'ביעד "ימים מסוימים" צריך days עם מספרים 0-6 (0 = ראשון).');
  else if (!creating) { /* keep stored days */ } else g.days = [];
  if (g.kind === 'week') { g.perWeek = Math.max(1, Math.min(7, parseInt(g.perWeek, 10) || 3)); }
  return g;
}

const tools = [
  {
    name: 'get_day', title: 'היום שלי: סקירת יום', annotations: RO,
    description: 'סקירה של יום אחד: היעדים (עם סטטוס ok/no/pending והערך שנרשם) והמשימות של היום. להיום מוצגות גם משימות שנשארו מימים קודמים ומשימות בלי תאריך. זו נקודת ההתחלה הטובה ל"מה יש לי היום".',
    inputSchema: obj({ date: Object.assign({}, DATE, { description: DATE.description + '. ברירת מחדל: היום' }) }),
    run(a, ctx) {
      const k = dayArg(a, ctx), G = ctx.goals(), tasks = ctx.tasks();
      const gs = G.goals.filter((g) => D.scheduled(g, k)).map((g) => D.goalDayOut(G, g, k));
      const day = tasks.filter((t) => t.due && dayKey(t.due, ctx.tz) === k).sort(D.byDue);
      const out = { date: k, is_today: k === ctx.today, goals: gs, goals_summary: { total: gs.length, answered: gs.filter((g) => g.status !== 'pending').length, met: gs.filter((g) => g.status === 'ok').length }, tasks: day.map((t) => D.taskOut(t, ctx.tz)) };
      if (k === ctx.today) {
        out.overdue_tasks = tasks.filter((t) => !t.done && t.due && dayKey(t.due, ctx.tz) < k).sort(D.byDue).map((t) => D.taskOut(t, ctx.tz));
        out.undated_tasks = tasks.filter((t) => !t.done && !t.due).map((t) => D.taskOut(t, ctx.tz));
      }
      return out;
    }
  },
  {
    name: 'list_tasks', title: 'רשימת משימות', annotations: RO,
    description: 'משימות לפי סינון. ברירת מחדל: משימות פתוחות. אפשר לסנן לפי תאריך, טווח תאריכים, קטגוריה וחיפוש טקסט.',
    inputSchema: obj({
      status: { type: 'string', enum: ['open', 'done', 'all'], description: 'open (ברירת מחדל), done או all' },
      date: DATE, from: Object.assign({}, DATE, { description: 'מתאריך (כולל)' }), to: Object.assign({}, DATE, { description: 'עד תאריך (כולל)' }),
      no_date: { type: 'boolean', description: 'true = רק משימות בלי תאריך' },
      category: CAT, query: { type: 'string', description: 'חיפוש בכותרת, בהערה ובתתי-המשימות' },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'ברירת מחדל 100' }
    }),
    run(a, ctx) {
      for (const f of ['date', 'from', 'to']) if (a[f] != null) need(isDayKey(a[f]), 'התאריך (' + f + ') חייב להיות בפורמט YYYY-MM-DD.');
      const st = a.status || 'open', q = a.query ? String(a.query).toLowerCase() : '';
      let list = ctx.tasks().filter((t) => {
        if (st === 'open' && t.done) return false;
        if (st === 'done' && !t.done) return false;
        if (a.category && (t.cat === 'work' ? 'work' : 'home') !== a.category) return false;
        if (a.no_date) { if (t.due) return false; } else if (a.date || a.from || a.to) {
          if (!t.due) return false;
          const k = dayKey(t.due, ctx.tz);
          if (a.date && k !== a.date) return false;
          if (a.from && k < a.from) return false;
          if (a.to && k > a.to) return false;
        }
        if (q && !([t.title, t.note].concat((t.subs || []).map((s) => s.text)).join(' ').toLowerCase().includes(q))) return false;
        return true;
      }).sort(D.byDue);
      const total = list.length, limit = a.limit || 100;
      list = list.slice(0, limit);
      return { total, returned: list.length, tasks: list.map((t) => D.taskOut(t, ctx.tz)) };
    }
  },
  {
    name: 'add_task', title: 'הוספת משימה', annotations: WR,
    description: 'מוסיפה משימה. בלי date ובלי time המשימה נשארת "בלי תאריך". עם time בלבד התאריך הוא היום. אפשר לצרף תתי-משימות, ו-done=true מוסיף משימה שכבר בוצעה (כמו הכפתור "עשיתי").',
    inputSchema: obj({ title: { type: 'string', description: 'כותרת המשימה' }, date: DATE, time: TIME, category: CAT, note: { type: 'string' }, subtasks: { type: 'array', items: { type: 'string' }, description: 'תתי-משימות' }, done: { type: 'boolean', description: 'true = כבר בוצעה' } }, ['title']),
    mutates: 'tasks',
    run(a, ctx) {
      const title = String(a.title || '').trim(); need(title, 'צריך כותרת למשימה.');
      const t = { id: D.newId(ctx.tasks(), ctx.now), title, cat: a.category === 'work' ? 'work' : 'home', due: null, hasTime: false, done: false, fromClaude: true };
      if (a.date != null || a.time != null) setDue(t, { date: a.date != null ? a.date : ctx.today, time: a.time }, ctx);
      if (a.note) t.note = String(a.note);
      if (a.subtasks && a.subtasks.length) t.subs = a.subtasks.map((s) => String(s).trim()).filter(Boolean).map((s, i) => ({ id: t.id + i + 1, text: s, done: false }));
      if (a.done) { t.done = true; t.doneAt = ctx.now; }
      ctx.tasks().push(t);
      return { added: D.taskOut(t, ctx.tz) };
    }
  },
  {
    name: 'update_task', title: 'עדכון משימה', annotations: Object.assign({}, WR, { idempotentHint: true }),
    description: 'משנה כותרת, תאריך, שעה, קטגוריה או הערה, ומוסיפה תתי-משימות. date=null מסיר את התאריך, time=null מסיר את השעה. לסימון כבוצע השתמשי ב-complete_task.',
    inputSchema: obj({ id: TASK_ID, title: { type: 'string' }, date: { type: ['string', 'null'], description: DATE.description + '. null = בלי תאריך' }, time: { type: ['string', 'null'], description: TIME.description + '. null = בלי שעה' }, category: CAT, note: { type: 'string', description: 'הערה. מחרוזת ריקה מוחקת את ההערה' }, add_subtasks: { type: 'array', items: { type: 'string' } } }, ['id']),
    mutates: 'tasks',
    run(a, ctx) {
      const t = findTask(ctx, a.id);
      if (a.title !== undefined) { const s = String(a.title).trim(); need(s, 'הכותרת לא יכולה להיות ריקה.'); t.title = s; }
      if (a.category !== undefined) t.cat = a.category === 'work' ? 'work' : 'home';
      if (a.note !== undefined) { if (a.note) t.note = String(a.note); else delete t.note; }
      setDue(t, a, ctx);
      if (a.add_subtasks && a.add_subtasks.length) {
        t.subs = t.subs || [];
        const base = D.newId(t.subs, ctx.now);
        a.add_subtasks.map((s) => String(s).trim()).filter(Boolean).forEach((s, i) => t.subs.push({ id: base + i, text: s, done: false }));
      }
      return { updated: D.taskOut(t, ctx.tz) };
    }
  },
  {
    name: 'complete_task', title: 'סימון משימה כבוצעה', annotations: Object.assign({}, WR, { idempotentHint: true }),
    description: 'מסמנת משימה כבוצעה (done=true, ברירת מחדל) או פותחת אותה מחדש (done=false).',
    inputSchema: obj({ id: TASK_ID, done: { type: 'boolean', description: 'ברירת מחדל true' } }, ['id']),
    mutates: 'tasks',
    run(a, ctx) {
      const t = findTask(ctx, a.id), done = a.done !== false;
      if (!!t.done !== done) { t.done = done; t.doneAt = done ? ctx.now : null; }
      return { updated: D.taskOut(t, ctx.tz) };
    }
  },
  {
    name: 'set_subtask_done', title: 'סימון תת-משימה', annotations: Object.assign({}, WR, { idempotentHint: true }),
    description: 'מסמנת תת-משימה כבוצעה או כלא בוצעה.',
    inputSchema: obj({ task_id: TASK_ID, subtask_id: { type: 'integer', description: 'מזהה תת-המשימה' }, done: { type: 'boolean', description: 'ברירת מחדל true' } }, ['task_id', 'subtask_id']),
    mutates: 'tasks',
    run(a, ctx) {
      const t = findTask(ctx, a.task_id), s = (t.subs || []).find((x) => x.id === a.subtask_id);
      need(s, 'לא נמצאה תת-משימה עם המזהה ' + a.subtask_id + '.');
      s.done = a.done !== false;
      return { updated: D.taskOut(t, ctx.tz) };
    }
  },
  {
    name: 'delete_task', title: 'מחיקת משימה', annotations: DEL,
    description: 'מוחקת משימה לצמיתות. חובה confirm=true, ורק אחרי שהמשתמשת אישרה במפורש. בלי זה לא נמחק כלום.',
    inputSchema: obj({ id: TASK_ID, confirm: CONFIRM }, ['id', 'confirm']),
    mutates: 'tasks',
    run(a, ctx) {
      const t = findTask(ctx, a.id);
      need(a.confirm === true, 'לא נמחק. כדי למחוק את "' + t.title + '" צריך לשאול את המשתמשת ולשלוח confirm=true.');
      ctx.setTasks(ctx.tasks().filter((x) => x !== t));
      return { deleted: D.taskOut(t, ctx.tz) };
    }
  },
  {
    name: 'list_goals', title: 'רשימת יעדים', annotations: RO,
    description: 'כל היעדים היומיים/שבועיים: מספריים (קלוריות, חלבון...) וכן/לא (אימון...).',
    inputSchema: obj({ include_paused: { type: 'boolean', description: 'כולל יעדים מושהים. ברירת מחדל false' } }),
    run(a, ctx) { return { goals: ctx.goals().goals.filter((g) => a.include_paused || !g.paused).map(D.goalOut) }; }
  },
  {
    name: 'get_week_summary', title: 'הישגים שבועיים', annotations: RO,
    description: 'סיכום שבוע (ראשון עד שבת) לכל יעד: סטטוס לכל יום וכמה פעמים עמדה ביעד. date = יום כלשהו בשבוע, ברירת מחדל השבוע הנוכחי.',
    inputSchema: obj({ date: DATE }),
    run(a, ctx) {
      const k = dayArg(a, ctx), G = ctx.goals(), days = D.weekKeys(k);
      return { week: { from: days[0], to: days[6] }, goals: G.goals.filter((g) => !g.paused).map((g) => {
        const per = days.map((d) => ({ date: d, status: D.status(G, g, d), value: (D.entry(G, g, d) || {}).n }));
        const met = per.filter((p) => p.status === 'ok').length;
        const o = { id: g.id, title: g.title, description: D.goalOut(g).description, met, days: per.map((p) => (p.value == null ? { date: p.date, status: p.status } : p)) };
        if (g.kind === 'week') o.target_per_week = g.perWeek;
        return o;
      }) };
    }
  },
  {
    name: 'add_goal', title: 'הוספת יעד', annotations: WR,
    description: 'יוצרת יעד חדש. type=check = כן/לא (למשל אימון). type=number = מספר (למשל חלבון לפחות 100 גרם, או קלוריות עד 1800).',
    inputSchema: obj(Object.assign({ type: { type: 'string', enum: ['check', 'number'], description: 'check (ברירת מחדל) או number' } }, goalProps), ['title']),
    mutates: 'goals',
    run(a, ctx) {
      const G = ctx.goals(), g = { id: D.newId(G.goals, ctx.now), title: '', type: a.type === 'number' ? 'number' : 'check', created: ctx.today };
      goalFields(g, a, true);
      G.goals.push(g);
      return { added: D.goalOut(g) };
    }
  },
  {
    name: 'update_goal', title: 'עדכון יעד', annotations: Object.assign({}, WR, { idempotentHint: true }),
    description: 'משנה יעד קיים (שם, ערך, יחידה, תדירות) או משהה/מחזיר אותו (paused). אי אפשר להחליף סוג יעד (check/number): במקרה כזה יוצרים יעד חדש.',
    inputSchema: obj(Object.assign({ id: GOAL_ID, paused: { type: 'boolean', description: 'true = להשהות, false = להחזיר' } }, goalProps), ['id']),
    mutates: 'goals',
    run(a, ctx) {
      const g = findGoal(ctx, a.id), draft = JSON.parse(JSON.stringify(g));
      goalFields(draft, a, false);
      if (a.paused !== undefined) { if (a.paused) draft.paused = true; else delete draft.paused; }
      draft.example = false;
      Object.keys(g).forEach((k) => delete g[k]); Object.assign(g, draft);
      return { updated: D.goalOut(g) };
    }
  },
  {
    name: 'set_goal_answer', title: 'רישום תוצאה ליעד', annotations: Object.assign({}, WR, { idempotentHint: true }),
    description: 'רושמת תוצאה ליעד ביום מסוים (ברירת מחדל: היום). ליעד כן/לא שלחי done=true/false. ליעד מספרי שלחי value (למשל 95 גרם חלבון), והמערכת קובעת לבד אם עמדה ביעד לפי "לפחות/לכל היותר". רישום חוזר מחליף את הקודם.',
    inputSchema: obj({ goal_id: GOAL_ID, date: DATE, done: { type: 'boolean', description: 'ליעד כן/לא' }, value: { type: 'number', minimum: 0, description: 'ליעד מספרי' } }, ['goal_id']),
    mutates: 'goals',
    run(a, ctx) {
      const G = ctx.goals(), g = findGoal(ctx, a.goal_id), k = dayArg(a, ctx);
      need(k <= ctx.today, 'אי אפשר לרשום תוצאה ליום עתידי.');
      need(D.scheduled(g, k), 'היעד "' + g.title + '" לא מתוזמן ליום ' + k + '.');
      let e;
      if (g.type === 'number') {
        need(typeof a.value === 'number' && a.value >= 0, 'ליעד מספרי צריך value (מספר, אפס ומעלה).');
        e = { ok: g.dir === 'max' ? a.value <= g.target : a.value >= g.target, n: a.value };
      } else { need(typeof a.done === 'boolean', 'ליעד כן/לא צריך done=true או done=false.'); e = { ok: a.done }; }
      (G.log[k] = G.log[k] || {})[g.id] = e;
      return { date: k, goal: D.goalDayOut(G, g, k) };
    }
  },
  {
    name: 'clear_goal_answer', title: 'ניקוי תוצאה של יעד', annotations: DEL,
    description: 'מוחקת את התוצאה שנרשמה ליעד ביום מסוים (חוזר ל"ממתין"). חובה confirm=true אחרי אישור מפורש.',
    inputSchema: obj({ goal_id: GOAL_ID, date: DATE, confirm: CONFIRM }, ['goal_id', 'confirm']),
    mutates: 'goals',
    run(a, ctx) {
      const G = ctx.goals(), g = findGoal(ctx, a.goal_id), k = dayArg(a, ctx);
      need(a.confirm === true, 'לא נמחק. כדי לנקות את התוצאה של "' + g.title + '" ב-' + k + ' צריך לשאול את המשתמשת ולשלוח confirm=true.');
      need(D.entry(G, g, k), 'לא נרשמה תוצאה ליעד הזה ביום הזה.');
      delete G.log[k][g.id];
      return { cleared: { goal_id: g.id, date: k } };
    }
  },
  {
    name: 'delete_goal', title: 'מחיקת יעד', annotations: DEL,
    description: 'מוחקת יעד (התוצאות הישנות שלו נשארות ביומן, כמו באפליקציה). חובה confirm=true אחרי אישור מפורש. כדי להפסיק זמנית עדיף update_goal עם paused=true.',
    inputSchema: obj({ id: GOAL_ID, confirm: CONFIRM }, ['id', 'confirm']),
    mutates: 'goals',
    run(a, ctx) {
      const G = ctx.goals(), g = findGoal(ctx, a.id);
      need(a.confirm === true, 'לא נמחק. כדי למחוק את היעד "' + g.title + '" צריך לשאול את המשתמשת ולשלוח confirm=true.');
      G.goals = G.goals.filter((x) => x !== g); ctx.setGoals(G);
      return { deleted: D.goalOut(g) };
    }
  }
];

module.exports = { tools };
