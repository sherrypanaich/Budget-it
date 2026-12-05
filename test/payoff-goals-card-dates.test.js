// v1.9.0: a goal to pay off a loan or card that fills in as the balance goes down, and a card that needs only its
// statement day (the payment is due 21 days later), with its payments in Plans and Coming up.
// Run with: node --test test/payoff-goals-card-dates.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const T = (date, acct, m, a, c) => ({ id: Math.random().toString(36).slice(2), date, acct, m, a, c, note: '' });
const base = o => ({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 2000 }, { id: 'loan', name: 'Car loan', type: 'Loan', bal: -6000, apr: 7.5, manual: true },
  { id: 'visa', name: 'Visa', type: 'Credit card', bal: -800, apr: 20.99 }], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = () => makeOps(B, { today: () => '2026-12-05', rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;

test.beforeEach(() => B.useCats({}));

test('a pay-off goal starts at what is owed and fills in as it goes down', () => {
  const st = base(), O = ops();
  O['goal.add'](st, { debt: 'loan', by: '2027-12' });
  const g = st.goals[0];
  assert.equal(g.n, 'Pay off Car loan'); assert.equal(g.target, 6000); assert.equal(g.debt, 'loan');
  assert.equal(B.goalSaved(st, g), 0);
  // 12 months at 7.5%: a little over 6000 / 12
  const m = B.goalMonthly(g, '2026-12-05', st); assert.ok(m > 500 && m < 530, String(m));
  st.accounts[1].bal = -4500; assert.equal(B.goalSaved(st, g), 1500);
  st.accounts[1].bal = 0; assert.equal(B.goalSaved(st, g), 6000); assert.equal(B.goalMonthly(g, '2026-12-05', st), 0);
  // can't add to it by hand, and only one per loan
  assert.throws(() => O['goal.fund'](st, { id: g.id, amount: 50 }), /follows what you owe/);
  st.accounts[1].bal = -10;
  assert.throws(() => O['goal.add'](st, { debt: 'loan' }), /already a goal/);
  assert.throws(() => O['goal.add'](st, { debt: 'chk' }), /loan or a card/);
});

test('removing the loan keeps what the goal had paid off', () => {
  const st = base(), O = ops();
  O['goal.add'](st, { debt: 'loan' }); st.accounts[1].bal = -5000;
  O['account.delete'](st, { id: 'loan' });
  if (!st.accounts.find(a => a.id === 'loan')) { assert.equal(st.goals[0].saved, 1000); assert.equal(st.goals[0].debt, undefined); }
});

test('a savings move to a pay-off goal comes off the loan', () => {
  const st = base(), O = ops();
  O['goal.add'](st, { debt: 'loan' });
  O['savemove.set'](st, { amount: 200, parts: [{ to: 'Pay off Car loan', amount: 200 }] });
  assert.equal(st.saveMove.parts[0].kind, 'debt'); assert.equal(st.saveMove.parts[0].id, 'loan');
});

test('a card with only its statement day is due 21 days after it', () => {
  const st = base(), O = ops();
  assert.match(O['card.dates'](st, { id: 'visa', closeDay: 18 }), /due 21 days later/);
  assert.equal(st.accounts[2].closeDay, 18); assert.equal(st.accounts[2].dueDay, undefined);
  st.txns.push(T('2026-11-25', 'visa', 'Loblaws', -100, 'groceries'), T('2026-12-02', 'visa', 'Shell', -50, 'transport'));
  const c = B.cardCycle(st, st.accounts[2], '2026-12-05');
  assert.equal(c.lastClose, '2026-11-18'); assert.equal(c.lastDue, '2026-12-09'); assert.equal(c.nextClose, '2026-12-18'); assert.equal(c.nextDue, '2027-01-08');
  assert.equal(c.dueGuessed, true);
  // statement balance: owed now less what was bought since it closed
  assert.equal(c.left, 650);
  // in Plans for December and in Coming up
  const dec = B.monthBills(st, '2026-12-05', '2026-12').filter(b => b.card);
  assert.deepEqual(dec.map(b => [b.due, b.a]), [['2026-12-09', 650]]);
  const soon = B.comingUp(st, '2026-12-05', 21).filter(b => b.card);
  assert.deepEqual(soon.map(b => b.due), ['2026-12-09']);
  assert.deepEqual(B.monthBills(st, '2026-12-05', '2027-01').filter(b => b.card).map(b => [b.due, b.a]), [['2027-01-08', 150]]);
  // the money calendar puts the later ones 21 days after each statement too
  const f = B.forecast(st, '2026-12-05', { days: 70 });
  const cardDays = f.days.filter(d => d.items.some(i => i.kind === 'card')).map(d => d.date);
  assert.deepEqual(cardDays, ['2026-12-09', '2027-01-08', '2027-02-08']);
  // a due day typed in still wins
  O['card.dates'](st, { id: 'visa', closeDay: 18, dueDay: 12 });
  assert.equal(B.cardCycle(st, st.accounts[2], '2026-12-05').nextDue, '2027-01-12');
});
