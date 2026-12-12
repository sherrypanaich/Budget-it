#!/usr/bin/env node
// Budget it server. No dependencies, needs Node 22 or newer.
//
//   node server.js                    start the app (PORT, HOST, DATA_DIR env vars are optional)
//   node server.js add-user NAME      add someone (asks for a password); or send an invite link from the app
//   node server.js set-password NAME  also signs them out everywhere, assistants included
//   node server.js list-users
//   node server.js remove-user NAME   signs them out everywhere and deletes their budget and bank connections
//   node server.js code-off NAME      turn off their sign-in code (they lost the phone with their authenticator app)
//   node server.js sample NAME        fill NAME's budget with made-up sample data to try things out
//   node server.js backup FILE        write a full backup (data and sign-ins); asks for a passphrase to lock it
//   node server.js restore FILE       put a backup back (the app must be stopped); also takes a db-....json copy
// These work while the app is running: the command hands the job to the running app, so it takes effect right away.
//   node server.js mcp-key NAME       a key for an AI assistant (see mcp.js); add --read-only for one that can't change anything
//   node server.js mcp-revoke NAME
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const dns = require('dns');
const readline = require('readline');
const zlib = require('zlib');

const VERSION = '1.13.0';
const STARTED = Date.now();

// Optional settings file next to this one: KEY=value per line (see budget-it.env.example).
try {
  for (const line of fs.readFileSync(path.join(__dirname, 'budget-it.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    // An empty line is the same as no line: TZ= would otherwise mean UTC instead of the computer's own time zone
    if (m && m[2] && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch (e) { if (e.code !== 'ENOENT') console.error('Couldn’t read budget-it.env:', e.message); }

const B = require('./budget');
const sample = require('./sample');
const push = require('./push');
// Phone notifications only go to public https addresses (push.js). PUSH_ALLOW names others to allow, split by commas.
const PUSH_ALLOW = (process.env.PUSH_ALLOW || '').split(',').map(x => { try { return new URL(x.trim()).origin; } catch { return ''; } }).filter(Boolean);
const { sessionKey, sessionGet, sessionDrop, migrateSessions, slideSession } = require('./accounts');   // sign-in tokens are kept hashed
const PORT = +process.env.PORT || 8090;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const PUSH_FILE = path.join(DATA_DIR, 'push.json');
const PUSH_KEYS_FILE = path.join(DATA_DIR, 'push-keys.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const RECEIPT_DIR = path.join(DATA_DIR, 'receipts');
const PUSH_CONTACT = process.env.PUSH_CONTACT || 'mailto:budget-it@example.com';
// How often a bank is asked for news when it has no setting of its own (Accounts, Banks): 8, 12, 24 or 48 hours.
// Left unset: once a day, and American Express three times a day. (SYNC_HOURS, which older versions read, is no
// longer used: every install had it set to 6 by the example file.)
const BANK_HOURS = [8, 12, 24, 48].includes(+process.env.BANK_HOURS) ? +process.env.BANK_HOURS : 0;
const KEEP_BACKUPS = 30, KEEP_WEEKLY = 52, SESSION_DAYS = 90, UNDO_STEPS = 20;
// A second place for backups that isn't this laptop's data folder: a USB drive, or a folder a sync app
// (Dropbox, Syncthing, Nextcloud...) sends elsewhere. One full backup a day goes there, 14 kept.
// With BACKUP_PASSPHRASE set, those copies are locked with it (they hold the key to the bank connections).
const BACKUP_COPY_DIR = (process.env.BACKUP_COPY_DIR || '').trim() ? path.resolve(process.env.BACKUP_COPY_DIR.trim()) : null;
const BACKUP_PASSPHRASE = process.env.BACKUP_PASSPHRASE || '';
const KEEP_COPIES = 14;
// Plaid's free plan for new accounts lets a client connect 10 banks in production, and removing one doesn't give it back.
// Reminders and "today" follow the computer's time zone. Coolify needs TZ=America/Toronto (or yours); UTC is warned about.
const TIME_ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const PLAID_LIMIT = Math.max(0, +(process.env.PLAID_ITEM_LIMIT ?? 10) || 0);
// The one Split it this laptop may call when it runs here or on the home network (see splitItOk). Empty: public https only.
const SPLIT_IT_URL = (() => { const v = (process.env.SPLIT_IT_URL || '').trim(); if (!v) return '';
  try { return new URL(v).origin; } catch { console.error('SPLIT_IT_URL isn’t a web address, so it’s ignored.'); return ''; } })();
fs.mkdirSync(BACKUP_DIR, { recursive: true });
// mayMake: a new key is made only while nothing is sealed yet (a missing secret.key must never be quietly replaced)
// Every request to Plaid is counted by day (kept for two months), so Settings can show how many Budget it makes.
let callsDirty = false;
function countPlaidCall() {
  const d = today(), c = db.plaidCalls = db.plaidCalls || {};
  c[d] = (c[d] || 0) + 1; callsDirty = true;
  const days = Object.keys(c); if (days.length > 70) for (const k of days.sort().slice(0, days.length - 62)) delete c[k];
}
const plaidCalls = () => { const c = db.plaidCalls || {}, d = today(), ym = d.slice(0, 7);
  return { today: c[d] || 0, month: Object.entries(c).reduce((n, [k, v]) => n + (k.slice(0, 7) === ym ? v : 0), 0) }; };
const plaid = require('./plaid')({ keyFile: path.join(DATA_DIR, 'secret.key'), mayMake: () => !sealedCount(), onCall: countPlaidCall });

// ---------- storage: plain JSON files, written atomically ----------
// A missing file means a fresh start. A damaged one never does: we fall back to the newest good copy,
// and refuse to start if there is none, so a bad file can't quietly be replaced by an empty budget.
// When a copy was used, data/last-recovery.json says which, so the owner sees it in the app (not just in a log).
const RECOVERY_FILE = path.join(DATA_DIR, 'last-recovery.json');
let recovered = null;
function load(file, empty, fallbacks = []) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return empty; throw e; }
  try { return JSON.parse(text); } catch (e) {
    console.error(`${path.basename(file)} is damaged (${e.message}).`);
    for (const fb of fallbacks) {
      try {
        const data = JSON.parse(fs.readFileSync(fb, 'utf8'));
        const keep = file + '.damaged-' + Date.now();
        fs.renameSync(file, keep); fs.copyFileSync(fb, file);
        console.error(`Restored it from ${path.basename(fb)}. The damaged file was kept as ${path.basename(keep)}.`);
        if (file === DB_FILE) {
          recovered = { file: path.basename(file), from: path.basename(fb), copyAt: fs.statSync(fb).mtimeMs, at: Date.now(), damaged: path.basename(keep) };
          try { fs.writeFileSync(RECOVERY_FILE, JSON.stringify(recovered), { mode: 0o600 }); } catch {}
        }
        return data;
      } catch {}
    }
    console.error(`No good copy found. Budget it won't start, so nothing gets overwritten. Fix or replace ${file}, then start it again.`);
    process.exit(1);
  }
}
// The safety copies of db.json, newest first: daily and weekly ones, one from every start, and one every 6 hours.
const COPY_RE = /^db-(weekly-|start-|6h-)?\d{4}-\d\d-\d\d(T\d{4})?\.json$/;
const copyWhen = f => f.replace(/^db-(weekly-|start-|6h-)?/, '');
const newestBackups = () => { try { return fs.readdirSync(BACKUP_DIR).filter(f => COPY_RE.test(f))
  .sort((a, b) => copyWhen(b).localeCompare(copyWhen(a))).map(f => path.join(BACKUP_DIR, f)); } catch { return []; } };
// A full or failing disk must never take the app down: the write fails, what's in memory stays, it's tried again,
// and the person whose change it was gets told (see durable()). The owner's page shows it too.
const DISK_CODES = new Set(['ENOSPC', 'EDQUOT', 'EIO', 'EROFS', 'EFBIG']);
const diskState = { error: null, since: null, code: null };
const diskMsg = e => e && (e.code === 'ENOSPC' || e.code === 'EDQUOT') ? 'The laptop’s disk is full, so this wasn’t saved.' : `The laptop couldn’t save this (${(e && e.code) || 'write error'}), so it wasn’t saved.`;
const noteDisk = (e, where) => { if (!diskState.error) diskState.since = Date.now(); diskState.error = diskMsg(e); diskState.code = e.code || null; console.error(`Couldn’t write ${where}: ${e.message}`); };
const diskOk = () => { diskState.error = null; diskState.since = null; };
const save = (file, obj) => {
  const tmp = file + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify(obj)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) { try { if (fs.statSync(tmp).isFile()) fs.rmSync(tmp, { force: true }); } catch {} throw e; }   // a half-written .tmp only takes space
};
// db: { people: { uid: state }, items: { itemId: { uid, token (encrypted), cursor, inst, error } } }
let db = load(DB_FILE, { people: {}, items: {} }, newestBackups());
db.people = db.people || {}; db.items = db.items || {};
if (!recovered) try { recovered = JSON.parse(fs.readFileSync(RECOVERY_FILE, 'utf8')); } catch {}
let users = load(USERS_FILE, { users: {}, sessions: {} }, [USERS_FILE + '.bak']);
let pushes = load(PUSH_FILE, { subs: {} }, [PUSH_FILE + '.bak']);
let dbTimer = null, dbDirty = false;
// Never throws: a failed write keeps the change in memory and tries again in 30 seconds.
const flushDb = () => {
  if (dbTimer) { clearTimeout(dbTimer); dbTimer = null; } if (!dbDirty) return;
  try { save(DB_FILE, db); dbDirty = false; diskOk(); }
  catch (e) { noteDisk(e, 'db.json'); dbTimer = setTimeout(flushDb, 30e3); dbTimer.unref?.(); }
};
const saveDb = () => { dbDirty = true; if (!dbTimer) dbTimer = setTimeout(flushDb, 400); };
// For a change someone is waiting on: write it now, and tell them when that didn't work.
const durable = () => { if (dbDirty) flushDb(); if (dbDirty && diskState.error) throw Object.assign(new Error(diskState.error), { status: 507 }); };
const saveLater = (file, get) => { let t = null; const go = () => { t = null; try { save(file, get()); } catch (e) { noteDisk(e, path.basename(file)); t = setTimeout(go, 30e3); t.unref?.(); } }; return () => { if (t) { clearTimeout(t); } go(); }; };
const saveUsers = saveLater(USERS_FILE, () => users);
const savePushes = saveLater(PUSH_FILE, () => pushes);
if (migrateSessions(users)) saveUsers();   // sign-in tokens are kept hashed now; older files are converted once, nobody is signed out
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { flushDb(); process.exit(0); });
process.on('beforeExit', flushDb);

// ---------- one person's budget ----------
const today = () => B.ymd(new Date());
const blank = () => ({ accounts: [], txns: [], budgets: {}, rollover: {}, carry: {}, expectIncome: 0, rules: [], goals: [], hiddenBills: [], myBills: [], cats: [], catNames: {}, dismissed: [], guide: 'none', seenNew: 0 });
// Also switches the shared category list to this person's (their own categories and names).
const stateOf = uid => { if (!db.people[uid]) { db.people[uid] = blank(); saveDb(); } const s = db.people[uid]; for (const [k, v] of Object.entries(blank())) if (s[k] === undefined) s[k] = v; B.useCats(s); return s; };
const nameFor = id => users.users[id]?.name || 'Someone';
const rid = (p = '') => p + crypto.randomBytes(8).toString('hex');
const undo = new Map();   // uid -> [snapshots], in memory: undo is for the last few taps, not history
const doneQids = new Map();   // uid -> ids of the last changes sent from a phone's offline list

// Who besides its owner can see an account: a list of people. Before 1.1 `shared: true` meant everyone on this
// Budget it; that still reads as everyone until migrateShares turns it into the list of people who were here.
const sharedWith = (a, owner) => Array.isArray(a.shared) ? a.shared.filter(id => id !== owner && Object.hasOwn(users.users, id))   // never "constructor"
  : a.shared === true ? Object.keys(users.users).filter(id => id !== owner) : [];
function migrateShares() {
  let n = 0;
  for (const [uid, s] of Object.entries(db.people)) for (const a of s.accounts || []) if (a.shared === true) { a.shared = sharedWith(a, uid); n++; }
  if (n) saveDb();
}

// What the page gets: your own budget, plus the accounts other people shared with you by name (view only).
function viewFor(uid) {
  const s = stateOf(uid), t = today();
  const others = [];
  const otherTx = [];
  for (const [id, o] of Object.entries(db.people)) {
    if (id === uid || !users.users[id]) continue;
    for (const a of o.accounts || []) if (sharedWith(a, id).includes(uid)) {
      // Only what the app shows for a shared account: never its notes, Split it marks, Plaid ids, interest rate or holdings
      const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
      others.push({ ...pick(a, ['name', 'inst', 'type', 'mask', 'bal', 'cur', 'limit']), id: id + ':' + a.id, owner: nameFor(id), other: true });
      for (const x of o.txns || []) if (x.acct === a.id && !x.hidden && x.date >= B.ymd(new Date(Date.now() - 70 * 864e5)))
        otherTx.push({ ...pick(x, ['date', 'm', 'a', 'c', 'pending', 'orig']), id: id + ':' + x.id, acct: id + ':' + a.id, other: true, fresh: false });
    }
  }
  const items = Object.entries(db.items).filter(([, i]) => i.uid === uid).map(([id, i]) => ({ id, inst: i.inst, error: i.error || null, syncedAt: i.syncedAt || null, every: everyOf(i), nextAt: nextAt(i), extras: paidExtras(i, stateOf(uid), id), cards: cardsOf(i, stateOf(uid), id) }));
  // The other people here, so an account can be shared with some of them by name
  // (everyone on this install, your friends first)
  const fr = friendsOf(uid);
  const people = Object.entries(users.users).filter(([id]) => id !== uid).map(([id, u]) => ({ id, name: u.name, tag: u.tag || null, friend: fr.has(id) }))
    .sort((a, b) => b.friend - a.friend);
  B.useCats(s);
  if (B.noteWorth(s, t)) saveDb();   // one net worth number a month, for the chart on Accounts
  const ownerNotes = users.users[uid]?.owner ? { recovered: recoveryNote(), disk: diskWarning() } : undefined;
  return { me: { id: uid, name: nameFor(uid), owner: !!users.users[uid]?.owner }, today: t, version: VERSION, ownerNotes,
    plaid: { configured: plaid.configured, env: plaid.env, used: plaid.env === 'production' ? (db.plaidUsed || 0) : null, limit: plaid.env === 'production' && PLAID_LIMIT ? PLAID_LIMIT : null, back: !!plaid.redirect, ...(plaid.configured ? { calls: plaidCalls() } : {}) }, items, people, splitit: !!db.splitit?.[uid], splititUrl: SPLIT_IT_URL || undefined,
    state: { ...s, accounts: [...s.accounts, ...others], txns: [...s.txns, ...otherTx] } };
}

// ---------- changes the page (and the assistant) can make ----------
// Sample data is made up, so its accounts are nobody else's business: `shared: true` would mean everyone here
const ownSample = d => { const x = sample(d); for (const a of x.accounts) a.shared = []; return x; };
const { OPS, num, text, bad, mergeTap } = require('./ops')(B, { today: () => today(), rid, sample: ownSample });
function applyOp(uid, op, args = {}, inside) {
  if ((op === 'txn.receipt' || op === 'txn.sent' || op === 'txn.share' || op === 'txn.inbox' || op === 'txn.inboxDone' || op === 'txn.inboxBack' || op === 'tap.add' || op === 'txn.splitMatch' || op === 'txn.splitNo') && !inside) bad('Unknown change: ' + op);
  if (op === 'undo') {
    const st = undo.get(uid) || []; const prev = st.pop();
    if (!prev) bad('Nothing to undo.');
    // In place, not a new object: a bank update that is waiting on Plaid holds this one and writes its new charges here.
    // What the bank brought since the snapshot stays (its bookmark has moved on, so it would never be sent again).
    const cur = stateOf(uid), back = JSON.parse(prev);
    const had = new Set((back.txns || []).map(t => t.plaidId).filter(Boolean)), accts = new Set((back.accounts || []).map(a => a.id));
    const fromBank = (cur.txns || []).filter(t => t.plaidId && !had.has(t.plaidId));
    const newAccts = (cur.accounts || []).filter(a => a.item && !accts.has(a.id));
    for (const k of Object.keys(cur)) delete cur[k];
    Object.assign(cur, back);
    if (newAccts.length) cur.accounts = [...(cur.accounts || []), ...newAccts];
    if (fromBank.length) cur.txns = [...(cur.txns || []), ...fromBank];
    saveDb(); return { msg: 'Undone' };
  }
  const fn = Object.hasOwn(OPS, op) && OPS[op]; if (!fn) bad('Unknown change: ' + op);
  const s = stateOf(uid);
  const before = JSON.stringify(s), status = B.budgetStatus(s, B.ymOf(today()), today());
  const waited = (op === 'txn.delete' || op === 'account.delete') && db.splitit?.[uid] ? s.txns.filter(t => t.inbox && !t.other).map(t => [t.id, t.inbox]) : [];
  let msg = fn(s, args);
  if (waited.length) { const ids = new Set(s.txns.map(t => t.id)); forgetInSplitIt(uid, waited.filter(([id]) => !ids.has(id)).map(([, ref]) => ref)); }
  if (op === 'account.share') {   // only people who are really here, never yourself; and say who can see it now
    const x = s.accounts.find(y => y.id === args.id); x.shared = sharedWith(x, uid);
    msg = x.shared.length ? 'Shared with ' + x.shared.map(nameFor).join(', ') : 'Only you can see it now';
  }
  if (JSON.stringify(s) !== before) {
    const u = undo.get(uid) || []; u.push(before); if (u.length > UNDO_STEPS) u.shift(); undo.set(uid, u);
    saveDb();
    sweepReceipts(uid);   // photos of charges that are gone, once Undo can't bring them back
    nudge(uid, status).catch(() => {});
  }
  return { msg };
}

// ---------- Plaid ----------
const plaidAcctType = a => a.type === 'credit' ? 'Credit card' : a.type === 'loan' ? 'Loan' : a.type === 'investment' ? 'Investment' : a.subtype === 'savings' ? 'Savings' : 'Chequing';
async function connectItem(uid, publicToken, inst, instId) {
  const ex = await plaid.exchange(publicToken);
  if (!db.items[ex.item_id]) db.plaidUsed = (db.plaidUsed || 0) + 1;   // counted even if it is disconnected later: Plaid counts it that way too
  db.items[ex.item_id] = { uid, token: plaid.seal(ex.access_token), cursor: null, inst: text(inst || 'Bank', 40), ...(instId ? { instId: text(instId, 40) } : {}), at: Date.now(), hook: plaid.webhook };
  saveDb();
  // The bank is connected even if the first update fails; the error shows on the Accounts page.
  return syncItem(ex.item_id).catch(() => ({ added: 0 }));
}
// A bank connected again after a disconnect: each of its accounts carries on from the old one, keeping its history,
// name, sharing and goals. Matched on the bank, the kind of account and the last 4 digits, or the name when there are none.
const lower = v => String(v || '').trim().toLowerCase();
function carryOn(s, it, a, id, type) {
  const olds = s.accounts.filter(x => x.disconnected && x.type === type && (it.instId && x.instId ? x.instId === it.instId : lower(x.inst) === lower(it.inst)));
  const name = lower(a.name || a.official_name);
  const x = (a.persistent_account_id && olds.find(y => y.pid === a.persistent_account_id))
    || (a.mask && olds.find(y => y.mask === a.mask))
    || olds.find(y => !(a.mask && y.mask) && name && lower(y.bankName || y.name) === name);
  if (!x) return null;
  for (const t of s.txns) if (t.acct === x.id) t.acct = id;
  for (const g of s.goals) if (g.acct === x.id) g.acct = id;
  x.id = id;
  return x;
}
// What a bank charge was for in full, in the money it was in: a split one adds its parts back.
const fullAmount = (s, t) => t.orig ? t.orig.a : B.round2(t.a + s.txns.reduce((n, u) => u.splitOf === t.id ? n + u.a : n, 0));
const edited = t => !!(t.set || t.note || t.tags || t.split || t.sentTo || t.hidden || t.receipt);
// The day from which a bank's charges count as new: two weeks before it was connected.
const freshSince = it => it.at ? B.ymd(new Date(it.at - 14 * 864e5)) : it.cursor ? '' : B.ymd(new Date(Date.now() - 14 * 864e5));
// Before 1.4 the older history of a new bank landed in "New from your bank" too, when it arrived on a later update than
// the first: hundreds of charges from up to two years back, each waiting to be checked. Those stop waiting. Charges
// from since the bank was connected are left alone, however long they have waited. Done once per database (a backup
// from before 1.4 that is restored gets it too).
function settleOldHistory() {
  if (db.historySettled) return 0;
  db.historySettled = Date.now(); saveDb();
  let n = 0;
  for (const [itemId, it] of Object.entries(db.items)) {
    const s = db.people[it.uid]; if (!s || !it.at) continue;
    const from = freshSince(it), mine = new Set((s.accounts || []).filter(a => a.item === itemId).map(a => a.id));
    for (const t of s.txns || []) if (t.fresh && t.plaidId && mine.has(t.acct) && t.date < from) { t.fresh = false; n++; }
  }
  return n;
}
// One update at a time per bank. A webhook, the timer and a tap on Update can arrive together: each waits for the one
// before it and then asks Plaid from where that one left off, so the same charges never come in twice side by side.
// (Every charge is kept by Plaid's own id too, so even a repeated answer only updates what is already there.)
const syncing = new Map();
function syncItem(itemId, opts) {
  const run = (syncing.get(itemId) || Promise.resolve()).catch(() => {}).then(() => syncOnce(itemId, opts));
  syncing.set(itemId, run);
  run.finally(() => { if (syncing.get(itemId) === run) syncing.delete(itemId); }).catch(() => {});
  return run;
}
// ---------- how often each bank is asked ----------
// Plaid looks at a bank one to four times a day by itself and keeps what it found; an update here only collects that.
// So asking more often brings nothing new, and each bank has its own pace: every 2 days, once, twice or three times a
// day (Settings, Banks). Update on the Accounts page still asks every bank right away.
const EVERY = [8, 12, 24, 48], EVERY_TEXT = { 8: '3 times a day', 12: 'twice a day', 24: 'once a day', 48: 'every 2 days' };
const everyText = h => EVERY_TEXT[h] || `every ${h} hours`;
const everyOf = it => EVERY.includes(it.every) ? it.every : BANK_HOURS || (/\b(amex|american express)\b/i.test(it.inst || '') ? 8 : 24);
const DUE_MS = process.env.PLAID_DUE_MS != null && process.env.PLAID_DUE_MS !== '' && +process.env.PLAID_DUE_MS >= 0 ? +process.env.PLAID_DUE_MS : null;   // only the tests change it
const HOUR = 3600e3, DAY = 24 * HOUR, DUE_SLACK = 10 * 60e3, RETRY_MS = 6 * HOUR;
// A bank connected in the last day is asked every hour: its history arrives in pieces over the first hours.
const isYoung = (it, now = Date.now()) => now - (it.at || 0) < DAY;
const dueMs = (it, now) => DUE_MS != null ? DUE_MS : isYoung(it, now) ? Math.min(everyOf(it), 1) * HOUR : everyOf(it) * HOUR;
// Plaid's "there is news" messages reach this app for this bank (one came in the last week): then a bank with no news
// isn't asked at all, only once in a long while in case a message was lost.
const hooked = (it, now = Date.now()) => !!plaid.webhook && it.hook === plaid.webhook && now - (it.hookAt || 0) < 7 * DAY;
function isDue(it, now = Date.now()) {
  if (it.error === 'login') return false;
  const every = dueMs(it, now), since = now - (it.syncedAt || 0);
  if (since < every - (DUE_MS != null ? 0 : DUE_SLACK)) return false;
  // one that failed is tried again after a while, not at every look
  if (it.triedAt && it.triedAt > (it.syncedAt || 0) && now - it.triedAt < Math.min(every, RETRY_MS)) return false;
  if (hooked(it, now) && !it.news && !isYoung(it, now) && since < Math.max(2 * every, 2 * DAY)) return false;
  return true;
}
// When this bank's turn comes at the earliest (null while it waits for a sign-in)
const nextAt = it => { if (it.error === 'login') return null; const every = dueMs(it), failed = it.triedAt && it.triedAt > (it.syncedAt || 0);
  return Math.max((it.syncedAt || 0) + every, failed ? it.triedAt + Math.min(every, RETRY_MS) : 0); };
// Plaid's extras, each with its own monthly fee per bank (see PLAID_EXTRAS in plaid.js). With "keep", a bank is only
// asked for one it already has: Budget it never starts a new paid product on a bank by itself.
const hasExtra = (it, s, itemId, what) => (it.has && what in it.has) ? !!it.has[what]
  : what === 'bills' ? Array.isArray(it.bills) : s.accounts.some(a => a.item === itemId && (a.holdings || []).some(h => String(h.id || '').startsWith('p_')));
const wantsExtra = (it, s, itemId, what) => plaid.extras === 'on' || (plaid.extras === 'keep' && hasExtra(it, s, itemId, what));
// The extras this bank has at Plaid, each with a monthly fee of its own: 'bills' (Recurring Transactions) and
// 'investments' (Holdings). Plaid keeps charging for them while the connection exists, asked or not: the only way to
// drop one is to disconnect the bank and connect it again (new banks get Transactions only unless PLAID_EXTRAS=on).
const paidExtras = (it, s, itemId) => [hasExtra(it, s, itemId, 'bills') && 'bills', hasExtra(it, s, itemId, 'holdings') && 'investments', it.has && it.has.cards && 'card details'].filter(Boolean);
// ---------- card details from the bank (Plaid Liabilities) ----------
// A bank's cards can bring their statement day and balance, minimum payment, due date and interest rate. It is a paid
// extra per bank, so it is only ever asked for a bank the person switched on (it.cards), and only once a day.
const CARDS_EVERY = 20 * HOUR, INST_RECHECK = 30 * DAY;
// Plaid's answers that mean this bank (or these cards) doesn't share card details: switched off again, nothing to pay for
const CARDS_NO = new Set(['PRODUCTS_NOT_SUPPORTED', 'NO_LIABILITY_ACCOUNTS', 'INSTITUTION_NOT_SUPPORTED', 'NO_ACCOUNTS']);
// ...that the person has to allow it first (Reconnect asks them), or that this Plaid account can't use it yet
const CARDS_ALLOW = new Set(['ADDITIONAL_CONSENT_REQUIRED', 'ACCESS_NOT_GRANTED', 'PRODUCT_NOT_READY']);
const CARDS_PLAN = new Set(['INVALID_PRODUCT', 'PRODUCTS_NOT_ENABLED', 'PRODUCT_NOT_ENABLED', 'INVALID_API_KEYS']);
const hasCards = (s, itemId) => s.accounts.some(a => a.item === itemId && a.type === 'Credit card' && !a.disconnected);
// Does this bank share card details through Plaid? true, false, or null when Budget it can't tell (no institution id,
// or Plaid couldn't be asked). Asking is free; the answer is kept for a month.
async function cardSupport(it) {
  if (!it.instId || !plaid.configured) return null;
  db.instInfo = db.instInfo || {};
  const had = db.instInfo[it.instId];
  if (had && Date.now() - had.at < INST_RECHECK) return had.products.includes('liabilities');
  try {
    const inst = await plaid.institution(it.instId), products = Array.isArray(inst.products) ? inst.products.filter(x => typeof x === 'string').slice(0, 40) : [];
    db.instInfo[it.instId] = { products, at: Date.now() }; saveDb();
    return products.includes('liabilities');
  } catch { return had ? had.products.includes('liabilities') : null; }
}
// What the page and the assistant show about one bank's card details
const cardsOf = (it, s, itemId) => !hasCards(s, itemId) ? null : {
  on: !!it.cards, paying: !!(it.has && it.has.cards), at: it.cardsAt || null, note: it.cardsNote || null,
  shares: it.instId && db.instInfo && db.instInfo[it.instId] ? db.instInfo[it.instId].products.includes('liabilities') : null };
async function setCardDetails(uid, itemId, on) {
  const it = Object.hasOwn(db.items, itemId) ? db.items[itemId] : null;
  if (!it || it.uid !== uid) bad('That bank isn’t connected.');
  const s = stateOf(uid);
  if (!on) {
    it.cards = false; saveDb(); changed([uid]);
    return it.has && it.has.cards ? `Budget it stops asking ${it.inst} for card details and goes back to the days you typed. Plaid keeps charging its monthly fee for them while ${it.inst} stays connected: to end it, disconnect ${it.inst} and connect it again.`
      : `Card details from ${it.inst} are off. Budget it uses the statement days you typed.`;
  }
  if (!hasCards(s, itemId)) bad(`${it.inst} has no credit card in Budget it.`);
  if (it.error === 'login') bad(`${it.inst} needs you to sign in again first. Tap Reconnect.`);
  const shares = await cardSupport(it);
  if (shares === false) bad(`${it.inst} doesn’t share card details through Plaid, so switching them on would only add a fee. Type the statement day and due day on the card instead.`);
  it.cards = true; delete it.cardsNote; delete it.cardsAt; saveDb();
  const r = await syncItem(itemId, { manual: true }).catch(e => ({ err: e.message }));
  changed([uid]);
  if (r && r.err) return `Card details are on for ${it.inst}, but the update failed: ${r.err}`;
  const note = it.cardsNote;
  if (note === 'none') { it.cards = false; saveDb(); changed([uid]); return `${it.inst} answered that its cards have no details to share, so card details are off again. Type the statement day and due day on the card instead.`; }
  if (note === 'allow') return `${it.inst} wants you to allow card details first: tap Reconnect on ${it.inst} in Budget it and allow them. Budget it then fills them in.`;
  if (note === 'plan') { it.cards = false; saveDb(); changed([uid]); return 'Your Plaid account can’t use card details (Liabilities) yet. Switch it on in the Plaid dashboard (Products), then try again.'; }
  const n = s.accounts.filter(a => a.item === itemId && a.fromBank).length;
  return `Card details are on for ${it.inst}${n ? `: ${n} card${n === 1 ? '' : 's'} now show${n === 1 ? 's' : ''} the statement, minimum payment, due date and interest rate from the bank` : ''}. Plaid charges a monthly fee for this bank while it stays connected.`;
}
const HOLD_EVERY = 20 * HOUR, BILLS_EVERY = 7 * DAY;   // holdings once a day at most, Plaid's bill list once a week (unless Update is tapped or Plaid says they changed)

async function syncOnce(itemId, opts = {}) {
  const it = db.items[itemId]; if (!it) return { added: 0 };
  // An update that waited its turn behind another one of the same bank (Plaid's message and the regular look can
  // arrive together) is dropped when that one already brought the bank up to date.
  if (opts.ifDue && !(isDue(it) || (isYoung(it) && it.news))) return { added: 0 };
  const s = stateOf(it.uid), news = it.news, started = Date.now();
  it.triedAt = started;
  // the key to the bank connections doesn't open this one (secret.key replaced): say so on the bank, don't stop the rest
  let token; try { token = plaid.open(it.token); } catch { it.error = 'The key to the bank connections (secret.key) doesn’t open this one. Put back the right secret.key.'; saveDb(); return { added: 0 }; }
  // Disconnected (or a backup restored) while Plaid was answering: what it said is about a connection that's gone
  // (or the budget itself was swapped while it waited, by a restore: then nothing is written and the bookmark stays)
  const gone = () => db.items[itemId] !== it || db.people[it.uid] !== s;
  try {
    const ac = await plaid.accounts(token);
    if (gone()) return { added: 0 };
    for (const a of ac.accounts || []) {
      const id = 'p_' + a.account_id, type = plaidAcctType(a);
      let x = s.accounts.find(y => y.id === id) || carryOn(s, it, a, id, type);
      if (!x) { x = { id, item: itemId, shared: false }; s.accounts.push(x); }
      // Back from a disconnect: its old charges come again with new ids, and are matched up on the next update (x.carry)
      if (x.disconnected) { delete x.disconnected; delete x.disconnectedOn; x.carry = true; }
      // Plaid gives what you owe on a card as a positive balance; we show it as money owed (negative).
      const cur = a.balances.current ?? a.balances.available ?? 0;
      Object.assign(x, { item: itemId, name: x.renamed ? x.name : B.niceAcct(a.name || a.official_name || 'Account', { inst: it.inst, mask: a.mask }), bankName: a.name || a.official_name || undefined, inst: it.inst, type, mask: a.mask || '',
        bal: B.round2(['credit', 'loan'].includes(a.type) ? -cur : cur), limit: a.balances.limit || undefined, synced: Date.now() });
      if (it.instId) x.instId = it.instId;
      if (a.persistent_account_id) x.pid = a.persistent_account_id;
      // An account in another currency (a US dollar account) keeps its own money; totals turn it into home money
      const c = /^[A-Z]{3}$/.test(a.balances.iso_currency_code || '') ? a.balances.iso_currency_code : null;
      if (c && c !== B.homeCur(s)) x.cur = c; else delete x.cur;
    }
    B.apartNames(s.accounts.filter(y => y.item === itemId));
    // Investment accounts: what they hold. Not every bank shares this, so a "no" from Plaid just means no holdings.
    if ((ac.accounts || []).some(a => a.type === 'investment') && wantsExtra(it, s, itemId, 'holdings') && (opts.manual || it.holdNews || started - (it.holdAt || 0) >= HOLD_EVERY)) {
      try {
        const hr = await plaid.holdings(token);
        for (const a of ac.accounts) if (a.type === 'investment') { const x = s.accounts.find(y => y.id === 'p_' + a.account_id); if (x) x.holdings = B.plaidHoldings(hr, a.account_id); }
        it.has = { ...it.has, holdings: true }; it.holdAt = started; delete it.holdNews;
      } catch (e) { if (e.code === 'NETWORK' || plaid.needsLogin(e.code)) throw e; }
    }
    // Card details (statement, minimum payment, due date, interest), only for a bank the person switched on
    const credit = (ac.accounts || []).filter(a => a.type === 'credit');
    // (one waiting to be allowed is asked again after Reconnect, not at every update)
    if (it.cards && credit.length && !['allow', 'plan'].includes(it.cardsNote) && (opts.manual || it.cardsNews || started - (it.cardsAt || 0) >= CARDS_EVERY)) {
      try {
        const got = B.plaidCards(await plaid.liabilities(token, credit.map(a => a.account_id)), started);
        if (gone()) return { added: 0 };
        for (const [aid, f] of Object.entries(got)) {
          const x = s.accounts.find(y => y.id === 'p_' + aid); if (!x) continue;
          x.fromBank = f;
          // the bank's purchase rate for the payoff planner, unless the person typed one (account.debt clears aprBank)
          if (f.apr != null && (x.apr == null || x.aprBank)) { x.apr = f.apr; x.aprBank = true; }
        }
        it.has = { ...it.has, cards: true }; it.cardsAt = started; delete it.cardsNews; delete it.cardsNote;
      } catch (e) {
        if (e.code === 'NETWORK' || plaid.needsLogin(e.code)) throw e;
        it.cardsNote = CARDS_NO.has(e.code) ? 'none' : CARDS_ALLOW.has(e.code) ? 'allow' : CARDS_PLAN.has(e.code) ? 'plan' : 'later';
        it.cardsAt = started;   // asked again on the next day's turn, not at every look
        if (it.cardsNote === 'none') it.cards = false;
      }
    }
    if (gone()) return { added: 0 };
    B.useCats(s);
    const before = B.budgetStatus(s, B.ymOf(today()), today());
    const r = await plaid.sync(token, it.cursor);
    if (gone()) return { added: 0 };
    const byPlaid = new Map(s.txns.filter(t => t.plaidId).map(t => [t.plaidId, t]));
    // The charges a carried-on account already had. The bank sends them again with new ids: match on the day, the
    // amount and the name (or the only one with that day and amount), so the person's changes stay and nothing doubles.
    const carried = new Set(s.accounts.filter(x => x.carry && x.item === itemId).map(x => x.id)), had = new Map();
    for (const t of s.txns) if (carried.has(t.acct) && t.plaidId && !t.splitOf) { const k = t.acct + '|' + t.date; had.set(k, [...(had.get(k) || []), t]); }
    const sameAs = (fields, raw, m) => {
      const list = had.get(fields.acct + '|' + fields.date); if (!list) return null;
      const same = list.filter(t => fullAmount(s, t) === (t.orig ? raw : fields.a));
      const hit = same.find(t => B.norm(t.m) === B.norm(m)) || (same.length === 1 ? same[0] : null);
      if (hit) list.splice(list.indexOf(hit), 1);
      return hit;
    };
    B.useCats(s);   // while Plaid was answering, someone else's request may have switched the category list to theirs
    // A new bank brings up to two years, and not in one go: the first update holds about a month and the older history
    // follows on a later one. Only charges from the two weeks before the bank was connected, or newer, wait in
    // "New from your bank". (A bank from before connections had a date keeps the old rule: its first update's last two weeks.)
    const freshFrom = freshSince(it);
    // A pending charge that a phone tap was put together with, and that the bank now takes back (it posted under a new
    // id): the tap goes back to waiting, so the posted charge below lands in it instead of beside it.
    for (const x of r.removed) {
      const t = byPlaid.get(x.transaction_id); if (!t || !t.tapped || !t.pending) continue;
      byPlaid.delete(x.transaction_id); t.tap = { at: typeof t.tapped === 'number' ? t.tapped : Date.now(), acct: t.acct }; t.manual = true;
      delete t.plaidId; delete t.pending; delete t.tapped;
    }
    // A pending charge the bank takes back while the same charge posts under a new id, with nothing saying the two
    // are one (not every bank tells Plaid which pending charge a posted one came from). The pending one used to be
    // thrown away with the person's category, note and split, and the posted one came in as new, to be checked again.
    // Same account, same amount, same name, posted within a week after, and only one that fits: it is that charge.
    const posted = new Map();   // the posted charge's id -> the pending charge it carries on
    {
      const linked = new Set([...r.added, ...r.modified].map(p => p.pending_transaction_id).filter(Boolean));
      const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
      for (const x of r.removed) {
        const t = byPlaid.get(x.transaction_id); if (!t || !t.pending || t.splitOf || linked.has(x.transaction_id)) continue;
        const fits = r.added.filter(p => !p.pending && !p.pending_transaction_id && !byPlaid.has(p.transaction_id) && !posted.has(p.transaction_id) && 'p_' + p.account_id === t.acct
          && B.round2(-p.amount) === fullAmount(s, t) && B.norm(text(p.merchant_name || p.name || 'Bank transaction')) === B.norm(t.m) && days(t.date, p.date) >= 0 && days(t.date, p.date) <= 7);
        if (fits.length === 1) posted.set(fits[0].transaction_id, t);
      }
    }
    let added = 0;
    for (const p of [...r.added, ...r.modified]) {
      let old = byPlaid.get(p.transaction_id) || (p.pending_transaction_id && byPlaid.get(p.pending_transaction_id)) || posted.get(p.transaction_id);
      const a = B.round2(-p.amount), m = text(p.merchant_name || p.name || 'Bank transaction');
      const fields = { plaidId: p.transaction_id, date: p.authorized_date && p.pending ? p.authorized_date : p.date, acct: 'p_' + p.account_id, a, pending: !!p.pending };
      const tc = /^[A-Z]{3}$/.test(p.iso_currency_code || '') ? p.iso_currency_code : null;
      if (tc && tc !== B.homeCur(s)) B.convertTxn(s, fields, tc); else fields.orig = undefined;
      fields.norate = fields.norate || undefined;   // clears an old mark when the update has a rate
      if (!old && carried.has(fields.acct)) old = sameAs(fields, a, m);
      if (old) {   // a pending charge that posted, or Plaid corrected it: keep the person's category, name, note, tags, receipt and split
        if (old.plaidId !== p.transaction_id) byPlaid.delete(old.plaidId);
        const was = fullAmount(s, old), now = old.orig ? a : fields.a;
        if (!old.split) Object.assign(old, fields);
        else {   // the parts stay as the person made them; the first part takes any difference
          Object.assign(old, { plaidId: fields.plaidId, pending: fields.pending, date: fields.date, acct: fields.acct });
          if (now !== was) old.a = B.round2(old.a + now - was);
        }
        // It changed after the person split it or sent it to Split it (a tip added when it posted): ask them to check
        if ((old.split || old.sentTo) && Math.abs(now - was) >= 0.005) old.changed = { was: old.changed ? old.changed.was : was, now, ...(old.orig ? { cur: old.orig.cur } : {}) };
        byPlaid.set(p.transaction_id, old);
      } else {
        const c = B.pickCat(s, m, B.moneyInCat(s, m, fields.a, B.plaidCat(p.personal_finance_category, m, a), fields.date, null, fields.acct)), tap = B.tapFor(s, fields, m);
        // A purchase tapped on the phone already waits for this: the bank's copy goes into it, never beside it
        if (tap) { mergeTap(s, tap, { ...fields, m, c, id: '' }); byPlaid.set(p.transaction_id, tap); continue; }
        const t = { id: rid('t'), ...fields, m, c, note: '', fresh: fields.date >= freshFrom };
        s.txns.push(t); byPlaid.set(p.transaction_id, t); added++;
      }
    }
    // Charges the bank took back (a pending one that never posted) go, with the part split off them. The other side of a
    // transfer they matched stops being one, and gets a category again if the person didn't pick one.
    const removed = new Set(r.removed.map(x => x.transaction_id)), drop = new Set(s.txns.filter(t => t.plaidId && removed.has(t.plaidId)).map(t => t.id));
    if (drop.size) {
      forgetInSplitIt(it.uid, s.txns.filter(t => drop.has(t.id) && t.inbox && !t.other).map(t => t.inbox));
      s.txns = s.txns.filter(t => !drop.has(t.id) && !drop.has(t.splitOf));
      for (const t of s.txns) if (t.pair && drop.has(t.pair)) { delete t.pair; if (!t.set) t.c = B.pickCat(s, t.m, t.a > 0 ? 'income' : null); }
      // Money back that was ticked off against a credit the bank then took away is waiting again (it stayed ticked for
      // good, and the real credit that posted later was never matched). A credit whose charge went is a plain credit.
      for (const t of s.txns) {
        if (t.refund && t.refund.got && drop.has(t.refund.got)) { delete t.refund.got; delete t.refund.on; delete t.refund.amt; }
        if (t.refundOf && drop.has(t.refundOf)) { delete t.refundOf; if (!t.set) t.c = B.pickCat(s, t.m, t.a > 0 ? 'income' : null); }
      }
    }
    // Undo holds copies of the budget from before this: going back to one would lose what the bank just sent for good
    if (r.added.length || r.modified.length || drop.size) undo.delete(it.uid);
    // Bills Plaid found, kept per bank and put together for the person
    // (Never fails the update: the charges above are already in, and stopping here would bring them in again next time
    // without matching transfers or telling anyone. The bills are asked for again on the next update.)
    if (wantsExtra(it, s, itemId, 'bills') && (it.billsNews || started - (it.billsAt || 0) >= BILLS_EVERY)) {
      try { it.bills = B.plaidBills(await plaid.recurring(token)); it.has = { ...it.has, bills: true }; it.billsAt = started; delete it.billsNews; } catch {}
    }
    if (gone()) return { added };
    B.useCats(s);
    s.plaidBills = Object.values(db.items).filter(x => x.uid === it.uid).flatMap(x => x.bills || []);
    it.cursor = r.cursor; it.syncedAt = Date.now();
    if (it.news === news) delete it.news;   // news that came while this update ran is for the next one
    // a bank that warned its sign-in runs out soon (webhook) still updates until then, but keeps asking for Reconnect
    if (!it.expiring) { it.error = null; delete it.loginTold; }
    for (const x of s.accounts) if (carried.has(x.id)) delete x.carry;
    if (added) s.seenNew = 0;
    saveDb();
    if (added) B.matchTransfers(s);
    if (added || drop.size) B.matchRefunds(s);   // money coming back that just arrived
    // pay filed as a transfer and returns filed as income, also among what came in before (once per update, the last 120 days)
    if (added) B.recheckMoneyIn(s);
    saveDb();
    // The update itself worked: a notification that can't be sent is no reason to show the bank as broken
    // In the night (banks post overnight) what it found waits for the morning (morningNews): "$520 at Best Buy" and
    // "Groceries is at 80%" used to buzz the phone at 3 AM. An update she asked for herself tells her as before.
    if (nightNow() && !opts.manual) { if (!s.heldNews) { s.heldNews = { before: before.map(b => ({ cat: b.cat, state: b.state })) }; saveDb(); } }
    else try { await nudge(it.uid, before); await headsUp(it.uid); } catch (e) { console.error(`Notifications after a bank update (${it.inst}):`, e.message); }
    return { added };
  } catch (e) {
    it.error = plaid.needsLogin(e.code) ? 'login' : e.message;
    // Once per sign-in problem, not every few hours: a phone notification that this bank needs them
    if (it.error === 'login' && !it.loginTold) { it.loginTold = Date.now(); notify(it.uid, { title: `${it.inst} needs you to sign in again`, body: 'Open Budget it and tap Reconnect to keep it updating.', tag: 'bank-' + itemId }).catch(() => {}); }
    saveDb();
    throw e;
  }
}
// ---------- Plaid webhooks: a bank has something new ----------
// Plaid calls /plaid/webhook (signed; plaid.verifyWebhook checks it) when a bank has new or changed transactions, or
// when a connection is about to need a sign-in. New transactions come in a minute later; several messages for the
// same bank close together become one update.
const hookTimers = new Map();
const HOOK_WAIT = Math.max(0, +process.env.PLAID_HOOK_WAIT_MS || 60e3);   // only the tests change it
function syncSoon(itemId, ms = HOOK_WAIT, opts) {
  if (hookTimers.has(itemId)) return;
  const t = setTimeout(() => {
    hookTimers.delete(itemId);
    const it = db.items[itemId]; if (!it) return;
    syncItem(itemId, opts).then(() => changed(householdOf(it.uid))).catch(e => { console.error(`Bank sync (${it.inst}):`, e.message); changed([it.uid]); });
  }, ms);
  t.unref?.(); hookTimers.set(itemId, t);
}
function plaidHook(msg) {
  const itemId = typeof msg.item_id === 'string' ? msg.item_id : '', it = db.items[itemId];
  if (!it) return;   // a bank that was disconnected here, or another app's: nothing to do
  db.hookAt = it.hookAt = Date.now();
  const type = String(msg.webhook_type || ''), code = String(msg.webhook_code || '');
  const errCode = msg.error && typeof msg.error.error_code === 'string' ? msg.error.error_code : '';
  if (type === 'ITEM' && (code === 'PENDING_EXPIRATION' || code === 'PENDING_DISCONNECT' || (code === 'ERROR' && plaid.needsLogin(errCode)))) {
    it.error = 'login'; if (code !== 'ERROR') it.expiring = Date.now();
    if (!it.loginTold) { it.loginTold = Date.now(); notify(it.uid, { title: `${it.inst} needs you to sign in again`, body: 'Open Budget it and tap Reconnect to keep it updating.', tag: 'bank-' + itemId }).catch(() => {}); }
    saveDb(); changed([it.uid]); return;
  }
  if (type === 'ITEM' && code === 'LOGIN_REPAIRED') { it.error = null; delete it.loginTold; delete it.expiring; saveDb(); return syncSoon(itemId, Math.min(HOOK_WAIT, 5e3)); }
  if (type === 'ITEM' && code === 'USER_PERMISSION_REVOKED') { it.error = 'login'; saveDb(); changed([it.uid]); return; }
  if ((type === 'TRANSACTIONS' && code === 'SYNC_UPDATES_AVAILABLE') || type === 'HOLDINGS' || (type === 'LIABILITIES' && it.cards) || (type === 'TRANSACTIONS' && code === 'RECURRING_TRANSACTIONS_UPDATE')) {
    // The bank has news. It is collected right away when the bank's turn has come (or it was only just connected);
    // otherwise it waits for its turn, so a bank set to once a day is asked once a day however often Plaid writes.
    it.news = Date.now();
    if (type === 'HOLDINGS') it.holdNews = true;
    if (code === 'RECURRING_TRANSACTIONS_UPDATE') it.billsNews = true;
    if (type === 'LIABILITIES') it.cardsNews = true;
    saveDb();
    if (isYoung(it) || isDue(it)) syncSoon(itemId, HOOK_WAIT, { ifDue: true });
    return;
  }
  saveDb();
}
// Banks connected before the webhook was set (or when its address changed) are pointed at it once.
async function pointBanksAtWebhook() {
  for (const [id, it] of Object.entries(db.items)) {
    if (it.hook === plaid.webhook || it.error === 'login') continue;
    try { await plaid.setWebhook(plaid.open(it.token), plaid.webhook); it.hook = plaid.webhook; saveDb(); }
    catch (e) { console.error(`Couldn’t set the bank webhook for ${it.inst}:`, e.message); if (e.code === 'NETWORK') return; }
  }
}
function setBankEvery(uid, itemId, hours) {
  const it = Object.hasOwn(db.items, itemId) ? db.items[itemId] : null;
  if (!it || it.uid !== uid) bad('That bank isn’t connected.');
  const h = Math.round(+hours); if (!EVERY.includes(h)) bad('Pick every 2 days, once a day, twice a day or 3 times a day.');
  it.every = h; saveDb(); changed([uid]);
  return `${it.inst} updates ${everyText(h)}`;
}
// For the assistant: each bank, how often it updates, and the requests made to Plaid
const bankUpdates = uid => ({ banks: Object.entries(db.items).filter(([, i]) => i.uid === uid).map(([id, i]) => ({ id, name: i.inst, hours: everyOf(i), how: everyText(everyOf(i)), lastUpdate: i.syncedAt || null, next: nextAt(i), needsSignIn: i.error === 'login', extras: paidExtras(i, stateOf(uid), id), cards: cardsOf(i, stateOf(uid), id) })),
  requests: plaid.configured ? plaidCalls() : null });
async function syncAll(uid) {
  let added = 0, banks = 0; const errors = [];
  for (const [id, it] of Object.entries(db.items)) {
    if (uid && it.uid !== uid) continue;
    banks++;
    try { added += (await syncItem(id, { manual: true })).added; } catch (e) { errors.push(`${it.inst}: ${e.message}`); }
  }
  return { added, errors, banks };
}
// Every few minutes: the banks whose turn has come (see isDue) are updated, one after another. After a restart or a
// night with the laptop off, the ones that are overdue catch up on the first look. Ones waiting for a sign-in are left
// for Reconnect.
const START_SYNC = Math.max(0, +process.env.PLAID_START_SYNC_MS || 30e3);   // only the tests change it
const SYNC_LOOK = Math.max(50, +process.env.PLAID_LOOK_MS || 10 * 60e3);    // only the tests change it
let looking = false;
async function syncOverdue() {
  if (looking) return; looking = true;
  try {
    const due = Object.entries(db.items).filter(([, it]) => isDue(it));
    for (const [id, it] of due) {
      if (db.items[id] !== it) continue;
      try { await syncItem(id, { ifDue: true }); changed(householdOf(it.uid)); } catch (e) { console.error(`Bank sync (${it.inst}):`, e.message); changed([it.uid]); }
    }
    if (callsDirty) { callsDirty = false; saveDb(); }
    return due.length;
  } finally { looking = false; }
}
async function removeItem(uid, itemId) {
  const it = db.items[itemId]; if (!it || it.uid !== uid) bad('That bank isn’t connected.');
  try { await plaid.remove(plaid.open(it.token)); } catch (e) { if (e.code !== 'ITEM_NOT_FOUND' && e.code !== 'INVALID_ACCESS_TOKEN') throw e; }
  // The connection goes, here (with its sealed access token) and at Plaid. The history stays: its accounts are marked
  // disconnected, a reconnect carries on from them, and "Delete this history" on an account removes it for good.
  const s = stateOf(uid), ids = new Set(s.accounts.filter(a => a.item === itemId).map(a => a.id));
  for (const a of s.accounts) if (ids.has(a.id)) { a.disconnected = true; a.disconnectedOn = today(); delete a.carry; }
  // A pending charge would never post now. The ones nobody touched go, so a reconnect can't double them.
  const drop = new Set(s.txns.filter(t => ids.has(t.acct) && t.pending && !edited(t)).map(t => t.id));
  s.txns = s.txns.filter(t => !drop.has(t.id));
  // The other side of a transfer one of them matched stops being one (as when the bank takes a pending charge back)
  B.useCats(s);
  for (const t of s.txns) if (t.pair && drop.has(t.pair)) { delete t.pair; if (!t.set) t.c = B.pickCat(s, t.m, t.a > 0 ? 'income' : null); }
  delete db.items[itemId];
  s.plaidBills = Object.values(db.items).filter(x => x.uid === uid).flatMap(x => x.bills || []);
  undo.delete(uid);   // an Undo from before would bring back accounts that look connected to a bank that isn't
  saveDb();
}

// ---------- Split it ----------
const splitIt = (uid, tool, args) => splitItCall(uid, tool, args).then(r => r.text);
// -> { text, result }: what Split it said, and its whole answer (newer ones add structuredContent)
async function splitItCall(uid, tool, args) {
  const c = db.splitit?.[uid]; if (!c) bad('Connect Split it first, in Settings.');
  const why = await splitItOk(c.url); if (why) bad(why);
  let r;
  try {
    r = await fetch(c.url + '/mcp', { redirect: 'error', method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + plaid.open(c.key) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }), signal: AbortSignal.timeout(15000) });
  } catch { bad('Couldn’t reach Split it at ' + c.url + '. Is it running?'); }
  if (r.status === 401) bad('Split it didn’t accept the key. Make a new one with: node server.js mcp-key YOURNAME');
  const j = await r.json().catch(() => ({}));
  const textOut = j.result?.content?.[0]?.text || j.error?.message || 'Split it didn’t answer.';
  if (!r.ok || j.error || j.result?.isError) bad(textOut);
  return { text: textOut, result: j.result };
}
// Budget it calls Split it from the laptop, so an address someone types must not reach the laptop's own
// network (the router, other apps, a cloud's metadata service). SPLIT_IT_URL names the one Split it it may
// call, private or not. Without it only a public https address works. Checked again before every call,
// so a name that later points somewhere private stops working. -> null when it's fine, or the reason.
const NEED_SETTING = 'add SPLIT_IT_URL to budget-it.env (for example SPLIT_IT_URL=http://localhost:8080) and restart';
async function splitItOk(u) {
  let x; try { x = new URL(String(u)); } catch { return 'That address doesn’t look right.'; }
  if (SPLIT_IT_URL) return x.origin === SPLIT_IT_URL ? null : `This Budget it only connects to the Split it at ${SPLIT_IT_URL}.`;
  if (x.protocol !== 'https:') return `Use Split it’s https address. For a Split it on this laptop or your home network, ${NEED_SETTING}.`;
  const host = x.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase(), local = `That address is on this laptop or your home network. To use a Split it there, ${NEED_SETTING}.`;
  if (host === 'localhost' || host.endsWith('.localhost') || (net.isIP(host) && internalIp(host))) return local;
  if (net.isIP(host)) return null;
  let found; try { found = await dns.promises.lookup(host, { all: true }); } catch { return `Couldn’t find ${host}. Check the address.`; }
  return found.some(f => internalIp(f.address)) ? local : null;
}
// What Split it said my part of a new expense is, in dollars, or null when it didn't say.
// Best is the numbers in its answer (structuredContent.yourShareCents, or yourShare in dollars), when it sends them.
// Those are in Split it's home currency: when that isn't the money the amount went in (sent: { amount, cur }),
// my part is the same fraction of what was sent (yourShareCents of totalCents), so it comes back in Budget it's money.
// Otherwise the sentence: newer Split it ends with "Your share: $30.00."; older ones list names and amounts in the same order.
function myShareFrom(msg, result, sent) {
  const sc = result && typeof result === 'object' ? (result.structuredContent && typeof result.structuredContent === 'object' ? result.structuredContent : result) : {};
  const cents = sc.yourShareCents ?? sc.share?.yourShareCents, dollars = sc.yourShare ?? sc.share?.yourShare ?? (typeof sc.share === 'number' ? sc.share : undefined);
  const amt = num(sent?.amount), total = sc.totalCents;
  if (amt > 0 && sent.cur && typeof sc.currency === 'string' && sc.currency.toUpperCase() !== sent.cur) {
    if (!(Number.isInteger(cents) && cents >= 0 && Number.isInteger(total) && total >= cents && total > 0)) return null;   // no fair way back
    return B.round2(amt * cents / total);
  }
  if (Number.isInteger(cents) && cents >= 0) return B.round2(cents / 100);
  if (dollars !== undefined && dollars !== null && num(dollars) >= 0) return num(dollars);
  msg = String(msg || '');
  const m = /Your share: \$([\d,]+\.\d\d)/.exec(msg);
  if (m) return num(m[1].replace(/,/g, ''));
  if (/You’re not in this split/.test(msg)) return 0;
  const l = /between (.+?) \(([^)]+)\)\.?\s*$/.exec(msg); if (!l) return null;
  const names = l[1].split(',').map(x => x.trim().toLowerCase()), amounts = l[2].split('/').map(x => num(x.replace(/[^\d.]/g, '')));
  const i = names.indexOf('you');
  return names.length === amounts.length ? (i < 0 ? 0 : amounts[i]) : null;
}
// "Count only my share": the part others owe back stops counting as my spending. -> what to tell the person
function countMyShare(uid, id, amt, share, to) {
  const t = stateOf(uid).txns.find(x => x.id === id); if (!t) return '';
  const back = share == null ? null : B.round2(amt - share);
  if (back == null) return '. Split it didn’t say what your share is, so the whole amount still counts in your budget';
  if (back > 0 && back < -t.a && !t.split) { const r = applyOp(uid, 'txn.share', { id, amount: back, to }, true); return r.msg ? '. ' + r.msg : ''; }
  if (back > 0 && back >= -t.a && !t.split) { applyOp(uid, 'txn.update', { id, c: 'transfer' }); return '. None of it is yours, so it no longer counts as spending'; }
  return '';
}
// Move a charge to Split it's "To split" list, to divide between friends there later
async function moveToSplitIt(uid, id) {
  const s = stateOf(uid), t = s.txns.find(x => x.id === id && !x.other); if (!t) bad('That transaction isn’t there any more.');
  if (t.a >= 0) bad('Only money you spent can be split.');
  if (t.split || s.txns.some(x => x.splitOf === t.id && x.owed)) bad('This charge is already split.');
  if (t.inbox) return { msg: 'It’s already waiting in Split it to be divided' };
  const amt = B.round2(-t.a), cur = B.homeCur(s);
  const { result } = await splitItCall(uid, 'inbox_add', { title: text(B.showName(t.m), 60), amount: amt, currency: cur, date: t.date, ref: t.id, note: 'From Budget it', from: 'Budget it' });
  const sc = result?.structuredContent || {};
  applyOp(uid, 'txn.inbox', { id: t.id, ref: typeof sc.ref === 'string' && sc.ref ? sc.ref : t.id }, true);
  undo.delete(uid);   // it waits in Split it now: an Undo here would only forget that, and leave it there
  changed([uid]);
  return { msg: `Moved to Split it. Divide it there under To split, and only your share will count here` };
}
// A charge that waited in Split it and is gone here (the bank took a pending one back, or a cash purchase was deleted)
// comes off the To split list there too. It used to stay there as a charge nobody could find here: dividing it
// changed nothing in this budget. Never holds up or fails what called it.
let forgetting = Promise.resolve();
function forgetInSplitIt(uid, refs) {
  if (!refs.length || !db.splitit?.[uid]) return forgetting;
  return forgetting = forgetting.then(async () => { for (const ref of refs.slice(0, 50)) await splitItCall(uid, 'dismiss_inbox_item', { item: ref }).catch(() => {}); });
}
// What happened to charges waiting in Split it: once split, only my share counts; once removed there, it's mine again
const SPLIT_RECHECK = 100;   // how many already-divided charges are looked at again
const inboxChecked = new Map();   // uid -> last check, so opening the app often doesn't call Split it every time
async function checkSplitInbox(uid, force) {
  if (!db.splitit?.[uid]) return 0;
  // Charges still waiting there, and the newest ones already divided there: an expense deleted in Split it, or its
  // split edited, changes what counts here (it used to stay as first divided).
  const waiting = stateOf(uid).txns.filter(x => x.inbox && !x.other);
  const shared = stateOf(uid).txns.filter(x => x.wasInbox && !x.inbox && !x.other && !x.splitOf).sort((a, b) => b.date.localeCompare(a.date)).slice(0, SPLIT_RECHECK);
  if (!waiting.length && !shared.length) return 0;
  if (!force && Date.now() - (inboxChecked.get(uid) || 0) < 60e3) return 0;
  inboxChecked.set(uid, Date.now());
  const { result } = await splitItCall(uid, 'inbox_status', { refs: [...waiting.map(x => x.inbox), ...shared.map(x => x.wasInbox)].slice(0, 200) });
  const items = Array.isArray(result?.structuredContent?.items) ? result.structuredContent.items : [];
  const shareOf = (it, amt) => { const tot = it.totalCents, mine = it.yourShareCents;
    return Number.isInteger(mine) && mine >= 0 ? (Number.isInteger(tot) && tot > 0 && tot !== Math.round(amt * 100) ? B.round2(amt * mine / tot) : B.round2(mine / 100)) : null; };
  let n = 0;
  for (const it of items) {
    const txns = stateOf(uid).txns, t = txns.find(x => x.inbox && x.inbox === it?.ref);
    if (!t) {
      // divided earlier: is it still divided the same way?
      const u = txns.find(x => x.wasInbox && !x.inbox && x.wasInbox === it?.ref && !x.other && !x.splitOf); if (!u) continue;
      const part = txns.find(x => x.splitOf === u.id && x.owed), amt = B.round2(-(u.a + (part ? part.a : 0)));
      if (it.state === 'waiting' || it.state === 'removed') {
        if (u.c === 'transfer' && !part) continue;   // none of it was mine: its category was changed, which can't be told apart from my own change
        applyOp(uid, 'txn.inboxBack', { id: u.id, waiting: it.state === 'waiting' }, true); n++; continue;
      }
      if (it.state !== 'split' || (!part && u.split)) continue;
      const share = shareOf(it, amt); if (share == null || Math.abs(share - -u.a) < 0.005 || (u.c === 'transfer' && !part)) continue;
      const to = text(it.group || it.friend || u.sentTo || 'Split it', 60);
      applyOp(uid, 'txn.inboxBack', { id: u.id, keep: true }, true);
      applyOp(uid, 'txn.sent', { id: u.id, to }, true);
      countMyShare(uid, u.id, amt, share, to); n++; continue;
    }
    if (it.state === 'removed') { applyOp(uid, 'txn.inboxDone', { id: t.id }, true); n++; continue; }
    if (it.state !== 'split') continue;
    const amt = B.round2(-t.a), to = text(it.group || it.friend || 'Split it', 60);
    applyOp(uid, 'txn.inboxDone', { id: t.id, to }, true);
    countMyShare(uid, t.id, amt, shareOf(it, amt), to); n++;
  }
  if (n) { undo.delete(uid); changed([uid]); }   // Split it has divided or dropped them: Undo can't take that back
  return n;
}
// ---------- Split it: what's already there (housemates.js) ----------
// Every 10 minutes, and when the app opens (at most every 5), Budget it asks Split it for the last 45 days of expenses
// and payments, and for the house bills. The bills a housemate pays go in the budget (st.splitBills, for Safe to
// spend and the money calendar). The expenses and payments become suggestions, kept here only: nothing changes until
// the person, or their assistant after asking them, says yes. A Split it older than 2.7 sends no numbers: no suggestions.
const HM = require('./housemates')(B);
const splitSeen = new Map();   // uid -> { at, entries }
async function checkSplitLinks(uid, force) {
  if (!db.splitit?.[uid]) { splitSeen.delete(uid); return null; }
  const was = splitSeen.get(uid);
  if (!force && was && Date.now() - was.at < 5 * 60e3) return was;
  const now = { at: Date.now(), entries: was?.entries || [] }; splitSeen.set(uid, now);
  const t = today(), home = B.homeCur(stateOf(uid));
  try {
    const { result } = await splitItCall(uid, 'recent_expenses', { since: B.addDays(t, -HM.LOOK_BACK - 7), limit: 50 });
    const sc = result?.structuredContent;
    now.entries = Array.isArray(sc?.entries) && (!sc.currency || sc.currency === home) ? sc.entries.slice(0, 50) : [];
    if (Array.isArray(sc?.entries) && (!sc.currency || sc.currency === home)) followSent(uid, sc.entries, B.addDays(t, -HM.LOOK_BACK - 7));
  } catch (e) { if (force) throw e; }
  try {
    const { result } = await splitItCall(uid, 'list_bills', {});
    const list = HM.houseBillsFrom(result?.structuredContent, home, t), s = stateOf(uid), mine = HM.remindedThere(result?.structuredContent, home), next = { day: t, list, ...(mine.length ? { reminded: mine } : {}) };
    if (JSON.stringify(s.splitBills) !== JSON.stringify(next)) { s.splitBills = next; saveDb(); changed(householdOf(uid)); }
  } catch (e) { if (force) throw e; }
  return now;
}
// A charge sent to Split it with "count only my share" follows the expense there, the same as one divided from To split:
// deleted there, all of it counts again; its split changed there, the part owed back is worked out again. (It used to
// keep "owed back by housemates" after the expense was deleted in Split it, so $60 of a $90 Costco run counted as
// nothing and as money still to come back.) entries: Split it's recent_expenses since `since`, newest first, at most 50.
function followSent(uid, entries, since) {
  const s = stateOf(uid), full = entries.length < 50, oldest = entries.length ? entries[entries.length - 1].date : since;
  let n = 0;
  for (const u of s.txns.filter(x => x.sentRef && !x.other && !x.splitOf && !x.inbox && !x.wasInbox && x.date >= since)) {
    const part = s.txns.find(x => x.splitOf === u.id && x.owed); if (!part) continue;   // none of it, or all of it, was counted as mine
    const e = entries.find(x => x && (x.id === u.sentRef || x.id === 'p-' + u.sentRef));
    if (!e) {
      // not in the list: deleted there, unless the list was cut off at 50 before this charge's day
      if (!full && !(u.date > oldest)) continue;
      applyOp(uid, 'txn.inboxBack', { id: u.id }, true); n++; continue;
    }
    if (e.kind !== 'expense' || !e.paidByYou || !Number.isInteger(e.amountCents) || !Number.isInteger(e.yourShareCents)) continue;
    const back = B.round2((e.amountCents - e.yourShareCents) / 100);
    if (Math.abs(back - -part.a) < 0.005) continue;
    const to = text(e.group || u.sentTo || 'Split it', 60), whole = B.round2(-(u.a + part.a));
    applyOp(uid, 'txn.inboxBack', { id: u.id, keep: true }, true);
    if (back > 0 && back < whole) applyOp(uid, 'txn.share', { id: u.id, amount: back, to }, true);
    else if (back > 0) applyOp(uid, 'txn.update', { id: u.id, c: 'transfer' });
    n++;
  }
  if (n) { undo.delete(uid); saveDb(); changed([uid]); }
  return n;
}
// The suggestions as they stand now (the bank lines may have changed since Split it was asked)
const splitMatches = uid => HM.matches(stateOf(uid), splitSeen.get(uid)?.entries || [], today(), B.homeCur(stateOf(uid)));
// Yes to one: the bank line changes here, and a payback that Split it still waits on is confirmed there too
async function acceptSplitMatch(uid, id) {
  const x = splitMatches(uid).find(m => m.id === id); if (!x) bad('That suggestion isn’t there any more. Ask for the list again.');
  const r = applyOp(uid, 'txn.splitMatch', { id: x.txn, kind: x.kind, ref: x.ref, who: x.who, back: x.back, c: x.c }, true);
  let msg = r.msg;
  if (x.kind === 'payback' && x.confirm) {
    try { await splitItCall(uid, 'confirm_payment', { from: x.who, amount: x.amount }); msg += `, and confirmed in Split it`; undo.delete(uid); }
    catch (e) { msg += `. Split it didn’t confirm it (${String(e.message).slice(0, 120)}): confirm it there`; }
  }
  changed(householdOf(uid));
  return { msg, match: x };
}
function dismissSplitMatch(uid, id) {
  const x = splitMatches(uid).find(m => m.id === id); if (!x) bad('That suggestion isn’t there any more. Ask for the list again.');
  const r = applyOp(uid, 'txn.splitNo', { id: x.txn, ref: x.ref }, true); changed(householdOf(uid));
  return { msg: r.msg, match: x };
}
// The group names in Split it's list_groups answer, one a line. Split it 2.2 puts each name in quotes
// ("House": you, Mo...), so a name with a colon survives; older ones write House: you, Mo...
const splitGroupsFrom = txt => String(txt || '').split('\n').map(l => {
  const m = /^\s*("(?:[^"\\]|\\.)*")\s*:/.exec(l);
  if (m) try { return String(JSON.parse(m[1])).trim(); } catch {}
  return l.split(':')[0].trim();
}).filter(g => g && !/not in any groups/i.test(g));

// ---------- phone notifications ----------
let pushKeys = push.loadKeys(PUSH_KEYS_FILE);
async function notify(uid, message, only) {   // only: one phone's endpoint
  let sent = 0, changed = false;
  // Someone else is home (Home it says so): the phone's notification says what happened, not how much
  if (await hideMoneyFor(uid)) message = { ...message, title: noAmounts(message.title), body: noAmounts(message.body) };
  for (const sub of [...(pushes.subs[uid] || [])]) {
    if (only && sub.endpoint !== only) continue;
    const r = await push.sendOne(pushKeys, sub, { url: '/', ...message }, PUSH_CONTACT);
    if (r === 'ok') sent++;
    if (r === 'gone') { pushes.subs[uid] = pushes.subs[uid].filter(s => s !== sub); changed = true; }
  }
  if (changed) savePushes();
  return sent;
}
// Tell people when a budget crosses 80% or runs out. Once per budget per month for each level.
async function nudge(uid, before) {
  const s = stateOf(uid), ym = B.ymOf(today()), after = B.budgetStatus(s, ym, today());
  s.nudged = s.nudged || {};
  for (const b of after) {
    if (B.isHome(b.cat)) continue;
    const was = before.find(x => x.cat === b.cat)?.state || 'ok';
    const lvl = b.state === 'over' && was !== 'over' ? 'over' : b.state === 'near' && was === 'ok' ? 'near' : null;
    const key = `${ym}:${b.cat}:${lvl}`;
    if (!lvl || s.nudged[key]) continue;
    s.nudged[key] = Date.now(); saveDb();
    await notify(uid, { title: lvl === 'over' ? `${b.name} is over budget` : `${b.name} is at ${Math.round(b.spent / b.limit * 100)}%`,
      body: lvl === 'over' ? `${B.dollars(-b.left)} over this month.` : `${B.dollars(b.left)} left for the rest of the month.`, tag: 'budget-' + b.cat });
  }
  for (const k of Object.keys(s.nudged)) if (!k.startsWith(ym)) delete s.nudged[k];
}
// Big or unusual charges, new subscriptions, price increases, low chequing. Each one goes to the phone once.
async function headsUp(uid, t = today()) {
  const s = stateOf(uid);
  // the day chequing went low, until it isn't: the low heads-up's key, so one low spell sends it once (budget.js alerts)
  const low = B.lowChequing(s, t);
  if (low && !s.lowFrom) { s.lowFrom = t; saveDb(); } else if (!low && s.lowFrom) { delete s.lowFrom; saveDb(); }
  const sent = new Set(s.alerted || []), fresh = B.alerts(s, t).filter(a => !sent.has(a.key));
  if (!fresh.length) return;
  s.alerted = [...sent, ...fresh.map(a => a.key)].slice(-300); saveDb();
  // More than 3 at once (the laptop was off for a few days, or a night's worth in the morning) is one notification
  // that lists them, not a row of buzzes. Each is still on the page to look at.
  if (fresh.length > 3) return notify(uid, { title: `${fresh.length} things to look at in Budget it`, body: fresh.map(a => a.title).join(', '), tag: 'alert-many', url: fresh.some(a => a.id) ? '/?do=review' : '/' });
  for (const a of fresh) await notify(uid, { title: a.title, body: a.body, tag: 'alert-' + a.kind, url: a.id ? '/?do=review' : '/' });
}
// Midnight to 8 in the morning: a bank update's heads-ups and budget nudges wait (s.heldNews, kept in the database so
// a restart doesn't lose them) and go out the first look after 8.
const MORNING = 8;
const nightNow = (now = new Date()) => now.getHours() < MORNING;
async function morningNews(now = new Date()) {
  if (nightNow(now)) return;
  for (const [uid, s] of Object.entries(db.people)) {
    const h = s.heldNews; if (!h) continue;
    delete s.heldNews; saveDb();
    try { await nudge(uid, Array.isArray(h.before) ? h.before : []); await headsUp(uid); } catch (e) { console.error('Morning heads-ups:', e.message); }
  }
}
// Sunday evening: how the week went.
async function weeklyCheckIn() {
  const now = new Date(); if (now.getDay() !== 0 || now.getHours() < 18) return;
  const t = today();
  for (const [uid, s] of Object.entries(db.people)) {
    if (!pushes.subs[uid]?.length || s.weeklyOn === t || !s.txns?.length) continue;
    s.weeklyOn = t; saveDb();
    try {   // one budget that can't be worked out never keeps the others from theirs
      B.useCats(s);
      const w = B.week(s, t); if (!w.spent && !w.usual) continue;
      const diff = w.usual == null ? null : w.spent - w.usual;
      await notify(uid, { title: `You spent $${w.spent.toFixed(0)} this week`, tag: 'weekly',
        body: diff == null ? 'Everyday spending, leaving out home & bills.' : Math.abs(diff) < 10 ? 'About the same as a usual week.' : `$${Math.abs(diff).toFixed(0)} ${diff < 0 ? 'less' : 'more'} than a usual week.` });
    } catch (e) { console.error('Weekly check-in:', e.message); }
  }
}
// Bill reminders, in the evening: the evening before a bill is due, and earlier too if the person picked
// 2, 3 or 7 days ahead (Plans, under the bills). Dates count from today's date, not 24-hour steps, so clock changes don't skip a day.
async function billReminders(now = new Date()) {
  const t = B.ymd(now), h = now.getHours();
  if (h < 18) return;
  const when = (b, n) => n === 1 ? 'tomorrow' : n < 7 ? new Date(b.due + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long' }) : 'in a week';
  for (const [uid, s] of Object.entries(db.people)) {
    if (!pushes.subs[uid]?.length || s.remindedOn === t) continue;
    s.remindedOn = t; saveDb();
    try {   // one budget that can't be worked out never keeps the others from their reminders
      // A bill she pays in Split it, which Split it already reminds her of the morning before and on the day (its list
      // as of today says so), has no evening "due tomorrow" from here too: she had the same Internet bill twice in one day.
      const there = s.splitBills && s.splitBills.day === t && Array.isArray(s.splitBills.reminded) ? s.splitBills.reminded : [];
      const due = B.billNudges(s, t).filter(x => !(x.days === 1 && there.some(r => r.due === (x.b.next || x.b.due) && B.nameLike(r.title, x.b.n))));
      const one = due[0], same = due.every(x => x.days === one.days);
      if (due.length) await notify(uid, { title: due.length === 1 ? `${one.b.n} is due ${when(one.b, one.days)}` : same ? `${due.length} bills due ${when(one.b, one.days)}` : `${due.length} bills coming up`,
        body: due.map(x => `${x.b.n} ${B.dollars(x.b.a)}${same ? '' : ' ' + when(x.b, x.days)}`).join(', '), tag: 'bills' });
    } catch (e) { console.error('Bill reminders:', e.message); }
    try { await moneyReminders(uid, s, t); } catch (e) { console.error('Reminders:', e.message); }
  }
}

// ---------- backups: one a day (30 kept) and one a week (a year kept) ----------
// Plus a copy at every start (that covers each update), 5 kept, and one every 6 hours, 8 kept (two days).
let lastBackupAt = null;
const KEEP_START = 5, KEEP_6H = 8;
const stampOf = d => `${B.ymd(d)}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
// Each step on its own: a full disk or one bad file skips that step, never the rest, and never stops the app.
const step = (what, fn) => { try { return fn(); } catch (e) { if (DISK_CODES.has(e.code)) noteDisk(e, what); else console.error(`Backup (${what}):`, e.message); } };
function trimCopies(re, keep) {   // only names this exact pattern matches, oldest first by name (the date is in the name)
  const old = fs.readdirSync(BACKUP_DIR).filter(f => re.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.unlinkSync(path.join(BACKUP_DIR, f));
}
function safetyCopy(kind) {   // 'start' or '6h': a copy of db.json as it is right now
  flushDb(); if (!fs.existsSync(DB_FILE)) return;
  step(kind + ' copy', () => {
    fs.copyFileSync(DB_FILE, path.join(BACKUP_DIR, `db-${kind}-${stampOf(new Date())}.json`));
    trimCopies(new RegExp(`^db-${kind}-\\d{4}-\\d\\d-\\d\\dT\\d{4}\\.json$`), kind === 'start' ? KEEP_START : KEEP_6H);
  });
}
function backup() {
  flushDb();
  const now = new Date(), day = B.ymd(now);
  const file = path.join(BACKUP_DIR, `db-${day}.json`);
  step('daily copy', () => {
    if (!fs.existsSync(file) && fs.existsSync(DB_FILE)) { fs.copyFileSync(DB_FILE, file); lastBackupAt = Date.now(); }
    else if (!lastBackupAt && fs.existsSync(file)) lastBackupAt = fs.statSync(file).mtimeMs;
  });
  const weekly = path.join(BACKUP_DIR, `db-weekly-${day}.json`);
  step('weekly copy', () => { if (now.getDay() === 0 && !fs.existsSync(weekly) && fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, weekly); });
  step('old copies', () => { trimCopies(/^db-\d{4}-\d\d-\d\d\.json$/, KEEP_BACKUPS); trimCopies(/^db-weekly-\d{4}-\d\d-\d\d\.json$/, KEEP_WEEKLY); });
  for (const f of [USERS_FILE, PUSH_FILE]) try { JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, f + '.bak'); } catch (e) { if (DISK_CODES.has(e.code)) noteDisk(e, path.basename(f) + '.bak'); }
  for (const [t, s] of Object.entries(users.sessions)) if (s.exp < Date.now() || !users.users[s.uid]) delete users.sessions[t];
  saveUsers();
  step('receipts', receiptsBackup);
  copyOut();
}
// The copy that survives this laptop's disk: today's full backup in BACKUP_COPY_DIR, if it isn't there yet.
// Without BACKUP_PASSPHRASE the copy isn't locked, so it leaves out secret.key: whoever finds the drive gets the
// budgets, but not a way into anyone's bank. Always, not only while banks are connected: the same key seals every
// bank connected later, so an old copy with it would open the newer ones. Restoring it on this laptop still works.
const copyState = { at: null, error: null, note: null };
const copyName = day => `budget-it-backup-${day}.${BACKUP_PASSPHRASE ? 'locked' : 'zip'}`;
const sealedCount = (d = db) => Object.keys(d.items || {}).length + Object.keys(d.splitit || {}).length;
const NO_KEY_NOTE = 'Copies leave out the bank key until you set BACKUP_PASSPHRASE. Restoring one needs this laptop’s data/secret.key.';
function copyOut(force) {
  if (!BACKUP_COPY_DIR) return null;
  try {
    fs.mkdirSync(BACKUP_COPY_DIR, { recursive: true });
    const mine = () => fs.readdirSync(BACKUP_COPY_DIR).filter(f => /^budget-it-backup-\d{4}-\d\d-\d\d\.(zip|locked)$/.test(f)).sort();
    const file = path.join(BACKUP_COPY_DIR, copyName(B.ymd(new Date())));
    const noKey = !BACKUP_PASSPHRASE;
    copyState.note = noKey && sealedCount() > 0 ? NO_KEY_NOTE : null;
    if (force || !fs.existsSync(file)) writeBackupFile(file, BACKUP_PASSPHRASE, { noKey });
    const all = mine(); for (const f of all.slice(0, Math.max(0, all.length - KEEP_COPIES))) fs.unlinkSync(path.join(BACKUP_COPY_DIR, f));
    copyState.at = fs.statSync(path.join(BACKUP_COPY_DIR, mine().pop())).mtimeMs; copyState.error = null;
  } catch (e) {
    copyState.error = e.code === 'ENOSPC' || e.code === 'EDQUOT' ? `The drive at ${BACKUP_COPY_DIR} is full.` : e.code === 'ENOENT' || e.code === 'EACCES' || e.code === 'EROFS' ? `Can’t write to ${BACKUP_COPY_DIR}. Is the drive plugged in?` : e.message;
    console.error('Backup copy:', e.message);
  }
  return copyState;
}
const backupList = () => { try { return fs.readdirSync(BACKUP_DIR).filter(f => COPY_RE.test(f))
  .map(f => { const st = fs.statSync(path.join(BACKUP_DIR, f)); return { file: f, bytes: st.size, at: st.mtimeMs }; }).sort((a, b) => b.at - a.at); } catch { return []; } };

// A backup locked with a passphrase: "BIBK1\n", 16 bytes of salt, 12 of nonce, a 16 byte seal, then the zip,
// encrypted with AES-256-GCM. The key comes from the passphrase through scrypt, so guessing is slow.
const LOCK_MAGIC = Buffer.from('BIBK1\n');
const lockKey = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
function lock(buf, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', lockKey(pass, salt), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([LOCK_MAGIC, salt, iv, c.getAuthTag(), enc]);
}
const isLocked = buf => buf.length > 50 && buf.subarray(0, LOCK_MAGIC.length).equals(LOCK_MAGIC);
function unlock(buf, pass) {
  if (!pass) throw new Error('This backup is locked. Enter its passphrase.');
  const o = LOCK_MAGIC.length, d = crypto.createDecipheriv('aes-256-gcm', lockKey(pass, buf.subarray(o, o + 16)), buf.subarray(o + 16, o + 28));
  d.setAuthTag(buf.subarray(o + 28, o + 44));
  try { return Buffer.concat([d.update(buf.subarray(o + 44)), d.final()]); } catch { throw new Error('That passphrase doesn’t open this backup.'); }
}
// Receipt photos never change (a new photo gets a new name), so each one is copied into backups/receipts once.
// Photos no charge points to any more (removed, or the charge or its account deleted) go once Undo can't bring them back.
const heldByUndo = f => [...undo.values()].some(list => list.some(x => x.includes(f)));
function sweepReceipts(uid) {   // one person's, right after a change of theirs
  let names; try { names = fs.readdirSync(RECEIPT_DIR).filter(f => f.startsWith(uid + '_')); } catch { return; }
  // the photos charges point to, looked up at once: searching all the charges for each photo took a tenth of a
  // second per change on a big budget. Only one that isn't found is looked for everywhere, the slow way.
  const held = new Set(); for (const t of db.people[uid]?.txns || []) if (t.receipt) held.add(path.basename(String(t.receipt)));
  names = names.filter(f => !held.has(f));
  if (!names.length) return;
  const now = JSON.stringify(db.people[uid]?.txns || []);
  for (const f of names) if (!now.includes(f) && !heldByUndo(f)) try { fs.rmSync(path.join(RECEIPT_DIR, f), { force: true }); } catch {}
}
function receiptsBackup() {
  let names; try { names = fs.readdirSync(RECEIPT_DIR); } catch { return; }
  const keep = new Set(); for (const s of Object.values(db.people)) for (const t of s.txns || []) if (t.receipt && !String(t.receipt).startsWith('data:')) keep.add(path.basename(t.receipt));
  const dir = path.join(BACKUP_DIR, 'receipts'); fs.mkdirSync(dir, { recursive: true });
  for (const f of names) {
    const fp = path.join(RECEIPT_DIR, f);
    try {
      if (keep.has(f)) { if (!fs.existsSync(path.join(dir, f))) fs.copyFileSync(fp, path.join(dir, f)); }
      else if (!heldByUndo(f) && Date.now() - fs.statSync(fp).mtimeMs > 10 * 60e3) fs.rmSync(fp, { force: true });
    } catch {}
  }
}
const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = buf => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ -1) >>> 0; };
// entries: [{name, data: Buffer, or a function that reads it}], stored (not compressed). The zip goes to write()
// piece by piece, so a backup written to a file holds one receipt photo in memory at a time, not all of them.
function zipStream(entries, write) {
  const central = []; let off = 0, count = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const e of entries) {
    const name = e.name, data = typeof e.data === 'function' ? e.data() : e.data;
    if (!data) continue;   // a file that went away while the backup was being made
    const n = Buffer.from(name, 'utf8'), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26); local.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt16LE(0, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36); c.writeUInt32LE(0, 38); c.writeUInt32LE(off, 42);
    write(local); write(n); write(data); central.push(c, n); off += local.length + n.length + data.length; count++;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16); end.writeUInt16LE(0, 20);
  write(cd); write(end);
}
function zipWrite(entries) { const parts = []; zipStream(entries, b => parts.push(b)); return Buffer.concat(parts); }
// Unpacked, a backup may come to at most `max` bytes (a few hundred MB of receipt photos is plenty), so a small
// file that inflates to gigabytes can't take the laptop's memory. A cut-off zip says it's damaged.
function zipRead(buf, max = 2e9) {   // -> { name: Buffer }, understands stored and deflated entries
  try { return zipEntries(buf, max); } catch (e) {
    if (e.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('That backup unpacks too big, so it wasn’t read.');
    if (e instanceof RangeError) throw new Error('That zip is damaged.');
    throw e;
  }
}
function zipEntries(buf, max) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('That file isn’t a zip.');
  const n = buf.readUInt16LE(e + 10); let o = buf.readUInt32LE(e + 16); const outp = {};
  let left = max;
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(o) !== 0x02014b50) throw new Error('That zip is damaged.');
    const method = buf.readUInt16LE(o + 10), csize = buf.readUInt32LE(o + 20), nlen = buf.readUInt16LE(o + 28), xlen = buf.readUInt16LE(o + 30), clen = buf.readUInt16LE(o + 32), lo = buf.readUInt32LE(o + 42);
    const name = buf.subarray(o + 46, o + 46 + nlen).toString('utf8');
    const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), raw = buf.subarray(ds, ds + csize);
    if (method !== 0 && method !== 8) throw new Error('That zip uses a kind of compression this can’t read.');
    if (raw.length < csize) throw new Error('That zip is damaged.');
    if (!name.endsWith('/')) {
      if (left <= 0 || (method === 0 && raw.length > left)) throw new Error('That backup unpacks too big, so it wasn’t read.');
      outp[name] = method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: left }) : Buffer.from(raw); left -= outp[name].length;
    }
    o += 46 + nlen + xlen + clen;
  }
  return outp;
}
// Put a backup back. What is here now is kept first (data/backups/before-restore-...), so a restore can itself be undone.
// Every file is checked before anything is replaced, so a wrong or damaged file changes nothing.
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
function parseShape(files, name, check) {
  if (!files[name]) return null;
  let x; try { x = JSON.parse(files[name].toString('utf8')); } catch { throw new Error(`${name} in that backup is damaged, so nothing was changed.`); }
  const why = check(x); if (why) throw new Error(`${name} in that backup doesn’t look like Budget it data (${why}), so nothing was changed.`);
  return x;
}
const dbShape = x => !isObj(x) ? 'it isn’t an object' : !isObj(x.people) ? 'no people in it' : Object.values(x.people).some(s => !isObj(s)) ? 'a budget that isn’t one'
  : x.items != null && !isObj(x.items) ? 'its bank connections aren’t a list' : x.splitit != null && !isObj(x.splitit) ? 'its Split it links aren’t a list' : null;
const usersShape = x => !isObj(x) ? 'it isn’t an object' : !isObj(x.users) ? 'no users in it' : x.sessions != null && !isObj(x.sessions) ? 'its sign-ins aren’t a list'
  : x.invites != null && !isObj(x.invites) ? 'its invites aren’t a list' : Object.values(x.users).some(u => !isObj(u) || typeof u.name !== 'string') ? 'a person without a name' : null;
function restoreBackup(buf, pass) {
  if (isLocked(buf)) buf = unlock(buf, pass);
  // A plain db.json (like data/backups/db-2026-11-10.json) restores the budgets alone; sign-ins stay as they are.
  const plain = buf.subarray(0, 64).toString('utf8').trimStart().startsWith('{');
  const files = plain ? { 'db.json': buf } : zipRead(buf);
  if (!files['db.json']) throw new Error('That backup has no db.json in it.');
  const next = parseShape(files, 'db.json', dbShape);
  const nextUsers = parseShape(files, 'users.json', usersShape);
  const nextPush = parseShape(files, 'push.json', x => !isObj(x) || (x.subs != null && !isObj(x.subs)) ? 'no list of phones' : null);
  if (sealedCount(next) && !files['secret.key']) {
    // Copies made without BACKUP_PASSPHRASE leave the key out: the one here has to be the one that sealed them.
    const box = Object.values(next.items || {})[0]?.token || Object.values(next.splitit || {})[0]?.key;
    const noKey = !(process.env.BUDGET_IT_KEY || '').trim() && !fs.existsSync(path.join(DATA_DIR, 'secret.key'));
    let opens = !noKey; if (opens && box) try { plaid.open(box); } catch { opens = false; }
    if (!opens) throw new Error(noKey ? 'That backup has bank connections but not the key that unlocks them (secret.key). Copies made without BACKUP_PASSPHRASE leave it out: put the laptop’s old data/secret.key back first, or restore a backup that has it.'
      : 'That backup has bank connections, and the key on this laptop (secret.key) doesn’t unlock them. Put back the secret.key from the laptop that made it, or restore a backup that has it.');
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  flushDb(); if (dbDirty && diskState.error) throw new Error(diskState.error);
  for (const f of ['db.json', 'users.json', 'push.json', 'secret.key']) { const fp = path.join(DATA_DIR, f); if (fs.existsSync(fp)) fs.copyFileSync(fp, path.join(BACKUP_DIR, `before-restore-${stamp}-${f}`)); }
  // the last 5 restores' copies are kept (they hold secret.key too), older ones go
  try { const old = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('before-restore-')).sort(), stamps = [...new Set(old.map(f => f.slice(15, 15 + stamp.length)))];
    for (const f of old) if (stamps.indexOf(f.slice(15, 15 + stamp.length)) < stamps.length - 5) fs.unlinkSync(path.join(BACKUP_DIR, f)); } catch {}
  if (files['secret.key']) { fs.writeFileSync(path.join(DATA_DIR, 'secret.key'), files['secret.key'], { mode: 0o600 }); plaid.forgetKey(); }
  // banks connected since the backup: still connected at Plaid, but not in the restored budget. Say which.
  const lostBanks = Object.entries(db.items || {}).filter(([id]) => !(next.items || {})[id]).map(([, it]) => it.inst || 'A bank');
  db = next; db.people = db.people || {}; db.items = db.items || {}; dbDirty = true; undo.clear();
  // Sessions are not restored: the ones signed out since the backup stay signed out, and current ones keep working if that person is still there.
  if (nextUsers) { const now = users.sessions || {}; users = nextUsers; users.sessions = {}; users.sessionsHashed = true;
    for (const [t, x] of Object.entries(now)) if (users.users[x.uid]) users.sessions[t] = x;
    saveUsers(); }
  migrateShares(); settleOldHistory(); flushDb();   // a backup from before 1.1 can share an account with "everyone": that's the people who are here now
  if (nextPush) { pushes = nextPush; pushes.subs = pushes.subs || {}; savePushes(); }
  if (files['push-keys.json']) { try { const k = JSON.parse(files['push-keys.json'].toString('utf8')); if (k.publicKey && k.privateJwk) { fs.writeFileSync(PUSH_KEYS_FILE, files['push-keys.json'], { mode: 0o600 }); pushKeys = push.loadKeys(PUSH_KEYS_FILE); } } catch {} }
  // Assistant keys work like sign-ins: the ones this laptop has now stay, so a key removed since the backup (because it
  // leaked, say) isn't let back in. A laptop with none (a move to a new one) takes the backup's.
  let assistants = null;
  if (files['oauth.json']) {
    const fp = path.join(DATA_DIR, 'oauth.json'); let cur = null, b = null;
    try { cur = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch {}
    try { b = JSON.parse(files['oauth.json'].toString('utf8')); } catch {}
    if (isObj(cur) && isObj(cur.tokens) && Object.keys(cur.tokens).length) {
      const keep = { ...(isObj(b) ? b : {}), ...cur, clients: { ...(isObj(b?.clients) ? b.clients : {}), ...(isObj(cur.clients) ? cur.clients : {}) }, tokens: cur.tokens, codes: {} };
      fs.writeFileSync(fp, JSON.stringify(keep), { mode: 0o600 });
      assistants = { kept: Object.keys(cur.tokens).length, fromBackup: 0 };
    } else if (isObj(b)) { fs.writeFileSync(fp, JSON.stringify({ ...b, codes: {} }), { mode: 0o600 }); assistants = { kept: 0, fromBackup: Object.keys(b.tokens || {}).length }; }
  }
  let receipts = 0;
  for (const [name, data] of Object.entries(files)) if (/^receipts\/u_[a-f0-9]+_[a-f0-9]+\.(jpg|png|webp)$/.test(name)) { fs.mkdirSync(RECEIPT_DIR, { recursive: true }); fs.writeFileSync(path.join(RECEIPT_DIR, name.slice(9)), data, { mode: 0o600 }); receipts++; }
  // anyone whose account isn't in the backup is signed out; everyone else's page reloads its data
  for (const [res, id] of listeners) { if (!users.users[id]) { try { res.end(); } catch {} listeners.delete(res); streamToken.delete(res); } else res.write('event: changed\ndata: {}\n\n'); }
  return { people: Object.keys(db.people).length, users: nextUsers ? Object.keys(nextUsers.users).length : null, banks: Object.keys(db.items).length, receipts, assistants, lostBanks };
}
// What goes in a backup. Receipt photos are read one at a time as the zip is written.
// noKey leaves secret.key out (an unlocked copy off the laptop); the README says so.
function backupEntries({ noKey } = {}) {
  flushDb(); if (!fs.existsSync(DB_FILE)) save(DB_FILE, db);   // a brand-new install has nothing on disk yet: a backup still holds a (nearly empty) budget file
  const entries = [], keyIn = !noKey && fs.existsSync(path.join(DATA_DIR, 'secret.key'));
  for (const f of ['db.json', 'users.json', 'push.json', 'push-keys.json', 'oauth.json', 'secret.key']) { const fp = path.join(DATA_DIR, f); if ((f !== 'secret.key' || keyIn) && fs.existsSync(fp)) entries.push({ name: f, data: fs.readFileSync(fp) }); }
  try { for (const f of fs.readdirSync(RECEIPT_DIR)) entries.push({ name: 'receipts/' + f, data: () => { try { return fs.readFileSync(path.join(RECEIPT_DIR, f)); } catch { return null; } } }); } catch {}
  entries.push({ name: 'README.txt', data: Buffer.from(`Budget it backup, ${new Date().toISOString()}\nTo restore: in the app, tap your picture, then People, backups and health, then Restore a backup. Or stop the server and run: node server.js restore THIS-FILE\n`
    + (keyIn ? 'secret.key unlocks the bank connections in db.json. Keep this zip somewhere private.\n'
      : noKey && sealedCount() ? 'This copy leaves out secret.key, the key to the bank connections, because it isn’t locked with a passphrase (set BACKUP_PASSPHRASE to include it).\nRestore it on the laptop that made it, or put that laptop’s data/secret.key back first. It still holds everyone’s budgets: keep it somewhere private.\n'
      : 'Keep this zip somewhere private.\n')) });
  return entries;
}
const backupZip = opts => zipWrite(backupEntries(opts));
// A backup straight to a file, locked when there is a passphrase. Same format as lock(backupZip()), written as it goes:
// the seal sits near the start, so it is filled in last.
function writeBackupFile(file, pass, opts) {
  const tmp = file + '.part', fd = fs.openSync(tmp, 'w', 0o600);
  try {
    const raw = b => { if (b.length) fs.writeSync(fd, b); };
    let write = raw, finish = () => {};
    if (pass) {
      const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', lockKey(pass, salt), iv);
      raw(Buffer.concat([LOCK_MAGIC, salt, iv, Buffer.alloc(16)]));
      write = b => raw(c.update(b));
      finish = () => { raw(c.final()); fs.writeSync(fd, c.getAuthTag(), 0, 16, LOCK_MAGIC.length + 28); };
    }
    zipStream(backupEntries(opts), write); finish(); fs.fsyncSync(fd);
  } catch (e) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw e; }
  fs.closeSync(fd); fs.renameSync(tmp, file);
}

// ---------- passwords and sessions ----------
const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') });
const checkPw = (pw, u) => {
  if (!u.hash || !u.salt) return false;
  const h = Buffer.from(crypto.scryptSync(pw, u.salt, 64).toString('hex')), want = Buffer.from(u.hash);
  return h.length === want.length && crypto.timingSafeEqual(h, want);
};
const findUser = who => {
  const x = String(who || '').trim().toLowerCase(); if (!x) return undefined;
  return Object.entries(users.users).find(([, u]) => u.name.toLowerCase() === x) || Object.entries(users.users).find(([, u]) => u.emailVerified && u.email === x);
};
const unesc = v => { try { return decodeURIComponent(v); } catch { return v; } };   // another app's odd cookie must not break sign-in
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, unesc(v.join('='))]));
function sessionUid(req) {
  const s = sessionGet(users, cookies(req).bi);
  if (!s || s.exp < Date.now() || !users.users[s.uid]) return null;
  return s.uid;
}
// A sign-in that is used keeps going: at most once a day it's pushed to SESSION_DAYS from now, and the cookie with it.
function keepSession(req, res) {
  const t = cookies(req).bi, s = sessionGet(users, t);
  if (!s || !users.users[s.uid] || !slideSession(s, SESSION_DAYS)) return;
  saveUsers(); setCookie(req, res, t, SESSION_DAYS * 86400);
}
const secure = req => req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
// Adds the sign-in cookie without dropping another one this answer already sets
const setCookie = (req, res, val, maxAge) => res.setHeader('Set-Cookie', [...[].concat(res.getHeader('Set-Cookie') || []).filter(c => !String(c).startsWith('bi=')),
  `bi=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`]);
const isLocal = a => /^(127\.|::1$|::ffff:127\.)/.test(a || '');
// Who is really asking. Behind Traefik, Coolify or a Cloudflare tunnel every request reaches the app from the
// proxy's address, so the visitor's own address comes from the proxy's headers. Those are only believed when the
// request came from a private, loopback or Docker address (where a proxy lives) or one listed in TRUSTED_PROXY;
// TRUSTED_PROXY=none believes nobody. Cloudflare's CF-Connecting-IP wins; otherwise X-Forwarded-For is read from
// the right, skipping the proxies' own hops, because anything to the left of them is whatever the visitor wrote.
const bareIp = a => String(a || '').trim().replace(/^\[|\](:\d+)?$/g, '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
const inList = (list, a) => { a = bareIp(a); const f = net.isIP(a); return !!f && list.check(a, f === 6 ? 'ipv6' : 'ipv4'); };
const subnets = list => { const b = new net.BlockList(); for (const x of list) { const [a, n] = x.split('/'), f = net.isIP(a) === 6 ? 'ipv6' : 'ipv4'; if (n === undefined) b.addAddress(a, f); else b.addSubnet(a, +n, f); } return b; };
const PRIVATE_NETS = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '::1/128', 'fc00::/7', 'fe80::/10'];
const TRUSTED_PROXY = (process.env.TRUSTED_PROXY || '').trim();
const PROXIES = subnets(TRUSTED_PROXY.toLowerCase() === 'none' ? [] : PRIVATE_NETS.concat(TRUSTED_PROXY.split(',').map(x => x.trim()).filter(x => {
  const [a, n] = x.split('/'), ok = !!net.isIP(a) && (n === undefined || (/^\d{1,3}$/.test(n) && +n <= (net.isIP(a) === 6 ? 128 : 32))); if (x && !ok) console.error(`TRUSTED_PROXY: ${x} isn’t an address, so it’s ignored.`); return ok; })));
// Also never called on the laptop's behalf (Split it): link-local (cloud metadata), shared and "this network" addresses too.
// (No rule for ::ffff:0:0/96, the IPv4 addresses written the IPv6 way: Node checks those against the IPv4 rules here
// by itself, and a rule for the whole range also matches every plain IPv4 address, which made all of them "internal".)
const INTERNAL = subnets(PRIVATE_NETS.concat(['0.0.0.0/8', '169.254.0.0/16', '100.64.0.0/10', '192.0.0.0/24', '198.18.0.0/15', '224.0.0.0/3', '::/128', '64:ff9b::/96', 'fec0::/10', 'ff00::/8']));
const internalIp = a => inList(INTERNAL, a);
// HANDOFF_FROM=local: the one-time sign-in another app can ask for (/api/handoff) is only given to an app asking from
// this computer or the home network, so a linked-apps key that leaked is no use from anywhere else. Leave it unset
// when your other apps reach this one through its public address.
const HANDOFF_LOCAL = /^local$/i.test((process.env.HANDOFF_FROM || '').trim());
const clientIp = req => {
  const peer = bareIp(req.socket.remoteAddress);
  if (!inList(PROXIES, peer)) return peer;
  const cf = bareIp(req.headers['cf-connecting-ip']); if (net.isIP(cf)) return cf;
  const hops = String(req.headers['x-forwarded-for'] || '').split(',').map(bareIp).filter(x => net.isIP(x));
  let ip = peer;
  for (let i = hops.length - 1; i >= 0; i--) { ip = hops[i]; if (!inList(PROXIES, ip)) break; }
  return ip;
};
// A page on another website can make a browser send a request here with its cookie. Changes through /api/
// must come from this app's own page, so one that names another site (in Origin, or Referer when there's no
// Origin) is turned away. Tools that name no site (curl, the laptop commands) still work. /mcp and /oauth/
// aren't under /api/: AI assistants call those from their own sites, with their own keys.
const hostOf = u => { try { return new URL(u).host.toLowerCase().replace(/:(80|443)$/, ''); } catch { return null; } };
function otherSite(req) {
  const from = req.headers.origin || req.headers.referer; if (!from) return false;
  const h = hostOf(from); if (!h) return true;   // "null": a sandboxed frame or a file, never this app's page
  const mine = [req.headers['x-forwarded-host'], req.headers.host].map(x => String(x || '').split(',')[0].trim().toLowerCase().replace(/:(80|443)$/, ''));
  return !mine.includes(h) && h !== hostOf(process.env.PUBLIC_URL || '');
}
// What the limits count by: the address, or for IPv6 its /64, since one home or server gets a whole /64 and
// could otherwise take a fresh address for every guess.
const ipKey = a => { if (net.isIP(a) !== 6 || a.includes('.')) return a;
  const [l, r] = a.toLowerCase().split('::'), L = l ? l.split(':') : [], R = r ? r.split(':') : [];
  return [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill('0'), ...R].slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':') + '::/64'; };
const clientKey = req => ipKey(clientIp(req));
// Wrong sign-in tries (tries.js, the same in all three apps): 5 per address, then a 15 minute wait; misses aimed at one
// account slow it down, one try at a time, and never lock it; a finished sign-in clears only its own misses.
const TRIES = require('./tries')();
const recent = TRIES.recent, bump = TRIES.bump;
// The away PIN: 5 wrong in a row and it waits, longer each time (15 minutes, 1 hour, 6 hours, a day) until the right
// PIN is typed, and the person is told on their phones each time, so slow guessing can't go unnoticed.
const PIN_WAITS = [15, 60, 360, 1440], pinLocks = new Map();   // uid -> { misses, n (lockouts so far), until }
const pinOf = uid => { let x = pinLocks.get(uid); if (!x) pinLocks.set(uid, x = { misses: 0, n: 0, until: 0 }); return x; };
const pinWait = uid => { const x = pinOf(uid); return x.until > Date.now() ? Math.ceil((x.until - Date.now()) / 60e3) : 0; };
const pinTooMany = mins => `Too many wrong PINs. Wait ${mins >= 120 ? Math.round(mins / 60) + ' hours' : mins + ' minutes'}, or sign out and sign in with your password.`;
function pinMiss(uid) {   // -> minutes to wait now (0: not yet)
  const x = pinOf(uid); x.misses++;
  if (x.misses < 5) return 0;
  const mins = PIN_WAITS[Math.min(x.n, PIN_WAITS.length - 1)]; x.n++; x.misses = 0; x.until = Date.now() + mins * 60e3;
  notify(uid, { title: 'Wrong PIN typed 5 times', body: `Someone typed a wrong away-from-home PIN in Budget it 5 times. It now waits ${mins >= 120 ? Math.round(mins / 60) + ' hours' : mins + ' minutes'}. If it wasn’t you, sign out everywhere from your profile.`, tag: 'pin-lock' }).catch(() => {});
  return mins;
}
const pinRight = uid => pinLocks.delete(uid);
const noteMiss = (req, uid) => TRIES.noteMiss(clientKey(req), uid);
const tooManyTries = req => TRIES.tooManyTries(clientKey(req));
const slowDown = uid => TRIES.slowDown(uid);
const signedIn = (req, uid) => TRIES.signedIn(clientKey(req), uid);
async function checkLogin(req, name, password) {   // returns the uid, or null (and counts the miss)
  const found = findUser(name || '');
  if (found && !tooManyTries(req)) {
    if (await slowDown(found[0]) === false) return null;   // too many tries already waiting for this account
    if (checkPw(String(password || ''), found[1])) return found[0];
  }
  noteMiss(req, found && found[0]);
  return null;
}
// Sign a person out: their sessions (all, or all but `keep`), the live streams those sessions opened,
// and, when `assistants` is set, any AI assistant they connected. Used by reset, sign out everywhere and the owner tools.
function endSessions(uid, { keep = null, assistants = false } = {}) {
  let n = 0;
  for (const [t, s] of Object.entries(users.sessions)) if (s.uid === uid && t !== keep) { delete users.sessions[t]; n++; }
  saveUsers();
  for (const [res, who] of listeners) if (who === uid && streamToken.get(res) !== keep) { try { res.end(); } catch {} listeners.delete(res); streamToken.delete(res); }
  if (assistants) mcp.revoke(uid);
  return n;
}
const onlyOwner = id => users.users[id]?.owner && Object.values(users.users).filter(x => x.owner).length === 1 && Object.keys(users.users).length > 1;
// Each of a person's banks is disconnected at Plaid before anything of theirs is deleted, like /api/me/delete.
// If Plaid can't be reached this stops with the bank's name and nothing is deleted yet.
async function dropBanksAtPlaid(id) {
  for (const it of Object.values(db.items)) if (it.uid === id) {
    try { await plaid.remove(plaid.open(it.token)); }
    catch (e) { if (e.code !== 'ITEM_NOT_FOUND' && e.code !== 'INVALID_ACCESS_TOKEN') return `Couldn’t disconnect ${it.inst} at Plaid (${e.message}). Nothing was deleted. Try again.`; }
  }
  return null;
}
function removeUser(id) {
  const u = users.users[id]; if (!u) return null;
  endSessions(id, { assistants: true });
  delete users.users[id]; saveUsers();
  delete pushes.subs[id]; savePushes();
  for (const [iid, it] of Object.entries(db.items)) if (it.uid === id) delete db.items[iid];   // already gone at Plaid (dropBanksAtPlaid)
  if (db.splitit) delete db.splitit[id];
  dropTapKey(id);
  for (const o of Object.values(db.people)) for (const a of o.accounts || []) if (Array.isArray(a.shared)) a.shared = a.shared.filter(x => x !== id);
  for (const k of Object.keys(friendDocs())) if (k.startsWith(`data/users/${id}/`) || k.endsWith('/friends/' + id)) delete db.friends[k];
  if (users.friendReqs) { for (const [k, r] of Object.entries(users.friendReqs)) if (r.from === id || r.to === id) delete users.friendReqs[k]; saveUsers(); }
  if (users.invites) { for (const [k, v] of Object.entries(users.invites)) if (v.by === id && !v.used) delete users.invites[k]; saveUsers(); }   // nobody joins through someone who's gone
  try { for (const f of fs.readdirSync(RECEIPT_DIR)) if (f.startsWith(id + '_')) fs.rmSync(path.join(RECEIPT_DIR, f), { force: true }); } catch {}
  delete db.people[id]; undo.delete(id); saveDb();   // undo keeps copies of the budget in memory: those go too
  return true;
}

// ---------- sending things ----------
const gzOk = req => /\bgzip\b/.test(req?.headers?.['accept-encoding'] || '');
const compressible = type => /json|text|javascript|xml|svg|manifest/.test(type);
// Split it and Home it, when they're set (SPLIT_IT_URL, HOME_IT_URL): the "Your apps" button (links.js)
const links = require('./links')('budget');
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  // Home it's bedroom screen may show Budget it inside itself; nobody else may
  ...(links.frameAncestors ? {} : { 'X-Frame-Options': 'SAMEORIGIN' }),
  // cdn.plaid.com and *.plaid.com: the Plaid Link window, where people sign in to their bank.
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.plaid.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://*.plaid.com; frame-src https://cdn.plaid.com https://*.plaid.com; frame-ancestors 'self'" + (links.frameAncestors ? ' ' + links.frameAncestors : '') + "; base-uri 'self'; form-action 'self' https://accounts.google.com"
};
function out(res, code, headers, body) {
  const req = res.req, h = { ...SECURITY, ...headers };
  // Reached over https: the browser keeps to https for this address from now on, for half a year
  if (req && secure(req)) h['Strict-Transport-Security'] = 'max-age=15552000';
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body == null ? '' : String(body));
  if (buf.length > 800 && compressible(h['Content-Type'] || '') && gzOk(req)) { buf = zlib.gzipSync(buf, { level: buf.length > 5e5 ? 4 : 6 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }   // level 4 for a big budget's state: half the time, 8% more bytes
  h['Content-Length'] = buf.length;
  res.writeHead(code, h); res.end(req && req.method === 'HEAD' ? undefined : buf);
}
const send = (res, code, body, type = 'application/json') => out(res, code, { 'Content-Type': type, 'Cache-Control': 'no-store' }, typeof body === 'string' ? body : JSON.stringify(body));
const readBody = (req, limit = 3e6) => new Promise((res, rej) => {
  let n = 0; const chunks = [];
  req.on('data', c => { n += c.length; if (n > limit) { rej(Object.assign(new Error('That’s too big.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { try { const j = JSON.parse(Buffer.concat(chunks).toString() || '{}'); res(j && typeof j === 'object' && !Array.isArray(j) ? j : {}); } catch (e) { rej(Object.assign(new Error('Bad request'), { status: 400 })); } });
});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2' };
const fileCache = new Map();
function staticFile(name, dir = PUBLIC) {
  const fp = path.join(dir, name);
  if (!fp.startsWith(dir + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) return null;
  const mtime = fs.statSync(fp).mtimeMs, hit = fileCache.get(fp);
  if (hit && hit.mtime === mtime) return hit;
  const data = fs.readFileSync(fp), etag = '"' + crypto.createHash('sha1').update(data).digest('base64url').slice(0, 20) + '"';
  const entry = { data, etag, mtime, type: TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream' };
  fileCache.set(fp, entry); return entry;
}
function file(res, name, type, cache, dir) {
  const f = staticFile(name, dir); if (!f) return send(res, 404, { error: 'not found' });
  const h = { 'Content-Type': type || f.type, 'Cache-Control': cache || 'no-cache', ETag: f.etag };
  if (res.req.headers['if-none-match'] === f.etag) { res.writeHead(304, { ...SECURITY, ETag: f.etag, 'Cache-Control': h['Cache-Control'] }); return res.end(); }
  out(res, 200, h, f.data);
}
const PUBLIC_FILES = new Set(['/manifest.webmanifest', '/sw.js', '/qr.js', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png']);

// ---------- the assistant connector and accounts ----------
// (a handed-over sign-in can't approve an assistant with one tap: the page asks for the name and password instead)
const mcp = require('./mcp')({ DATA_DIR, users: () => users, findUser, checkLogin, tooManyTries, noteMiss, slowDown, signedIn, codeMiss: TRIES.codeMiss, codesBlocked: TRIES.codesBlocked, secure, B, sessionUid: req => (accounts.handedOver(req) ? null : sessionUid(req)), clientIp, clientKey, internalIp,
  stateOf, applyOp, today, nameFor, plaidSync: uid => syncAll(uid), bankUpdates, setBankEvery, setCardDetails, version: VERSION, moveToSplitIt, checkSplitInbox, splitItLinked: uid => !!db.splitit?.[uid],
  checkSplitLinks, splitMatches, acceptSplitMatch, dismissSplitMatch,
  needsCode: uid => accounts.needsCode(uid), checkCode: (uid, code) => accounts.checkCode(uid, code),
  afterWrite: uid => { durable(); changed(householdOf(uid)); } });   // an assistant's change is on disk and on open phones before it answers
// Friends (made by invite links, @tag requests and friend links) live in db.friends, keyed the way accounts.js
// names them: data/users/<uid>/root/friends/<friend uid>. Budget it has no other docs.
const friendDocs = () => (db.friends = db.friends || {});
const accounts = require('./accounts')({ appName: 'Budget it', envFile: 'budget-it.env', cookieName: 'bi', tagline: '',
  users: () => users, saveUsers, endSessions, docs: friendDocs, saveDb, broadcast: paths => changed(paths.map(x => String(x).split('/')[2])), hashPw, findUser, setCookie, cookies, clientIp, misses: TRIES.misses,
  noteMiss, tooManyTries, slowDown, signedIn, codeMiss: TRIES.codeMiss, codesBlocked: TRIES.codesBlocked, nameFor, readBody, send, file, secure, SESSION_DAYS,
  notify: (uids, msg) => Promise.all(uids.map(id => notify(id, msg))).catch(e => console.error(e)) });
// Who is your friend here (both ways), so the share list can put them first
const friendsOf = uid => new Set(Object.keys(friendDocs()).filter(k => k.startsWith(`data/users/${uid}/root/friends/`)).map(k => k.split('/').pop())
  .filter(f => friendDocs()[`data/users/${f}/root/friends/${uid}`]?.kind === 'account'));

// ---------- live updates: the page reloads its data when something changes elsewhere ----------
const listeners = new Map();   // res -> uid
const streamToken = new Map(); // res -> the (hashed) session it was opened with
function changed(uids) { for (const [res, id] of listeners) if (uids.includes(id)) res.write('event: changed\ndata: {}\n\n'); }
// You, and the people who can see one of your accounts: the ones whose page should reload when your budget changes.
const householdOf = uid => [...new Set([uid, ...(db.people[uid]?.accounts || []).flatMap(a => sharedWith(a, uid))])];

// ---------- is there a newer Budget it? ----------
// Asked only when the owner opens their page, at most twice a day. It reads the public release list on GitHub
// and sends nothing about you. UPDATE_CHECK=off turns it off.
const RELEASES_URL = process.env.RELEASES_URL || 'https://api.github.com/repos/sherrypanaich/budget-it/releases/latest';
const newerThan = (a, b) => { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let release = { at: 0, data: { current: VERSION, latest: null, newer: false, url: null } };
async function latestRelease() {
  if ((process.env.UPDATE_CHECK || '').toLowerCase() === 'off') return { ...release.data, off: true };
  if (Date.now() - release.at < 12 * 3600e3) return release.data;
  release.at = Date.now();
  try {
    const r = await fetch(RELEASES_URL, { headers: { 'User-Agent': 'budget-it', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(6000) });
    const d = r.ok ? await r.json() : null;
    if (d && /^v?\d+\.\d+\.\d+$/.test(d.tag_name || '')) release.data = { current: VERSION, latest: String(d.tag_name).replace(/^v/, ''), newer: newerThan(d.tag_name, VERSION),
      url: /^https:\/\/github\.com\//.test(d.html_url || '') ? d.html_url : null, name: String(d.name || '').slice(0, 120),
      security: /\bsecurity\b/i.test(`${d.name || ''}\n${d.body || ''}`) };   // a release that fixes a security problem says so
  } catch {}
  return release.data;
}
const readRaw = (req, limit) => new Promise((res, rej) => {
  let n = 0; const chunks = [];
  req.on('data', c => { n += c.length; if (n > limit) { rej(Object.assign(new Error('That file is too big.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => res(Buffer.concat(chunks))); req.on('error', rej);
});
const isOwner = uid => !!users.users[uid]?.owner;
// What the owner should know about the laptop's disk: saving is failing, or it's 90% full.
function diskWarning() {
  if (diskState.error) { const min = Math.max(1, Math.round((Date.now() - diskState.since) / 60e3));
    const full = diskState.code === 'ENOSPC' || diskState.code === 'EDQUOT';
    return `${full ? 'The laptop’s disk is full' : `The laptop can’t write to its disk (${diskState.code || 'write error'})`}. Saving has failed for ${min} minute${min === 1 ? '' : 's'}: what changed since is only in memory and is saved as soon as there’s room.`; }
  try { const st = fs.statfsSync(DATA_DIR), used = st.blocks ? 1 - st.bavail / st.blocks : 0;
    if (used >= 0.9) return `The laptop’s disk is ${Math.floor(used * 100)}% full (${(st.bavail * st.bsize / 1e9).toFixed(1)} GB free). When it’s full, changes can’t be saved.`; } catch {}
  return null;
}
// For the owner: the budgets were put back from a safety copy at start (db.json was damaged), until they dismiss it.
const recoveryNote = () => recovered && !recovered.dismissed ? { from: recovered.from, copyAt: recovered.copyAt, at: recovered.at, damaged: recovered.damaged } : null;

// ---------- exchange rates ----------
// Today's rates for the currencies a person's accounts use. A CAD home uses the Bank of Canada (free, no key); other
// homes the European Central Bank's daily rates (frankfurter.app). -> { msg } or { error }
async function refreshRates(uid) {
  const s = stateOf(uid), home = B.homeCur(s);
  const want = [...new Set([...(s.accounts || []).filter(a => !a.other && a.cur).map(a => a.cur), ...Object.keys(s.rates || {})])].filter(c => c !== home);
  if (!want.length) return { msg: `All your accounts are in ${home}.`, none: true };
  let got = [], day;
  if (home !== 'CAD') {
    let rates;
    try {
      const r = await fetch((process.env.FX_URL || 'https://api.frankfurter.app') + `/latest?from=${home}&to=${want.join(',')}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(r.status); const j = await r.json(); rates = j.rates || {}; day = j.date;
    } catch { return { error: `Couldn’t get today’s rates for ${home}. Try again later, or enter the rate yourself.` }; }
    // it answers "1 home = r other"; we keep "1 other = x home"
    got = want.filter(c => +rates[c] > 0);
    for (const c of got) applyOp(uid, 'money.rate', { cur: c, rate: +(1 / +rates[c]).toFixed(6) }, true);
  } else {
    let obs;
    try {
      const r = await fetch((process.env.BOC_URL || 'https://www.bankofcanada.ca/valet') + '/observations/' + want.map(c => 'FX' + c + 'CAD').join(',') + '/json?recent=1', { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(r.status); obs = ((await r.json()).observations || [])[0] || {};
    } catch { return { error: 'Couldn’t reach the Bank of Canada. Try again later, or enter the rate yourself.' }; }
    got = want.filter(c => +(obs['FX' + c + 'CAD'] || {}).v > 0); day = obs.d;
    for (const c of got) applyOp(uid, 'money.rate', { cur: c, rate: +obs['FX' + c + 'CAD'].v }, true);
  }
  const st = stateOf(uid); st.ratesOn = { day: day || today(), at: Date.now(), got }; saveDb();
  const miss = want.filter(c => !got.includes(c));
  return { msg: (got.length ? `Updated ${got.join(', ')} (${day || 'today'})` : 'No rates came back') + (miss.length ? `. Enter ${miss.join(', ')} yourself.` : '') };
}
// Every morning after 7: today's rates for everyone with an account in another currency, unless they turned it off.
// The Bank of Canada publishes once a business day, so a weekend morning just gets Friday's again.
// The evening's other reminders: a card payment due (as many days ahead as bills), a return's last days, and money
// that should have come back by now. Each one once.
async function moneyReminders(uid, s, t) {
  B.useCats(s);
  const ahead = B.remindDays(s), sent = new Set(s.alerted || []), fresh = [];
  const when = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  for (const c of B.cardCycles(s, t)) if (c.left >= 0.5 && !c.late && (c.payNext.days === ahead || c.payNext.days === 1))
    fresh.push({ key: `card:${c.id}:${c.lastDue}:${c.payNext.days}`, title: `Pay ${c.name} ${when(c.payNext.days)}`, body: `${B.dollars(c.left)} left on the statement, due ${B.niceDay(c.lastDue)}. Pay it in full to skip the interest.`, tag: 'card-' + c.id });
  for (const r of B.returnsDue(s, t)) if (r.days === B.RETURN_WARN || r.days === 0)
    fresh.push({ key: `return:${r.id}:${r.days}`, title: r.days ? `Last day to return ${r.m} is ${new Date(r.by + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long' })}` : `Last day to return ${r.m}`, body: `${B.dollars(r.a)}${r.receipt ? ', receipt in Budget it' : ''}.`, tag: 'return-' + r.id });
  for (const r of B.refundsWaiting(s, t)) if (r.late)
    fresh.push({ key: `refund:${r.id}`, title: `No money back yet from ${r.m}`, body: `${B.dollars(r.a)} was coming back. It’s been ${r.days} days.`, tag: 'refund-' + r.id });
  const todo = fresh.filter(x => !sent.has(x.key)); if (!todo.length) return;
  s.alerted = [...sent, ...todo.map(x => x.key)].slice(-300); saveDb();
  for (const x of todo) await notify(uid, { title: x.title, body: x.body, tag: x.tag, url: '/' });
}
// On the 1st, in the morning: how last month went, in one notification. A laptop that was off on the 1st sends it the
// first morning it runs in the first week instead (recapFor remembers it went), as Split it does with its statement.
// It used to go on the 1st only, so with the laptop off on New Year's Day December's recap never came.
const RECAP_DAYS = 7;
async function monthlyRecap(now = new Date()) {
  if (now.getDate() > RECAP_DAYS || now.getHours() < 9) return;
  const last = B.prevYm(B.ymOf(B.ymd(now)));
  for (const [uid, s] of Object.entries(db.people)) {
    if (!pushes.subs[uid]?.length || s.recapOff || s.recapFor === last || !s.txns?.length) continue;
    s.recapFor = last; saveDb();
    try {
      B.useCats(s);
      const r = B.recap(s, last); if (!r.spent && !r.earned) continue;
      const mon = new Date(last + '-15T12:00:00').toLocaleDateString('en-CA', { month: 'long' }), f = v => '$' + Math.round(Math.abs(v)).toLocaleString('en-CA');
      await notify(uid, { title: `${mon}: ${f(r.earned)} in, ${f(r.spent)} out`, tag: 'recap', url: '/?go=reports',
        body: ([r.kept >= 0 ? `You kept ${f(r.kept)}.` : `${f(r.kept)} more out than in.`, r.top ? `Most went to ${r.top.name} (${f(r.top.spent)}).` : '', r.vsLast !== null && Math.abs(r.vsLast) >= 25 ? `${f(r.vsLast)} ${r.vsLast < 0 ? 'less' : 'more'} than the month before.` : ''].filter(Boolean).join(' ')) });
    } catch (e) { console.error('Monthly recap:', e.message); }
  }
}
const rateTries = new Map();
async function dailyRates() {
  if (new Date().getHours() < 7) return;
  const t = today();
  for (const [uid, s] of Object.entries(db.people)) {
    if (!users.users[uid] || s.autoRates === false || s.ratesTried === t || Date.now() - (rateTries.get(uid) || 0) < 2 * 3600e3) continue;
    if (!(s.accounts || []).some(a => !a.other && a.cur && a.cur !== B.homeCur(s))) continue;
    rateTries.set(uid, Date.now());   // not reachable: tried again in two hours, not every few minutes
    try { const r = await refreshRates(uid); if (r.error) console.error('Daily rates:', r.error); else { s.ratesTried = t; saveDb(); changed(householdOf(uid)); } }
    catch (e) { console.error('Daily rates:', e.message); }
  }
}

// ---------- home and away (presence.js) ----------
// Settings per person: users.users[uid].lock = { on, pin: { salt, hash } } and db.homeit[uid] = { key (sealed) }.
// A sign-in that typed the PIN stays open for UNLOCK_HOURS (kept in memory: a restart asks again).
const HOME_IT_URL = (() => { try { const u = new URL(process.env.HOME_IT_URL || ''); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; } })();
async function homeItCall(url, key, tool, args) {
  const r = await fetch(url + '/mcp', { redirect: 'error', method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }), signal: AbortSignal.timeout(6000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.result?.isError) throw new Error(j.result?.content?.[0]?.text || j.error?.message || 'Home it didn’t answer.');
  return j.result;
}
const presence = require('./presence')({ internalIp, homeItUrl: HOME_IT_URL, homeIps: process.env.HOME_IPS || '', learn: !/^off$/i.test(process.env.HOME_IP_CHECK || ''), call: homeItCall });
const UNLOCK_HOURS = 12, unlocked = new Map();
const homeItKey = uid => { const c = db.homeit?.[uid]; try { return c && HOME_IT_URL ? plaid.open(c.key) : null; } catch { return null; } };
const lockOf = uid => users.users[uid]?.lock || null;
const sessKey = req => sha(cookies(req).bi || '');
async function lockState(req, uid) {
  const l = lockOf(uid), key = homeItKey(uid);
  if (!(l && l.on) && !key) return { on: false, home: true, hideMoney: false };
  const st = await presence.status(uid, clientIp(req), key);
  const open = (unlocked.get(sessKey(req)) || 0) > Date.now();
  // The PIN is asked only when the lock is on; Home it's "hide money" works on its own
  return { on: !!(l && l.on), ...st, locked: !!(l && l.on) && !st.home && !open };
}
async function hideMoneyFor(uid) {
  const key = homeItKey(uid); if (!key) return false;
  try { return (await presence.status(uid, null, key)).hideMoney; } catch { return false; }
}
const noAmounts = v => typeof v === 'string' ? v.replace(/-?(CA)?\$\s?\d[\d,]*(\.\d+)?/g, '$…') : v;

// ---------- the Apple Pay shortcut's key ----------
// One key per person, kept hashed in db.tapKeys. It only adds tapped purchases (/api/tap); a new one replaces the old.
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
function tapKeyOwner(req) {
  const mm = /^Bearer\s+(\S+)/i.exec(req.headers.authorization || ''); if (!mm) return null;
  const rec = (db.tapKeys || {})[sha(mm[1])]; if (!rec || !users.users[rec.uid]) return null;
  if (Date.now() - (rec.used || 0) > 3600e3) { rec.used = Date.now(); saveDb(); }
  return rec.uid;
}
function makeTapKey(uid) {
  db.tapKeys = Object.fromEntries(Object.entries(db.tapKeys || {}).filter(([, r]) => r.uid !== uid));
  const k = 'bit_' + crypto.randomBytes(24).toString('base64url');
  db.tapKeys[sha(k)] = { uid, at: Date.now() }; saveDb();
  return k;
}
const tapKeyOf = uid => Object.values(db.tapKeys || {}).find(r => r.uid === uid) || null;
const dropTapKey = uid => { const n = Object.keys(db.tapKeys || {}).length; db.tapKeys = Object.fromEntries(Object.entries(db.tapKeys || {}).filter(([, r]) => r.uid !== uid)); if (Object.keys(db.tapKeys).length !== n) saveDb(); };
// The "Before you shop" key: its own key, kept hashed in db.checkKeys. It can only read the one line /api/check gives.
function checkKeyOwner(req) {
  const mm = /^Bearer\s+(\S+)/i.exec(req.headers.authorization || ''); if (!mm) return null;
  const rec = (db.checkKeys || {})[sha(mm[1])]; if (!rec || !users.users[rec.uid]) return null;
  if (Date.now() - (rec.used || 0) > 3600e3) { rec.used = Date.now(); saveDb(); }
  return rec.uid;
}
function makeCheckKey(uid) {
  db.checkKeys = Object.fromEntries(Object.entries(db.checkKeys || {}).filter(([, r]) => r.uid !== uid));
  const k = 'bic_' + crypto.randomBytes(24).toString('base64url');
  db.checkKeys[sha(k)] = { uid, at: Date.now() }; saveDb();
  return k;
}
const checkKeyOf = uid => Object.values(db.checkKeys || {}).find(r => r.uid === uid) || null;
const dropCheckKey = uid => { const n = Object.keys(db.checkKeys || {}).length; db.checkKeys = Object.fromEntries(Object.entries(db.checkKeys || {}).filter(([, r]) => r.uid !== uid)); if (Object.keys(db.checkKeys).length !== n) saveDb(); };
const checkTimes = new Map();
const tooManyChecks = uid => { const now = Date.now(), l = (checkTimes.get(uid) || []).filter(t => now - t < 3600e3); l.push(now); checkTimes.set(uid, l); return l.length > 120; };
const tapTimes = new Map();
const tooManyTaps = uid => { const now = Date.now(), l = (tapTimes.get(uid) || []).filter(t => now - t < 3600e3); l.push(now); tapTimes.set(uid, l); return l.length > 40; };
// What Wallet hands the shortcut: "$12.50", "CA$1,234.56", "12,50 $" or a number
const tapAmount = v => { if (typeof v === 'number') return v; const x = String(v ?? '').replace(/[^\d.,-]/g, ''); return /,\d{2}$/.test(x) && !/\./.test(x) ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, ''); };

async function handle(req, res) {
  // Laptop commands (node server.js set-password NAME ...) reach the running app here. Only from this computer,
  // never through a tunnel or proxy, and only with the secret from data/server.lock.
  if (req.url === '/api/local/cli') {
    const tok = Buffer.from(String(req.headers['x-local-token'] || '')), want = Buffer.from(localToken || '');
    const direct = isLocal(req.socket.remoteAddress) && !req.headers['x-forwarded-for'] && !req.headers['x-forwarded-host'];
    if (req.method !== 'POST' || !direct || !want.length || tok.length !== want.length || !crypto.timingSafeEqual(tok, want)) return send(res, 404, { error: 'not found' });
    return send(res, 200, await localCommand(await readBody(req)));
  }
  if (await mcp.handle(req, res)) return;
  const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method;
  // Plaid saying a bank has news. Nobody signs in for this: the message itself is signed by Plaid, and anything that
  // isn't (or is older than 5 minutes) gets a 401 and is never read.
  if (p === '/plaid/webhook') {
    if (m !== 'POST' || !plaid.configured || !plaid.webhook) return send(res, 404, { error: 'not found' });
    const raw = await readRaw(req, 64e3);
    if (!(await plaid.verifyWebhook(raw, req.headers['plaid-verification']))) return send(res, 401, { error: 'not signed by Plaid' });
    let msg; try { msg = JSON.parse(raw.toString('utf8')); } catch { return send(res, 400, { error: 'Bad request' }); }
    if (msg && typeof msg === 'object') plaidHook(msg);
    return send(res, 200, { ok: true });
  }
  // A purchase tapped with Apple Pay, sent by the iPhone shortcut (Settings, Catch Apple Pay purchases). It signs in
  // with its own key, which can do nothing else: add a purchase that waits for the bank.
  if (p === '/api/tap') {
    if (m !== 'POST') return send(res, 405, { error: 'POST only' });
    const who = tapKeyOwner(req); if (!who) return send(res, 401, { error: 'That key doesn’t work any more. Make a new one in Budget it: Settings, Catch Apple Pay purchases.' });
    if (tooManyTaps(who)) return send(res, 429, { error: 'Too many purchases in an hour. Try again later.' });
    const b = await readBody(req, 8e3);
    const r = applyOp(who, 'tap.add', { amount: tapAmount(b.amount), m: b.merchant || b.name, card: b.card }, true);
    const s = stateOf(who), id = s.lastTap; delete s.lastTap;
    durable(); changed(householdOf(who));
    return send(res, 200, { ok: true, msg: r.msg, id, open: (process.env.PUBLIC_URL || '').replace(/\/$/, '') + '/?txn=' + encodeURIComponent(id || '') });
  }
  // "Before you shop": an iPhone automation that runs when a shopping app opens asks for one line to show.
  // It signs in with its own key, which can read this line and nothing else. ?app=Amazon picks that app's budget.
  if (p === '/api/check') {
    if (m !== 'GET' && m !== 'POST') return send(res, 405, { error: 'GET only' });
    const who = checkKeyOwner(req); if (!who) return send(res, 401, { error: 'That key doesn’t work any more. Make a new one in Budget it: Settings, Before you shop.' });
    if (tooManyChecks(who)) return send(res, 429, { error: 'Too many checks in an hour.' });
    const s = stateOf(who); B.useCats(s);
    const line = B.spendCheck(s, today(), String(url.searchParams.get('app') || '').slice(0, 60));
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(line);
  }
  if (p.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(m) && otherSite(req)) return send(res, 403, { error: 'That came from another website, so Budget it didn’t do it. Open Budget it itself and try again.' });
  const uid = sessionUid(req);
  if (uid && !p.startsWith('/auth/')) keepSession(req, res);
  // code and the manifest are checked each time (a quick "not changed"), so an update never waits a day for them
  if (PUBLIC_FILES.has(p)) return file(res, p.slice(1), null, /^\/(sw|qr)\.js$|webmanifest$/.test(p) ? 'no-cache' : 'public, max-age=86400');
  // The Budget iT fonts, kept here rather than fetched from Google
  if (/^\/ds\/fonts\/[A-Za-z-]+\.woff2$/.test(p)) return file(res, p.slice(1), null, 'public, max-age=2592000, immutable');
  if (p === '/budget.js' || p === '/sample.js' || p === '/ops.js' || p === '/routines.js') return file(res, p.slice(1), null, 'no-cache', __dirname);
  // Opening Budget it from Home it already signed in (links.js). Home it holds a linked-apps key (mcp-key NAME --apps)
  // and asks for a one-time address; that address signs this browser in once, within a minute.
  if (p === '/api/handoff' && m === 'POST') {
    // HANDOFF_FROM=local: only an app asking from this computer or the home network gets one, whatever key it holds
    if (HANDOFF_LOCAL && !internalIp(clientIp(req))) return send(res, 403, { error: 'This Budget it only hands a sign-in to apps on its own computer or home network.' });
    const who = mcp.appsKeyOwner(req); if (!who) return send(res, 401, { error: 'That needs a linked-apps key.' });
    return send(res, 200, { path: '/handoff?t=' + links.ticket(who) });
  }
  if (p === '/handoff' && m === 'GET') {
    const who = links.redeem(url.searchParams.get('t'));
    if (!who || !users.users[who]) { res.writeHead(302, { Location: uid ? '/' : '/login' }); return res.end(); }
    // A handed-over sign-in lasts a day and can't change how people get in or use the owner's tools (accounts.js)
    if (who !== uid) accounts.startSession(req, res, who, { handoff: true });
    res.writeHead(302, { Location: '/' }); return res.end();
  }
  if (p === '/login' && m === 'GET') return file(res, 'login.html');
  if (p === '/api/login' && m === 'POST') {
    const { name, password } = await readBody(req);
    const wait = tooManyTries(req); if (wait) return send(res, 429, { error: wait });
    const id = await checkLogin(req, name, password);
    if (!id) return send(res, 401, { error: 'That name and password don’t match.' });
    // a sign-in code is on for this person: the password was step one, the code is step two (accounts.js)
    if (accounts.needsCode(id)) return send(res, 200, { need: 'code', ticket: accounts.codeTicket(id) });
    accounts.startSession(req, res, id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/logout') {
    if (sessionDrop(users, cookies(req).bi)) saveUsers();
    // and the browser drops what it kept in its own cache (receipt photos), for whoever signs in on this phone next
    setCookie(req, res, '', 0); res.writeHead(302, { Location: '/login', 'Clear-Site-Data': '"cache"' }); return res.end();
  }
  if (await accounts(req, res, url, uid)) return;   // invites, email, Google, password reset (accounts.js)
  if (!uid) {
    if (p.startsWith('/api/')) return send(res, 401, { error: 'signed out' });
    res.writeHead(302, { Location: '/login' }); return res.end();
  }
  const me = users.users[uid];
  if (!me.lastSeen || Date.now() - me.lastSeen > 3600e3) { me.lastSeen = Date.now(); saveUsers(); }
  // ---------- home and away ----------
  if (p === '/api/lock' && m === 'GET') {
    const st = await lockState(req, uid), l = lockOf(uid);
    return send(res, 200, { on: !!l?.on, hasPin: !!l?.pin, homeIt: !!db.homeit?.[uid], canHomeIt: !!HOME_IT_URL, level: st.level || null, source: st.source || null, home: !!st.home, network: !!st.network, hideMoney: !!st.hideMoney, partner: st.partner || '', locked: !!st.locked, hours: UNLOCK_HOURS });
  }
  if (p === '/api/lock/unlock' && m === 'POST') {
    const { pin } = await readBody(req, 4e3);
    const w = pinWait(uid); if (w) return send(res, 429, { error: pinTooMany(w) });
    let ok = false;
    const key = homeItKey(uid), l = lockOf(uid);
    if (key) { try { const r = await presence.checkPin(key, pin); ok = r.ok; if (!ok && r.wait) return send(res, 429, { error: `Too many wrong PINs. Wait ${r.wait} minutes.` }); } catch { ok = false; } }
    if (!ok && l?.pin) ok = presence.pinOk(l.pin, pin);
    if (!ok) { const mins = pinMiss(uid); return send(res, mins ? 429 : 401, { error: mins ? pinTooMany(mins) : 'That PIN isn’t right.' }); }
    pinRight(uid); unlocked.set(sessKey(req), Date.now() + UNLOCK_HOURS * 3600e3);
    for (const [x, until] of unlocked) if (until < Date.now()) unlocked.delete(x);
    return send(res, 200, { ok: true });
  }
  // The PIN in use (Budget it's own, or Home it's through presence.checkPin) or the password: -> null when right, or the answer to send
  async function provePin(old) {
    const w = pinWait(uid); if (w) return [429, { error: pinTooMany(w) }];
    const l = lockOf(uid) || {}, key = homeItKey(uid);
    if (old != null && old !== '') {
      if (l.pin && presence.pinOk(l.pin, old)) { pinRight(uid); return null; }
      if (key) { try { const r = await presence.checkPin(key, old); if (r.ok) { pinRight(uid); return null; } if (r.wait) return [429, { error: `Too many wrong PINs. Wait ${r.wait} minutes.` }]; } catch {} }
      if (checkPw(String(old), me)) return null;
    }
    const mins = pinMiss(uid); return mins ? [429, { error: pinTooMany(mins) }] : [401, { error: 'Type your PIN now (or your password) to change it.', need: 'pin' }];
  }
  if (p === '/api/lock/set' && m === 'POST') {
    if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' });
    const { on, pin, old } = await readBody(req, 4e3), l = lockOf(uid) || {};
    // Changing it needs the PIN you have now (or your password), so a phone left open can't turn it off. That holds
    // when the PIN is Home it's too (no PIN kept here): while this phone is locked away from home, nothing changes without it.
    if ((pin !== undefined || on === false) && (l.pin || (await lockState(req, uid)).locked)) {
      const bad = await provePin(old); if (bad) return send(res, bad[0], bad[1]);
    }
    if (pin !== undefined && pin !== null && pin !== '') { if (!presence.goodPin(pin)) return send(res, 400, { error: 'A PIN is 4 to 8 digits.' }); l.pin = presence.hashPin(pin); }
    if (on !== undefined) { if (on && !l.pin && !homeItKey(uid)) return send(res, 400, { error: 'Pick a PIN first.' }); l.on = !!on; }
    me.lock = l; saveUsers();
    unlocked.set(sessKey(req), Date.now() + UNLOCK_HOURS * 3600e3);   // the phone that set it isn't locked out right away
    return send(res, 200, { ok: true, msg: l.on ? 'Away from home, Budget it asks for your PIN' : 'Budget it opens without a PIN' });
  }
  if (p === '/api/homeit/connect' && m === 'POST') {
    if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' });
    const { key, old } = await readBody(req, 4e3);
    // disconnecting Home it (or swapping its key) from a phone locked away from home would drop the lock: the PIN first
    if ((await lockState(req, uid)).locked) { const bad = await provePin(old); if (bad) return send(res, bad[0], bad[1]); }
    if (!key) { if (db.homeit) delete db.homeit[uid]; presence.forget(uid); saveDb(); return send(res, 200, { ok: true, msg: 'Home it disconnected' }); }
    if (!HOME_IT_URL) return send(res, 400, { error: 'Add HOME_IT_URL to budget-it.env first (where Home it runs), then restart.' });
    if (!/^[A-Za-z0-9_\-.]{20,200}$/.test(String(key))) return send(res, 400, { error: 'Paste the key Home it gave you.' });
    try { await homeItCall(HOME_IT_URL, String(key), 'who_is_home', {}); } catch (e) { return send(res, 400, { error: 'Home it didn’t accept that: ' + e.message }); }
    db.homeit = db.homeit || {}; db.homeit[uid] = { key: plaid.seal(String(key)), at: Date.now() }; presence.forget(uid); saveDb();
    return send(res, 200, { ok: true, msg: 'Connected to Home it' });
  }
  // Away from home with the lock on: nothing else answers until the PIN is typed (the page shows the PIN pad)
  if (p.startsWith('/api/') && p !== '/api/push/key') {
    const ls = await lockState(req, uid);
    if (ls.locked) return send(res, 423, { locked: true, error: 'Type your PIN to open Budget it.', level: ls.level, source: ls.source });
    req.privacy = ls.hideMoney ? { hide: true, partner: ls.partner || '' } : null;
  }
  // A sign-in handed over by another app can use Budget it, but not run it, delete the account or hand out keys (accounts.js)
  if ((p.startsWith('/api/admin/') || p === '/api/me/delete' || (p.startsWith('/api/assistants/') && m !== 'GET')) && accounts.handedOver(req))
    return send(res, 403, { error: accounts.handedMsg, need: 'signin' });
  if (p === '/' || p === '/index.html') return file(res, 'index.html', null, 'private, no-cache');
  // Where a bank's own app or site sends people back after they approve the connection (needs PLAID_REDIRECT_URI).
  // The page itself picks the connection up again; nothing from the address is kept on the laptop.
  if (p === '/plaid/return' && m === 'GET') { res.writeHead(302, { Location: '/?bank=back' + (url.search ? '&' + url.search.slice(1) : ''), 'Cache-Control': 'no-store' }); return res.end(); }
  if (p === '/api/state' && m === 'GET') { checkSplitInbox(uid).catch(() => {}); checkSplitLinks(uid).catch(() => {}); return send(res, 200, { ...viewFor(uid), privacy: req.privacy || null }); }
  // The "Your apps" button: where Split it and Home it are, and opening one of them (links.js).
  // Split it opens already signed in when it's linked with a key for your other apps (`node server.js link-split NAME`).
  if (p === '/apps.js' && m === 'GET') return file(res, 'apps.js', null, 'no-cache');
  if (p === '/api/apps' && m === 'GET') return send(res, 200, links.view());
  if (p === '/api/apps/open' && m === 'POST') {
    const a = links.byId(String((await readBody(req)).id || '')); if (!a) return send(res, 404, { error: 'That app isn’t set up here.' });
    const c = a.id === 'split' && db.splitit?.[uid];
    if (c && !(await splitItOk(c.url))) {
      try {
        const r = await fetch(c.url + '/api/handoff', { redirect: 'error', method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + plaid.open(c.key) }, body: '{}', signal: AbortSignal.timeout(5000) });
        const j = r.ok ? await r.json() : null;
        if (j && /^\/handoff\?t=[\w-]+$/.test(j.path || '')) return send(res, 200, { url: a.url + j.path });
      } catch {}
    }
    return send(res, 200, { url: a.url });
  }

  // ---------- the owner's page: people, backups, health. Never anyone's budget. ----------
  if (p.startsWith('/api/admin/')) {
    if (!isOwner(uid)) return send(res, 403, { error: 'Only the owner can do that.' });
    if (p === '/api/admin/overview' && m === 'GET') {
      flushDb();
      const sessions = {}; for (const x of Object.values(users.sessions)) if (x.exp > Date.now()) sessions[x.uid] = (sessions[x.uid] || 0) + 1;
      const banks = {}; for (const it of Object.values(db.items)) banks[it.uid] = (banks[it.uid] || 0) + 1;
      const people = Object.entries(users.users).map(([id, u]) => ({ id, name: u.name, owner: !!u.owner, email: u.emailVerified ? u.email : null, hasPassword: !!u.hash, google: !!u.google,
        code: accounts.needsCode(id), createdAt: u.createdAt || null, lastSeen: u.lastSeen || null, push: (pushes.subs[id] || []).length, sessions: sessions[id] || 0, mcp: mcp.connected(id), banks: banks[id] || 0 }));
      let receipts = 0, receiptBytes = 0; try { for (const f of fs.readdirSync(RECEIPT_DIR)) { receiptBytes += fs.statSync(path.join(RECEIPT_DIR, f)).size; receipts++; } } catch {}
      let disk = null; try { const st = fs.statfsSync(DATA_DIR); disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch {}
      const invites = Object.values(users.invites || {}).filter(v => !v.used && v.exp > Date.now()).length;
      return send(res, 200, { people, invites, backups: backupList().slice(0, 40),
        health: { version: VERSION, node: process.version, timeZone: TIME_ZONE, uptime: Date.now() - STARTED, dbBytes: fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).size : 0, receipts, receiptBytes, disk, lastBackupAt,
          copyDir: BACKUP_COPY_DIR, copyAt: copyState.at, copyError: copyState.error, copyNote: copyState.note, copyLocked: !!BACKUP_PASSPHRASE, diskWarning: diskWarning(), recovered: recoveryNote(), publicUrl: process.env.PUBLIC_URL || null, email: !!process.env.RESEND_API_KEY, google: !!process.env.GOOGLE_CLIENT_ID,
          plaid: { configured: plaid.configured, env: plaid.env, banks: Object.keys(db.items).length, used: db.plaidUsed || 0, limit: plaid.env === 'production' ? PLAID_LIMIT : null, back: plaid.redirect || null,
            webhook: plaid.webhook || null, lastWebhookAt: db.hookAt || null, errors: Object.values(db.items).filter(i => i.error).length }, syncHours: BANK_HOURS || 24, listeners: listeners.size, dataDir: DATA_DIR } });
    }
    if (p === '/api/admin/update' && m === 'GET') return send(res, 200, await latestRelease());
    if (p === '/api/admin/recovery-seen' && m === 'POST') {
      if (recovered) { recovered.dismissed = Date.now(); try { fs.writeFileSync(RECOVERY_FILE, JSON.stringify(recovered), { mode: 0o600 }); } catch (e) { noteDisk(e, 'last-recovery.json'); } }
      return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/backup' && (m === 'GET' || m === 'POST')) {   // POST carries a passphrase to lock it with
      const { passphrase } = m === 'POST' ? await readBody(req) : {};
      if (passphrase != null && String(passphrase).length < 8) return send(res, 400, { error: 'Use at least 8 characters for the passphrase.' });
      const zip = backupZip(), locked = !!passphrase;
      return out(res, 200, { 'Content-Type': locked ? 'application/octet-stream' : 'application/zip', 'Content-Disposition': `attachment; filename="budget-it-backup-${today()}.${locked ? 'locked' : 'zip'}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        locked ? lock(zip, String(passphrase)) : zip);
    }
    if (p === '/api/admin/restore' && m === 'POST') {
      const buf = await readRaw(req, 400e6);
      let pass = ''; try { pass = decodeURIComponent(String(req.headers['x-backup-passphrase'] || '')); } catch {}
      if (isLocked(buf) && !pass) return send(res, 401, { error: 'This backup is locked. Enter its passphrase.', locked: true });
      try { const r = restoreBackup(buf, pass); return send(res, 200, { ok: true, ...r }); }
      catch (e) { return send(res, /passphrase/.test(e.message) ? 401 : 400, { error: e.message || 'Couldn’t restore that.', locked: /passphrase/.test(e.message) || undefined }); }
    }
    if (p === '/api/admin/copy-now' && m === 'POST') {
      if (!BACKUP_COPY_DIR) return send(res, 400, { error: 'No second backup place is set. Add BACKUP_COPY_DIR to budget-it.env and restart.' });
      const st = copyOut(true);
      return st.error ? send(res, 500, { error: st.error }) : send(res, 200, { ok: true, at: st.at });
    }
    if (m !== 'POST') return send(res, 404, { error: 'not found' });
    const { id, owner, name } = await readBody(req);
    if (typeof id !== 'string' || !Object.hasOwn(users.users, id)) return send(res, 404, { error: 'No such person.' });   // never __proto__
    if (p === '/api/admin/reset-link') return send(res, 200, { url: accounts.resetLink(req, id), name: users.users[id].name });
    if (p === '/api/admin/signout') return send(res, 200, { ok: true, sessions: endSessions(id, { assistants: true }) });
    if (p === '/api/admin/code-off') return send(res, 200, { ok: true, was: accounts.codeOff(id) });
    if (p === '/api/admin/owner') {
      if (!owner && users.users[id].owner && Object.values(users.users).filter(x => x.owner).length === 1) return send(res, 400, { error: 'Budget it needs at least one owner.' });
      users.users[id].owner = !!owner; saveUsers(); return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/rename') {
      const n = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 30); if (!n) return send(res, 400, { error: 'Give a name.' });
      const taken = findUser(n); if (taken && taken[0] !== id) return send(res, 400, { error: 'Someone already has that name.' });
      users.users[id].name = n; saveUsers(); return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/remove') {
      if (id === uid) return send(res, 400, { error: 'You can’t remove yourself. Make someone else the owner first.' });
      const why = await dropBanksAtPlaid(id); if (why) return send(res, 502, { error: why });
      const household = Object.keys(users.users); removeUser(id); flushDb(); changed(household); return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'not found' });
  }
  if (p === '/api/export.csv' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="budget-it-${today()}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(B.toCsv(stateOf(uid)));
  }
  // ---------- your own data: everyone can take a copy of it, or delete it and their account ----------
  if (p === '/api/me/export' && m === 'GET') {
    const s = stateOf(uid), u = users.users[uid];
    const out = { app: 'Budget it', version: VERSION, exportedAt: new Date().toISOString(),
      you: { name: u.name, email: u.emailVerified ? u.email : null, createdAt: u.createdAt || null, owner: !!u.owner },
      budget: s,   // your own budget only: accounts others share with you are theirs, so they aren't in here
      banks: Object.values(db.items).filter(i => i.uid === uid).map(i => ({ inst: i.inst, connectedAt: i.at || null, syncedAt: i.syncedAt || null })),
      receipts: s.txns.filter(t => t.receipt).map(t => ({ txn: t.id, date: t.date, name: t.m, file: String(t.receipt).startsWith('data:') ? '(in this file)' : path.basename(t.receipt) })),
      splitit: db.splitit?.[uid] ? { url: db.splitit[uid].url } : null, phones: (pushes.subs[uid] || []).length };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="budget-it-my-data-${today()}.json"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(JSON.stringify(out, null, 1));
  }
  if (p === '/api/me/delete' && m === 'POST') {
    const { name } = await readBody(req), u = users.users[uid];
    if (String(name || '').trim().toLowerCase() !== u.name.toLowerCase()) return send(res, 400, { error: `Type your name, ${u.name}, to confirm.` });
    if (u.owner && Object.values(users.users).filter(x => x.owner).length === 1)
      return send(res, 400, { error: Object.keys(users.users).length > 1 ? 'You’re the only one who runs this Budget it. Make someone else the owner first (People, backups and health), then delete your data.'
        : 'You’re the only person here, and you run it. To remove everything, stop Budget it on the laptop and delete its data folder.' });
    // Each bank is disconnected at Plaid first, like Disconnect does; if Plaid can't be reached, nothing is deleted yet.
    for (const [iid, it] of Object.entries(db.items)) if (it.uid === uid) {
      try { await removeItem(uid, iid); } catch (e) { return send(res, 502, { error: `Couldn’t disconnect ${it.inst} at Plaid (${e.message}). Nothing was deleted. Try again.` }); }
    }
    const household = Object.keys(users.users);
    removeUser(uid); flushDb();
    changed(household);
    setCookie(req, res, '', 0);
    return send(res, 200, { ok: true });
  }
  // Receipt photos: data/receipts/<owner>_<random>.jpg, only the owner can see them
  if (p === '/api/receipt' && m === 'POST') {
    const { id, data } = await readBody(req, 6e6);
    if (!data) {   // remove the photo
      const t = stateOf(uid).txns.find(x => x.id === id && !x.other); if (!t) return send(res, 404, { error: 'That transaction isn’t there any more.' });
      // The photo itself goes once Undo can't bring it back (see sweepReceipts)
      const r = applyOp(uid, 'txn.receipt', { id, receipt: '' }, true); return send(res, 200, { ok: true, msg: r.msg, ...viewFor(uid) });
    }
    const mm = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ''));
    if (!mm) return send(res, 400, { error: 'That photo didn’t come through. Try again.' });
    const t = stateOf(uid).txns.find(x => x.id === id && !x.other); if (!t) return send(res, 404, { error: 'That transaction isn’t there any more.' });
    if (!t.receipt) { let have = 0; try { have = fs.readdirSync(RECEIPT_DIR).filter(f => f.startsWith(uid + '_')).length; } catch {}
      if (have >= 2000) return send(res, 400, { error: 'That’s 2,000 receipt photos, the most there can be. Remove some first.' }); }
    const name = `${uid}_${crypto.randomBytes(9).toString('hex')}.${mm[1] === 'jpeg' ? 'jpg' : mm[1]}`;
    try { fs.mkdirSync(RECEIPT_DIR, { recursive: true }); fs.writeFileSync(path.join(RECEIPT_DIR, name), Buffer.from(mm[2], 'base64'), { mode: 0o600 }); }
    catch (e) { try { fs.rmSync(path.join(RECEIPT_DIR, name), { force: true }); } catch {} noteDisk(e, 'a receipt photo'); return send(res, 507, { error: diskMsg(e) }); }
    const r = applyOp(uid, 'txn.receipt', { id, receipt: name }, true);
    durable();
    return send(res, 200, { ok: true, msg: r.msg, ...viewFor(uid) });
  }
  if (p.startsWith('/api/receipt/') && m === 'GET') {
    const name = path.basename(p.slice(13));
    if (!/^u_[a-f0-9]+_[a-f0-9]+\.(jpg|png|webp)$/.test(name) || !name.startsWith(uid + '_')) return send(res, 404, { error: 'Not found' });
    const fp = path.join(RECEIPT_DIR, name); if (!fs.existsSync(fp)) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': name.endsWith('png') ? 'image/png' : name.endsWith('webp') ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.end(fs.readFileSync(fp));
  }
  // Send a charge to Split it, through Split it's assistant connection, as this person
  if (p === '/api/splitit/connect' && m === 'POST') {
    const { url, key } = await readBody(req);
    if (!url && !key) { if (db.splitit) delete db.splitit[uid]; delete stateOf(uid).splitBills; splitSeen.delete(uid); saveDb(); return send(res, 200, { ok: true, msg: 'Split it disconnected', ...viewFor(uid) }); }
    let base; try { base = new URL(String(url || SPLIT_IT_URL)); if (!/^https?:$/.test(base.protocol)) throw 0; } catch { return send(res, 400, { error: 'That address doesn’t look right. It looks like https://split.example.com' }); }
    const why = await splitItOk(base.origin); if (why) return send(res, 400, { error: why });
    if (!/^[A-Za-z0-9_\-.]{20,200}$/.test(String(key || ''))) return send(res, 400, { error: 'Paste the key from: node server.js mcp-key YOURNAME (in Split it’s folder).' });
    db.splitit = db.splitit || {}; db.splitit[uid] = { url: base.origin, key: plaid.seal(String(key)) };
    try { await splitIt(uid, 'list_groups', {}); } catch (e) { delete db.splitit[uid]; return send(res, 400, { error: e.message }); }
    saveDb(); return send(res, 200, { ok: true, msg: 'Connected to Split it', ...viewFor(uid) });
  }
  if (p === '/api/splitit/groups' && m === 'GET') {
    const r = await splitItCall(uid, 'list_groups', {});
    // Split it 2.2+ sends the names as data; older ones only in the sentence
    const named = r.result?.structuredContent?.groups;
    const groups = Array.isArray(named) ? named.map(g => String(g?.name || '').trim()).filter(Boolean) : splitGroupsFrom(r.text);
    return send(res, 200, { groups });
  }
  if (p === '/api/splitit/inbox' && m === 'POST') {
    const { id } = await readBody(req);
    const r = await moveToSplitIt(uid, String(id || ''));
    return send(res, 200, { ok: true, msg: r.msg, ...viewFor(uid) });
  }
  // What from the bank is already in Split it, and yes or no to each (for the page; the assistant has the same)
  if (p === '/api/splitit/matches' && m === 'GET') {
    if (!db.splitit?.[uid]) return send(res, 200, { linked: false, matches: [] });
    await checkSplitLinks(uid, url.searchParams.get('fresh') === '1').catch(() => {});
    return send(res, 200, { linked: true, matches: splitMatches(uid) });
  }
  if (p === '/api/splitit/matches' && m === 'POST') {
    const { id, act } = await readBody(req);
    const r = act === 'dismiss' ? dismissSplitMatch(uid, String(id || '')) : await acceptSplitMatch(uid, String(id || ''));
    return send(res, 200, { ok: true, msg: r.msg, matches: splitMatches(uid), ...viewFor(uid) });
  }
  if (p === '/api/splitit/inbox/check' && m === 'POST') {
    const n = await checkSplitInbox(uid, true);
    return send(res, 200, { ok: true, n, ...viewFor(uid) });
  }
  if (p === '/api/splitit/send' && m === 'POST') {
    const { id, group, amount, title, mine } = await readBody(req);
    const s = stateOf(uid), t = s.txns.find(x => x.id === id && !x.other); if (!t) return send(res, 404, { error: 'That transaction isn’t there any more.' });
    // Sent again after "count only my share": the whole charge again, not just my part of it
    const owed = s.txns.find(x => x.splitOf === t.id && x.owed), amt = B.round2(num(amount ?? -(t.a + (owed ? owed.a : 0)))); if (!(amt > 0)) return send(res, 400, { error: 'Enter the amount to split.' });
    const SPLIT_CATS = { groceries: 'groceries', dining: 'food', transport: 'transport', home: 'household', fun: 'fun' };
    // The amount is in Budget it's home money: say which, so a trip group paying in euros (or a Split it kept in
    // other money) doesn't have to guess. No card fee on top: the bank charge already has any fee in it.
    const cur = B.homeCur(s), to = text(group, 60);
    const { text: msg, result: said } = await splitItCall(uid, 'add_expense', { title: text(title || B.showName(t.m), 60), amount: amt, currency: cur, card_fee_percent: 0, group: to, category: SPLIT_CATS[B.topOf(t.c)] || 'other', date: t.date, note: 'From Budget it', ref: 'budget-it:' + t.id });   // Split it adds one charge once, even when a lost answer is retried later
    const sc = said?.structuredContent || {}, ref = typeof sc.id === 'string' && sc.id ? sc.id.slice(0, 60) : undefined;
    // Split it adds the same title, amount, date and group only once in 2 minutes and answers duplicate: true with
    // the first one. When another charge here is that first one, this charge isn't in Split it: count nothing for it.
    const other = sc.duplicate === true && ref && s.txns.find(x => x.sentRef === ref && x.id !== t.id);
    if (other) return send(res, 409, { error: `Split it already has this from “${text(other.m, 60)}” a moment ago, so it wasn’t added again. To add a second one, change the title a little.` });
    applyOp(uid, 'txn.sent', { id, to, ref }, true);
    // "Count only my share": the part housemates owe back stops counting as my spending
    const extra = mine ? countMyShare(uid, id, amt, myShareFrom(msg, said, { amount: amt, cur }), to) : '';
    undo.delete(uid);   // the expense is in Split it now: an Undo here would only forget that it was sent
    changed([uid]);
    // A second tap (or a retry after a slow answer) finds it already there: Split it didn't add it twice, and neither does the budget
    const said1 = sc.duplicate === true ? `It’s already in Split it (${to}), so it wasn’t added twice` : msg.split(' paid by')[0].replace(/[.,]$/, '');
    return send(res, 200, { ok: true, msg: said1 + extra, ...viewFor(uid) });
  }
  if (p === '/api/op' && m === 'POST') {
    const { op, args, qid } = await readBody(req);
    // A change from a phone's offline list carries an id: sent again because the answer got lost, it's done once
    const q = typeof qid === 'string' && qid.length <= 40 ? qid : null, seen = doneQids.get(uid) || new Set();
    if (q && seen.has(q)) return send(res, 200, { ok: true, msg: 'Already saved', ...viewFor(uid) });
    const was = householdOf(uid);   // someone you just stopped sharing with gets a reload too
    const r = applyOp(uid, String(op || ''), args && typeof args === 'object' && !Array.isArray(args) ? args : {});
    if (q) { seen.add(q); if (seen.size > 500) seen.delete(seen.values().next().value); doneQids.set(uid, seen); }
    durable();
    changed([...new Set([...was, ...householdOf(uid)])]);
    return send(res, 200, { ok: true, msg: r.msg, ...viewFor(uid) });
  }
  // Today's exchange rates from the Bank of Canada (free, no key). Only for a CAD home, which is what it publishes.
  if (p === '/api/rates/today' && m === 'POST') {
    const r = await refreshRates(uid);
    if (r.error) return send(res, 502, { error: r.error });
    changed(householdOf(uid));
    return send(res, 200, { ok: true, msg: r.msg, ...viewFor(uid) });
  }
  if (p === '/api/events' && m === 'GET') {
    // At most 10 open live streams a person: the oldest closes when an 11th opens
    const mineOpen = [...listeners].filter(([, who]) => who === uid).map(([r]) => r);
    for (const old of mineOpen.slice(0, Math.max(0, mineOpen.length - 9))) { try { old.end(); } catch {} listeners.delete(old); streamToken.delete(old); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    res.write('retry: 5000\n\n'); listeners.set(res, uid); streamToken.set(res, cookies(req).bi ? sessionKey(cookies(req).bi) : null);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); listeners.delete(res); streamToken.delete(res); });
    return;
  }
  // Plaid
  if (p === '/api/plaid/link-token' && m === 'POST') {
    const { item } = await readBody(req);
    const it = item && db.items[item]; if (item && (!it || it.uid !== uid)) return send(res, 404, { error: 'That bank isn’t connected.' });
    // A new bank (not a reconnect) is refused once Plaid's limit for this plan is used up: Plaid counts every bank ever connected
    if (!it && plaid.env === 'production' && PLAID_LIMIT && (db.plaidUsed || 0) >= PLAID_LIMIT) return send(res, 400, { error: `That’s all ${PLAID_LIMIT} banks your Plaid plan allows. Reconnecting a bank you have still works.` });
    return send(res, 200, { link_token: await plaid.linkToken(uid, it ? plaid.open(it.token) : undefined, { cards: !!(it && it.cards) }) });
  }
  if (p === '/api/plaid/exchange' && m === 'POST') {
    const { public_token, institution, institution_id } = await readBody(req);
    if (typeof public_token !== 'string' || !public_token) return send(res, 400, { error: 'Missing public_token' });
    const r = await connectItem(uid, public_token, institution, typeof institution_id === 'string' ? institution_id : '');
    changed([uid]);
    return send(res, 200, { ok: true, msg: `Connected ${text(institution || 'your bank', 40)}. ${r.added} transaction${r.added === 1 ? '' : 's'} came in.`, ...viewFor(uid) });
  }
  if (p === '/api/plaid/sync' && m === 'POST') {
    const r = await syncAll(uid); changed(householdOf(uid));
    return send(res, 200, { ok: true, msg: r.errors.length ? r.errors.join(' ') : r.added ? `${r.added} new transaction${r.added === 1 ? '' : 's'}` : 'Up to date', ...viewFor(uid) });
  }
  if (p === '/api/plaid/every' && m === 'POST') {   // how often this bank is asked for news
    const { item, hours } = await readBody(req);
    return send(res, 200, { ok: true, msg: setBankEvery(uid, String(item || ''), hours), ...viewFor(uid) });
  }
  if (p === '/api/plaid/card-details' && m === 'POST') {   // switch card details from the bank on or off for one bank
    const { item, on } = await readBody(req);
    if (typeof on !== 'boolean') return send(res, 400, { error: 'on has to be true or false.' });
    return send(res, 200, { ok: true, msg: await setCardDetails(uid, String(item || ''), on), ...viewFor(uid) });
  }
  if (p === '/api/plaid/fixed' && m === 'POST') {   // after a "Reconnect" in Plaid Link (update mode)
    const { item } = await readBody(req); const it = db.items[item];
    if (!it || it.uid !== uid) return send(res, 404, { error: 'That bank isn’t connected.' });
    it.error = null; delete it.loginTold; delete it.expiring; if (it.cards) { it.cardsNews = true; delete it.cardsNote; } saveDb(); const r = await syncItem(item).catch(e => ({ added: 0, err: e.message }));
    if (plaid.webhook && it.hook !== plaid.webhook) pointBanksAtWebhook().catch(() => {});
    return send(res, 200, { ok: true, msg: r.err || 'Reconnected', ...viewFor(uid) });
  }
  if (p === '/api/plaid/remove' && m === 'POST') {
    const { item } = await readBody(req); await removeItem(uid, item); changed(householdOf(uid));
    return send(res, 200, { ok: true, msg: 'Disconnected. Its history is kept here.', ...viewFor(uid) });
  }
  // Phone notifications
  if (p === '/api/push/key') return send(res, 200, { key: pushKeys.publicKey });
  if (p === '/api/push/subscribe' && m === 'POST') {
    const sub = await readBody(req);
    if (!sub || typeof sub.endpoint !== 'string' || !push.okEndpoint(sub.endpoint, PUSH_ALLOW) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string' || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100) return send(res, 400, { error: 'bad subscription' });
    // quiet: the page (or the phone, when it renews a subscription) making sure the laptop still has this one. It's added
    // back if the laptop lost it, but never taken from someone else who turned notifications on on this phone since.
    const owner = Object.keys(pushes.subs).find(id => pushes.subs[id].some(s => s.endpoint === sub.endpoint));
    if (sub.quiet && owner) return send(res, 200, { ok: true, mine: owner === uid });
    for (const id in pushes.subs) pushes.subs[id] = pushes.subs[id].filter(s => s.endpoint !== sub.endpoint);
    const list = pushes.subs[uid] = pushes.subs[uid] || [];
    list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
    if (list.length > 10) list.splice(0, list.length - 10);   // a phone's old subscriptions, long replaced
    savePushes();
    // the hello goes to the phone just turned on, not to the others again
    if (!sub.quiet) await notify(uid, { title: 'Budget it', body: 'Notifications are on. You’ll hear when a budget is nearly used up and the evening before a bill.', tag: 'test' }, sub.endpoint);
    return send(res, 200, { ok: true, mine: true });
  }
  if (p === '/api/push/unsubscribe' && m === 'POST') {
    const { endpoint } = await readBody(req);
    if (pushes.subs[uid]) { pushes.subs[uid] = pushes.subs[uid].filter(s => s.endpoint !== endpoint); savePushes(); }
    return send(res, 200, { ok: true });
  }
  // ---------- your own AI assistants: the link, keys you make, and disconnecting them (see mcp.js) ----------
  if (p === '/api/tap/key' && m === 'GET') { const k = tapKeyOf(uid); return send(res, 200, { has: !!k, at: k?.at || null, used: k?.used || null, url: (process.env.PUBLIC_URL || mcp.address(req).replace(/\/mcp$/, '')).replace(/\/$/, '') + '/api/tap' }); }
  if (p === '/api/tap/key' && m === 'POST') {
    if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' });
    return send(res, 200, { key: makeTapKey(uid), url: (process.env.PUBLIC_URL || mcp.address(req).replace(/\/mcp$/, '')).replace(/\/$/, '') + '/api/tap' });
  }
  if (p === '/api/tap/key/remove' && m === 'POST') { if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' }); dropTapKey(uid); return send(res, 200, { ok: true, msg: 'The shortcut’s key is removed. Taps stop coming in.' }); }
  if (p === '/api/check/key' && m === 'GET') { const k = checkKeyOf(uid); return send(res, 200, { has: !!k, at: k?.at || null, used: k?.used || null, url: (process.env.PUBLIC_URL || mcp.address(req).replace(/\/mcp$/, '')).replace(/\/$/, '') + '/api/check' }); }
  if (p === '/api/check/key' && m === 'POST') {
    if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' });
    return send(res, 200, { key: makeCheckKey(uid), url: (process.env.PUBLIC_URL || mcp.address(req).replace(/\/mcp$/, '')).replace(/\/$/, '') + '/api/check' });
  }
  if (p === '/api/check/key/remove' && m === 'POST') { if (accounts.handedOver(req)) return send(res, 403, { error: accounts.handedMsg, need: 'signin' }); dropCheckKey(uid); return send(res, 200, { ok: true, msg: 'The key is removed. The automation stops showing your numbers.' }); }
  if (p === '/api/assistants' && m === 'GET') return send(res, 200, { url: mcp.address(req), list: mcp.mine(uid), idleDays: mcp.idleDays });
  if (p === '/api/assistants/key' && m === 'POST') {
    const { name, readOnly } = await readBody(req);
    try { return send(res, 200, { key: mcp.makeKey(uid, name, { readOnly: readOnly === true }), url: mcp.address(req) }); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/assistants/remove' && m === 'POST') {
    const { id } = await readBody(req);
    if (typeof id !== 'string' || !id) return send(res, 400, { error: 'Pick an assistant.' });
    return send(res, 200, { ok: true, removed: mcp.removeMine(uid, id) });
  }
  if (p === '/api/assistant' && m === 'GET') return send(res, 200, { connected: mcp.connected(uid) });
  return send(res, 404, { error: 'not found' });
}

// ---------- command line ----------
const ask = q => new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); let got = false;
  rl.question(q, a => { got = true; rl.close(); res(a); }); rl.on('close', () => { if (!got) res(''); }); });
async function cli([cmd, ...rest]) {
  const name = rest.join(' ').trim();
  if (mcp.cli(cmd, name)) return;
  if (cmd === 'list-users') { for (const [id, u] of Object.entries(users.users)) console.log(`${u.name}${u.owner ? ' (owner)' : ''}  ${id}`); return; }
  if (cmd === 'backup') {
    const pass = process.env.BACKUP_PASSPHRASE || await ask('Passphrase to lock it with (8+ characters, or Enter for none): ');
    if (pass && pass.length < 8) return console.log('Too short, nothing written.');
    const f = name || `budget-it-backup-${B.ymd(new Date())}.${pass ? 'locked' : 'zip'}`;
    await askServer({ cmd: 'ping' });   // when the app is running, it writes its last few changes first, so the backup has them
    writeBackupFile(f, pass);
    return console.log(pass ? `Wrote ${f}, locked with your passphrase. Without the passphrase nobody can open it, you included.` : `Wrote ${f}. It can unlock your bank connections, so keep it somewhere private.`);
  }
  if (cmd === 'restore') {
    if (!name || !fs.existsSync(name)) return console.log('Usage: node server.js restore FILE  (a .zip or .locked backup, or a db-....json copy from data/backups)');
    if (await askServer({ cmd: 'ping' })) return console.log('The app is running. Stop it first (systemctl --user stop budget-it), or restore from the app: People, backups and health.');
    const buf = fs.readFileSync(name), pass = isLocked(buf) ? (process.env.BACKUP_PASSPHRASE || await ask('Passphrase for this backup: ')) : '';
    try { const r = restoreBackup(buf, pass); flushDb(); return console.log(`Restored ${r.people} budget${r.people === 1 ? '' : 's'}, ${r.banks} bank connection${r.banks === 1 ? '' : 's'} and ${r.receipts} receipt photo${r.receipts === 1 ? '' : 's'}. What was there before is in data/backups (before-restore-...).${r.assistants?.kept ? ` Today’s ${r.assistants.kept} assistant connection(s) were kept.` : ''}${r.lostBanks?.length ? ` Not in the backup, so connect again: ${r.lostBanks.join(', ')}.` : ''}`); }
    catch (e) { return console.log(e.message); }
  }
  if (!['add-user', 'set-password', 'remove-user', 'code-off', 'sample', 'link-split', 'unlink-split'].includes(cmd)) return console.log('Commands: add-user NAME, set-password NAME, remove-user NAME, code-off NAME, list-users, sample NAME, backup FILE, restore FILE, mcp-key NAME [--read-only], mcp-revoke NAME, link-split NAME, unlink-split NAME');
  if (!name) return console.log(`Usage: node server.js ${cmd} NAME`);
  const found = findUser(name), job = { cmd, name };
  if (cmd === 'add-user' && found) return console.log(`${name} already exists. Use set-password to change it.`);
  if (cmd !== 'add-user' && !found) return console.log(`No user called ${name}.`);
  if (cmd === 'remove-user') {
    if (onlyOwner(found[0])) return console.log(`${found[1].name} is the owner. Make someone else the owner first, or remove the others.`);
    const ok = await ask(`Remove ${found[1].name}? This deletes their budget and disconnects their banks. Type yes: `);
    if (ok.trim().toLowerCase() !== 'yes') return console.log('Nothing changed.');
  }
  if (cmd === 'link-split') {
    if (!SPLIT_IT_URL) return console.log(`Linking needs to know where Split it is: ${NEED_SETTING}.`);
    job.key = (await ask(`Split it key for ${found[1].name} (from "node server.js mcp-key ${found[1].name} --apps" in Split it): `)).trim();
    if (!/^[A-Za-z0-9_\-.]{20,200}$/.test(job.key)) return console.log('That doesn’t look like a Split it key. Nothing saved.');
  }
  if (cmd === 'add-user' || cmd === 'set-password') {
    job.password = await ask(`Password for ${name} (8+ characters): `);
    if (job.password.length < 8) return console.log('Too short, nothing saved.');
  }
  // A running app keeps everything in memory and would write its own copy back over ours, so it does the job itself.
  const answer = await askServer(job);
  if (answer && answer.text) return console.log(answer.text);
  const r = await localCommand(job); flushDb();
  console.log(r.text + (answer ? ' The app is running but didn’t answer, so restart it to pick this up.' : ''));
}
// What those commands do. Used here when the app is stopped, and by the running app when it is asked (see /api/local/cli).
async function localCommand({ cmd, name, password, key }) {
  if (cmd === 'ping') { flushDb(); return { text: 'running' }; }   // and the last few changes are on disk, for a backup taken while it runs
  const found = findUser(name || '');
  if (cmd === 'add-user') {
    if (found) return { text: `${name} already exists. Use set-password to change it.` };
    if (String(password || '').length < 8) return { text: 'Too short, nothing saved.' };
    const clean = String(name).trim().replace(/\s+/g, ' ').slice(0, 30);
    users.users['u_' + crypto.randomBytes(11).toString('hex')] = { name: clean, owner: !Object.keys(users.users).length, createdAt: Date.now(), ...hashPw(String(password)) };
    saveUsers(); accounts.ensureTags?.();   // everyone gets a unique @tag
    return { text: `Added ${clean}. They can sign in now.` };
  }
  if (!found) return { text: `No user called ${name}.` };
  const [id, u] = found;
  if (cmd === 'set-password') {
    if (String(password || '').length < 8) return { text: 'Too short, nothing saved.' };
    Object.assign(u, hashPw(String(password)));
    const n = endSessions(id, { assistants: true });
    return { text: `New password saved for ${u.name}. Signed out ${n} session${n === 1 ? '' : 's'} and any AI assistant.` };
  }
  if (cmd === 'remove-user') {
    if (onlyOwner(id)) return { text: `${u.name} is the owner. Make someone else the owner first, or remove the others.` };
    const why = await dropBanksAtPlaid(id); if (why) return { text: why };
    removeUser(id);
    return { text: `Removed ${u.name}. Their budget is deleted and their banks are disconnected.` };
  }
  // Split it for this person, the same as Settings, Split it, Connect (used by `apps link NAME` in Home it's all-apps folder)
  if (cmd === 'link-split') {
    if (!SPLIT_IT_URL) return { text: `Linking needs to know where Split it is: ${NEED_SETTING}.` };
    if (!/^[A-Za-z0-9_\-.]{20,200}$/.test(String(key || ''))) return { text: 'That doesn’t look like a Split it key. Nothing saved.' };
    db.splitit = db.splitit || {}; db.splitit[id] = { url: SPLIT_IT_URL, key: plaid.seal(String(key)) }; saveDb(); changed([id]);
    return { text: `Split it is linked for ${u.name}. Charges can be sent there, and Your apps opens it signed in.` };
  }
  if (cmd === 'unlink-split') { if (db.splitit) delete db.splitit[id]; if (db.people[id]) delete db.people[id].splitBills; saveDb(); changed([id]); return { text: `Split it is no longer linked for ${u.name}.` }; }
  if (cmd === 'code-off') return { text: accounts.codeOff(id) ? `Sign-in code turned off for ${u.name}. They can sign in with just their password and turn it on again.` : `${u.name} didn’t have a sign-in code on.` };
  if (cmd === 'sample') {
    const s = stateOf(id);
    if (s.txns.length) return { text: `${u.name} already has transactions, so nothing was changed.` };
    db.people[id] = { ...blank(), ...ownSample(today()) }; saveDb(); changed([id]);
    return { text: `Filled ${u.name}'s budget with sample data. Remove it later in the app: Settings, Remove sample data.` };
  }
  return { text: 'Unknown command.' };
}
// The running app writes data/server.lock: where it listens and a secret only this computer's user can read.
const LOCK_FILE = path.join(DATA_DIR, 'server.lock');
let localToken = null;
function claimLock() {
  localToken = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, port: PORT, token: localToken }), { mode: 0o600 });
}
const dropLock = () => { try { if (JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')).pid === process.pid) fs.unlinkSync(LOCK_FILE); } catch {} };
async function askServer(job) {   // -> the running app's answer, null when none is running, {} when it didn't answer
  let lk; try { lk = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')); process.kill(lk.pid, 0); } catch { return null; }
  // A lock left by an app that was killed: in Docker every container's first process is number 1, this command too
  if (lk.pid === process.pid) return null;
  try {
    const r = await fetch(`http://127.0.0.1:${lk.port}/api/local/cli`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Local-Token': lk.token },
      body: JSON.stringify(job), signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.json() : {};
  } catch (e) { return e.cause?.code === 'ECONNREFUSED' ? null : {}; }   // nothing listening there: the app isn't running
}

if (require.main === module) {
  if (process.argv[2]) cli(process.argv.slice(2));
  else {
    if (!Object.keys(users.users).length) console.log('No users yet. Add one with: node server.js add-user YOURNAME');
    if (+process.versions.node.split('.')[0] < 22) console.log(`Heads-up: this is Node ${process.version}. Budget it is tested on Node 22 and 24; older ones no longer get security fixes.`);
    // secret.key is there but can't be read or is damaged: never make a new one over it while bank links depend on it.
    // a missing key, or one that doesn't open what it sealed (another laptop's), is the same problem
    let keyBad = plaid.keyProblem();
    if (!keyBad && sealedCount()) {
      const box = Object.values(db.items || {})[0]?.token || Object.values(db.splitit || {})[0]?.key;
      if (!(process.env.BUDGET_IT_KEY || '').trim() && !fs.existsSync(path.join(DATA_DIR, 'secret.key'))) keyBad = 'data/secret.key is missing';
      else if (box) try { plaid.open(box); } catch { keyBad = 'data/secret.key doesn’t open the bank connections (it isn’t the key that sealed them)'; }
    }
    if (keyBad && sealedCount()) {
      console.error(`${keyBad}. It’s the key to the bank connections${db.splitit && Object.keys(db.splitit).length ? ' and Split it links' : ''}, so Budget it won’t start rather than lose them.\n`
        + 'Put back a good secret.key (every full backup has one; data/backups/before-restore-...-secret.key may too), or set BUDGET_IT_KEY if you used that, then start it again.');
      process.exit(1);
    }
    if (keyBad) {   // nothing is sealed with it yet: keep it aside, and a new key is made when a bank is connected
      const aside = path.join(DATA_DIR, 'secret.key.damaged-' + Date.now());
      try { fs.renameSync(path.join(DATA_DIR, 'secret.key'), aside); console.error(`${keyBad}. No bank is connected yet, so it was kept as ${path.basename(aside)} and a new key will be made.`); }
      catch (e) { console.error(`${keyBad}, and it couldn’t be moved aside (${e.message}). Connecting a bank won’t work until it’s fixed.`); }
    }
    try { claimLock(); } catch (e) { console.error('Couldn’t write data/server.lock, so laptop commands can’t reach the running app:', e.message); }
    process.on('exit', dropLock);
    migrateShares();
    { const n = settleOldHistory(); if (n) console.log(`${n} older charge${n === 1 ? '' : 's'} from before a bank was connected no longer wait${n === 1 ? 's' : ''} in “New from your bank”.`); }
    if (!plaid.configured) console.log('Plaid isn’t set up, so banks can’t connect yet. Add PLAID_CLIENT_ID and PLAID_SECRET to budget-it.env (see README). CSV import and cash still work.');
    safetyCopy('start');
    const safely = (what, fn) => () => { try { fn(); } catch (e) { console.error(what + ':', e.message); } };
    safely('Backup', backup)();
    setInterval(safely('Backup', () => { safetyCopy('6h'); backup(); }), 6 * 3600e3);
    // Once a day in the log too, when the disk is nearly full (the owner's page shows it all the time)
    let diskLogged = 0;
    setInterval(safely('Disk check', () => { const w = diskWarning(); if (w && Date.now() - diskLogged > 864e5) { diskLogged = Date.now(); console.error(w); } }), 10 * 60e3);
    setInterval(() => { for (const uid of Object.keys(db.splitit || {})) checkSplitInbox(uid).catch(e => console.error('Split it to-split check:', e.message)); }, 10 * 60e3);
    setInterval(() => { for (const uid of Object.keys(db.splitit || {})) checkSplitLinks(uid, false).catch(e => console.error('Split it check:', e.message)); }, 10 * 60e3);
    setInterval(() => billReminders().catch(e => console.error('Bill reminders:', e.message)), 15 * 60e3);
    setInterval(() => weeklyCheckIn().catch(e => console.error('Weekly check-in:', e.message)), 15 * 60e3);
    setInterval(() => morningNews().catch(e => console.error('Morning heads-ups:', e.message)), 15 * 60e3);
    setInterval(() => monthlyRecap().catch(e => console.error('Monthly recap:', e.message)), 15 * 60e3);
    setInterval(() => dailyRates().catch(e => console.error('Daily rates:', e.message)), 15 * 60e3);
    setTimeout(() => dailyRates().catch(e => console.error('Daily rates:', e.message)), 60e3).unref?.();
    if (plaid.configured && plaid.webhook) pointBanksAtWebhook().catch(e => console.error('Bank webhook:', e.message));
    // Each bank is updated at its own pace (Settings, Banks): a look every few minutes updates the ones whose turn has
    // come. The first look is shortly after the start, so a laptop that was off catches up.
    if (plaid.configured) setInterval(() => syncOverdue().catch(e => console.error('Bank sync:', e.message)), SYNC_LOOK).unref?.();
    if (plaid.configured) setTimeout(() => syncOverdue().catch(e => console.error('Bank sync:', e.message)), START_SYNC).unref?.();
    http.createServer((req, res) => handle(req, res).catch(e => {   // the log gets the path only, never a ?key=
      if (!e.status) console.error(e);
      if (!res.headersSent) { if (DISK_CODES.has(e.code)) { noteDisk(e, String(req.url).split('?')[0]); return send(res, 507, { error: diskMsg(e) }); }
        send(res, e.status || (e.code ? 502 : 500), { error: e.status || e.code ? e.message : 'Something went wrong on the laptop. Try again.' }); }
    })).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is Budget it already running? Stop it, or set PORT to another number.` : 'Couldn’t start: ' + e.message); process.exit(1); })
      .listen(PORT, HOST, () => { console.log(`Budget it ${VERSION} running at http://${HOST}:${PORT}, time zone ${TIME_ZONE}`); if (/^(UTC|Etc\/(UTC|GMT)|GMT)$/.test(TIME_ZONE)) console.log('The time zone is UTC, so reminders come at the wrong hour. Set TZ (for example TZ=America/Toronto) and restart.'); });
  }
}
module.exports = { monthlyRecap, headsUp, morningNews, billReminders, OPS, applyOp, viewFor, syncAll, connectItem, removeItem, _db: () => db, zipWrite, zipRead, lock, unlock, isLocked, newerThan, myShareFrom, splitGroupsFrom, handle, restoreBackup, latestRelease, receiptsBackup };
