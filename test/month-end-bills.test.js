// v1.7.0: a bill due counted back from the end of the month, like rent due the day before the month ends
// (the 30th of a 31-day month, the 29th of a 30-day month, the 27th of February). Run with: node --test test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget.js');
const makeOps = require('../ops');
const sample = require('../sample.js');

const fresh = today => { const s = { hiddenBills: [], seenNew: 0, ...sample(today) }; B.useCats(s); return s; };
const opsAt = T => makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;

test('rent the day before the month ends: the 30th, the 29th, the 27th of February', () => {
  assert.equal(B.billDom({ end: 1, d: 30 }, '2026-12'), 30);
  assert.equal(B.billDom({ end: 1, d: 30 }, '2026-11'), 29);
  assert.equal(B.billDom({ end: 1, d: 30 }, '2027-02'), 27);
  assert.equal(B.billDom({ end: 1, d: 30 }, '2028-02'), 28, 'leap year');
  assert.equal(B.billDom({ end: 0, d: 31 }, '2026-11'), 30, 'the last day');
  assert.equal(B.billDom({ d: 31 }, '2026-11'), 30, 'a set day still works as before');
  assert.equal(B.billDom({ d: 15 }, '2026-11'), 15);
});

test('adding it: Plans, safe to spend and reminders all use the right day each month', () => {
  const T = '2026-12-04', OPS = opsAt(T), s = fresh(T);
  OPS['bill.add'](s, { n: 'Apartment rent', amount: 1400, end: 1, every: 'month', c: 'home' });
  const mine = s.myBills.find(b => b.n === 'Apartment rent');
  assert.equal(mine.end, 1); assert.equal(mine.d, 30);
  const rent = B.upcoming(s, T).find(b => b.n === 'Apartment rent');
  assert.equal(rent.due, '2026-12-30'); assert.equal(rent.days, 26);
  assert.equal(B.upcoming(s, '2026-11-02').find(b => b.n === 'Apartment rent').due, '2026-11-29');
  assert.equal(B.upcoming(s, '2027-02-08').find(b => b.n === 'Apartment rent').due, '2027-02-27');
  // (on February 2 January's, never paid, is still late: see logic-fixes-v1101.test.js)
  assert.equal(B.upcoming(s, '2027-02-02').find(b => b.n === 'Apartment rent').next, '2027-02-27');
  // the money calendar puts it on the right days
  const f = B.forecast(s, T, { days: 70 });
  const days = f.days.filter(d => d.items.some(x => x.n === 'Apartment rent')).map(d => d.date);
  assert.deepEqual(days, ['2026-12-30', '2027-01-30'].filter(d => d <= f.days[f.days.length - 1].date));
  // the evening-before reminder comes on the 29th
  assert.equal(B.upcoming(s, '2026-12-29').find(b => b.n === 'Apartment rent').due, '2026-12-30');
  // editing it back to a set day drops the month-end rule
  OPS['bill.add'](s, { id: mine.id, n: 'Apartment rent', amount: 1400, d: 1, every: 'month', c: 'home' });
  assert.equal(s.myBills.find(b => b.n === 'Apartment rent').end, undefined);
  // it was added on the 4th, so it isn't late for the 1st: the next one is January's
  const back = B.upcoming(s, T).find(b => b.n === 'Apartment rent'); assert.equal(back.due, '2027-01-01'); assert.equal(back.late, false);
  // one that was here before the 1st is late: the 1st has passed with no charge
  s.myBills.find(b => b.n === 'Apartment rent').since = '2026-11-15';
  const was = B.upcoming(s, T).find(b => b.n === 'Apartment rent'); assert.equal(was.due, '2026-12-01'); assert.equal(was.late, true);
  assert.throws(() => OPS['bill.add'](s, { n: 'Odd', amount: 5, end: 20, every: 'month' }), /days before the end/);
});
