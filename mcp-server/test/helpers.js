'use strict';
const crypto = require('node:crypto');
const http = require('node:http');
const { createHandler } = require('../src/handler');
const config = require('../src/config');

const b64u = (b) => Buffer.from(b).toString('base64url');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
function jwt(claims, key) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })), p = b64u(JSON.stringify(claims));
  const sig = crypto.createSign('RSA-SHA256').update(h + '.' + p).sign(key || privateKey);
  return h + '.' + p + '.' + b64u(sig);
}

/* an in-memory stand-in for Firebase Auth + Firestore (with a rule: users/{uid} only for that uid) */
function fakeFirebase(clock) {
  const users = { 'riki@example.com': { password: 'pw123456', uid: 'uidRiki' } };
  const docs = {}; // uid -> { fields, updateTime }
  const log = [];
  let tick = 1;
  const idTokenFor = (uid, email) => { const t = Math.floor(clock.now / 1000); return jwt({ iss: 'https://securetoken.google.com/' + config.projectId, aud: config.projectId, sub: uid, user_id: uid, email, iat: t, exp: t + 3600 }); };
  const json = (status, o) => ({ ok: status < 300, status, json: async () => o });
  async function fetch(url, opts) {
    url = String(url); opts = opts || {};
    log.push((opts.method || 'GET') + ' ' + url.split('?')[0]);
    if (url.includes('robot/v1/metadata/x509')) return json(200, { k1: PEM });
    if (url.includes('accounts:signInWithPassword')) {
      const b = JSON.parse(opts.body), u = users[b.email];
      if (!u || u.password !== b.password) return json(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
      return json(200, { idToken: idTokenFor(u.uid, b.email), refreshToken: 'RT-' + u.uid, expiresIn: '3600', localId: u.uid, email: b.email });
    }
    if (url.includes('securetoken.googleapis.com/v1/token')) {
      const rt = new URLSearchParams(opts.body).get('refresh_token');
      if (!rt.startsWith('RT-')) return json(400, { error: { message: 'INVALID_REFRESH_TOKEN' } });
      const uid = rt.slice(3);
      return json(200, { id_token: idTokenFor(uid, 'riki@example.com'), refresh_token: rt, expires_in: '3600', user_id: uid });
    }
    const m = /documents\/users\/([^?]+)/.exec(url);
    if (m) {
      const uid = m[1], auth = (opts.headers || {}).Authorization || '';
      const claims = auth.startsWith('Bearer ') ? JSON.parse(Buffer.from(auth.split('.')[1], 'base64url')) : null;
      if (!claims || claims.sub !== uid) return json(403, { error: { status: 'PERMISSION_DENIED' } });
      const d = docs[uid];
      if ((opts.method || 'GET') === 'GET') return d ? json(200, { fields: d.fields, updateTime: d.updateTime }) : json(404, {});
      const q = new URL(url).searchParams, pre = q.get('currentDocument.updateTime');
      if (!d) return json(404, {});
      if (pre !== d.updateTime) return json(400, { error: { status: 'FAILED_PRECONDITION' } });
      const body = JSON.parse(opts.body);
      for (const f of q.getAll('updateMask.fieldPaths')) d.fields[f] = body.fields[f];
      d.updateTime = '2026-12-21T08:00:' + String(++tick).padStart(2, '0') + 'Z';
      return json(200, {});
    }
    throw new Error('unexpected fetch ' + url);
  }
  const put = (uid, tasks, goals, updated) => { docs[uid] = { updateTime: '2026-12-21T08:00:00Z', fields: { tasks: { stringValue: JSON.stringify(tasks) }, updated: { integerValue: String(updated || 1) } } }; if (goals) docs[uid].fields.goals = { stringValue: JSON.stringify(goals) }; };
  const read = (uid) => { const f = docs[uid].fields; return { tasks: JSON.parse(f.tasks.stringValue), goals: f.goals ? JSON.parse(f.goals.stringValue) : null, updated: Number(f.updated.integerValue) }; };
  return { fetch, put, read, docs, log, idTokenFor };
}

async function startServer(fb, clock) {
  const handler = createHandler({ secret: () => 'test-secret-test-secret-1234', fetch: fb.fetch, now: () => clock.now, config });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  /* the function builds its URLs from the Host header: use a fixed public-looking host */
  const call = (path, opts) => fetch('http://127.0.0.1:' + port + path, Object.assign({ redirect: 'manual' }, opts, { headers: Object.assign({ 'x-forwarded-host': 'mcp-test-uc.a.run.app' }, (opts || {}).headers) }));
  return { call, close: () => server.close(), base: 'https://mcp-test-uc.a.run.app' };
}
module.exports = { fakeFirebase, startServer, jwt, config };
