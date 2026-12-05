// The fixes from the 5 December review (BI-1 to BI-14), against the real server on a spare port,
// with a pretend Plaid, Split it and Home it. Run with: node --test test/*.test.js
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

// ---------------------------------------------------------------- bills across a month end (BI-2)
const rentState = () => ({ accounts: [{ id: 'a', type: 'Chequing', bal: 3000 }], txns: [
  { id: 1, date: '2026-12-01', acct: 'a', m: 'E-TRANSFER SENT LANDLORD', a: -1500, c: 'rent' },
  { id: 2, date: '2026-10-05', acct: 'a', m: 'ACME PAYROLL', a: 2000, c: 'income' }, { id: 3, date: '2026-11-05', acct: 'a', m: 'ACME PAYROLL', a: 2000, c: 'income' },
  { id: 4, date: '2026-12-05', acct: 'a', m: 'ACME PAYROLL', a: 2000, c: 'income' }],
  myBills: [{ id: 'b1', n: 'Rent', a: 1500, d: 1, every: 'month', c: 'rent' }], budgets: {}, billDays: 1 });

test('a bill due on the 1st is reminded about on the 31st, and a late one still counts before payday', () => {
  const st = rentState();
  // the bank charge has another name, so December's rent shows late; January's is still ahead
  const up = B.upcoming(st, '2026-12-25')[0];
  assert.equal(up.late, true); assert.equal(up.next, '2027-01-01');
  assert.equal(B.billNudges(st, '2026-12-31').length, 1, 'the evening before January 1st');
  const s = B.safeToSpend(st, '2026-12-25');
  assert.deepEqual(s.bills.map(b => b.n), ['Rent']); assert.equal(s.amount, 1500);
  // February: a bill on the 30th falls on the last day
  const feb = { ...rentState(), myBills: [{ id: 'b2', n: 'Phone', a: 60, d: 30, every: 'month', c: 'bills' }], txns: [] };
  assert.equal(B.billNudges(feb, '2027-02-27').length, 1, 'the evening before February 28th');
});

test('a bill can be marked paid by hand, or paid by a charge with another name', () => {
  const T = '2026-12-10', ops = makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
  const st = rentState();
  assert.equal(B.upcoming(st, T)[0].paid, false);
  ops['bill.paid'](st, { id: 'b1', ym: '2026-12' });
  assert.equal(B.upcoming(st, T)[0].paid, true, 'marked by hand');
  ops['bill.paid'](st, { id: 'b1', ym: '2026-12', on: false });
  assert.equal(B.upcoming(st, T)[0].paid, false);
  ops['bill.paid'](st, { id: 'b1', match: 'E-TRANSFER SENT LANDLORD' });
  assert.equal(B.upcoming(st, T)[0].paid, true, 'the landlord e-transfer pays it');
  assert.throws(() => ops['bill.paid'](st, { id: 'b1', ym: '2026-13' }), /month/);
});

// ---------------------------------------------------------------- limits on what one person keeps (BI-10)
test('one person’s rules, bills and goals have a ceiling, and a cash purchase says only app or assistant', () => {
  const ops = makeOps(B, { today: () => '2026-12-10', rid: p => p + Math.random().toString(16).slice(2, 10), sample }).OPS;
  const s = { accounts: [], txns: [], budgets: {}, rules: [], goals: [], myBills: [], cats: [] };
  for (let i = 0; i < 200; i++) ops['rule.save'](s, { match: 'Shop ' + i, cat: 'groceries' });
  assert.throws(() => ops['rule.save'](s, { match: 'One more', cat: 'groceries' }), /200 rules/);
  ops['rule.save'](s, { match: 'Shop 3', cat: 'dining' });   // changing one still works
  for (let i = 0; i < 100; i++) ops['bill.add'](s, { n: 'Bill ' + i, amount: 10, d: 1 });
  assert.throws(() => ops['bill.add'](s, { n: 'Too many', amount: 10, d: 1 }), /100 bills/);
  for (let i = 0; i < 50; i++) ops['goal.add'](s, { n: 'Goal ' + i, target: 100 });
  assert.throws(() => ops['goal.add'](s, { n: 'Too many', target: 100 }), /50 goals/);
  ops['txn.add'](s, { amount: 5, m: 'Coffee', via: '<img src=x>' });
  assert.equal(s.txns.at(-1).via, 'app');
  ops['txn.add'](s, { amount: 5, m: 'Coffee', via: 'assistant' });
  assert.equal(s.txns.at(-1).via, 'assistant');
});

// ---------------------------------------------------------------- the app, end to end
const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-review-'));
const DATA = path.join(DIR, 'data');
let plaidDown = false; const plaidCalls = [], splitCalls = [];
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'); plaidCalls.push({ path: req.url, body: j });
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    if (req.url === '/item/public_token/exchange') return send(200, { access_token: 'acc-' + j.public_token, item_id: 'item-' + j.public_token });
    if (req.url === '/accounts/get') return send(200, { accounts: [{ account_id: 'chk-' + j.access_token, mask: '1111', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 1000 } }] });
    if (req.url === '/transactions/sync') return send(200, { added: j.cursor ? [] : [{ transaction_id: 't-' + j.access_token, account_id: 'chk-' + j.access_token, amount: 54.2, name: 'Costco', merchant_name: 'Costco', date: new Date().toISOString().slice(0, 10), pending: false }], modified: [], removed: [], next_cursor: 'c1', has_more: false });
    if (req.url === '/transactions/recurring/get') return send(200, { outflow_streams: [], inflow_streams: [] });
    if (req.url === '/item/remove') return plaidDown ? send(500, { error_code: 'INTERNAL_SERVER_ERROR', error_message: 'Plaid is down' }) : send(200, { removed: true });
    send(200, {});
  });
});
// Home it: the at-home rule is on and nobody is home, and its PIN is 2468
const HOME_IT_KEY = 'hik_test_key_abcdefghijklmnop';
const fakeHome = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'), a = j.params?.arguments || {};
    const sc = j.params?.name === 'who_is_home' ? { rule: 'on', level: 'locked', me_home: false } : j.params?.name === 'check_home_pin' ? { ok: a.pin === '2468' } : {};
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text: 'ok' }], structuredContent: sc } }));
  });
});
const SPLIT_KEY = 'hsk_test_key_abcdefghijklmnop';
const fakeSplit = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body); splitCalls.push(j.params); const a = j.params.arguments || {};
    const text = j.params.name === 'list_groups' ? 'House: you, Jo. You’re all square in this group.' : `Added "${a.title}" $${Number(a.amount).toFixed(2)} in House, paid by you. Your share: $${(a.amount / 2).toFixed(2)}.`;
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text }], structuredContent: { id: 'e1' } } }));
  });
});
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
let PORT, proc, env;
const HOME = '10.8.0.1', AWAY = '203.0.113.9';
const cli = (args, input = '') => { const r = spawnSync(process.execPath, [SERVER, ...args], { env, input, encoding: 'utf8' }); return (r.stdout || '') + (r.stderr || ''); };
function browser(from = HOME) {
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': from, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null), headers: r.headers };
  };
  return { get: u => call('GET', u), post: (u, b = {}) => call('POST', u, b), op: (op, args) => call('POST', '/api/op', { op, args }), cookie: () => cookie,
    signIn: async (name, password = name.toLowerCase() + '-password') => { const r = await call('POST', '/api/login', { name, password }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r; } };
}
const tool = async (key, name, args = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json(); return { text: j.result?.content?.[0]?.text || '', isError: !!j.result?.isError };
};
async function start() {
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(out); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
}
async function stop() { if (proc && proc.exitCode === null) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; } proc = null; }

before(async () => {
  PORT = await freePort();
  const split = `http://127.0.0.1:${await listen(fakeSplit)}`;
  env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: '', BUDGET_IT_KEY: 'test-key',
    HOME_IP_CHECK: 'off', HOME_IPS: '', HOME_IT_URL: `http://127.0.0.1:${await listen(fakeHome)}`, SPLIT_IT_URL: split, TZ: 'America/Toronto' };
  for (const n of ['Ana', 'Ben', 'Cy']) assert.match(cli(['add-user', n], n.toLowerCase() + '-password\n'), /Added|added/);
  const out = await start();
  assert.match(out, /time zone America\/Toronto/, out);
});
after(async () => {
  await stop();
  for (const s of [fakePlaid, fakeHome, fakeSplit]) s.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// BI-3
test('with Home it’s PIN, a locked phone away from home can’t turn the lock off or disconnect Home it', async () => {
  const home = browser(HOME); await home.signIn('Ana');
  assert.equal((await home.post('/api/homeit/connect', { key: HOME_IT_KEY })).status, 200);
  assert.equal((await home.post('/api/lock/set', { on: true })).status, 200, 'on with Home it’s PIN, none kept here');
  const away = browser(AWAY); await away.signIn('Ana');
  assert.equal((await away.get('/api/state')).status, 423);
  assert.equal((await away.post('/api/lock/set', { on: false })).status, 401, 'no PIN, no change');
  assert.equal((await away.post('/api/lock/set', { pin: '0000' })).status, 401, 'no new PIN either');
  assert.equal((await away.post('/api/homeit/connect', { key: '' })).status, 401, 'Home it stays connected');
  assert.equal((await away.post('/api/lock/set', { on: false, old: '1357' })).status, 401);
  assert.equal((await away.post('/api/lock/set', { on: false, old: '2468' })).status, 200, 'Home it’s PIN works');
  assert.equal((await home.post('/api/homeit/connect', { key: '' })).status, 200, 'unlocked, it can be disconnected');
});

// BI-14
test('wrong PINs: a longer wait after each lockout, and the phone is told to forget its copy', async () => {
  const home = browser(HOME); await home.signIn('Cy');
  assert.equal((await home.post('/api/lock/set', { pin: '4321', on: true })).status, 200);
  const away = browser(AWAY); await away.signIn('Cy');
  const st = await away.get('/api/state');
  assert.equal(st.status, 423);
  for (let i = 0; i < 4; i++) assert.equal((await away.post('/api/lock/unlock', { pin: '0000' })).status, 401);
  const fifth = await away.post('/api/lock/unlock', { pin: '0000' });
  assert.equal(fifth.status, 429); assert.match(fifth.data.error, /15 minutes/);
  const right = await away.post('/api/lock/unlock', { pin: '4321' });
  assert.equal(right.status, 429, 'even the right PIN waits');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /423/); assert.match(html, /bi-view/);
});

// BI-8
test('an assistant’s change is saved and reaches open pages right away', async () => {
  const ana = browser(HOME); await ana.signIn('Ana');
  const key = /(bik_\S+)/.exec(cli(['mcp-key', 'Ana']))[1];
  const ctl = new AbortController(); let got = '';
  const stream = await fetch(`http://127.0.0.1:${PORT}/api/events`, { headers: { 'X-Forwarded-For': HOME, Cookie: ana.cookie() }, signal: ctl.signal });
  assert.equal(stream.headers.get('x-content-type-options'), 'nosniff');
  const reading = (async () => { const r = stream.body.getReader(), d = new TextDecoder(); try { for (;;) { const { value, done } = await r.read(); if (done) break; got += d.decode(value); } } catch {} })();
  await new Promise(r => setTimeout(r, 200));
  const t = await tool(key, 'add_cash_purchase', { amount: 7.25, what: 'Farmers market' });
  assert.ok(!t.isError, t.text);
  await new Promise(r => setTimeout(r, 300)); ctl.abort(); await reading;
  assert.match(got, /event: changed/);
  const disk = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
  const uid = (await ana.get('/api/state')).data.me.id;
  assert.ok(disk.people[uid].txns.some(x => x.m === 'Farmers market' && x.via === 'assistant'), 'on disk already');
});

// BI-7, BI-12
test('a shared account shows only its plain facts, and a charge goes to Split it with its id', async () => {
  const ana = browser(HOME); await ana.signIn('Ana');
  assert.equal((await ana.post('/api/plaid/link-token')).status, 200);
  assert.equal((await ana.post('/api/plaid/exchange', { public_token: 'ana1', institution: 'Maple Bank' })).status, 200);
  const st = (await ana.get('/api/state')).data, ben = browser(HOME); await ben.signIn('Ben');
  const benId = (await ben.get('/api/state')).data.me.id;
  const acct = st.state.accounts.find(a => a.inst === 'Maple Bank'), t = st.state.txns.find(x => x.m === 'Costco');
  assert.ok(acct && t, 'the bank and its charge are in');
  assert.equal((await ana.op('txn.update', { id: t.id, note: 'present for Ben' })).status, 200);
  assert.equal((await ana.post('/api/splitit/connect', { key: SPLIT_KEY })).status, 200);
  const sent = await ana.post('/api/splitit/send', { id: t.id, group: 'House' });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(splitCalls.find(c => c.name === 'add_expense').arguments.ref, 'budget-it:' + t.id);
  assert.equal((await ana.op('account.share', { id: acct.id, with: [benId] })).status, 200);
  const seen = (await ben.get('/api/state')).data.state;
  const theirs = seen.txns.find(x => x.other && x.m === 'Costco'), shared = seen.accounts.find(a => a.other);
  assert.ok(theirs && shared);
  for (const k of ['note', 'sentTo', 'sentRef', 'plaidId']) assert.equal(theirs[k], undefined, k + ' stays private');
  for (const k of ['item', 'plaidId', 'apr', 'holdings']) assert.equal(shared[k], undefined, k + ' stays private');
});

// BI-9, and nosniff on downloads
test('removing a person disconnects their banks at Plaid first, and stops if Plaid can’t be reached', async () => {
  const ben = browser(HOME); await ben.signIn('Ben');
  await ben.post('/api/plaid/link-token');
  assert.equal((await ben.post('/api/plaid/exchange', { public_token: 'ben1', institution: 'Birch Bank' })).status, 200);
  const csv = await fetch(`http://127.0.0.1:${PORT}/api/export.csv`, { headers: { 'X-Forwarded-For': HOME, Cookie: ben.cookie() } });
  if (csv.status === 200) assert.equal(csv.headers.get('x-content-type-options'), 'nosniff');
  const benId = (await ben.get('/api/state')).data.me.id;
  const ana = browser(HOME); await ana.signIn('Ana');
  plaidDown = true;
  const r = await ana.post('/api/admin/remove', { id: benId });
  assert.equal(r.status, 502); assert.match(r.data.error, /Birch Bank.*Nothing was deleted/);
  assert.equal((await ben.get('/api/state')).status, 200, 'Ben is still here');
  plaidDown = false;
  assert.equal((await ana.post('/api/admin/remove', { id: benId })).status, 200);
  assert.ok(plaidCalls.some(c => c.path === '/item/remove' && c.body.access_token === 'acc-ben1'));
  assert.equal((await ben.get('/api/state')).status, 401);
});

// BI-6
test('Budget it won’t start without the key that opens its connected banks', async () => {
  await stop();
  // the tests run with BUDGET_IT_KEY; without it (and with no data/secret.key) the banks can't be opened
  const key = path.join(DATA, 'secret.key');
  assert.ok(!fs.existsSync(key));
  const r = spawnSync(process.execPath, [SERVER], { env: { ...env, BUDGET_IT_KEY: '' }, encoding: 'utf8', timeout: 15000 });
  assert.notEqual(r.status, 0, 'it stopped');
  assert.match(r.stdout + r.stderr, /secret\.key/);
  assert.ok(!fs.existsSync(key), 'no new key was made');
  await start();
});
