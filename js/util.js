/* Shared helpers: formatting, units, dates. */
window.App = window.App || {};
(function (App) {
  const M_PER_MI = 1609.344;
  const DAY_MS = 86400000;
  const pad = (n) => String(n).padStart(2, '0');

  const u = {
    M_PER_MI,
    pad,
    uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    sum: (arr, fn = (x) => x) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0),
    clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
    round: (v, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; },
  };

  /* ---------- units ---------- */
  u.settings = () => App.state.settings;
  u.unit = () => (u.settings().units === 'km' ? 'km' : 'mi');
  u.unitM = () => (u.unit() === 'km' ? 1000 : M_PER_MI);
  u.dist = (m) => (m || 0) / u.unitM();
  u.fmtNum = (v, digits = 1) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  u.fmtDist = (m, digits = 1, withUnit = true) => {
    if (m == null || !isFinite(m)) return '–';
    return u.fmtNum(u.dist(m), digits) + (withUnit ? ' ' + u.unit() : '');
  };
  u.toMeters = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v) * u.unitM());
  u.distInput = (m, digits = 2) => (m == null ? '' : String(u.round(u.dist(m), digits)));
  u.fmtElev = (m) => {
    if (m == null || !isFinite(m)) return '–';
    return u.unit() === 'km' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
  };

  /* ---------- durations & pace ---------- */
  u.fmtDuration = (s, alwaysHours = false) => {
    if (s == null || !isFinite(s)) return '–';
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h || alwaysHours ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  };
  u.fmtHours = (s) => {
    if (!s) return '0h';
    const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h ? `${h}h ${m}m` : `${m}m`;
  };
  u.parseDuration = (str) => {
    if (str == null || String(str).trim() === '') return null;
    const parts = String(str).trim().split(':').map((p) => Number(p));
    if (parts.some((p) => isNaN(p)) || parts.length > 3) return null;
    return parts.reduce((a, b) => a * 60 + b, 0);
  };
  /** seconds per current unit */
  u.paceSec = (distM, secs) => (distM > 0 && secs > 0 ? secs / u.dist(distM) : null);
  u.fmtPaceSec = (p, withUnit = true) => (p == null || !isFinite(p) ? '–' : u.fmtDuration(p) + (withUnit ? ' /' + u.unit() : ''));
  u.fmtPace = (distM, secs, withUnit = true) => u.fmtPaceSec(u.paceSec(distM, secs), withUnit);

  /* ---------- dates (local, day-based) ---------- */
  u.iso = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  u.parseISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  u.startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  u.today = () => u.startOfDay(new Date());
  u.addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  u.daysBetween = (a, b) => Math.round((u.startOfDay(b) - u.startOfDay(a)) / DAY_MS);
  u.weekStartDay = () => Number(u.settings().weekStart ?? 1);
  u.weekStart = (d) => {
    const x = u.startOfDay(d);
    const diff = (x.getDay() - u.weekStartDay() + 7) % 7;
    return u.addDays(x, -diff);
  };
  u.monthStart = (d) => { const x = u.startOfDay(d); x.setDate(1); return x; };
  u.DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  u.DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /** Weekday indexes (0=Sun) in the user's week order. */
  u.weekOrder = () => Array.from({ length: 7 }, (_, i) => (u.weekStartDay() + i) % 7);
  u.fmtDate = (d, style = 'medium') => {
    d = new Date(d);
    const opts = {
      short: { month: 'short', day: 'numeric' },
      medium: { month: 'short', day: 'numeric', year: 'numeric' },
      long: { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
      weekday: { weekday: 'short', month: 'short', day: 'numeric' },
      month: { month: 'short', year: 'numeric' },
      time: { hour: 'numeric', minute: '2-digit' },
    }[style];
    return style === 'time' ? d.toLocaleTimeString(undefined, opts) : d.toLocaleDateString(undefined, opts);
  };
  u.relDays = (n) => {
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
    return n > 0 ? `in ${n} days` : `${-n} days ago`;
  };

  /* ---------- activities ---------- */
  u.isRun = (a) => a.sport === 'run';
  u.runs = () => App.state.activities.filter(u.isRun);
  u.actDate = (a) => new Date(a.startTime);
  /** Map of 'YYYY-MM-DD' -> runs that day */
  u.runsByDay = () => {
    const map = new Map();
    for (const a of u.runs()) {
      const k = u.iso(a.startTime);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(a);
    }
    return map;
  };
  u.runName = (date) => {
    const h = new Date(date).getHours();
    const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
    return `${part} Run`;
  };

  App.util = u;
})(window.App);
