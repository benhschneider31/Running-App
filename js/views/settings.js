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
    const bk = App.backup.status;
    let persisted = null;
    if (App.backup.canPersist()) { try { persisted = await navigator.storage.persisted(); } catch { persisted = false; } }

    root.innerHTML = `
      <div class="page-header"><div><h1>Sync &amp; settings</h1><div class="sub">${counts.runs} runs${counts.all > counts.runs ? ` (+${counts.all - counts.runs} other activities)` : ''} stored in this browser</div></div></div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-header"><h2>COROS sync</h2></div>
          <p>COROS doesn't offer a public connection for personal apps, so Running HQ reads the activity files COROS exports: <b>.fit</b> (best), <b>.tcx</b> or <b>.gpx</b>, one at a time or as a <b>.zip</b>. Runs you've already imported are skipped automatically.</p>
          ${canFolder ? `
            <h3 class="mt-16">One-click folder sync</h3>
            <p class="hint" style="margin:4px 0 10px">Pick the folder where you save COROS exports (e.g. Downloads). <b>Sync</b> then imports any new files in it. Once your browser lets the app read the folder on every visit, new files are imported by themselves when you open the app.</p>
            <div class="row">
              <button class="btn ${dir ? '' : 'primary'}" id="choose">${dir ? 'Change folder' : 'Choose folder'}</button>
              ${dir ? `<button class="btn primary" id="sync">Sync now</button><span class="muted small">Folder: <b>${u.esc(dir.name)}</b>${lastSync ? ` · last sync ${u.fmtDate(lastSync, 'short')} ${u.fmtDate(lastSync, 'time')}` : ''}</span>` : ''}
            </div>` : `<p class="hint mt-8">Folder sync needs Chrome or Edge on a computer. Here, use <b>choose files</b> below<span class="only-desktop"> or drag files onto the page</span>.</p>`}
          <h3 class="mt-16">Import files</h3>
          <div class="drop-area mt-8" id="drop"><span class="only-desktop"><strong>Drop files or a folder here</strong>, or <button class="link-btn" id="pick-folder">choose a folder</button> or </span><button class="link-btn" id="pick">choose files</button><div class="hint">.fit, .tcx, .gpx, .zip · runs already in your log are skipped</div></div>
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

      ${phoneCard()}

      <div class="card" id="safety">
        <div class="card-header"><h2>Keep your data safe</h2></div>
        <p>Running HQ saves to this browser every time you change something. These layers keep your plans and runs from being lost:</p>
        <div class="grid cols-2 mt-12">
          <div class="safe-box">
            <h3>Automatic backup file ${backupPill()}</h3>
            ${backupBody()}
          </div>
          <div class="safe-box">
            <h3>Protected storage ${persisted === true ? '<span class="pill good">On</span>' : persisted === false ? '<span class="pill warn">Not granted yet</span>' : '<span class="pill muted">Not available</span>'}</h3>
            ${persisted === true
              ? `<p class="small">Your browser won't clear Running HQ's data on its own, even when your disk is low on space.</p>`
              : persisted === false
                ? `<p class="small">Your browser decides this itself. Chrome and Edge usually allow it once you bookmark the page or use it regularly. The backup file protects you either way.</p>
                   <div class="row"><button class="btn small" id="persist">Ask again</button></div>`
                : `<p class="small">This browser doesn't support it. Use the backup file or download backups instead.</p>`}
            <p class="hint">Clearing your browser's site data still erases Running HQ. That's what the backup file is for.</p>
          </div>
        </div>
        <div class="safe-box mt-12" id="cloud">
          <h3>Cloud backup ${cloudPill()}</h3>
          ${cloudBody()}
        </div>
        <h3 class="mt-16">Manual backup</h3>
        <p class="hint" style="margin:2px 0 10px">A full backup also includes the per-second data behind each run's charts and splits. Use it to move Running HQ to another browser or computer.</p>
        <div class="row">
          <button class="btn" id="export">Download full backup</button>
          <button class="btn" id="restore">Restore from backup</button>
          <span class="spacer"></span>
          <button class="btn danger" id="wipe">Delete all data</button>
        </div>
      </div>`;

    function phoneCard() {
      const P = App.pwa;
      const installed = P.isStandalone();
      const steps = P.isIOS
        ? `<ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li><li>Open Running HQ from its new icon.</li></ol>`
        : P.isAndroid
          ? `<ol><li>Open this page in <b>Chrome</b>.</li><li>Tap <b>⋮</b>, then <b>Add to Home screen</b> or <b>Install app</b>.</li></ol>`
          : `<ol><li>On your phone, open this page's web address (it must start with <b>https://</b>).</li><li><b>iPhone:</b> in Safari, tap <b>Share</b> → <b>Add to Home Screen</b>. <b>Android:</b> in Chrome, tap <b>⋮</b> → <b>Install app</b>.</li></ol>`;
      return `<div class="card mt-16" id="install">
        <div class="card-header"><h2>Use it on your phone</h2>${installed ? '<span class="pill good">Installed</span>' : ''}</div>
        ${installed
          ? `<p>You're using the installed app. It opens from your home screen and works without a connection.</p>`
          : `<p>Running HQ can live on your home screen like an app and works without a connection.</p>
             ${P.canPrompt() ? `<div class="row mt-12"><button class="btn primary" id="install-btn">Install Running HQ</button></div>` : `<div class="callout mt-12">${steps}</div>`}`}
        <p class="hint mt-12"><b>Each device keeps its own data.</b> Runs and plans on your computer don't appear on your phone by themselves${P.isIOS ? ', and on iPhone the home-screen app and Safari keep separate copies too' : ''}. To get the same data on both, turn on <b>Cloud backup</b> below and choose <b>Load from cloud</b> on the other device, or use <b>Download full backup</b> and <b>Restore from backup</b>.</p>
      </div>`;
    }
    function cloudPill() {
      const st = App.cloud.status.state;
      if (!App.cloud.connected) return '<span class="pill muted">Off</span>';
      return { ok: '<span class="pill good">On</span>', busy: '<span class="pill good">Saving…</span>', conflict: '<span class="pill warn">Paused</span>', error: '<span class="pill bad">Failed</span>' }[st] || '';
    }
    function cloudBody() {
      if (!App.cloud.connected) {
        return `<p class="small">Saves everything, including per-second run data, to a <b>private GitHub repository</b> after every change. Any browser, computer or phone can then load it, and the repo keeps a history of every backup.</p>
          <div class="row"><button class="btn small primary" id="cl-connect">Set up cloud backup</button><button class="btn small ghost" id="cl-load">Load from cloud</button></div>`;
      }
      const lb = App.cloud.lastBackup;
      const last = lb ? `${u.fmtDate(lb, 'medium')} at ${u.fmtDate(lb, 'time')}` : 'not yet';
      return `<p class="small">Saving to <a href="${u.esc(App.cloud.repoUrl)}" target="_blank" rel="noopener"><b>${u.esc(App.cloud.repoName)}</b></a> · last backup ${last}</p>
        <div class="row"><button class="btn small" id="cl-now">Back up now</button><button class="btn small ghost" id="cl-restore">Load cloud copy</button><button class="btn small ghost danger" id="cl-off">Disconnect</button></div>
        <p class="hint">Disconnecting only stops backups from this browser. Your repo and its history are kept.</p>`;
    }
    function cloudDialog(mode) {
      const prev = { owner: '', repo: 'running-hq-data' };
      App.ui.modal({
        title: mode === 'load' ? 'Load from cloud' : 'Set up cloud backup',
        submitLabel: mode === 'load' ? 'Load my data' : 'Connect',
        body: `
          <ol class="small" style="margin:0 0 12px 18px;line-height:1.6">
            <li><a href="https://github.com/new?name=running-hq-data&visibility=private&description=Running%20HQ%20backups" target="_blank" rel="noopener">Create a private repository</a> named <b>running-hq-data</b> (skip if you already have it).</li>
            <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Create a fine-grained token</a>: under <b>Repository access</b> choose <b>Only select repositories</b> → running-hq-data, and under <b>Permissions</b> set <b>Contents</b> to <b>Read and write</b>. Pick a long expiration.</li>
            <li>Paste it below. It's kept only in this browser.</li>
          </ol>
          <div class="form-grid">
            ${App.ui.field('GitHub user name', `<input name="owner" required value="${u.esc(prev.owner)}" placeholder="your-github-name" autocomplete="username">`)}
            ${App.ui.field('Repository', `<input name="repo" required value="${u.esc(prev.repo)}">`)}
            ${App.ui.field('Access token', `<input name="token" type="password" required placeholder="github_pat_…" autocomplete="off">`, 'full')}
          </div>`,
        onSubmit: async (fd) => {
          App.ui.toast('Connecting to GitHub…');
          const res = await App.cloud.connect(
            { owner: fd.get('owner'), repo: fd.get('repo'), token: fd.get('token') },
            async (existing) => {
              const when = existing.exportedAt ? `${u.fmtDate(existing.exportedAt, 'medium')} ${u.fmtDate(existing.exportedAt, 'time')}` : 'an earlier date';
              const here = App.backup.isEmpty({ ...App.state });
              if (mode === 'load' || here) {
                return App.ui.confirm(`The repo has a backup from ${when} (${App.backup.describe(existing)}).\n\nLoad it into this browser now?${here ? '' : ' This replaces what is here.'}`) ? 'restore' : 'cancel';
              }
              if (App.ui.confirm(`The repo already has a backup from ${when} (${App.backup.describe(existing)}).\n\nOK: load that backup into this browser (replaces what is here).\nCancel: choose whether to overwrite it instead.`)) return 'restore';
              return App.ui.confirm(`Overwrite the cloud backup with this browser's data (${App.backup.describe(App.state)})? The older version stays in the repo history.`) ? 'replace' : 'cancel';
            },
          );
          if (res === 'cancelled') return false;
          App.ui.toast(res === 'restored' ? 'Loaded your cloud backup. Backups will keep going there.' : 'Cloud backup is on');
          App.refresh();
        },
      });
    }

    function backupPill() {
      if (!App.backup.canAuto()) return '<span class="pill muted">Not available</span>';
      return { ok: '<span class="pill good">On</span>', paused: '<span class="pill warn">Paused</span>', error: '<span class="pill bad">Failed</span>', off: '<span class="pill muted">Off</span>' }[bk.state];
    }
    function backupBody() {
      if (!App.backup.canAuto()) {
        return `<p class="small">Needs Chrome or Edge. In this browser, use <b>Download full backup</b> below now and then.</p>`;
      }
      const last = bk.lastBackup ? `${u.fmtDate(bk.lastBackup, 'medium')} at ${u.fmtDate(bk.lastBackup, 'time')}` : 'not yet';
      if (bk.state === 'off') {
        return `<p class="small">Pick a file once, for example in OneDrive or your Running folder. Running HQ then rewrites it every time you change something, so your plans always exist as a real file too.</p>
          <div class="row"><button class="btn small primary" id="bk-choose">Choose backup file</button></div>
          <p class="hint">Includes plans, races, shoes, settings and every run's summary. Per-second run data is left out to keep it small; re-import your FIT files to bring the charts back.</p>`;
      }
      const fileLine = `<p class="small">Saving to <b>${u.esc(App.backup.fileName)}</b> · last backup ${last}</p>`;
      if (bk.state === 'ok') {
        return `${fileLine}<div class="row"><button class="btn small" id="bk-now">Back up now</button><button class="btn small ghost" id="bk-choose">Change file</button><button class="btn small ghost danger" id="bk-off">Turn off</button></div>`;
      }
      return `${fileLine}<p class="small">${bk.state === 'paused' ? 'Paused: your browser asks for your OK again after it restarts. In Chrome, choose “Allow on every visit” so it stays on.' : `The last backup failed${bk.error ? `: ${u.esc(bk.error)}` : ''}.`}</p>
        <div class="row"><button class="btn small primary" id="bk-resume">Resume backups</button><button class="btn small ghost" id="bk-choose">Change file</button><button class="btn small ghost danger" id="bk-off">Turn off</button></div>`;
    }

    const on = (id, fn) => { const el = root.querySelector(id); if (el) el.onclick = async () => { try { await fn(el); } catch (e) { if (e.name !== 'AbortError') App.ui.toast(e.message); } App.refresh(); }; };
    on('#install-btn', async () => { if (await App.pwa.promptInstall()) App.ui.toast('Installing Running HQ…'); });
    on('#bk-choose', () => App.backup.choose());
    on('#bk-now', async () => { if (await App.backup.write()) App.ui.toast('Backed up'); else if (App.backup.status.state === 'ok') App.ui.toast('Nothing to back up yet'); });
    on('#bk-resume', () => App.backup.resume());
    on('#bk-off', async () => { if (App.ui.confirm('Stop automatic backups? Your existing backup file is kept.')) await App.backup.turnOff(); });
    root.querySelector('#cl-connect')?.addEventListener('click', () => cloudDialog('setup'));
    root.querySelector('#cl-load')?.addEventListener('click', () => cloudDialog('load'));
    on('#cl-now', async () => { if (await App.cloud.write({ force: true })) App.ui.toast('Backed up to the cloud'); });
    on('#cl-restore', async () => {
      if (!App.ui.confirm('Replace everything in this browser with the cloud backup?')) return;
      await App.cloud.restore((d, n) => App.ui.toast(`Loading run data… ${d} of ${n}`));
      App.ui.toast('Loaded your cloud backup');
    });
    on('#cl-off', async () => { if (App.ui.confirm('Stop cloud backups from this browser? Your repo and its history are kept.')) await App.cloud.disconnect(); });
    on('#persist', async () => { App.ui.toast((await App.backup.requestPersist()) ? 'Storage is now protected' : 'Your browser hasn’t granted it yet'); });

    root.querySelector('#pick').onclick = async () => App.ui.importBatch(await App.ui.pickFiles(App.pwa.importAccept()));
    root.querySelector('#pick-folder').onclick = async () => App.ui.importBatch(await App.ui.pickFolder());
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
        const data = JSON.parse(await file.text());
        await App.store.importAll(data);
        App.ui.toast(data.streamsIncluded === false ? 'Backup restored. Re-import your FIT files to bring back run charts and splits.' : 'Backup restored');
        App.refresh();
      } catch (e) { App.ui.toast(e.message); }
    };
    root.querySelector('#wipe').onclick = async () => {
      if (!App.ui.confirm('Delete ALL runs, plans, races, shoes and settings from this browser? This cannot be undone. Your automatic backup file and cloud backup (if you set them up) are kept but no longer updated from this browser.')) return;
      await App.store.clearAll();
      await App.backup.load();
      await App.cloud.load();
      App.cloud.updateBanner();
      App.ui.toast('All data deleted');
      App.refresh();
    };
  };
})(window.App);
