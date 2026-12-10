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
