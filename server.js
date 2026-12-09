'use strict';
/* Local development server. On Vercel, the same routes are served by api/*.js
   as serverless functions — there are no long-lived sockets or client tokens. */
const http = require('http');
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    if (k && !(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');

const routes = {
  '/api/config': require('./api/config'),
  '/api/account': require('./api/account'),
  '/api/analyze': require('./api/analyze'),
  '/api/trade': require('./api/trade'),
  '/api/bot': require('./api/bot')
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.xml': 'application/xml'
};

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const handler = routes[url.pathname];
  if (handler) {
    Promise.resolve(handler(req, res)).catch(e => {
      if (!res.writableEnded) { res.statusCode = 500; res.end(JSON.stringify({ error: e.message })); }
    });
    return;
  }
  let file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^[a-zA-Z0-9_./-]+$/.test(file)) { res.statusCode = 400; return res.end('bad path'); }
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC)) { res.statusCode = 403; return res.end('forbidden'); }
  fs.readFile(full, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(full)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(data);
  });
}).listen(PORT, () => console.log(`Deriv site (local) → http://localhost:${PORT}`));
