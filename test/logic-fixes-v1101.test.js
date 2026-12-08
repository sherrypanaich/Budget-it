// Logic fixes in 1.10.1: a bill paid a day early or a few days late across a month end counts for the right month,
// and a bill you added that the bank charges show too is one bill, not two.
// Run with: node --test
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');

const blank = () => ({ accounts: [], txns: [], budgets: {}, rollover: {}, carry: {}, rules: [], goals: [], hiddenBills: [], myBills: [], cats: [], catNames: {} });
const charge = (date, m, a, c = 'home') => ({ id: m + date, date, acct: 'chq', m, a, c });
const bill = (s, today, name) => B.upcoming(s, today).find(b => b.n === name);

test('rent due on the 1st and sent on the 30th is next month’s rent: not late, and no reminder the evening it was sent', () => {
  const s = blank();
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 1, c: 'rent' }];
  s.txns = [charge('2026-10-31', 'Rent', -1650, 'rent'), charge('2026-11-30', 'Rent', -1650, 'rent')];
  // the evening it was sent: December's is paid, so the next one is January's
  let b = bill(s, '2026-11-30', 'Rent');
  assert.equal(b.paid, true); assert.equal(b.late, false); assert.equal(b.due, '2027-01-01');
  assert.deepEqual(B.billNudges(s, '2026-11-30'), [], 'nothing to remind about');
  // in December it is paid, not late (it used to show late from the 2nd to the 31st)
  for (const day of ['2026-12-01', '2026-12-03', '2026-12-20']) { b = bill(s, day, 'Rent'); assert.equal(b.paid, true, day); assert.equal(b.late, false, day); assert.equal(b.due, '2027-01-01', day); }
  // the month lists agree: December's row is ticked, January's is not
  assert.equal(B.monthBills(s, '2026-12-03', '2026-12').find(x => x.n === 'Rent').paid, true);
  assert.equal(B.monthBills(s, '2026-12-03', '2027-01').find(x => x.n === 'Rent').paid, false);
  // the evening before January's, the reminder comes as usual
  assert.deepEqual(B.billNudges(s, '2026-12-31').map(x => x.b.n), ['Rent']);
});

test('a bill due on the 28th that the bank took on the 1st was last month’s: this month’s is still to come', () => {
  const s = blank();
  s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 3000 }];
  s.myBills = [{ id: 'b1', n: 'Hydro', a: 90, d: 28, c: 'utilities' }];
  s.txns = [charge('2026-10-28', 'Hydro', -90, 'utilities'), charge('2026-12-01', 'Hydro', -90, 'utilities'),
    ...['2026-10-23', '2026-11-06', '2026-11-20', '2026-12-04'].map(d => charge(d, 'ACME PAYROLL', 2000, 'income'))];
  // December's bill is not ticked off by November's late payment (it used to be: no reminder, nothing held back)
  let b = bill(s, '2026-12-02', 'Hydro');
  assert.equal(b.paid, false); assert.equal(b.late, false); assert.equal(b.due, '2026-12-28');
  assert.deepEqual(B.billNudges(s, '2026-12-27').map(x => x.b.n), ['Hydro']);
  assert.ok(B.comingUp(s, '2026-12-10', 21).some(x => x.n === 'Hydro' && x.due === '2026-12-28'));
  // and November's row shows paid, by the payment that came on December 1
  assert.equal(B.monthBills(s, '2026-12-02', '2026-11').find(x => x.n === 'Hydro').paid, true);
  // a payment in the middle of the month is still that month's
  s.txns.push(charge('2026-12-15', 'Hydro', -90, 'utilities'));
  b = bill(s, '2026-12-16', 'Hydro'); assert.equal(b.paid, true); assert.equal(b.due, '2027-01-28');
});

test('a bill spotted from charges keeps working across the month end: the 31st, the 1st, the 30th', () => {
  const s = blank();
  s.txns = [['2026-07-31', -1650], ['2026-09-01', -1650], ['2026-09-30', -1650], ['2026-11-02', -1650]].map(([date, a]) => charge(date, 'Maple Rent', a));
  const b = bill(s, '2026-11-11', 'Maple Rent');
  assert.equal(b.d, 1); assert.equal(b.paid, true); assert.equal(b.late, false); assert.equal(b.due, '2026-12-01');
  // October's rent went out on September 30, so October's row is paid
  assert.equal(B.monthBills(s, '2026-11-11', '2026-10').find(x => x.n === 'Maple Rent').paid, true);
});

test('a bill you added that the charges show too is one bill: counted once, and its charges mark it paid', () => {
  const s = blank();
  s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 5000 }];
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 1, c: 'rent', match: 'E-TRANSFER SENT LANDLORD' }, { id: 'b2', n: 'Netflix', a: 20.99, d: 12, c: 'subs' }, { id: 'b3', n: 'Bell', a: 60, d: 20, c: 'phone' }];
  for (const d of ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']) s.txns.push(charge(d, 'E-TRANSFER SENT LANDLORD', -1650, 'rent'));
  for (const d of ['2026-09-12', '2026-10-12', '2026-11-12']) s.txns.push(charge(d, 'NETFLIX.COM 866-579-7172 ON', -20.99, 'subs'));
  for (const d of ['2026-10-20', '2026-11-20']) s.txns.push(charge(d, 'BELL MOBILITY', -60, 'phone'), charge(d, 'BELL INTERNET', -95, 'phone'));
  for (const d of ['2026-10-09', '2026-10-23', '2026-11-06', '2026-11-20', '2026-12-04']) s.txns.push(charge(d, 'ACME PAYROLL', 2000, 'income'));
  const T = '2026-12-06', up = B.upcoming(s, T), names = up.map(b => b.n).sort();
  // Rent (linked by name), Netflix (the same name once tidied) and Bell Mobility (alike, and the same amount) are the
  // ones you added; Bell Internet is a different bill and stays.
  assert.deepEqual(names, ['Bell', 'Bell Internet', 'Netflix', 'Rent']);
  const safe = B.safeToSpend(s, T);
  assert.deepEqual(safe.bills.map(b => b.n), ['Netflix'], 'held back once before payday');
  assert.equal(safe.billsTotal, 20.99);
  // the bank's charge ticks yours off: Netflix on November 13 is paid, not late
  const n = bill(s, '2026-11-13', 'Netflix'); assert.equal(n.paid, true); assert.equal(n.late, false);
  // rent paid as an e-Transfer isn't everyday spending as well: the calendar's usual day stays small
  assert.ok(B.forecast(s, T).daily < 5, 'daily ' + B.forecast(s, T).daily);
  // a price increase on one you added is still pointed out
  s.txns.push(charge('2026-12-05', 'NETFLIX.COM 866-579-7172 ON', -23.99, 'subs'));
  assert.ok(B.alerts(s, T).some(a => a.kind === 'priceup' && /Netflix went up \$3\.00/.test(a.title)));
  assert.ok(!B.alerts(s, T).some(a => a.kind === 'newsub'), 'not announced as a new subscription');
});

test('rent sent on May 31 for June hasn’t stopped on July 1: it stays on the list and in safe to spend', () => {
  const s = blank();
  s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 4000 }];
  s.txns = [charge('2026-04-01', 'Maple Rent', -1650), charge('2026-05-01', 'Maple Rent', -1650), charge('2026-05-31', 'Maple Rent', -1650),
    ...['2026-05-08', '2026-05-22', '2026-06-05', '2026-06-19'].map(d => charge(d, 'ACME PAYROLL', 2000, 'income'))];
  // July 1: June's went out on May 31, July's hasn't yet. It used to vanish here until the next charge came.
  const b = bill(s, '2026-07-01', 'Maple Rent');
  assert.ok(b, 'still a bill'); assert.equal(b.paid, false); assert.equal(b.due, '2026-07-01');
  assert.ok(B.safeToSpend(s, '2026-07-01').bills.some(x => x.n === 'Maple Rent'), 'held back before payday');
  // one that really stopped (nothing since May 1, and it is July) is gone
  const gone = blank(); gone.txns = [charge('2026-04-01', 'Old Gym', -40), charge('2026-05-01', 'Old Gym', -40)];
  assert.equal(bill(gone, '2026-07-01', 'Old Gym'), undefined);
});

test('a bill due on the 30th and not paid is still late on the 1st, for a few days', () => {
  const s = blank();
  s.myBills = [{ id: 'b1', n: 'Internet', a: 70, d: 30, c: 'phone' }];
  s.txns = [charge('2026-10-30', 'Internet', -70, 'phone')];
  let b = bill(s, '2026-12-01', 'Internet');   // November's never came out
  assert.equal(b.late, true); assert.equal(b.due, '2026-11-30'); assert.equal(b.days, -1); assert.equal(b.next, '2026-12-30');
  b = bill(s, '2026-12-06', 'Internet'); assert.equal(b.late, true); assert.equal(b.days, -6);
  b = bill(s, '2026-12-07', 'Internet'); assert.equal(b.late, false); assert.equal(b.due, '2026-12-30');   // after a week it is this month's bill again
  // it comes out on the 2nd: November's is paid, December's is still to come
  s.txns.push(charge('2026-12-02', 'Internet', -70, 'phone'));
  b = bill(s, '2026-12-03', 'Internet'); assert.equal(b.late, false); assert.equal(b.paid, false); assert.equal(b.due, '2026-12-30');
});

test('a bill added today isn’t late for a day before it was added', () => {
  const makeOps = require('../ops');
  const s = blank(), OPS = makeOps(B, { today: () => '2026-12-02', rid: p => p + '1', sample: () => ({}) }).OPS;
  OPS['bill.add'](s, { n: 'Hydro', amount: 90, d: 29 });
  assert.equal(s.myBills[0].since, '2026-12-02');
  const b = bill(s, '2026-12-02', 'Hydro');
  assert.equal(b.late, false); assert.equal(b.due, '2026-12-29');
});

test('a bill charged to a card with statement dates is part of the card payment, not held back from chequing as well', () => {
  const s = blank();
  s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 2000 }, { id: 'visa', name: 'Visa', type: 'Credit card', bal: -300, closeDay: 18 }];
  for (const d of ['2026-09-12', '2026-10-12', '2026-11-12']) s.txns.push({ ...charge(d, 'Netflix', -16.99, 'subs'), acct: 'visa' });
  for (const d of ['2026-09-18', '2026-10-18', '2026-11-18']) s.txns.push(charge(d, 'Rogers Internet', -70, 'phone'));
  for (const d of ['2026-10-01', '2026-10-15', '2026-11-01', '2026-11-15', '2026-12-01']) s.txns.push(charge(d, 'ACME PAYROLL', 2000, 'income'));
  const T = '2026-12-06';
  let safe = B.safeToSpend(s, T);
  assert.equal(safe.payday.next, '2026-12-15');
  // Netflix comes out of the card on the 12th; that statement closes on the 18th and is due in January, after payday
  assert.deepEqual(safe.bills.map(b => b.n), [], 'no bill leaves chequing before payday');
  assert.equal(safe.cards, -300, 'the last statement is due on the 9th'); assert.equal(safe.amount, 1700);
  // the money calendar agrees: no Netflix line on chequing
  assert.ok(!B.forecast(s, T, { days: 9 }).days.some(d => d.items.some(x => x.n === 'Netflix')));
  // a bill from chequing before payday is still held back
  s.txns.push(charge('2026-10-10', 'Hydro', -90, 'utilities'), charge('2026-11-10', 'Hydro', -90, 'utilities'));
  safe = B.safeToSpend(s, T); assert.deepEqual(safe.bills.map(b => b.n), ['Hydro']); assert.equal(safe.amount, 1610);
  // a card without its dates counts everything owed on it, and its bills still count, as before
  delete s.accounts[1].closeDay;
  safe = B.safeToSpend(s, T); assert.deepEqual(safe.bills.map(b => b.n).sort(), ['Hydro', 'Netflix']); assert.equal(safe.amount, round(2000 - 300 - 90 - 16.99));
});
const round = n => Math.round(n * 100) / 100;

test('a bill you add after this month’s due day is not late for it, and the months before don’t list it', () => {
  const s = blank(); s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 1500 }];
  s.txns = ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27'].map(d => ({ id: 'p' + d, date: d, acct: 'chq', m: 'ACME PAYROLL', a: 1800, c: 'income' }));
  s.myBills = [{ id: 'b1', n: 'Storage', a: 80, d: 1, c: 'home', since: '2026-12-03' }];   // added on the 3rd, due on the 1st
  const T = '2026-12-03', b = bill(s, T, 'Storage');
  assert.equal(b.late, false, 'it used to be late the moment it was added'); assert.equal(b.due, '2027-01-01');
  assert.equal(B.forecast(s, T).days[0].items.length, 0, 'the money calendar doesn’t pay it today');
  assert.deepEqual(B.comingUp(s, T, 21).filter(x => x.late), []);
  // Plans: this month shows it, without the late mark; October and November, before it was added, don't list it
  const dec = B.monthBills(s, T, '2026-12'); assert.equal(dec.length, 1); assert.equal(dec[0].late, false); assert.equal(dec[0].paid, false);
  assert.deepEqual(B.monthBills(s, T, '2026-11'), []); assert.deepEqual(B.monthBills(s, T, '2026-10'), []);
  assert.equal(B.monthBills(s, T, '2027-01')[0].due, '2027-01-01');
  // from January on it is like any other bill: late when its day passes with no charge
  const j = bill(s, '2027-01-04', 'Storage'); assert.equal(j.late, true); assert.equal(j.due, '2027-01-01');
  assert.equal(B.monthBills(s, '2027-01-04', '2026-12')[0].late, false, 'December stays without the mark');
  // a bill from before the app stamped the day it was added is as before
  delete s.myBills[0].since; assert.equal(bill(s, T, 'Storage').late, true);
});

test('amounts in answers and notices carry the thousands comma, like the screens', () => {
  assert.equal(B.dollars(1250), '$1,250.00'); assert.equal(B.dollars(12.5), '$12.50'); assert.equal(B.dollars(-1250.5), '-$1,250.50');
  assert.equal(B.dollars(0), '$0.00'); assert.equal(B.dollars(999.999), '$1,000.00'); assert.equal(B.dollars(1234567.8), '$1,234,567.80');
  // a big charge under Needs you used to read "$1250.00 at Apple Store"
  const s = blank(); s.accounts = [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 5000 }];
  s.txns = [{ id: 't1', date: '2026-12-05', acct: 'chq', m: 'Apple Store', a: -1250, c: 'shopping' }];
  assert.equal(B.alerts(s, '2026-12-06')[0].title, '$1,250.00 at Apple Store');
  const ops = require('../ops')(B, { today: () => '2026-12-06', rid: p => p + '1', sample: () => blank() }).OPS;
  s.goals = [{ id: 'g1', n: 'Trip', target: 5000, saved: 0 }];
  assert.equal(ops['goal.fund'](s, { id: 'g1', amount: 1500 }), 'Added $1,500.00 to Trip');
  // and a day is said as a day, not as 2026-12-20
  assert.equal(ops['plan.add'](s, { n: 'TV', amount: 1200, date: '2026-12-20' }), 'Planned: TV, $1,200.00 on Sunday, December 20');
  assert.equal(B.niceDay('2026-12-15'), 'Tuesday, December 15');
});

test('a bill whose price went up and stayed shows the new price, not the average of old and new', () => {
  const mk = amts => { const s = blank(); s.txns = amts.map((a, i) => charge(`2026-${String(8 + i).padStart(2, '0')}-05`, 'NETFLIX.COM', -a, 'subs')); return bill(s, '2026-12-06', 'Netflix'); };
  // 16.49 until October, 18.99 since: it used to read $17.74 "about", for as long as an old charge was in the last four months
  let b = mk([16.49, 16.49, 18.99, 18.99, 18.99]); assert.equal(b.a, 18.99); assert.equal(b.varies, false);
  // the first charge at the new price: every one before it was the same, so the new price it is
  b = mk([16.49, 16.49, 16.49, 16.49, 18.99]); assert.equal(b.a, 18.99); assert.equal(b.varies, false);
  // the same price all along
  b = mk([16.49, 16.49, 16.49, 16.49, 16.49]); assert.equal(b.a, 16.49); assert.equal(b.varies, false);
  // a bill that really moves month to month keeps its average
  const s = blank(); s.txns = [84, 91, 78, 88, 95].map((a, i) => charge(`2026-${String(8 + i).padStart(2, '0')}-15`, 'Toronto Hydro', -a, 'home'));
  const h = bill(s, '2026-12-16', 'Toronto Hydro'); assert.equal(h.a, 87.2); assert.equal(h.varies, true);
});
