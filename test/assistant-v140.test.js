// v1.4.0: an assistant like Muse goes through new bank charges for the person, on the sample budget. Run with: node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget');

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-assistant14-'));
let PORT, proc, env, key, mikaKey, sherry, mika;
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const cli = (args, input = '') => spawnSync(process.execPath, [SERVER, ...args], { env, input, encoding: 'utf8' }).stdout;
let n = 0;
async function as(name, password) {
  const from = '10.5.0.' + ++n; let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': from, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  assert.equal((await call('POST', '/api/login', { name, password })).status, 200);
  return { state: async () => (await call('GET', '/api/state')).data.state, op: (op, args) => call('POST', '/api/op', { op, args }) };
}
const rpc = async (k, method, params) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k, 'X-Forwarded-For': '10.5.1.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json(); assert.ok(j.result, JSON.stringify(j)); return j.result; };
const tool = async (name, args = {}, k = key) => { const r = await rpc(k, 'tools/call', { name, arguments: args }); return { text: r.content[0].text, error: !!r.isError }; };
const ok = async (name, args, k) => { const r = await tool(name, args, k); assert.ok(!r.error, `${name} ${JSON.stringify(args)}: ${r.text}`); return r.text; };
const fails = async (name, args, re) => { const r = await tool(name, args); assert.ok(r.error, `${name} ${JSON.stringify(args)} should fail: ${r.text}`); assert.match(r.text, re); return r.text; };
const $ = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (n = 0) => { const d = new Date(Date.now() + n * 864e5), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', PLAID_CLIENT_ID: '', PLAID_SECRET: '', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '' };
  cli(['add-user', 'Sherry'], 'password123\n'); cli(['add-user', 'Mika'], 'password456\n');
  cli(['sample', 'Sherry']);
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { proc.stdout.on('data', d => /running at/.test(d) && res()); proc.on('exit', c => rej(new Error('server exited ' + c))); });
  key = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry']))[1]; mikaKey = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Mika']))[1];
  sherry = await as('Sherry', 'password123'); mika = await as('Mika', 'password456');
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});


test('new charges say why each category was picked, what the place usually costs, and any flags', async () => {
  const s = await sherry.state(), fresh = s.txns.filter(x => x.fresh && !x.other);
  assert.ok(fresh.length >= 1, 'the sample has new charges');
  const r = await rpc(key, 'tools/call', { name: 'new_charges', arguments: {} });
  assert.ok(!r.isError, r.content[0].text);
  const rows = r.structuredContent.charges; assert.equal(rows.length, fresh.length);
  for (const x of rows) { assert.ok(['your rule', 'set by hand', 'same as last time here', 'a guess'].includes(x.why), x.why); assert.ok(Array.isArray(x.flags)); }
  assert.match(r.content[0].text, /to check, \d+ only guessed, \d+ flagged\./);
});

test('review_charges goes through many charges in one go, each with its own decision', async () => {
  const fresh = (await sherry.state()).txns.filter(x => x.fresh && !x.other);
  assert.ok(fresh.length >= 2);
  const [a, b, ...rest] = fresh;
  await assert.rejects(async () => { const r = await tool('review_charges', { charges: [{ id: 'nope' }] }); if (r.error) throw new Error(r.text); }, /Not a new charge/);
  const text = await ok('review_charges', { charges: [{ id: a.id, category: 'fun', always: true, note: 'concert' }, { id: b.id, hidden: true }, ...rest.map(x => ({ id: x.id }))] });
  assert.match(text, new RegExp(`Checked ${fresh.length} charges\\. Put in: Fun 1\\. 1 new rule\\. 1 hidden from totals\\. 1 with notes\\. Nothing left to check\\.`));
  const s = await sherry.state(), ta = s.txns.find(x => x.id === a.id), tb = s.txns.find(x => x.id === b.id);
  assert.equal(ta.c, 'fun'); assert.equal(ta.note, 'concert'); assert.equal(ta.fresh, false); assert.equal(tb.hidden, true);
  assert.equal(s.txns.filter(x => x.fresh && !x.other).length, 0);
});

test('a charge can be split across two categories', async () => {
  await ok('add_cash_purchase', { amount: 100, what: 'Costco run', category: 'groceries' });
  const t = (await sherry.state()).txns.find(x => x.m === 'Costco run');
  assert.match(await ok('split_charge', { id: t.id, amount: 30, category: 'home' }), /"Costco run" is now 70\.00 CAD in Groceries and 30\.00 CAD in Home/);
  await fails('split_charge', { id: t.id, amount: 10, category: 'fun' }, /Only one-off spending can be split/);
});

test('a read-only key can look at new charges but not check or split them', async () => {
  const ro = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry', '--read-only']))[1];
  const names = (await rpc(ro, 'tools/list')).tools.map(t => t.name);
  assert.ok(names.includes('new_charges'));
  for (const n of ['review_charges', 'split_charge']) assert.ok(!names.includes(n), n);
});

test('the assistant sees smaller categories inside main ones and can add its own inside one', async () => {
  const list = (await rpc(key, 'tools/list')).tools;
  assert.match(list.find(t => t.name === 'set_category').inputSchema.properties.category.description, /coffee \(Coffee\)/);
  assert.match(await ok('add_category', { name: 'Lunch at work', inside: 'dining' }), /Added "Lunch at work" inside Dining out/);
  await fails('add_category', { name: 'Espresso', inside: 'coffee' }, /main spending category/);
  assert.match(await ok('add_cash_purchase', { amount: 4, what: 'Latte', category: 'coffee' }), /in Coffee/);
  assert.match(await ok('spending_summary', {}), /Dining out: .*\n  - Coffee: \S+/);
});
