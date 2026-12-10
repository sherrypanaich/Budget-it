// v1.12.0 look pass: bills in groups, two columns from a small laptop's width, a calmer Needs you.
// These read the page's source, so they run anywhere. Run with: node --test test/look-pass-v1120.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const PAGE = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const between = (a, b) => { const i = PAGE.indexOf(a); assert.ok(i >= 0, 'not found: ' + a); return PAGE.slice(i, PAGE.indexOf(b, i + a.length)); };

test('two columns start at 880px, the width of a small laptop, with the narrow rail kept', () => {
  assert.match(PAGE, /matchMedia\('\(min-width:880px\)'\)/);
  assert.match(PAGE, /@media \(min-width:880px\) and \(max-width:1099px\)\{[^@]*\.dash\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
});

test('Plans groups what is left to pay: cards, bills, subscriptions; paid ones fold away', () => {
  const p = between('function plans() {', '\n}\n');
  for (const g of ['Cards to pay', 'Bills', 'Subscriptions']) assert.ok(p.includes("grp('" + g + "'"), g);
  assert.match(p, /<details class="card paidbox"/);
  assert.doesNotMatch(p, /billsum/);
});

test('a credit card that owes money but has no statement day is still listed, and asks for the day', () => {
  const p = between('function plans() {', '\n}\n');
  assert.match(p, /const noDay = S\.accounts\.filter\(a => !a\.other && !a\.disconnected && a\.type === 'Credit card' && !B\.cardCycle\(S, a, TODAY\) && B\.inHome\(S, a\) <= -0\.5\)/);
  assert.match(p, /Add its statement day/);
});

test('Needs you does not list a budget that is over, and a bill does not say who added it', () => {
  const h = between('function home() {', '\n}\n');
  assert.doesNotMatch(h, /Move money from another budget, or raise it/);
  assert.doesNotMatch(PAGE, /'Added by you' : b\.early/);
});

test('Trends: a month where more came back than went out is said in words, not as "down 166%"', () => {
  assert.ok(PAGE.includes('r.lastV < 0 ? `${esc(r.c.name)}: more came back than went out`'));
  assert.ok(PAGE.includes('r.lastV < 0 ? ` · ${monName(last)} money back`'));
});
