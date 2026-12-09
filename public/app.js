'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const RULES = [
    ['eo_rev', 'Even/Odd — reverse after a run'],
    ['eo_fol', 'Even/Odd — follow the run'],
    ['eo_cold', 'Even/Odd — buy EVEN below 40% share'],
    ['rf_fol', 'Rise/Fall — follow the streak'],
    ['rf_rev', 'Rise/Fall — reverse the streak'],
    ['ou_over', 'Over — after low digits'],
    ['ou_under', 'Under — after high digits'],
    ['md_diff', 'Differs — cold digit'],
    ['md_match', 'Matches — hot digit']
  ];

  const DEFAULT_SETTINGS = {
    minN: 30, minZ: 1.0, minEdge: 0, k: 40, wf: true,
    maxLossStreak: 3, tiltCooldown: 60, sessionTp: 10, sessionSl: 10,
    pays: { eo: 1.90, rf: 1.90, ou: 1.35, md_diff: 1.06, md_match: 9.50 }
  };

  const PRESETS = [
    {
      id: 'eo_fib', name: 'Even/Odd — Fibonacci', market: '1HZ10V', rule: 'eo_rev', side: 'EVEN',
      stake: 1, duration: 1, money: 'fibonacci', maxLadder: 5, target: 5, stop: 15, maxTrades: 20,
      desc: 'Vol 10 (1s), 1 tick, EVEN after 3-run reversal. Fibonacci ladder capped at level 5. TP +5 / SL -15.'
    },
    {
      id: 'digit_analyzer', name: '100-Tick Digit Analyzer', market: '1HZ10V', rule: 'eo_cold', side: 'EVEN',
      stake: 1, duration: 1, money: 'fixed', maxLadder: 3, target: 5, stop: 15, maxTrades: 30,
      desc: 'Buys EVEN only when even digits drop below 40% of the last 100 ticks. Fixed stake.'
    },
    {
      id: 'rf5', name: 'Rise/Fall — 5-Tick Momentum', market: 'R_25', rule: 'rf_fol', side: 'RISE',
      stake: 1, duration: 5, money: 'fixed', maxLadder: 3, target: 2, stop: 10, maxTrades: 15,
      desc: 'Follows a 3-tick streak for 5 ticks on Vol 25. Fixed stake with strict session cap.'
    },
    {
      id: 'diff_anti', name: 'Digit Differs — Anti-MG', market: '1HZ10V', rule: 'md_diff', side: 'DIFFERS',
      stake: 1, duration: 1, money: 'anti', maxLadder: 3, target: 2, stop: 10, maxTrades: 40,
      desc: 'Cold-digit Differs (1 tick). Steps up after loss capped at level 3.'
    },
    {
      id: 'ou5', name: 'Over/Under — 5-Tick Swing', market: 'R_50', rule: 'ou_over', side: 'OVER',
      stake: 1, duration: 5, money: 'fixed', maxLadder: 3, target: 2, stop: 10, maxTrades: 15,
      desc: 'Market-calibrated Over barrier after two low digits, 5-tick duration.'
    }
  ];

  const FIB = [1, 1, 2, 3, 5, 8, 13];
  const store = {
    get(k, fb) { try { return JSON.parse(localStorage.getItem('dc_' + k)) ?? fb; } catch { return fb; } },
    set(k, v) { try { localStorage.setItem('dc_' + k, JSON.stringify(v)); } catch {} }
  };

  const savedSet = store.get('settings', {});
  const S = {
    symbol: '1HZ100V',
    mode: 'demo',
    prices: [],
    pip: 2,
    signal: null,
    near: [],
    profile: null,
    config: { appId: '1089', allowReal: false, maxStake: 5, markets: [], modes: { demo: false, real: false } },
    account: null,
    settings: { ...DEFAULT_SETTINGS, ...savedSet, pays: { ...DEFAULT_SETTINGS.pays, ...(savedSet.pays || {}) } },
    strategies: store.get('strategies', []),
    bots: store.get('bots', []),
    signals: store.get('signals', []),
    trades: store.get('trades', []),
    ws: null,
    lastCalc: 0,
    lastSignalKey: null,
    marketPrices: {},
    radarTop: null,
    entryMarkers: [],
    lossStreak: 0,
    tiltUntil: 0,
    sessionNet: 0,
    sessionWins: 0,
    sessionLosses: 0
  };

  const B = {
    id: null, running: false, placing: false, lastTradeAt: 0,
    trades: 0, wins: 0, losses: 0, net: 0,
    money: 'fixed', ladder: 0, maxLadder: 3, target: 5, stop: 10, duration: 1,
    log: []
  };

  /* ---------------- Utilities ---------------- */
  const PIN_KEY = 'dc_site_pin';
  function getPin() { try { return sessionStorage.getItem(PIN_KEY) || ''; } catch { return ''; } }
  function setPin(v) { try { if (v) sessionStorage.setItem(PIN_KEY, v); else sessionStorage.removeItem(PIN_KEY); } catch {} }

  function openPinModal(errMsg = '') {
    $('pinErr').textContent = errMsg;
    $('pinInput').value = '';
    $('pinModal').hidden = false;
    setTimeout(() => $('pinInput').focus(), 40);
  }

  $('pinCancelBtn').onclick = () => { $('pinModal').hidden = true; };
  $('lockBtn').onclick = () => {
    if (getPin()) {
      setPin('');
      $('balance').textContent = 'Locked';
      $('hubAcctBalance').textContent = 'Locked';
      $('hubAcctMeta').textContent = 'Click 🔒 to unlock with your SITE_PIN';
      toast('Desk Locked', 'Session PIN cleared.');
    } else {
      openPinModal();
    }
  };
  $('pinForm').onsubmit = async e => {
    e.preventDefault();
    const candidate = $('pinInput').value.trim();
    if (!candidate) return;
    setPin(candidate);
    $('pinErr').textContent = 'Checking PIN…';
    try {
      await api('/api/config?checkPin=1');
      $('pinModal').hidden = true;
      toast('Desk Unlocked', 'PIN accepted for this browser session.');
      loadAccount();
    } catch (err) {
      setPin('');
      $('pinErr').textContent = err.message || 'Incorrect PIN. Try again.';
    }
  };

  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const pin = getPin();
    if (pin) headers['X-Site-Pin'] = pin;
    const init = { ...opts, headers };
    if (opts.body && typeof opts.body !== 'string') {
      init.body = JSON.stringify(opts.body);
      init.headers['Content-Type'] = 'application/json';
    }
    const r = await fetch(path, init);
    let d;
    try { d = await r.json(); } catch { d = { error: 'Invalid server response' }; }
    if (r.status === 401 && d.pinRequired) {
      openPinModal('Enter your SITE_PIN to continue.');
      throw new Error(d.error || 'PIN required');
    }
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  function toast(title, msg, isErr = false) {
    const stack = $('toastStack');
    const div = document.createElement('div');
    div.className = `toast${isErr ? ' err' : ''}`;
    div.innerHTML = `<strong>${esc(title)}</strong><span>${esc(msg)}</span>`;
    stack.prepend(div);
    setTimeout(() => div.remove(), 4800);
  }

  function download(name, text, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function computeConfluence(sig, prof) {
    if (!sig) return 0;
    let score = 35;
    score += Math.min(25, Math.max(0, sig.z * 11));
    score += Math.min(20, Math.max(0, sig.ev * 250));
    if (sig.robust > 0) score += 12;
    if (prof) {
      const trending = prof.regime !== 'balanced / choppy';
      if (sig.group === 'rf' && trending) score += 8;
      if (sig.group !== 'rf' && !trending) score += 8;
    }
    return Math.max(0, Math.min(99, Math.round(score)));
  }

  /* ---------------- Navigation & Theme ---------------- */
  function switchView(viewName) {
    document.querySelectorAll('.nav-tab, .m-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.view === viewName)
    );
    document.querySelectorAll('.view').forEach(v =>
      v.classList.toggle('active', v.dataset.view === viewName)
    );
    if (viewName === 'bots') refreshBotSelect();
    if (viewName === 'analytics') renderAnalytics();
    if (viewName === 'signals') renderSignals();
    if (viewName === 'terminal') drawChart();
  }

  $('nav').addEventListener('click', e => {
    const b = e.target.closest('.nav-tab');
    if (b) switchView(b.dataset.view);
  });
  $('mobileNav').addEventListener('click', e => {
    const b = e.target.closest('.m-tab');
    if (b) switchView(b.dataset.view);
  });
  $('brandHome').onclick = () => switchView('hub');
  document.addEventListener('click', e => {
    const j = e.target.closest('[data-jump]');
    if (j) switchView(j.dataset.jump);
  });

  $('themeBtn').onclick = () => {
    const isLight = document.documentElement.dataset.theme === 'light';
    document.documentElement.dataset.theme = isLight ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', isLight);
    drawChart();
  };

  /* ---------------- Mode & Account ---------------- */
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      if (m === 'real' && !S.config.allowReal) {
        toast('Real Mode Locked', 'Set ALLOW_REAL_TRADING=1 in backend .env to enable Real orders.', true);
        return;
      }
      S.mode = m;
      document.querySelectorAll('.mode-btn').forEach(x => x.classList.toggle('active', x.dataset.mode === m));
      $('balanceLabel').textContent = m === 'real' ? 'REAL BALANCE' : 'DEMO BALANCE';
      $('tMode').textContent = m === 'real' ? 'Real' : 'Demo';
      $('ticketModePill').textContent = m.toUpperCase();
      $('ticketModePill').className = `pill ${m === 'real' ? 'bad' : 'ok'}`;
      loadAccount();
    });
  });

  async function loadConfig() {
    try {
      S.config = await api('/api/config');
      $('aCap').textContent = `$${Number(S.config.maxStake).toFixed(2)}`;
      if (!S.config.modes.demo && S.config.modes.real && S.config.allowReal) {
        S.mode = 'real';
        document.querySelectorAll('.mode-btn').forEach(x => x.classList.toggle('active', x.dataset.mode === 'real'));
        $('balanceLabel').textContent = 'REAL BALANCE';
        $('tMode').textContent = 'Real';
        $('ticketModePill').textContent = 'REAL';
        $('ticketModePill').className = 'pill bad';
      }
      if (S.config.pinRequired) {
        $('lockBtn').hidden = false;
        if (!getPin()) openPinModal();
      }
      populateMarketSelects();
      renderMarketsGrid();
      if (!S.config.pinRequired || getPin()) await loadAccount();
    } catch (e) {
      toast('Backend Offline', e.message, true);
    }
  }

  async function loadAccount() {
    $('balance').textContent = '…';
    try {
      const data = await api(`/api/account?mode=${S.mode}`);
      if (data.connected && data.account) {
        S.account = data.account;
        const balText = `${Number(data.account.balance).toFixed(2)} ${data.account.currency}`;
        $('balance').textContent = balText;
        $('hubAcctBalance').textContent = balText;
        $('hubAcctMeta').textContent = `${data.account.loginid} · ${data.account.is_virtual ? 'Demo Account' : 'Real Account'}`;
        $('aLogin').textContent = data.account.loginid;
        $('aCurrency').textContent = data.account.currency;
        $('aNote').textContent = `Connected via backend ${S.mode.toUpperCase()} token.`;
      } else {
        S.account = null;
        $('balance').textContent = 'Not set';
        $('hubAcctBalance').textContent = 'Unlinked';
        $('hubAcctMeta').textContent = data.error || `No ${S.mode} token configured in .env`;
        $('aLogin').textContent = '—';
        $('aCurrency').textContent = 'USD';
        $('aNote').textContent = data.error || `Configure DERIV_${S.mode.toUpperCase()}_TOKEN in backend .env.`;
      }
    } catch (e) {
      $('balance').textContent = 'Error';
      $('hubAcctBalance').textContent = 'Error';
      $('hubAcctMeta').textContent = e.message;
      $('aNote').textContent = e.message;
    }
  }

  function populateMarketSelects() {
    const markets = S.config.markets.length
      ? S.config.markets
      : [['1HZ100V', 'Volatility 100 (1s)'], ['R_100', 'Volatility 100'], ['R_75', 'Volatility 75'], ['R_50', 'Volatility 50'], ['R_25', 'Volatility 25'], ['R_10', 'Volatility 10']].map(([symbol, name]) => ({ symbol, name }));
    const opts = markets.map(m => `<option value="${esc(m.symbol)}">${esc(m.name)} (${esc(m.symbol)})</option>`).join('');
    ['sym', 'tSymbol', 'sSymbol'].forEach(id => {
      const sel = $(id);
      if (sel) { sel.innerHTML = opts; sel.value = S.symbol; }
    });
    const ruleSel = $('sRule');
    if (ruleSel) ruleSel.innerHTML = RULES.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  }

  function renderMarketsGrid() {
    const grid = $('marketGrid');
    if (!grid) return;
    grid.innerHTML = S.config.markets.map(m => {
      const px = S.marketPrices[m.symbol];
      return `
        <div class="market-card${m.symbol === S.symbol ? ' active' : ''}" data-sym="${esc(m.symbol)}">
          <span class="m-sym">${esc(m.symbol)}</span>
          <strong class="m-name">${esc(m.name)}</strong>
          <span class="m-px">${px != null ? px : 'Click to watch'}</span>
        </div>`;
    }).join('');
  }

  $('marketGrid').addEventListener('click', e => {
    const card = e.target.closest('.market-card');
    if (!card) return;
    selectMarket(card.dataset.sym);
    switchView('terminal');
  });

  function selectMarket(sym) {
    if (!sym) return;
    S.symbol = sym;
    S.prices = [];
    S.entryMarkers = [];
    ['sym', 'tSymbol'].forEach(id => { if ($(id)) $(id).value = sym; });
    const found = S.config.markets.find(m => m.symbol === sym);
    $('chartTitle').textContent = found ? `${found.name} (${sym})` : sym;
    renderMarketsGrid();
    subscribeTicks();
  }

  $('sym').onchange = e => selectMarket(e.target.value);
  $('tSymbol').onchange = e => selectMarket(e.target.value);
  $('win').onchange = () => recalc(true);
  $('conf').onchange = () => recalc(true);

  /* ---------------- Public Tick WebSocket ---------------- */
  function setFeedStatus(state, text) {
    $('topFeedDot').className = `status-dot ${state}`;
    $('topFeedText').textContent = text;
  }

  function connectFeed() {
    if (S.ws) { S.ws.onclose = null; try { S.ws.close(); } catch {} }
    setFeedStatus('', 'Connecting…');
    const url = `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(S.config.appId || '1089')}`;
    const ws = new WebSocket(url);
    S.ws = ws;

    ws.onopen = () => {
      setFeedStatus('live', `Live · ${S.symbol}`);
      subscribeTicks();
    };

    ws.onmessage = evt => {
      let m;
      try { m = JSON.parse(evt.data); } catch { return; }
      if (m.error) { setFeedStatus('err', m.error.message); return; }

      if (m.msg_type === 'history' && m.history) {
        S.pip = m.pip_size ?? 2;
        S.prices = m.history.prices.map(Number);
        if (S.prices.length) S.marketPrices[S.symbol] = S.prices[S.prices.length - 1].toFixed(S.pip);
        recalc(true);
      } else if (m.msg_type === 'tick' && m.tick && m.tick.symbol === S.symbol) {
        const p = Number(m.tick.quote);
        if (!isFinite(p)) return;
        if (m.tick.pip_size != null) S.pip = m.tick.pip_size;
        S.prices.push(p);
        if (S.prices.length > 1000) S.prices.shift();
        S.marketPrices[S.symbol] = p.toFixed(S.pip);
        updateSpotHeader(p);
        recalc(false);
        maybeRunBotTick();
      }
    };

    ws.onerror = () => setFeedStatus('err', 'Feed error');
    ws.onclose = () => {
      setFeedStatus('', 'Reconnecting…');
      setTimeout(connectFeed, 2500);
    };
  }

  function subscribeTicks() {
    if (!S.ws || S.ws.readyState !== 1) return;
    setFeedStatus('live', `Live · ${S.symbol}`);
    S.ws.send(JSON.stringify({ forget_all: 'ticks' }));
    S.ws.send(JSON.stringify({
      ticks_history: S.symbol,
      end: 'latest',
      count: 300,
      style: 'ticks',
      subscribe: 1
    }));
  }

  function updateSpotHeader(p) {
    const prev = S.prices.length > 1 ? S.prices[S.prices.length - 2] : p;
    const diff = p - prev;
    $('px').textContent = p.toFixed(S.pip);
    const chgEl = $('chg');
    chgEl.textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(S.pip)}`;
    chgEl.className = `spot-chg mono ${diff >= 0 ? 'pos' : 'neg'}`;
    $('tickCount').textContent = `${S.prices.length} ticks`;
  }

  /* ---------------- Quant Analysis & Rendering ---------------- */
  function recalc(force) {
    const now = Date.now();
    if (!force && now - S.lastCalc < 250) return;
    S.lastCalc = now;
    if (!S.prices.length) return;

    updateSpotHeader(S.prices[S.prices.length - 1]);
    drawChart();

    const N = Number($('win').value) || 100;
    const conf = Number($('conf').value) || 3;
    const E = window.Engine;
    if (!E || S.prices.length < 25) return;

    S.profile = E.profile(S.prices, S.pip, N);
    S.signal = E.bestSignal(S.prices, S.pip, N, conf, S.settings, S.symbol);
    S.near = E.nearSignals(S.prices, S.pip, N, conf, S.settings, S.symbol, 3);

    renderProfile();
    renderDecision();
    renderDigitsAndTape(N);

    if (S.signal) {
      const key = `${S.signal.symbol}:${S.signal.strategyId}:${S.signal.pick}`;
      if (key !== S.lastSignalKey) {
        S.lastSignalKey = key;
        const score = computeConfluence(S.signal, S.profile);
        S.signals.unshift({ ...S.signal, score });
        if (S.signals.length > 100) S.signals.pop();
        store.set('signals', S.signals);
      }
    }
  }

  function renderProfile() {
    const p = S.profile;
    if (!p) return;
    $('regimePill').textContent = p.regime;
    $('regimePill').className = `pill ${p.regime === 'balanced / choppy' ? 'warn' : 'ok'}`;
    $('volPill').textContent = `Avg Δ ${p.avgMove.toFixed(S.pip + 1)}`;
    $('profileSample').textContent = `${p.sample} ticks`;
    $('profile').innerHTML = `
      <div class="metrics-row">
        <div><small>REGIME</small><strong>${esc(p.regime)}</strong></div>
        <div><small>HOT DIGIT</small><strong class="neg">${p.hotDigit} (${p.hotPct.toFixed(1)}%)</strong></div>
        <div><small>COLD DIGIT</small><strong class="pos">${p.coldDigit} (${p.coldPct.toFixed(1)}%)</strong></div>
        <div><small>OU BARRIERS</small><strong>&gt;${p.overBarrier} / &lt;${p.underBarrier}</strong></div>
      </div>
      <p class="tiny">Calibration adapts to this market's recent digit distribution. Past ticks only — not a forecast.</p>`;
  }

  function renderDecision() {
    const box = $('decision');
    const sig = S.signal;
    if (sig) {
      const score = computeConfluence(sig, S.profile);
      box.innerHTML = `
        <div class="decision-head">
          <div>
            <span class="kicker">ACTIVE ENTRY SIGNAL</span>
            <div class="decision-pick pos">${esc(sig.pick)}</div>
          </div>
          <span class="pill ok">Score ${score}/100</span>
        </div>
        <div class="score-bar-wrap">
          <div class="score-bar"><div class="score-fill" style="width:${score}%"></div></div>
        </div>
        <p class="tiny">${esc(sig.strategyName)} — ${esc(sig.rule)}</p>
        <div class="metrics-row">
          <div><small>ADJ WIN</small><strong>${(sig.adj * 100).toFixed(1)}%</strong></div>
          <div><small>EDGE</small><strong class="pos">+${sig.edge.toFixed(1)}%</strong></div>
          <div><small>Z-SCORE</small><strong>${sig.z.toFixed(2)}</strong></div>
          <div><small>EV</small><strong class="${sig.ev >= 0 ? 'pos' : 'neg'}">${(sig.ev * 100).toFixed(1)}%</strong></div>
        </div>
        <button class="btn primary wide sm" id="loadSignalIntoTicket">Load "${esc(sig.pick)}" into Ticket</button>`;
      $('loadSignalIntoTicket').onclick = () => applySignalToTicket(sig);
    } else {
      const near = S.near[0];
      box.innerHTML = `
        <div class="decision-head">
          <div>
            <span class="kicker">DISCIPLINE FILTER</span>
            <div class="decision-pick muted">NO TRADE</div>
          </div>
          <span class="pill warn">Waiting</span>
        </div>
        <p class="muted" style="margin-bottom:8px;">No rule currently meets your Min N (${S.settings.minN}), Min Z (${S.settings.minZ}), and Walk-Forward filters.</p>
        ${near ? `<p class="tiny">Closest active rule: <strong>${esc(near.pick)}</strong> (${esc(near.strategyName)}, z=${near.z.toFixed(2)}, EV ${(near.ev * 100).toFixed(1)}%)</p>` : ''}`;
    }
  }

  function renderDigitsAndTape(N) {
    const E = window.Engine;
    const ds = S.prices.map(p => E.digitOf(p, S.pip));
    const slice = ds.slice(-Math.min(N, ds.length));
    const cnt = Array(10).fill(0);
    let even = 0;
    slice.forEach(d => { cnt[d]++; if (d % 2 === 0) even++; });
    const total = slice.length || 1;
    const maxC = Math.max(...cnt);
    const minC = Math.min(...cnt);
    const latest = ds[ds.length - 1];

    $('circles').innerHTML = cnt.map((c, d) => {
      const pctVal = (100 * c / total).toFixed(1);
      const cls = [
        'ring',
        d % 2 === 0 ? 'even' : 'odd',
        c === maxC ? 'hot' : '',
        c === minC ? 'cold' : '',
        d === latest ? 'current' : ''
      ].filter(Boolean).join(' ');
      return `<div class="${cls}"><div class="ring-circle">${d}</div><small>${pctVal}%</small></div>`;
    }).join('');

    const evenPct = ((100 * even) / total).toFixed(1);
    $('paritySplit').textContent = `Even ${evenPct}% · Odd ${(100 - Number(evenPct)).toFixed(1)}%`;

    const last30 = ds.slice(-30);
    $('tape').innerHTML = last30.map((d, idx) =>
      `<span class="t-chip ${d % 2 === 0 ? 'even' : 'odd'}${idx === last30.length - 1 ? ' latest' : ''}">${d}</span>`
    ).join('');
  }

  /* ---------------- DTrader Live Canvas Chart ---------------- */
  function drawChart() {
    const canvas = $('tickChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pts = S.prices.slice(-65);
    if (pts.length < 2) return;

    const minP = Math.min(...pts);
    const maxP = Math.max(...pts);
    const padX = 16;
    const padY = 22;
    const range = maxP - minP || Math.pow(10, -S.pip);

    const gx = i => padX + (i / (pts.length - 1)) * (w - padX * 2 - 58);
    const gy = v => h - padY - ((v - minP) / range) * (h - padY * 2);

    const isLight = document.documentElement.dataset.theme === 'light';
    ctx.strokeStyle = isLight ? '#E3E2E7' : '#1F1F24';
    ctx.lineWidth = 1;
    for (let g = 0; g < 4; g++) {
      const y = padY + (g / 3) * (h - padY * 2);
      ctx.beginPath(); ctx.moveTo(padX, y); ctx.lineTo(w - 58, y); ctx.stroke();
    }

    // Area gradient under spot line
    const grad = ctx.createLinearGradient(0, padY, 0, h - padY);
    grad.addColorStop(0, 'rgba(225, 29, 72, 0.22)');
    grad.addColorStop(1, 'rgba(225, 29, 72, 0.0)');
    ctx.beginPath();
    pts.forEach((v, i) => (i === 0 ? ctx.moveTo(gx(i), gy(v)) : ctx.lineTo(gx(i), gy(v))));
    ctx.lineTo(gx(pts.length - 1), h - padY);
    ctx.lineTo(gx(0), h - padY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Spot line
    ctx.strokeStyle = isLight ? '#1A1B20' : '#E3E2E7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((v, i) => (i === 0 ? ctx.moveTo(gx(i), gy(v)) : ctx.lineTo(gx(i), gy(v))));
    ctx.stroke();

    // MA overlays (5 & 15)
    drawMA(ctx, pts, 5, '#25B488', gx, gy);
    drawMA(ctx, pts, 15, '#F59E0B', gx, gy);

    // Current Spot Dashed Horizontal Line + Price Pill
    const lastV = pts[pts.length - 1];
    const lastY = gy(lastV);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#E11D48';
    ctx.beginPath(); ctx.moveTo(padX, lastY); ctx.lineTo(w - 58, lastY); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#E11D48';
    ctx.fillRect(w - 56, lastY - 9, 54, 18);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 10px "Fira Code", monospace';
    ctx.fillText(lastV.toFixed(S.pip), w - 53, lastY + 3);
  }

  function drawMA(ctx, pts, period, color, gx, gy) {
    if (pts.length < period) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    for (let i = period - 1; i < pts.length; i++) {
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += pts[j];
      const x = gx(i), y = gy(sum / period);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  /* ---------------- Cross-Market Scanner & Auto-Radar ---------------- */
  async function runCrossMarketScan() {
    $('scanStatusPill').textContent = 'Scanning…';
    $('scanResults').innerHTML = '<span class="muted">Fetching live ticks across all 10 synthetic indices…</span>';
    $('radarTitle').textContent = 'Scanning all 10 markets…';
    const N = Number($('win').value) || 100;
    const conf = Number($('conf').value) || 3;

    const results = [];
    for (const m of S.config.markets) {
      try {
        const res = await api(`/api/analyze?symbol=${encodeURIComponent(m.symbol)}&window=${N}&conf=${conf}`);
        if (res.price != null) S.marketPrices[m.symbol] = Number(res.price).toFixed(res.pip || 2);
        if (res.signal) {
          const score = computeConfluence(res.signal, res.profile);
          results.push({ ...res.signal, score, marketName: m.name });
        }
      } catch {}
    }

    renderMarketsGrid();
    results.sort((a, b) => (b.score + b.ev * 100) - (a.score + a.ev * 100));
    $('scanStatusPill').textContent = `${results.length} live`;

    if (results.length) {
      const top = results[0];
      S.radarTop = top;
      $('radarTitle').textContent = `${top.marketName} (${top.symbol}) → ${top.pick}`;
      $('radarDesc').textContent = `${top.strategyName} · Adj Win ${(top.adj * 100).toFixed(1)}% · z=${top.z.toFixed(2)} · EV ${(top.ev * 100).toFixed(1)}%`;
      $('radarScore').textContent = `${top.score}/100`;
      $('radarJumpBtn').disabled = false;

      $('scanResults').innerHTML = `
        <table>
          <thead><tr><th>Market</th><th>Signal</th><th>Rule</th><th>Score</th><th>Adj Win</th><th>EV</th><th></th></tr></thead>
          <tbody>
            ${results.map((r, i) => `
              <tr>
                <td><strong>${esc(r.symbol)}</strong></td>
                <td class="pos mono"><strong>${esc(r.pick)}</strong></td>
                <td>${esc(r.strategyName)}</td>
                <td class="mono">${r.score}/100</td>
                <td class="mono">${(r.adj * 100).toFixed(1)}%</td>
                <td class="mono ${r.ev >= 0 ? 'pos' : 'neg'}">${(r.ev * 100).toFixed(1)}%</td>
                <td><button class="btn sm primary" data-open-scan="${i}">Open</button></td>
              </tr>`).join('')}
          </tbody>
        </table>`;
      $('scanResults').querySelectorAll('[data-open-scan]').forEach(btn => {
        btn.onclick = () => {
          const item = results[Number(btn.dataset.openScan)];
          selectMarket(item.symbol);
          applySignalToTicket(item);
          switchView('terminal');
        };
      });
    } else {
      S.radarTop = null;
      $('radarTitle').textContent = 'No qualified setups firing right now';
      $('radarDesc').textContent = 'All 10 markets scanned. Discipline filter recommends waiting for a cleaner statistical deviation.';
      $('radarScore').textContent = '—';
      $('radarJumpBtn').disabled = true;
      $('scanResults').innerHTML = '<span class="muted">No rules currently pass all statistical filters across the 10 markets.</span>';
    }
  }

  $('hubScanBtn').onclick = runCrossMarketScan;
  $('scanAllMarketsBtn').onclick = runCrossMarketScan;
  $('scanFromTerminal').onclick = () => { switchView('markets'); runCrossMarketScan(); };
  $('radarJumpBtn').onclick = () => {
    if (!S.radarTop) return;
    selectMarket(S.radarTop.symbol);
    applySignalToTicket(S.radarTop);
    switchView('terminal');
  };

  /* ---------------- DTrader Contract Ticket & Tilt Guard ---------------- */
  const CAT_SIDES = {
    eo: ['EVEN', 'ODD'],
    rf: ['RISE', 'FALL'],
    ou: ['OVER', 'UNDER'],
    md: ['MATCHES', 'DIFFERS']
  };
  let activeCat = 'eo';

  function setTradeCat(cat) {
    activeCat = cat;
    document.querySelectorAll('#tradeCats .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === cat));
    $('tSide').innerHTML = CAT_SIDES[cat].map(s => `<option>${s}</option>`).join('');
    $('tExtraWrap').hidden = (cat === 'eo' || cat === 'rf');
    updatePayoutPreview();
  }

  $('tradeCats').addEventListener('click', e => {
    const b = e.target.closest('.seg-btn');
    if (b) setTradeCat(b.dataset.cat);
  });
  $('tSide').onchange = updatePayoutPreview;
  $('tStake').oninput = updatePayoutPreview;

  function updatePayoutPreview() {
    const stake = Number($('tStake').value) || 0;
    const side = $('tSide').value;
    const pays = S.settings.pays;
    let mult = pays.eo;
    if (side === 'RISE' || side === 'FALL') mult = pays.rf;
    else if (side === 'OVER' || side === 'UNDER') mult = pays.ou;
    else if (side === 'DIFFERS') mult = pays.md_diff;
    else if (side === 'MATCHES') mult = pays.md_match;

    const estPay = stake * mult;
    const estProf = estPay - stake;
    const roi = stake > 0 ? ((estProf / stake) * 100).toFixed(0) : '0';
    $('tEstPayout').textContent = `$${estPay.toFixed(2)}`;
    $('tEstProfit').textContent = `+$${estProf.toFixed(2)} (+${roi}%)`;
  }

  function applySignalToTicket(sig) {
    const map = { eo: 'eo', rf: 'rf', ou: 'ou', md: 'md' };
    setTradeCat(map[sig.group] || 'eo');
    $('tSymbol').value = sig.symbol;
    $('tSide').value = sig.side;
    if (sig.value != null) $('tExtra').value = sig.value;
    updatePayoutPreview();
    toast('Ticket Loaded', `${sig.symbol} ${sig.pick} loaded into Contract Ticket.`);
  }

  function checkTiltGuard() {
    const now = Date.now();
    if (now < S.tiltUntil) {
      const rem = Math.ceil((S.tiltUntil - now) / 1000);
      $('tiltBanner').hidden = false;
      $('tiltTitle').textContent = 'Tilt Guard Active';
      $('tiltDesc').textContent = `Paused for ${rem}s after risk trigger.`;
      $('hubGuardState').textContent = `LOCKED (${rem}s)`;
      return false;
    }
    if (S.sessionNet >= S.settings.sessionTp) {
      $('tiltBanner').hidden = false;
      $('tiltTitle').textContent = 'Session Target Reached';
      $('tiltDesc').textContent = `Net +$${S.sessionNet.toFixed(2)} hit target.`;
      $('hubGuardState').textContent = 'TP HIT';
      return false;
    }
    if (S.sessionNet <= -S.settings.sessionSl) {
      $('tiltBanner').hidden = false;
      $('tiltTitle').textContent = 'Session Stop Loss Hit';
      $('tiltDesc').textContent = `Net $${S.sessionNet.toFixed(2)} hit stop limit.`;
      $('hubGuardState').textContent = 'SL HIT';
      return false;
    }
    $('tiltBanner').hidden = true;
    $('hubGuardState').textContent = 'ARMED';
    $('hubGuardSub').textContent = `Max stake $${Number(S.config.maxStake).toFixed(2)} · ${S.lossStreak} loss streak`;
    return true;
  }

  $('resetTiltBtn').onclick = () => {
    S.tiltUntil = 0;
    S.lossStreak = 0;
    S.sessionNet = 0;
    checkTiltGuard();
    toast('Tilt Guard Reset', 'Session risk locks cleared.');
  };

  async function placeOrder(payload) {
    if (!checkTiltGuard()) throw new Error('Blocked by Tilt Guard / Session Risk Limit.');
    const res = await api('/api/trade', { method: 'POST', body: payload });
    const t = res.trade;
    S.trades.unshift(t);
    if (S.trades.length > 200) S.trades.pop();
    store.set('trades', S.trades);
    renderHubRecent();
    loadAccount();
    return t;
  }

  $('tBuy').onclick = async () => {
    const msg = $('tMsg');
    msg.textContent = '';
    if (!$('tConfirm').checked) {
      msg.textContent = 'Please check the confirmation box before buying.';
      return;
    }
    const side = $('tSide').value;
    const extra = $('tExtraWrap').hidden ? null : $('tExtra').value;
    const payload = {
      mode: S.mode,
      symbol: $('tSymbol').value,
      side,
      amount: Number($('tStake').value),
      duration: Number($('tDuration').value) || 1,
      barrier: (side === 'OVER' || side === 'UNDER') ? extra : undefined,
      prediction: (side === 'MATCHES' || side === 'DIFFERS') ? extra : undefined,
      confirm: true
    };
    $('tBuy').disabled = true;
    try {
      const trade = await placeOrder(payload);
      toast('Contract Purchased', `${trade.symbol} ${trade.side} · Stake $${Number(trade.buyPrice).toFixed(2)} · Est. Payout $${Number(trade.payout).toFixed(2)}`);
      msg.textContent = `Order #${trade.id} placed at $${Number(trade.buyPrice).toFixed(2)}.`;
    } catch (e) {
      toast('Order Rejected', e.message, true);
      msg.textContent = e.message;
    } finally {
      $('tBuy').disabled = false;
    }
  };

  /* ---------------- Signals, Analytics & Hub Recent ---------------- */
  function renderSignals() {
    const box = $('signalsBox');
    if (!S.signals.length) {
      box.innerHTML = '<span class="muted">No signals logged yet. Watch live ticks in the Terminal.</span>';
      return;
    }
    box.innerHTML = `
      <table>
        <thead><tr><th>Time</th><th>Market</th><th>Signal</th><th>Rule</th><th>Score</th><th>Z</th><th>EV</th></tr></thead>
        <tbody>
          ${S.signals.slice(0, 60).map(s => `
            <tr>
              <td class="mono tiny">${new Date(s.ts).toLocaleTimeString()}</td>
              <td><strong>${esc(s.symbol)}</strong></td>
              <td class="pos mono">${esc(s.pick)}</td>
              <td>${esc(s.strategyName)}</td>
              <td class="mono">${s.score ?? '—'}/100</td>
              <td class="mono">${Number(s.z).toFixed(2)}</td>
              <td class="mono ${s.ev >= 0 ? 'pos' : 'neg'}">${(s.ev * 100).toFixed(1)}%</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  $('clearSignalsBtn').onclick = () => { S.signals = []; store.set('signals', []); renderSignals(); };

  function renderHubRecent() {
    const box = $('hubRecentOrders');
    if (!S.trades.length) {
      box.innerHTML = '<span class="muted">No orders executed yet in this browser.</span>';
      return;
    }
    box.innerHTML = `
      <table>
        <thead><tr><th>Time</th><th>Market</th><th>Side</th><th>Stake</th><th>Payout</th></tr></thead>
        <tbody>
          ${S.trades.slice(0, 6).map(t => `
            <tr>
              <td class="mono tiny">${new Date(t.ts).toLocaleTimeString()}</td>
              <td>${esc(t.symbol)}</td>
              <td class="mono">${esc(t.side)}</td>
              <td class="mono">$${Number(t.buyPrice || t.amount).toFixed(2)}</td>
              <td class="mono pos">$${Number(t.payout || 0).toFixed(2)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  function renderAnalytics() {
    const totalStake = S.trades.reduce((a, t) => a + Number(t.buyPrice || t.amount || 0), 0);
    const totalPayout = S.trades.reduce((a, t) => a + Number(t.payout || 0), 0);
    const demoCount = S.trades.filter(t => t.mode === 'demo').length;
    const realCount = S.trades.filter(t => t.mode === 'real').length;

    $('analyticsKpis').innerHTML = `
      <div class="panel kpi-card"><span class="kicker">TOTAL ORDERS</span><div class="kpi-val mono">${S.trades.length}</div><div class="kpi-sub">${demoCount} Demo · ${realCount} Real</div></div>
      <div class="panel kpi-card"><span class="kicker">TOTAL STAKED</span><div class="kpi-val mono">$${totalStake.toFixed(2)}</div><div class="kpi-sub">Across browser history</div></div>
      <div class="panel kpi-card"><span class="kicker">MAX PAYOUT EXPOSURE</span><div class="kpi-val mono">$${totalPayout.toFixed(2)}</div><div class="kpi-sub">Potential return sum</div></div>
      <div class="panel kpi-card"><span class="kicker">AVG STAKE</span><div class="kpi-val mono">$${(S.trades.length ? totalStake / S.trades.length : 0).toFixed(2)}</div><div class="kpi-sub">Discipline sizing check</div></div>`;

    if (!S.trades.length) {
      $('tradesBox').innerHTML = '<span class="muted">No historical trades recorded yet.</span>';
      return;
    }
    $('tradesBox').innerHTML = `
      <table>
        <thead><tr><th>Time</th><th>Mode</th><th>Market</th><th>Side</th><th>Stake</th><th>Payout</th><th>ID</th></tr></thead>
        <tbody>
          ${S.trades.map(t => `
            <tr>
              <td class="mono tiny">${new Date(t.ts).toLocaleString()}</td>
              <td><span class="pill ${t.mode === 'real' ? 'bad' : 'ok'}">${esc(t.mode)}</span></td>
              <td>${esc(t.symbol)}</td>
              <td class="mono">${esc(t.side)}</td>
              <td class="mono">$${Number(t.buyPrice || t.amount).toFixed(2)}</td>
              <td class="mono pos">$${Number(t.payout || 0).toFixed(2)}</td>
              <td class="mono tiny">${esc(t.id)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  $('exportCsvBtn').onclick = () => {
    const rows = ['Time,Mode,Market,Side,Stake,Payout,ID'];
    S.trades.forEach(t => rows.push(`${new Date(t.ts).toISOString()},${t.mode},${t.symbol},${t.side},${t.buyPrice || t.amount},${t.payout || 0},${t.id}`));
    download('deriv-companion-trades.csv', rows.join('\n'), 'text/csv');
  };
  $('clearTradesBtn').onclick = () => { S.trades = []; store.set('trades', []); renderAnalytics(); renderHubRecent(); };

  /* ---------------- Bots & Strategies ---------------- */
  function renderPresetsAndStrategies() {
    $('presetGrid').innerHTML = PRESETS.map(p => `
      <div class="preset-card">
        <div>
          <h3>${esc(p.name)}</h3>
          <p>${esc(p.desc)}</p>
        </div>
        <button class="btn sm primary" data-load-preset="${p.id}">Load into Bots</button>
      </div>`).join('');

    $('presetGrid').querySelectorAll('[data-load-preset]').forEach(btn => {
      btn.onclick = () => {
        const p = PRESETS.find(x => x.id === btn.dataset.loadPreset);
        if (!p) return;
        const botObj = { id: 'bot_' + Date.now(), name: p.name, symbol: p.market, rule: p.rule, side: p.side, stake: p.stake, duration: p.duration, money: p.money, maxLadder: p.maxLadder, target: p.target, stop: p.stop, maxTrades: p.maxTrades };
        S.bots.unshift(botObj);
        store.set('bots', S.bots);
        refreshBotSelect(botObj.id);
        toast('Preset Loaded', `${p.name} added to Live Bot Runner.`);
      };
    });

    if (!S.strategies.length) {
      $('strategyBox').innerHTML = '<span class="muted">No custom strategies saved yet.</span>';
    } else {
      $('strategyBox').innerHTML = S.strategies.map((st, idx) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <div><strong>${esc(st.name)}</strong><div class="tiny">${esc(st.symbol)} · ${esc(st.rule)} · ${esc(st.side)} · $${st.stake}</div></div>
          <button class="btn sm ghost" data-del-strat="${idx}">Delete</button>
        </div>`).join('');
      $('strategyBox').querySelectorAll('[data-del-strat]').forEach(b => {
        b.onclick = () => { S.strategies.splice(Number(b.dataset.delStrat), 1); store.set('strategies', S.strategies); renderPresetsAndStrategies(); };
      });
    }
  }

  $('sSave').onclick = () => {
    const name = $('sName').value.trim() || 'Custom Strategy';
    const obj = {
      id: 'bot_' + Date.now(),
      name,
      symbol: $('sSymbol').value,
      rule: $('sRule').value,
      side: $('sSide').value,
      stake: Number($('sStake').value) || 1,
      duration: 1,
      money: 'fixed',
      maxLadder: 3,
      target: 5,
      stop: 10,
      maxTrades: Number($('sMax').value) || 10
    };
    S.strategies.unshift(obj);
    S.bots.unshift(obj);
    store.set('strategies', S.strategies);
    store.set('bots', S.bots);
    $('sName').value = '';
    renderPresetsAndStrategies();
    refreshBotSelect(obj.id);
    toast('Strategy Saved', `${name} is ready in the Live Bot Runner.`);
  };

  function refreshBotSelect(selectId) {
    const sel = $('botSelect');
    if (!S.bots.length) {
      sel.innerHTML = '<option value="">— Load a preset or import XML —</option>';
      return;
    }
    sel.innerHTML = S.bots.map(b => `<option value="${esc(b.id)}">${esc(b.name)} (${esc(b.symbol)} · ${esc(b.side)})</option>`).join('');
    if (selectId) sel.value = selectId;
    const active = S.bots.find(b => b.id === sel.value) || S.bots[0];
    if (active) {
      $('botStake').value = active.stake || 1;
      $('botMax').value = active.maxTrades || 15;
      $('bNextStake').textContent = `$${Number(active.stake || 1).toFixed(2)}`;
    }
  }

  function botLog(msg) {
    B.log.unshift(`[${new Date().toLocaleTimeString()}] ${msg}`);
    if (B.log.length > 40) B.log.pop();
    $('botLog').textContent = B.log.join('\n');
  }

  function currentBotStake() {
    const base = Number($('botStake').value) || 1;
    if (B.money === 'fibonacci') return base * FIB[Math.min(B.ladder, B.maxLadder, FIB.length - 1)];
    if (B.money === 'anti') return base * (B.ladder + 1);
    return base;
  }

  $('botStart').onclick = () => {
    const bot = S.bots.find(b => b.id === $('botSelect').value);
    if (!bot) { toast('No Bot Selected', 'Load a preset or save a strategy first.', true); return; }
    B.id = bot.id;
    B.running = true;
    B.trades = 0; B.wins = 0; B.losses = 0; B.net = 0; B.ladder = 0;
    B.money = bot.money || 'fixed';
    B.maxLadder = bot.maxLadder || 3;
    B.duration = bot.duration || 1;
    if (bot.symbol && bot.symbol !== S.symbol) selectMarket(bot.symbol);
    $('botStart').disabled = true;
    $('botStop').disabled = false;
    $('botStatusPill').textContent = 'Running';
    $('botStatusPill').className = 'pill ok';
    $('hubBotState').textContent = 'RUNNING';
    $('hubBotSub').textContent = `${bot.name} (${bot.symbol})`;
    botLog(`Started "${bot.name}" on ${bot.symbol} (${S.mode.toUpperCase()}).`);
  };

  $('botStop').onclick = () => stopBot('Stopped by user.');

  function stopBot(reason) {
    B.running = false;
    $('botStart').disabled = false;
    $('botStop').disabled = true;
    $('botStatusPill').textContent = 'Idle';
    $('botStatusPill').className = 'pill';
    $('hubBotState').textContent = 'IDLE';
    $('hubBotSub').textContent = reason;
    botLog(reason);
  }

  async function maybeRunBotTick() {
    if (!B.running || B.placing || !S.signal) return;
    const maxTrades = Number($('botMax').value) || 10;
    if (B.trades >= maxTrades) { stopBot(`Reached max trades (${maxTrades}).`); return; }
    const cooldown = (Number($('botCooldown').value) || 5) * 1000;
    if (Date.now() - B.lastTradeAt < cooldown) return;

    const bot = S.bots.find(b => b.id === B.id);
    if (!bot) return;
    if (bot.rule && S.signal.strategyId !== bot.rule) return;

    const stake = Math.min(Number(S.config.maxStake) || 5, currentBotStake());
    B.placing = true;
    B.lastTradeAt = Date.now();
    try {
      const t = await placeOrder({
        mode: S.mode,
        symbol: S.symbol,
        side: S.signal.side,
        amount: stake,
        duration: B.duration,
        barrier: S.signal.barrier,
        prediction: S.signal.prediction,
        confirm: true
      });
      B.trades++;
      $('bTrades').textContent = String(B.trades);
      $('bNextStake').textContent = `$${currentBotStake().toFixed(2)}`;
      botLog(`Placed #${t.id}: ${t.symbol} ${t.side} @ $${Number(t.buyPrice).toFixed(2)}`);
    } catch (e) {
      botLog(`Order skipped: ${e.message}`);
      if (e.message.includes('Tilt Guard')) stopBot('Stopped by Tilt Guard.');
    } finally {
      B.placing = false;
    }
  }

  $('botExportXml').onclick = async () => {
    const bot = S.bots.find(b => b.id === $('botSelect').value);
    if (!bot) { toast('Export Failed', 'Select a bot first.', true); return; }
    try {
      const res = await api('/api/bot', { method: 'POST', body: { strategy: bot, settings: S.settings } });
      download(res.filename || `${bot.name.replace(/\W+/g, '_')}.xml`, res.xml, 'application/xml');
      toast('XML Exported', 'Ready to import into Deriv Bot.');
    } catch (e) {
      toast('Export Failed', e.message, true);
    }
  };

  $('botImportXml').onchange = e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const xml = String(reader.result || '');
      const symMatch = xml.match(/<field name="SYMBOL_LIST">([^<]+)<\/field>/);
      const symbol = symMatch ? symMatch[1] : S.symbol;
      const botObj = { id: 'xml_' + Date.now(), name: file.name.replace(/\.xml$/i, ''), symbol, rule: '', side: 'EVEN', stake: 1, duration: 1, money: 'fixed', maxLadder: 3, maxTrades: 15 };
      S.bots.unshift(botObj);
      store.set('bots', S.bots);
      refreshBotSelect(botObj.id);
      toast('XML Imported', `Loaded ${botObj.name} (${symbol}).`);
    };
    reader.readAsText(file);
  };

  /* ---------------- Settings ---------------- */
  function loadSettingsForm() {
    $('setMinN').value = S.settings.minN;
    $('setMinZ').value = S.settings.minZ;
    $('setMinEdge').value = S.settings.minEdge;
    $('setK').value = S.settings.k;
    $('setWf').checked = !!S.settings.wf;
    $('setMaxLossStreak').value = S.settings.maxLossStreak;
    $('setTiltCooldown').value = S.settings.tiltCooldown;
    $('setSessionTp').value = S.settings.sessionTp;
    $('setSessionSl').value = S.settings.sessionSl;
    $('payEo').value = S.settings.pays.eo;
    $('payRf').value = S.settings.pays.rf;
    $('payOu').value = S.settings.pays.ou;
    $('payDiff').value = S.settings.pays.md_diff;
    $('payMatch').value = S.settings.pays.md_match;
  }

  $('saveSettingsBtn').onclick = () => {
    S.settings = {
      minN: Number($('setMinN').value) || 30,
      minZ: Number($('setMinZ').value) || 1,
      minEdge: Number($('setMinEdge').value) || 0,
      k: Number($('setK').value) || 40,
      wf: $('setWf').checked,
      maxLossStreak: Number($('setMaxLossStreak').value) || 3,
      tiltCooldown: Number($('setTiltCooldown').value) || 60,
      sessionTp: Number($('setSessionTp').value) || 10,
      sessionSl: Number($('setSessionSl').value) || 10,
      pays: {
        eo: Number($('payEo').value) || 1.9,
        rf: Number($('payRf').value) || 1.9,
        ou: Number($('payOu').value) || 1.35,
        md_diff: Number($('payDiff').value) || 1.06,
        md_match: Number($('payMatch').value) || 9.5
      }
    };
    store.set('settings', S.settings);
    updatePayoutPreview();
    recalc(true);
    toast('Settings Saved', 'Statistical filters, payouts, and Tilt Guard updated.');
  };

  $('resetSettingsBtn').onclick = () => {
    S.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    store.set('settings', S.settings);
    loadSettingsForm();
    updatePayoutPreview();
    recalc(true);
    toast('Defaults Restored', 'All filters and payouts reset.');
  };

  /* ---------------- Boot ---------------- */
  loadSettingsForm();
  renderPresetsAndStrategies();
  refreshBotSelect();
  renderHubRecent();
  setTradeCat('eo');
  checkTiltGuard();
  loadConfig().then(connectFeed);
})();
