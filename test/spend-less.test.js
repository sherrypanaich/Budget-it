// v1.8.0: every payment of a bill that repeats shows and counts (two loan payments in December, not one), and Home's
// card compares the last 7 days with your usual week instead of showing a big amount that's "safe to spend".
// Run with: node --test test/spend-less.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const T = (date, m, a, c, o = {}) => ({ id: Math.random().toString(36).slice(2), date, acct: 'chk', m, a, c, note: '', ...o });
const base = o => ({ accounts: [{ id: 'chk', name: 'SATWINDER PANAICH -81005', type: 'Chequing', mask: '81005', bal: 1943 }], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = () => makeOps(B, { today: () => '2026-12-05', rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
const PAGE = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test.beforeEach(() => B.useCats({}));

test('a loan every 2 weeks shows both December payments, each with which one it is', () => {
  const st = base(), O = ops();
  O['bill.add'](st, { n: 'LOAN PAYMENT - Pre-Authorized', amount: 232.66, every: '2weeks', start: '2026-11-23' });
  O['bill.add'](st, { n: 'Rent', amount: 600, end: 1 });
  const dec = B.monthBills(st, '2026-12-05', '2026-12');
  const loans = dec.filter(b => /LOAN/.test(b.n));
  assert.deepEqual(loans.map(b => [b.due, b.nth, b.of]), [['2026-12-07', 1, 2], ['2026-12-21', 2, 2]]);
  assert.equal(dec.length, 3);
  assert.equal(Math.round(dec.reduce((s, b) => s + b.a, 0) * 100), Math.round((232.66 * 2 + 600) * 100));
  // January has its own: Jan 4 and Jan 18
  assert.deepEqual(B.monthBills(st, '2026-12-05', '2027-01').filter(b => /LOAN/.test(b.n)).map(b => b.due), ['2027-01-04', '2027-01-18']);
  // Home's Coming up lists each payment, not each bill
  const soon = B.comingUp(st, '2026-12-05', 21).filter(b => /LOAN/.test(b.n));
  assert.deepEqual(soon.map(b => [b.due, b.nth, b.of]), [['2026-12-07', 1, 2], ['2026-12-21', 2, 2]]);
  assert.ok(soon.every(b => !b.paid));
});

test('Coming up: a late bill comes first, then the next one, and a monthly one paid this month shows its next date', () => {
  const st = base(), O = ops();
  O['bill.add'](st, { n: 'Phone', amount: 50, d: 3 });          // due Dec 3, not seen: late
  st.myBills.find(b => b.n === 'Phone').since = '2026-11-20';   // (it was here before the 3rd)
  O['bill.add'](st, { n: 'Gym', amount: 20, d: 10 });           // due Dec 10
  O['bill.add'](st, { n: 'Netflix', amount: 17, d: 20 });
  st.txns.push(T('2026-12-01', 'Netflix', -17, 'subs'));        // paid already? its name matched this month, so next is Jan 20: out of 21 days
  const c = B.comingUp(st, '2026-12-05', 21);
  assert.equal(c[0].n, 'Phone'); assert.equal(c[0].late, true);
  assert.ok(c.some(b => b.n === 'Gym' && b.due === '2026-12-10'));
  assert.ok(!c.some(b => b.n === 'Netflix'), 'paid this month and next is past 21 days');
});

test('week() gives each of the last 7 days, today last', () => {
  const st = base({ txns: [T('2026-12-05', 'Coffee', -4.5, 'coffee'), T('2026-12-03', 'Groceries', -60, 'groceries'), T('2026-11-28', 'Old', -9, 'coffee')] });
  const w = B.week(st, '2026-12-05');
  assert.equal(w.days.length, 7);
  assert.equal(w.days[6], 4.5); assert.equal(w.days[4], 60); assert.equal(w.days[0], 0);
  assert.equal(Math.round(w.days.reduce((s, v) => s + v, 0) * 100), Math.round(w.spent * 100));
});

test('Home leads with spending less, and keeps safe to spend one tap away', () => {
  assert.match(PAGE, /Under your usual week by/);
  assert.match(PAGE, /Over your usual week by/);
  assert.match(PAGE, /Dining out and shopping · last 7 days/);
  assert.match(PAGE, /cooked at home/);
  assert.match(PAGE, /<small>Wasted<\/small>/);
  assert.ok(PAGE.includes('data-goal="${esc(goal.id)}"'), 'the goal tile opens the goal');
  assert.doesNotMatch(PAGE, /No-spend days/);
  assert.match(PAGE, /What’s left until then\?/);
  assert.doesNotMatch(PAGE, /<small>Spoken for<\/small>/);
  // bill rows never show the bank's raw account name
  assert.doesNotMatch(PAGE.slice(PAGE.indexOf('function payRow'), PAGE.indexOf('function payRow') + 1500), /acct\(b\.acct\)\.name/);
});

test('the card watches dining out and shopping only, and counts days cooked at home', () => {
  const st = base({ txns: [T('2026-12-05', 'Loblaws', -150, 'groceries'), T('2026-12-04', 'Starbucks', -6, 'coffee'), T('2026-12-03', 'Uber Eats', -40, 'delivery'),
    T('2026-12-02', 'Zara', -80, 'clothes'), T('2026-12-01', 'Hydro', -90, 'home')] });
  const w = B.wantsWeek(st, '2026-12-05');
  assert.equal(w.spent, 126); assert.equal(w.dining, 46); assert.equal(w.shopping, 80);
  assert.equal(w.homeDays, 5); assert.equal(w.ateOutToday, false);
});
