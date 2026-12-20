/* Importing activities: FIT / GPX / TCX files, .zip bulk exports, .gz files,
   and "sync folder" (re-scan a folder of COROS exports for new files). */
(function (App) {
  const u = App.util;
  const EXT = /\.(fit|gpx|tcx|zip|gz)$/i;

  /* ---------- geometry ---------- */
  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371008.8, r = Math.PI / 180;
    const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  /* ---------- XML helpers (namespace agnostic) ---------- */
  const kids = (el, name) => (el ? Array.from(el.getElementsByTagNameNS('*', name)) : []);
  const first = (el, name) => kids(el, name)[0] || null;
  const num = (el, name) => { const n = first(el, name); const v = n ? parseFloat(n.textContent) : NaN; return isFinite(v) ? v : null; };
  const xml = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Could not read XML');
    return doc;
  };
  const emptyStreams = () => ({ t: [], d: [], hr: [], alt: [], spd: [], cad: [], lat: [], lon: [], pwr: [] });

  function fixCadence(streams) {
    // Some GPX/TCX exports store running cadence per leg; double it when it looks like that.
    const vals = streams.cad.filter((c) => c > 0);
    if (vals.length && u.sum(vals) / vals.length < 120) streams.cad = streams.cad.map((c) => (c != null ? c * 2 : null));
  }

  function parseGPX(text) {
    const doc = xml(text);
    const pts = kids(doc, 'trkpt');
    if (!pts.length) throw new Error('GPX file has no track points');
    const times = pts.map((p) => { const t = first(p, 'time'); return t ? Date.parse(t.textContent) : NaN; });
    const t0 = times.find((t) => isFinite(t));
    if (t0 == null) throw new Error('GPX file has no timestamps');
    const s = emptyStreams();
    let dist = 0, prev = null;
    pts.forEach((p, i) => {
      if (!isFinite(times[i])) return;
      const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
      if (prev && isFinite(lat)) dist += haversine(prev[0], prev[1], lat, lon);
      if (isFinite(lat)) prev = [lat, lon];
      s.t.push((times[i] - t0) / 1000);
      s.d.push(dist);
      s.lat.push(isFinite(lat) ? lat : null);
      s.lon.push(isFinite(lon) ? lon : null);
      s.alt.push(num(p, 'ele'));
      s.hr.push(num(p, 'hr'));
      s.cad.push(num(p, 'cad'));
      s.spd.push(null);
      s.pwr.push(num(p, 'power'));
    });
    const type = (first(doc, 'type')?.textContent || '').toLowerCase();
    fixCadence(s);
    return {
      source: 'gpx',
      name: first(first(doc, 'trk'), 'name')?.textContent?.trim() || null,
      sport: !type || type.includes('run') ? 'run' : type.includes('bik') || type.includes('cycl') ? 'ride' : type.includes('walk') ? 'walk' : type.includes('hik') ? 'hike' : 'other',
      startTime: new Date(t0).toISOString(),
      streams: s,
    };
  }

  function parseTCX(text) {
    const doc = xml(text);
    const act = first(doc, 'Activity');
    if (!act) throw new Error('TCX file has no activity');
    const sportAttr = (act.getAttribute('Sport') || '').toLowerCase();
    const tps = kids(act, 'Trackpoint');
    const times = tps.map((p) => { const t = first(p, 'Time'); return t ? Date.parse(t.textContent) : NaN; });
    const idTime = Date.parse(first(act, 'Id')?.textContent || '');
    const t0 = times.find((t) => isFinite(t)) ?? idTime;
    if (!isFinite(t0)) throw new Error('TCX file has no timestamps');
    const s = emptyStreams();
    let dist = 0, prev = null;
    tps.forEach((p, i) => {
      if (!isFinite(times[i])) return;
      const lat = num(p, 'LatitudeDegrees'), lon = num(p, 'LongitudeDegrees');
      let d = num(p, 'DistanceMeters');
      if (lat != null && prev) dist += haversine(prev[0], prev[1], lat, lon);
      if (lat != null) prev = [lat, lon];
      if (d == null) d = prev ? dist : null;
      s.t.push((times[i] - t0) / 1000);
      s.d.push(d);
      s.lat.push(lat); s.lon.push(lon);
      s.alt.push(num(p, 'AltitudeMeters'));
      s.hr.push(num(first(p, 'HeartRateBpm'), 'Value'));
      s.cad.push(num(p, 'RunCadence') ?? num(p, 'Cadence'));
      s.spd.push(num(p, 'Speed'));
      s.pwr.push(num(p, 'Watts'));
    });
    fixCadence(s);
    const laps = kids(act, 'Lap').map((l) => ({
      distance: num(l, 'DistanceMeters'),
      duration: num(l, 'TotalTimeSeconds'),
      avgHr: num(first(l, 'AverageHeartRateBpm'), 'Value'),
      maxHr: num(first(l, 'MaximumHeartRateBpm'), 'Value'),
      calories: num(l, 'Calories'),
    }));
    return {
      source: 'tcx',
      sport: sportAttr.startsWith('run') ? 'run' : sportAttr.startsWith('bik') ? 'ride' : sportAttr === 'other' ? 'other' : 'run',
      startTime: new Date(t0).toISOString(),
      distance: laps.length ? u.sum(laps, (l) => l.distance) || null : null,
      duration: laps.length ? u.sum(laps, (l) => l.duration) || null : null,
      calories: laps.length ? u.sum(laps, (l) => l.calories) || null : null,
      laps: laps.length > 1 ? laps : [],
      streams: s,
    };
  }

  /* ---------- archives ---------- */
  async function inflate(bytes, format) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    return new Response(stream).arrayBuffer();
  }

  async function unzip(buffer) {
    const dv = new DataView(buffer);
    let e = buffer.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Not a valid .zip file');
    const count = dv.getUint16(e + 10, true);
    let cd = dv.getUint32(e + 16, true);
    const entries = [];
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(cd, true) !== 0x02014b50) break;
      const method = dv.getUint16(cd + 10, true);
      const csize = dv.getUint32(cd + 20, true);
      const nameLen = dv.getUint16(cd + 28, true), extraLen = dv.getUint16(cd + 30, true), commentLen = dv.getUint16(cd + 32, true);
      const lho = dv.getUint32(cd + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buffer, cd + 46, nameLen));
      cd += 46 + nameLen + extraLen + commentLen;
      if (!name.endsWith('/')) entries.push({ name, method, csize, lho });
    }
    const files = [];
    for (const en of entries) {
      if (!EXT.test(en.name) || en.name.startsWith('__MACOSX')) continue;
      const start = en.lho + 30 + dv.getUint16(en.lho + 26, true) + dv.getUint16(en.lho + 28, true);
      const data = new Uint8Array(buffer, start, en.csize);
      let buf;
      if (en.method === 0) buf = data.slice().buffer;
      else if (en.method === 8) buf = await inflate(data, 'deflate-raw');
      else continue;
      files.push({ name: en.name.split('/').pop(), buffer: buf });
    }
    return files;
  }

  /** Expand one file into [{name, buffer}] of activity files (unpacks .zip / .gz). */
  async function expand(name, buffer, depth = 0) {
    if (/\.zip$/i.test(name)) {
      if (depth > 2) return [];
      const inner = await unzip(buffer);
      const out = [];
      for (const f of inner) out.push(...(await expand(f.name, f.buffer, depth + 1)));
      return out;
    }
    if (/\.gz$/i.test(name)) return expand(name.replace(/\.gz$/i, ''), await inflate(new Uint8Array(buffer), 'gzip'), depth + 1);
    if (/\.(fit|gpx|tcx)$/i.test(name)) return [{ name, buffer }];
    return [];
  }

  function parseBuffer(name, buffer) {
    if (/\.fit$/i.test(name)) return App.fit.toActivity(buffer);
    const text = new TextDecoder().decode(buffer).replace(/^﻿/, '').trim();
    if (/\.gpx$/i.test(name)) return parseGPX(text);
    if (/\.tcx$/i.test(name)) return parseTCX(text);
    throw new Error('Unsupported file type');
  }

  /* ---------- normalize: fill gaps from the streams, compute derived metrics ---------- */
  function build(raw) {
    const s = raw.streams && raw.streams.t.length > 1 ? raw.streams : null;
    if (s) {
      // distance stream from GPS if the device didn't record one
      if (s.d.every((x) => x == null) && s.lat.some((x) => x != null)) {
        let dist = 0, prev = null;
        s.d = s.lat.map((lat, i) => {
          if (lat == null) return prev ? dist : null;
          if (prev) dist += haversine(prev[0], prev[1], lat, s.lon[i]);
          prev = [lat, s.lon[i]];
          return dist;
        });
      }
      // speed stream from distance (smoothed over ~10 s) if missing
      if (s.spd.every((x) => x == null) && s.d.some((x) => x != null)) {
        s.spd = s.t.map((t, i) => {
          let j = i;
          while (j > 0 && t - s.t[j] < 10) j--;
          const dt = t - s.t[j];
          return dt > 0 && s.d[i] != null && s.d[j] != null ? (s.d[i] - s.d[j]) / dt : null;
        });
      }
    }
    const m = s ? App.metrics.prepare(s) : null;
    const lastD = s ? [...s.d].reverse().find((x) => x != null) : null;
    const hrs = s ? s.hr.filter((x) => x > 0) : [];

    const act = {
      id: u.uid(),
      source: raw.source || 'manual',
      sport: raw.sport || 'run',
      subSport: raw.subSport || null,
      name: raw.name || null,
      startTime: raw.startTime,
      distance: raw.distance ?? lastD ?? 0,
      duration: raw.duration ?? (m ? m.movingTime : null),
      elapsed: raw.elapsed ?? (s ? s.t[s.t.length - 1] : raw.duration ?? null),
      avgHr: raw.avgHr ?? (hrs.length ? Math.round(App.metrics.timeWeightedMean(s, 'hr')) : null),
      maxHr: raw.maxHr ?? (hrs.length ? Math.max(...hrs) : null),
      avgCadence: raw.avgCadence ?? (s && s.cad.some((c) => c > 0) ? Math.round(App.metrics.timeWeightedMean(s, 'cad', true)) : null),
      avgPower: raw.avgPower ?? null,
      ascent: raw.ascent ?? (s ? App.metrics.ascent(s) : null),
      calories: raw.calories ?? null,
      laps: raw.laps || [],
      hasStreams: !!s,
      hasGps: !!(s && s.lat.some((x) => x != null)),
      shoeId: raw.shoeId ?? null,
      notes: raw.notes || '',
      importedAt: new Date().toISOString(),
    };
    if (!act.name) act.name = act.sport === 'run' ? (act.subSport ? `${act.subSport} Run` : u.runName(act.startTime)) : act.sport[0].toUpperCase() + act.sport.slice(1);
    if (act.sport === 'run' && !act.shoeId) {
      const def = App.state.shoes.find((sh) => sh.isDefault && !sh.retired);
      if (def) act.shoeId = def.id;
    }
    App.metrics.computeDerived(act, m, s);
    return { act, streams: s };
  }

  const dupKey = (iso) => Math.round(Date.parse(iso) / 60000);

  /** Import a list of File-like objects ({name, arrayBuffer()}). Returns a summary. */
  async function importFiles(files, { quiet = false, onProgress = null } = {}) {
    const existing = new Map(App.state.activities.map((a) => [dupKey(a.startTime), a]));
    const res = { added: 0, dupes: 0, restored: 0, failed: [], skippedSport: 0, ignored: 0 };
    let done = 0;
    for (const file of files) {
      if (onProgress && done > 0 && done % 10 === 0) onProgress(done, files.length);
      done++;
      if (!EXT.test(file.name)) { res.ignored++; continue; } // e.g. other files in a chosen folder
      let parts;
      try {
        parts = await expand(file.name, await file.arrayBuffer());
      } catch (e) {
        res.failed.push(`${file.name}: ${e.message}`);
        continue;
      }
      for (const p of parts) {
        try {
          const raw = parseBuffer(p.name, p.buffer);
          const key = dupKey(raw.startTime);
          const have = existing.get(key);
          if (have && (have.hasStreams || !raw.streams || raw.streams.t.length < 2)) { res.dupes++; continue; }
          const { act, streams } = build(raw);
          if (have) {
            // Already logged (e.g. restored from an automatic backup) but missing its
            // per-second data: attach it, keeping the user's name, shoe and notes.
            if (!streams) { res.dupes++; continue; }
            await App.store.putStreams(have.id, streams);
            have.hasStreams = true;
            have.hasGps = act.hasGps;
            if (!have.laps || !have.laps.length) have.laps = act.laps;
            for (const k of ['load', 'loadSrc', 'bestEfforts', 'ef', 'decoupling', 'vdot']) have[k] = act[k];
            res.restored++;
            continue;
          }
          if (streams) await App.store.putStreams(act.id, streams);
          App.state.activities.push(act);
          existing.set(key, act);
          res.added++;
        } catch (e) {
          res.failed.push(`${p.name}: ${e.message}`);
        }
      }
    }
    if (res.added || res.restored) await App.store.save('activities');
    if (!quiet) {
      const bits = [`Imported ${res.added} ${res.added === 1 ? 'activity' : 'activities'}`];
      if (res.restored) bits.push(`restored details for ${res.restored}`);
      if (res.dupes) bits.push(`${res.dupes} already in your log`);
      if (res.failed.length) bits.push(`${res.failed.length} couldn't be read`);
      App.ui.toast(bits.join(' · '));
      if (res.failed.length) console.warn('Import problems:\n' + res.failed.join('\n'));
    }
    return res;
  }

  /* ---------- sync folder (File System Access API, Chrome / Edge) ---------- */
  const canSyncFolder = () => 'showDirectoryPicker' in window;

  async function chooseSyncFolder() {
    const handle = await window.showDirectoryPicker({ id: 'coros-exports', mode: 'read' });
    await App.store.setKV('syncDir', handle);
    await App.store.setKV('syncSeen', []);
    return handle;
  }

  async function* walk(dir, depth = 0) {
    for await (const entry of dir.values()) {
      if (entry.kind === 'file' && EXT.test(entry.name)) yield entry;
      else if (entry.kind === 'directory' && depth < 3) yield* walk(entry, depth + 1);
    }
  }

  async function syncFolder({ auto = false } = {}) {
    const handle = await App.store.getKV('syncDir');
    if (!handle) throw new Error('Choose a folder first');
    let perm = await handle.queryPermission({ mode: 'read' });
    if (perm !== 'granted' && auto) return null; // asking needs a click; wait for a manual sync
    if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'read' });
    if (perm !== 'granted') throw new Error('Permission to read the folder was not given');
    const seen = new Set((await App.store.getKV('syncSeen')) || []);
    const fresh = [];
    for await (const entry of walk(handle)) {
      const file = await entry.getFile();
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (!seen.has(key)) { fresh.push(file); seen.add(key); }
    }
    const res = fresh.length ? await importFiles(fresh, { quiet: true }) : { added: 0, dupes: 0, failed: [] };
    await App.store.setKV('syncSeen', [...seen]);
    await App.store.setKV('lastSync', new Date().toISOString());
    if (auto && !res.added) return res; // stay quiet when nothing new turned up
    App.ui.toast(fresh.length ? `Sync done: ${res.added} new ${res.added === 1 ? 'run' : 'runs'}${res.failed.length ? `, ${res.failed.length} couldn't be read` : ''}` : 'Sync done: no new files');
    return res;
  }

  /**
   * Sync the chosen folder without a click when the browser already allows it
   * (Chrome/Edge keep the permission after "Allow on every visit"). Runs at
   * start-up and when the tab comes back into view, at most every 2 minutes.
   */
  let autoBusy = false, autoLast = 0;
  async function autoSync() {
    if (autoBusy || !canSyncFolder() || Date.now() - autoLast < 120000) return;
    autoBusy = true; autoLast = Date.now();
    try {
      const res = await syncFolder({ auto: true });
      if (res && res.added) App.refresh();
    } catch (e) {
      if (e.message !== 'Choose a folder first') console.warn('Auto-sync:', e);
    } finally { autoBusy = false; }
  }

  /* ---------- drag & drop of files and folders ---------- */
  /**
   * Turn a drop event's items into a flat list of Files, reading into dropped
   * folders. Must be called synchronously inside the drop handler (the browser
   * clears the dropped items once the event returns); it returns a promise.
   */
  function droppedFiles(dataTransfer) {
    const entries = Array.from(dataTransfer.items || [])
      .map((it) => (it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null))
      .filter(Boolean);
    const plain = Array.from(dataTransfer.files || []);
    if (!entries.some((en) => en.isDirectory)) return Promise.resolve(plain);
    const fileOf = (en) => new Promise((res, rej) => en.file(res, rej));
    const readAll = async (dirEntry) => {
      const reader = dirEntry.createReader();
      const all = [];
      for (;;) { // readEntries returns results in batches
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) return all;
        all.push(...batch);
      }
    };
    const walkEntries = async (list, depth) => {
      const out = [];
      for (const en of list) {
        if (en.isFile && EXT.test(en.name)) out.push(await fileOf(en));
        else if (en.isDirectory && depth < 4) out.push(...(await walkEntries(await readAll(en), depth + 1)));
      }
      return out;
    };
    return walkEntries(entries, 0);
  }

  App.importers = {
    importFiles, build, parseBuffer, expand, haversine, canSyncFolder, chooseSyncFolder, syncFolder, autoSync, droppedFiles,
    isImportable: (name) => EXT.test(name),
    ACCEPT: '.fit,.gpx,.tcx,.zip,.gz',
  };
})(window.App);
