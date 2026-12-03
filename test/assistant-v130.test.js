// v1.3.0's assistant tools: everything the app does, an assistant like Muse can do too, on the sample budget. Run with: node --test test/*.test.js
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
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-assistant13-'));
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


test('what_needs_me is the app’s Needs you list, as words and as data', async () => {
  const r = await rpc(key, 'tools/call', { name: 'what_needs_me', arguments: {} });
  assert.ok(!r.isError, r.content[0].text);
  const s = await sherry.state(), fresh = s.txns.filter(x => x.fresh && !x.other).length;
  assert.equal(r.structuredContent.newCharges, fresh);
  if (fresh) assert.match(r.content[0].text, new RegExp(`${fresh} new charge`));
  assert.equal(r.structuredContent.currency, 'CAD');
});

test('new charges are listed with ids and checked like the Check button, into another category with a rule', async () => {
  const list = await ok('new_charges', {});
  const ids = [...list.matchAll(/^(\S+) \|/gm)].map(m => m[1]); assert.ok(ids.length >= 1, list);
  await fails('check_charges', { ids: ['nope'] }, /Not a new charge/);
  await fails('check_charges', { ids, category: 'spaceships' }, /Unknown category/);
  assert.match(await ok('check_charges', { ids: [ids[0]], category: 'fun', always: true }), /Checked 1 charge, in Fun/);
  const s = await sherry.state(), t = s.txns.find(x => x.id === ids[0]);
  assert.equal(t.fresh, false); assert.equal(t.c, 'fun'); assert.ok(s.rules.some(r => r.cat === 'fun'));
  await ok('check_charges', { all: true });
  assert.equal((await sherry.state()).txns.filter(x => x.fresh && !x.other).length, 0);
  assert.match(await ok('new_charges', {}), /No new charges/);
});

test('a transaction can get a note, tags and be hidden; a cash purchase can be deleted, a bank charge can’t', async () => {
  const s = await sherry.state(), bank = s.txns.find(x => !x.manual && !x.other);
  assert.match(await ok('edit_transaction', { id: bank.id, note: 'for the party', tags: ['#Party Time'], hidden: true }), /note "for the party", #party-time, hidden from totals/);
  let t = (await sherry.state()).txns.find(x => x.id === bank.id);
  assert.equal(t.note, 'for the party'); assert.deepEqual(t.tags, ['party-time']); assert.equal(t.hidden, true);
  await ok('edit_transaction', { id: bank.id, tags: [], hidden: false });
  t = (await sherry.state()).txns.find(x => x.id === bank.id); assert.equal(t.tags, undefined); assert.equal(t.hidden, undefined);
  await fails('edit_transaction', { id: bank.id }, /Say what to change/);
  await fails('delete_cash_purchase', { id: bank.id }, /can’t be deleted/);
  await ok('add_cash_purchase', { amount: 3.25, what: 'Gumball' });
  const cash = (await sherry.state()).txns.find(x => x.m === 'Gumball');
  assert.match(await ok('delete_cash_purchase', { id: cash.id }), /Deleted "Gumball"/);
  assert.ok(!(await sherry.state()).txns.some(x => x.m === 'Gumball'));
});

test('bills can be added, removed and reminded about from an assistant', async () => {
  assert.match(await ok('add_bill', { name: 'Rent to Alex', amount: 1200, day: 1 }), /Added "Rent to Alex": 1,200\.00 CAD a month, due/);
  assert.ok((await sherry.state()).myBills.some(b => b.n === 'Rent to Alex' && b.a === 1200 && b.d === 1));
  assert.match(await ok('list_bills', {}), /Rent to Alex/);
  assert.match(await ok('remove_bill', { name: 'rent to alex' }), /Removed "Rent to Alex"/);
  assert.ok(!(await sherry.state()).myBills.some(b => b.n === 'Rent to Alex'));
  await fails('remove_bill', { name: 'zzz' }, /No bill called that/);
  assert.match(await ok('bill_reminders', { days: 3 }), /3 days before/);
  assert.equal((await sherry.state()).billDays, 3);
});

test('take-home pay, rules, suggested budgets and balances kept by hand', async () => {
  assert.match(await ok('set_income', { amount: 5000 }), /5,000\.00 CAD a month/);
  assert.equal((await sherry.state()).expectIncome, 5000);
  assert.match(await ok('add_rule', { match: 'Zed Cafe', category: 'dining', anywhere: true }), /go in Dining/);
  assert.ok((await sherry.state()).rules.some(r => r.match === 'Zed Cafe' && r.how === 'contains'));
  await ok('suggest_budgets', {});
  await fails('update_balance', { account: 'nothing like it', balance: 5 }, /No account kept by hand|No accounts kept by hand/);
  await sherry.op('account.add', { name: 'Coin jar', type: 'Cash', bal: 10 });
  assert.match(await ok('update_balance', { account: 'coin', balance: 42.5 }), /"Coin jar" is now 42\.50 CAD/);
  assert.equal((await sherry.state()).accounts.find(a => a.name === 'Coin jar').bal, 42.5);
});

test('a read-only key sees the new read tools but none of the new changes', async () => {
  const ro = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry', '--read-only']))[1];
  const names = (await rpc(ro, 'tools/list')).tools.map(t => t.name);
  for (const n of ['what_needs_me', 'new_charges']) assert.ok(names.includes(n), n);
  for (const n of ['check_charges', 'edit_transaction', 'delete_cash_purchase', 'add_bill', 'remove_bill', 'bill_reminders', 'set_income', 'update_balance', 'add_rule', 'suggest_budgets']) assert.ok(!names.includes(n), n);
});

test('an assistant can plan budgets with the person, then save the plan in one go and undo it in one go', async () => {
  const r = await rpc(key, 'tools/call', { name: 'plan_budgets', arguments: { months: 3 } });
  assert.ok(!r.isError, r.content[0].text);
  const plan = r.structuredContent; assert.ok(plan.categories.length > 0); assert.ok(plan.categories.every(c => c.plan % 10 === 0));
  assert.match(r.content[0].text, /Nothing is saved until set_budgets/);
  const trimmed = (await rpc(key, 'tools/call', { name: 'plan_budgets', arguments: { trim: 20 } })).structuredContent;
  assert.ok(trimmed.total <= plan.total);
  const before = (await sherry.state()).budgets;
  assert.match(await ok('set_budgets', { budgets: [{ category: 'groceries', amount: 610 }, { category: 'Fun', amount: 90 }] }), /Saved 2 budgets:\nGroceries: 610\.00 CAD a month\nFun: 90\.00 CAD/);
  let b = (await sherry.state()).budgets; assert.equal(b.groceries, 610); assert.equal(b.fun, 90);
  await fails('set_budgets', { budgets: [{ category: 'income', amount: 5 }] }, /isn’t a spending category/);
  await ok('undo_last_change', {});
  assert.deepEqual((await sherry.state()).budgets, before);
});

test('goals can be changed and removed; subscriptions reviewed; a mid-month check-in', async () => {
  assert.match(await ok('edit_goal', { goal: 'japan', target: 3500, name: 'Japan in spring' }), /Saved "Japan in spring": .* of 3,500\.00 CAD/);
  assert.equal((await sherry.state()).goals.find(g => g.id === 'g2').target, 3500);
  await fails('edit_goal', { goal: 'japan' }, /Say what to change/);
  await fails('edit_goal', { goal: 'moon base', target: 5 }, /No goal called that/);
  assert.match(await ok('remove_goal', { goal: 'Japan in spring' }), /Removed the goal "Japan in spring"/);
  assert.ok(!(await sherry.state()).goals.some(g => g.id === 'g2'));
  const subs = await rpc(key, 'tools/call', { name: 'review_subscriptions', arguments: {} });
  assert.ok(!subs.isError, subs.content[0].text);
  const rows = subs.structuredContent.subscriptions; for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].yearly >= rows[i].yearly);
  const ci = await rpc(key, 'tools/call', { name: 'spending_checkin', arguments: {} });
  assert.ok(!ci.isError, ci.content[0].text); assert.match(ci.content[0].text, /^Day \d+ of \d+\. Everyday spending so far/);
});

test('a read-only key gets the planning tools that change nothing, not the ones that save', async () => {
  const ro = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry', '--read-only']))[1];
  const names = (await rpc(ro, 'tools/list')).tools.map(t => t.name);
  for (const n of ['plan_budgets', 'review_subscriptions', 'spending_checkin']) assert.ok(names.includes(n), n);
  for (const n of ['set_budgets', 'edit_goal', 'remove_goal']) assert.ok(!names.includes(n), n);
});
