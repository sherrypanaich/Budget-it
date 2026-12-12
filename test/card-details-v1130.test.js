// v1.13.0: card details from the bank (Plaid Liabilities), switched on bank by bank. The bank's statement balance,
// minimum payment, due date and interest rate fill in a card; typed days still win for the days; a bank that doesn't
// share card details is refused before anything is asked that costs money.
// Run with: node --test test/card-details-v1130.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget');

// ---------- the numbers ----------
const LIAB = { liabilities: { credit: [
  { account_id: 'card1', aprs: [{ apr_type: 'purchase_apr', apr_percentage: 20.99 }, { apr_type: 'cash_apr', apr_percentage: 22.99 }], is_overdue: false,
    last_payment_amount: 300, last_payment_date: '2026-11-20', last_statement_issue_date: '2026-11-25', last_statement_balance: 640.5, minimum_payment_amount: 25, next_payment_due_date: '2026-12-16' },
  { account_id: 'card2', aprs: [{ apr_type: 'purchase_apr', apr_percentage: 'lots' }], last_statement_issue_date: 'soon', last_statement_balance: null, minimum_payment_amount: 10, next_payment_due_date: null },
  { aprs: [] }] } };
const AT = new Date('2026-12-10T15:00:00').getTime();

test('Plaid\'s card details are read field by field, and anything that isn\'t a day or an amount is left out', () => {
  const got = B.plaidCards(LIAB, AT);
  assert.deepEqual(Object.keys(got), ['card1', 'card2']);
  assert.deepEqual(got.card1, { stmtDate: '2026-11-25', stmtBal: 640.5, min: 25, due: '2026-12-16', overdue: false, lastPay: { date: '2026-11-20', a: 300 },
    aprs: [{ type: 'purchase_apr', pct: 20.99 }, { type: 'cash_apr', pct: 22.99 }], apr: 20.99, at: AT });
  assert.deepEqual(got.card2, { stmtDate: null, stmtBal: null, min: 10, due: null, overdue: false, lastPay: null, aprs: [], apr: null, at: AT });
  assert.deepEqual(B.plaidCards({}, AT), {}); assert.deepEqual(B.plaidCards(null, AT), {});
});

const T = (date, acct, m, a) => ({ id: Math.random().toString(36).slice(2), date, acct, m, a, c: 'shopping', note: '' });
const card = more => ({ id: 'visa', name: 'Visa', type: 'Credit card', bal: -900, fromBank: B.plaidCards(LIAB, AT).card1, ...more });
const st = (a, txns = []) => ({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 2000 }, a], txns, budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [] });

test('with no typed days, the bank\'s statement, minimum, due date and rate make the card\'s cycle', () => {
  B.useCats({});
  const s = st(card(), [T('2026-12-01', 'visa', 'Grocery', -259.5)]);
  const c = B.cardCycle(s, s.accounts[1], '2026-12-12');
  assert.equal(c.lastClose, '2026-11-25'); assert.equal(c.stmt, 640.5); assert.equal(c.left, 640.5);
  assert.equal(c.lastDue, '2026-12-16'); assert.equal(c.min, 25); assert.equal(c.late, false);
  assert.equal(c.nextClose, '2026-12-25'); assert.equal(c.fromBank.apr, 20.99);
  assert.deepEqual(c.payNext, { due: '2026-12-16', a: 640.5, days: 4, min: 25 });
  // a payment since the statement comes off what is left, and off the minimum
  const s2 = st(card({ bal: -700 }), [T('2026-12-01', 'visa', 'Grocery', -259.5), T('2026-12-05', 'visa', 'Payment, thank you', 200)]);
  const c2 = B.cardCycle(s2, s2.accounts[1], '2026-12-12');
  assert.equal(c2.left, 440.5); assert.equal(c2.min, 0);
  // after the due day, still owing: late
  assert.equal(B.cardCycle(s, s.accounts[1], '2026-12-18').late, true);
});

test('typed days win for the days, the bank\'s numbers for its own statement, and old bank numbers are not used', () => {
  const s = st(card({ closeDay: 24, dueDay: 15 }));
  const c = B.cardCycle(s, s.accounts[1], '2026-12-12');
  assert.equal(c.lastClose, '2026-11-25', 'within a few days of the typed day: the bank\'s own day');
  assert.equal(c.stmt, 640.5);
  // the bank hasn't sent December's statement yet: the typed days and the worked-out amount are used
  const later = B.cardCycle(s, s.accounts[1], '2026-12-28');
  assert.equal(later.lastClose, '2026-12-24'); assert.equal(later.min, undefined);
  // 45 days without an answer: back to typed days only
  const old = st(card({ closeDay: 25, fromBank: { ...B.plaidCards(LIAB, AT).card1, at: new Date('2026-10-01T12:00:00').getTime() } }));
  const o = B.cardCycle(old, old.accounts[1], '2026-12-12'); assert.equal(o.min, undefined); assert.equal(o.fromBank, undefined);
  // no typed days and no bank numbers: no cycle, as before
  const none = st({ id: 'visa', name: 'Visa', type: 'Credit card', bal: -900 }); assert.equal(B.cardCycle(none, none.accounts[1], '2026-12-12'), null);
});

test('the bank saying overdue makes it late even before the worked-out due day', () => {
  const s = st(card({ fromBank: { ...B.plaidCards(LIAB, AT).card1, overdue: true } }));
  assert.equal(B.cardCycle(s, s.accounts[1], '2026-12-12').late, true);
});

// ---------- the server ----------
const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-cards-'));
const DATA = path.join(DIR, 'data');
const calls = [];
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'); calls.push({ path: req.url, body: j, bank: j.access_token });
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/accounts/get') return send(200, { accounts: [{ account_id: j.access_token + '-card', mask: '3141', type: 'credit', subtype: 'credit card', name: 'Card', balances: { current: 900, limit: 5000 } }] });
    if (req.url === '/transactions/sync') return send(200, { added: [], modified: [], removed: [], next_cursor: 'c1', has_more: false });
    if (req.url === '/institutions/get_by_id') return send(200, { institution: { institution_id: j.institution_id, products: j.institution_id === 'ins_yes' || j.institution_id === 'ins_ask' ? ['transactions', 'liabilities'] : ['transactions'] } });
    if (req.url === '/liabilities/get') {
      if (j.access_token === 'acc-ask') return send(400, { error_code: 'ADDITIONAL_CONSENT_REQUIRED', error_message: 'consent' });
      return send(200, { accounts: [], liabilities: { credit: [{ ...LIAB.liabilities.credit[0], account_id: j.access_token + '-card' }] } });
    }
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    send(200, {});
  });
});
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
let PORT, proc, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': '10.8.0.9', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const n = what => calls.filter(c => c.path === what).length;

before(async () => {
  PORT = await freePort();
  const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', BANK_HOURS: '', PLAID_EXTRAS: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: 'off', PLAID_START_SYNC_MS: '600000', BUDGET_IT_KEY: 'test-key' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  const k = crypto.createHash('sha256').update('test-key').digest();
  const seal = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv), enc = Buffer.concat([c.update(t), c.final()]); return 'v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'); };
  const users = JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'), 'utf8')).users, ana = Object.keys(users).find(id => users[id].name === 'Ana');
  const now = Date.now(), bank = (name, inst, instId) => ({ uid: ana, token: seal('acc-' + name), cursor: 'c1', inst, instId, at: 1, syncedAt: now, triedAt: now });
  const acct = (name, inst) => ({ id: 'p_acc-' + name + '-card', item: 'item-' + name, name: inst + ' card', inst, type: 'Credit card', bal: -900, shared: false });
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ people: { [ana]: { accounts: [acct('yes', 'Maple Card Co'), acct('no', 'Prairie Bank'), acct('ask', 'Lakeside Bank')], txns: [] } },
    items: { 'item-yes': bank('yes', 'Maple Card Co', 'ins_yes'), 'item-no': bank('no', 'Prairie Bank', 'ins_no'), 'item-ask': bank('ask', 'Lakeside Bank', 'ins_ask') } }));
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
  cookie = (await api('POST', '/api/login', { name: 'Ana', password: 'ana-password' })).cookie;
  assert.ok(cookie);
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakePlaid.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('card details are off until switched on: an update never asks for them', async () => {
  const r = await api('POST', '/api/plaid/sync');
  assert.equal(r.status, 200);
  assert.equal(n('/liabilities/get'), 0);
  const it = r.data.items.find(i => i.id === 'item-yes');
  assert.deepEqual({ on: it.cards.on, paying: it.cards.paying }, { on: false, paying: false });
});

test('a bank that doesn\'t share card details is refused, and nothing that costs money is asked', async () => {
  const before = n('/liabilities/get');
  const r = await api('POST', '/api/plaid/card-details', { item: 'item-no', on: true });
  assert.equal(r.status, 400); assert.match(r.data.error, /Prairie Bank doesn’t share card details through Plaid/);
  assert.equal(n('/liabilities/get'), before); assert.equal(n('/institutions/get_by_id'), 1);
  // the answer is kept: asking again doesn't ask Plaid again
  await api('POST', '/api/plaid/card-details', { item: 'item-no', on: true }); assert.equal(n('/institutions/get_by_id'), 1);
  assert.equal((await api('POST', '/api/plaid/card-details', { item: 'item-no', on: 'yes' })).status, 400);
});

test('switched on, the bank\'s statement, minimum, due date and rate land on the card', async () => {
  const r = await api('POST', '/api/plaid/card-details', { item: 'item-yes', on: true });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.match(r.data.msg, /Card details are on for Maple Card Co: 1 card now shows/);
  const a = r.data.state.accounts.find(x => x.id === 'p_acc-yes-card');
  assert.equal(a.fromBank.stmtBal, 640.5); assert.equal(a.fromBank.min, 25); assert.equal(a.fromBank.due, '2026-12-16');
  assert.equal(a.apr, 20.99); assert.equal(a.aprBank, true);
  const it = r.data.items.find(i => i.id === 'item-yes');
  assert.equal(it.cards.on, true); assert.equal(it.cards.paying, true); assert.ok(it.extras.includes('card details'));
  // only its credit cards are asked about
  const call = calls.filter(c => c.path === '/liabilities/get').pop(); assert.deepEqual(call.body.options, { account_ids: ['acc-yes-card'] });
  // asked again only once a day, not at every update... but Update asks right away
  const k = n('/liabilities/get'); await api('POST', '/api/plaid/sync'); assert.equal(n('/liabilities/get'), k + 1);
});

test('a bank that wants it allowed first says so, and Reconnect asks for it', async () => {
  const r = await api('POST', '/api/plaid/card-details', { item: 'item-ask', on: true });
  assert.equal(r.status, 200); assert.match(r.data.msg, /tap Reconnect on Lakeside Bank/);
  assert.equal(r.data.items.find(i => i.id === 'item-ask').cards.note, 'allow');
  await api('POST', '/api/plaid/link-token', { item: 'item-ask' });
  const lt = calls.filter(c => c.path === '/link/token/create').pop(); assert.deepEqual(lt.body.additional_consented_products, ['liabilities']);
  await api('POST', '/api/plaid/link-token', { item: 'item-no' });
  assert.equal(calls.filter(c => c.path === '/link/token/create').pop().body.additional_consented_products, undefined);
});

test('switched off, it stops asking and says the fee runs until the bank is connected again', async () => {
  const r = await api('POST', '/api/plaid/card-details', { item: 'item-yes', on: false });
  assert.equal(r.status, 200); assert.match(r.data.msg, /Plaid keeps charging its monthly fee/);
  const k = n('/liabilities/get'); await api('POST', '/api/plaid/sync'); assert.equal(n('/liabilities/get'), k);
});
