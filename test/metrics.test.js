/* Training math: VDOT, race predictions, training paces, HR zones, TRIMP load,
   fitness/fatigue/form, best efforts, splits, efficiency. Reference values for
   VDOT come from Jack Daniels' published tables (VDOT 50 row). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, plain } = require('./helpers/load-app');

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} expected ${expected} ± ${tol}, got ${actual}`);

/** Streams for a steady run: 1 Hz, constant speed and heart rate. */
function steady({ seconds = 1800, speed = 3, hr = 150, hrEnd = hr, cad = 170 } = {}) {
  const s = { t: [], d: [], hr: [], alt: [], spd: [], cad: [], lat: [], lon: [], pwr: [] };
  for (let i = 0; i <= seconds; i++) {
    s.t.push(i); s.d.push(speed * i); s.spd.push(speed); s.cad.push(cad);
    s.hr.push(Math.round(hr + ((hrEnd - hr) * i) / seconds));
    s.alt.push(100); s.lat.push(null); s.lon.push(null); s.pwr.push(null);
  }
  return s;
}

test('VDOT matches Daniels tables (VDOT 50)', async (t) => {
  const { metrics: m } = loadApp();
  const table = [[5000, 19 * 60 + 57], [10000, 41 * 60 + 21], [21097.5, 91 * 60 + 35], [42195, 3 * 3600 + 10 * 60 + 49]];
  for (const [dist, secs] of table) near(m.vdot(dist, secs), 50, 0.15, `${dist} m in ${secs} s:`);
  assert.equal(m.vdot(0, 1200), null);
  assert.equal(m.vdot(5000, 0), null);
  assert.ok(m.vdot(5000, 1100) > m.vdot(5000, 1200), 'faster is a higher VDOT');
});

test('race predictions invert VDOT', () => {
  const { metrics: m } = loadApp();
  near(m.predictTime(50, 5000), 19 * 60 + 57, 5, '5K at VDOT 50:');
  near(m.predictTime(50, 42195), 3 * 3600 + 10 * 60 + 49, 30, 'marathon at VDOT 50:');
  for (const v of [35, 50, 65]) near(m.vdot(10000, m.predictTime(v, 10000)), v, 0.05, `round trip ${v}:`);
  assert.equal(m.predictTime(null, 5000), null);
});

test('training paces match Daniels tables (VDOT 50, sec/km)', () => {
  const { metrics: m } = loadApp();
  const p = Object.fromEntries(m.trainingPaces(50).map(([name, ...v]) => [name, v.map((x) => x * 1000)]));
  near(p.Easy[0], 306, 5, 'easy (fast end):');
  near(p.Easy[1], 338, 5, 'easy (slow end):');
  near(p.Marathon[0], 271, 3, 'marathon:');
  near(p.Threshold[0], 255, 3, 'threshold:');
  near(p.Interval[0], 235, 3, 'interval:');
  near(p.Repetition[0], 220, 4, 'repetition:');
});

test('VDOT for an activity uses best efforts and ignores implausible values', () => {
  const { metrics: m } = loadApp();
  assert.equal(m.computeDerived({ sport: 'run', distance: 5000, duration: 1197, bestEfforts: {} }).vdot, 50);
  // best 5K inside a longer run beats the whole-run average
  const act = { sport: 'run', distance: 10000, duration: 3000, bestEfforts: { 5000: 1197, 1000: 200 } };
  assert.equal(m.computeDerived(act, null, null).vdot, 50);
  // too short to count, and walking-pace / GPS-glitch values are dropped
  assert.equal(m.computeDerived({ sport: 'run', distance: 1000, duration: 240 }).vdot, null);
  assert.equal(m.computeDerived({ sport: 'run', distance: 5000, duration: 5 * 3600 }).vdot, null);
  assert.equal(m.computeDerived({ sport: 'ride', distance: 40000, duration: 3600 }).vdot, null);
});

test('HR profile and zones', () => {
  let App = loadApp();
  assert.deepEqual(plain(App.metrics.hrProfile()), { max: 190, rest: 60, maxEstimated: true, restEstimated: true });
  assert.deepEqual(plain(App.metrics.zones().map((z) => [z.lo, z.hi])), [[95, 114], [114, 133], [133, 152], [152, 171], [171, 190]]);

  // observed max HR from the last year is used when none is set (implausible values ignored)
  const recent = new Date().toISOString();
  App = loadApp({ activities: [{ maxHr: 184, startTime: recent }, { maxHr: 240, startTime: recent }, { maxHr: 199, startTime: '2000-01-01T00:00:00Z' }] });
  assert.equal(App.metrics.hrProfile().max, 184);

  // with resting HR set, zones use heart-rate reserve
  App = loadApp({ settings: { maxHr: 200, restHr: 50 } });
  assert.deepEqual(plain(App.metrics.zones().map((z) => z.lo)), [125, 140, 155, 170, 185]);
  const zs = App.metrics.zones();
  assert.equal(App.metrics.zoneIndex(100, zs), 0);
  assert.equal(App.metrics.zoneIndex(160, zs), 2);
  assert.equal(App.metrics.zoneIndex(199, zs), 4);
});

test('training load (Banister TRIMP)', () => {
  const App = loadApp({ settings: { maxHr: 190, restHr: 60 } });
  const m = App.metrics;
  // 60 min at 50% HR reserve: 60 * 0.5 * 0.64 * e^(0.96)
  near(m.trimpFromHr(125, 60), 60 * 0.5 * 0.64 * Math.exp(0.96), 1e-9);
  assert.equal(m.trimpFromHr(50, 60), 0, 'below resting HR clamps to zero');
  near(m.trimpFromHr(250, 10), 10 * 0.64 * Math.exp(1.92), 1e-9, 'above max clamps to 100%:');
  assert.ok(m.trimpFromHr(160, 60) > m.trimpFromHr(140, 60), 'harder is more load');

  // per-second stream gives the same answer for a constant-HR run
  const s = steady({ seconds: 3600, hr: 125 });
  const act = m.computeDerived({ sport: 'run', distance: 10800, duration: 3600 }, null, s);
  near(act.load, 50, 0.5);
  assert.equal(act.loadSrc, 'hr');

  // no stream: fall back to average HR, then to a duration estimate
  assert.equal(m.computeDerived({ sport: 'run', duration: 3600, avgHr: 125 }).load, 50);
  const noHr = m.computeDerived({ sport: 'run', duration: 3600 });
  assert.equal(noHr.load, 72);
  assert.equal(noHr.loadSrc, 'estimate');
});

test('fitness, fatigue and form (CTL/ATL/TSB)', () => {
  const u = loadApp().util;
  const daysAgo = (n) => { const d = u.addDays(u.today(), -n); d.setHours(7); return d.toISOString(); };

  // no runs -> empty series
  assert.deepEqual(plain(loadApp().metrics.fitnessSeries()), []);

  // a single 100-load run 10 days ago, nothing since
  let App = loadApp({ activities: [{ load: 100, startTime: daysAgo(10) }] });
  let series = App.metrics.fitnessSeries(30);
  assert.equal(series.length, 31);
  const i = series.findIndex((p) => p.load === 100);
  assert.equal(series[i].date, u.iso(daysAgo(10)));
  near(series[i].ctl, 100 / 42, 1e-9, 'CTL after the run:');
  near(series[i].atl, 100 / 7, 1e-9, 'ATL after the run:');
  assert.equal(series[i].tsb, 0, 'form on race day uses the previous day');
  near(series[i + 1].tsb, 100 / 42 - 100 / 7, 1e-9, 'form the next day:');
  const last = series[series.length - 1];
  near(last.ctl, (100 / 42) * (41 / 42) ** 10, 1e-9, 'CTL decays over 42 days:');
  near(last.atl, (100 / 7) * (6 / 7) ** 10, 1e-9, 'ATL decays over 7 days:');

  // the same load every day for a year: fitness and fatigue converge, form goes to ~0
  const acts = [];
  for (let d = 0; d < 365; d++) acts.push({ load: 60, startTime: daysAgo(d) }); // newest first, as the app stores them
  App = loadApp({ activities: acts });
  series = App.metrics.fitnessSeries(30);
  const end = series[series.length - 1];
  near(end.ctl, 60, 0.1); near(end.atl, 60, 1e-6); near(end.tsb, 0, 0.1);

  // two runs on one day add up
  App = loadApp({ activities: [{ load: 30, startTime: daysAgo(2) }, { load: 40, startTime: daysAgo(2) }] });
  assert.equal(App.metrics.fitnessSeries(5).find((p) => p.load).load, 70);
});

test('moving time skips pauses', () => {
  const { metrics: m } = loadApp();
  const s = steady({ seconds: 600 });
  // stand still for 5 minutes in the middle
  for (let i = 301; i < s.t.length; i++) { s.t[i] += 300; }
  s.t.splice(301, 0, 600); s.d.splice(301, 0, s.d[300]);
  for (const k of ['hr', 'alt', 'spd', 'cad', 'lat', 'lon', 'pwr']) s[k].splice(301, 0, k === 'spd' ? 0 : s[k][300]);
  const { movingTime } = m.prepare(s);
  near(movingTime, 600, 2);
});

test('best efforts at steady pace', () => {
  const { metrics: m } = loadApp();
  const s = steady({ seconds: 3000, speed: 4 }); // 12 km at 4 m/s
  m.prepare(s);
  const be = plain(m.bestEfforts(s));
  assert.equal(be[1000], 250);
  assert.equal(be[5000], 1250);
  assert.equal(be[10000], 2500);
  assert.equal(be[1609.344], 402);
  assert.equal(be[21097.5], undefined, 'no half marathon in a 12 km run');
});

test('best efforts finds the fast segment and ignores GPS jumps', () => {
  const { metrics: m } = loadApp();
  const s = steady({ seconds: 2000, speed: 3 });
  // 1 km at 5 m/s in the middle
  for (let i = 1000; i < s.d.length; i++) s.d[i] += Math.min(i - 1000, 200) * 2;
  m.prepare(s);
  near(m.bestEfforts(s)[1000], 200, 1);
  // a 2 km teleport is not a world record
  const g = steady({ seconds: 600, speed: 3 });
  for (let i = 300; i < g.d.length; i++) g.d[i] += 2000;
  m.prepare(g);
  assert.ok(!(1000 in m.bestEfforts(g)) || m.bestEfforts(g)[1000] >= 1000 / 7.5);
});

test('splits per mile and per km', () => {
  const { metrics: m } = loadApp();
  const s = steady({ seconds: 1800, speed: 3, hr: 150 }); // 5.4 km
  m.prepare(s);
  const km = m.splits(s, 1000);
  assert.equal(km.length, 6);
  assert.deepEqual(plain(km.slice(0, 5).map((x) => [x.n, x.distance, Math.round(x.time)])), [[1, 1000, 333], [2, 1000, 333], [3, 1000, 333], [4, 1000, 333], [5, 1000, 333]]);
  near(km[5].distance, 400, 1e-9);
  assert.equal(km[0].hr, 150);
  const mi = m.splits(s, 1609.344);
  assert.equal(mi.length, 4); // 3 full miles + 0.36 mi
  near(mi[0].time, 1609.344 / 3, 0.5);
});

test('efficiency factor and aerobic decoupling', () => {
  const { metrics: m } = loadApp();
  const flat = steady({ seconds: 3600, speed: 3, hr: 150 });
  m.prepare(flat);
  const e = m.efficiency(flat);
  near(e.ef, (3 / 150) * 60, 1e-9);
  near(e.decoupling, 0, 1e-9);
  // HR drifts from 140 to 160 at the same pace -> positive decoupling
  const drift = steady({ seconds: 3600, speed: 3, hr: 140, hrEnd: 160 });
  m.prepare(drift);
  const d = m.efficiency(drift);
  near(d.decoupling, ((3 / 145) - (3 / 155)) / (3 / 145) * 100, 0.2);
  // under 20 minutes: no decoupling
  const short = steady({ seconds: 600 });
  m.prepare(short);
  assert.equal(m.efficiency(short).decoupling, null);
});

test('personal records pick the fastest effort across runs', () => {
  const App = loadApp({
    activities: [
      { id: 'a', sport: 'run', bestEfforts: { 5000: 1300, 1000: 240 } },
      { id: 'b', sport: 'run', bestEfforts: { 5000: 1250 } },
      { id: 'c', sport: 'ride', bestEfforts: { 5000: 400 } },
    ],
  });
  const prs = App.metrics.personalRecords();
  assert.deepEqual(plain(prs.map((p) => [p.label, p.time, p.act.id])), [['1 km', 240, 'a'], ['5K', 1250, 'b']]);
});

test('current VDOT is the best of the recent runs', () => {
  const now = Date.now();
  const App = loadApp({
    activities: [
      { sport: 'run', vdot: 48, startTime: new Date(now - 10 * 86400000).toISOString() },
      { sport: 'run', vdot: 52, startTime: new Date(now - 30 * 86400000).toISOString() },
      { sport: 'run', vdot: 60, startTime: new Date(now - 400 * 86400000).toISOString() },
    ],
  });
  assert.equal(App.metrics.currentVdot().vdot, 52);
  assert.equal(App.metrics.currentVdot(20).vdot, 48);
  assert.equal(App.metrics.currentVdot(5), null);
});
