// Dec 10 logic fixes (v1.11.1): a bill every 2 weeks paid early, takeout that isn't a bill, who added a bill.
// Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const T = (date, m, a, c = 'home') => ({ id: Math.random().toString(36).slice(2), date, acct: 'chk', m, a, c, note: '' });
const base = o => ({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 3000 }], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = (day = '2026-11-20') => makeOps(B, { today: () => day, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;

test.beforeEach(() => B.useCats({}));

test('a car loan every 2 weeks paid a few days early is paid: no reminder, not held back twice, never late', () => {
  const st = base();
  ops()['bill.add'](st, { n: 'Car loan', amount: 232.66, every: '2weeks', start: '2026-11-23' });
  st.txns.push(T('2026-11-23', 'Car loan', -232.66), T('2026-12-07', 'Car loan', -232.66), T('2026-12-19', 'Car loan', -232.66));
  for (const d of ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']) {
    const u = B.upcoming(st, d)[0];
    assert.equal(u.paid, true, d); assert.equal(u.late, false, d); assert.equal(u.due, '2027-01-04', d);
    assert.deepEqual(B.billNudges(st, d), [], d);
    assert.ok(!B.comingUp(st, d, 14).some(x => x.due === '2026-12-21'), d);
  }
  assert.deepEqual(B.monthBills(st, '2026-12-19', '2026-12').map(x => [x.due, x.paid]), [['2026-12-07', true], ['2026-12-21', true]]);
  // sent 5 days early it isn't late after the day
  st.txns.pop(); st.txns.push(T('2026-12-16', 'Car loan', -232.66));
  assert.equal(B.upcoming(st, '2026-12-22')[0].late, false);
  // not paid at all: late for 3 days, as before, and the evening-before reminder still comes
  st.txns.pop();
  assert.deepEqual(B.billNudges(st, '2026-12-20').map(x => x.b.n), ['Car loan']);
  assert.equal(B.upcoming(st, '2026-12-22')[0].late, true);
  // the first one, paid before its first due day
  const st2 = base(); ops()['bill.add'](st2, { n: 'Gym', amount: 25, every: 'week', start: '2026-11-24' });
  st2.txns.push(T('2026-11-22', 'Gym', -25, 'fitness'));
  const g = B.upcoming(st2, '2026-11-22')[0]; assert.equal(g.paid, true); assert.equal(g.due, '2026-12-01');
});

test('takeout twice on about the same day is not a bill; a known subscription or the same price 3 months is', () => {
  const st = base({ txns: [
    T('2026-10-05', 'Pizza Pizza', -24.19, 'delivery'), T('2026-11-06', 'Pizza Pizza', -21.5, 'delivery'),
    T('2026-09-12', 'COSTCO MEMBERSHIP FEE', -9.99, 'shopping'), T('2026-10-12', 'COSTCO MEMBERSHIP FEE', -9.99, 'shopping'), T('2026-11-12', 'COSTCO MEMBERSHIP FEE', -9.99, 'shopping'),
    T('2026-10-03', 'FIDO MOBILE', -53.11, 'phone'), T('2026-11-03', 'FIDO MOBILE', -53.11, 'phone'),
    T('2026-10-20', 'SPOTIFY', -15.81, 'subs'), T('2026-11-20', 'SPOTIFY', -15.81, 'subs')] });
  const names = B.bills(st, '2026-11-25').map(b => b.n).sort();
  assert.ok(!names.some(n => /pizza/i.test(n)), names.join(', '));
  assert.ok(names.some(n => /fido/i.test(n)) && names.some(n => /spotify/i.test(n)) && names.some(n => /costco/i.test(n)), names.join(', '));
});

test('a bill says who added it: an assistant’s name, none when you added it on the page', () => {
  const st = base(), O = ops();
  O['bill.add'](st, { n: 'Hydro', amount: 80, d: 8, by: 'Muse' });
  O['bill.add'](st, { n: 'Rent', amount: 1200, d: 1 });
  assert.equal(st.myBills[0].by, 'Muse'); assert.equal(st.myBills[1].by, undefined);
  // editing it on the page keeps who added it
  O['bill.add'](st, { id: st.myBills[0].id, n: 'Hydro One', amount: 85, d: 8 });
  assert.equal(st.myBills[0].by, 'Muse');
  assert.equal(B.bills(st, '2026-11-20').find(b => b.n === 'Hydro One').by, 'Muse');
});

test('pay split in two deposits is one payday: the whole pay, and only the chequing part on the money calendar', () => {
  const st = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 1000 }, { id: 'sav', name: 'Savings', type: 'Savings', bal: 5000 }] });
  for (const d of ['2026-09-04', '2026-09-18', '2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27'])
    st.txns.push(T(d, 'PAYROLL ACME', 1500, 'income'), { ...T(d, 'PAYROLL ACME', 500, 'income'), acct: 'sav' });
  const p = B.payday(st, '2026-12-01');
  assert.equal(p.amount, 2000, 'it read about $1,000'); assert.equal(p.toChq, 1500);
  const pay = B.forecast(st, '2026-12-01', { days: 14 }).days.flatMap(d => d.items).filter(x => x.kind === 'pay');
  assert.deepEqual(pay.map(x => [x.a]), [[1500]]);
});

test('pay every 2 weeks that came a day early for Christmas keeps its Friday', () => {
  const st = base();
  for (const d of ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27', '2026-12-11', '2026-12-24']) st.txns.push(T(d, 'PAYROLL ACME', 2000, 'income'));
  for (const day of ['2026-12-24', '2026-12-26', '2027-01-07']) {
    const p = B.payday(st, day);
    assert.equal(p.next, '2027-01-08', day); assert.equal(p.late, undefined, day);
    assert.deepEqual(p.coming.slice(0, 3), ['2027-01-08', '2027-01-22', '2027-02-05'], day);
  }
  // pay that moved to Thursdays for good is followed after two of them
  st.txns.push(T('2027-01-07', 'PAYROLL ACME', 2000, 'income'));
  assert.equal(B.payday(st, '2027-01-08').next, '2027-01-21');
});

test('a return on a card is not the other side of a transfer from chequing', () => {
  const day = n => B.ymd(new Date(Date.now() - n * 864e5));
  const st = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 3000 }, { id: 'amex', name: 'Amex', type: 'Credit card', bal: -400 }] });
  st.txns.push({ ...T(day(9), 'WINNERS #412', -59.99, 'clothes'), id: 'buy', acct: 'amex' }, { ...T(day(3), 'E-TRANSFER SENT JANE', -59.99, 'gifts'), id: 'gift' },
    { ...T(day(2), 'WINNERS #412', 59.99, 'clothes'), id: 'back', acct: 'amex' },
    { ...T(day(1), 'AMEX PAYMENT', -300, 'shopping'), id: 'out' }, { ...T(day(0), 'PAYMENT RECEIVED THANK YOU', 300, 'shopping'), id: 'in', acct: 'amex' });
  assert.equal(B.matchTransfers(st), 1);
  const by = id => st.txns.find(t => t.id === id);
  assert.equal(by('gift').c, 'gifts'); assert.equal(by('back').c, 'clothes'); assert.equal(by('gift').pair, undefined);
  assert.equal(by('out').pair, 'in'); assert.equal(by('in').c, 'transfer');
});

test('a new budget doesn’t roll over or carry the month before it, when there was no budget', () => {
  const st = base({ carry: {} });
  st.txns.push(T('2026-11-10', 'Uber Eats', -480, 'dining'), T('2026-11-12', 'Pho', -120, 'dining'), T('2026-11-05', 'Loblaws', -100, 'groceries'), T('2026-12-05', 'Loblaws', -350, 'groceries'));
  const O = ops('2026-12-02');
  O['budget.set'](st, { c: 'dining', amount: 300, rollover: true, carry: true });
  O['budget.setMany'](st, { budgets: [{ c: 'groceries', amount: 500 }] }); st.rollover.groceries = true;
  assert.equal(B.limit(st, 'dining', '2026-12'), 300, 'it read $0');
  assert.equal(B.limit(st, 'groceries', '2026-12'), 500, 'it read $900');
  // the month after, it rolls over as before; changing the amount keeps when it started
  O['budget.set'](st, { c: 'groceries', amount: 450 });
  assert.equal(B.limit(st, 'groceries', '2027-01'), 550);
  assert.equal(B.limit(st, 'groceries', '2026-12'), 450);
  // removed and set again, it starts again
  ops('2027-01-03')['budget.set'](st, { c: 'groceries', amount: 0 }); assert.equal(st.budgetSince.groceries, undefined);
  ops('2027-01-03')['budget.set'](st, { c: 'groceries', amount: 450, rollover: true }); assert.equal(B.limit(st, 'groceries', '2027-01'), 450);
  // budgets from before this update have no start month and roll over as they did
  const old = base({ budgets: { groceries: 500 }, rollover: { groceries: true }, txns: [T('2026-11-05', 'Loblaws', -100, 'groceries')] });
  assert.equal(B.limit(old, 'groceries', '2026-12'), 900);
});

test('how the month ends, asked on its last day, is about today only', () => {
  const st = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 2000 }] });
  ops('2026-10-01')['bill.add'](st, { n: 'Rent', amount: 1400, d: 1 });
  st.txns.push(T('2026-11-01', 'Rent', -1400), T('2026-12-01', 'Rent', -1400));
  const x = B.monthEnd(st, '2026-12-31');
  assert.equal(x.days, 0); assert.equal(x.end, 2000, 'it counted January and February’s rent'); assert.equal(x.bills, 0);
  assert.deepEqual(x.low, { date: '2026-12-31', bal: 2000 });
  // with pay after the month ends, rent on the 1st still comes out of what is free
  for (const d of ['2026-11-08', '2026-12-08']) st.txns.push(T(d, 'PAYROLL ACME', 2500, 'income'));
  const y = B.monthEnd(st, '2026-12-31');
  assert.equal(y.end, 2000); assert.equal(y.after.bal, 600); assert.equal(y.free, 400);
  assert.equal(B.forecast(st, '2026-12-31').days.length, 43, 'no days asked is still six weeks');
});

test('rent where only my share counts is still the same bill, at what leaves the bank', () => {
  const st = base({ ...sample('2026-12-10') });
  const rent = st.txns.find(t => t.m === 'Maple Property Mgmt' && t.date === '2026-12-01');
  const bill = () => B.upcoming(st, '2026-12-28').find(b => b.n === 'Maple Property Mgmt');
  assert.equal(bill().a, 1650);
  // December's rent went to Split it, a third of it mine: it used to drop off the bills, safe to spend and the reminders
  ops('2026-12-10')['txn.share'](st, { id: rent.id, amount: 1100, to: 'House' });
  assert.equal(rent.a, -550);
  assert.deepEqual([bill().a, bill().due, bill().paid], [1650, '2027-01-01', true]);
  assert.ok(B.billNudges(st, '2026-12-31').some(x => x.b.n === 'Maple Property Mgmt'), 'the evening before Jan 1');
});

// ---------- through the running app: Budget it with its clock on Dec 30, and a stand-in for Split it ----------
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), http = require('http'), net = require('net'), os = require('os'), path = require('path');
const live = (() => {
  const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-v1111-')), SERVER = path.join(__dirname, '..', 'server.js');
  const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  // the laptop's clock says Dec 30, noon in Toronto
  const clock = path.join(DIR, 'clock.js');
  fs.writeFileSync(clock, `const R = Date, off = ${Date.parse('2026-12-30T12:00:00-05:00')} - R.now();
globalThis.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } };`);
  // Split it, as Budget it sees it: the expenses it has, which the test changes
  const split = { entries: [], n: 0 };
  const answer = (name, a) => {
    if (name === 'list_groups') return { text: '"House": you, Mo, Jo. You’re all square in this group.' };
    if (name === 'add_expense') { const id = 'e' + ++split.n, share = Math.round(a.amount * 100 / 3);
      split.entries.unshift({ id, kind: 'expense', date: a.date, title: a.title, amount: a.amount, amountCents: Math.round(a.amount * 100), currency: 'CAD', group: a.group, paidByYou: true, yourShareCents: share, category: 'groceries' });
      return { text: `Added "${a.title}" in "${a.group}". Your share: $${(share / 100).toFixed(2)}.`, data: { id, duplicate: false, yourShareCents: share, totalCents: Math.round(a.amount * 100), currency: 'CAD' } }; }
    if (name === 'recent_expenses') return { text: 'list', data: { currency: 'CAD', entries: split.entries } };
    if (name === 'list_bills') return { text: 'No repeating bills are set up.', data: { currency: 'CAD', bills: [] } };
    return { text: 'ok', data: { items: [] } };
  };
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const j = JSON.parse(b || '{}'), r = answer(j.params?.name, j.params?.arguments || {});
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: { content: [{ type: 'text', text: r.text }], structuredContent: r.data } })); }); });
  let proc, env, PORT, cookie = '', key;
  const call = async (method, url, body) => { const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.8.0.1', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: r.status, data: await r.json().catch(() => null) }; };
  const tool = async (name, args = {}) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return j.result; };
  return { split, call, tool,
    async start() {
      PORT = await freePort(); const sp = await freePort(); await new Promise(r => fake.listen(sp, '127.0.0.1', r));
      env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', PLAID_CLIENT_ID: '', PLAID_SECRET: '', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '',
        TZ: 'America/Toronto', SPLIT_IT_URL: `http://127.0.0.1:${sp}`, NODE_OPTIONS: `--require ${clock}` };
      const cli = (args, input = '') => spawnSync(process.execPath, [SERVER, ...args], { env, input, encoding: 'utf8' }).stdout;
      cli(['add-user', 'Sherry'], 'pw-12345678\npw-12345678\n'); cli(['sample', 'Sherry']);
      proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      await new Promise((res, rej) => { let out = ''; const t = setTimeout(() => rej(new Error('did not start: ' + out)), 15000);
        const on = d => { out += d; if (/running at/.test(out)) { clearTimeout(t); res(); } }; proc.stdout.on('data', on); proc.stderr.on('data', on); });
      cli(['link-split', 'Sherry'], 'split-key-for-the-other-apps-123\n');
      key = (/^\s+(\S{20,})\s*$/m.exec(cli(['mcp-key', 'Sherry'])) || [])[1];
      assert.equal((await call('POST', '/api/login', { name: 'Sherry', password: 'pw-12345678' })).status, 200);
    },
    async stop() { if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; } fake.close(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  };
})();
test.before(() => live.start());
test.after(() => live.stop());

test('what needs me on Dec 30 has the rent due Jan 1, though December’s is paid', async () => {
  const r = await live.tool('what_needs_me');
  assert.match(r.content[0].text, /"Maple Property Mgmt" \$1,650\.00 is due 2027-01-01\./);
  assert.ok(r.structuredContent.billsSoon.some(b => b.name === 'Maple Property Mgmt' && b.due === '2027-01-01' && !b.late));
});

test('a charge sent to Split it with only my share counted follows the expense there: split changed, then deleted', async () => {
  const add = await live.call('POST', '/api/op', { op: 'txn.add', args: { amount: 90, m: 'Costco run', c: 'groceries' } });
  const t = add.data.state.txns.findLast(x => x.m === 'Costco run' && !x.splitOf);
  const sent = await live.call('POST', '/api/splitit/send', { id: t.id, group: 'House', mine: true });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const mine = async () => { await live.call('GET', '/api/splitit/matches?fresh=1'); return (await live.call('GET', '/api/state')).data.state.txns.filter(x => x.id === t.id || x.splitOf === t.id).map(x => x.a); };
  assert.deepEqual(await mine(), [-30, -60]);
  assert.deepEqual(await mine(), [-30, -60], 'nothing changes while Split it has it the same');
  // Jo is taken off it in Split it: half is mine now, and Mo owes back $45
  Object.assign(live.split.entries[0], { yourShareCents: 4500 });
  assert.deepEqual(await mine(), [-45, -45]);
  // deleted in Split it: all of it is mine again (it stayed $45, with $45 "owed back by housemates")
  live.split.entries.shift();
  assert.deepEqual(await mine(), [-90]);
  const after = (await live.call('GET', '/api/state')).data.state.txns.find(x => x.id === t.id);
  assert.deepEqual([after.sentTo, after.sentRef, after.split], [undefined, undefined, undefined], 'it can be sent again');
});

test('a bill can be marked paid by hand before the bank shows it, and the charge later is the same payment', () => {
  const st = base(), O = ops('2026-12-10');
  O['bill.add'](st, { n: 'Rogers', amount: 56.5, d: 14, by: 'Muse' });
  const id = st.myBills[0].id;
  let r = B.upcoming(st, '2026-12-10')[0]; assert.equal(r.paid, false); assert.equal(r.due, '2026-12-14');
  O['bill.paid'](st, { id, ym: '2026-12' });
  r = B.upcoming(st, '2026-12-10')[0]; assert.equal(r.paid, true); assert.equal(r.due, '2027-01-14');
  assert.deepEqual(B.billNudges(st, '2026-12-13'), []);
  // the charge comes in: still one payment for December
  st.txns.push(T('2026-12-14', 'ROGERS', -56.5, 'phone'));
  assert.deepEqual(B.monthBills(st, '2026-12-15', '2026-12').filter(x => x.n === 'Rogers').map(x => x.paid), [true]);
  // every 2 weeks: the day marked counts like a charge on that day
  const st2 = base(); O['bill.add'](st2, { n: 'Car loan', amount: 232.66, every: '2weeks', start: '2026-12-07' });
  const lid = st2.myBills[0].id;
  O['bill.paid'](st2, { id: lid, day: '2026-12-19' });
  r = B.upcoming(st2, '2026-12-19')[0]; assert.equal(r.paid, true); assert.equal(r.due, '2027-01-04');
  O['bill.paid'](st2, { id: lid, day: '2026-12-19', on: false });
  assert.equal(B.upcoming(st2, '2026-12-19')[0].due, '2026-12-21');
  assert.throws(() => O['bill.paid'](st2, { id: lid, day: '2026-02-30' }), /Pick a day/);
});

// ---------- an assistant's answers about money back, amounts, the year, goals and the Amex ----------
test('money back comes off the top places and the report’s total, also for a top bought the month before', () => {
  const st = base({ txns: [T('2026-12-05', 'WINNERS', -59.99, 'clothes'), T('2026-12-08', 'WINNERS', 59.99, 'clothes'), T('2026-12-02', 'LOBLAWS', -91.3, 'groceries')] });
  // the top went back: Winners isn't where most money went (it read "Winners $59.99", with Shopping at $0)
  assert.deepEqual(B.topMerchants(st, '2026-12', 5).map(x => x.name), ['Loblaws']);
  assert.deepEqual(B.report(st, '2026-12-01', '2026-12-31').places.map(x => x.name), ['Loblaws']);
  // bought in November, back in December: December's report says what December's money out says
  st.txns[0].date = '2026-11-28';
  const r = B.report(st, '2026-12-01', '2026-12-31');
  assert.equal(r.spent, B.moneyOut(st, '2026-12')); assert.equal(r.spent, 31.31, 'it read $91.30');
  assert.deepEqual(r.back.map(x => [x.name, x.amount]), [['Shopping', 59.99]]);
  assert.equal(B.round2(r.byCat.reduce((s, c) => s + c.spent, 0) - r.back.reduce((s, c) => s + c.amount, 0)), r.spent);
  assert.deepEqual([r.nww.needs, r.nww.wants], [31.31, 0]);
});

test('an assistant’s answers: a return in the check-in, an amount search, the year by main category, a goal emptied, the Amex', async () => {
  const text = async (name, args) => { const r = await live.tool(name, args); assert.ok(!r.isError, name + ': ' + r.content[0].text); return r; };
  // a top bought and taken back this month leaves everyday spending so far as it was (it counted the top, not the return)
  const before = (await text('spending_checkin')).structuredContent.spentSoFar;
  const imp = await live.call('POST', '/api/op', { op: 'csv.import', args: { text: 'Date,Description,Amount\n2026-12-20,ZARA TOP,-59.99\n2026-12-22,ZARA TOP,59.99\n2026-12-21,GIFT SHOP,-190.00\n', name: 'Old card' } });
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  for (const x of imp.data.state.txns.filter(t => /ZARA TOP|GIFT SHOP/.test(t.m))) await live.call('POST', '/api/op', { op: 'txn.update', args: { id: x.id, c: 'clothes' } });
  assert.equal((await text('spending_checkin')).structuredContent.spentSoFar, B.round2(before + 190));
  // "90" is $90 something, not $190.00 or a $1,636.90 paycheque
  const amounts = s => [...s.matchAll(/\| -?\$([\d,]+\.\d\d) \|/g)].map(m => +m[1].replace(/,/g, ''));
  const ninety = (await text('list_transactions', { search: '90', month: '2026-12' })).content[0].text;
  assert.ok(amounts(ninety).every(v => Math.floor(v) === 90), ninety);
  assert.deepEqual(amounts((await text('list_transactions', { search: '$190', month: '2026-12' })).content[0].text), [190]);
  // the year's categories are main ones with the smaller ones inside, the same as the report for the year
  const yr = (await text('year_review', { year: '2026' })).content[0].text, rep = (await text('spending_report', { from: '2026-01-01' })).structuredContent;
  for (const c of rep.byCat) assert.ok(yr.includes(`${c.name} $${c.spent.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`), `${c.name} ${c.spent}: ${yr}`);
  // taking $500 from a goal with $150 in it took $150, but said $500
  await text('create_goal', { name: 'Concert', target: 400, by: 'March' });
  await text('add_to_goal', { goal: 'Concert', amount: 150 });
  assert.match((await text('add_to_goal', { goal: 'Concert', amount: -500 })).content[0].text, /^Took out 150\.00 CAD from "Concert", all that was in it \(0\.00 CAD of 400\.00 CAD saved\)/);
  assert.match((await live.tool('add_to_goal', { goal: 'Concert', amount: -20 })).content[0].text, /Nothing is saved in "Concert"/);
  // "Amex" finds a card called American Express
  await live.call('POST', '/api/op', { op: 'account.add', args: { name: 'American Express card', type: 'Credit card', bal: 820.55 } });
  assert.match((await text('payoff_plan', { account: 'Amex', apr: 21.99, payment: 200 })).content[0].text, /^"American Express card": paying \$200\.00 a month clears \$820\.55 in 5 months/);
  assert.match((await text('set_card_dates', { card: 'my amex', close_day: 3 })).content[0].text, /American Express/);
});

// ---------------------------------------------------------------- walking the days around the holidays
const payTo = (st, from, to) => { for (let d = from; d <= to; d = B.addDays(d, 14)) st.txns.push(T(d, 'Payroll Acme', 1800, 'income')); return st; };

test('a bill the bank hasn’t shown yet the day after it was due is still held back in safe to spend', () => {
  const st = payTo(base({ myBills: [{ id: 'fido', n: 'Fido', a: 55, d: 20, c: 'home', since: '2026-11-01' }, { id: 'car', n: 'Car loan', a: 232.66, every: '2weeks', start: '2026-12-07', d: 7, c: 'home', since: '2026-11-01' }] }), '2026-09-10', '2026-12-17');
  st.txns.push(T('2026-12-07', 'Car loan', -232.66));
  const on = d => B.safeToSpend(st, d);
  assert.equal(on('2026-12-20').amount, 2712.34);
  // Fido due the 20th and the car loan due the 21st, neither in yet: still held back, as the money calendar has them
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) {
    assert.equal(on(d).amount, 2712.34, d);
    assert.ok(B.forecast(st, d, { days: 1 }).days[0].items.some(x => x.n === 'Fido' && x.late), d);
  }
  assert.deepEqual(on('2026-12-22').bills.map(b => [b.n, b.due, !!b.late]), [['Fido', '2026-12-20', true], ['Car loan', '2026-12-21', true]]);
  // the charges come in: they are paid, and the money has left chequing, so nothing is held back twice
  st.txns.push(T('2026-12-22', 'Fido', -55), T('2026-12-22', 'Car loan', -232.66)); st.accounts[0].bal = 3000 - 55 - 232.66;
  assert.equal(on('2026-12-22').amount, 2712.34);
  // late for more than 3 days it was most likely paid under another name: not held back (as before)
  st.txns.splice(-2, 2); st.accounts[0].bal = 3000;
  assert.ok(!on('2026-12-24').bills.some(b => b.n === 'Fido'));
});

test('the amount a day for everyday spending doesn’t jump while a bill in a budget is a day late', () => {
  const st = base({ budgets: { fun: 300 }, myBills: [{ id: 'swim', n: 'Swim class', a: 30, every: 'week', start: '2026-12-01', d: 1, c: 'fun', since: '2026-11-20' }, { id: 'spot', n: 'Spotify', a: 12, d: 20, c: 'fun', since: '2026-11-20' }] });
  st.txns.push(T('2026-12-01', 'Swim class', -30, 'fun'));
  const left = d => B.round2(B.perDay(st, d) * (B.daysIn('2026-12') - B.dayOf(d) + 1));
  // $300 less the $30 class, the four classes still to come and Spotify: $138 for the rest of December
  for (const d of ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']) assert.ok(Math.abs(left(d) - 138) < 0.1, d + ': ' + left(d));
  assert.equal(B.perDay(st, '2026-12-09'), 6, 'it read $11.22 a day');
  // Spotify a day late on the 21st still comes off
  assert.ok(Math.abs(left('2026-12-21') - left('2026-12-20')) < 0.1);
});

test('your share of a house bill stays spoken for on the day Split it posts it, until you pay the housemate', () => {
  const HM = require('../housemates')(B);
  const data = d => ({ currency: 'CAD', bills: [{ title: 'Rent', group: 'House', every: 'month', due: d.due, paused: false, variable: false, amountCents: 330000, yourShareCents: 110000, paidBy: 'Jo', paidByYou: false, ...(d.last ? { lastDate: d.last, lastShareCents: 110000 } : {}) }] });
  const st = (today, d) => payTo(base({ splitBills: { day: today, list: HM.houseBillsFrom(data(d), 'CAD', today) } }), '2026-09-10', today);
  // Dec 31: rent due tomorrow is held back
  assert.equal(B.safeToSpend(st('2026-12-31', { due: '2027-01-01', last: '2026-12-01' }), '2026-12-31').amount, 1900);
  // Jan 1, after Split it posted it: its next due day is Feb 1, and January's $1,100 is still to pay Jo (it read $3,000)
  for (const d of ['2027-01-01', '2027-01-05']) {
    const s = st(d, { due: '2027-02-01', last: '2027-01-01' }), x = B.safeToSpend(s, d);
    assert.equal(x.amount, 1900, d); assert.deepEqual(x.bills.map(b => [b.n, b.a]), [['Rent (your share)', 1100]]);
    assert.ok(B.forecast(s, d, { days: 3 }).days[0].items.some(i => i.n === 'Rent (your share)'), d);
  }
  // paid Jo back (a settle-up Budget it matched): nothing held back
  const paid = st('2027-01-02', { due: '2027-02-01', last: '2027-01-01' });
  paid.txns.push({ ...T('2027-01-02', 'E-TRANSFER JO', -1100, 'transfer'), splitMatch: { kind: 'settle', who: 'Jo' } }); paid.accounts[0].bal = 1900;
  assert.equal(B.safeToSpend(paid, '2027-01-02').amount, 1900);
  // a week on, Budget it stops holding it back (paid some other way)
  assert.equal(B.safeToSpend(st('2027-01-09', { due: '2027-02-01', last: '2027-01-01' }), '2027-01-09').amount, 3000);
  // an older Split it that doesn't send the last posting: as before
  assert.equal(B.safeToSpend(st('2027-01-01', { due: '2027-02-01' }), '2027-01-01').amount, 3000);
});

// ---------- the laptop's own notifications (server.js, push stubbed: what would go to the phone is kept in a list) ----------
let phone;
function serverWithPhone() {   // one server for this file (require keeps the first); each test starts with an empty list
  if (phone) { phone.sent.length = 0; return phone; }
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-push-'));
  fs.writeFileSync(path.join(dir, 'push.json'), JSON.stringify({ subs: { u1: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'a', auth: 'b' } }] } }));
  process.env.DATA_DIR = dir;
  const sent = [], push = require('../push');
  push.sendOne = async (k, sub, m) => { sent.push(m.title); return 'ok'; };
  const S = require('../server');
  return (phone = { S, db: S._db(), sent });
}

test('December’s recap still comes when the laptop was off on Jan 1: once, the first morning it runs that week', async () => {
  const { S, db, sent } = serverWithPhone();
  db.people.u1 = base({ txns: [T('2026-12-05', 'PAYROLL ACME', 2000, 'income'), T('2026-12-08', 'Loblaws', -150, 'groceries')] });
  await S.monthlyRecap(new Date(2027, 0, 2, 8, 0));
  assert.deepEqual(sent, [], 'not before 9 in the morning');
  await S.monthlyRecap(new Date(2027, 0, 2, 9, 30));
  assert.deepEqual(sent, ['December: $2,000 in, $150 out'], 'it waited for a Jan 1 that had passed');
  await S.monthlyRecap(new Date(2027, 0, 2, 12, 0)); await S.monthlyRecap(new Date(2027, 0, 3, 10, 0));
  assert.equal(sent.length, 1, 'once');
  // later than the first week it is left for good; on the 1st it goes as before
  db.people.u1.txns.push(T('2027-01-05', 'Loblaws', -80, 'groceries'), T('2027-02-05', 'Loblaws', -90, 'groceries'));
  await S.monthlyRecap(new Date(2027, 1, 8, 10, 0)); assert.equal(sent.length, 1);
  await S.monthlyRecap(new Date(2027, 2, 1, 9, 15)); assert.equal(sent.length, 2); assert.match(sent[1], /^February/);
});

test('"Chequing is running low" comes once a low spell, not again at the month change or each week', async () => {
  const { S, db, sent } = serverWithPhone();
  db.people.u1 = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 60 }] });
  const days = (from, n) => Array.from({ length: n }, (_, i) => B.ymd(new Date(new Date(from + 'T12:00:00').getTime() + i * 864e5)));
  for (const d of days('2026-12-26', 15)) await S.headsUp('u1', d);   // Dec 26 to Jan 9, a bank update a day
  assert.deepEqual(sent, ['Chequing is running low'], 'it came Dec 26, again Dec 28, Jan 1 and Jan 7');
  // the page keeps the same heads-up for the whole spell, so dismissing it once is enough
  assert.equal(B.alerts(db.people.u1, '2027-01-09').find(a => a.kind === 'low').key, 'low:2026-12-26');
  // pay came in: the spell is over. Low again later is a new heads-up
  db.people.u1.accounts[0].bal = 2000; await S.headsUp('u1', '2027-01-10');
  assert.equal(db.people.u1.lowFrom, undefined);
  db.people.u1.accounts[0].bal = 40; await S.headsUp('u1', '2027-01-20'); await S.headsUp('u1', '2027-01-21');
  assert.deepEqual(sent, ['Chequing is running low', 'Chequing is running low']);
});

test('a loan with no payment saved uses its loan payment bill for the payoff plan', () => {
  const st = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 3000 }, { id: 'ln', name: 'Car Loan', type: 'Loan', bal: -18928.5, apr: 7.99 }] });
  ops()['bill.add'](st, { n: 'LOAN PAYMENT - Pre-authorized debit', amount: 232.66, every: '2weeks', start: '2026-12-07' });
  ops()['bill.add'](st, { n: 'Fido', amount: 53.11, d: 20 });
  const lb = B.loanBill(st, st.accounts[1], '2026-12-10');
  assert.equal(lb.a, 232.66); assert.equal(lb.every, '2weeks'); assert.equal(lb.monthly, Math.round(232.66 * 26 / 12 * 100) / 100);
  assert.equal(B.loanBill(st, st.accounts[0], '2026-12-10'), null, 'only for a loan');
});

// ---------- notifications at the right hour, once (Dec 10, later) ----------
test('a bank update at 3 AM sends nothing: its heads-ups wait in the database for the morning', async () => {
  const crypto = require('crypto'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-night-')), DATA = path.join(DIR, 'data'), LOG = path.join(DIR, 'push.log'), SERVER = path.join(__dirname, '..', 'server.js');
  const AT = '2026-12-11T03:10:00-05:00', day = n => B.ymd(new Date(new Date('2026-12-11T12:00:00').getTime() - n * 864e5));
  // the laptop's clock at 3:10 AM, and the phone a list in a file
  const pre = path.join(DIR, 'pre.js');
  fs.writeFileSync(pre, `const R = Date, off = ${Date.parse(AT)} - R.now();
globalThis.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } };
const push = require(${JSON.stringify(path.join(__dirname, '..', 'push.js'))}); push.sendOne = async (k, s, m) => { require('fs').appendFileSync(${JSON.stringify(LOG)}, m.title + '\\n'); return 'ok'; };`);
  const plaidFake = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const j = JSON.parse(b || '{}'), send = x => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(x)); };
    if (req.url === '/accounts/get') return send({ accounts: [{ account_id: 'chk', mask: '0000', type: 'depository', subtype: 'checking', name: 'Chequing', balances: { current: 900 } }] });
    if (req.url === '/transactions/sync') return send({ added: j.cursor === 'c9' ? [{ transaction_id: 'n1', account_id: 'chk', amount: 520, name: 'Best Buy', merchant_name: 'Best Buy', date: day(0), pending: false }] : [], modified: [], removed: [], next_cursor: 'c10', has_more: false });
    send({});
  }); });
  await new Promise(r => plaidFake.listen(0, '127.0.0.1', r));
  const env = { ...process.env, TZ: 'America/Toronto', DATA_DIR: DATA, PORT: '0', HOST: '127.0.0.1', UPDATE_CHECK: 'off', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', SPLIT_IT_URL: '',
    PLAID_CLIENT_ID: 'id', PLAID_SECRET: 's', PLAID_ENV: 'sandbox', PLAID_URL: 'http://127.0.0.1:' + plaidFake.address().port, PLAID_WEBHOOK_URL: '', PLAID_START_SYNC_MS: '300', BUDGET_IT_KEY: 'k', NODE_OPTIONS: `--require ${pre}` };
  spawnSync(process.execPath, [SERVER, 'add-user', 'Robin'], { env, input: 'robin-password\n' });
  const uid = Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'users.json'))).users)[0];
  const k = crypto.createHash('sha256').update('k').digest(), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv), enc = Buffer.concat([c.update('acc'), c.final()]);
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify({ people: { [uid]: base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 900, item: 'item1', pid: 'chk' }], txns: [T(day(20), 'Loblaws', -120, 'groceries')] }) },
    items: { item1: { uid, token: 'v1:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'), cursor: 'c9', inst: 'Maple Bank', at: 1, syncedAt: Date.parse(AT) - 2 * 864e5, every: 24, hook: '' } } }));
  fs.writeFileSync(path.join(DATA, 'push.json'), JSON.stringify({ subs: { [uid]: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'a', auth: 'b' } }] } }));
  const proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    let st = null;
    for (let i = 0; i < 60 && !st?.heldNews; i++) { await new Promise(r => setTimeout(r, 100)); try { st = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8')).people[uid]; } catch {} }
    assert.ok(st.txns.some(t => t.m === 'Best Buy'), 'the update came in');
    assert.deepEqual(st.heldNews, { before: [] }, 'kept for the morning');
    assert.equal(fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '', '', '"$520.00 at Best Buy" went to the phone at 3:10 AM');
  } finally { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; plaidFake.close(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test('what waited for the morning goes after 8, once; more than 3 at once is one notification', async () => {
  const { S, db, sent } = serverWithPhone();
  const days = n => B.ymd(new Date(Date.now() - n * 864e5));
  db.people.u1 = base({ budgets: { groceries: 300 }, txns: [T(days(40), 'Netflix', -16.49, 'subs'), T(days(70), 'Netflix', -16.49, 'subs'), T(days(1), 'Netflix', -18.99, 'subs'),
    T(days(0), 'Best Buy', -520, 'shopping'), T(days(1), 'Ikea', -450, 'shopping'), T(days(0), 'Spotify', -12.99, 'subs'), T(days(0), 'Loblaws', -260, 'groceries')], heldNews: { before: [{ cat: 'groceries', state: 'ok' }] } });
  await S.morningNews(new Date(2026, 11, 11, 3, 10));
  assert.deepEqual(sent, [], 'still the night');
  await S.morningNews(new Date(2026, 11, 11, 8, 20));
  assert.deepEqual(sent, ['Groceries is at 87%', '4 things to look at in Budget it']);
  assert.equal(db.people.u1.heldNews, undefined);
  await S.morningNews(new Date(2026, 11, 11, 8, 35)); await S.headsUp('u1');
  assert.equal(sent.length, 2, 'once');
  // 3 or fewer stay one notification each, as before
  db.people.u1.txns.push(T(days(0), 'The Brick', -900, 'shopping')); await S.headsUp('u1');
  assert.deepEqual(sent.slice(2), ['$900.00 at The Brick']);
});

test('no evening "due tomorrow" for a bill she pays in Split it when Split it’s own reminders reach her', async () => {
  const { S, db, sent } = serverWithPhone();
  const HM = require('../housemates')(B);
  const data = remindsYou => ({ currency: 'CAD', remindsYou, bills: [{ title: 'Internet', group: 'House', every: 'month', due: '2026-12-16', paused: false, variable: false, amountCents: 9000, yourShareCents: 4500, paidBy: 'Robin', paidByYou: true },
    { title: 'Rent', group: 'House', every: 'month', due: '2027-01-01', paused: false, variable: false, amountCents: 330000, yourShareCents: 110000, paidBy: 'Jo', paidByYou: false }] });
  assert.deepEqual(HM.remindedThere(data(true), 'CAD'), [{ title: 'Internet', due: '2026-12-16' }]);
  assert.deepEqual(HM.remindedThere(data(false), 'CAD'), [], 'Split it’s reminders don’t reach her phone');
  const st = (reminded, day = '2026-12-15') => base({ myBills: [{ id: 'net', n: 'Internet', a: 90, d: 16, c: 'home', since: '2026-10-01' }, { id: 'gym', n: 'Gym', a: 30, d: 16, c: 'fitness', since: '2026-10-01' }],
    splitBills: { day, list: [], ...(reminded.length ? { reminded } : {}) } });
  db.people.u1 = st(HM.remindedThere(data(true), 'CAD'));
  await S.billReminders(new Date(2026, 11, 15, 18, 5));
  assert.deepEqual(sent, ['Gym is due tomorrow'], 'Internet came from Budget it at 6 PM after Split it’s at 9 AM');
  // Split it not heard from today, or its reminders off: Budget it reminds as before
  for (const s of [st(HM.remindedThere(data(true), 'CAD'), '2026-12-13'), st(HM.remindedThere(data(false), 'CAD'))]) {
    sent.length = 0; db.people.u1 = s; await S.billReminders(new Date(2026, 11, 15, 18, 5));
    assert.deepEqual(sent, ['2 bills due tomorrow']);
  }
});

// ---------------------------------------------------------------- review of the fixes above
test('a bill you added still turns paid from a charge in a category that isn’t a bill’s (only two months of it so far)', () => {
  // Piano lessons in Hobbies, charged as "PIANO LESSONS STUDIO": the takeout rule left the charges out, so the bill you
  // added lost its link to them and read late though it was paid
  const st = base();
  ops('2026-10-20')['bill.add'](st, { n: 'Piano lessons', amount: 120, d: 5, c: 'hobbies' });
  st.txns.push(T('2026-11-05', 'PIANO LESSONS STUDIO', -120, 'hobbies'), T('2026-12-05', 'PIANO LESSONS STUDIO', -120, 'hobbies'));
  const u = B.upcoming(st, '2026-12-07');
  assert.equal(u.length, 1, u.map(b => b.n).join(', '));
  assert.equal(u[0].paid, true); assert.equal(u[0].late, false); assert.equal(u[0].due, '2027-01-05');
  // with no bill of yours behind it, two months of it is still not a bill
  const st2 = base({ txns: st.txns });
  assert.deepEqual(B.bills(st2, '2026-12-07').map(b => b.n), []);
});

test('"Amex" still finds a card whose own name says Amex', async () => {
  await live.call('POST', '/api/op', { op: 'account.add', args: { name: 'SimplyCash Amex', type: 'Credit card', bal: 120 } });
  const r = await live.tool('set_card_dates', { card: 'my SimplyCash Amex', close_day: 5 });
  assert.ok(!r.isError, r.content[0].text); assert.match(r.content[0].text, /SimplyCash/);
  assert.match((await live.tool('payoff_plan', { account: 'simplycash amex', apr: 20, payment: 50 })).content[0].text, /^"SimplyCash Amex"/);
  // "Amex" alone still means the American Express card from the test above
  assert.match((await live.tool('payoff_plan', { account: 'Amex', apr: 20, payment: 300 })).content[0].text, /^"American Express card"/);
});
