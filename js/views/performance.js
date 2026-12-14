/* Performance: fitness/fatigue/form, VO2max (VDOT) estimate, race predictions,
   training paces, personal records and trends. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};
  let range = 180;

  App.views.performance = function (root) {
    const runs = u.runs();
    if (!runs.length) {
      root.innerHTML = `<div class="page-header"><div><h1>Performance</h1></div></div>
        <div class="card empty"><h2>No runs yet</h2><p>Import your COROS runs to see fitness, VO2max, race predictions and records.</p>
        <div class="actions"><button class="btn primary" id="imp">Import runs</button></div></div>`;
      root.querySelector('#imp').onclick = () => App.ui.importDialog();
      return;
    }
    const M = App.metrics;
    const fit = M.fitnessSeries(range);
    const last = fit[fit.length - 1] || { ctl: 0, atl: 0, tsb: 0 };
    const weekAgo = fit[fit.length - 8];
    const ramp = weekAgo ? last.ctl - weekAgo.ctl : null;
    const vd = M.currentVdot();
    const prs = M.personalRecords();
    const prBy = Object.fromEntries(prs.map((p) => [p.distance, p]));
    const formText = last.tsb > 5 ? ['good', 'Fresh'] : last.tsb > -10 ? ['muted', 'Neutral'] : last.tsb > -30 ? ['warn', 'Productive fatigue'] : ['bad', 'Very fatigued'];
    const acwr = last.ctl > 0 ? last.atl / last.ctl : null;

    // VDOT trend: best per month, last 12 months
    const vdotMonths = [];
    for (let i = 11; i >= 0; i--) {
      const start = new Date(u.today().getFullYear(), u.today().getMonth() - i, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      const best = Math.max(0, ...App.stats.inRange(start, end, runs).map((r) => r.vdot || 0));
      vdotMonths.push({ start, v: best || null });
    }
    // Efficiency trend: easy-ish runs (>= 20 min with HR), last `range` days
    const efRuns = App.stats.inRange(u.addDays(u.today(), -range), u.addDays(u.today(), 1), runs).filter((r) => r.ef && r.duration >= 1200).reverse();
    // Weekly load
    const weeks = App.stats.weekly(16).map((w) => ({ ...w, load: u.sum(App.stats.inRange(w.start, u.addDays(w.start, 7), App.state.activities), (a) => a.load) }));
    // Intensity distribution (by average HR) last 28 days
    const zs = M.zones();
    const recent = App.stats.inRange(u.addDays(u.today(), -27), u.addDays(u.today(), 1), runs).filter((r) => r.avgHr);
    const zoneDist = zs.map(() => 0);
    recent.forEach((r) => { zoneDist[M.zoneIndex(r.avgHr, zs)] += r.duration || 0; });
    const zoneTotal = u.sum(zoneDist);

    const fitX = fit.map((_, i) => i);
    const fitTip = (i) => `${u.fmtDate(u.parseISO(fit[i].date), 'short')} · Fitness ${Math.round(fit[i].ctl)} · Fatigue ${Math.round(fit[i].atl)} · Form ${Math.round(fit[i].tsb)}`;

    root.innerHTML = `
      <div class="page-header">
        <div><h1>Performance</h1><div class="sub">Advanced metrics from your runs</div></div>
        <div class="seg">${[[90, '3 mo'], [180, '6 mo'], [365, '1 yr']].map(([d, l]) => `<button data-range="${d}" class="${range === d ? 'active' : ''}">${l}</button>`).join('')}</div>
      </div>

      <div class="grid cols-4">
        <div class="card" title="Chronic training load: 42-day weighted average of daily load"><div class="stat-label">Fitness (CTL) ⓘ</div><div class="stat-value">${Math.round(last.ctl)}</div>
          <div class="stat-sub">${ramp != null ? `<span class="${ramp >= 0 ? 'up' : 'down'}">${ramp >= 0 ? '+' : ''}${ramp.toFixed(1)}</span> in the last 7 days` : '&nbsp;'}</div></div>
        <div class="card" title="Acute training load: 7-day weighted average of daily load"><div class="stat-label">Fatigue (ATL) ⓘ</div><div class="stat-value">${Math.round(last.atl)}</div>
          <div class="stat-sub">${acwr != null ? `Acute:chronic ratio ${acwr.toFixed(2)}${acwr > 1.5 ? ' <span class="pill bad">High injury risk</span>' : acwr > 1.3 ? ' <span class="pill warn">Ramping fast</span>' : ''}` : '&nbsp;'}</div></div>
        <div class="card" title="Training stress balance: fitness minus fatigue"><div class="stat-label">Form (TSB) ⓘ</div><div class="stat-value">${Math.round(last.tsb)}</div>
          <div class="stat-sub"><span class="pill ${formText[0]}">${formText[1]}</span></div></div>
        <div class="card" title="Jack Daniels' VDOT, a VO2max estimate from your best effort in the last 120 days"><div class="stat-label">VO2max estimate (VDOT) ⓘ</div><div class="stat-value">${vd ? vd.vdot.toFixed(1) : '–'}</div>
          <div class="stat-sub">${vd ? `From <a href="#/runs/${vd.act.id}">${u.esc(vd.act.name)}</a>, ${u.fmtDate(vd.act.startTime, 'short')}` : 'Needs a run of at least 1 mile'}</div></div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Fitness, fatigue &amp; form</h2><span class="hint">Based on heart-rate training load (TRIMP)</span></div>
        ${App.charts.line(fitX, [
          { name: 'Fitness', values: fit.map((f) => f.ctl), color: 'var(--blue)', width: 2.4, area: true },
          { name: 'Fatigue', values: fit.map((f) => f.atl), color: 'var(--purple)', width: 1.4 },
          { name: 'Form', values: fit.map((f) => f.tsb), color: 'var(--warn)', width: 1.6, dash: '4 3' },
        ], { height: 260, zeroLine: true, niceY: true, fmtX: (i) => (fit[Math.round(i)] ? u.fmtDate(u.parseISO(fit[Math.round(i)].date), 'short') : ''), fmtY: (v) => Math.round(v), tip: fitTip })}
        ${App.charts.legend([['Fitness (CTL)', 'var(--blue)'], ['Fatigue (ATL)', 'var(--purple)'], ['Form (TSB)', 'var(--warn)']])}
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>Race predictions</h2><span class="hint">${vd ? `VDOT ${vd.vdot.toFixed(1)}` : ''}</span></div>
          ${vd ? `<div class="table-wrap"><table class="data"><thead><tr><th>Distance</th><th class="num">Predicted</th><th class="num">Pace</th><th class="num">Your PR</th></tr></thead><tbody>
            ${[[5000, '5K'], [10000, '10K'], [21097.5, 'Half marathon'], [42195, 'Marathon']].map(([D, l]) => {
              const t = M.predictTime(vd.vdot, D);
              const pr = prBy[D];
              return `<tr><td>${l}</td><td class="num"><b>${u.fmtDuration(t)}</b></td><td class="num">${u.fmtPace(D, t)}</td><td class="num">${pr ? `<a href="#/runs/${pr.act.id}">${u.fmtDuration(pr.time)}</a>` : '–'}</td></tr>`;
            }).join('')}</tbody></table></div>` : '<p class="muted">Run at least a mile to get predictions.</p>'}
          ${vd ? `<h3 class="mt-16" style="margin-bottom:6px">Training paces</h3>
            <div class="table-wrap"><table class="data"><tbody>${M.trainingPaces(vd.vdot).map(([l, p, p2]) => `<tr><td>${l}</td><td class="num"><b>${u.fmtPaceSec(p * u.unitM())}${p2 ? ' – ' + u.fmtPaceSec(p2 * u.unitM(), false) : ''}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        <div class="card">
          <div class="card-header"><h2>Personal records</h2><span class="hint">Fastest segments from any run</span></div>
          ${prs.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Distance</th><th class="num">Time</th><th class="num">Pace</th><th>Run</th></tr></thead><tbody>
            ${prs.map((p) => `<tr class="clickable" data-run="${p.act.id}"><td>${p.label}</td><td class="num"><b>${u.fmtDuration(p.time)}</b></td><td class="num">${u.fmtPace(p.distance, p.time)}</td><td class="muted">${u.fmtDate(p.act.startTime)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">Records come from runs imported with GPS or distance data.</p>'}
        </div>
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>Weekly training load</h2><span class="hint">Last 16 weeks</span></div>
          ${App.charts.bar(weeks.map((w, i) => ({ label: u.fmtDate(w.start, 'short'), value: w.load, cls: i === weeks.length - 1 ? 'current' : '', tip: `Week of ${u.fmtDate(w.start, 'short')}: load ${Math.round(w.load)} · ${u.fmtDist(w.distance)}` })), { width: 420, height: 230, labelEvery: 4 })}
        </div>
        <div class="card">
          <div class="card-header"><h2>Intensity, last 4 weeks</h2><span class="hint">Run time by average heart-rate zone</span></div>
          ${zoneTotal ? `<div class="zones">${zs.map((z, i) => {
            const pct = (zoneDist[i] / zoneTotal) * 100;
            return `<div class="zone-row"><div><b>${z.name.split(' ')[0]}</b> <span class="muted">${z.name.split(' ').slice(1).join(' ')}</span></div><div class="bar-track"><div class="z${i + 1}" style="width:${pct}%"></div></div><div class="num" style="text-align:right">${Math.round(pct)}%</div></div>`;
          }).join('')}</div>
          <p class="hint mt-12">${(() => { const easy = ((zoneDist[0] + zoneDist[1]) / zoneTotal) * 100; return easy >= 75 ? `${Math.round(easy)}% easy (Z1–Z2). That's a well-balanced, mostly-easy mix.` : `${Math.round(easy)}% easy (Z1–Z2). Most coaches suggest about 80% easy running.`; })()}</p>` : '<p class="muted">No heart-rate data in the last 4 weeks.</p>'}
        </div>
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>VDOT trend</h2><span class="hint">Best per month</span></div>
          ${App.charts.line(vdotMonths.map((_, i) => i), [{ values: vdotMonths.map((m) => m.v), color: 'var(--accent)', width: 2.2 }], { width: 420, height: 220, fmtX: (i) => vdotMonths[Math.round(i)]?.start.toLocaleDateString(undefined, { month: 'short' }) || '', fmtY: (v) => v.toFixed(0), tip: (i) => `${u.fmtDate(vdotMonths[i].start, 'month')}: ${vdotMonths[i].v ? vdotMonths[i].v.toFixed(1) : 'no data'}` })}
        </div>
        <div class="card">
          <div class="card-header"><h2>Aerobic efficiency</h2><span class="hint">Speed per heartbeat; rising = getting fitter</span></div>
          ${efRuns.length > 1 ? App.charts.line(efRuns.map((r) => Date.parse(r.startTime)), [
            { values: efRuns.map((r) => r.ef), color: 'var(--faint)', width: 1 },
            { values: efRuns.map((_, i) => { const w = efRuns.slice(Math.max(0, i - 6), i + 1); return u.sum(w, (r) => r.ef) / w.length; }), color: 'var(--good)', width: 2.4 },
          ], { width: 420, height: 220, fmtX: (t) => u.fmtDate(t, 'short'), fmtY: (v) => v.toFixed(2), tip: (i) => `${efRuns[i].name}, ${u.fmtDate(efRuns[i].startTime, 'short')}: EF ${efRuns[i].ef.toFixed(2)}` }) : '<p class="muted">Needs runs over 20 minutes with heart rate.</p>'}
        </div>
      </div>`;

    root.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => { range = Number(b.dataset.range); App.refresh(); }));
    App.views.bindRunsTable(root);
  };
})(window.App);
