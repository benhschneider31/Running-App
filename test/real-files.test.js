/* Sanity checks on your own exports. Put real COROS .fit/.tcx/.gpx/.zip files in
   coros-exports/ (git-ignored, so they never get committed) or point
   RUNNING_HQ_SAMPLES at another folder. With no files, these tests are skipped. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./helpers/load-app');

const DIR = process.env.RUNNING_HQ_SAMPLES || path.join(ROOT, 'coros-exports');
const LIMIT = Number(process.env.RUNNING_HQ_SAMPLE_LIMIT || 50);

function listFiles(dir, depth = 0) {
  if (!fs.existsSync(dir) || depth > 3) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return listFiles(p, depth + 1);
    return /\.(fit|gpx|tcx|zip|gz)$/i.test(e.name) ? [p] : [];
  });
}

const files = listFiles(DIR).slice(0, LIMIT);

if (!files.length) {
  test('real COROS exports', { skip: `no files in ${path.relative(ROOT, DIR) || DIR}` }, () => {});
}

for (const file of files) {
  test(`real file: ${path.relative(DIR, file)}`, async () => {
    const App = loadApp();
    const bytes = fs.readFileSync(file);
    const parts = await App.importers.expand(path.basename(file), new Uint8Array(bytes).buffer);
    assert.ok(parts.length, 'contains at least one activity file');
    for (const p of parts) {
      const raw = App.importers.parseBuffer(p.name, p.buffer);
      const { act, streams } = App.importers.build(raw);
      const label = `${p.name} (${act.sport}, ${act.startTime})`;
      assert.ok(Number.isFinite(Date.parse(act.startTime)), `${label}: start time`);
      assert.ok(Date.parse(act.startTime) > Date.parse('2005-01-01') && Date.parse(act.startTime) < Date.now() + 86400000, `${label}: start time is plausible`);
      assert.ok(act.duration > 0, `${label}: duration`);
      assert.ok(act.distance >= 0, `${label}: distance`);
      if (act.avgHr != null) assert.ok(act.avgHr > 30 && act.avgHr < 230, `${label}: avg HR ${act.avgHr}`);
      if (act.maxHr != null && act.avgHr != null) assert.ok(act.maxHr >= act.avgHr, `${label}: max HR >= avg HR`);
      if (act.load != null) assert.ok(Number.isFinite(act.load) && act.load >= 0 && act.load < 2000, `${label}: load ${act.load}`);
      if (act.sport === 'run' && act.distance > 1000) {
        const secPerKm = act.duration / (act.distance / 1000);
        assert.ok(secPerKm > 120 && secPerKm < 1200, `${label}: pace ${secPerKm.toFixed(0)} s/km`);
        if (act.avgCadence) assert.ok(act.avgCadence > 100 && act.avgCadence < 240, `${label}: cadence ${act.avgCadence} spm`);
      }
      if (streams) {
        for (const k of ['d', 'hr', 'alt', 'spd', 'cad', 'lat', 'lon', 'pwr']) assert.equal(streams[k].length, streams.t.length, `${label}: ${k} stream length`);
        for (let i = 1; i < streams.t.length; i++) assert.ok(streams.t[i] >= streams.t[i - 1], `${label}: time goes forward at ${i}`);
        const lastD = [...streams.d].reverse().find((x) => x != null);
        if (lastD && act.distance > 1000) {
          assert.ok(Math.abs(lastD - act.distance) / act.distance < 0.05, `${label}: stream distance ${lastD} vs summary ${act.distance}`);
        }
      }
    }
  });
}
