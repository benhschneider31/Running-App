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

**Each device keeps its own data.** Nothing syncs between your computer and your phone (on iPhone, the home-screen app and Safari keep separate copies too). Use **Download full backup** on one device and **Restore from backup** on the other to copy everything across.

On a phone, import runs with **Import runs → Choose files** (for example .fit files saved to the Files app). Folder sync and the automatic backup file need Chrome or Edge on a computer.

Offline support comes from `sw.js`: it always fetches the latest files when online and falls back to the last saved copy when offline. If you add a new script or page file, add it to the `SHELL` list in `sw.js` too.

## Features

- **COROS sync**: **Import runs** takes a whole folder (e.g. `coros-exports/`) or any number of files: `.fit`, `.tcx`, `.gpx`, or a `.zip` of them. You can also drag files or a folder onto the page. Duplicates are skipped. In Chrome/Edge, pick your exports folder once and press **Sync** to pull in new files.
- **Runs**: per-run splits, laps, route map, pace/HR/elevation/cadence charts, heart-rate zones, best efforts, training load (TRIMP), efficiency factor, aerobic decoupling, VDOT. Manual entry for runs without a file.
- **Performance**: fitness/fatigue/form (CTL/ATL/TSB), acute:chronic ratio, VO2max estimate (VDOT), race predictions, training paces, personal records, VDOT and efficiency trends, intensity distribution.
- **Mileage**: weekly/monthly/yearly totals, weekly goal, planned vs. actual.
- **This week**: the week's planned runs as a calendar, with the time and location you'll run each one, what you've done so far, and your key numbers: distance vs. plan, training load, fitness, fatigue, form, acute:chronic ratio, VDOT and training paces. Step back or ahead a week with Prev / Next.
- **Training plan**: choose the number of weeks and the start date (or work back from a race), set a run for each day of the week, then edit any day, label phases, copy weeks, and track completion. **Download plan** saves a plan anywhere you choose, as a plan file (re-import with **Import plan**) or a spreadsheet (.csv).
- **Shoes**: mileage per pair, retirement limit and warnings, default shoe for new runs, bulk-assign past runs.
- **Races**: upcoming races in date order, A/B priority with filters, season timeline, goal time and pace, predicted time, goal checklists, results.

## Your data

Data lives in the browser you use, per site address (`file://` and `http://localhost:5500` are separate). **Sync & settings → Keep your data safe** has:

- **Automatic backup file** (Chrome/Edge): pick a file once; it's rewritten after every change. It holds plans, races, shoes, settings and run summaries, but not per-second run data. After restoring from it, re-import your FIT files to bring back charts and splits (existing runs keep your names, shoes and notes).
- **Protected storage**: the app asks the browser not to clear its data when disk space runs low.
- **Download full backup / Restore**: everything, including per-second data, for moving to another browser or computer.

COROS FIT files downloaded for you go in `coros-exports/`, which is git-ignored.

## Code layout

- `js/fit.js`: FIT decoder · `js/importers.js`: GPX/TCX/zip import and folder sync
- `js/metrics.js`: zones, TRIMP, CTL/ATL/TSB, splits, best efforts, VDOT
- `js/charts.js`: SVG charts · `js/db.js`: IndexedDB storage
- `js/views/*`: one file per page · `js/app.js`: routing
- `js/pwa.js`, `sw.js`, `manifest.webmanifest`, `icons/`: installable app and offline support
