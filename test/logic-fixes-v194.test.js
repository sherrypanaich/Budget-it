// v1.9.4: a bill that is late today still comes again (the money calendar and safe to spend keep its later
// payments), a card whose statement and due days are a few days apart is due the month after, and the assistant's
// list for a main category includes the smaller ones inside it. Run with: node --test test/logic-fixes-v194.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const fresh = today => { const s = { hiddenBills: [], seenNew: 0, ...sample(today) }; B.useCats(s); return s; };
const opsAt = T => makeOps(B, { today: () => T, rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
const daysOf = (f, name) => f.days.filter(d => d.items.some(x => x.n === name)).map(d => d.date);

test('a weekly bill that is late today stays on the money calendar for the weeks after', () => {
  const T = '2026-12-03', s = fresh(T);
  opsAt(T)['bill.add'](s, { n: 'Swim class', amount: 30, every: 'week', start: '2026-12-01', c: 'fun' });
  const b = B.upcoming(s, T).find(x => x.n === 'Swim class');
  assert.equal(b.late, true); assert.equal(b.due, '2026-12-01');
  const f = B.forecast(s, T, { days: 21 });
  assert.deepEqual(daysOf(f, 'Swim class'), [T, '2026-12-08', '2026-12-15', '2026-12-22']);
  assert.equal(f.days.find(d => d.date === T).items.find(x => x.n === 'Swim class').late, true);
  // the day it is no longer late (4 days on) the same later days are there, so nothing jumps
  assert.deepEqual(daysOf(B.forecast(s, '2026-12-05', { days: 19 }), 'Swim class'), ['2026-12-08', '2026-12-15', '2026-12-22']);
});

test('safe to spend holds back the next weekly payments of a bill that is late today', () => {
  const T = '2026-12-03', s = fresh(T), p = B.payday(s, T);
  assert.ok(p && p.next > '2026-12-08', 'the sample pay comes after the next swim class: ' + JSON.stringify(p && p.next));
  const before = B.safeToSpend(s, T);
  opsAt(T)['bill.add'](s, { n: 'Swim class', amount: 30, every: 'week', start: '2026-12-01', c: 'fun' });
  const after = B.safeToSpend(s, T), mine = after.bills.filter(x => x.n === 'Swim class');
  const want = []; for (let d = '2026-12-08'; d < p.next; d = B.addDays(d, 7)) want.push(d);
  assert.deepEqual(mine.map(x => x.due), want);
  assert.ok(mine.every(x => !x.late && x.days > 0));
  assert.equal(after.amount, Math.round((before.amount - 30 * want.length) * 100) / 100);
});

test('a monthly bill that is late today is still on the money calendar next month', () => {
  const T = '2026-12-03', s = fresh(T);
  opsAt(T)['bill.add'](s, { n: 'Storage unit', amount: 80, d: 1, every: 'month', c: 'home' });
  const b = B.upcoming(s, T).find(x => x.n === 'Storage unit');
  assert.equal(b.late, true, JSON.stringify(b));
  assert.deepEqual(daysOf(B.forecast(s, T, { days: 70 }), 'Storage unit'), [T, '2027-01-01', '2027-02-01']);
});

test('a card that closes on the 20th with payments due on the 25th is due the month after', () => {
  const st = { accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 2000 }, { id: 'visa', name: 'Visa', type: 'Credit card', bal: -800, closeDay: 20, dueDay: 25 }],
    txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [] };
  B.useCats({});
  const c = B.cardCycle(st, st.accounts[1], '2026-12-05');
  assert.equal(c.lastClose, '2026-11-20'); assert.equal(c.lastDue, '2026-12-25', 'not Nov 25, five days after the statement');
  assert.equal(c.nextClose, '2026-12-20'); assert.equal(c.nextDue, '2027-01-25');
  // the usual shape (due about three weeks after the statement) is unchanged
  st.accounts[1].closeDay = 18; st.accounts[1].dueDay = 12;
  const u = B.cardCycle(st, st.accounts[1], '2026-12-05');
  assert.equal(u.lastDue, '2026-12-12'); assert.equal(u.nextDue, '2027-01-12');
  // a due day exactly two weeks after the statement still counts as this statement's
  st.accounts[1].closeDay = 1; st.accounts[1].dueDay = 15;
  assert.equal(B.cardCycle(st, st.accounts[1], '2026-12-05').lastDue, '2026-12-15');
});
