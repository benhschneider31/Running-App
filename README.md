# Running-App
Track and manage everything related to my running.

**Running HQ** is a personal running app: a run log with COROS import, advanced metrics, mileage tracking, a training plan builder, shoe mileage and race planning. It's plain HTML, CSS and JavaScript with no build step and no dependencies. All data stays in your browser (IndexedDB).

## Run it

Double-click `index.html`, or serve the folder (recommended in Chrome/Edge so one-click folder sync works):

```powershell
python -m http.server 5500
```

Then open http://localhost:5500.

## Put it on your phone

Running HQ is an installable web app: it gets a home-screen icon, opens full screen, and works with no connection once it has loaded.

1. Host it on an **https://** address. The simplest is GitHub Pages: in the repo's **Settings → Pages**, deploy from the `main` branch, `/ (root)`. The app then lives at `https://<user>.github.io/Running-App/`.
2. Open that address on your phone. **iPhone:** in Safari, tap **Share → Add to Home Screen**. **Android:** in Chrome, tap **⋮ → Install app** (or use the **Install** button in **Sync & settings**).

**Each device keeps its own data.** Your computer and phone don't share data on their own (on iPhone, the home-screen app and Safari keep separate copies too). To have the same data on both, turn on **Cloud backup** and use **Load from cloud** on the other device, or use **Download full backup** and **Restore from backup**.

On a phone, import runs with **Import runs → Choose files** (for example .fit files saved to the Files app). Folder sync and the automatic backup file need Chrome or Edge on a computer.

Offline support comes from `sw.js`: it always fetches the latest files when online and falls back to the last saved copy when offline. If you add a new script or page file, add it to the `SHELL` list in `sw.js` too.

## Features

- **COROS sync**: **Import runs** takes a whole folder (e.g. `coros-exports/`) or any number of files: `.fit`, `.tcx`, `.gpx`, or a `.zip` of them. You can also drag files or a folder onto the page. Duplicates are skipped. In Chrome/Edge, pick your exports folder once and press **Sync** to pull in new files.
- **Automatic COROS download**: `tools/coros_sync.py` signs in to COROS and saves new runs as FIT files in `coros-exports/`. With the sync folder set to `coros-exports`, Running HQ imports them by itself when you open it. See [Download runs from COROS automatically](#download-runs-from-coros-automatically).
- **Runs**: per-run splits, laps, route map, pace/HR/elevation/cadence charts, heart-rate zones, best efforts, training load (TRIMP), efficiency factor, aerobic decoupling, VDOT. Manual entry for runs without a file.
- **Performance**: fitness/fatigue/form (CTL/ATL/TSB), acute:chronic ratio, VO2max estimate (VDOT), race predictions, training paces, personal records, VDOT and efficiency trends, intensity distribution.
- **Mileage**: weekly/monthly/yearly totals, weekly goal, planned vs. actual.
- **This week**: the week's planned runs as a calendar, with the time and location you'll run each one, what you've done so far, and your key numbers: distance vs. plan, training load, fitness, fatigue, form, acute:chronic ratio, VDOT and training paces. Step back or ahead a week with Prev / Next.
- **Training plan**: choose the number of weeks and the start date (or work back from a race), set a run for each day of the week, then edit any day, label phases, copy weeks, and track completion. **Download plan** saves a plan anywhere you choose, as a plan file (re-import with **Import plan**) or a spreadsheet (.csv).
- **Shoes**: mileage per pair, retirement limit and warnings, default shoe for new runs, bulk-assign past runs.
- **Races**: upcoming races in date order, A/B priority with filters, season timeline, goal time and pace, predicted time, goal checklists, results.

## Download runs from COROS automatically

Needs Python 3.8 or newer (no packages to install). From the repo folder:

```powershell
python tools/coros_sync.py --setup              # sign in once: email, password, region (us/eu/cn)
python tools/coros_sync.py --days 365           # first time: fetch the last year of runs
python tools/coros_sync.py --install-schedule   # check for new runs every hour (Windows Task Scheduler)
```

Then in Running HQ, open **Sync & settings → Choose folder**, pick `coros-exports`, and choose **Allow on every visit** when Chrome or Edge asks. From then on, new runs show up whenever you open the app.

- It downloads runs only (outdoor, treadmill, trail, track). Answer **n** to "runs only?" during setup to get every sport.
- Your password isn't saved. `coros-sync.json` (git-ignored) keeps the MD5 hash the COROS login uses, which still signs in to your account, so keep that file private.
- It uses the unofficial API behind the COROS Training Hub website, which COROS could change at any time. Each run's result is logged in `coros-exports/coros-sync.log`.
- `--every 3` with `--install-schedule` checks every 3 hours instead. `--remove-schedule` turns it off.

## Your data

Data lives in the browser you use, per site address (`file://` and `http://localhost:5500` are separate). **Sync & settings → Keep your data safe** has:

- **Automatic backup file** (Chrome/Edge): pick a file once; it's rewritten after every change. It holds plans, races, shoes, settings and run summaries, but not per-second run data. After restoring from it, re-import your FIT files to bring back charts and splits (existing runs keep your names, shoes and notes).
- **Protected storage**: the app asks the browser not to clear its data when disk space runs low.
- **Cloud backup** (any browser): connects to a **private** GitHub repository you own (e.g. `running-hq-data`) with a fine-grained token limited to that repo's Contents. After every change it commits `backup.json` (everything but per-second data) and `streams/YYYY-MM.json` (per-second data, one file per month), so the repo keeps a history of every backup. **Load from cloud** brings everything, charts included, into another browser or device. If another device backed up since this one last did, backups pause and the app asks which copy to keep.
- **Download full backup / Restore**: everything, including per-second data, for moving to another browser or computer.

## Use it anywhere (GitHub Pages)

Turn on **Settings → Pages → Deploy from a branch → `main` / root** in this repo, and Running HQ is served at `https://<your-user>.github.io/Running-App/`. Only the app code is public; your data stays in the browser and your private data repo. Each site address has its own browser storage, so use **Load from cloud** the first time you open a new address.

COROS FIT files downloaded for you go in `coros-exports/`, which is git-ignored.

## Tests

The app itself still needs no install. The tests use Node.js 22 or newer:

```powershell
npm install   # once: adds the XML parser the GPX/TCX tests need
npm test
```

They cover the training math (VDOT and race predictions against Daniels' tables, training paces, HR zones, TRIMP load, fitness/fatigue/form, best efforts, splits, efficiency) and file import (FIT decoding, GPX, TCX, .zip/.gz, duplicate handling). FIT test files are generated by `test/helpers/fit-writer.js`, so no real GPS tracks are committed. Any of your own exports in `coros-exports/` are also checked for sane values (set `RUNNING_HQ_SAMPLES` to use another folder).

## Code layout

- `js/fit.js`: FIT decoder · `js/importers.js`: GPX/TCX/zip import and folder sync
- `js/metrics.js`: zones, TRIMP, CTL/ATL/TSB, splits, best efforts, VDOT
- `js/charts.js`: SVG charts · `js/db.js`: IndexedDB storage
- `js/backup.js`: automatic backup file · `js/cloud.js`: cloud backup to a private GitHub repo
- `js/views/*`: one file per page · `js/app.js`: routing
- `test/*.test.js`: tests · `test/helpers/`: loads the app scripts in Node, writes FIT test files
- `js/pwa.js`, `sw.js`, `manifest.webmanifest`, `icons/`: installable app and offline support
