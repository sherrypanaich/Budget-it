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
  // Categories where a charge that comes every month is a bill (rent, phone, a gym, a course, a card fee)
  const BILLISH = id => !id || !BASE.some(c => c.id === id) || ['home', 'fees', 'education'].includes(topOf(id)) || ['subs', 'fitness', 'insurance', 'carcare'].includes(id);
  const everyday = id => !isHome(id) && !NOT_SPENDING.includes(id);
  // Not everyday spending: kept out of budgets' "left to spend", the per-day amount and the chart.
  const NOT_SPENDING = ['income', 'transfer'];
  const catName = id => (CATS.find(c => c.id === id) || { name: 'Other' }).name;
  // A charge counts unless it's someone else's (shared with you) or you hid it.
  const round2 = n => Math.round(n * 100) / 100;
  const pad = n => String(n).padStart(2, '0');
  // The day of the month a monthly bill is due in ym: its day (the 31st in a short month is its last day), or, for a
  // bill set to the end of the month (end 0 = the last day, 1 = the day before, like rent due on the 30th of a
  // 31-day month and the 27th of February), counted back from the month's last day.
  const billDom = (b, ym) => b.end != null ? daysIn(ym) - b.end : Math.min(b.d, daysIn(ym));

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
    // The month the budget started has nothing to roll over: last month had no budget (see setBudget in ops.js)
    const since = (st.budgetSince || {})[cat]; if (since && prevYm(ym) < since) return b;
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
    const end = `${ym}-${pad(daysIn(ym))}`;   // a weekly or every-2-weeks bill can still come more than once
    // A bill a day or two late is still to come, as in safe to spend, and so are a weekly one's later days this month.
    // (A swim class a day late dropped all of December's classes: "about $5.75 a day" read $11.22 for three days.)
    const later = upcoming(st, today).filter(b => (!b.paid || GAP[b.every]) && (ids.includes(b.c) || ids.includes(parentOf(b.c))))
      .reduce((s, b) => s + b.a * ((b.late && b.days >= -3 ? 1 : 0) + (GAP[b.every] ? dueDays(b, b.late ? addDays(b.due, 1) : b.due, end).length : ymOf(b.late ? b.next || '' : b.due) === ym ? 1 : 0)), 0);
    return round2(Math.max(0, free - later) / left);
  }
  // What went out in a month, with money that came back taken off: a $900 purchase that was returned is $0 out, the
  // same as its category shows. (It used to stay $900 here.) Transfers are left out, and pay that was taken back is
  // less money in, not money out.
  const isSpending = t => t.c !== 'transfer' && t.c !== 'income';
  // Money in a sentence, as the screens write it: "$1,250.00" (answers and notices used to say "$1250.00")
  const dollars = v => (v < 0 ? '-' : '') + '$' + Math.abs(+v || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const moneyOut = (st, ym) => Math.max(0, round2(-mine(st).filter(t => ymOf(t.date) === ym && isSpending(t)).reduce((s, t) => s + t.a, 0)));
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
  // ---- Names as people say them --------------------------------------------------------------------------------
  // A bank writes "NETFLIX.COM 866-579-7172 ON" or "JANE DOE -40213"; people say "Netflix" and "Jane Doe".
  // nice() is for showing only: what is stored, matched and searched stays the bank's own text.
  // (The same block is in Budget it's budget.js and Drive it's drive.js. Change one, copy it to the other.)
  const NICE_UP = new Set(['TD', 'RBC', 'BMO', 'CIBC', 'LCBO', 'IKEA', 'ATM', 'KFC', 'UPS', 'CAA', 'TTC', 'ETR', 'CRA', 'HST', 'GST', 'NSF', 'IGA', 'BBQ', 'TV', 'USA', 'US', 'UK', 'DQ', 'BC', 'GO', 'PC', 'CN', 'CP', 'BP', 'DHL', 'EQ', 'CPP', 'EI', 'GM', 'BMW', 'VW', 'YMCA', 'TFSA', 'RRSP', 'FHSA', 'RESP', 'GIC', 'USD', 'CAD', 'II', 'III', 'A&W', 'H&M', 'M&M', 'HSBC', 'ING', 'MTO', 'OLG', 'UHAUL', 'AMC', 'CAA', 'EV', 'ID']);
  const NICE_SMALL = new Set(['of', 'and', 'the', 'de', 'du', 'la', 'le', 'at', 'for', 'in', 'on', 'to', 'a', 'by']);
  const NICE_PROV = 'ON|QC|BC|AB|MB|SK|NS|NB|NL|PE|PEI|YT|NT|NU';
  const NICE_CITY = 'toronto|brampton|mississauga|etobicoke|scarborough|north york|vaughan|markham|oakville|burlington|hamilton|ottawa|belleville|kingston|london|windsor|kitchener|waterloo|guelph|oshawa|whitby|ajax|pickering|barrie|trenton|quinte west|caledon|milton|georgetown|richmond hill|newmarket|montreal|vancouver|calgary|edmonton|winnipeg|halifax|cambridge|peterborough|cobourg|napanee|woodbridge|concord|thornhill|bolton|orangeville|niagara falls|st catharines|picton|brighton|stirling|tweed|madoc|deseronto';
  const NICE_BRANDS = [[/\bUBER\s*\*?\s*EATS\b/i, 'Uber Eats'], [/\bUBER\b/i, 'Uber'], [/\bLYFT\b/i, 'Lyft'], [/\bPRIME VIDEO\b/i, 'Prime Video'], [/\bAMZN\b|\bAMAZON\b/i, 'Amazon'],
    [/\bREAL (CDN|CANADIAN) SUPERSTORE\b|\bRCSS\b/i, 'Real Canadian Superstore'], [/\bNO ?FRILLS\b/i, 'No Frills'], [/\bCOSTCO GAS\b/i, 'Costco Gas'], [/\bCOSTCO\b/i, 'Costco'], [/\bWAL-?MART\b/i, 'Walmart'],
    [/\bCDN TIRE\b|\bCANADIAN TIRE\b/i, 'Canadian Tire'], [/\bMAPLEBEAR\b|\bINSTACART\b/i, 'Instacart'], [/\bAIR CAN(ADA)?\b/i, 'Air Canada'], [/\bMCDONALD'?S?\b/i, 'McDonald’s'], [/\bDOORDASH\b/i, 'DoorDash'],
    [/\bSKIP ?THE ?DISHES\b/i, 'SkipTheDishes'], [/\bDISNEY ?(PLUS|\+)/i, 'Disney+'], [/\bAPPLE\.COM\/BILL\b/i, 'Apple'], [/\bLCBO\b/i, 'LCBO'], [/\b407 ?ETR\b/i, '407 ETR'], [/\bYOUTUBE\b/i, 'YouTube'], [/\bPLAYSTATION\b/i, 'PlayStation'],
    [/\bPETRO-?CANADA\b/i, 'Petro-Canada'], [/\bGOODLIFE\b/i, 'GoodLife Fitness'], [/\bSHOPPERS ?DRUG ?MART\b/i, 'Shoppers Drug Mart'], [/\bTIM HORTONS?\b/i, 'Tim Hortons']];
  const niceShouts = s => { const l = s.replace(/[^A-Za-z]/g, ''); return l.length >= 4 && l.replace(/[^A-Z]/g, '').length / l.length > 0.7; };
  const niceWord = (w, first) => {
    const bare = w.replace(/[^A-Za-z&]/g, ''), up = bare.toUpperCase();
    if (NICE_UP.has(up) || /^([A-Z]\.){2,}$/.test(w)) return w.toUpperCase();
    if (!first && NICE_SMALL.has(w.toLowerCase())) return w.toLowerCase();
    if (bare.length >= 2 && bare.length <= 4 && !/[AEIOUY]/i.test(bare)) return w.toUpperCase();   // CDN, QPS: letters, not a word
    return w.toLowerCase().replace(/(^|[-/.&])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/^Mc([a-z])/, (m, a) => 'Mc' + a.toUpperCase()).replace(/'S$/, '’s');
  };
  const niceCase = s => s.split(' ').filter(Boolean).map((w, i) => niceWord(w, i === 0)).join(' ');
  const niceMemo = new Map();
  function nice(raw) {
    const src = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!src) return '';
    let hit = niceMemo.get(src); if (hit !== undefined) return hit;
    const shouts = niceShouts(src);
    // only the bank's own text is touched: a name someone typed ("Mika's birthday", "Payroll · Northwind Co.") is left alone
    const rawish = shouts || /[#*]\s*\w|\d{3}[- .]\d{3,4}|_[A-Z]\b|\s-\s?\d{3,}$|\b\d{5,}\b|\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/i.test(src) || (src.match(/\b[A-Z]{4,}\b/g) || []).length >= 2;
    const done = v => { if (niceMemo.size >= 20000) niceMemo.clear(); niceMemo.set(src, v); return v; };
    if (!rawish) return done(src);
    let s = src;
    // the bank's own words for a movement of money
    if (/\bE-?(TFR|TRANSFER)\b/i.test(s)) {
      const out = /\b(SEND|SENT|TO)\b/i.test(s), back = /\b(RECEIVED?|RECVD|FROM|DEPOSIT|AUTODEPOSIT)\b/i.test(s);
      const who = s.replace(/\b(INTERAC|E-?TFR|E-?TRANSFER|SEND|SENT|TO|RECEIVED?|RECVD|FROM|DEPOSIT|AUTODEPOSIT|FEE|TFR|CA)\b/gi, ' ').replace(/[*]+\w*/g, ' ').replace(/\b\w*\d\w*\b/g, ' ').replace(/[^A-Za-z' .&-]/g, ' ').replace(/(^|\s)[-.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
      return done('e-Transfer' + (who.length > 2 ? (out ? ' to ' : back ? ' from ' : ' · ') + niceCase(who) : out ? ' sent' : back ? ' received' : ''));
    }
    if (/^(TD |RBC |BMO |CIBC |SCOTIA )?(ATM|ABM) (W\/?D|WITHDRAWAL)\b/i.test(s)) return done('ATM withdrawal');
    if (/^(TD |RBC |BMO |CIBC |SCOTIA )?(ATM|ABM) (DEP|DEPOSIT)\b/i.test(s)) return done('ATM deposit');
    if (/PAYMENT\s*-?\s*THANK YOU|PAIEMENT\s*-?\s*MERCI/i.test(s)) return done('Card payment');
    if (/^MONTHLY (ACCOUNT |PLAN )?FEE\b/i.test(s)) return done('Monthly account fee');
    // "PRE-AUTHORIZED DEBIT ...", "... PREAUTHORIZED", "POS PURCHASE ...": how it was paid, not who was paid
    const HOW = '(?:PRE-?AUTHORI[SZ]ED(?: DEBIT| PAYMENT| PMT)?|PAD|POS (?:PURCHASE|W\\/D)|POINT OF SALE PURCHASE|(?:CONTACTLESS )?INTERAC (?:RETAIL )?PURCHASE|IDP PURCHASE|VISA DEBIT (?:RETAIL )?PURCHASE|RECURRING (?:PAYMENT|PYMT)|BILL (?:PAYMENT|PYMT|PMT)|MISC(?:ELLANEOUS)? PAYMENT|ONLINE PURCHASE|DIRECT (?:DEPOSIT|DEBIT)|PAYROLL (?:DEPOSIT|DEP)|EFT (?:CREDIT|DEBIT)|PENDING)';
    const cut = t => t.replace(new RegExp('^' + HOW + '\\s*[-:–]?\\s+', 'i'), '').replace(new RegExp('\\s+[-:–]?\\s*' + HOW + '$', 'i'), '');
    for (let k = 0; k < 2; k++) { const t = cut(s); if (t && t !== s && /[A-Za-z]{2}/.test(t)) s = t; }
    for (const [re, name] of NICE_BRANDS) if (re.test(s)) return done(name);
    // "SQ *CORNER CAFE", "TST* KINKA": the card machine's maker comes first; "CRAVE*CRAVE.CA": the store comes first
    s = s.replace(/^(SQ|SQU|TST|PAYPAL|PP|SP|IC|DD|CKO|FS|ZSK|BT|WPY|TWP|GOOGLE|APL|PAY|PY)\s*\*\s*/i, '');
    if (/\w\s*\*\s*\S/.test(s)) s = s.split(/\s*\*\s*/)[0] || s;
    s = s.replace(/[*x]{2,}\s*\d+/gi, ' ').replace(/\*+\w*/g, ' ')                               // ****0093
      .replace(/\b(?:1[- ]?)?\d{3}[- .]\d{3}[- .]?\d{4}\b/g, ' ').replace(/\b8(?:00|33|44|55|66|77|88)\d{7}\b/g, ' ')   // phone numbers
      .replace(/#\s*[A-Za-z]?\d+\b/g, ' ').replace(/\s-\s?\d{3,}\b/g, ' ').replace(/\s_[A-Z]\b/g, ' ')          // #1520, -40213, _F
      .replace(/\bWWW\./i, '').replace(/\.(COM|CA|NET|ORG|IO|CO)(\/\S*)?(?=(?:ON|QC|BC|AB)?\b)/i, ' ')
      .replace(/\s+/g, ' ').trim();
    const prov = new RegExp('\\s(?:' + NICE_PROV + ')$'), hadProv = prov.test(s);
    s = s.replace(prov, '');
    s = s.split(' ').filter((w, i) => i === 0 || !(/^\d{3,}$/.test(w) || (/\d/.test(w) && /[A-Za-z]/.test(w) && w.replace(/[^A-Za-z0-9]/g, '').length >= 5 && !/[a-z]/.test(w)))).join(' ');
    if (hadProv || shouts) { const t = s.replace(new RegExp('\\s(?:' + NICE_CITY + ')$', 'i'), ''); if (t.split(' ').length >= 1 && t.length >= 3) s = t; }
    s = s.replace(/^[\s\-–,.*/]+|[\s\-–,.*/]+$/g, '').replace(/\s+/g, ' ');
    if (s.replace(/[^A-Za-z]/g, '').length < 2) s = src;
    return done(niceShouts(s) ? niceCase(s) : s);
  }
  // A bank's account name: "TD UNLIMITED CHEQUING ACCOUNT" reads "TD Unlimited Chequing". A name you typed is kept.
  // American Express Canada names each card after the card holder: "Jane Q Doe -40213". That is the bank's name
  // (inst, "American Express (Canada)") with nothing after it, when the number on the end is the card's (mask).
  const PERSON_NO = /^(?:[A-Z][A-Za-z'’.-]*\s+){1,3}[A-Z][A-Za-z'’.-]*\s*-\s*(\d{4,6})$/;
  function niceAcct(raw, { inst = '', mask = '' } = {}) {
    const who = PERSON_NO.exec(String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim()), bank = String(inst || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (who && bank && mask && who[1].endsWith(String(mask))) return bank;
    // CIBC calls a card just "VISA CAD": with the bank in front it reads "CIBC Visa"
    const net = /^(visa|mastercard|master\s?card|mc)(?:\s+(cad|usd))?$/i.exec(String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim());
    if (net && bank) return `${bank} ${/^v/i.test(net[1]) ? 'Visa' : 'Mastercard'}${net[2] && net[2].toUpperCase() !== 'CAD' ? ' ' + net[2].toUpperCase() : ''}`;
    const src = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!src || !niceShouts(src)) return src.replace(/[*®™]+/g, '').replace(/\s+/g, ' ').trim() || src;
    const s = src.replace(/[*®™]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s+(ACCOUNT|ACCT|CARD)$/i, '');
    return niceCase(s) || src;
  }
  // the name to show for a charge's merchant: its first part, the way people say it
  const showName = m => nice(baseName(m));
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

  // Two cards from one bank that read the same ("American Express" twice: niceAcct names an Amex card after the bank)
  // keep their last digits apart: "American Express ···1005" and "American Express ···2002". A name the person typed
  // is left alone. Changes the accounts in place.
  function apartNames(accounts) {
    const live = (accounts || []).filter(a => !a.disconnected && a.name), seen = new Map();
    for (const a of live) seen.set(a.name, (seen.get(a.name) || 0) + 1);
    for (const a of live) if (!a.renamed && seen.get(a.name) > 1 && a.mask) a.name = a.name + ' ···' + String(a.mask).slice(-4);
  }

  // ---------- money in from the bank ----------
  // Pay the bank files as a transfer is pay, and money back from a place you bought from (a return) goes back under
  // what you bought, not income. Two paycheques on one day came in as Transfer (the bank said TRANSFER_IN), so that
  // month's income was short by both; a store's refund came in as Income, so it looked like pay and Shopping kept the
  // whole purchase. Money from a person (an e-Transfer), card payments, interest and rewards are left as they are.
  const PAY_WORDS = /\b(direct deposit|payroll|pay ?roll|salary|wages?|pay ?cheque|paycheck|d[ée]p[ôo]t direct)\b/i;
  const NOT_A_RETURN = /e-?transfer|interac|virement|payment|paiement|thank you|merci|interest|int[ée]r[êe]t|cash ?back|reward|bonus|transfer|payout|earnings|deposit|d[ée]p[ôo]t|cash ?out/i;
  function moneyInCat(st, name, amount, c, today = ymd(new Date()), self = null, acct = null) {
    if (!(amount > 0) || (c !== 'income' && c !== 'transfer')) return c;
    if (/e-?transfer|interac|virement/i.test(name)) return c;   // from a person: Split it says what it was
    if (PAY_WORDS.test(name)) return 'income';
    if (c === 'transfer' && lastCat(st, name) === 'income') return 'income';
    if (NOT_A_RETURN.test(name)) return c;
    // a return: the same place, a purchase of at least this much in the last 120 days, under something you spend on,
    // paid from the account the money came back to (a store refunds the card you paid with). Gig pay from a place you
    // also order from ("UBER CANADA" pay into chequing, Uber Eats orders on a card) is not money back for an order.
    const since = addDays(today, -120);
    // the closest name first ("UBER CANADA EATS" back is an Uber Eats order, not the Uber trip after it), then the latest
    const n = norm(name), close = t => { const m = norm(t.m); return m === n ? 2 : m.includes(n) || n.includes(m) ? 1 : 0; };
    const back = mine(st).filter(t => t !== self && t.a <= -amount + 0.005 && t.date >= since && t.date <= today && !NOT_SPENDING.includes(t.c) && (!acct || t.acct === acct) && nameLike(t.m, name))
      .sort((x, y) => close(y) - close(x) || y.date.localeCompare(x.date))[0];
    return back ? back.c : c;
  }
  // The same check over money that already came in (the last 120 days), for charges nobody put in a category by hand.
  // Returns how many changed.
  function recheckMoneyIn(st, today = ymd(new Date())) {
    let n = 0; const since = addDays(today, -120);
    for (const t of mine(st)) {
      if (!(t.a > 0) || t.set || t.pair || t.refundOf || t.split || t.splitOf || t.splitMatch || t.tap || t.date < since || t.date > today || ruleCat(st.rules, t.m)) continue;
      const c = moneyInCat(st, t.m, t.a, t.c, t.date, t, t.acct);
      if (c !== t.c) { t.c = c; n++; }
    }
    return n;
  }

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
    const pool = mine(st).filter(t => own.has(t.acct) && !t.tap && !t.pair && !t.set && !t.split && !t.splitOf && t.date >= since && t.a !== 0);
    const ins = pool.filter(t => t.a > 0);
    // Money coming back to a card from a place it was spent at (in a spending category) is a return, not a payment: a
    // $59.99 return at Winners on the card and a $59.99 e-Transfer for a gift from chequing the same week used to
    // become one "transfer", so the gift and the return both dropped out of spending.
    const cardReturn = x => card.has(x.acct) && isSpending(x) && mine(st).some(y => y.acct === x.acct && y.a < 0 && y.date <= x.date && nameLike(y.m, x.m));
    let n = 0;
    for (const t of pool) {
      if (t.a >= 0 || t.pair || card.has(t.acct)) continue;
      const days = d => Math.abs(new Date(d + 'T12:00:00') - new Date(t.date + 'T12:00:00')) / 864e5;
      const u = ins.find(x => !x.pair && x.acct !== t.acct && Math.abs(x.a + t.a) < 0.005 && days(x.date) <= 4 && !cardReturn(x));
      if (!u) continue;
      t.pair = u.id; u.pair = t.id; t.c = 'transfer'; u.c = 'transfer'; n++;
    }
    return n;
  }

  // ---------- paydays and safe to spend ----------
  // Finds your pay from income that repeats, and when the next one should land.
  function payday(st, today) {
    // Pay that repeats has landed on at least two different days: two deposits on one day (pay and a bonus) say nothing
    // about when the next one comes (payList)
    const list = payList(st, today); if (!list) return null;
    // What one payday brings, all its deposits together. Pay split in two (most of it to chequing, some straight to
    // savings) used to be averaged per deposit, so $2,000 every 2 weeks read "about $1,000" and the money calendar
    // added half the pay. toChq is the part that lands in chequing, which is what the money calendar adds.
    const dates = [...new Set(list.map(t => t.date))], amount = round2(list.reduce((s, t) => s + t.a, 0) / dates.length);
    const notChq = new Set((st.accounts || []).filter(a => a.type && a.type !== 'Chequing').map(a => a.id));
    const toChq = round2(list.filter(t => !notChq.has(t.acct)).reduce((s, t) => s + t.a, 0) / dates.length);
    const doms = [...new Set(dates.map(dayOf))].sort((a, b) => a - b), clusters = [];
    // Pay on the 30th one month and the 1st the next (weekends, short months) is the same payday.
    const near = (x, d) => Math.min(Math.abs(x - d), 31 - Math.abs(x - d)) <= 3;
    for (const d of doms) { const c = clusters.find(x => near(x, d)); if (!c) clusters.push(d); }
    const add = (d, n) => ymd(new Date(new Date(d + 'T12:00:00').getTime() + n * 864e5));
    // Every 1 or 2 weeks can look like twice a month over a few months, so check the gaps first.
    const gaps0 = []; for (let i = 1; i < dates.length; i++) gaps0.push(Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 864e5));
    const weekly = dates.length >= 3 && gaps0.every(g => g === gaps0[0] && (g === 7 || g === 14));
    let next, every, payDoms = null, coming = [];
    const last = dates[dates.length - 1], GRACE = 2;   // a bank can take a day or two to show a deposit
    if (!weekly && clusters.length <= 2 && dates.length >= 2 && (clusters.length === 1 ? monthsBetween(ymOf(dates[0]), ymOf(dates[dates.length - 1])) >= 1 : true)) {
      every = clusters.length === 2 ? 'twice a month' : 'monthly';
      // The day each payday is meant for. Pay due on the 15th comes on the 13th or 14th when the 15th is on a weekend,
      // and pay for the 1st can come on the 30th: the day it is meant for is the one seen most often (the later one on
      // a tie), not the earliest one seen. With the earliest, pay on the 15th was skipped on the 14th ("next: the 30th").
      const kinds = clusters.map(c => {
        const mem = dates.map(dayOf).filter(d => near(c, d)), wrap = mem.some(d => d >= 28) && mem.some(d => d <= 4), pos = d => wrap && d <= 4 ? d + 31 : d;
        const n = {}; for (const d of mem) n[d] = (n[d] || 0) + 1;
        // every one on the last day of its month (or the Friday before, when that is a weekend): the day is the month's end
        const fri = d => { const w = new Date(d + 'T12:00:00').getDay(); return w === 6 ? add(d, -1) : w === 0 ? add(d, -2) : d; };
        const ends = dates.filter(x => near(c, dayOf(x))), atEnd = ends.every(x => { const e = `${ymOf(x)}-${daysIn(ymOf(x))}`; return x === e || x === fri(e); });
        const dom = atEnd ? 31 : +Object.keys(n).sort((a, b) => n[b] - n[a] || pos(+b) - pos(+a))[0];
        return { dom, early: atEnd ? ends.some(x => dayOf(x) !== daysIn(ymOf(x))) : mem.some(d => pos(d) < pos(dom)) };   // early: it has come before its day, so a weekend moves it to the Friday
      });
      payDoms = kinds.map(k => k.dom).sort((a, b) => a - b);
      const cands = [];
      for (let ym = prevYm(ymOf(today)), i = 0; i < 9; i++, ym = nextYm(ym)) for (const k of kinds) {
        let d = `${ym}-${String(Math.min(k.dom, daysIn(ym))).padStart(2, '0')}`;
        if (k.early) { const w = new Date(d + 'T12:00:00').getDay(); if (w === 6) d = add(d, -1); else if (w === 0) d = add(d, -2); }
        cands.push(d);
      }
      // The next one is the first that hasn't come yet. One that came a few days early has come (pay for the 1st that
      // landed on the 30th used to be expected again two days later, so safe to spend left out a month of bills).
      const came = c => dates.some(x => { const g = daysFrom(x, c); return g >= -GRACE && g <= 4; });
      coming = cands.sort().filter(c => c >= add(today, -GRACE) && !came(c)); next = coming[0];
    } else {
      const gaps = []; for (let i = 1; i < dates.length; i++) gaps.push(Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 864e5));
      gaps.sort((a, b) => a - b); const g = Math.max(7, gaps[Math.floor(gaps.length / 2)]);
      every = g === 14 ? 'every 2 weeks' : g === 7 ? 'every week' : `every ${g} days`;
      // Pay every week or 2 weeks keeps its weekday: one that came a day early for a holiday (Christmas on a Friday,
      // paid the Thursday) used to move every payday after it to Thursdays, so the next one read late on the Friday.
      // The paydays are counted from the day most of the last three came on, and a slot that pay already came a few
      // days early for has come.
      let from = last;
      if (g === 7 || g === 14) {
        const ph = d => ((daysFrom(dates[0], d) % g) + g) % g, recent = dates.slice(-3), n = {};
        for (const d of recent) n[ph(d)] = (n[ph(d)] || 0) + 1;
        const best = Object.keys(n).find(k => n[k] * 2 > recent.length);
        if (best != null) from = recent.filter(d => ph(d) === +best).pop();
      }
      const early = Math.min(4, Math.floor(g / 3)), came = c => dates.some(x => { const k = daysFrom(x, c); return k >= -GRACE && k <= early; });
      next = add(from, g); while (next < add(today, -GRACE) || came(next)) next = add(next, g);
      for (let i = 0, d = next; i < 30; i++, d = add(d, g)) coming.push(d);
    }
    // Pay that is due today, or was due in the last 2 days and hasn't shown up yet (a holiday, or the bank hasn't sent it
    // yet this morning), is still the next payday: it is expected today. It used to jump a whole pay period ahead on
    // the morning of payday, so safe to spend held back two more weeks of bills until the deposit arrived.
    const due = next < today ? next : null; if (due) next = today;
    coming[0] = next;   // the paydays to come, the next one first (the money calendar)
    return { name: showName(list[list.length - 1].m), amount, toChq, every, next, last: list[list.length - 1].date, days: Math.round((new Date(next + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5),
      ...(due ? { late: true, due } : {}), coming,
      // how the paydays after the next one fall (the money calendar): days of the month, or a number of days apart
      ...(/month/.test(every) ? { doms: payDoms } : { gap: every === 'every 2 weeks' ? 14 : every === 'every week' ? 7 : +every.replace(/\D/g, '') || 14 }) };
  }
  // What's free until the next payday: money in chequing, minus what you owe on cards, minus bills due before then.
  // ---------- house bills a housemate pays (from Split it) ----------
  // When Split it is linked it sends the house bills someone else pays (rent, internet, hydro) and your share of each
  // (st.splitBills, kept fresh by the server). You owe that share when the bill comes, so it is spoken for like a bill of
  // your own. One you track here under the same name isn't counted twice, a bill whose amount changes uses last time's
  // share, and a list not heard from in 3 days is left out (Split it was unlinked, or isn't answering).
  // -> bill-like rows { n, a, due, days, house: true, ... } due from today up to (not including) `until`.
  function houseDue(st, today, until, own = []) {
    const h = st.splitBills; if (!h || !Array.isArray(h.list) || !/^\d{4}-\d\d-\d\d$/.test(h.day || '') || daysFrom(h.day, today) > 3) return [];
    const mineToo = own.concat(st.myBills || []), out = [];
    // Paid that housemate back already (a settle-up you said yes to) in the week before it's due: that one is covered
    const settled = (st.txns || []).filter(t => t.splitMatch && t.splitMatch.kind === 'settle' && t.a < 0 && t.date <= today);
    const paidAhead = (b, d) => settled.some(t => (!b.by || t.splitMatch.who === b.by) && daysFrom(t.date, d) >= 0 && daysFrom(t.date, d) <= 7 && -t.a >= b.share - 0.01);
    for (const b of h.list) {
      if (!b || !(b.share > 0) || !/^\d{4}-\d\d-\d\d$/.test(b.due || '') || mineToo.some(o => nameLike(o.n, b.title))) continue;
      const dom = +b.due.slice(8);
      // Posted in Split it in the last week and not paid back yet: still yours to pay, today. On the day rent posted,
      // Split it's next due day moved to next month, so your $1,100 share dropped out of safe to spend that morning.
      const L = b.last;
      if (L && /^\d{4}-\d\d-\d\d$/.test(L.date || '') && L.share > 0 && L.date <= today && L.date < b.due && daysFrom(L.date, today) <= 7
        && !settled.some(t => (!b.by || t.splitMatch.who === b.by) && daysFrom(t.date, L.date) <= 7 && -t.a >= L.share - 0.01))
        out.push({ n: b.title + ' (your share)', a: L.share, due: today, days: 0, posted: L.date, every: b.every, house: true, group: b.group || null, by: b.by || null, estimate: false, key: 'house:' + norm(b.title) });
      for (let d = b.due, i = 0; i < 60 && d < until; i++) {
        if (d >= today && !paidAhead(b, d)) out.push({ n: b.title + ' (your share)', a: b.share, due: d, days: daysFrom(today, d), every: b.every, house: true, group: b.group || null, by: b.by || null, estimate: !!b.estimate, key: 'house:' + norm(b.title) });
        d = b.every === 'week' ? addDays(d, 7) : b.every === 'year' ? onDom(String(+d.slice(0, 4) + 1) + d.slice(4, 7), dom) : onDom(nextYm(ymOf(d)), dom);
      }
    }
    return out;
  }
  // ---------- card payments on their way ----------
  // A card payment shows on the two accounts on different days. American Express takes a pre-authorized payment off
  // the card two to four days before it leaves chequing; other banks take it out of chequing a day or more before
  // the card shows it. Until both sides show, safe to spend was off by the whole payment: too high in the first case
  // (the card looked paid while the money was still in chequing), counted twice in the second. Only a payment like
  // the ones before it counts (a card payment that was paired with that same chequing line before), so a refund, or
  // a payment from a bank Budget it can't see, is left alone.
  // -> [{ side: 'card' | 'chequing', card, id, date, a }]: 'card' = the card shows it, chequing will drop by a;
  //    'chequing' = chequing dropped, the card still owes a too much.
  const IN_FLIGHT_DAYS = 7;
  function cardPaysInFlight(st, today) {
    const own = (st.accounts || []).filter(a => !a.other && !a.csv && !a.disconnected);
    const cards = new Set(own.filter(a => a.type === 'Credit card').map(a => a.id)), chq = new Set(own.filter(a => a.type === 'Chequing').map(a => a.id));
    if (!cards.size || !chq.size) return [];
    const txns = mine(st), byId = new Map(txns.map(t => [t.id, t])), since = addDays(today, -150), from = addDays(today, -IN_FLIGHT_DAYS);
    const known = new Map();   // card id -> the chequing names its payments came under before
    for (const t of txns) {
      if (!cards.has(t.acct) || !(t.a > 0) || !t.pair || t.date < since) continue;
      const u = byId.get(t.pair); if (!u || !chq.has(u.acct) || !(u.a < 0)) continue;
      if (!known.has(t.acct)) known.set(t.acct, new Set()); known.get(t.acct).add(norm(u.m));
    }
    if (!known.size) return [];
    const open = txns.filter(t => !t.pair && t.date >= from && t.date <= today && !t.tap && !t.split && !t.splitOf), out = [];
    // the card shows it paid; chequing doesn't yet (a chequing line for the same amount means it left already and
    // will be paired at the next update)
    for (const t of open) if (cards.has(t.acct) && t.a > 0 && known.has(t.acct) && t.c === 'transfer' && !open.some(u => chq.has(u.acct) && Math.abs(u.a + t.a) < 0.005))
      out.push({ side: 'card', card: t.acct, id: t.id, date: t.date, a: round2(t.a) });
    // chequing paid it; the card doesn't show it yet
    for (const t of open) if (chq.has(t.acct) && t.a < 0) {
      const to = [...known].filter(([, names]) => names.has(norm(t.m))).map(([id]) => id);
      if (to.length === 1 && !open.some(u => u.acct === to[0] && Math.abs(u.a + t.a) < 0.005)) out.push({ side: 'chequing', card: to[0], id: t.id, date: t.date, a: round2(-t.a) });
    }
    return out;
  }
  // what chequing already paid this card that the card doesn't show yet
  const flyingTo = (st, id, today) => round2(cardPaysInFlight(st, today).filter(f => f.side === 'chequing' && f.card === id).reduce((s, f) => s + f.a, 0));

  function safeToSpend(st, today) {
    const p = payday(st, today); if (!p) return null;
    // A disconnected bank's balance is only what it was the day it was disconnected, so it isn't counted here
    const own = (st.accounts || []).filter(a => !a.other && !a.csv && !a.disconnected);
    const cash = round2(own.filter(a => a.type === 'Chequing').reduce((s, a) => s + inHome(st, a), 0));
    // A card with its statement dates counts only what is due before payday; one without them counts all you owe on it
    const cycles = new Map(own.filter(a => a.type === 'Credit card').map(a => [a.id, cardCycle(st, a, today)]).filter(x => x[1]));
    const cards = round2(own.filter(a => a.type === 'Credit card').reduce((s, a) => { const c = cycles.get(a.id); return s - (c ? cardDueBy(c, p.next) : Math.max(0, -inHome(st, a) - flyingTo(st, a.id, today))); }, 0));
    // A bill that is late right now is still due again: a weekly or every-2-weeks one on its next days after the one
    // that was missed, a monthly one next month. The late one itself is held back too for its first 3 days late, as the
    // money calendar takes it today: the bank is often a day or two behind. (Fido due the 20th that hadn't shown up on
    // the 21st dropped out, so safe to spend went up $55, then down again when the charge came in.) Late for longer, it
    // was most likely paid under another name, so it isn't held back twice.
    const due = upcoming(st, today).flatMap(b => (b.late && b.days >= -3 ? [{ ...b, paid: false }] : []).concat(GAP[b.every] ? dueDays(b, b.late ? addDays(b.due, 1) : b.due, addDays(p.next, -1)).map(d => ({ ...b, late: false, due: d, days: daysFrom(today, d) }))
        : b.late ? (b.next ? [{ ...b, late: false, paid: false, due: b.next, days: daysFrom(today, b.next) }] : []) : [b]))
      .filter(b => b.late || (b.due >= today && b.due < p.next && !(b.paid && !GAP[b.every] && ymOf(b.due) === ymOf(today))))
      // A bill charged to a card with its statement dates doesn't leave chequing the day it is charged: it is part of
      // that card's payment, and counts here only when the statement it lands on is due before payday. (Netflix on
      // the card was held back as a bill and again, a month later, in the card payment, while the money calendar
      // already left it to the card.) A card without dates counts everything owed on it, so its bills still count.
      .filter(b => { const c = b.acct && cycles.get(b.acct); return !c || (b.due <= c.nextClose ? c.nextDue : c.later(1)) < p.next; });
    due.push(...houseDue(st, today, p.next, due));   // your share of house bills a housemate pays (Split it)
    // money set aside for tax on driving pay (Drive it) that hasn't been moved out of chequing yet
    for (const x of potsHeld(st)) due.push({ n: x.n, a: x.a, due: today, days: 0, pot: true, key: 'pot:' + x.goal });
    // a card payment the card already shows, that hasn't left chequing yet
    for (const f of cardPaysInFlight(st, today)) if (f.side === 'card') { const a = own.find(x => x.id === f.card);
      due.push({ n: (a && a.name || 'Card') + ' payment', a: f.a, due: today, days: 0, card: f.card, inFlight: true, key: 'flight:' + f.id }); }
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
  // How often a bill comes: 'month' (the default) on day d, 'year' in month `month`, or every 'week' / '2weeks'
  // counted from a day it was due (b.start), whatever the day of the month.
  const GAP = { week: 7, '2weeks': 14 }, EVERY = ['month', 'year', '2weeks', 'week'];
  const okEvery = e => EVERY.includes(e) ? e : 'month';
  const perYear = b => ({ year: 1, '2weeks': 26, week: 52 })[b && b.every] || 12;
  const everyText = b => ({ year: 'a year', '2weeks': 'every 2 weeks', week: 'a week' })[b && b.every] || 'a month';
  // A weekly or every-2-weeks bill's due days from `from` to `to`, both included
  function dueDays(b, from, to) {
    const g = GAP[b.every]; if (!g || !b.start) return [];
    let d = b.start < from ? addDays(b.start, Math.ceil(daysFrom(b.start, from) / g) * g) : b.start; const out = [];
    for (; d <= to && out.length < 60; d = addDays(d, g)) out.push(d);
    return out;
  }
  function bills(st, today) {
    const since = ymd(new Date(new Date(today + 'T12:00:00').getTime() - 125 * 864e5));
    const by = new Map();
    // A charge where only my share counts (the house rent sent to Split it) still leaves the bank whole: it is the bill's
    // full amount. (Rent counted as $550 of $1,650 one month didn't look like the same bill, so it dropped off the bills,
    // safe to spend and the reminders.)
    const owed = new Map(); for (const t of st.txns || []) if (t.splitOf && t.owed) owed.set(t.splitOf, round2((owed.get(t.splitOf) || 0) + t.a));
    for (const t0 of mine(st)) {
      const t = owed.has(t0.id) ? { ...t0, a: round2(t0.a + owed.get(t0.id)) } : t0;
      if (t.a >= 0 || t.date < since || NOT_SPENDING.includes(t.c) || t.manual) continue;
      const k = norm(t.m); if (!k) continue;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(t);
    }
    const out = [], hide = new Set((st.hiddenBills || []).map(x => String(x).toLowerCase()));
    for (const [k, list] of by) {
      if (hide.has(k)) continue;
      // Every week or every 2 weeks (a gym, a loan payment): 3 or more charges (4 for weekly) with the gaps all about
      // 7 or 14 days, the last one recent. Only for the same price each time, a subscription or a home bill, so a
      // coffee every Monday isn't a bill.
      const ds = [...new Map(list.map(t => [t.date, t])).values()].sort((a, b) => a.date.localeCompare(b.date));
      if (ds.length >= 3) {
        const gaps = ds.slice(1).map((t, i) => daysFrom(ds[i].date, t.date)), am = ds.map(t => -t.a), av = am.reduce((s, a) => s + a, 0) / am.length;
        const g = gaps.every(x => Math.abs(x - 14) <= 2) ? 14 : ds.length >= 4 && gaps.every(x => Math.abs(x - 7) <= 1) ? 7 : 0, last = ds[ds.length - 1];
        const same = am.every(a => Math.abs(a - av) <= av * 0.02), fits = same || SUBS.test(last.m) || isHome(last.c);
        if (g && fits && !am.some(a => Math.abs(a - av) > av * 0.25) && daysFrom(last.date, today) <= g + 5) {
          out.push({ m: baseName(last.m), key: k, n: showName(last.m), a: round2(same ? -last.a : av), d: dayOf(last.date), acct: last.acct, c: last.c, varies: !same, sub: SUBS.test(last.m), every: g === 14 ? '2weeks' : 'week', start: last.date });
          continue;
        }
      }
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
      // Stopped: nothing in last month or this one. Rent sent on May 31 for June and not yet out on July 1 hasn't
      // stopped: it used to drop off the list, and out of safe to spend, until July's payment showed up.
      const newest = list.reduce((m, t) => t.date > m ? t.date : m, last.date);
      if (monthsBetween(ymOf(newest), ymOf(today)) > 1 && daysFrom(newest, today) > 45) continue;
      // A price that went up and stayed (16.49 three times, then 18.99) is the new price, not "about" the average of old
      // and new: Netflix read "$18.49" for five months after it went to $18.99. It counts as settled when the last two
      // charges are the same, or when every charge before the last one was the same. A bill that really moves (hydro)
      // keeps its average.
      const eq = (x, y) => Math.abs(x - y) <= 0.009, n = amts.length;
      const settled = (n >= 2 && eq(amts[n - 2], amts[n - 1])) || (n >= 3 && amts.slice(0, n - 1).every(a => eq(a, amts[0])));
      const varies = amts.some(a => !eq(a, amts[0])) && !settled;
      const d = Math.round(days.reduce((s, x) => s + x, 0) / days.length);
      // Takeout, groceries, shopping and the like are not bills because they came twice on about the same day: "Pizza,
      // about $24.19" showed among the bills, was held back in safe to spend and reminded the evening before. Outside
      // Home & bills, Streaming & apps, Fitness, Education and Fees it takes a known subscription, or the same amount in
      // three months or more.
      // (Such a charge still marks a bill you added yourself paid: it is kept until then as `weak`, and dropped below
      // when no bill of yours is the same. Piano lessons you added read late though the studio's charge came.)
      const weak = !BILLISH(last.c) && !SUBS.test(last.m) && (varies || months.size < 3);
      out.push({ m: baseName(last.m), key: k, n: showName(last.m), a: round2(varies ? avg : -last.a), d: d > 31 ? d - 31 : d, acct: last.acct, c: last.c, varies, sub: SUBS.test(last.m), ...(weak ? { weak } : {}) });
    }
    // A known subscription (Netflix, Spotify...) shows up from its first charge in the last 35 days.
    const have = new Set(out.map(b => b.key)), soon = ymd(new Date(new Date(today + 'T12:00:00').getTime() - 35 * 864e5));
    for (const [k, list] of by) {
      if (have.has(k) || hide.has(k)) continue;
      const t = list.filter(x => x.date >= soon && EARLY.test(x.m) && -x.a < 100).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (!t || list.some(x => x !== t && ymOf(x.date) === ymOf(t.date))) continue;   // twice in one month isn't a monthly subscription
      out.push({ m: baseName(t.m), key: k, n: showName(t.m), a: round2(-t.a), d: dayOf(t.date), acct: t.acct, c: t.c, varies: false, sub: true, early: true }); have.add(k);
    }
    // Bills your bank (Plaid) found that Budget it hasn't spotted yet
    for (const p of st.plaidBills || []) {
      const k = norm(p.n); if (!k || have.has(k) || hide.has(k) || (st.myBills || []).some(b => norm(b.n) === k)) continue;
      out.push({ m: p.n, key: k, n: p.n, a: round2(p.a), d: p.d, acct: p.acct || null, c: p.c || 'home', varies: !!p.varies, sub: SUBS.test(p.n), bank: true, every: okEvery(p.every), month: p.month || null, start: p.start || null }); have.add(k);
    }
    // A bill you added yourself that the charges show too is one bill, not two: the one you added stays (your amount and
    // your day), and the charges it was spotted from mark it paid. (Both used to show, so safe to spend, the money
    // calendar and the month's end each held the money back twice, and yours stayed "not paid" under its bank name.)
    const own = st.myBills || [], also = new Map();
    const sameBill = (o, x) => (o.match && norm(o.match) === x.key) || norm(o.n) === x.key || norm(o.n) === norm(x.n)
      || (okEvery(o.every) === okEvery(x.every) && nameLike(o.n, x.n) && Math.abs(o.a - x.a) <= Math.max(o.a, x.a) * 0.25);
    const subToo = new Set(), kept = out.filter(x => { const o = own.find(o => sameBill(o, x)); if (!o) return !x.weak; also.set(o.id, [...(also.get(o.id) || []), x.key]); if (x.sub) subToo.add(o.id); return false; });
    for (const b of own) kept.push({ m: b.n, key: 'my:' + b.id, id: b.id, n: b.n, a: b.a, d: b.d, acct: b.acct || null, c: b.c || 'home', varies: false, sub: !!b.sub || subToo.has(b.id), mine: true, every: okEvery(b.every), month: b.month || null, start: b.start || null, end: b.end != null && okEvery(b.every) === 'month' ? b.end : null,
      ...(b.match ? { match: b.match } : {}), ...(b.since ? { since: b.since } : {}), ...(b.by ? { by: b.by } : {}), ...(Array.isArray(b.paidMonths) && b.paidMonths.length ? { paidMonths: b.paidMonths } : {}), ...(Array.isArray(b.paidDays) && b.paidDays.length ? { paidDays: b.paidDays } : {}), ...(also.has(b.id) ? { also: also.get(b.id) } : {}) });
    return kept.sort((a, b) => a.d - b.d);
  }
  // Has this bill been charged in month ym?
  // idx (paidIndex): every name and month with a charge, made once when checking many bills
  const paidIndex = st => { const idx = new Map(); for (const t of mine(st)) if (t.a < 0) { const k = norm(t.m); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(t.date); } return idx; };
  // The month a charge pays for: its own, unless it came within 6 days of the bill's day in the month next door and
  // nearer to that day than to its own month's. Rent due on the 1st and sent on the 30th is next month's rent, and a
  // bill due on the 29th that the bank took on the 1st is last month's. (Each used to count for the month it landed
  // in: rent sent a day early showed late all month, and a payment that came a few days late ticked off the month
  // after, so that month's bill was never reminded or held back.)
  const NEAR_DUE = 6;
  function paysFor(b, date) {
    const ym = ymOf(date);
    if (okEvery(b.every) !== 'month' || (b.end == null && !(b.d >= 1))) return ym;
    const gap = Math.abs(daysFrom(`${ym}-${pad(billDom(b, ym))}`, date));
    for (const m of [prevYm(ym), nextYm(ym)]) { const g = Math.abs(daysFrom(`${m}-${pad(billDom(b, m))}`, date)); if (g <= NEAR_DUE && g < gap) return m; }
    return ym;
  }
  // A bill you added counts as paid by a charge with its name, by a charge with the name you linked it to (rent paid as
  // "E-TRANSFER SENT LANDLORD"), by the charges it was spotted from (b.also), or for a month you marked paid yourself.
  const billNames = b => [...new Set([b.mine ? norm(b.n) : b.key, b.match ? norm(b.match) : null, ...(b.also || [])].filter(Boolean))];
  const paidIn = (st, b, ym, idx) => (b.paidMonths || []).includes(ym) || billNames(b).some(k => idx ? (idx.get(k) || []).some(d => paysFor(b, d) === ym)
    : mine(st).some(t => norm(t.m) === k && t.a < 0 && paysFor(b, t.date) === ym));
  const billPaid = (st, b, ym) => paidIn(st, b, ym);
  function upcoming(st, today) {
    const ym = ymOf(today), d = dayOf(today), dim = daysIn(ym);
    const T = new Date(today + 'T12:00:00');
    let idx = null; const isPaid = (b, ym) => paidIn(st, b, ym, idx = idx || paidIndex(st));
    const nameCharged = (b, from, to) => { const ks = billNames(b); return (b.paidDays || []).some(d => d >= from && d <= to) || mine(st).some(t => t.a < 0 && t.date >= from && t.date <= to && ks.includes(norm(t.m))); };
    return bills(st, today).map(b => {
      if (GAP[b.every]) {
        // Every week or 2 weeks. A charge pays the due day it is nearest to: up to 6 days early for one every 2 weeks
        // (3 for a weekly one), or a few days late. The last one is "just paid" for 3 days, late for 3 days if nothing
        // came. One paid early (the car loan due the 21st, sent on the 19th) is paid: it used to stay "due in 2 days",
        // with a reminder the evening before and the money held back a second time, and sent 5 days early it read late.
        const g = GAP[b.every], near = g >= 14 ? NEAR_DUE : 3, prev = dueDays(b, addDays(today, 1 - g), today)[0];
        if (!prev) {
          const first = dueDays(b, today, addDays(today, 400))[0] || today;
          if (first > today && nameCharged(b, addDays(first, -near), today)) { const due = addDays(first, g); return { ...b, paid: true, late: false, due, days: daysFrom(today, due) }; }
          return { ...b, paid: false, late: false, due: first, days: daysFrom(today, first) };
        }
        const next = addDays(prev, g), ago = daysFrom(prev, today), early = addDays(next, -near);
        if (today >= early && nameCharged(b, early, today)) { const due = addDays(next, g); return { ...b, paid: true, late: false, due, days: daysFrom(today, due) }; }
        const paid = nameCharged(b, addDays(prev, -near), today < early ? today : addDays(early, -1));
        if (!paid && ago <= 3 && ago > 0) return { ...b, paid: false, late: true, due: prev, days: -ago };
        const due = paid || ago > 0 ? next : prev;
        return { ...b, paid: paid && ago <= 3, late: false, due, days: daysFrom(today, due) };
      }
      if (b.every === 'year') {   // a yearly bill you added: due once a year, in its month
        const mo = +b.month || 1;
        let y = T.getFullYear(), due = `${y}-${pad(mo)}-${pad(Math.min(b.d, daysIn(`${y}-${pad(mo)}`)))}`;
        const paid = ymOf(due) === ym && isPaid(b, ym);
        if (due < today || paid) { y++; due = `${y}-${pad(mo)}-${pad(Math.min(b.d, daysIn(`${y}-${pad(mo)}`)))}`; }
        return { ...b, paid, days: Math.round((new Date(due + 'T12:00:00') - T) / 864e5), late: false, due };
      }
      // Paid ahead (rent for the 1st, sent on the 30th): the next one is the month after, so the evening it was sent
      // there is no "due tomorrow".
      const paid = isPaid(b, ym), day = billDom(b, ym), nym = paid && isPaid(b, nextYm(ym)) ? nextYm(nextYm(ym)) : nextYm(ym), nextDue = `${nym}-${pad(billDom(b, nym))}`;
      const days = paid ? daysFrom(today, nextDue) : day - d, late = !paid && days < 0;
      // A bill you added after this month's due day isn't late for it: it wasn't here that day. It is due next month.
      // (Add "Storage, due the 1st" on the 3rd and it was late at once, and the money calendar paid it today.)
      if (late && b.since && b.since > `${ym}-${pad(day)}`) return { ...b, paid: false, late: false, days: daysFrom(today, nextDue), due: nextDue, next: nextDue };
      // Last month's, due in its last days and still not paid, is still late for the first days of this month. (It used
      // to be forgotten at midnight on the 1st, so a bill due on the 30th was never late for more than a day.)
      const pym = prevYm(ym), pdue = `${pym}-${pad(billDom(b, pym))}`, ago = daysFrom(pdue, today);
      if (!paid && ago > 0 && ago <= NEAR_DUE && d <= NEAR_DUE && !(b.since && b.since > pdue) && !isPaid(b, pym))
        return { ...b, paid: false, days: -ago, late: true, due: pdue, next: `${ym}-${pad(day)}` };
      // next: the next time it is due, always today or later. A late one is still late (due, days), and is due again next month.
      return { ...b, paid, days, late, due: paid ? nextDue : `${ym}-${pad(day)}`, next: paid || late ? nextDue : `${ym}-${pad(day)}` };
    }).sort((a, b) => a.days - b.days);
  }
  // The bills due on one day (tomorrow, for the evening reminder). One already charged this month is due again next
  // month: rent paid on the 1st is due on the 1st after, the day after the 31st.
  const dueOn = (st, today, day) => upcoming(st, today).filter(b => (b.next || b.due) === day);
  // How many days ahead the bill reminder comes: 1 (the evening before, the default), 2, 3 or 7.
  const REMIND_DAYS = [1, 2, 3, 7];
  const remindDays = st => REMIND_DAYS.includes(st.billDays) ? st.billDays : 1;
  // The reminders to send this evening: bills due `remindDays` from today, plus the evening before as a last nudge.
  // [{ b, days }] with each bill once.
  function billNudges(st, today) {
    const ahead = remindDays(st), out = [], seen = new Set();
    const day = n => ymd(new Date(new Date(today + 'T12:00:00').getTime() + n * 864e5));
    // b.next (or b.due) is a time it hasn't been paid for yet: a bill paid this month is due again next month
    const paidFor = b => b.paid && (b.next || b.due) <= today;
    for (const n of ahead > 1 ? [ahead, 1] : [1]) for (const b of dueOn(st, today, day(n))) if (!paidFor(b) && !seen.has(b.key)) { seen.add(b.key); out.push({ b, days: n }); }
    return out;
  }

  // Every payment of every bill in one month, oldest first: a bill that comes every 2 weeks shows twice (or three
  // times), each with which one it is ("1 of 2"). Paid ones stay, marked paid.
  function monthBills(st, today, ym) {
    const cur = ymOf(today), dim = daysIn(ym), last = `${ym}-${pad(dim)}`, out = [];
    for (const b of upcoming(st, today)) {
      const gap = !!GAP[b.every];
      const dates = gap ? dueDays(b, ym + '-01', last) : b.every === 'year' ? (b.due.slice(5, 7) === ym.slice(5) ? [`${ym}-${pad(Math.min(+b.due.slice(8), dim))}`] : []) : [`${ym}-${pad(billDom(b, ym))}`];
      dates.forEach((x, i) => {
        const paid = gap ? x < b.due : (ym === cur && b.paid) || (b.every !== 'year' || ym <= cur ? billPaid(st, b, ym) : false), days = daysFrom(today, x);
        // A bill you added isn't late for a day before you added it: the months before it don't list it at all, and
        // the month you added it shows it without the late mark. (It read "Late?" in every month back to last year.)
        const before = !gap && !paid && b.since && x < b.since;
        if (before && ym < ymOf(b.since)) return;
        out.push({ ...b, due: x, paid, days, late: !paid && days < 0 && !before, nth: i + 1, of: dates.length });
      });
    }
    // card payments: the last statement's (paid or not) and the coming one's, when they fall in this month
    for (const c of cardCycles(st, today)) for (const p of cardPays(c, today)) if (ymOf(p.due) === ym) out.push({ ...p, days: daysFrom(today, p.due), late: !p.paid && p.due < today && ym === cur, nth: 1, of: 1 });
    return out.sort((a, b) => a.due.localeCompare(b.due) || a.n.localeCompare(b.n));
  }
  // A card's payments as bill rows: the last statement while anything is left on it (or paid, in its month) and the
  // next statement, an estimate from today's balance until it closes.
  function cardPays(c, today) {
    const row = (due, a, more) => ({ key: 'card:' + c.id, card: c.id, n: (c.name || 'Card') + ' payment', a: round2(a), due, every: 'month', ...more });
    const out = [];
    if (c.left >= 0.5) out.push(row(c.lastDue, c.left, { paid: false, stmtLeft: true }));
    else if (c.stmt >= 0.5 && ymOf(c.lastDue) === ymOf(today)) out.push(row(c.lastDue, c.stmt, { paid: true }));
    const nx = Math.max(0, c.owe - c.left); if (nx >= 0.5) out.push(row(c.nextDue, nx, { paid: false, varies: true }));
    return out;
  }
  // Which payment of its month this is, for a bill that comes every week or 2 weeks: { nth, of }
  function repeatOf(b, day) {
    if (!GAP[b.every]) return null;
    const ym = ymOf(day), ds = dueDays(b, ym + '-01', `${ym}-${pad(daysIn(ym))}`);
    return ds.length ? { nth: ds.indexOf(day) + 1, of: ds.length } : null;
  }
  // The payments still to make in the next `days` days, one row per payment (both loan payments, not one), late ones first.
  function comingUp(st, today, days = 21) {
    const end = addDays(today, days), out = [];
    const put = (b, due, late) => { const r = repeatOf(b, due); out.push({ ...b, due, days: daysFrom(today, due), paid: false, late, nth: r ? r.nth : 1, of: r ? r.of : 1 }); };
    for (const b of upcoming(st, today)) {
      if (b.late) put(b, b.due, true);
      if (GAP[b.every]) { for (const d of dueDays(b, b.late ? addDays(b.due, 1) : b.due, end)) if (d >= today) put(b, d, false); continue; }
      const n = b.every === 'year' ? b.due : (b.next || b.due);
      if (n >= today && n <= end && !(b.every === 'year' && b.paid)) put(b, n, false);
    }
    for (const c of cardCycles(st, today)) for (const p of cardPays(c, today)) if (!p.paid && p.due <= end) out.push({ ...p, days: daysFrom(today, p.due), late: p.due < today, nth: 1, of: 1 });
    return out.sort((a, b) => (b.late - a.late) || a.due.localeCompare(b.due));
  }

  // ---------- goals ----------
  // How much to put away each month to finish by the goal's month (at least one month away).
  // A goal can follow a savings account: then what's saved is that account's balance.
  // A pay-off goal follows a loan or a card (g.debt): its target is what you owed when you set it, and what's "saved"
  // is how much of that you've paid off since. Paid off is done.
  const debtAcct = (st, g) => g.debt && (st.accounts || []).find(x => x.id === g.debt);
  const owedOn = (st, a) => round2(Math.max(0, -inHome(st, a)));
  function goalSaved(st, g) {
    const d = debtAcct(st, g); if (d) return round2(Math.max(0, Math.min(g.target, g.target - owedOn(st, d))));
    const a = g.acct && (st.accounts || []).find(x => x.id === g.acct);
    return a ? round2(Math.max(0, inHome(st, a))) : g.saved;
  }
  function goalMonthly(g, today, st) {
    const saved = st ? goalSaved(st, g) : g.saved;
    if (saved >= g.target) return 0;
    const months = Math.max(1, monthsBetween(ymOf(today), g.by || nextYm(ymOf(today))));
    // paying off: what you pay each month to clear it by then, interest included when the rate is known
    const d = st && debtAcct(st, g); if (d) return payFor(owedOn(st, d), +d.apr || 0, months);
    return round2((g.target - saved) / months);
  }

  // ---------- saving on autopilot ----------
  // Sherry's way: her assistant (Muse) looks at everything, decides how much she can put away by the end of the
  // month, and sets a "move" here. Budget it doesn't guess an amount (no 10% rule); it gives the assistant the
  // month-end picture (monthEnd) and then reminds her to move what the assistant set (saveMove), until she does.
  const KEEP_SAFE = 200;
  // Where chequing ends the month: the money calendar to the last day of this month (pay, bills, card payments,
  // usual everyday spending), plus what loans and goals ask for each month, for the assistant to weigh.
  function monthEnd(st, today) {
    const last = ymOf(today) + '-' + String(daysIn(ymOf(today))).padStart(2, '0'), days = Math.max(0, daysFrom(today, last));
    const f = forecast(st, today, { days });
    if (f.noChequing) return null;
    const sum = kind => round2(f.days.reduce((s, d) => s + d.items.filter(x => x.kind === kind).reduce((t, x) => t + x.a, 0), 0));
    const debts = debtsOf(st), goals = (st.goals || []).filter(g => goalSaved(st, g) < g.target).map(g => ({ name: g.n, saved: goalSaved(st, g), target: g.target, by: g.by || null, monthly: goalMonthly(g, today, st) }));
    // What is free to move has to last until the pay after the month's end comes in: rent on the 1st goes out before
    // it. (On the 28th, with $2,000 in chequing, rent due on the 1st and pay on the 8th, it said $1,800 was free.)
    const nextPay = f.payday && f.payday.coming.find(d => d > last), to = nextPay ? Math.min(daysFrom(today, nextPay) - 1, days + 45) : days;
    const lowTo = to > days ? forecast(st, today, { days: to }).low : f.low, lowIn = Math.min(f.end, f.low ? f.low.bal : f.end);
    return { date: last, days, now: f.start, end: f.end, low: f.low, pay: sum('pay'), bills: sum('bill'), cards: sum('card'), planned: sum('planned'), everyday: round2(f.daily * days), keep: KEEP_SAFE,
      free: round2(Math.max(0, Math.min(lowIn, lowTo ? lowTo.bal : lowIn) - KEEP_SAFE)), ...(lowTo && lowTo.bal < lowIn ? { after: { date: lowTo.date, bal: lowTo.bal, pay: nextPay } } : {}), debts, goals, payday: f.payday ? { next: f.payday.next, every: f.payday.every, amount: f.payday.amount } : null };
  }
  // The move the assistant set and Sherry hasn't answered yet (a move is good for two weeks).
  function saveMove(st, today) {
    const m = st.saveMove; if (!m || m.done || !(m.amount > 0)) return null;
    if (daysFrom(m.on || today, today) > 14) return null;
    return m;
  }
  // What you owe on loans (and cards with an interest rate), highest interest first, with the payoff at the payment you set.
  // What a loan's own payment is when none is saved on it: the one bill that looks like a loan payment ("LOAN PAYMENT
  // - Pre-authorized debit", $232.66 every 2 weeks), as a monthly amount. payoff_plan used to ask for a payment, or
  // offer $1,261 a month to clear the car loan in a year, though the loan's real payment was already on the bill list.
  function loanBill(st, a, today) {
    if (!a || a.type !== 'Loan') return null;
    const own = norm(a.name), list = bills(st, today).filter(b => /\b(loan|financ\w*|auto ?pay\w*|car ?pay\w*|mortgage)\b/i.test(b.n + ' ' + (b.m || '')));
    const pick = list.length === 1 ? list[0] : list.find(b => own && norm(b.n).includes(own));
    return pick ? { n: pick.n, a: pick.a, every: pick.every || 'month', monthly: round2(pick.a * perYear(pick) / 12) } : null;
  }
  function debtsOf(st) {
    return (st.accounts || []).filter(a => !a.other && !a.disconnected && (a.type === 'Loan' || (a.type === 'Credit card' && a.apr > 0)) && inHome(st, a) < -0.5)
      .map(a => { const owe = round2(-inHome(st, a)), apr = +a.apr || 0, pay = +a.pay || 0, r = pay ? payoff(owe, apr, pay) : null;
        return { id: a.id, name: a.name, type: a.type, owe, apr, hasApr: a.apr != null, pay, months: r && !r.never ? r.months : null, interest: r && !r.never ? r.interest : null, never: !!(r && r.never) }; })
      .sort((a, b) => b.apr - a.apr || b.owe - a.owe);
  }

  // "Before you shop": one line for an iPhone automation that runs when a shopping app opens.
  // app is the app's name as the automation sends it; a few known ones point at their budget.
  const APP_CATS = [[/amazon|shein|temu|walmart|best ?buy|etsy|ebay|aliexpress|costco|ikea|target|winners|sephora|zara|h&m|uniqlo|canadian tire|marketplace/i, 'shopping'],
    [/uber ?eats|doordash|skip|instacart|ritual|starbucks|tim ?hortons|mcdonald/i, 'dining'], [/uber|lyft/i, 'transport'],
    [/steam|playstation|xbox|nintendo|ticketmaster|cineplex/i, 'fun']];
  function spendCheck(st, today, app) {
    const out = [], safe = safeToSpend(st, today), ym = ymOf(today);
    const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
    const $ = v => '$' + Math.round(Math.abs(v)).toLocaleString('en-CA');
    if (safe) out.push(safe.amount < 0 ? `Stop: you’re ${$(safe.amount)} over until payday (${day(safe.payday.next)}).` : `Safe to spend ${$(safe.amount)} until ${day(safe.payday.next)}, about ${$(safe.perDay)} a day.`);
    const hit = app && APP_CATS.find(([re]) => re.test(String(app))), status = budgetStatus(st, ym, today);
    const mineB = hit && status.find(b => b.cat === hit[1] || topOf(b.cat) === hit[1]);
    const worst = status.filter(b => b.state === 'over' && !isHome(b.cat)).sort((a, b) => a.left - b.left)[0];
    const b = mineB || worst;
    if (b) out.push(b.left < 0 ? `${b.name} is over by ${$(b.left)} this month.` : `${b.name}: ${$(b.left)} left this month.`);
    const g = (st.goals || []).find(x => goalSaved(st, x) < x.target);
    if (g && ((safe && safe.amount < 0) || (b && b.left < 0))) out.push(`Skipping it keeps ${g.n} on track.`);
    return out.join(' ') || 'Budget it needs a payday or a budget before it can say what’s safe to spend.';
  }

  // ---------- tags ----------
  // "#japan" style tags across categories, with their totals. Newest first.
  function tagTotals(st) {
    const m = new Map();
    for (const t of mine(st)) for (const tag of t.tags || []) {
      const x = m.get(tag) || { tag, spent: 0, count: 0, from: t.date, to: t.date };
      if (isSpending(t)) x.spent = round2(x.spent - t.a);   // money back under the same tag comes off
      x.count++; if (t.date < x.from) x.from = t.date; if (t.date > x.to) x.to = t.date; m.set(tag, x);
    }
    return [...m.values()].map(x => ({ ...x, spent: Math.max(0, x.spent) })).sort((a, b) => b.to.localeCompare(a.to));
  }

  // ---------- this week ----------
  // Everyday spending in the last 7 days, and in a usual week (the 8 weeks before).
  function week(st, today, pick = everyday) {
    const T = new Date(today + 'T12:00:00').getTime(), back = n => ymd(new Date(T - n * 864e5));
    const every = (from, to) => round2(mine(st).filter(t => t.date > from && t.date <= to && t.a < 0 && pick(t.c)).reduce((s, t) => s - t.a, 0));
    const spentNow = every(back(7), today), first = mine(st).reduce((m, t) => t.date < m ? t.date : m, today);
    const weeks = Math.min(8, Math.floor((T - new Date(first + 'T12:00:00').getTime()) / (7 * 864e5)) - 1);
    const usual = weeks > 0 ? round2(every(back(7 * (weeks + 1)), back(7)) / weeks) : null;
    // each of the last 7 days, oldest first, today last
    const days = Array.from({ length: 7 }, (_, i) => every(back(7 - i), back(6 - i)));
    return { spent: spentNow, usual, days };
  }

  // The spending Home's card watches: dining out and shopping (with their smaller categories). Groceries, bills and
  // the rest are needs and don't count against you. Days without eating out are days you cooked at home.
  const WANTS = ['dining', 'shopping'];
  function wantsWeek(st, today) {
    const all = week(st, today, c => WANTS.includes(topOf(c))), dining = week(st, today, c => topOf(c) === 'dining'), shopping = week(st, today, c => topOf(c) === 'shopping');
    return { ...all, dining: dining.spent, shopping: shopping.spent, diningUsual: dining.usual, shoppingUsual: shopping.usual, homeDays: dining.days.filter(v => !v).length, ateOutToday: dining.days[6] > 0 };
  }

  // ---------- things worth a heads-up ----------
  // Big or unusual charges, new subscriptions, price increases and a low chequing balance before bills.
  // Each has a key, so it's only shown (and sent to the phone) once, and can be dismissed.
  function alerts(st, today) {
    const out = [], T = new Date(today + 'T12:00:00').getTime(), back = n => ymd(new Date(T - n * 864e5)), list = mine(st), seen = new Set(st.dismissed || []);
    const fmt = v => dollars(Math.abs(v));
    const byName = new Map();   // every charge by name, once, instead of a pass over everything for each one
    for (const x of list) if (x.a < 0) { const k = norm(x.m); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(x); }
    for (const t of list) {
      if (t.a >= 0 || t.date < back(3) || !everyday(t.c) || t.manual) continue;
      const k = norm(t.m), before = (byName.get(k) || []).filter(x => x !== t && x.date < t.date).map(x => -x.a).sort((a, b) => a - b);
      const usual = before.length >= 2 ? before[Math.floor(before.length / 2)] : null;
      if (-t.a >= 150 && (usual ? -t.a > usual * 3 : -t.a >= 400)) out.push({ key: 'big:' + t.id, kind: 'big', id: t.id, title: `${fmt(t.a)} at ${showName(t.m)}`, body: usual ? `About ${Math.round(-t.a / usual)} times what it usually is. Was this you?` : 'A bigger charge than usual. Was this you?' });
    }
    for (const b of bills(st, today)) {
      if (b.mine && !b.also) continue;
      // one you added that the charges show too (b.also) still says when its price goes up, under its bank name's key
      const key = b.mine ? b.also[0] : b.key, ts = (b.mine ? b.also : [b.key]).flatMap(k => byName.get(k) || []).sort((x, y) => x.date.localeCompare(y.date));
      if (!b.mine && b.sub && ts.length && ts[0].date >= back(45)) out.push({ key: 'newsub:' + b.key, kind: 'newsub', title: `New subscription: ${b.n}`, body: `${fmt(b.a)} ${everyText(b)}, about ${fmt(b.a * perYear(b))} a year.` });
      if (b.sub && ts.length >= 2) { const a = -ts[ts.length - 1].a, p = -ts[ts.length - 2].a;
        if (a - p >= 0.5 && a > p * 1.03 && ts[ts.length - 1].date >= back(35)) out.push({ key: `up:${key}:${ts[ts.length - 1].date}`, kind: 'priceup', title: `${b.n} went up ${fmt(a - p)}`, body: `It's ${fmt(a)} now, was ${fmt(p)}. That's ${fmt((a - p) * perYear(b))} more a year.` }); }
    }
    const low = lowChequing(st, today);
    // One heads-up for each time chequing runs low: the key is the day it went low (st.lowFrom, kept by the server).
    // It used to be the month and the week of the month, so one low spell from the 26th to the 2nd sent it on the
    // 26th, again on the 28th and again on the 1st. Without lowFrom (the server hasn't seen this one yet) it keeps that key.
    if (low) out.push({ key: 'low:' + (st.lowFrom && st.lowFrom <= today ? st.lowFrom : ymOf(today) + ':' + Math.floor(dayOf(today) / 7)), kind: 'low', title: 'Chequing is running low', body: `${fmt(low.bal)} in chequing and ${fmt(low.soon)} of bills due this week.` });
    return out.filter(a => !seen.has(a.key));
  }
  // Chequing under $100 once this week's bills are out -> { bal, soon }, or null when it isn't
  function lowChequing(st, today) {
    const chq = (st.accounts || []).filter(a => !a.other && a.type === 'Chequing' && !a.csv && !a.disconnected);
    if (!chq.length) return null;
    const bal = chq.reduce((s, a) => s + inHome(st, a), 0), ids = new Set(chq.map(a => a.id));
    const soon = upcoming(st, today).filter(b => (!b.paid || GAP[b.every]) && !b.late && b.days <= 7 && (!b.acct || ids.has(b.acct))).reduce((s, b) => s + b.a, 0);
    return bal - soon < 100 ? { bal, soon } : null;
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
  // Money back at a place comes off it: a $59.99 Winners top that went back read "Winners $59.99" among the places
  // most money went, though Shopping showed $0. A place that only gave money back isn't listed.
  function topMerchants(st, ym, n = 3) {
    const m = new Map();
    for (const t of mine(st)) {
      if (ymOf(t.date) !== ym || !t.a || !everyday(t.c)) continue;
      const k = showName(t.m), x = m.get(k) || { name: k, total: 0, count: 0, cat: t.c };
      x.total = round2(x.total - t.a); if (t.a < 0) x.count++; m.set(k, x);
    }
    return [...m.values()].filter(x => x.count && x.total > 0.005).sort((a, b) => b.total - a.total).slice(0, n);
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
  // Plaid's /transactions/recurring/get -> bills: active money going out, monthly, yearly, weekly or every 2 weeks.
  function plaidBills(r) {
    const every = { MONTHLY: 'month', ANNUALLY: 'year', BIWEEKLY: '2weeks', WEEKLY: 'week' };
    return (r.outflow_streams || []).filter(x => x.is_active !== false && every[x.frequency] && x.status !== 'TOMBSTONED').map(x => {
      const when = x.predicted_next_date || x.last_date || '', amt = Math.abs((x.average_amount && x.average_amount.amount) ?? (x.last_amount && x.last_amount.amount) ?? 0);
      const n = String(x.merchant_name || x.description || 'Bill').slice(0, 60);
      return { id: x.stream_id, n, a: round2(amt), d: dayOf(when) || 1, every: every[x.frequency], month: every[x.frequency] === 'year' ? +when.slice(5, 7) || 1 : null, start: GAP[every[x.frequency]] && /^\d{4}-\d\d-\d\d$/.test(when) ? when : null,
        acct: x.account_id ? 'p_' + x.account_id : null, c: plaidCat(x.personal_finance_category, n, -amt), varies: !!(x.last_amount && x.average_amount && Math.abs(x.last_amount.amount - x.average_amount.amount) > 0.01) };
    }).filter(b => b.a > 0 && (!GAP[b.every] || b.start));   // a weekly one with no date can't be placed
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
    // Money that came back (a return, a friend paying their part) comes off what was spent, in its category, its month
    // and its place, so "kept" is what was really kept. Pay that was taken back is less earned, not spending: it used to
    // count twice and show "Income" as something you spent on.
    const out = list.filter(t => isSpending(t)), byCat = {}, byMonth = {}, byPlace = new Map();
    let spentAll = 0, earned = 0;
    for (const t of list) if (t.c === 'income') earned += t.a;
    for (const t of out) {
      spentAll -= t.a; byCat[t.c] = (byCat[t.c] || 0) - t.a; byMonth[ymOf(t.date)] = (byMonth[ymOf(t.date)] || 0) - t.a;
      if (!isHome(t.c)) { const k = showName(t.m), x = byPlace.get(k) || (t.a < 0 ? { name: k, total: 0, count: 0, cat: t.c } : null); if (x) { x.total -= t.a; if (t.a < 0) x.count++; byPlace.set(k, x); } }
    }
    const cats = Object.entries(byCat).map(([c, v]) => ({ cat: c, name: catName(c), spent: round2(v) })).filter(x => x.spent > 0).sort((a, b) => b.spent - a.spent);
    const months = Object.entries(byMonth).map(([ym, v]) => ({ ym, spent: Math.max(0, round2(v)) })).sort((a, b) => a.ym.localeCompare(b.ym));
    const big = months.reduce((m, x) => !m || x.spent > m.spent ? x : m, null), small = months.reduce((m, x) => !m || x.spent < m.spent ? x : m, null);
    const places = [...byPlace.values()].map(x => ({ ...x, total: round2(x.total) })).filter(x => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 5);
    const subs = bills(st, today).filter(b => b.sub), subsYear = round2(subs.reduce((s, b) => s + b.a * perYear(b), 0));
    const busiest = [...byPlace.values()].sort((a, b) => b.count - a.count)[0] || null;
    earned = round2(earned); spentAll = round2(spentAll);
    return { year, earned, spent: spentAll, kept: round2(earned - spentAll), rate: earned > 0 ? Math.round((earned - spentAll) / earned * 100) : null,
      cats, months, big, small: months.length > 1 ? small : null, places, busiest: busiest && busiest.count >= 3 ? { name: busiest.name, count: busiest.count } : null,
      subs: subs.length, subsYear, count: out.filter(t => t.a < 0).length };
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

  // ---------- dates, a few more ----------
  const addDays = (d, n) => ymd(new Date(new Date(d + 'T12:00:00').getTime() + n * 864e5));
  const daysFrom = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
  const onDom = (ym, dom) => `${ym}-${pad(Math.min(dom, daysIn(ym)))}`;   // the 31st in a short month is its last day
  const domOnOrAfter = (from, dom) => { let ym = ymOf(from); for (;;) { const d = onDom(ym, dom); if (d >= from) return d; ym = nextYm(ym); } };
  const domBefore = (before, dom) => { let ym = ymOf(before); for (;;) { const d = onDom(ym, dom); if (d < before) return d; ym = prevYm(ym); } };
  const okDay = v => { const n = Math.round(+v); return n >= 1 && n <= 31 ? n : null; };
  const CARD_GRACE = 21, CARD_MIN_GRACE = 14;

  // ---------- card statement dates ----------
  // You type two days of the month for a card: when its statement closes and when the payment is due. With only the
  // due day, the statement is taken to close 21 days before it (the usual grace period in Canada).
  // What the last statement asked for is worked out from today's balance: what you owe now, less what you bought
  // since it closed, plus what you paid since. What is left of it is what you owe now less what you bought since.
  // With only the statement day, the payment is due 21 days after the statement (the least a Canadian card gives).
  function cardCycle(st, a, today) {
    const due = okDay(a.dueDay), close = okDay(a.closeDay); if ((!due && !close) || a.type !== 'Credit card') return null;
    // The payment is due on the first due day at least two weeks after the statement closes: a card that closes on
    // the 20th with payments due on the 25th is due on the 25th of the month after, not five days later.
    const dueOf = c => due ? domOnOrAfter(addDays(c, CARD_MIN_GRACE), due) : addDays(c, CARD_GRACE);
    const lastClose = close ? domBefore(today, close) : addDays(domBefore(addDays(today, 21), due), -21);
    const nextClose = close ? domOnOrAfter(today, close) : addDays(domOnOrAfter(addDays(today, 21), due), -21);
    // a payment that left chequing but doesn't show on the card yet counts as paid already (cardPaysInFlight)
    const flying = flyingTo(st, a.id, today), owe = round2(Math.max(0, -inHome(st, a) - flying));
    let bought = 0, paid = flying;
    for (const t of st.txns || []) if (t.acct === a.id && !t.other && t.date > lastClose && t.date <= today) { if (t.a < 0) bought -= t.a; else paid += t.a; }
    bought = round2(bought); paid = round2(paid);
    const stmt = round2(Math.max(0, owe - bought + paid)), left = round2(Math.max(0, owe - bought)), lastDue = close ? dueOf(lastClose) : domOnOrAfter(addDays(lastClose, 1), due);
    const nextDue = close ? dueOf(nextClose) : domOnOrAfter(addDays(nextClose, 1), due);
    // the due dates of the statements after the next one, for the money calendar
    const later = n => { let ym = ymOf(close ? nextClose : nextDue); for (let i = 0; i < n; i++) ym = nextYm(ym); return close ? dueOf(onDom(ym, close)) : onDom(ym, due); };
    return { id: a.id, name: a.name, owe, stmt, left, paid: left < 0.5, lastClose, lastDue, late: left >= 0.5 && lastDue < today, nextClose, closesIn: daysFrom(today, nextClose), nextDue, dueGuessed: !due, later,
      // the payment to make next: the last statement's while it isn't paid, then the coming one's
      payNext: left >= 0.5 ? { due: lastDue, a: left, days: daysFrom(today, lastDue) } : { due: nextDue, a: owe, days: daysFrom(today, nextDue), estimate: true } };
  }
  const cardCycles = (st, today) => (st.accounts || []).filter(a => !a.other && !a.disconnected).map(a => cardCycle(st, a, today)).filter(Boolean);
  // What must be paid on this card before `by` (payday): the rest of the last statement when it is due before then
  // (or late), and everything owed when the next one is due before then too.
  function cardDueBy(c, by) {
    let n = 0;
    if (c.left >= 0.5 && c.lastDue < by) n += c.left;
    if (c.nextDue < by) n += Math.max(0, c.owe - c.left);
    return round2(n);
  }

  // ---------- the money calendar ----------
  // Day by day, your chequing balance for the next few weeks: pay coming in, bills and card payments going out, and
  // your usual everyday spending from chequing in between. Planned purchases (st.planned) and `extra` ones are added.
  // -> { start, daily, days: [{ date, bal, items }], low: { date, bal }, end }
  const NEED_CUSHION = 100;   // below this the calendar calls the day tight
  const FAR = 180;            // how far ahead the calendar can look: about six months
  function forecast(st, today, { days = 42, extra = [] } = {}) {
    const own = (st.accounts || []).filter(a => !a.other && !a.csv && !a.disconnected);
    const chq = own.filter(a => a.type === 'Chequing'), chqIds = new Set(chq.map(a => a.id));
    // 0 days is today only: the month's end asked on its last day. (0 used to mean the 42-day default, so on Dec 31
    // "how the month ends" counted January's rent, the February one too, and said chequing ends the month below zero.)
    days = days === 0 ? 0 : Math.max(1, Math.min(FAR, Math.round(+days) || 42));
    // every month the calendar reaches (it used to stop after three, so a 90-day calendar could miss its last bills)
    const start = round2(chq.reduce((s, a) => s + inHome(st, a), 0)), end = addDays(today, days), months = Math.ceil(days / 28) + 1;
    const ev = new Map(), add = (date, n, a, kind, more = {}) => { if (date < today || date > end || !a) return; if (!ev.has(date)) ev.set(date, []); ev.get(date).push({ n, a: round2(a), kind, ...more }); };
    // Pay: the next payday, then the ones after it
    const p = payday(st, today);
    // (payday() lists them, so a payday that a weekend moves to the Friday is drawn once, on the Friday)
    // pay that never lands in a chequing-type account (kept in a savings one you spend from) adds the whole pay, as before
    // the next one from your hours when Home it sends them (X3): the chequing part grows or shrinks with the pay
    const hp = p && st.hours ? payFromHours(st, today) : null, scale = hp && hp.basis === 'hours' && p.amount > 0 ? hp.expected / p.amount : 1;
    if (p) for (const d of p.coming.slice(0, 40)) { if (d > end) break; add(d, p.name, round2((p.toChq > 0 ? p.toChq : p.amount) * (d === p.next ? scale : 1)), 'pay', d === p.next && scale !== 1 ? { hours: hp.hours } : {}); }
    // Bills paid from chequing (or from an account Budget it can't tell), month after month. Card bills are in the card payment.
    const cardIds = new Set(own.filter(a => a.type === 'Credit card').map(a => a.id)), billKeys = new Set();
    for (const b of upcoming(st, today)) {
      for (const k of billNames(b)) billKeys.add(k);   // every name its charges carry, so rent paid as an e-Transfer isn't "everyday spending" too
      if (b.acct && (cardIds.has(b.acct) || (!chqIds.has(b.acct) && own.some(a => a.id === b.acct)))) continue;
      // A late one is paid today, and it still comes again after that: the payments after the missed one stay on the
      // calendar (they used to drop off it for as long as the bill was late).
      if (b.late) add(today, b.n, -b.a, 'bill', { late: true });
      if (b.every === 'year') { add(b.due, b.n, -b.a, 'bill'); continue; }
      if (GAP[b.every]) { for (const d of dueDays(b, b.late ? addDays(b.due, 1) : b.due, end)) add(d, b.n, -b.a, 'bill'); continue; }
      let ym = ymOf(b.late ? b.next || b.due : b.due);
      for (let i = 0; i < months; i++, ym = nextYm(ym)) add(`${ym}-${pad(billDom(b, ym))}`, b.n, -b.a, 'bill');
    }
    // Your share of house bills a housemate pays, on the day each one comes (you send it to them about then)
    for (const b of houseDue(st, today, addDays(end, 1), upcoming(st, today))) add(b.due, b.n, -b.a, 'bill', { house: true });
    // Card payments: on their due dates when you typed them, otherwise in about two weeks (marked as a guess)
    const T0 = new Date(today + 'T12:00:00').getTime(), since90 = ymd(new Date(T0 - 90 * 864e5));
    for (const a of own.filter(x => x.type === 'Credit card')) {
      const monthly = round2(mine(st).filter(t => t.acct === a.id && t.a < 0 && t.date > since90 && t.date <= today).reduce((s, t) => s - t.a, 0) / 3);
      const c = cardCycle(st, a, today), name = (a.name || 'Card') + ' payment';
      if (c) {
        if (c.left >= 0.5) add(c.late ? today : c.lastDue, name, -c.left, 'card', { late: c.late });
        add(c.nextDue, name, -Math.max(0, c.owe - c.left), 'card', { estimate: true });
        for (let i = 1; i < months; i++) add(c.later(i), name, -monthly, 'card', { estimate: true });
      } else {
        const owe = Math.max(0, -inHome(st, a) - flyingTo(st, a.id, today)); if (!owe) continue;
        add(addDays(today, 14), name, -owe, 'card', { guess: true });
        for (let d = 44; d <= days; d += 30) add(addDays(today, d), name, -monthly, 'card', { guess: true, estimate: true });
      }
    }
    // A card payment the card already shows leaves chequing in the next day or two: drawn today, so it isn't missed
    for (const f of cardPaysInFlight(st, today)) if (f.side === 'card') { const a = own.find(x => x.id === f.card); add(today, (a && a.name || 'Card') + ' payment', -f.a, 'card', { inFlight: true }); }
    // Everyday spending straight from chequing (debit, e-Transfers out), on a usual day: the last 8 weeks, bills left out
    const since56 = ymd(new Date(T0 - 56 * 864e5)), first = mine(st).filter(t => chqIds.has(t.acct)).reduce((m, t) => t.date < m ? t.date : m, today);
    const span = Math.max(14, Math.min(56, daysFrom(first, today)));
    const daily = round2(mine(st).filter(t => chqIds.has(t.acct) && t.a < 0 && t.date > since56 && t.date <= today && !NOT_SPENDING.includes(t.c) && !billKeys.has(norm(t.m)) && !t.tap && !(t.splitMatch && t.splitMatch.kind === 'settle'))
      .reduce((s, t) => s - t.a, 0) / span);
    for (const x of (st.planned || []).concat(extra)) if (x && x.a > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date || '')) add(x.date, x.n || 'Planned', -x.a, 'planned', x.id ? { id: x.id } : {});
    const out = []; let bal = start, low = null;
    for (let i = 0; i <= days; i++) {
      const date = addDays(today, i), items = (ev.get(date) || []).sort((x, y) => y.a - x.a);
      if (i > 0) bal -= daily;   // today's spending is already in the balance
      for (const x of items) bal += x.a;
      bal = round2(bal);
      out.push({ date, bal, items });
      if (!low || bal < low.bal) low = { date, bal };
    }
    return { start, daily, days: out, low, end: bal, tight: low ? low.bal < NEED_CUSHION : false, cushion: NEED_CUSHION, payday: p, noChequing: !chq.length };
  }
  // "Can I afford $300 this Friday?" The calendar with that purchase in, and its lowest point from that day on.
  // A day past the six weeks stretches the calendar to two weeks after it (it used to answer nothing at all, and the
  // page and the assistant tool both broke on that). Past about six months is too far to tell: `far` says so, and
  // the answer is for the last day the calendar reaches.
  function afford(st, today, amount, date, days = 42) {
    amount = round2(Math.abs(+amount || 0)); if (!date || date < today) date = today;
    const far = daysFrom(today, date) > FAR - 14; if (far) date = addDays(today, FAR - 14);
    days = Math.max(days, daysFrom(today, date) + 14);
    const before = forecast(st, today, { days }), after = forecast(st, today, { days, extra: [{ n: 'This purchase', a: amount, date }] });
    // the lowest point from that day on, with the purchase and without it (the "without" used to be the lowest of the
    // whole calendar, so a purchase next month was compared with a low from this week)
    const lowOf = f => { const m = f.days.filter(d => d.date >= date).reduce((m, d) => !m || d.bal < m.bal ? d : m, null); return m && { date: m.date, bal: m.bal }; };
    const lowAfter = lowOf(after);
    return { amount, date, ok: !!lowAfter && lowAfter.bal >= 0, comfy: !!lowAfter && lowAfter.bal >= NEED_CUSHION, low: lowAfter && { date: lowAfter.date, bal: lowAfter.bal }, lowBefore: lowOf(before), noChequing: before.noChequing, ...(far ? { far: true } : {}) };
  }

  // ---------- money coming back (refunds) ----------
  // A charge marked "money coming back" (t.refund = { a, since }) is ticked off when a credit arrives: the same place
  // with up to that amount, or anywhere with exactly that amount (a work expense paid back), after the charge.
  // The credit takes the charge's category, so the two cancel out. Returns how many were matched.
  const nameLike = (x, y) => { x = norm(x); y = norm(y); if (!x || !y) return false; if (x === y || x.includes(y) || y.includes(x)) return true;
    const w = s => s.split(' ').filter(v => v.length >= 3 && !/^(the|and|inc|ltd|store|shop|www|com|pos|purchase)$/.test(v));
    const a = w(x), b = w(y); return !!a.length && !!b.length && (b.includes(a[0]) || a.includes(b[0])); };
  function matchRefunds(st) {
    let n = 0; const taken = new Set((st.txns || []).filter(t => t.refundOf).map(t => t.id));
    for (const t of mine(st)) {
      const r = t.refund; if (!r || r.got || r.off) continue;
      const want = round2(+r.a || -t.a);
      const pool = mine(st).filter(u => u.a > 0 && !taken.has(u.id) && !u.pair && u.date >= t.date && u.id !== t.id && daysFrom(t.date, u.date) <= 120);
      const u = pool.find(u => nameLike(u.m, t.m) && u.a <= want + 0.005) || pool.find(u => Math.abs(u.a - want) < 0.005);
      if (!u) continue;
      r.got = u.id; r.on = u.date; r.amt = u.a; u.refundOf = t.id; taken.add(u.id);
      if (!u.set) u.c = t.c;
      u.fresh = false; n++;
    }
    return n;
  }
  // Charges still waiting for money back, oldest first. Two weeks with nothing is "late" (shown under Needs you).
  const REFUND_DAYS = 14;
  const refundsWaiting = (st, today) => mine(st).filter(t => t.refund && !t.refund.got && !t.refund.off)
    .map(t => { const days = daysFrom(t.refund.since || t.date, today); return { id: t.id, m: showName(t.m), a: round2(+t.refund.a || -t.a), date: t.date, days, late: days >= REFUND_DAYS }; })
    .sort((a, b) => a.date.localeCompare(b.date));

  // ---------- return-by and warranty dates ----------
  // On a purchase: t.returnBy (with a reminder two days before) and t.warranty (kept with the receipt photo).
  const RETURN_WARN = 2;
  const returnsDue = (st, today) => mine(st).filter(t => t.returnBy && !t.returned && t.returnBy >= today)
    .map(t => ({ id: t.id, m: showName(t.m), a: -t.a, by: t.returnBy, days: daysFrom(today, t.returnBy), receipt: !!t.receipt })).sort((a, b) => a.by.localeCompare(b.by));
  const warranties = (st, today) => mine(st).filter(t => t.warranty && t.warranty >= today)
    .map(t => ({ id: t.id, m: showName(t.m), a: -t.a, date: t.date, until: t.warranty, receipt: !!t.receipt })).sort((a, b) => a.until.localeCompare(b.until));

  // ---------- purchases caught from the phone (Apple Pay shortcut) ----------
  // A tap is added right away (t.tap) and waits for the bank. When the bank's own copy arrives it is merged into the
  // tap, never added beside it: same amount (or close, at the same place), the same card when the tap named one, and
  // within a few days. Returns the tap that this bank charge is, or null.
  const TAP_DAYS = 4;
  function tapFor(st, f, m) {
    const taps = (st.txns || []).filter(t => t.tap && !t.plaidId && !t.other && Math.abs(daysFrom(t.date, f.date)) <= TAP_DAYS && (!t.tap.acct || t.tap.acct === f.acct));
    const score = t => { const same = Math.abs(t.a - f.a) < 0.005, like = nameLike(t.m, m), close = f.a < 0 && Math.abs(f.a - t.a) <= Math.abs(t.a) * 0.3;
      return same && like ? 4 : same && t.tap.acct ? 3 : like && close && t.tap.acct ? 2 : same ? 1 : 0; };
    let best = null, bs = 0, ties = 0;
    for (const t of taps) { const s = score(t); if (s > bs) { best = t; bs = s; ties = 1; } else if (s && s === bs) ties++; }
    // the same amount and nothing else to go on only counts when it's the one tap that could be it
    return !best || (bs === 1 && ties > 1) ? null : best;
  }
  // The other way round: a tap that comes in after the bank already sent the charge (the shortcut ran late)
  function bankFor(st, tap) {
    return (st.txns || []).find(t => t.plaidId && !t.other && !t.tapped && Math.abs(t.a - tap.a) < 0.005 && Math.abs(daysFrom(t.date, tap.date)) <= TAP_DAYS
      && (!tap.tap.acct || t.acct === tap.tap.acct) && (nameLike(t.m, tap.m) || tap.tap.acct)) || null;
  }
  // Taps the bank never sent after a week: a declined payment, or one the bank shows under another name
  const tapsWaiting = (st, today) => (st.txns || []).filter(t => t.tap && !t.plaidId && !t.other)
    .map(t => ({ id: t.id, m: t.m, a: -t.a, date: t.date, days: daysFrom(t.date, today), late: daysFrom(t.date, today) >= 7 }));
  // Which of your cards a Wallet card name is: the last 4 digits, or its name
  function cardFor(st, name) {
    const s = String(name || '').toLowerCase(); if (!s) return null;
    const cards = (st.accounts || []).filter(a => !a.other && !a.disconnected && ['Credit card', 'Chequing'].includes(a.type));
    const byMask = cards.filter(a => a.mask && s.includes(String(a.mask)));
    if (byMask.length === 1) return byMask[0];
    const saved = (st.tapCards || {})[s]; if (saved && cards.some(a => a.id === saved)) return cards.find(a => a.id === saved);
    const byName = cards.filter(a => [a.name, a.bankName, a.inst].some(n => n && nameLike(n, s)));
    return byName.length === 1 ? byName[0] : null;
  }

  // ---------- reports ----------
  // Needs, wants and savings: what has to be paid, what is a choice, and what is kept.
  const NEEDS = ['groceries', 'home', 'transport', 'health', 'education', 'fees', 'pets'];
  const needOf = c => NEEDS.includes(topOf(c));
  // Any date range: money in and out, by category (main ones, with the smaller ones inside), by place, and needs/wants.
  function report(st, from, to) {
    const list = mine(st).filter(t => t.date >= from && t.date <= to), out = list.filter(t => t.a < 0 && !NOT_SPENDING.includes(t.c));
    // money back on a purchase lowers that category (a return at the same store), like the budgets count it
    const back = list.filter(t => t.a > 0 && !NOT_SPENDING.includes(t.c));
    let earned = 0; for (const t of list) if (t.c === 'income') earned += t.a;
    const cats = new Map(), places = new Map();
    for (const t of out.concat(back)) {
      const top = topOf(t.c), x = cats.get(top) || { cat: top, name: catName(top), spent: 0, kids: new Map() };
      x.spent -= t.a; if (t.c !== top) x.kids.set(t.c, (x.kids.get(t.c) || 0) - t.a); cats.set(top, x);
      // money back at a place comes off that place too (a top that went back isn't one of the top places)
      const k = showName(t.m), y = places.get(k) || { name: k, total: 0, count: 0, cat: t.c }; y.total -= t.a; if (t.a < 0) y.count++; places.set(k, y);
    }
    const all = [...cats.values()].map(x => ({ cat: x.cat, name: x.name, spent: round2(x.spent), need: needOf(x.cat), kids: [...x.kids].map(([c, v]) => ({ cat: c, name: catName(c), spent: round2(v) })).sort((a, b) => b.spent - a.spent) }));
    const byCat = all.filter(x => x.spent > 0.005).sort((a, b) => b.spent - a.spent);
    // Money back in these dates on something bought before them (a November top returned in December) still comes off
    // what went out, as it does in the month's money out. It used to drop out, so December read $59.99 more here than
    // in spending_summary. It is listed as back, so the categories still add up to the total.
    const before = all.filter(x => x.spent < -0.005).map(x => ({ cat: x.cat, name: x.name, amount: round2(-x.spent) }));
    const spentAll = round2(Math.max(0, all.reduce((s, x) => s + x.spent, 0))), needs = round2(Math.min(spentAll, Math.max(0, all.filter(x => x.need).reduce((s, x) => s + x.spent, 0))));
    earned = round2(earned);
    const kept = round2(earned - spentAll);
    const pct = v => earned > 0 ? Math.round(v / earned * 100) : null;
    return { from, to, days: daysFrom(from, to) + 1, earned, spent: spentAll, kept, byCat, back: before,
      places: [...places.values()].filter(x => x.count).map(x => ({ ...x, total: round2(x.total) })).filter(x => x.total > 0.005).sort((a, b) => b.total - a.total),
      nww: { needs, wants: round2(spentAll - needs), savings: Math.max(0, kept), pct: { needs: pct(needs), wants: pct(spentAll - needs), savings: pct(Math.max(0, kept)) } } };
  }
  // A short recap of a month, for the 1st of the next one: how it went, and against the month before.
  function recap(st, ym) {
    const r = report(st, ym + '-01', onDom(ym, 31)), p = report(st, prevYm(ym) + '-01', onDom(prevYm(ym), 31));
    const top = r.byCat[0] || null, moved = r.byCat.map(c => ({ ...c, was: (p.byCat.find(x => x.cat === c.cat) || { spent: 0 }).spent })).map(c => ({ name: c.name, diff: round2(c.spent - c.was) }))
      .filter(c => Math.abs(c.diff) >= 25).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0] || null;
    return { ym, earned: r.earned, spent: r.spent, kept: r.kept, top: top && { name: top.name, spent: top.spent }, place: r.places[0] ? { name: r.places[0].name, total: r.places[0].total } : null,
      vsLast: p.spent ? round2(r.spent - p.spent) : null, moved, nww: r.nww };
  }

  // ---------- needs you ----------
  // Refunds that are late, returns due soon, taps the bank hasn't sent and card payments due: one list for Home.
  const niceDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
  function needsYou(st, today) {
    const out = [];
    for (const r of refundsWaiting(st, today)) if (r.late) out.push({ kind: 'refund', id: r.id, title: `No money back yet from ${r.m}`, body: `${dollars(r.a)} expected, ${r.days} days ago.` });
    for (const r of returnsDue(st, today)) if (r.days <= RETURN_WARN) out.push({ kind: 'return', id: r.id, title: `Return ${r.m} ${r.days === 0 ? 'today' : r.days === 1 ? 'by tomorrow' : 'in ' + r.days + ' days'}`, body: `Last day ${niceDay(r.by)}.` });
    for (const t of tapsWaiting(st, today)) if (t.late) out.push({ kind: 'tap', id: t.id, title: `The bank never sent ${t.m}`, body: `${dollars(t.a)} tapped ${t.days} days ago. Declined, or under another name? Remove it or keep it.` });
    for (const c of cardCycles(st, today)) if (c.left >= 0.5 && c.payNext.days <= 5) out.push({ kind: 'card', id: c.id, title: c.late ? `${c.name} payment is late` : `Pay ${c.name} by ${niceDay(c.lastDue)}`, body: `${dollars(c.left)} left on the statement.` });
    const seen = new Set(st.dismissed || []);
    for (const x of renewNudges(st, today).concat(roomNudges(st, today))) if (!seen.has(x.key)) out.push(x);
    const pc = payCheck(st, today), pk = pc && `pay:${pc.date}`;
    if (pc && !seen.has(pk)) out.push({ kind: 'pay', key: pk, title: `This pay was ${dollars(Math.abs(pc.diff))} ${pc.diff < 0 ? 'less' : 'more'} than ${pc.from === 'hours' ? 'your hours say' : 'your usual'}`, body: `${dollars(pc.a)} came in on ${niceDay(pc.date)}. ${pc.from === 'hours' ? 'Your shifts' : 'Your last few paydays'} said about ${dollars(pc.expected)}.` });
    return out;
  }


  // ---------- registered accounts: TFSA, RRSP and FHSA room (v1.14.0) ----------
  // You type each one's room once, from CRA My Account, and which of your accounts it is. Budget it counts what went in
  // and what came out of those accounts since that day, and shows the room left. It only counts: no tax advice.
  // st.room = { tfsa: { room, since: 'YYYY-MM-DD', accts: [ids], adj: [{ d, a, note }] }, rrsp: {...}, fhsa: {...} }
  const REG = [{ id: 'tfsa', name: 'TFSA' }, { id: 'rrsp', name: 'RRSP' }, { id: 'fhsa', name: 'FHSA' }];
  const REG_RE = { tfsa: /\b(tfsa|celi)\b/i, rrsp: /\b(rrsp|reer|rsp)\b/i, fhsa: /\b(fhsa|celiapp)\b/i };
  // growth inside the account isn't money you put in
  const NOT_PUT = /\b(interest|int(?:erest)? paid|dividend|div|distribution|reinvest\w*|capital gain|gain|rebate|fee|bonus|cashback|adjustment)\b/i;
  // The RRSP deadline for a tax year: the 60th day of the next year, moved to the Monday when it falls on a weekend
  // (March 1, 2027 for 2026).
  function rrspDeadline(year) {
    let d = addDays(`${+year + 1}-01-01`, 59); const w = new Date(d + 'T12:00:00').getDay();
    if (w === 6) d = addDays(d, 2); else if (w === 0) d = addDays(d, 1);
    return d;
  }
  // Accounts whose name says what kind they are ("TFSA", "RRSP"...), for the first time you set one up
  const regGuess = (st, kind) => (st.accounts || []).filter(a => !a.other && REG_RE[kind].test(`${a.name} ${a.type || ''}`)).map(a => a.id);
  function roomOf(st, today) {
    const out = [];
    for (const k of REG) {
      const r = (st.room || {})[k.id]; if (!r || !(r.room >= 0)) continue;
      const since = r.since || `${today.slice(0, 4)}-01-01`, ids = new Set(r.accts || []);
      let put = 0, took = 0; const moves = [];
      for (const t of mine(st)) {
        if (!ids.has(t.acct) || t.date < since || t.date > today || t.pending) continue;
        if (t.a > 0 && !NOT_PUT.test(t.m)) { put += t.a; moves.push({ date: t.date, a: t.a, m: t.m }); }
        else if (t.a < 0 && (t.c === 'transfer' || /withdraw|transfer|w\/d/i.test(t.m)) && !NOT_PUT.test(t.m)) { took -= t.a; moves.push({ date: t.date, a: t.a, m: t.m }); }
      }
      for (const x of r.adj || []) if (x.d >= since && x.d <= today) { if (x.a > 0) put += x.a; else took -= x.a; moves.push({ date: x.d, a: x.a, m: x.note || 'Added by hand', hand: true }); }
      put = round2(put); took = round2(took);
      const left = round2(r.room - put);
      // A TFSA withdrawal comes back as room on January 1 of next year, not before. An RRSP or FHSA one doesn't come back.
      const back = k.id === 'tfsa' ? took : 0;
      out.push({ kind: k.id, name: k.name, room: r.room, since, put, took, left, back, over: left < 0, near: left >= 0 && left < Math.min(500, r.room * 0.1),
        accts: [...ids], moves: moves.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20), year: +since.slice(0, 4),
        ...(k.id === 'rrsp' ? { deadline: rrspDeadline(+today.slice(0, 4) - (today <= rrspDeadline(+today.slice(0, 4) - 1) ? 1 : 0)) } : {}) });
    }
    return out;
  }
  // Heads-ups: over the room, a new year (time to read the new room from CRA), and the RRSP deadline 14 days ahead.
  function roomNudges(st, today) {
    const out = [], y = +today.slice(0, 4);
    for (const r of roomOf(st, today)) {
      if (r.over) out.push({ kind: 'room', key: `room:over:${r.kind}:${r.since}`, title: `Over your ${r.name} room by ${dollars(-r.left)}`, body: `${dollars(r.put)} went in since ${niceDay(r.since)}, and the room was ${dollars(r.room)}. Check it in CRA My Account.` });
      if (r.year < y && today.slice(5) <= '01-31') out.push({ kind: 'room', key: `room:new:${r.kind}:${y}`, title: `New year: update your ${r.name} room`, body: `CRA My Account shows ${y}’s room. Type it in Plans so the count starts over.${r.back > 0 ? ` ${dollars(r.back)} you took out last year comes back as room.` : ''}` });
      if (r.kind === 'rrsp') { const d = daysFrom(today, r.deadline); if (d >= 0 && d <= 14 && r.left > 0) out.push({ kind: 'room', key: `room:rrsp:${r.deadline}`, title: `RRSP deadline ${d === 0 ? 'today' : niceDay(r.deadline)}`, body: `What goes in by then can count for ${+r.deadline.slice(0, 4) - 1}. ${dollars(r.left)} of room left.` }); }
    }
    return out;
  }

  // ---------- bank files: OFX and QFX (v1.14.0) ----------
  // The file most Canadian banks let you download (Quicken, Money or "OFX"). Each line carries the bank's own number
  // (FITID), so the same file imported twice adds nothing. -> { rows: [{ date, m, a, id }], bal, balDate, acct }
  function parseOfx(text) {
    text = String(text || '');
    const tag = (s, n) => { const m = new RegExp('<' + n + '>\\s*([^<\\r\\n]*)', 'i').exec(s); return m ? m[1].trim() : ''; };
    const day = v => { const m = /^(\d{4})(\d\d)(\d\d)/.exec(v || ''); return m ? toDate(`${m[1]}-${m[2]}-${m[3]}`) : null; };
    const dec = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&quot;/g, '"');
    const rows = [], re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTRS>)/gi;
    let m;
    while ((m = re.exec(text)) && rows.length < 20000) {
      const b = m[1], date = day(tag(b, 'DTPOSTED')), a = toNum(tag(b, 'TRNAMT'));
      if (!date || a === null) continue;
      const name = dec(tag(b, 'NAME')), memo = dec(tag(b, 'MEMO'));
      const desc = (name && memo && !name.includes(memo) && !memo.includes(name) ? `${name} ${memo}` : name || memo || 'Imported').replace(/\s+/g, ' ').trim();
      rows.push({ date, m: desc.slice(0, 80), a: round2(a), id: tag(b, 'FITID').slice(0, 60) || null });
    }
    const led = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i.exec(text);
    const bal = led ? toNum(tag(led[1], 'BALAMT')) : null;
    return { rows, bal: bal === null ? null : round2(bal), balDate: led ? day(tag(led[1], 'DTASOF')) : null, acct: tag(text, 'ACCTID').slice(-4), card: /<CCSTMTRS>/i.test(text) };
  }
  const isOfx = text => /<OFX>|OFXHEADER/i.test(String(text || '').slice(0, 4000));

  // ---------- pay that changes (v1.14.0) ----------
  // The deposits that are your pay (the payer that paid the most, at least twice, in the last 100 days), oldest first.
  function payList(st, today, back = 100) {
    const since = addDays(today, -back), by = new Map();
    for (const t of mine(st)) if (t.c === 'income' && t.a >= 100 && t.date >= since && t.date <= today) { const k = norm(t.m); if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
    const repeats = l => new Set(l.map(t => t.date)).size >= 2;
    let list = null; for (const l of by.values()) if (repeats(l) && (!list || l.reduce((s, t) => s + t.a, 0) > list.reduce((s, t) => s + t.a, 0))) list = l;
    return list ? list.sort((a, b) => a.date.localeCompare(b.date)) : null;
  }
  // One amount per payday (pay split between chequing and savings is one payday): [{ date, a }], oldest first
  function paydays(st, today, back = 200) {
    const list = payList(st, today, back); if (!list) return [];
    const m = new Map(); for (const t of list) m.set(t.date, round2((m.get(t.date) || 0) + t.a));
    // two deposits a day or two apart (the savings part a day late) are one payday
    const out = []; for (const [date, a] of [...m].sort((x, y) => x[0].localeCompare(y[0]))) { const p = out[out.length - 1]; if (p && daysFrom(p.date, date) <= 2) p.a = round2(p.a + a); else out.push({ date, a }); }
    return out;
  }
  const median = v => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
  // Pay counted per month (income only), the last `n` full months before today's
  function payMonths(st, today, n = 3) {
    const out = []; let ym = prevYm(ymOf(today));
    for (let i = 0; i < n; i++, ym = prevYm(ym)) out.push({ ym, pay: moneyIn(st, ym) });
    return out;
  }
  // What a month of pay is for planning budgets: what you typed ('set'), last month's real pay ('last') or the lowest
  // of the last three ('low3'). With nothing picked: what you typed, else last month's.
  const PAY_BASES = ['set', 'last', 'low3'];
  function payPlan(st, today) {
    const months = payMonths(st, today, 3), typed = +st.expectIncome || 0, had = months.filter(m => m.pay > 0);
    let basis = PAY_BASES.includes(st.payBasis) ? st.payBasis : typed ? 'set' : 'last';
    if (basis === 'low3' && had.length < 2) basis = typed ? 'set' : 'last';
    const amount = basis === 'set' ? typed : basis === 'last' ? months[0].pay : Math.min(...had.map(m => m.pay));
    return { basis, amount: round2(amount || 0), typed, months, low: had.length ? Math.min(...had.map(m => m.pay)) : 0 };
  }

  // ---------- your shifts predict your next pay (X3, with Home it) ----------
  // Home it sends the hours you work by day (st.hours = { days: { 'YYYY-MM-DD': 7.5 }, rate, from, at }). Pay usually
  // comes a few days after the hours it pays for, and neither app knows how many. So Budget it tries every lag from 0
  // to 14 days, adds up the hours between each payday and the one before (moved back by the lag), and keeps the lag
  // where pay per hour is steadiest. The next pay is then those hours times your usual take-home per hour.
  function hoursIn(h, from, to) { let s = 0; for (const [d, v] of Object.entries(h.days || {})) if (d > from && d <= to) s += +v || 0; return round2(s); }
  function payFit(st, today, skipLast) {
    const h = st.hours; if (!h || !h.days || !Object.keys(h.days).length) return null;
    let ps = paydays(st, today, 200); if (skipLast) ps = ps.slice(0, -1);
    const first = Object.keys(h.days).sort()[0];
    let best = null;
    for (let lag = 0; lag <= 14; lag++) {
      const r = [];
      for (let i = Math.max(1, ps.length - 6); i < ps.length; i++) {
        const from = addDays(ps[i - 1].date, -lag), to = addDays(ps[i].date, -lag); if (from < addDays(first, -1)) continue;
        const hrs = hoursIn(h, from, to); if (hrs >= 1) r.push(ps[i].a / hrs);
      }
      if (r.length < 2) continue;
      const mean = r.reduce((s, x) => s + x, 0) / r.length, cv = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / r.length) / mean;
      if (!best || cv < best.cv - 1e-9) best = { lag, cv, perHour: round2(median(r)), n: r.length };
    }
    return best && best.cv <= 0.2 ? best : null;
  }
  // -> { payday, hours, expected, perHour, basis: 'hours' | 'rate' | 'average', gross } or null without hours
  function payFromHours(st, today) {
    const h = st.hours; if (!h || !h.days) return null;
    const p = payday(st, today); if (!p) return null;
    const fit = payFit(st, today), last = p.last;
    if (fit) {
      const hrs = hoursIn(h, addDays(last, -fit.lag), addDays(p.next, -fit.lag));
      return { payday: p.next, hours: hrs, expected: round2(hrs * fit.perHour), perHour: fit.perHour, lag: fit.lag, basis: 'hours', usual: p.amount };
    }
    // Not enough paydays with hours yet: say the hours, and the pay before deductions when Home it knows the rate
    const hrs = hoursIn(h, addDays(last, -7), addDays(p.next, -7)), gross = h.rate > 0 ? round2(hrs * h.rate) : null;
    return { payday: p.next, hours: hrs, expected: p.amount, perHour: null, basis: gross != null ? 'rate' : 'average', gross, usual: p.amount };
  }
  // The pay that came in the last 5 days against what was expected: from the hours when Home it sends them, else
  // against your usual pay. -> { date, a, expected, diff, from: 'hours' | 'usual' } when it is off by $20 and 3% or more.
  function payCheck(st, today) {
    const ps = paydays(st, today, 200), last = ps[ps.length - 1]; if (!last || daysFrom(last.date, today) > 5 || ps.length < 3) return null;
    let expected = null, from = 'usual';
    const fit = st.hours && st.hours.days ? payFit(st, today, true) : null;
    if (fit) { const prev = ps[ps.length - 2], hrs = hoursIn(st.hours, addDays(prev.date, -fit.lag), addDays(last.date, -fit.lag)); if (hrs > 0) { expected = round2(hrs * fit.perHour); from = 'hours'; } }
    if (expected == null) expected = round2(median(ps.slice(-7, -1).map(x => x.a)));
    const diff = round2(last.a - expected);
    return Math.abs(diff) >= 20 && Math.abs(diff) >= expected * 0.03 ? { date: last.date, a: last.a, expected, diff, from } : null;
  }

  // ---------- trials and yearly renewals (v1.14.0) ----------
  // st.trials = [{ id, n, ends: 'YYYY-MM-DD', price, every: 'month' | 'year' }]. A trial stays listed until a week
  // after it ends (by then its charge has come, or you cancelled it).
  const TRIAL_WARN = 2, RENEW_WARN = 14;
  const trialsOf = (st, today) => (st.trials || []).filter(x => daysFrom(x.ends, today) <= 7).map(x => ({ ...x, days: daysFrom(today, x.ends) })).sort((a, b) => a.ends.localeCompare(b.ends));
  function renewNudges(st, today) {
    const out = [];
    for (const x of trialsOf(st, today)) if (x.days >= 0 && x.days <= TRIAL_WARN) out.push({ kind: 'trial', id: x.id, key: `trial:${x.id}:${x.ends}`, title: `${x.n} trial ends ${x.days === 0 ? 'today' : x.days === 1 ? 'tomorrow' : niceDay(x.ends)}`,
      body: x.price > 0 ? `Then ${dollars(x.price)} ${x.every === 'year' ? 'a year' : 'a month'}. Cancel before then if you don’t want it.` : 'Cancel before then if you don’t want it.' });
    for (const b of upcoming(st, today)) if (b.every === 'year' && !b.paid && b.days >= 0 && b.days <= RENEW_WARN)
      out.push({ kind: 'renew', id: b.key, key: `renew:${b.key}:${b.due}`, title: `${b.n} renews ${b.days === 0 ? 'today' : b.days === 1 ? 'tomorrow' : niceDay(b.due)}`, body: `${dollars(b.a)} for another year. Still using it?` });
    return out;
  }

  // ---------- tax time (v1.14.0) ----------
  // Ready-made tags for what goes on a tax return: medical, donations, work costs. The year's page totals each with
  // its receipts, and points out charges that look like one but aren't tagged. It totals; it doesn't say what you can claim.
  const TAX_TAGS = [{ tag: 'medical', name: 'Medical', cats: ['pharmacy', 'doctor'] }, { tag: 'donation', name: 'Donations', re: /\b(donat\w*|charit\w*|foundation|red cross|unicef|food bank|church|mosque|temple|gurdwara|synagogue|canadahelps|world vision|salvation army|sickkids|united way)\b/i }, { tag: 'work', name: 'Work costs' }];
  function taxSummary(st, year) {
    const y = String(year), list = mine(st).filter(t => t.date.slice(0, 4) === y);
    const groups = TAX_TAGS.map(k => {
      const rows = list.filter(t => (t.tags || []).includes(k.tag));
      const total = round2(-rows.reduce((s, t) => s + t.a, 0));
      const maybe = list.filter(t => t.a < 0 && !(t.tags || []).includes(k.tag) && !(t.notTax || []).includes(k.tag) && ((k.cats && k.cats.includes(t.c)) || (k.re && k.re.test(t.m))));
      return { tag: k.tag, name: k.name, total: Math.max(0, total), count: rows.length, receipts: rows.filter(t => t.receipt).length,
        rows: rows.map(t => ({ id: t.id, date: t.date, m: t.m, a: t.a, receipt: !!t.receipt, note: t.note || '' })).sort((a, b) => a.date.localeCompare(b.date)),
        maybe: maybe.map(t => ({ id: t.id, date: t.date, m: t.m, a: t.a })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30) };
    });
    return { year: +y, groups, total: round2(groups.reduce((s, g) => s + g.total, 0)) };
  }
  function taxCsv(st, year) {
    const q = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const x = taxSummary(st, year), lines = ['Kind,Date,Description,Amount,Receipt,Note'];
    for (const g of x.groups) for (const r of g.rows) lines.push([g.name, r.date, q(r.m), (-r.a).toFixed(2), r.receipt ? 'yes' : 'no', q(r.note)].join(','));
    return lines.join('\n') + '\n';
  }

  // ---------- tax pot for driving money (X2, with Drive it) ----------
  // Drive it sends what to set aside from each week's driving pay (st.taxPot[key].weeks). Budget it keeps a goal for it
  // whose target is everything set aside so far and whose saved is what you moved. What isn't moved yet is still in
  // chequing, so safe to spend holds it back.
  const potKey = (from, year) => norm(from || 'drive it').replace(/[^a-z0-9]+/g, '-') + ':' + year;
  const potTotal = p => round2(Object.values((p && p.weeks) || {}).reduce((s, v) => s + (+v || 0), 0));
  function potsHeld(st) {
    const out = [];
    for (const g of st.goals || []) if (g.pot && (st.taxPot || {})[g.pot]) { const held = round2(g.target - goalSaved(st, g)); if (held >= 0.5) out.push({ n: g.n, a: held, goal: g.id }); }
    return out;
  }

  // ---------- points and streaks (X9) ----------
  // Budget it counts what it already knows, in plain numbers. Points: each week under your budgets (10), each move to
  // savings (10), each charge you sorted (1), each month every bill was paid (20). Streaks: weeks in a row under your
  // budgets, weeks in a row never short before payday (from the day Budget it started counting), and months in a row
  // every bill was paid. st.pts = [{ k: 'save' | 'sort', d }], st.safeDays = { 'YYYY-MM-DD': 1 | 0 }.
  const PTS = { week: 10, save: 10, sort: 1, bills: 20 };
  const monday = d => addDays(d, -((new Date(d + 'T12:00:00').getDay() + 6) % 7));
  function weeksUnder(st, today, n = 26) {
    const ids = counted(st).filter(c => everyday(c)); if (!ids.length) return [];
    const cover = new Set(ids.flatMap(c => groupOf(c))), weekly = ids.reduce((s, c) => s + (st.budgets[c] || 0), 0) * 12 / 52;
    const firstTx = mine(st).reduce((m, t) => t.date < m ? t.date : m, today), since = Object.values(st.budgetSince || {}).sort()[0];
    const start = since && since + '-01' > firstTx ? since + '-01' : firstTx;
    const out = [], thisMon = monday(today);
    for (let i = n; i >= 1; i--) {
      const from = addDays(thisMon, -7 * i), to = addDays(from, 6); if (from < start) continue;
      const spentW = round2(-mine(st).filter(t => t.date >= from && t.date <= to && cover.has(t.c)).reduce((s, t) => s + t.a, 0));
      out.push({ from, to, spent: spentW, limit: round2(weekly), under: spentW <= weekly });
    }
    return out;
  }
  function monthsBillsPaid(st, today, n = 12) {
    const out = [], first = mine(st).reduce((m, t) => t.date < m ? t.date : m, today);
    let ym = prevYm(ymOf(today));
    for (let i = 0; i < n; i++, ym = prevYm(ym)) {
      if (ym <= ymOf(first)) break;   // a month needs its whole history to say
      const rows = monthBills(st, today, ym).filter(b => !b.card);
      if (rows.length) out.unshift({ ym, all: rows.every(b => b.paid) });
    }
    return out;
  }
  const runOf = (list, ok) => { let n = 0; for (let i = list.length - 1; i >= 0 && ok(list[i]); i--) n++; return n; };
  function points(st, today) {
    const weeks = weeksUnder(st, today), months = monthsBillsPaid(st, today), awards = [];
    for (const w of weeks) if (w.under) awards.push({ k: 'week', d: addDays(w.to, 1), n: PTS.week });
    for (const m of months) if (m.all) awards.push({ k: 'bills', d: nextYm(m.ym) + '-01', n: PTS.bills });
    for (const x of st.pts || []) if (PTS[x.k] && x.d <= today) awards.push({ k: x.k, d: x.d, n: PTS[x.k] });
    const mon = monday(today), week = awards.filter(a => a.d >= mon && a.d <= today).reduce((s, a) => s + a.n, 0), total = awards.reduce((s, a) => s + a.n, 0);
    // weeks never short before payday: a week counts once at least 4 of its days were looked at and none was short
    const sd = st.safeDays || {}, safeWeeks = [];
    for (let i = 26; i >= 1; i--) { const from = addDays(mon, -7 * i), ds = Array.from({ length: 7 }, (_, j) => sd[addDays(from, j)]).filter(v => v !== undefined); if (ds.length >= 4) safeWeeks.push(ds.every(v => v)); else if (safeWeeks.length) safeWeeks.push(null); }
    while (safeWeeks.length && safeWeeks[safeWeeks.length - 1] === null) safeWeeks.pop();
    const streaks = [
      { key: 'under', name: 'Weeks under budget', count: runOf(weeks, w => w.under), unit: 'week' },
      { key: 'safe', name: 'Weeks never short before payday', count: runOf(safeWeeks, v => v === true), unit: 'week' },
      { key: 'bills', name: 'Months every bill was paid', count: runOf(months, m => m.all), unit: 'month' }];
    const by = k => awards.filter(a => a.k === k).length;
    return { week: { start: mon, points: week }, total, streaks, counts: { weeks: by('week'), saves: by('save'), sorted: by('sort'), billMonths: by('bills') }, budgets: weeks.length > 0 };
  }
  // Notes for points that come from something you did (a move to savings, a sorted charge). Kept to the last 3,000.
  const notePts = (st, k, d, n = 1) => { st.pts = (st.pts || []).concat(Array.from({ length: Math.min(n, 500) }, () => ({ k, d }))).slice(-3000); };
  // One look a day at safe to spend, for the "never short" streak. -> true when it noted something new
  function noteSafeDay(st, today) {
    if (st.safeDays && st.safeDays[today] !== undefined) return false;
    const s = safeToSpend(st, today); if (!s) return false;
    const keep = {}; for (const [d, v] of Object.entries(st.safeDays || {})) if (daysFrom(d, today) <= 200) keep[d] = v;
    keep[today] = s.amount >= 0 ? 1 : 0; st.safeDays = keep; return true;
  }

  const api = { dollars, niceDay, WANTS, wantsWeek, cardPays, monthBills, repeatOf, comingUp, billDom, monthEnd, saveMove, spendCheck, debtsOf, KEEP_SAFE, houseDue, addDays, daysFrom, cardCycle, cardCycles, cardDueBy, cardPaysInFlight, apartNames, moneyInCat, recheckMoneyIn, forecast, afford, nameLike, matchRefunds, refundsWaiting, REFUND_DAYS, returnsDue, warranties, RETURN_WARN, tapFor, bankFor, tapsWaiting, cardFor, NEEDS, needOf, report, recap, needsYou,
    parentOf, topOf, kids, groupOf, counted, isHome, everyday, CURRENCIES, homeCur, rate, inHome, missingRates, convertTxn, reconvert, plaidBills, holdings, plaidHoldings, worth, noteWorth, worthSeries, payoff, payFor, yearReview, useCats, lastCat, lastCats, noteLast, matchTransfers, payday, safeToSpend, goalSaved, tagTotals, week, alerts, lowChequing, toCsv, ruleName, CATS, CAT_IDS, NOT_SPENDING, catName, round2, ymd, ymOf, ymNow, prevYm, nextYm, daysIn, dayOf, monthsBetween,
    mine, spent, spentBy, limit, budgeted, totals, perDay, moneyOut, moneyIn, budgetState, budgetStatus,
    baseName, nice, niceAcct, loanBill, showName, norm, ruleCat, guessCat, plaidCat, pickCat, parseQuick, csvRows, parseCsv, toDate, bills, billPaid, upcoming, GAP, okEvery, perYear, everyText, dueDays, dueOn, REMIND_DAYS, remindDays, billNudges, goalMonthly, topMerchants,
    REG, rrspDeadline, regGuess, roomOf, roomNudges, parseOfx, isOfx, payList, paydays, payPlan, PAY_BASES, payMonths, payFit, payFromHours, payCheck, hoursIn, trialsOf, renewNudges, TRIAL_WARN, RENEW_WARN, TAX_TAGS, taxSummary, taxCsv, potKey, potTotal, potsHeld, PTS, monday, weeksUnder, monthsBillsPaid, points, notePts, noteSafeDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Budget = api;
})(typeof window !== 'undefined' ? window : this);
