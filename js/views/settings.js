/* Sync & settings: COROS import / folder sync, profile, heart rate, units, backups. */
(function (App) {
  const u = App.util;
  App.views = App.views || {};

  App.views.settings = async function (root) {
    const S = App.state.settings;
    const hr = App.metrics.hrProfile();
    const canFolder = App.importers.canSyncFolder();
    const dir = canFolder ? await App.store.getKV('syncDir') : null;
    const lastSync = await App.store.getKV('lastSync');
    const counts = { runs: u.runs().length, all: App.state.activities.length };

    root.innerHTML = `
      <div class="page-header"><div><h1>Sync &amp; settings</h1><div class="sub">${counts.runs} runs${counts.all > counts.runs ? ` (+${counts.all - counts.runs} other activities)` : ''} stored in this browser</div></div></div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>COROS sync</h2></div>
          <p>COROS doesn't offer a public connection for personal apps, so Running HQ reads the activity files COROS exports: <b>.fit</b> (best), <b>.tcx</b> or <b>.gpx</b>, one at a time or as a <b>.zip</b>. Runs you've already imported are skipped automatically.</p>
          ${canFolder ? `
            <h3 class="mt-16">One-click folder sync</h3>
            <p class="hint" style="margin:4px 0 10px">Pick the folder where you save COROS exports (e.g. Downloads). <b>Sync</b> then imports any new files in it.</p>
            <div class="row">
              <button class="btn ${dir ? '' : 'primary'}" id="choose">${dir ? 'Change folder' : 'Choose folder'}</button>
              ${dir ? `<button class="btn primary" id="sync">Sync now</button><span class="muted small">Folder: <b>${u.esc(dir.name)}</b>${lastSync ? ` · last sync ${u.fmtDate(lastSync, 'short')} ${u.fmtDate(lastSync, 'time')}` : ''}</span>` : ''}
            </div>` : `<p class="hint mt-8">Folder sync needs Chrome or Edge. In this browser, use the import button or drag files onto the page.</p>`}
          <h3 class="mt-16">Import files</h3>
          <div class="drop-area mt-8" id="drop"><strong>Drop files here</strong> or <button class="link-btn" id="pick">choose files</button><div class="hint">.fit, .tcx, .gpx, .zip</div></div>
          <div class="callout mt-16"><b>Getting files out of COROS</b>
            <ol>
              <li>On a computer, sign in to the <b>COROS Training Hub</b> website and open <b>Activities</b>.</li>
              <li>Open a run and use <b>Export</b>, choosing <b>FIT</b>. Repeat for other runs, or select several and export them together if your account offers that.</li>
              <li>For your whole history, look for an account data export in your COROS account or privacy settings. It arrives as a .zip you can drop here unopened.</li>
            </ol>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Profile &amp; units</h2></div>
          <form id="prefs" class="form-grid">
            ${App.ui.field('Your name', `<input name="name" value="${u.esc(S.name)}" placeholder="Optional">`, 'full')}
            <div class="field"><span>Units</span><div class="seg">
              <label><input type="radio" name="units" value="mi" ${S.units !== 'km' ? 'checked' : ''}><span>Miles</span></label>
              <label><input type="radio" name="units" value="km" ${S.units === 'km' ? 'checked' : ''}><span>Kilometers</span></label></div></div>
            ${App.ui.field('Weeks start on', `<select name="weekStart"><option value="1" ${S.weekStart === 1 ? 'selected' : ''}>Monday</option><option value="0" ${S.weekStart === 0 ? 'selected' : ''}>Sunday</option></select>`)}
            ${App.ui.field('Max heart rate', `<input name="maxHr" type="number" min="120" max="230" value="${S.maxHr || ''}" placeholder="${hr.maxEstimated ? `${hr.max} (estimated)` : ''}">`)}
            ${App.ui.field('Resting heart rate', `<input name="restHr" type="number" min="30" max="100" value="${S.restHr || ''}" placeholder="e.g. 52">`)}
            ${App.ui.field(`Weekly mileage goal (${u.unit()})`, `<input name="weeklyGoal" type="number" min="0" step="0.5" value="${u.distInput(S.weeklyGoal, 1)}" placeholder="Optional">`, 'full')}
            <p class="hint full">Heart-rate zones, training load and fitness use your max and resting heart rate. ${hr.maxEstimated ? 'Until you set a max, the highest heart rate from your runs in the past year is used.' : ''}</p>
            <div class="full row"><button class="btn primary" type="submit">Save settings</button></div>
          </form>
          <h3 class="mt-16">Heart-rate zones</h3>
          <div class="table-wrap mt-8"><table class="data"><tbody>${App.metrics.zones().map((z, i) => `<tr><td><span class="z${i + 1}" style="display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:8px"></span>${z.name}</td><td class="num">${z.lo}–${z.hi} bpm</td></tr>`).join('')}</tbody></table></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Your data</h2></div>
        <p>Everything is saved in this browser on this computer, not in the cloud. Download a backup now and then, and use it to move your log to another browser or computer.</p>
        <div class="row mt-12">
          <button class="btn" id="export">Download backup</button>
          <button class="btn" id="restore">Restore from backup</button>
          <span class="spacer"></span>
          <button class="btn danger" id="wipe">Delete all data</button>
        </div>
      </div>`;

    const importAndRefresh = async (files) => { if (files.length) { await App.importers.importFiles(files); App.refresh(); } };
    root.querySelector('#pick').onclick = async () => importAndRefresh(await App.ui.pickFiles(App.importers.ACCEPT));
    const choose = root.querySelector('#choose');
    if (choose) choose.onclick = async () => {
      try {
        await App.importers.chooseSyncFolder();
        await App.importers.syncFolder();
        App.refresh();
      } catch (e) { if (e.name !== 'AbortError') App.ui.toast(e.message); }
    };
    const sync = root.querySelector('#sync');
    if (sync) sync.onclick = async () => {
      sync.disabled = true; sync.textContent = 'Syncing…';
      try { await App.importers.syncFolder(); } catch (e) { App.ui.toast(e.message); }
      App.refresh();
    };

    root.querySelector('#prefs').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const oldHr = [S.maxHr, S.restHr];
      const goal = Number(fd.get('weeklyGoal')) || null;
      S.name = String(fd.get('name') || '').trim();
      S.units = fd.get('units') === 'km' ? 'km' : 'mi';
      S.weeklyGoal = goal ? goal * u.unitM() : null; // uses the newly chosen unit
      S.weekStart = Number(fd.get('weekStart'));
      S.maxHr = Number(fd.get('maxHr')) || null;
      S.restHr = Number(fd.get('restHr')) || null;
      await App.store.save('settings');
      if (oldHr[0] !== S.maxHr || oldHr[1] !== S.restHr) {
        App.ui.toast('Recalculating training load…');
        await App.metrics.recomputeAll();
      }
      App.ui.toast('Settings saved');
      App.refresh();
    });

    root.querySelector('#export').onclick = async () => {
      const data = await App.store.exportAll();
      App.ui.download(`running-hq-backup-${u.iso(new Date())}.json`, JSON.stringify(data));
    };
    root.querySelector('#restore').onclick = async () => {
      const [file] = await App.ui.pickFiles('.json', false);
      if (!file) return;
      if (!App.ui.confirm('Restoring replaces everything currently in Running HQ with the backup. Continue?')) return;
      try {
        await App.store.importAll(JSON.parse(await file.text()));
        App.ui.toast('Backup restored');
        App.refresh();
      } catch (e) { App.ui.toast(e.message); }
    };
    root.querySelector('#wipe').onclick = async () => {
      if (!App.ui.confirm('Delete ALL runs, plans, races, shoes and settings from this browser? This cannot be undone. Download a backup first if you might want them.')) return;
      await App.store.clearAll();
      App.ui.toast('All data deleted');
      App.refresh();
    };
  };
})(window.App);
