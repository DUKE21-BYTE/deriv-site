'use strict';
const fs = require('fs');
const path = require('path');
const { CONTRACT } = require('./engine');

const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'assets', 'bot-template.xml'), 'utf8');

function setField(xml, blockId, field, value) {
  const re = new RegExp(`(<block[^>]*id="${blockId}"[^>]*>[\\s\\S]*?<field name="${field}">)([^<]*)(<\\/field>)`);
  return xml.replace(re, (_m, a, _old, c) => a + String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;') + c);
}

function setText(xml, from, to) { return xml.split(from).join(to); }

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* Deriv Bot XML generation is only reliable for the Even/Odd rules, which share
   the Blockly template we already ship. Other groups get an exact config file
   plus manual setup instructions rather than a broken import. */
function generate(strategy, settings) {
  const s = strategy || {};
  const st = settings || {};
  const group = s.group || 'eo';
  const contractSide = s.side || 'EVEN';
  const supported = group === 'eo' && (contractSide === 'EVEN' || contractSide === 'ODD');
  if (!supported) {
    return {
      supported: false,
      xml: null,
      config: buildConfig(s, st),
      note: 'Deriv Bot XML is generated for Even/Odd strategies only. For this contract, import no XML — open Deriv Bot, set the parameters in the config file manually, then run it on Demo first.'
    };
  }

  const runs = Math.max(2, Math.min(20, +s.runs || 3));
  const maxTrades = Math.max(1, Math.min(100, +s.maxTrades || 6));
  const stake = Math.max(0.01, +s.stake || 1);
  let xml = TEMPLATE;
  xml = setField(xml, 'b2', 'SYMBOL_LIST', s.symbol || '1HZ100V');
  xml = setField(xml, 'b18', 'NUM', stake);
  xml = setField(xml, 'b36', 'NUM', maxTrades);
  xml = setField(xml, 'b82', 'NUM', maxTrades);
  xml = setField(xml, 'b50', 'NUM', runs);
  // eo_fol buys the same parity; the template buys the opposite parity.
  if (s.strategyId === 'eo_fol') {
    xml = setField(xml, 'b63', 'PURCHASE_LIST', CONTRACT.EVEN);
    xml = setField(xml, 'b64', 'PURCHASE_LIST', CONTRACT.ODD);
  }
  xml = setText(xml, 'EVEN/ODD 6-RUN BOT | Volatility 100 (1s) | DEMO ACCOUNT ONLY',
    escapeXml(`${s.name || 'Even/Odd bot'} | ${s.symbol || '1HZ100V'} | ${runs}-run entry | ${maxTrades} trades | DEMO FIRST`));
  xml = setText(xml, '3-tick parity streak -&gt; buying the opposite',
    escapeXml(`${runs}-tick parity streak -&gt; buying the ${s.strategyId === 'eo_fol' ? 'same' : 'opposite'} side`));
  xml = setText(xml, ' of 6 finished.', ` of ${maxTrades} finished.`);
  return {
    supported: true,
    xml,
    config: buildConfig(s, st),
    note: 'Import this XML in bot.deriv.com → Strategies → Import. Confirm Demo in the top bar before pressing Run.'
  };
}

function buildConfig(s, st) {
  return {
    name: s.name || 'Untitled strategy',
    symbol: s.symbol || '1HZ100V',
    marketName: s.marketName || s.symbol || '1HZ100V',
    strategyId: s.strategyId || 'eo_rev',
    group: s.group || 'eo',
    side: s.side || 'EVEN',
    contractType: CONTRACT[s.side] || CONTRACT.EVEN,
    barrier: s.barrier == null ? null : s.barrier,
    prediction: s.prediction == null ? null : s.prediction,
    runs: +s.runs || 3,
    duration: 1,
    durationUnit: 't',
    stake: +s.stake || 1,
    maxTrades: +s.maxTrades || 6,
    filters: {
      minEntries: st.minN ?? 30,
      minZ: st.minZ ?? 1,
      minEdge: st.minEdge ?? 0,
      walkForward: st.wf !== false,
      shrinkage: st.k ?? 40
    },
    payouts: st.pays || {},
    generatedAt: new Date().toISOString(),
    warning: 'Rules-based strategy on a random synthetic index. No guaranteed edge. Test on Demo first.'
  };
}

module.exports = { generate, buildConfig };
