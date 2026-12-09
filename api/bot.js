'use strict';
const { json, body } = require('../lib/http');
const bot = require('../lib/bot');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }
  if (!b.strategy || !b.strategy.symbol) return json(res, 400, { error: 'Strategy is incomplete.' });
  return json(res, 200, bot.generate(b.strategy, b.settings || {}));
};
