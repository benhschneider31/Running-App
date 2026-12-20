/* Runs list, manual entry and the single-run detail page with advanced metrics. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};
  const listState = { q: '', year: 'all', sport: 'run', limit: 100 };

  /* ---------- shared runs table ---------- */
  App.views.runsTable = function (runs, { hideShoe = false } = {}) {
    return `<div class="table-wrap"><table class="data">
      <thead><tr><th>Date</th><th class="hide-sm">Name</th><th class="num">Distance</th><th class="num">Time</th><th class="num">Pace</th><th class="num hide-sm">Avg HR</th><th class="num hide-sm">Climb</th><th class="num hide-sm" title="Training load (TRIMP)">Load</th>${hideShoe ? '' : '<th class="hide-sm">Shoe</th>'}</tr></thead>
      <tbody>${runs.map((r) => {
        const shoe = !hideShoe && r.shoeId ? App.state.shoes.find((s) => s.id === r.shoeId) : null;
        return `<tr class="clickable" data-run="${r.id}">
          <td><b class="show-sm">${u.esc(r.name)}</b>${u.fmtDate(r.startTime, 'weekday')}<span class="muted small"> ${new Date(r.startTime).getFullYear() !== new Date().getFullYear() ? new Date(r.startTime).getFullYear() : ''}</span></td>
          <td class="wrap hide-sm"><b>${u.esc(r.name)}</b>${r.sport !== 'run' ? ` <span class="tag">${u.esc(r.sport)}</span>` : ''}</td>
          <td class="num">${u.fmtDist(r.distance, 2)}</td>
          <td class="num">${u.fmtDuration(r.duration)}</td>
          <td class="num">${r.sport === 'run' ? u.fmtPace(r.distance, r.duration) : '–'}</td>
          <td class="num hide-sm">${r.avgHr || '–'}</td>
          <td class="num hide-sm">${u.fmtElev(r.ascent)}</td>
          <td class="num hide-sm">${r.load ?? '–'}</td>
          ${hideShoe ? '' : `<td class="hide-sm">${shoe ? u.esc(App.shoes.label(shoe)) : '<span class="muted">–</span>'}</td>`}
        </tr>`;
      }).join('')}</tbody></table></div>`;
  };
  App.views.bindRunsTable = function (root) {
    root.querySelectorAll('tr[data-run]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/runs/${tr.dataset.run}`; }));
  };

  /* ---------- manual entry ---------- */
  function manualDialog() {
    const now = new Date();
    App.ui.modal({
      title: 'Add a run manually',
      body: `<div class="form-grid">
        ${App.ui.field('Date', `<input name="date" type="date" required value="${u.iso(now)}">`)}
        ${App.ui.field('Start time', `<input name="time" type="time" value="${u.pad(now.getHours())}:${u.pad(now.getMinutes())}">`)}
        ${App.ui.field(`Distance (${u.unit()})`, `<input name="distance" type="number" min="0" step="0.01" required>`)}
        ${App.ui.field('Duration (h:mm:ss)', `<input name="duration" required placeholder="45:00">`)}
        ${App.ui.field('Average heart rate (optional)', `<input name="avgHr" type="number" min="40" max="230">`)}
        ${App.ui.field('Activity', `<select name="sport"><option value="run">Run</option><option value="walk">Walk</option><option value="hike">Hike</option><option value="ride">Ride</option><option value="other">Other</option></select>`)}
        ${App.ui.field('Name (optional)', `<input name="name" placeholder="Morning Run">`, 'full')}
        ${App.ui.field('Shoe', `<select name="shoeId">${App.ui.shoeOptions(App.state.shoes.find((s) => s.isDefault && !s.retired)?.id)}</select>`)}
        ${App.ui.field('Notes', `<textarea name="notes"></textarea>`, 'full')}
      </div>`,
      submitLabel: 'Add run',
      onSubmit: async (fd) => {
        const distance = u.toMeters(fd.get('distance'));
        const duration = u.parseDuration(fd.get('duration'));
        if (!distance || !duration) { App.ui.toast('Enter a distance and a duration like 45:00'); return false; }
        const [hh, mm] = String(fd.get('time') || '08:00').split(':').map(Number);
        const start = u.parseISO(String(fd.get('date')));
        start.setHours(hh || 0, mm || 0);
        const { act } = App.importers.build({
          source: 'manual', sport: String(fd.get('sport')), name: String(fd.get('name') || '').trim() || null,
          startTime: start.toISOString(), distance, duration, elapsed: duration,
          avgHr: Number(fd.get('avgHr')) || null, shoeId: String(fd.get('shoeId') || '') || null, notes: String(fd.get('notes') || ''),
        });
        if (!fd.get('shoeId')) act.shoeId = null;
        App.state.activities.push(act);
        await App.store.save('activities');
        App.ui.toast('Run added');
        App.refresh();
      },
    });
  }
  App.manualRunDialog = manualDialog;

  /* ---------- list ---------- */
  App.views.runs = function (root) {
    const all = App.state.activities;
    const years = [...new Set(all.map((a) => new Date(a.startTime).getFullYear()))].sort((a, b) => b - a);
    const q = listState.q.toLowerCase();
    const filtered = all.filter((a) =>
      (listState.sport === 'all' || a.sport === listState.sport) &&
      (listState.year === 'all' || new Date(a.startTime).getFullYear() === Number(listState.year)) &&
      (!q || (a.name || '').toLowerCase().includes(q) || (a.notes || '').toLowerCase().includes(q)));
    const tot = App.stats.totals(filtered);

    root.innerHTML = `
      <div class="page-header">
        <div><h1>Runs</h1><div class="sub">${filtered.length} activities · ${u.fmtDist(tot.distance, 0)} · ${u.fmtHours(tot.duration)}</div></div>
        <div class="actions">
          <button class="btn" id="manual">Add manually</button>
          <button class="btn primary" id="import">Import runs</button>
        </div>
      </div>
      ${!all.length ? `<div class="card"><div class="drop-area" id="drop-area">
          <h2 style="color:var(--text)">Bring in your COROS runs</h2>
          <p class="mt-8">Use <strong>Import runs</strong> to bring in a whole folder of <strong>.fit</strong> files (like your <strong>coros-exports</strong> folder) or pick files<span class="only-desktop">, or drag files or a folder anywhere on this page</span>.<br>GPX, TCX and .zip files work too.</p>
          <p class="mt-8"><a href="#/settings">How to export from COROS →</a></p>
        </div></div>` : `
      <div class="card">
        <div class="row" style="margin-bottom:12px">
          <input id="q" type="search" placeholder="Search names and notes" value="${u.esc(listState.q)}" style="flex:1;min-width:180px">
          <select id="year"><option value="all">All years</option>${years.map((y) => `<option ${String(y) === String(listState.year) ? 'selected' : ''}>${y}</option>`).join('')}</select>
          <select id="sport"><option value="run" ${listState.sport === 'run' ? 'selected' : ''}>Runs only</option><option value="all" ${listState.sport === 'all' ? 'selected' : ''}>All activities</option></select>
        </div>
        ${filtered.length ? App.views.runsTable(filtered.slice(0, listState.limit)) : '<p class="muted">No activities match.</p>'}
        ${filtered.length > listState.limit ? `<div class="row mt-12" style="justify-content:center"><button class="btn" id="more">Show more (${filtered.length - listState.limit} left)</button></div>` : ''}
      </div>`}`;

    root.querySelector('#import').onclick = () => App.ui.importDialog();
    root.querySelector('#manual').onclick = manualDialog;
    const qEl = root.querySelector('#q');
    if (qEl) {
      qEl.addEventListener('input', () => { listState.q = qEl.value; listState.limit = 100; App.refresh(); root.querySelector('#q').focus(); const el = root.querySelector('#q'); el.setSelectionRange(el.value.length, el.value.length); });
      root.querySelector('#year').onchange = (e) => { listState.year = e.target.value; App.refresh(); };
      root.querySelector('#sport').onchange = (e) => { listState.sport = e.target.value; App.refresh(); };
    }
    const more = root.querySelector('#more');
    if (more) more.onclick = () => { listState.limit += 200; App.refresh(); };
    App.views.bindRunsTable(root);
  };

  /* ---------- detail ---------- */
  function downsample(s, max = 600) {
    const n = s.t.length, step = Math.max(1, Math.floor(n / max));
    const idx = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
    return idx;
  }
  function smooth(arr, win) {
    const out = new Array(arr.length);
    let sum = 0, cnt = 0;
    const q = [];
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      q.push(v);
      if (v != null) { sum += v; cnt++; }
      if (q.length > win) { const o = q.shift(); if (o != null) { sum -= o; cnt--; } }
      out[i] = v == null || !cnt ? null : sum / cnt;
    }
    return out;
  }

  App.views.run = async function (root, id) {
    const a = App.state.activities.find((x) => x.id === id);
    if (!a) { root.innerHTML = '<div class="card empty"><h2>Run not found</h2><a href="#/runs">Back to runs</a></div>'; return; }
    root.innerHTML = '<p class="muted">Loading…</p>';
    const s = a.hasStreams ? await App.store.getStreams(a.id) : null;
    if (s) App.metrics.prepare(s);
    if (location.hash !== `#/runs/${id}`) return; // navigated away while loading

    const isRun = a.sport === 'run';
    const prs = Object.fromEntries(App.metrics.personalRecords().map((p) => [p.distance, p]));
    const planned = App.plan.workoutOn(u.startOfDay(a.startTime));
    const zones = App.metrics.zones();
    const zoneTimes = s && s.hr.some((x) => x > 0) ? App.metrics.hrZoneTimes(s) : null;
    const zoneTotal = zoneTimes ? u.sum(zoneTimes) : 0;
    const splitList = s && isRun ? App.metrics.splits(s, u.unitM()) : [];
    const efforts = Object.entries(a.bestEfforts || {}).map(([D, t]) => [Number(D), t]).sort((x, y) => x[0] - y[0]);
    const effortLabel = Object.fromEntries(App.metrics.EFFORTS);

    const stats = [
      ['Distance', u.fmtDist(a.distance, 2)],
      ['Moving time', u.fmtDuration(a.duration)],
      [isRun ? 'Avg pace' : 'Avg speed', isRun ? u.fmtPace(a.distance, a.duration) : `${u.fmtNum(u.dist(a.distance) / (a.duration / 3600), 1)} ${u.unit()}/h`],
      ['Elapsed time', u.fmtDuration(a.elapsed)],
      ['Avg heart rate', a.avgHr ? `${a.avgHr} bpm` : '–'],
      ['Max heart rate', a.maxHr ? `${a.maxHr} bpm` : '–'],
      ['Cadence', a.avgCadence ? `${Math.round(a.avgCadence)} spm` : '–'],
      ['Elevation gain', u.fmtElev(a.ascent)],
      ['Calories', a.calories ? u.fmtNum(a.calories, 0) : '–'],
      ['Training load', a.load != null ? `${a.load}${a.loadSrc !== 'hr' ? ' <span class="hint">(est.)</span>' : ''}` : '–', 'TRIMP: time weighted by heart-rate intensity'],
      ...(a.avgPower ? [['Avg power', `${Math.round(a.avgPower)} W`]] : []),
      ...(isRun ? [
        ['Efficiency factor', a.ef != null ? a.ef.toFixed(2) : '–', 'Speed (m/min) ÷ heart rate. Higher means more speed for the same effort.'],
        ['Aerobic decoupling', a.decoupling != null ? `${a.decoupling.toFixed(1)}%` : '–', 'How much pace-to-HR worsened from the first to the second half. Under 5% suggests good aerobic endurance.'],
        ['VDOT (est.)', a.vdot != null ? a.vdot.toFixed(1) : '–', 'Daniels VO2max estimate from this run’s best effort'],
      ] : []),
    ];

    let charts = '';
    if (s) {
      const idx = downsample(s);
      const unitM = u.unitM();
      const xs = idx.map((i) => (s.d[i] != null ? s.d[i] / unitM : null));
      const hasX = xs.filter((x) => x != null).length > 2;
      const X = hasX ? xs.map((x, k) => (x == null ? (k ? xs[k - 1] : 0) : x)) : idx.map((i) => s.t[i] / 60);
      const fmtX = hasX ? (v) => `${u.fmtNum(v, 1)} ${u.unit()}` : (v) => `${Math.round(v)} min`;
      const spd = smooth(s.spd, 15);
      const pace = idx.map((i) => (spd[i] && spd[i] > 1 ? unitM / spd[i] : null));
      const hr = idx.map((i) => (s.hr[i] > 0 ? s.hr[i] : null));
      const altSm = smooth(s.alt, 9);
      const alt = idx.map((i) => (altSm[i] == null ? null : u.unit() === 'km' ? altSm[i] : altSm[i] * 3.28084));
      const cad = smooth(s.cad, 9);
      const cadV = idx.map((i) => (cad[i] > 0 ? cad[i] : null));
      const tip = (k) => [fmtX(X[k]), pace[k] ? u.fmtPaceSec(pace[k]) : null, hr[k] ? `${hr[k]} bpm` : null, alt[k] != null ? `${Math.round(alt[k])} ${u.unit() === 'km' ? 'm' : 'ft'}` : null, cadV[k] ? `${Math.round(cadV[k])} spm` : null].filter(Boolean).join(' · ');
      const block = (title, html) => `<div class="card"><div class="card-header"><h2>${title}</h2></div>${html}</div>`;
      if (isRun && pace.some((p) => p)) {
        const pv = pace.filter((p) => p).sort((x, y) => x - y);
        const yMax = pv[Math.floor(pv.length * 0.98)] * 1.05; // ignore walking breaks in the scale
        charts += block('Pace', App.charts.line(X, [{ values: pace.map((p) => (p && p <= yMax ? p : p ? yMax : null)), color: 'var(--accent)', area: true }], { width: 420, invert: true, yMax, fmtY: (v) => u.fmtPaceSec(v, false), fmtX, tip }));
      }
      if (hr.some((h) => h)) charts += block('Heart rate', App.charts.line(X, [{ values: hr, color: 'var(--bad)', area: true }], { width: 420, fmtX, fmtY: (v) => Math.round(v), tip }));
      if (alt.some((h) => h != null)) charts += block('Elevation', App.charts.line(X, [{ values: alt, color: 'var(--good)', area: true }], { width: 420, fmtX, fmtY: (v) => Math.round(v), tip }));
      if (cadV.some((c) => c)) charts += block('Cadence', App.charts.line(X, [{ values: cadV, color: 'var(--purple)' }], { width: 420, fmtX, fmtY: (v) => Math.round(v), tip }));
    }

    // fastest split = full bar; a split 25% slower or more = short bar
    const splitMin = Math.min(...splitList.filter((sp) => sp.distance > 0).map((sp) => sp.time / sp.distance));
    root.innerHTML = `
      <div class="page-header">
        <div style="flex:1;min-width:260px">
          <input class="inline-edit" id="name" value="${u.esc(a.name)}" aria-label="Run name">
          <div class="sub">${u.fmtDate(a.startTime, 'long')} at ${u.fmtDate(a.startTime, 'time')} · ${a.source === 'manual' ? 'Added manually' : `Imported from ${a.source.toUpperCase()} file`}${a.subSport ? ' · ' + u.esc(a.subSport) : ''}</div>
        </div>
        <div class="actions"><a class="btn" href="#/runs">All runs</a><button class="btn danger" id="delete">Delete</button></div>
      </div>

      <div class="card">
        <div class="stat-grid">${stats.map(([l, v, title]) => `<div ${title ? `title="${u.esc(title)}"` : ''}><div class="stat-label">${l}${title ? ' ⓘ' : ''}</div><div class="stat-value">${v}</div></div>`).join('')}</div>
        <div class="form-grid mt-16">
          ${isRun ? App.ui.field('Shoe', `<select id="shoe">${App.ui.shoeOptions(a.shoeId, { includeRetired: true })}</select>`) : '<div></div>'}
          ${planned ? `<div class="field"><span>Planned for this day</span><div style="padding-top:6px">${App.ui.typeTag(planned.workout.type)} ${planned.workout.distance ? u.fmtDist(planned.workout.distance) : ''} <span class="muted">${u.esc(planned.workout.desc || '')}</span></div></div>` : '<div></div>'}
          ${App.ui.field('Notes', `<textarea id="notes" placeholder="How did it feel?">${u.esc(a.notes)}</textarea>`, 'full')}
        </div>
      </div>

      ${s && (a.hasGps || zoneTimes) ? `<div class="grid ${a.hasGps && zoneTimes ? 'cols-2' : ''}">
        ${a.hasGps ? `<div class="card"><div class="card-header"><h2>Route</h2></div>${App.charts.route(s.lat, s.lon)}</div>` : ''}
        ${zoneTimes ? `<div class="card"><div class="card-header"><h2>Heart-rate zones</h2><a class="hint" href="#/settings">Max HR ${App.metrics.hrProfile().max}${App.metrics.hrProfile().maxEstimated ? ' (estimated)' : ''}</a></div>
          <div class="zones">${zones.map((z, i) => {
            const pct = zoneTotal ? (zoneTimes[i] / zoneTotal) * 100 : 0;
            return `<div class="zone-row"><div><b>${z.name.split(' ')[0]}</b> <span class="muted">${z.name.split(' ').slice(1).join(' ')}</span><div class="hint">${z.lo}–${z.hi} bpm</div></div>
              <div class="bar-track"><div class="z${i + 1}" style="width:${pct}%"></div></div>
              <div class="num" style="text-align:right">${u.fmtDuration(zoneTimes[i])}<div class="hint">${Math.round(pct)}%</div></div></div>`;
          }).join('')}</div></div>` : ''}
      </div>` : ''}

      ${charts ? `<div class="grid cols-2">${charts}</div>` : ''}

      ${splitList.length || efforts.length ? `<div class="grid cols-2">
        ${splitList.length ? `<div class="card"><div class="card-header"><h2>Splits</h2><span class="hint">per ${u.unit()}, moving time</span></div>
          <div class="table-wrap"><table class="data"><thead><tr><th>${u.unit() === 'mi' ? 'Mile' : 'Km'}</th><th class="num">Pace</th><th style="width:30%"></th><th class="num">HR</th><th class="num">Cadence</th><th class="num">Elev</th></tr></thead>
          <tbody>${splitList.map((sp) => {
            const p = sp.distance > 0 ? sp.time / sp.distance : 0;
            return `<tr><td>${sp.distance < u.unitM() * 0.98 ? u.fmtNum(u.dist(sp.distance), 2) : sp.n}</td><td class="num"><b>${u.fmtPaceSec(p * u.unitM(), false)}</b></td>
              <td><div class="split-bar" style="width:${p > 0 ? u.clamp(10 + 90 * ((splitMin / p) - 0.75) / 0.25, 6, 100) : 0}%"></div></td>
              <td class="num">${sp.hr || '–'}</td><td class="num">${sp.cad || '–'}</td><td class="num">${sp.elev != null ? (sp.elev >= 0 ? '+' : '−') + u.fmtElev(Math.abs(sp.elev)) : '–'}</td></tr>`;
          }).join('')}</tbody></table></div></div>` : ''}
        ${efforts.length ? `<div class="card"><div class="card-header"><h2>Best efforts</h2><span class="hint">Fastest segments in this run</span></div>
          <div class="table-wrap"><table class="data"><thead><tr><th>Distance</th><th class="num">Time</th><th class="num">Pace</th><th></th></tr></thead>
          <tbody>${efforts.map(([D, t]) => `<tr><td>${effortLabel[D] || u.fmtDist(D)}</td><td class="num"><b>${u.fmtDuration(t)}</b></td><td class="num">${u.fmtPace(D, t)}</td><td>${prs[D] && prs[D].act.id === a.id ? '<span class="pill good">PR</span>' : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      </div>` : ''}

      ${a.laps && a.laps.length > 1 ? `<div class="card"><div class="card-header"><h2>Laps</h2><span class="hint">As recorded by your watch</span></div>
        <div class="table-wrap"><table class="data"><thead><tr><th>Lap</th><th class="num">Distance</th><th class="num">Time</th><th class="num">Pace</th><th class="num">Avg HR</th><th class="num">Max HR</th><th class="num">Cadence</th></tr></thead>
        <tbody>${a.laps.map((l, i) => `<tr><td>${i + 1}</td><td class="num">${u.fmtDist(l.distance, 2)}</td><td class="num">${u.fmtDuration(l.duration)}</td><td class="num">${u.fmtPace(l.distance, l.duration)}</td><td class="num">${l.avgHr || '–'}</td><td class="num">${l.maxHr || '–'}</td><td class="num">${l.avgCadence ? Math.round(l.avgCadence) : '–'}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
    `;

    const save = () => App.store.save('activities');
    const nameEl = root.querySelector('#name');
    nameEl.addEventListener('change', () => { a.name = nameEl.value.trim() || a.name; save(); });
    nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameEl.blur(); });
    root.querySelector('#notes').addEventListener('change', (e) => { a.notes = e.target.value; save(); });
    const shoeEl = root.querySelector('#shoe');
    if (shoeEl) shoeEl.addEventListener('change', () => { a.shoeId = shoeEl.value || null; save(); App.ui.toast('Shoe updated'); });
    root.querySelector('#delete').onclick = async () => {
      if (!App.ui.confirm(`Delete "${a.name}" from your log? This can't be undone (you can re-import the file).`)) return;
      App.state.activities = App.state.activities.filter((x) => x.id !== a.id);
      await App.store.save('activities');
      if (a.hasStreams) await App.store.deleteStreams(a.id);
      location.hash = '#/runs';
    };
  };
})(window.App);
