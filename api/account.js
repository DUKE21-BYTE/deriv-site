'use strict';
const { json, requirePin } = require('../lib/http');
const { authorize } = require('../lib/deriv');

module.exports = async (req, res) => {
  if (!requirePin(req, res)) return;
  const queryMode = req.query && req.query.mode
    ? req.query.mode
    : new URL(req.url || '/', 'http://localhost').searchParams.get('mode');
  const mode = queryMode === 'real' ? 'real' : 'demo';
  const token = mode === 'real' ? process.env.DERIV_REAL_TOKEN : process.env.DERIV_DEMO_TOKEN;
  if (!token) return json(res, 200, { mode, configured: false, connected: false });
  try {
    const a = await authorize(token, process.env.DERIV_APP_ID || '1089');
    return json(res, 200, {
      mode, configured: true, connected: true,
      account: {
        loginid: a.loginid, currency: a.currency, balance: a.balance,
        is_virtual: !!a.is_virtual,
        account_list: (a.account_list || []).map(x => ({
          loginid: x.loginid, currency: x.currency, is_virtual: !!x.is_virtual
        }))
      }
    });
  } catch (e) { return json(res, 502, { mode, configured: true, connected: false, error: e.message }); }
};
