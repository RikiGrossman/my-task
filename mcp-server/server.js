'use strict';
/* Plain Node entry point, for hosting outside Firebase (e.g. Render). Same handler as the Cloud Function in index.js.
   Needs env MCP_OAUTH_SECRET (random, 16+ chars). Render sets PORT. */
const http = require('node:http');
const { createHandler } = require('./src/handler');

const secret = process.env.MCP_OAUTH_SECRET;
if (!secret || secret.length < 16) { console.error('MCP_OAUTH_SECRET is missing or too short'); process.exit(1); }
const handler = createHandler({ secret: () => secret });
http.createServer((req, res) => {
  if (req.url === '/healthz') { res.statusCode = 200; return res.end('ok'); }
  return handler(req, res);
}).listen(Number(process.env.PORT) || 8080, '0.0.0.0', () => console.log('myday-mcp listening'));
