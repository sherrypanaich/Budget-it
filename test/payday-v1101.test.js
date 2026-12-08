// v1.10.1: the next payday when pay moves for a weekend, and on the day it is due before the deposit shows.
// Run with: node --test test/payday-v1101.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');

const blank = () => ({ accounts: [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 3000 }], txns: [], budgets: {}, rollover: {}, carry: {}, rules: [], goals: [], hiddenBills: [], myBills: [], cats: [], catNames: {} });
const pay = date => ({ id: 'p' + date, date, acct: 'chq', m: 'ACME PAYROLL', a: 2000, c: 'income' });
const dow = d => new Date(d + 'T12:00:00').getDay();
const friday = d => dow(d) === 6 ? B.addDays(d, -1) : dow(d) === 0 ? B.addDays(d, -2) : d;   // a weekend payday comes on the Friday
const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];
// every day from October to March: what payday() says is next, against the real next deposit. seen: days until the bank shows it
function wrongDays(dates, seen = 0, from = '2026-10-01') {
  const s = blank(), wrong = [];
  for (let d = from; d <= '2027-03-31'; d = B.addDays(d, 1)) {
    s.txns = dates.filter(x => B.addDays(x, seen) <= d).map(pay);
    const p = B.payday(s, d), real = dates.find(x => B.addDays(x, seen) > d), want = real < d ? d : real;   // one that is due and not shown yet is expected today
    if (!p || p.next !== want) wrong.push(`${d}: said ${p && p.next}, really ${want}`);
  }
  return wrong;
}

test('pay for the 1st that lands on the Friday before is not expected again two days later', () => {
  const firsts = months.map(m => friday(m + '-01'));
  const s = blank(); s.txns = firsts.filter(x => x <= '2026-10-30').map(pay);   // November's pay came on Friday October 30
  const p = B.payday(s, '2026-10-30');
  assert.equal(p.every, 'monthly'); assert.equal(p.next, '2026-12-01', 'it used to say November 1');
  // so safe to spend still holds back November's bills
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 3, c: 'rent' }];
  assert.deepEqual(B.safeToSpend(s, '2026-10-30').bills.map(b => [b.n, b.due]), [['Rent', '2026-11-03']]);
  assert.deepEqual(wrongDays(firsts), [], 'right on every day for six months');
});

test('pay on the 1st and 15th: the 15th is still next on the 13th and 14th', () => {
  const dates = [...new Set(months.flatMap(m => [friday(m + '-01'), friday(m + '-15')]))].sort();
  const s = blank(); s.txns = dates.filter(x => x <= '2026-12-14').map(pay);
  const p = B.payday(s, '2026-12-14');
  assert.equal(p.every, 'twice a month'); assert.equal(p.next, '2026-12-15', 'it used to skip to January 1, because August’s came on the 14th');
  assert.deepEqual(p.doms, [1, 15]);
  assert.deepEqual(wrongDays(dates), []);
  // the money calendar draws a payday that a weekend moves once, on the Friday (November 13, not the 13th and the 15th)
  const f = B.forecast(Object.assign(blank(), { txns: dates.filter(x => x <= '2026-11-05').map(pay) }), '2026-11-05', { days: 30 });
  assert.deepEqual(f.days.filter(d => d.items.some(x => x.kind === 'pay')).map(d => d.date), ['2026-11-13', '2026-12-01']);
});

test('on the morning of payday, before the bank shows the deposit, payday is today', () => {
  const dates = []; for (let i = 0; i < 30; i++) dates.push(B.addDays('2026-08-07', 14 * i));   // every second Friday
  const s = blank(); s.txns = dates.filter(x => x < '2026-12-11').map(pay);   // December 11 is payday, nothing has come in yet
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 20, c: 'rent' }];
  const p = B.payday(s, '2026-12-11');
  assert.equal(p.next, '2026-12-11', 'it used to say December 25'); assert.equal(p.days, 0); assert.ok(!p.late);
  const safe = B.safeToSpend(s, '2026-12-11');
  assert.deepEqual(safe.bills, [], 'Rent on the 20th is paid from today’s pay, not from what is left'); assert.equal(safe.amount, 3000);
  // still expected the next day and the day after (a bank can take that long to show it), then the one after it
  assert.equal(B.payday(s, '2026-12-12').next, '2026-12-12'); assert.equal(B.payday(s, '2026-12-12').late, true); assert.equal(B.payday(s, '2026-12-12').due, '2026-12-11');
  assert.equal(B.payday(s, '2026-12-13').next, '2026-12-13');
  assert.equal(B.payday(s, '2026-12-14').next, '2026-12-25');
  // once it shows, the next one is two weeks on
  s.txns.push(pay('2026-12-11'));
  assert.equal(B.payday(s, '2026-12-12').next, '2026-12-25');
  // the money calendar: pay today, then every two weeks from the day it was due
  s.txns.pop();
  const f = B.forecast(s, '2026-12-12', { days: 30 });
  assert.deepEqual(f.days.filter(d => d.items.some(x => x.kind === 'pay')).map(d => d.date), ['2026-12-12', '2026-12-25', '2027-01-08']);
  // right on every day for six months, with the deposit showing the same day, a day late or two days late
  for (const seen of [0, 1, 2]) assert.deepEqual(wrongDays(dates, seen), [], 'seen ' + seen + ' days late');
  const twice = [...new Set(months.flatMap(m => [friday(m + '-01'), friday(m + '-15')]))].sort();
  for (const seen of [1, 2]) assert.deepEqual(wrongDays(twice, seen), [], 'twice a month, seen ' + seen + ' days late');
});

test('pay on the last day of the month stays on the last day', () => {
  const ends = months.map(m => friday(`${m}-${B.daysIn(m)}`));
  const s = blank(); s.txns = ends.filter(x => x <= '2026-12-05').map(pay);
  assert.equal(B.payday(s, '2026-12-05').next, '2026-12-31', 'not the 30th, though September, October and November came on the 30th');
  // (a weekend moves it to the Friday once that has been seen: October 30 here)
  assert.deepEqual(wrongDays(ends, 0, '2026-10-30'), []);
});

test('can I afford it works for a day past six weeks, and compares like with like', () => {
  const s = blank(); s.accounts[0].bal = 1500;
  s.txns = ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27'].map(pay).map(t => ({ ...t, a: 1800 }));
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 1, c: 'rent', since: '2026-12-02' }];
  const T = '2026-12-06';
  // ten weeks out: it used to answer with no lowest point at all, and the page and the assistant tool broke on that
  const r = B.afford(s, T, 300, '2027-02-20');
  assert.ok(r.low, 'there is a lowest point'); assert.ok(r.low.date >= '2027-02-20');
  assert.equal(r.ok, true); assert.equal(r.far, undefined);
  // the low "without it" is from the same day on, so the purchase is exactly the difference
  assert.equal(r.lowBefore.date, r.low.date); assert.equal(Math.round((r.lowBefore.bal - r.low.bal) * 100), 30000);
  // rent is on the calendar every month it reaches, not only the first three
  const f = B.forecast(s, T, { days: 150 });
  assert.deepEqual(f.days.filter(d => d.items.some(x => x.n === 'Rent')).map(d => d.date), ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01']);
  // past about six months is too far: it says so, and still answers for the last day it can see
  const far = B.afford(s, T, 300, '2028-06-01');
  assert.equal(far.far, true); assert.ok(far.low && far.date < '2027-07-01');
  // the six-week calendar is as it was
  assert.equal(B.forecast(s, T).days.length, 43);
});

test('what is free to move at month end keeps the rent that is due before the next pay', () => {
  const s = blank(); s.accounts[0].bal = 2000;
  s.txns = ['2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27', '2026-12-11', '2026-12-25'].map(pay).map(t => ({ ...t, a: 1800 }));
  s.myBills = [{ id: 'b1', n: 'Rent', a: 1650, d: 1, c: 'rent' }];
  for (const d of ['2026-11-01', '2026-12-01']) s.txns.push({ id: 'r' + d, date: d, acct: 'chq', m: 'Rent', a: -1650, c: 'rent' });
  // December 28: $2,000 in chequing, nothing more this month, rent on January 1, pay on January 8
  const x = B.monthEnd(s, '2026-12-28');
  assert.equal(x.end, 2000); assert.equal(x.payday.next, '2027-01-08');
  assert.equal(x.free, 150, 'it used to say 1800: move that and the rent bounces');
  assert.deepEqual(x.after, { date: '2027-01-01', bal: 350, pay: '2027-01-08' });
  // mid-month, with a pay still to come before the rent, nothing changes
  const y = B.monthEnd(s, '2026-12-12');
  assert.equal(y.end, 3800); assert.equal(y.free, 1800); assert.equal(y.after, undefined);
});
