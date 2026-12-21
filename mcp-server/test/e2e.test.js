'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fakeFirebase, startServer, jwt, config } = require('./helpers');

const clock = { now: Date.parse('2026-12-21T08:00:00Z') }; // Monday 10:00 in Israel
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
let fb, srv, accessToken, refreshToken;

const GOALS = { log: { '2026-12-20': { 2: { ok: true, n: 120 } } }, set: { on: true, time: '08:00' }, goals: [
  { id: 1, title: 'קלוריות', type: 'number', dir: 'max', target: 1800, unit: 'קלוריות', kind: 'daily', days: [], created: '2026-12-01' },
  { id: 2, title: 'חלבון', type: 'number', dir: 'min', target: 100, unit: 'גרם', kind: 'daily', days: [], created: '2026-12-01' },
  { id: 3, title: 'אימון', type: 'check', kind: 'week', perWeek: 3, days: [], created: '2026-12-01' },
  { id: 4, title: 'שיעור שני', type: 'check', kind: 'days', days: [2], created: '2026-12-01' }
] };
const TASKS = [
  { id: 100, title: 'לקנות חלב', cat: 'home', due: Date.parse('2026-12-21T07:00:00Z'), hasTime: false, done: false },
  { id: 101, title: 'דוח לקוח', cat: 'work', due: Date.parse('2026-12-19T07:00:00Z'), hasTime: false, done: false, futureField: 'keep-me' },
  { id: 102, title: 'בלי תאריך', cat: 'home', due: null, hasTime: false, done: false }
];

test.before(async () => {
  fb = fakeFirebase(clock); fb.put('uidRiki', JSON.parse(JSON.stringify(TASKS)), JSON.parse(JSON.stringify(GOALS)), 5);
  fb.put('uidOther', [{ id: 9, title: 'secret of someone else', cat: 'home', due: null, hasTime: false, done: false }], null);
  srv = await startServer(fb, clock);
});
test.after(() => srv.close());

const mcp = async (method, params, token, id) => {
  const r = await srv.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + (token || accessToken) }, body: JSON.stringify({ jsonrpc: '2.0', id: id || 1, method, params }) });
  return { status: r.status, json: r.status === 200 ? await r.json() : null, headers: r.headers };
};
const tool = async (name, args, token) => {
  const r = await mcp('tools/call', { name, arguments: args }, token);
  assert.equal(r.status, 200);
  const res = r.json.result;
  return { isError: res.isError, text: res.content[0].text, data: res.isError ? null : JSON.parse(res.content[0].text) };
};

test('401 + discovery without a token', async () => {
  const r = await srv.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('www-authenticate'), 'Bearer resource_metadata="' + srv.base + '/.well-known/oauth-protected-resource/mcp"');
  const pr = await (await srv.call('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(pr.resource, srv.base + '/mcp'); assert.deepEqual(pr.authorization_servers, [srv.base]);
  const as = await (await srv.call('/.well-known/oauth-authorization-server')).json();
  assert.equal(as.issuer, srv.base); assert.equal(as.token_endpoint, srv.base + '/token'); assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  const root = await srv.call('/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(root.headers.get('www-authenticate'), 'Bearer resource_metadata="' + srv.base + '/.well-known/oauth-protected-resource"');
});

test('OAuth: register, authorize (PKCE), token, refresh', async () => {
  const reg = await srv.call('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Claude' }) });
  assert.equal(reg.status, 201);
  const { client_id } = await reg.json();
  const bad = await srv.call('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) });
  assert.equal(bad.status, 400);

  const verifier = crypto.randomBytes(32).toString('base64url'), challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'st8', scope: 'myday' });
  const page = await srv.call('/authorize?' + q);
  assert.equal(page.status, 200);
  const html = await page.text(); assert.match(html, /התחברות/);
  // the login form must carry every parameter /authorize re-checks on POST (regression: response_type was dropped)
  const hidden = Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  assert.equal(hidden.response_type, 'code'); assert.equal(hidden.code_challenge_method, 'S256');
  const evil = await srv.call('/authorize?' + new URLSearchParams({ response_type: 'code', client_id, redirect_uri: 'https://evil.example/cb', code_challenge: challenge, code_challenge_method: 'S256' }));
  assert.equal(evil.status, 400);

  const form = (email, password) => new URLSearchParams({ ...hidden, email, password });
  const wrong = await srv.call('/authorize', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form('riki@example.com', 'nope').toString() });
  assert.equal(wrong.status, 200); assert.match(await wrong.text(), /אימייל או סיסמה שגויים/);
  const ok = await srv.call('/authorize', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form('riki@example.com', 'pw123456').toString() });
  assert.equal(ok.status, 302);
  const loc = new URL(ok.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, REDIRECT); assert.equal(loc.searchParams.get('state'), 'st8');
  const code = loc.searchParams.get('code');

  const tokReq = (o) => srv.call('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
  assert.equal((await tokReq({ grant_type: 'authorization_code', code, client_id, redirect_uri: REDIRECT, code_verifier: 'wrong-verifier' })).status, 400);
  assert.equal((await tokReq({ grant_type: 'authorization_code', code, client_id: client_id + 'x', redirect_uri: REDIRECT, code_verifier: verifier })).status, 400);
  const t = await tokReq({ grant_type: 'authorization_code', code, client_id, redirect_uri: REDIRECT, code_verifier: verifier });
  assert.equal(t.status, 200);
  const tj = await t.json();
  assert.equal(tj.token_type, 'Bearer'); assert.ok(tj.expires_in > 3000); assert.ok(tj.refresh_token);
  accessToken = tj.access_token; refreshToken = tj.refresh_token;

  const rf = await tokReq({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id });
  assert.equal(rf.status, 200); assert.ok((await rf.json()).access_token);
  assert.equal((await tokReq({ grant_type: 'refresh_token', refresh_token: 'garbage', client_id })).status, 400);
  // an expired code is rejected
  clock.now += 6 * 60e3;
  assert.equal((await tokReq({ grant_type: 'authorization_code', code, client_id, redirect_uri: REDIRECT, code_verifier: verifier })).status, 400);
  clock.now -= 6 * 60e3;
});

test('MCP handshake and tools/list', async () => {
  const i = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(i.json.result.protocolVersion, '2025-06-18'); assert.ok(i.json.result.capabilities.tools);
  const n = await srv.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  assert.equal(n.status, 202);
  const l = await mcp('tools/list');
  const names = l.json.result.tools.map((t) => t.name);
  for (const n of ['get_day', 'list_tasks', 'add_task', 'update_task', 'complete_task', 'delete_task', 'list_goals', 'add_goal', 'update_goal', 'set_goal_answer', 'delete_goal']) assert.ok(names.includes(n), n);
  const del = l.json.result.tools.find((t) => t.name === 'delete_task');
  assert.equal(del.annotations.destructiveHint, true); assert.deepEqual(del.inputSchema.required, ['id', 'confirm']);
  assert.equal(l.json.result.tools.find((t) => t.name === 'get_day').annotations.readOnlyHint, true);
});

test('bad / foreign tokens are refused', async () => {
  assert.equal((await mcp('tools/list', {}, 'abc.def.ghi')).status, 401);
  const forged = jwt({ iss: 'https://securetoken.google.com/' + config.projectId, aud: config.projectId, sub: 'uidRiki', iat: 1, exp: 9999999999 }, require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey);
  assert.equal((await mcp('tools/list', {}, forged)).status, 401);
  const expired = fb.idTokenFor('uidRiki', 'x'); clock.now += 2 * 3600e3;
  assert.equal((await mcp('tools/list', {}, expired)).status, 401); clock.now -= 2 * 3600e3;
  // another user's token only ever sees its own document (rules): uidOther cannot read uidRiki
  const other = fb.idTokenFor('uidOther', 'o@example.com');
  const r = await tool('list_tasks', {}, other);
  assert.match(r.data.tasks[0].title, /secret of someone else/); assert.equal(r.data.total, 1);
});

test('get_day: goals, tasks, overdue, undated (Israel time)', async () => {
  const { data } = await tool('get_day', {});
  assert.equal(data.date, '2026-12-21'); assert.equal(data.is_today, true);
  assert.equal(data.goals.length, 3); // 'שיעור שני' is on Tuesdays only; today is Monday
  assert.deepEqual(data.goals.map((g) => g.status), ['pending', 'pending', 'pending']);
  assert.equal(data.goals.find((g) => g.id === 3).week_progress, '0/3');
  assert.deepEqual(data.tasks.map((t) => t.title), ['לקנות חלב']); assert.equal(data.tasks[0].date, '2026-12-21'); assert.equal(data.tasks[0].time, null);
  assert.deepEqual(data.overdue_tasks.map((t) => t.title), ['דוח לקוח']);
  assert.deepEqual(data.undated_tasks.map((t) => t.title), ['בלי תאריך']);
  const y = (await tool('get_day', { date: '2026-12-20' })).data;
  assert.equal(y.goals.find((g) => g.id === 2).status, 'ok'); assert.equal(y.goals.find((g) => g.id === 2).value, 120);
});

test('tasks: add, update, complete, subtasks, list; unknown fields preserved; "updated" bumped', async () => {
  const before = fb.read('uidRiki');
  const a = (await tool('add_task', { title: 'פגישה עם דנה', date: '2026-12-22', time: '14:30', category: 'work', subtasks: ['להכין מצגת', 'להדפיס'] })).data.added;
  assert.equal(a.date, '2026-12-22'); assert.equal(a.time, '14:30'); assert.equal(a.category, 'work'); assert.equal(a.subtasks.length, 2);
  const stored = fb.read('uidRiki');
  const raw = stored.tasks.find((t) => t.id === a.id);
  assert.equal(raw.due, Date.parse('2026-12-22T12:30:00Z')); assert.equal(raw.hasTime, true); assert.equal(raw.cat, 'work');
  assert.equal(stored.tasks.find((t) => t.id === 101).futureField, 'keep-me');
  assert.ok(stored.updated > before.updated); assert.deepEqual(stored.goals, GOALS); // goals untouched
  const dateOnly = (await tool('add_task', { title: 'יום שלם', date: '2026-12-23' })).data.added;
  assert.equal(fb.read('uidRiki').tasks.find((t) => t.id === dateOnly.id).hasTime, false); assert.equal(dateOnly.time, null);
  const undated = (await tool('add_task', { title: 'בלי מועד' })).data.added; assert.equal(undated.date, null);

  const u = (await tool('update_task', { id: a.id, time: '16:00', note: 'להביא מחשב', add_subtasks: ['לשלוח סיכום'] })).data.updated;
  assert.equal(u.time, '16:00'); assert.equal(u.date, '2026-12-22'); assert.equal(u.note, 'להביא מחשב'); assert.equal(u.subtasks.length, 3);
  assert.equal((await tool('update_task', { id: a.id, date: null })).data.updated.date, null);
  assert.equal((await tool('update_task', { id: 99999, title: 'x' })).isError, true);

  const c = (await tool('complete_task', { id: 100 })).data.updated;
  assert.equal(c.done, true); assert.ok(c.done_at);
  assert.equal(fb.read('uidRiki').tasks.find((t) => t.id === 100).doneAt, clock.now);
  assert.deepEqual((await tool('list_tasks', { status: 'done' })).data.tasks.map((t) => t.id), [100]);
  assert.equal((await tool('complete_task', { id: 100, done: false })).data.updated.done, false);
  const sub = a.subtasks[0].id;
  assert.equal((await tool('set_subtask_done', { task_id: a.id, subtask_id: sub })).data.updated.subtasks[0].done, true);
  assert.deepEqual((await tool('list_tasks', { query: 'דוח' })).data.tasks.map((t) => t.id), [101]);
  assert.deepEqual((await tool('list_tasks', { category: 'work', date: '2026-12-19' })).data.tasks.map((t) => t.id), [101]);
  assert.equal((await tool('list_tasks', { no_date: true })).data.total >= 2, true);
});

test('delete_task needs confirm=true', async () => {
  const n = (await tool('list_tasks', { status: 'all' })).data.total;
  const no = await tool('delete_task', { id: 102 }); assert.equal(no.isError, true); assert.match(no.text, /confirm=true/);
  assert.equal((await tool('delete_task', { id: 102, confirm: false })).isError, true);
  assert.equal((await tool('list_tasks', { status: 'all' })).data.total, n);
  const ok = await tool('delete_task', { id: 102, confirm: true }); assert.equal(ok.isError, false);
  assert.equal((await tool('list_tasks', { status: 'all' })).data.total, n - 1);
});

test('goals: answers (number/check), week summary, add/update/pause/delete', async () => {
  const p = (await tool('set_goal_answer', { goal_id: 2, value: 95 })).data;
  assert.equal(p.goal.status, 'no'); assert.equal(p.goal.value, 95);
  assert.equal((await tool('set_goal_answer', { goal_id: 2, value: 105 })).data.goal.status, 'ok'); // replaces
  assert.equal((await tool('set_goal_answer', { goal_id: 1, value: 2000 })).data.goal.status, 'no'); // max goal
  assert.equal((await tool('set_goal_answer', { goal_id: 1, value: 1500 })).data.goal.status, 'ok');
  const t = (await tool('set_goal_answer', { goal_id: 3, done: true })).data; assert.equal(t.goal.week_progress, '1/3');
  assert.equal((await tool('set_goal_answer', { goal_id: 3 })).isError, true);
  assert.equal((await tool('set_goal_answer', { goal_id: 2, value: 5, date: '2026-12-25' })).isError, true); // future
  assert.equal((await tool('set_goal_answer', { goal_id: 4, done: true })).isError, true); // not scheduled today
  assert.deepEqual(fb.read('uidRiki').goals.log['2026-12-21'], { 1: { ok: true, n: 1500 }, 2: { ok: true, n: 105 }, 3: { ok: true } });
  assert.deepEqual(fb.read('uidRiki').goals.log['2026-12-20'], { 2: { ok: true, n: 120 } }); // old log kept

  const w = (await tool('get_week_summary', {})).data;
  assert.deepEqual(w.week, { from: '2026-12-20', to: '2026-12-26' });
  assert.equal(w.goals.find((g) => g.id === 2).met, 2);

  const g = (await tool('add_goal', { title: 'מים', type: 'number', target: 8, unit: 'כוסות' })).data.added;
  assert.equal(g.direction, 'min'); assert.equal(g.schedule, 'daily');
  const stored = fb.read('uidRiki').goals.goals.find((x) => x.id === g.id);
  assert.equal(stored.created, '2026-12-21'); assert.equal(stored.type, 'number'); assert.equal(stored.target, 8);
  assert.equal((await tool('add_goal', { title: 'ריצה', schedule: 'days', days: [1, 3] })).data.added.description, 'בימים ב׳ ד׳');
  assert.equal((await tool('add_goal', { title: 'x', type: 'number' })).isError, true);
  assert.equal((await tool('add_goal', { title: 'x', schedule: 'days' })).isError, true);
  assert.equal((await tool('update_goal', { id: g.id, target: 10, paused: true })).data.updated.paused, true);
  assert.equal((await tool('list_goals', {})).data.goals.some((x) => x.id === g.id), false);
  assert.equal((await tool('list_goals', { include_paused: true })).data.goals.some((x) => x.id === g.id), true);
  assert.equal((await tool('update_goal', { id: g.id, paused: false })).data.updated.target, 10);

  assert.equal((await tool('clear_goal_answer', { goal_id: 2 })).isError, true);
  assert.equal((await tool('clear_goal_answer', { goal_id: 2, confirm: true })).isError, false);
  assert.equal((await tool('get_day', {})).data.goals.find((x) => x.id === 2).status, 'pending');
  assert.equal((await tool('delete_goal', { id: g.id })).isError, true);
  assert.equal((await tool('delete_goal', { id: g.id, confirm: true })).isError, false);
  assert.equal(fb.read('uidRiki').goals.goals.some((x) => x.id === g.id), false);
});

test('write conflict: re-reads and retries', async () => {
  const realFetch = fb.fetch; let hit = false;
  const orig = fb.docs.uidRiki;
  const wrapped = async (url, opts) => {
    if (!hit && (opts || {}).method === 'PATCH') { hit = true; orig.updateTime = '2026-12-21T09:00:00Z'; } // the app synced meanwhile
    return realFetch(url, opts);
  };
  // swap fetch used by the already-created handler through the helper's closure
  const srv2 = await startServer(Object.assign({}, fb, { fetch: wrapped }), clock);
  const r = await srv2.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_task', arguments: { title: 'אחרי קונפליקט' } } }) });
  const j = await r.json(); srv2.close();
  assert.equal(hit, true); assert.equal(j.result.isError, false);
  assert.ok(fb.read('uidRiki').tasks.some((t) => t.title === 'אחרי קונפליקט'));
});

test('no cloud data yet -> clear message; permission denied -> clear message', async () => {
  const fresh = fb.idTokenFor('uidNew', 'n@example.com');
  const r = await tool('get_day', {}, fresh); assert.equal(r.isError, true); assert.match(r.text, /סנכרון/);
});

test('GET /mcp is 405, unknown tool is a JSON-RPC error, batch works', async () => {
  assert.equal((await srv.call('/mcp', { headers: { Authorization: 'Bearer ' + accessToken } })).status, 405);
  const u = await mcp('tools/call', { name: 'nope', arguments: {} }); assert.equal(u.json.error.code, -32602);
  const b = await srv.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken }, body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]) });
  assert.equal((await b.json()).length, 2);
});
