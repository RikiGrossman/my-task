'use strict';
const crypto = require('node:crypto');
const { unb64u, UserError } = require('./util');

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

/* Everything here talks to Firebase over REST with the USER's own ID token, never with an admin credential,
   so the Firestore Security Rules apply to every read and write exactly as they do in the app. */
function createFirebase({ fetch, config, now }) {
  const fs = (p) => 'https://firestore.googleapis.com/v1/projects/' + config.projectId + '/databases/(default)/documents/' + p;

  async function identity(endpoint, body) {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + endpoint + '?key=' + config.apiKey, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError((j.error && j.error.message) || 'AUTH_ERROR', 'auth');
    return j; // { idToken, refreshToken, expiresIn, localId, email }
  }
  const signInPassword = (email, password) => identity('signInWithPassword', { email, password, returnSecureToken: true });
  const signInGoogle = (googleIdToken, requestUri) => identity('signInWithIdp', { postBody: 'id_token=' + encodeURIComponent(googleIdToken) + '&providerId=google.com', requestUri, returnIdpCredential: true, returnSecureToken: true });

  async function refresh(refreshToken) {
    const r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + config.apiKey, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refreshToken) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError((j.error && j.error.message) || 'REFRESH_FAILED', 'invalid_grant');
    return { idToken: j.id_token, refreshToken: j.refresh_token || refreshToken, expiresIn: Number(j.expires_in) || 3600, uid: j.user_id };
  }

  /* verify a Firebase ID token locally (RS256 signature against Google's published certs + claims) */
  let certs = null, certsAt = 0;
  async function getCerts() {
    if (certs && now() - certsAt < 3600e3) return certs;
    const r = await fetch(CERTS_URL);
    if (!r.ok) throw new Error('cannot load Google signing certs');
    certs = await r.json(); certsAt = now();
    return certs;
  }
  async function verifyIdToken(token) {
    const bad = (m) => { const e = new Error(m); e.invalidToken = true; return e; };
    const seg = String(token || '').split('.');
    if (seg.length !== 3) throw bad('malformed token');
    let head, claims;
    try { head = JSON.parse(unb64u(seg[0]).toString()); claims = JSON.parse(unb64u(seg[1]).toString()); } catch (e) { throw bad('malformed token'); }
    if (head.alg !== 'RS256' || !head.kid) throw bad('bad alg');
    let pem = (await getCerts())[head.kid];
    if (!pem) { certs = null; pem = (await getCerts())[head.kid]; }
    if (!pem) throw bad('unknown key');
    const ok = crypto.createVerify('RSA-SHA256').update(seg[0] + '.' + seg[1]).verify(pem, unb64u(seg[2]));
    if (!ok) throw bad('bad signature');
    const t = Math.floor(now() / 1000);
    if (!(claims.exp > t)) throw bad('expired');
    if (claims.iat > t + 300) throw bad('issued in the future');
    if (claims.aud !== config.projectId || claims.iss !== 'https://securetoken.google.com/' + config.projectId) throw bad('wrong audience');
    if (!claims.sub) throw bad('no subject');
    return { uid: claims.sub, email: claims.email || '', exp: claims.exp };
  }

  /* ---- the user's document: users/{uid} = { tasks: "<json>", goals: "<json>", updated: <ms> } (as the app writes it) ---- */
  async function getDoc(idToken, uid) {
    const r = await fetch(fs('users/' + uid), { headers: { Authorization: 'Bearer ' + idToken } });
    if (r.status === 404) return null;
    if (r.status === 401 || r.status === 403) throw new UserError('Firestore חסם את הגישה (Security Rules).', 'denied');
    if (!r.ok) throw new Error('Firestore GET ' + r.status);
    const j = await r.json(), f = j.fields || {};
    const sv = (k) => f[k] && f[k].stringValue;
    return {
      tasks: sv('tasks') ? JSON.parse(sv('tasks')) : [],
      goals: sv('goals') ? JSON.parse(sv('goals')) : null,
      updated: Number(f.updated && f.updated.integerValue) || 0,
      updateTime: j.updateTime
    };
  }
  /* writes only the changed fields, guarded by the document's updateTime (optimistic concurrency).
     returns false if the document changed meanwhile (the caller re-reads and retries). */
  async function patchDoc(idToken, uid, changes, base) {
    const updateTime = base.updateTime;
    /* 'updated' must be newer than what the app has seen, even if the phone's clock runs ahead of ours */
    const fields = { updated: { integerValue: String(Math.max(now(), (base.updated || 0) + 1)) } };
    if (changes.tasks) fields.tasks = { stringValue: JSON.stringify(changes.tasks) };
    if (changes.goals) fields.goals = { stringValue: JSON.stringify(changes.goals) };
    const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
    const r = await fetch(fs('users/' + uid) + '?' + mask + '&currentDocument.updateTime=' + encodeURIComponent(updateTime), { method: 'PATCH', headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
    if (r.ok) return true;
    if (r.status === 401 || r.status === 403) throw new UserError('Firestore חסם את הכתיבה (Security Rules).', 'denied');
    if (r.status === 409 || r.status === 412 || r.status === 400) {
      const j = await r.json().catch(() => ({}));
      if (r.status !== 400 || (j.error && j.error.status === 'FAILED_PRECONDITION')) return false;
    }
    throw new Error('Firestore PATCH ' + r.status);
  }

  return { signInPassword, signInGoogle, refresh, verifyIdToken, getDoc, patchDoc };
}
module.exports = { createFirebase };
