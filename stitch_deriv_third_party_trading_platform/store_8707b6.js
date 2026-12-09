'use strict';
const fs = require('fs');
const path = require('path');
const { SETTINGS_DEFAULT } = require('./engine');

/* Small JSON store. Tokens are deliberately kept in memory only and are never
   written to disk or returned to the browser. */
class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.stateFile = path.join(dir, 'state.json');
    this.sessionsFile = path.join(dir, 'sessions.json');
    this.state = this.read(this.stateFile, {
      signals: [], trades: [], settings: JSON.parse(JSON.stringify(SETTINGS_DEFAULT))
    });
    if (!this.state.settings) this.state.settings = JSON.parse(JSON.stringify(SETTINGS_DEFAULT));
    if (!this.state.settings.pays) this.state.settings.pays = { ...SETTINGS_DEFAULT.pays };
    this.sessions = new Map();
    const saved = this.read(this.sessionsFile, {});
    for (const [id, s] of Object.entries(saved)) {
      this.sessions.set(id, {
        id, strategies: Array.isArray(s.strategies) ? s.strategies : [],
        bots: Array.isArray(s.bots) ? s.bots : [],
        settings: s.settings || JSON.parse(JSON.stringify(SETTINGS_DEFAULT)),
        tokens: {}
      });
    }
    this.timer = null;
  }

  read(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { return fallback; }
  }

  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 400);
  }

  flush() {
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2));
      const safe = {};
      for (const [id, s] of this.sessions) safe[id] = { strategies: s.strategies, bots: s.bots || [], settings: s.settings };
      fs.writeFileSync(this.sessionsFile, JSON.stringify(safe, null, 2));
    } catch (e) { console.error('[store] write failed:', e.message); }
  }

  session(id, create = false) {
    if (!id) return null;
    if (!this.sessions.has(id) && create) {
      this.sessions.set(id, {
        id, strategies: [], bots: [], settings: JSON.parse(JSON.stringify(SETTINGS_DEFAULT)), tokens: {}
      });
      this.schedule();
    }
    return this.sessions.get(id) || null;
  }

  addSignal(signal) {
    this.state.signals.unshift(signal);
    if (this.state.signals.length > 500) this.state.signals.length = 500;
    this.schedule();
  }

  addTrade(trade) {
    this.state.trades.unshift(trade);
    if (this.state.trades.length > 500) this.state.trades.length = 500;
    this.schedule();
  }

  settings(sessionId) {
    const s = this.session(sessionId);
    if (!s || !s.settings || !s.settings.pays) return this.state.settings;
    return { ...this.state.settings, ...s.settings, pays: { ...this.state.settings.pays, ...(s.settings.pays || {}) } };
  }

  setSettings(sessionId, patch) {
    const s = this.session(sessionId, true);
    s.settings = { ...s.settings, ...patch };
    if (patch.pays) s.settings.pays = { ...(s.settings.pays || {}), ...patch.pays };
    this.schedule();
    return s.settings;
  }

  strategies(sessionId) { return (this.session(sessionId) || { strategies: [] }).strategies; }

  saveStrategy(sessionId, strategy) {
    const s = this.session(sessionId, true);
    const list = s.strategies;
    const i = list.findIndex(x => x.id === strategy.id);
    if (i >= 0) list[i] = { ...list[i], ...strategy, updated: Date.now() };
    else list.unshift({ ...strategy, created: Date.now(), updated: Date.now() });
    this.schedule();
    return list.find(x => x.id === strategy.id);
  }

  deleteStrategy(sessionId, id) {
    const s = this.session(sessionId);
    if (!s) return false;
    const before = s.strategies.length;
    s.strategies = s.strategies.filter(x => x.id !== id);
    this.schedule();
    return s.strategies.length !== before;
  }

  bots(sessionId) { return (this.session(sessionId) || { bots: [] }).bots || []; }

  saveBot(sessionId, bot) {
    const s = this.session(sessionId, true);
    if (!s.bots) s.bots = [];
    const i = s.bots.findIndex(x => x.id === bot.id);
    if (i >= 0) s.bots[i] = { ...s.bots[i], ...bot };
    else s.bots.unshift({ ...bot, created: Date.now() });
    this.schedule();
    return s.bots.find(x => x.id === bot.id);
  }

  deleteBot(sessionId, id) {
    const s = this.session(sessionId);
    if (!s) return false;
    const before = (s.bots || []).length;
    s.bots = (s.bots || []).filter(x => x.id !== id);
    this.schedule();
    return s.bots.length !== before;
  }
}

module.exports = Store;
