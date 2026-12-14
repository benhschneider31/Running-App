/* Training plan builder. A plan has a start date (aligned to the start of a week),
   a number of weeks, and one workout per day of each week. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  const TYPES = {
    rest: { label: 'Rest' },
    easy: { label: 'Easy' },
    recovery: { label: 'Recovery' },
    long: { label: 'Long run' },
    tempo: { label: 'Tempo' },
    intervals: { label: 'Intervals' },
    hills: { label: 'Hills' },
    fartlek: { label: 'Fartlek' },
    race: { label: 'Race' },
    cross: { label: 'Cross-train' },
  };
  const PHASES = ['Base', 'Build', 'Peak', 'Taper', 'Recovery', 'Race week'];

  const plan = {
    TYPES,
    active() {
      const s = App.state.settings;
      return App.state.plans.find((p) => p.id === s.activePlanId) || App.state.plans[0] || null;
    },
    dateOf(p, week, day) { return u.addDays(u.parseISO(p.startDate), week * 7 + day); },
    endDate(p) { return plan.dateOf(p, p.weeks.length - 1, 6); },
    /** Workout planned on a date in the active plan (or a given plan). */
    workoutOn(date, p = plan.active()) {
      if (!p) return null;
      const idx = u.daysBetween(u.parseISO(p.startDate), date);
      if (idx < 0 || idx >= p.weeks.length * 7) return null;
      const week = Math.floor(idx / 7), day = idx % 7;
      const workout = p.weeks[week].days[day];
      return workout ? { plan: p, week, day, workout } : null;
    },
    describe(w) {
      if (!w) return '';
      const t = TYPES[w.type] || TYPES.easy;
      return `${t.label}${w.distance ? ' · ' + u.fmtDist(w.distance) : ''}`;
    },
    /** "06:30" -> "6:30 AM" (in the browser's own time format). */
    fmtTime(hhmm) {
      const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
      return m ? new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
    },
    /** Locations used before in any plan, most used first (for autocomplete). */
    knownLocations() {
      const n = new Map();
      for (const p of App.state.plans) for (const wk of p.weeks) for (const w of wk.days) {
        const loc = w && (w.location || '').trim();
        if (loc) n.set(loc, (n.get(loc) || 0) + 1);
      }
      return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([loc]) => loc);
    },
    /** "6:30 AM · Rock Creek Park" for a planned workout, or ''. */
    whenWhere(w) {
      return w ? [plan.fmtTime(w.time), (w.location || '').trim()].filter(Boolean).join(' · ') : '';
    },
  };
  App.plan = plan;

  /* ---------- default weekly template (by weekday, 0 = Sunday) ---------- */
  function defaultTemplate() {
    const mi = u.unit() === 'mi';
    const v = (m, k) => u.toMeters(mi ? m : k);
    return {
      0: { type: 'easy', distance: v(3, 5) }, 1: { type: 'rest', distance: null }, 2: { type: 'easy', distance: v(4, 6) },
      3: { type: 'intervals', distance: v(5, 8) }, 4: { type: 'easy', distance: v(4, 6) }, 5: { type: 'rest', distance: null },
      6: { type: 'long', distance: v(8, 13) },
    };
  }

  const typeSelect = (name, selected) => `<select name="${name}">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${t.label}</option>`).join('')}</select>`;

  function raceOptions(selected) {
    const races = App.races ? App.races.sorted().filter((r) => u.parseISO(r.date) >= u.today() || r.id === selected) : [];
    return `<option value="">No target race</option>` + races.map((r) => `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${u.esc(r.name)} — ${u.fmtDate(u.parseISO(r.date))}${r.priority ? ` (${r.priority})` : ''}</option>`).join('');
  }

  /* ---------- create / edit plan ---------- */
  function planDialog(existing) {
    const isNew = !existing;
    const nextWeek = u.addDays(u.weekStart(u.today()), 7);
    const p = existing || { name: '', startDate: u.iso(nextWeek), weeks: { length: 12 }, raceId: '' };
    const order = u.weekOrder();
    const tpl = defaultTemplate();
    const weekStartName = u.DOW_LONG[u.weekStartDay()];

    const templateRows = isNew ? `
      <div class="full">
        <h3 class="mt-8">Weekly template</h3>
        <p class="hint" style="margin:2px 0 10px">Set a run for each day. It's copied into every week, and you can change any single day afterwards.</p>
        <div class="template-grid">
          ${order.map((dow) => `<b>${u.DOW[dow]}</b>${typeSelect(`type-${dow}`, tpl[dow].type)}
            <input name="dist-${dow}" type="number" min="0" step="0.1" placeholder="${u.unit()}" value="${u.distInput(tpl[dow].distance, 1)}">`).join('')}
        </div>
      </div>` : '';

    const body = `<div class="form-grid">
      ${App.ui.field('Plan name', `<input name="name" required value="${u.esc(p.name)}" placeholder="e.g. Spring half marathon">`, 'full')}
      ${App.ui.field('Target race (optional)', `<select name="raceId">${raceOptions(p.raceId)}</select>`, 'full')}
      ${App.ui.field('Number of weeks', `<input name="weeks" type="number" min="1" max="52" required value="${p.weeks.length}">`)}
      ${App.ui.field('Start date', `<input name="startDate" type="date" required value="${p.startDate}">`)}
      <p class="hint full" id="plan-dates"></p>
      ${templateRows}
    </div>`;

    App.ui.modal({
      title: isNew ? 'New training plan' : 'Edit plan',
      body,
      wide: isNew,
      submitLabel: isNew ? 'Create plan' : 'Save',
      onOpen(form) {
        const upd = (fromRace) => {
          const weeks = Math.max(1, Math.min(52, Number(form.weeks.value) || 1));
          const race = App.state.races.find((r) => r.id === form.raceId.value);
          if (race && fromRace) {
            const start = u.addDays(u.weekStart(u.parseISO(race.date)), -7 * (weeks - 1));
            form.startDate.value = u.iso(start);
          }
          if (!form.startDate.value) return;
          const start = u.weekStart(u.parseISO(form.startDate.value));
          const end = u.addDays(start, weeks * 7 - 1);
          form.querySelector('#plan-dates').innerHTML = `Runs <b>${u.fmtDate(start, 'long')}</b> to <b>${u.fmtDate(end, 'long')}</b>. Weeks start on ${weekStartName} (you can change this in Settings).${race && fromRace ? ' Dates set so the last week is race week.' : ''}`;
        };
        form.raceId.addEventListener('change', () => upd(true));
        form.weeks.addEventListener('input', () => upd(!!form.raceId.value));
        form.startDate.addEventListener('change', () => upd(false));
        upd(false);
      },
      onSubmit: async (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) { App.ui.toast('Give the plan a name'); return false; }
        const weeks = Math.max(1, Math.min(52, Number(fd.get('weeks')) || 1));
        const startDate = u.iso(u.weekStart(u.parseISO(String(fd.get('startDate')))));
        const raceId = String(fd.get('raceId') || '') || null;
        if (isNew) {
          const startDow = u.parseISO(startDate).getDay();
          const days = Array.from({ length: 7 }, (_, i) => {
            const dow = (startDow + i) % 7;
            const type = String(fd.get(`type-${dow}`));
            return { type, distance: type === 'rest' ? null : u.toMeters(fd.get(`dist-${dow}`)), desc: '' };
          });
          const np = {
            id: u.uid(), name, startDate, raceId, createdAt: new Date().toISOString(),
            weeks: Array.from({ length: weeks }, () => ({ label: '', notes: '', days: days.map((d) => ({ ...d })) })),
          };
          const race = App.state.races.find((r) => r.id === raceId);
          if (race) { // put the race on its day if it falls inside the plan
            const idx = u.daysBetween(u.parseISO(startDate), u.parseISO(race.date));
            if (idx >= 0 && idx < weeks * 7) {
              np.weeks[Math.floor(idx / 7)].days[idx % 7] = { type: 'race', distance: race.distance || null, desc: race.name };
              np.weeks[Math.floor(idx / 7)].label = 'Race week';
            }
          }
          App.state.plans.push(np);
          App.state.settings.activePlanId = np.id;
          await App.store.save('settings');
        } else {
          if (weeks < existing.weeks.length && !App.ui.confirm(`This removes the last ${existing.weeks.length - weeks} week(s) of the plan. Continue?`)) return false;
          existing.name = name;
          existing.startDate = startDate;
          existing.raceId = raceId;
          while (existing.weeks.length < weeks) existing.weeks.push({ label: '', notes: '', days: Array.from({ length: 7 }, () => null) });
          existing.weeks.length = weeks;
        }
        await App.store.save('plans');
        location.hash = '#/plan';
        App.refresh();
      },
    });
  }

  /* ---------- edit one day ---------- */
  function dayDialog(p, week, day, { focus } = {}) {
    const w = p.weeks[week].days[day] || { type: 'easy', distance: null, desc: '' };
    const date = plan.dateOf(p, week, day);
    const dow = u.DOW_LONG[date.getDay()];
    const places = plan.knownLocations();
    App.ui.modal({
      title: `${u.fmtDate(date, 'long')} · Week ${week + 1}`,
      body: `<div class="form-grid">
        ${App.ui.field('Workout', typeSelect('type', w.type))}
        ${App.ui.field(`Distance (${u.unit()})`, `<input name="distance" type="number" min="0" step="0.1" value="${u.distInput(w.distance, 2)}">`)}
        ${App.ui.field('Time', `<input name="time" type="time" value="${u.esc(w.time || '')}">`)}
        ${App.ui.field('Location', `<input name="location" list="known-places" maxlength="120" value="${u.esc(w.location || '')}" placeholder="e.g. Rock Creek Park, track, treadmill"><datalist id="known-places">${places.map((x) => `<option value="${u.esc(x)}">`).join('')}</datalist>`)}
        ${App.ui.field('Details', `<textarea name="desc" placeholder="e.g. 6 × 800 m at 5K pace, 400 m jog recovery">${u.esc(w.desc)}</textarea>`, 'full')}
        <label class="check full"><input type="checkbox" name="all"> Apply to every ${dow} in this plan</label>
      </div>`,
      extra: [{ label: 'Clear day', cls: 'danger', onClick: async () => { p.weeks[week].days[day] = null; await App.store.save('plans'); App.refresh(); } }],
      onOpen(form) {
        if (focus && form[focus]) setTimeout(() => form[focus].focus(), 30);
      },
      onSubmit: async (fd) => {
        const type = String(fd.get('type'));
        const nw = {
          type, distance: type === 'rest' ? null : u.toMeters(fd.get('distance')), desc: String(fd.get('desc') || '').trim(),
          time: String(fd.get('time') || ''), location: String(fd.get('location') || '').trim(),
        };
        if (fd.get('all')) p.weeks.forEach((wk) => { wk.days[day] = { ...nw }; });
        else p.weeks[week].days[day] = nw;
        await App.store.save('plans');
        App.refresh();
      },
    });
  }

  function weekDialog(p, week) {
    const wk = p.weeks[week];
    App.ui.modal({
      title: `Week ${week + 1}`,
      body: `<div class="form-grid">
        ${App.ui.field('Phase / label', `<input name="label" list="phases" value="${u.esc(wk.label)}" placeholder="e.g. Build"><datalist id="phases">${PHASES.map((x) => `<option value="${x}">`).join('')}</datalist>`, 'full')}
        ${App.ui.field('Notes', `<textarea name="notes">${u.esc(wk.notes)}</textarea>`, 'full')}
      </div>`,
      onSubmit: async (fd) => {
        wk.label = String(fd.get('label') || '').trim();
        wk.notes = String(fd.get('notes') || '').trim();
        await App.store.save('plans');
        App.refresh();
      },
    });
  }

  /* ---------- download / import a single plan ---------- */
  const slug = (s) => String(s || 'training-plan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'training-plan';

  /** Plan file: everything needed to bring the plan back, including its target race. */
  function planFile(p) {
    return {
      app: 'running-hq', kind: 'plan', version: 1, exportedAt: new Date().toISOString(),
      plan: p,
      race: App.state.races.find((r) => r.id === p.raceId) || null,
    };
  }

  /** Spreadsheet: one row per day, readable in Excel / Google Sheets without the app. */
  function planCsv(p) {
    const cell = (v) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const unit = u.unit();
    const rows = [['Week', 'Phase', 'Date', 'Day', 'Workout', `Distance (${unit})`, 'Time', 'Location', 'Details', 'Week notes']];
    p.weeks.forEach((wk, wi) => wk.days.forEach((w, di) => {
      const date = plan.dateOf(p, wi, di);
      rows.push([
        wi + 1, wk.label || '', u.iso(date), u.DOW_LONG[date.getDay()],
        w ? (TYPES[w.type] || TYPES.easy).label : '',
        w && w.distance ? u.round(u.dist(w.distance), 2) : '',
        w ? plan.fmtTime(w.time) : '', w ? w.location || '' : '',
        w ? w.desc || '' : '', di === 0 ? wk.notes || '' : '',
      ]);
    }));
    const race = App.state.races.find((r) => r.id === p.raceId);
    const head = [[`${p.name}`], [`${u.fmtDate(plan.dateOf(p, 0, 0), 'long')} to ${u.fmtDate(plan.endDate(p), 'long')}, ${p.weeks.length} weeks${race ? `, for ${race.name} on ${u.fmtDate(u.parseISO(race.date), 'long')}` : ''}`], []];
    return '﻿' + [...head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  function downloadDialog(p) {
    const base = `${slug(p.name)}-${u.iso(new Date())}`;
    const canPick = 'showSaveFilePicker' in window;
    App.ui.modal({
      title: `Download “${p.name}”`,
      body: `<p>${canPick ? 'Choose a format, then pick where on your computer to save it.' : 'Choose a format. Your browser saves it to your Downloads folder (or asks where, if you set it to).'}</p>
        <div class="list mt-12">
          <label class="list-item check"><input type="radio" name="format" value="json" checked>
            <div class="li-main"><div class="li-title">Plan file (.json)</div><div class="li-sub">A complete copy, including its target race. Use <b>Import plan</b> to bring it back into Running HQ.</div></div></label>
          <label class="list-item check"><input type="radio" name="format" value="csv">
            <div class="li-main"><div class="li-title">Spreadsheet (.csv)</div><div class="li-sub">One row per day. Opens in Excel or Google Sheets, so you can read or print the plan without the app.</div></div></label>
        </div>`,
      submitLabel: canPick ? 'Choose location…' : 'Download',
      onSubmit: async (fd) => {
        const csv = fd.get('format') === 'csv';
        const name = await App.ui.saveFile(
          `${base}${csv ? '.csv' : '.json'}`,
          csv ? planCsv(p) : JSON.stringify(planFile(p), null, 2),
          csv ? { description: 'Spreadsheet', mime: 'text/csv', ext: '.csv', id: 'running-hq-plan' }
              : { description: 'Running HQ training plan', mime: 'application/json', ext: '.json', id: 'running-hq-plan' },
        );
        if (name == null) return false; // cancelled: keep the dialog open
        App.ui.toast(`Saved ${name}`);
      },
    });
  }

  /** Bring a downloaded plan file back. Returns the imported plan. */
  async function importPlanData(data) {
    if (!data || data.app !== 'running-hq' || data.kind !== 'plan' || !data.plan || !Array.isArray(data.plan.weeks)) {
      throw new Error('That file isn’t a Running HQ plan. Choose a .json file made with “Download plan”.');
    }
    const incoming = JSON.parse(JSON.stringify(data.plan));
    const same = App.state.plans.find((x) => x.id === incoming.id);
    if (same && App.ui.confirm(`You already have the plan “${same.name}”. Replace it with the copy from the file?\n\nChoose Cancel to add the file as a separate copy instead.`)) {
      App.state.plans[App.state.plans.indexOf(same)] = incoming;
    } else {
      if (same) { incoming.id = u.uid(); incoming.name = `${incoming.name} (copy)`; }
      App.state.plans.push(incoming);
    }
    // re-link (or bring back) the target race
    if (incoming.raceId && !App.state.races.some((r) => r.id === incoming.raceId)) {
      if (data.race && data.race.id === incoming.raceId) {
        App.state.races.push(data.race);
        await App.store.save('races');
      } else incoming.raceId = null;
    }
    App.state.settings.activePlanId = incoming.id;
    await App.store.save('plans');
    await App.store.save('settings');
    return incoming;
  }

  async function importDialog() {
    const [file] = await App.ui.pickFiles('.json,application/json', false);
    if (!file) return;
    try {
      const p = await importPlanData(JSON.parse(await file.text()));
      App.ui.toast(`Imported “${p.name}”`);
      location.hash = '#/plan';
      App.refresh();
    } catch (e) {
      App.ui.toast(e instanceof SyntaxError ? 'That file couldn’t be read as a plan.' : e.message);
    }
  }
  plan.file = planFile;
  plan.csv = planCsv;
  plan.importData = importPlanData;
  plan.editDay = dayDialog;

  /* ---------- view ---------- */
  App.views.plan = function (root, id) {
    if (id && App.state.plans.some((x) => x.id === id) && App.state.settings.activePlanId !== id) {
      App.state.settings.activePlanId = id;
      App.store.save('settings');
    }
    const p = plan.active();
    if (!p) {
      root.innerHTML = `<div class="page-header"><div><h1>Training plan</h1></div></div>
        <div class="card empty"><h2>Build your training plan</h2>
          <p>Choose how many weeks, set the dates (or work back from a race), and pick a run for each day of the week.</p>
          <div class="actions"><button class="btn primary" id="new-plan">Create a plan</button><button class="btn" id="import-plan">Import a downloaded plan</button></div></div>`;
      root.querySelector('#new-plan').onclick = () => planDialog();
      root.querySelector('#import-plan').onclick = importDialog;
      return;
    }

    const today = u.today();
    const byDay = u.runsByDay();
    const start = u.parseISO(p.startDate);
    const end = plan.endDate(p);
    const idxToday = u.daysBetween(start, today);
    const curWeek = idxToday >= 0 && idxToday < p.weeks.length * 7 ? Math.floor(idxToday / 7) : null;
    const race = App.state.races.find((r) => r.id === p.raceId);
    const order = Array.from({ length: 7 }, (_, i) => (start.getDay() + i) % 7);

    let plannedTotal = 0, plannedToDate = 0, doneToDate = 0, sessionsDue = 0, sessionsDone = 0;
    const weekRows = p.weeks.map((wk, wi) => {
      let wPlan = 0, wDone = 0;
      const cells = wk.days.map((w, di) => {
        const date = plan.dateOf(p, wi, di);
        const key = u.iso(date);
        const actual = u.sum(byDay.get(key) || [], (r) => r.distance);
        const isPast = date < today, isToday = +date === +today;
        const runDay = w && w.type !== 'rest';
        if (w && w.distance) wPlan += w.distance;
        wDone += actual;
        if (runDay && (isPast || isToday)) {
          if (!isToday || actual) sessionsDue++;
          if (actual) sessionsDone++;
          plannedToDate += w.distance || 0;
        }
        if (isPast || isToday) doneToDate += actual;
        let cls = '';
        if (isToday) cls = 'today';
        else if (isPast && runDay) cls = actual ? 'done' : 'missed';
        else if (isPast && actual) cls = 'done';
        if (isPast) cls += ' past';
        return `<td><button class="plan-cell ${cls}" data-week="${wi}" data-day="${di}" title="${u.esc(w ? plan.describe(w) + (w.desc ? ' — ' + w.desc : '') + (plan.whenWhere(w) ? ' — ' + plan.whenWhere(w) : '') : 'Add a workout')}">
          <span class="pc-date"><span>${date.getDate() === 1 || di === 0 ? u.fmtDate(date, 'short') : date.getDate()}</span>${actual ? `<span class="up">✓ ${u.fmtDist(actual)}</span>` : ''}</span>
          ${w ? App.ui.typeTag(w.type) : '<span class="muted small">+ Add</span>'}
          ${w && w.distance ? `<span class="pc-dist">${u.fmtDist(w.distance)}</span>` : ''}
          ${w && w.desc ? `<span class="pc-desc">${u.esc(w.desc)}</span>` : ''}
          ${plan.whenWhere(w) ? `<span class="pc-when">${u.esc(plan.whenWhere(w))}</span>` : ''}
        </button></td>`;
      }).join('');
      plannedTotal += wPlan;
      const wkStart = plan.dateOf(p, wi, 0);
      const showActual = wkStart <= today;
      return `<tr class="${wi === curWeek ? 'current-week' : ''}">
        <td class="week-label">
          <div class="wk">Week ${wi + 1}${wi === curWeek ? ' · now' : ''}</div>
          <div class="wk-dates">${u.fmtDate(wkStart, 'short')} – ${u.fmtDate(plan.dateOf(p, wi, 6), 'short')}</div>
          ${wk.label ? `<span class="wk-phase">${u.esc(wk.label)}</span>` : ''}
          ${wk.notes ? `<div class="hint" title="${u.esc(wk.notes)}">${u.esc(wk.notes.slice(0, 40))}${wk.notes.length > 40 ? '…' : ''}</div>` : ''}
          <div class="wk-actions"><button class="link-btn" data-wk-edit="${wi}">Edit</button>${wi > 0 ? `<button class="link-btn" data-wk-copy="${wi}">Copy prev</button>` : ''}<button class="link-btn" data-wk-clear="${wi}">Clear</button></div>
        </td>
        ${cells}
        <td class="week-total"><span class="muted">Planned</span><b>${u.fmtDist(wPlan)}</b>${showActual ? `<span class="muted">Done</span><b class="${wDone >= wPlan * 0.9 && wPlan ? 'up' : ''}">${u.fmtDist(wDone)}</b>` : ''}</td>
      </tr>`;
    }).join('');

    const status = curWeek != null ? `Week ${curWeek + 1} of ${p.weeks.length}` : today < start ? `Starts ${u.relDays(u.daysBetween(today, start))}` : 'Finished';
    const compliance = sessionsDue ? Math.round((sessionsDone / sessionsDue) * 100) : null;
    const chartItems = p.weeks.map((wk, wi) => {
      const ws = plan.dateOf(p, wi, 0);
      const planned = u.sum(wk.days, (w) => (w && w.distance) || 0);
      const actual = ws <= today ? u.sum(App.stats.inRange(ws, u.addDays(ws, 7)), (r) => r.distance) : 0;
      return { label: `W${wi + 1}`, value: u.dist(actual), planned: u.dist(planned), cls: wi === curWeek ? 'current' : '', tip: `Week ${wi + 1}${wk.label ? ' (' + wk.label + ')' : ''}: planned ${u.fmtDist(planned)}${ws <= today ? `, done ${u.fmtDist(actual)}` : ''}` };
    });

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>${u.esc(p.name)}</h1>
          <div class="sub">${u.fmtDate(start, 'long')} – ${u.fmtDate(end, 'long')} · ${p.weeks.length} weeks${race ? ` · for <a href="#/races">${u.esc(race.name)}</a>` : ''}</div>
        </div>
        <div class="actions">
          ${App.state.plans.length > 1 ? `<select id="plan-pick">${App.state.plans.map((x) => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${u.esc(x.name)}</option>`).join('')}</select>` : ''}
          <button class="btn" id="edit-plan">Edit plan</button>
          <button class="btn" id="download-plan">Download plan</button>
          <button class="btn" id="import-plan">Import plan</button>
          <button class="btn danger" id="del-plan">Delete</button>
          <button class="btn primary" id="new-plan">New plan</button>
        </div>
      </div>

      <div class="grid cols-4">
        <div class="card"><div class="stat-label">Progress</div><div class="stat-value">${status}</div>
          <div class="mt-8">${App.ui.progress(curWeek != null ? ((idxToday + 1) / (p.weeks.length * 7)) * 100 : today > end ? 100 : 0)}</div></div>
        <div class="card"><div class="stat-label">Total planned</div><div class="stat-value">${u.fmtNum(u.dist(plannedTotal), 0)}<small>${u.unit()}</small></div>
          <div class="stat-sub">Peak week ${u.fmtDist(Math.max(0, ...p.weeks.map((wk) => u.sum(wk.days, (w) => (w && w.distance) || 0))), 0)}</div></div>
        <div class="card"><div class="stat-label">Done so far</div><div class="stat-value">${u.fmtNum(u.dist(doneToDate), 0)}<small>/ ${u.fmtNum(u.dist(plannedToDate), 0)} ${u.unit()}</small></div>
          <div class="stat-sub">${compliance != null ? `${sessionsDone} of ${sessionsDue} runs completed (${compliance}%)` : 'Nothing due yet'}</div></div>
        <div class="card"><div class="stat-label">${race ? u.esc(race.name) : 'Plan ends'}</div>
          <div class="stat-value">${race ? Math.max(0, u.daysBetween(today, u.parseISO(race.date))) + '<small>days</small>' : u.fmtDate(end, 'short')}</div>
          <div class="stat-sub">${race ? u.fmtDate(u.parseISO(race.date), 'long') : u.relDays(u.daysBetween(today, end))}</div></div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Weekly volume</h2><span class="hint">Planned vs. done</span></div>
        ${App.charts.bar(chartItems, { height: 190, fmt: (v) => u.fmtNum(v, 0), labelEvery: Math.ceil(p.weeks.length / 16) })}
        ${App.charts.legend([['Done', 'var(--accent)'], ['Planned', 'var(--blue)', true]])}
      </div>

      <div class="card">
        <div class="card-header"><h2>Schedule</h2><span class="hint">Click any day to set or change its run</span></div>
        <div class="plan-scroll"><table class="plan">
          <thead><tr><th></th>${order.map((d) => `<th>${u.DOW[d]}</th>`).join('')}<th>Total</th></tr></thead>
          <tbody>${weekRows}</tbody>
        </table></div>
      </div>`;

    root.querySelector('#new-plan').onclick = () => planDialog();
    root.querySelector('#edit-plan').onclick = () => planDialog(p);
    root.querySelector('#download-plan').onclick = () => downloadDialog(p);
    root.querySelector('#import-plan').onclick = importDialog;
    root.querySelector('#del-plan').onclick = async () => {
      if (!App.ui.confirm(`Delete the plan "${p.name}"? This can't be undone.\n\nTip: cancel and use "Download plan" first if you might want it back.`)) return;
      App.state.plans = App.state.plans.filter((x) => x.id !== p.id);
      App.state.settings.activePlanId = App.state.plans[0]?.id || null;
      await App.store.save('plans'); await App.store.save('settings');
      App.refresh();
    };
    const pick = root.querySelector('#plan-pick');
    if (pick) pick.onchange = async () => { App.state.settings.activePlanId = pick.value; await App.store.save('settings'); App.refresh(); };
    root.querySelectorAll('.plan-cell').forEach((b) => b.addEventListener('click', () => dayDialog(p, Number(b.dataset.week), Number(b.dataset.day))));
    root.querySelectorAll('[data-wk-edit]').forEach((b) => b.addEventListener('click', () => weekDialog(p, Number(b.dataset.wkEdit))));
    root.querySelectorAll('[data-wk-copy]').forEach((b) => b.addEventListener('click', async () => {
      const wi = Number(b.dataset.wkCopy);
      p.weeks[wi].days = p.weeks[wi - 1].days.map((d) => (d ? { ...d } : null));
      await App.store.save('plans'); App.refresh();
    }));
    root.querySelectorAll('[data-wk-clear]').forEach((b) => b.addEventListener('click', async () => {
      const wi = Number(b.dataset.wkClear);
      if (!App.ui.confirm(`Clear all runs in week ${wi + 1}?`)) return;
      p.weeks[wi].days = Array.from({ length: 7 }, () => null);
      await App.store.save('plans'); App.refresh();
    }));
  };

  App.planDialog = planDialog;
})(window.App);
