// v1.9.4: each bank is asked at its own pace (American Express 3 times a day, the others once a day, or what the
// person picks), a bank with nothing new isn't asked at all while Plaid's messages arrive, Update still asks every
// bank right away, a new bank is connected without Plaid's paid extras, and the requests are counted.
// Run with: node --test test/bank-pace.test.js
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

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-pace-'));
const DATA = path.join(DIR, 'data');
const HOOK = 'https://budget.example/plaid/webhook';
const calls = [];

const plaidKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = plaidKey.publicKey.export({ format: 'jwk' });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(body) {
  const head = b64({ alg: 'ES256', kid: 'kid-1', typ: 'JWT' }), claims = b64({ iat: Math.floor(Date.now() / 1000), request_body_sha256: crypto.createHash('sha256').update(body).digest('hex') });
  return head + '.' + claims + '.' + crypto.sign('sha256', Buffer.from(head + '.' + claims), { key: plaidKey.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'); calls.push({ path: req.url, body: j, bank: j.access_token });
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    if (req.url === '/item/public_token/exchange') return send(200, { access_token: 'acc-' + j.public_token, item_id: 'item-' + j.public_token });
    // every bank has a chequing account and an investment account
    if (req.url === '/accounts/get') return send(200, { accounts: [{ account_id: j.access_token + '-chk', mask: '1111', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 100 } },
      { account_id: j.access_token + '-inv', mask: '2222', type: 'investment', subtype: 'tfsa', name: 'TFSA', balances: { current: 500 } }] });
    if (req.url === '/transactions/sync') return send(200, { added: [], modified: [], removed: [], next_cursor: 'c1', has_more: false });
    if (req.url === '/webhook_verification_key/get') return send(200, { key: { ...jwk, kid: j.key_id, alg: 'ES256', use: 'sig', created_at: 1, expired_at: null } });
    if (req.url === '/transactions/recurring/get') return send(200, { outflow_streams: [], inflow_streams: [] });
    if (req.url === '/investments/holdings/get') return send(200, { holdings: [], securities: [] });
    send(200, {});
  });
});
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const wait = ms => new Promise(ok => setTimeout(ok, ms));
let PORT, proc, env, cookie = '', other = '';
const api = async (method, url, body, c) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': '10.8.0.9', 'Content-Type': 'application/json', Cookie: c ?? cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const hook = msg => { const body = JSON.stringify(msg); return fetch(`http://127.0.0.1:${PORT}/plaid/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Plaid-Verification': sign(body) }, body }).then(r => r.status); };
const asked = (from, what = '/transactions/sync') => calls.slice(from).filter(c => c.path === what).map(c => c.bank).sort();
const HOURS = 3600e3;

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', BANK_HOURS: '', PLAID_EXTRAS: '', PLAID_DUE_MS: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: HOOK, PLAID_HOOK_WAIT_MS: '100', PLAID_START_SYNC_MS: '200', PLAID_LOOK_MS: '300', BUDGET_IT_KEY: 'test-key' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ben'], { env, input: 'ben-password\n', encoding: 'utf8' });
  const k = crypto.createHash('sha256').update('test-key').digest();
  const seal = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv), enc = Buffer.concat([c.update(t), c.final()]); return 'v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'); };
  const users = JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'), 'utf8')).users, ana = Object.keys(users).find(id => users[id].name === 'Ana');
  const now = Date.now(), bank = (name, inst, since, more = {}) => ({ uid: ana, token: seal('acc-' + name), cursor: 'c1', inst, at: 1, hook: HOOK, syncedAt: now - since, triedAt: now - since, ...more });
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ people: {}, items: {
    // Plaid's messages arrive for these two (one came in the last week); neither has news
    'item-daily': bank('daily', 'Tangerine', 2 * HOURS, { hookAt: now - HOURS }),
    'item-amex': bank('amex', 'American Express', 9 * HOURS, { hookAt: now - HOURS, bills: [], billsAt: now - 8 * 24 * HOURS }),
    // no message from Plaid has ever come for this one, and its day is up
    'item-quiet': bank('quiet', 'Maple Credit Union', 25 * HOURS),
    // the same, but it was updated an hour ago
    'item-fresh': bank('fresh', 'Prairie Bank', 1 * HOURS) } }));
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
  cookie = (await api('POST', '/api/login', { name: 'Ana', password: 'ana-password' }, '')).cookie;
  other = (await api('POST', '/api/login', { name: 'Ben', password: 'ben-password' }, '')).cookie;
  assert.ok(cookie && other);
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakePlaid.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('after a start only the bank whose turn has come is asked, and a bank with nothing new is left alone', async () => {
  await wait(1500);   // the first look, and a few more after it
  assert.deepEqual(asked(0), ['acc-quiet'], 'once, not at every look');
  const v = (await api('GET', '/api/state')).data, by = Object.fromEntries(v.items.map(i => [i.inst, i]));
  assert.equal(by['American Express'].every, 8); assert.equal(by.Tangerine.every, 24); assert.equal(by['Maple Credit Union'].every, 24);
  assert.ok(by.Tangerine.nextAt > Date.now() + 21 * HOURS && by.Tangerine.nextAt < Date.now() + 23 * HOURS, 'a day after its last update');
  assert.ok(by['Maple Credit Union'].nextAt > Date.now() + 23 * HOURS);
  // every request is counted: accounts and transactions for the one bank (plus pointing nothing at the webhook: they all have it)
  assert.deepEqual(v.plaid.calls, { today: calls.length, month: calls.length });
  assert.equal(calls.length, 2, calls.map(c => c.path).join());
});

test('news from Plaid waits for the bank’s turn, and is collected at once when the turn has come', async () => {
  let from = calls.length;
  assert.equal(await hook({ webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-daily' }), 200);
  await wait(900);
  assert.deepEqual(asked(from), [], 'updated 2 hours ago and set to once a day: not asked again yet');
  from = calls.length;
  assert.equal(await hook({ webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-amex' }), 200);
  await wait(900);
  assert.deepEqual(asked(from), ['acc-amex'], '9 hours since its last update, 3 times a day: asked now');
  // its bill list is from 8 days ago, so that is asked again too (once a week); the holdings are not: it never had them
  assert.deepEqual(asked(from, '/transactions/recurring/get'), ['acc-amex']);
  assert.deepEqual(asked(from, '/investments/holdings/get'), []);
});

test('the pace is the person’s to pick, for their own banks only', async () => {
  let r = await api('POST', '/api/plaid/every', { item: 'item-daily', hours: 48 });
  assert.equal(r.status, 200); assert.equal(r.data.msg, 'Tangerine updates every 2 days');
  assert.equal(r.data.items.find(i => i.id === 'item-daily').every, 48);
  r = await api('POST', '/api/plaid/every', { item: 'item-amex', hours: 12 });
  assert.equal(r.data.msg, 'American Express updates twice a day');
  for (const hours of [5, 0, 'often', null, 1e9]) assert.equal((await api('POST', '/api/plaid/every', { item: 'item-daily', hours })).status, 400, String(hours));
  assert.equal((await api('POST', '/api/plaid/every', { item: 'item-daily', hours: 8 }, other)).status, 400, 'not Ben’s bank');
  assert.equal((await api('POST', '/api/plaid/every', { item: '__proto__', hours: 8 })).status, 400);
  assert.equal((await api('GET', '/api/state')).data.items.find(i => i.id === 'item-daily').every, 48);
});

test('Update asks every bank right away, whatever its pace', async () => {
  const from = calls.length;
  const r = await api('POST', '/api/plaid/sync');
  assert.equal(r.status, 200);
  assert.deepEqual(asked(from), ['acc-amex', 'acc-daily', 'acc-fresh', 'acc-quiet']);
  // two requests a bank: its accounts and its transactions. The bill list was asked for a moment ago, and no extras are started.
  assert.equal(calls.length - from, 8, calls.slice(from).map(c => c.path).join());
});

test('a newly connected bank gets transactions only: no paid extras are started on it', async () => {
  const from = calls.length;
  assert.equal((await api('POST', '/api/plaid/link-token', {})).status, 200);
  const link = calls.slice(from).find(c => c.path === '/link/token/create').body;
  assert.deepEqual(link.products, ['transactions']); assert.equal(link.optional_products, undefined);
  assert.equal((await api('POST', '/api/plaid/exchange', { public_token: 'new', institution: 'Amex', institution_id: 'ins_9' })).status, 200);
  await wait(300);
  assert.deepEqual(asked(from), ['acc-new']);
  assert.deepEqual(asked(from, '/investments/holdings/get'), [], 'it has an investment account, and Plaid is still not asked what it holds');
  assert.deepEqual(asked(from, '/transactions/recurring/get'), []);
  const it = (await api('GET', '/api/state')).data.items.find(i => i.id === 'item-new');
  assert.equal(it.every, 8, 'Amex starts at 3 times a day');
});

test('the assistant can see each bank’s pace and the requests made, and change the pace', async () => {
  const key = /(bik_[A-Za-z0-9_-]+)/.exec(spawnSync(process.execPath, [SERVER, 'mcp-key', 'Ana'], { env, encoding: 'utf8' }).stdout)[1];
  const tool = async (name, args = {}) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'X-Forwarded-For': '10.8.0.7' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return { text: j.result.content[0].text, data: j.result.structuredContent, error: !!j.result.isError }; };
  let r = await tool('bank_updates');
  assert.match(r.text, /"Tangerine": updates every 2 days, last updated (today|yesterday|[A-Z][a-z]{2} \d{1,2}) at \d{1,2}:\d\d [AP]M/); assert.match(r.text, /"American Express": updates twice a day/);
  assert.match(r.text, new RegExp(`Requests to Plaid: ${calls.length} today, ${calls.length} this month\\.`));
  // a bank that has one of Plaid's paid extras says so, with how to drop it; the others don't
  assert.match(r.text, /"American Express": updates twice a day[^\n]*\. Paid extras at Plaid: bills/); assert.doesNotMatch(r.text, /"Tangerine"[^\n]*Paid extras/);
  assert.match(r.text, /disconnect that bank in Budget it and connect it again/);
  assert.deepEqual(r.data.banks.find(b => b.name === 'American Express').extras, ['bills']);
  assert.deepEqual((await api('GET', '/api/state')).data.items.find(i => i.id === 'item-amex').extras, ['bills']);
  r = await tool('set_bank_updates', { bank: 'tangerine', hours: 24 });
  assert.ok(!r.error, r.text); assert.equal(r.text, 'Tangerine updates once a day.');
  assert.equal((await api('GET', '/api/state')).data.items.find(i => i.id === 'item-daily').every, 24);
  r = await tool('set_bank_updates', { bank: 'Tangerine', hours: 1 }); assert.ok(r.error); assert.match(r.text, /Pick every 2 days, once a day, twice a day or 3 times a day/);
  r = await tool('set_bank_updates', { bank: 'No such bank', hours: 8 }); assert.ok(r.error); assert.match(r.text, /No bank is called "No such bank"\. Your banks: /);
  r = await tool('set_bank_updates', { bank: 'a', hours: 8 }); assert.ok(r.error); assert.match(r.text, /More than one bank matches/);
});
