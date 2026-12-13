/* Races: upcoming races in date order, A/B priority, goals, results. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  const races = {
    sorted: () => App.state.races.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    upcoming: () => races.sorted().filter((r) => u.parseISO(r.date) >= u.today()),
    past: () => races.sorted().filter((r) => u.parseISO(r.date) < u.today()).reverse(),
    distanceLabel(r) {
      const preset = App.metrics.RACE_DISTANCES.find(([, m]) => r.distance && Math.abs(m - r.distance) < 1);
      return preset ? preset[0] : r.distance ? u.fmtDist(r.distance, 1) : '';
    },
    /** A run on race day that's close to the race distance. */
    matchingRun(r) {
      const sameDay = u.runs().filter((a) => u.iso(a.startTime) === r.date);
      if (!sameDay.length) return null;
      if (!r.distance) return sameDay[0];
      return sameDay.sort((a, b) => Math.abs(a.distance - r.distance) - Math.abs(b.distance - r.distance))[0];
    },
  };
  App.races = races;

  let filter = 'all';

  function raceDialog(existing) {
    const r = existing || { name: '', date: '', priority: 'A', distance: 21097.5, location: '', url: '', goalTime: null, goals: [], notes: '', resultTime: null };
    const preset = App.metrics.RACE_DISTANCES.find(([, m]) => r.distance && Math.abs(m - r.distance) < 1);
    const isPast = r.date && u.parseISO(r.date) < u.today();
    const body = `<div class="form-grid">
      ${App.ui.field('Race name', `<input name="name" required value="${u.esc(r.name)}" placeholder="e.g. City Half Marathon">`, 'full')}
      ${App.ui.field('Date', `<input name="date" type="date" required value="${r.date}">`)}
      <div class="field"><span>Priority</span>
        <div class="seg">
          <label><input type="radio" name="priority" value="A" ${r.priority !== 'B' ? 'checked' : ''}><span>A race</span></label>
          <label><input type="radio" name="priority" value="B" ${r.priority === 'B' ? 'checked' : ''}><span>B race</span></label>
        </div>
      </div>
      ${App.ui.field('Distance', `<select name="preset">${App.metrics.RACE_DISTANCES.map(([l, m]) => `<option value="${m}" ${preset && preset[1] === m ? 'selected' : ''}>${l}</option>`).join('')}<option value="custom" ${!preset ? 'selected' : ''}>Other distance…</option></select>`)}
      ${App.ui.field(`Custom distance (${u.unit()})`, `<input name="custom" type="number" min="0" step="0.01" value="${!preset ? u.distInput(r.distance, 2) : ''}">`, 'custom-dist')}
      ${App.ui.field('Goal time (h:mm:ss)', `<input name="goalTime" placeholder="1:45:00" value="${r.goalTime ? u.fmtDuration(r.goalTime, true) : ''}">`)}
      ${App.ui.field('Location', `<input name="location" value="${u.esc(r.location)}" placeholder="City, State">`)}
      ${App.ui.field('Other goals (one per line)', `<textarea name="goals" placeholder="Negative split&#10;Run the hills strong&#10;Fuel every 30 min">${u.esc((r.goals || []).map((g) => g.text).join('\n'))}</textarea>`, 'full')}
      ${App.ui.field('Website', `<input name="url" type="url" value="${u.esc(r.url)}" placeholder="https://">`, 'full')}
      ${App.ui.field('Notes', `<textarea name="notes">${u.esc(r.notes)}</textarea>`, 'full')}
      ${App.ui.field('Result time (after the race)', `<input name="resultTime" placeholder="h:mm:ss" value="${r.resultTime ? u.fmtDuration(r.resultTime, true) : ''}">`, isPast ? '' : 'full')}
    </div>`;
    App.ui.modal({
      title: existing ? 'Edit race' : 'Add race',
      body,
      extra: existing ? [{ label: 'Delete race', cls: 'danger', onClick: async () => {
        if (!App.ui.confirm(`Delete ${r.name}?`)) return false;
        App.state.races = App.state.races.filter((x) => x.id !== r.id);
        await App.store.save('races'); App.refresh();
      } }] : [],
      onOpen(form) {
        const sync = () => { form.querySelector('.custom-dist').style.display = form.preset.value === 'custom' ? '' : 'none'; };
        form.preset.addEventListener('change', sync); sync();
      },
      onSubmit: async (fd) => {
        const name = String(fd.get('name') || '').trim();
        const date = String(fd.get('date') || '');
        if (!name || !date) { App.ui.toast('A race needs a name and a date'); return false; }
        const presetVal = String(fd.get('preset'));
        const distance = presetVal === 'custom' ? u.toMeters(fd.get('custom')) : Number(presetVal);
        const goalTime = u.parseDuration(fd.get('goalTime'));
        if (fd.get('goalTime') && goalTime == null) { App.ui.toast('Goal time should look like 1:45:00'); return false; }
        const oldGoals = new Map((r.goals || []).map((g) => [g.text, g.done]));
        const goals = String(fd.get('goals') || '').split('\n').map((t) => t.trim()).filter(Boolean).map((text) => ({ text, done: !!oldGoals.get(text) }));
        const data = {
          name, date, distance, goalTime, goals,
          priority: fd.get('priority') === 'B' ? 'B' : 'A',
          location: String(fd.get('location') || '').trim(),
          url: String(fd.get('url') || '').trim(),
          notes: String(fd.get('notes') || '').trim(),
          resultTime: u.parseDuration(fd.get('resultTime')),
        };
        if (existing) Object.assign(existing, data);
        else App.state.races.push({ id: u.uid(), createdAt: new Date().toISOString(), ...data });
        await App.store.save('races');
        App.refresh();
      },
    });
  }

  function timeline(list) {
    if (!list.length) return '';
    const today = u.today();
    const lastDate = u.parseISO(list[list.length - 1].date);
    const end = u.addDays(lastDate, Math.max(14, u.daysBetween(today, lastDate) * 0.06));
    const span = Math.max(1, u.daysBetween(today, end));
    const pos = (d) => (u.daysBetween(today, d) / span) * 100;
    let ticks = '';
    for (let m = new Date(today.getFullYear(), today.getMonth() + 1, 1); m <= end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const step = span > 400 ? 3 : 1;
      if (m.getMonth() % step) continue;
      ticks += `<span class="tick" style="left:${pos(m)}%">${m.toLocaleDateString(undefined, { month: 'short' })}${m.getMonth() === 0 ? ' ' + m.getFullYear() : ''}</span>`;
    }
    const labels = [];
    const dots = list.map((r) => {
      const x = pos(u.parseISO(r.date));
      const showLabel = r.priority === 'A' && labels.every((lx) => Math.abs(lx - x) > 14);
      if (showLabel) labels.push(x);
      return `<a class="dot ${r.priority}" href="#race-${r.id}" style="left:${x}%" data-tip="${u.esc(`${r.name} · ${u.fmtDate(u.parseISO(r.date))} · ${r.priority} race`)}"></a>
        ${showLabel ? `<span class="dot-label" style="left:${u.clamp(x, 6, 94)}%">${u.esc(r.name)}</span>` : ''}`;
    }).join('');
    return `<div class="card"><div class="card-header"><h2>Season timeline</h2>${App.charts.legend([['A race', 'var(--accent)'], ['B race', 'var(--blue)']]).replace('mt-8', '')}</div>
      <div class="timeline"><div class="track"></div><div class="today-mark" style="left:0" title="Today"></div>${ticks}${dots}</div></div>`;
  }

  function raceCard(r, vd) {
    const date = u.parseISO(r.date);
    const days = u.daysBetween(u.today(), date);
    const past = days < 0;
    const pred = vd && r.distance ? App.metrics.predictTime(vd.vdot, r.distance) : null;
    const run = past ? races.matchingRun(r) : null;
    const result = r.resultTime || (run ? run.duration : null);
    const plan = App.state.plans.find((p) => p.raceId === r.id);
    const goalMet = r.goalTime && result ? result <= r.goalTime : null;
    const boxes = [];
    if (r.goalTime) boxes.push(['Goal time', u.fmtDuration(r.goalTime), r.distance ? u.fmtPace(r.distance, r.goalTime) : '']);
    if (!past && pred) boxes.push(['Predicted now', u.fmtDuration(pred), r.goalTime ? (pred <= r.goalTime ? '<span class="up">On track</span>' : `<span class="down">${u.fmtDuration(pred - r.goalTime)} off goal</span>`) : u.fmtPace(r.distance, pred)]);
    if (past && result) boxes.push([r.resultTime ? 'Result' : 'Result (from run)', u.fmtDuration(result), goalMet == null ? u.fmtPace(r.distance || run?.distance, result) : goalMet ? '<span class="up">Goal reached</span>' : `<span class="down">${u.fmtDuration(result - r.goalTime)} over goal</span>`]);
    if (!past) boxes.push(['Countdown', days === 0 ? 'Race day!' : `${days} days`, days >= 7 ? `${Math.floor(days / 7)} wk ${days % 7} d` : '']);

    return `<div class="card race-card ${r.priority === 'B' ? 'b' : ''}" id="race-${r.id}">
      <div class="race-date"><div class="m">${date.toLocaleDateString(undefined, { month: 'short' })}</div><div class="d">${date.getDate()}</div><div class="y">${date.getFullYear()}</div></div>
      <div>
        <div class="row"><span class="prio prio-${r.priority}">${r.priority}</span><h2>${u.esc(r.name)}</h2></div>
        <div class="race-meta">
          <span>${u.fmtDate(date, 'long')}</span>
          ${r.distance ? `<span>${races.distanceLabel(r)}</span>` : ''}
          ${r.location ? `<span>${u.esc(r.location)}</span>` : ''}
          ${!past ? `<span>${u.relDays(days)}</span>` : ''}
          ${plan ? `<a href="#/plan/${plan.id}">Plan: ${u.esc(plan.name)}</a>` : ''}
          ${run ? `<a href="#/runs/${run.id}">View race run</a>` : ''}
          ${r.url ? `<a href="${u.esc(r.url)}" target="_blank" rel="noopener">Website</a>` : ''}
        </div>
        ${boxes.length ? `<div class="race-goals">${boxes.map(([l, v, s]) => `<div class="race-goal-box"><div class="stat-label">${l}</div><b>${v}</b><div class="hint">${s || '&nbsp;'}</div></div>`).join('')}</div>` : ''}
        ${r.goals && r.goals.length ? `<ul class="goal-list">${r.goals.map((g, i) => `<li class="${g.done ? 'done' : ''}"><input type="checkbox" data-goal="${r.id}:${i}" ${g.done ? 'checked' : ''} aria-label="Goal reached"><span>${u.esc(g.text)}</span></li>`).join('')}</ul>` : ''}
        ${r.notes ? `<p class="hint mt-8">${u.esc(r.notes)}</p>` : ''}
      </div>
      <div class="race-side">
        <button class="btn small" data-edit="${r.id}">Edit</button>
        ${!past && !plan ? `<button class="btn small ghost" data-plan="${r.id}">Build plan</button>` : ''}
      </div>
    </div>`;
  }

  App.views.races = function (root) {
    const vd = App.metrics.currentVdot();
    const match = (r) => filter === 'all' || r.priority === filter;
    const upcoming = races.upcoming().filter(match);
    const past = races.past().filter(match);
    const counts = { A: races.upcoming().filter((r) => r.priority === 'A').length, B: races.upcoming().filter((r) => r.priority === 'B').length };
    const nextA = races.upcoming().find((r) => r.priority === 'A');

    root.innerHTML = `
      <div class="page-header">
        <div><h1>Races</h1><div class="sub">${races.upcoming().length} upcoming · ${counts.A} A · ${counts.B} B${nextA ? ` · next A race ${u.relDays(u.daysBetween(u.today(), u.parseISO(nextA.date)))}` : ''}</div></div>
        <div class="actions">
          <div class="seg" role="tablist">
            <button class="${filter === 'all' ? 'active' : ''}" data-filter="all">All</button>
            <button class="${filter === 'A' ? 'active' : ''}" data-filter="A">A races</button>
            <button class="${filter === 'B' ? 'active' : ''}" data-filter="B">B races</button>
          </div>
          <button class="btn primary" id="add-race">Add race</button>
        </div>
      </div>
      ${!App.state.races.length ? `<div class="card empty"><h2>Plan your season</h2><p>Add the races you're targeting, mark each as an A (goal) or B (tune-up) race, and set goals for each one.</p><div class="actions"><button class="btn primary" id="add-race-2">Add your first race</button></div></div>` : `
        ${timeline(upcoming)}
        <div class="section"><h2 class="mt-16" style="margin-bottom:10px">Upcoming</h2>
          ${upcoming.length ? upcoming.map((r) => raceCard(r, vd)).join('<div style="height:12px"></div>') : `<div class="card muted">No upcoming ${filter === 'all' ? '' : filter + ' '}races.</div>`}
        </div>
        ${past.length ? `<div class="section"><h2 class="mt-16" style="margin-bottom:10px">Past races</h2>${past.map((r) => raceCard(r, vd)).join('<div style="height:12px"></div>')}</div>` : ''}
        ${vd ? `<p class="hint mt-16">Predicted times use an estimated VDOT of ${vd.vdot} from your best effort in the last 120 days (${u.esc(vd.act.name)}, ${u.fmtDate(vd.act.startTime)}).</p>` : ''}
      `}`;

    root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; App.refresh(); }));
    root.querySelector('#add-race').onclick = () => raceDialog();
    const add2 = root.querySelector('#add-race-2');
    if (add2) add2.onclick = () => raceDialog();
    root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => raceDialog(App.state.races.find((r) => r.id === b.dataset.edit))));
    root.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => {
      App.planDialog();
      const form = document.querySelector('#modal form');
      form.raceId.value = b.dataset.plan;
      form.raceId.dispatchEvent(new Event('change'));
      const race = App.state.races.find((r) => r.id === b.dataset.plan);
      if (race && !form.name.value) form.name.value = `${race.name} plan`;
    }));
    root.querySelectorAll('[data-goal]').forEach((cb) => cb.addEventListener('change', async () => {
      const [id, i] = cb.dataset.goal.split(':');
      const r = App.state.races.find((x) => x.id === id);
      r.goals[Number(i)].done = cb.checked;
      cb.closest('li').classList.toggle('done', cb.checked);
      await App.store.save('races');
    }));
    root.querySelectorAll('.timeline .dot').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  };
})(window.App);
