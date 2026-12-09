'use strict';
/* Signal engine shared by the HTTP server, the backtester and the bot handoff.
   This is the server-side port of deriv-market-analyser.html. */

const GROUPS = { eo: 'Even / Odd', rf: 'Rise / Fall', ou: 'Over / Under', md: 'Matches / Differs' };
const PN = v => v ? 'EVEN' : 'ODD';
const DN = v => v ? 'RISE' : 'FALL';

/* Deriv contract_type codes used by the buy API and the bot XML. */
const CONTRACT = {
  EVEN: 'DIGITEVEN', ODD: 'DIGITODD',
  RISE: 'CALL', FALL: 'PUT',
  OVER: 'DIGITOVER', UNDER: 'DIGITUNDER',
  MATCHES: 'DIGITMATCH', DIFFERS: 'DIGITDIFF'
};

const PAYS_DEFAULT = { eo: 1.90, rf: 1.90, ou: 1.35, md_diff: 1.06, md_match: 9.50 };
const SETTINGS_DEFAULT = {
  minN: 30, minZ: 1, minEdge: 0, k: 40, wf: true,
  pays: { ...PAYS_DEFAULT }
};

const STR = [
  { id: 'eo_rev', g: 'eo', pay: 'eo', chance: 50, name: 'Reverse after a run',
    rule: c => `Wait for ${c} Even or ${c} Odd digits in a row, then buy the opposite.`,
    trade: 'Even/Odd contract, 1 tick.',
    fire: x => x.pr >= x.conf ? PN(!x.pv) : null,
    wait: x => `Run is ${x.pr} × ${PN(x.pv)}, needs ${x.conf}.`,
    win: (x, n) => (n % 2 === 0) === !x.pv },

  { id: 'eo_fol', g: 'eo', pay: 'eo', chance: 50, name: 'Follow the run',
    rule: c => `Wait for ${c} Even or ${c} Odd digits in a row, then buy the same side.`,
    trade: 'Even/Odd contract, 1 tick.',
    fire: x => x.pr >= x.conf ? PN(x.pv) : null,
    wait: x => `Run is ${x.pr} × ${PN(x.pv)}, needs ${x.conf}.`,
    win: (x, n) => (n % 2 === 0) === x.pv },

  { id: 'eo_cold', g: 'eo', pay: 'eo', chance: 50, name: 'Even share below 40%',
    rule: x => `When fewer than 40% of the last ${x.N} digits are even, buy EVEN (mean reversion).`,
    trade: 'Even/Odd contract, 1 tick.',
    fire: x => {
      const even = x.cnt.filter((c, d) => d % 2 === 0).reduce((a, c) => a + c, 0);
      return even / x.N < 0.4 ? 'EVEN' : null;
    },
    wait: x => {
      const even = x.cnt.filter((c, d) => d % 2 === 0).reduce((a, c) => a + c, 0);
      return `Even share is ${(100 * even / x.N).toFixed(1)}%, needs below 40%.`;
    },
    win: (x, n) => n % 2 === 0 },

  { id: 'rf_fol', g: 'rf', pay: 'rf', chance: 50, name: 'Follow the streak (HL style)',
    rule: c => `Wait for ${c} rises or ${c} falls in a row, then buy in the same direction.`,
    trade: 'Rise/Fall or Higher/Lower, 1 to 5 ticks.',
    fire: x => x.dr >= x.conf ? DN(x.dv) : null,
    wait: x => `Streak is ${x.dr} × ${x.dv == null ? '—' : DN(x.dv)}, needs ${x.conf}.`,
    win: (x, n, d) => d === 0 ? null : (d > 0) === x.dv },

  { id: 'rf_rev', g: 'rf', pay: 'rf', chance: 50, name: 'Reverse the streak',
    rule: c => `Wait for ${c} rises or ${c} falls in a row, then buy the opposite direction.`,
    trade: 'Rise/Fall, 1 tick.',
    fire: x => x.dr >= x.conf ? DN(!x.dv) : null,
    wait: x => `Streak is ${x.dr} × ${x.dv == null ? '—' : DN(x.dv)}, needs ${x.conf}.`,
    win: (x, n, d) => d === 0 ? null : (d > 0) === !x.dv },

  { id: 'ou_over', g: 'ou', pay: 'ou', chance: 70, name: 'Over after low digits',
    rule: x => `Barrier ${x.ad.overB} (from this market's digits). Last two digits both ≤ ${x.ad.overB} → buy Over ${x.ad.overB}.`,
    trade: 'Over/Under, market-calibrated barrier, 1 tick.',
    fire: x => x.ds[x.i] <= x.ad.overB && x.ds[x.i - 1] <= x.ad.overB ? 'OVER ' + x.ad.overB : null,
    wait: x => `Last two digits ${x.ds[x.i - 1]}, ${x.ds[x.i]}. Need both ≤ ${x.ad.overB}.`,
    win: (x, n) => n > x.ad.overB },

  { id: 'ou_under', g: 'ou', pay: 'ou', chance: 70, name: 'Under after high digits',
    rule: x => `Barrier ${x.ad.underB} (from this market's digits). Last two digits both ≥ ${x.ad.underB} → buy Under ${x.ad.underB}.`,
    trade: 'Over/Under, market-calibrated barrier, 1 tick.',
    fire: x => x.ds[x.i] >= x.ad.underB && x.ds[x.i - 1] >= x.ad.underB ? 'UNDER ' + x.ad.underB : null,
    wait: x => `Last two digits ${x.ds[x.i - 1]}, ${x.ds[x.i]}. Need both ≥ ${x.ad.underB}.`,
    win: (x, n) => n < x.ad.underB },

  { id: 'md_diff', g: 'md', pay: 'md_diff', chance: 90, name: 'Differs on a cold digit',
    rule: x => `Digit below ${(100 * x.ad.coldThresh / x.N).toFixed(1)}% for this market → buy Differs on it.`,
    trade: 'Matches/Differs, 1 tick, prediction = cold digit.',
    fire: x => x.cnt[x.ds[x.i]] < x.ad.coldThresh ? 'DIFFERS ' + x.ds[x.i] : null,
    wait: x => `Digit ${x.ds[x.i]} at ${(100 * x.cnt[x.ds[x.i]] / x.N).toFixed(1)}%, needs < ${(100 * x.ad.coldThresh / x.N).toFixed(1)}%.`,
    win: (x, n) => n !== x.ds[x.i] },

  { id: 'md_match', g: 'md', pay: 'md_match', chance: 10, name: 'Matches the hot digit',
    rule: x => `Hottest digit above ${(100 * x.ad.hotThresh / x.N).toFixed(1)}% for this market → buy Matches on it.`,
    trade: 'Matches/Differs, 1 tick, prediction = hot digit.',
    fire: x => x.cnt[x.hot] >= x.ad.hotThresh ? 'MATCHES ' + x.hot : null,
    wait: x => `Hot digit ${x.hot} at ${(100 * x.cnt[x.hot] / x.N).toFixed(1)}%, needs ≥ ${(100 * x.ad.hotThresh / x.N).toFixed(1)}%.`,
    win: (x, n) => n === x.hot }
];

function digitOf(p, pip) { const s = p.toFixed(pip); return +s[s.length - 1]; }

function chooseBarrier(cnt, N, dir) {
  const target = 0.70; let best = null;
  const range = dir === 'over' ? Array.from({ length: 9 }, (_, i) => i) : Array.from({ length: 9 }, (_, i) => i + 1);
  for (const b of range) {
    const low = cnt.slice(0, b + 1).reduce((a, c) => a + c, 0) / N;
    const below = cnt.slice(0, b).reduce((a, c) => a + c, 0) / N;
    const pReal = dir === 'over' ? (1 - low) : below;
    const fire = dir === 'over' ? low * low : (1 - below) ** 2;
    if (fire < 0.03) continue;
    const err = Math.abs(pReal - target);
    if (!best || err < best.err) best = { b, err };
  }
  return best ? best.b : (dir === 'over' ? 2 : 7);
}

function adaptive(ds, N) {
  const cnt = Array(10).fill(0);
  ds.slice(-N).forEach(d => cnt[d]++);
  const sd = Math.sqrt(N * 0.1 * 0.9);
  const overB = chooseBarrier(cnt, N, 'over'), underB = chooseBarrier(cnt, N, 'under');
  return {
    cnt, overB, underB,
    hotThresh: N / 10 + 1.2 * sd,
    coldThresh: N / 10 - 1.2 * sd,
    overP: cnt.slice(overB + 1).reduce((a, c) => a + c, 0) / N,
    underP: cnt.slice(0, underB).reduce((a, c) => a + c, 0) / N
  };
}

function chanceOf(s, x) {
  switch (s.id) {
    case 'ou_over': return x.ad.overP * 100;
    case 'ou_under': return x.ad.underP * 100;
    case 'md_diff': return (1 - x.cnt[x.ds[x.i]] / x.N) * 100;
    case 'md_match': return x.cnt[x.hot] / x.N * 100;
    default: return s.chance;
  }
}

function scan(prices, pip, N, conf) {
  const len = prices.length, ds = prices.map(p => digitOf(p, pip)), ad = adaptive(ds, N);
  const stats = {}, train = {}, valid = {}, live = {};
  STR.forEach(s => { stats[s.id] = [0, 0]; train[s.id] = [0, 0]; valid[s.id] = [0, 0]; });
  let pr = 0, pv = null, dr = 0, dv = null, ctx = null, cnt = Array(10).fill(0);
  const mid = N - 1 + Math.floor((len - N) / 2);
  for (let i = 0; i < len; i++) {
    if (i > 0) {
      const u = prices[i] > prices[i - 1], d = prices[i] < prices[i - 1];
      if (u || d) { if (dv === u) dr++; else { dv = u; dr = 1; } }
    }
    const ev = ds[i] % 2 === 0;
    if (pv === ev) pr++; else { pv = ev; pr = 1; }
    cnt[ds[i]]++; if (i >= N) cnt[ds[i - N]]--;
    if (i < N - 1 || i < 1) continue;
    let hot = 0;
    for (let d = 1; d < 10; d++) if (cnt[d] > cnt[hot]) hot = d;
    ctx = { ds, i, pr, pv, dr, dv, cnt, hot, N, conf, ad };
    for (const s of STR) {
      const pick = s.fire(ctx);
      if (i === len - 1) live[s.id] = pick;
      else if (pick) {
        const d = prices[i + 1] > prices[i] ? 1 : prices[i + 1] < prices[i] ? -1 : 0;
        const o = s.win(ctx, ds[i + 1], d);
        if (o !== null) {
          stats[s.id][0]++; if (o) stats[s.id][1]++;
          const h = i < mid ? train : valid;
          h[s.id][0]++; if (o) h[s.id][1]++;
        }
      }
    }
  }
  return { stats, train, valid, live, ctx: ctx || { ds, cnt, hot: 0, N, conf, ad }, cnt: ctx ? ctx.cnt : ad.cnt, ds, ad };
}

function evaluate(s, x, r, settings) {
  const o = settings || SETTINGS_DEFAULT;
  const [n, w] = r.stats[s.id], p = chanceOf(s, x) / 100, pay = (o.pays && o.pays[s.pay]) || PAYS_DEFAULT[s.pay];
  const out = { n, w, p, pay, rate: 0, adj: p, edge: 0, z: 0, ev: p * pay - 1, e1: 0, e2: 0, robust: 0, ok: false, pct: p * 100 };
  if (!n) return out;
  out.rate = w / n;
  out.adj = (w + o.k * p) / (n + o.k);
  out.edge = (out.adj - p) * 100;
  out.z = (out.rate - p) / Math.sqrt(Math.max(p * (1 - p), 1e-9) / n);
  out.ev = out.adj * pay - 1;
  const [n1, w1] = r.train[s.id], [n2, w2] = r.valid[s.id];
  out.e1 = ((w1 + o.k * p) / (n1 + o.k) - p) * 100;
  out.e2 = ((w2 + o.k * p) / (n2 + o.k) - p) * 100;
  out.robust = Math.min(out.e1, out.e2);
  out.ok = n >= o.minN && out.z >= o.minZ && out.edge >= o.minEdge && (!o.wf || out.robust > 0);
  return out;
}

const confidence = z => z >= 2 ? 'strong' : z >= 1 ? 'moderate' : 'low';

function parsePick(pick) {
  const parts = String(pick).split(' ');
  return { side: parts[0], value: parts[1] == null ? null : +parts[1] };
}

function signalFrom(strategy, pick, e, symbol, conf, ruleText) {
  const { side, value } = parsePick(pick);
  const contract = CONTRACT[side];
  const rule = ruleText || ((strategy.g === 'eo' || strategy.g === 'rf') ? strategy.rule(conf) : '');
  const out = {
    symbol, strategyId: strategy.id, strategyName: strategy.name, group: strategy.g,
    pick, side, contract, value,
    barrier: (side === 'OVER' || side === 'UNDER' || side === 'MATCHES' || side === 'DIFFERS') ? value : null,
    prediction: (side === 'MATCHES' || side === 'DIFFERS') ? value : null,
    rule, trade: strategy.trade,
    n: e.n, wins: e.w, rate: e.rate, adj: e.adj, chance: e.pct, edge: e.edge,
    z: e.z, confidence: confidence(e.z), ev: e.ev, payout: e.pay,
    halves: [e.e1, e.e2], robust: e.robust,
    ts: Date.now()
  };
  return out;
}

function bestSignal(prices, pip, N, conf, settings, symbol) {
  if (prices.length < 25) return null;
  const window = Math.min(N, prices.length - 2);
  const r = scan(prices, pip, window, conf);
  const cands = STR.map(s => ({ s, pick: r.live[s.id], e: evaluate(s, r.ctx, r, settings) }))
    .filter(v => v.pick && v.e.ok)
    .sort((a, b) => (b.e.ev * 100 + b.e.robust * 0.2) - (a.e.ev * 100 + a.e.robust * 0.2));
  if (!cands.length) return null;
  const top = cands[0];
  const ruleText = (top.s.g === 'eo' || top.s.g === 'rf') ? top.s.rule(conf) : top.s.rule(r.ctx);
  return signalFrom(top.s, top.pick, top.e, symbol, conf, ruleText);
}

function nearSignals(prices, pip, N, conf, settings, symbol, limit = 3) {
  if (prices.length < 25) return [];
  const window = Math.min(N, prices.length - 2);
  const r = scan(prices, pip, window, conf);
  return STR.map(s => ({ s, pick: r.live[s.id], e: evaluate(s, r.ctx, r, settings) }))
    .filter(v => v.pick && v.e.n > 0)
    .sort((a, b) => b.e.ev - a.e.ev)
    .slice(0, limit)
    .map(v => signalFrom(v.s, v.pick, v.e, symbol, conf,
      (v.s.g === 'eo' || v.s.g === 'rf') ? v.s.rule(conf) : v.s.rule(r.ctx)));
}

function backtest(prices, pip, N, conf, settings) {
  if (prices.length < 25) return [];
  const window = Math.min(N, prices.length - 2);
  const r = scan(prices, pip, window, conf);
  return STR.map(s => {
    const e = evaluate(s, r.ctx, r, settings);
    return {
      id: s.id, name: s.name, group: s.g, chance: e.pct, payout: e.pay,
      n: e.n, wins: e.w, rate: e.rate, adj: e.adj, edge: e.edge, z: e.z,
      ev: e.ev, e1: e.e1, e2: e.e2, ok: e.ok,
      live: r.live[s.id] || null,
      rule: (s.g === 'eo' || s.g === 'rf') ? s.rule(conf) : s.rule(r.ctx)
    };
  });
}

function profile(prices, pip, N) {
  if (prices.length < 25) return null;
  const recent = prices.slice(-Math.min(200, prices.length));
  let ups = 0, downs = 0, sumAbs = 0;
  for (let i = 1; i < recent.length; i++) {
    const d = recent[i] - recent[i - 1];
    if (d > 0) ups++; else if (d < 0) downs++;
    sumAbs += Math.abs(d);
  }
  const ur = ups / (ups + downs || 1);
  const window = Math.min(N, prices.length - 2);
  const ad = adaptive(prices.map(p => digitOf(p, pip)), window);
  let hot = 0, cold = 0;
  for (let d = 1; d < 10; d++) { if (ad.cnt[d] > ad.cnt[hot]) hot = d; if (ad.cnt[d] < ad.cnt[cold]) cold = d; }
  return {
    regime: Math.abs(ur - 0.5) < 0.06 ? 'balanced / choppy' : ur > 0.53 ? 'upward drift' : 'downward drift',
    avgMove: sumAbs / Math.max(1, recent.length - 1),
    sample: recent.length,
    hotDigit: hot, hotPct: 100 * ad.cnt[hot] / window,
    coldDigit: cold, coldPct: 100 * ad.cnt[cold] / window,
    biasPts: 100 * ad.cnt[hot] / window - 10,
    overBarrier: ad.overB, underBarrier: ad.underB
  };
}

module.exports = {
  GROUPS, CONTRACT, STR, PAYS_DEFAULT, SETTINGS_DEFAULT, PN, DN,
  digitOf, scan, evaluate, bestSignal, nearSignals, backtest, profile,
  parsePick, confidence
};
