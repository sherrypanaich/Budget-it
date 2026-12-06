// v1.9.3: stores, bills and accounts read in plain words instead of the bank's raw text, and nothing on a
// phone or laptop screen is cut off or left hanging. The names part runs anywhere; the screen part opens the page
// in a real (headless) Chromium with bank-style names. Without Playwright and Chromium that part is skipped.
// Run with: node --test test/plain-names.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const B = require('../budget.js');
const sample = require('../sample.js');

const ROOT = path.join(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
let pw = null, why = false;
try { pw = require('playwright'); if (!fs.existsSync(pw.chromium.executablePath())) why = 'Chromium for Playwright is not installed'; }
catch { why = 'Playwright is not installed'; }

test('bank text becomes a plain name, and a name someone typed is left alone', () => {
  const cases = [
  ['NETFLIX.COM 866-579-7172 ON', 'Netflix'], ['JASPREET GILL -40213', 'Jaspreet Gill'], ['PAYROLL DEPOSIT NORTHWIND LOGISTICS CANADA INC', 'Northwind Logistics Canada Inc'],
  ['GOODLIFE FITNESS CLUBS #214 _V', 'GoodLife Fitness'], ['PRE-AUTHORIZED DEBIT ALECTRA UTILITIES CORP', 'Alectra Utilities Corp'], ['ROGERS ******4471 888-764-3771 ON', 'Rogers'], ['Spotify P2F1A93C4B', 'Spotify'],
  ['FIDO MOBILE ****0093 PREAUTHORIZED', 'Fido Mobile'], ['REAL CDN SUPERSTORE #1520 BRAMPTON ON', 'Real Canadian Superstore'], ['TIM HORTONS #3371 _F', 'Tim Hortons'], ['UBER* EATS PENDING TORONTO ON', 'Uber Eats'],
  ['AMZN Mktp CA*2K4TY8LQ3 WWW.AMAZON.CAON', 'Amazon'], ['COSTCO WHOLESALE W1265 BRAMPTON ON', 'Costco'], ['SQ *PIZZERIA LIBRETTO UNIVERSITY', 'Pizzeria Libretto University'], ['PETRO-CANADA 91234 BRAMPTON ON', 'Petro-Canada'],
  ["JASON'S NOFRILLS #3956 BRAMPTON", 'No Frills'], ['CINEPLEX #7123 QPS BRAMPTON ON', 'Cineplex QPS'], ['WINNERS 381 BRAMPTON ON', 'Winners'], ['SHOPPERS DRUG MART #1318 BRAMPTON ON', 'Shoppers Drug Mart'],
  ['TST* KINKA IZAKAYA ORIGINAL', 'Kinka Izakaya Original'], ['AIR CAN* 0142186734411 WINNIPEG MB', 'Air Canada'], ['IKEA ETOBICOKE 004 ETOBICOKE ON', 'IKEA Etobicoke'], ['SEND E-TFR ***ZxQ', 'e-Transfer sent'],
  ['FARM BOY #46 BRAMPTON ON', 'Farm Boy'], ['UBER *TRIP HELP.UBER.COM', 'Uber'], ['BURRITO BOYZ BRAMPTON ON', 'Burrito Boyz'], ['BEST BUY #954 BRAMPTON ON', 'Best Buy'], ['INDIGO 771 BRAMALEA CITY CENTRE', 'Indigo Bramalea City Centre'],
  ['STARBUCKS 800-782-7282 ON', 'Starbucks'], ['CRAVE*CRAVE.CA 888-272-8388 ON', 'Crave'], ['APPLE STORE #R447 YORKDALE TORONTO ON', 'Apple Store Yorkdale'], ['PRESTO AUTL 123456789 TORONTO ON', 'Presto Autl'],
  ['HYUNDAI CAPITAL CANADA PRE-AUTHORIZED DEBIT', 'Hyundai Capital Canada'], ['INTACT INSURANCE', 'Intact Insurance'], ['IMPARK 00412 TORONTO', 'Impark'], ['407 ETR', '407 ETR'], ['ROGERS WIRELESS', 'Rogers Wireless'],
  ['PETRO-CANADA CAR WASH', 'Petro-Canada'], ['MAPLEBEAR INC', 'Instacart'], ['DOORDASH CANADA', 'DoorDash'], ['UBER CANADA EATS', 'Uber'], ['E-TRANSFER ***abc JOHN SMITH', 'e-Transfer · John Smith'], ['INTERAC E-TRANSFER FROM JANE DOE', 'e-Transfer from Jane Doe'],
  ['TD ATM W/D 004123', 'ATM withdrawal'], ['PAYMENT - THANK YOU / PAIEMENT - MERCI', 'Card payment'], ['MONTHLY ACCOUNT FEE', 'Monthly account fee'], ["MCDONALD'S #40123 BELLEVILLE ON", 'McDonald’s'], ['LCBO/RAO #0572 BELLEVILLE', 'LCBO'],
  ['WAL-MART #3054 BELLEVILLE ON', 'Walmart'], ['SHELL C01234 BELLEVILLE ON', 'Shell'], ['A&W #1234 TRENTON ON', 'A&W'], ['DOLLARAMA # 123 BELLEVILLE ON', 'Dollarama'], ['PAYPAL *STEAM GAMES 4029357733', 'Steam Games'],
  ['LOAN PAYMENT - Pre-Authorized', 'Loan Payment'], ['OVERDRAFT INTEREST', 'Overdraft Interest'], ['PIONEER #123 QUINTE WEST ON', 'Pioneer'],
  // names people typed, or already clean: untouched
  ['Netflix', 'Netflix'], ['Payroll · Northwind Co.', 'Payroll · Northwind Co.'], ['Mika’s birthday', 'Mika’s birthday'], ['Amazon.ca', 'Amazon.ca'], ['Car loan', 'Car loan'], ['Toronto Hydro', 'Toronto Hydro'], ['Kinka Izakaya', 'Kinka Izakaya'],
  ['GoodLife Fitness', 'GoodLife Fitness'], ['Rent', 'Rent'], ['IKEA', 'IKEA'], ['TD', 'TD'], ['', ''], ['Loblaws', 'Loblaws'], ['U Haul', 'U Haul'], ['Hydro (Alectra Utilities)', 'Hydro (Alectra Utilities)'], ['Costco', 'Costco'], ['7-Eleven', '7-Eleven'], ['Highway 407 tolls', 'Highway 407 tolls']];
  for (const [raw, want] of cases) assert.equal(B.nice(raw), want, raw);
  // the plain name of a plain name is itself
  for (const [, want] of cases) assert.equal(B.nice(want), want, 'twice: ' + want);
});

test('account names read in normal case, without "ACCOUNT" or "CARD" on the end', () => {
  const accts = [['TD UNLIMITED CHEQUING ACCOUNT', 'TD Unlimited Chequing'], ['TD EVERY DAY SAVINGS ACCOUNT', 'TD Every Day Savings'], ['TD CASH BACK VISA INFINITE* CARD', 'TD Cash Back Visa Infinite'], ['WEALTHSIMPLE TFSA - SELF-DIRECTED', 'Wealthsimple TFSA - Self-Directed'],
  ['TD U.S. DAILY INTEREST CHEQUING ACCOUNT', 'TD U.S. Daily Interest Chequing'], ['Everyday Chequing', 'Everyday Chequing'], ['Joint', 'Joint'], ['Cash Back Visa', 'Cash Back Visa'], ['TFSA', 'TFSA'], ['TD Cash Back Visa Infinite* Card', 'TD Cash Back Visa Infinite Card']];
  for (const [raw, want] of accts) assert.equal(B.niceAcct(raw), want, raw);
});

test('the raw name is still what bills, rules and search match on', () => {
  // display only: the stored name and the keys built from it do not change
  assert.equal(B.baseName('NETFLIX.COM 866-579-7172 ON'), 'NETFLIX.COM 866-579-7172 ON');
  assert.equal(B.showName('NETFLIX.COM 866-579-7172 ON'), 'Netflix');
  assert.match(PAGE, /B\.nice\(t\.m\)\.toLowerCase\(\)|B\.nice\(t\.m\)/);
  // saving the transaction sheet without touching the Name box keeps the bank's own text
  assert.match(PAGE, /v\.trim\(\) === B\.nice\(t\.m\) \? t\.m : v/);
  // an account you renamed keeps your name
  assert.match(PAGE, /if \(!a\.renamed && a\.name\) a\.name = B\.niceAcct\(a\.name\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), /x\.renamed \? x\.name : B\.niceAcct\(/);
});

// sample data, renamed the way a bank prints it
const RAW = { 'Netflix': 'NETFLIX.COM 866-579-7172 ON', 'Spotify': 'Spotify P2F1A93C5D Stockholm', 'Loblaws': 'REAL CDN SUPERSTORE #1520 BRAMPTON ON', 'Tim Hortons': 'TIM HORTONS #3371 _F',
  'Uber Eats': 'UBER* EATS PENDING TORONTO ON', 'Amazon.ca': 'AMZN Mktp CA*2K4TY8LQ3 WWW.AMAZON.CAON', 'GoodLife Fitness': 'GOODLIFE FITNESS CLUBS #214 _V', 'Rogers': 'ROGERS ******4471 888-764-3771 ON' };
const ACCTS = ['TD UNLIMITED CHEQUING ACCOUNT', 'TD EVERY DAY SAVINGS ACCOUNT', 'TD U.S. DAILY INTEREST CHEQUING ACCOUNT', 'WEALTHSIMPLE TFSA - SELF-DIRECTED', 'TD CASH BACK VISA INFINITE* CARD'];
function bankStyle(ymd) {
  const st = { hiddenBills: [], seenNew: 0, ...sample(ymd) };
  for (const t of st.txns) if (RAW[t.m]) t.m = RAW[t.m];
  st.accounts.forEach((a, i) => { if (ACCTS[i]) a.name = ACCTS[i]; });
  return st;
}
async function open(browser, width, height) {
  const d = new Date(), ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.route('http://budget.test/**', route => {
    const p = new URL(route.request().url()).pathname;
    if (p.startsWith('/api/')) return route.fulfill({ status: 404, body: 'no laptop here' });
    const f = p === '/' ? path.join(ROOT, 'public', 'index.html') : [path.join(ROOT, 'public', p), path.join(ROOT, p)].find(x => x.startsWith(ROOT) && fs.existsSync(x) && fs.statSync(x).isFile());
    if (!f) return route.fulfill({ status: 404, body: '' });
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[path.extname(f)] || 'application/octet-stream';
    return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
  });
  await ctx.addInitScript(({ ymd, state }) => { try { localStorage.setItem('bi-demo-v1', JSON.stringify({ day: ymd, state })); } catch {} }, { ymd, state: bankStyle(ymd) });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.errors = []; page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto('http://budget.test/');
  await page.waitForSelector('.hero');
  return page;
}
// what a person would call unfinished: bank text, a name cut off with "…", or a "·" hanging at the end or start of a line
const leaks = page => page.evaluate(() => {
  const bad = [], seen = new Set();
  const say = (k, el) => { const s = k + ': ' + (el.innerText || '').replace(/\s+/g, ' ').slice(0, 50); if (!seen.has(s)) { seen.add(s); bad.push(s); } };
  for (const el of document.querySelectorAll('#view *')) {
    const b = el.getBoundingClientRect(); if (!b.width || !b.height) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
    if (!own.length) continue;
    const cs = getComputedStyle(el), txt = own.map(n => n.textContent).join(' ');
    if (/[#*]{1,}\s?\d{3,}|\d{3}-\d{3}-\d{4}|\b[A-Z]{4,} [A-Z]{4,} [A-Z]{3,}\b/.test(txt) && cs.textTransform !== 'uppercase' && !el.closest('code,pre,.addr')) say('bank text', el);
    if (cs.overflow !== 'visible' && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) say('cut off', el);
    for (const n of own) {
      const t = n.textContent; let i = -1;
      while ((i = t.indexOf('·', i + 1)) >= 0) {
        const at = (a, z) => { const r = document.createRange(); r.setStart(n, a); r.setEnd(n, z); const q = r.getClientRects(); return q.length ? q[q.length - 1] : null; };
        let a = i - 1; while (a >= 0 && !t[a].trim()) a--; let z = i + 1; while (z < t.length && !t[z].trim()) z++;
        const dot = at(i, i + 1), before = a >= 0 ? at(a, a + 1) : null, after = z < t.length ? at(z, z + 1) : null;
        if (dot && ((before && before.top < dot.top - 4) || (after && after.top > dot.top + 4))) say('hanging dot', el);
      }
    }
  }
  return bad.slice(0, 10);
});

test('with bank-style names, every page shows plain names with nothing cut off or left hanging', { skip: why, timeout: 180000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const [w, h] of [[390, 844], [1280, 720]]) {
      const page = await open(browser, w, h);
      for (const go of ["tab='home';sub=null", "tab='plans';sub=null", "tab='activity';sub=null", "tab='budgets';sub=null", "sub='accounts'", "sub='year'"]) {
        await page.evaluate(js => { (0, eval)(js + ';render();window.scrollTo(0,0)'); }, go);
        await page.waitForTimeout(120);
        assert.deepEqual(await leaks(page), [], `${go} at ${w}px`);
      }
      // Activity: the plain name shows, the account under it is short, and search finds a charge by either name
      await page.evaluate(() => { (0, eval)("tab='activity';sub=null;render()"); });
      const rows = await page.$$eval('#view .row .rt', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ')));
      assert.ok(rows.some(r => /^GoodLife Fitness /.test(r)) && rows.some(r => /^Uber Eats /.test(r)), 'plain store names: ' + rows.slice(0, 6).join(' | '));
      assert.ok(rows.some(r => /Card ···\d{4}|Chequing ···\d{4}/.test(r)), 'the account under a charge is short: ' + rows.slice(0, 3).join(' | '));
      assert.ok(!rows.some(r => /TD CASH BACK|TD UNLIMITED/.test(r)), 'no raw account name under a charge');
      await page.evaluate(() => { (0, eval)("sub='accounts';render()"); });
      const names = await page.$$eval('#view .row .rt b', bs => bs.map(b => b.innerText));
      assert.ok(names.includes('TD Unlimited Chequing') && names.includes('TD Cash Back Visa Infinite'), names.join(' | '));
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
  } finally { await browser.close(); }
});

test('opening a charge shows the plain name and the line from the statement under it', { skip: why, timeout: 120000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await open(browser, 390, 844);
    await page.evaluate(() => { (0, eval)("tab='activity';sub=null;render()"); });
    const id = await page.evaluate(() => (0, eval)("S.txns.find(t => /^NETFLIX\\.COM/.test(t.m)).id"));
    await page.evaluate(id => (0, eval)(`editTxn(${JSON.stringify(id)})`), id);
    await page.waitForSelector('#layer .rev-card');
    const card = await page.$eval('#layer .rev-card', el => el.innerText.replace(/\s+/g, ' '));
    assert.match(card, /Netflix/); assert.match(card, /On your statement: NETFLIX\.COM 866-579-7172 ON/);
    assert.equal(await page.$eval('#layer #nm', el => el.value), 'Netflix');
    assert.deepEqual(page.errors, []);
  } finally { await browser.close(); }
});

test('the notes have v1.9.3, and the version is the newest entry in the notes', () => {
  const notes = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.match(notes, /^## v1\.9\.3 · /m);
  // not pinned to one number, so the next release doesn't fail here
  const top = /^## v(\d+\.\d+\.\d+) · /m.exec(notes)[1];
  assert.match(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), new RegExp("const VERSION = '" + top.replace(/\./g, '\\.') + "'"));
  assert.ok(PAGE.includes('<span class="ver">v' + top + '</span>'), 'What’s new opens on v' + top);
});
