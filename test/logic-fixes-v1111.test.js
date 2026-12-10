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
