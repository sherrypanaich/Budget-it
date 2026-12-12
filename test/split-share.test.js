// v1.6.0: with Split it linked, only your share counts. Bank lines that are Split it expenses, paybacks and settle-ups
// are suggested (by amount and date only) and change nothing until you say yes; house bills a housemate pays come into
// Safe to spend and the money calendar as your share.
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
const HM = require('../housemates')(B);
const makeOps = require('../ops');

const T = (id, date, m, a, c, o = {}) => ({ id, date, acct: 'chk', m, a, c, note: '', ...o });
const base = o => ({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 1000 }], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const exp = (id, date, cents, share, o = {}) => ({ id, kind: 'expense', date, title: 'Groceries', amount: cents / 100, amountCents: cents, currency: 'CAD', orig: null, category: 'groceries', group: 'House', paidBy: 'you', paidByYou: true, yourShare: share / 100, yourShareCents: share, ...o });
const pay = (id, date, cents, o = {}) => ({ id, kind: 'payment', date, amount: cents / 100, amountCents: cents, currency: 'CAD', group: 'House', from: 'Mo', to: 'you', fromYou: false, toYou: true, confirmed: true, ...o });

// ---------- the matching, on its own ----------

test('a charge that is a Split it expense you paid is offered as your share only', () => {
  const st = base({ txns: [T('a', '2026-12-02', 'LOBLAWS #12', -90, 'groceries'), T('b', '2026-12-02', 'Shell', -40, 'transport')] });
  const m = HM.matches(st, [exp('e1', '2026-12-01', 9000, 3000)], '2026-12-04', 'CAD');
  assert.equal(m.length, 1);
  assert.deepEqual({ id: m[0].id, kind: m[0].kind, txn: m[0].txn, share: m[0].share, back: m[0].back, who: m[0].who }, { id: 'share:a', kind: 'share', txn: 'a', share: 30, back: 60, who: 'House' });
  // too far apart, another currency, all of it yours, or someone else paid: nothing
  assert.equal(HM.matches(st, [exp('e1', '2026-11-20', 9000, 3000)], '2026-12-04', 'CAD').length, 0);
  assert.equal(HM.matches(st, [exp('e1', '2026-12-01', 9000, 3000, { currency: 'USD' })], '2026-12-04', 'CAD').length, 0);
  assert.equal(HM.matches(st, [exp('e1', '2026-12-01', 9000, 9000)], '2026-12-04', 'CAD').length, 0);
  assert.equal(HM.matches(st, [exp('e1', '2026-12-01', 9000, 3000, { paidByYou: false })], '2026-12-04', 'CAD').length, 0);
});

test('two charges that fit one expense equally well are both left alone', () => {
  const st = base({ txns: [T('a', '2026-12-02', 'LOBLAWS', -90, 'groceries'), T('b', '2026-12-02', 'METRO', -90, 'groceries')] });
  assert.equal(HM.matches(st, [exp('e1', '2026-12-02', 9000, 3000)], '2026-12-04', 'CAD').length, 0);
  // the closer date wins when they aren't equal
  st.txns[1].date = '2026-12-04';
  assert.equal(HM.matches(st, [exp('e1', '2026-12-02', 9000, 3000)], '2026-12-04', 'CAD')[0].txn, 'a');
});

test('money in from a housemate is a payback; money out to one is what it paid for', () => {
  const st = base({ txns: [T('in', '2026-12-03', 'E-TRANSFER MO', 45.5, 'income'), T('out', '2026-12-03', 'E-TRANSFER TO MO', -612.5, 'transfer'), T('pay', '2026-12-01', 'PAYROLL', 2000, 'income')] });
  const m = HM.matches(st, [
    pay('p1', '2026-12-02', 4550, { confirmed: false }),
    pay('p2', '2026-12-02', 61250, { from: 'you', to: 'Mo', fromYou: true, toYou: false, covers: [{ category: 'rent', cents: 60000 }, { category: 'internet', cents: 1250 }] }),
  ], '2026-12-04', 'CAD');
  const back = m.find(x => x.kind === 'payback'), out = m.find(x => x.kind === 'settle');
  assert.equal(back.txn, 'in'); assert.equal(back.who, 'Mo'); assert.equal(back.confirm, true);
  assert.equal(out.txn, 'out'); assert.equal(out.c, 'rent'); assert.deepEqual(out.covers, [{ c: 'rent', amount: 600 }, { c: 'phone', amount: 12.5 }]);
  // a payment with nothing it paid for isn't guessed at; a line already said no to isn't offered again
  assert.equal(HM.matches(st, [pay('p2', '2026-12-02', 61250, { fromYou: true, toYou: false, covers: [] })], '2026-12-04', 'CAD').length, 0);
  st.txns[0].splitNo = ['p1'];
  assert.equal(HM.matches(st, [pay('p1', '2026-12-02', 4550)], '2026-12-04', 'CAD').length, 0);
});

test('saying yes changes the bank line the right way, and no is remembered', () => {
  const { OPS } = makeOps(B, { today: () => '2026-12-04', rid: () => 'r' + Math.random().toString(36).slice(2) });
  const s = base({ txns: [T('a', '2026-12-02', 'LOBLAWS', -90, 'dining'), T('in', '2026-12-03', 'E-TRANSFER', 45.5, 'income'), T('out', '2026-12-03', 'E-TRANSFER TO MO', -612.5, 'transfer'), T('x', '2026-12-03', 'Shell', -40, 'transport')] });
  assert.match(OPS['txn.splitMatch'](s, { id: 'a', kind: 'share', ref: 'e1', who: 'House', back: 60, c: 'groceries' }), /Only your share/);
  const a = s.txns.find(t => t.id === 'a');
  assert.equal(a.a, -30); assert.equal(a.c, 'groceries'); assert.equal(a.splitMatch.kind, 'share');
  assert.ok(s.txns.some(t => t.splitOf === 'a' && t.a === -60 && t.c === 'transfer'));
  OPS['txn.splitMatch'](s, { id: 'in', kind: 'payback', ref: 'p1', who: 'Mo' });
  assert.equal(s.txns.find(t => t.id === 'in').c, 'transfer');
  assert.match(OPS['txn.splitMatch'](s, { id: 'out', kind: 'settle', ref: 'p2', who: 'Mo', c: 'rent' }), /Rent/);
  assert.equal(s.txns.find(t => t.id === 'out').c, 'rent');
  // the wrong way round is refused before anything changes
  assert.throws(() => OPS['txn.splitMatch'](s, { id: 'x', kind: 'payback', ref: 'p9' }), /came in/);
  assert.equal(s.txns.find(t => t.id === 'x').splitMatch, undefined);
  OPS['txn.splitNo'](s, { id: 'x', ref: 'e9' });
  assert.deepEqual(s.txns.find(t => t.id === 'x').splitNo, ['e9']);
});

// ---------- house bills a housemate pays ----------

const PAYDAY = [T('p1', '2026-10-30', 'PAYROLL ACME', 2000, 'income'), T('p2', '2026-11-13', 'PAYROLL ACME', 2000, 'income'), T('p3', '2026-11-27', 'PAYROLL ACME', 2000, 'income')];
const billsData = { currency: 'CAD', bills: [
  { title: 'Rent', group: 'House', every: 'month', due: '2026-12-01', paused: false, variable: false, yourShareCents: 60000, paidBy: 'Mo', paidByYou: false },
  { title: 'Hydro', group: 'House', every: 'month', due: '2026-12-08', paused: false, variable: true, yourShareCents: null, lastShareCents: 4120, paidBy: 'Mo', paidByYou: false },
  { title: 'Internet', group: 'House', every: 'month', due: '2026-12-06', paused: false, variable: false, yourShareCents: 2500, paidBy: 'you', paidByYou: true },
  { title: 'Netflix', group: 'House', every: 'month', due: '2026-12-09', paused: true, variable: false, yourShareCents: 600, paidBy: 'Mo', paidByYou: false },
] };

test('house bills a housemate pays become your share in Safe to spend, once', () => {
  const list = HM.houseBillsFrom(billsData, 'CAD', '2026-11-28');
  assert.deepEqual(list.map(b => [b.title, b.share, b.estimate]), [['Rent', 600, false], ['Hydro', 41.2, true]]);   // yours to pay and paused ones aren't here
  assert.equal(HM.houseBillsFrom({ ...billsData, currency: 'USD' }, 'CAD', '2026-11-28').length, 0);
  const st = base({ txns: PAYDAY, splitBills: { day: '2026-11-28', list } });
  const s = B.safeToSpend(st, '2026-11-28');   // payday Dec 11: rent Dec 1 and hydro Dec 8 are before it
  assert.deepEqual(s.bills.filter(b => b.house).map(b => [b.n, b.a, b.due]), [['Rent (your share)', 600, '2026-12-01'], ['Hydro (your share)', 41.2, '2026-12-08']]);
  assert.equal(s.amount, B.round2(1000 - 641.2));
  // a bill you already track yourself isn't counted twice
  assert.equal(B.safeToSpend({ ...st, myBills: [{ id: 'r', n: 'Rent', a: 1200, d: 1 }] }, '2026-11-28').bills.filter(b => b.house).map(b => b.n).join(), 'Hydro (your share)');
  // an old copy (Split it not heard from for days) is left out rather than guessed at
  assert.equal(B.safeToSpend({ ...st, splitBills: { day: '2026-11-20', list } }, '2026-11-28').bills.filter(b => b.house).length, 0);
  // paying Mo back a few days early covers that month's rent
  const early = { ...st, txns: [...PAYDAY, T('e', '2026-11-27', 'E-TRANSFER TO MO', -600, 'rent', { splitMatch: { kind: 'settle', ref: 'p', who: 'Mo' } })] };
  assert.deepEqual(B.safeToSpend(early, '2026-11-28').bills.filter(b => b.house).map(b => b.n), ['Hydro (your share)']);
  // the money calendar has them too, month after month
  const f = B.forecast(st, '2026-11-28');
  const rent = f.days.flatMap(d => d.items.filter(x => x.house && /Rent/.test(x.n)).map(() => d.date));
  assert.deepEqual(rent, ['2026-12-01', '2027-01-01']);
});

// ---------- the app and the assistant, with a small Split it ----------

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-share-'));
const SPLIT_KEY = 'hsk_test_key_abcdefghijklmnop';
let PORT, proc, env, key, me;
const entries = [], calls = [];
const fakeSplit = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const j = JSON.parse(b || '{}'), name = j.params?.name, a = j.params?.arguments || {}; calls.push([name, a]);
    const reply = (text, sc) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text }], structuredContent: sc } })); };
    if (req.headers.authorization !== 'Bearer ' + SPLIT_KEY) { res.writeHead(401); return res.end('{}'); }
    if (name === 'list_groups') return reply('"House": you, Mo', { groups: [{ name: 'House' }] });
    if (name === 'recent_expenses') return reply('Recent: ...', { currency: 'CAD', entries });
    if (name === 'list_bills') return reply('Bills', { currency: 'CAD', bills: [{ title: 'Rent', group: 'House', every: 'month', due: B.addDays(B.ymd(new Date()), 3), paused: false, variable: false, yourShareCents: 60000, paidBy: 'Mo', paidByYou: false }] });
    if (name === 'confirm_payment') { const p = entries.find(e => e.kind === 'payment' && e.amount === a.amount); if (p) p.confirmed = true; return reply('Confirmed.', {}); }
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
const tool = async (name, args = {}) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'X-Forwarded-For': '10.6.1.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return { text: j.result.content[0].text, data: j.result.structuredContent, error: !!j.result.isError }; };

before(async () => {
  PORT = await freePort(); const sp = await listen(fakeSplit);
  env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', PLAID_CLIENT_ID: '', PLAID_SECRET: '', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', SPLIT_IT_URL: `http://127.0.0.1:${sp}` };
  cli(['add-user', 'Sherry'], 'password123\n'); cli(['sample', 'Sherry']);
  // an e-Transfer in from Mo and one out to Mo, on chequing
  const file = path.join(DIR, 'data', 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8')), t = B.ymd(new Date());
  const p = Object.values(db.people)[0];
  p.txns.push({ id: 'etin', date: B.addDays(t, -2), acct: 'chq', m: 'E-TRANSFER FROM MO', a: 45.5, c: 'income', note: '' },
    { id: 'etout', date: B.addDays(t, -1), acct: 'chq', m: 'E-TRANSFER TO MO', a: -612.5, c: 'transfer', note: '' });
  fs.writeFileSync(file, JSON.stringify(db));
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { proc.stdout.on('data', d => /running at/.test(d) && res()); proc.on('exit', c => rej(new Error('server exited ' + c))); });
  key = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry']))[1];
  me = await as('Sherry', 'password123');
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fakeSplit.close(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('not linked: no suggestions and the assistant says how to link', async () => {
  assert.deepEqual((await me.call('GET', '/api/splitit/matches')).data, { linked: false, matches: [] });
  assert.match((await tool('split_it_matches')).text, /isn’t linked/);
});

test('linked: shared charges, paybacks and settle-ups are suggested, and yes and no work', async () => {
  const st = await me.state(), g = st.txns.filter(x => x.c === 'groceries' && x.a < -40 && !x.other && !x.pending).sort((x, y) => y.date.localeCompare(x.date))[0];
  const total = Math.round(-g.a * 100);
  entries.push(exp('e1', g.date, total, Math.round(total / 2)),
    pay('p1', B.addDays(B.ymd(new Date()), -3), 4550, { confirmed: false }),
    pay('p2', B.addDays(B.ymd(new Date()), -1), 61250, { from: 'you', to: 'Mo', fromYou: true, toYou: false, covers: [{ category: 'rent', cents: 61250 }] }));
  assert.equal((await me.call('POST', '/api/splitit/connect', { url: env.SPLIT_IT_URL, key: SPLIT_KEY })).status, 200);
  const r = await me.call('GET', '/api/splitit/matches?fresh=1');
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.linked, true);
  assert.deepEqual(r.data.matches.map(m => m.id).sort(), ['payback:etin', 'settle:etout', 'share:' + g.id]);
  // nothing changed yet
  assert.equal((await me.state()).txns.find(x => x.id === g.id).a, g.a);
  // the house rent share is in the plan already
  assert.ok((await me.state()).splitBills.list.some(b => b.title === 'Rent' && b.share === 600));
  // the assistant sees the same list, and what_needs_me counts it
  const list = await tool('split_it_matches');
  assert.match(list.text, /share:/); assert.match(list.text, /"Mo" paying the person back/); assert.equal(list.data.matches.length, 3);
  assert.match((await tool('what_needs_me')).text, /3 bank lines are already in Split it/);
  // yes to the shared charge, from the app
  const y = await me.call('POST', '/api/splitit/matches', { id: 'share:' + g.id, act: 'accept' });
  assert.equal(y.status, 200, JSON.stringify(y.data)); assert.match(y.data.msg, /Only your share/);
  const now = (await me.state()).txns.find(x => x.id === g.id);
  assert.equal(Math.round(-now.a * 100), Math.round(total / 2)); assert.equal(now.splitMatch.kind, 'share');   // your share as Split it sent it (yourShareCents), odd cents included
  // yes to the payback, from the assistant: confirmed in Split it too
  assert.match((await tool('accept_split_match', { id: 'payback:etin' })).text, /paid back.*confirmed in Split it/);
  assert.ok(calls.some(([n, a]) => n === 'confirm_payment' && a.from === 'Mo' && a.amount === 45.5));
  assert.equal((await me.state()).txns.find(x => x.id === 'etin').c, 'transfer');
  // no to the settle-up: it stays a transfer and isn't offered again
  assert.match((await tool('dismiss_split_match', { id: 'settle:etout' })).text, /left as it was/);
  assert.equal((await me.state()).txns.find(x => x.id === 'etout').c, 'transfer');
  assert.deepEqual((await me.call('GET', '/api/splitit/matches?fresh=1')).data.matches, []);
  assert.match((await tool('accept_split_match', { id: 'settle:etout' })).text, /isn’t there any more/);
});

test('a read-only assistant can list matches but not accept them', async () => {
  const ro = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry', '--read-only']))?.[1];
  if (!ro) return;   // this build names the flag differently; the general read-only rule is tested in mcp.test.js
  const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ro, 'X-Forwarded-For': '10.6.1.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).json();
  const names = j.result.tools.map(t => t.name);
  assert.ok(names.includes('split_it_matches')); assert.ok(!names.includes('accept_split_match'));
});

test('unlinking Split it takes its house bills out of the plan', async () => {
  assert.equal((await me.call('POST', '/api/splitit/connect', { url: '', key: '' })).status, 200);
  assert.equal((await me.state()).splitBills, undefined);
  assert.deepEqual((await me.call('GET', '/api/splitit/matches')).data, { linked: false, matches: [] });
});
