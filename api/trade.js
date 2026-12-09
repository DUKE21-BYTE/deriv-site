'use strict';
const { json, body, requirePin } = require('../lib/http');
const { buy } = require('../lib/deriv');
const engine = require('../lib/engine');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
  if (!requirePin(req, res)) return;
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }

  const mode = b.mode === 'real' ? 'real' : 'demo';
  if (mode === 'real' && process.env.ALLOW_REAL_TRADING !== '1')
    return json(res, 403, { error: 'Real trading is disabled. Set ALLOW_REAL_TRADING=1 in your backend environment.' });
  const token = mode === 'real' ? process.env.DERIV_REAL_TOKEN : process.env.DERIV_DEMO_TOKEN;
  if (!token) return json(res, 401, { error: `No ${mode} token configured in the backend.` });
  if (b.confirm !== true) return json(res, 400, { error: 'Confirmation is required.' });

  const amount = Number(b.amount);
  const cap = Number(process.env.MAX_STAKE) || 5;
  if (!isFinite(amount) || amount <= 0) return json(res, 400, { error: 'Invalid stake.' });
  if (amount > cap) return json(res, 400, { error: `Stake above the backend limit of ${cap}.` });
  const contractType = engine.CONTRACT[b.side];
  if (!contractType) return json(res, 400, { error: 'Unknown contract side.' });
  if (!require('../lib/deriv').MARKET_NAMES[b.symbol]) return json(res, 400, { error: 'Unknown market.' });
  const duration = Math.max(1, Math.min(10, Number(b.duration) || 1));

  try {
    const result = await buy(token, process.env.DERIV_APP_ID || '1089', {
      symbol: b.symbol, contractType, amount,
      duration, durationUnit: 't',
      barrier: b.barrier, prediction: b.prediction
    });
    return json(res, 200, {
      ok: true,
      trade: {
        id: result.transaction_id, mode, symbol: b.symbol, side: b.side,
        contractType, amount, buyPrice: result.buy_price, payout: result.payout, ts: Date.now()
      }
    });
  } catch (e) { return json(res, 502, { error: 'Trade rejected: ' + e.message }); }
};
