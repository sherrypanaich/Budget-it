// A new bank's history, end to end against a fake Plaid that answers like the real one: the last month on the first
// update and the older history on a later one. Only charges from around the day the bank was connected wait in
// "New from your bank"; a bills lookup that fails doesn't fail the update; and after a restart the banks that missed
// their turn are updated without waiting for the next round. Run with: node --test
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget');

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-history-'));
const DATA = path.join(DIR, 'data');
const day = n => B.ymd(new Date(Date.now() - n * 864e5));
const calls = [];
let billsDown = false;

const tx = (id, acct, amount, name, date, o = {}) => ({ transaction_id: id, account_id: acct, amount, name, merchant_name: name, date, pending: false, personal_finance_category: { primary: 'GENERAL_MERCHANDISE', detailed: 'GENERAL_MERCHANDISE_OTHER' }, ...o });
// What each bank sends, by cursor. '' is the first update: about a month. c1 is the older history, with one new charge.
const SYNC = {
  'acc-one': {
    '': [tx('m1', 'chk', 12, 'Tim Hortons', day(2)), tx('m2', 'chk', 80, 'Loblaws', day(10)), tx('m3', 'cc', 45, 'Pho Hoa', day(20)), tx('m4', 'cc', 30, 'Indigo', day(28))],
    c1: [tx('h1', 'chk', 60, 'Old Bookshop', day(45)), tx('h2', 'cc', 900, 'Air Canada', day(200)), tx('h3', 'chk', 15, 'Corner Store', day(400)), tx('n1', 'cc', 22, 'Bar Raval', day(0))],
    // a card payment: both sides arrive together, while the bills lookup is down
    c2: [tx('pay-out', 'chk', 300, 'Payment to Visa', day(1)), tx('pay-in', 'cc', -300, 'Payment thank you', day(1))],
    // while the app was off
    c3: [tx('late1', 'chk', 9, 'Bakery', day(0))]
  },
  'acc-two': { '': [tx('z1', 'chk9', 5, 'Parking', day(1))] }
};
const NEXT = { '': 'c1', c1: 'c2', c2: 'c3', c3: 'c4' };
const ACCOUNTS = {
  'acc-one': [['chk', '1111', 'depository', 'checking', 'Chequing'], ['cc', '2222', 'credit', 'credit card', 'Maple Visa']],
  'acc-two': [['chk9', '9999', 'depository', 'checking', 'Other Chequing']]
};
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'); calls.push({ path: req.url, body: j });
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    if (req.url === '/item/public_token/exchange') return send(200, { access_token: 'acc-' + j.public_token, item_id: 'item-' + j.public_token });
    if (req.url === '/accounts/get') return send(200, { accounts: ACCOUNTS[j.access_token].map(([account_id, mask, type, subtype, name]) => ({ account_id, mask, type, subtype, name, balances: { current: 100 } })) });
    if (req.url === '/transactions/sync') { const cur = j.cursor || ''; return send(200, { added: SYNC[j.access_token][cur] || [], modified: [], removed: [], next_cursor: NEXT[cur] || cur, has_more: false }); }
    if (req.url === '/transactions/recurring/get') return billsDown ? req.socket.destroy() : send(200, { outflow_streams: [], inflow_streams: [] });
    send(200, {});
  });
});

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const wait = ms => new Promise(ok => setTimeout(ok, ms));
let PORT, proc, env, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': '10.7.0.1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
const state = async () => (await api('GET', '/api/state')).data;
let log = '';
const start = async () => {
  log = '';
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('server did not start: ' + log)), 15000);
    const on = d => { log += d; if (/running at/.test(log)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + log))); });
};
const stop = async () => { if (!proc) return; const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; proc = null; };
const by = (st, plaidId) => st.txns.find(t => t.plaidId === plaidId);

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: 'off', PLAID_START_SYNC_MS: '300', BUDGET_IT_KEY: 'test-key' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  await start();
  assert.equal((await api('POST', '/api/login', { name: 'Ana', password: 'ana-password' })).status, 200);
});
after(async () => {
  await stop(); fakePlaid.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('a new bank: only the last two weeks wait in "New from your bank"', async () => {
  const r = await api('POST', '/api/plaid/exchange', { public_token: 'one', institution: 'Maple Bank', institution_id: 'ins_1' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const st = r.data.state;
  assert.deepEqual(st.txns.filter(t => t.fresh).map(t => t.plaidId).sort(), ['m1', 'm2']);
});

test('the older history comes on a later update, and none of it waits to be checked', async () => {
  const r = await api('POST', '/api/plaid/sync');
  assert.equal(r.status, 200); assert.match(r.data.msg, /4 new/);
  const st = r.data.state;
  assert.equal(st.txns.length, 8, 'the history is all there');
  for (const id of ['h1', 'h2', 'h3']) assert.equal(by(st, id).fresh, false, `${by(st, id).m} from ${by(st, id).date} is history, not news`);
  assert.equal(by(st, 'n1').fresh, true, 'a charge from today still waits');
  assert.deepEqual(st.txns.filter(t => t.fresh).map(t => t.plaidId).sort(), ['m1', 'm2', 'n1']);
});

test('a bills lookup that fails doesn’t fail the update: the charges come in once and transfers are matched', async () => {
  billsDown = true;
  const r = await api('POST', '/api/plaid/sync').finally(() => { billsDown = false; });
  assert.equal(r.status, 200); assert.match(r.data.msg, /2 new/, r.data.msg);
  assert.equal(r.data.items[0].error, null, 'the bank isn’t shown as broken');
  const st = r.data.state;
  assert.equal(by(st, 'pay-out').c, 'transfer'); assert.equal(by(st, 'pay-in').c, 'transfer');
  assert.equal(by(st, 'pay-out').pair, by(st, 'pay-in').id);
});

test('after a restart, banks that missed their turn are updated right away, and old history from before 1.4 stops waiting', async () => {
  // a second bank, updated a moment ago: it is not asked again at the start
  assert.equal((await api('POST', '/api/plaid/exchange', { public_token: 'two', institution: 'Other Bank', institution_id: 'ins_2' })).status, 200);
  await wait(700); await stop();
  const file = path.join(DATA, 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(db.items['item-one'].cursor, 'c3');
  db.items['item-one'].syncedAt = db.items['item-one'].triedAt = Date.now() - 25 * 3600e3;   // the app was off for its last turn (once a day)
  const s = Object.values(db.people)[0];
  // what 1.3 did: the history that came on the second update was all marked new
  for (const id of ['h1', 'h2', 'h3']) s.txns.find(t => t.plaidId === id).fresh = true;
  delete db.historySettled;   // a database 1.4 hasn't started with yet
  fs.writeFileSync(file, JSON.stringify(db));
  const before = calls.length;
  await start();
  assert.match(log, /3 older charges from before a bank was connected no longer wait/);
  await wait(1500);
  const st = (await state()).state;
  assert.ok(by(st, 'late1'), 'the charge from while the app was off came in without anyone asking');
  assert.equal(by(st, 'late1').fresh, true);
  for (const id of ['h1', 'h2', 'h3']) assert.equal(by(st, id).fresh, false);
  assert.equal(by(st, 'm1').fresh, true, 'charges from since the bank was connected still wait');
  const asked = calls.slice(before).filter(c => c.path === '/transactions/sync').map(c => c.body.access_token);
  assert.deepEqual(asked, ['acc-one'], 'only the bank that was overdue');
});
