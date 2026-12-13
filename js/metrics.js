/* Running metrics: moving time, splits, best efforts, HR zones, training load (TRIMP),
   fitness/fatigue/form, VDOT (VO2max estimate) and race predictions. */
(function (App) {
  const u = App.util;
  const EFFORTS = [
    [400, '400 m'], [1000, '1 km'], [1609.344, '1 mile'], [5000, '5K'], [10000, '10K'],
    [21097.5, 'Half marathon'], [42195, 'Marathon'],
  ];
  const RACE_DISTANCES = [
    ['5K', 5000], ['10K', 10000], ['15K', 15000], ['10 mile', 16093.44], ['Half marathon', 21097.5],
    ['Marathon', 42195], ['50K', 50000],
  ];

  /* ---------- heart rate settings ---------- */
  function observedMaxHr() {
    const cutoff = Date.now() - 365 * 86400000;
    let best = 0;
    for (const a of App.state.activities) if (a.maxHr && Date.parse(a.startTime) > cutoff && a.maxHr < 230) best = Math.max(best, a.maxHr);
    return best || null;
  }
  function hrProfile() {
    const s = App.state.settings;
    const max = s.maxHr || observedMaxHr() || 190;
    const rest = s.restHr || 60;
    return { max, rest, maxEstimated: !s.maxHr, restEstimated: !s.restHr };
  }
  /** Zone bounds in bpm. Uses heart-rate reserve when resting HR is set, else % of max. */
  function zones() {
    const { max, rest } = hrProfile();
    const useHrr = !!App.state.settings.restHr;
    const at = (pct) => Math.round(useHrr ? rest + (max - rest) * pct : max * pct);
    const names = ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2max'];
    const pcts = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    return names.map((name, i) => ({ name, lo: at(pcts[i]), hi: at(pcts[i + 1]) }));
  }
  const zoneIndex = (hr, zs) => { for (let i = zs.length - 1; i >= 0; i--) if (hr >= zs[i].lo) return i; return 0; };

  /* ---------- stream preparation ---------- */
  /** Adds a moving-time array (mt) that skips pauses; returns { mt, movingTime }. */
  function prepare(s) {
    const n = s.t.length;
    const mt = new Array(n);
    let acc = 0;
    mt[0] = 0;
    for (let i = 1; i < n; i++) {
      const dt = s.t[i] - s.t[i - 1];
      const dd = s.d[i] != null && s.d[i - 1] != null ? s.d[i] - s.d[i - 1] : null;
      let moving;
      if (dt <= 0) moving = false;
      else if (dd != null) moving = dd / dt > 0.5 || (dt <= 3 && (s.spd[i] ?? 1) > 0.5);
      else moving = dt <= 10;
      if (moving && dt > 0) acc += dt;
      mt[i] = acc;
    }
    s.mt = mt;
    return { mt, movingTime: acc };
  }

  function timeWeightedMean(s, key, positiveOnly = false) {
    let tot = 0, w = 0;
    for (let i = 1; i < s.t.length; i++) {
      const v = s[key][i];
      const dt = s.t[i] - s.t[i - 1];
      if (v == null || dt <= 0 || dt > 30 || (positiveOnly && v <= 0)) continue;
      tot += v * dt; w += dt;
    }
    return w ? tot / w : null;
  }

  function ascent(s) {
    const alt = s.alt.filter((x) => x != null);
    if (alt.length < 2) return null;
    // smooth then sum climbs, ignoring tiny wobbles
    const sm = alt.map((_, i) => { const a = alt.slice(Math.max(0, i - 2), i + 3); return u.sum(a) / a.length; });
    let gain = 0, ref = sm[0];
    for (const v of sm) {
      if (v - ref > 2) { gain += v - ref; ref = v; } else if (v < ref) ref = v;
    }
    return Math.round(gain);
  }

  /* ---------- per-activity metrics ---------- */
  function trimpFromHr(avgHr, minutes) {
    const { max, rest } = hrProfile();
    const x = u.clamp((avgHr - rest) / (max - rest), 0, 1);
    return minutes * x * 0.64 * Math.exp(1.92 * x);
  }

  function trimpStream(s) {
    const { max, rest } = hrProfile();
    let total = 0, counted = 0;
    for (let i = 1; i < s.t.length; i++) {
      const hr = s.hr[i], dt = s.t[i] - s.t[i - 1];
      if (hr == null || hr <= 0 || dt <= 0 || dt > 30) continue;
      const x = u.clamp((hr - rest) / (max - rest), 0, 1);
      total += (dt / 60) * x * 0.64 * Math.exp(1.92 * x);
      counted += dt;
    }
    return counted > 60 ? total : null;
  }

  function hrZoneTimes(s) {
    const zs = zones();
    const out = zs.map(() => 0);
    for (let i = 1; i < s.t.length; i++) {
      const hr = s.hr[i], dt = s.t[i] - s.t[i - 1];
      if (hr == null || hr <= 0 || dt <= 0 || dt > 30) continue;
      out[zoneIndex(hr, zs)] += dt;
    }
    return out;
  }

  /** Fastest time over each standard distance inside one run (moving time). */
  function bestEfforts(s) {
    const t = s.mt || s.t;
    const d = [], tt = [];
    for (let i = 0; i < s.d.length; i++) if (s.d[i] != null) { d.push(s.d[i]); tt.push(t[i]); }
    const n = d.length, total = d[n - 1] || 0;
    const res = {};
    for (const [D] of EFFORTS) {
      if (total < D) continue;
      let best = Infinity, j = 0;
      for (let i = 0; i < n; i++) {
        while (j < n && d[j] - d[i] < D) j++;
        if (j >= n) break;
        const span = d[j] - d[j - 1];
        const frac = span > 0 ? (D - (d[j - 1] - d[i])) / span : 1;
        const time = tt[j - 1] - tt[i] + frac * (tt[j] - tt[j - 1]);
        if (time > 0 && time < best) best = time;
      }
      if (isFinite(best) && D / best < 7.5) res[D] = Math.round(best); // ignore GPS glitches faster than world-class
    }
    return res;
  }

  function splits(s, unitM) {
    const t = s.mt || s.t;
    const out = [];
    let startI = 0, startT = 0, startD = 0, k = 1;
    const pushSplit = (endT, endD, iEnd) => {
      const seg = { hr: [], alt: [], cad: [] };
      for (let i = startI; i <= iEnd; i++) {
        if (s.hr[i] > 0) seg.hr.push(s.hr[i]);
        if (s.cad[i] > 0) seg.cad.push(s.cad[i]);
        if (s.alt[i] != null) seg.alt.push(s.alt[i]);
      }
      out.push({
        n: out.length + 1, distance: endD - startD, time: endT - startT,
        hr: seg.hr.length ? Math.round(u.sum(seg.hr) / seg.hr.length) : null,
        cad: seg.cad.length ? Math.round(u.sum(seg.cad) / seg.cad.length) : null,
        elev: seg.alt.length > 1 ? seg.alt[seg.alt.length - 1] - seg.alt[0] : null,
      });
    };
    for (let i = 1; i < s.d.length; i++) {
      if (s.d[i] == null || s.d[i - 1] == null) continue;
      while (s.d[i] >= k * unitM) {
        const target = k * unitM;
        const span = s.d[i] - s.d[i - 1];
        const frac = span > 0 ? (target - s.d[i - 1]) / span : 1;
        const tAt = t[i - 1] + frac * (t[i] - t[i - 1]);
        pushSplit(tAt, target, i);
        startI = i; startT = tAt; startD = target; k++;
      }
    }
    const lastI = s.d.length - 1;
    const lastD = [...s.d].reverse().find((x) => x != null);
    if (lastD != null && lastD - startD > unitM * 0.05) pushSplit(t[lastI], lastD, lastI);
    return out;
  }

  /** Efficiency factor and aerobic decoupling (pace:HR drift between halves). */
  function efficiency(s) {
    const t = s.mt || s.t;
    const total = t[t.length - 1];
    const half = total / 2;
    const acc = [{ sp: 0, hr: 0, w: 0 }, { sp: 0, hr: 0, w: 0 }];
    for (let i = 1; i < s.t.length; i++) {
      const dt = t[i] - t[i - 1];
      const sp = s.spd[i], hr = s.hr[i];
      if (dt <= 0 || sp == null || sp < 0.5 || !hr) continue;
      const h = t[i] < half ? 0 : 1;
      acc[h].sp += sp * dt; acc[h].hr += hr * dt; acc[h].w += dt;
    }
    if (!acc[0].w || !acc[1].w) return { ef: null, decoupling: null };
    const ef0 = (acc[0].sp / acc[0].w) / (acc[0].hr / acc[0].w);
    const ef1 = (acc[1].sp / acc[1].w) / (acc[1].hr / acc[1].w);
    const all = ((acc[0].sp + acc[1].sp) / (acc[0].w + acc[1].w)) / ((acc[0].hr + acc[1].hr) / (acc[0].w + acc[1].w));
    return { ef: all * 60, decoupling: total >= 20 * 60 ? ((ef0 - ef1) / ef0) * 100 : null };
  }

  /** Fills in derived values stored on the activity summary. */
  function computeDerived(act, prepared, streams) {
    const s = streams || null;
    let load = null, src = 'estimate';
    if (s && s.hr && s.hr.some((x) => x > 0)) load = trimpStream(s);
    if (load != null) src = 'hr';
    else if (act.avgHr && act.duration) { load = trimpFromHr(act.avgHr, act.duration / 60); src = 'hr'; }
    else if (act.duration) load = (act.duration / 60) * 1.2; // no HR: assume a moderate effort
    act.load = load != null ? Math.round(load) : null;
    act.loadSrc = src;
    if (s && act.sport === 'run') act.bestEfforts = bestEfforts(s);
    else if (!act.bestEfforts) act.bestEfforts = {};
    if (s && act.sport === 'run') {
      const e = efficiency(s);
      act.ef = e.ef != null ? u.round(e.ef, 2) : null;
      act.decoupling = e.decoupling != null ? u.round(e.decoupling, 1) : null;
    }
    act.vdot = act.sport === 'run' ? vdotForActivity(act) : null;
    return act;
  }

  /* ---------- VDOT (Jack Daniels' formula) ---------- */
  function vdot(distM, secs) {
    if (!distM || !secs) return null;
    const tMin = secs / 60;
    const v = distM / tMin;
    const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
    const pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);
    return vo2 / pct;
  }
  function vdotForActivity(act) {
    let best = null;
    for (const [D, secs] of Object.entries(act.bestEfforts || {})) {
      if (Number(D) < 1600) continue;
      const v = vdot(Number(D), secs);
      if (v && (best == null || v > best)) best = v;
    }
    if (best == null && act.distance >= 1600 && act.duration) best = vdot(act.distance, act.duration);
    return best != null && best > 15 && best < 90 ? u.round(best, 1) : null;
  }
  function predictTime(vd, distM) {
    if (!vd) return null;
    let lo = 60, hi = 60 * 60 * 15;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (vdot(distM, mid) > vd) lo = mid; else hi = mid;
    }
    return Math.round((lo + hi) / 2);
  }
  /** Best VDOT from runs in the last `days` days (default 120). */
  function currentVdot(days = 120) {
    const cutoff = Date.now() - days * 86400000;
    let best = null;
    for (const a of App.state.activities) {
      if (a.sport !== 'run' || !a.vdot || Date.parse(a.startTime) < cutoff) continue;
      if (!best || a.vdot > best.vdot) best = { vdot: a.vdot, act: a };
    }
    return best;
  }
  /** Daniels training paces (seconds per meter) from VDOT. */
  function trainingPaces(vd) {
    const paceAtPct = (pct) => {
      // invert VO2 = -4.6 + 0.182258 v + 0.000104 v^2 for v (m/min)
      const vo2 = vd * pct;
      const a = 0.000104, b = 0.182258, c = -4.6 - vo2;
      const v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
      return 60 / v;
    };
    return [
      ['Easy', paceAtPct(0.7), paceAtPct(0.62)],
      ['Marathon', 1 / (42195 / predictTime(vd, 42195))],
      ['Threshold', paceAtPct(0.88)],
      ['Interval', paceAtPct(0.975)],
      ['Repetition', paceAtPct(1.07)],
    ];
  }

  /* ---------- fitness / fatigue / form ---------- */
  function fitnessSeries(days = 180) {
    const runs = App.state.activities.filter((a) => a.load);
    const today = u.today();
    if (!runs.length) return [];
    const firstDay = u.startOfDay(runs[runs.length - 1].startTime);
    const start = u.addDays(today, -days);
    const warmStart = firstDay < start ? firstDay : start;
    const daily = new Map();
    for (const a of runs) { const k = u.iso(a.startTime); daily.set(k, (daily.get(k) || 0) + a.load); }
    let ctl = 0, atl = 0;
    const out = [];
    for (let d = warmStart; d <= today; d = u.addDays(d, 1)) {
      const k = u.iso(d);
      const load = daily.get(k) || 0;
      const form = ctl - atl; // form uses yesterday's values
      ctl += (load - ctl) / 42;
      atl += (load - atl) / 7;
      if (d >= start) out.push({ date: k, load, ctl, atl, tsb: form });
    }
    return out;
  }

  /* ---------- records ---------- */
  function personalRecords() {
    const prs = {};
    for (const a of App.state.activities) {
      if (a.sport !== 'run') continue;
      for (const [D, secs] of Object.entries(a.bestEfforts || {})) {
        if (!prs[D] || secs < prs[D].time) prs[D] = { time: secs, act: a };
      }
    }
    return EFFORTS.filter(([D]) => prs[D]).map(([D, label]) => ({ distance: D, label, ...prs[D] }));
  }

  /** Recalculate load etc. for all activities (after HR settings change). */
  async function recomputeAll(onProgress) {
    const acts = App.state.activities;
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i];
      const s = a.hasStreams ? await App.store.getStreams(a.id) : null;
      if (s) prepare(s);
      computeDerived(a, null, s);
      if (onProgress && i % 25 === 0) onProgress(i, acts.length);
    }
    await App.store.save('activities');
  }

  App.metrics = {
    EFFORTS, RACE_DISTANCES, hrProfile, zones, zoneIndex, prepare, timeWeightedMean, ascent, hrZoneTimes, bestEfforts,
    splits, efficiency, computeDerived, vdot, predictTime, currentVdot, trainingPaces, fitnessSeries, personalRecords,
    recomputeAll, trimpFromHr,
  };
})(window.App);
