// Plaid webhooks, end to end against a fake Plaid that signs its messages like the real one (ES256 JWT in the
// Plaid-Verification header): a signed "new transactions" message brings them in, a sign-in warning shows Reconnect,
// and anything unsigned, re-signed, too old or with a changed body is refused. Run with: node --test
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
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-hook-'));
const DATA = path.join(DIR, 'data');
const HOOK = 'https://budget.example/plaid/webhook';
const calls = [];

// Plaid's signing key, and one an attacker made up
const plaidKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const otherKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = plaidKey.publicKey.export({ format: 'jwk' });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(body, { key = plaidKey.privateKey, kid = 'kid-1', iat = Math.floor(Date.now() / 1000), alg = 'ES256', hash } = {}) {
  const head = b64({ alg, kid, typ: 'JWT' }), claims = b64({ iat, request_body_sha256: hash || crypto.createHash('sha256').update(body).digest('hex') });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return head + '.' + claims + '.' + sig;
}

let newTxns = false, keyDown = false;
const fakePlaid = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = JSON.parse(body || '{}'); calls.push({ path: req.url, body: j });
    const send = (code, x) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/link/token/create') return send(200, { link_token: 'link-abc' });
    if (req.url === '/item/public_token/exchange') return send(200, { access_token: 'acc-' + j.public_token, item_id: 'item-' + j.public_token });
    if (req.url === '/accounts/get') return send(200, { accounts: [{ account_id: 'chk', mask: '1111', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 100 } }] });
    if (req.url === '/transactions/sync') {
      const day = new Date().toISOString().slice(0, 10);
      const added = !j.cursor ? [{ transaction_id: 't1', account_id: 'chk', amount: 10, name: 'Coffee', merchant_name: 'Coffee', date: day, pending: false }]
        : newTxns && j.cursor === 'c1' ? [{ transaction_id: 't2', account_id: 'chk', amount: 42, name: 'Groceries', merchant_name: 'Groceries', date: day, pending: false }] : [];
      return send(200, { added, modified: [], removed: [], next_cursor: !j.cursor ? 'c1' : newTxns ? 'c2' : j.cursor, has_more: false });
    }
    if (req.url === '/webhook_verification_key/get') {
      if (keyDown) return send(500, { error_code: 'INTERNAL_SERVER_ERROR', error_message: 'try again' });
      // kid-2 is Plaid's next key; kid-old is one it retired an hour ago
      if (j.key_id === 'kid-1' || j.key_id === 'kid-2') return send(200, { key: { ...jwk, kid: j.key_id, alg: 'ES256', use: 'sig', created_at: 1, expired_at: null } });
      if (j.key_id === 'kid-old') return send(200, { key: { ...jwk, kid: 'kid-old', alg: 'ES256', use: 'sig', created_at: 1, expired_at: Math.floor(Date.now() / 1000) - 3600 } });
      return send(400, { error_code: 'INVALID_WEBHOOK_VERIFICATION_KEY_ID', error_message: 'no such key' });
    }
    if (req.url === '/transactions/recurring/get') return send(200, { outflow_streams: [], inflow_streams: [] });
    send(200, {});
  });
});

const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = srv => new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const wait = ms => new Promise(ok => setTimeout(ok, ms));
let PORT, proc, env, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': '10.8.0.1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
// Plaid's side: no cookie, just the signed body
const hook = (msg, opts = {}) => {
  const body = typeof msg === 'string' ? msg : JSON.stringify(msg, null, 2);
  const headers = { 'Content-Type': 'application/json' };
  if (opts.header !== null) headers['Plaid-Verification'] = opts.header || sign(opts.signed ?? body, opts);
  return fetch(`http://127.0.0.1:${PORT}/plaid/webhook`, { method: 'POST', headers, body }).then(r => r.status);
};

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 'secret', PLAID_ENV: 'sandbox', PLAID_URL: `http://127.0.0.1:${await listen(fakePlaid)}`, PLAID_REDIRECT_URI: '', PLAID_WEBHOOK_URL: HOOK, PLAID_HOOK_WAIT_MS: '200', BUDGET_IT_KEY: 'test-key' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  // A bank connected before webhooks existed: it gets pointed at the webhook when the app starts
  fs.mkdirSync(DATA, { recursive: true });
  const k = crypto.createHash('sha256').update('test-key').digest(), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update('acc-old'), c.final()]);
  const anaId = Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'), 'utf8')).users)[0];
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ people: {}, items: { 'item-old': { uid: anaId, token: 'v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'), cursor: 'c9', inst: 'Old Bank', at: 1 } } }));
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
  assert.equal((await api('POST', '/api/login', { name: 'Ana', password: 'ana-password' })).status, 200);
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakePlaid.close();
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('a bank connected before webhooks is pointed at the webhook when the app starts', async () => {
  await wait(1000);   // the database is written a moment after a change
  const set = calls.filter(c => c.path === '/item/webhook/update');
  assert.deepEqual(set.map(c => [c.body.access_token, c.body.webhook]), [['acc-old', HOOK]]);
  const db = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
  assert.equal(db.items['item-old'].hook, HOOK);
});

test('a new bank is given the webhook address', async () => {
  assert.equal((await api('POST', '/api/plaid/link-token')).status, 200);
  assert.equal(calls.filter(c => c.path === '/link/token/create').at(-1).body.webhook, HOOK);
  const r = await api('POST', '/api/plaid/exchange', { public_token: 'one', institution: 'Maple Bank' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.state.txns.length, 1);
});

test('messages that are not from Plaid are refused and change nothing', async () => {
  const msg = { webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-one' };
  const before = calls.length;
  assert.equal(await hook(msg, { header: null }), 401, 'no signature');
  assert.equal(await hook(msg, { key: otherKey.privateKey }), 401, 'signed with someone else’s key');
  assert.equal(await hook(msg, { iat: Math.floor(Date.now() / 1000) - 600 }), 401, 'ten minutes old');
  assert.equal(await hook(msg, { signed: '{"webhook_type":"OTHER"}' }), 401, 'body changed after signing');
  assert.equal(await hook(msg, { alg: 'none' }), 401, 'alg none');
  assert.equal(await hook(msg, { alg: 'HS256' }), 401, 'other alg');
  assert.equal(await hook(msg, { kid: 'made-up' }), 401, 'a key Plaid doesn’t know');
  assert.equal(await hook(msg, { header: 'not.a.jwt!' }), 401, 'junk header');
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/plaid/webhook`)).status, 404, 'GET');
  await wait(500);
  assert.equal(calls.slice(before).filter(c => c.path === '/transactions/sync').length, 0, 'no bank update from a refused message');
});

test('a signed "new transactions" message brings them in within a moment', async () => {
  newTxns = true;
  const msg = { webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-one', initial_update_complete: true, historical_update_complete: true, environment: 'sandbox' };
  assert.equal(await hook(msg), 200);
  assert.equal(await hook(msg), 200, 'a second one close by joins the first');
  await wait(1200);
  const st = (await api('GET', '/api/state')).data.state;
  assert.deepEqual(st.txns.map(t => t.m).sort(), ['Coffee', 'Groceries']);
  assert.equal(calls.filter(c => c.path === '/webhook_verification_key/get' && c.body.key_id === 'kid-1').length, 1, 'Plaid’s key is asked for once, then kept');
});

test('a message about a bank that isn’t here is accepted and ignored', async () => {
  assert.equal(await hook({ webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-nobody' }), 200);
});

test('a sign-in warning shows Reconnect and stays until it is fixed', async () => {
  assert.equal(await hook({ webhook_type: 'ITEM', webhook_code: 'PENDING_EXPIRATION', item_id: 'item-one', consent_expiration_time: '2027-01-01T00:00:00Z' }), 200);
  const err = async () => (await api('GET', '/api/state')).data.items.find(i => i.id === 'item-one' || i.inst === 'Maple Bank')?.error;
  assert.equal(await err(), 'login');
  await api('POST', '/api/plaid/sync');
  assert.equal(await err(), 'login', 'a normal update doesn’t hide the warning');
  assert.equal(await hook({ webhook_type: 'ITEM', webhook_code: 'LOGIN_REPAIRED', item_id: 'item-one' }), 200);
  assert.ok(!(await err()));
});

test('Plaid having a bad minute while its key is looked up doesn’t block its messages for good', async () => {
  const msg = { webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-nobody' };
  keyDown = true;
  const first = await hook(msg, { kid: 'kid-2' }).finally(() => { keyDown = false; });
  assert.ok(first >= 500, `Plaid is told to send it again, not that it was refused (${first})`);
  assert.equal(await hook(msg, { kid: 'kid-2' }), 200, 'the same key works once Plaid answers');
});

test('a message signed with a key Plaid has retired is refused', async () => {
  const msg = { webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-one' };
  const before = calls.length;
  assert.equal(await hook(msg, { kid: 'kid-old' }), 401);
  assert.equal(await hook(msg, { kid: 'kid-old' }), 401, 'and stays refused');
  assert.equal(calls.slice(before).filter(c => c.path === '/webhook_verification_key/get').length, 1, 'without asking Plaid about it every time');
});
