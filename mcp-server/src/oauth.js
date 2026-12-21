'use strict';
/* OAuth 2.1 authorization server for the MCP connector. The user signs in with their app account (Firebase Auth);
   the access token we hand out IS their Firebase ID token, so Firestore sees the user and applies the Security Rules.
   Nothing is stored on the server: client ids, codes and refresh tokens are sealed (AES-GCM) with the function's secret. */
const { seal, open, sha256b64u } = require('./crypto');
const { esc, UserError } = require('./util');

const AUTH_ERRORS = {
  EMAIL_NOT_FOUND: 'אין חשבון עם האימייל הזה.', INVALID_PASSWORD: 'סיסמה שגויה.', INVALID_LOGIN_CREDENTIALS: 'אימייל או סיסמה שגויים.',
  INVALID_EMAIL: 'כתובת האימייל לא תקינה.', MISSING_PASSWORD: 'צריך להזין סיסמה.', USER_DISABLED: 'החשבון חסום.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'יותר מדי ניסיונות. כדאי לנסות שוב בעוד כמה דקות.'
};
const authMsg = (code) => AUTH_ERRORS[String(code || '').split(' ')[0].split(':')[0]] || 'ההתחברות לא הצליחה. בדקי את הפרטים ונסי שוב.';

const isLoopback = (u) => u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
function validRedirect(r) { try { const u = new URL(r); return !u.hash && (u.protocol === 'https:' || isLoopback(u)); } catch (e) { return false; } }

function createOAuth({ firebase, config, now, secret }) {
  const sealT = (typ, p, ttl) => seal(secret(), typ, p, ttl, now());
  const openT = (typ, t) => open(secret(), typ, t, now());

  function metadata(base, resourcePath) {
    return {
      protectedResource: { resource: base + resourcePath, authorization_servers: [base], scopes_supported: [config.scope], bearer_methods_supported: ['header'], resource_name: 'היום שלי' },
      authServer: {
        issuer: base, authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', registration_endpoint: base + '/register',
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'], scopes_supported: [config.scope]
      }
    };
  }

  /* RFC 7591 dynamic client registration (public clients only). The client id carries its own redirect URIs. */
  function register(body) {
    const uris = body && body.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(validRedirect)) return { status: 400, body: { error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https (or http loopback) URLs' } };
    const name = String((body && body.client_name) || 'Claude').slice(0, 80);
    const client_id = sealT('client', { redirect_uris: uris, name }, 0);
    return { status: 201, body: { client_id, client_name: name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: config.scope } };
  }

  /* checks the /authorize parameters; returns { client, p } or { error } (shown on a page, never redirected to an unverified URI) */
  function checkAuthRequest(q) {
    const client = openT('client', q.client_id);
    if (!client) return { error: 'הלקוח לא מוכר. נסי לחבר את הקונקטור מחדש.' };
    if (!client.redirect_uris.includes(q.redirect_uri)) return { error: 'כתובת החזרה לא תואמת להרשמה של הלקוח.' };
    if (q.response_type !== 'code') return { error: 'response_type חייב להיות code.' };
    if (!q.code_challenge || q.code_challenge_method !== 'S256') return { error: 'חסר PKCE (code_challenge עם S256).' };
    return { client, p: { response_type: 'code', client_id: q.client_id, redirect_uri: q.redirect_uri, code_challenge: q.code_challenge, code_challenge_method: 'S256', state: q.state || '', scope: q.scope || '' } };
  }

  function loginPage(base, client, p, message) {
    const hidden = Object.entries(p).map(([k, v]) => '<input type="hidden" name="' + esc(k) + '" value="' + esc(v) + '">').join('');
    const google = config.googleWebClientId ? '<div class="or">או</div><div id="g"></div><script src="https://accounts.google.com/gsi/client" async defer></script>' +
      '<script>window.onload=function(){if(!window.google)return;google.accounts.id.initialize({client_id:' + JSON.stringify(config.googleWebClientId) + ',callback:function(r){document.getElementById("cred").value=r.credential;document.getElementById("f").submit();}});google.accounts.id.renderButton(document.getElementById("g"),{theme:"outline",size:"large",text:"continue_with",locale:"he"});};</script>' : '';
    return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>התחברות · היום שלי</title><style>' +
      'body{font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:#f5f6f8;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;color:#1b1f24}' +
      'main{background:#fff;border-radius:16px;box-shadow:0 2px 16px #0001;padding:28px 24px;width:min(92vw,380px)}h1{font-size:1.25rem;margin:0 0 6px}p{margin:0 0 16px;color:#555;font-size:.95rem;line-height:1.5}' +
      'label{display:block;font-size:.85rem;margin:10px 0 4px}input[type=email],input[type=password]{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c9ced6;border-radius:10px;font-size:1rem;direction:ltr;text-align:left}' +
      'button.go{width:100%;margin-top:16px;padding:13px;border:0;border-radius:10px;background:#1f6feb;color:#fff;font-size:1rem;font-weight:600;cursor:pointer}.err{background:#fdecea;color:#b3261e;border-radius:10px;padding:10px 12px;margin-bottom:8px;font-size:.9rem}' +
      '.or{text-align:center;color:#888;margin:14px 0 8px;font-size:.85rem}#g{display:flex;justify-content:center}</style></head><body><main>' +
      '<h1>התחברות ל"היום שלי"</h1><p><b>' + esc(client.name) + '</b> מבקש גישה ליעדים ולמשימות שלך. כל פעולה רצה עם החשבון שלך, ובכפוף לכללי האבטחה של הנתונים.</p>' +
      (message ? '<div class="err" role="alert">' + esc(message) + '</div>' : '') +
      '<form id="f" method="post" action="' + esc(base + '/authorize') + '">' + hidden + '<input type="hidden" id="cred" name="credential" value="">' +
      '<label for="email">אימייל</label><input id="email" name="email" type="email" autocomplete="username" required>' +
      '<label for="password">סיסמה</label><input id="password" name="password" type="password" autocomplete="current-password">' +
      '<button class="go" type="submit">התחברות ואישור</button></form>' + google + '</main></body></html>';
  }

  /* POST /authorize: sign in (password or Google), then redirect back to the client with a one-time code */
  async function authorize(base, f) {
    const chk = checkAuthRequest(f);
    if (chk.error) return { page: 'error', message: chk.error };
    let session;
    try {
      if (f.credential) session = await firebase.signInGoogle(f.credential, base);
      else { if (!f.email || !f.password) throw new UserError('MISSING_PASSWORD'); session = await firebase.signInPassword(String(f.email).trim(), f.password); }
    } catch (e) {
      if (e && e.userError) return { page: 'login', client: chk.client, p: chk.p, message: authMsg(e.message) };
      throw e;
    }
    const code = sealT('code', { c: f.client_id, r: f.redirect_uri, ch: f.code_challenge, rt: session.refreshToken }, config.codeTtlSec);
    const u = new URL(f.redirect_uri);
    u.searchParams.set('code', code);
    if (f.state) u.searchParams.set('state', f.state);
    return { redirect: u.toString() };
  }

  const tokenOut = (s, clientId) => ({ access_token: s.idToken, token_type: 'Bearer', expires_in: Math.max(60, s.expiresIn - 30), refresh_token: sealT('refresh', { c: clientId, rt: s.refreshToken }, config.refreshTtlSec), scope: config.scope });
  const oerr = (error, description, status) => ({ status: status || 400, body: { error, error_description: description } });

  async function token(f) {
    if (f.grant_type === 'authorization_code') {
      const c = openT('code', f.code);
      if (!c) return oerr('invalid_grant', 'code is invalid or expired');
      if (c.c !== f.client_id || c.r !== f.redirect_uri) return oerr('invalid_grant', 'client_id or redirect_uri mismatch');
      if (!f.code_verifier || sha256b64u(f.code_verifier) !== c.ch) return oerr('invalid_grant', 'PKCE verification failed');
      try { return { status: 200, body: tokenOut(await firebase.refresh(c.rt), c.c) }; }
      catch (e) { if (e && e.userError) return oerr('invalid_grant', 'the account session is no longer valid'); throw e; }
    }
    if (f.grant_type === 'refresh_token') {
      const r = openT('refresh', f.refresh_token);
      if (!r || (f.client_id && f.client_id !== r.c)) return oerr('invalid_grant', 'refresh_token is invalid or expired');
      try { return { status: 200, body: tokenOut(await firebase.refresh(r.rt), r.c) }; }
      catch (e) { if (e && e.userError) return oerr('invalid_grant', 'the account session is no longer valid'); throw e; }
    }
    return oerr('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token');
  }

  return { metadata, register, checkAuthRequest, loginPage, authorize, token };
}
module.exports = { createOAuth };
