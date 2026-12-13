/* Dashboard: this week, plan for the week, next race, recent runs, alerts. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  App.views.dashboard = function (root) {
    const S = App.state;
    const today = u.today();
    const hour = new Date().getHours();
    const hello = `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${S.settings.name ? ', ' + u.esc(S.settings.name) : ''}`;

    if (!S.activities.length && !S.plans.length && !S.races.length && !S.shoes.length) {
      root.innerHTML = `
        <div class="page-header"><div><h1>${hello}</h1><div class="sub">${u.fmtDate(today, 'long')}</div></div></div>
        <div class="card empty">
          <h2>Welcome to Running HQ</h2>
          <p>Your running log, training plan, shoes and races in one place. Everything is stored privately in this browser.</p>
          <div class="actions">
            <button class="btn primary" id="imp">Import COROS runs</button>
            <a class="btn" href="#/plan">Build a training plan</a>
            <a class="btn" href="#/races">Add a race</a>
            <a class="btn" href="#/shoes">Add shoes</a>
          </div>
          <p class="hint mt-16">Tip: set your units, max and resting heart rate in <a href="#/settings">Sync &amp; settings</a> first.</p>
        </div>`;
      root.querySelector('#imp').onclick = () => App.ui.importDialog();
      return;
    }

    const ws = u.weekStart(today);
    const week = App.stats.totals(App.stats.inRange(ws, u.addDays(ws, 7)));
    const month = App.stats.totals(App.stats.inRange(u.monthStart(today), u.addDays(today, 1)));
    const ytd = App.stats.totals(App.stats.inRange(new Date(today.getFullYear(), 0, 1), u.addDays(today, 1)));
    const goal = S.settings.weeklyGoal;
    const plannedWeek = App.stats.plannedForWeek(ws);
    const target = goal || plannedWeek;
    const fit = App.metrics.fitnessSeries(14);
    const lastFit = fit[fit.length - 1];
    const vd = App.metrics.currentVdot();
    const upcoming = App.races.upcoming();
    const nextRace = upcoming[0];
    const nextA = upcoming.find((r) => r.priority === 'A');
    const byDay = u.runsByDay();
    const p = App.plan.active();
    const todayW = App.plan.workoutOn(today);
    const recent = u.runs().slice(0, 6);
    const worn = S.shoes.filter((s) => !s.retired && s.limit && App.shoes.mileage(s) >= s.limit * 0.85);
    const weeks = App.stats.weekly(12);

    const days = Array.from({ length: 7 }, (_, i) => {
      const d = u.addDays(ws, i);
      const w = App.plan.workoutOn(d);
      const runs = byDay.get(u.iso(d)) || [];
      const actual = u.sum(runs, (r) => r.distance);
      const cls = +d === +today ? 'today' : actual ? 'done' : '';
      return `<div class="day-cell ${cls}">
        <div class="dname"><span>${u.DOW[d.getDay()]} ${d.getDate()}</span>${+d === +today ? '<span style="color:var(--accent)">Today</span>' : ''}</div>
        ${w ? `${App.ui.typeTag(w.workout.type)}${w.workout.distance ? `<span class="dist">${u.fmtDist(w.workout.distance)}</span>` : ''}` : '<span class="muted small">—</span>'}
        ${actual ? `<a class="actual" href="#/runs/${runs[0].id}">✓ ${u.fmtDist(actual)}</a>` : ''}
      </div>`;
    }).join('');

    const raceBlock = (r, label) => {
      const days = u.daysBetween(today, u.parseISO(r.date));
      const pred = vd && r.distance ? App.metrics.predictTime(vd.vdot, r.distance) : null;
      return `<div class="race-hero">
        <div class="countdown"><b>${days}</b><span>${days === 1 ? 'day' : 'days'}</span></div>
        <div class="li-main">
          <div class="stat-label">${label}</div>
          <div class="row"><span class="prio prio-${r.priority}">${r.priority}</span><h2>${u.esc(r.name)}</h2></div>
          <div class="li-sub">${u.fmtDate(u.parseISO(r.date), 'long')}${r.distance ? ' · ' + App.races.distanceLabel(r) : ''}</div>
          <div class="li-sub">${r.goalTime ? `Goal <b>${u.fmtDuration(r.goalTime)}</b>` : ''}${r.goalTime && pred ? ' · ' : ''}${pred ? `Predicted <b>${u.fmtDuration(pred)}</b>` : ''}</div>
        </div>
      </div>`;
    };

    root.innerHTML = `
      <div class="page-header">
        <div><h1>${hello}</h1><div class="sub">${u.fmtDate(today, 'long')}${todayW ? ` · Today: ${App.ui.typeTag(todayW.workout.type)} ${todayW.workout.distance ? u.fmtDist(todayW.workout.distance) : ''}` : ''}</div></div>
        <div class="actions">
          <button class="btn" id="manual">Add run</button>
          <button class="btn primary" id="sync">${App.importers.canSyncFolder() ? 'Sync COROS' : 'Import COROS files'}</button>
        </div>
      </div>

      ${worn.length ? `<div class="callout warn" style="margin-bottom:16px">Time for new shoes? ${worn.map((s) => `<a href="#/shoes/${s.id}"><b>${u.esc(App.shoes.label(s))}</b></a> has ${u.fmtDist(App.shoes.mileage(s), 0)}`).join(', ')}.</div>` : ''}

      <div class="grid cols-4">
        <div class="card"><div class="stat-label">This week</div><div class="stat-value">${u.fmtNum(u.dist(week.distance), 1)}<small>${u.unit()}</small></div>
          ${target ? `<div class="mt-8">${App.ui.progress((week.distance / target) * 100, week.distance >= target ? 'good' : '')}</div><div class="stat-sub">${Math.round((week.distance / target) * 100)}% of ${u.fmtDist(target, 0)} ${goal ? 'goal' : 'planned'}</div>` : `<div class="stat-sub">${week.count} runs · ${u.fmtHours(week.duration)}</div>`}</div>
        <div class="card"><div class="stat-label">${today.toLocaleDateString(undefined, { month: 'long' })}</div><div class="stat-value">${u.fmtNum(u.dist(month.distance), 1)}<small>${u.unit()}</small></div><div class="stat-sub">${month.count} runs · ${u.fmtHours(month.duration)}</div></div>
        <div class="card"><div class="stat-label">${today.getFullYear()} so far</div><div class="stat-value">${u.fmtNum(u.dist(ytd.distance), 0)}<small>${u.unit()}</small></div><div class="stat-sub">${ytd.count} runs · ${u.fmtHours(ytd.duration)}</div></div>
        <a class="card" href="#/performance" style="text-decoration:none"><div class="stat-label">Fitness · Form</div><div class="stat-value">${lastFit ? Math.round(lastFit.ctl) : '–'}<small>${lastFit ? (lastFit.tsb >= 0 ? '+' : '') + Math.round(lastFit.tsb) : ''}</small></div><div class="stat-sub">${vd ? `VDOT ${vd.vdot.toFixed(1)}` : 'See performance →'}</div></a>
      </div>

      <div class="card">
        <div class="card-header"><h2>This week</h2>${p ? `<a class="hint" href="#/plan">${u.esc(p.name)} →</a>` : '<a class="hint" href="#/plan">Build a training plan →</a>'}</div>
        <div class="week-strip">${days}</div>
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>Upcoming races</h2><a class="hint" href="#/races">All races →</a></div>
          ${nextRace ? raceBlock(nextRace, 'Next race') : '<p class="muted">No races planned. <a href="#/races">Add one</a></p>'}
          ${nextA && nextA !== nextRace ? `<div class="mt-16">${raceBlock(nextA, 'Next A race')}</div>` : ''}
          ${upcoming.length > 1 ? `<div class="list mt-12">${upcoming.filter((r) => r !== nextRace && r !== nextA).slice(0, 3).map((r) => `<a class="list-item" href="#/races"><span class="prio prio-${r.priority}">${r.priority}</span><div class="li-main"><div class="li-title">${u.esc(r.name)}</div><div class="li-sub">${u.fmtDate(u.parseISO(r.date))}</div></div><div class="li-right muted small">${u.relDays(u.daysBetween(today, u.parseISO(r.date)))}</div></a>`).join('')}</div>` : ''}
        </div>
        <div class="card">
          <div class="card-header"><h2>Recent runs</h2><a class="hint" href="#/runs">All runs →</a></div>
          ${recent.length ? `<div class="list">${recent.map((r) => `<a class="list-item" href="#/runs/${r.id}">
            <div class="li-main"><div class="li-title">${u.esc(r.name)}</div><div class="li-sub">${u.fmtDate(r.startTime, 'weekday')} · ${u.fmtDuration(r.duration)}${r.avgHr ? ` · ${r.avgHr} bpm` : ''}</div></div>
            <div class="li-right"><b>${u.fmtDist(r.distance, 2)}</b><div class="li-sub">${u.fmtPace(r.distance, r.duration)}</div></div></a>`).join('')}</div>` : '<p class="muted">No runs yet. <button class="link-btn" id="imp2">Import from COROS</button></p>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Weekly mileage</h2><a class="hint" href="#/mileage">Mileage →</a></div>
        ${App.charts.bar(weeks.map((w, i) => ({ label: u.fmtDate(w.start, 'short'), value: u.dist(w.distance), planned: u.dist(App.stats.plannedForWeek(w.start)), cls: i === weeks.length - 1 ? 'current' : '', tip: `Week of ${u.fmtDate(w.start, 'short')}: ${u.fmtDist(w.distance)} · ${w.count} runs` })), { height: 200, goal: goal ? u.dist(goal) : null, fmt: (v) => u.fmtNum(v, 0), labelEvery: 2 })}
      </div>`;

    root.querySelector('#manual').onclick = () => App.manualRunDialog();
    root.querySelector('#sync').onclick = async () => {
      if (App.importers.canSyncFolder() && (await App.store.getKV('syncDir'))) {
        try { await App.importers.syncFolder(); App.refresh(); } catch (e) { App.ui.toast(e.message); }
      } else if (App.importers.canSyncFolder()) {
        location.hash = '#/settings';
        App.ui.toast('Choose your COROS export folder to turn on one-click sync');
      } else {
        App.ui.importDialog();
      }
    };
    const imp2 = root.querySelector('#imp2');
    if (imp2) imp2.onclick = () => App.ui.importDialog();
  };
})(window.App);
