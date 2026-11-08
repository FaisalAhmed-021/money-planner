<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>Monthly Money Planner</title>
    <meta name="description" content="Track income and expenses on a calendar. Your data stays on your device.">
    <meta name="color-scheme" content="dark">
    <meta name="theme-color" content="#05070D">

    {{-- Browser-enforced: the page may only load its own files and may only talk to its own server. --}}
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'self'; form-action 'none'; object-src 'none'">

    <link rel="manifest" href="{{ asset('manifest.webmanifest') }}">
    <link rel="icon" type="image/png" sizes="192x192" href="{{ asset('icons/icon-192.png') }}">
    <link rel="apple-touch-icon" href="{{ asset('icons/icon-192.png') }}">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="Money Planner">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">

    <link rel="stylesheet" href="{{ asset('css/app.css') }}">
</head>
<body>
    <header class="top">
        <div class="brand">
            <img src="{{ asset('icons/icon-192.png') }}" alt="" width="32" height="32">
            <span>Money Planner</span>
        </div>
        <nav class="tabs" aria-label="Main">
            <button type="button" data-act="tab" data-view="home" id="tab-home">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9h-9V3z"/><path d="M15 2.5a8 8 0 0 1 6.5 6.5H15V2.5z"/></svg>
                <span>Summary</span>
            </button>
            <button type="button" data-act="tab" data-view="calendar" id="tab-calendar">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
                <span>Calendar</span>
            </button>
            <button type="button" data-act="tab" data-view="entries" id="tab-entries">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
                <span>Entries</span>
            </button>
            <button type="button" data-act="tab" data-view="backup" id="tab-backup">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>
                <span>Backup</span>
            </button>
        </nav>
    </header>

    <main id="view" tabindex="-1"><p class="loading">Loading your data…</p></main>

    <button type="button" class="fab" id="fab" data-act="add" aria-label="Add an entry">+</button>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>

    {{-- Add / edit entry --}}
    <dialog id="entryDialog" aria-labelledby="entryTitle">
        <form id="entryForm" autocomplete="off">
            <h2 id="entryTitle">Add an entry</h2>
            <div class="seg" role="radiogroup" aria-label="Type">
                <label><input type="radio" name="type" value="income" id="f-type-income"><span>Income</span></label>
                <label><input type="radio" name="type" value="expense" id="f-type-expense" checked><span>Expense</span></label>
            </div>
            <label class="full">Name
                <input id="f-name" type="text" required maxlength="80" placeholder="e.g. Salary, Rent, Lunch">
            </label>
            <label>Amount
                <input id="f-amount" type="number" inputmode="decimal" min="0" step="any" required placeholder="0">
            </label>
            <label>How often
                <select id="f-freq">
                    <option value="monthly">Every month</option>
                    <option value="weekly">Every week</option>
                    <option value="daily">Every day</option>
                    <option value="once">Just once</option>
                </select>
            </label>
            <label>
                <span id="f-start-label">Starts on</span>
                <input id="f-start" type="date" required>
            </label>
            <label id="f-end-wrap">Ends on (optional)
                <input id="f-end" type="date">
            </label>
            <label>Group
                <select id="f-kind">
                    <option value="core">Core</option>
                    <option value="side">Side</option>
                </select>
            </label>
            <label id="f-cat-wrap">Category
                <input id="f-cat" type="text" list="catList" maxlength="40" placeholder="Pick or type a new one">
            </label>
            <datalist id="catList"></datalist>
            <label class="full">Note (optional)
                <input id="f-note" type="text" maxlength="200">
            </label>
            <p class="form-error" id="f-error" role="alert" hidden></p>
            <div class="actions full">
                <button type="submit" class="btn" id="f-save">Save</button>
                <button type="button" class="btn ghost" id="f-cancel">Cancel</button>
            </div>
        </form>
    </dialog>

    {{-- Yes / no question --}}
    <dialog id="askDialog" aria-labelledby="askText">
        <form method="dialog">
            <p id="askText"></p>
            <div class="actions">
                <button type="submit" value="ok" class="btn" id="askOk">OK</button>
                <button type="submit" value="cancel" class="btn ghost">Cancel</button>
            </div>
        </form>
    </dialog>

    {{-- Passphrase question --}}
    <dialog id="passDialog" aria-labelledby="passText">
        <form method="dialog" id="passForm">
            <p id="passText"></p>
            <label class="full">Passphrase
                <input id="passInput" type="password" autocomplete="off">
            </label>
            <div class="actions">
                <button type="submit" value="ok" class="btn">Open backup</button>
                <button type="submit" value="cancel" class="btn ghost" formnovalidate>Cancel</button>
            </div>
        </form>
    </dialog>

    <noscript><p class="loading">This app needs JavaScript to run.</p></noscript>

    <script src="{{ asset('js/ledger.js') }}"></script>
    <script src="{{ asset('js/backup.js') }}"></script>
    <script src="{{ asset('js/store.js') }}"></script>
    <script src="{{ asset('js/app.js') }}"></script>
</body>
</html>
