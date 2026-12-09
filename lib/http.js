'use strict';
const crypto = require('crypto');

function json(res, code, data) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function body(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e6) reject(new Error('body too large')); });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { reject(new Error('invalid JSON')); } });
    req.on('error', reject);
  });
}

function requirePin(req, res) {
  const expected = (process.env.SITE_PIN || '').trim().replace(/^["']|["']$/g, '');
  if (!expected) return true;
  const provided = String((req.headers && req.headers['x-site-pin']) || '').trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    json(res, 401, { error: 'Incorrect PIN. Check SITE_PIN in Vercel Environment Variables.', pinRequired: true });
    return false;
  }
  return true;
}

module.exports = { json, body, requirePin };
