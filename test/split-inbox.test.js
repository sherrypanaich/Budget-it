// v1.4.0: move a charge to Split it's "To split" list and divide it there later; once it's divided, only my share counts.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-inbox-'));
const SPLIT_KEY = 'hsk_test_key_abcdefghijklmnop';
let PORT, proc, env, key, me;
// A tiny Split it: a "To split" list by ref, and a test can mark one split or removed
const inbox = new Map(), calls = [];
const fakeSplit = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const j = JSON.parse(b || '{}'), name = j.params?.name, a = j.params?.arguments || {}; calls.push(name);
    const reply = (text, sc) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text }], structuredContent: sc } })); };
    if (req.headers.authorization !== 'Bearer ' + SPLIT_KEY) { res.writeHead(401); return res.end('{}'); }
    if (name === 'list_groups') return reply('"House": you, Mo', { groups: [{ name: 'House' }] });
    if (name === 'inbox_add') { const dup = inbox.has(a.ref); if (!dup) inbox.set(a.ref, { ref: a.ref, state: 'waiting', amount: a.amount }); return reply(`Added ${a.title} to To split.`, { id: 'in_' + a.ref, ref: a.ref, duplicate: dup }); }
    if (name === 'dismiss_inbox_item') { const x = inbox.get(a.item); if (x) x.state = 'removed'; return reply(x ? 'Kept as yours.' : 'No charge like that.', {}); }
    if (name === 'inbox_status') return reply('ok', { items: (a.refs || []).map(r => inbox.get(r)).filter(Boolean) });
    reply('unknown', {});
  });
});
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const cli = (args, input = '') => spawnSync(process.execPath, [SERVER, ...args], { env, input, encoding: 'utf8' }).stdout;
async function as(name, password) {
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Forwarded-For': '10.6.0.1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  assert.equal((await call('POST', '/api/login', { name, password })).status, 200);
  return { call, state: async () => (await call('GET', '/api/state')).data.state };
}
const tool = async (name, args = {}) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'X-Forwarded-For': '10.6.1.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return { text: j.result.content[0].text, error: !!j.result.isError }; };

before(async () => {
  PORT = await freePort(); const sp = await listen(fakeSplit);
  env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', PLAID_CLIENT_ID: '', PLAID_SECRET: '', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', SPLIT_IT_URL: `http://127.0.0.1:${sp}` };
  cli(['add-user', 'Sherry'], 'password123\n'); cli(['sample', 'Sherry']);
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { proc.stdout.on('data', d => /running at/.test(d) && res()); proc.on('exit', c => rej(new Error('server exited ' + c))); });
  key = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry']))[1];
  me = await as('Sherry', 'password123');
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakeSplit.close(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('the assistant says Split it needs linking first', async () => {
  const t = (await me.state()).txns.find(x => x.a < 0 && !x.other && x.c === 'dining');
  assert.match((await tool('move_to_split_it', { id: t.id })).text, /isn’t linked/);
});

test('a charge moved to Split it waits there; once divided, only my share counts', async () => {
  assert.equal((await me.call('POST', '/api/splitit/connect', { url: env.SPLIT_IT_URL, key: SPLIT_KEY })).status, 200);
  const t = (await me.state()).txns.find(x => x.a <= -40 && !x.other && !x.split && x.c === 'groceries');
  const r = await me.call('POST', '/api/splitit/inbox', { id: t.id });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.match(r.data.msg, /Moved to Split it/);
  let now = (await me.state()).txns.find(x => x.id === t.id);
  assert.equal(now.inbox, t.id); assert.equal(now.a, t.a);   // still all mine until it's divided
  assert.match((await me.call('POST', '/api/splitit/inbox', { id: t.id })).data.msg, /already waiting/);
  // divided in Split it: my share is a third
  const total = Math.round(-t.a * 100), mine = Math.round(total / 3);
  Object.assign(inbox.get(t.id), { state: 'split', group: 'House', totalCents: total, yourShareCents: mine });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  now = (await me.state()).txns.find(x => x.id === t.id);
  assert.equal(now.inbox, undefined); assert.equal(now.sentTo, 'House'); assert.equal(Math.round(-now.a * 100), mine);
  assert.ok((await me.state()).txns.some(x => x.splitOf === t.id && x.owed));
});

test('a divided charge follows Split it afterwards: split edited, expense deleted, divided again, kept as mine', async () => {
  const t0 = (await me.state()).txns.find(x => x.wasInbox && x.split), ref = t0.wasInbox;
  const part = async () => (await me.state()).txns.find(x => x.splitOf === t0.id && x.owed), now = async () => (await me.state()).txns.find(x => x.id === t0.id);
  const total = Math.round(-(t0.a + (await part()).a) * 100), third = Math.round(total / 3), half = Math.round(total / 2);
  assert.equal(Math.round(-t0.a * 100), third);
  // nothing changed there: nothing changes here
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 0);
  // the split was edited in Split it: my share is half now
  Object.assign(inbox.get(ref), { yourShareCents: half });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  assert.equal(Math.round(-(await now()).a * 100), half); assert.equal(Math.round(-(await part()).a * 100), total - half);
  assert.equal((await me.state()).txns.filter(x => x.splitOf === t0.id).length, 1, 'one owed part, not two');
  // the expense was deleted in Split it: the charge waits there again, and all of it counts here
  Object.assign(inbox.get(ref), { state: 'waiting' });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  let t = await now();
  assert.equal(Math.round(-t.a * 100), total); assert.equal(t.split, undefined); assert.equal(await part(), undefined);
  assert.equal(t.inbox, ref); assert.equal(t.sentTo, 'Split it, to split');
  // divided again there
  Object.assign(inbox.get(ref), { state: 'split', group: 'House', totalCents: total, yourShareCents: third });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  t = await now(); assert.equal(Math.round(-t.a * 100), third); assert.equal(t.sentTo, 'House'); assert.equal(t.inbox, undefined);
  // and then kept as only mine there: all of it counts here and it no longer says Split it
  Object.assign(inbox.get(ref), { state: 'removed' });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  t = await now(); assert.equal(Math.round(-t.a * 100), total); assert.equal(t.sentTo, undefined); assert.equal(t.wasInbox, undefined); assert.equal(await part(), undefined);
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 0);
});

test('the assistant can move a charge, and one removed in Split it is all mine again', async () => {
  const t = (await me.state()).txns.find(x => x.a < 0 && !x.other && !x.split && !x.inbox && !x.sentTo && x.c === 'dining');
  assert.match((await tool('move_to_split_it', { id: t.id })).text, /Moved to Split it/);
  inbox.get(t.id).state = 'removed';
  await me.call('POST', '/api/splitit/inbox/check', {});
  const now = (await me.state()).txns.find(x => x.id === t.id);
  assert.equal(now.inbox, undefined); assert.equal(now.sentTo, undefined); assert.equal(now.a, t.a);
});

test('a charge waiting in Split it can’t be split by category here, and Undo can’t forget that it waits there', async () => {
  const t = (await me.state()).txns.find(x => x.a <= -20 && !x.other && !x.split && !x.inbox && !x.sentTo && x.c === 'shopping');
  assert.ok(t, 'the sample has a shopping charge');
  // a change from before, so there is something to undo
  assert.equal((await me.call('POST', '/api/op', { op: 'txn.update', args: { id: t.id, note: 'for the house' } })).status, 200);
  assert.match((await tool('move_to_split_it', { id: t.id })).text, /Moved to Split it/);
  // Split here first and the share Split it sends back later would no longer fit, so all of it would keep counting
  const sp = await tool('split_charge', { id: t.id, amount: 5, category: 'home' });
  assert.ok(sp.error); assert.match(sp.text, /waiting in Split it/);
  const op = await me.call('POST', '/api/op', { op: 'txn.split', args: { id: t.id, amount: 5, c: 'home' } });
  assert.equal(op.status, 400); assert.match(op.data.error, /waiting in Split it/);
  // It is in Split it now: undoing here must not take the mark off and leave it there
  const un = await tool('undo_last_change');
  assert.ok(un.error, un.text); assert.match(un.text, /Nothing to undo/);
  let now = (await me.state()).txns.find(x => x.id === t.id);
  assert.equal(now.inbox, t.id); assert.equal(now.note, 'for the house');
  // divided there: half is mine, and the part owed back doesn't carry the waiting mark
  const total = Math.round(-t.a * 100), mine = Math.round(total / 2);
  Object.assign(inbox.get(t.id), { state: 'split', group: 'House', totalCents: total, yourShareCents: mine });
  assert.equal((await me.call('POST', '/api/splitit/inbox/check', {})).data.n, 1);
  const st = await me.state(); now = st.txns.find(x => x.id === t.id);
  assert.equal(Math.round(-now.a * 100), mine);
  const owed = st.txns.find(x => x.splitOf === t.id && x.owed);
  assert.equal(owed.inbox, undefined); assert.equal(owed.sentTo, undefined);
  assert.ok((await tool('undo_last_change')).error, 'what Split it divided can’t be undone from here');
});

test('an assistant that divides a charge in Split it reads the new numbers here right away', async () => {
  // Only an open page or the ten-minute round used to look at Split it, so the budget an assistant read right after
  // dividing a charge still held the whole charge.
  const t = (await me.state()).txns.find(x => x.a <= -30 && !x.other && !x.split && !x.inbox && !x.wasInbox && !x.splitOf && x.c === 'dining');
  assert.match((await tool('move_to_split_it', { id: t.id })).text, /Moved to Split it/);
  const line = async () => (await tool('list_transactions', { search: t.id })).text;
  const amount = v => new RegExp('-\\$' + v.toFixed(2).replace('.', '\\.'));
  const whole = (await tool('list_transactions', { month: t.date.slice(0, 7), category: 'Dining out' })).text;
  assert.match(whole, amount(-t.a), 'still all mine while it waits');
  const total = Math.round(-t.a * 100), mine = Math.round(total / 2);
  Object.assign(inbox.get(t.id), { state: 'split', group: 'House', totalCents: total, yourShareCents: mine });
  const after = (await tool('list_transactions', { month: t.date.slice(0, 7), category: 'Dining out' })).text;   // no page opened, no wait
  assert.match(after, amount(mine / 100), after);
  const now = (await me.state()).txns.find(x => x.id === t.id);
  assert.equal(Math.round(-now.a * 100), mine); assert.equal(now.inbox, undefined);
});

test('a cash purchase deleted here while it waits in Split it comes off the To split list there', async () => {
  // It stayed in To split as a charge nobody could find here: dividing it there changed nothing in this budget.
  assert.match((await tool('add_cash_purchase', { amount: 44, what: 'Garage sale lamp', category: 'shopping' })).text, /Added/);
  const t = (await me.state()).txns.find(x => x.m === 'Garage sale lamp');
  assert.match((await tool('move_to_split_it', { id: t.id })).text, /Moved to Split it/);
  assert.equal(inbox.get(t.id).state, 'waiting');
  assert.ok(!(await tool('delete_cash_purchase', { id: t.id })).error);
  for (let i = 0; i < 40 && inbox.get(t.id).state !== 'removed'; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(inbox.get(t.id).state, 'removed');
  assert.ok(calls.includes('dismiss_inbox_item'));
});
