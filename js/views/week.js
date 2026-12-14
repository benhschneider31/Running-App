/* This week: the training plan's runs for one week as a calendar (with the time
   and place of each run), what has been done so far, and the key fitness numbers. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  const ICON = {
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.3 1.6"/></svg>',
    pin: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.6s4.7-4.3 4.7-8.1a4.7 4.7 0 0 0-9.4 0c0 3.8 4.7 8.1 4.7 8.1z"/><circle cx="8" cy="6.5" r="1.6"/></svg>',
  };

  /** Which Daniels pace each kind of workout uses. */
  const PACE_FOR = { easy: 'Easy', recovery: 'Easy', long: 'Easy', tempo: 'Threshold', intervals: 'Interval', hills: 'Repetition', fartlek: 'Repetition' };
  const PACE_USE = {
    Easy: 'Easy, recovery and long runs',
    Marathon: 'Marathon-pace segments',
    Threshold: 'Tempo runs, cruise intervals',
    Interval: 'Intervals of 3–5 minutes',
    Repetition: 'Short fast reps, hills, strides',
  };

  const formStatus = (tsb) => (tsb > 5 ? ['good', 'Fresh'] : tsb > -10 ? ['muted', 'Neutral'] : tsb > -30 ? ['warn', 'Productive fatigue'] : ['bad', 'Very fatigued']);
  const acwrStatus = (r) => (r > 1.5 ? ['bad', 'High injury risk'] : r > 1.3 ? ['warn', 'Ramping fast'] : r >= 0.8 ? ['good', 'Sweet spot'] : ['muted', 'Easing off']);
  const signed = (v, d = 1) => `${v >= 0 ? '+' : '−'}${u.fmtNum(Math.abs(v), d)}`;

  App.views.week = function (root, param) {
    const S = App.state;
    const today = u.today();
    const ws = u.weekStart(param ? u.parseISO(param) : today);
    const we = u.addDays(ws, 6);
    const thisWeek = u.weekStart(today);
    const isThisWeek = +ws === +thisWeek;
    const isPastWeek = we < today;
    const isFutureWeek = ws > today;
    const p = App.plan.active();
    const byDay = u.runsByDay();
    const weekHash = (d) => (+d === +thisWeek ? '#/week' : `#/week/${u.iso(d)}`);

    /* ----- the plan's days for this week ----- */
    const slot = (d) => {
      if (!p) return null;
      const idx = u.daysBetween(u.parseISO(p.startDate), d);
      return idx >= 0 && idx < p.weeks.length * 7 ? { week: Math.floor(idx / 7), day: idx % 7 } : null;
    };
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = u.addDays(ws, i);
      const s = slot(d);
      const w = s ? p.weeks[s.week].days[s.day] : null;
      const runs = (byDay.get(u.iso(d)) || []).slice().sort((a, b) => (a.startTime < b.startTime ? -1 : 1));
      const actual = u.sum(runs, (r) => r.distance);
      const isToday = +d === +today, isPast = d < today;
      const isRun = !!w && w.type !== 'rest' && w.type !== 'cross';
      return { d, s, w, runs, actual, isToday, isPast, isRun, status: actual ? 'done' : isPast && isRun ? 'missed' : '' };
    });
    const planWeek = days.find((x) => x.s)?.s.week;
    const wk = planWeek != null ? p.weeks[planWeek] : null;

    /* ----- this week's numbers ----- */
    const tot = App.stats.totals(App.stats.inRange(ws, u.addDays(ws, 7)));
    const planned = u.sum(days, (x) => (x.w && x.w.distance) || 0);
    const goal = S.settings.weeklyGoal || 0;
    const target = planned || goal;
    const runDays = days.filter((x) => x.isRun);
    const runDaysDone = runDays.filter((x) => x.actual).length;
    const toDo = days.filter((x) => x.isRun && !x.actual && !x.isPast);
    const nextUp = toDo[0];
    const loadIn = (from) => {
      const a = +from, b = +u.addDays(from, 7);
      return u.sum(S.activities.filter((x) => { const t = Date.parse(x.startTime); return t >= a && t < b; }), (x) => x.load);
    };
    const load = loadIn(ws);
    const lastLoad = loadIn(u.addDays(ws, -7));
    const avg4 = u.sum([1, 2, 3, 4], (i) => loadIn(u.addDays(ws, -7 * i))) / 4;

    /* ----- fitness, as of today (or the end of a past week) ----- */
    const ref = isPastWeek ? we : today;
    const fit = App.metrics.fitnessSeries(Math.max(60, u.daysBetween(u.addDays(ws, -45), today) + 1));
    const at = (d) => fit.find((f) => f.date === u.iso(d));
    const cur = at(ref) || fit[fit.length - 1] || null;
    const before = at(u.addDays(ws, -1));
    const ramp = cur && before && !isFutureWeek ? cur.ctl - before.ctl : null;
    const acwr = cur && cur.ctl > 0 ? cur.atl / cur.ctl : null;
    const vd = App.metrics.currentVdot();
    const nextRace = App.races.upcoming().find((r) => r.priority === 'A') || App.races.upcoming()[0];
    const trend = fit.filter((f) => f.date > u.iso(u.addDays(ref, -42)) && f.date <= u.iso(ref));

    /* ----- calendar ----- */
    const cell = (x) => {
      const { d, w, runs } = x;
      const time = w ? App.plan.fmtTime(w.time) : '';
      const place = w ? (w.location || '').trim() : '';
      const showMeta = w && w.type !== 'rest' && (!x.isPast || time || place);
      const cls = ['wk-day', x.isToday && 'today', x.status, x.isPast && 'past'].filter(Boolean).join(' ');
      const attrs = x.s ? `role="button" tabindex="0" data-week="${x.s.week}" data-day="${x.s.day}" aria-label="Edit ${u.DOW_LONG[d.getDay()]}"` : '';
      return `<div class="${cls}" ${attrs}>
        <div class="wd-head"><span class="wd-dow">${u.DOW[d.getDay()]}</span><span class="wd-date">${d.getDate()}</span>${x.isToday ? '<span class="wd-today">Today</span>' : ''}</div>
        ${w ? `<div class="wd-plan">${App.ui.typeTag(w.type)}${w.distance ? `<span class="wd-dist">${u.fmtDist(w.distance)}</span>` : ''}</div>
          ${w.desc ? `<div class="wd-desc">${u.esc(w.desc)}</div>` : ''}`
          : `<div class="wd-none">${x.s ? '+ Add a run' : p ? 'Outside your plan' : 'No plan'}</div>`}
        ${showMeta ? `<div class="wd-meta">
          <div class="wd-line${time ? '' : ' unset'}" data-focus="time">${ICON.clock}<span>${time || 'Add time'}</span></div>
          <div class="wd-line${place ? '' : ' unset'}" data-focus="location">${ICON.pin}<span>${place ? u.esc(place) : 'Add location'}</span></div>
        </div>` : ''}
        ${runs.length ? `<div class="wd-done">${runs.map((r) => `<a class="wd-run" href="#/runs/${r.id}" title="${u.esc(r.name)}">✓ ${u.fmtDist(r.distance, 2)} · ${u.fmtPace(r.distance, r.duration)}</a>`).join('')}</div>`
          : x.status === 'missed' ? '<div class="wd-missed">Not done</div>' : ''}
      </div>`;
    };

    /* ----- pieces ----- */
    const title = isThisWeek ? 'This week' : ws.getTime() === u.addDays(thisWeek, 7).getTime() ? 'Next week' : ws.getTime() === u.addDays(thisWeek, -7).getTime() ? 'Last week' : `Week of ${u.fmtDate(ws, 'short')}`;
    const planInfo = wk ? ` · <a href="#/plan">${u.esc(p.name)}</a>, week ${planWeek + 1} of ${p.weeks.length}${wk.label ? ` (${u.esc(wk.label)})` : ''}` : '';
    const raceInfo = nextRace ? ` · ${u.daysBetween(today, u.parseISO(nextRace.date))} days to <a href="#/races">${u.esc(nextRace.name)}</a>` : '';
    const fitTip = (i) => `${u.fmtDate(u.parseISO(trend[i].date), 'short')} · Fitness ${Math.round(trend[i].ctl)} · Fatigue ${Math.round(trend[i].atl)} · Form ${Math.round(trend[i].tsb)}${trend[i].load ? ` · Load ${Math.round(trend[i].load)}` : ''}`;
    const paceDays = {};
    for (const x of days) {
      const k = x.w && PACE_FOR[x.w.type];
      if (k) (paceDays[k] = paceDays[k] || []).push(u.DOW[x.d.getDay()]);
    }
    const fs = cur ? formStatus(cur.tsb) : null;
    const as = acwr != null ? acwrStatus(acwr) : null;
    const pred = vd && nextRace && nextRace.distance ? App.metrics.predictTime(vd.vdot, nextRace.distance) : null;

    let card4;
    if (isPastWeek) {
      card4 = `<div class="card"><div class="stat-label">Plan completion</div>
        <div class="stat-value">${runDays.length ? Math.round((runDaysDone / runDays.length) * 100) + '<small>%</small>' : '–'}</div>
        <div class="stat-sub">${runDays.length ? `${runDaysDone} of ${runDays.length} planned runs done` : 'No runs were planned'}</div></div>`;
    } else {
      card4 = `<div class="card"><div class="stat-label">Still to run</div>
        <div class="stat-value">${u.fmtNum(u.dist(u.sum(toDo, (x) => x.w.distance || 0)), 1)}<small>${u.unit()}</small></div>
        <div class="stat-sub">${toDo.length ? `${toDo.length} run${toDo.length > 1 ? 's' : ''} left · next ${nextUp.isToday ? 'today' : u.DOW[nextUp.d.getDay()]}${App.plan.whenWhere(nextUp.w) ? ', ' + u.esc(App.plan.whenWhere(nextUp.w)) : ''}` : runDays.length ? 'All planned runs done' : 'No runs planned'}</div></div>`;
    }

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>${title}</h1>
          <div class="sub">${u.fmtDate(ws, 'weekday')} – ${u.fmtDate(we, 'weekday')}${planInfo}${raceInfo}</div>
        </div>
        <div class="actions">
          <a class="btn" href="${weekHash(u.addDays(ws, -7))}" aria-label="Previous week">‹ Prev</a>
          ${isThisWeek ? '' : '<a class="btn" href="#/week">This week</a>'}
          <a class="btn" href="${weekHash(u.addDays(ws, 7))}" aria-label="Next week">Next ›</a>
        </div>
      </div>

      ${!p ? `<div class="callout" style="margin-bottom:16px">You don't have a training plan yet. <a href="#/plan"><b>Build one</b></a> to see each day's run here and set where and when you'll do it.</div>` : ''}

      <div class="card">
        <div class="card-header"><h2>Runs this week</h2><span class="hint">${p ? 'Click a day to set its time and location, or change the run' : ''}</span></div>
        <div class="wk-cal">${days.map(cell).join('')}</div>
        ${wk && wk.notes ? `<p class="hint mt-12"><b>Week notes:</b> ${u.esc(wk.notes)}</p>` : ''}
      </div>

      <div class="grid cols-4">
        <div class="card"><div class="stat-label">Distance</div>
          <div class="stat-value">${u.fmtNum(u.dist(tot.distance), 1)}<small>${target ? `/ ${u.fmtNum(u.dist(target), 1)} ` : ''}${u.unit()}</small></div>
          ${target ? `<div class="mt-8">${App.ui.progress((tot.distance / target) * 100, tot.distance >= target ? 'good' : '')}</div>` : ''}
          <div class="stat-sub">${planned ? `${Math.round((tot.distance / planned) * 100)}% of planned` : goal ? `${Math.round((tot.distance / goal) * 100)}% of your weekly goal` : 'No plan or goal this week'}${planned && goal ? ` · goal ${u.fmtDist(goal, 0)}` : ''}</div></div>
        <div class="card"><div class="stat-label">Time running</div>
          <div class="stat-value">${u.fmtHours(tot.duration)}</div>
          <div class="stat-sub">${tot.count} run${tot.count === 1 ? '' : 's'}${tot.longest ? ` · longest ${u.fmtDist(tot.longest)}` : ''}${tot.ascent ? ` · ${u.fmtElev(tot.ascent)} climb` : ''}</div></div>
        <div class="card" title="Heart-rate training load (TRIMP) from this week's activities"><div class="stat-label">Training load ⓘ</div>
          <div class="stat-value">${Math.round(load)}</div>
          <div class="stat-sub">Last week ${Math.round(lastLoad)} · 4-week avg ${Math.round(avg4)}</div></div>
        ${card4}
      </div>

      <div class="section-head"><h2>Fitness &amp; readiness</h2><span class="hint">${isPastWeek ? `At the end of this week (${u.fmtDate(we, 'short')})` : 'As of today'} · <a href="#/performance">More on Performance →</a></span></div>
      <div class="grid cols-4">
        <div class="card" title="Chronic training load: 42-day weighted average of daily load"><div class="stat-label">Fitness (CTL) ⓘ</div>
          <div class="stat-value">${cur ? Math.round(cur.ctl) : '–'}</div>
          <div class="stat-sub">${ramp != null ? `<span class="${ramp >= 0 ? 'up' : 'down'}">${signed(ramp)}</span> this week${ramp > 8 ? ' <span class="pill warn">Big jump</span>' : ''}` : isFutureWeek ? 'Your fitness today' : 'Builds over about 6 weeks'}</div></div>
        <div class="card" title="Acute training load: 7-day weighted average of daily load"><div class="stat-label">Fatigue (ATL) ⓘ</div>
          <div class="stat-value">${cur ? Math.round(cur.atl) : '–'}</div>
          <div class="stat-sub">${as ? `Acute:chronic ${acwr.toFixed(2)} <span class="pill ${as[0]}">${as[1]}</span>` : '&nbsp;'}</div></div>
        <div class="card" title="Training stress balance: fitness minus fatigue. Positive = fresh, negative = tired"><div class="stat-label">Form (TSB) ⓘ</div>
          <div class="stat-value">${cur ? (cur.tsb >= 0 ? '+' : '') + Math.round(cur.tsb) : '–'}</div>
          <div class="stat-sub">${fs ? `<span class="pill ${fs[0]}">${fs[1]}</span>` : '&nbsp;'}</div></div>
        <div class="card" title="Daniels VDOT from your best run in the last 120 days"><div class="stat-label">VDOT ⓘ</div>
          <div class="stat-value">${vd ? vd.vdot.toFixed(1) : '–'}</div>
          <div class="stat-sub">${pred ? `${u.esc(nextRace.name)}: ~${u.fmtDuration(pred)}` : vd ? `Half ~${u.fmtDuration(App.metrics.predictTime(vd.vdot, 21097.5))} · 10K ~${u.fmtDuration(App.metrics.predictTime(vd.vdot, 10000))}` : 'Needs a run with heart rate'}</div></div>
      </div>

      <div class="grid cols-2" style="margin-top:16px">
        <div class="card">
          <div class="card-header"><h2>Last 6 weeks</h2><span class="hint">Fitness, fatigue and form</span></div>
          ${trend.length > 1 ? App.charts.line(trend.map((_, i) => i), [
            { name: 'Fitness', values: trend.map((f) => f.ctl), color: 'var(--blue)', width: 2.4, area: true },
            { name: 'Fatigue', values: trend.map((f) => f.atl), color: 'var(--purple)', width: 1.4 },
            { name: 'Form', values: trend.map((f) => f.tsb), color: 'var(--warn)', width: 1.6, dash: '4 3' },
          ], { width: 420, height: 210, zeroLine: true, niceY: true, fmtX: (i) => (trend[Math.round(i)] ? u.fmtDate(u.parseISO(trend[Math.round(i)].date), 'short') : ''), fmtY: (v) => Math.round(v), tip: fitTip })
            + App.charts.legend([['Fitness', 'var(--blue)'], ['Fatigue', 'var(--purple)'], ['Form', 'var(--warn)']])
            : '<p class="muted">Import runs with heart rate to see your fitness trend.</p>'}
        </div>
        <div class="card">
          <div class="card-header"><h2>Training paces</h2><span class="hint">${vd ? `From VDOT ${vd.vdot.toFixed(1)}` : ''}</span></div>
          ${vd ? `<div class="table-wrap"><table class="data"><thead><tr><th>Pace</th><th class="num">Target</th><th>Use for</th><th>This week</th></tr></thead><tbody>
            ${App.metrics.trainingPaces(vd.vdot).map(([l, pc, pc2]) => `<tr><td>${l}</td><td class="num"><b>${u.fmtPaceSec(pc * u.unitM())}${pc2 ? ' – ' + u.fmtPaceSec(pc2 * u.unitM(), false) : ''}</b></td>
              <td class="muted small">${PACE_USE[l] || ''}</td><td>${paceDays[l] ? paceDays[l].join(', ') : '<span class="muted">–</span>'}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">Paces appear once you have a run with heart rate and distance from the last 120 days.</p>'}
        </div>
      </div>`;

    /* ----- editing a day ----- */
    const open = (el, focus) => p && el.dataset.week != null && App.plan.editDay(p, Number(el.dataset.week), Number(el.dataset.day), { focus });
    root.querySelectorAll('.wk-day[data-week]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('a')) return; // links to runs
        open(el, e.target.closest('[data-focus]')?.dataset.focus);
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(el); }
      });
    });
  };
})(window.App);
