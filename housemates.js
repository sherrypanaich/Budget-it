// Budget it and Split it: which lines from the bank are things already in Split it.
//
// Split it (2.7 and later) sends its recent expenses and payments as numbers. Three kinds of bank line are found
// there, and each is only ever suggested: nothing changes until the person (or their assistant, after asking them)
// accepts it.
//   share    a charge you paid that is a Split it expense you paid for others too: only your share counts here
//   payback  money in that is a housemate's Split it payment to you: paid back, not income
//   settle   money out that is your Split it payment to a housemate: it counts as what it paid for (your share of
//            their rent, internet, groceries), not as a transfer that counts as nothing
// Matching is plain arithmetic on the amount and the date, never a guess about names.
'use strict';

module.exports = B => {
  // Split it's categories, in Budget it's words
  const CAT = { groceries: 'groceries', rent: 'rent', utilities: 'utilities', internet: 'phone', household: 'household', food: 'dining', drinks: 'bars',
    transport: 'transport', travel: 'travel', tickets: 'events', gift: 'gifts', fun: 'fun' };
  const DAYS = 4;          // the bank's date and the date in Split it can be this far apart
  const LOOK_BACK = 45;    // bank lines older than this aren't looked at
  const cents = v => Math.round(Math.abs(+v || 0) * 100);
  const days = (a, b) => Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 864e5);
  const money = v => '$' + (+v).toFixed(2);

  // A bank line that is still the bank's own: not split, not sent to Split it, not matched or turned down before.
  const free = (t, ref) => !t.other && !t.hidden && !t.pending && !t.splitMatch && !t.split && !t.splitOf && !t.inbox && !t.sentTo && !t.sentRef && !t.owed && !t.pair
    && !(Array.isArray(t.splitNo) && t.splitNo.includes(ref));

  // -> the suggestions, newest first: { id, kind, txn, ref, date, m, amount, title, who, group, share, back, c, says }
  function matches(st, entries, today, home) {
    if (!Array.isArray(entries) || !entries.length) return [];
    const since = B.addDays(today, -LOOK_BACK), txns = (st.txns || []).filter(t => t.date >= since && t.date <= today);
    const cands = [];
    for (const e of entries) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(e.date || '') || (e.currency && e.currency !== home) || e.orig) continue;
      const amt = Number.isInteger(e.amountCents) ? e.amountCents : cents(e.amount); if (!(amt > 0)) continue;
      let kind = null;
      if (e.kind === 'expense' && e.paidByYou && Number.isInteger(e.yourShareCents) && e.yourShareCents >= 0 && e.yourShareCents < amt) kind = 'share';
      else if (e.kind === 'payment' && e.toYou && !e.fromYou) kind = 'payback';
      else if (e.kind === 'payment' && e.fromYou && !e.toYou && Array.isArray(e.covers) && e.covers.length) kind = 'settle';
      if (!kind) continue;
      for (const t of txns) {
        if (!free(t, e.id) || cents(t.a) !== amt) continue;
        if (kind === 'share' && !(t.a < 0 && !B.NOT_SPENDING.includes(t.c))) continue;
        if (kind === 'payback' && !(t.a > 0 && (t.c !== 'transfer' || e.confirmed === false))) continue;
        if (kind === 'settle' && !(t.a < 0 && t.c === 'transfer')) continue;
        const gap = days(t.date, e.date);
        if (kind === 'share' ? Math.abs(gap) > DAYS : gap < -2 || gap > DAYS + 1) continue;   // money moves after it's recorded, give or take
        cands.push({ e, t, kind, gap: Math.abs(gap) });
      }
    }
    // One bank line to one entry, closest dates first. Two equally good partners for either side: leave both alone.
    cands.sort((x, y) => x.gap - y.gap);
    const usedT = new Set(), usedE = new Set(), out = [];
    for (const c of cands) {
      if (usedT.has(c.t.id) || usedE.has(c.e.id)) continue;
      const rivals = cands.filter(o => o !== c && o.gap === c.gap && (o.t === c.t || o.e === c.e) && !usedT.has(o.t.id) && !usedE.has(o.e.id));
      usedT.add(c.t.id); usedE.add(c.e.id);
      for (const o of rivals) { usedT.add(o.t.id); usedE.add(o.e.id); }
      if (rivals.length) continue;
      out.push(suggest(c));
    }
    return out.sort((x, y) => y.date.localeCompare(x.date));
  }

  function suggest({ e, t, kind }) {
    const base = { id: kind + ':' + t.id, kind, txn: t.id, ref: e.id, date: t.date, m: t.m, amount: B.round2(Math.abs(t.a)), group: e.group || null };
    if (kind === 'share') {
      const share = B.round2(e.yourShareCents / 100), back = B.round2(base.amount - share), c = CAT[e.category] || null;
      return { ...base, title: e.title, who: e.group || 'Split it', share, back, c: c && !t.set ? c : null,
        says: share > 0 ? `${t.m} ${money(base.amount)} is ${JSON.stringify(e.title)} in Split it${e.group ? ' (' + e.group + ')' : ''}. Your share is ${money(share)}: count only that.`
          : `${t.m} ${money(base.amount)} is ${JSON.stringify(e.title)} in Split it${e.group ? ' (' + e.group + ')' : ''}, and none of it is yours: stop counting it.` };
    }
    if (kind === 'payback') return { ...base, who: e.from || 'A housemate', confirm: e.confirmed === false,
      says: `${money(base.amount)} in on ${t.date} is ${e.from || 'a housemate'} paying you back in Split it: count it as paid back, not income${e.confirmed === false ? ', and confirm it in Split it' : ''}.` };
    const top = e.covers[0], c = CAT[top.category] || 'home';
    return { ...base, who: e.to || 'A housemate', c, covers: e.covers.map(x => ({ c: CAT[x.category] || 'home', amount: B.round2(x.cents / 100) })),
      says: `${money(base.amount)} out on ${t.date} is your Split it payment to ${e.to || 'a housemate'}, mostly for ${B.catName(c)}: count it as ${B.catName(c)}.` };
  }

  // Split it's bills a housemate pays, as the share Budget it plans for: { title, group, every, due, share, estimate, by }
  function houseBillsFrom(data, home, today) {
    const list = Array.isArray(data?.bills) ? data.bills : [];
    if (data?.currency && data.currency !== home) return [];
    const out = [];
    for (const b of list.slice(0, 60)) {
      if (!b || typeof b !== 'object' || b.paidByYou || b.paused || !/^\d{4}-\d\d-\d\d$/.test(b.due || '') || b.due > B.addDays(today, 400)) continue;
      const c = b.variable ? b.lastShareCents : b.yourShareCents;
      if (!Number.isInteger(c) || c <= 0) continue;
      // when it was last posted in Split it, and your share of that one (still yours to pay the housemate back)
      const last = /^\d{4}-\d\d-\d\d$/.test(b.lastDate || '') && b.lastDate <= today && Number.isInteger(b.lastShareCents) && b.lastShareCents > 0 ? { date: b.lastDate, share: B.round2(b.lastShareCents / 100) } : null;
      out.push({ title: String(b.title || 'Bill').slice(0, 60), group: b.group ? String(b.group).slice(0, 60) : null, every: ['week', 'year'].includes(b.every) ? b.every : 'month',
        due: b.due, share: B.round2(c / 100), estimate: !!b.variable, by: b.paidBy ? String(b.paidBy).slice(0, 40) : null, ...(last ? { last } : {}) });
    }
    return out;
  }

  // The bills the person pays themselves in Split it, when Split it's own bill reminders reach their phone (remindsYou):
  // [{ title, due }]. Split it says "due tomorrow" the morning before and "due today" on the day, so Budget it's evening
  // "due tomorrow" for the same bill is left out (server.js billReminders).
  function remindedThere(data, home) {
    if (!data || data.remindsYou !== true || !Array.isArray(data.bills) || (data.currency && data.currency !== home)) return [];
    return data.bills.slice(0, 60).filter(b => b && b.paidByYou && !b.paused && /^\d{4}-\d\d-\d\d$/.test(b.due || ''))
      .map(b => ({ title: String(b.title || 'Bill').slice(0, 60), due: b.due }));
  }

  return { CAT, DAYS, LOOK_BACK, matches, houseBillsFrom, remindedThere };
};
