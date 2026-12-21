'use strict';
const { UserError, dayKey } = require('./util');
const D = require('./data');
const { tools } = require('./tools');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'השרת של האפליקציה "היום שלי": יעדים יומיים ומשימות. להתחלה השתמשי ב-get_day. מחיקות (delete_task, delete_goal, clear_goal_answer) דורשות confirm=true אחרי אישור מפורש של המשתמשת. תאריכים בפורמט YYYY-MM-DD לפי שעון ישראל.';
const MAX_RETRIES = 4;

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message } });
const textResult = (obj, isError) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }], isError: !!isError });

/* runs one tool for a signed-in user: read the document, apply the tool, write back only what changed.
   If the document changed in between (the app synced), re-read and apply again. */
async function callTool(tool, args, { firebase, config, now, user, idToken }) {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const doc = await firebase.getDoc(idToken, user.uid);
    if (!doc) throw new UserError('עוד אין נתונים בענן. פתחי את האפליקציה, התחברי לחשבון ולחצי "סנכרון עכשיו", ואז נסי שוב.', 'no_data');
    const nowMs = now();
    const st = { tasks: doc.tasks, G: D.normGoals(doc.goals) };
    const ctx = {
      tz: config.timeZone, now: nowMs, today: dayKey(nowMs, config.timeZone),
      tasks: () => st.tasks, setTasks: (t) => { st.tasks = t; },
      goals: () => st.G, setGoals: (g) => { st.G = g; }
    };
    const result = tool.run(args || {}, ctx);
    if (!tool.mutates) return result;
    const changes = {};
    if (tool.mutates === 'tasks') changes.tasks = st.tasks; else changes.goals = st.G;
    if (await firebase.patchDoc(idToken, user.uid, changes, doc)) return result;
  }
  throw new UserError('הנתונים השתנו תוך כדי השמירה (כנראה סנכרון מהאפליקציה). נסי שוב.', 'conflict');
}

async function handleMessage(msg, deps) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg && msg.id, -32600, 'Invalid Request');
  const isNotification = msg.id === undefined;
  const { method, params } = msg;
  try {
    if (method === 'initialize') {
      const want = params && params.protocolVersion;
      return { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'myday', title: 'היום שלי', version: '1.0.0' }, instructions: INSTRUCTIONS } };
    }
    if (isNotification) return null; // notifications/initialized, cancelled ... need no reply
    if (method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
    if (method === 'tools/list') return { jsonrpc: '2.0', id: msg.id, result: { tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })) } };
    if (method === 'tools/call') {
      const tool = tools.find((t) => t.name === (params && params.name));
      if (!tool) return rpcError(msg.id, -32602, 'Unknown tool: ' + (params && params.name));
      try { return { jsonrpc: '2.0', id: msg.id, result: textResult(await callTool(tool, params.arguments, deps)) }; }
      catch (e) {
        if (e && e.userError) return { jsonrpc: '2.0', id: msg.id, result: textResult(e.message, true) };
        console.error('tool failed', tool.name, e && e.message);
        return { jsonrpc: '2.0', id: msg.id, result: textResult('משהו השתבש בשרת. נסי שוב בעוד רגע.', true) };
      }
    }
    return rpcError(msg.id, -32601, 'Method not found: ' + method);
  } catch (e) {
    console.error('rpc failed', method, e && e.message);
    return rpcError(msg.id, -32603, 'Internal error');
  }
}

/* body: one JSON-RPC message or a batch. Returns { status, body } (Streamable HTTP, plain JSON responses). */
async function handleRpc(body, deps) {
  if (Array.isArray(body)) {
    if (!body.length) return { status: 400, body: rpcError(null, -32600, 'Invalid Request') };
    const out = (await Promise.all(body.map((m) => handleMessage(m, deps)))).filter(Boolean);
    return out.length ? { status: 200, body: out } : { status: 202 };
  }
  if (body === undefined || body === null || typeof body !== 'object') return { status: 400, body: rpcError(null, -32700, 'Parse error') };
  const r = await handleMessage(body, deps);
  return r ? { status: 200, body: r } : { status: 202 };
}
module.exports = { handleRpc, VERSIONS };
