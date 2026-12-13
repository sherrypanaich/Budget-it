// v1.14.0: registered account room, bank files, pay that changes, shifts predicting pay, trials and renewals,
// tax time, the driving tax pot and points and streaks. Made-up data only (Jane Doe, fake numbers).
// Run with: node --test test/new-ideas-v1140.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
let n = 0;
const { OPS } = require('../ops')(B, { today: () => TODAY, rid: p => p + (++n), sample: () => ({ accounts: [], txns: [] }) });
let TODAY = '2027-01-20';
const blank = () => ({ accounts: [{ id: 'chq', name: 'Chequing', type: 'Chequing', bal: 3000 }], txns: [], budgets: {}, rollover: {}, carry: {}, rules: [], goals: [], hiddenBills: [], myBills: [], cats: [], catNames: {}, dismissed: [] });
const tx = (id, date, m, a, c = 'groceries', acct = 'chq', more = {}) => ({ id, date, acct, m, a, c, note: '', ...more });

test('RRSP deadline is the 60th day of the next year, moved off a weekend', () => {
  assert.equal(B.rrspDeadline(2026), '2027-03-01');
  assert.equal(B.rrspDeadline(2025), '2026-03-02', 'March 1, 2026 is a Sunday');
  assert.equal(B.rrspDeadline(2027), '2028-02-29', 'a leap year');
});

test('TFSA room: what went in since the room was read counts, growth and fees don’t, a withdrawal comes back next year', () => {
  const s = blank(); s.accounts.push({ id: 'tf', name: 'Jane Doe TFSA', type: 'Investment', bal: 0 });
  s.txns = [tx('a', '2026-12-30', 'Transfer from chequing', 500, 'transfer', 'tf'), tx('b', '2027-01-05', 'Transfer from chequing', 6000, 'transfer', 'tf'),
    tx('c', '2027-01-10', 'Interest paid', 3.2, 'income', 'tf'), tx('d', '2027-01-12', 'Withdrawal to chequing', -400, 'transfer', 'tf'), tx('e', '2027-01-15', 'Transfer from chequing', 1500, 'transfer', 'tf')];
  OPS['room.set'](s, { kind: 'tfsa', room: 7000 });
  assert.deepEqual(s.room.tfsa.accts, ['tf'], 'found by its name');
  const r = B.roomOf(s, TODAY)[0];
  assert.equal(r.put, 7500); assert.equal(r.took, 400); assert.equal(r.left, -500); assert.equal(r.back, 400); assert.equal(r.over, true);
  assert.ok(B.needsYou(s, TODAY).some(x => /Over your TFSA room by \$500\.00/.test(x.title)));
  // money in at a bank Budget it can't see, typed by hand
  OPS['room.adj'](s, { kind: 'tfsa', amount: -100, date: '2027-01-16', note: 'Fixed' });
  assert.equal(B.roomOf(s, TODAY)[0].took, 500);
  assert.throws(() => OPS['room.set'](s, { kind: 'resp', room: 5 }), /TFSA, RRSP or FHSA/);
});

test('room heads-ups: a new year, and the RRSP deadline two weeks before', () => {
  const s = blank(); OPS['room.set'](s, { kind: 'rrsp', room: 12000, since: '2026-01-01', accts: [] });
  const keys = B.roomNudges(s, '2027-02-20').map(x => x.title);
  assert.ok(keys.includes('RRSP deadline Monday, March 1'), keys.join(' | '));
  assert.ok(B.roomNudges(s, '2027-01-03').some(x => x.title === 'New year: update your RRSP room'));
  assert.ok(!B.roomNudges(s, '2027-02-05').some(x => /New year/.test(x.title)), 'only in January');
});

const OFX = `OFXHEADER:100
<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>CAD<CCACCTFROM><ACCTID>0000111122223141</CCACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270104120000[-5:EST]<TRNAMT>-12.50<FITID>A1<NAME>TIM HORTONS #123</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270105<TRNAMT>-12.50<FITID>A2<NAME>TIM HORTONS #123</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270108<TRNAMT>200.00<FITID>A3<NAME>PAYMENT THANK YOU</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>-412.33<DTASOF>20270110</LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;

test('a bank file (OFX/QFX): each line once, by the bank’s own number, with its balance', () => {
  const f = B.parseOfx(OFX);
  assert.deepEqual(f.rows.map(r => [r.date, r.a, r.id]), [['2027-01-04', -12.5, 'A1'], ['2027-01-05', -12.5, 'A2'], ['2027-01-08', 200, 'A3']]);
  assert.equal(f.bal, -412.33); assert.equal(f.acct, '3141'); assert.equal(f.card, true);
  const s = blank();
  assert.match(OPS['csv.import'](s, { text: OFX, name: 'Store card' }), /Imported 3/);
  const a = s.accounts.find(x => x.csv); assert.equal(a.type, 'Credit card'); assert.equal(a.bal, -412.33); assert.equal(a.mask, '3141');
  assert.equal(OPS['csv.import'](s, { text: OFX, acct: a.id }), 'Those were all imported already.');
});

test('a bank disconnected from Plaid keeps going from its file, without doubling what Plaid sent', () => {
  const s = blank(); s.accounts.push({ id: 'p_nb', name: 'Store card', type: 'Credit card', bal: -300, disconnected: true });
  s.txns.push(tx('pl1', '2027-01-04', 'TIM HORTONS', -12.5, 'coffee', 'p_nb', { plaidId: 'x' }));
  assert.match(OPS['csv.import'](s, { text: OFX, acct: 'p_nb' }), /Imported 2 transactions \(1 already there\)/);
  assert.equal(s.accounts.find(x => x.id === 'p_nb').bal, -412.33);
  assert.throws(() => OPS['csv.import'](s, { text: OFX, acct: 'chq' }), /still connected/);
});

test('pay for planning: typed, last month or the lowest of three', () => {
  const s = blank(); s.txns = [tx('1', '2026-10-15', 'ACME PAYROLL', 3000, 'income'), tx('2', '2026-11-15', 'ACME PAYROLL', 2600, 'income'), tx('3', '2026-12-15', 'ACME PAYROLL', 2900, 'income')];
  TODAY = '2027-01-10';
  assert.deepEqual([B.payPlan(s, TODAY).basis, B.payPlan(s, TODAY).amount], ['last', 2900]);
  s.expectIncome = 3100; assert.equal(B.payPlan(s, TODAY).amount, 3100);
  OPS['pay.basis'](s, { basis: 'low3' }); assert.deepEqual([B.payPlan(s, TODAY).basis, B.payPlan(s, TODAY).amount], ['low3', 2600]);
  assert.throws(() => OPS['pay.basis'](s, { basis: 'max' }));
});

// pay every 2 weeks on Fridays, for the two weeks ending the Sunday 5 days before, at $16 an hour take-home
const fridays = []; for (let d = '2026-09-04'; d <= '2027-01-15'; d = B.addDays(d, 14)) fridays.push(d);
function shifts(extra = {}) {
  const days = []; for (let d = '2026-08-17'; d <= '2027-01-31'; d = B.addDays(d, 1)) { const w = new Date(d + 'T12:00:00').getDay(); if (w >= 1 && w <= 4) days.push({ date: d, hours: (d.charCodeAt(9) % 3) + 6 + (extra[d] || 0) }); }
  return days;
}
test('your shifts predict your next pay, and say when pay came in under', () => {
  const s = blank(), days = shifts();
  OPS['hours.set'](s, { days, rate: 20 });
  const hrs = (from, to) => days.filter(x => x.date > from && x.date <= to).reduce((t, x) => t + x.hours, 0);
  s.txns = fridays.slice(1).map((f, i) => tx('p' + i, f, 'ACME PAYROLL', B.round2(16 * hrs(B.addDays(fridays[i], -5), B.addDays(f, -5))), 'income'));
  TODAY = '2027-01-18';
  const x = B.payFromHours(s, TODAY);
  assert.equal(x.basis, 'hours'); assert.equal(x.lag, 5); assert.equal(x.perHour, 16); assert.equal(x.payday, '2027-01-22');
  assert.equal(x.expected, B.round2(16 * hrs('2027-01-03', '2027-01-17')));
  // the money calendar adds that, not the usual pay
  const f = B.forecast(s, TODAY, { days: 14 }), pd = f.days.find(d => d.date === '2027-01-22');
  assert.equal(pd.items.find(i => i.kind === 'pay').a, x.expected);
  // pay that came in $60 short of the hours
  s.txns[s.txns.length - 1].a = B.round2(s.txns[s.txns.length - 1].a - 60);
  const c = B.payCheck(s, '2027-01-11');
  assert.equal(c.from, 'hours'); assert.equal(c.diff, -60);
  assert.ok(B.needsYou(s, '2027-01-11').some(n => n.title === 'This pay was $60.00 less than your hours say'));
});

test('trials remind two days ahead; a yearly renewal two weeks ahead', () => {
  const s = blank(); TODAY = '2027-01-18';
  OPS['trial.add'](s, { n: 'StreamCo', ends: '2027-01-20', price: 9.99 });
  assert.deepEqual(B.renewNudges(s, '2027-01-17').map(x => x.kind), []);
  assert.equal(B.renewNudges(s, '2027-01-18')[0].title, 'StreamCo trial ends Wednesday, January 20');
  assert.equal(B.trialsOf(s, '2027-01-28').length, 0, 'gone a week after it ended');
  s.myBills.push({ id: 'y', n: 'Domain name', a: 30, d: 1, every: 'year', month: 2, c: 'subs' });
  assert.ok(B.renewNudges(s, '2027-01-18').some(x => x.title === 'Domain name renews Monday, February 1'));
  assert.ok(!B.renewNudges(s, '2027-01-10').some(x => x.kind === 'renew'), 'not three weeks ahead');
});

test('tax time totals the tags, with receipts, and points out ones that look like it', () => {
  const s = blank();
  s.txns = [tx('m1', '2026-03-02', 'Shoppers Drug Mart', -40, 'pharmacy', 'chq', { tags: ['medical'], receipt: 'data:x' }), tx('m2', '2026-05-02', 'Dental clinic', -120, 'doctor'),
    tx('d1', '2026-11-20', 'CanadaHelps donation', -50, 'gifts'), tx('w1', '2026-06-01', 'Phone mount', -25, 'electronics', 'chq', { tags: ['work'] })];
  const x = B.taxSummary(s, 2026), g = Object.fromEntries(x.groups.map(y => [y.tag, y]));
  assert.equal(g.medical.total, 40); assert.equal(g.medical.receipts, 1); assert.deepEqual(g.medical.maybe.map(m => m.id), ['m2']);
  assert.deepEqual(g.donation.maybe.map(m => m.id), ['d1']); assert.equal(g.work.total, 25); assert.equal(x.total, 65);
  OPS['tax.no'](s, { id: 'm2', tag: 'medical' }); assert.equal(B.taxSummary(s, 2026).groups[0].maybe.length, 0);
  assert.match(B.taxCsv(s, 2026), /Medical,2026-03-02,Shoppers Drug Mart,40\.00,yes,/);
});

test('driving tax pot: a goal for what Drive it set aside, held back in safe to spend until moved', () => {
  const s = blank(); TODAY = '2027-01-18';
  s.txns = ['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15'].map((d, i) => tx('p' + i, d, 'ACME PAYROLL', 2000, 'income'));
  const before = B.safeToSpend(s, TODAY).amount;
  OPS['pot.week'](s, { from: 'Drive it', year: 2027, week: '2027-01-04', amount: 120 });
  OPS['pot.week'](s, { from: 'Drive it', year: 2027, week: '2027-01-11', amount: 80 });
  OPS['pot.week'](s, { from: 'Drive it', year: 2027, week: '2027-01-11', amount: 90 });   // replaces, never adds twice
  const g = s.goals.find(x => x.pot); assert.equal(g.n, 'Tax for driving 2027'); assert.equal(g.target, 210);
  assert.equal(B.safeToSpend(s, TODAY).amount, B.round2(before - 210));
  OPS['goal.fund'](s, { id: g.id, amount: 150 });
  assert.equal(B.safeToSpend(s, TODAY).amount, B.round2(before - 60));
  OPS['pot.week'](s, { from: 'Drive it', year: 2027, week: '2027-01-04', amount: 0 });
  assert.equal(g.target, 90);
});

test('points and streaks count what Budget it already knows', () => {
  const s = blank(); TODAY = '2027-01-20';   // a Wednesday
  s.budgets = { dining: 260, groceries: 520 }; s.budgetSince = { dining: '2026-11', groceries: '2026-11' };
  // every week $150 on groceries and dining ($180/week of budget), one week over
  for (let d = '2026-11-02'; d < '2027-01-18'; d = B.addDays(d, 7)) s.txns.push(tx('g' + d, B.addDays(d, 2), 'Grocer', d === '2026-12-07' ? -400 : -150, 'groceries'));
  const p = B.points(s, TODAY);
  const under = p.streaks.find(x => x.key === 'under'); assert.equal(under.count, 5, 'five weeks in a row since the week that went over');
  assert.equal(p.week.points, 10, 'last week under budget, counted this Monday');
  s.txns.push(tx('new', '2027-01-19', 'Grocer', -20, 'groceries', 'chq', { fresh: true }));
  OPS['txn.update'](s, { id: 'new', c: 'groceries' });
  assert.equal(B.points(s, TODAY).week.points, 11, 'a sorted charge is a point');
  OPS['points.set'](s, { on: false }); assert.equal(s.pointsOff, true);
});
