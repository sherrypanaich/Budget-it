// v1.6.0 look: the glowing Safe to spend card, Trends and Reports as two tiles, and the Activity category
// filter that shows main categories and opens the smaller ones of the one you pick. Opens the page in a real
// (headless) Chromium on sample data, at 320px and 390px. Without Playwright and Chromium that part is skipped.
// Run with: node --test test/new-look.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const css = PAGE.slice(PAGE.indexOf('<style>'), PAGE.indexOf('</style>'));
let pw = null, why = false;
try { pw = require('playwright'); if (!fs.existsSync(pw.chromium.executablePath())) why = 'Chromium for Playwright is not installed'; }
catch { why = 'Playwright is not installed'; }

test('one glowing card, alert-soft when over, and two side-by-side tiles on Activity', () => {
  assert.match(css, /\.hero\.glow\{background:var\(--glow\)/);
  assert.match(css, /\.hero\.owing\{background:var\(--alert-soft\)/);
  assert.match(css, /\.qtiles\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(PAGE, /<div class="qtiles"><button type="button" data-sub="trends">/);
  // Home's card turns soft red only when the last 7 days are over your usual week
  assert.match(PAGE, /st === 'over' \? ' owing' : st === 'new' \? '' : ' glow'/);
});

// The page, served the way the laptop serves it, with no laptop behind /api: it opens on sample data.
async function openPhone(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route('http://budget.test/**', route => {
    const p = new URL(route.request().url()).pathname;
    if (p.startsWith('/api/')) return route.fulfill({ status: 404, body: 'no laptop here' });
    const f = p === '/' ? path.join(ROOT, 'public', 'index.html') : [path.join(ROOT, 'public', p), path.join(ROOT, p)].find(x => x.startsWith(ROOT) && fs.existsSync(x) && fs.statSync(x).isFile());
    if (!f) return route.fulfill({ status: 404, body: '' });
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[path.extname(f)] || 'application/octet-stream';
    return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.errors = []; page.on('pageerror', e => page.errors.push(String(e))); page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto('http://budget.test/');
  await page.waitForSelector('.hero');
  return page;
}
// everything on the page stays inside the screen (rows that scroll sideways on purpose, like the chips, are allowed to)
const sideways = page => page.evaluate(() => {
  const W = document.documentElement.clientWidth, bad = [];
  if (document.documentElement.scrollWidth > W) bad.push('page is ' + document.documentElement.scrollWidth + 'px wide');
  for (const el of document.querySelectorAll('main *, #app *')) {
    const b = el.getBoundingClientRect(); if (!b.width) continue;
    if (el.closest('.chips,.mpick,[data-swipe]') && !el.matches('.chips,.mpick')) continue;
    if (b.right > W + 0.5) bad.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.innerText || '').slice(0, 30)}" ends at ${Math.round(b.right)}`);
  }
  return [...new Set(bad)].slice(0, 8);
});

test('Activity fits a 320px and a 390px phone, and the category filter opens the smaller ones beside the main one', { skip: why, timeout: 120000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const width of [320, 390]) {
      const page = await openPhone(browser, width);
      assert.deepEqual(await sideways(page), [], `Home at ${width}px`);
      assert.match(await page.getAttribute('.hero', 'class'), /\b(glow|owing)\b/, 'the home card is the glowing one (or alert-soft when over)');

      await page.click('[data-tab="activity"]'); await page.waitForSelector('.qtiles');
      assert.deepEqual(await sideways(page), [], `Activity at ${width}px`);
      const tiles = await page.$$eval('.qtiles button', bs => bs.map(b => ({ name: b.querySelector('b').innerText, fits: b.scrollWidth <= b.clientWidth + 1 })));
      assert.deepEqual(tiles.map(t => t.name), ['Trends', 'Reports']);
      for (const t of tiles) assert.ok(t.fits, `${t.name} fits its tile at ${width}px`);

      const chips = () => page.$$eval('.chips .chip', cs => cs.map(c => (c.classList.contains('sub') ? '>' : '') + c.dataset.f + (c.getAttribute('aria-pressed') === 'true' ? '*' : '')));
      let c = await chips();
      assert.equal(c[0], 'all*');
      assert.ok(c.includes('dining') && !c.some(x => x.startsWith('>')), 'only main categories until you pick one: ' + c.join(' '));
      assert.ok(!c.includes('coffee'), 'Coffee waits inside Dining out');

      await page.click('.chips [data-f="dining"]'); await page.waitForTimeout(100);
      c = await chips();
      const at = c.indexOf('dining*');
      assert.ok(at > 0, 'Dining out is picked: ' + c.join(' '));
      assert.deepEqual(c.slice(at + 1, at + 4), ['>coffee', '>delivery', '>bars'], 'its smaller ones open right after it');
      assert.ok(!c.includes('>gas'), 'other categories stay closed');

      await page.click('.chips [data-f="coffee"]'); await page.waitForTimeout(100);
      c = await chips();
      assert.ok(c.includes('dining') && c.includes('>coffee*') && c.includes('>delivery'), 'picking a smaller one keeps its family open: ' + c.join(' '));
      assert.deepEqual(await sideways(page), [], `Activity with a category open at ${width}px`);

      // a category of your own inside Dining out shows up with the others; one of your own on its own is a main chip
      await page.evaluate(async () => { await api('cat.add', { name: 'Bubble tea', parent: 'dining' }, true); await api('cat.add', { name: 'Garden' }, true); });
      await page.click('[data-tab="activity"]'); await page.waitForSelector('.qtiles');
      const mine = await page.$$eval('.chips .chip', cs => cs.map(c => ({ f: c.dataset.f, name: c.innerText, sub: c.classList.contains('sub'), on: c.getAttribute('aria-pressed') === 'true' })));
      const tea = mine.find(x => x.name === 'Bubble tea'), garden = mine.find(x => x.name === 'Garden');
      assert.ok(garden && !garden.sub, 'Garden is a main chip');
      if (mine.some(x => x.on && x.f === 'coffee')) assert.ok(tea && tea.sub, 'Bubble tea opens with Dining out');
      await page.click('.chips [data-f="all"]'); await page.waitForTimeout(100);
      assert.ok(!(await chips()).some(x => x.startsWith('>')), 'All closes them again');
      await page.click('.chips [data-f="dining"]'); await page.waitForTimeout(100);
      assert.ok((await page.$$eval('.chips .chip.sub', cs => cs.map(c => c.innerText))).includes('Bubble tea'), 'your own smaller category opens inside Dining out');

      assert.deepEqual(page.errors, [], 'no page errors');
      await page.context().close();
    }
  } finally { await browser.close(); }
});

test('details show whole: second lines wrap, chart words are readable, night arrows and bars can be seen', () => {
  assert.match(css, /\.rt small\{display:block;font:500 14px\/20px var\(--body\);color:var\(--ink-muted\);white-space:normal/, 'no “…” on a row’s second line');
  assert.doesNotMatch(PAGE, /font-size="9\.5"/, 'chart words were about 8px on a phone');
  assert.doesNotMatch(PAGE, /background:var\(\$\{r\.ch > 0 \? '--bad' : '--good'\}\);color:#fff/, 'white on pale red was unreadable at night');
  assert.doesNotMatch(PAGE, /fill="var\(--surface-200\)" stroke="var\(--surface-100\)"/, 'Home & bills bars vanished at night');
  assert.match(PAGE, /f\.low\.date === TODAY \? `Never below/, 'a lowest point that is today reads as never below');
});

test('Plans shows every bill of the month you pick, Settings is in named groups, and Home has Save more', { skip: why, timeout: 120000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const width of [320, 390]) {
      const page = await openPhone(browser, width);
      // Home leads with saving more
      const save = await page.$$eval('.savemore .row b', bs => bs.map(b => b.innerText));
      assert.ok(save.length >= 1, 'a Save more card on Home');
      await page.click('[data-tab="plans"]'); await page.waitForSelector('.mpick');
      assert.deepEqual(await sideways(page), [], `Plans at ${width}px`);
      const month = () => page.$eval('.mpick [aria-live]', e => e.innerText);
      // v1.12.0: what is left sits in groups (cards, bills, subscriptions), each with its total; paid ones fold under them
      const list = () => page.evaluate(() => ({ rows: document.querySelectorAll('.col-main [data-bill], .bgrp [data-bill], .paidbox [data-bill]').length, togo: document.querySelectorAll('.bgrp [data-bill], .bgrp [data-acct]').length, paid: document.querySelectorAll('.paidbox [data-bill]').length, heads: [...document.querySelectorAll('.sec-h h2')].map(h => h.innerText.trim().toLowerCase()) }));
      const now = await list(), m0 = await month();
      const hero = await page.$eval('header.top + .hero', e => e.innerText);
      assert.match(hero, /\$[\d,]+/, 'the month\'s hero shows its amount, right under the title');
      const n = +/(\d+) of (\d+) payments? left/.exec(hero)[2];
      assert.equal(now.togo + now.paid, n, 'every payment the hero counts is listed, to go or paid');
      assert.ok(now.heads.includes('bills') && now.heads.includes('subscriptions'), 'groups: ' + now.heads.join(', '));
      assert.ok(await page.$('header.top .mpick'), 'the month picker sits beside the title, as on Budgets and Activity');
      assert.ok(await page.$('details.paidbox:not([open])'), 'paid bills are folded away while something is left to pay');
      assert.equal(await page.$eval('[data-act="addbill"]', e => e.innerText.trim()), 'Add a bill');
      // next month: a different month, every bill still listed (none drop off once paid)
      await page.click('.mpick [data-planm]:last-of-type'); await page.waitForTimeout(150);
      assert.notEqual(await month(), m0, 'the month changed');
      const next = await list();
      assert.ok(next.togo >= n - 2 && next.togo > 0, `next month lists its bills too (${next.togo})`);
      assert.equal(next.paid, 0, 'a month ahead has nothing paid yet');
      assert.deepEqual(await sideways(page), [], `Plans next month at ${width}px`);
      // Settings: the same groups, in the same order, as every app
      await page.evaluate(() => settings()); await page.waitForSelector('.sheet .setg');
      const groups = await page.$$eval('.sheet .setg', gs => gs.map(g => g.textContent.trim()).filter(Boolean));
      assert.deepEqual(groups.slice(0, 2), ['Look', 'Reminders']);
      for (const g of ['You', 'Budget it', 'Your other apps and assistants', 'Your data', 'About']) assert.ok(groups.includes(g), g + ' group: ' + groups.join(', '));
      assert.ok(groups.indexOf('You') < groups.indexOf('Budget it') && groups.indexOf('Your data') < groups.indexOf('About'), 'in order: ' + groups.join(', '));
      assert.deepEqual(await page.$$eval('.sheet [data-look]', bs => bs.map(b => b.innerText)), ['Auto', 'Day', 'Night'], 'Look is worded the same in every app');
      await page.click('.sheet [data-rem="3"]'); await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => B.remindDays(S)), 3, 'bill reminders are set from Settings');
      assert.deepEqual(await sideways(page), [], `Settings at ${width}px`);
      assert.deepEqual(page.errors, [], 'no page errors');
      await page.context().close();
    }
  } finally { await browser.close(); }
});

// v1.10.0: each bank says how often it updates by itself, and you pick it in one tap. Made-up banks, no real ones.
test('Add a purchase and a charge: Save stays in view at the bottom of a long sheet on a 320px and a 390px phone', { skip: why, timeout: 120000 }, async () => {
  assert.match(css, /\.sheet \.stickfoot,\.sheet>\.in>\.btns:last-child:has\(>\.primary\)\{position:sticky/);
  const browser = await pw.chromium.launch();
  try {
    for (const width of [320, 390]) {
      const page = await openPhone(browser, width);
      await page.locator('#tabs button').nth(2).click(); await page.waitForSelector('.sheet #ok'); await page.waitForTimeout(500);
      const at = () => page.evaluate(() => { const b = document.querySelector('.sheet #ok').getBoundingClientRect(), s = document.querySelector('.sheet'); return { top: b.top, bottom: b.bottom, vh: innerHeight, more: s.scrollHeight > s.clientHeight + 1, wide: document.documentElement.scrollWidth > innerWidth }; });
      const open = await at();
      assert.ok(open.more, 'the sheet is longer than the screen, which is why Save has to stay put');
      assert.ok(open.top > 0 && open.bottom <= open.vh, `Save purchase is in view as the sheet opens at ${width}px ${JSON.stringify(open)}`);
      await page.evaluate(() => { document.querySelector('.sheet').scrollTop = 99999; }); await page.waitForTimeout(200);
      const end = await at();
      assert.ok(end.bottom <= end.vh && !end.wide, `and still there at the end of the sheet ${JSON.stringify(end)}`);
      // the sheet of a charge is two screens long: Save and Cancel stay at the bottom of it too
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await page.click('[data-tab="activity"]'); await page.locator('[data-txn]').first().click(); await page.waitForSelector('.sheet #ok'); await page.waitForTimeout(500);
      const charge = await at();
      assert.ok(charge.more && charge.top > 0 && charge.bottom <= charge.vh && !charge.wide, `Save is in view as a charge opens at ${width}px ${JSON.stringify(charge)}`);
      await page.context().close();
    }
  } finally { await browser.close().catch(() => {}); }
});

test('Banks: each bank has an Updates picker and the page says how often Plaid was asked; a laptop that sends neither shows neither', { skip: why, timeout: 120000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const width of [320, 390]) {
      const page = await openPhone(browser, width);
      const posts = [];
      await page.route('**/api/plaid/every', r => { posts.push(JSON.parse(r.request().postData())); r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Pick 8, 12, 24 or 48 hours.' }) }); });
      const show = banks => page.evaluate(banks => { /* global VIEW, sub, render */
        VIEW.items = banks.items; VIEW.plaid = { configured: true, env: 'production', calls: banks.calls }; sub = 'accounts'; render(); }, banks);
      const now = Date.now();
      // an older laptop: no "every", no "calls"
      await show({ items: [{ id: 'it1', inst: 'Maple Bank', syncedAt: now - 7200e3 }] });
      assert.equal(await page.locator('.bankev').count(), 0); assert.ok(!/asked your banks/.test(await page.innerText('body')));
      await show({ calls: { today: 6, month: 140 }, items: [{ id: 'it1', inst: 'Maple Bank', syncedAt: now - 7200e3, every: 24, nextAt: now + 3600e3 },
        { id: 'it2', inst: 'Northern Card', syncedAt: now - 2400e3, every: 8, nextAt: now - 1000 }, { id: 'it3', inst: 'Lakeside Credit Union', syncedAt: now - 3 * 864e5, every: 48, nextAt: null, error: 'login' }] });
      assert.equal(await page.locator('.bankev').count(), 3);
      assert.deepEqual(await page.$$eval('select[data-every]', els => els.map(e => e.selectedOptions[0].textContent)), ['Once a day', '3 times a day', 'Every 2 days']);
      const said = await page.$$eval('.bankev small', els => els.map(e => e.textContent));
      assert.match(said[0], /^Next after \d{1,2}:\d\d [AP]M/); assert.equal(said[1], 'Next: any minute now'); assert.equal(said[2], 'After you sign in again');
      assert.match(await page.innerText('body'), /asked your banks, through Plaid, 6 times today and 140 times this month/);
      const fit = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, tap: [...document.querySelectorAll('select[data-every]')].map(e => Math.round(e.getBoundingClientRect().height)) }));
      assert.ok(fit.wide <= 0, `nothing runs off a ${width}px phone`); assert.ok(fit.tap.every(h => h >= 44), 'thumb-sized pickers');
      // one tap picks it; the laptop is asked with the bank and the hours, and a refusal puts the old choice back
      await page.selectOption('select[data-every="it1"]', '48'); await page.waitForTimeout(400);
      assert.deepEqual(posts, [{ item: 'it1', hours: 48 }]);
      assert.equal(await page.$eval('select[data-every="it1"]', e => e.value), '24');
      assert.deepEqual(page.errors, [], 'no page errors');
      await page.context().close();
    }
  } finally { await browser.close(); }
});
