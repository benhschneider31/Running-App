/* Shoe tracking: mileage per shoe, retirement limits, default shoe for new runs. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};
  const COLORS = ['#f2551d', '#2e7fe8', '#12a05c', '#7a5af8', '#dc8a06', '#e5372b', '#0f9fb3', '#15171c'];
  let showRetired = false;

  const shoes = {
    label: (s) => s.nickname || [s.brand, s.model].filter(Boolean).join(' ') || 'Shoe',
    runsFor: (s) => u.runs().filter((r) => r.shoeId === s.id),
    mileage: (s) => (s.startDistance || 0) + u.sum(shoes.runsFor(s), (r) => r.distance),
    status(s) {
      const m = shoes.mileage(s);
      const pct = s.limit ? (m / s.limit) * 100 : 0;
      if (s.retired) return { pct, cls: 'muted', text: 'Retired' };
      if (pct >= 100) return { pct, cls: 'bad', text: 'Past its limit' };
      if (pct >= 85) return { pct, cls: 'warn', text: 'Nearly worn out' };
      return { pct, cls: 'good', text: 'Good' };
    },
  };
  App.shoes = shoes;

  function shoeDialog(existing) {
    const s = existing || { brand: '', model: '', nickname: '', color: COLORS[App.state.shoes.length % COLORS.length], purchased: u.iso(u.today()), startDistance: 0, limit: u.unit() === 'mi' ? 400 * u.M_PER_MI : 650000, retired: false, isDefault: !App.state.shoes.some((x) => !x.retired), notes: '' };
    App.ui.modal({
      title: existing ? 'Edit shoe' : 'Add shoe',
      body: `<div class="form-grid">
        ${App.ui.field('Brand', `<input name="brand" value="${u.esc(s.brand)}" placeholder="e.g. Nike">`)}
        ${App.ui.field('Model', `<input name="model" value="${u.esc(s.model)}" placeholder="e.g. Pegasus 41">`)}
        ${App.ui.field('Nickname (optional)', `<input name="nickname" value="${u.esc(s.nickname)}" placeholder="e.g. Daily trainers">`)}
        ${App.ui.field('Purchase date', `<input name="purchased" type="date" value="${s.purchased || ''}">`)}
        ${App.ui.field(`Starting mileage (${u.unit()})`, `<input name="startDistance" type="number" min="0" step="0.1" value="${u.distInput(s.startDistance, 1) || 0}">`)}
        ${App.ui.field(`Retire at (${u.unit()})`, `<input name="limit" type="number" min="0" step="10" value="${u.distInput(s.limit, 0)}">`)}
        <div class="field full"><span>Color</span><div class="row">${COLORS.map((c) => `<label style="cursor:pointer;position:relative"><input type="radio" name="color" value="${c}" ${c === s.color ? 'checked' : ''} style="position:absolute;opacity:0"><span class="shoe-swatch" style="background:${c};width:28px;height:28px;border-radius:8px;${c === s.color ? 'outline:3px solid var(--accent-soft);outline-offset:1px' : ''}"></span></label>`).join('')}</div></div>
        <label class="check full"><input type="checkbox" name="isDefault" ${s.isDefault ? 'checked' : ''}> Default shoe: new runs are logged to this shoe automatically</label>
        <label class="check full"><input type="checkbox" name="retired" ${s.retired ? 'checked' : ''}> Retired</label>
        ${App.ui.field('Notes', `<textarea name="notes">${u.esc(s.notes)}</textarea>`, 'full')}
      </div>`,
      extra: existing ? [{ label: 'Delete', cls: 'danger', onClick: async () => {
        if (!App.ui.confirm(`Delete ${shoes.label(s)}? Its runs stay in your log but won't be linked to a shoe.`)) return false;
        App.state.shoes = App.state.shoes.filter((x) => x.id !== s.id);
        App.state.activities.forEach((a) => { if (a.shoeId === s.id) a.shoeId = null; });
        await App.store.save('shoes'); await App.store.save('activities');
        location.hash = '#/shoes';
        App.refresh();
      } }] : [],
      onOpen(form) {
        form.querySelectorAll('input[name=color]').forEach((r) => r.addEventListener('change', () => {
          form.querySelectorAll('input[name=color]').forEach((x) => { x.nextElementSibling.style.outline = x.checked ? '3px solid var(--accent-soft)' : ''; x.nextElementSibling.style.outlineOffset = '1px'; });
        }));
      },
      onSubmit: async (fd) => {
        const data = {
          brand: String(fd.get('brand') || '').trim(),
          model: String(fd.get('model') || '').trim(),
          nickname: String(fd.get('nickname') || '').trim(),
          purchased: String(fd.get('purchased') || '') || null,
          startDistance: u.toMeters(fd.get('startDistance')) || 0,
          limit: u.toMeters(fd.get('limit')) || null,
          color: String(fd.get('color') || COLORS[0]),
          isDefault: !!fd.get('isDefault'),
          retired: !!fd.get('retired'),
          notes: String(fd.get('notes') || '').trim(),
        };
        if (!data.brand && !data.model && !data.nickname) { App.ui.toast('Add a brand, model or nickname'); return false; }
        if (data.retired) data.isDefault = false;
        let id;
        if (existing) { Object.assign(existing, data); id = existing.id; }
        else { id = u.uid(); App.state.shoes.push({ id, createdAt: new Date().toISOString(), ...data }); }
        if (data.isDefault) App.state.shoes.forEach((x) => { if (x.id !== id) x.isDefault = false; });
        await App.store.save('shoes');
        App.refresh();
      },
    });
  }

  function assignDialog(s) {
    const unassigned = u.runs().filter((r) => !r.shoeId);
    App.ui.modal({
      title: `Add runs to ${shoes.label(s)}`,
      body: `<p>Link runs that don't have a shoe yet. ${unassigned.length} runs have no shoe.</p>
        <div class="form-grid mt-12">
          ${App.ui.field('From', `<input name="from" type="date" value="${s.purchased || ''}">`)}
          ${App.ui.field('To', `<input name="to" type="date" value="${u.iso(u.today())}">`)}
        </div>`,
      submitLabel: 'Add runs',
      onSubmit: async (fd) => {
        const from = fd.get('from') ? u.parseISO(String(fd.get('from'))) : new Date(0);
        const to = u.addDays(fd.get('to') ? u.parseISO(String(fd.get('to'))) : u.today(), 1);
        const pick = App.stats.inRange(from, to, unassigned);
        pick.forEach((r) => { r.shoeId = s.id; });
        await App.store.save('activities');
        App.ui.toast(`Added ${pick.length} runs to ${shoes.label(s)}`);
        App.refresh();
      },
    });
  }

  function swatch(s, size = 40) {
    return `<span class="shoe-swatch" style="background:${s.color || COLORS[0]};width:${size}px;height:${size}px"><svg viewBox="0 0 24 24" width="${size * 0.55}" height="${size * 0.55}"><path fill="currentColor" d="M2 17.5V15c0-.6.4-1 1-1h1.2l1.3-5.3c.1-.4.5-.7 1-.7h2c.3 0 .5.1.7.3l1.6 1.7h1.7l1.8-1.6c.2-.2.4-.3.7-.3H17c.4 0 .7.2.9.5L21 14c.6.3 1 .9 1 1.6v1.9c0 .3-.2.5-.5.5h-19a.5.5 0 0 1-.5-.5Z"/></svg></span>`;
  }

  App.views.shoes = function (root) {
    const list = App.state.shoes.filter((s) => showRetired || !s.retired)
      .sort((a, b) => (a.retired - b.retired) || (b.isDefault - a.isDefault) || shoes.mileage(b) - shoes.mileage(a));
    const retiredCount = App.state.shoes.filter((s) => s.retired).length;
    const noShoe = u.runs().filter((r) => !r.shoeId);

    root.innerHTML = `
      <div class="page-header">
        <div><h1>Shoes</h1><div class="sub">${App.state.shoes.filter((s) => !s.retired).length} active${retiredCount ? ` · ${retiredCount} retired` : ''}${noShoe.length ? ` · ${noShoe.length} runs without a shoe` : ''}</div></div>
        <div class="actions">
          ${retiredCount ? `<label class="check"><input type="checkbox" id="show-retired" ${showRetired ? 'checked' : ''}> Show retired</label>` : ''}
          <button class="btn primary" id="add-shoe">Add shoe</button>
        </div>
      </div>
      ${!App.state.shoes.length ? `<div class="card empty"><h2>Track your shoes</h2><p>Add your shoes to see how many miles each pair has, and get a warning when it's time to replace them.</p><div class="actions"><button class="btn primary" id="add-shoe-2">Add a shoe</button></div></div>` : `
      <div class="grid cols-3">
        ${list.map((s) => {
          const m = shoes.mileage(s), st = shoes.status(s), runs = shoes.runsFor(s);
          const last = runs[0];
          return `<div class="card shoe-card ${s.retired ? 'retired' : ''}">
            <div class="shoe-top">${swatch(s)}
              <div class="li-main"><a href="#/shoes/${s.id}" class="li-title" style="text-decoration:none;display:block">${u.esc(shoes.label(s))}</a>
                <div class="li-sub">${u.esc(s.nickname ? [s.brand, s.model].filter(Boolean).join(' ') : s.purchased ? 'Since ' + u.fmtDate(u.parseISO(s.purchased)) : '')}</div></div>
              ${s.isDefault ? '<span class="pill good">Default</span>' : ''}<span class="pill ${st.cls}">${st.text}</span>
            </div>
            <div><span class="shoe-miles">${u.fmtNum(u.dist(m), 1)}</span> <span class="muted">${u.unit()}${s.limit ? ` of ${u.fmtNum(u.dist(s.limit), 0)}` : ''}</span></div>
            ${s.limit ? App.ui.progress(st.pct, st.cls) : ''}
            <div class="row between small muted"><span>${runs.length} runs${last ? ` · last ${u.fmtDate(last.startTime, 'short')}` : ''}</span>
              ${s.limit && !s.retired ? `<span>${m < s.limit ? u.fmtDist(s.limit - m, 0) + ' left' : u.fmtDist(m - s.limit, 0) + ' over'}</span>` : ''}</div>
            <div class="row"><a class="btn small" href="#/shoes/${s.id}">View runs</a><button class="btn small ghost" data-edit="${s.id}">Edit</button>
              ${!s.retired && !s.isDefault ? `<button class="btn small ghost" data-default="${s.id}">Make default</button>` : ''}</div>
          </div>`;
        }).join('')}
      </div>`}`;

    root.querySelector('#add-shoe').onclick = () => shoeDialog();
    const a2 = root.querySelector('#add-shoe-2');
    if (a2) a2.onclick = () => shoeDialog();
    const sr = root.querySelector('#show-retired');
    if (sr) sr.onchange = () => { showRetired = sr.checked; App.refresh(); };
    root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => shoeDialog(App.state.shoes.find((s) => s.id === b.dataset.edit))));
    root.querySelectorAll('[data-default]').forEach((b) => b.addEventListener('click', async () => {
      App.state.shoes.forEach((s) => { s.isDefault = s.id === b.dataset.default; });
      await App.store.save('shoes'); App.refresh();
    }));
  };

  App.views.shoe = function (root, id) {
    const s = App.state.shoes.find((x) => x.id === id);
    if (!s) { root.innerHTML = '<div class="card empty"><h2>Shoe not found</h2><a href="#/shoes">Back to shoes</a></div>'; return; }
    const runs = shoes.runsFor(s);
    const m = shoes.mileage(s), st = shoes.status(s);
    const tot = App.stats.totals(runs);
    const months = [];
    if (runs.length) {
      const first = u.monthStart(runs[runs.length - 1].startTime);
      for (let d = first; d <= u.today(); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        const dist = u.sum(App.stats.inRange(d, end, runs), (r) => r.distance);
        months.push({ label: d.toLocaleDateString(undefined, { month: 'short' }), value: u.dist(dist), tip: `${u.fmtDate(d, 'month')}: ${u.fmtDist(dist)}` });
      }
    }
    root.innerHTML = `
      <div class="page-header">
        <div class="row" style="align-items:center">${swatch(s, 48)}<div><h1>${u.esc(shoes.label(s))}</h1><div class="sub">${u.esc([s.brand, s.model].filter(Boolean).join(' '))}${s.purchased ? ' · since ' + u.fmtDate(u.parseISO(s.purchased)) : ''} · <span class="pill ${st.cls}">${st.text}</span></div></div></div>
        <div class="actions"><a class="btn" href="#/shoes">All shoes</a><button class="btn" id="assign">Add runs</button><button class="btn primary" id="edit">Edit shoe</button></div>
      </div>
      <div class="grid cols-4">
        <div class="card"><div class="stat-label">Total mileage</div><div class="stat-value">${u.fmtNum(u.dist(m), 1)}<small>${u.unit()}</small></div>
          ${s.limit ? `<div class="mt-8">${App.ui.progress(st.pct, st.cls)}</div><div class="stat-sub">${Math.round(st.pct)}% of ${u.fmtDist(s.limit, 0)}</div>` : ''}</div>
        <div class="card"><div class="stat-label">Runs</div><div class="stat-value">${tot.count}</div><div class="stat-sub">${s.startDistance ? u.fmtDist(s.startDistance) + ' before tracking' : '&nbsp;'}</div></div>
        <div class="card"><div class="stat-label">Average pace</div><div class="stat-value">${u.fmtPace(tot.distance, tot.duration, false)}<small>/${u.unit()}</small></div><div class="stat-sub">${u.fmtHours(tot.duration)} total</div></div>
        <div class="card"><div class="stat-label">Remaining</div><div class="stat-value">${s.limit ? u.fmtNum(Math.max(0, u.dist(s.limit - m)), 0) + `<small>${u.unit()}</small>` : '–'}</div><div class="stat-sub">${s.limit && runs.length > 3 ? estimateRetire(s, runs, m) : '&nbsp;'}</div></div>
      </div>
      ${months.length > 1 ? `<div class="card"><div class="card-header"><h2>Mileage by month</h2></div>${App.charts.bar(months, { height: 180, fmt: (v) => u.fmtNum(v, 0) })}</div>` : ''}
      <div class="card"><div class="card-header"><h2>Runs in this shoe</h2></div>
        ${runs.length ? App.views.runsTable(runs, { hideShoe: true }) : '<p class="muted">No runs linked yet. Use “Add runs”, pick this shoe on a run, or make it your default shoe.</p>'}
      </div>`;
    root.querySelector('#edit').onclick = () => shoeDialog(s);
    root.querySelector('#assign').onclick = () => assignDialog(s);
    App.views.bindRunsTable(root);
  };

  function estimateRetire(s, runs, m) {
    const recent = App.stats.inRange(u.addDays(u.today(), -56), u.addDays(u.today(), 1), runs);
    const perWeek = u.sum(recent, (r) => r.distance) / 8;
    if (!perWeek || m >= s.limit) return '&nbsp;';
    const weeks = (s.limit - m) / perWeek;
    return `About ${Math.round(weeks)} weeks at your current rate`;
  }

  App.shoeDialog = shoeDialog;
})(window.App);
