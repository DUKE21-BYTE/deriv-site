'use strict';

const MARKETS = [
  ['R_10', 'Volatility 10'], ['R_25', 'Volatility 25'], ['R_50', 'Volatility 50'],
  ['R_75', 'Volatility 75'], ['R_100', 'Volatility 100'],
  ['1HZ10V', 'Volatility 10 (1s)'], ['1HZ25V', 'Volatility 25 (1s)'],
  ['1HZ50V', 'Volatility 50 (1s)'], ['1HZ75V', 'Volatility 75 (1s)'], ['1HZ100V', 'Volatility 100 (1s)']
];
const MARKET_NAMES = Object.fromEntries(MARKETS);
/* Deriv exposes several WebSocket hosts. Availability varies by network, so
   try each in turn rather than assuming one hostname is reachable. */
const TICK_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const TRADE_URLS = appId => [
  `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(appId)}`,
  `wss://ws.deriv.com/websockets/v3?app_id=${encodeURIComponent(appId)}`,
  `wss://api.derivws.com/websockets/v3?app_id=${encodeURIComponent(appId)}`
];

function tryOpen(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    let ws;
    try { ws = new WebSocket(url); } catch (e) { return reject(e); }
    const timer = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch {} reject(new Error('timeout')); } }, timeoutMs);
    ws.onopen = () => { if (!done) { done = true; clearTimeout(timer); resolve(ws); } };
    ws.onerror = () => { if (!done) { done = true; clearTimeout(timer); try { ws.close(); } catch {} reject(new Error('refused')); } };
  });
}

async function openWs(appId, timeoutMs = 5000) {
  let last;
  for (const url of TRADE_URLS(appId)) {
    try { return await tryOpen(url, timeoutMs); }
    catch (e) { last = e; }
  }
  throw new Error('Cannot reach Deriv trading API from this machine' + (last ? ` (${last.message})` : ''));
}

function request(ws, payload, types, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; ws.removeEventListener('message', onMessage); reject(new Error('Deriv did not reply')); } }, timeoutMs);
    const onMessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!types.includes(m.msg_type)) return;
      if (!done) {
        done = true; clearTimeout(timer); ws.removeEventListener('message', onMessage);
        if (m.error) reject(new Error(m.error.message || 'Deriv error')); else resolve(m);
      }
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify(payload));
  });
}

async function authorize(token, appId) {
  const ws = await openWs(appId);
  try {
    const m = await request(ws, { authorize: token }, ['authorize']);
    return m.authorize;
  } finally { try { ws.close(); } catch {} }
}

async function buy(token, appId, order) {
  const ws = await openWs(appId);
  try {
    const authMsg = await request(ws, { authorize: token }, ['authorize']);
    const currency = (authMsg.authorize && authMsg.authorize.currency) || 'USD';
    const parameters = {
      amount: Number(order.amount),
      basis: 'stake',
      contract_type: order.contractType,
      currency,
      duration: Number(order.duration) || 1,
      duration_unit: order.durationUnit || 't',
      symbol: order.symbol
    };
    if (order.barrier != null && order.barrier !== '') parameters.barrier = String(order.barrier);
    else if (order.prediction != null && order.prediction !== '') parameters.barrier = String(order.prediction);
    const m = await request(ws, { buy: 1, price: Number(order.amount), parameters }, ['buy']);
    return m.buy;
  } finally { try { ws.close(); } catch {} }
}

/* Public market feed. No token is ever sent on this connection. */
class MarketFeed {
  constructor(appId, symbol, hooks = {}) {
    this.appId = appId;
    this.symbol = symbol;
    this.hooks = hooks;
    this.ws = null;
    this.prices = [];
    this.pip = 2;
    this.retry = null;
    this.alive = true;
  }

  status(text) { this.statusText = text; if (this.hooks.onStatus) this.hooks.onStatus(text); }

  async connect() {
    if (!this.alive) return;
    this.status('connecting…');
    let ws = null;
    for (const url of [TICK_URL, ...TRADE_URLS(this.appId)]) {
      try { ws = await tryOpen(url, 5000); break; } catch {}
    }
    if (!ws || !this.alive) { this.status('market feed unavailable — retrying'); this.scheduleRetry(); return; }
    this.ws = ws;
    this.status('live · ' + (MARKET_NAMES[this.symbol] || this.symbol));
    this.subscribe();
    ws.onopen = () => {};
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.error) { this.status('feed error: ' + m.error.message); return; }
      if (m.msg_type === 'history' && m.history) {
        this.pip = m.pip_size || this.pip;
        this.prices = m.history.prices.map(Number);
        if (this.hooks.onInit) this.hooks.onInit(this.prices.slice(), this.pip);
      } else if (m.msg_type === 'tick' && m.tick && m.tick.symbol === this.symbol) {
        const p = +m.tick.quote;
        if (!isFinite(p)) return;
        if (m.tick.pip_size != null) this.pip = m.tick.pip_size;
        this.prices.push(p);
        if (this.prices.length > 1000) this.prices.shift();
        if (this.hooks.onTick) this.hooks.onTick(p, this.prices.slice(), this.pip);
      }
    };
    ws.onerror = () => this.status('connection error');
    ws.onclose = () => { if (this.alive) { this.status('reconnecting…'); this.scheduleRetry(); } };
  }

  scheduleRetry() {
    if (this.retry || !this.alive) return;
    this.retry = setTimeout(() => { this.retry = null; this.connect(); }, 2000);
  }

  subscribe() {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ ticks_history: this.symbol, end: 'latest', count: 1000, style: 'ticks', subscribe: 1 }));
  }

  setSymbol(symbol) {
    if (symbol === this.symbol) return;
    this.symbol = symbol;
    this.prices = [];
    if (this.ws && this.ws.readyState === 1) { this.status('live · ' + (MARKET_NAMES[symbol] || symbol)); this.subscribe(); }
  }

  close() {
    this.alive = false;
    if (this.retry) clearTimeout(this.retry);
    if (this.ws) { this.ws.onclose = this.ws.onerror = this.ws.onmessage = null; try { this.ws.close(); } catch {} }
    this.ws = null;
  }
}

async function fetchTicks(symbol, timeoutMs = 6000) {
  const ws = await tryOpen(TICK_URL, timeoutMs);
  try {
    const m = await request(ws, { ticks_history: symbol, end: 'latest', count: 1000, style: 'ticks' }, ['history'], timeoutMs);
    return { prices: m.history.prices.map(Number), pip: m.pip_size || 2 };
  } finally { try { ws.close(); } catch {} }
}

module.exports = { MARKETS, MARKET_NAMES, openWs, request, authorize, buy, fetchTicks, MarketFeed, TICK_URL };
