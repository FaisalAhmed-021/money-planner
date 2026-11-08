// Run with: node --test tests/js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Ledger = require('../../public/js/ledger.js');
const Backup = require('../../public/js/backup.js');

const e = (o) => ({ type: 'expense', kind: 'core', name: 'x', amount: 100, freq: 'monthly', start: '2026-01-01', end: null, cat: 'Food', ...o });

test('daily entries fall on every day of the month', () => {
  assert.equal(Ledger.occurrences(e({ freq: 'daily' }), 2026, 10).length, 30); // November
  assert.equal(Ledger.occurrences(e({ freq: 'daily' }), 2028, 1).length, 29);  // Feb 2028 is a leap month
});

test('weekly entries repeat every 7 days, giving 4 or 5 hits', () => {
  // 2026-11-02 is a Monday: Mondays in Nov 2026 are 2, 9, 16, 23, 30
  assert.deepEqual(Ledger.occurrences(e({ freq: 'weekly', start: '2026-11-02' }), 2026, 10), [2, 9, 16, 23, 30]);
  assert.deepEqual(Ledger.occurrences(e({ freq: 'weekly', start: '2026-11-02' }), 2026, 11), [7, 14, 21, 28]);
});

test('monthly entry on the 31st lands on the last day of shorter months', () => {
  const m = e({ freq: 'monthly', start: '2026-01-31' });
  assert.deepEqual(Ledger.occurrences(m, 2026, 1), [28]); // February
  assert.deepEqual(Ledger.occurrences(m, 2026, 3), [30]); // April
  assert.deepEqual(Ledger.occurrences(m, 2026, 0), [31]); // January
});

test('entries never appear before their start or after their end', () => {
  const m = e({ freq: 'monthly', start: '2026-05-10', end: '2026-07-10' });
  assert.deepEqual(Ledger.occurrences(m, 2026, 3), []);   // April, before start
  assert.deepEqual(Ledger.occurrences(m, 2026, 4), [10]);
  assert.deepEqual(Ledger.occurrences(m, 2026, 6), [10]); // July, on the end date
  assert.deepEqual(Ledger.occurrences(m, 2026, 7), []);   // August, after end
});

test('one-off entries appear once, only in their own month', () => {
  const o = e({ freq: 'once', start: '2026-11-12' });
  assert.deepEqual(Ledger.occurrences(o, 2026, 10), [12]);
  assert.deepEqual(Ledger.occurrences(o, 2026, 11), []);
});

test('dates are the same across a daylight-saving change', () => {
  const w = e({ freq: 'weekly', start: '2026-03-01' });
  assert.deepEqual(Ledger.occurrences(w, 2026, 2), [1, 8, 15, 22, 29]);
});

test('summary adds up core, side and categories exactly', () => {
  const entries = [
    e({ type: 'income', name: 'Salary', amount: 45000, freq: 'monthly', start: '2026-11-01', cat: '' }),
    e({ type: 'income', kind: 'side', amount: 1500, freq: 'weekly', start: '2026-11-03', cat: '' }), // 3,10,17,24 = 4 times
    e({ amount: 12000, freq: 'monthly', start: '2026-11-05', cat: 'Housing' }),
    e({ amount: 150, freq: 'daily', start: '2026-11-01', cat: 'Transport' }),                           // 30 times = 4500
    e({ kind: 'side', amount: 0.1, freq: 'daily', start: '2026-11-01', cat: 'Food' }),                  // 30 x 0.10 = 3.00 exactly
    e({ kind: 'side', amount: 0.2, freq: 'once', start: '2026-11-02', cat: 'Food' })
  ];
  const s = Ledger.summary(entries, 2026, 10);
  assert.equal(s.incomeCore, 45000);
  assert.equal(s.incomeSide, 6000);
  assert.equal(s.income, 51000);
  assert.equal(s.expenseCore, 16500);
  assert.equal(s.expenseSide, 3.2);
  assert.equal(s.expense, 16503.2);
  assert.equal(s.net, 51000 - 16503.2);
  assert.deepEqual(s.byCategory, { Housing: 12000, Transport: 4500, Food: 3.2 });
});

test('category rows are sorted biggest first and shares add to 100', () => {
  const { rows, total } = Ledger.categoryRows({ Food: 300, Housing: 600, Bills: 100 });
  assert.deepEqual(rows.map((r) => r.cat), ['Housing', 'Food', 'Bills']);
  assert.equal(total, 1000);
  assert.equal(rows[0].share, 60);
  assert.ok(Math.abs(rows.reduce((t, r) => t + r.share, 0) - 100) < 1e-9);
});

test('an empty month gives zero totals and no chart rows', () => {
  const s = Ledger.summary([], 2026, 10);
  assert.equal(s.income, 0); assert.equal(s.expense, 0); assert.equal(s.net, 0);
  assert.deepEqual(Ledger.categoryRows(s.byCategory).rows, []);
});

const sample = () => ({
  settings: { currency: '৳', weekStart: 6, cats: ['Food'] },
  entries: [e({ id: 'a1', name: 'Lunch', amount: 120.5, freq: 'daily', start: '2026-11-01' })]
});

test('a plain backup validates and keeps the data', () => {
  const v = Backup.validate(JSON.parse(JSON.stringify(Backup.build(sample()))));
  assert.equal(v.ok, true);
  assert.equal(v.entries[0].amount, 120.5);
  assert.equal(v.settings.currency, '৳');
});

test('an encrypted backup opens with the right passphrase only', async () => {
  const env = await Backup.encrypt(Backup.build(sample()), 'correct horse');
  assert.equal(env.encrypted, true);
  assert.ok(!JSON.stringify(env).includes('Lunch'), 'entry names must not appear in the encrypted file');
  const back = await Backup.decrypt(JSON.parse(JSON.stringify(env)), 'correct horse');
  assert.equal(Backup.validate(back).ok, true);
  await assert.rejects(() => Backup.decrypt(env, 'wrong passphrase'), /Wrong passphrase/);
});

test('invalid or foreign files are rejected', () => {
  assert.equal(Backup.validate({ app: 'something-else', entries: [] }).ok, false);
  assert.equal(Backup.validate(null).ok, false);
  const bad = Backup.build(sample());
  bad.entries[0].amount = -5;
  assert.equal(Backup.validate(bad).ok, false);
  const bad2 = Backup.build(sample());
  bad2.entries[0].start = 'yesterday';
  assert.equal(Backup.validate(bad2).ok, false);
  const newer = Backup.build(sample());
  newer.version = 99;
  assert.equal(Backup.validate(newer).ok, false);
});

test('validation trims oversized text and fixes unknown groups', () => {
  const b = Backup.build(sample());
  b.entries[0].name = 'n'.repeat(500);
  b.entries[0].kind = 'weird';
  const v = Backup.validate(b);
  assert.equal(v.entries[0].name.length, 80);
  assert.equal(v.entries[0].kind, 'core');
});
