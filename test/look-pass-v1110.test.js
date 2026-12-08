// v1.11.0 look pass: pop-ups that end like the other apps, Home's heading on a laptop, and a sign-in page with the new look.
// These read the pages' source, so they run anywhere. Run with: node --test test/look-pass-v1110.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const pub = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const PAGE = pub('index.html');
const css = PAGE.slice(PAGE.indexOf('<style>'), PAGE.indexOf('</style>'));

test('every pop-up has a Close in its corner and its main button on the right, as in Split it and Drive it', () => {
  assert.match(PAGE, /<button class="icon-btn sheetx\$\{cls\}" type="button" data-close aria-label="Close">/);
  assert.match(css, /\.sheet \.btns>\.btn\.primary:first-child:not\(:only-child\)\{order:2\}/);
  assert.match(css, /\.sheet>\.in>\.grab\+h3\{padding-right:56px/);   // a long title never runs under the Close
});

test('on a laptop Home\'s heading runs across both columns and the two columns start level', () => {
  assert.match(PAGE, /if \(WIDE\(\)\) return head \+ cols\(hero \+ quick \+ upH \+ needsH \+ foot, saveH \+ tiles \+ recentH, true\)/);
});

test('Budgets, Plans and Activity run their heading across the page too', () => {
  assert.match(PAGE, /return WIDE\(\) \? head \+ cols\(mainH, statsH, true\) : head \+ statsH \+ mainH;/);
  assert.match(PAGE, /<header class="top"><h1>Plans<\/h1>\$\{up\.length \? pmPick : ''\}<\/header>` \+ cols\(`/);
  assert.match(PAGE, /return head \+ cols\(`<section class="hero\$\{cur && T\.left < 0/);
});

test('pay that is due today is said in words, never as "0 days"', () => {
  assert.match(PAGE, /x\.payday\.days > 0 \? `About <b>/);
  assert.match(PAGE, /'Your pay is due today\.'/);
  assert.match(PAGE, /safe\.payday\.days === 0 \? 'Payday is today'/);
});

test('the Year tile for subscriptions has no word broken in two', () => {
  assert.doesNotMatch(PAGE, /Subscrip&shy;tions/);
});

test('a long budget name wraps instead of being cut off', () => {
  assert.match(css, /\.bud \.h b\{white-space:normal/);
});

test('the sign-in and join pages get the new look on a screen of any height', () => {
  for (const f of ['login.html', 'join.html']) {
    const page = pub(f), style = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
    // v1.3.0 left a "max-height:640px" block open, which hid the whole new look on any taller screen
    assert.doesNotMatch(style, /@media \(max-height:640px\)\{\s*(\/\*|:root|main|body|html)/, f);
    let depth = 0; for (const ch of style) { if (ch === '{') depth++; if (ch === '}') depth--; assert.ok(depth >= 0, f + ': a } too many'); }
    assert.equal(depth, 0, f + ': every { is closed');
    assert.match(style, /main\{background:var\(--surface\)!important;box-shadow:var\(--lift\)!important/, f);
  }
});

test('"Can I afford it?" never goes blank for a day past the calendar', () => {
  assert.match(PAGE, /id="caD" type="date" min="\$\{TODAY\}" max="\$\{B\.addDays\(TODAY, 166\)\}"/);
  assert.match(PAGE, /if \(!r\.low\) \{ out\.textContent = 'That day is too far ahead to tell\. Pick a closer one\.'; return r; \}/);
  assert.match(PAGE, /r\.far \? `That is further than the calendar can see/);
});

test('a pop-up that starts with a charge or with steps still gets its corner Close', () => {
  assert.match(PAGE, /L\.querySelector\('\.sheet>\.in>\.grab\+h3,\.sheet>\.in>\.grab\+\.steps\+h3'\)/);
  assert.match(PAGE, /const c = L\.querySelector\('\.sheet>\.in>\.grab\+\.rev-card'\); if \(c\) c\.insertAdjacentHTML\('afterbegin', X\(''\)\);/);
  assert.match(css, /\.rev-card>\.sheetx\{top:10px;right:10px\}/);
  assert.match(PAGE, /<h3>Money in each month<\/h3>/);
});

test('with amounts hidden, an amount inside a sentence, a pill or a chart scale is swapped for dots', () => {
  const i = PAGE.indexOf('function maskAmounts(root)'); assert.ok(i > 0);
  const fn = PAGE.slice(i, PAGE.indexOf('\n}', i) + 2);
  assert.match(fn, /if \(!PRIVATE \|\| !root\) return;/);
  // run the function's own pattern over the kinds of text that used to leak
  const re = new RegExp(fn.match(/const re = \/(.+?)\/g,/)[1], 'g');
  const mask = t => t.replace(re, () => '$•••');
  assert.equal(mask('Next: Car loan $232.66 tomorrow'), 'Next: Car loan $••• tomorrow');
  assert.equal(mask('$2,850 in, $2,739 out'), '$••• in, $••• out');
  assert.equal(mask('Over by $585'), 'Over by $•••');
  assert.equal(mask('$16k'), '$•••');
  assert.equal(mask('−$40.00 left, 64% of the way'), '$••• left, 64% of the way');
  // every page and every pop-up passes through it
  assert.match(PAGE, /for \(const x of parts\) if \(x\.childNodes\.length\) el\.append\(x\);\n  \}\n  maskAmounts\(root\);\n\}/);
});

test('chart scales stay short, and a goal name on Home takes two lines', () => {
  const line = PAGE.split('\n').find(l => l.startsWith('const kscale = '));
  const kscale = eval(line.replace('const kscale = ', '(').replace(/;\s*$/, ')'));
  assert.deepEqual([0, 850, 1500, 20000, 203000, 999999, 1200000, 19632000, -4200].map(kscale), ['$0', '$850', '$1.5k', '$20k', '$203k', '$1M', '$1.2M', '$20M', '−$4.2k']);
  assert.equal((PAGE.match(/\$\{kscale\(v\)\}<\/text>/g) || []).length, 3);
  assert.match(css, /\.hero \.split small:first-child\{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;/);
});

test('on a laptop the corner Close stays level with the title, where there is no handle above it', () => {
  assert.match(css, /@media \(min-width:760px\)\{\.sheet \.sheetx\{top:-8px\}\.sheet \.sheetx\.low\{top:12px\}/);
});

test('a short window keeps every tab in reach: the side bar tightens, drops the logo and scrolls as a last resort', () => {
  const short = css.slice(css.indexOf('@media (min-width:760px) and (max-height:560px){'));
  assert.ok(short.includes("nav.tabs .in .tab{flex:0 1 64px;min-height:40px;padding-block:2px}"));
  assert.ok(short.includes('{overflow-y:auto;scrollbar-width:none}'));
  assert.ok(short.includes("@media (min-width:760px) and (max-height:480px){nav.tabs .in .brand{display:none}"));
});

test('a line of dotted details starts level with the text around it, even where the line sets its own spacing', () => {
  assert.match(css, /\.dots\.dots\{display:flex;flex-wrap:wrap;margin-left:-\.9em!important;clip-path:inset\(0 0 0 \.9em\)\}/);
});

test('with a mouse a button answers when the pointer is over it, and only where there is a mouse', () => {
  const hov = css.slice(css.indexOf('@media (hover:hover){'));
  assert.ok(hov.includes(".btn:not(.primary):not(.danger):not(:disabled):hover{background:var(--surface-200)}"));
  assert.ok(hov.includes(".btn.primary:not(:disabled):hover{filter:brightness(1.08)}"));
  assert.ok(hov.includes(".btn.danger:not(:disabled):hover{background:var(--alert-soft)}"));
});

test('the join page carries the same tab icon as the sign-in page', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  const join = rd('join.html'), login = rd('login.html');
  const icons = s => s.split('\n').filter(l => /<link rel="(icon|apple-touch-icon)"/.test(l)).join('\n');
  assert.ok(icons(login).length > 0);
  assert.equal(icons(join), icons(login));
});

test('the card under the quick-add box and the year button on Trends keep the page\'s usual 16px gap', () => {
  assert.match(PAGE, /<div class="card" style="margin-top:16px"><button class="needs" type="button" data-go="plans">/);
  assert.match(PAGE, /data-sub="year" style="margin-top:16px"/);
});

test('on a laptop Recent sits in the side column of Home and the categories sit beside the Trends chart; the phone order is unchanged', () => {
  assert.ok(PAGE.includes("cols(hero + quick + upH + needsH + foot, saveH + tiles + recentH, true)"));
  assert.ok(PAGE.includes("return head + hero + quick + upH + saveH + needsH + tiles + recentH + foot;"));
  assert.ok(PAGE.includes("return head + (WIDE() ? cols(top + note, cat, true) : top + cat + note);"));
  assert.ok(css.includes('.dash .col-side.long{position:static}'), 'a side column taller than the window scrolls with the page');
});

test('on a laptop Enter in a pop-up box presses its main button; phones are left alone and guarded buttons are never pressed', () => {
  const i = PAGE.indexOf("// On a laptop, Enter in a pop-up's box presses its main button");
  assert.ok(i > 0);
  const h = PAGE.slice(i, PAGE.indexOf('});', i));
  assert.ok(h.includes("!matchMedia('(pointer:fine)').matches"), 'only with a mouse or trackpad');
  assert.ok(h.includes('e.defaultPrevented'), 'a box with its own Enter (a search, add a name) keeps it');
  assert.ok(h.includes("seen.find(b => 'enter' in b.dataset) || (main.length === 1 && !('noenter' in main[0].dataset) ? main[0] : null)"));
  assert.ok(h.includes('!go.disabled'), 'a Save that is switched off stays off');
  assert.ok(PAGE.includes('id="caGo" data-enter>Check</button>'), 'Can I afford it: Enter checks, it does not put it on the calendar');
  assert.ok(PAGE.includes('id="ok" data-noenter>Send to Split it</button>'), 'sending a charge to Split it takes a click');
  assert.ok(PAGE.includes("if (e.key === 'Enter') { e.preventDefault(); box.querySelector('#mfGo').click(); }"), 'a small form inside a pop-up is not sent twice');
});
