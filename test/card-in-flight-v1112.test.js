// v1.11.2: a card payment shows on the card and in chequing on different days. American Express takes a
// pre-authorized payment off the card two to four days before it leaves chequing; other banks take it out of
// chequing first. Until both sides show, safe to spend counted the payment wrong: too high by the whole payment
// (the card looked paid while the money was still in chequing), or twice. Run with: node --test test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');

const TODAY = '2026-11-30';
const T = (id, date, acct, m, a, c, o = {}) => ({ id, date, acct, m, a, c, note: '', ...o });
// paid every 2 weeks; a card paid from chequing last month, both sides paired
function state(extra = [], cards = {}) {
  const txns = [
    T('p1', '2026-11-05', 'chk', 'ACME RETAIL - Direct deposit', 1500, 'income'),
    T('p2', '2026-11-19', 'chk', 'ACME RETAIL - Direct deposit', 1500, 'income'),
    T('p0', '2026-10-22', 'chk', 'ACME RETAIL - Direct deposit', 1500, 'income'),
    T('c1', '2026-10-23', 'amex', 'PAYMENT RECEIVED - THANK YOU', 548.12, 'transfer', { pair: 'q1' }),
    T('q1', '2026-10-27', 'chk', 'AMEX BILL PYMT - Pre-authorized debit', -548.12, 'transfer', { pair: 'c1' }),
    T('b1', '2026-11-20', 'amex', 'LOBLAWS 1234', -80, 'groceries'),
    ...extra];
  return { accounts: [{ id: 'chk', name: 'Cash', type: 'Chequing', bal: 3000 }, { id: 'amex', name: 'Amex Cobalt', type: 'Credit card', bal: cards.amex ?? -400, ...(cards.dates || {}) }],
    txns, budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [] };
}

test('the card shows the payment but chequing hasn’t dropped yet: it still counts, as a payment leaving chequing', () => {
  // Nov 28: Amex took $1,000 off the card (balance now $400); chequing still has the $1,000
  const st = state([T('c2', '2026-11-28', 'amex', 'PAYMENT RECEIVED - THANK YOU', 1000, 'transfer')]);
  const f = B.cardPaysInFlight(st, TODAY);
  assert.deepEqual(f.map(x => [x.side, x.card, x.a]), [['card', 'amex', 1000]]);
  const s = B.safeToSpend(st, TODAY);
  assert.equal(s.cash, 3000); assert.equal(s.cards, -400);
  assert.ok(s.bills.some(b => b.inFlight && b.a === 1000 && /Amex Cobalt payment/.test(b.n)));
  assert.equal(s.amount, 1600, '3000 in chequing, less 400 still owed, less the 1000 on its way');
  // the money calendar takes it off today too
  const cal = B.forecast(st, TODAY, { days: 14 });
  assert.ok(cal.days[0].items.some(x => x.inFlight && x.a === -1000));
});

test('once chequing shows it too, nothing is counted twice', () => {
  const st = state([T('c2', '2026-11-28', 'amex', 'PAYMENT RECEIVED - THANK YOU', 1000, 'transfer'),
    T('q2', '2026-11-30', 'chk', 'AMEX BILL PYMT - Pre-authorized debit', -1000, 'transfer')]);
  st.accounts[0].bal = 2000;
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), [], 'not paired yet, but both sides are there');
  assert.equal(B.safeToSpend(st, TODAY).amount, 1600);
  B.matchTransfers(st);
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), []);
  assert.equal(B.safeToSpend(st, TODAY).amount, 1600);
});

test('chequing paid the card but the card doesn’t show it yet: the card counts as paid, not twice', () => {
  // the card still says $1,400 owed; $1,000 already left chequing under the name its payments always have
  const st = state([T('q2', '2026-11-29', 'chk', 'AMEX BILL PYMT - Pre-authorized debit', -1000, 'transfer')], { amex: -1400 });
  st.accounts[0].bal = 2000;
  assert.deepEqual(B.cardPaysInFlight(st, TODAY).map(x => [x.side, x.card, x.a]), [['chequing', 'amex', 1000]]);
  const s = B.safeToSpend(st, TODAY);
  assert.equal(s.cards, -400); assert.equal(s.amount, 1600, 'it was 600: the 1,000 came off chequing and was still owed on the card');
  // with statement dates the card's payment is paid too, so no reminder for money already sent
  const dated = state([T('q2', '2026-11-29', 'chk', 'AMEX BILL PYMT - Pre-authorized debit', -1000, 'transfer')], { amex: -1080, dates: { closeDay: 5, dueDay: 26 } });
  dated.accounts[0].bal = 2000;
  const c = B.cardCycle(dated, dated.accounts[1], TODAY);
  assert.equal(c.owe, 80); assert.equal(c.left, 0); assert.ok(c.paid, 'the November statement is paid');
});

test('money in on a card that never came from chequing before, or a refund, is left alone', () => {
  // a refund on the card: not a transfer
  let st = state([T('r1', '2026-11-28', 'amex', 'BEST BUY RETURN', 120, 'electronics')]);
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), []);
  // a card that was never paid from a chequing account Budget it sees
  st = state([T('c2', '2026-11-28', 'amex', 'PAYMENT RECEIVED - THANK YOU', 1000, 'transfer')]);
  st.txns = st.txns.filter(t => t.id !== 'q1' && t.id !== 'c1');
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), []);
  // an e-Transfer out of chequing isn't a card payment
  st = state([T('e1', '2026-11-29', 'chk', 'MO - INTERAC e-Transfer', -1000, 'transfer')]);
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), []);
  // older than a week: not on its way any more
  st = state([T('c2', '2026-11-20', 'amex', 'PAYMENT RECEIVED - THANK YOU', 1000, 'transfer')]);
  assert.deepEqual(B.cardPaysInFlight(st, TODAY), []);
});
