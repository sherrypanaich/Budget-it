// The page itself: fits a phone, works with a keyboard, and reads like the rest of the app. Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const PAGE = read('index.html');
const css = PAGE.slice(PAGE.indexOf('<style>'), PAGE.indexOf('</style>'));
const between = (a, b) => { const i = PAGE.indexOf(a); assert.ok(i >= 0, 'found ' + a); return PAGE.slice(i, PAGE.indexOf(b, i)); };

test('the Activity search box can shrink, so Select never pushes the page sideways on a phone', () => {
  assert.match(css, /\.search\{[^}]*min-width:0/);
  assert.match(PAGE, /<label class="search" style="flex:1">/);
});

test('boxes that hide their own outline show one ring around them when the keyboard is in them', () => {
  // one focus ring per field (as Split it v2.4.1): the input inside hides its own, the box's border turns the focus colour
  assert.match(css, /:is\(\.quick,\.search,\.amtin\) :is\(input,select\):is\(:focus,:focus-visible\)\{outline:none/);
  for (const box of ['quick', 'search', 'amtin']) assert.match(css, new RegExp(`\\.${box}:focus-within[^{]*\\{border-color:var\\(--focus\\)`), box + ' shows one instead');
  for (const f of ['login.html', 'join.html']) assert.match(read(f), /button:focus-visible,a:focus-visible\{outline:3px/, f);
});

test('a keyboard reaches the receipt photo button, and Tab inside a sheet counts toggles and text boxes', () => {
  const sheet = between('function editTxn(', '\n}\n');
  assert.match(sheet, /<button class="btn sm" type="button" id="rpBtn">/);
  assert.doesNotMatch(sheet, /<label class="btn/, 'a label is not a button for a keyboard');
  assert.match(sheet, /#rpBtn'\)\.onclick = \(\) => root\.querySelector\('#rp'\)\.click\(\)/);
  assert.match(sheet, /confirmTap\(rr, /, 'removing a receipt photo takes a second tap');
  const trap = between("if (e.key === 'Tab')", '\n  }\n');
  for (const k of ['summary', 'textarea', 'select', 'a[href]']) assert.ok(trap.includes('.sheet ' + k), k);
});

test('a row without an icon gives its text the room, not the 42px icon column', () => {
  assert.match(css, /\.row\.noic\{grid-template-columns:minmax\(0,1fr\) auto\}/);
  assert.match(between('function trendSheet(', '\n}\n'), /class="row noic"/);
});

test('when the laptop can’t be reached, sheets say so in plain words, not “Failed to fetch”', async () => {
  const code = between('async function call(', '\n}\n') + '\n}';
  const ctx = vm.createContext({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  vm.runInContext(code + '\n;this.call = call;', ctx);
  await assert.rejects(ctx.call('/api/account'), { message: 'Couldn’t reach the laptop. Check your connection and try again.' });
  ctx.fetch = async () => ({ ok: false, json: async () => ({ error: 'That tag is taken.' }) });
  await assert.rejects(ctx.call('/api/account/tag', { tag: 'x' }), { message: 'That tag is taken.' }, 'the laptop’s own words still come through');
});

test('signing someone out from the owner page takes a second tap, like signing out everywhere', () => {
  assert.match(between('function personSheet(', '\n}\n'), /ppOut\.onclick = \(\) => \{ if \(!confirmTap\(ppOut\.querySelector\('b'\)/);
});

test('the everyday words use curly apostrophes and quotes', () => {
  const words = [between('function home(', '\n}\n'), between('function addSheet(', '\n}\n'), between('function editTxn(', '\n}\n'),
    between('function csv(', '\n}\n'), between('function billForm(', '\n}\n'), between('function plaid(', '\n}\n'), between('function settings(', '\n}\n')];
  for (const w of words) assert.doesNotMatch(w.replace(/\/\/[^\n]*/g, ''), /[A-Za-z]'[A-Za-z]/, w.slice(0, 40));
  assert.doesNotMatch(between('<input id="qa" placeholder="', '"'), /'/);
});

test('assistants are set up in Settings only: the Accounts page is about accounts', () => {
  const acc = between('function accounts(', '\n}\n');
  assert.doesNotMatch(acc, /Ask Claude, Muse or ChatGPT|data-act="assistants"/);
  assert.match(PAGE, /Connect Claude, Muse or ChatGPT to your budget/);
  // the list of what an assistant can do moved with it
  assert.match(between('async function assistantsSheet(', '\n}\n'), /What it can do/);
  // each kind of account shows its total, and the laptop's side column what the net worth is made of
  assert.match(acc, /sec-n num/);
  assert.match(acc, /What makes it up/);
});

test('a bank that needs you says so in full on the Accounts page', () => {
  assert.match(between('function accounts(', '\n}\n'), /<small\$\{it\.error \? ' style="white-space:normal"' : ''\}>/);
});

test('picked charges are named in the sheet titles', () => {
  assert.match(PAGE, /<h3>Move \$\{picked\.size\} charge\$\{picked\.size === 1 \? '' : 's'\} to<\/h3>/);
  assert.match(PAGE, /<h3>Tag \$\{picked\.size\} charge\$\{picked\.size === 1 \? '' : 's'\}<\/h3>/);
});

test('nothing slides sideways on a phone: pages and sheets are locked, and iPhone date boxes fit their column', () => {
  assert.match(css, /html\{overflow-x:hidden;overflow-x:clip;overscroll-behavior:none;touch-action:pan-y;/);
  for (const f of ['index.html', 'login.html', 'join.html']) { const p = read(f); assert.match(p, /maximum-scale=1, user-scalable=no/, f); assert.match(p, /gesturestart/, f); }
  assert.match(css, /body\{overflow-x:clip/);
  assert.match(css, /\.sheet\{overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y\}/);
  assert.match(css, /\.inp:is\(\[type=date\][^{]*\{-webkit-appearance:none;appearance:none;display:block;max-width:100%/);
  assert.match(css, /label\.f>\*\{min-width:0;max-width:100%\}/);
});

test('the money calendar keeps the space before “Add the statement day”', () => {
  assert.match(between('function calendarSheet(', '\n}\n'), /two weeks from now\. <button class="link"[^>]*style="padding:0;margin:0">Add the statement day/);
});
