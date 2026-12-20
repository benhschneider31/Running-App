/* Local storage in IndexedDB. Small collections live in memory (App.state) and are
   written back whole; per-second run data (streams) is kept in its own store. */
(function (App) {
  const DB_NAME = 'running-hq';
  const COLLECTIONS = ['activities', 'shoes', 'plans', 'races', 'settings'];
  const KEEP_ON_RESTORE = ['backupFile', 'lastBackup', 'backupNudgeDismissed', 'syncDir', 'syncSeen', 'lastSync', 'cloud'];
  let db;

  const DEFAULT_SETTINGS = {
    name: '',
    units: 'mi',
    weekStart: 1,
    maxHr: null,
    restHr: null,
    weeklyGoal: null, // meters
    activePlanId: null,
  };

  App.state = { activities: [], shoes: [], plans: [], races: [], settings: { ...DEFAULT_SETTINGS } };

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('streams')) d.createObjectStore('streams');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function run(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const sortActivities = () => App.state.activities.sort((a, b) => (a.startTime < b.startTime ? 1 : -1));

  App.store = {
    DEFAULT_SETTINGS,
    async init() {
      db = await open();
      for (const key of COLLECTIONS) {
        const v = await run('kv', 'readonly', (s) => s.get(key));
        if (v != null) App.state[key] = key === 'settings' ? { ...DEFAULT_SETTINGS, ...v } : v;
      }
      sortActivities();
    },
    async save(key) {
      if (key === 'activities') sortActivities();
      await run('kv', 'readwrite', (s) => s.put(App.state[key], key));
      if (App.backup) App.backup.schedule();
      if (App.cloud) App.cloud.schedule();
    },
    getKV: (key) => run('kv', 'readonly', (s) => s.get(key)),
    setKV: (key, value) => run('kv', 'readwrite', (s) => s.put(value, key)),
    getStreams: (id) => run('streams', 'readonly', (s) => s.get(id)),
    putStreams: (id, streams) => run('streams', 'readwrite', (s) => s.put(streams, id)),
    deleteStreams: (id) => run('streams', 'readwrite', (s) => s.delete(id)),

    async exportAll() {
      const streams = {};
      const keys = await run('streams', 'readonly', (s) => s.getAllKeys());
      for (const k of keys) streams[k] = await App.store.getStreams(k);
      const out = { app: 'running-hq', version: 1, exportedAt: new Date().toISOString(), streams };
      for (const key of COLLECTIONS) out[key] = App.state[key];
      return out;
    },
    async importAll(data) {
      if (!data || data.app !== 'running-hq') throw new Error('This is not a Running HQ backup file.');
      // keep this browser's backup-file and sync-folder setup across a restore
      const keep = {};
      for (const k of KEEP_ON_RESTORE) keep[k] = await App.store.getKV(k);
      await App.store.clearAll();
      for (const [k, v] of Object.entries(keep)) if (v != null) await App.store.setKV(k, v);
      const streams = data.streams || {};
      for (const [id, s] of Object.entries(streams)) await App.store.putStreams(id, s);
      for (const key of COLLECTIONS) {
        if (data[key] != null) App.state[key] = key === 'settings' ? { ...DEFAULT_SETTINGS, ...data[key] } : data[key];
      }
      // automatic backups leave out per-second data; re-importing the FIT files restores it
      let missing = 0;
      App.state.activities.forEach((a) => { if (a.hasStreams && !streams[a.id]) { a.hasStreams = false; missing++; } });
      if (missing) await App.store.setKV('syncSeen', []); // let folder sync offer those files again
      for (const key of COLLECTIONS) await App.store.save(key);
    },
    async clearAll() {
      await run('kv', 'readwrite', (s) => s.clear());
      await run('streams', 'readwrite', (s) => s.clear());
      App.state.activities = []; App.state.shoes = []; App.state.plans = []; App.state.races = [];
      App.state.settings = { ...DEFAULT_SETTINGS };
    },
  };
})(window.App);
