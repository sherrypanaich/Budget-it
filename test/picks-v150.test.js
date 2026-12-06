// v1.5.0: the money calendar, card statement dates, money coming back, return-by dates, reports, purchases tapped
// on the phone (never counted twice with the bank's copy), home and away (the PIN), and MCP 2026-07-28.
// Run with: node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget.js');
const makeOps = require('../ops');
const sample = require('../sample.js');

// ---------------------------------------------------------------- the money math, on its own
const T = '2026-12-04';
const base = () => ({
  accounts: [
    { id: 'chq', name: 'Chequing', type: 'Chequing', bal: 1000 },
    { id: 'visa', name: 'Visa', type: 'Credit card', bal: -600, mask: '7710' }],
  txns: [], budgets: {}, rules: [], goals: [], bills: [], rates: {}, rollover: {}
});
const opsFor = () => makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;

test('card statement dates: what the last statement left and when the next payment is due', () => {
  const s = base(); Object.assign(s.accounts[1], { closeDay: 15, dueDay: 8 });
  // bought $200 since the statement closed on Nov 15, so $400 was on it
  s.txns.push({ id: 'a', acct: 'visa', date: '2026-11-20', a: -200, m: 'Store', c: 'shopping' });
  const c = B.cardCycle(s, s.accounts[1], T);
  assert.equal(c.lastClose, '2026-11-15');
  assert.equal(c.lastDue, '2026-12-08');
  assert.equal(c.stmt, 400);
  assert.equal(c.left, 400);
  assert.equal(c.payNext.due, '2026-12-08');
  assert.equal(c.payNext.days, 4);
  // paid it: nothing left on the statement, the next one is a guess of what's owed now
  s.txns.push({ id: 'b', acct: 'visa', date: '2026-12-01', a: 400, m: 'Payment', c: 'transfer' });
  s.accounts[1].bal = -200;
  const d = B.cardCycle(s, s.accounts[1], T);
  assert.equal(d.left, 0); assert.equal(d.paid, true); assert.equal(d.payNext.due, '2027-01-08'); assert.equal(d.payNext.estimate, true);
  // only a due day: the statement closes 21 days before it
  const e = B.cardCycle({ ...s, accounts: [{ ...s.accounts[1], closeDay: undefined }] }, { ...s.accounts[1], closeDay: undefined }, T);
  assert.equal(e.lastClose, '2026-11-17');
  // a card with no dates, or not a card, has no cycle
  assert.equal(B.cardCycle(s, s.accounts[0], T), null);
});

test('safe to spend only takes off the card payment that is due before payday', () => {
  const s = base();
  // paid on the 15th each month: next payday Dec 15
  s.txns.push({ id: 'p1', acct: 'chq', date: '2026-10-15', a: 2000, m: 'Payroll', c: 'income' }, { id: 'p2', acct: 'chq', date: '2026-11-15', a: 2000, m: 'Payroll', c: 'income' });
  assert.equal(B.safeToSpend(s, T).cards, -600, 'no dates: the whole balance');
  // statement closed Nov 20 for $600, due Dec 20, after payday: nothing has to come out before then
  Object.assign(s.accounts[1], { closeDay: 20, dueDay: 20 });
  assert.equal(B.safeToSpend(s, T).cards, 0);
  // due Dec 10, before payday: the statement comes out
  Object.assign(s.accounts[1], { closeDay: 13, dueDay: 10 });
  assert.equal(B.safeToSpend(s, T).cards, -600);
});

test('the money calendar: card payments on their due day, planned purchases, the lowest point', () => {
  const s = base(); Object.assign(s.accounts[1], { closeDay: 15, dueDay: 8 });
  s.planned = [{ id: 'p1', n: 'Tires', a: 300, date: '2026-12-10' }];
  const f = B.forecast(s, T, { days: 14 });
  assert.equal(f.start, 1000);
  assert.equal(f.days.length, 15);
  const on8 = f.days.find(d => d.date === '2026-12-08');
  assert.ok(on8.items.some(i => i.kind === 'card' && i.a === -600), JSON.stringify(on8));
  const on10 = f.days.find(d => d.date === '2026-12-10');
  assert.ok(on10.items.some(i => i.kind === 'planned' && i.a === -300));
  assert.equal(f.low.bal, 100);
  assert.equal(f.tight, false);
  const ok = B.afford(s, T, 50, '2026-12-11');
  assert.equal(ok.ok, true);
  const no = B.afford(s, T, 500, '2026-12-11');
  assert.equal(no.ok, false);
});

test('money coming back is ticked off by the credit, and the credit takes the purchase’s category', () => {
  const s = base(), OPS = opsFor();
  s.txns.push({ id: 'buy', acct: 'visa', date: '2026-11-20', a: -129.99, m: 'BEST BUY #123', c: 'shopping' });
  OPS['txn.refund'](s, { id: 'buy' });
  assert.equal(s.txns[0].refund.a, 129.99);
  assert.equal(B.refundsWaiting(s, T)[0].days, 0);
  assert.equal(B.refundsWaiting(s, '2026-12-20')[0].late, true);
  // a credit from somewhere else for another amount isn't it
  s.txns.push({ id: 'x', acct: 'visa', date: '2026-12-01', a: 20, m: 'Cashback', c: 'income' });
  assert.equal(B.matchRefunds(s), 0);
  s.txns.push({ id: 'back', acct: 'visa', date: '2026-12-02', a: 129.99, m: 'Best Buy', c: 'income' });
  assert.equal(B.matchRefunds(s), 1);
  assert.equal(s.txns[0].refund.got, 'back');
  assert.equal(s.txns.find(t => t.id === 'back').c, 'shopping');
  assert.equal(B.refundsWaiting(s, T).length, 0);
});

test('return-by dates show under Needs you two days before, with a readable day', () => {
  const s = base(), OPS = opsFor();
  s.txns.push({ id: 'buy', acct: 'visa', date: '2026-11-30', a: -80, m: 'Shoes', c: 'shopping' });
  OPS['txn.dates'](s, { id: 'buy', returnBy: '2026-12-06', warranty: '2027-11-30' });
  const n = B.needsYou(s, T).find(x => x.kind === 'return');
  assert.match(n.title, /Return Shoes in 2 days/);
  assert.match(n.body, /December 6/);
  assert.equal(B.needsYou(s, '2026-12-03').filter(x => x.kind === 'return').length, 0, 'three days before: not yet');
  assert.equal(B.warranties(s, T)[0].until, '2027-11-30');
  OPS['txn.dates'](s, { id: 'buy', returned: true });
  assert.equal(B.returnsDue(s, T).length, 0);
});

test('a return day or warranty that cannot be right is refused, and the answer never promises a reminder that will not come', () => {
  const s = base(), OPS = opsFor();   // today is T
  s.txns.push({ id: 'buy', acct: 'visa', date: '2026-11-30', a: -80, m: 'Shoes', c: 'shopping' });
  assert.throws(() => OPS['txn.dates'](s, { id: 'buy', returnBy: '2026-11-01' }), /can’t be before the day you bought it \(2026-11-30\)/);
  assert.throws(() => OPS['txn.dates'](s, { id: 'buy', warranty: '2025-11-30' }), /warranty can’t end before the day you bought it/);
  assert.throws(() => OPS['txn.dates'](s, { id: 'buy', returnBy: '2062-12-20' }), /year 2062 doesn’t look right/);
  assert.throws(() => OPS['txn.dates'](s, { id: 'buy', warranty: '2090-11-30' }), /year 2090 doesn’t look right/);
  assert.equal(s.txns.find(t => t.id === 'buy').returnBy, undefined, 'nothing was saved');
  assert.match(OPS['txn.dates'](s, { id: 'buy', returnBy: '2026-12-01' }), /That day has passed, so there’s no reminder/);
  assert.match(OPS['txn.dates'](s, { id: 'buy', returnBy: T }), /That’s today, so it’s under Needs you now/);
  assert.match(OPS['txn.dates'](s, { id: 'buy', returnBy: '2026-12-30', warranty: '2031-11-30' }), /^Return by 2026-12-30\. You’ll be reminded 2 days before\. Warranty until 2031-11-30\.$/);
  assert.equal(OPS['txn.dates'](s, { id: 'buy', returnBy: '', warranty: '' }), 'Saved');
});

test('a tap and the bank’s copy: matched on amount, card, a few days and the name', () => {
  const s = base();
  s.txns.push({ id: 'tap', acct: 'visa', date: T, a: -6.75, m: 'Starbucks', c: 'coffee', manual: true, tap: { at: 1, acct: 'visa' } });
  assert.equal(B.tapFor(s, { acct: 'visa', date: '2026-12-05', a: -6.75 }, 'STARBUCKS #4421')?.id, 'tap');
  assert.equal(B.tapFor(s, { acct: 'chq', date: T, a: -6.75 }, 'Starbucks'), null, 'another account');
  assert.equal(B.tapFor(s, { acct: 'visa', date: '2026-12-12', a: -6.75 }, 'Starbucks'), null, 'too many days later');
  assert.equal(B.tapFor(s, { acct: 'visa', date: T, a: -7.75 }, 'Starbucks')?.id, 'tap', 'a tip added when it posted');
  assert.equal(B.tapFor(s, { acct: 'visa', date: T, a: -60 }, 'Esso'), null);
  // two taps of the same amount with nothing else to tell them apart: neither is guessed
  const t2 = base();
  t2.txns.push({ id: 'a', acct: 'cash', date: T, a: -5, m: 'Coffee', tap: { at: 1 } }, { id: 'b', acct: 'cash', date: T, a: -5, m: 'Parking', tap: { at: 2 } });
  assert.equal(B.tapFor(t2, { acct: 'visa', date: T, a: -5 }, 'Bakery'), null);
});

test('reports: in, out, kept, by store and needs against wants', () => {
  const s = base();
  s.txns.push(
    { id: '1', acct: 'chq', date: '2026-11-01', a: 3000, m: 'Payroll', c: 'income' },
    { id: '2', acct: 'chq', date: '2026-11-02', a: -1500, m: 'Rent', c: 'home' },
    { id: '3', acct: 'visa', date: '2026-11-03', a: -200, m: 'Loblaws', c: 'groceries' },
    { id: '4', acct: 'visa', date: '2026-11-10', a: -100, m: 'Loblaws', c: 'groceries' },
    { id: '5', acct: 'visa', date: '2026-11-11', a: -300, m: 'Bar', c: 'dining' },
    { id: '6', acct: 'visa', date: '2026-12-01', a: -999, m: 'Not in range', c: 'shopping' });
  const r = B.report(s, '2026-11-01', '2026-11-30');
  assert.equal(r.earned, 3000); assert.equal(r.spent, 2100); assert.equal(r.kept, 900);
  assert.deepEqual(r.places.find(p => p.name === 'Loblaws'), { name: 'Loblaws', total: 300, count: 2, cat: 'groceries' });
  assert.equal(r.nww.needs, 1800); assert.equal(r.nww.wants, 300); assert.equal(r.nww.pct.savings, 30);
  const c = B.recap(s, '2026-11');
  assert.equal(c.top.spent, 1500); assert.equal(c.kept, 900);
});

// ---------------------------------------------------------------- the app, end to end
const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-v150-'));
const DATA = path.join(DIR, 'data');
let next = { added: [], modified: [], removed: [] }, cursor = 0, slow = 0, sticky = false;
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', async () => {
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    if (req.url === '/item/public_token/exchange') return send(200, { access_token: 'acc-1', item_id: 'item-1' });
    if (req.url === '/accounts/get') return send(200, { accounts: [
      { account_id: 'chk', mask: '1111', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 1000 } },
      { account_id: 'card', mask: '9999', type: 'credit', subtype: 'credit card', name: 'Visa', balances: { current: 300 } }] });
    if (req.url === '/transactions/sync') {
      if (slow) await new Promise(ok => setTimeout(ok, slow));
      // what the bank has now, sent once; a sync that comes back while another is reading sees it too unless serialized
      const out = next; if (!sticky) next = { added: [], modified: [], removed: [] };
      return send(200, { ...out, next_cursor: 'c' + (++cursor), has_more: false });
    }
    if (req.url === '/transactions/recurring/get') return send(200, { outflow_streams: [], inflow_streams: [] });
    send(200, {});
  });
});
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
let PORT, proc, env, cookie = '';
const HOME = '10.8.0.1', AWAY = '203.0.113.9';
const req = async (method, url, body, { from = HOME, jar = true, headers = {}, ck } = {}) => {
  const c = ck ?? cookie;
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': from, 'Content-Type': 'application/json', ...(c ? { Cookie: c } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set && jar) cookie = set.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null), cookie: set ? set.split(';')[0] : null };
};
const state = async () => (await req('GET', '/api/state')).data.state;
const day = () => new Date().toISOString().slice(0, 10);
const charge = (id, amount, name, more = {}) => ({ transaction_id: id, account_id: 'card', amount, name, merchant_name: name, date: day(), pending: false, ...more });
const sync = () => req('POST', '/api/plaid/sync');
const mine = (s, f) => s.txns.filter(f);

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: '', BUDGET_IT_KEY: 'test-key',
    HOME_IP_CHECK: 'off', HOME_IPS: '', HOME_IT_URL: '' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
  assert.equal((await req('POST', '/api/login', { name: 'Ana', password: 'ana-password' })).status, 200);
  assert.equal((await req('POST', '/api/plaid/link-token')).status, 200);
  assert.equal((await req('POST', '/api/plaid/exchange', { public_token: 'one', institution: 'Maple Bank' })).status, 200);
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakePlaid.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

let tapKey;
const tap = (body, key = tapKey) => fetch(`http://127.0.0.1:${PORT}/api/tap`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));

test('the shortcut’s key adds a purchase that waits for the bank, and only that', async () => {
  const k = await req('POST', '/api/tap/key');
  assert.equal(k.status, 200); assert.match(k.data.key, /^bit_/); tapKey = k.data.key;
  assert.equal((await tap({ amount: '12.50', merchant: 'Tim Hortons' }, 'bit_wrong')).status, 401);
  const a = await tap({ amount: '$12.50', merchant: 'Tim Hortons', card: 'Visa ••9999' });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  // the shortcut ran twice for one payment
  const b = await tap({ amount: '12.50', merchant: 'Tim Hortons', card: 'Visa ••9999' });
  assert.equal(b.data.id, a.data.id);
  const s = await state();
  const t = mine(s, x => x.m === 'Tim Hortons');
  assert.equal(t.length, 1); assert.equal(t[0].a, -12.5); assert.equal(t[0].tap.acct, 'p_card');
  // the key can't read anything
  const r = await fetch(`http://127.0.0.1:${PORT}/api/state`, { headers: { Authorization: 'Bearer ' + tapKey } });
  assert.equal(r.status, 401);
});

test('the bank’s pending copy and then its posted copy go into the tap: one purchase all along', async () => {
  next.added = [charge('p1', 12.5, 'TIM HORTONS #0451', { pending: true })];
  await sync();
  let s = await state(), t = mine(s, x => x.a === -12.5);
  assert.equal(t.length, 1, JSON.stringify(t));
  assert.equal(t[0].plaidId, 'p1'); assert.equal(t[0].pending, true); assert.ok(!t[0].tap);
  // posted with a new id (and the pending one taken back), like Plaid does
  next = { added: [charge('f1', 12.5, 'TIM HORTONS #0451', { pending_transaction_id: 'p1' })], modified: [], removed: [{ transaction_id: 'p1' }] };
  await sync();
  s = await state(); t = mine(s, x => x.a === -12.5);
  assert.equal(t.length, 1, JSON.stringify(t));
  assert.equal(t[0].plaidId, 'f1'); assert.ok(!t[0].pending);
  // the bank sends the same charge again: still one
  next.added = [charge('f1', 12.5, 'TIM HORTONS #0451')];
  await sync();
  assert.equal(mine(await state(), x => x.a === -12.5).length, 1);
});

test('a pending charge that posts under a new id, with nothing linking the two, is still one charge', async () => {
  // not every bank tells Plaid which pending charge a posted one came from: the pending one is taken back and a new one added
  next = { added: [charge('up1', 23.4, 'Bulk Barn', { pending: true }), charge('up2', 8, 'Corner Cafe', { pending: true }), charge('up3', 8, 'Corner Cafe', { pending: true })], modified: [], removed: [] };
  await sync();
  let s = await state(), t = mine(s, x => x.m === 'Bulk Barn');
  assert.equal(t.length, 1); assert.equal(t[0].pending, true);
  assert.equal((await req('POST', '/api/op', { op: 'txn.update', args: { id: t[0].id, c: 'household', note: 'for the party' } })).status, 200);
  const id = t[0].id;
  // it posts: new id, no pending_transaction_id, the pending one removed. Two cafe charges of the same amount post as one.
  next = { added: [charge('uf1', 23.4, 'Bulk Barn'), charge('uf2', 8, 'Corner Cafe')], modified: [], removed: [{ transaction_id: 'up1' }, { transaction_id: 'up2' }, { transaction_id: 'up3' }] };
  await sync();
  s = await state(); t = mine(s, x => x.m === 'Bulk Barn');
  assert.equal(t.length, 1, JSON.stringify(t));
  assert.equal(t[0].id, id, 'the same charge'); assert.equal(t[0].plaidId, 'uf1'); assert.ok(!t[0].pending);
  assert.equal(t[0].c, 'household', 'the category the person picked stays'); assert.equal(t[0].note, 'for the party');
  // the cafe: one posted charge carries on one of the two pending ones, the other pending one is gone
  assert.equal(mine(s, x => x.m === 'Corner Cafe').length, 1);
  // a different amount is not taken for the same charge: the pending one goes and the posted one is new
  next = { added: [charge('up4', 40, 'Pizzeria', { pending: true })], modified: [], removed: [] }; await sync();
  next = { added: [charge('uf4', 48, 'Pizzeria')], modified: [], removed: [{ transaction_id: 'up4' }] }; await sync();
  t = mine(await state(), x => x.m === 'Pizzeria'); assert.equal(t.length, 1); assert.equal(t[0].a, -48); assert.equal(t[0].plaidId, 'uf4');
  next = { added: [], modified: [], removed: [] };
});

test('a tap that comes after the bank’s copy is that charge, not a second one', async () => {
  next.added = [charge('s1', 30, 'Shoppers Drug Mart')];
  await sync();
  const r = await tap({ amount: '30', merchant: 'Shoppers Drug Mart', card: '9999' });
  assert.match(r.data.msg, /Already in from your bank/);
  assert.equal(mine(await state(), x => x.a === -30).length, 1);
});

test('updates that overlap (the daily one and the bank’s message at once) never add a charge twice', async () => {
  // each overlapping update is sent the new charge (they all ask from the same place); only one may add it
  slow = 300; sticky = true;
  next.added = [charge('o1', 44.44, 'Esso')];
  await Promise.all([sync(), sync(), sync()]);
  slow = 0; sticky = false; next = { added: [], modified: [], removed: [] };
  assert.equal(mine(await state(), x => x.plaidId === 'o1').length, 1);
});

test('away from home with the lock on, Budget it asks for the PIN; at home it opens', async () => {
  assert.equal((await req('POST', '/api/lock/set', { pin: '12' })).status, 400, 'too short');
  assert.equal((await req('POST', '/api/lock/set', { pin: '4321', on: true })).status, 200);
  // a new sign-in from outside the home network
  const away = (await req('POST', '/api/login', { name: 'Ana', password: 'ana-password' }, { from: AWAY, jar: false })).cookie;
  assert.equal((await req('GET', '/api/state', undefined, { from: AWAY, ck: away, jar: false })).status, 423);
  assert.equal((await req('POST', '/api/op', { op: 'plan.add', args: { amount: 5, date: day() } }, { from: AWAY, ck: away, jar: false })).status, 423, 'changes wait too');
  assert.equal((await req('POST', '/api/lock/unlock', { pin: '0000' }, { from: AWAY, ck: away, jar: false })).status, 401);
  assert.equal((await req('POST', '/api/lock/unlock', { pin: '4321' }, { from: AWAY, ck: away, jar: false })).status, 200);
  assert.equal((await req('GET', '/api/state', undefined, { from: AWAY, ck: away, jar: false })).status, 200);
  // at home, a fresh sign-in opens straight away
  const home = (await req('POST', '/api/login', { name: 'Ana', password: 'ana-password' }, { from: HOME, jar: false })).cookie;
  assert.equal((await req('GET', '/api/state', undefined, { from: HOME, ck: home, jar: false })).status, 200);
  // turning it off needs the PIN
  assert.equal((await req('POST', '/api/lock/set', { on: false, old: '1111' })).status, 401);
  assert.equal((await req('POST', '/api/lock/set', { on: false, old: '4321' })).status, 200);
});

test('MCP 2026-07-28: discover, prompts, and headers that must match', async () => {
  const out = spawnSync(process.execPath, [SERVER, 'mcp-key', 'Ana'], { env, encoding: 'utf8' });
  const key = /(bik_[A-Za-z0-9_-]+)/.exec(out.stdout + out.stderr)[1];
  const META = 'io.modelcontextprotocol/';
  const call = (method, params = {}, h = {}) => fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...h },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: { [META + 'protocolVersion']: '2026-07-28', [META + 'clientCapabilities']: {}, ...(params._meta || {}) } } }) })
    .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
  const d = await call('server/discover');
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.result.resultType, 'complete');
  assert.ok(d.body.result.supportedVersions.includes('2026-07-28'));
  const p = await call('prompts/list');
  const names = p.body.result.prompts.map(x => x.name);
  for (const n of ['sunday_money_checkin', 'month_close', 'morning_brief', 'check_new_charges']) assert.ok(names.includes(n), n);
  const g = await call('prompts/get', { name: 'check_new_charges' }, { 'Mcp-Name': 'check_new_charges' });
  assert.match(g.body.result.messages[0].content.text, /new_charges/);
  const tools = await call('tools/list');
  assert.ok(tools.body.result.tools.some(t => t.name === 'money_calendar'));
  const cal = await call('tools/call', { name: 'money_calendar', arguments: {} }, { 'Mcp-Name': 'money_calendar' });
  assert.equal(cal.status, 200, JSON.stringify(cal.body));
  assert.equal((await call('tools/list', {}, { 'Mcp-Method': 'prompts/list' })).body.error.code, -32020);
  assert.equal((await call('tools/call', { name: 'money_calendar', arguments: {} }, { 'Mcp-Name': 'other' })).body.error.code, -32020);
  const old = await call('tools/list', { _meta: { [META + 'protocolVersion']: '2099-01-01' } }, { 'MCP-Protocol-Version': '2099-01-01' });
  assert.equal(old.body.error.code, -32022);
  assert.equal((await call('nothing/here')).status, 404);
  // the older way still works
  const legacy = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } }) }).then(r => r.json());
  assert.ok(legacy.result.capabilities.prompts);
});

test('Home it decides home and away: amounts are hidden only when someone else is home without you', async () => {
  let answer;
  const P = require('../presence.js')({ internalIp: ip => /^10\./.test(ip), homeItUrl: 'http://home-it.test', learn: false, call: async () => ({ structuredContent: answer }) });
  const ask = async (sc, ip, uid) => { answer = sc; return P.status(uid, ip, 'key'); };
  const open = await ask({ rule: 'on', level: 'open', me_home: true, hide_money: false }, '10.0.0.5', 'u1');
  assert.deepEqual([open.home, open.hideMoney, open.source], [true, false, 'homeit']);
  // your phone is home but this visit comes from outside: the PIN is asked for
  assert.equal((await ask({ rule: 'on', level: 'open', hide_money: false }, '203.0.113.9', 'u2')).home, false);
  // only your partner is home: hidden
  const house = await ask({ rule: 'on', level: 'house', partner_name: 'Mia', hide_money: true }, '10.0.0.5', 'u3');
  assert.deepEqual([house.home, house.hideMoney, house.partner], [false, true, 'Mia']);
  // nobody home (Home it says hide_money: true for anything not open): you, away, with your PIN see everything
  assert.equal((await ask({ rule: 'on', level: 'locked', hide_money: true }, '203.0.113.9', 'u4')).hideMoney, false);
  // Home it's rule off: the home network decides
  assert.equal((await ask({ rule: 'off' }, '10.0.0.5', 'u5')).source, 'network');
  assert.equal(P.goodPin('123'), false); assert.equal(P.goodPin('4321'), true);
  assert.equal(P.pinOk(P.hashPin('4321'), '4321'), true); assert.equal(P.pinOk(P.hashPin('4321'), '1234'), false);
});
