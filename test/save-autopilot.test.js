// v1.7.0: saving on autopilot. The assistant (Muse) reads the month-end picture, sets what to move, and Budget it
// reminds you until you move it; an iPhone automation shows what's safe to spend when a shopping app opens.
// Run with: node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget.js');
const makeOps = require('../ops');
const sample = require('../sample.js');

const fresh = today => { const s = { hiddenBills: [], seenNew: 0, ...sample(today) }; B.useCats(s); return s; };

const opsAt = T => makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;

test('month end: where chequing ends the month, what is free to move, and every loan and goal for the assistant', () => {
  const s = fresh('2026-12-04');
  s.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 });
  const x = B.monthEnd(s, '2026-12-04');
  assert.equal(x.date, '2026-12-31'); assert.equal(x.days, 27);
  assert.ok(x.pay > 0, 'pay still coming this month');
  assert.ok(x.bills <= 0 && x.everyday >= 0);
  assert.equal(x.keep, B.KEEP_SAFE);
  assert.equal(x.free, Math.round(Math.max(0, Math.min(x.end, x.low ? x.low.bal : x.end) - B.KEEP_SAFE) * 100) / 100, 'free never dips under the $200 cushion at the lowest point');
  assert.ok(x.debts.some(d => d.name === 'Car loan' && d.apr === 7.9 && d.pay === 400), 'loans with rate and payment');
  assert.ok(x.goals.length >= 1 && x.goals.every(g => g.target > g.saved && g.monthly >= 0));
  // no made-up amount: Budget it gives the picture, the assistant decides
  assert.equal(B.saveMove(s, '2026-12-04'), null, 'nothing to move until the assistant sets it');
  const t = fresh('2026-12-04'); t.accounts = t.accounts.filter(a => a.type !== 'Chequing');
  assert.equal(B.monthEnd(t, '2026-12-04'), null, 'no chequing: no month end');
});

test('a move the assistant sets: split by goal, loan or savings, must add up, good for two weeks', () => {
  const T = '2026-12-04', OPS = opsAt(T), s = fresh(T);
  s.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 });
  const goal = s.goals[0].n;
  OPS['savemove.set'](s, { amount: 300, parts: [{ to: 'car loan', amount: 150 }, { to: goal.toLowerCase(), amount: 100 }, { to: 'Savings', amount: 50 }], note: 'You end the month with about $640 free.', from: 'Muse' });
  const m = B.saveMove(s, T);
  assert.equal(m.amount, 300); assert.equal(m.from, 'Muse'); assert.match(m.note, /\$640/);
  assert.deepEqual(m.parts.map(p => [p.kind, p.n, p.amount]), [['debt', 'Car loan', 150], ['goal', goal, 100], ['savings', 'Savings', 50]]);
  assert.throws(() => OPS['savemove.set'](s, { amount: 300, parts: [{ to: 'Savings', amount: 100 }] }), /add up to \$100\.00, not \$300\.00/);
  assert.throws(() => OPS['savemove.set'](s, { amount: 0 }), /Give an amount/);
  assert.equal(B.saveMove(s, T).amount, 300, 'a bad call leaves the move that was set');
  // no split: all of it to Savings
  const t = fresh(T); OPS['savemove.set'](t, { amount: 80 });
  assert.deepEqual(B.saveMove(t, T).parts.map(p => [p.kind, p.amount]), [['savings', 80]]);
  assert.ok(B.saveMove(t, '2026-12-18'), 'still there after 14 days');
  assert.equal(B.saveMove(t, '2026-12-19'), null, 'an old move goes away by itself');
});

test('“I moved it” adds to the goal and takes it off a loan kept by hand; “Not this time” changes nothing', () => {
  const T = '2026-12-04', OPS = opsAt(T), s = fresh(T);
  s.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 }, { id: 'bank', name: 'Bank loan', type: 'Loan', bal: -5000, apr: 9.9, pay: 200, item: 'it1' });
  const g = s.goals.find(x => !x.acct), was = g.saved;
  OPS['savemove.set'](s, { amount: 350, parts: [{ to: 'Car loan', amount: 150 }, { to: 'Bank loan', amount: 100 }, { to: g.n, amount: 100 }] });
  assert.match(OPS['savemove.done'](s, { moved: true }), /\$350 moved/);
  assert.equal(s.accounts.find(a => a.id === 'car').bal, -8250, 'a loan you keep by hand goes down');
  assert.equal(s.accounts.find(a => a.id === 'bank').bal, -5000, 'a bank-linked loan updates from the bank, not twice');
  assert.equal(g.saved, was + 100);
  assert.equal(B.saveMove(s, T), null, 'answered: gone from Home');
  assert.throws(() => OPS['savemove.done'](s, { moved: true }), /nothing to move/, 'can’t be counted twice');
  const t = fresh(T), before = t.goals.map(x => x.saved);
  OPS['savemove.set'](t, { amount: 100, parts: [{ to: t.goals[0].n, amount: 100 }] });
  OPS['savemove.done'](t, { moved: false });
  assert.deepEqual(t.goals.map(x => x.saved), before); assert.equal(t.saveMove.done, 'skipped'); assert.equal(B.saveMove(t, T), null);
});

test('debts: loans and cards with interest, highest rate first, with the debt-free month', () => {
  const s = fresh('2026-12-04');
  s.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 }, { id: 'stu', name: 'Student loan', type: 'Loan', bal: -12000, apr: 5.5, pay: 300 }, { id: 'new', name: 'Line of credit', type: 'Loan', bal: -3000 });
  const d = B.debtsOf(s).filter(x => x.type === 'Loan');
  assert.deepEqual(d.filter(x => x.hasApr).map(x => x.name), ['Car loan', 'Student loan'], 'highest interest first');
  assert.equal(d.find(x => x.id === 'car').months, 23);
  assert.equal(d.find(x => x.id === 'new').hasApr, false, 'no rate yet: Home asks for the plan');
});

test('before you shop: safe to spend, then the budget of the app you opened (or the one that is over)', () => {
  const s = fresh('2026-12-04');
  const amazon = B.spendCheck(s, '2026-12-04', 'Amazon');
  assert.match(amazon, /^Safe to spend \$[\d,]+ until Tue, Dec 15, about \$\d+ a day\./);
  assert.match(amazon, /Shopping is over by \$[\d,]+ this month\./);
  assert.match(amazon, /Skipping it keeps Emergency fund on track\./, 'an over budget reminds you what you’re saving for');
  const eats = B.spendCheck(s, '2026-12-04', 'Uber Eats');
  assert.match(eats, /Dining out: \$[\d,]+ left this month\.|Dining out is over by/);
  assert.match(B.spendCheck(s, '2026-12-04', 'Instagram'), /Shopping is over by/, 'an app it doesn’t know: the budget that is over');
  // over until payday: the first words say stop
  for (const a of s.accounts) if (a.type === 'Chequing') a.bal = 50;
  assert.match(B.spendCheck(s, '2026-12-04', 'Amazon'), /^Stop: you’re \$[\d,]+ over until payday \(Tue, Dec 15\)\./);
  assert.match(B.spendCheck({ accounts: [], txns: [], budgets: {}, goals: [], bills: [], rules: [] }, '2026-12-04'), /needs a payday or a budget/);
});

// ---------------------------------------------------------------- the laptop app: the key and the one line
const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-save-'));
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
let PORT, proc, cookie = '';
const req = async (method, url, body, headers = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
before(async () => {
  PORT = await freePort();
  const env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '',
    BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', PLAID_CLIENT_ID: '', PLAID_SECRET: '', HOME_IP_CHECK: 'off', HOME_IPS: '', HOME_IT_URL: '' };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Ana'], { env, input: 'ana-password\n', encoding: 'utf8' });
  spawnSync(process.execPath, [SERVER, 'sample', 'Ana'], { env, encoding: 'utf8' });
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 15000);
    const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); proc.on('exit', c => rej(new Error('server stopped early (' + c + '): ' + out))); });
  assert.equal((await req('POST', '/api/login', { name: 'Ana', password: 'ana-password' })).status, 200);
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('the “Before you shop” key reads one line and nothing else; the Apple Pay key can’t read it', async () => {
  const check = (key, app = 'Amazon') => fetch(`http://127.0.0.1:${PORT}/api/check?app=${encodeURIComponent(app)}`, { headers: { Authorization: 'Bearer ' + key } })
    .then(async r => ({ status: r.status, type: r.headers.get('content-type'), text: await r.text() }));
  assert.equal((await req('GET', '/api/check/key')).data.has, false);
  const k = await req('POST', '/api/check/key'); assert.equal(k.status, 200); assert.match(k.data.key, /^bic_/);
  assert.match(k.data.url, /\/api\/check$/);
  const r = await check(k.data.key);
  assert.equal(r.status, 200, r.text); assert.match(r.type, /^text\/plain/);
  assert.match(r.text, /Safe to spend|Stop:|Shopping/);
  assert.equal((await check('bic_wrong')).status, 401);
  // the key opens nothing else
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/state`, { headers: { Authorization: 'Bearer ' + k.data.key } })).status, 401);
  // and the other key can't read the line
  const tap = await req('POST', '/api/tap/key');
  assert.equal((await check(tap.data.key)).status, 401);
  // a new key stops the old one; removing it stops it too
  const k2 = (await req('POST', '/api/check/key')).data.key;
  assert.equal((await check(k.data.key)).status, 401); assert.equal((await check(k2)).status, 200);
  assert.equal((await req('GET', '/api/check/key')).data.has, true);
  await req('POST', '/api/check/key/remove'); assert.equal((await check(k2)).status, 401);
});

test('the assistant reads the month end and sets the move; Home then shows it until it is answered', async () => {
  const env = { ...process.env, DATA_DIR: path.join(DIR, 'data') };
  const out = spawnSync(process.execPath, [SERVER, 'mcp-key', 'Ana'], { env, encoding: 'utf8' });
  const key = /(bik_[A-Za-z0-9_-]+)/.exec(out.stdout + out.stderr)[1];
  const tool = async (name, args = {}) => {
    const r = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    return (await r.json()).result;
  };
  const look = await tool('month_end_outlook');
  assert.ok(!look.isError, look.content[0].text);
  assert.match(look.content[0].text, /^Month end \(\d{4}-\d\d-\d\d, \d+ days away\): chequing goes from/);
  assert.match(look.content[0].text, /Free to move without going under \$200\.00: about \$[\d,.]+\./);
  const goal = (await req('GET', '/api/state')).data.state.goals[0].n;
  const set = await tool('set_savings_move', { amount: 120, parts: [{ to: goal, amount: 70 }, { to: 'Savings', amount: 50 }], note: 'You end the month with room to spare.' });
  assert.ok(!set.isError, set.content[0].text);
  assert.match(set.content[0].text, /^Set\. Budget it now shows “Move \$120\.00” on Home/);
  const st = (await req('GET', '/api/state')).data.state;
  assert.equal(st.saveMove.amount, 120); assert.equal(st.saveMove.from, 'Muse');
  assert.match((await tool('month_end_outlook')).content[0].text, /Already set and not moved yet: \$120\.00/);
  const bad = await tool('set_savings_move', { amount: 120, parts: [{ to: 'Savings', amount: 20 }] });
  assert.ok(bad.isError || /add up/.test(bad.content[0].text), 'parts that don’t add up are refused');
});
