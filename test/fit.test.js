/* FIT decoder: synthetic COROS-style files built with test/helpers/fit-writer.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, plain } = require('./helpers/load-app');
const { FitWriter, sampleRun, fitTime } = require('./helpers/fit-writer');

test('decodes a COROS-style run: session, laps and per-second records', () => {
  const App = loadApp();
  const { buffer, expected } = sampleRun({ seconds: 1800, speed: 3, hr: 150, cadencePerLeg: 85 });
  const a = App.fit.toActivity(buffer);
  assert.equal(a.source, 'fit');
  assert.equal(a.sport, 'run');
  assert.equal(a.subSport, null);
  assert.equal(a.startTime, expected.startTime);
  assert.equal(a.distance, expected.distance);
  assert.equal(a.duration, expected.duration);
  assert.equal(a.elapsed, expected.duration);
  assert.equal(a.avgHr, 150);
  assert.equal(a.maxHr, 155);
  assert.equal(a.avgCadence, 170, 'running cadence is doubled to steps per minute');
  assert.equal(a.ascent, 120);
  assert.equal(a.calories, 400);
  assert.equal(a.laps.length, 1);
  assert.deepEqual(plain(a.laps[0]), { distance: 5400, duration: 1800, avgHr: 150, maxHr: 155, avgCadence: 170, ascent: null });

  const s = a.streams;
  assert.equal(s.t.length, 1801);
  assert.equal(s.t[0], 0);
  assert.equal(s.t[1800], 1800);
  assert.equal(s.d[100], 300);
  assert.equal(s.spd[0], 3);
  assert.equal(s.hr[0], 150);
  assert.equal(s.cad[0], 170);
  assert.equal(s.alt[0], 1600, 'altitude scale 5, offset -500');
  assert.equal(s.alt[10], 1610);
  assert.ok(Math.abs(s.lat[0] - 40) < 1e-6 && Math.abs(s.lon[0] + 105) < 1e-6, 'semicircles -> degrees');
  assert.equal(s.pwr[0], null, 'fields not in the file are null');
});

test('header and CRC are what the FIT spec expects', () => {
  const { buffer } = sampleRun({ seconds: 10 });
  const b = Buffer.from(buffer);
  assert.equal(b[0], 14);
  assert.equal(b.toString('latin1', 8, 12), '.FIT');
  assert.equal(b.readUInt32LE(4), b.length - 14 - 2);
});

test('treadmill and trail sub-sports', () => {
  const App = loadApp();
  assert.equal(App.fit.toActivity(sampleRun({ seconds: 60, subSport: 1 }).buffer).subSport, 'Treadmill');
  assert.equal(App.fit.toActivity(sampleRun({ seconds: 60, subSport: 3 }).buffer).subSport, 'Trail');
  assert.equal(App.fit.toActivity(sampleRun({ seconds: 60, subSport: 4 }).buffer).subSport, 'Track');
});

test('big-endian definitions and developer fields are handled', () => {
  const App = loadApp();
  const a = App.fit.toActivity(sampleRun({ seconds: 120, bigEndian: true, withDevFields: true }).buffer);
  assert.equal(a.streams.t.length, 121);
  assert.equal(a.streams.hr[50], 150);
  assert.equal(a.streams.d[120], 360);
});

test('compressed timestamp headers', () => {
  const App = loadApp();
  const t0 = fitTime('2026-11-02T07:00:00Z');
  const w = new FitWriter();
  w.define(0, 20, [[253, 'u32'], [3, 'u8'], [5, 'u32']]);
  w.data(0, { 253: t0, 3: 140, 5: 0 });
  w.define(1, 20, [[3, 'u8'], [5, 'u32']]); // no timestamp field: time comes from the header
  // step through a 32-second rollover of the 5-bit offset
  const times = [];
  for (let i = 1; i <= 40; i++) {
    const ts = t0 + i;
    times.push(ts);
    w.data(1, { 3: 140 + (i % 5), 5: i * 300 }, { compressedTimeOffset: ts & 0x1f });
  }
  const parsed = App.fit.parse(w.toBuffer());
  assert.equal(parsed.record.length, 41);
  assert.deepEqual(plain(parsed.record.slice(1).map((r) => r.timestamp)), times);
  const a = App.fit.toActivity(w.toBuffer());
  assert.equal(a.streams.t[40], 40);
  assert.equal(a.sport, 'run', 'files with records but no session count as runs');
});

test('invalid-value markers decode as missing', () => {
  const App = loadApp();
  const t0 = fitTime('2026-11-02T07:00:00Z');
  const w = new FitWriter();
  w.define(0, 20, [[253, 'u32'], [3, 'u8'], [0, 's32'], [1, 's32'], [5, 'u32']]);
  w.data(0, { 253: t0, 3: null, 0: null, 1: null, 5: null });
  w.data(0, { 253: t0 + 1, 3: 120, 0: null, 1: null, 5: 250 });
  const a = App.fit.toActivity(w.toBuffer());
  assert.deepEqual(plain(a.streams.hr), [null, 120]);
  assert.deepEqual(plain(a.streams.lat), [null, null]);
  assert.deepEqual(plain(a.streams.d), [null, 2.5]);
});

test('older altitude field is used when enhanced altitude is missing', () => {
  const App = loadApp();
  const t0 = fitTime('2026-11-02T07:00:00Z');
  const w = new FitWriter();
  w.define(0, 20, [[253, 'u32'], [2, 'u16']]);
  w.data(0, { 253: t0, 2: (250 + 500) * 5 });
  w.data(0, { 253: t0 + 1, 2: (-20 + 500) * 5 });
  assert.deepEqual(plain(App.fit.toActivity(w.toBuffer()).streams.alt), [250, -20]);
});

test('non-running sports keep cadence as recorded', () => {
  const App = loadApp();
  const t0 = fitTime('2026-11-02T07:00:00Z');
  const w = new FitWriter();
  w.define(0, 20, [[253, 'u32'], [4, 'u8']]);
  w.data(0, { 253: t0, 4: 90 });
  w.define(1, 18, [[2, 'u32'], [5, 'enum'], [18, 'u8']]);
  w.data(1, { 2: t0, 5: 2, 18: 90 });
  const a = App.fit.toActivity(w.toBuffer());
  assert.equal(a.sport, 'ride');
  assert.equal(a.avgCadence, 90);
  assert.equal(a.streams.cad[0], 90);
});

test('chained FIT files are read in full', () => {
  const App = loadApp();
  const a = Buffer.from(sampleRun({ seconds: 10 }).buffer);
  const b = Buffer.from(sampleRun({ seconds: 10, start: '2026-12-01T13:00:11Z' }).buffer);
  const parsed = App.fit.parse(new Uint8Array(Buffer.concat([a, b])).buffer);
  assert.equal(parsed.record.length, 22);
  assert.equal(parsed.session.length, 2);
});

test('rejects files that are not FIT or have no activity', () => {
  const App = loadApp();
  assert.throws(() => App.fit.toActivity(new TextEncoder().encode('<gpx>hello world</gpx>').buffer), /Not a FIT file/);
  const w = new FitWriter();
  w.define(0, 0, [[0, 'enum']]);
  w.data(0, { 0: 4 });
  assert.throws(() => App.fit.toActivity(w.toBuffer()), /no activity data/);
  const bad = new FitWriter();
  bad.bytes.push(0x03); // data message for an undefined local type
  assert.throws(() => App.fit.parse(bad.toBuffer()), /data before definition/);
});
