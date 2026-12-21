'use strict';
const { createFirebase } = require('./firebase');
const { createOAuth } = require('./oauth');
const { handleRpc } = require('./mcp');
const { esc } = require('./util');
const defaultConfig = require('./config');

const ROUTE = /^(.*?)(\/\.well-known\/oauth-protected-resource|\/\.well-known\/oauth-authorization-server|\/\.well-known\/openid-configuration|\/register|\/authorize|\/token)(\/.*)?$/;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id' };

/* deps: { secret: () => string, fetch?, now?, config? } (overridable for tests) */
function createHandler(deps) {
  const config = deps.config || defaultConfig, fetch = deps.fetch || globalThis.fetch, now = deps.now || Date.now;
  const firebase = createFirebase({ fetch, config, now });
  const oauth = createOAuth({ firebase, config, now, secret: deps.secret });

  const send = (res, status, body, headers, type) => {
    res.statusCode = status;
    for (const [k, v] of Object.entries(Object.assign({}, CORS, headers || {}))) res.setHeader(k, v);
    if (body === undefined) return res.end();
    if (typeof body === 'string') { res.setHeader('Content-Type', type || 'text/html; charset=utf-8'); return res.end(body); }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(body));
  };
  const page = (res, status, html) => send(res, status, html, { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https://accounts.google.com/gsi/style; script-src 'unsafe-inline' https://accounts.google.com/gsi/client; connect-src https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'" });
  const errPage = (res, msg) => page(res, 400, '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>שגיאה</title><body style="font-family:system-ui;padding:24px"><h1>לא ניתן להמשיך</h1><p>' + esc(msg) + '</p></body></html>');

  async function readBody(req) {
    if (req.body !== undefined && req.body !== null && !(Buffer.isBuffer(req.body) && !req.body.length)) {
      if (Buffer.isBuffer(req.body)) return parseBody(req.body.toString('utf8'), req.headers['content-type']);
      return typeof req.body === 'string' ? parseBody(req.body, req.headers['content-type']) : req.body;
    }
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 1e6) throw new Error('body too large'); chunks.push(c); }
    return parseBody(Buffer.concat(chunks).toString('utf8'), req.headers['content-type']);
  }
  function parseBody(text, type) {
    if (!text) return undefined;
    if (/application\/x-www-form-urlencoded/i.test(type || '')) return Object.fromEntries(new URLSearchParams(text));
    return JSON.parse(text);
  }

  return async function handler(req, res) {
    try {
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const path = (new URL(req.url, 'https://x')).pathname.replace(/\/+$/, '') || '/';
      const m = ROUTE.exec(path);
      const method = req.method;
      if (method === 'OPTIONS') return send(res, 204, undefined, { 'Access-Control-Max-Age': '86400' });

      if (m) {
        const base = 'https://' + host + m[1], route = m[2], suffix = m[3] || '';
        if (route === '/.well-known/oauth-protected-resource') { if (method !== 'GET') return send(res, 405, undefined, { Allow: 'GET' }); return send(res, 200, oauth.metadata(base, suffix).protectedResource, { 'Cache-Control': 'public, max-age=300' }); }
        if (route === '/.well-known/oauth-authorization-server' || route === '/.well-known/openid-configuration') { if (method !== 'GET') return send(res, 405, undefined, { Allow: 'GET' }); return send(res, 200, oauth.metadata(base, '').authServer, { 'Cache-Control': 'public, max-age=300' }); }
        if (route === '/register') {
          if (method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' });
          const r = oauth.register(await readBody(req) || {}); return send(res, r.status, r.body, { 'Cache-Control': 'no-store' });
        }
        if (route === '/authorize') {
          if (method === 'GET') {
            const q = Object.fromEntries(new URL(req.url, 'https://x').searchParams), chk = oauth.checkAuthRequest(q);
            return chk.error ? errPage(res, chk.error) : page(res, 200, oauth.loginPage(base, chk.client, chk.p, ''));
          }
          if (method !== 'POST') return send(res, 405, undefined, { Allow: 'GET, POST' });
          const r = await oauth.authorize(base, (await readBody(req)) || {});
          if (r.redirect) return send(res, 302, undefined, { Location: r.redirect, 'Cache-Control': 'no-store' });
          return r.page === 'login' ? page(res, 200, oauth.loginPage(base, r.client, r.p, r.message)) : errPage(res, r.message);
        }
        if (route === '/token') {
          if (method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' });
          const r = await oauth.token((await readBody(req)) || {}); return send(res, r.status, r.body, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
        }
      }

      /* ---- the MCP endpoint: POST / or POST /mcp (Streamable HTTP, stateless, JSON responses) ---- */
      const mcpPath = path.endsWith('/mcp') ? '/mcp' : '';
      const base = 'https://' + host + (mcpPath ? path.slice(0, -4) : path === '/' ? '' : path);
      const challenge = (err) => ({ 'WWW-Authenticate': 'Bearer resource_metadata="' + base + '/.well-known/oauth-protected-resource' + mcpPath + '"' + (err ? ', error="invalid_token"' : '') });
      if (method === 'GET' || method === 'DELETE') return send(res, 405, undefined, { Allow: 'POST' });
      if (method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' });

      const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
      if (!bearer) return send(res, 401, { error: 'unauthorized' }, challenge(false));
      let user;
      try { user = await firebase.verifyIdToken(bearer[1]); }
      catch (e) { if (e && e.invalidToken) return send(res, 401, { error: 'invalid_token' }, challenge(true)); throw e; }

      let body;
      try { body = await readBody(req); } catch (e) { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      const r = await handleRpc(body, { firebase, config, now, user, idToken: bearer[1] });
      return send(res, r.status, r.body);
    } catch (e) {
      console.error('request failed', e && e.stack || e);
      if (!res.headersSent) return send(res, 500, { error: 'server_error' });
    }
  };
}
module.exports = { createHandler };
