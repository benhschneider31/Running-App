# Running-App
Track and manage everything related to my running.

**Running HQ** is a personal running app: a run log with COROS import, advanced metrics, mileage tracking, a training plan builder, shoe mileage and race planning. It's plain HTML, CSS and JavaScript with no build step and no dependencies. All data stays in your browser (IndexedDB).

## Run it

Double-click `index.html`, or serve the folder (recommended in Chrome/Edge so one-click folder sync works):

```powershell
python -m http.server 5500
```

Then open http://localhost:5500.

## Features

- **COROS sync**: import `.fit` files (also `.tcx`, `.gpx`, or a `.zip` of any of them) by button or drag-and-drop. Duplicates are skipped. In Chrome/Edge, pick your exports folder once and press **Sync** to pull in new files.
- **Runs**: per-run splits, laps, route map, pace/HR/elevation/cadence charts, heart-rate zones, best efforts, training load (TRIMP), efficiency factor, aerobic decoupling, VDOT. Manual entry for runs without a file.
- **Performance**: fitness/fatigue/form (CTL/ATL/TSB), acute:chronic ratio, VO2max estimate (VDOT), race predictions, training paces, personal records, VDOT and efficiency trends, intensity distribution.
- **Mileage**: weekly/monthly/yearly totals, weekly goal, planned vs. actual.
- **Training plan**: choose the number of weeks and the start date (or work back from a race), set a run for each day of the week, then edit any day, label phases, copy weeks, and track completion.
- **Shoes**: mileage per pair, retirement limit and warnings, default shoe for new runs, bulk-assign past runs.
- **Races**: upcoming races in date order, A/B priority with filters, season timeline, goal time and pace, predicted time, goal checklists, results.

## Your data

Data lives in the browser you use, per site address (`file://` and `http://localhost:5500` are separate). Use **Sync & settings → Download backup** regularly, and **Restore** to move to another browser or computer.

## Code layout

- `js/fit.js`: FIT decoder · `js/importers.js`: GPX/TCX/zip import and folder sync
- `js/metrics.js`: zones, TRIMP, CTL/ATL/TSB, splits, best efforts, VDOT
- `js/charts.js`: SVG charts · `js/db.js`: IndexedDB storage
- `js/views/*`: one file per page · `js/app.js`: routing
