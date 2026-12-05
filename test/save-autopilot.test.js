// v1.7.0: saving on autopilot. On payday, Budget it says what to move to savings (pay yourself first), and an
// iPhone automation can show what's safe to spend the moment a shopping app opens ("Before you shop").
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

test('payday: each goal’s share of this paycheque, and what is still safe to spend after it', () => {
  // the sample is paid on the 1st and the 15th
  const ps = B.paydaySave(fresh('2026-12-15'), '2026-12-15');
  assert.ok(ps, 'a payday card on the 15th');
  assert.equal(ps.date, '2026-12-15'); assert.equal(ps.pay, 2850); assert.equal(ps.every, 'twice a month');
  assert.deepEqual(ps.parts.map(x => x.n), ['Emergency fund', 'Japan trip', 'New laptop']);
  for (const x of ps.parts) assert.equal(x.amount % 5, 0, 'rounded up to $5');
  assert.equal(ps.total, ps.parts.reduce((s, x) => s + x.amount, 0));
  assert.ok(ps.left >= B.KEEP_SAFE, 'leaves at least $200 safe to spend');
  assert.equal(B.paydaySave(fresh('2026-12-17'), '2026-12-17').date, '2026-12-15', 'still there two days later (pay can land late)');
  assert.equal(B.paydaySave(fresh('2026-12-18'), '2026-12-18'), null, 'gone after that');
  assert.equal(B.paydaySave(fresh('2026-12-10'), '2026-12-10'), null, 'nothing between paydays');
});

test('payday with no goals has no card (no made-up 10%), and a tight paycheque gets no card', () => {
  const s = fresh('2026-12-15'); s.goals = [];
  assert.equal(B.paydaySave(s, '2026-12-15'), null, 'Sherry: the amount comes from her own goals, not a rule of thumb');
  // almost nothing in chequing: there is no room to save without going under $200 safe to spend
  const t = fresh('2026-12-15'); for (const a of t.accounts) if (a.type === 'Chequing') a.bal = 300;
  assert.equal(B.paydaySave(t, '2026-12-15'), null);
});

test('payday: only part of what the goals want when that is all there is room for', () => {
  const s = fresh('2026-12-15');
  const safe = B.safeToSpend(s, '2026-12-15').amount, full = B.paydaySave(s, '2026-12-15').total;
  // take away enough cash that the full amount no longer fits above $200
  const cut = safe - B.KEEP_SAFE - Math.round(full / 2);
  for (const a of s.accounts) if (a.type === 'Chequing') { a.bal -= cut; break; }
  const ps = B.paydaySave(s, '2026-12-15');
  assert.ok(ps.total < full && ps.total > 0, `${ps.total} of ${full}`);
  assert.ok(ps.left >= B.KEEP_SAFE - 0.01, 'never below $200 safe to spend: ' + ps.left);
});

test('“I moved it” adds each share to its goal; “Not this time” puts the card away; both until the next pay', () => {
  const T = '2026-12-15', OPS = makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
  const s = fresh(T), ps = B.paydaySave(s, T), was = Object.fromEntries(s.goals.map(g => [g.id, g.saved]));
  assert.match(OPS['payday.saved'](s, { moved: true }), /put away this payday/);
  for (const x of ps.parts) assert.equal(s.goals.find(g => g.id === x.id).saved, was[x.id] + x.amount, x.n);
  assert.equal(B.paydaySave(s, T), null, 'answered: no card until the next pay');
  assert.throws(() => OPS['payday.saved'](s, { moved: true }), /already done/, 'can’t be counted twice');
  const t = fresh(T); OPS['payday.saved'](t, { moved: false });
  assert.deepEqual(t.goals.map(g => g.saved), fresh(T).goals.map(g => g.saved), 'Not this time changes no goal');
  assert.equal(B.paydaySave(t, T), null);
  OPS['paysave.set'](t, { on: false }); assert.equal(t.paydaySaveOff, true);
  OPS['paysave.set'](t, { on: true }); assert.equal(t.paydaySaveOff, false);
});

test('debt first: a loan with a monthly payment comes before the goals, highest interest first, never twice', () => {
  const T = '2026-12-15', OPS = makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
  const s = fresh(T);
  s.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 }, { id: 'stu', name: 'Student loan', type: 'Loan', bal: -12000, apr: 5.5, pay: 300 });
  const d = B.debtsOf(s);
  assert.deepEqual(d.filter(x => x.type === 'Loan').map(x => x.name), ['Car loan', 'Student loan'], 'highest interest first');
  assert.equal(d.find(x => x.id === 'car').months, 23);
  const ps = B.paydaySave(s, T);
  assert.deepEqual(ps.parts.slice(0, 2).map(x => [x.n, x.amount, x.debt]), [['Car loan', 200, true], ['Student loan', 150, true]], 'half the monthly payment, twice a month');
  assert.equal(ps.parts[2].n, 'Emergency fund', 'goals after debt');
  // a loan you keep by hand goes down by what you paid; goals get theirs
  OPS['payday.saved'](s, { moved: true });
  assert.equal(s.accounts.find(a => a.id === 'car').bal, -8200);
  // a loan already paid by a bill before payday isn't asked for again
  const t = fresh(T); t.accounts.push({ id: 'car', name: 'Car loan', type: 'Loan', bal: -8400, apr: 7.9, pay: 400 });
  for (const m of ['2026-09', '2026-10', '2026-11']) t.txns.push({ id: 'cl' + m, acct: 'chq', date: m + '-20', a: -400, m: 'Car loan payment', c: 'home' });
  assert.ok(B.safeToSpend(t, T).bills.some(b => /car loan/i.test(b.n)), 'the bank shows it as a bill');
  assert.ok(!B.paydaySave(t, T).parts.some(x => x.debt), 'already a bill: not asked for twice');
  // no rate or no payment yet: no debt line (Home asks for the plan instead)
  const u = fresh(T); u.accounts.push({ id: 'new', name: 'Line of credit', type: 'Loan', bal: -3000 });
  assert.ok(!B.paydaySave(u, T).parts.some(x => x.debt));
  assert.equal(B.debtsOf(u).find(x => x.id === 'new').hasApr, false);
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
