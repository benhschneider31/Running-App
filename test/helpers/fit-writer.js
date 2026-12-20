/* Tiny FIT file writer used to build test fixtures. It writes the same layout
   COROS watches produce (header, definition + data messages, CRC), so the
   decoder can be tested without committing anyone's real GPS tracks. */
const FIT_EPOCH = 631065600;

// base types: [id, size]
const T = {
  enum: [0x00, 1], u8: [0x02, 1], s16: [0x83, 2], u16: [0x84, 2], s32: [0x85, 4], u32: [0x86, 4], str: [0x07, 0],
};

function crc16(bytes) {
  const table = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
  let crc = 0;
  for (const b of bytes) {
    let tmp = table[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ table[b & 0xf];
    tmp = table[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ table[(b >> 4) & 0xf];
  }
  return crc;
}

class FitWriter {
  constructor() { this.bytes = []; this.defs = {}; }

  /**
   * Define a local message type.
   * fields: [[fieldNum, type, size?], ...]; devFields: [[num, size, devIndex], ...]
   */
  define(local, globalNum, fields, { bigEndian = false, devFields = null } = {}) {
    const hdr = 0x40 | (devFields ? 0x20 : 0) | local;
    const out = [hdr, 0, bigEndian ? 1 : 0];
    out.push(...this.#int(globalNum, 2, bigEndian));
    out.push(fields.length);
    const spec = fields.map(([num, type, size]) => ({ num, type, size: size ?? T[type][1] }));
    for (const f of spec) out.push(f.num, f.size, T[f.type][0]);
    if (devFields) {
      out.push(devFields.length);
      for (const [num, size, idx] of devFields) out.push(num, size, idx);
    }
    this.defs[local] = { spec, bigEndian, devSize: devFields ? devFields.reduce((a, d) => a + d[1], 0) : 0 };
    this.bytes.push(...out);
    return this;
  }

  /** Write a data message. values: { fieldNum: value } (missing -> invalid marker). */
  data(local, values, { compressedTimeOffset = null } = {}) {
    const def = this.defs[local];
    const out = [compressedTimeOffset != null ? 0x80 | (local << 5) | (compressedTimeOffset & 0x1f) : local];
    for (const f of def.spec) {
      const v = values[f.num];
      if (f.type === 'str') {
        const s = Buffer.from(String(v ?? ''), 'latin1');
        for (let i = 0; i < f.size; i++) out.push(i < s.length ? s[i] : 0);
      } else if (v == null) {
        out.push(...this.#invalid(f.type, f.size, def.bigEndian));
      } else {
        out.push(...this.#int(Math.round(v), f.size, def.bigEndian, f.type.startsWith('s')));
      }
    }
    for (let i = 0; i < def.devSize; i++) out.push(0xab);
    this.bytes.push(...out);
    return this;
  }

  /** Returns the full FIT file as an ArrayBuffer. */
  toBuffer() {
    const body = this.bytes;
    const header = [14, 0x20, ...this.#int(2132, 2), ...this.#int(body.length, 4), 0x2e, 0x46, 0x49, 0x54];
    header.push(...this.#int(crc16(header), 2));
    const all = [...header, ...body];
    all.push(...this.#int(crc16(all), 2));
    return new Uint8Array(all).buffer;
  }

  #invalid(type, size, be) {
    const inv = { enum: 0xff, u8: 0xff, s16: 0x7fff, u16: 0xffff, s32: 0x7fffffff, u32: 0xffffffff }[type];
    return this.#int(inv, size, be);
  }

  #int(v, size, bigEndian = false, signed = false) {
    const b = Buffer.alloc(size);
    if (size === 1) signed ? b.writeInt8(v) : b.writeUInt8(v);
    else if (size === 2) (signed ? (bigEndian ? b.writeInt16BE : b.writeInt16LE) : (bigEndian ? b.writeUInt16BE : b.writeUInt16LE)).call(b, v);
    else (signed ? (bigEndian ? b.writeInt32BE : b.writeInt32LE) : (bigEndian ? b.writeUInt32BE : b.writeUInt32LE)).call(b, v);
    return [...b];
  }
}

const fitTime = (iso) => Math.round(Date.parse(iso) / 1000) - FIT_EPOCH;
const toSemicircles = (deg) => Math.round(deg * (2 ** 31 / 180));

/**
 * A synthetic COROS-style run: steady pace, 1 Hz records, GPS, HR, cadence.
 * Returns { buffer, expected } with the numbers the decoder should report.
 */
function sampleRun({
  start = '2026-12-01T13:00:00Z', seconds = 1800, speed = 3.0, hr = 150, cadencePerLeg = 85,
  lat0 = 40.0, lon0 = -105.0, subSport = 0, bigEndian = false, withDevFields = false,
} = {}) {
  const t0 = fitTime(start);
  const w = new FitWriter();
  // file_id: type, manufacturer (294 = COROS), product, time_created
  w.define(0, 0, [[0, 'enum'], [1, 'u16'], [2, 'u16'], [4, 'u32']]);
  w.data(0, { 0: 4, 1: 294, 2: 1, 4: t0 });
  // record: timestamp, lat, lon, enhanced_altitude, heart_rate, cadence, distance, enhanced_speed
  w.define(1, 20, [[253, 'u32'], [0, 's32'], [1, 's32'], [78, 'u32'], [3, 'u8'], [4, 'u8'], [5, 'u32'], [73, 'u32']],
    { bigEndian, devFields: withDevFields ? [[0, 4, 0]] : null });
  const mPerDegLat = 111195; // close to the haversine value for small steps
  for (let i = 0; i <= seconds; i++) {
    const d = speed * i;
    w.data(1, {
      253: t0 + i,
      0: toSemicircles(lat0 + d / mPerDegLat),
      1: toSemicircles(lon0),
      78: (1600 + 500) * 5 + (i % 60 < 30 ? i % 60 : 60 - (i % 60)) * 5, // 1600 m +/- 30 m rolling hills
      3: hr,
      4: cadencePerLeg,
      5: d * 100,
      73: speed * 1000,
    });
  }
  const distance = speed * seconds;
  // lap per 1000 m (simplified: one lap covering the whole run)
  w.define(2, 19, [[253, 'u32'], [2, 'u32'], [7, 'u32'], [8, 'u32'], [9, 'u32'], [15, 'u8'], [16, 'u8'], [17, 'u8']]);
  w.data(2, { 253: t0 + seconds, 2: t0, 7: seconds * 1000, 8: seconds * 1000, 9: distance * 100, 15: hr, 16: hr + 5, 17: cadencePerLeg });
  // session
  w.define(3, 18, [[253, 'u32'], [2, 'u32'], [5, 'enum'], [6, 'enum'], [7, 'u32'], [8, 'u32'], [9, 'u32'], [11, 'u16'],
    [16, 'u8'], [17, 'u8'], [18, 'u8'], [22, 'u16'], [124, 'u32']]);
  w.data(3, { 253: t0 + seconds, 2: t0, 5: 1, 6: subSport, 7: seconds * 1000, 8: seconds * 1000, 9: distance * 100, 11: 400,
    16: hr, 17: hr + 5, 18: cadencePerLeg, 22: 120, 124: speed * 1000 });
  return {
    buffer: w.toBuffer(),
    expected: { startTime: new Date(Date.parse(start)).toISOString(), distance, duration: seconds, avgHr: hr, maxHr: hr + 5, avgCadence: cadencePerLeg * 2 },
  };
}

module.exports = { FitWriter, sampleRun, fitTime, toSemicircles, crc16, FIT_EPOCH };
