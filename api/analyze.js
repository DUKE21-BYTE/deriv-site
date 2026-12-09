'use strict';
const { json, body } = require('../lib/http');
const { fetchTicks, MARKET_NAMES } = require('../lib/deriv');
const engine = require('../lib/engine');

/* On-demand market analysis. Opens a short-lived public feed, pulls 1,000
   ticks, runs the engine and closes. No account token is used. */
module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }
  const symbol = b.symbol && MARKET_NAMES[b.symbol] ? b.symbol : '1HZ100V';
  const settings = { ...engine.SETTINGS_DEFAULT, ...(b.settings || {}) };
  if (b.settings && b.settings.pays) settings.pays = { ...engine.SETTINGS_DEFAULT.pays, ...b.settings.pays };
  const window = Math.max(50, Math.min(1000, Number(b.window) || 100));
  const runs = Math.max(2, Math.min(6, Number(b.runs) || 3));
  try {
    const { prices, pip } = await fetchTicks(symbol);
    return json(res, 200, {
      symbol, window, runs, pip, count: prices.length,
      signal: engine.bestSignal(prices, pip, window, runs, settings, symbol),
      near: engine.nearSignals(prices, pip, window, runs, settings, symbol),
      profile: engine.profile(prices, pip, window),
      backtest: engine.backtest(prices, pip, window, runs, settings),
      ts: Date.now()
    });
  } catch (e) { return json(res, 502, { error: 'Could not fetch ticks: ' + e.message }); }
};
