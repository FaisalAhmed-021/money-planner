/*
 * Money Planner UI. Runs entirely in the browser. Every entry lives in this device's IndexedDB;
 * no function in this file sends personal data anywhere. (The page's Content-Security-Policy also
 * limits it to this site's own files and server.)
 */
(function () {
  'use strict';

  var DEFAULT_CATS = ['Housing', 'Food', 'Transport', 'Bills', 'Education', 'Health', 'Shopping', 'Savings & debt', 'Other'];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var BACKUP_REMINDER_DAYS = 14;

  var state = {
    entries: [],
    settings: { currency: '৳', weekStart: 6, cats: DEFAULT_CATS.slice() },
    lastBackup: null,
    view: 'home',
    y: 0, m: 0, sel: null,
    editingId: null,
    saved: true,
    installPrompt: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  /* ---------- formatting ---------- */
  function fmt(n) {
    var neg = n < 0, v = Math.abs(n);
    var whole = Math.round(v * 100) % 100 === 0;
    var s = v.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return (neg ? '−' : '') + state.settings.currency + s;
  }
  function compact(n) {
    var a = Math.abs(n), sign = n < 0 ? '−' : '+';
    var t = a >= 100000 ? (a / 100000).toFixed(1).replace(/\.0$/, '') + 'L' : a >= 10000 ? Math.round(a / 1000) + 'k' : a >= 1000 ? (a / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(a));
    return sign + t;
  }
  function pct(n) { return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'; }
  function fmtDate(s) {
    var p = Ledger.parse(s);
    return new Date(Date.UTC(p.y, p.m, p.d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function monthTitle() {
    return new Date(Date.UTC(state.y, state.m, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  function todayISO() {
    var d = new Date();
    return Ledger.iso(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function newId() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- categories ---------- */
  function catIndex(name) {
    var i = state.settings.cats.indexOf(name);
    return i < 0 ? 8 : i % 10;
  }
  function ensureCat(raw) {
    var t = raw.trim().replace(/\s+/g, ' ');
    var found = state.settings.cats.filter(function (c) { return c.toLowerCase() === t.toLowerCase(); })[0];
    if (found) return found;
    state.settings.cats.push(t);
    return t;
  }

  /* ---------- saving ---------- */
  function guard(promise) {
    return promise.catch(function () {
      state.saved = false;
      toast('Could not save to this browser. Download a backup soon.');
    });
  }
  function saveSettings() { return guard(Store.setMeta('settings', state.settings)); }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  /* ---------- dialogs ---------- */
  function ask(message, okLabel) {
    return new Promise(function (resolve) {
      var d = $('askDialog');
      $('askText').textContent = message;
      $('askOk').textContent = okLabel || 'OK';
      d.returnValue = '';
      d.addEventListener('close', function once() {
        d.removeEventListener('close', once);
        resolve(d.returnValue === 'ok');
      });
      d.showModal();
    });
  }
  function askPass(message) {
    return new Promise(function (resolve) {
      var d = $('passDialog');
      $('passText').textContent = message;
      $('passInput').value = '';
      d.returnValue = '';
      d.addEventListener('close', function once() {
        d.removeEventListener('close', once);
        var v = $('passInput').value;
        $('passInput').value = '';
        resolve(d.returnValue === 'ok' ? v : null);
      });
      d.showModal();
    });
  }

  /* ---------- views ---------- */
  function monthBar() {
    return '<div class="monthbar">' +
      '<button class="nav" type="button" data-act="prev" aria-label="Previous month">‹</button>' +
      '<h2 aria-live="polite">' + esc(monthTitle()) + '</h2>' +
      '<button class="nav" type="button" data-act="next" aria-label="Next month">›</button>' +
      '<button class="btn ghost small" type="button" data-act="today">Today</button></div>';
  }

  function freqText(e) {
    var from = fmtDate(e.start), until = e.end ? ' until ' + fmtDate(e.end) : '';
    if (e.freq === 'once') return 'Once on ' + from;
    var f = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }[e.freq];
    return f + ' from ' + from + until;
  }

  function itemRow(e) {
    var meta = freqText(e) + (e.type === 'expense' && e.cat ? ' · ' + esc(e.cat) : '') + (e.note ? ' · ' + esc(e.note) : '');
    return '<div class="item">' +
      '<div class="nm">' + esc(e.name) + '</div>' +
      '<div class="amt ' + (e.type === 'income' ? 'in' : '') + '">' + (e.type === 'income' ? '+' : '−') + fmt(e.amount) + '</div>' +
      '<div class="meta">' + meta + '</div>' +
      '<div class="acts">' +
        '<button class="link" type="button" data-act="edit" data-id="' + esc(e.id) + '">Edit</button>' +
        '<button class="link bad" type="button" data-act="del" data-id="' + esc(e.id) + '">Delete</button>' +
      '</div></div>';
  }

  function backupNote() {
    if (!state.entries.length) return '';
    var days = state.lastBackup ? Math.floor((Date.now() - new Date(state.lastBackup).getTime()) / 86400000) : null;
    if (days !== null && days < BACKUP_REMINDER_DAYS) return '';
    var text = days === null ? 'You have not downloaded a backup yet. Your data exists only on this device.' : 'Your last backup was ' + days + ' days ago.';
    return '<div class="note warn"><span>' + text + '</span><button class="btn small" type="button" data-act="tab" data-view="backup">Back up now</button></div>';
  }

  function renderHome() {
    var s = Ledger.summary(state.entries, state.y, state.m);
    var html = monthBar();
    if (!state.entries.length) {
      html += '<div class="panel start"><h2>Start with what you earn and spend</h2>' +
        '<p>Add your income and expenses once, daily, weekly or monthly. The calendar, totals and chart fill in by themselves, and everything stays on this device.</p>' +
        '<div class="actions"><button class="btn" type="button" data-act="add-income">Add income</button>' +
        '<button class="btn ghost" type="button" data-act="add-expense">Add expense</button>' +
        '<button class="btn ghost" type="button" data-act="example">Try example data</button></div></div>';
    }
    var examples = state.entries.some(function (e) { return e.example; });
    if (examples) {
      html += '<div class="note"><span>Example data is loaded so you can see how it works.</span><button class="btn small" type="button" data-act="clear-examples">Remove examples</button></div>';
    }
    html += backupNote();

    var net = s.net;
    html += '<div class="grid2"><div class="panel" aria-live="polite">' +
      '<div class="stat"><h3>Income this month</h3><div class="big">' + fmt(s.income) + '</div>' +
        '<div class="split"><span>Core <b>' + fmt(s.incomeCore) + '</b></span><span>Side <b>' + fmt(s.incomeSide) + '</b></span></div></div>' +
      '<div class="stat"><h3>Expenses this month</h3><div class="big">' + fmt(s.expense) + '</div>' +
        '<div class="split"><span>Core <b>' + fmt(s.expenseCore) + '</b></span><span>Side <b>' + fmt(s.expenseSide) + '</b></span></div></div>' +
      '<div class="stat"><h3>Left over</h3><div class="big ' + (net < 0 ? 'neg' : 'pos') + '">' + fmt(net) + '</div>' +
        '<div class="split"><span>' + (s.income > 0
          ? (net >= 0 ? 'You keep <b>' + pct(net / s.income * 100) + '</b> of your income' : 'You spend <b>' + pct(Math.abs(net) / s.income * 100) + '</b> more than you earn')
          : 'Add income to see your savings rate') + '</span></div></div>' +
      '</div><div class="panel"><h2>Where your expenses go</h2><div id="chart">' + chartHtml(s) + '</div></div></div>';
    return html;
  }

  function chartHtml(s) {
    var cr = Ledger.categoryRows(s.byCategory), rows = cr.rows, total = cr.total;
    if (!rows.length) return '<div class="empty">No expenses in ' + esc(monthTitle()) + '.</div>';
    var R = 68, C = 2 * Math.PI * R, offset = 0;
    var slices = rows.map(function (r, i) {
      var len = r.amount / total * C;
      var gap = rows.length > 1 ? Math.min(1.5, len * 0.3) : 0;
      var dash = Math.max(len - gap, 0.01);
      var el = '<circle class="slice s' + catIndex(r.cat) + '" data-i="' + i + '" cx="90" cy="90" r="' + R + '" stroke-dasharray="' +
        dash.toFixed(3) + ' ' + (C - dash).toFixed(3) + '" stroke-dashoffset="' + (-offset).toFixed(3) + '"></circle>';
      offset += len;
      return el;
    }).join('');
    var legend = rows.map(function (r, i) {
      var tag = '';
      if (rows.length > 1 && i === 0) tag = '<span class="tag hi">Most</span>';
      if (rows.length > 1 && i === rows.length - 1) tag = '<span class="tag lo">Least</span>';
      return '<li tabindex="0" data-i="' + i + '"><span class="sw c' + catIndex(r.cat) + '"></span><span class="nm">' + esc(r.cat) + tag + '</span>' +
        '<span class="pc">' + pct(r.share) + '</span><span class="am">' + fmt(r.amount) + '</span></li>';
    }).join('');
    var verdict = rows.length > 1
      ? '<p class="verdict"><b>' + esc(rows[0].cat) + '</b> takes the biggest share at ' + pct(rows[0].share) + '. <b>' + esc(rows[rows.length - 1].cat) + '</b> is the smallest at ' + pct(rows[rows.length - 1].share) + '.</p>'
      : '<p class="verdict">All expenses this month are in <b>' + esc(rows[0].cat) + '</b>.</p>';
    return '<div class="chart-body"><div class="donut" id="donut"><svg viewBox="0 0 180 180" role="img" aria-label="Expenses by category">' +
      '<g transform="rotate(-90 90 90)">' + slices + '</g>' +
      '<text id="cLabel" class="ctr-label" x="90" y="82" text-anchor="middle"></text>' +
      '<text id="cValue" class="ctr-value" x="90" y="102" text-anchor="middle"></text></svg></div>' +
      '<ul class="legend">' + legend + '</ul></div>' + verdict;
  }

  function bindChart(s) {
    var host = $('chart');
    if (!host || !$('donut')) return;
    var cr = Ledger.categoryRows(s.byCategory), rows = cr.rows, total = cr.total;
    function setCenter(i) {
      $('donut').classList.toggle('has-active', i !== null);
      Array.prototype.forEach.call(host.querySelectorAll('[data-i]'), function (n) {
        n.classList.toggle('on', i !== null && Number(n.getAttribute('data-i')) === i);
      });
      $('cLabel').textContent = i === null ? 'Total this month' : rows[i].cat;
      $('cValue').textContent = i === null ? fmt(total) : pct(rows[i].share);
    }
    setCenter(null);
    Array.prototype.forEach.call(host.querySelectorAll('[data-i]'), function (n) {
      var i = Number(n.getAttribute('data-i'));
      n.addEventListener('mouseenter', function () { setCenter(i); });
      n.addEventListener('mouseleave', function () { setCenter(null); });
      n.addEventListener('focus', function () { setCenter(i); });
      n.addEventListener('blur', function () { setCenter(null); });
      n.addEventListener('click', function () { setCenter(i); });
    });
  }

  function renderCalendar() {
    var map = Ledger.monthMap(state.entries, state.y, state.m);
    var n = Ledger.daysInMonth(state.y, state.m);
    var ws = state.settings.weekStart;
    var first = new Date(Date.UTC(state.y, state.m, 1)).getUTCDay();
    var lead = (first - ws + 7) % 7;
    var today = todayISO();
    var html = monthBar() + '<div class="panel"><div class="cal" role="group" aria-label="' + esc(monthTitle()) + '">';
    for (var w = 0; w < 7; w++) html += '<div class="wd">' + DAY_NAMES[(ws + w) % 7] + '</div>';
    for (var b = 0; b < lead; b++) html += '<div class="day blank" aria-hidden="true"></div>';
    for (var d = 1; d <= n; d++) {
      var items = map[d] || [];
      var t = Ledger.dayTotals(items);
      var cls = 'day' + (Ledger.iso(state.y, state.m, d) === today ? ' today' : '');
      var label = d + ' ' + monthTitle() + (items.length ? ', income ' + fmt(t.income) + ', expenses ' + fmt(t.expense) : ', nothing recorded');
      html += '<button type="button" class="' + cls + '" data-act="pick-day" data-d="' + d + '" aria-pressed="' + (state.sel === d) + '" aria-label="' + esc(label) + '">' +
        '<span class="n">' + d + '</span>' +
        '<span class="dots">' + (t.income > 0 ? '<i class="di"></i>' : '') + (t.expense > 0 ? '<i class="de"></i>' : '') + '</span>' +
        '<span class="net">' + (items.length ? compact(t.net) : '') + '</span></button>';
    }
    html += '</div></div>';

    if (state.sel) {
      var list = map[state.sel] || [];
      var dt = Ledger.dayTotals(list);
      var date = Ledger.iso(state.y, state.m, state.sel);
      html += '<div class="panel"><div class="daybar"><div><h2>' + esc(fmtDate(date)) + '</h2>' +
        '<p class="muted">' + (list.length ? 'In ' + fmt(dt.income) + ' · Out ' + fmt(dt.expense) : 'Nothing recorded for this day.') + '</p></div>' +
        '<button class="btn small" type="button" data-act="add" data-date="' + date + '">Add on this day</button></div>' +
        list.map(itemRow).join('') + '</div>';
    } else {
      html += '<p class="muted">Select a day to see what happens on it.</p>';
    }
    return html;
  }

  function renderEntries() {
    var groups = [
      { type: 'income', kind: 'core', title: 'Core income' }, { type: 'income', kind: 'side', title: 'Side income' },
      { type: 'expense', kind: 'core', title: 'Core expenses' }, { type: 'expense', kind: 'side', title: 'Side expenses' }
    ];
    var html = '<div class="daybar"><h2>All entries</h2><button class="btn small" type="button" data-act="add">Add entry</button></div>';
    if (!state.entries.length) {
      return html + '<div class="panel start"><p>No entries yet. Add your first income or expense.</p>' +
        '<div class="actions"><button class="btn" type="button" data-act="add-income">Add income</button><button class="btn ghost" type="button" data-act="add-expense">Add expense</button></div></div>';
    }
    var sorted = state.entries.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    var cols = ['income', 'expense'].map(function (type) {
      var inner = groups.filter(function (g) { return g.type === type; }).map(function (g) {
        var items = sorted.filter(function (e) { return e.type === g.type && e.kind === g.kind; });
        var sum = Ledger.summary(items, state.y, state.m);
        var amt = type === 'income' ? sum.income : sum.expense;
        return '<div class="ghead"><h3>' + g.title + '</h3><span class="sub">' + fmt(amt) + ' in ' + esc(monthTitle()) + '</span></div>' +
          (items.length ? items.map(itemRow).join('') : '<div class="none">Nothing here yet.</div>');
      }).join('');
      return '<div class="panel">' + inner + '</div>';
    });
    return html + '<div class="grid2 even">' + cols.join('') + '</div>';
  }

  function canShareFiles() {
    try {
      return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File(['x'], 'x.json', { type: 'application/json' })] }));
    } catch (e) { return false; }
  }

  function renderBackup() {
    var last = state.lastBackup ? new Date(state.lastBackup).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
    var cur = state.settings.currency;
    var ws = state.settings.weekStart;
    return '<h2>Backup and settings</h2>' +
      '<div class="grid2 even">' +
      '<div class="panel stack"><h3>Save a backup file</h3>' +
        '<p>' + state.entries.length + ' entries on this device. Last backup: <b>' + esc(last) + '</b>.</p>' +
        '<label>Passphrase (optional, encrypts the file)<input id="bk-pass" type="password" autocomplete="new-password"></label>' +
        '<label>Repeat passphrase<input id="bk-pass2" type="password" autocomplete="new-password"></label>' +
        '<p>Leave both empty for a plain file you can open in any text editor. With a passphrase the file is locked, and nobody can open it without the passphrase, including you.</p>' +
        '<div class="actions"><button class="btn" type="button" data-act="export">Download backup</button>' +
        (canShareFiles() ? '<button class="btn ghost" type="button" data-act="share">Share or save to Files</button>' : '') + '</div></div>' +
      '<div class="panel stack"><h3>Restore from a backup file</h3>' +
        '<p>Choose a backup made by this app. It replaces everything currently on this device, and you are asked to confirm first.</p>' +
        '<label>Backup file<input id="restore-file" type="file" accept=".json,application/json"></label></div>' +
      '<div class="panel stack"><h3>Keep your data safe on this device</h3>' +
        '<p><span class="status" id="persist-status">Checking…</span></p>' +
        '<p>Browsers can clear website data when the phone is low on space or the site is unused for a long time. Install the app and keep regular backups.</p>' +
        '<div class="actions"><button class="btn ghost" type="button" data-act="persist">Ask the browser to keep my data</button>' +
        (state.installPrompt ? '<button class="btn" type="button" data-act="install">Install app</button>' : '') + '</div>' +
        '<p class="muted">On iPhone: tap Share, then Add to Home Screen. On Android or desktop Chrome: use the install option in the browser menu.</p></div>' +
      '<div class="panel stack"><h3>Settings</h3>' +
        '<div class="row2"><label>Currency symbol<input id="set-cur" type="text" maxlength="4" value="' + esc(cur) + '"></label>' +
        '<label>Week starts on<select id="set-ws"><option value="6"' + (ws === 6 ? ' selected' : '') + '>Saturday</option><option value="0"' + (ws === 0 ? ' selected' : '') + '>Sunday</option><option value="1"' + (ws === 1 ? ' selected' : '') + '>Monday</option></select></label></div>' +
        '<h3>Danger zone</h3><p>Deletes every entry from this device. Download a backup first if you may need it.</p>' +
        '<div class="actions"><button class="btn danger" type="button" data-act="delete-all">Delete all data</button></div></div>' +
      '</div>' +
      (state.saved ? '' : '<div class="note warn">This browser could not save your data. Download a backup now.</div>');
  }

  function render() {
    var v = state.view;
    $('view').innerHTML = v === 'home' ? renderHome() : v === 'calendar' ? renderCalendar() : v === 'entries' ? renderEntries() : renderBackup();
    ['home', 'calendar', 'entries', 'backup'].forEach(function (name) {
      var b = $('tab-' + name);
      if (name === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('fab').hidden = v === 'backup';
    if (v === 'home') bindChart(Ledger.summary(state.entries, state.y, state.m));
    if (v === 'backup') {
      if (navigator.storage && navigator.storage.persisted) {
        navigator.storage.persisted().then(function (p) {
          var el = $('persist-status');
          if (!el) return;
          el.textContent = p ? 'Protected: the browser will keep your data' : 'Not protected: the browser may clear it when space is low';
          el.className = 'status ' + (p ? 'ok' : 'no');
        });
      } else {
        $('persist-status').textContent = 'This browser does not report storage protection';
      }
    }
    document.title = 'Monthly Money Planner';
  }

  function go(view) {
    state.view = view;
    if (location.hash !== '#' + view) { history.replaceState(null, '', '#' + view); }
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- add / edit entry ---------- */
  function openEntry(opts) {
    opts = opts || {};
    var e = opts.entry || null;
    state.editingId = e ? e.id : null;
    $('entryTitle').textContent = e ? 'Edit entry' : 'Add an entry';
    var type = e ? e.type : (opts.type || 'expense');
    $('f-type-income').checked = type === 'income';
    $('f-type-expense').checked = type === 'expense';
    $('f-name').value = e ? e.name : '';
    $('f-amount').value = e ? e.amount : '';
    $('f-freq').value = e ? e.freq : 'monthly';
    $('f-start').value = e ? e.start : (opts.date || (state.sel ? Ledger.iso(state.y, state.m, state.sel) : todayISO()));
    $('f-end').value = e && e.end ? e.end : '';
    $('f-kind').value = e ? e.kind : 'core';
    $('f-cat').value = e && e.cat ? e.cat : '';
    $('f-note').value = e ? e.note || '' : '';
    $('f-error').hidden = true;
    syncEntryForm();
    $('entryDialog').showModal();
    $('f-name').focus();
  }

  function syncEntryForm() {
    var isExpense = $('f-type-expense').checked;
    var freq = $('f-freq').value;
    $('f-cat-wrap').hidden = !isExpense;
    $('f-end-wrap').hidden = freq === 'once';
    $('f-start-label').textContent = freq === 'once' ? 'Date' : 'Starts on';
    $('f-kind').options[0].textContent = 'Core ' + (isExpense ? 'expense' : 'income');
    $('f-kind').options[1].textContent = 'Side ' + (isExpense ? 'expense' : 'income');
    $('catList').innerHTML = state.settings.cats.map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('');
  }

  function formError(msg) {
    var el = $('f-error');
    el.textContent = msg;
    el.hidden = false;
  }

  function submitEntry(ev) {
    ev.preventDefault();
    var type = $('f-type-income').checked ? 'income' : 'expense';
    var name = $('f-name').value.trim();
    var amount = parseFloat($('f-amount').value);
    var freq = $('f-freq').value;
    var start = $('f-start').value;
    var end = freq === 'once' ? '' : $('f-end').value;
    var cat = $('f-cat').value.trim();
    if (!name) return formError('Enter a name.');
    if (!isFinite(amount) || amount < 0) return formError('Enter an amount of 0 or more.');
    if (!start) return formError('Choose a date.');
    if (end && end < start) return formError('The end date is before the start date.');
    if (type === 'expense' && !cat) return formError('Enter a category.');

    var entry = {
      id: state.editingId || newId(), type: type, kind: $('f-kind').value, name: name,
      amount: Math.round(amount * 100) / 100, freq: freq, start: start, end: end || null,
      cat: type === 'expense' ? ensureCat(cat) : '', note: $('f-note').value.trim()
    };
    var old = state.entries.filter(function (x) { return x.id === entry.id; })[0];
    if (old && old.example) entry.example = false;
    var idx = state.entries.findIndex(function (x) { return x.id === entry.id; });
    if (idx >= 0) state.entries[idx] = entry; else state.entries.push(entry);
    guard(Store.putEntry(entry));
    saveSettings();

    // Jump to the month the entry starts in if the current month would not show it.
    var p = Ledger.parse(start);
    if (Ledger.occurrences(entry, state.y, state.m).length === 0 && (p.y !== state.y || p.m !== state.m)) {
      state.y = p.y; state.m = p.m; state.sel = null;
    }
    $('entryDialog').close();
    render();
    toast('Saved');
  }

  /* ---------- backup and restore ---------- */
  function stamp() {
    var d = new Date();
    return Ledger.iso(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function makeBackupFile() {
    var pass = $('bk-pass') ? $('bk-pass').value : '';
    var pass2 = $('bk-pass2') ? $('bk-pass2').value : '';
    if (pass !== pass2) { toast('The two passphrases do not match.'); return Promise.resolve(null); }
    var obj = Backup.build({ entries: state.entries, settings: state.settings });
    var done = pass ? Backup.encrypt(obj, pass) : Promise.resolve(obj);
    return done.then(function (payload) {
      return new File([JSON.stringify(payload, null, 2)], 'money-planner-backup-' + stamp() + (pass ? '-locked' : '') + '.json', { type: 'application/json' });
    }, function (err) { toast(err.message); return null; });
  }

  function markBackedUp() {
    state.lastBackup = new Date().toISOString();
    guard(Store.setMeta('lastBackup', state.lastBackup));
    render();
  }

  function doExport() {
    makeBackupFile().then(function (file) {
      if (!file) return;
      var url = URL.createObjectURL(file);
      var a = document.createElement('a');
      a.href = url; a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      markBackedUp();
      toast('Backup downloaded');
    });
  }

  function doShare() {
    makeBackupFile().then(function (file) {
      if (!file) return;
      navigator.share({ files: [file], title: 'Money Planner backup' }).then(function () { markBackedUp(); }, function () { /* cancelled */ });
    });
  }

  function doRestore(file) {
    file.text().then(function (text) {
      var obj;
      try { obj = JSON.parse(text); } catch (e) { toast('That file is not a backup.'); return null; }
      if (obj && obj.encrypted) {
        return askPass('This backup is locked. Enter its passphrase.').then(function (pass) {
          if (pass === null) return null;
          return Backup.decrypt(obj, pass).catch(function (err) { toast(err.message); return null; });
        });
      }
      return obj;
    }).then(function (obj) {
      if (!obj) return;
      var v = Backup.validate(obj);
      if (!v.ok) { toast(v.error); return; }
      return ask('Replace the ' + state.entries.length + ' entries on this device with the ' + v.entries.length + ' entries in this backup?', 'Replace').then(function (yes) {
        if (!yes) return;
        v.entries.forEach(function (e) { if (e.cat) { var c = v.settings.cats; if (c.indexOf(e.cat) < 0) c.push(e.cat); } });
        if (!v.settings.cats.length) v.settings.cats = DEFAULT_CATS.slice();
        return Store.replaceAll(v.entries, v.settings).then(function () {
          state.entries = v.entries; state.settings = v.settings; state.sel = null;
          render();
          toast('Backup restored');
        }, function () { toast('Could not save the restored data.'); });
      });
    }).then(function () { var f = $('restore-file'); if (f) f.value = ''; });
  }

  /* ---------- example data ---------- */
  function loadExample() {
    var y = state.y, m = state.m;
    function at(d) { return Ledger.iso(y, m, Math.min(d, Ledger.daysInMonth(y, m))); }
    var rows = [
      ['income', 'core', 'Salary', 45000, 'monthly', 1, ''],
      ['income', 'side', 'Freelance design', 1500, 'weekly', 3, ''],
      ['income', 'side', 'Tuition (2 students)', 6000, 'monthly', 10, ''],
      ['expense', 'core', 'House rent', 12000, 'monthly', 5, 'Housing'],
      ['expense', 'core', 'Groceries', 1400, 'weekly', 2, 'Food'],
      ['expense', 'core', 'Bus and rickshaw', 150, 'daily', 1, 'Transport'],
      ['expense', 'core', 'Electricity, gas, internet', 3200, 'monthly', 15, 'Bills'],
      ['expense', 'core', 'Loan instalment', 4000, 'monthly', 20, 'Savings & debt'],
      ['expense', 'side', 'Eating out', 700, 'weekly', 6, 'Food'],
      ['expense', 'side', 'Online shopping', 2500, 'once', 12, 'Shopping'],
      ['expense', 'side', 'Pharmacy', 800, 'monthly', 18, 'Health']
    ];
    rows.forEach(function (r) {
      var e = { id: newId(), type: r[0], kind: r[1], name: r[2], amount: r[3], freq: r[4], start: at(r[5]), end: null, cat: r[6], note: '', example: true };
      state.entries.push(e);
      guard(Store.putEntry(e));
    });
    render();
  }

  /* ---------- events ---------- */
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');
    var id = t.getAttribute('data-id');
    if (act === 'tab') { go(t.getAttribute('data-view')); return; }
    if (act === 'prev' || act === 'next') {
      state.m += act === 'next' ? 1 : -1;
      if (state.m < 0) { state.m = 11; state.y--; } else if (state.m > 11) { state.m = 0; state.y++; }
      state.sel = null; render(); return;
    }
    if (act === 'today') {
      var d = new Date(); state.y = d.getFullYear(); state.m = d.getMonth(); state.sel = state.view === 'calendar' ? d.getDate() : null; render(); return;
    }
    if (act === 'pick-day') { var n = Number(t.getAttribute('data-d')); state.sel = state.sel === n ? null : n; render(); return; }
    if (act === 'add') { openEntry({ date: t.getAttribute('data-date') || undefined }); return; }
    if (act === 'add-income') { openEntry({ type: 'income' }); return; }
    if (act === 'add-expense') { openEntry({ type: 'expense' }); return; }
    if (act === 'edit') { openEntry({ entry: state.entries.filter(function (e) { return e.id === id; })[0] }); return; }
    if (act === 'del') {
      var item = state.entries.filter(function (e) { return e.id === id; })[0];
      if (!item) return;
      ask('Delete "' + item.name + '"' + (item.freq !== 'once' ? ' and every repeat of it' : '') + '?', 'Delete').then(function (yes) {
        if (!yes) return;
        state.entries = state.entries.filter(function (e) { return e.id !== id; });
        guard(Store.deleteEntry(id));
        render(); toast('Deleted');
      });
      return;
    }
    if (act === 'example') { loadExample(); return; }
    if (act === 'clear-examples') {
      var gone = state.entries.filter(function (e) { return e.example; });
      state.entries = state.entries.filter(function (e) { return !e.example; });
      gone.forEach(function (e) { guard(Store.deleteEntry(e.id)); });
      render(); return;
    }
    if (act === 'export') { doExport(); return; }
    if (act === 'share') { doShare(); return; }
    if (act === 'persist') {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().then(function (ok) { toast(ok ? 'The browser will keep your data.' : 'The browser declined. Keep backups.'); render(); });
      } else toast('This browser does not support it.');
      return;
    }
    if (act === 'install' && state.installPrompt) {
      state.installPrompt.prompt();
      state.installPrompt.userChoice.then(function () { state.installPrompt = null; render(); });
      return;
    }
    if (act === 'delete-all') {
      ask('Delete all ' + state.entries.length + ' entries from this device? This cannot be undone.', 'Delete everything').then(function (yes) {
        if (!yes) return;
        Store.wipe().then(function () {
          state.entries = []; state.lastBackup = null; state.settings = { currency: '৳', weekStart: 6, cats: DEFAULT_CATS.slice() };
          return Store.setMeta('settings', state.settings);
        }).then(function () { render(); toast('All data deleted'); }, function () { toast('Could not delete.'); });
      });
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'restore-file' && t.files && t.files[0]) doRestore(t.files[0]);
    if (t.id === 'set-cur') { state.settings.currency = t.value.trim() || '৳'; saveSettings(); toast('Saved'); }
    if (t.id === 'set-ws') { state.settings.weekStart = Number(t.value); saveSettings(); toast('Saved'); }
    if (t.id === 'f-freq' || t.name === 'type') syncEntryForm();
  });

  $('entryForm').addEventListener('submit', submitEntry);
  $('f-cancel').addEventListener('click', function () { $('entryDialog').close(); });
  window.addEventListener('hashchange', function () {
    var v = location.hash.slice(1);
    if (['home', 'calendar', 'entries', 'backup'].indexOf(v) >= 0 && v !== state.view) { state.view = v; render(); }
  });
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); state.installPrompt = e; if (state.view === 'backup') render(); });

  /* ---------- start ---------- */
  function start() {
    var now = new Date();
    state.y = now.getFullYear(); state.m = now.getMonth();
    var h = location.hash.slice(1);
    if (['home', 'calendar', 'entries', 'backup'].indexOf(h) >= 0) state.view = h;

    Store.open().then(function () { return Store.loadAll(); }).then(function (data) {
      state.entries = data.entries || [];
      if (data.meta.settings) {
        var s = data.meta.settings;
        state.settings = {
          currency: s.currency || '৳',
          weekStart: [0, 1, 6].indexOf(s.weekStart) >= 0 ? s.weekStart : 6,
          cats: Array.isArray(s.cats) && s.cats.length ? s.cats : DEFAULT_CATS.slice()
        };
      }
      state.entries.forEach(function (e) {
        if (e.cat && state.settings.cats.indexOf(e.cat) < 0) state.settings.cats.push(e.cat);
      });
      state.lastBackup = data.meta.lastBackup || null;
      render();
    }, function () {
      state.saved = false;
      render();
      toast('This browser cannot store data (private mode?). Nothing will be saved.');
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* the app still works online */ });
    }
  }

  start();
})();
