'use strict';
/* "היום שלי" remote MCP server: one Firebase Cloud Function (2nd gen), Streamable HTTP + OAuth 2.1.
   Deploy: see README.md in this folder. */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { createHandler } = require('./src/handler');

const MCP_OAUTH_SECRET = defineSecret('MCP_OAUTH_SECRET');
const handler = createHandler({ secret: () => MCP_OAUTH_SECRET.value() });

exports.mcp = onRequest(
  { region: 'us-central1', secrets: [MCP_OAUTH_SECRET], invoker: 'public', cors: false, memory: '256MiB', timeoutSeconds: 60, maxInstances: 5 },
  handler
);
