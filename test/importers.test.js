/* GPX / TCX parsing, .zip and .gz unpacking, and the import pipeline
   (normalising, derived metrics, duplicate handling). */
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { loadApp, plain, fileLike } = require('./helpers/load-app');
const { sampleRun } = require('./helpers/fit-writer');

const M_PER_DEG_LAT = 6371008.8 * Math.PI / 180; // haversine along a meridian

/** n points heading north at `speed` m/s, 1 point every `step` seconds. */
function gpx({ n = 61, step = 5, speed = 3, hr = 150, cad = 85, type = 'running', name = 'Lunch Run' } = {}) {
  const t0 = Date.parse('2026-12-02T12:00:00Z');
  const pts = [];
  for (let i = 0; i < n; i++) {
    const lat = 40 + (speed * step * i) / M_PER_DEG_LAT;
    pts.push(`<trkpt lat="${lat}" lon="-105"><ele>${1600 + i}</ele><time>${new Date(t0 + i * step * 1000).toISOString()}</time>
      <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr><gpxtpx:cad>${cad}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  return `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="COROS" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk><name>${name}</name><type>${type}</type><trkseg>${pts.join('\n')}</trkseg></trk>
</gpx>`;
}

function tcx({ n = 61, step = 5, speed = 3, hr = 150, sport = 'Running', withGps = true, laps = 2 } = {}) {
  const t0 = Date.parse('2026-12-03T06:30:00Z');
  const per = Math.ceil(n / laps);
  const lapXml = [];
  for (let L = 0; L < laps; L++) {
    const tps = [];
    for (let i = L * per; i < Math.min(n, (L + 1) * per); i++) {
      const pos = withGps ? `<Position><LatitudeDegrees>${40 + (speed * step * i) / M_PER_DEG_LAT}</LatitudeDegrees><LongitudeDegrees>-105</LongitudeDegrees></Position>` : '';
      tps.push(`<Trackpoint><Time>${new Date(t0 + i * step * 1000).toISOString()}</Time>${pos}
        <AltitudeMeters>1600</AltitudeMeters><DistanceMeters>${speed * step * i}</DistanceMeters>
        <HeartRateBpm><Value>${hr}</Value></HeartRateBpm><Cadence>88</Cadence>
        <Extensions><ns3:TPX><ns3:Speed>${speed}</ns3:Speed></ns3:TPX></Extensions></Trackpoint>`);
    }
    lapXml.push(`<Lap StartTime="${new Date(t0 + L * per * step * 1000).toISOString()}">
      <TotalTimeSeconds>${per * step}</TotalTimeSeconds><DistanceMeters>${per * step * speed}</DistanceMeters><Calories>50</Calories>
      <AverageHeartRateBpm><Value>${hr}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${hr + 8}</Value></MaximumHeartRateBpm>
      <Track>${tps.join('\n')}</Track></Lap>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities><Activity Sport="${sport}"><Id>${new Date(t0).toISOString()}</Id>${lapXml.join('\n')}</Activity></Activities>
</TrainingCenterDatabase>`;
}

/** Minimal .zip writer (stored or deflated entries). */
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data, deflate = true } of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const body = deflate ? zlib.deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const buf = (s) => new TextEncoder().encode(s).buffer;

test('GPX: points, distance from GPS, HR, cadence, sport and name', () => {
  const App = loadApp();
  const a = App.importers.parseBuffer('run.gpx', buf(gpx({ n: 61, step: 5, speed: 3 })));
  assert.equal(a.source, 'gpx');
  assert.equal(a.sport, 'run');
  assert.equal(a.name, 'Lunch Run');
  assert.equal(a.startTime, '2026-12-02T12:00:00.000Z');
  const s = a.streams;
  assert.equal(s.t.length, 61);
  assert.equal(s.t[60], 300);
  assert.ok(Math.abs(s.d[60] - 900) < 0.01, `distance ${s.d[60]}`);
  assert.equal(s.hr[0], 150);
  assert.equal(s.alt[3], 1603);
  assert.equal(s.cad[0], 170, 'per-leg cadence is doubled');
});

test('GPX: sport types and bad files', () => {
  const App = loadApp();
  const sport = (type) => App.importers.parseBuffer('x.gpx', buf(gpx({ type }))).sport;
  assert.equal(sport('cycling'), 'ride');
  assert.equal(sport('walking'), 'walk');
  assert.equal(sport('hiking'), 'hike');
  assert.equal(sport('trail_running'), 'run');
  assert.equal(sport('swimming'), 'other');
  assert.throws(() => App.importers.parseBuffer('x.gpx', buf('<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk/></gpx>')), /no track points/);
  assert.throws(() => App.importers.parseBuffer('x.gpx', buf('<gpx><trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk></gpx>')), /no timestamps/);
  assert.throws(() => App.importers.parseBuffer('x.gpx', buf('<gpx><trk>')));
});

test('TCX: trackpoints, laps, totals and cadence', () => {
  const App = loadApp();
  const a = App.importers.parseBuffer('run.tcx', buf(tcx({ n: 60, step: 5, speed: 3, laps: 2 })));
  assert.equal(a.source, 'tcx');
  assert.equal(a.sport, 'run');
  assert.equal(a.startTime, '2026-12-03T06:30:00.000Z');
  assert.equal(a.distance, 900);
  assert.equal(a.duration, 300);
  assert.equal(a.calories, 100);
  assert.equal(a.laps.length, 2);
  assert.deepEqual(plain(a.laps[0]), { distance: 450, duration: 150, avgHr: 150, maxHr: 158, calories: 50 });
  assert.equal(a.streams.t.length, 60);
  assert.equal(a.streams.d[10], 150);
  assert.equal(a.streams.spd[0], 3);
  assert.equal(a.streams.cad[0], 176, 'per-leg cadence is doubled');
  assert.equal(App.importers.parseBuffer('x.tcx', buf(tcx({ sport: 'Biking' }))).sport, 'ride');
  assert.equal(App.importers.parseBuffer('x.tcx', buf(tcx({ laps: 1 }))).laps.length, 0, 'a single lap is not shown as laps');
  assert.throws(() => App.importers.parseBuffer('x.tcx', buf('<TrainingCenterDatabase/>')), /no activity/);
});

test('TCX without GPS (treadmill) keeps the watch distance', () => {
  const App = loadApp();
  const a = App.importers.parseBuffer('t.tcx', buf(tcx({ withGps: false })));
  assert.ok(a.streams.lat.every((x) => x == null));
  assert.equal(a.streams.d[20], 300);
});

test('build: derived values from a FIT run', () => {
  const App = loadApp({ settings: { maxHr: 190, restHr: 60 }, shoes: [{ id: 'old', isDefault: true, retired: true }, { id: 'shoe1', isDefault: true }] });
  const raw = App.fit.toActivity(sampleRun({ seconds: 1800, speed: 3, hr: 125, start: '2026-12-01T13:00:00Z' }).buffer);
  const { act, streams } = App.importers.build(raw);
  assert.equal(act.distance, 5400);
  assert.equal(act.duration, 1800);
  assert.equal(act.hasStreams, true);
  assert.equal(act.hasGps, true);
  assert.equal(act.shoeId, 'shoe1', 'default shoe that is not retired');
  assert.equal(act.loadSrc, 'hr');
  assert.ok(Math.abs(act.load - 25) <= 1, `load ${act.load}`); // 30 min at 50% HRR
  assert.equal(act.bestEfforts[5000], 1667);
  assert.equal(act.vdot, 33.8); // 5K in 27:47
  assert.ok(streams.mt, 'moving-time stream added');
});

test('build: fills distance and speed from GPS when the file has none (GPX)', () => {
  const App = loadApp();
  const { act, streams } = App.importers.build(App.importers.parseBuffer('r.gpx', buf(gpx({ n: 361, step: 5, speed: 3 }))));
  assert.ok(Math.abs(act.distance - 5400) < 0.1);
  assert.ok(Math.abs(act.duration - 1800) <= 5, `moving time ${act.duration}`);
  assert.ok(Math.abs(streams.spd[100] - 3) < 0.01, `speed ${streams.spd[100]}`);
  assert.equal(act.avgHr, 150);
  assert.equal(act.avgCadence, 170);
  assert.ok(Math.abs(act.ascent - 360) <= 5, `ascent ${act.ascent}`); // climbs 1 m per point
  assert.equal(act.name, 'Lunch Run');
});

test('build: manual entry without streams', () => {
  const App = loadApp();
  const { act, streams } = App.importers.build({ startTime: '2026-12-05T07:15:00', distance: 8000, duration: 2400 });
  assert.equal(streams, null);
  assert.equal(act.source, 'manual');
  assert.equal(act.name, 'Morning Run');
  assert.equal(act.load, 48);
  assert.equal(act.loadSrc, 'estimate');
});

test('expand: .zip (stored and deflated, nested folders) and .gz', async () => {
  const App = loadApp();
  const fit = Buffer.from(sampleRun({ seconds: 30 }).buffer);
  const archive = zip([
    { name: 'export/run1.fit', data: fit },
    { name: 'export/run2.gpx', data: gpx(), deflate: false },
    { name: 'export/notes.txt', data: 'ignore me' },
    { name: '__MACOSX/export/._run1.fit', data: 'junk' },
  ]);
  const files = await App.importers.expand('coros.zip', new Uint8Array(archive).buffer);
  assert.deepEqual(plain(files.map((f) => f.name)), ['run1.fit', 'run2.gpx']);
  assert.equal(Buffer.compare(Buffer.from(files[0].buffer), fit), 0);

  const gz = await App.importers.expand('run.tcx.gz', new Uint8Array(zlib.gzipSync(tcx())).buffer);
  assert.equal(gz.length, 1);
  assert.equal(gz[0].name, 'run.tcx');
  assert.equal(App.importers.parseBuffer(gz[0].name, gz[0].buffer).source, 'tcx');

  const inner = zip([{ name: 'a.fit', data: fit }]);
  const outer = zip([{ name: 'inner.zip', data: inner }]);
  assert.equal((await App.importers.expand('outer.zip', new Uint8Array(outer).buffer)).length, 1);

  await assert.rejects(App.importers.expand('bad.zip', buf('not a zip at all, definitely not')), /Not a valid .zip/);
  assert.deepEqual(plain(await App.importers.expand('readme.md', buf('x'))), []);
});

test('importFiles: adds runs, skips duplicates, reports failures', async () => {
  const App = loadApp();
  const fit1 = sampleRun({ seconds: 600, start: '2026-12-01T13:00:00Z' }).buffer;
  const fit2 = sampleRun({ seconds: 600, start: '2026-12-02T13:00:00Z' }).buffer;
  const res = await App.importers.importFiles([
    fileLike('a.fit', fit1), fileLike('b.fit', fit2), fileLike('c.gpx', gpx()), fileLike('notes.txt', 'hi'),
    fileLike('broken.fit', 'not really a fit file'),
  ], { quiet: true });
  assert.equal(res.added, 3);
  assert.equal(res.ignored, 1);
  assert.equal(res.failed.length, 1);
  assert.match(res.failed[0], /broken\.fit: Not a FIT file/);
  assert.equal(App.state.activities.length, 3);
  assert.equal(App._streams.size, 3);

  // the same run again (e.g. FIT and GPX export of one activity) is a duplicate
  const again = await App.importers.importFiles([fileLike('a-copy.fit', fit1)], { quiet: true });
  assert.equal(again.added, 0);
  assert.equal(again.dupes, 1);
});

test('importFiles: restores per-second data for a run restored from backup', async () => {
  const App = loadApp({
    activities: [{ id: 'kept', startTime: '2026-12-01T13:00:00.000Z', name: 'Tempo w/ Sam', shoeId: 'pegasus', notes: 'felt good', hasStreams: false, laps: [] }],
  });
  const res = await App.importers.importFiles([fileLike('a.fit', sampleRun({ seconds: 600, start: '2026-12-01T13:00:20Z' }).buffer)], { quiet: true });
  assert.equal(res.restored, 1);
  assert.equal(res.added, 0);
  const a = App.state.activities[0];
  assert.equal(App.state.activities.length, 1);
  assert.equal(a.name, 'Tempo w/ Sam');
  assert.equal(a.shoeId, 'pegasus');
  assert.equal(a.notes, 'felt good');
  assert.equal(a.hasStreams, true);
  assert.ok(a.load > 0);
  assert.ok(App._streams.has('kept'));
});
