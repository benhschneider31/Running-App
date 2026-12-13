/* Minimal FIT file decoder (the format COROS, Garmin and others export).
   Reads the messages a running log needs: file_id, session, lap, record. */
(function (App) {
  const FIT_EPOCH = 631065600; // seconds between 1970-01-01 and 1989-12-31
  const SEMI = 180 / 2 ** 31;

  // base type number -> [size, kind, invalid value]
  const BT = {
    0: [1, 'u8', 0xff], 1: [1, 's8', 0x7f], 2: [1, 'u8', 0xff], 3: [2, 's16', 0x7fff], 4: [2, 'u16', 0xffff],
    5: [4, 's32', 0x7fffffff], 6: [4, 'u32', 0xffffffff], 7: [1, 'str', null], 8: [4, 'f32', null], 9: [8, 'f64', null],
    10: [1, 'u8', 0], 11: [2, 'u16', 0], 12: [4, 'u32', 0], 13: [1, 'u8', 0xff], 14: [8, 'skip', null], 15: [8, 'skip', null], 16: [8, 'skip', null],
  };

  // global message number -> { name, fields: { num: [name, scale, offset] } }
  const MSG = {
    0: { name: 'file_id', fields: { 0: ['type'], 1: ['manufacturer'], 2: ['product'], 4: ['time_created'] } },
    18: { name: 'session', fields: {
      253: ['timestamp'], 2: ['start_time'], 5: ['sport'], 6: ['sub_sport'], 7: ['total_elapsed_time', 1000], 8: ['total_timer_time', 1000],
      9: ['total_distance', 100], 11: ['total_calories'], 14: ['avg_speed', 1000], 16: ['avg_heart_rate'], 17: ['max_heart_rate'],
      18: ['avg_cadence'], 20: ['avg_power'], 22: ['total_ascent'], 23: ['total_descent'], 124: ['enhanced_avg_speed', 1000],
    } },
    19: { name: 'lap', fields: {
      253: ['timestamp'], 2: ['start_time'], 7: ['total_elapsed_time', 1000], 8: ['total_timer_time', 1000], 9: ['total_distance', 100],
      13: ['avg_speed', 1000], 15: ['avg_heart_rate'], 16: ['max_heart_rate'], 17: ['avg_cadence'], 21: ['total_ascent'], 110: ['enhanced_avg_speed', 1000],
    } },
    20: { name: 'record', fields: {
      253: ['timestamp'], 0: ['lat'], 1: ['lon'], 2: ['altitude', 5, -500], 3: ['heart_rate'], 4: ['cadence'], 5: ['distance', 100],
      6: ['speed', 1000], 7: ['power'], 53: ['fractional_cadence', 128], 73: ['enhanced_speed', 1000], 78: ['enhanced_altitude', 5, -500],
    } },
  };

  function readValue(dv, pos, size, baseType, little) {
    const t = BT[baseType & 0x1f];
    if (!t) return null;
    const [tsize, kind, invalid] = t;
    if (kind === 'str') {
      let s = '';
      for (let i = 0; i < size; i++) { const c = dv.getUint8(pos + i); if (!c) break; s += String.fromCharCode(c); }
      return s;
    }
    if (size !== tsize || kind === 'skip') return null; // arrays and 64-bit values are not needed here
    let v;
    switch (kind) {
      case 'u8': v = dv.getUint8(pos); break;
      case 's8': v = dv.getInt8(pos); break;
      case 'u16': v = dv.getUint16(pos, little); break;
      case 's16': v = dv.getInt16(pos, little); break;
      case 'u32': v = dv.getUint32(pos, little); break;
      case 's32': v = dv.getInt32(pos, little); break;
      case 'f32': v = dv.getFloat32(pos, little); return isFinite(v) ? v : null;
      case 'f64': v = dv.getFloat64(pos, little); return isFinite(v) ? v : null;
      default: return null;
    }
    return v === invalid ? null : v;
  }

  function parse(buffer) {
    const dv = new DataView(buffer);
    const out = { file_id: [], session: [], lap: [], record: [] };
    let offset = 0;

    while (offset + 12 <= buffer.byteLength) { // FIT files may be chained
      const headerSize = dv.getUint8(offset);
      const dataSize = dv.getUint32(offset + 4, true);
      const sig = String.fromCharCode(dv.getUint8(offset + 8), dv.getUint8(offset + 9), dv.getUint8(offset + 10), dv.getUint8(offset + 11));
      if (sig !== '.FIT') {
        if (offset === 0) throw new Error('Not a FIT file');
        break;
      }
      let pos = offset + headerSize;
      const end = Math.min(pos + dataSize, buffer.byteLength);
      const defs = {};
      let lastTs = 0;

      const readData = (def, compressedTs) => {
        const msg = MSG[def.gmn];
        const rec = {};
        for (const f of def.fields) {
          const raw = readValue(dv, pos, f.size, f.bt, def.little);
          pos += f.size;
          if (f.num === 253 && raw != null) lastTs = raw;
          if (!msg || raw == null) continue;
          const spec = msg.fields[f.num];
          if (!spec) continue;
          let v = raw;
          if (spec[1]) v /= spec[1];
          if (spec[2]) v += spec[2];
          rec[spec[0]] = v;
        }
        pos += def.devSize;
        if (!msg) return;
        if (compressedTs != null && rec.timestamp == null) rec.timestamp = compressedTs;
        out[msg.name].push(rec);
      };

      while (pos < end) {
        const hdr = dv.getUint8(pos++);
        if (hdr & 0x80) { // compressed timestamp header
          const local = (hdr >> 5) & 0x03;
          const toff = hdr & 0x1f;
          let ts = (lastTs & 0xffffffe0) + toff;
          if (toff < (lastTs & 0x1f)) ts += 0x20;
          lastTs = ts;
          const def = defs[local];
          if (!def) throw new Error('FIT: data before definition');
          readData(def, ts);
        } else if (hdr & 0x40) { // definition message
          const local = hdr & 0x0f;
          const hasDev = hdr & 0x20;
          pos++; // reserved
          const little = dv.getUint8(pos++) === 0;
          const gmn = dv.getUint16(pos, little); pos += 2;
          const n = dv.getUint8(pos++);
          const fields = [];
          for (let i = 0; i < n; i++) {
            fields.push({ num: dv.getUint8(pos), size: dv.getUint8(pos + 1), bt: dv.getUint8(pos + 2) });
            pos += 3;
          }
          let devSize = 0;
          if (hasDev) {
            const nd = dv.getUint8(pos++);
            for (let i = 0; i < nd; i++) { devSize += dv.getUint8(pos + 1); pos += 3; }
          }
          defs[local] = { gmn, little, fields, devSize };
        } else { // normal data message
          const def = defs[hdr & 0x0f];
          if (!def) throw new Error('FIT: data before definition');
          readData(def, null);
        }
      }
      offset = end + 2; // skip file CRC
    }
    return out;
  }

  const SPORTS = { 1: 'run', 2: 'ride', 5: 'swim', 11: 'walk', 17: 'hike' };
  const SUB_SPORTS = { 1: 'Treadmill', 3: 'Trail', 4: 'Track' };
  const toDate = (ts) => new Date((ts + FIT_EPOCH) * 1000);

  /** FIT ArrayBuffer -> raw activity for App.importers.build */
  function toActivity(buffer) {
    const f = parse(buffer);
    const recs = f.record.filter((r) => r.timestamp != null);
    const session = f.session[0] || {};
    const sport = SPORTS[session.sport] || (session.sport == null && recs.length ? 'run' : 'other');
    const isRun = sport === 'run';
    if (!recs.length && session.start_time == null) throw new Error('FIT file has no activity data');

    const startTs = session.start_time ?? recs[0].timestamp;
    const streams = { t: [], d: [], hr: [], alt: [], spd: [], cad: [], lat: [], lon: [], pwr: [] };
    for (const r of recs) {
      streams.t.push(r.timestamp - startTs);
      streams.d.push(r.distance ?? null);
      streams.hr.push(r.heart_rate ?? null);
      streams.alt.push(r.enhanced_altitude ?? r.altitude ?? null);
      streams.spd.push(r.enhanced_speed ?? r.speed ?? null);
      const cad = r.cadence != null ? r.cadence + (r.fractional_cadence || 0) : null;
      streams.cad.push(cad != null && isRun ? cad * 2 : cad); // running cadence is per leg in FIT
      streams.lat.push(r.lat != null ? r.lat * SEMI : null);
      streams.lon.push(r.lon != null ? r.lon * SEMI : null);
      streams.pwr.push(r.power ?? null);
    }

    const sub = SUB_SPORTS[session.sub_sport];
    return {
      source: 'fit',
      sport,
      subSport: sub || null,
      startTime: toDate(startTs).toISOString(),
      distance: session.total_distance ?? null,
      duration: session.total_timer_time ?? null,
      elapsed: session.total_elapsed_time ?? null,
      avgHr: session.avg_heart_rate ?? null,
      maxHr: session.max_heart_rate ?? null,
      avgCadence: session.avg_cadence != null ? session.avg_cadence * (isRun ? 2 : 1) : null,
      avgPower: session.avg_power ?? null,
      ascent: session.total_ascent ?? null,
      calories: session.total_calories ?? null,
      laps: f.lap.map((l) => ({
        distance: l.total_distance ?? null,
        duration: l.total_timer_time ?? l.total_elapsed_time ?? null,
        avgHr: l.avg_heart_rate ?? null,
        maxHr: l.max_heart_rate ?? null,
        avgCadence: l.avg_cadence != null ? l.avg_cadence * (isRun ? 2 : 1) : null,
        ascent: l.total_ascent ?? null,
      })),
      streams,
    };
  }

  App.fit = { parse, toActivity, FIT_EPOCH };
})(window.App);
