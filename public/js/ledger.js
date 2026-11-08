/*
 * Ledger: the date and money maths. No DOM, no storage, so it runs in the browser and in Node tests.
 * Money is summed in whole cents so totals never drift (0.1 + 0.2 problems).
 *
 * An entry looks like:
 * { id, type: 'income'|'expense', kind: 'core'|'side', name, amount,
 *   freq: 'once'|'daily'|'weekly'|'monthly', start: 'YYYY-MM-DD', end: null|'YYYY-MM-DD', cat, note }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ledger = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  /** m is 0-based (JavaScript style). */
  function iso(y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); }
  function parse(s) { var p = String(s).split('-'); return { y: +p[0], m: +p[1] - 1, d: +p[2] }; }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
  /** Whole days since 1970-01-01, using UTC so daylight saving never shifts a date. */
  function dayNumber(y, m, d) { return Math.round(Date.UTC(y, m, d) / 86400000); }
  function isoDayNumber(s) { var p = parse(s); return dayNumber(p.y, p.m, p.d); }
  function cents(amount) { return Math.round(Number(amount) * 100); }

  /** Day-of-month numbers (1..31) on which an entry happens in the given month. */
  function occurrences(e, y, m) {
    var s = parse(e.start);
    var n = daysInMonth(y, m);
    var startNum = dayNumber(s.y, s.m, s.d);
    var endNum = e.end ? isoDayNumber(e.end) : Infinity;
    var out = [];
    for (var d = 1; d <= n; d++) {
      var num = dayNumber(y, m, d);
      if (num < startNum || num > endNum) continue;
      var hit = false;
      if (e.freq === 'once') hit = num === startNum;
      else if (e.freq === 'daily') hit = true;
      else if (e.freq === 'weekly') hit = (num - startNum) % 7 === 0;
      else if (e.freq === 'monthly') hit = d === Math.min(s.d, n); // the 31st falls on the last day of shorter months
      if (hit) out.push(d);
    }
    return out;
  }

  /** { day: [entry, ...] } for one month. */
  function monthMap(entries, y, m) {
    var map = {};
    entries.forEach(function (e) {
      occurrences(e, y, m).forEach(function (d) { (map[d] = map[d] || []).push(e); });
    });
    return map;
  }

  /** Totals for one month, counted from the real days entries fall on. */
  function summary(entries, y, m) {
    var c = { income: 0, incomeCore: 0, incomeSide: 0, expense: 0, expenseCore: 0, expenseSide: 0 };
    var byCat = {};
    entries.forEach(function (e) {
      var times = occurrences(e, y, m).length;
      if (!times) return;
      var amt = cents(e.amount) * times;
      var side = e.kind === 'side';
      if (e.type === 'income') {
        c.income += amt;
        if (side) c.incomeSide += amt; else c.incomeCore += amt;
      } else {
        c.expense += amt;
        if (side) c.expenseSide += amt; else c.expenseCore += amt;
        var cat = e.cat || 'Other';
        byCat[cat] = (byCat[cat] || 0) + amt;
      }
    });
    var out = {};
    Object.keys(c).forEach(function (k) { out[k] = c[k] / 100; });
    out.net = (c.income - c.expense) / 100;
    out.byCategory = {};
    Object.keys(byCat).forEach(function (k) { out.byCategory[k] = byCat[k] / 100; });
    return out;
  }

  /** Categories sorted from biggest to smallest, each with its share of all expenses. */
  function categoryRows(byCategory) {
    var rows = Object.keys(byCategory)
      .map(function (k) { return { cat: k, amount: byCategory[k] }; })
      .filter(function (r) { return r.amount > 0; })
      .sort(function (a, b) { return b.amount - a.amount || a.cat.localeCompare(b.cat); });
    var total = rows.reduce(function (t, r) { return t + cents(r.amount); }, 0) / 100;
    rows.forEach(function (r) { r.share = total ? (r.amount / total) * 100 : 0; });
    return { rows: rows, total: total };
  }

  /** Income and expense totals for the items shown on one day. */
  function dayTotals(items) {
    var i = 0, x = 0;
    items.forEach(function (e) { if (e.type === 'income') i += cents(e.amount); else x += cents(e.amount); });
    return { income: i / 100, expense: x / 100, net: (i - x) / 100 };
  }

  return {
    iso: iso, parse: parse, daysInMonth: daysInMonth, occurrences: occurrences,
    monthMap: monthMap, summary: summary, categoryRows: categoryRows, dayTotals: dayTotals
  };
});
