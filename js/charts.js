/* Small SVG chart helpers. Return HTML strings; hover tooltips use data-tip. */
(function (App) {
  const u = App.util;
  const DEFAULT_W = 720;

  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  /**
   * items: [{ label, value, planned?, tip?, cls? }]
   * opts: { height, goal, fmt, labelEvery }
   */
  function bar(items, opts = {}) {
    const W = opts.width || DEFAULT_W, H = opts.height || 220;
    const padL = 40, padR = 8, padT = 10, padB = 26;
    const iw = W - padL - padR, ih = H - padT - padB;
    const max = niceMax((Math.max(opts.goal || 0, ...items.map((i) => Math.max(i.value || 0, i.planned || 0))) * 1.05) / 4) * 4; // 4 even gridlines
    const fmt = opts.fmt || ((v) => u.fmtNum(v, 0));
    const n = items.length || 1;
    const slot = iw / n, bw = Math.max(2, Math.min(42, slot * 0.66));
    const y = (v) => padT + ih - (v / max) * ih;
    const every = opts.labelEvery || Math.ceil(n / 13);
    let g = '';
    for (let k = 0; k <= 4; k++) {
      const v = (max / 4) * k;
      g += `<line class="gridline" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/>`;
      g += `<text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    items.forEach((it, i) => {
      const cx = padL + slot * i + slot / 2;
      if (it.planned) g += `<rect class="bar-plan" x="${cx - bw / 2}" y="${y(it.planned)}" width="${bw}" height="${Math.max(0, ih + padT - y(it.planned))}" rx="3"/>`;
      if (it.value) g += `<rect class="bar ${it.cls || ''}" x="${cx - bw / 2}" y="${y(it.value)}" width="${bw}" height="${Math.max(0, ih + padT - y(it.value))}" rx="3"/>`;
      g += `<rect class="hover-target" x="${padL + slot * i}" y="${padT}" width="${slot}" height="${ih}" data-tip="${u.esc(it.tip || `${it.label}: ${fmt(it.value)}`)}"/>`;
      if (i % every === 0 || i === n - 1 && n < 14) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${u.esc(it.label)}</text>`;
    });
    if (opts.goal) g += `<line class="goal-line" x1="${padL}" x2="${W - padR}" y1="${y(opts.goal)}" y2="${y(opts.goal)}"/>`;
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg></div>`;
  }

  /**
   * Line chart over a shared x axis.
   * xs: numbers; series: [{ name, color, values, width?, area? }]
   * opts: { height, fmtY, fmtX, invert, zeroLine, tip(i) }
   */
  function line(xs, series, opts = {}) {
    const W = opts.width || DEFAULT_W, H = opts.height || 200;
    const padL = 46, padR = 8, padT = 10, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;
    const all = series.flatMap((s) => s.values.filter((v) => v != null && isFinite(v)));
    if (!all.length || xs.length < 2) return `<div class="chart muted small">Not enough data to chart.</div>`;
    let lo = opts.yMin ?? Math.min(...all), hi = opts.yMax ?? Math.max(...all);
    if (hi === lo) { hi += 1; lo -= 1; }
    let lines = 4; // gridline intervals
    if (opts.niceY) { // gridlines on round numbers, as many as the range needs
      const step = niceMax((hi - lo) / 5);
      lo = Math.floor(lo / step) * step;
      hi = Math.max(lo + step, Math.ceil(hi / step) * step);
      lines = Math.round((hi - lo) / step);
    } else {
      const padY = (hi - lo) * 0.08;
      if (opts.yMin == null) lo -= padY;
      if (opts.yMax == null) hi += padY;
    }
    const x0 = xs[0], x1 = xs[xs.length - 1] || 1;
    const X = (x) => padL + ((x - x0) / (x1 - x0 || 1)) * iw;
    const Y = (v) => (opts.invert ? padT + ((v - lo) / (hi - lo)) * ih : padT + ih - ((v - lo) / (hi - lo)) * ih);
    const fmtY = opts.fmtY || ((v) => u.fmtNum(v, 0));
    const fmtX = opts.fmtX || ((v) => u.fmtNum(v, 1));
    let g = '';
    for (let k = 0; k <= lines; k++) {
      const v = lo + ((hi - lo) / lines) * k;
      g += `<line class="gridline" x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}"/>`;
      g += `<text x="${padL - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtY(v)}</text>`;
    }
    for (let k = 0; k <= 5; k++) {
      const xv = x0 + ((x1 - x0) / 5) * k;
      g += `<text x="${X(xv)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 5 ? 'end' : 'middle'}">${fmtX(xv)}</text>`;
    }
    if (opts.zeroLine && lo < 0 && hi > 0) g += `<line class="axis-zero" x1="${padL}" x2="${W - padR}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    for (const s of series) {
      let d = '', pen = false, area = '', firstX = null, lastX = null;
      s.values.forEach((v, i) => {
        if (v == null || !isFinite(v)) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`;
        if (firstX == null) firstX = X(xs[i]);
        lastX = X(xs[i]);
        pen = true;
      });
      if (s.area && firstX != null) {
        const base = opts.invert ? padT : padT + ih;
        area = `<path d="${d.replace(/M/g, 'L').replace(/^L/, 'M')}L${lastX},${base}L${firstX},${base}Z" fill="${s.color}" opacity=".12"/>`;
      }
      g += `${area}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 1.8}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
    }
    if (opts.tip) {
      const n = xs.length;
      const step = Math.max(1, Math.floor(n / 120));
      for (let i = 0; i < n; i += step) {
        const xa = X(xs[i]), xb = X(xs[Math.min(n - 1, i + step)]);
        g += `<rect class="hover-target" x="${xa}" y="${padT}" width="${Math.max(1, xb - xa)}" height="${ih}" data-tip="${u.esc(opts.tip(i))}"/>`;
      }
    }
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg></div>`;
  }

  function legend(items) {
    return `<div class="chart-legend">${items.map(([name, color, dashed]) => `<span><i class="${dashed ? 'dashed' : ''}" style="background:${color}"></i>${u.esc(name)}</span>`).join('')}</div>`;
  }

  function route(lat, lon) {
    const pts = [];
    for (let i = 0; i < lat.length; i++) if (lat[i] != null && lon[i] != null) pts.push([lat[i], lon[i]]);
    if (pts.length < 2) return '';
    const step = Math.max(1, Math.floor(pts.length / 800));
    const lat0 = pts[0][0] * Math.PI / 180;
    const xy = pts.filter((_, i) => i % step === 0).map(([la, lo]) => [lo * Math.cos(lat0), -la]);
    const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = maxX - minX || 1e-6, h = maxY - minY || 1e-6;
    const VW = 600, VH = 260, pad = 14;
    const sc = Math.min((VW - 2 * pad) / w, (VH - 2 * pad) / h);
    const ox = (VW - w * sc) / 2, oy = (VH - h * sc) / 2;
    const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + (x - minX) * sc).toFixed(1)},${(oy + (y - minY) * sc).toFixed(1)}`).join('');
    const [sx, sy] = [ox + (xy[0][0] - minX) * sc, oy + (xy[0][1] - minY) * sc];
    const last = xy[xy.length - 1];
    const [ex, ey] = [ox + (last[0] - minX) * sc, oy + (last[1] - minY) * sc];
    return `<div class="route"><svg viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid meet"><path d="${d}"/>
      <circle cx="${sx}" cy="${sy}" r="6" fill="var(--good)" stroke="var(--panel)" stroke-width="2"/>
      <circle cx="${ex}" cy="${ey}" r="6" fill="var(--bad)" stroke="var(--panel)" stroke-width="2"/></svg></div>`;
  }

  /* global tooltip for [data-tip] */
  let tip;
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; document.body.appendChild(tip); }
    if (!el) { tip.style.display = 'none'; return; }
    tip.textContent = el.getAttribute('data-tip');
    tip.style.display = 'block';
    tip.style.left = e.clientX + 'px';
    tip.style.top = e.clientY + 'px';
  });

  App.charts = { bar, line, legend, route, niceMax };
})(window.App);
