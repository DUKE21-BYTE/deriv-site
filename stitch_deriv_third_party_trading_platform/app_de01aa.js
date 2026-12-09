'use strict';
const $ = id => document.getElementById(id);
const TICK_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const RULES = [
  ['eo_rev', 'Even/Odd — reverse after a run'], ['eo_fol', 'Even/Odd — follow the run'],
  ['rf_fol', 'Rise/Fall — follow the streak'], ['rf_rev', 'Rise/Fall — reverse the streak'],
  ['ou_over', 'Over — after low digits'], ['ou_under', 'Under — after high digits'],
  ['md_diff', 'Differs — cold digit'], ['md_match', 'Matches — hot digit']
];
const DEFAULT = {
  minN: 30, minZ: 1, minEdge: 0, k: 40, wf: true,
  pays: { eo: 1.9, rf: 1.9, ou: 1.35, md_diff: 1.06, md_match: 9.5 }
};
const FEATURES = [
  ['Markets', 'Lists the synthetic indices. Click one to open it in Analysis; prices come from Deriv’s public feed, so no token is needed.'],
  ['Analysis', 'Shows live price, digit frequencies, the current market profile and the best rule that is actually firing right now.'],
  ['Small-edge scan', 'Runs the same rules across every market and ranks them by payout-adjusted EV, so you can compare without switching pages.'],
  ['Trade', 'Places a one-tick contract through your backend token. The token never enters the browser; the backend enforces a stake cap.'],
  ['Signals', 'A private log of entry points that passed your filters. It is for review and discipline, not a record of wins.'],
  ['Strategies', 'Saves the settings you like in this browser. Simple rules only: one condition, one side, one stake.'],
  ['Bots', 'Imports Deriv Bot XML or builds one from a strategy, then runs it in this tab on public ticks. Orders go through your backend token.'],
  ['Reports', 'Totals your orders and stakes from this browser so you can check discipline: size, frequency and mode.'],
  ['Cashier', 'Explains why money movement stays on Deriv and links to the official cashier.'],
  ['Settings', 'Filters and payouts. Each control changes which signals are shown and how EV is calculated — nothing changes the market.']
];

const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem('dc_' + k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { localStorage.setItem('dc_' + k, JSON.stringify(v)); }
};
const S = {
  symbol: '1HZ100V', mode: 'demo', prices: [], pip: 2,
  signal: null, near: [], profile: null, config: null,
  settings: { ...DEFAULT, ...(store.get('settings', {})), pays: { ...DEFAULT.pays, ...(store.get('settings', {}).pays || {}) } },
  strategies: store.get('strategies', []),
  bots: store.get('bots', []),
  signals: store.get('signals', []),
  trades: store.get('trades', []),
  ws: null, lastCalc: 0, lastSignalKey: null, marketPrices: {}
};
const B = {
  id: null, running: false, placing: false, lastPick: null, lastTradeAt: 0,
  trades: 0, wins: 0, losses: 0, stake: 0, payout: 0, log: []
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = v => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
const confLbl = z => z >= 2 ? 'strong' : z >= 1 ? 'moderate' : 'low';

async function api(path, opts = {}) {
  const init = { ...opts };
  if (opts.body && typeof opts.body !== 'string') {
    init.body = JSON.stringify(opts.body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  const r = await fetch(path, init);
  let d; try { d = await r.json(); } catch { d = { error: 'bad response' }; }
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------------- navigation ---------------- */
$('nav').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('active', x.dataset.view === b.dataset.view));
  if (b.dataset.view === 'bots') refreshBotSelect();
});
$('themeBtn').onclick = () => {
  const cur = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = cur === 'light' ? 'dark' : 'light';
};

/* ---------------- market feed (public, no token) ---------------- */
function connectFeed() {
  if (S.ws) { S.ws.onclose = null; S.ws.close(); }
  const pill = $('feedPill'); pill.textContent = 'connecting…'; pill.className = 'pill';
  const ws = new WebSocket(TICK_URL); S.ws = ws;
  ws.onopen = () => {
    pill.textContent = 'live'; pill.className = 'pill live';
    ws.send(JSON.stringify({ ticks_history: S.symbol, end: 'latest', count: 1000, style: 'ticks', subscribe: 1 }));
  };
  ws.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.error) { pill.textContent = 'feed error'; return; }
    if (m.msg_type === 'history' && m.history) {
      S.pip = m.pip_size || S.pip;
      S.prices = m.history.prices.map(Number);
      analyse(true);
    } else if (m.msg_type === 'tick' && m.tick && m.tick.symbol === S.symbol) {
      const p = +m.tick.quote; if (!isFinite(p)) return;
      S.prices.push(p); if (S.prices.length > 1000) S.prices.shift();
      S.marketPrices[S.symbol] = p;
      renderPrice();
      analyse(false);
      if (B.running) botTick();
    }
  };
  ws.onerror = () => { pill.textContent = 'connection error'; };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    pill.textContent = 'reconnecting…'; pill.className = 'pill';
    setTimeout(() => { if (S.ws === ws) connectFeed(); }, 2000);
  };
}

function analyse(force) {
  const now = Date.now();
  if (!force && now - S.lastCalc < 1200) return;
  if (S.prices.length < 30) return;
  S.lastCalc = now;
  const N = Math.min(+$('win').value, S.prices.length - 2), conf = +$('conf').value;
  S.signal = Engine.bestSignal(S.prices, S.pip, N, conf, S.settings, S.symbol);
  S.near = Engine.nearSignals(S.prices, S.pip, N, conf, S.settings, S.symbol);
  S.profile = Engine.profile(S.prices, S.pip, N);
  renderDecision(); renderProfile(); renderDigits(); renderMarkets();
  const key = S.signal ? S.symbol + '|' + S.signal.strategyId + '|' + S.signal.pick + '|' + new Date().toDateString() : null;
  if (key && key !== S.lastSignalKey) {
    S.lastSignalKey = key;
    S.signals.unshift(S.signal); S.signals = S.signals.slice(0, 200);
    store.set('signals', S.signals); renderSignals();
  }
}

function renderPrice() {
  if (!S.prices.length) return;
  const last = S.prices[S.prices.length - 1], prev = S.prices[S.prices.length - 2];
  const ps = last.toFixed(S.pip);
  $('px').innerHTML = esc(ps.slice(0, -1)) + '<span class="d">' + esc(ps.slice(-1)) + '</span>';
  const d = prev == null ? 0 : last - prev;
  $('chg').textContent = (d >= 0 ? '+' : '') + d.toFixed(S.pip);
  $('chg').style.color = d > 0 ? 'var(--hi)' : d < 0 ? 'var(--lo)' : 'var(--muted)';
  $('tickCount').textContent = S.prices.length + ' ticks';
}
function renderDigits() {
  const N = Math.min(+$('win').value, S.prices.length - 2);
  const ds = S.prices.map(p => { const s = p.toFixed(S.pip); return +s[s.length - 1]; });
  const cnt = Array(10).fill(0); ds.slice(-N).forEach(d => cnt[d]++);
  const order = [...Array(10).keys()].sort((a, b) => cnt[b] - cnt[a] || a - b);
  const cls = {}; cls[order[0]] = 't1'; cls[order[1]] = 't2'; cls[order[8]] = 'b2'; cls[order[9]] = 'b1';
  const cur = ds[ds.length - 1];
  $('circles').innerHTML = cnt.map((c, d) => `<div class="dig ${cls[d] || ''} ${d === cur ? 'cur' : ''}" style="--p:${Math.min(100, 100 * c / N * 5)}"><div><b>${d}</b><span>${(100 * c / N).toFixed(1)}%</span></div></div>`).join('');
  $('tape').innerHTML = ds.slice(-30).map(d => `<span class="${d % 2 ? 'o' : 'e'}">${d}</span>`).join('');
}
function renderProfile() {
  const p = S.profile;
  if (!p) return;
  const name = (S.config && S.config.markets.find(m => m.symbol === S.symbol) || {}).name || S.symbol;
  $('profile').innerHTML = `<div class="info">
    <div><small>Now watching</small><b>${esc(name)}</b></div>
    <div><small>Regime · ${p.sample}</small><b>${esc(p.regime)}</b></div>
    <div><small>Avg move</small><b>${p.avgMove.toFixed(S.pip)}</b></div>
    <div><small>Hottest digit</small><b>${p.hotDigit} · ${p.hotPct.toFixed(1)}%</b></div>
    <div><small>Coldest digit</small><b>${p.coldDigit} · ${p.coldPct.toFixed(1)}%</b></div>
    <div><small>Barriers</small><b>over ${p.overBarrier} / under ${p.underBarrier}</b></div></div>
    <p class="tiny">Digit bias ${p.biasPts.toFixed(1)} pts above an even spread. Barriers are set from this market’s own digits.</p>`;
}
function renderDecision() {
  const sig = S.signal;
  if (!sig) {
    $('decision').innerHTML = `<div class="dec"><span class="dl wait">NO TRADE</span><div class="ds">Nothing clears the filters. ${(S.near || []).length ? 'Closest: ' + S.near.map(n => `${esc(n.strategyName)} (EV ${pct(n.ev)}, ${confLbl(n.z)} confidence)`).join('; ') + '.' : ''}</div></div>`;
    return;
  }
  const extra = sig.barrier != null ? ` ${sig.barrier}` : '';
  $('decision').innerHTML = `<div class="dec"><span class="dl go">SMALL EDGE</span>
    <div class="dm">Buy <b>${esc(sig.side + extra)}</b></div>
    <div class="ds">${esc(sig.strategyName)} · ${esc(sig.trade)}</div>
    <div class="ds">${sig.n} past entries · adjusted <b>${(sig.adj * 100).toFixed(1)}%</b> vs fair ${sig.chance.toFixed(1)}% · edge <b>${sig.edge > 0 ? '+' : ''}${sig.edge.toFixed(1)} pts</b> · z ${sig.z.toFixed(2)} (${sig.confidence}) · halves ${sig.halves.map(v => v.toFixed(1)).join(' / ')}.</div>
    <div class="ds">EV at ${sig.payout.toFixed(2)}×: <b class="${sig.ev > 0 ? 'good' : 'bad'}">${pct(sig.ev)}</b> per stake — past ticks only.</div></div>`;
}
function renderMarkets() {
  const markets = (S.config && S.config.markets) || [];
  $('marketGrid').innerHTML = markets.map(m => `<button class="market" data-symbol="${esc(m.symbol)}"><b>${esc(m.name)}</b><span>${esc(m.symbol)}</span><span class="p">${m.symbol === S.symbol ? 'watching · ' + (S.prices.length ? S.prices[S.prices.length - 1].toFixed(S.pip) : '—') : (S.marketPrices[m.symbol] ? S.marketPrices[m.symbol].toFixed(2) : 'click to watch')}</span></button>`).join('');
  $('marketGrid').querySelectorAll('.market').forEach(b => b.onclick = () => {
    S.symbol = b.dataset.symbol; S.prices = []; S.signal = null;
    $('sym').value = S.symbol; $('tSymbol').value = S.symbol;
    renderPrice(); renderDecision(); connectFeed();
  });
}

/* ---------------- signals / reports ---------------- */
function renderSignals() {
  $('signalsBox').innerHTML = S.signals.length ? `<div class="scroll"><table><thead><tr><th>Time</th><th>Market</th><th>Entry</th><th>Rule</th><th>Edge</th><th>EV</th><th>Conf</th></tr></thead><tbody>${S.signals.map(s => `<tr><td>${new Date(s.ts).toLocaleTimeString()}</td><td>${esc(s.symbol)}</td><td>${esc(s.pick)}</td><td>${esc(s.strategyName)}</td><td class="${s.edge > 0 ? 'good' : 'bad'}">${s.edge > 0 ? '+' : ''}${s.edge.toFixed(1)}</td><td class="${s.ev > 0 ? 'good' : 'bad'}">${pct(s.ev)}</td><td>${s.confidence}</td></tr>`).join('')}</tbody></table></div>` : '<p class="tiny">No signals yet. Open Analysis and wait for an entry.</p>';
}
function renderReports() {
  const total = S.trades.reduce((a, t) => a + Number(t.amount || 0), 0);
  const payout = S.trades.reduce((a, t) => a + Number(t.payout || 0), 0);
  $('reportStats').innerHTML = `<div><small>Orders</small><b>${S.trades.length}</b></div><div><small>Total stake</small><b>${total.toFixed(2)}</b></div><div><small>Total payout</small><b>${payout.toFixed(2)}</b></div><div><small>Net</small><b class="${payout - total >= 0 ? 'good' : 'bad'}">${(payout - total).toFixed(2)}</b></div>`;
  $('reportTable').innerHTML = S.trades.length ? `<div class="scroll"><table><thead><tr><th>Time</th><th>Mode</th><th>Market</th><th>Contract</th><th>Stake</th><th>ID</th></tr></thead><tbody>${S.trades.map(t => `<tr><td>${new Date(t.ts).toLocaleTimeString()}</td><td>${esc(t.mode)}</td><td>${esc(t.symbol)}</td><td>${esc(t.contractType)}</td><td>${esc(t.amount)}</td><td>${esc(t.id)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="tiny">No orders placed from this browser yet.</p>';
}

/* ---------------- trading ---------------- */
const SIDES = { eo: ['EVEN', 'ODD'], rf: ['RISE', 'FALL'], ou: ['OVER', 'UNDER'], md: ['MATCHES', 'DIFFERS'] };
$('tradeCats').addEventListener('click', e => {
  const b = e.target.closest('.seg-btn'); if (!b) return;
  document.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
  const cat = b.dataset.cat;
  $('tSide').innerHTML = SIDES[cat].map(s => `<option>${s}</option>`).join('');
  $('tExtraWrap').hidden = (cat === 'eo' || cat === 'rf');
});
$('tBuy').onclick = async () => {
  const msg = $('tMsg'); msg.textContent = '';
  if (!$('tConfirm').checked) { msg.textContent = 'Tick the confirmation box first.'; return; }
  const side = $('tSide').value, need = side === 'OVER' || side === 'UNDER' || side === 'MATCHES' || side === 'DIFFERS';
  const extra = $('tExtra').value;
  if (need && extra === '') { msg.textContent = 'Enter a barrier or prediction.'; return; }
  msg.textContent = 'Placing order…';
  try {
    const d = await api('/api/trade', { method: 'POST', body: {
      mode: S.mode, symbol: $('tSymbol').value, side, amount: Number($('tStake').value),
      barrier: (side === 'OVER' || side === 'UNDER') ? Number(extra) : null,
      prediction: (side === 'MATCHES' || side === 'DIFFERS') ? Number(extra) : null,
      confirm: true
    } });
    S.trades.unshift(d.trade); S.trades = S.trades.slice(0, 300); store.set('trades', S.trades);
    msg.innerHTML = `<span class="good">Order ${esc(d.trade.id)} placed.</span>`;
    renderReports(); loadAccount();
  } catch (err) { msg.textContent = err.message; }
};

/* ---------------- strategies / bots ---------------- */
function renderStrategies() {
  $('strategyBox').innerHTML = S.strategies.length ? S.strategies.map(s => `<div class="list-row"><div><b>${esc(s.name)}</b><br><span class="tiny">${esc(s.symbol)} · ${esc(s.side)} · ${esc(s.strategyId)} · ${esc(s.stake)}</span></div><button class="btn ghost" data-del="${esc(s.id)}">Delete</button></div>`).join('') : '<p class="tiny">No strategies saved.</p>';
  $('strategyBox').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    S.strategies = S.strategies.filter(x => x.id !== b.dataset.del);
    store.set('strategies', S.strategies); renderStrategies(); refreshBotSelect();
  });
}
$('sSave').onclick = () => {
  const name = $('sName').value.trim(); if (!name) return;
  S.strategies.unshift({
    id: crypto.randomUUID(), name, symbol: $('sSymbol').value,
    strategyId: $('sRule').value, side: $('sSide').value,
    stake: Number($('sStake').value), maxTrades: Number($('sMax').value)
  });
  store.set('strategies', S.strategies); $('sName').value = '';
  renderStrategies(); refreshBotSelect();
};
function refreshBotSelect() {
  $('botStrategy').innerHTML = S.strategies.length ? S.strategies.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') : '<option value="">No saved strategies</option>';
}
$('botGen').onclick = async () => {
  const s = S.strategies.find(x => x.id === $('botStrategy').value);
  if (!s) { $('botOut').textContent = 'Save a strategy first.'; return; }
  try {
    const d = await api('/api/bot', { method: 'POST', body: { strategy: s, settings: S.settings } });
    const safe = s.name.replace(/[^a-z0-9_-]+/gi, '_');
    $('botOut').innerHTML = `<p class="tiny">${esc(d.note)}</p><button class="btn ghost" id="dlCfg">Download parameters.json</button>${d.xml ? ' <button class="btn" id="dlXml">Download bot.xml</button>' : ''}<pre class="pre">${esc(JSON.stringify(d.config, null, 2))}</pre>`;
    $('dlCfg').onclick = () => download(safe + '.parameters.json', JSON.stringify(d.config, null, 2), 'application/json');
    if (d.xml) $('dlXml').onclick = () => download(safe + '.xml', d.xml, 'application/xml');
  } catch (e) { $('botOut').textContent = e.message; }
};

/* ---------------- bots (run in this tab) ---------------- */
function fx(xml, name) {
  const m = xml.match(new RegExp(`<field name="${name}">([^<]*)<\\/field>`));
  return m ? m[1].trim() : null;
}
function parseBotXml(text) {
  if (typeof text !== 'string' || !text.includes('<xml')) throw new Error('That is not Deriv Bot XML.');
  const symbol = fx(text, 'SYMBOL_LIST') || '1HZ100V';
  const markets = (S.config && S.config.markets) || [];
  if (!markets.some(m => m.symbol === symbol)) throw new Error('Unsupported market in XML: ' + symbol);
  const cat = fx(text, 'TRADETYPECAT_LIST') || 'digits';
  const type = fx(text, 'TRADETYPE_LIST') || 'evenodd';
  const purchases = [...text.matchAll(/<field name="PURCHASE_LIST">([^<]+)<\/field>/g)].map(m => m[1]);
  const stakeM = text.match(/<value name="AMOUNT">[\s\S]*?<field name="NUM">([^<]+)<\/field>/);
  const stake = stakeM ? Number(stakeM[1]) : 1;
  const runsM = text.match(/<block[^>]*id="b50"[^>]*>[\s\S]*?<field name="NUM">([^<]+)<\/field>/);
  const maxM = text.match(/<block[^>]*id="b36"[^>]*>[\s\S]*?<field name="NUM">([^<]+)<\/field>/);
  const TX = { DIGITEVEN: 'EVEN', DIGITODD: 'ODD', CALL: 'RISE', PUT: 'FALL', DIGITOVER: 'OVER', DIGITUNDER: 'UNDER', DIGITMATCH: 'MATCHES', DIGITDIFF: 'DIFFERS' };
  let strategyId, group, side = TX[purchases[0]] || 'EVEN';
  if (cat === 'digits' && /evenodd/i.test(type)) { group = 'eo'; strategyId = /same/i.test(text) ? 'eo_fol' : 'eo_rev'; }
  else if (/rise|fall/i.test(type)) { group = 'rf'; strategyId = 'rf_fol'; side = 'RISE'; }
  else if (/over|under/i.test(type)) { group = 'ou'; strategyId = side === 'UNDER' ? 'ou_under' : 'ou_over'; }
  else if (/match|diff/i.test(type)) { group = 'md'; strategyId = side === 'MATCHES' ? 'md_match' : 'md_diff'; }
  else throw new Error('Unsupported trade type in XML: ' + cat + ' / ' + type);
  return {
    id: crypto.randomUUID(), name: 'Imported ' + (Engine.GROUPS[group] || group) + ' bot',
    symbol, strategyId, group, side, stake,
    maxTrades: maxM ? Number(maxM[1]) : 10,
    runs: runsM ? Number(runsM[1]) : 3,
    origin: 'xml'
  };
}
function saveBots() { store.set('bots', S.bots); }
function botById(id) { return S.bots.find(b => b.id === id); }
function selectedBot() { return botById($('botList').querySelector('.bot-item.active')?.dataset.id); }

function renderBots() {
  $('botList').innerHTML = S.bots.length ? S.bots.map(b => `<button class="bot-item ${B.running && B.id === b.id ? 'active' : ''}" data-id="${esc(b.id)}"><b>${esc(b.name)}</b><span>${esc(b.symbol)} · ${esc(b.strategyId)} · ${esc(b.side)}</span></button>`).join('') : '<p class="tiny">No bots yet. Create one from a strategy or import XML.</p>';
  $('botList').querySelectorAll('.bot-item').forEach(el => el.onclick = () => {
    document.querySelectorAll('.bot-item').forEach(x => x.classList.toggle('active', x === el));
    renderBotBlocks();
  });
  const b = selectedBot() || S.bots[0];
  if (b) {
    const el = $('botList').querySelector(`[data-id="${b.id}"]`);
    if (el) el.classList.add('active');
    $('botStake').value = b.stake;
    $('botMax').value = b.maxTrades;
  }
  renderBotBlocks(); renderBotStats(); renderBotLog();
}
function renderBotBlocks() {
  const b = selectedBot() || S.bots[0];
  if (!b) { $('botBlocks').innerHTML = '<p class="tiny">No bot selected.</p>'; return; }
  const rule = RULES.find(r => r[0] === b.strategyId);
  $('botBlocks').innerHTML = `
    <div class="blk"><small>Market</small><b>${esc(b.symbol)}</b></div>
    <div class="blk"><small>Entry rule</small><b>${esc(rule ? rule[1] : b.strategyId)}</b></div>
    <div class="blk"><small>Contract</small><b>${esc(b.side)} · 1 tick</b></div>
    <div class="blk"><small>Run length</small><b>${esc(b.runs)} ticks</b></div>
    <div class="blk"><small>Risk</small><b>${esc($('botStake').value)} stake · max ${esc($('botMax').value)} trades</b></div>`;
}
function renderBotStats() {
  const net = B.payout - B.stake;
  $('botStats').innerHTML = `<div><small>Trades</small><b>${B.trades}</b></div><div><small>Wins / losses</small><b>${B.wins} / ${B.losses}</b></div><div><small>Stake</small><b>${B.stake.toFixed(2)}</b></div><div><small>Net</small><b class="${net >= 0 ? 'good' : 'bad'}">${net.toFixed(2)}</b></div>`;
}
function botLog(level, msg) {
  B.log.unshift({ ts: Date.now(), level, msg });
  B.log = B.log.slice(0, 150);
  renderBotLog();
}
function renderBotLog() {
  $('botLog').innerHTML = B.log.length ? B.log.map(l => `<div><time>${new Date(l.ts).toLocaleTimeString()}</time><span class="${l.level === 'error' ? 'bad' : l.level === 'good' ? 'good' : ''}">${esc(l.msg)}</span></div>`).join('') : '<p class="tiny">No activity yet.</p>';
}
function startBot() {
  const b = selectedBot() || S.bots[0];
  if (!b) { $('botMsg').textContent = 'Create or import a bot first.'; return; }
  if (!$('botEnable').checked) { $('botMsg').textContent = 'Tick the auto-trading confirmation first.'; return; }
  const mode = $('botMode').value;
  if (mode === 'real' && S.config && !S.config.allowReal) { $('botMsg').textContent = 'Real mode is disabled in the backend.'; return; }
  if (B.running) { $('botMsg').textContent = 'A bot is already running.'; return; }
  b.stake = Number($('botStake').value) || b.stake;
  b.maxTrades = Math.max(1, Number($('botMax').value) || b.maxTrades);
  saveBots();
  B.id = b.id; B.running = true; B.placing = false;
  B.lastPick = null; B.lastTradeAt = 0; B.trades = 0; B.wins = 0; B.losses = 0; B.stake = 0; B.payout = 0; B.log = [];
  B.mode = mode;
  $('botRun').disabled = true; $('botStop').disabled = false;
  $('botMsg').textContent = 'Running. Close this tab or press Stop to end.';
  botLog('info', `${mode.toUpperCase()} bot started · ${b.symbol} · ${b.strategyId}`);
  if (S.symbol !== b.symbol) { S.symbol = b.symbol; $('sym').value = b.symbol; S.prices = []; connectFeed(); }
  renderBots();
}
function stopBot() {
  if (!B.running) return;
  botLog('info', 'Bot stopped.');
  B.running = false; B.lastPick = null;
  $('botRun').disabled = false; $('botStop').disabled = true;
  $('botMsg').textContent = 'Bot stopped.';
  renderBots();
}
async function botTick() {
  if (B.placing || B.trades >= (botById(B.id)?.maxTrades || 6)) {
    if (B.trades >= (botById(B.id)?.maxTrades || 6)) { botLog('info', 'Run limit reached — stopping.'); stopBot(); }
    return;
  }
  if (S.prices.length < 30) return;
  const b = botById(B.id); if (!b) { stopBot(); return; }
  const N = Math.min(+$('win').value, S.prices.length - 2);
  const r = Engine.scan(S.prices, S.pip, N, b.runs || 3);
  const pick = r.live[b.strategyId];
  if (!pick) { B.lastPick = null; return; }
  if (pick === B.lastPick) return;
  B.lastPick = pick;
  if (Date.now() - B.lastTradeAt < 3000) return;
  const p = Engine.parsePick(pick);
  const need = p.side === 'OVER' || p.side === 'UNDER' || p.side === 'MATCHES' || p.side === 'DIFFERS';
  B.placing = true;
  botLog('info', `Entry ${pick} — placing ${B.mode} order`);
  try {
    const d = await api('/api/trade', { method: 'POST', body: {
      mode: B.mode, symbol: b.symbol, side: p.side,
      amount: Number($('botStake').value) || b.stake,
      barrier: (p.side === 'OVER' || p.side === 'UNDER') ? p.value : null,
      prediction: (p.side === 'MATCHES' || p.side === 'DIFFERS') ? p.value : null,
      confirm: true
    } });
    B.trades++; B.lastTradeAt = Date.now();
    B.stake += Number(d.trade.amount);
    const payout = Number(d.trade.payout) || 0;
    B.payout += payout;
    if (payout > Number(d.trade.amount)) B.wins++; else B.losses++;
    S.trades.unshift(d.trade); S.trades = S.trades.slice(0, 300); store.set('trades', S.trades);
    renderReports();
    botLog('good', `Order ${d.trade.id} accepted`);
  } catch (e) { botLog('error', 'Order rejected: ' + e.message); }
  finally { B.placing = false; renderBotStats(); }
}

$('botRun').onclick = startBot;
$('botStop').onclick = stopBot;
$('botMode').onchange = () => { $('tMode').textContent = $('botMode').value === 'real' ? 'Real' : 'Demo'; };
$('botFromStrategy').onclick = () => {
  const s = S.strategies.find(x => x.id === $('botStrategy').value) || S.strategies[0];
  if (!s) { $('botMsg').textContent = 'Save a strategy in the Strategies tab first.'; return; }
  const rule = RULES.find(r => r[0] === s.strategyId);
  const b = {
    id: crypto.randomUUID(), name: s.name + ' bot', symbol: s.symbol,
    strategyId: s.strategyId, group: (rule && rule[0].slice(0, 2)) || 'eo', side: s.side,
    stake: s.stake, maxTrades: s.maxTrades || 6, runs: 3, origin: 'strategy'
  };
  S.bots.unshift(b); saveBots(); renderBots();
  $('botMsg').textContent = 'Bot created from strategy.';
};
$('botImportBtn').onclick = () => $('botFile').click();
$('botFile').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  const text = await file.text();
  try {
    let bot;
    if (file.name.toLowerCase().endsWith('.json')) {
      const c = JSON.parse(text);
      bot = { id: crypto.randomUUID(), name: c.name || 'Imported bot', symbol: c.symbol, strategyId: c.strategyId,
        side: c.side || 'EVEN', group: c.group || 'eo', stake: Number(c.stake) || 1,
        maxTrades: Number(c.maxTrades) || 10, runs: Number(c.runs) || 3, origin: 'json' };
    } else bot = parseBotXml(text);
    S.bots.unshift(bot); saveBots(); renderBots();
    $('botMsg').textContent = 'Imported ' + bot.name + '.';
  } catch (err) { $('botMsg').textContent = err.message; }
  e.target.value = '';
};

/* ---------------- scan all ---------------- */
$('scanAll').onclick = async () => {
  const out = $('scanResults');
  const markets = (S.config && S.config.markets) || [];
  const results = [], failed = [];
  for (let i = 0; i < markets.length; i++) {
    const m = markets[i];
    out.textContent = `Scanning ${i + 1} of ${markets.length} — ${m.name}…`;
    // The market already open in this tab has fresh ticks locally; no server call needed.
    if (m.symbol === S.symbol && S.prices.length >= 30) {
      const N = Math.min(+$('win').value, S.prices.length - 2), conf = +$('conf').value;
      const sig = Engine.bestSignal(S.prices, S.pip, N, conf, S.settings, S.symbol);
      if (sig) results.push(sig);
    } else {
      let done = false;
      for (let attempt = 0; attempt < 2 && !done; attempt++) {
        try {
          const d = await api('/api/analyze', { method: 'POST', body: {
            symbol: m.symbol, window: +$('win').value, runs: +$('conf').value, settings: S.settings
          } });
          if (d.signal) results.push(d.signal);
          done = true;
        } catch (e) {
          if (attempt === 1) failed.push(m.symbol + ': ' + e.message);
          else await new Promise(r => setTimeout(r, 600));
        }
      }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  const sigs = results.sort((a, b) => b.ev - a.ev);
  const table = sigs.length ? `<div class="scroll"><table><thead><tr><th>Market</th><th>Entry</th><th>Rule</th><th>Entries</th><th>Edge</th><th>EV</th><th>Confidence</th></tr></thead><tbody>${sigs.map(s => `<tr><td>${esc(s.symbol)}</td><td>${esc(s.pick)}</td><td>${esc(s.strategyName)}</td><td>${s.n}</td><td class="${s.edge > 0 ? 'good' : 'bad'}">${s.edge > 0 ? '+' : ''}${s.edge.toFixed(1)}</td><td class="${s.ev > 0 ? 'good' : 'bad'}">${pct(s.ev)}</td><td>${s.confidence}</td></tr>`).join('')}</tbody></table></div>` : '<p class="tiny">No market currently has an entry that clears your filters.</p>';
  out.innerHTML = table + (failed.length ? `<p class="tiny bad">Feed unavailable for: ${esc(failed.join(', '))}. Try again in a moment.</p>` : '');
};

/* ---------------- settings / account ---------------- */
function loadSettingsForm() {
  $('fN').value = S.settings.minN; $('fZ').value = S.settings.minZ;
  $('fE').value = S.settings.minEdge; $('fK').value = S.settings.k;
  $('fW').checked = !!S.settings.wf;
  document.querySelectorAll('.pay').forEach(i => i.value = S.settings.pays[i.dataset.pay]);
}
$('fSave').onclick = () => {
  const pays = {}; document.querySelectorAll('.pay').forEach(i => pays[i.dataset.pay] = Number(i.value));
  S.settings = { ...S.settings, minN: Number($('fN').value), minZ: Number($('fZ').value),
    minEdge: Number($('fE').value), k: Number($('fK').value), wf: $('fW').checked, pays };
  store.set('settings', S.settings);
  $('fSave').textContent = 'Saved ✓'; setTimeout(() => $('fSave').textContent = 'Save settings', 1200);
  analyse(true);
};
async function loadAccount() {
  try {
    const d = await api('/api/account?mode=' + S.mode);
    const a = d.account;
    $('aMode').textContent = S.mode === 'real' ? 'Real' : 'Demo';
    $('aLogin').textContent = a ? a.loginid : (d.configured ? 'not authorised' : 'not configured');
    $('aCurrency').textContent = a ? a.currency : '—';
    $('aBalance').textContent = a ? `${a.currency || ''} ${Number(a.balance).toFixed(2)}` : '—';
    $('balance').textContent = a ? `${a.currency || ''} ${Number(a.balance).toFixed(2)}` : '—';
    $('balanceLabel').textContent = S.mode.toUpperCase() + ' BALANCE';
    $('aNote').textContent = d.configured ? 'Backend token is configured. No token is sent to this browser.' : 'Set DERIV_DEMO_TOKEN / DERIV_REAL_TOKEN in your backend environment, then refresh.';
  } catch (e) { $('aNote').textContent = e.message; }
}
document.querySelectorAll('.mode-btn').forEach(b => b.onclick = () => {
  if (b.dataset.mode === 'real' && S.config && !S.config.allowReal) {
    $('tMsg').textContent = 'Real mode is disabled in the backend (ALLOW_REAL_TRADING=1).';
    return;
  }
  S.mode = b.dataset.mode;
  document.querySelectorAll('.mode-btn').forEach(x => x.classList.toggle('active', x === b));
  $('tMode').textContent = S.mode === 'real' ? 'Real' : 'Demo';
  loadAccount();
});

/* ---------------- boot ---------------- */
(async function init() {
  $('featureList').innerHTML = FEATURES.map(([name, purpose]) => `<div class="feature"><b>${esc(name)}</b><span>${esc(purpose)}</span></div>`).join('');
  $('sRule').innerHTML = RULES.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('');
  loadSettingsForm(); renderStrategies(); renderSignals(); renderReports(); renderBots(); refreshBotSelect();
  try {
    S.config = await api('/api/config');
    const opts = S.config.markets.map(m => `<option value="${esc(m.symbol)}" ${m.symbol === S.symbol ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
    $('sym').innerHTML = opts; $('sSymbol').innerHTML = opts; $('tSymbol').innerHTML = opts;
    renderMarkets(); loadAccount(); connectFeed();
  } catch (e) {
    $('feedPill').textContent = 'server unavailable';
    $('tMsg').textContent = e.message;
  }
  ['sym', 'win', 'conf'].forEach(id => $(id).onchange = () => {
    if (id === 'sym') { S.symbol = $(id).value; S.prices = []; S.signal = null; connectFeed(); }
    else analyse(true);
  });
})();
