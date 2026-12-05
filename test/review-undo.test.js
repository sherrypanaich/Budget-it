// Undo during a bank update (BI-1) and what a restore does with assistant keys and banks (BI-5),
// inside this process with a pretend Plaid. Run with: node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-undo-'));
const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const tx = (id, amount, name, date) => ({ transaction_id: id, account_id: 'chk', amount, name, merchant_name: name, date, pending: false });
// The second update is slow, so an Undo lands while it waits on Plaid
const fake = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
  const j = JSON.parse(b || '{}'), send = (x, ms = 0) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); }, ms);
  if (req.url === '/item/public_token/exchange') return send({ access_token: 'acc-' + j.public_token, item_id: 'item-' + j.public_token });
  if (req.url === '/accounts/get') return send({ accounts: [{ account_id: 'chk', mask: '1111', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 100 } }] });
  if (req.url === '/transactions/sync') { const cur = j.cursor || '';
    return send({ added: cur === '' ? [tx('a1', 10, 'First', day(2))] : cur === 'c1' ? [tx('a2', 99, 'Second Big Charge', day(0))] : [], modified: [], removed: [], next_cursor: cur === '' ? 'c1' : 'c2', has_more: false }, cur === 'c1' ? 400 : 0); }
  send({ outflow_streams: [], inflow_streams: [] });
}); });
let S;
before(async () => {
  await new Promise(ok => fake.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { DATA_DIR: DIR, PLAID_URL: 'http://127.0.0.1:' + fake.address().port, PLAID_CLIENT_ID: 'x', PLAID_SECRET: 'y', PLAID_ENV: 'sandbox', PLAID_WEBHOOK_URL: 'off', BUDGET_IT_KEY: 'undo-test-key', UPDATE_CHECK: 'off' });
  S = require('../server.js');
});
after(() => { fake.close(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test('Undo while a bank update is running keeps the new charge, and the next update adds nothing twice', async () => {
  const uid = 'u_undo';
  await S.connectItem(uid, 'one', 'Test Bank', 'ins_1');
  S.applyOp(uid, 'txn.add', { amount: 5, m: 'Coffee' });   // something to undo
  const p = S.syncAll(uid);
  await new Promise(r => setTimeout(r, 150));
  assert.equal(S.applyOp(uid, 'undo').msg, 'Undone');
  await p;
  const names = () => S._db().people[uid].txns.map(t => t.m);
  assert.ok(names().includes('Second Big Charge'), 'the charge from the update is kept: ' + names());
  assert.ok(!names().includes('Coffee'), 'and the undo still happened');
  const again = await S.syncAll(uid);
  assert.equal(again.added, 0);
  assert.equal(names().filter(m => m === 'Second Big Charge').length, 1);
});

test('a restore keeps today’s assistant keys, and says which banks it no longer shows', () => {
  const oauth = path.join(DIR, 'oauth.json');
  const now = { clients: {}, codes: {}, tokens: { hashNow: { uid: 'u_undo', kind: 'key', at: Date.now() } } };
  fs.writeFileSync(oauth, JSON.stringify(now));
  const old = { clients: {}, codes: {}, tokens: { hashRemovedSince: { uid: 'u_undo', kind: 'key', at: Date.now() - 864e5 } } };
  const db = JSON.parse(JSON.stringify(S._db())); db.items = {};   // the backup is from before the bank was connected
  const zip = S.zipWrite([{ name: 'db.json', data: Buffer.from(JSON.stringify(db)) }, { name: 'oauth.json', data: Buffer.from(JSON.stringify(old)) }]);
  const r = S.restoreBackup(zip);
  const after = JSON.parse(fs.readFileSync(oauth, 'utf8'));
  assert.ok(after.tokens.hashNow, 'the key made since stays');
  assert.equal(after.tokens.hashRemovedSince, undefined, 'the key removed since stays removed');
  assert.deepEqual(r.assistants, { kept: 1, fromBackup: 0 });
  assert.ok(Array.isArray(r.lostBanks) && r.lostBanks.some(b => /Test Bank/.test(JSON.stringify(b))), JSON.stringify(r.lostBanks));
});
