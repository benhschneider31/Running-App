/* Cloud backup to a private GitHub repository.
   After every change, Running HQ commits a backup of everything to a private repo
   you own (default name running-hq-data), so your data survives losing a browser
   and any device can load it:
     backup.json           plans, races, shoes, settings and every run's summary
     streams/YYYY-MM.json  per-second run data, one file per month of runs
   Each backup is a git commit, so the repo keeps the full history of your data.
   The access token never leaves this browser except to talk to api.github.com. */
(function (App) {
  const u = App.util;
  const API = 'https://api.github.com';
  const KV = 'cloud';
  const MAIN = 'backup.json';
  const STREAM_DIR = 'streams';

  // cfg: { owner, repo, token, branch, sha, lastBackup, months: { 'YYYY-MM': { ids: [...], sha } } }
  let cfg = null;
  let timer = null, writing = false, pending = false;
  const status = { state: 'off', error: null, remote: null }; // off | ok | busy | conflict | error

  /* ---------- GitHub REST helpers ---------- */
  async function gh(path, { method = 'GET', body, raw = false, token = cfg && cfg.token } = {}) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch { /* not JSON */ }
      const err = new Error(friendly(res.status, msg));
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    return raw ? res.text() : res.json();
  }

  function friendly(code, msg) {
    if (code === 401) return 'GitHub rejected the access token. It may have expired; paste a new one.';
    if (code === 403) return `GitHub refused the request${msg ? `: ${msg}` : ''}. Check that the token can read and write Contents on the data repo.`;
    if (code === 404) return 'Repository or file not found. Check the repo name, and that the token has access to it.';
    return `GitHub error ${code}${msg ? `: ${msg}` : ''}`;
  }

  const repoPath = (p = '') => `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${p}`;
  const contentsPath = (file) => repoPath(`/contents/${file.split('/').map(encodeURIComponent).join('/')}`);

  /** UTF-8 safe base64 of a (possibly very large) string. */
  function b64(text) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',', 2)[1] || '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(new Blob([text], { type: 'application/json' }));
    });
  }

  /** File metadata (sha) or null when it doesn't exist. Works for files up to 100 MB. */
  async function meta(file) {
    try { return await gh(`${contentsPath(file)}?ref=${encodeURIComponent(cfg.branch)}`); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }

  async function readJson(file) {
    return JSON.parse(await gh(`${contentsPath(file)}?ref=${encodeURIComponent(cfg.branch)}`, { raw: true }));
  }

  /** Create or update a file. Throws status 409/422 if sha is stale. Returns the new sha. */
  async function put(file, text, sha, message) {
    const body = { message, content: await b64(text), branch: cfg.branch };
    if (sha) body.sha = sha;
    const r = await gh(contentsPath(file), { method: 'PUT', body });
    return r.content.sha;
  }

  const saveCfg = () => App.store.setKV(KV, cfg);

  /* ---------- what goes into the cloud ---------- */
  function snapshot() {
    const s = App.state;
    return {
      app: 'running-hq', version: 1, kind: 'cloud', streamsIncluded: false, streamsInRepo: true,
      exportedAt: new Date().toISOString(),
      activities: s.activities, shoes: s.shoes, plans: s.plans, races: s.races, settings: s.settings,
    };
  }

  /** Runs with per-second data, grouped by month: { 'YYYY-MM': [ids sorted] } */
  function streamMonths() {
    const out = {};
    for (const a of App.state.activities) {
      if (!a.hasStreams || !a.startTime) continue;
      const m = String(a.startTime).slice(0, 7);
      (out[m] = out[m] || []).push(a.id);
    }
    for (const m of Object.keys(out)) out[m].sort();
    return out;
  }
  const sameIds = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

  /* ---------- connect / disconnect ---------- */
  async function load() {
    cfg = (await App.store.getKV(KV)) || null;
    status.state = cfg ? 'ok' : 'off';
    status.error = null; status.remote = null;
  }

  async function init() {
    await load();
    updateBanner();
    if (cfg) checkRemote().catch((e) => console.warn('Cloud check failed', e));
  }

  /**
   * Connect to a private repo. If the repo already holds a backup, onExisting(info)
   * decides: 'restore' (load it here), 'replace' (overwrite it), or anything else to cancel.
   */
  async function connect({ owner, repo, token }, onExisting) {
    owner = String(owner || '').trim(); repo = String(repo || '').trim(); token = String(token || '').trim();
    if (!owner || !repo || !token) throw new Error('Fill in your GitHub user name, the repo name and the token.');
    const info = await gh(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, { token });
    if (!info.private) throw new Error(`${owner}/${repo} is public. Your running data must go to a private repository.`);
    if (info.permissions && !info.permissions.push) throw new Error('That token can read the repo but not write to it. Give it Contents: Read and write.');
    const prev = cfg;
    cfg = { owner, repo, token, branch: info.default_branch || 'main', sha: null, lastBackup: null, months: {} };
    try {
      const m = await meta(MAIN);
      if (m) {
        const existing = await readJson(MAIN);
        const choice = await onExisting(existing);
        if (choice === 'restore') {
          await saveCfg();
          await restore();
          return 'restored';
        }
        if (choice !== 'replace') { cfg = prev; return 'cancelled'; }
        cfg.sha = m.sha;
      }
      await saveCfg();
      status.state = 'ok'; status.error = null; status.remote = null;
      await write({ force: true });
      return 'connected';
    } catch (e) {
      cfg = prev;
      throw e;
    }
  }

  async function disconnect() {
    clearTimeout(timer);
    cfg = null;
    status.state = 'off'; status.error = null; status.remote = null;
    await App.store.setKV(KV, null);
    updateBanner();
  }

  /* ---------- backing up ---------- */
  /** Called after every save; commits shortly after changes stop. */
  function schedule(delay = 4000) {
    if (!cfg || status.state === 'conflict') return;
    clearTimeout(timer);
    timer = setTimeout(() => write(), delay);
  }

  async function write({ force = false } = {}) {
    if (!cfg) return false;
    if (writing) { pending = true; return false; }
    writing = true;
    const prevState = status.state;
    status.state = 'busy'; updateBanner();
    let ok = false;
    try {
      const data = snapshot();
      if (!force && App.backup.isEmpty(data)) { status.state = prevState === 'busy' ? 'ok' : prevState; return false; }

      // 1. per-second data: re-upload only months whose runs changed
      const months = streamMonths();
      cfg.months = cfg.months || {};
      for (const [m, ids] of Object.entries(months)) {
        if (sameIds(cfg.months[m] && cfg.months[m].ids, ids)) continue;
        const streams = {};
        for (const id of ids) { const s = await App.store.getStreams(id); if (s) streams[id] = s; }
        const file = `${STREAM_DIR}/${m}.json`;
        let sha = cfg.months[m] && cfg.months[m].sha;
        if (!sha) { const ex = await meta(file); sha = ex && ex.sha; }
        const text = JSON.stringify({ app: 'running-hq', month: m, streams });
        try {
          sha = await put(file, text, sha, `Run data for ${m}`);
        } catch (e) {
          if (e.status !== 409 && e.status !== 422) throw e;
          const ex = await meta(file); // stream files only ever grow, so overwrite is safe
          sha = await put(file, text, ex && ex.sha, `Run data for ${m}`);
        }
        cfg.months[m] = { ids, sha };
        await saveCfg();
      }

      // 2. everything else, guarded so one device can't silently overwrite another
      try {
        cfg.sha = await put(MAIN, JSON.stringify(data), cfg.sha, `Backup ${data.exportedAt}`);
      } catch (e) {
        if (e.status === 409 || e.status === 422 || (e.status === 404 && cfg.sha)) {
          status.state = 'conflict';
          status.remote = await remoteInfo().catch(() => null);
          return false;
        }
        throw e;
      }
      cfg.lastBackup = data.exportedAt;
      await saveCfg();
      status.state = 'ok'; status.error = null; status.remote = null;
      ok = true;
    } catch (e) {
      console.warn('Cloud backup failed', e);
      status.state = 'error'; status.error = e.message;
    } finally {
      writing = false;
      updateBanner();
      if (pending) { pending = false; schedule(1000); }
    }
    return ok;
  }

  async function remoteInfo() {
    const m = await meta(MAIN);
    if (!m) return null;
    const d = await readJson(MAIN);
    return { sha: m.sha, exportedAt: d.exportedAt, summary: App.backup.describe(d) };
  }

  /** On start: has another device backed up since this browser last did? */
  async function checkRemote() {
    if (!cfg || !cfg.sha) return;
    const m = await meta(MAIN);
    if (m && m.sha !== cfg.sha) {
      status.state = 'conflict';
      status.remote = await remoteInfo();
      updateBanner();
      if (location.hash.startsWith('#/settings')) App.refresh();
    }
  }

  /** Overwrite the cloud copy with this browser's data. */
  async function overwrite() {
    const m = await meta(MAIN);
    cfg.sha = m ? m.sha : null;
    status.state = 'ok';
    return write({ force: true });
  }

  /** Replace this browser's data with the cloud copy, including per-second data. */
  async function restore(onProgress) {
    const m = await meta(MAIN);
    if (!m) throw new Error('There is no backup in that repository yet.');
    const data = await readJson(MAIN);
    const streams = {};
    cfg.months = {};
    let files = [];
    try { files = await gh(`${contentsPath(STREAM_DIR)}?ref=${encodeURIComponent(cfg.branch)}`); }
    catch (e) { if (e.status !== 404) throw e; }
    files = (Array.isArray(files) ? files : []).filter((f) => /^\d{4}-\d{2}\.json$/.test(f.name));
    let done = 0;
    for (const f of files) {
      if (onProgress) onProgress(++done, files.length);
      const d = await readJson(`${STREAM_DIR}/${f.name}`);
      Object.assign(streams, d.streams || {});
      cfg.months[f.name.slice(0, 7)] = { ids: Object.keys(d.streams || {}).sort(), sha: f.sha };
    }
    clearTimeout(timer);
    await App.store.importAll({ ...data, streams, streamsIncluded: true });
    // importAll's saves schedule a backup; the cloud already has this data
    clearTimeout(timer);
    cfg.sha = m.sha;
    cfg.lastBackup = data.exportedAt;
    // months whose ids no longer match (e.g. a run was deleted) get rewritten on the next change
    await saveCfg();
    status.state = 'ok'; status.error = null; status.remote = null;
    await App.backup.load();
    updateBanner();
  }

  /* ---------- banner (top of every page) ---------- */
  function bannerHtml() {
    if (!cfg) return '';
    if (status.state === 'conflict') {
      const r = status.remote;
      const when = r && r.exportedAt ? `${u.fmtDate(r.exportedAt, 'medium')} at ${u.fmtDate(r.exportedAt, 'time')}` : 'recently';
      return `<span>Your cloud backup was updated from another device ${when}${r ? ` (${u.esc(r.summary)})` : ''}. Cloud backup is paused until you choose.</span>
        <button class="btn small primary" data-cloud="restore">Load cloud copy</button><button class="btn small ghost" data-cloud="overwrite">Keep this browser's</button>`;
    }
    if (status.state === 'error') {
      return `<span>Cloud backup failed${status.error ? `: ${u.esc(status.error)}` : ''}.</span><button class="btn small primary" data-cloud="retry">Try again</button>`;
    }
    return '';
  }

  function updateBanner() {
    const el = document.getElementById('cloud-banner');
    if (!el) return;
    const html = bannerHtml();
    el.hidden = !html;
    el.innerHTML = html;
    el.querySelectorAll('[data-cloud]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.cloud;
      b.disabled = true;
      try {
        if (act === 'retry') { if (await write({ force: true })) App.ui.toast('Backed up to the cloud'); }
        if (act === 'overwrite' && App.ui.confirm('Replace the cloud backup with what is in this browser? The older version stays in the repo history.')) {
          if (await overwrite()) App.ui.toast('Cloud backup updated');
        }
        if (act === 'restore' && App.ui.confirm('Replace everything in this browser with the cloud backup?')) {
          await restore((d, n) => App.ui.toast(`Loading run data… ${d} of ${n}`));
          App.ui.toast('Loaded your cloud backup');
        }
      } catch (e) { App.ui.toast(e.message); }
      b.disabled = false;
      updateBanner();
      App.refresh();
    }));
  }

  App.cloud = {
    init, load, connect, disconnect, schedule, write, overwrite, restore, updateBanner, status,
    get connected() { return !!cfg; },
    get repoName() { return cfg ? `${cfg.owner}/${cfg.repo}` : null; },
    get repoUrl() { return cfg ? `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}` : null; },
    get lastBackup() { return cfg ? cfg.lastBackup : null; },
  };
})(window.App);
