// v1.11.2: money in from the bank. Pay the bank files as a transfer is pay, and a store's refund goes back under what
// was bought instead of counting as income. Money from a person, card payments, interest and rewards stay as they are.
// Run with: node --test test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');

const T = (id, date, m, a, c, o = {}) => ({ id, date, acct: 'chk', m, a, c, note: '', ...o });
const base = txns => ({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 1000 }], txns, budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [] });

test('pay the bank calls a transfer is pay', () => {
  const st = base([T('p1', '2026-10-22', 'ACME RETAIL - Direct deposit', 1650.4, 'income')]);
  assert.equal(B.moneyInCat(st, 'ACME RETAIL - Direct deposit', 1420.5, 'transfer', '2026-11-05'), 'income');
  // a second job the app has never seen: "Direct deposit" says it is pay
  assert.equal(B.moneyInCat(st, 'NORTHSTAR SECURITY - Direct deposit', 300.25, 'transfer', '2026-11-05'), 'income');
  assert.equal(B.moneyInCat(st, 'PAYROLL DEP GLOBEX', 900, 'transfer', '2026-11-05'), 'income');
  // a payer filed as income before, without pay words
  st.txns.push(T('p2', '2026-10-30', 'GLOBEX INC', 800, 'income'));
  assert.equal(B.moneyInCat(st, 'GLOBEX INC', 800, 'transfer', '2026-11-13'), 'income');
});

test('a store’s refund goes back under what was bought, not income', () => {
  const st = base([T('z1', '2026-10-27', 'Zara', -64.99, 'clothes'), T('d1', '2026-11-02', 'UBER EATS', -31.2, 'delivery')]);
  assert.equal(B.moneyInCat(st, 'ZARA SCARBOROUGH', 64.99, 'income', '2026-11-25'), 'clothes');
  assert.equal(B.moneyInCat(st, 'UBER EATS', 12.5, 'income', '2026-11-04'), 'delivery', 'part of an order back');
  // more back than was ever spent there, or a purchase too long ago: not a return
  assert.equal(B.moneyInCat(st, 'ZARA SCARBOROUGH', 500, 'income', '2026-11-25'), 'income');
  assert.equal(B.moneyInCat(st, 'ZARA SCARBOROUGH', 64.99, 'income', '2027-04-01'), 'income');
});

test('gig pay from a place you also order from is not money back for an order', () => {
  // the orders went on a card; the pay comes into chequing
  const st = base([T('u1', '2026-11-02', 'UBER CANADA EATS', -45.6, 'delivery', { acct: 'card' }), T('u2', '2026-11-03', 'UBER *TRIP', -38, 'rideshare', { acct: 'card' })]);
  st.accounts.push({ id: 'card', name: 'Visa', type: 'Credit card', bal: -200 });
  assert.equal(B.moneyInCat(st, 'UBER CANADA', 40.25, 'income', '2026-11-10', null, 'chk'), 'income', 'pay into chequing, orders on the card');
  assert.equal(B.moneyInCat(st, 'UBER CANADA', 40.25, 'transfer', '2026-11-10', null, 'chk'), 'transfer');
  assert.equal(B.moneyInCat(st, 'UBER CANADA EATS', 12.5, 'income', '2026-11-04', null, 'card'), 'delivery', 'money back to the card the order was on');
  // words that say pay, even into the same account
  st.txns.push(T('u3', '2026-11-05', 'DOORDASH*PIZZA', -60, 'delivery'));
  for (const m of ['DOORDASH DASHER PAYOUT', 'DoorDash earnings', 'DOORDASH INSTANT CASH OUT', 'DOORDASH - Mobile deposit'])
    assert.equal(B.moneyInCat(st, m, 41.1, 'income', '2026-11-10', null, 'chk'), 'income', m);
  // what came in already is checked the same way, on its own account
  st.txns.push(T('u4', '2026-11-10', 'UBER CANADA', 40.25, 'income'));
  B.recheckMoneyIn(st, '2026-12-10');
  assert.equal(st.txns.find(t => t.id === 'u4').c, 'income');
});

test('money from a person, card payments, interest and rewards stay as they are', () => {
  const st = base([T('x1', '2026-11-01', 'INTEREST CHARGE', -12, 'fees'), T('x2', '2026-11-02', 'AMAZON.COM PAYMENTS-CA', -80.35, 'shopping'),
    T('x3', '2026-11-03', 'MO - INTERAC e-Transfer', -100, 'transfer')]);
  assert.equal(B.moneyInCat(st, 'MO - INTERAC e-Transfer', 100, 'transfer', '2026-11-05'), 'transfer');
  assert.equal(B.moneyInCat(st, 'PAYMENT RECEIVED - THANK YOU', 80.35, 'transfer', '2026-11-05'), 'transfer');
  assert.equal(B.moneyInCat(st, 'Interest', 2.51, 'income', '2026-11-05'), 'income');
  assert.equal(B.moneyInCat(st, 'Transfer in', 23.24, 'transfer', '2026-11-05'), 'transfer');
  assert.equal(B.moneyInCat(st, 'CASHBACK REWARD', 20, 'income', '2026-11-05'), 'income');
  // money out is never touched
  assert.equal(B.moneyInCat(st, 'ACME RETAIL - Direct deposit', -50, 'transfer', '2026-11-05'), 'transfer');
});

test('what already came in is put right once, but never a category someone picked, a pair or a rule', () => {
  const st = base([
    T('p1', '2026-10-22', 'ACME RETAIL - Direct deposit', 1650.4, 'income'),
    T('p2', '2026-11-05', 'ACME RETAIL - Direct deposit', 1420.5, 'transfer'),
    T('p3', '2026-11-05', 'NORTHSTAR SECURITY - Direct deposit', 300.25, 'transfer', { set: true }),   // they said transfer
    T('z1', '2026-10-27', 'Zara', -64.99, 'clothes'),
    T('z2', '2026-11-25', 'ZARA SCARBOROUGH', 64.99, 'income'),
    T('s1', '2026-11-01', 'ACME SAVINGS - Direct deposit', 200, 'transfer', { pair: 'o1' }),
    T('r1', '2026-11-06', 'BONUSCO - Direct deposit', 50, 'transfer')]);
  st.rules = [{ match: 'BONUSCO', cat: 'transfer' }];
  assert.equal(B.recheckMoneyIn(st, '2026-12-10'), 2);
  const c = id => st.txns.find(t => t.id === id).c;
  assert.deepEqual([c('p2'), c('p3'), c('z2'), c('s1'), c('r1')], ['income', 'transfer', 'clothes', 'transfer', 'transfer']);
  assert.equal(B.recheckMoneyIn(st, '2026-12-10'), 0, 'and it stays put');
});
