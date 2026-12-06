// Bills that come every 2 weeks (biweekly) or every week: added by hand, spotted from charges, from the bank, and
// counted in Plans, safe to spend, the per-day amount, the money calendar, reminders and the assistant. Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const T = (date, m, a, c, o = {}) => ({ id: Math.random().toString(36).slice(2), date, acct: 'chk', m, a, c, note: '', ...o });
const base = o => ({ accounts: [], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = () => makeOps(B, { today: () => '2026-11-09', rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
const ACCTS = [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 3000 }];

test.beforeEach(() => B.useCats({}));

test('a bill added every 2 weeks is due every 14 days from the day you pick', () => {
  const st = base(), O = ops();
  O['bill.add'](st, { n: 'Car loan', amount: 210, every: '2weeks', start: '2026-11-13' });
  const b = st.myBills[0];
  assert.equal(b.every, '2weeks'); assert.equal(b.start, '2026-11-13'); assert.equal(b.d, 13);
  let up = B.upcoming(st, '2026-11-09')[0];
  assert.equal(up.due, '2026-11-13'); assert.equal(up.days, 4); assert.equal(up.paid, false);
  // two weeks on, the next one
  assert.equal(B.upcoming(st, '2026-11-20')[0].due, '2026-11-27');
  // the day after it was due with no charge: late for a few days, then on to the next one
  up = B.upcoming(st, '2026-11-28')[0]; assert.equal(up.late, true); assert.equal(up.due, '2026-11-27');
  assert.equal(B.upcoming(st, '2026-12-02')[0].due, '2026-12-11');
  // the charge came out: paid, and the next one is two weeks later
  st.txns.push(T('2026-11-27', 'Car loan', -210, 'home'));
  up = B.upcoming(st, '2026-11-28')[0]; assert.equal(up.paid, true); assert.equal(up.late, false); assert.equal(up.due, '2026-12-11');
  // a start date in the past works too
  const st2 = base(); O['bill.add'](st2, { n: 'Gym', amount: 25, every: 'week', start: '2026-10-01', sub: true });
  assert.equal(B.upcoming(st2, '2026-11-09')[0].due, '2026-11-12');
  // weekly and every-2-weeks need the day; monthly ones keep working as before
  assert.throws(() => O['bill.add'](base(), { n: 'X', amount: 5, every: '2weeks' }), /next one is due/);
  O['bill.add'](st, { id: b.id, n: 'Car loan', amount: 210, d: 5 });
  assert.equal(st.myBills[0].every, 'month'); assert.equal(st.myBills[0].start, undefined);
});

test('how often a bill comes, in words and over a year', () => {
  assert.equal(B.everyText({ every: '2weeks' }), 'every 2 weeks'); assert.equal(B.everyText({ every: 'week' }), 'a week');
  assert.equal(B.everyText({ every: 'month' }), 'a month'); assert.equal(B.everyText({}), 'a month'); assert.equal(B.everyText({ every: 'year' }), 'a year');
  assert.deepEqual([{ every: '2weeks' }, { every: 'week' }, { every: 'month' }, { every: 'year' }].map(B.perYear), [26, 52, 12, 1]);
  assert.equal(B.okEvery('fortnight'), 'month');
  assert.deepEqual(B.dueDays({ every: '2weeks', start: '2026-11-13' }, '2026-11-01', '2026-12-31'), ['2026-11-13', '2026-11-27', '2026-12-11', '2026-12-25']);
});

test('charges every 2 weeks at the same price are spotted as a bill; a coffee every week is not', () => {
  const txns = [];
  for (const d of ['2026-09-18', '2026-10-02', '2026-10-16', '2026-10-30']) txns.push(T(d, 'LOANCO PAYMENT 4411', -180.5, 'shopping'));
  for (const d of ['2026-10-13', '2026-10-20', '2026-10-27', '2026-11-03']) txns.push(T(d, 'Tim Hortons', -(4 + Math.random() * 3), 'dining'));
  const st = base({ accounts: ACCTS, txns });
  const bs = B.bills(st, '2026-11-09');
  const loan = bs.find(b => /loanco/i.test(b.n));
  assert.ok(loan, JSON.stringify(bs.map(b => b.n)));
  assert.equal(loan.every, '2weeks'); assert.equal(loan.a, 180.5); assert.equal(loan.start, '2026-10-30');
  assert.ok(!bs.some(b => /tim/i.test(b.n)), 'a coffee is not a bill');
  assert.equal(B.upcoming(st, '2026-11-09').find(b => b.key === loan.key).due, '2026-11-13');
  // stopped (nothing for a month): no longer a bill
  assert.ok(!B.bills(st, '2026-12-10').some(b => /loanco/i.test(b.n)));
});

test('the bank’s weekly and every-2-weeks bills come in', () => {
  const r = { outflow_streams: [
    { stream_id: 's1', merchant_name: 'Loanco', frequency: 'BIWEEKLY', predicted_next_date: '2026-11-13', average_amount: { amount: 180 }, is_active: true },
    { stream_id: 's2', merchant_name: 'Paper route', frequency: 'WEEKLY', last_date: '2026-11-06', average_amount: { amount: 12 }, is_active: true },
    { stream_id: 's3', merchant_name: 'Twice', frequency: 'SEMI_MONTHLY', last_date: '2026-11-06', average_amount: { amount: 12 }, is_active: true }] };
  const pb = B.plaidBills(r);
  assert.deepEqual(pb.map(b => [b.n, b.every, b.start]), [['Loanco', '2weeks', '2026-11-13'], ['Paper route', 'week', '2026-11-06']]);
  const st = base({ plaidBills: pb, txns: [T('2026-11-06', 'Paper route', -12, 'home')] });
  const up = B.upcoming(st, '2026-11-09');
  assert.equal(up.find(b => b.n === 'Loanco').due, '2026-11-13');
  assert.equal(up.find(b => b.n === 'Paper route').due, '2026-11-13');
});

test('every time it comes counts: safe to spend, per day, the money calendar, reminders and subscriptions', () => {
  const pay = ['2026-10-01', '2026-10-15', '2026-11-01'].map(d => T(d, 'PAYROLL ACME', 2000, 'income'));
  const st = base({ accounts: ACCTS, txns: pay, budgets: { home: 2000, fun: 300 } });
  const O = ops();
  O['bill.add'](st, { n: 'Daycare', amount: 100, every: 'week', start: '2026-11-10' });
  O['bill.add'](st, { n: 'Streamy', amount: 10, every: '2weeks', start: '2026-11-12', c: 'fun', sub: true });
  // payday is the 15th: Daycare on the 10th, Streamy on the 12th
  const s = B.safeToSpend(st, '2026-11-09');
  assert.equal(s.payday.next, '2026-11-15');
  assert.deepEqual(s.bills.map(b => [b.n, b.due]), [['Daycare', '2026-11-10'], ['Streamy', '2026-11-12']]);
  // a later payday (the pay of the 15th has come in): Daycare twice before it
  st.txns.push(T('2026-11-15', 'PAYROLL ACME', 2000, 'income'));
  const s2 = B.safeToSpend(st, '2026-11-16');
  assert.equal(s2.bills.filter(b => b.n === 'Daycare').length, 2);
  // the money calendar puts each one in
  const f = B.forecast(st, '2026-11-09', { days: 28 });
  const days = n => f.days.filter(d => d.items.some(x => x.n === n)).map(d => d.date);
  assert.deepEqual(days('Daycare'), ['2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01']);
  assert.deepEqual(days('Streamy'), ['2026-11-12', '2026-11-26']);
  // per day sets aside Streamy twice this month (12th and 26th) in Fun
  const free = 300 - 20, left = 30 - 9 + 1;
  assert.equal(B.perDay(st, '2026-11-09'), Math.round(free / left * 100) / 100);
  // the reminder the evening before
  assert.deepEqual(B.billNudges(st, '2026-11-09').map(x => x.b.n), ['Daycare']);
  assert.deepEqual(B.billNudges(st, '2026-11-16').map(x => x.b.n), ['Daycare']);
});
