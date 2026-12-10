// v1.11.2: what an assistant is told. Some assistants (Claude among them) read only the structured part of an answer
// when a tool sends one, so the sentence (with "a guess", "confirm with the person", a card with no statement dates)
// goes first in it as summary. Card names from the bank read like card names. Run with: node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const B = require('../budget');

const SERVER = path.join(__dirname, '..', 'server.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-it-answers-'));
let PORT, proc, env, key;
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const cli = (args, input = '') => spawnSync(process.execPath, [SERVER, ...args], { env, input, encoding: 'utf8' }).stdout;
const call = async (name, args = {}) => { const j = await (await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'X-Forwarded-For': '10.7.1.1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); assert.ok(j.result, JSON.stringify(j)); return j.result; };

before(async () => {
  PORT = await freePort();
  env = { ...process.env, DATA_DIR: path.join(DIR, 'data'), PORT: String(PORT), HOST: '127.0.0.1', PLAID_CLIENT_ID: '', PLAID_SECRET: '', UPDATE_CHECK: 'off', RESEND_API_KEY: '', GOOGLE_CLIENT_ID: '', PUBLIC_URL: '', BACKUP_COPY_DIR: '', BACKUP_PASSPHRASE: '' };
  cli(['add-user', 'Sherry'], 'password123\n'); cli(['sample', 'Sherry']);
  // a second card, with no statement dates set
  const file = path.join(DIR, 'data', 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8')), p = Object.values(db.people)[0];
  p.accounts.push({ id: 'mc', name: 'Store Mastercard', type: 'Credit card', bal: -212.4, inst: 'Some Bank', mask: '4242' });
  // and next to nothing in chequing, so safe to spend is below zero
  for (const a of p.accounts) if (a.type === 'Chequing') a.bal = 5;
  // last month a deposit came back that was bigger than the rent and bills that month
  const t = new Date(), last = B.prevYm(t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'));
  p.txns.push({ id: 'depback', date: last + '-20', acct: 'chq', m: 'Deposit back · Property Co.', a: 4000, c: 'rent', note: '' });
  fs.writeFileSync(file, JSON.stringify(db));
  proc = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { proc.stdout.on('data', d => /running at/.test(d) && res()); proc.on('exit', c => rej(new Error('server exited ' + c))); });
  key = /(bik_[A-Za-z0-9_-]+)/.exec(cli(['mcp-key', 'Sherry']))[1];
});
after(async () => {
  if (proc) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('an answer with numbers carries its sentence first, word for word', async () => {
  for (const name of ['what_needs_me', 'safe_to_spend', 'list_bills', 'new_charges', 'review_subscriptions', 'money_calendar', 'card_statements', 'month_end_outlook', 'spending_checkin']) {
    const r = await call(name);
    assert.ok(!r.isError, name + ': ' + r.content[0].text);
    assert.ok(r.structuredContent, name + ' sends numbers');
    assert.equal(Object.keys(r.structuredContent)[0], 'summary', name + ': the sentence comes first');
    assert.equal(r.structuredContent.summary, r.content[0].text, name);
  }
  // an answer that is only a sentence stays only a sentence
  assert.equal((await call('get_balances')).structuredContent, undefined);
});

test('a card with no statement dates is in the numbers too, so an assistant can offer to set them', async () => {
  const r = await call('card_statements'), d = r.structuredContent;
  assert.match(r.content[0].text, /"Store Mastercard": owes \$212\.40\. No statement dates set/);
  assert.deepEqual(d.noDates, [{ id: 'mc', name: 'Store Mastercard', owe: 212.4 }]);
  assert.ok(d.cards.every(c => c.id !== 'mc'));
});

test('safe to spend sends what it is made of', async () => {
  const d = (await call('safe_to_spend')).structuredContent;
  assert.equal(typeof d.cash, 'number'); assert.equal(typeof d.cards, 'number'); assert.equal(typeof d.billsTotal, 'number');
  assert.ok(Math.abs(d.cash + d.cards - d.billsTotal - d.safe) < 0.011, JSON.stringify(d));
});

test('two cards from one bank that read the same keep their last digits apart; a name you typed stays', () => {
  const acc = [{ id: 'a', name: 'American Express', mask: '0213' }, { id: 'b', name: 'American Express', mask: '5550' }, { id: 'c', name: 'Cash', mask: '1618' },
    { id: 'd', name: 'Groceries card', mask: '9999', renamed: true }, { id: 'e', name: 'Groceries card', mask: '8888' }];
  B.apartNames(acc);
  assert.deepEqual(acc.map(a => a.name), ['American Express ···0213', 'American Express ···5550', 'Cash', 'Groceries card', 'Groceries card ···8888']);
});

test('a card named after its holder reads as the bank; "VISA CAD" gets its bank in front', () => {
  assert.equal(B.niceAcct('Jane Q Doe -40213', { inst: 'American Express (Canada)', mask: '0213' }), 'American Express');
  assert.equal(B.niceAcct('Jane Doe -40213', { inst: 'American Express (Canada)', mask: '0213' }), 'American Express');
  // only when the number is the card's own, and the bank is known
  assert.equal(B.niceAcct('Jane Doe -40213', { inst: 'American Express (Canada)', mask: '2222' }), 'Jane Doe -40213');
  assert.equal(B.niceAcct('Jane Doe -40213'), 'Jane Doe -40213');
  assert.equal(B.niceAcct('VISA CAD', { inst: 'CIBC', mask: '3141' }), 'CIBC Visa');
  assert.equal(B.niceAcct('Visa Cad', { inst: 'CIBC' }), 'CIBC Visa');
  assert.equal(B.niceAcct('MASTERCARD USD', { inst: 'BMO' }), 'BMO Mastercard USD');
  // everything else as before
  assert.equal(B.niceAcct('TD UNLIMITED CHEQUING ACCOUNT', { inst: 'TD', mask: '1234' }), 'TD Unlimited Chequing');
  assert.equal(B.niceAcct('Triangle Mastercard', { inst: 'Canadian Tire Bank', mask: '2718' }), 'Triangle Mastercard');
  assert.equal(B.niceAcct('Cash', { inst: 'Wealthsimple', mask: '1618' }), 'Cash');
  assert.equal(B.niceAcct('Visa'), 'Visa');
});

test('a month when more came back than went out says so, not "-140%"', async () => {
  const text = (await call('month_report')).content[0].text;
  assert.match(text, /Home & bills: \$[\d,]+\.\d\d more came back than went out \(usually \$[\d,]+\.\d\d spent\)/, text);
  assert.doesNotMatch(text, /Home & bills -\d+%/);
});

test('spending by category says "back" for a category where more came back than went out', async () => {
  const t = new Date(), last = B.prevYm(t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'));
  const text = (await call('spending_summary', { month: last })).content[0].text;
  assert.match(text, /\nHome & bills: \$[\d,]+\.\d\d back, more came back than went out \(\d{4}-\d\d: \$[\d,]+\.\d\d\)/, text);
  assert.match(text, /\n  - Rent or mortgage: \$[\d,]+\.\d\d back, more came back than went out/, text);
});

test('below zero, safe to spend says there is nothing to spend and how short it is', async () => {
  const r = await call('safe_to_spend'), d = r.structuredContent;
  assert.ok(d.safe < 0, JSON.stringify(d));
  const short = '$' + (-d.safe).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  assert.ok(r.content[0].text.includes(`: nothing, ${short} short of what is due before then.\n`), r.content[0].text);
  assert.doesNotMatch(r.content[0].text, /about \$0\.00 a day/);
  assert.ok((await call('spending_checkin')).content[0].text.includes(`Safe to spend until payday (${d.until}): nothing, ${short} short of what is due before then.`));
});
