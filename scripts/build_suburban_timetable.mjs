import fs from 'node:fs';
import path from 'node:path';

/**
 * Compiles data/raw/kolkata_suburban_trains.csv (ER + SER combined) into a compact,
 * fast-loading schedule table at data/suburban_timetable.json for Rust time-dependent routing.
 *
 * - Origin departure, destination arrival, duration, halts, weekday bitmask (Sun=1..Sat=64),
 *   AC / Ladies / Galloping flags are 100% verbatim from the CSV.
 * - Intermediate station times along each Kolkata suburban rail corridor are distance-weighted
 *   interpolations (clearly marked in `corridorInterpolated: true` metadata).
 */

const CSV_PATH = path.resolve(process.cwd(), 'data', 'raw', 'kolkata_suburban_trains.csv');
const OUT_PATH = path.resolve(process.cwd(), 'data', 'suburban_timetable.json');

// Map Indian Railways station codes -> existing Kolkata Go transit graph node IDs
const CODE_TO_NODE = {
  SDAH: 'r_sealdah',
  BNXR: 'r_bidhannagar',
  KGK: 'r_bidhannagar',
  DDJ: 'r_dumdum',
  BLH: 'r_belgharia',
  HWH: 'r_howrah',
  BLY: 'r_bally',
  SRC: 'r_santragachi',
  PQS: 'r_parkcircus',
  BLN: 'r_ballygunge',
  DHK: 'r_dhakuria',
  JDP: 'r_jadavpur',
  BJT: 'r_baghajatin',
  GIA: 'r_garia',
  SPR: 'r_sonarpur',
  LGD: 'r_lakegardens',
  TLG: 'r_tollygunge',
  MJT: 'r_majerhat',
  BRJ: 'r_bracebridge',
};

const STATION_NAMES = {
  SDAH: 'Sealdah',
  BNXR: 'Bidhannagar Road',
  DDJ: 'Dum Dum Jn',
  DDC: 'Dum Dum Cantt',
  BLH: 'Belgharia',
  AGP: 'Agarpara',
  SEP: 'Sodepur',
  KDH: 'Khardaha',
  TGH: 'Titagarh',
  BP: 'Barrackpore',
  SNR: 'Shyamnagar',
  NH: 'Naihati',
  KYI: 'Kalyani',
  KLYM: 'Kalyani Simanta',
  RHA: 'Ranaghat',
  STB: 'Shantipur',
  KNJ: 'Krishnanagar City',
  GEDE: 'Gede',
  LGL: 'Lalgola',
  BPC: 'Berhampore Court',
  AHT: 'Amghata Halt',
  MMG: 'Madhyamgram',
  BT: 'Barasat',
  DTK: 'Dattapukur',
  HB: 'Habra',
  GBG: 'Gobardanga',
  BNJ: 'Bangaon',
  BSHT: 'Basirhat',
  HNB: 'Hasanabad',
  DKAE: 'Dankuni',
  BRPA: 'Baruipara',
  PQS: 'Park Circus',
  BLN: 'Ballygunge',
  DHK: 'Dhakuria',
  JDP: 'Jadavpur',
  BJT: 'Baghajatin',
  GIA: 'Garia',
  SPR: 'Sonarpur',
  BRP: 'Baruipur',
  CHT: 'Champahati',
  GOF: 'Ghutiari Sharif',
  CG: 'Canning',
  MGT: 'Magrahat',
  DH: 'Diamond Harbour',
  LKPR: 'Lakshmikantapur',
  KWDP: 'Kakdwip',
  NMKA: 'Namkhana',
  LGD: 'Lake Gardens',
  TLG: 'Tollygunge',
  MJT: 'Majerhat',
  BRJ: 'Brace Bridge',
  KBGB: 'Budge Budge',
  BBDB: 'B.B.D. Bagh',
  HWH: 'Howrah',
  BLY: 'Bally',
  BRMH: 'Belur Math',
  SRP: 'Shrirampur',
  SHE: 'Seoraphuli',
  BDC: 'Bandel',
  PDA: 'Pundooah',
  MYM: 'Memari',
  BWN: 'Barddhaman',
  KWAE: 'Katwa',
  AZ: 'Azimganj',
  AMP: 'Ahmadpur',
  GRAE: 'Gurap',
  CDAE: 'Chandanpur',
  MSAE: 'Masagram',
  TAK: 'Tarakeswar',
  HPL: 'Haripal',
  AMBG: 'Arambagh',
  GOGT: 'Goghat',
  SRC: 'Santragachi',
  SHM: 'Shalimar',
  ULB: 'Uluberia',
  BZN: 'Bagnan',
  MCA: 'Mecheda',
  PKU: 'Panskura',
  AMTA: 'Amta',
  BCK: 'Balichak',
  KGP: 'Kharagpur',
  MDN: 'Midnapore',
  HLZ: 'Haldia',
  DGHA: 'Digha',
  PPGT: 'Princep Ghat',
  KOAA: 'Kolkata Stn',
  DAKE: 'Dakshineswar',
  BLYG: 'Bally Ghat',
  BLYH: 'Bally Halt',
  RCD: 'Rajchandrapur',
  NRPR: 'Narendrapur',
};

// Directed rail corridor graphs for shortest-path station expansion (with approx km weights)
const CORRIDOR_EDGES = [
  // Sealdah Main (North)
  ['SDAH', 'BNXR', 4.0], ['BNXR', 'DDJ', 3.0], ['DDJ', 'BLH', 4.5], ['BLH', 'AGP', 2.5],
  ['AGP', 'SEP', 2.5], ['SEP', 'KDH', 2.5], ['KDH', 'TGH', 3.0], ['TGH', 'BP', 3.0],
  ['BP', 'SNR', 8.0], ['SNR', 'NH', 7.5], ['NH', 'KYI', 10.0], ['KYI', 'KLYM', 5.0],
  ['KYI', 'RHA', 25.0], ['RHA', 'STB', 20.0], ['RHA', 'KNJ', 26.0], ['KNJ', 'STB', 15.0],
  ['RHA', 'GEDE', 43.0], ['KNJ', 'LGL', 128.0], ['KNJ', 'AHT', 8.0], ['BPC', 'LGL', 42.0],
  // Sealdah - Bangaon / Hasanabad
  ['DDJ', 'DDC', 3.5], ['DDC', 'MMG', 8.5], ['MMG', 'BT', 5.0], ['BT', 'DTK', 8.0],
  ['DTK', 'HB', 14.0], ['HB', 'GBG', 13.0], ['GBG', 'BNJ', 19.0], ['BNJ', 'RHA', 33.0],
  ['BT', 'BSHT', 42.0], ['BSHT', 'HNB', 11.0],
  // Sealdah - Dankuni / Chord
  ['DDJ', 'DAKE', 4.5], ['DAKE', 'BLYG', 1.2], ['BLYG', 'BLYH', 1.2], ['BLYH', 'RCD', 2.0],
  ['RCD', 'DKAE', 6.0], ['DKAE', 'BRPA', 11.0],
  // Sealdah South
  ['SDAH', 'PQS', 3.0], ['PQS', 'BLN', 2.5], ['BLN', 'DHK', 1.5], ['DHK', 'JDP', 1.8],
  ['JDP', 'BJT', 2.2], ['BJT', 'GIA', 3.0], ['GIA', 'NRPR', 2.0], ['NRPR', 'SPR', 3.0],
  ['SPR', 'CHT', 8.0], ['CHT', 'GOF', 7.0], ['GOF', 'CG', 14.0],
  ['SPR', 'BRP', 9.0], ['BRP', 'MGT', 15.0], ['MGT', 'DH', 20.0],
  ['BRP', 'LKPR', 37.0], ['LKPR', 'KWDP', 33.0], ['KWDP', 'NMKA', 14.0],
  // Circular & Budge Budge
  ['BLN', 'LGD', 2.0], ['LGD', 'TLG', 1.6], ['TLG', 'MJT', 3.5], ['MJT', 'BRJ', 2.5],
  ['BRJ', 'KBGB', 14.0], ['MJT', 'PPGT', 6.0], ['PPGT', 'BBDB', 2.0], ['BBDB', 'KOAA', 7.0],
  ['KOAA', 'DDJ', 4.0],
  // Howrah Main & Chord
  ['HWH', 'BLY', 7.0], ['HWH', 'BRMH', 6.0], ['BLY', 'SRP', 12.0], ['SRP', 'SHE', 3.0],
  ['SHE', 'BDC', 17.0], ['BDC', 'NH', 8.0], ['BDC', 'PDA', 21.0], ['PDA', 'MYM', 21.0],
  ['MYM', 'BWN', 26.0], ['BDC', 'KWAE', 105.0], ['BWN', 'KWAE', 53.0], ['KWAE', 'AZ', 73.0],
  ['KWAE', 'AMP', 52.0],
  ['BLY', 'BLYH', 1.5], ['DKAE', 'GRAE', 42.0], ['DKAE', 'CDAE', 25.0], ['BRPA', 'MSAE', 39.0],
  ['CDAE', 'MSAE', 32.0], ['MSAE', 'BWN', 22.0],
  ['SHE', 'HPL', 23.0], ['HPL', 'TAK', 12.0], ['TAK', 'AMBG', 25.0], ['AMBG', 'GOGT', 9.0],
  // Howrah SER
  ['HWH', 'SRC', 7.0], ['SRC', 'SHM', 5.0], ['SRC', 'ULB', 25.0], ['ULB', 'BZN', 13.0],
  ['BZN', 'MCA', 13.0], ['MCA', 'PKU', 12.0], ['PKU', 'BCK', 21.0], ['BCK', 'KGP', 24.0],
  ['KGP', 'MDN', 13.0], ['PKU', 'HLZ', 69.0], ['PKU', 'DGHA', 118.0], ['SRC', 'AMTA', 45.0],
];

// Build undirected adjacency for corridor pathfinding
const adj = new Map();
for (const [a, b, km] of CORRIDOR_EDGES) {
  if (!adj.has(a)) adj.set(a, []);
  if (!adj.has(b)) adj.set(b, []);
  adj.get(a).push([b, km]);
  adj.get(b).push([a, km]);
}

// Dijkstra between station codes with optional via bias (for Main vs Chord vs Princep Ghat vs Ballygunge!)
function findRailPath(fromCode, toCode, trainName) {
  const from = fromCode === 'KGK' ? 'BNXR' : fromCode;
  const to = toCode === 'KGK' ? 'BNXR' : toCode;
  if (!adj.has(from) || !adj.has(to)) return null;

  const isChord = /chord/i.test(trainName);
  const isMain = /main line/i.test(trainName);
  const viaPrincep = /princep/i.test(trainName) || from === 'BBDB' || to === 'BBDB';
  const viaBallygunge = /ballygunge/i.test(trainName);

  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const visited = new Set();
  const queue = [[0, from]];

  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, u] = queue.shift();
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === to) break;
    for (const [v, baseKm] of adj.get(u) || []) {
      let w = baseKm;
      if (isChord && ((u === 'SHE' && v === 'BDC') || (u === 'BDC' && v === 'SHE'))) w += 500;
      if (isMain && ((u === 'DKAE' || v === 'DKAE') || (u === 'CDAE' || v === 'CDAE'))) w += 500;
      if (viaPrincep && ((u === 'BLN' && v === 'LGD') || (u === 'LGD' && v === 'BLN'))) w += 500;
      if (viaBallygunge && ((u === 'MJT' && v === 'PPGT') || (u === 'PPGT' && v === 'MJT'))) w += 500;
      const nd = d + w;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        prev.set(v, [u, baseKm]);
        queue.push([nd, v]);
      }
    }
  }
  if (!dist.has(to)) return null;
  const pathNodes = [];
  const segKm = [];
  let cur = to;
  while (cur !== from) {
    const p = prev.get(cur);
    if (!p) return null;
    pathNodes.push(cur);
    segKm.push(p[1]);
    cur = p[0];
  }
  pathNodes.push(from);
  pathNodes.reverse();
  segKm.reverse();
  return { stations: pathNodes, segKm };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const DAY_BITS = { Sun: 1, Mon: 2, Tue: 4, Wed: 8, Thu: 16, Fri: 32, Sat: 64 };
function parseDaysMask(str) {
  const s = (str || '').trim();
  if (/^daily$/i.test(s)) return 127;
  if (/^mon-sat$/i.test(s)) return 126;
  if (/^mon-fri$/i.test(s)) return 62;
  if (/^mon-thu$/i.test(s)) return 30;
  let mask = 0;
  for (const [d, bit] of Object.entries(DAY_BITS)) if (s.includes(d)) mask |= bit;
  return mask || 127;
}

function parseTimeMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function parseDurMin(d) {
  const h = /(\d+)h/.exec(d || '');
  const m = /(\d+)m/.exec(d || '');
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

const raw = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
const lines = raw.split(/\r?\n/).filter((l) => l.trim());
let mode = 'ER';
const seenTrains = new Set();
const trains = [];
let pathMiss = 0;

for (const line of lines) {
  if (line.startsWith('No.,Name,')) { mode = 'ER'; continue; }
  if (line.startsWith('Train No,Train Name,')) { mode = 'SER'; continue; }
  const c = parseCsvLine(line);
  let t;
  if (mode === 'ER') {
    if (c.length < 16) continue;
    t = {
      no: c[0], name: c[1], zone: c[3], from: c[6], dep: c[7], to: c[8], arr: c[9],
      durMin: parseDurMin(c[10]), halts: Number(c[11]) || 0,
      days: parseDaysMask(c[12]), distKm: parseInt(c[14], 10) || 0,
      speed: parseInt(c[15], 10) || 0, ret: c[16] || '',
    };
  } else {
    if (c.length < 22) continue;
    let mask = 0;
    [c[13], c[14], c[15], c[16], c[17], c[18], c[19]].forEach((f, i) => { if (/^y$/i.test(f)) mask |= (1 << i); });
    t = {
      no: c[0], name: c[1], zone: c[3], from: c[6], dep: c[7], to: c[8], arr: c[9],
      durMin: parseDurMin(c[10]), halts: Number(c[11]) || 0,
      days: mask || parseDaysMask(c[12]), distKm: parseInt(c[20], 10) || 0,
      speed: parseInt(c[21], 10) || 0, ret: c[22] || '',
    };
  }
  const depMin = parseTimeMin(t.dep);
  let arrMin = parseTimeMin(t.arr);
  if (!t.no || depMin === null || arrMin === null) continue;
  if (seenTrains.has(t.no)) continue;
  seenTrains.add(t.no);
  if (t.durMin <= 0) {
    t.durMin = arrMin >= depMin ? arrMin - depMin : (1440 - depMin) + arrMin;
  }

  const fromNorm = t.from === 'KGK' ? 'BNXR' : t.from;
  const toNorm = t.to === 'KGK' ? 'BNXR' : t.to;
  const rp = findRailPath(fromNorm, toNorm, t.name);
  let stops = [[fromNorm, depMin], [toNorm, (depMin + t.durMin)]];
  if (rp && rp.stations.length >= 2) {
    const totalKm = rp.segKm.reduce((a, b) => a + b, 0) || 1;
    let cumKm = 0;
    stops = [[rp.stations[0], depMin]];
    for (let i = 0; i < rp.segKm.length; i++) {
      cumKm += rp.segKm[i];
      const mins = depMin + Math.round((cumKm / totalKm) * t.durMin);
      stops.push([rp.stations[i + 1], mins]);
    }
  } else {
    pathMiss++;
  }

  trains.push({
    no: t.no,
    name: t.name,
    zone: t.zone,
    from: fromNorm,
    to: toNorm,
    depMin,
    arrMin,
    durMin: t.durMin,
    halts: t.halts,
    days: t.days,
    distKm: t.distKm,
    speed: t.speed,
    ret: t.ret,
    ac: /\bAC\b/i.test(t.name),
    ladies: /ladies|matribhoomi/i.test(t.name),
    galloping: /galloping|super/i.test(t.name),
    stops,
  });
}

const stationsOut = Object.entries(STATION_NAMES).map(([code, name]) => ({
  code,
  name,
  nodeId: CODE_TO_NODE[code] || null,
}));

const out = {
  version: '1.0.0',
  generatedAt: new Date().toISOString(),
  source: 'User-provided ER & SER Kolkata Suburban Railway CSV',
  corridorInterpolated: true,
  totalTrains: trains.length,
  stations: stationsOut,
  nodeToCode: Object.fromEntries(
    Object.entries(CODE_TO_NODE)
      .filter(([c]) => c !== 'KGK')
      .map(([c, n]) => [n, c])
  ),
  trains,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(out));
const sizeKb = Math.round(fs.statSync(OUT_PATH).size / 1024);
console.log(`Built ${OUT_PATH} -> ${trains.length} unique trains (${sizeKb} KB), path misses: ${pathMiss}`);

// Quick sanity check on key Kolkata corridors!
const checkPairs = [
  ['SDAH', 'SPR'],
  ['SDAH', 'DDJ'],
  ['SDAH', 'BNXR'],
  ['HWH', 'SRC'],
  ['HWH', 'BLY'],
  ['BLN', 'JDP'],
  ['BLN', 'MJT'],
];
for (const [a, b] of checkPairs) {
  let count = 0;
  for (const tr of trains) {
    const ia = tr.stops.findIndex((s) => s[0] === a);
    const ib = tr.stops.findIndex((s) => s[0] === b);
    if (ia !== -1 && ib !== -1 && ia < ib) count++;
  }
  console.log(`  Trains serving ${a} -> ${b}: ${count}`);
}
