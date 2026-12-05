// Home and away: Budget it opens without a PIN when you are at home, asks for your PIN when you are not, and keeps
// amounts out of sight when someone else is home.
//
// Two ways to tell, the better one first:
//   1. Home it (HOME_IT_URL, plus a Home it key pasted under Settings, Home and away). Home it sees which phones are
//      on the home Wi-Fi and answers its `who_is_home` tool: level "open" (your phone is home), "house" (your phone
//      is away, your partner's is home) or "locked" (neither), and whether to hide money. Its PIN (check_home_pin) is
//      the PIN for all the apps.
//   2. The home network: a visit from the laptop's own network, or from the home's public address (learned from
//      Cloudflare, or set with HOME_IPS), counts as home. The PIN is then the one you set in Budget it.
// Without either, nothing changes: Budget it works as before.
'use strict';
const https = require('https');
const crypto = require('crypto');
const net = require('net');

const CACHE_MS = 60e3, LEARN_MS = 30 * 60e3;

module.exports = function presence({ internalIp, homeItUrl = '', homeIps = '', learn = true, call }) {
  // ---------- the home's public address ----------
  const fixed = String(homeIps || '').split(',').map(x => x.trim()).filter(x => net.isIP(x));
  let learned = [], learnedAt = 0;
  const trace = family => new Promise(ok => {
    const req = https.get({ host: family === 6 ? '2606:4700:4700::1111' : '1.1.1.1', path: '/cdn-cgi/trace', family, timeout: 5000, servername: 'one.one.one.one' }, res => {
      let b = ''; res.on('data', d => { b += d; if (b.length > 4e3) req.destroy(); }); res.on('end', () => { const m = /^ip=(.+)$/m.exec(b); ok(m && net.isIP(m[1].trim()) ? m[1].trim() : null); });
    });
    req.on('error', () => ok(null)); req.on('timeout', () => { req.destroy(); ok(null); });
  });
  async function learnHome() {
    if (!learn || Date.now() - learnedAt < LEARN_MS) return;
    learnedAt = Date.now();
    const got = (await Promise.all([trace(4), trace(6)])).filter(Boolean);
    if (got.length) learned = got;
  }
  // An IPv6 phone and the laptop share the home's /64; an IPv4 one shares the router's single address.
  const prefix64 = a => { const [l, r] = a.toLowerCase().split('::'), L = l ? l.split(':') : [], R = r ? r.split(':') : [];
    return [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill('0'), ...R].slice(0, 4).map(x => parseInt(x || '0', 16)).join(':'); };
  const same = (a, b) => net.isIP(a) === 6 && net.isIP(b) === 6 ? prefix64(a) === prefix64(b) : a === b;
  function onHomeNetwork(ip) {
    if (!ip) return false;
    if (internalIp(ip)) return true;
    learnHome().catch(() => {});
    return fixed.concat(learned).some(h => same(h, ip));
  }

  // ---------- Home it ----------
  const cache = new Map();   // uid -> { at, v }
  async function fromHomeIt(uid, key) {
    const c = cache.get(uid); if (c && Date.now() - c.at < CACHE_MS) return c.v;
    let v = null;
    try {
      const r = await call(homeItUrl, key, 'who_is_home', {});
      const sc = r && r.structuredContent;
      if (sc && sc.rule === 'on' && ['open', 'house', 'locked'].includes(sc.level)) v = { level: sc.level, meHome: sc.me_home ?? null, partnerHome: sc.partner_home ?? null, partner: sc.partner_name || '', hideMoney: sc.level === 'house' && sc.hide_money !== false };   // only when someone else is home without you: away with your PIN, you see everything
      else if (sc && sc.rule === 'off') v = { off: true };
    } catch { v = null; }   // Home it silent: the home network decides
    cache.set(uid, { at: Date.now(), v });
    return v;
  }
  const forget = uid => cache.delete(uid);

  // ---------- the answer for one visit ----------
  // -> { home: bool, level, hideMoney, source: 'homeit' | 'network' }
  async function status(uid, ip, key) {
    const net0 = onHomeNetwork(ip);
    const h = key && homeItUrl ? await fromHomeIt(uid, key) : null;
    if (h && !h.off) {
      // Home it says your phone is home, and the visit comes from home too: open. A visit from outside always asks.
      const home = h.level === 'open' && net0;
      return { home, level: h.level, hideMoney: h.hideMoney, partner: h.partner, source: 'homeit', network: net0 };
    }
    return { home: net0, level: net0 ? 'open' : 'locked', hideMoney: false, source: 'network', network: net0 };
  }
  async function checkPin(key, pin) {
    const r = await call(homeItUrl, key, 'check_home_pin', { pin: String(pin) });
    const sc = (r && r.structuredContent) || {};
    return { ok: sc.ok === true, wait: +sc.wait_minutes || 0 };
  }

  // ---------- a PIN kept here (when Home it isn't connected) ----------
  const hashPin = (pin, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') });
  const pinOk = (rec, pin) => { if (!rec || !rec.salt) return false; const a = Buffer.from(hashPin(pin, rec.salt).hash, 'hex'), b = Buffer.from(String(rec.hash), 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const goodPin = pin => /^\d{4,8}$/.test(String(pin || ''));

  return { status, checkPin, onHomeNetwork, learnHome, forget, hashPin, pinOk, goodPin, learned: () => fixed.concat(learned) };
};
