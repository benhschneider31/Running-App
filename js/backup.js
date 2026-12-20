/* Keeping data safe:
   1. Automatic backup file (Chrome/Edge): after every change, the app rewrites a
      JSON backup file the user picked once.
   2. Persistent storage: asks the browser not to clear the app's data to free space. */
(function (App) {
  const u = App.util;
  const canAuto = () => 'showSaveFilePicker' in window;
  const canPersist = () => !!(navigator.storage && navigator.storage.persist);

  let handle = null;
  let timer = null;
  let writing = false, pending = false;
  let nudgeDismissed = false;
  const status = { state: 'off', lastBackup: null, error: null, persisted: null }; // state: off | ok | paused | error

  /** Everything except per-second run data, which can be rebuilt by re-importing FIT files. */
  function snapshot() {
    const s = App.state;
    return {
      app: 'running-hq', version: 1, kind: 'auto', streamsIncluded: false, exportedAt: new Date().toISOString(),
      activities: s.activities, shoes: s.shoes, plans: s.plans, races: s.races, settings: s.settings,
    };
  }
  const isEmpty = (d) => !(d && (d.activities?.length || d.plans?.length || d.races?.length || d.shoes?.length));
  const describe = (d) => [
    [d.plans?.length, 'plan'], [d.activities?.length, 'run'], [d.races?.length, 'race'], [d.shoes?.length, 'shoe'],
  ].map(([n, w]) => `${n || 0} ${w}${n === 1 ? '' : 's'}`).join(', ');

  /* ---------- persistent storage ---------- */
  async function requestPersist() {
    if (!canPersist()) { status.persisted = null; return null; }
    try {
      status.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    } catch { status.persisted = false; }
    return status.persisted;
  }

  /* ---------- automatic backup file ---------- */
  async function load() {
    handle = null;
    status.state = 'off'; status.error = null;
    if (!canAuto()) { updateBanner(); return; }
    handle = (await App.store.getKV('backupFile')) || null;
    status.lastBackup = (await App.store.getKV('lastBackup')) || null;
    nudgeDismissed = !!(await App.store.getKV('backupNudgeDismissed'));
    if (handle) {
      try { status.state = (await handle.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ok' : 'paused'; }
      catch { status.state = 'paused'; }
    }
    updateBanner();
  }

  async function init() {
    await requestPersist();
    await load();
  }

  /** Called after every save; writes the file shortly after changes stop. */
  function schedule(delay = 800) {
    if (!handle) return;
    if (status.state !== 'ok') { updateBanner(); return; }
    clearTimeout(timer);
    timer = setTimeout(write, delay);
  }

  async function write() {
    if (!handle) return false;
    if (writing) { pending = true; return false; }
    writing = true;
    let ok = false;
    try {
      const data = snapshot();
      if (isEmpty(data)) return false; // never replace a good backup with an empty one
      const w = await handle.createWritable();
      await w.write(JSON.stringify(data));
      await w.close();
      status.lastBackup = data.exportedAt;
      status.state = 'ok'; status.error = null;
      await App.store.setKV('lastBackup', status.lastBackup);
      ok = true;
    } catch (e) {
      console.warn('Automatic backup failed', e);
      status.state = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'paused' : 'error';
      status.error = e && e.message;
    } finally {
      writing = false;
      updateBanner();
      if (pending) { pending = false; schedule(300); }
    }
    return ok;
  }

  async function readBackup(h) {
    try {
      const f = await h.getFile();
      if (!f.size) return null;
      const d = JSON.parse(await f.text());
      return d && d.app === 'running-hq' ? d : null;
    } catch { return null; }
  }

  /** Let the user pick (or create) the backup file. Must run from a click. */
  async function choose() {
    if (!canAuto()) throw new Error('Automatic backup needs Chrome or Edge');
    const h = await window.showSaveFilePicker({
      id: 'running-hq-backup',
      suggestedName: 'running-hq-backup.json',
      types: [{ description: 'Running HQ backup', accept: { 'application/json': ['.json'] } }],
    });
    const existing = await readBackup(h);
    const current = snapshot();
    if (existing && !isEmpty(existing)) {
      const when = existing.exportedAt ? u.fmtDate(existing.exportedAt, 'medium') + ' ' + u.fmtDate(existing.exportedAt, 'time') : 'an earlier date';
      if (isEmpty(current)) {
        if (!App.ui.confirm(`That file already has a Running HQ backup from ${when} (${describe(existing)}).\n\nRestore it into Running HQ now? Backups will then keep going to that file.`)) return false;
        await App.store.importAll(existing);
      } else if (!App.ui.confirm(`That file already has a Running HQ backup from ${when} (${describe(existing)}).\n\nReplace it with what's in Running HQ now (${describe(current)})?`)) {
        return false;
      }
    }
    handle = h;
    await App.store.setKV('backupFile', h);
    status.state = 'ok';
    await write();
    App.ui.toast(isEmpty(snapshot()) ? 'Backup file set. It will be written as soon as you add something.' : `Backed up to ${h.name}`);
    return true;
  }

  /** Re-grant permission after a browser restart. Must run from a click. */
  async function resume() {
    if (!handle) return false;
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') { status.state = 'paused'; updateBanner(); return false; }
    status.state = 'ok';
    const ok = await write();
    if (ok) App.ui.toast('Automatic backup is back on');
    return ok;
  }

  async function turnOff() {
    clearTimeout(timer);
    handle = null;
    status.state = 'off';
    await App.store.setKV('backupFile', null);
    updateBanner();
  }

  /* ---------- reminder banner (top of every page) ---------- */
  function updateBanner() {
    const el = document.getElementById('banner');
    if (!el) return;
    let html = '';
    if (handle && status.state === 'paused') {
      html = `<span>Automatic backup is paused. Your browser needs your OK again after a restart.</span><button class="btn small primary" data-banner="resume">Resume backups</button>`;
    } else if (handle && status.state === 'error') {
      html = `<span>The last automatic backup failed${status.error ? `: ${u.esc(status.error)}` : ''}.</span><button class="btn small primary" data-banner="resume">Try again</button>`;
    } else if (!handle && canAuto() && !nudgeDismissed && !(App.cloud && App.cloud.connected) && !isEmpty(snapshot())) {
      html = `<span>Your plans and runs are only stored in this browser. Turn on automatic backup to also keep them in a file.</span>
        <a class="btn small primary" href="#/settings" data-banner="setup">Set up backup</a><button class="btn small ghost" data-banner="dismiss">Not now</button>`;
    }
    el.hidden = !html;
    el.innerHTML = html;
    el.querySelectorAll('[data-banner]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.banner;
      if (act === 'resume') { try { await resume(); } catch (e) { App.ui.toast(e.message); } }
      if (act === 'dismiss') { nudgeDismissed = true; await App.store.setKV('backupNudgeDismissed', true); updateBanner(); }
      if (act === 'setup') setTimeout(() => document.getElementById('safety')?.scrollIntoView({ block: 'start' }), 300);
      if (location.hash.startsWith('#/settings')) App.refresh();
    }));
  }

  App.backup = {
    init, load, schedule, write, choose, resume, turnOff, requestPersist, updateBanner,
    canAuto, canPersist, status, isEmpty, describe,
    get fileName() { return handle ? handle.name : null; },
  };
})(window.App);
