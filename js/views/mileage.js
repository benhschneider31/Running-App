/* Mileage tracking + shared totals helpers (App.stats). */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  const stats = {
    totals(runs) {
      return {
        distance: u.sum(runs, (r) => r.distance),
        duration: u.sum(runs, (r) => r.duration),
        ascent: u.sum(runs, (r) => r.ascent),
        count: runs.length,
        longest: runs.reduce((m, r) => Math.max(m, r.distance || 0), 0),
      };
    },
    inRange(from, to, runs = u.runs()) {
      const a = +from, b = +to;
      return runs.filter((r) => { const t = Date.parse(r.startTime); return t >= a && t < b; });
    },
    weekly(n) {
      const runs = u.runs();
      const cur = u.weekStart(u.today());
      const out = [];
      for (let i = n - 1; i >= 0; i--) {
        const start = u.addDays(cur, -7 * i);
        out.push({ start, ...stats.totals(stats.inRange(start, u.addDays(start, 7), runs)) });
      }
      return out;
    },
    monthly(n) {
      const runs = u.runs();
      const cur = u.monthStart(u.today());
      const out = [];
      for (let i = n - 1; i >= 0; i--) {
        const start = new Date(cur.getFullYear(), cur.getMonth() - i, 1);
        const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
        out.push({ start, ...stats.totals(stats.inRange(start, end, runs)) });
      }
      return out;
    },
    yearly() {
      const by = new Map();
      for (const r of u.runs()) {
        const y = new Date(r.startTime).getFullYear();
        if (!by.has(y)) by.set(y, []);
        by.get(y).push(r);
      }
      return [...by.entries()].sort((a, b) => b[0] - a[0]).map(([year, runs]) => ({ year, ...stats.totals(runs) }));
    },
    /** planned distance for a week starting at `start` from the active plan */
    plannedForWeek(start) {
      if (!App.plan) return 0;
      let total = 0;
      for (let i = 0; i < 7; i++) {
        const w = App.plan.workoutOn(u.addDays(start, i));
        if (w && w.workout.distance) total += w.workout.distance;
      }
      return total;
    },
  };
  App.stats = stats;

  App.views.mileage = function (root) {
    const runs = u.runs();
    const goal = App.state.settings.weeklyGoal;
    const today = u.today();
    const ws = u.weekStart(today);
    const thisWeek = stats.totals(stats.inRange(ws, u.addDays(ws, 7)));
    const lastWeek = stats.totals(stats.inRange(u.addDays(ws, -7), ws));
    const weeks = stats.weekly(26);
    const last4 = weeks.slice(-5, -1);
    const avg4 = u.sum(last4, (w) => w.distance) / 4;
    const month = stats.totals(stats.inRange(u.monthStart(today), u.addDays(today, 1)));
    const ytd = stats.totals(stats.inRange(new Date(today.getFullYear(), 0, 1), u.addDays(today, 1)));
    const all = stats.totals(runs);
    const months = stats.monthly(12);
    const years = stats.yearly();
    const d = (m) => u.fmtNum(u.dist(m), 1);
    const unit = u.unit();

    const weekBars = weeks.map((w, i) => ({
      label: u.fmtDate(w.start, 'short'),
      value: u.dist(w.distance),
      planned: u.dist(stats.plannedForWeek(w.start)) || 0,
      cls: i === weeks.length - 1 ? 'current' : '',
      tip: `Week of ${u.fmtDate(w.start, 'short')}: ${d(w.distance)} ${unit} · ${w.count} runs${stats.plannedForWeek(w.start) ? ` · planned ${d(stats.plannedForWeek(w.start))}` : ''}`,
    }));
    const monthBars = months.map((m, i) => ({
      label: m.start.toLocaleDateString(undefined, { month: 'short' }),
      value: u.dist(m.distance),
      cls: i === months.length - 1 ? 'current' : '',
      tip: `${u.fmtDate(m.start, 'month')}: ${d(m.distance)} ${unit} · ${m.count} runs`,
    }));
    const goalPct = goal ? (thisWeek.distance / goal) * 100 : null;
    const change = lastWeek.distance ? ((thisWeek.distance - lastWeek.distance) / lastWeek.distance) * 100 : null;

    root.innerHTML = `
      <div class="page-header">
        <div><h1>Mileage</h1><div class="sub">${all.count} runs · ${u.fmtDist(all.distance, 0)} all time</div></div>
        <div class="actions"><button class="btn" id="set-goal">${goal ? `Weekly goal: ${u.fmtDist(goal, 0)}` : 'Set weekly goal'}</button></div>
      </div>

      <div class="grid cols-4">
        <div class="card">
          <div class="stat-label">This week</div>
          <div class="stat-value">${d(thisWeek.distance)}<small>${unit}</small></div>
          ${goal ? `<div class="mt-8">${App.ui.progress(goalPct, goalPct >= 100 ? 'good' : '')}</div><div class="stat-sub">${Math.round(goalPct)}% of ${u.fmtDist(goal, 0)} goal</div>` : `<div class="stat-sub">${thisWeek.count} runs · ${u.fmtHours(thisWeek.duration)}</div>`}
        </div>
        <div class="card">
          <div class="stat-label">Last week</div>
          <div class="stat-value">${d(lastWeek.distance)}<small>${unit}</small></div>
          <div class="stat-sub">${lastWeek.count} runs · ${u.fmtHours(lastWeek.duration)}</div>
        </div>
        <div class="card">
          <div class="stat-label">4-week average</div>
          <div class="stat-value">${d(avg4)}<small>${unit}/wk</small></div>
          <div class="stat-sub">${change == null ? '&nbsp;' : `This week vs last: <span class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : ''}${Math.round(change)}%</span>`}</div>
        </div>
        <div class="card">
          <div class="stat-label">${today.getFullYear()} so far</div>
          <div class="stat-value">${u.fmtNum(u.dist(ytd.distance), 0)}<small>${unit}</small></div>
          <div class="stat-sub">${ytd.count} runs · ${u.fmtHours(ytd.duration)}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Weekly mileage</h2><span class="hint">Last 26 weeks</span></div>
        ${App.charts.bar(weekBars, { height: 240, goal: goal ? u.dist(goal) : null, fmt: (v) => u.fmtNum(v, 0), labelEvery: 4 })}
        ${App.charts.legend([['Actual', 'var(--accent)'], ...(weekBars.some((b) => b.planned) ? [['Planned', 'var(--blue)', true]] : []), ...(goal ? [['Weekly goal', 'var(--good)']] : [])])}
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>Monthly mileage</h2><span class="hint">Last 12 months</span></div>
          ${App.charts.bar(monthBars, { width: 420, height: 230, fmt: (v) => u.fmtNum(v, 0), labelEvery: 2 })}
        </div>
        <div class="card">
          <div class="card-header"><h2>By year</h2></div>
          ${years.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Year</th><th class="num">Distance</th><th class="num">Runs</th><th class="num">Time</th><th class="num">Avg/week</th><th class="num">Longest</th></tr></thead>
            <tbody>${years.map((y) => {
              const weeksIn = y.year === today.getFullYear() ? Math.max(1, u.daysBetween(new Date(y.year, 0, 1), today) / 7) : 52.18;
              return `<tr><td>${y.year}</td><td class="num">${u.fmtDist(y.distance, 0)}</td><td class="num">${y.count}</td><td class="num">${u.fmtHours(y.duration)}</td><td class="num">${u.fmtDist(y.distance / weeksIn, 1)}</td><td class="num">${u.fmtDist(y.longest, 1)}</td></tr>`;
            }).join('')}</tbody></table></div>` : '<p class="muted">No runs yet.</p>'}
          <div class="stat-grid mt-16">
            <div><div class="stat-label">This month</div><div class="stat-value">${d(month.distance)}<small>${unit}</small></div></div>
            <div><div class="stat-label">All time</div><div class="stat-value">${u.fmtNum(u.dist(all.distance), 0)}<small>${unit}</small></div></div>
            <div><div class="stat-label">Longest run</div><div class="stat-value">${d(all.longest)}<small>${unit}</small></div></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Week by week</h2></div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Week of</th><th class="num">Distance</th><th class="num">Planned</th><th class="num">Runs</th><th class="num">Time</th><th class="num">Avg pace</th><th class="num">Longest</th><th class="num">Climb</th></tr></thead>
          <tbody>${weeks.slice().reverse().map((w) => {
            const p = stats.plannedForWeek(w.start);
            return `<tr><td>${u.fmtDate(w.start, 'medium')}</td><td class="num"><b>${u.fmtDist(w.distance)}</b></td><td class="num">${p ? u.fmtDist(p) : '–'}</td><td class="num">${w.count}</td><td class="num">${u.fmtHours(w.duration)}</td><td class="num">${u.fmtPace(w.distance, w.duration)}</td><td class="num">${w.longest ? u.fmtDist(w.longest) : '–'}</td><td class="num">${u.fmtElev(w.ascent)}</td></tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>`;

    root.querySelector('#set-goal').onclick = () => {
      App.ui.modal({
        title: 'Weekly mileage goal',
        body: App.ui.field(`Goal (${unit} per week)`, `<input name="goal" type="number" min="0" step="0.5" value="${u.distInput(goal, 1)}" placeholder="e.g. 30">`) +
          `<p class="hint mt-8">Leave empty to turn off the goal.</p>`,
        onSubmit: async (fd) => {
          App.state.settings.weeklyGoal = u.toMeters(fd.get('goal')) || null;
          await App.store.save('settings');
          App.refresh();
        },
      });
    };
  };
})(window.App);
