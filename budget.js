// Budget it's money rules, shared by the server, the assistant connector (mcp.js), the tests and the page.
// Plain functions over one person's state, no dependencies. Works in Node (require) and in the browser (window.Budget).
//
// Money is stored as dollars with cents (numbers like -12.5). Spending is negative, money coming in is positive.
// Dates are 'YYYY-MM-DD' strings in the laptop's local time. A month is 'YYYY-MM'.
(function (root) {
  'use strict';
  // Top-level categories, then smaller ones inside them (parent). Spending in a smaller one also counts in the one
  // it's inside, so a budget can sit on Dining out as a whole or just on Coffee.
  const BASE = [
    { id: 'groceries', name: 'Groceries' },
    { id: 'dining', name: 'Dining out' }, { id: 'coffee', name: 'Coffee', parent: 'dining' }, { id: 'delivery', name: 'Takeout & delivery', parent: 'dining' }, { id: 'bars', name: 'Bars', parent: 'dining' },
    { id: 'transport', name: 'Transport' }, { id: 'gas', name: 'Gas', parent: 'transport' }, { id: 'transit', name: 'Transit', parent: 'transport' }, { id: 'rideshare', name: 'Taxi & rideshare', parent: 'transport' }, { id: 'parking', name: 'Parking', parent: 'transport' }, { id: 'carcare', name: 'Car care', parent: 'transport' },
    { id: 'home', name: 'Home & bills' }, { id: 'rent', name: 'Rent or mortgage', parent: 'home' }, { id: 'utilities', name: 'Utilities', parent: 'home' }, { id: 'phone', name: 'Phone & internet', parent: 'home' }, { id: 'insurance', name: 'Insurance', parent: 'home' }, { id: 'household', name: 'Household', parent: 'home' },
    { id: 'shopping', name: 'Shopping' }, { id: 'clothes', name: 'Clothes', parent: 'shopping' }, { id: 'electronics', name: 'Electronics', parent: 'shopping' }, { id: 'online', name: 'Online orders', parent: 'shopping' },
    { id: 'fun', name: 'Fun' }, { id: 'subs', name: 'Streaming & apps', parent: 'fun' }, { id: 'events', name: 'Movies & events', parent: 'fun' }, { id: 'hobbies', name: 'Hobbies', parent: 'fun' },
    { id: 'health', name: 'Health' }, { id: 'pharmacy', name: 'Pharmacy', parent: 'health' }, { id: 'doctor', name: 'Doctor & dental', parent: 'health' }, { id: 'fitness', name: 'Fitness', parent: 'health' },
    { id: 'personal', name: 'Personal care' }, { id: 'travel', name: 'Travel' }, { id: 'pets', name: 'Pets' }, { id: 'gifts', name: 'Gifts & giving' }, { id: 'education', name: 'Education' }, { id: 'fees', name: 'Fees & interest' },
    { id: 'income', name: 'Income' }, { id: 'transfer', name: 'Transfer' }
  ];
  const CATS = BASE.map(c => ({ ...c })), CAT_IDS = CATS.map(c => c.id);
  // Each person can rename categories and add their own (st.catNames, st.cats). Call this with their state before
  // anything else: it fills CATS and CAT_IDS in place, so code holding those arrays sees the person's list.
  function useCats(st) {
    const names = (st && st.catNames) || {}, extra = ((st && st.cats) || []).filter(c => c && c.id && !BASE.some(b => b.id === c.id));
    const top = BASE.filter(c => !NOT_SPENDING.includes(c.id) && !c.parent), mineX = extra.map(c => ({ id: c.id, name: c.name, icon: c.icon || 'star', color: c.color || '--c5', custom: true, ...(c.parent ? { parent: c.parent } : {}) }));
    const kidsOf = id => BASE.filter(c => c.parent === id).map(c => ({ ...c, name: names[c.id] || c.name })).concat(mineX.filter(c => c.parent === id));
    const out = [];
    for (const c of top) out.push({ ...c, name: names[c.id] || c.name }, ...kidsOf(c.id));
    for (const c of mineX.filter(c => !c.parent || !top.some(t => t.id === c.parent))) { const { parent, ...x } = c; out.push(x, ...mineX.filter(k => k.parent === c.id)); }
    out.push(...BASE.filter(c => NOT_SPENDING.includes(c.id)).map(c => ({ ...c })));
    const seen = new Set(); const uniq = out.filter(c => !seen.has(c.id) && seen.add(c.id));
    CATS.length = 0; CATS.push(...uniq); CAT_IDS.length = 0; CAT_IDS.push(...uniq.map(c => c.id));
    return CATS;
  }
  // The category a smaller one is inside (or itself), and the smaller ones inside a category
  const parentOf = id => (CATS.find(c => c.id === id) || {}).parent || null;
  const topOf = id => parentOf(id) || id;
  const kids = id => CATS.filter(c => c.parent === id).map(c => c.id);
  const groupOf = id => [id, ...kids(id)];
  // Home & bills and the smaller ones inside it (rent, utilities, phone...) are fixed costs. Everyday spending is
  // everything else that is spending: the weekly number, the day-by-day chart, alerts and top places leave the rest out.
  const isHome = id => topOf(id) === 'home';
  const everyday = id => !isHome(id) && !NOT_SPENDING.includes(id);
  // Not everyday spending: kept out of budgets' "left to spend", the per-day amount and the chart.
  const NOT_SPENDING = ['income', 'transfer'];
  const catName = id => (CATS.find(c => c.id === id) || { name: 'Other' }).name;
  // A charge counts unless it's someone else's (shared with you) or you hid it.
  const round2 = n => Math.round(n * 100) / 100;
  const pad = n => String(n).padStart(2, '0');

  // ---------- dates ----------
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymOf = s => String(s).slice(0, 7);
  const ymNow = d => ymOf(ymd(d));
  const prevYm = ym => { let [y, m] = ym.split('-').map(Number); m--; if (!m) { m = 12; y--; } return `${y}-${pad(m)}`; };
  const nextYm = ym => { let [y, m] = ym.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${pad(m)}`; };
  const daysIn = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const dayOf = s => +String(s).slice(8, 10);
  const monthsBetween = (fromYm, toYm) => { const [a, b] = fromYm.split('-').map(Number), [c, d] = toYm.split('-').map(Number); return (c - a) * 12 + (d - b); };

  // ---------- currencies ----------
  // Everything adds up in your home currency (CAD unless you change it). An account can be in another one (a US dollar
  // account): its balance stays in that currency, and is turned into home money with the rate you keep in st.rates.
  const CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY', 'CHF', 'MXN', 'INR', 'CNY', 'HKD', 'SGD', 'PHP', 'KRW', 'BRL'];
  const homeCur = st => (st && st.home) || 'CAD';
  // How much one unit of cur is in home money, or null when no rate is set yet
  const rate = (st, cur) => !cur || cur === homeCur(st) ? 1 : (+((st.rates || {})[cur]) > 0 ? +st.rates[cur] : null);
  const inHome = (st, a) => round2((a.bal || 0) * (rate(st, a.cur) || 1));
  // Currencies your accounts use that have no rate yet
  const missingRates = st => [...new Set((st.accounts || []).filter(a => !a.other && a.cur && rate(st, a.cur) === null).map(a => a.cur))];

  // ---------- spending ----------
  // Only your own transactions count toward your budgets. Accounts someone shared with you are view only.
  const mine = st => (st.txns || []).filter(t => !t.other && !t.hidden);
  function spent(st, cat, ym) {
    let s = 0; const g = groupOf(cat);
    for (const t of mine(st)) if (g.includes(t.c) && ymOf(t.date) === ym) s -= t.a;
    return round2(s);
  }
  // spent() for many categories and months at once (the Trends page): one pass instead of one per category and month.
  // A snapshot: make a new one after a change.
  function spentBy(st) {
    const m = new Map();
    for (const t of mine(st)) { const k = t.c + '|' + ymOf(t.date); m.set(k, (m.get(k) || 0) - t.a); }
    return (cat, ym) => round2(groupOf(cat).reduce((x, c) => x + (m.get(c + '|' + ym) || 0), 0));
  }
  // A budget's limit this month: the monthly amount, plus last month's leftover when rollover is on.
  function limit(st, cat, ym) {
    const b = (st.budgets || {})[cat] || 0;
    if (!b) return 0;
    const roll = (st.rollover || {})[cat], carry = (st.carry || {})[cat];
    if (!roll && !carry) return b;
    // Rollover adds last month's leftover. "Carry overspending" also takes last month's overspend off this month.
    const left = b - spent(st, cat, prevYm(ym));
    return round2(Math.max(0, b + (left > 0 ? (roll ? left : 0) : (carry ? left : 0))));
  }
  const budgeted = st => Object.keys(st.budgets || {}).filter(c => (st.budgets[c] || 0) > 0);
  // The budgets that add up to the total: a smaller one inside a category that has its own budget is already in it
  const counted = st => { const ids = budgeted(st); return ids.filter(c => !(parentOf(c) && ids.includes(parentOf(c)))); };
  function totals(st, ym) {
    const ids = counted(st);
    const lim = round2(ids.reduce((s, c) => s + limit(st, c, ym), 0)), sp = round2(ids.reduce((s, c) => s + spent(st, c, ym), 0));
    return { limit: lim, spent: sp, left: round2(lim - sp) };
  }
  // Per day for the rest of the month, leaving out home & bills (fixed costs that are already planned).
  function perDay(st, today) {
    const ym = ymOf(today), left = daysIn(ym) - dayOf(today) + 1;
    const ids = counted(st).filter(c => topOf(c) !== 'home');
    const free = ids.reduce((s, c) => s + Math.max(0, limit(st, c, ym) - spent(st, c, ym)), 0);
    // Bills still to come this month in those budgets (Netflix in Fun) are set aside first.
    const later = upcoming(st, today).filter(b => !b.paid && !b.late && (ids.includes(b.c) || ids.includes(parentOf(b.c))) && ymOf(b.due) === ym).reduce((s, b) => s + b.a, 0);
    return round2(Math.max(0, free - later) / left);
  }
  const moneyOut = (st, ym) => round2(-mine(st).filter(t => ymOf(t.date) === ym && t.a < 0 && t.c !== 'transfer').reduce((s, t) => s + t.a, 0));
  const moneyIn = (st, ym) => round2(mine(st).filter(t => ymOf(t.date) === ym && t.c === 'income').reduce((s, t) => s + t.a, 0));
  // 'ok' | 'near' (80% or more) | 'over'
  function budgetState(st, cat, ym) {
    const l = limit(st, cat, ym); if (!l) return null;
    const s = spent(st, cat, ym);
    return s > l ? 'over' : s >= l * 0.8 ? 'near' : 'ok';
  }
  function budgetStatus(st, ym, today) {
    const left = ymOf(today) === ym ? daysIn(ym) - dayOf(today) + 1 : 0;
    return budgeted(st).map(c => {
      const l = limit(st, c, ym), s = spent(st, c, ym);
      return { cat: c, name: catName(c), limit: l, spent: s, left: round2(l - s), perDay: left && topOf(c) !== 'home' ? round2(Math.max(0, l - s) / left) : null, state: budgetState(st, c, ym), rollover: !!(st.rollover || {})[c] };
    });
  }

  // ---------- categories ----------
  const baseName = m => String(m || '').split(' · ')[0].trim();
  // Bills, alerts and "last time" categories run this over every transaction, and it's the same few hundred names
  // again and again: each one is worked out once (a 5-year budget went from seconds to milliseconds on Home).
  const normed = new Map();
  const norm = m => {
    const k = typeof m === 'string' ? m : String(m || ''); let v = normed.get(k);
    if (v === undefined) { v = baseName(k).toLowerCase().replace(/[#*]\s*\d+.*$/, '').replace(/\s+\d{3,}.*$/, '').replace(/[^a-z0-9&' ]+/g, ' ').replace(/\s+/g, ' ').trim(); if (normed.size >= 20000) normed.clear(); normed.set(k, v); }
    return v;
  };
  // The part of a name a rule should match: "COSTCO WHOLESALE #551" -> "COSTCO WHOLESALE"
  const ruleName = m => baseName(m).replace(/\s*[#*]\s*\d.*$/, '').replace(/\s+\d{3,}.*$/, '').trim() || baseName(m);
  function ruleCat(rules, name) {
    const n = String(name || '').toLowerCase();
    const r = (rules || []).find(x => { const m = String(x.match).toLowerCase(); return x.how === 'contains' ? n.includes(m) : n.startsWith(m); });
    return r ? r.cat : null;
  }
  const GUESS = [
    [/\b(coffee|starbucks|tim hortons|tims|latte|cafe|café|second cup)\b/i, 'coffee'],
    [/\b(uber eats|doordash|skip ?the ?dishes|takeout)\b/i, 'delivery'],
    [/\b(lcbo|beer store|saq|bar|pub|brewery|wine)\b/i, 'bars'],
    [/\b(shell|esso|petro[- ]?canada|ultramar|pioneer|gas station)\b/i, 'gas'],
    [/\b(presto|ttc|go transit|transit|oc transpo|stm|translink|bus)\b/i, 'transit'],
    [/\b(uber|lyft|taxi|beck)\b/i, 'rideshare'],
    [/\b(parking|impark|green p|honk)\b/i, 'parking'],
    [/\b(netflix|spotify|disney|crave|apple\.com|icloud|youtube premium|prime video)\b/i, 'subs'],
    [/\b(movie|cineplex|concert|ticketmaster)\b/i, 'events'],
    [/\b(pharmacy|shoppers drug|rexall|drug mart)\b/i, 'pharmacy'],
    [/\b(gym|goodlife|fitness|yoga|climbing)\b/i, 'fitness'],
    [/\b(doctor|dentist|dental|clinic|physio|optometr)\b/i, 'doctor'],
    [/\b(hydro|enbridge|utilities|water bill)\b/i, 'utilities'],
    [/\b(rogers|bell|telus|fido|koodo|freedom mobile|virgin plus|internet)\b/i, 'phone'],
    [/\b(insurance|intact|aviva|td insurance)\b/i, 'insurance'],
    [/\b(rent|mortgage)\b/i, 'rent'],
    [/\b(airbnb|expedia|air canada|westjet|porter|hotel|booking\.com)\b/i, 'travel'],
    [/\b(petsmart|pet valu|vet|veterinary)\b/i, 'pets'],
    [/\b(salon|barber|spa|sephora)\b/i, 'personal'],
    [/\b(winners|h&m|hm|uniqlo|zara|old navy|gap)\b/i, 'clothes'],
    [/\b(best buy|apple store|memory express)\b/i, 'electronics'],
    [/\b(amazon|temu|shein|aliexpress)\b/i, 'online'],
    [/\b(fee|interest charge|nsf)\b/i, 'fees'],
    [/\b(lunch|dinner|breakfast|pizza|sushi|burger|restaurant|uber eats|doordash|skip ?the ?dishes|takeout|mcdonald'?s|subway|a&w|izakaya)\b/i, 'dining'],
    [/\b(grocer(y|ies)?|loblaws|costco|no frills|metro|sobeys|freshco|food basics|farm boy|walmart supercentre|market|safeway|whole foods|t&t)\b/i, 'groceries'],
    [/\b(gas|shell|esso|petro|presto|uber|lyft|taxi|bus|transit|parking|go transit|ttc)\b/i, 'transport'],
    [/\b(movie|cineplex|concert|ticketmaster|steam|game|bar|pub|drinks|netflix|spotify|disney|crave)\b/i, 'fun'],
    [/\b(pharmacy|shoppers drug|rexall|drug mart|doctor|dentist|clinic|gym|goodlife|fitness|physio)\b/i, 'health'],
    [/\b(rent|hydro|internet|rogers|bell|telus|fido|koodo|freedom mobile|insurance|enbridge|utilities|property)\b/i, 'home'],
    [/\b(amazon|winners|indigo|best buy|ikea|canadian tire|hm|h&m|uniqlo|shop|store)\b/i, 'shopping'],
    [/\b(payroll|salary|deposit from|e-?transfer received|refund)\b/i, 'income'],
    [/\b(transfer|e-?transfer|payment - thank you|credit card payment)\b/i, 'transfer']
  ];
  const guessCat = name => { const g = GUESS.find(([r]) => r.test(name || '')); return g ? g[1] : null; };
  // Plaid's personal_finance_category { primary, detailed } -> one of our categories.
  function plaidCat(pfc, name, amount) {
    const p = (pfc && pfc.primary) || '', d = (pfc && pfc.detailed) || '';
    if (/GROCERIES/.test(d)) return 'groceries';
    const DETAIL = { FOOD_AND_DRINK_COFFEE: 'coffee', FOOD_AND_DRINK_BEER_WINE_AND_LIQUOR: 'bars', TRANSPORTATION_GAS: 'gas', TRANSPORTATION_PUBLIC_TRANSIT: 'transit',
      TRANSPORTATION_TAXIS_AND_RIDE_SHARES: 'rideshare', TRANSPORTATION_PARKING: 'parking', TRANSPORTATION_TOLLS: 'transport', GENERAL_SERVICES_AUTOMOTIVE: 'carcare',
      RENT_AND_UTILITIES_RENT: 'rent', LOAN_PAYMENTS_MORTGAGE_PAYMENT: 'rent', RENT_AND_UTILITIES_GAS_AND_ELECTRICITY: 'utilities', RENT_AND_UTILITIES_WATER: 'utilities', RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT: 'utilities',
      RENT_AND_UTILITIES_TELEPHONE: 'phone', RENT_AND_UTILITIES_INTERNET_AND_CABLE: 'phone', GENERAL_SERVICES_INSURANCE: 'insurance',
      GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES: 'clothes', GENERAL_MERCHANDISE_ELECTRONICS: 'electronics', GENERAL_MERCHANDISE_ONLINE_MARKETPLACES: 'online',
      GENERAL_MERCHANDISE_PET_SUPPLIES: 'pets', GENERAL_MERCHANDISE_GIFTS_AND_NOVELTIES: 'gifts', GOVERNMENT_AND_NON_PROFIT_DONATIONS: 'gifts', GENERAL_SERVICES_EDUCATION: 'education',
      ENTERTAINMENT_TV_AND_MOVIES: 'subs', ENTERTAINMENT_MUSIC_AND_AUDIO: 'subs', ENTERTAINMENT_SPORTING_EVENTS_AMUSEMENT_PARKS_AND_MUSEUMS: 'events',
      MEDICAL_PHARMACIES_AND_SUPPLEMENTS: 'pharmacy', MEDICAL_DENTAL_CARE: 'doctor', MEDICAL_PRIMARY_CARE: 'doctor', MEDICAL_EYE_CARE: 'doctor', PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS: 'fitness',
      HOME_IMPROVEMENT_HARDWARE: 'household', HOME_IMPROVEMENT_FURNITURE: 'household', BANK_FEES_INTEREST_CHARGE: 'fees', LOAN_PAYMENTS_CREDIT_CARD_PAYMENT: 'transfer' };
    if (DETAIL[d]) return DETAIL[d];
    if (p === 'TRAVEL') return 'travel';
    if (p === 'PERSONAL_CARE') return 'personal';
    if (p === 'BANK_FEES') return 'fees';
    if (p === 'FOOD_AND_DRINK') return 'dining';
    if (p === 'TRANSPORTATION') return 'transport';
    if (p === 'RENT_AND_UTILITIES' || p === 'HOME_IMPROVEMENT' || p === 'LOAN_PAYMENTS' && !/CREDIT_CARD/.test(d)) return 'home';
    if (p === 'GENERAL_MERCHANDISE') return 'shopping';
    if (p === 'ENTERTAINMENT') return 'fun';
    if (p === 'MEDICAL') return 'health';
    if (p === 'INCOME') return 'income';
    if (p === 'TRANSFER_IN' || p === 'TRANSFER_OUT' || /CREDIT_CARD/.test(d)) return 'transfer';
    return guessCat(name) || (amount > 0 ? 'income' : 'shopping');
  }
  // The category you used last time for this name, so quick add and CSV imports remember.
  // idx (from lastCats) answers it for many names at once, like each row of a CSV file, without a pass over everything per row
  function lastCat(st, name, idx) {
    const k = norm(name); if (!k) return null;
    let best = null;
    if (idx) best = idx.get(k) || null;
    else for (const t of mine(st)) if (norm(t.m) === k && t.c !== 'transfer' && (!best || t.date > best.date)) best = t;
    return best && CAT_IDS.includes(best.c) ? best.c : null;
  }
  // The latest charge for each name; noteLast keeps it up to date as charges are added
  const noteLast = (idx, t) => { if (t.other || t.hidden || t.c === 'transfer') return; const k = norm(t.m), b = idx.get(k); if (!b || t.date > b.date) idx.set(k, t); };
  const lastCats = st => { const idx = new Map(); for (const t of mine(st)) noteLast(idx, t); return idx; };
  const pickCat = (st, name, fallback, idx) => ruleCat(st.rules, name) || fallback || lastCat(st, name, idx) || guessCat(name) || 'shopping';

  // ---------- transfers ----------
  // Money leaving one of your accounts and the same amount arriving in another within 4 days is a transfer
  // (paying your card, moving money to savings), so neither side counts as spending or income.
  // Charges you put in a category yourself are left alone. Returns how many pairs it found.
  function matchTransfers(st) {
    const own = new Set((st.accounts || []).filter(a => !a.other).map(a => a.id));
    // Money going out on a credit card is a purchase, never the sending side of a transfer: a $50 dinner on the card
    // and a friend's $50 arriving in chequing the same week are spending and money in, not one transfer.
    const card = new Set((st.accounts || []).filter(a => a.type === 'Credit card').map(a => a.id));
    const since = ymd(new Date(Date.now() - 150 * 864e5));
    const pool = mine(st).filter(t => own.has(t.acct) && !t.pair && !t.set && !t.split && !t.splitOf && t.date >= since && t.a !== 0);
    const ins = pool.filter(t => t.a > 0);
    let n = 0;
    for (const t of pool) {
      if (t.a >= 0 || t.pair || card.has(t.acct)) continue;
      const days = d => Math.abs(new Date(d + 'T12:00:00') - new Date(t.date + 'T12:00:00')) / 864e5;
      const u = ins.find(x => !x.pair && x.acct !== t.acct && Math.abs(x.a + t.a) < 0.005 && days(x.date) <= 4);
      if (!u) continue;
      t.pair = u.id; u.pair = t.id; t.c = 'transfer'; u.c = 'transfer'; n++;
    }
    return n;
  }

  // ---------- paydays and safe to spend ----------
  // Finds your pay from income that repeats, and when the next one should land.
  function payday(st, today) {
    const since = ymd(new Date(new Date(today + 'T12:00:00').getTime() - 100 * 864e5)), by = new Map();
    for (const t of mine(st)) if (t.c === 'income' && t.a >= 100 && t.date >= since && t.date <= today) { const k = norm(t.m); if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
    // Pay that repeats has landed on at least two different days: two deposits on one day (pay and a bonus) say nothing about when the next one comes
    const repeats = l => new Set(l.map(t => t.date)).size >= 2;
    let list = null; for (const l of by.values()) if (repeats(l) && (!list || l.reduce((s, t) => s + t.a, 0) > list.reduce((s, t) => s + t.a, 0))) list = l;
    if (!list) return null;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const dates = [...new Set(list.map(t => t.date))], amount = round2(list.reduce((s, t) => s + t.a, 0) / list.length);
    const doms = [...new Set(dates.map(dayOf))].sort((a, b) => a - b), clusters = [];
    // Pay on the 30th one month and the 1st the next (weekends, short months) is the same payday.
    const near = (x, d) => Math.min(Math.abs(x - d), 31 - Math.abs(x - d)) <= 3;
    for (const d of doms) { const c = clusters.find(x => near(x, d)); if (!c) clusters.push(d); }
    const add = (d, n) => ymd(new Date(new Date(d + 'T12:00:00').getTime() + n * 864e5));
    // Every 1 or 2 weeks can look like twice a month over a few months, so check the gaps first.
    const gaps0 = []; for (let i = 1; i < dates.length; i++) gaps0.push(Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 864e5));
    const weekly = dates.length >= 3 && gaps0.every(g => g === gaps0[0] && (g === 7 || g === 14));
    let next, every;
    if (!weekly && clusters.length <= 2 && dates.length >= 2 && (clusters.length === 1 ? monthsBetween(ymOf(dates[0]), ymOf(dates[dates.length - 1])) >= 1 : true)) {
      every = clusters.length === 2 ? 'twice a month' : 'monthly';
      for (let i = 1; i <= 62 && !next; i++) { const d = add(today, i); if (clusters.some(c => Math.min(c, daysIn(ymOf(d))) === dayOf(d))) next = d; }
    } else {
      const gaps = []; for (let i = 1; i < dates.length; i++) gaps.push(Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 864e5));
      gaps.sort((a, b) => a - b); const g = Math.max(7, gaps[Math.floor(gaps.length / 2)]);
      every = g === 14 ? 'every 2 weeks' : g === 7 ? 'every week' : `every ${g} days`;
      next = dates[dates.length - 1]; while (next <= today) next = add(next, g);
    }
    return { name: baseName(list[list.length - 1].m), amount, every, next, days: Math.round((new Date(next + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5) };
  }
  // What's free until the next payday: money in chequing, minus what you owe on cards, minus bills due before then.
  function safeToSpend(st, today) {
    const p = payday(st, today); if (!p) return null;
    // A disconnected bank's balance is only what it was the day it was disconnected, so it isn't counted here
    const own = (st.accounts || []).filter(a => !a.other && !a.csv && !a.disconnected);
    const cash = round2(own.filter(a => a.type === 'Chequing').reduce((s, a) => s + inHome(st, a), 0));
    const cards = round2(own.filter(a => a.type === 'Credit card').reduce((s, a) => s + Math.min(0, inHome(st, a)), 0));
    const due = upcoming(st, today).filter(b => !b.late && b.due >= today && b.due < p.next && !(b.paid && ymOf(b.due) === ymOf(today)));
    const billsTotal = round2(due.reduce((s, b) => s + b.a, 0));
    return { amount: round2(cash + cards - billsTotal), cash, cards, bills: due, billsTotal, payday: p, perDay: round2(Math.max(0, cash + cards - billsTotal) / Math.max(1, p.days)) };
  }

  // "coffee 4.50", "$32 farmers market", "lunch 14,20" -> { amount, name, cat }
  function parseQuick(text) {
    text = String(text || '').trim();
    // "1,200" and "1,200.50" are thousands; "14,20" is a decimal comma.
    const m = text.match(/\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?![\d,.]*\d)/);
    if (!m) return { amount: null, name: text, cat: guessCat(text) };
    const amount = round2(parseFloat(/,\d{3}/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.')));
    let name = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    name = name ? name[0].toUpperCase() + name.slice(1) : 'Cash purchase';
    return { amount, name, cat: guessCat(name) };
  }

  // ---------- CSV import ----------
  function csvRows(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = String(text || '').replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean));
  }
  function toDate(s) {
    s = String(s || '').trim();
    // Only a day that really is one: "2026-02-30" or a 13th month isn't a date, rather than a row no month ever shows
    const day = (y, mo, d) => { y = +y; mo = +mo; d = +d; return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(`${y}-${pad(mo)}`) ? `${y}-${pad(mo)}-${pad(d)}` : null; };
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return day(m[1], m[2], m[3]);
    // MM/DD/YYYY, as most Canadian bank exports use. DD/MM/YYYY when the first number can't be a month (25/12/2026).
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s|$)/); if (m) return +m[1] > 12 ? day(m[3], m[2], m[1]) : day(m[3], m[1], m[2]);
    if (!/[a-z]{3}/i.test(s)) return null;   // past here only dates with a month name ("Nov 5, 2026"): "5" or "45231" isn't one
    const d = new Date(s); return isNaN(d) || d.getFullYear() < 1900 || d.getFullYear() > 2200 ? null : ymd(d);
  }
  // Amounts of a billion or more aren't money anyone imports ("1e999" would even be Infinity, then null once saved)
  const toNum = s => { s = String(s || '').replace(/[$\s]/g, ''); if (!s) return null; const neg = /^\(.*\)$/.test(s) || /-$/.test(s); s = s.replace(/[()]/g, '').replace(/-$/, '').replace(/,/g, ''); const n = parseFloat(s); return !Number.isFinite(n) || Math.abs(n) >= 1e9 ? null : (neg ? -n : n); };
  // Understands: date,description,amount   or   a header row with Date / Description / Amount, or Debit + Credit columns.
  function parseCsv(text) {
    const rows = csvRows(text); if (!rows.length) return [];
    const head = rows[0].map(h => h.toLowerCase());
    let iDate = head.findIndex(h => /date/.test(h)), iDesc = head.findIndex(h => /desc|payee|merchant|name|details|memo/.test(h)),
      iAmt = head.findIndex(h => /^amount|amount$|^cad/.test(h)), iDeb = head.findIndex(h => /debit|withdraw/.test(h)), iCred = head.findIndex(h => /credit|deposit/.test(h));
    let body = rows;
    if (iDate >= 0 && (iAmt >= 0 || iDeb >= 0)) body = rows.slice(1);
    else { iDate = 0; iDesc = 1; iAmt = -1; iDeb = -1; iCred = -1; }
    const out = [];
    for (const r of body) {
      const date = toDate(r[iDate]); if (!date) continue;
      let a;
      if (iAmt >= 0) a = toNum(r[iAmt]);
      else if (iDeb >= 0) { const d = toNum(r[iDeb]), c = toNum(r[iCred]); a = c ? Math.abs(c) : d ? -Math.abs(d) : null; }
      else a = toNum(r[r.length - 1]);
      if (a === null) continue;
      const m = (iDesc >= 0 ? r[iDesc] : r.slice(1, -1).join(', ')) || 'Imported';
      out.push({ date, m: m.slice(0, 80), a: round2(a) });
    }
    return out;
  }

  // ---------- bills and subscriptions ----------
  // A bill is a charge from the same place, in at least two different months out of the last four,
  // on about the same day (within 5 days) and for about the same amount (within 25%).
  const SUBS = /\b(netflix|spotify|disney|crave|prime|apple|google|youtube|icloud|xbox|playstation|patreon|audible|gym|goodlife|fitness|adobe|dropbox|chatgpt|claude)\b/i;
  // Names that are a subscription from the very first charge (not "Apple Store" or a gym's one-off fee)
  const EARLY = /\b(netflix|spotify|disney\+?|disney plus|crave|youtube premium|youtube tv|icloud|apple\.com\/bill|patreon|audible|adobe|dropbox|chatgpt|openai|claude\.ai|anthropic|prime video|amazon prime|paramount|xbox game pass|playstation plus|nintendo online)\b/i;
  function bills(st, today) {
    const since = ymd(new Date(new Date(today + 'T12:00:00').getTime() - 125 * 864e5));
    const by = new Map();
    for (const t of mine(st)) {
      if (t.a >= 0 || t.date < since || NOT_SPENDING.includes(t.c) || t.manual) continue;
      const k = norm(t.m); if (!k) continue;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(t);
    }
    const out = [], hide = new Set((st.hiddenBills || []).map(x => String(x).toLowerCase()));
    for (const [k, list] of by) {
      if (hide.has(k)) continue;
      const months = new Map();
      for (const t of list) { const ym = ymOf(t.date); if (!months.has(ym)) months.set(ym, t); }
      if (months.size < 2) continue;
      const ts = [...months.values()].sort((a, b) => a.date.localeCompare(b.date));
      const last = ts[ts.length - 1], amts = ts.map(t => -t.a);
      let days = ts.map(t => dayOf(t.date));
      const avg = amts.reduce((s, a) => s + a, 0) / amts.length;
      if (amts.some(a => Math.abs(a - avg) > avg * 0.25)) continue;
      // Rent on the 31st one month and the 1st the next (weekends, short months) is still about the same day
      if (Math.max(...days) - Math.min(...days) > 5) days = days.map(x => x <= 5 ? x + 31 : x);
      if (Math.max(...days) - Math.min(...days) > 5) continue;
      if (monthsBetween(ymOf(last.date), ymOf(today)) > 1) continue;   // stopped
      const varies = amts.some(a => Math.abs(a - amts[0]) > 0.009);
      const d = Math.round(days.reduce((s, x) => s + x, 0) / days.length);
      out.push({ m: baseName(last.m), key: k, n: baseName(last.m), a: round2(varies ? avg : -last.a), d: d > 31 ? d - 31 : d, acct: last.acct, c: last.c, varies, sub: SUBS.test(last.m) });
    }
    // A known subscription (Netflix, Spotify...) shows up from its first charge in the last 35 days.
    const have = new Set(out.map(b => b.key)), soon = ymd(new Date(new Date(today + 'T12:00:00').getTime() - 35 * 864e5));
    for (const [k, list] of by) {
      if (have.has(k) || hide.has(k)) continue;
      const t = list.filter(x => x.date >= soon && EARLY.test(x.m) && -x.a < 100).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (!t || list.some(x => x !== t && ymOf(x.date) === ymOf(t.date))) continue;   // twice in one month isn't a monthly subscription
      out.push({ m: baseName(t.m), key: k, n: baseName(t.m), a: round2(-t.a), d: dayOf(t.date), acct: t.acct, c: t.c, varies: false, sub: true, early: true }); have.add(k);
    }
    // Bills your bank (Plaid) found that Budget it hasn't spotted yet
    for (const p of st.plaidBills || []) {
      const k = norm(p.n); if (!k || have.has(k) || hide.has(k) || (st.myBills || []).some(b => norm(b.n) === k)) continue;
      out.push({ m: p.n, key: k, n: p.n, a: round2(p.a), d: p.d, acct: p.acct || null, c: p.c || 'home', varies: !!p.varies, sub: SUBS.test(p.n), bank: true, every: p.every === 'year' ? 'year' : 'month', month: p.month || null }); have.add(k);
    }
    for (const b of st.myBills || []) out.push({ m: b.n, key: 'my:' + b.id, id: b.id, n: b.n, a: b.a, d: b.d, acct: b.acct || null, c: b.c || 'home', varies: false, sub: !!b.sub, mine: true, every: b.every || 'month', month: b.month || null });
    return out.sort((a, b) => a.d - b.d);
  }
  // Has this bill been charged in month ym?
  // idx (paidIndex): every name and month with a charge, made once when checking many bills
  const paidIndex = st => { const idx = new Set(); for (const t of mine(st)) if (t.a < 0) idx.add(norm(t.m) + '|' + ymOf(t.date)); return idx; };
  const paidIn = (st, b, ym, idx) => idx ? idx.has((b.mine ? norm(b.n) : b.key) + '|' + ym)
    : mine(st).some(t => norm(t.m) === (b.mine ? norm(b.n) : b.key) && ymOf(t.date) === ym && t.a < 0);
  const billPaid = (st, b, ym) => paidIn(st, b, ym);
  function upcoming(st, today) {
    const ym = ymOf(today), d = dayOf(today), dim = daysIn(ym);
    const T = new Date(today + 'T12:00:00');
    let idx = null; const isPaid = (b, ym) => paidIn(st, b, ym, idx = idx || paidIndex(st));
    return bills(st, today).map(b => {
      if (b.every === 'year') {   // a yearly bill you added: due once a year, in its month
        const mo = +b.month || 1;
        let y = T.getFullYear(), due = `${y}-${pad(mo)}-${pad(Math.min(b.d, daysIn(`${y}-${pad(mo)}`)))}`;
        const paid = ymOf(due) === ym && isPaid(b, ym);
        if (due < today || paid) { y++; due = `${y}-${pad(mo)}-${pad(Math.min(b.d, daysIn(`${y}-${pad(mo)}`)))}`; }
        return { ...b, paid, days: Math.round((new Date(due + 'T12:00:00') - T) / 864e5), late: false, due };
      }
      const paid = isPaid(b, ym), day = Math.min(b.d, dim);
      const days = paid ? dim - d + Math.min(b.d, daysIn(nextYm(ym))) : day - d;
      return { ...b, paid, days, late: !paid && days < 0, due: paid ? `${nextYm(ym)}-${pad(Math.min(b.d, daysIn(nextYm(ym))))}` : `${ym}-${pad(day)}` };
    }).sort((a, b) => a.days - b.days);
  }
  // The bills due on one day (tomorrow, for the evening reminder). One already charged this month is due again next
  // month: rent paid on the 1st is due on the 1st after, the day after the 31st.
  const dueOn = (st, today, day) => upcoming(st, today).filter(b => b.due === day);
  // How many days ahead the bill reminder comes: 1 (the evening before, the default), 2, 3 or 7.
  const REMIND_DAYS = [1, 2, 3, 7];
  const remindDays = st => REMIND_DAYS.includes(st.billDays) ? st.billDays : 1;
  // The reminders to send this evening: bills due `remindDays` from today, plus the evening before as a last nudge.
  // [{ b, days }] with each bill once.
  function billNudges(st, today) {
    const ahead = remindDays(st), out = [], seen = new Set();
    const day = n => ymd(new Date(new Date(today + 'T12:00:00').getTime() + n * 864e5));
    for (const n of ahead > 1 ? [ahead, 1] : [1]) for (const b of dueOn(st, today, day(n))) if (!b.paid && !seen.has(b.key)) { seen.add(b.key); out.push({ b, days: n }); }
    return out;
  }

  // ---------- goals ----------
  // How much to put away each month to finish by the goal's month (at least one month away).
  // A goal can follow a savings account: then what's saved is that account's balance.
  function goalSaved(st, g) {
    const a = g.acct && (st.accounts || []).find(x => x.id === g.acct);
    return a ? round2(Math.max(0, inHome(st, a))) : g.saved;
  }
  function goalMonthly(g, today, st) {
    const saved = st ? goalSaved(st, g) : g.saved;
    if (saved >= g.target) return 0;
    const months = Math.max(1, monthsBetween(ymOf(today), g.by || nextYm(ymOf(today))));
    return round2((g.target - saved) / months);
  }

  // ---------- tags ----------
  // "#japan" style tags across categories, with their totals. Newest first.
  function tagTotals(st) {
    const m = new Map();
    for (const t of mine(st)) for (const tag of t.tags || []) {
      const x = m.get(tag) || { tag, spent: 0, count: 0, from: t.date, to: t.date };
      if (t.a < 0 && t.c !== 'transfer') x.spent = round2(x.spent - t.a);
      x.count++; if (t.date < x.from) x.from = t.date; if (t.date > x.to) x.to = t.date; m.set(tag, x);
    }
    return [...m.values()].sort((a, b) => b.to.localeCompare(a.to));
  }

  // ---------- this week ----------
  // Everyday spending in the last 7 days, and in a usual week (the 8 weeks before).
  function week(st, today) {
    const T = new Date(today + 'T12:00:00').getTime(), back = n => ymd(new Date(T - n * 864e5));
    const every = (from, to) => round2(mine(st).filter(t => t.date > from && t.date <= to && t.a < 0 && everyday(t.c)).reduce((s, t) => s - t.a, 0));
    const spentNow = every(back(7), today), first = mine(st).reduce((m, t) => t.date < m ? t.date : m, today);
    const weeks = Math.min(8, Math.floor((T - new Date(first + 'T12:00:00').getTime()) / (7 * 864e5)) - 1);
    const usual = weeks > 0 ? round2(every(back(7 * (weeks + 1)), back(7)) / weeks) : null;
    return { spent: spentNow, usual };
  }

  // ---------- things worth a heads-up ----------
  // Big or unusual charges, new subscriptions, price increases and a low chequing balance before bills.
  // Each has a key, so it's only shown (and sent to the phone) once, and can be dismissed.
  function alerts(st, today) {
    const out = [], T = new Date(today + 'T12:00:00').getTime(), back = n => ymd(new Date(T - n * 864e5)), list = mine(st), seen = new Set(st.dismissed || []);
    const fmt = v => '$' + Math.abs(v).toFixed(2);
    const byName = new Map();   // every charge by name, once, instead of a pass over everything for each one
    for (const x of list) if (x.a < 0) { const k = norm(x.m); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(x); }
    for (const t of list) {
      if (t.a >= 0 || t.date < back(3) || !everyday(t.c) || t.manual) continue;
      const k = norm(t.m), before = (byName.get(k) || []).filter(x => x !== t && x.date < t.date).map(x => -x.a).sort((a, b) => a - b);
      const usual = before.length >= 2 ? before[Math.floor(before.length / 2)] : null;
      if (-t.a >= 150 && (usual ? -t.a > usual * 3 : -t.a >= 400)) out.push({ key: 'big:' + t.id, kind: 'big', id: t.id, title: `${fmt(t.a)} at ${baseName(t.m)}`, body: usual ? `About ${Math.round(-t.a / usual)} times what it usually is. Was this you?` : 'A bigger charge than usual. Was this you?' });
    }
    for (const b of bills(st, today)) {
      if (b.mine) continue;
      const ts = (byName.get(b.key) || []).slice().sort((x, y) => x.date.localeCompare(y.date));
      if (b.sub && ts.length && ts[0].date >= back(45)) out.push({ key: 'newsub:' + b.key, kind: 'newsub', title: `New subscription: ${b.n}`, body: `${fmt(b.a)} a month, about ${fmt(b.a * 12)} a year.` });
      if (b.sub && ts.length >= 2) { const a = -ts[ts.length - 1].a, p = -ts[ts.length - 2].a;
        if (a - p >= 0.5 && a > p * 1.03 && ts[ts.length - 1].date >= back(35)) out.push({ key: `up:${b.key}:${ts[ts.length - 1].date}`, kind: 'priceup', title: `${b.n} went up ${fmt(a - p)}`, body: `It's ${fmt(a)} now, was ${fmt(p)}. That's ${fmt((a - p) * 12)} more a year.` }); }
    }
    const chq = (st.accounts || []).filter(a => !a.other && a.type === 'Chequing' && !a.csv && !a.disconnected);
    if (chq.length) {
      const bal = chq.reduce((s, a) => s + inHome(st, a), 0), ids = new Set(chq.map(a => a.id));
      const soon = upcoming(st, today).filter(b => !b.paid && !b.late && b.days <= 7 && (!b.acct || ids.has(b.acct))).reduce((s, b) => s + b.a, 0);
      if (bal - soon < 100) out.push({ key: 'low:' + ymOf(today) + ':' + Math.floor(dayOf(today) / 7), kind: 'low', title: 'Chequing is running low', body: `${fmt(bal)} in chequing and ${fmt(soon)} of bills due this week.` });
    }
    return out.filter(a => !seen.has(a.key));
  }

  // ---------- export ----------
  function toCsv(st) {
    const q = v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    // Text that starts like a formula (= + - @, a tab or a return) gets a ' in front, so a spreadsheet shows it
    // instead of running it. Amounts are numbers and stay as they are.
    const w = v => { v = String(v ?? ''); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; };
    const acc = id => ((st.accounts || []).find(a => a.id === id) || { name: id === 'cash' ? 'Cash' : id }).name;
    const rows = mine(st).concat((st.txns || []).filter(t => t.hidden && !t.other)).sort((a, b) => a.date.localeCompare(b.date));
    return ['Date,Description,Amount,Category,Account,Note,Tags,Counted'].concat(rows.map(t => [t.date, w(t.m), t.a.toFixed(2), w(catName(t.c)), w(acc(t.acct)), w(t.note || ''), w((t.tags || []).join(' ')), t.hidden ? 'no' : 'yes'].map(q).join(','))).join('\n') + '\n';
  }

  // Top places money went this month, leaving out home & bills and transfers.
  function topMerchants(st, ym, n = 3) {
    const m = new Map();
    for (const t of mine(st)) {
      if (ymOf(t.date) !== ym || t.a >= 0 || !everyday(t.c)) continue;
      const k = baseName(t.m), x = m.get(k) || { name: k, total: 0, count: 0, cat: t.c };
      x.total = round2(x.total - t.a); x.count++; m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.total - a.total).slice(0, n);
  }

  // ---------- net worth over time ----------
  // Your own accounts only (not ones shared with you). Loans and cards count as negative.
  const worth = st => round2((st.accounts || []).filter(a => !a.other).reduce((s, a) => s + inHome(st, a), 0));
  // Keeps one number per month (the latest seen that month), for the last 36 months. Returns true if it changed.
  function noteWorth(st, today) {
    if (!(st.accounts || []).some(a => !a.other)) return false;
    const ym = ymOf(today), v = worth(st), h = st.worthHist = st.worthHist || {};
    if (h[ym] === v) return false;
    h[ym] = v;
    for (const k of Object.keys(h).sort().slice(0, -36)) delete h[k];
    return true;
  }
  // Oldest first: [{ ym, v }]
  const worthSeries = st => Object.entries(st.worthHist || {}).sort((a, b) => a[0].localeCompare(b[0])).map(([ym, v]) => ({ ym, v }));

  // ---------- investments ----------
  // An investment account's holdings: [{ id, sym, name, qty, price, cost }] where cost is what you paid in total (if known).
  // Returns each with its value and gain, plus totals. Gain is only counted for holdings that have a cost.
  function holdings(acct) {
    const list = ((acct && acct.holdings) || []).map(h => {
      const value = round2((+h.qty || 0) * (+h.price || 0)), cost = h.cost > 0 ? round2(h.cost) : null;
      return { ...h, value, cost, gain: cost === null ? null : round2(value - cost), pct: cost ? Math.round((value - cost) / cost * 1000) / 10 : null };
    }).sort((a, b) => b.value - a.value);
    const value = round2(list.reduce((s, h) => s + h.value, 0)), withCost = list.filter(h => h.cost !== null);
    const cost = round2(withCost.reduce((s, h) => s + h.cost, 0)), gain = withCost.length ? round2(withCost.reduce((s, h) => s + h.gain, 0)) : null;
    return { list, value, cost: withCost.length ? cost : null, gain, pct: withCost.length && cost ? Math.round(gain / cost * 1000) / 10 : null };
  }
  // Plaid's /transactions/recurring/get -> bills: active money going out, monthly or yearly.
  function plaidBills(r) {
    const every = { MONTHLY: 'month', ANNUALLY: 'year' };
    return (r.outflow_streams || []).filter(x => x.is_active !== false && every[x.frequency] && x.status !== 'TOMBSTONED').map(x => {
      const when = x.predicted_next_date || x.last_date || '', amt = Math.abs((x.average_amount && x.average_amount.amount) ?? (x.last_amount && x.last_amount.amount) ?? 0);
      const n = String(x.merchant_name || x.description || 'Bill').slice(0, 60);
      return { id: x.stream_id, n, a: round2(amt), d: dayOf(when) || 1, every: every[x.frequency], month: every[x.frequency] === 'year' ? +when.slice(5, 7) || 1 : null,
        acct: x.account_id ? 'p_' + x.account_id : null, c: plaidCat(x.personal_finance_category, n, -amt), varies: !!(x.last_amount && x.average_amount && Math.abs(x.last_amount.amount - x.average_amount.amount) > 0.01) };
    }).filter(b => b.a > 0);
  }
  // Plaid's /investments/holdings/get for one account -> our holdings
  function plaidHoldings(r, accountId) {
    const sec = new Map((r.securities || []).map(s => [s.security_id, s]));
    return (r.holdings || []).filter(h => h.account_id === accountId && (+h.quantity || 0) !== 0).map(h => {
      const s = sec.get(h.security_id) || {}, qty = +h.quantity || 0;
      const price = h.institution_price != null ? +h.institution_price : qty ? (+h.institution_value || 0) / qty : 0;
      return { id: 'p_' + h.security_id, sym: String(s.ticker_symbol || '').slice(0, 12), name: String(s.name || s.ticker_symbol || 'Holding').slice(0, 60),
        qty: Math.round(qty * 1e6) / 1e6, price: Math.round(price * 1e4) / 1e4, cost: h.cost_basis > 0 ? round2(h.cost_basis) : undefined, kind: s.type || '' };
    });
  }

  // ---------- paying off a card or loan ----------
  // owe: what you owe (positive), apr: yearly interest in %, pay: what you pay each month.
  // Returns { months, interest, total } or { never: true } when the payment doesn't cover the interest.
  function payoff(owe, apr, pay) {
    owe = Math.abs(+owe || 0); apr = Math.max(0, +apr || 0); pay = +pay || 0;
    if (!owe) return { months: 0, interest: 0, total: 0 };
    const r = apr / 100 / 12;
    if (pay <= owe * r + 0.005) return { never: true, minimum: round2(owe * r + 1) };
    let b = owe, months = 0, interest = 0;
    while (b > 0.005 && months < 600) { const i = b * r; interest += i; b = b + i - pay; months++; }
    return { months, interest: round2(interest), total: round2(owe + interest) };
  }
  // The monthly payment that clears it in n months.
  function payFor(owe, apr, n) {
    owe = Math.abs(+owe || 0); const r = Math.max(0, +apr || 0) / 100 / 12; n = Math.max(1, Math.round(n));
    // Rounded up to the cent, so the last payment doesn't leave a few cents for one more month.
    return Math.ceil((r ? owe * r / (1 - Math.pow(1 + r, -n)) : owe / n) * 100 - 1e-6) / 100;
  }

  // ---------- year in review ----------
  // One year (or the year so far): money in and out, by category, the top places, the biggest month and subscriptions.
  function yearReview(st, year, today) {
    year = String(year); const list = mine(st).filter(t => t.date.slice(0, 4) === year && t.date <= today);
    const out = list.filter(t => t.a < 0 && t.c !== 'transfer'), byCat = {}, byMonth = {}, byPlace = new Map();
    let spentAll = 0, earned = 0;
    for (const t of list) if (t.c === 'income') earned += t.a;
    for (const t of out) {
      spentAll -= t.a; byCat[t.c] = (byCat[t.c] || 0) - t.a; byMonth[ymOf(t.date)] = (byMonth[ymOf(t.date)] || 0) - t.a;
      if (!isHome(t.c) && t.c !== 'income') { const k = baseName(t.m), x = byPlace.get(k) || { name: k, total: 0, count: 0, cat: t.c }; x.total -= t.a; x.count++; byPlace.set(k, x); }
    }
    const cats = Object.entries(byCat).map(([c, v]) => ({ cat: c, name: catName(c), spent: round2(v) })).sort((a, b) => b.spent - a.spent);
    const months = Object.entries(byMonth).map(([ym, v]) => ({ ym, spent: round2(v) })).sort((a, b) => a.ym.localeCompare(b.ym));
    const big = months.reduce((m, x) => !m || x.spent > m.spent ? x : m, null), small = months.reduce((m, x) => !m || x.spent < m.spent ? x : m, null);
    const places = [...byPlace.values()].map(x => ({ ...x, total: round2(x.total) })).sort((a, b) => b.total - a.total).slice(0, 5);
    const subs = bills(st, today).filter(b => b.sub), subsYear = round2(subs.reduce((s, b) => s + b.a * (b.every === 'year' ? 1 : 12), 0));
    const busiest = [...byPlace.values()].sort((a, b) => b.count - a.count)[0] || null;
    earned = round2(earned); spentAll = round2(spentAll);
    return { year, earned, spent: spentAll, kept: round2(earned - spentAll), rate: earned > 0 ? Math.round((earned - spentAll) / earned * 100) : null,
      cats, months, big, small: months.length > 1 ? small : null, places, busiest: busiest && busiest.count >= 3 ? { name: busiest.name, count: busiest.count } : null,
      subs: subs.length, subsYear, count: out.length };
  }

  // A transaction in another currency, turned into home money at today's rate. Keeps what it really was in orig.
  // With no rate yet it counts 1 to 1 and is marked norate, so setting the rate later fixes it.
  function convertTxn(st, t, cur) {
    if (!cur || cur === homeCur(st)) return t;
    const r = rate(st, cur);
    t.orig = { a: t.a, cur }; t.a = round2(t.a * (r || 1));
    if (r === null) t.norate = true; else delete t.norate;
    return t;
  }
  // Put a transaction back in the money it was in, then into home money for its account's currency
  function reconvert(st, t, cur) {
    if (t.orig) { t.a = t.orig.a; delete t.orig; delete t.norate; }
    return convertTxn(st, t, cur);
  }
  const api = { parentOf, topOf, kids, groupOf, counted, isHome, everyday, CURRENCIES, homeCur, rate, inHome, missingRates, convertTxn, reconvert, plaidBills, holdings, plaidHoldings, worth, noteWorth, worthSeries, payoff, payFor, yearReview, useCats, lastCat, lastCats, noteLast, matchTransfers, payday, safeToSpend, goalSaved, tagTotals, week, alerts, toCsv, ruleName, CATS, CAT_IDS, NOT_SPENDING, catName, round2, ymd, ymOf, ymNow, prevYm, nextYm, daysIn, dayOf, monthsBetween,
    mine, spent, spentBy, limit, budgeted, totals, perDay, moneyOut, moneyIn, budgetState, budgetStatus,
    baseName, norm, ruleCat, guessCat, plaidCat, pickCat, parseQuick, csvRows, parseCsv, toDate, bills, billPaid, upcoming, dueOn, REMIND_DAYS, remindDays, billNudges, goalMonthly, topMerchants };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Budget = api;
})(typeof window !== 'undefined' ? window : this);
