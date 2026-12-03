// Bill reminders ahead of time, and the bills list as data for Home it. Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const base = o => ({ accounts: [], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = () => makeOps(B, { today: () => '2026-12-03', rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
const bills = () => base({ myBills: [{ id: 'r', n: 'Rent', a: 1200, d: 6 }, { id: 'p', n: 'Phone', a: 55, d: 4 }, { id: 'n', n: 'Netflix', a: 16.49, d: 10, sub: true }] });

test.beforeEach(() => B.useCats({}));

test('the evening before is the default reminder', () => {
  const st = bills();
  assert.equal(B.remindDays(st), 1);
  assert.deepEqual(B.billNudges(st, '2026-12-03').map(x => [x.b.n, x.days]), [['Phone', 1]]);
});

test('reminding days ahead also keeps the evening-before nudge, each bill once', () => {
  const st = bills(); st.billDays = 3;
  assert.deepEqual(B.billNudges(st, '2026-12-03').map(x => [x.b.n, x.days]), [['Rent', 3], ['Phone', 1]]);
  st.billDays = 7;
  assert.deepEqual(B.billNudges(st, '2026-12-03').map(x => [x.b.n, x.days]), [['Netflix', 7], ['Phone', 1]]);
});

test('bill.remind only takes 1, 2, 3 or 7 days', () => {
  const st = bills(), O = ops();
  assert.match(O['bill.remind'](st, { days: 3 }), /3 days before/);
  assert.equal(st.billDays, 3);
  assert.throws(() => O['bill.remind'](st, { days: 5 }), /evening before/);
  assert.equal(st.billDays, 3);
  st.billDays = 99; assert.equal(B.remindDays(st), 1);
});
