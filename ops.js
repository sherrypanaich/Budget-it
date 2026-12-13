// The changes a person can make to their own budget, from the page or an assistant.
// Shared by the server and the preview page (which runs them in the browser on sample data).
// Each one changes the state in place and returns a short message for the person.
(function (root) {
  'use strict';
  function makeOps(B, { today, rid, sample }) {
    // A billion or more is a typo (or "1e300"), not an amount: it would only turn totals into nonsense
    const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return isFinite(n) && Math.abs(n) < 1e9 ? B.round2(n) : NaN; };
    const text = (v, max = 80) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
      const okCat = c => B.CAT_IDS.includes(c);
    const bad = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
    function addRule(s, match, cat, how) {
      match = text(match, 40); if (!match) return;
      how = how === 'contains' ? 'contains' : 'starts';
      s.rules = s.rules.filter(r => r.match.toLowerCase() !== match.toLowerCase());
      if (s.rules.length >= 200) bad('That’s 200 rules, the most there can be. Remove some first.');
      s.rules.push(how === 'contains' ? { match, cat, how } : { match, cat });
      const m = match.toLowerCase();
      for (const t of s.txns) if (!t.split && !t.other && t.c !== 'transfer' && (how === 'contains' ? t.m.toLowerCase().includes(m) : t.m.toLowerCase().startsWith(m))) t.c = cat;
    }
    const tagsOf = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map(x => String(x).trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 24)).filter(Boolean))].slice(0, 8);
    const find = (s, id) => { const t = s.txns.find(x => x.id === id && !x.other) || bad('That transaction isn’t there any more.'); return t; };
    const day = v => { const d = Math.round(num(v)); return d >= 1 && d <= 31 ? d : bad('Pick a day from 1 to 31.'); };
    // A budget's amount, and the month it started: a new budget doesn't roll over (or carry) the month before it, when
    // there was no budget. Dining set to $300 with "carry overspending" on the 2nd read $0 for the month, because last
    // month's $600 of dining counted as $300 over; with rollover a new $500 groceries budget read $900.
    const setBudget = (s, c, v) => {
      if (v === 0) { delete s.budgets[c]; if (s.budgetSince) delete s.budgetSince[c]; return; }
      if (!(s.budgets[c] > 0)) { s.budgetSince = s.budgetSince || {}; s.budgetSince[c] = B.ymOf(today()); }
      s.budgets[c] = v;
    };
    // A transfer pair stops being one when either side gets another category.
    const unpair = (s, t) => { if (!t.pair) return; const u = s.txns.find(x => x.id === t.pair); if (u) delete u.pair; delete t.pair; };
    const isDate = v => /^\d{4}-\d\d-\d\d$/.test(v || '') && B.toDate(v) === v;
    const ord = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
    // The bank's copy of a tapped purchase lands in the tap: the tap keeps what the person did with it (category, note,
    // tags, split, Split it), takes the bank's id, date, account and amount, and the bank's own line goes. It counts once.
    function mergeTap(s, t, b) {
      const keep = { id: t.id, c: t.set || !b.c ? t.c : b.c, set: t.set, note: t.note || b.note, tags: t.tags || b.tags, receipt: t.receipt || b.receipt };
      const was = t.a;
      for (const k of ['plaidId', 'date', 'acct', 'a', 'pending', 'orig', 'norate']) { if (b[k] !== undefined) t[k] = b[k]; else delete t[k]; }
      if (!t.m || t.m === 'Apple Pay purchase') t.m = b.m;
      Object.assign(t, keep); if (!t.set) delete t.set;
      if (!t.note) t.note = '';
      if ((t.split || t.sentTo) && Math.abs(t.a - was) >= 0.005) t.changed = { was, now: t.a };
      t.tapped = t.tap.at || true; delete t.tap; delete t.manual; delete t.via; t.fresh = false;
      for (const u of s.txns) { if (u.pair === b.id) u.pair = t.id; if (u.refundOf === b.id) u.refundOf = t.id; if (u.splitOf === b.id) u.splitOf = t.id; }
      s.txns = s.txns.filter(x => x !== b);
      return t;
    }
    const ICONS = ['star', 'paw', 'gift', 'kids', 'book', 'plane', 'briefcase', 'coffee', 'heart', 'tool'];
    const OPS = {
      'txn.update'(s, a) {
        const t = find(s, a.id);
        if (a.c !== undefined) { okCat(a.c) || bad('Pick a category.'); if (a.c !== t.c) { t.c = a.c; t.set = true; if (a.c !== 'transfer') unpair(s, t); } }
        if (a.m !== undefined) t.m = text(a.m) || t.m;
        if (a.note !== undefined) t.note = text(a.note, 140);
        if (a.tags !== undefined) { const tg = tagsOf(a.tags); if (tg.length) t.tags = tg; else delete t.tags; }
        if (a.hidden !== undefined) { if (a.hidden) t.hidden = true; else delete t.hidden; }
        if (t.fresh) B.notePts(s, 'sort', today());   // a new charge sorted: a point (points and streaks)
        t.fresh = false; delete t.changed;   // saving it is checking it, after the bank changed its amount
        if (a.rule) addRule(s, B.ruleName(t.m), t.c);
        return a.rule ? `Saved. ${B.ruleName(t.m)} goes in ${B.catName(t.c)} from now on.` : a.hidden ? 'Hidden. It won’t count in your totals.' : 'Saved';
      },
      'txn.bulk'(s, a) {
        const ids = new Set(Array.isArray(a.ids) ? a.ids.slice(0, 500) : []); if (!ids.size) bad('Pick some transactions first.');
        if (a.c !== undefined) okCat(a.c) || bad('Pick a category.');
        let n = 0, sorted = 0;
        for (const t of s.txns) if (ids.has(t.id) && !t.other) {
          if (a.c !== undefined && a.c !== t.c) { t.c = a.c; t.set = true; if (a.c !== 'transfer') unpair(s, t); }
          if (a.hidden !== undefined) { if (a.hidden) t.hidden = true; else delete t.hidden; }
          if (a.tag) t.tags = tagsOf([...(t.tags || []), a.tag]);
          if (t.fresh) sorted++;
          t.fresh = false; n++;
        }
        if (sorted) B.notePts(s, 'sort', today(), sorted);
        return `Changed ${n} transaction${n === 1 ? '' : 's'}`;
      },
      'txn.receipt'(s, a) { const t = find(s, a.id); if (a.receipt) t.receipt = text(a.receipt, 2e6); else delete t.receipt; return a.receipt ? 'Receipt added' : 'Receipt removed'; },
      // Moved to Split it to divide later: waiting there in "To split" until someone splits it
      'txn.inbox'(s, a) { const t = find(s, a.id); t.sentTo = 'Split it, to split'; t.inbox = text(a.ref || t.id, 60); return ''; },
      // Divided in Split it (a.to says with whom): the charge keeps where it waited (wasInbox), so a later change there,
      // like the expense being deleted or its split edited, can be picked up here too.
      'txn.inboxDone'(s, a) { const t = find(s, a.id); if (a.to && t.inbox) t.wasInbox = t.inbox; else delete t.wasInbox; delete t.inbox; if (a.to) t.sentTo = text(a.to, 60); else delete t.sentTo; return ''; },
      // What was divided in Split it isn't any more (the expense was deleted there, or its split changed): the part
      // housemates owed back joins the charge again, so all of it counts. With a.waiting it waits in Split it once more.
      'txn.inboxBack'(s, a) {
        const t = find(s, a.id), part = s.txns.find(x => x.splitOf === t.id && x.owed);
        if (part) { t.a = B.round2(t.a + part.a); delete t.split; s.txns = s.txns.filter(x => x !== part); }
        if (a.waiting && t.wasInbox) { t.inbox = t.wasInbox; t.sentTo = 'Split it, to split'; delete t.wasInbox; }
        else if (!a.keep) { delete t.sentTo; delete t.sentRef; delete t.wasInbox; }
        return '';
      },
      'txn.sent'(s, a) { const t = find(s, a.id); t.sentTo = text(a.to, 60); if (a.ref) t.sentRef = text(a.ref, 60); return ''; },
      // Sent to Split it with "count only my share": the part housemates owe back becomes its own line that isn't spending.
      'txn.share'(s, a) {
        const t = find(s, a.id), amt = num(a.amount);
        if (t.a >= 0 || t.split || !(amt > 0 && amt < -t.a)) return '';
        t.a = B.round2(t.a + amt); t.split = true; t.fresh = false;
        delete t.orig; delete t.norate;
        const { receipt, pair, sentTo, sentRef, inbox, wasInbox, changed, plaidId, ...rest } = t;
        s.txns.push({ ...rest, id: t.id + '-2', a: -amt, c: 'transfer', splitOf: t.id, set: true, owed: text(a.to, 60) || true, note: 'Owed back by housemates' + (a.to ? ' (' + text(a.to, 60) + ')' : '') });
        return `Only your share (${B.dollars(-t.a)}) counts in your budget`;
      },
      // A bank line that is something already in Split it (server only, after the person said yes): see housemates.js
      'txn.splitMatch'(s, a) {
        const t = find(s, a.id); if (t.splitMatch || t.split || t.splitOf) return '';
        const kind = ['share', 'payback', 'settle'].includes(a.kind) ? a.kind : bad('Unknown match.');
        if (kind === 'payback' ? t.a <= 0 : t.a >= 0) bad(kind === 'payback' ? 'Only money that came in can be a payback.' : kind === 'share' ? 'Only money you spent can be shared.' : 'Only money you sent can be a settle-up.');
        const who = text(a.who, 60);
        t.splitMatch = { kind, ref: text(a.ref, 60), who, at: Date.now() }; t.fresh = false; delete t.splitNo;
        if (kind === 'share') {
          if (a.c && okCat(a.c) && !t.set) t.c = a.c;
          const back = num(a.back);
          if (back > 0 && back < -t.a) return OPS['txn.share'](s, { id: t.id, amount: back, to: who });
          if (back >= -t.a) { t.c = 'transfer'; unpair(s, t); return 'None of it is yours, so it no longer counts as spending'; }
          return 'It’s all yours, so all of it still counts';
        }
        if (kind === 'payback') {
          t.c = 'transfer'; if (!t.note) t.note = text('Paid back by ' + (who || 'a housemate') + ' (Split it)', 140);
          return 'Counted as paid back, not income';
        }
        t.c = a.c && okCat(a.c) ? a.c : 'home'; unpair(s, t);
        if (!t.note) t.note = text('Paid ' + (who || 'a housemate') + ' back in Split it', 140);
        return `Counted as ${B.catName(t.c)}`;
      },
      'txn.splitNo'(s, a) {   // "that isn't it": that Split it entry isn't suggested for this line again
        const t = find(s, a.id), ref = text(a.ref, 60); if (!ref) return '';
        t.splitNo = [...new Set([...(Array.isArray(t.splitNo) ? t.splitNo : []), ref])].slice(-5);
        return 'Okay, left as it was';
      },
      'txn.split'(s, a) {
        const t = find(s, a.id);
        const amt = num(a.amount);
        if (t.a >= 0 || t.split) bad('Only one-off spending can be split.');
        // Waiting in Split it for its whole amount: once it's divided there, your share is worked out from that amount.
        // Split here first and that sum no longer fits, so nothing would be taken off and all of it would keep counting.
        if (t.inbox) bad('This charge is waiting in Split it to be divided. Divide it there first, or remove it from To split.');
        if (!(amt > 0 && amt < -t.a)) bad(`Enter an amount between $0 and ${B.dollars(-t.a)}.`);
        okCat(a.c) || bad('Pick the second category.');
        t.a = B.round2(t.a + amt); t.split = true; t.fresh = false;
        delete t.orig; delete t.norate;   // split parts are in home money from here on
        // The second part is its own line: it doesn't take the receipt, the transfer match, the Split it marks or a
        // "the bank changed this" note with it.
        const { receipt, pair, sentTo, sentRef, inbox, wasInbox, changed, plaidId, ...rest } = t;
        s.txns.push({ ...rest, id: t.id + '-2', a: -amt, c: a.c, splitOf: t.id, set: true });
        return `Moved ${B.dollars(amt)} to ${B.catName(a.c)}`;
      },
      'txn.add'(s, a) {
        const amt = num(a.amount); if (!(amt > 0)) bad('Enter how much you paid.');
        const c = okCat(a.c) ? a.c : B.pickCat(s, a.m, null);
        const date = /^\d{4}-\d\d-\d\d$/.test(a.date || '') && B.toDate(a.date) === a.date ? a.date : today();   // never 2026-02-31
        const t = { id: rid('m'), date, acct: 'cash', m: text(a.m) || 'Cash purchase', a: -amt, c, note: text(a.note, 140), manual: true, at: Date.now(), via: a.via === 'assistant' ? 'assistant' : 'app' };
        if (s.txns.filter(x => x.manual).length >= 20000) bad('That’s 20,000 purchases added by hand, the most there can be.');
        s.txns.push(t);
        return `Added ${B.dollars(amt)} to ${B.catName(c)}`;
      },
      'txn.delete'(s, a) {
        const t = s.txns.find(x => x.id === a.id) || bad('That transaction isn’t there any more.');
        if (!t.manual) bad('Bank transactions can’t be deleted. Change the category to Transfer to leave it out of your budget.');
        // Deleting the second part of a split gives its amount back to the first. Deleting the first takes both.
        const parent = t.splitOf && s.txns.find(x => x.id === t.splitOf);
        if (parent) { parent.a = B.round2(parent.a + t.a); delete parent.split; }
        s.txns = s.txns.filter(x => x.id !== a.id && x.splitOf !== a.id);
        return 'Deleted';
      },
      'review.done'(s, a) {
        const t = s.txns.find(x => x.id === a.id) || bad('That transaction isn’t there any more.');
        if (a.c && okCat(a.c) && a.c !== t.c) { t.c = a.c; t.set = true; if (a.c !== 'transfer') unpair(s, t); }
        if (t.fresh) B.notePts(s, 'sort', today());
        t.fresh = false;
        if (a.rule) addRule(s, B.ruleName(t.m), t.c);
        return 'Checked';
      },
      'review.seen'(s) { s.seenNew = Date.now(); return ''; },
      'budget.set'(s, a) {
        okCat(a.c) && !B.NOT_SPENDING.includes(a.c) || bad('Pick a spending category.');
        const v = num(a.amount); if (!(v >= 0)) bad('Enter an amount of $0 or more.');
        setBudget(s, a.c, v);
        if (a.rollover !== undefined) s.rollover[a.c] = !!a.rollover;
        if (a.carry !== undefined) { s.carry = s.carry || {}; s.carry[a.c] = !!a.carry; }
        return v ? 'Budget saved' : 'Budget removed';
      },
      'rule.delete'(s, a) { s.rules = s.rules.filter(r => r.match !== a.match); return 'Rule removed'; },
      'rule.save'(s, a) {
        okCat(a.cat) || bad('Pick a category.'); text(a.match, 40) || bad('Type the name to match.');
        if (a.old && a.old !== a.match) s.rules = s.rules.filter(r => r.match !== a.old);
        addRule(s, a.match, a.cat, a.how); return 'Rule saved. Matching charges moved too.';
      },
      'cat.add'(s, a) {
        const name = text(a.name, 24); if (!name) bad('Give the category a name.');
        if (B.CATS.some(c => c.name.toLowerCase() === name.toLowerCase())) bad('There’s already a category with that name.');
        s.cats = s.cats || []; if (s.cats.length >= 20) bad('That’s the most categories you can add.');
        const id = 'x' + rid('').slice(-6).replace(/[^a-z0-9]/gi, '');
        const parent = a.parent && B.CATS.some(c => c.id === a.parent && !c.parent && !B.NOT_SPENDING.includes(c.id)) ? a.parent : undefined;
        s.cats.push({ id, name, icon: ICONS.includes(a.icon) ? a.icon : 'star', color: /^--c[1-8]$/.test(a.color || '') ? a.color : '--c5', ...(parent ? { parent } : {}) });
        B.useCats(s); return `Added ${name}`;
      },
      'cat.update'(s, a) {
        const c = (s.cats || []).find(x => x.id === a.id), name = text(a.name, 24);
        if (c) { if (name) c.name = name; if (ICONS.includes(a.icon)) c.icon = a.icon; if (/^--c[1-8]$/.test(a.color || '')) c.color = a.color; }
        else { okCat(a.id) && !B.NOT_SPENDING.includes(a.id) || bad('That category can’t be renamed.'); s.catNames = s.catNames || {}; if (name) s.catNames[a.id] = name; else delete s.catNames[a.id]; }
        B.useCats(s); return 'Saved';
      },
      'cat.delete'(s, a) {
        const c = (s.cats || []).find(x => x.id === a.id) || bad('Only categories you added can be removed.');
        const to = a.to && a.to !== a.id && okCat(a.to) ? a.to : 'shopping';
        let n = 0; for (const t of s.txns) if (t.c === c.id && !t.other) { t.c = to; n++; }
        s.rules.forEach(r => { if (r.cat === c.id) r.cat = to; });
        (s.myBills || []).forEach(b => { if (b.c === c.id) b.c = to; });
        delete s.budgets[c.id]; if (s.rollover) delete s.rollover[c.id]; if (s.carry) delete s.carry[c.id]; if (s.budgetSince) delete s.budgetSince[c.id];
        s.cats = s.cats.filter(x => x !== c); s.cats.forEach(x => { if (x.parent === c.id) delete x.parent; }); B.useCats(s);
        return `Removed ${c.name}.${n ? ` ${n} transaction${n === 1 ? '' : 's'} moved to ${B.catName(to)}.` : ''}`;
      },
      'bill.add'(s, a) {
        const n = text(a.n, 40), amt = num(a.amount); if (!n || !(amt > 0)) bad('Add a name and an amount.');
        const every = B.okEvery(a.every), month = every === 'year' ? Math.min(12, Math.max(1, Math.round(num(a.month)) || 1)) : null;
        // every week or 2 weeks: counted from a day it's due (the next one, or any one before)
        const start = B.GAP[every] ? (isDate(a.start) ? a.start : bad('Pick the day the next one is due.')) : null;
        s.myBills = s.myBills || [];
        // every month, counted back from the month's end: 0 = the last day, 1 = the day before (rent due on the 30th)
        const end = every === 'month' && a.end != null && a.end !== '' ? Math.round(num(a.end)) : null;
        if (end != null && !(end >= 0 && end <= 9)) bad('Pick how many days before the end of the month.');
        const b = { id: rid('b'), n, a: amt, d: start ? +start.slice(8) : end != null ? 31 - end : day(a.d), every, month, c: okCat(a.c) ? a.c : 'home', sub: !!a.sub };
        if (start) b.start = start;
        if (end != null) b.end = end;
        if (a.id) { const old = s.myBills.find(x => x.id === a.id) || bad('That bill isn’t there any more.'); Object.assign(old, { ...b, id: old.id }); if (!start) delete old.start; if (end == null) delete old.end; return 'Bill saved'; }
        if (s.myBills.length >= 100) bad('That’s 100 bills, the most there can be. Remove some first.');
        b.since = today();   // the day it was added: a bill isn't late for a day before it was here
        const by = text(a.by, 40); if (by) b.by = by;   // an assistant that added it ("Muse"); none when you did
        s.myBills.push(b); return `Added ${n}`;
      },
      // A bill you added: mark a month paid (or not) by hand, or link it to the name its charge carries at the bank
      'bill.paid'(s, a) {
        const b = (s.myBills || []).find(x => x.id === a.id) || bad('That bill isn’t there any more.');
        if (a.match !== undefined) { const m = text(a.match, 80); if (m) b.match = m; else delete b.match; }
        // A bill every week or 2 weeks: the day it was paid by hand, which counts like a charge on that day
        if (a.day !== undefined) {
          const d = String(a.day || ''); if (!isDate(d)) bad('Pick a day like 2026-12-14.');
          const set = new Set(b.paidDays || []); if (a.on === false) { for (const x of [...set]) if (Math.abs((new Date(x) - new Date(d)) / 864e5) <= 14) set.delete(x); } else set.add(d);
          b.paidDays = [...set].sort().slice(-12); if (!b.paidDays.length) delete b.paidDays;
        }
        if (a.ym !== undefined) {
          const ym = String(a.ym || ''); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) bad('Pick a month like 2026-12.');
          const set = new Set(b.paidMonths || []); if (a.on === false) set.delete(ym); else set.add(ym);
          b.paidMonths = [...set].sort().slice(-24); if (!b.paidMonths.length) delete b.paidMonths;
        }
        return a.match !== undefined ? (b.match ? `${b.n} is paid when a charge called “${b.match}” comes in` : `${b.n} matches its own name again`) : a.on === false ? `${b.n} isn’t marked paid` : `${b.n} marked paid`;
      },
      'bill.delete'(s, a) { s.myBills = (s.myBills || []).filter(b => b.id !== a.id); return 'Bill removed'; },
      'goal.link'(s, a) {
        const g = s.goals.find(x => x.id === a.id) || bad('That goal isn’t there any more.');
        if (a.acct) { const ac = s.accounts.find(x => x.id === a.acct && !x.other) || bad('Pick one of your accounts.'); g.acct = ac.id; return `${g.n} now follows ${ac.name}`; }
        g.saved = B.goalSaved(s, g); delete g.acct; return 'Saved';
      },
      'alert.dismiss'(s, a) { s.dismissed = (s.dismissed || []).concat(text(a.key, 120)).slice(-300); return ''; },
      'goal.add'(s, a) {
        const by = /^\d{4}-(0[1-9]|1[0-2])$/.test(a.by || '') ? a.by : B.nextYm(B.nextYm(B.ymOf(today())));
        if (a.debt) {   // pay off a loan or a card: the target is what you owe on it today
          const d = s.accounts.find(x => x.id === a.debt && !x.other && (x.type === 'Loan' || x.type === 'Credit card')) || bad('Pick a loan or a card.');
          const owe = B.round2(Math.max(0, -B.inHome(s, d))); if (!(owe >= 1)) bad(`Nothing is owed on ${d.name}.`);
          if (s.goals.some(g => g.debt === d.id)) bad(`There’s already a goal to pay off ${d.name}.`);
          if (s.goals.length >= 50) bad('That’s 50 goals, the most there can be. Remove some first.');
          const n = text(a.n, 40) || text('Pay off ' + d.name, 40);
          s.goals.push({ id: rid('g'), n, target: owe, saved: 0, by, debt: d.id });
          return `Goal created: ${n}`;
        }
        const n = text(a.n, 40), t = num(a.target); if (!n || !(t > 0)) bad('Add a name and an amount.');
        const ac = a.acct && s.accounts.find(x => x.id === a.acct && !x.other);
        if (s.goals.length >= 50) bad('That’s 50 goals, the most there can be. Remove some first.');
        s.goals.push({ id: rid('g'), n, target: t, saved: 0, by, ...(ac ? { acct: ac.id } : {}) });
        return `Goal created: ${n}`;
      },
      // The assistant's savings move. "set" comes from the assistant (MCP); "done" is Sherry: I moved it adds each
      // part to its goal and takes it off a loan she keeps by hand; Not this time just puts the card away.
      'savemove.set'(s, a) {
        const amount = B.round2(num(a.amount)); if (!(amount > 0) || amount > 1e6) bad('Give an amount to move.');
        const parts = (Array.isArray(a.parts) ? a.parts : []).slice(0, 8).map(p => {
          const v = B.round2(num(p.amount)); if (!(v > 0)) bad('Each part needs an amount.');
          const q = text(p.to, 60).toLowerCase(); if (!q) bad('Say where each part goes.');
          const g = (s.goals || []).find(x => x.n.toLowerCase() === q) || (s.goals || []).find(x => x.n.toLowerCase().includes(q));
          if (g && g.debt) { const d = s.accounts.find(x => x.id === g.debt); if (d) return { kind: 'debt', id: d.id, n: d.name, amount: v }; }
          if (g) return { kind: 'goal', id: g.id, n: g.n, amount: v };
          const d = B.debtsOf(s).find(x => x.name.toLowerCase() === q) || B.debtsOf(s).find(x => x.name.toLowerCase().includes(q));
          if (d) return { kind: 'debt', id: d.id, n: d.name, amount: v };
          return { kind: 'savings', id: null, n: text(p.to, 40), amount: v };
        });
        const sum = B.round2(parts.reduce((t, p) => t + p.amount, 0));
        if (parts.length && Math.abs(sum - amount) > 0.5) bad(`The parts add up to ${B.dollars(sum)}, not ${B.dollars(amount)}.`);
        s.saveMove = { amount, parts: parts.length ? parts : [{ kind: 'savings', id: null, n: 'Savings', amount }], note: text(a.note, 300), from: text(a.from, 30) || 'Your assistant', on: today(), at: Date.now() };
        return `Set: move ${B.dollars(amount)}`;
      },
      'savemove.done'(s, a) {
        const m = B.saveMove(s, today()); if (!m) bad('There’s nothing to move right now.');
        m.done = a.moved ? 'moved' : 'skipped'; m.doneOn = today();
        if (!a.moved) return 'OK, not this time';
        B.notePts(s, 'save', today());
        for (const x of m.parts) {
          if (x.kind === 'debt') { const ac = s.accounts.find(y => y.id === x.id && !y.other); if (ac && !ac.item && ac.bal < 0) ac.bal = B.round2(Math.min(0, ac.bal + x.amount)); continue; }
          const g = x.kind === 'goal' && (s.goals || []).find(y => y.id === x.id);
          if (g && !g.acct) { g.saved = B.round2(g.saved + x.amount); if (g.saved >= g.target && !g.doneAt) g.doneAt = Date.now(); }
        }
        return `Nice. $${m.amount.toFixed(0)} moved`;
      },
      'goal.fund'(s, a) {
        const g = s.goals.find(x => x.id === a.id) || bad('That goal isn’t there any more.');
        if (g.acct) bad('This goal follows an account’s balance, so it updates by itself.');
        if (g.debt) bad('This goal follows what you owe, so it updates by itself.');
        const v = num(a.amount); if (!v) bad('Enter an amount.');
        const was = g.saved < g.target, from = g.saved;
        g.saved = B.round2(Math.max(0, g.saved + v));
        if (was && g.saved >= g.target) g.doneAt = Date.now();
        if (v > 0) B.notePts(s, 'save', today());
        // what really came out: taking $500 from a goal with $150 in it takes the $150 (it said "Took out $500")
        const moved = B.round2(Math.abs(g.saved - from));
        return `${v > 0 ? 'Added' : 'Took out'} ${B.dollars(moved)} ${v > 0 ? 'to' : 'from'} ${g.n}${v < 0 && moved < -v ? ', all that was in it' : ''}`;
      },
      // Several budgets at once (an assistant's plan): one change, so one Undo puts them all back
      'budget.setMany'(s, a) {
        const list = Array.isArray(a.budgets) ? a.budgets.slice(0, 40) : [];
        if (!list.length) bad('Give at least one budget.');
        for (const b of list) {
          okCat(b.c) && !B.NOT_SPENDING.includes(b.c) || bad('Pick spending categories.');
          const v = num(b.amount); if (!(v >= 0)) bad('Enter amounts of $0 or more.');
        }
        for (const b of list) setBudget(s, b.c, num(b.amount));
        return `Saved ${list.length} budget${list.length === 1 ? '' : 's'}`;
      },
      'goal.edit'(s, a) {
        const g = s.goals.find(x => x.id === a.id) || bad('That goal isn’t there any more.');
        if (a.n !== undefined) { const n = text(a.n, 40); if (!n) bad('Give the goal a name.'); g.n = n; }
        if (a.target !== undefined) { const t = num(a.target); if (!(t > 0)) bad('Enter a target of more than $0.'); g.target = t; if (B.goalSaved(s, g) < t) delete g.doneAt; }
        if (a.by !== undefined) { /^\d{4}-(0[1-9]|1[0-2])$/.test(a.by || '') || bad('Pick a month to finish by.'); g.by = a.by; }
        return `Saved ${g.n}`;
      },
      'goal.delete'(s, a) { s.goals = s.goals.filter(g => g.id !== a.id); return 'Goal removed'; },
      'income.set'(s, a) { const v = num(a.amount); if (!(v >= 0)) bad('Enter an amount.'); s.expectIncome = v; return 'Saved'; },
      'account.share'(s, a) {
        const x = s.accounts.find(y => y.id === a.id) || bad('That account isn’t there any more.');
        // `with`: the people (their ids) who can see it. The server keeps only people who are really here and says who.
        // `shared: true/false` is the older all-or-nobody switch.
        x.shared = Array.isArray(a.with) ? [...new Set(a.with.map(v => text(v, 40)).filter(Boolean))].slice(0, 50) : !!a.shared;
        return x.shared === true || (x.shared && x.shared.length) ? 'Shared' : 'Only you can see it now';
      },
      // Accounts you keep by hand (no bank connection): cash, a credit union Plaid can't reach, a loan.
      'account.add'(s, a) {
        const name = text(a.name, 40); if (!name) bad('Give the account a name.');
        const types = ['Chequing', 'Savings', 'Credit card', 'Cash', 'Investment', 'Loan', 'Other'], type = types.includes(a.type) ? a.type : 'Other';
        let bal = num(a.bal); if (!Number.isFinite(bal)) bal = 0;
        if ((type === 'Credit card' || type === 'Loan') && bal > 0) bal = -bal;   // what you owe is negative
        const cur = B.CURRENCIES.includes(a.cur) && a.cur !== B.homeCur(s) ? a.cur : undefined;
        const acct = { id: rid('m'), name, inst: 'Added by you', type, mask: '', bal: Math.round(bal * 100) / 100, shared: false, manual: true, synced: Date.now(), ...(cur ? { cur } : {}) };
        if (s.accounts.filter(x => x.manual).length >= 50) bad('That’s 50 accounts added by hand, the most there can be.');
        s.accounts.push(acct); return `Added ${name}`;
      },
      'account.balance'(s, a) {
        const x = s.accounts.find(y => y.id === a.id && !y.other) || bad('That account isn’t there any more.');
        if (!x.manual && !x.csv) bad('This balance comes from your bank.');
        if (x.holdings && x.holdings.length) bad('This balance is the total of its holdings. Change a holding to update it.');
        let v = num(a.bal); if (!Number.isFinite(v)) bad('Enter the balance.');
        if ((x.type === 'Credit card' || x.type === 'Loan') && v > 0) v = -v;
        x.bal = Math.round(v * 100) / 100; x.synced = Date.now(); return 'Balance updated';
      },
      'account.delete'(s, a) {
        const x = s.accounts.find(y => y.id === a.id && !y.other) || bad('That account isn’t there any more.');
        // A bank account goes only once its bank is disconnected ("Delete this history")
        if (!x.manual && !x.csv && !x.disconnected) bad('Disconnect the bank to remove this account.');
        const n = s.txns.filter(t => t.acct === x.id).length;
        for (const t of s.txns) if (t.acct === x.id) unpair(s, t);
        // A goal that followed it keeps what it had saved, in home money like the goal (a US dollar account's balance isn't)
        s.goals.forEach(g => { if (g.acct === x.id || g.debt === x.id) { g.saved = B.goalSaved(s, g); delete g.acct; delete g.debt; } });
        s.accounts = s.accounts.filter(y => y !== x); s.txns = s.txns.filter(t => t.acct !== x.id);
        return `Removed ${x.name}${n ? ` and its ${n} transaction${n === 1 ? '' : 's'}` : ''}`;
      },
      'account.rename'(s, a) { const x = s.accounts.find(y => y.id === a.id) || bad('That account isn’t there any more.'); const n = text(a.name, 40); if (n && n !== x.name) { x.name = n; x.renamed = true; } return 'Saved'; },
      // Your home currency, and what one unit of another currency is worth in it
      'money.home'(s, a) {
        B.CURRENCIES.includes(a.home) || bad('Pick a currency.');
        const old = B.homeCur(s);
        if (a.home !== old) {   // accounts keep the money they're in: the old home's accounts now say so
          for (const x of s.accounts) if (!x.other) { const c = x.cur || old; if (c === a.home) delete x.cur; else x.cur = c; }
          s.home = a.home; s.rates = {};
          // So do their charges: back to the money they were in, then into the new home money (1 to 1 until there's a rate,
          // like a new account's). Cash you added and splits stay as they are, in the numbers you see.
          const accts = new Set(s.accounts.filter(x => !x.other).map(x => x.id));
          for (const t of s.txns) if (accts.has(t.acct) && !t.other && !t.split && !t.splitOf) B.reconvert(s, t, t.orig ? t.orig.cur : old);
        }
        return `Totals are in ${a.home} now.`;
      },
      'money.rate'(s, a) {
        B.CURRENCIES.includes(a.cur) && a.cur !== B.homeCur(s) || bad('Pick a currency.');
        const r = parseFloat(String(a.rate ?? '').replace(/[,\s]/g, '')); if (!(r > 0 && r < 100000)) bad('Enter how much one ' + a.cur + ' is in ' + B.homeCur(s) + '.');
        s.rates = s.rates || {}; s.rates[a.cur] = Math.round(r * 1e6) / 1e6; s.ratesAt = Date.now();
        // Charges that came in before there was a rate get it now
        for (const t of s.txns) if (t.norate && t.orig && t.orig.cur === a.cur && !t.other) B.reconvert(s, t, a.cur);
        return `1 ${a.cur} = ${s.rates[a.cur]} ${B.homeCur(s)}`;
      },
      'account.currency'(s, a) {
        const x = s.accounts.find(y => y.id === a.id && !y.other) || bad('That account isn’t there any more.');
        if (!x.manual && !x.csv) bad('Your bank says which currency this account is in.');
        B.CURRENCIES.includes(a.cur) || bad('Pick a currency.');
        if ((x.cur || B.homeCur(s)) === a.cur) return 'Saved';
        if (a.cur === B.homeCur(s)) delete x.cur; else x.cur = a.cur;
        // Its charges were in the old currency: put them in the new one (splits follow their parent's amounts)
        for (const t of s.txns) if (t.acct === x.id && !t.splitOf && !t.split) B.reconvert(s, t, x.cur);
        return 'Saved';
      },
      // New prices for every holding in an account at once
      'holding.prices'(s, a) {
        const x = s.accounts.find(y => y.id === a.acct && !y.other) || bad('That account isn’t there any more.');
        if (!x.manual) bad('This account’s holdings come from your bank.');
        const p = a.prices && typeof a.prices === 'object' ? a.prices : {};
        let n = 0;
        for (const h of x.holdings || []) {
          if (!Object.hasOwn(p, h.id)) continue;
          const v = num(p[h.id]); if (!(v >= 0)) bad(`Enter a price for ${h.sym || h.name}.`);
          const nv = Math.round(v * 1e4) / 1e4; if (nv !== h.price) { h.price = nv; n++; }
        }
        x.bal = B.holdings(x).value; x.synced = x.priced = Date.now();
        return n ? `Updated ${n} price${n === 1 ? '' : 's'}` : 'Prices saved';
      },
      // Holdings you keep by hand in an investment account you added yourself. Its balance becomes their total value.
      'holding.save'(s, a) {
        const x = s.accounts.find(y => y.id === a.acct && !y.other) || bad('That account isn’t there any more.');
        if (!x.manual) bad('This account’s holdings come from your bank.');
        const qty = num(a.qty), price = num(a.price), cost = a.cost === '' || a.cost === undefined ? NaN : num(a.cost);
        const sym = text(a.sym, 12).toUpperCase(), name = text(a.name, 60) || sym;
        if (!name) bad('Give it a name or a symbol, like VFV or Apple.');
        if (!(qty > 0)) bad('Enter how many units you own.');
        if (!(price >= 0)) bad('Enter the price of one unit.');
        x.holdings = x.holdings || [];
        const h = { id: a.id || rid('h'), sym, name, qty: Math.round(qty * 1e6) / 1e6, price: Math.round(price * 1e4) / 1e4, ...(cost > 0 ? { cost: B.round2(cost) } : {}) };
        const i = x.holdings.findIndex(y => y.id === a.id);
        if (a.id && i < 0) bad('That holding isn’t there any more.');
        if (i >= 0) x.holdings[i] = h; else { if (x.holdings.length >= 100) bad('That’s the most holdings one account can have.'); x.holdings.push(h); }
        x.bal = B.holdings(x).value; x.synced = Date.now();
        return i >= 0 ? 'Saved' : `Added ${name}`;
      },
      'holding.delete'(s, a) {
        const x = s.accounts.find(y => y.id === a.acct && !y.other) || bad('That account isn’t there any more.');
        if (!x.manual) bad('This account’s holdings come from your bank.');
        x.holdings = (x.holdings || []).filter(h => h.id !== a.id);
        if (x.holdings.length) x.bal = B.holdings(x).value; else delete x.holdings;
        return 'Removed';
      },
      // For the payoff planner on a card or loan: its yearly interest rate and what you plan to pay each month.
      'account.debt'(s, a) {
        const x = s.accounts.find(y => y.id === a.id && !y.other) || bad('That account isn’t there any more.');
        const apr = num(a.apr), pay = num(a.pay);
        if (a.apr !== undefined && a.apr !== '') { if (!(apr >= 0 && apr <= 60)) bad('Enter an interest rate from 0 to 60%.'); x.apr = apr; }
        if (a.pay !== undefined && a.pay !== '') { if (!(pay >= 0)) bad('Enter what you pay each month.'); if (pay) x.pay = pay; else delete x.pay; }
        return 'Saved'; },
      'bill.remind'(s, a) { const n = +a.days; if (!B.REMIND_DAYS.includes(n)) bad('Pick the evening before, 2, 3 or 7 days.'); s.billDays = n; return n === 1 ? 'Reminders come the evening before' : `Reminders come ${n} days before, and the evening before`; },
      'bill.hide'(s, a) { const k = B.norm(a.m); if (k && !s.hiddenBills.includes(k)) s.hiddenBills.push(k); return 'Hidden. It won’t show as a bill any more.'; },
      'guide.set'(s, a) { if (!['luffy', 'hancock', 'none'].includes(a.guide)) bad('Pick a guide.'); s.guide = a.guide; return ''; },
      // A bank file: a CSV, or the OFX / QFX file most banks offer ("Quicken" or "Money"). Into a new imported account, one
      // imported before, or a bank you disconnected from Plaid (so a bank you rarely use can leave Plaid and still be
      // kept up to date from its file).
      'csv.import'(s, a) {
        const raw = String(a.text || '').slice(0, 4e6), ofx = B.isOfx(raw), f = ofx ? B.parseOfx(raw) : null;
        const rows = ofx ? f.rows : B.parseCsv(raw.slice(0, 2e6));
        if (!rows.length) bad(ofx ? 'No transactions found in that file.' : 'No rows found. Each row needs a date, a description and an amount.');
        let acct = s.accounts.find(x => x.id === a.acct && !x.other && (x.csv || x.disconnected));
        if (a.acct && !acct && s.accounts.some(x => x.id === a.acct && !x.other)) bad('That bank is still connected, so its charges come in by themselves. Disconnect it first to keep it up to date from its file.');
        if (!acct) { acct = { id: rid('csv'), name: text(a.name, 40) || (ofx && f.card ? 'Imported card' : 'Imported account'), inst: ofx ? 'Bank file' : 'CSV', type: ofx && f.card ? 'Credit card' : 'Imported', mask: ofx ? f.acct : '', bal: 0, shared: false, csv: true, synced: Date.now() }; s.accounts.push(acct); }
        // How many of each day, amount and name are here already. The same file again (or one that overlaps) adds nothing
        // twice, while two coffees for the same amount on the same day in one file both come in. The key is kept on each
        // charge, so renaming or splitting it later doesn't make it look new. A bank file's own number (FITID) is the key
        // when it has one. Into a disconnected bank, a line the bank sent through Plaid before (same amount, a day either
        // way) isn't added again.
        const key = (d, a, m) => d + '|' + a + '|' + B.norm(m), have = new Map(), used = new Map();
        const mineHere = s.txns.filter(t => t.acct === acct.id && !t.splitOf);
        for (const t of mineHere) { const k = t.csvKey || key(t.date, t.orig ? t.orig.a : t.a, t.m); have.set(k, (have.get(k) || 0) + 1); }
        const bankLines = acct.disconnected ? mineHere.filter(t => !t.csv) : [], took = new Set();
        let n = 0; const last = B.lastCats(s);   // "the category you used last time", for every row without a pass over everything each
        for (const r of rows) {
          const k = r.id ? 'fitid:' + r.id : key(r.date, r.a, r.m), u = (used.get(k) || 0) + 1; used.set(k, u); if (u <= (have.get(k) || 0)) continue;
          const twin = bankLines.find(t => !took.has(t) && Math.abs(B.daysFrom(t.date, r.date)) <= 1 && Math.abs((t.orig ? t.orig.a : t.a) - r.a) < 0.005);
          if (twin) { took.add(twin); continue; }
          const t = B.convertTxn(s, { id: rid('c'), date: r.date, acct: acct.id, m: r.m, a: r.a, c: B.pickCat(s, r.m, r.a > 0 ? 'income' : null, last), note: '', fresh: true, csv: true, csvKey: k }, acct.cur);
          s.txns.push(t); B.noteLast(last, t);
          n++;
        }
        // the file's own balance, when it has one and it is newer than what is here
        if (ofx && f.bal !== null && (acct.csv || acct.disconnected) && (!acct.fileAsOf || (f.balDate || today()) >= acct.fileAsOf)) { acct.bal = f.bal; acct.fileAsOf = f.balDate || today(); acct.synced = Date.now(); }
        if (acct.disconnected) acct.fileAt = today();
        s.seenNew = 0;
        B.matchTransfers(s);
        return n ? `Imported ${n} transaction${n === 1 ? '' : 's'}${rows.length > n ? ` (${rows.length - n} already there)` : ''}` : 'Those were all imported already.';
      },
      // ---------- v1.14.0 ----------
      // TFSA, RRSP or FHSA room, from CRA My Account: { kind, room, since, accts }. room: null stops counting it.
      'room.set'(s, a) {
        const k = B.REG.find(x => x.id === a.kind) || bad('Pick TFSA, RRSP or FHSA.');
        s.room = s.room || {};
        if (a.room === null || a.room === '') { delete s.room[k.id]; return `Stopped counting your ${k.name} room`; }
        const v = num(a.room); if (!(v >= 0) || v > 1e6) bad('Type the room CRA shows, like 7000.');
        const since = a.since === undefined ? (s.room[k.id] && s.room[k.id].since) || today().slice(0, 4) + '-01-01' : isDate(a.since) && a.since <= today() ? a.since : bad('Pick the day the room is from, today or before.');
        const own = new Set(s.accounts.filter(x => !x.other).map(x => x.id));
        const accts = a.accts === undefined ? (s.room[k.id] && s.room[k.id].accts) || B.regGuess(s, k.id) : (Array.isArray(a.accts) ? a.accts : []).filter(id => own.has(id)).slice(0, 10);
        s.room[k.id] = { ...(s.room[k.id] || {}), room: v, since, accts };
        if (a.since !== undefined && s.room[k.id].adj) s.room[k.id].adj = s.room[k.id].adj.filter(x => x.d >= since);
        return `${k.name} room saved: ${B.dollars(v)} from ${since}`;
      },
      // money in or out of a registered account that Budget it can't see (an account at a bank that isn't connected)
      'room.adj'(s, a) {
        const k = B.REG.find(x => x.id === a.kind) || bad('Pick TFSA, RRSP or FHSA.'), r = (s.room || {})[k.id] || bad(`Type your ${k.name} room first.`);
        const v = num(a.amount); if (!v || Math.abs(v) > 1e6) bad('Enter an amount: put in, or a minus for taken out.');
        const d = a.date === undefined ? today() : isDate(a.date) && a.date <= today() ? a.date : bad('Pick a day, today or before.');
        r.adj = (r.adj || []).concat({ d, a: v, note: text(a.note, 60) }).slice(-200);
        return `${v > 0 ? 'Put in' : 'Took out'} ${B.dollars(Math.abs(v))} counted for your ${k.name}`;
      },
      // A free trial that turns into a charge: { n, ends, price, every }
      'trial.add'(s, a) {
        const n = text(a.n, 40); if (!n) bad('Name the trial.');
        const ends = isDate(a.ends) ? a.ends : bad('Pick the day the trial ends.');
        if (B.daysFrom(today(), ends) > 400) bad('That end day is more than a year away. Check the day.');
        const price = a.price === undefined || a.price === '' ? 0 : num(a.price); if (!(price >= 0) || price > 1e5) bad('Enter what it costs after, or leave it empty.');
        const every = a.every === 'year' ? 'year' : 'month';
        s.trials = s.trials || [];
        if (s.trials.length >= 50) bad('That’s 50 trials, the most there can be. Remove some first.');
        if (a.id) { const x = s.trials.find(y => y.id === a.id) || bad('That trial isn’t there any more.'); Object.assign(x, { n, ends, price, every }); return 'Trial saved'; }
        s.trials.push({ id: rid('tr'), n, ends, price, every }); return `Added: ${n} trial ends ${ends}`;
      },
      'trial.delete'(s, a) { const was = (s.trials || []).length; s.trials = (s.trials || []).filter(x => x.id !== a.id); if (s.trials.length === was) bad('That trial isn’t there any more.'); return 'Trial removed'; },
      // Pay for planning budgets: what you typed, last month's real pay or the lowest of the last three
      'pay.basis'(s, a) { B.PAY_BASES.includes(a.basis) || bad('Pick typed, last month or lowest of three.'); s.payBasis = a.basis; return { set: 'Budgets plan with the pay you typed', last: 'Budgets plan with last month’s pay', low3: 'Budgets plan with your lowest month of the last three' }[a.basis]; },
      // "not a medical cost": that charge isn't suggested for that tax tag again
      'tax.no'(s, a) { const t = find(s, a.id), tag = B.TAX_TAGS.find(x => x.tag === a.tag) || bad('Pick medical, donation or work.'); t.notTax = [...new Set([...(t.notTax || []), tag.tag])]; return 'Okay, left out'; },
      'points.set'(s, a) { if (a.on) delete s.pointsOff; else s.pointsOff = true; return a.on ? 'Points and streaks are on' : 'Points and streaks are off'; },
      // Drive it's tax pot (server only): one week's set-aside. Replaces that week; 0 takes it off.
      'pot.week'(s, a) {
        const year = Math.round(num(a.year)), week = String(a.week || ''), v = num(a.amount);
        const from = text(a.from, 30) || 'Drive it', key = B.potKey(from, year);
        s.taxPot = s.taxPot || {}; const p = s.taxPot[key] = s.taxPot[key] || { from, year, weeks: {} };
        if (v > 0) p.weeks[week] = v; else delete p.weeks[week];
        const total = B.potTotal(p), name = text(`Tax for ${/drive/i.test(from) ? 'driving' : from} ${year}`, 40);
        let g = s.goals.find(x => x.pot === key);
        if (!g && total > 0) { if (s.goals.length >= 50) bad('That’s 50 goals, the most there can be. Remove some first.'); g = { id: rid('g'), n: name, target: total, saved: 0, by: `${year + 1}-04`, pot: key }; s.goals.push(g); }
        else if (g) { if (total > 0) { g.target = total; if (B.goalSaved(s, g) < total) delete g.doneAt; } else if (!(B.goalSaved(s, g) > 0)) s.goals = s.goals.filter(x => x !== g); else g.target = Math.max(0.01, B.goalSaved(s, g)); }
        return '';
      },
      // Home it's hours by day (server only): the whole list, replacing the one before
      'hours.set'(s, a) {
        const days = {}; for (const x of (Array.isArray(a.days) ? a.days : []).slice(0, 200)) if (x && isDate(x.date)) { const h = num(x.hours); if (h > 0 && h <= 24) days[x.date] = B.round2((days[x.date] || 0) + h); }
        for (const d of Object.keys(days)) if (days[d] > 24) days[d] = 24;
        const rate = num(a.rate);
        s.hours = { days, from: text(a.from, 30) || 'Home it', at: Date.now(), ...(rate > 0 && rate < 1000 ? { rate } : {}) };
        return '';
      },
      // Budgets from what you spent last month, rounded up to the next $10. Keeps any you already set.
      'budget.suggest'(s) {
        const last = B.prevYm(B.ymOf(today()));
        let n = 0;
        for (const c of B.CAT_IDS) {
          if (B.NOT_SPENDING.includes(c) || s.budgets[c] || B.parentOf(c)) continue;   // main categories: smaller ones are inside them
          const v = B.spent(s, c, last);
          if (v > 0) { setBudget(s, c, Math.ceil(v / 10) * 10); n++; }
        }
        return n ? `Suggested ${n} budget${n === 1 ? '' : 's'} from last month. Tap one to change it.` : 'Nothing to suggest yet. Budgets come from last month’s spending.';
      },
      // ---------- the money calendar: purchases you plan ----------
      'plan.add'(s, a) {
        const amt = num(a.amount); if (!(amt > 0)) bad('Enter how much it will cost.');
        const date = isDate(a.date) ? a.date : bad('Pick the day you plan to buy it.');
        if (date < today()) bad('Pick today or a day after.');
        s.planned = (s.planned || []).filter(x => x.date >= today());
        if (s.planned.length >= 50) bad('That’s 50 planned purchases. Remove some first.');
        s.planned.push({ id: rid('pl'), n: text(a.n || a.m, 60) || 'Planned purchase', a: amt, date });
        return `Planned: ${text(a.n || a.m, 60) || 'a purchase'}, ${B.dollars(amt)} on ${B.niceDay(date)}`;
      },
      'plan.delete'(s, a) { const n = (s.planned || []).length; s.planned = (s.planned || []).filter(x => x.id !== a.id); return s.planned.length < n ? 'Removed from the calendar' : bad('That plan isn’t there any more.'); },
      // ---------- card statement dates ----------
      'card.dates'(s, a) {
        const x = s.accounts.find(y => y.id === a.id && !y.other) || bad('That account isn’t there any more.');
        if (x.type !== 'Credit card') bad('Statement dates are for credit cards.');
        const d = v => v === null || v === '' || v === undefined ? null : day(v);
        const due = d(a.dueDay), close = d(a.closeDay);
        // the statement day alone is enough: the payment is then due 21 days after it
        if (due) x.dueDay = due; else delete x.dueDay;
        if (close) x.closeDay = close; else delete x.closeDay;
        return due || close ? `Saved. ${x.name}: ${close ? `statement on the ${ord(close)}, ` : ''}${due ? `due on the ${ord(due)}` : 'due 21 days later'}.` : 'Statement dates removed';
      },
      // ---------- money coming back ----------
      'txn.refund'(s, a) {
        const t = find(s, a.id);
        if (a.off) { if (t.refund && t.refund.got) { const u = s.txns.find(x => x.id === t.refund.got); if (u) delete u.refundOf; } delete t.refund; return 'No longer waiting for money back'; }
        if (a.done) { t.refund = { ...(t.refund || {}), off: true, doneOn: today() }; return 'Ticked off'; }
        if (t.a >= 0) bad('Money back is for a purchase.');
        const amt = a.amount === undefined || a.amount === '' ? -t.a : num(a.amount);
        if (!(amt > 0)) bad('Enter how much is coming back.');
        t.refund = { a: B.round2(Math.min(amt, -t.a)), since: today(), ...(a.why ? { why: text(a.why, 40) } : {}) };
        t.fresh = false;
        const got = B.matchRefunds(s);
        return got && t.refund.got ? 'It’s already back: matched with a credit' : `Waiting for ${B.dollars(t.refund.a)} back. It’s ticked off when it arrives.`;
      },
      // ---------- return-by and warranty ----------
      'txn.dates'(s, a) {
        const t = find(s, a.id), clear = v => v === null || v === '';
        // a day before the purchase, or decades away, is a slip (it was saved, and the answer promised a reminder that never came)
        const now = today(), odd = (v, far) => +v.slice(0, 4) > +now.slice(0, 4) + far && bad(`The year ${v.slice(0, 4)} doesn’t look right. Check the day.`);
        if (a.returnBy !== undefined && !clear(a.returnBy)) { if (!isDate(a.returnBy)) bad('Pick the last day to return it.'); if (a.returnBy < t.date) bad(`The last day to return it can’t be before the day you bought it (${t.date}).`); odd(a.returnBy, 2); }
        if (a.warranty !== undefined && !clear(a.warranty)) { if (!isDate(a.warranty)) bad('Pick the day the warranty ends.'); if (a.warranty < t.date) bad(`A warranty can’t end before the day you bought it (${t.date}).`); odd(a.warranty, 30); }
        if (a.returnBy !== undefined) { if (clear(a.returnBy)) delete t.returnBy; else t.returnBy = a.returnBy; delete t.returned; }
        if (a.warranty !== undefined) { if (clear(a.warranty)) delete t.warranty; else t.warranty = a.warranty; }
        if (a.returned !== undefined) { if (a.returned) t.returned = today(); else delete t.returned; }
        t.fresh = false;
        if (a.returned) return 'Marked as returned';
        const said = [];
        if (t.returnBy && a.returnBy !== undefined) said.push(t.returnBy < now ? `Return by ${t.returnBy}. That day has passed, so there’s no reminder.` : B.daysFrom(now, t.returnBy) <= B.RETURN_WARN ? `Return by ${t.returnBy}. That’s ${t.returnBy === now ? 'today' : B.daysFrom(now, t.returnBy) === 1 ? 'tomorrow' : 'in 2 days'}, so it’s under Needs you now.` : `Return by ${t.returnBy}. You’ll be reminded ${B.RETURN_WARN} days before.`);
        if (t.warranty && a.warranty !== undefined) said.push(t.warranty < now ? `Warranty until ${t.warranty}, which has passed.` : `Warranty until ${t.warranty}.`);
        return said.join(' ') || 'Saved';
      },
      // ---------- purchases tapped on the phone ----------
      // A purchase tapped on the phone (the Apple Pay shortcut, through /api/tap). Only the server calls this.
      'tap.add'(s, a) {
        const amt = num(a.amount); if (!(amt > 0)) bad('No amount came with it.');
        const m = text(a.m, 60) || 'Apple Pay purchase', card = text(a.card, 60), acct = B.cardFor(s, card), now = Date.now();
        // The shortcut ran twice for one payment (it happens): the same amount and place within 2 minutes is one purchase
        const again = s.txns.find(t => (t.tap || t.tapped) && Math.abs(t.a + amt) < 0.005 && B.norm(t.tapName || t.m) === B.norm(m) && now - (t.tap ? t.tap.at : t.tapped) < 120e3);
        if (again) { s.lastTap = again.id; return `Already added: ${B.dollars(amt)} at ${m}`; }
        const t = { id: rid('m'), date: today(), acct: acct ? acct.id : 'cash', m, tapName: m, a: -amt, c: B.pickCat(s, m, null), note: '', manual: true, at: now, via: 'tap', tap: { at: now, ...(card ? { card } : {}), ...(acct ? { acct: acct.id } : {}) } };
        // The bank was faster than the shortcut: that charge is this purchase, so nothing new is added
        const bank = B.bankFor(s, t);
        if (bank) { bank.tapped = now; bank.tapName = m; s.lastTap = bank.id; return `Already in from your bank: ${B.dollars(amt)} at ${B.baseName(bank.m)}`; }
        s.txns.push(t); s.lastTap = t.id;
        return `Added ${B.dollars(amt)} at ${m} to ${B.catName(t.c)}. Waiting for the bank.`;
      },
      // A tap the bank never sent: keep it as a cash purchase (it was real), or it's deleted like any you added
      'tap.keep'(s, a) { const t = find(s, a.id); if (!t.tap) bad('That one isn’t waiting for the bank.'); delete t.tap; t.acct = 'cash'; return 'Kept as a cash purchase'; },
      // The bank sent it under another name or amount: put the two together by hand
      'tap.merge'(s, a) {
        const t = find(s, a.id), b = find(s, a.bank);
        if (!t.tap || t.plaidId) bad('That one isn’t waiting for the bank.');
        if (!b.plaidId || b.tapped) bad('Pick the charge your bank sent.');
        mergeTap(s, t, b);
        return 'Put together. It counts once.';
      },
      'tap.card'(s, a) {   // which of your accounts a Wallet card is, for taps that named a card Budget it didn't know
        const k = text(a.card, 60).toLowerCase(); if (!k) bad('Which card?');
        const x = s.accounts.find(y => y.id === a.acct && !y.other) || bad('Pick one of your accounts.');
        s.tapCards = { ...(s.tapCards || {}), [k]: x.id };
        for (const t of s.txns) if (t.tap && !t.plaidId && (t.tap.card || '').toLowerCase() === k) t.tap.acct = x.id;
        return `Taps with ${text(a.card, 60)} go to ${x.name}`;
      },
      // ---------- exchange rates and the monthly recap ----------
      'rates.auto'(s, a) { s.autoRates = !!a.on; return a.on ? 'Rates update every morning from the Bank of Canada' : 'Rates stay as you set them'; },
      'recap.set'(s, a) { s.recapOff = !a.on; return a.on ? 'A recap on the 1st of each month' : 'No monthly recap'; },
      'sample.load'(s) {
        if (s.txns.length || s.accounts.length) bad('Sample data only goes into an empty budget.');
        Object.assign(s, sample(today()));
        return 'Sample data added. Remove it any time in Settings.';
      },
      'sample.clear'(s) {
        s.accounts = s.accounts.filter(a => !a.sample);
        const keep = new Set(s.accounts.map(a => a.id).concat('cash'));
        s.txns = s.txns.filter(t => keep.has(t.acct) && !/^s\d/.test(t.id));
        s.goals = s.goals.filter(g => !/^g\d$/.test(g.id));
        // Budgets, rules and pay that came with the sample go too, unless you changed them.
        const ex = sample(today());
        for (const [c, v] of Object.entries(ex.budgets)) if (s.budgets[c] === v) { delete s.budgets[c]; if (s.rollover[c] === ex.rollover[c]) delete s.rollover[c]; }
        s.rules = s.rules.filter(r => !ex.rules.some(x => x.match === r.match && x.cat === r.cat));
        if (s.rates && s.rates.USD === ex.rates.USD && !s.accounts.some(a => a.cur === 'USD')) delete s.rates.USD;
        if (s.expectIncome === ex.expectIncome) s.expectIncome = 0;
        if (s.worthHist) for (const k of Object.keys(ex.worthHist)) if (s.worthHist[k] === ex.worthHist[k]) delete s.worthHist[k];
        if (!s.accounts.length) s.worthHist = {};
        delete s.sample;
        return 'Sample data removed';
      }
    };
    return { OPS, num, text, bad, mergeTap };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = makeOps; else root.makeBudgetOps = makeOps;
})(typeof window !== 'undefined' ? window : this);
