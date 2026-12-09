'use strict';
const { json, requirePin } = require('../lib/http');
const { MARKETS } = require('../lib/deriv');

/* Public configuration. The browser never sees a token — only which modes
   the backend has been configured with. */
module.exports = (req, res) => {
  const checkPin = (req.query && req.query.checkPin) || new URL(req.url || '/', 'http://localhost').searchParams.get('checkPin');
  if (checkPin) {
    if (!requirePin(req, res)) return;
    return json(res, 200, { ok: true, pinValid: true });
  }
  return json(res, 200, {
    appId: process.env.DERIV_APP_ID || '1089',
    allowReal: process.env.ALLOW_REAL_TRADING === '1',
    markets: MARKETS.map(([symbol, name]) => ({ symbol, name })),
    modes: {
      demo: !!process.env.DERIV_DEMO_TOKEN,
      real: !!process.env.DERIV_REAL_TOKEN
    },
    maxStake: Number(process.env.MAX_STAKE) || 5,
    pinRequired: !!(process.env.SITE_PIN || '').trim()
  });
};
