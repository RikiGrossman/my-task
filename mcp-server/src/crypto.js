'use strict';
const crypto = require('node:crypto');
const { b64u, unb64u } = require('./util');

/* Stateless "sealed" tokens: AES-256-GCM with a key derived from the function's secret.
   Used for registered client ids, authorization codes and refresh tokens, so the server stores nothing. */
function keyFrom(secret) {
  if (!secret || String(secret).length < 16) throw new Error('MCP_OAUTH_SECRET is missing or too short');
  return Buffer.from(crypto.hkdfSync('sha256', String(secret), 'myday-mcp', 'seal-v1', 32));
}
function seal(secret, typ, payload, ttlSec, now) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = JSON.stringify({ typ, exp: ttlSec ? Math.floor(now / 1000) + ttlSec : 0, p: payload });
  const ct = Buffer.concat([c.update(body, 'utf8'), c.final()]);
  return b64u(Buffer.concat([iv, c.getAuthTag(), ct]));
}
/* returns the payload, or null if the token is forged, of another type, or expired */
function open(secret, typ, token, now) {
  try {
    const raw = unb64u(token);
    if (raw.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const o = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
    if (o.typ !== typ) return null;
    if (o.exp && o.exp < Math.floor(now / 1000)) return null;
    return o.p;
  } catch (e) { return null; }
}
const sha256b64u = (s) => b64u(crypto.createHash('sha256').update(s).digest());
module.exports = { seal, open, sha256b64u };
