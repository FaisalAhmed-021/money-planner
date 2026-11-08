# Monthly Money Planner (Laravel + SQLite, local-first)

An installable money app. Income and expenses go on a calendar (once, daily, weekly or monthly; core or side), with monthly totals and a category pie chart. **All personal data stays in the user's own browser. The Laravel server never receives it.**

This folder is an *overlay*: it holds only the files that are specific to this app. You lay it over a fresh Laravel project.

## Set up with Herd

1. Open a terminal in your Herd sites folder and create a fresh Laravel app (answer "none" for any starter kit, and pick SQLite if asked; it is the default in current Laravel):

   ```bash
   composer create-project laravel/laravel money-planner
   ```

2. Copy everything from this folder into that project, replacing `routes/web.php` when asked:

   - Mac / Linux: `cp -R money-planner-app/. money-planner/`
   - Windows (PowerShell): `Copy-Item -Recurse -Force .\money-planner-app\* .\money-planner\`

3. In `money-planner/.env`, make sure these lines are set (the last two keep the server from storing visitor records):

   ```
   DB_CONNECTION=sqlite
   SESSION_DRIVER=array
   CACHE_STORE=array
   ```

4. Run the migrations once (creates `database/database.sqlite`), then open the site:

   ```bash
   cd money-planner
   php artisan migrate
   herd secure          # optional: gives https://money-planner.test
   ```

   Visit `http://money-planner.test` (or `https://` after `herd secure`).

5. Run the checks:

   ```bash
   php artisan test                          # server side: page loads, no route accepts data
   node --test tests/js/logic.test.mjs       # dates, money maths, backup encryption
   ```

## What is in the overlay

| File | Purpose |
| --- | --- |
| `routes/web.php` | One GET route that serves the app. No route accepts data. |
| `resources/views/app.blade.php` | The page, with a Content-Security-Policy that blocks every outside request. |
| `public/js/ledger.js` | Recurrence, calendar and money maths (whole cents, so totals are exact). |
| `public/js/store.js` | Saves entries in the browser's IndexedDB. |
| `public/js/backup.js` | Backup file build, validation, optional passphrase encryption (AES-256-GCM). |
| `public/js/app.js` | The screens: Summary, Calendar, Entries, Backup. |
| `public/sw.js`, `public/manifest.webmanifest`, `public/icons/` | Install as an app and open offline. |
| `tests/` | PHP feature tests and Node logic tests. |

No Node build step is needed. The files in `public/` are served as they are.

## How privacy works

- Entries are written to IndexedDB inside each user's browser. A second user on another phone or PC has a completely separate store, and the server holds nothing to look at.
- There is no login, no database table for money data, and no route that accepts a POST. A test fails if someone adds one.
- The CSP in the page limits scripts, styles, images and network calls to this site's own server, and uses system fonts, so no third party learns anything either.
- Your web server's normal access log can still record visitor IP addresses and page requests, like any website.
- The server admin controls the app's code, so "the admin cannot see your data" holds because the code never sends it, not because it is mathematically impossible. Users who need a stronger guarantee should be given source code they can inspect, or a build they host themselves.

## Backups and moving to another device

- **Backup** tab: *Download backup* saves a `.json` file. Adding a passphrase encrypts it. If the passphrase is lost, the file cannot be opened.
- **Restore** replaces everything on the device with the contents of a backup, after a confirmation.
- Moving to a new phone or PC: download a backup, send the file to yourself, then restore it there.
- The app reminds users after 14 days without a backup.
- Browsers can delete site data when storage runs low. Installing the app and pressing *Ask the browser to keep my data* reduces the risk. Backups remain the real safety net.

## Installing as an app

- Needs HTTPS (or `localhost`). Herd's `herd secure` provides it on your computer. For phones, deploy to any HTTPS host.
- Android / Chrome / Edge: use the *Install app* button on the Backup tab or the browser menu.
- iPhone: Share, then Add to Home Screen.

## When you change files in `public/`

Raise `VERSION` in `public/sw.js` (for example `v2`) so installed copies refresh their offline files.
