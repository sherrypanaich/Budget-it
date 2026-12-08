// Transfers, paydays, safe to spend, alerts, bills you add, categories and export. Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../budget');
const sample = require('../sample');
const makeOps = require('../ops');

const T = (date, m, a, c, o = {}) => ({ id: Math.random().toString(36).slice(2), date, acct: 'chk', m, a, c, note: '', ...o });
const base = o => ({ accounts: [], txns: [], budgets: {}, rollover: {}, rules: [], goals: [], hiddenBills: [], ...o });
const ops = () => makeOps(B, { today: () => '2026-11-09', rid: p => p + Math.random().toString(16).slice(2, 8), sample }).OPS;
const daysAgo = n => { const d = new Date(Date.now() - n * 864e5), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const ACCTS = [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 1000 }, { id: 'cc', name: 'Visa', type: 'Credit card', bal: -300 }, { id: 'sav', name: 'Savings', type: 'Savings', bal: 2500 }];

test.beforeEach(() => B.useCats({}));

test('a card payment is matched as a transfer, not spending', () => {
  const st = base({ accounts: ACCTS, txns: [
    T(daysAgo(3), 'Payment to Visa', -300, 'shopping', { id: 'out' }),
    T(daysAgo(1), 'Payment thank you', 300, 'income', { id: 'in', acct: 'cc' }),
    T(daysAgo(2), 'Refund', 300, 'shopping', { id: 'same', acct: 'chk' }),          // same account: not a transfer
    T(daysAgo(2), 'Loblaws', -45, 'groceries', { id: 'set', acct: 'cc', set: true })] });
  assert.equal(B.matchTransfers(st), 1);
  const by = id => st.txns.find(t => t.id === id);
  assert.equal(by('out').c, 'transfer'); assert.equal(by('in').c, 'transfer');
  assert.equal(by('out').pair, 'in'); assert.equal(by('same').c, 'shopping');
  assert.equal(B.matchTransfers(st), 0);   // running again changes nothing
});

test('a purchase on a card is never the sending side of a transfer', () => {
  // $50 for dinner on the card, and a friend's $50 arriving in chequing two days later: spending and money in
  const st = base({ accounts: ACCTS, txns: [
    T(daysAgo(3), 'Pho Hoa', -50, 'dining', { id: 'dinner', acct: 'cc' }),
    T(daysAgo(1), 'E-transfer from Mika', 50, 'income', { id: 'mika', acct: 'chk' }),
    // moving money to savings still pairs
    T(daysAgo(2), 'Transfer to savings', -200, 'shopping', { id: 'tosav', acct: 'chk' }),
    T(daysAgo(2), 'Transfer from chequing', 200, 'income', { id: 'insav', acct: 'sav' })] });
  assert.equal(B.matchTransfers(st), 1);
  const by = id => st.txns.find(t => t.id === id);
  assert.equal(by('dinner').c, 'dining'); assert.equal(by('dinner').pair, undefined);
  assert.equal(by('mika').c, 'income'); assert.equal(by('tosav').pair, 'insav');
});

test('the smaller categories inside Home & bills are fixed costs too, left out of everyday spending', () => {
  const today = '2026-11-09';
  const st = base({ accounts: ACCTS, budgets: { dining: 200, coffee: 40, home: 1900, rent: 1650 }, txns: [
    T('2026-11-08', 'Maple Property Mgmt', -1650, 'rent'), T('2026-11-06', 'Toronto Hydro', -91, 'utilities'),
    T('2026-11-07', 'Loblaws', -80, 'groceries'), T('2026-11-08', 'Starbucks', -6, 'coffee')] });
  assert.equal(B.isHome('rent'), true); assert.equal(B.isHome('home'), true); assert.equal(B.isHome('coffee'), false);
  assert.equal(B.everyday('coffee'), true); assert.equal(B.everyday('utilities'), false); assert.equal(B.everyday('transfer'), false);
  assert.equal(B.week(st, today).spent, 86, 'rent and hydro are not everyday spending');
  assert.deepEqual(B.topMerchants(st, '2026-11', 5).map(m => m.name), ['Loblaws', 'Starbucks']);
  assert.ok(!B.alerts(st, today).some(a => a.kind === 'big'), 'rent is not an unusually big charge');
  // a budget on Coffee is already inside the one on Dining out, and Rent inside Home & bills
  assert.deepEqual(B.counted(st).sort(), ['dining', 'home']);
  assert.equal(B.totals(st, '2026-11').limit, 2100);
});

test('two deposits on one day are not a payday yet', () => {
  // first pay at a new job, with a bonus the same day: nothing to tell the next payday from
  const one = base({ accounts: ACCTS, txns: [T('2026-11-06', 'PAYROLL ACME 123', 2000, 'income'), T('2026-11-06', 'PAYROLL ACME 124', 500, 'income')] });
  assert.equal(B.payday(one, '2026-11-09'), null);
  assert.equal(B.safeToSpend(one, '2026-11-09'), null);
  // pay that does repeat is still found next to it
  const two = base({ accounts: ACCTS, txns: [...one.txns, T('2026-10-01', 'Side gig', 300, 'income'), T('2026-11-01', 'Side gig', 300, 'income')] });
  const p = B.payday(two, '2026-11-09');
  assert.equal(p.name, 'Side gig'); assert.equal(p.every, 'monthly'); assert.equal(p.next, '2026-12-01'); assert.ok(Number.isFinite(p.days));
});

test('payday twice a month and safe to spend', () => {
  const st = base({ accounts: ACCTS, txns: [
    T('2026-09-15', 'PAYROLL ACME 123', 2000, 'income'), T('2026-09-30', 'PAYROLL ACME 456', 2000, 'income'),
    T('2026-10-15', 'PAYROLL ACME 789', 2000, 'income'), T('2026-10-30', 'PAYROLL ACME 111', 2000, 'income'),
    T('2026-11-01', 'Payroll Acme 222', 2000, 'income'),
    T('2026-09-12', 'Netflix', -16.99, 'fun', { acct: 'cc' }), T('2026-10-12', 'Netflix', -16.99, 'fun', { acct: 'cc' })] });
  const p = B.payday(st, '2026-11-09');
  assert.equal(p.every, 'twice a month'); assert.equal(p.next, '2026-11-15'); assert.equal(p.days, 6); assert.equal(p.amount, 2000);
  const s = B.safeToSpend(st, '2026-11-09');
  assert.equal(s.cash, 1000); assert.equal(s.cards, -300); assert.equal(s.billsTotal, 16.99);
  assert.equal(s.amount, 683.01);
  assert.equal(B.safeToSpend(base({ accounts: ACCTS }), '2026-11-09'), null);   // no pay found yet
});

test('payday every two weeks', () => {
  const st = base({ txns: ['2026-09-18', '2026-10-02', '2026-10-16', '2026-10-30'].map(d => T(d, 'Payroll', 1500, 'income')) });
  const p = B.payday(st, '2026-11-09');
  assert.equal(p.every, 'every 2 weeks'); assert.equal(p.next, '2026-11-13');
});

test('alerts: big charge, price increase, low chequing, and dismissing', () => {
  const st = base({ accounts: [{ id: 'chk', name: 'Chequing', type: 'Chequing', bal: 60 }], txns: [
    T('2026-09-03', 'GoodLife Fitness', -39.99, 'health'), T('2026-10-03', 'GoodLife Fitness', -39.99, 'health'), T('2026-11-03', 'GoodLife Fitness', -44.99, 'health'),
    T('2026-11-08', 'Apple Store', -649, 'shopping', { id: 'big' })] });
  const kinds = B.alerts(st, '2026-11-09').map(a => a.kind).sort();
  assert.deepEqual(kinds, ['big', 'low', 'priceup']);
  const up = B.alerts(st, '2026-11-09').find(a => a.kind === 'priceup');
  assert.match(up.title, /went up \$5\.00/);
  ops()['alert.dismiss'](st, { key: up.key });
  assert.ok(!B.alerts(st, '2026-11-09').some(a => a.kind === 'priceup'));
});

test('bills you add, monthly and yearly', () => {
  const st = base();
  const O = ops();
  O['bill.add'](st, { n: 'Car insurance', amount: 1240, d: 15, every: 'year', month: 3 });
  O['bill.add'](st, { n: 'Rent', amount: 1650, d: 1 });
  const up = B.upcoming(st, '2026-11-09');
  const car = up.find(b => b.n === 'Car insurance'), rent = up.find(b => b.n === 'Rent');
  assert.equal(car.due, '2027-03-15'); assert.equal(car.every, 'year');
  // added on the 9th, after this month's 1st: not late for a day before it was here, due next on December 1
  assert.equal(rent.due, '2026-12-01'); assert.equal(rent.late, false);
  // one that was here before the 1st is late
  st.myBills.find(b => b.n === 'Rent').since = '2026-10-20';
  const old = B.upcoming(st, '2026-11-09').find(b => b.n === 'Rent'); assert.equal(old.due, '2026-11-01'); assert.equal(old.late, true);
  st.txns.push(T('2026-11-01', 'Rent', -1650, 'home'));
  assert.equal(B.upcoming(st, '2026-11-09').find(b => b.n === 'Rent').paid, true);
  O['bill.delete'](st, { id: car.id });
  assert.equal(B.upcoming(st, '2026-11-09').length, 1);
  assert.throws(() => O['bill.add'](st, { n: '', amount: 5 }));
});

test('custom categories: add, rename, use, delete', () => {
  const st = base({ txns: [T('2026-11-02', 'Pet Valu', -45, 'shopping', { id: 'p' })] });
  const O = ops(); B.useCats(st);
  O['cat.add'](st, { name: 'Kids', icon: 'paw' });
  const pets = st.cats[0];
  assert.ok(B.CAT_IDS.includes(pets.id)); assert.equal(B.catName(pets.id), 'Kids');
  assert.throws(() => O['cat.add'](st, { name: 'kids' }), /already/);
  O['cat.update'](st, { id: 'fun', name: 'Going out' });
  assert.equal(B.catName('fun'), 'Going out');
  O['txn.update'](st, { id: 'p', c: pets.id });
  O['budget.set'](st, { c: pets.id, amount: 100 });
  assert.equal(B.spent(st, pets.id, '2026-11'), 45);
  O['cat.delete'](st, { id: pets.id, to: 'shopping' });
  assert.equal(st.txns[0].c, 'shopping'); assert.ok(!B.CAT_IDS.includes(pets.id));
  assert.throws(() => O['cat.delete'](st, { id: 'groceries' }));
});

test('smaller categories count in the one they are inside, and budgets on both are not counted twice', () => {
  const st = base({ budgets: { dining: 300, coffee: 40 }, txns: [T('2026-11-02', 'Tims', -5, 'coffee'), T('2026-11-03', 'Sushi', -60, 'dining'), T('2026-11-04', 'Uber Eats', -25, 'delivery')] });
  B.useCats(st);
  assert.equal(B.parentOf('coffee'), 'dining'); assert.deepEqual(B.kids('dining'), ['coffee', 'delivery', 'bars']);
  assert.equal(B.spent(st, 'dining', '2026-11'), 90); assert.equal(B.spent(st, 'coffee', '2026-11'), 5);
  const T2 = B.totals(st, '2026-11'); assert.equal(T2.limit, 300); assert.equal(T2.spent, 90);
  assert.equal(B.spentBy(st)('dining', '2026-11'), 90);
  // your own smaller category inside one of ours
  const O = ops(); O['cat.add'](st, { name: 'Lunch at work', parent: 'dining' });
  const lunch = st.cats.find(c => c.name === 'Lunch at work'); assert.equal(B.parentOf(lunch.id), 'dining');
  O['txn.add'](st, { amount: 12, m: 'Cafeteria', c: lunch.id, date: '2026-11-05' });
  assert.equal(B.spent(st, 'dining', '2026-11'), 102);
});

test('carry overspending takes last month’s overspend off this month', () => {
  const st = base({ budgets: { dining: 200 }, carry: { dining: true }, txns: [T('2026-10-05', 'A', -250, 'dining')] });
  assert.equal(B.limit(st, 'dining', '2026-11'), 150);
  st.carry.dining = false;
  assert.equal(B.limit(st, 'dining', '2026-11'), 200);
});

test('rules that contain a word, and remembering the last category', () => {
  const st = base({ rules: [{ match: 'uber eats', cat: 'dining', how: 'contains' }], txns: [T('2026-10-01', 'Kinka Izakaya', -40, 'fun')] });
  assert.equal(B.pickCat(st, 'DD *UBER EATS TORONTO'), 'dining');
  assert.equal(B.pickCat(st, 'Kinka Izakaya'), 'fun');
});

test('bulk changes, tags, hiding and export', () => {
  const st = base({ accounts: ACCTS, txns: [T('2026-11-02', 'Ramen, "Ichiran"', -30, 'shopping', { id: 'a' }), T('2026-11-03', 'JR Pass', -400, 'shopping', { id: 'b' }), T('2026-11-04', 'Sushi', -60, 'dining', { id: 'c', other: true })] });
  const O = ops();
  assert.match(O['txn.bulk'](st, { ids: ['a', 'b', 'c'], c: 'fun', tag: '#Japan Trip' }), /Changed 2/);   // someone else's stays as is
  assert.equal(st.txns[0].c, 'fun'); assert.equal(st.txns[2].c, 'dining');
  assert.deepEqual(st.txns[0].tags, ['japan-trip']);
  const tags = B.tagTotals(st);
  assert.equal(tags[0].tag, 'japan-trip'); assert.equal(tags[0].spent, 430); assert.equal(tags[0].count, 2);
  O['txn.bulk'](st, { ids: ['b'], hidden: true });
  assert.equal(B.spent(st, 'fun', '2026-11'), 30);
  const csv = B.toCsv(st).trim().split('\n');
  assert.equal(csv[0], 'Date,Description,Amount,Category,Account,Note,Tags,Counted');
  assert.equal(csv.length, 3);   // two of yours, the shared one left out
  assert.equal(csv[1], '2026-11-02,"Ramen, ""Ichiran""",-30.00,Fun,Chequing,,japan-trip,yes');
  assert.match(csv[2], /,no$/);
  assert.throws(() => O['txn.bulk'](st, { ids: [] }));
});

test('goals can follow a savings account', () => {
  const st = base({ accounts: ACCTS });
  const O = ops();
  O['goal.add'](st, { n: 'Rainy day', target: 5000, by: '2027-11' });
  const g = st.goals[0];
  O['goal.link'](st, { id: g.id, acct: 'sav' });
  assert.equal(B.goalSaved(st, g), 2500);
  assert.equal(B.goalMonthly(g, '2026-11-09', st), 208.33);
  assert.throws(() => O['goal.fund'](st, { id: g.id, amount: 50 }), /follows/);
  O['goal.link'](st, { id: g.id });
  assert.equal(g.saved, 2500); assert.equal(g.acct, undefined);
});

test('the sample data shows every new feature', () => {
  const st = sample('2026-11-09'); B.useCats(st);
  const kinds = B.alerts(st, '2026-11-09').map(a => a.kind);
  assert.ok(kinds.includes('big') && kinds.includes('priceup'), kinds.join());
  assert.ok(B.safeToSpend(st, '2026-11-09'));
  assert.ok(B.upcoming(st, '2026-11-09').length >= 5);
});

test('accounts you keep by hand: add, update the balance, remove', () => {
  const st = base({ goals: [] }); const O = ops();
  O['account.add'](st, { name: 'Credit union', type: 'Chequing', bal: '1,250.40' });
  O['account.add'](st, { name: 'Line of credit', type: 'Loan', bal: 500 });
  const [cu, loc] = st.accounts;
  assert.equal(cu.bal, 1250.4); assert.equal(loc.bal, -500); assert.equal(cu.manual, true);
  O['account.balance'](st, { id: loc.id, bal: 450 });
  assert.equal(loc.bal, -450);
  st.txns.push(T('2026-11-02', 'Cash', -5, 'dining', { acct: cu.id }));
  O['goal.add'](st, { n: 'Rainy day', target: 2000 }); O['goal.link'](st, { id: st.goals[0].id, acct: cu.id });
  assert.match(O['account.delete'](st, { id: cu.id }), /and its 1 transaction/);
  assert.equal(st.txns.length, 0); assert.equal(st.goals[0].saved, 1250.4); assert.equal(st.goals[0].acct, undefined);
  st.accounts.push({ id: 'p_chk', name: 'Bank', type: 'Chequing', bal: 10 });
  assert.throws(() => O['account.balance'](st, { id: 'p_chk', bal: 5 }), /from your bank/);
  assert.throws(() => O['account.delete'](st, { id: 'p_chk' }));
  assert.throws(() => O['account.add'](st, { name: '' }));
});
