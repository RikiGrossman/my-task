'use strict';
/* Public client config of the app (same values as in www/index.html: a Firebase web apiKey is not a secret;
   access is protected by the Firestore Security Rules). */
module.exports = {
  apiKey: 'AIzaSyBcSXMgvI_d28gKkt_n-oqAiqrZLyRF2dY',
  projectId: 'sport-cfddd',
  /* Web client ID used for "Continue with Google" (same as GOOGLE_WEB_CLIENT_ID in the app) */
  googleWebClientId: '931726739406-d1f0vg546ik29s69f1bb50fkiabjdauv.apps.googleusercontent.com',
  /* the app computes days in the phone's local time; the server has to do the same */
  timeZone: 'Asia/Jerusalem',
  scope: 'myday',
  codeTtlSec: 300,
  refreshTtlSec: 90 * 24 * 3600
};
