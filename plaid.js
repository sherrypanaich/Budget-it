// Talking to Plaid, with no extra packages.
// Plaid brings in balances and transactions, read only. Budget it never sees bank passwords:
// people sign in to their bank inside Plaid Link, and we get an access token for that bank.
//
// Settings (budget-it.env):
//   PLAID_CLIENT_ID, PLAID_SECRET   from dashboard.plaid.com > Developers > Keys
//   PLAID_ENV                       sandbox (the fake test bank, the default) or production
//   PLAID_COUNTRIES                 default CA,US
//   PLAID_REDIRECT_URI              optional. Some banks approve the connection in their own app or site and then need an
//                                   address to send people back to: your PUBLIC_URL followed by /plaid/return. It must be
//                                   https and listed under Allowed redirect URIs in the Plaid dashboard, or Plaid refuses it.
//   PLAID_WEBHOOK_URL               optional. Where Plaid tells Budget it that a bank has new transactions, so they come in
//                                   when the bank's turn comes instead of the bank being asked with nothing new. Defaults to PUBLIC_URL followed by
//                                   /plaid/webhook when PUBLIC_URL is https. Set it to off to turn it off. Every message is
//                                   checked against Plaid's signature before Budget it acts on it.
//   PLAID_EXTRAS                    keep (the default), on or off. Plaid charges a monthly fee per bank for each of its
//                                   products, whatever the number of requests. Transactions is the one Budget it needs.
//                                   Two more are extras with their own fee per bank: the bills Plaid finds (Recurring
//                                   Transactions) and what investment accounts hold (Investments). keep: banks that
//                                   already have an extra keep using it, and a newly connected bank gets Transactions
//                                   only. on: every bank is asked for both. off: no bank is asked for either (a fee that
//                                   already started at Plaid only ends when that bank is disconnected).
//   Card details (Liabilities)      not a setting here: each bank is switched on by itself, in the app or by an assistant
//                                   (set_card_details). Plaid's Liabilities product sends a card's statement day and balance,
//                                   minimum payment, due date and interest rates. It has its own monthly fee per bank, so
//                                   Budget it first asks Plaid (free) whether that bank shares it at all, and never starts it
//                                   on a bank by itself. Typed statement days are used for every card without it.
//   PLAID_URL                       only for tests: a fake Plaid to talk to
//
// Access tokens are encrypted (AES-256-GCM) before they're saved. The key is BUDGET_IT_KEY if set,
// otherwise data/secret.key, created on first run and readable only by you.
'use strict';
const fs = require('fs');
const crypto = require('crypto');

module.exports = function makePlaid({ keyFile, mayMake = () => true, onCall = () => {} }) {
  const env = k => (process.env[k] || '').trim();
  const EXTRAS = ['on', 'off'].includes(env('PLAID_EXTRAS').toLowerCase()) ? env('PLAID_EXTRAS').toLowerCase() : 'keep';
  const ID = env('PLAID_CLIENT_ID'), SECRET = env('PLAID_SECRET');
  const ENV = (env('PLAID_ENV') || 'sandbox').toLowerCase();
  const URL = env('PLAID_URL') || `https://${ENV === 'production' ? 'production' : 'sandbox'}.plaid.com`;
  const COUNTRIES = (env('PLAID_COUNTRIES') || 'CA,US').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const configured = !!(ID && SECRET);
  // Only an https address is ever sent to Plaid; anything else is ignored with a note in the log.
  const rawBack = env('PLAID_REDIRECT_URI');
  const redirect = /^https:\/\/[^\s/]+\/plaid\/return$/.test(rawBack) ? rawBack : '';
  if (rawBack && !redirect) console.error('PLAID_REDIRECT_URI is ignored: it has to look like https://your-address/plaid/return');
  // The address Plaid sends "new transactions" messages to. Only https, and only ever this app's own /plaid/webhook.
  const rawHook = env('PLAID_WEBHOOK_URL'), pub = env('PUBLIC_URL').replace(/\/+$/, '');
  const webhook = /^(off|no|false|0)$/i.test(rawHook) ? ''
    : rawHook ? (/^https:\/\/[^\s/]+\/plaid\/webhook$/.test(rawHook) ? rawHook : '')
    : /^https:\/\/[^\s/]+$/.test(pub) ? pub + '/plaid/webhook' : '';
  if (rawHook && !webhook && !/^(off|no|false|0)$/i.test(rawHook)) console.error('PLAID_WEBHOOK_URL is ignored: it has to look like https://your-address/plaid/webhook');

  // ---------- encryption for access tokens ----------
  let key;
  // The key file, or null when there is none yet. A file that is there but can't be read or is damaged throws:
  // making a new key in its place would lock every bank connection away for good.
  function readKeyFile() {
    let raw; try { raw = fs.readFileSync(keyFile, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw Object.assign(new Error(`Can’t read ${keyFile} (${e.code || e.message})`), { code: 'BAD_KEY' }); }
    const k = Buffer.from(raw.trim(), 'base64');
    if (k.length !== 32 || !/^[A-Za-z0-9+/]+=*$/.test(raw.trim())) throw Object.assign(new Error(`${keyFile} is damaged`), { code: 'BAD_KEY' });
    return k;
  }
  function getKey() {
    if (key) return key;
    const fromEnv = env('BUDGET_IT_KEY');
    if (fromEnv) { key = crypto.createHash('sha256').update(fromEnv).digest(); return key; }
    const found = readKeyFile(); if (found) return (key = found);
    if (!mayMake()) throw Object.assign(new Error(`${keyFile} is missing, and bank connections were sealed with it`), { code: 'BAD_KEY' });
    // Only when there is no file at all: 'wx' never writes over one that appeared in the meantime.
    const fresh = crypto.randomBytes(32);
    try { fs.writeFileSync(keyFile, fresh.toString('base64'), { mode: 0o600, flag: 'wx' }); }
    catch (e) { if (e.code === 'EEXIST') return getKey(); try { if (!fs.readFileSync(keyFile, 'utf8').trim()) fs.unlinkSync(keyFile); } catch {} throw e; }
    return (key = fresh);
  }
  // Why the key can't be used (a message), or null when it's fine or not made yet.
  const keyProblem = () => { if (env('BUDGET_IT_KEY')) return null; try { readKeyFile(); return null; } catch (e) { return e.message; } };
  const forgetKey = () => { key = null; };   // after a restore put a different secret.key in place
  function seal(text) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return 'v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
  }
  function open(box) {
    const b = Buffer.from(String(box).replace(/^v1:/, ''), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }

  // ---------- API calls ----------
  // Errors that mean the bank needs the person to sign in again in Plaid Link (update mode). Nothing else fixes them.
  const LOGIN = new Set(['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'ITEM_LOCKED', 'USER_SETUP_REQUIRED', 'INVALID_CREDENTIALS', 'INVALID_MFA', 'INVALID_UPDATED_USERNAME']);
  const needsLogin = code => LOGIN.has(code);
  async function call(endpoint, body) {
    if (!configured) throw Object.assign(new Error('Plaid isn’t set up yet. Add PLAID_CLIENT_ID and PLAID_SECRET to budget-it.env, then restart.'), { code: 'NOT_CONFIGURED' });
    let r;
    try { onCall(endpoint); } catch {}   // every request to Plaid is counted, so the app can show how many it makes
    try {
      r = await fetch(URL + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: ID, secret: SECRET, ...body }), signal: AbortSignal.timeout(30000) });
    } catch (e) { throw Object.assign(new Error('Couldn’t reach Plaid. Check the laptop’s internet connection.'), { code: 'NETWORK' }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j.error_code || 'PLAID_ERROR';
      const msg = LOGIN.has(code) ? 'Your bank wants you to sign in again. Tap Reconnect.'
        : j.display_message || j.error_message || `Plaid said no (${code}).`;
      throw Object.assign(new Error(msg), { code, status: r.status });
    }
    return j;
  }
  // A new connection asks for up to two years of history (730 days is Plaid's most); banks send what they have.
  // cards: a Reconnect for a bank whose card details are switched on also asks the person to allow them (some banks
  // only share them once allowed). If Plaid refuses that (the product isn't on this Plaid account), it asks without.
  const linkToken = (uid, accessToken, { cards } = {}) => {
    const body = { client_name: 'Budget it', language: 'en', country_codes: COUNTRIES, user: { client_user_id: uid }, ...(redirect ? { redirect_uri: redirect } : {}), ...(webhook ? { webhook } : {}),
      ...(accessToken ? { access_token: accessToken } : { products: ['transactions'], ...(EXTRAS === 'on' ? { optional_products: ['investments'] } : {}), transactions: { days_requested: 730 } }) };
    if (!(accessToken && cards)) return call('/link/token/create', body).then(j => j.link_token);
    return call('/link/token/create', { ...body, additional_consented_products: ['liabilities'] })
      .catch(e => { if (e.code === 'NETWORK' || e.status >= 500) throw e; return call('/link/token/create', body); }).then(j => j.link_token);
  };
  const exchange = publicToken => call('/item/public_token/exchange', { public_token: publicToken });
  const accounts = accessToken => call('/accounts/get', { access_token: accessToken });
  const remove = accessToken => call('/item/remove', { access_token: accessToken });
  // What an investment account holds. Banks without investments (or before you allow it) answer with an error, which is fine.
  // Bills and subscriptions Plaid found. Needs the Recurring Transactions product; without it Plaid says no, which is fine.
  const recurring = accessToken => call('/transactions/recurring/get', { access_token: accessToken, options: { include_personal_finance_category: true } });
  // Point a bank that was connected before (or with another address) at this app's webhook. No address stops the
  // messages: Plaid wants null for that, and answers an empty string with an error.
  const setWebhook = (accessToken, url) => call('/item/webhook/update', { access_token: accessToken, webhook: url || null });
  // A card's statement, minimum payment, due date and interest rates (Plaid's Liabilities). The first call on a bank
  // starts Liabilities' monthly fee for it: only asked for a bank the person switched on.
  const liabilities = (accessToken, accountIds) => call('/liabilities/get', { access_token: accessToken, ...(accountIds && accountIds.length ? { options: { account_ids: accountIds } } : {}) });
  // What a bank shares through Plaid (its products). Free, and asked once a month at most per bank (server.js).
  const institution = instId => call('/institutions/get_by_id', { institution_id: instId, country_codes: COUNTRIES }).then(j => (j && j.institution) || {});
  const holdings = accessToken => call('/investments/holdings/get', { access_token: accessToken });
  // All changes since the cursor: { added, modified, removed, cursor }. Follows has_more for you.
  async function sync(accessToken, cursor, retried) {
    const added = [], modified = [], removed = [];
    let next = cursor || undefined, guard = 0;
    for (;;) {
      let j;
      try { j = await call('/transactions/sync', { access_token: accessToken, cursor: next, count: 500, options: { include_personal_finance_category: true } }); }
      catch (e) { if (e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && !retried) return sync(accessToken, cursor, true); throw e; }
      added.push(...(j.added || [])); modified.push(...(j.modified || [])); removed.push(...(j.removed || []));
      next = j.next_cursor;
      if (!j.has_more || ++guard > 50) break;
    }
    return { added, modified, removed, cursor: next };
  }
  // ---------- checking that a webhook really came from Plaid ----------
  // Plaid signs each message: the Plaid-Verification header is a JWT (ES256) whose key we ask Plaid for by its id, and it
  // carries the SHA-256 of the exact body and when it was sent. Anything that doesn't check out is ignored.
  // key id -> { key, expires, at }. key is null for an id Plaid said it doesn't know, or whose key has expired.
  const keys = new Map();
  let lookups = [];                // when we last asked Plaid for a key: a flood of made-up key ids can't make us ask it a lot
  const KEY_RECHECK = 24 * 3600e3, KEY_UNKNOWN = 3600e3;   // Plaid retires keys now and then: a good one is asked for again after a day, an unknown id after an hour
  const b64json = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  async function keyFor(kid) {
    const now = Date.now(), had = keys.get(kid);
    if (had) {
      if (had.expires && had.expires <= now) return null;   // signed with a key Plaid has retired: never accepted
      if (now - had.at < (had.key ? KEY_RECHECK : KEY_UNKNOWN)) return had.key;
    }
    lookups = lookups.filter(t => now - t < 10 * 60e3);
    if (lookups.length >= 20) return had ? had.key : null;
    lookups.push(now);
    const keep = (key, expires) => { if (keys.size > 50) keys.clear(); keys.set(kid, { key, expires: expires || 0, at: now }); return key; };
    let j;
    try { j = await call('/webhook_verification_key/get', { key_id: kid }); }
    catch (e) {
      // Plaid couldn't be reached, is having a bad minute or says slow down: that says nothing about the key, so nothing
      // is remembered and Plaid sends the message again. (Remembering "unknown" here would refuse every message until a restart.)
      if (e.code === 'NETWORK' || e.status >= 500 || e.status === 429) { if (had && had.key) return had.key; throw e; }
      return keep(null);
    }
    const jwk = j.key || {};
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) return keep(null);
    const expires = jwk.expired_at ? jwk.expired_at * 1000 : 0;
    if (expires && expires <= now) return keep(null, expires);
    return keep(crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' }), expires);
  }
  // -> true when this body, with this header, came from Plaid in the last 5 minutes.
  async function verifyWebhook(rawBody, header) {
    if (!configured || typeof header !== 'string' || header.length > 4096) return false;
    const parts = header.split('.'); if (parts.length !== 3 || !parts.every(x => /^[A-Za-z0-9_-]+$/.test(x))) return false;
    let head, claims; try { head = b64json(parts[0]); claims = b64json(parts[1]); } catch { return false; }
    if (!head || head.alg !== 'ES256' || typeof head.kid !== 'string' || !head.kid || head.kid.length > 200) return false;
    const age = Date.now() / 1000 - Number(claims && claims.iat);
    if (!(age <= 300 && age > -60)) return false;
    const key = await keyFor(head.kid); if (!key) return false;
    const signed = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'));
    if (!signed) return false;
    const want = Buffer.from(String(claims.request_body_sha256 || ''), 'utf8'), got = Buffer.from(crypto.createHash('sha256').update(rawBody).digest('hex'), 'utf8');
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  }
  return { configured, env: ENV, extras: EXTRAS, redirect, webhook, setWebhook, verifyWebhook, needsLogin, forgetKey, keyProblem, seal, open, linkToken, exchange, accounts, remove, holdings, recurring, liabilities, institution, sync };
};
