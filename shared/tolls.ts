import network from '../data/network.json' with { type: 'json' };
import rates from '../data/rates.json' with { type: 'json' };
import zone from '../data/zone.json' with { type: 'json' };
import { holiday, night, peak, step, wall, type Wall } from './clock.ts';
import { LIMITS, vehicleOf } from './vehicles.ts';
import type { AgencyId, LatLon, Receipt, Tag, TollItem, TollOptions, Truck } from './types.ts';

type Gate = [number, number, number, number];
interface PointDef { agency: string; label: string; gate: Gate; heading?: number; undivided?: number; mp?: string }
export interface Link { a: string; b: string; gate: Gate }
interface Corridor { agency: AgencyId; name: string; nodes: Record<string, [string, number, number]>; links: Link[] }
const POINTS = network.points as unknown as Record<string, PointDef>;
const CORRIDORS = network.corridors as unknown as Record<string, Corridor>;
const R = rates as any;
/** Truck rates are a separate file, so people driving cars never download them. */
let T: any = null;
export const setTruckRates = (x: unknown) => { T = x; };

/** The version of a schedule in force on a New York date. */
export function inForce<T extends { frm: string }>(versions: T[], date: string): T & { estimated?: boolean } {
  let v = versions[0]; for (const x of versions) if (x.frm <= date) v = x; return v;
}

// ---------------------------------------------------------------- rate classes by E-ZPass issuer
export const isNone = (t: Tag) => t.issuer === 'NONE';
/** New York Customer Service Center tags: the only ones that get MTA and Thruway E-ZPass rates. */
const nycsc = (t: Tag) => t.issuer === 'NY';
const nyOrNj = (t: Tag) => t.issuer === 'NY' || t.issuer === 'NJ';

/** The rates one agency charges this vehicle on this date. */
function sched(key: string, t: Tag, w: Wall): any {
  if (!t.truck) return inForce(R[key], w.date); if (!T) throw new Error('Truck rates are not loaded');
  const v = inForce(T[key], w.date) as any; return v.estimated ? { ...v.cls[t.truck], estimated: true } : v.cls[t.truck];
}
export const truckRatesReady = () => T !== null;
export interface Price { cents: number; cls: string; estimated?: boolean }
export const flat = {
  mta(id: string, t: Tag, w: Wall): Price {
    const v = sched('mta', t, w), g = id === 'mta.henryhudson' ? v.henryhudson : id === 'mta.crossbay' || id === 'mta.marine' ? v.rockaway : v.major;
    if (nycsc(t)) return t.mounted ? { cents: g.ez, cls: 'NY E-ZPass' } : { cents: g.mid, cls: 'Mid-tier (tag not read)' };
    return { cents: g.mail, cls: isNone(t) ? 'Tolls by Mail' : 'Tolls by Mail rate (non-NY tag)' };
  },
  panynj(t: Tag, w: Wall): Price {
    const v = sched('panynj', t, w);
    if (nyOrNj(t)) { if (!t.mounted) return { cents: v.mid, cls: 'Mid-tier (tag not read)' }; if (t.truck && night(w)) return { cents: v.night, cls: `${t.issuer} E-ZPass, overnight` }; const p = peak.panynj(w); return { cents: p ? v.peak : v.off, cls: `${t.issuer} E-ZPass, ${p ? 'peak' : 'off-peak'}` }; }
    return { cents: v.mail, cls: isNone(t) ? 'Tolls by Mail' : 'Tolls by Mail rate (non-NY/NJ tag)' };
  },
  thruway(key: 'yonkers' | 'newrochelle' | 'harriman' | 'grandisland' | 'cuomo' | 'spring', t: Tag, w: Wall): Price {
    const v = sched('nysta', t, w); if (key === 'spring' && !t.truck) return { cents: 0, cls: 'Trucks only' };
    if (nycsc(t) && t.truck && (key === 'cuomo' || key === 'spring')) { const k = step[key](w); return { cents: v.ny[key][k], cls: `NY E-ZPass, ${k === 4 ? 'peak' : k ? 'near peak' : 'off-peak'}` }; }
    return nycsc(t) ? { cents: v.ny[key], cls: 'NY E-ZPass' } : { cents: v.other[key], cls: isNone(t) ? 'Tolls by Mail' : 'Non-NY E-ZPass rate' };
  },
  crz(t: Tag, w: Wall): Price & { peak: boolean; credit: Record<string, number> } {
    const v = sched('crz', t, w), p = peak.crz(w), g = isNone(t) ? v.mail : v.ez;
    return { cents: p ? g.peak : g.off, cls: `${isNone(t) ? 'Tolls by Mail' : 'E-ZPass'}, ${p ? 'peak' : 'overnight'}${t.truck ? `, ${t.truck < 4 ? 'small' : 'large'} truck` : ''}`, peak: p, credit: v.credit };
  },
  gsp(mp: string, t: Tag, w: Wall): Price { const v = sched('gsp', t, w); return { cents: (isNone(t) ? v.cash : v.ez)[mp], cls: isNone(t) ? 'Cash' : 'E-ZPass', estimated: v.estimated }; },
  simple(a: 'nysba' | 'drjtbc' | 'drpa', t: Tag, w: Wall): Price { const v = sched(a, t, w); return { cents: isNone(t) ? v.mail : v.ez, cls: isNone(t) ? (a === 'nysba' ? 'Tolls by Mail' : 'Toll by Plate') : 'E-ZPass' }; },
};
/** NJ Turnpike entry -> exit. Peak is decided by the time of entry. */
export function njTurnpike(a: string, b: string, t: Tag, w: Wall): Price | null {
  const v = sched('njta', t, w), off = t.issuer === 'NJ' && !peak.njta(w), k = isNone(t) ? 'cash' : off ? 'off' : 'ez';
  const cents = v[k][a]?.[b]; if (cents === undefined) return null;
  return { cents, cls: isNone(t) ? 'Cash' : t.issuer === 'NJ' ? `NJ E-ZPass, ${off ? 'off-peak' : 'peak'}` : 'E-ZPass (no off-peak discount)', estimated: v.estimated };
}
/** PA Turnpike mainline / Northeast Extension entry -> exit. Stretches with no toll return 0. */
export function paTurnpike(a: string, b: string, t: Tag, w: Wall): Price {
  const m = sched('ptc', t, w)[isNone(t) ? 'plate' : 'ez'], twin = (x: string) => (x === '333' ? '20' : x);
  const cents = m[a]?.[b] ?? m[twin(a)]?.[b] ?? m[a]?.[twin(b)] ?? 0;
  return { cents, cls: isNone(t) ? 'Toll By Plate' : 'E-ZPass' };
}
const PA_LINK: Record<string, Record<string, string>> = {
  pa43: { '4-8': 'M05', '18-22': 'M19', '34-36': 'M35', '48-54': 'M52', '54-57': 'M55' }, pa66: { '4-6': 'G05' },
  pa376: { '17-20': 'B18', '29-31': 'B30' }, pa576: { '2-4': 'S03', '6-8': 'S07', '11-16': 'S14' },
};
/** Ramp tolls: charged when a trip starts or ends at the node on that side of the interchange. */
const PA_RAMP: Record<string, [string, string, string][]> = {
  pa43: [['4', '2-4', 'M04'], ['15', '8-15', 'M15'], ['18', '15-18', 'M18'], ['22', '22-26', 'M22'], ['26', '26-28', 'M26'], ['39', '36-39', 'M39'], ['44', '39-44', 'M44'], ['48', '44-48', 'M48']],
  pa66: [['4', '1-4', 'G04'], ['6', '6-8', 'G06'], ['8', '8-9', 'G08'], ['9', '9-12', 'G09']],
  pa376: [['17', '15-17', 'B17'], ['20', '20-26', 'B20'], ['29', '26-29', 'B29']], pa576: [],
};
export function paExtension(road: string, nodes: string[], links: string[], t: Tag, w: Wall): Price {
  const p = sched('ptc', t, w).pts[isNone(t) ? 'plate' : 'ez']; let cents = 0;
  for (const l of links) if (PA_LINK[road][l]) cents += p[PA_LINK[road][l]];
  for (const [n, l, id] of PA_RAMP[road]) { if (nodes[0] === n && links[0] === l) cents += p[id]; if (nodes.at(-1) === n && links.at(-1) === l) cents += p[id]; }
  return { cents, cls: isNone(t) ? 'Toll By Plate' : 'E-ZPass' };
}
const FIXED_LINK = new Set(['23-24', '24-25', '25-25A', '34A-35', '35-36', '44-45', '45-46', '46-47']);
/** Thruway: distance matrices between fixed-price gantries, for the nodes a trip passes in order. */
export function thruway(nodes: string[], links: string[], t: Tag, w: Wall): Price {
  const v = sched('nysta', t, w)[nycsc(t) ? 'ny' : 'other'], cls = nycsc(t) ? 'NY E-ZPass' : isNone(t) ? 'Tolls by Mail' : 'Non-NY E-ZPass rate';
  if (links.length === 1 && links[0] === '15-16') return { cents: v.harriman, cls };
  let cents = 0, i = 0;
  const first = nodes[0], last = nodes.at(-1)!;
  while (i < links.length) {
    if (FIXED_LINK.has(links[i])) {
      const free = (first === '25A' || last === '25A') && (links[i] === '24-25' || links[i] === '25-25A');
      if (!free) cents += v.fixed[links[i]]; i++; continue;
    }
    const block = v.blocks.find((b: Record<string, number>) => inBlock(b, nodes[i]) && inBlock(b, nodes[i + 1]));
    let j = i; while (j + 1 < links.length && !FIXED_LINK.has(links[j + 1]) && inBlock(block, nodes[j + 2])) j++;
    const a = nodes[i], b = nodes[j + 1]; cents += block?.[`${a}|${b}`] ?? block?.[`${b}|${a}`] ?? 0; i = j + 1;
  }
  if (first === '25A' && links[0] === '25A-26' || last === '25A' && links.at(-1) === '25A-26') cents -= v.blocks[1]['25A|26'];
  return { cents: Math.max(0, cents), cls };
}
const inBlock = (b: Record<string, number> | undefined, n: string) => n === '21A' || !!b && Object.keys(b).some(k => k.startsWith(n + '|') || k.endsWith('|' + n));

// ---------------------------------------------------------------- geometry
const KY = 110540, kx = (lat: number) => 111320 * Math.cos(lat * Math.PI / 180);
export interface Hit { gate: string; at: number; pos: LatLon; hx: number; hy: number }
const CELL = 0.02, grid = new Map<string, { id: string; g: Gate }[]>();
const put = (id: string, g: Gate) => { for (const k of new Set([[g[0], g[1]], [g[2], g[3]], [(g[0] + g[2]) / 2, (g[1] + g[3]) / 2]].map(([a, b]) => `${Math.floor(a / CELL)},${Math.floor(b / CELL)}`))) (grid.get(k) ?? grid.set(k, []).get(k)!).push({ id, g }); };
for (const [id, p] of Object.entries(POINTS)) put(id, p.gate);
for (const [c, d] of Object.entries(CORRIDORS)) for (const l of d.links) put(`${c}:${l.a}-${l.b}`, l.gate);

export function crossings(shape: LatLon[], times: number[]): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i + 1 < shape.length; i++) {
    const [p, q] = [shape[i], shape[i + 1]], seen = new Set<string>();
    for (let a = Math.floor(Math.min(p[0], q[0]) / CELL); a <= Math.floor(Math.max(p[0], q[0]) / CELL); a++)
      for (let b = Math.floor(Math.min(p[1], q[1]) / CELL); b <= Math.floor(Math.max(p[1], q[1]) / CELL); b++)
        for (const { id, g } of grid.get(`${a},${b}`) ?? []) {
          if (seen.has(id)) continue; seen.add(id);
          const rx = q[1] - p[1], ry = q[0] - p[0], sx = g[3] - g[1], sy = g[2] - g[0], den = rx * sy - ry * sx; if (!den) continue;
          const ox = g[1] - p[1], oy = g[0] - p[0], t = (ox * sy - oy * sx) / den, u = (ox * ry - oy * rx) / den;
          if (t < 0 || t >= 1 || u < 0 || u > 1) continue;
          const pos: LatLon = [p[0] + ry * t, p[1] + rx * t];
          out.push({ gate: id, at: times[i] + (times[i + 1] - times[i]) * t, pos, hx: rx * kx(p[0]), hy: ry * KY });
        }
  }
  return out.sort((a, b) => a.at - b.at);
}
/** True when driving across this gate, in this direction, matters to some toll. */
export const isTolled = (h: Hit) => { const d = POINTS[h.gate]?.heading; return d === undefined || h.hx * Math.sin(d * Math.PI / 180) + h.hy * Math.cos(d * Math.PI / 180) > 0; };
/** Whether a box could touch a toll gate or the congestion zone. */
export function tollCells(s: number, w: number, n: number, e: number): boolean {
  if (n > BOX[0] && s < BOX[1] && e > BOX[2] && w < BOX[3]) return true;
  for (let a = Math.floor(s / CELL); a <= Math.floor(n / CELL); a++) for (let b = Math.floor(w / CELL); b <= Math.floor(e / CELL); b++) if (grid.has(`${a},${b}`)) return true;
  return false;
}
function inside(p: LatLon, ring: number[][]): boolean {
  let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [d, e] = ring[j]; if ((a > p[0]) !== (d > p[0]) && p[1] < (e - b) * (p[0] - a) / (d - a) + b) c = !c; } return c;
}
const BOX = [40.698, 40.776, -74.021, -73.955];
const inZone = (p: LatLon) => p[0] > BOX[0] && p[0] < BOX[1] && p[1] > BOX[2] && p[1] < BOX[3] && (zone.rings as number[][][]).some(r => inside(p, r));
export const pointInZone = inZone;
/** First time the route drives into the zone from outside (starting inside is free). Ignores clips under 40 m. */
export function zoneEntry(shape: LatLon[], times: number[]): { at: number; pos: LatLon } | null {
  let wasOut = !inZone(shape[0]), run = 0, start: { at: number; pos: LatLon } | null = null;
  for (let i = 0; i + 1 < shape.length; i++) {
    const [p, q] = [shape[i], shape[i + 1]], len = Math.hypot((q[0] - p[0]) * KY, (q[1] - p[1]) * kx(p[0]));
    if (Math.max(p[0], q[0]) < BOX[0] || Math.min(p[0], q[0]) > BOX[1] || Math.max(p[1], q[1]) < BOX[2] || Math.min(p[1], q[1]) > BOX[3]) { wasOut = true; run = 0; start = null; continue; }
    const n = Math.max(1, Math.ceil(len / 12));
    for (let k = 0; k < n; k++) {
      const f = (k + .5) / n, m: LatLon = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      if (!inZone(m)) { wasOut = true; run = 0; start = null; continue; }
      if (!wasOut) continue;
      start ??= { at: times[i] + (times[i + 1] - times[i]) * f, pos: m }; run += len / n;
      if (run >= 40) return start;
    }
  }
  return null;
}

// ---------------------------------------------------------------- receipt
/** Which way a drive passes a stretch of toll road: from interchange, to interchange. */
export function heading(cid: string, l: Link, h: Hit): [string, string] { const c = CORRIDORS[cid], A = c.nodes[l.a], B = c.nodes[l.b]; return (B[2] - A[2]) * kx(A[1]) * h.hx + (B[1] - A[1]) * KY * h.hy > 0 ? [l.a, l.b] : [l.b, l.a]; }
const short = (label: string) => label.split(' · ').pop()!;
export const TUNNEL: Record<string, string> = { 'pa.lincoln': 'lincoln', 'pa.holland': 'holland', 'mta.qmt': 'qmt', 'mta.carey': 'carey' };
export const NY_POINT: Record<string, 'cuomo' | 'yonkers' | 'newrochelle' | 'grandisland' | 'spring'> = { 'ny.spring': 'spring', 'ny.cuomo': 'cuomo', 'ny.yonkers': 'yonkers', 'ny.newrochelle': 'newrochelle', 'ny.sgi': 'grandisland', 'ny.ngi': 'grandisland' };

/** Where a drive meets each toll; the same for any departure time or E-ZPass. */
export interface Meets { hits: Hit[]; zone: { at: number; pos: LatLon } | null }
export const meetsOf = (shape: LatLon[], times: number[]): Meets => ({ hits: crossings(shape, times), zone: zoneEntry(shape, times) });
/** An unpriced toll must not make a route look free, so it is ranked as if it cost this much. */
export const UNKNOWN_CENTS = 500;
/** Toll for one trip on a toll road, from interchange a to b, passing `links` in order. */
export function tripPrice(cid: string, a: string, b: string, nodes: string[], links: string[], tag: Tag, t: Wall): Price {
  if (cid === 'njtp') return (links.length === 1 && links[0] === '16E-18E' ? njTurnpike('17', '17', tag, t) : njTurnpike(a, b, tag, t)) ?? { cents: 0, cls: 'Not included' };
  return cid === 'patp' ? paTurnpike(a, b, tag, t) : cid === 'nyst' ? thruway(nodes, links, tag, t) : paExtension(cid, nodes, links, tag, t);
}
export function priceRoute({ hits, zone: z }: Meets, departMs: number, tag: Tag, opt: TollOptions = { crzPaidToday: false }): Receipt {
  const items: TollItem[] = [], w = (s: number) => wall(departMs + s * 1000);
  const add = (agency: AgencyId, label: string, detail: string, p: Price, h: { at: number; pos: LatLon }, extra: Partial<TollItem> = {}) =>
    items.push({ agency, label, detail, rateClass: p.cls, cents: p.cents, at: h.at, pos: h.pos, ...(p.estimated ? { estimated: true } : {}), ...extra });
  const toward = (h: Hit, deg?: number) => deg === undefined || h.hx * Math.sin(deg * Math.PI / 180) + h.hy * Math.cos(deg * Math.PI / 180) > 0;

  // Single toll points
  let rfk = -Infinity, nb18w = -Infinity;
  for (const h of hits) {
    if (h.gate.startsWith('njtp:16W-18W') && h.hy > 0) nb18w = h.at;
    const p = POINTS[h.gate]; if (!p || p.agency === 'marker' || !toward(h, p.heading)) continue;
    const t = w(h.at);
    if (p.agency === 'mta') {
      if (h.gate.startsWith('mta.rfk')) { if (h.at - rfk < 1800) { rfk = h.at; continue; } rfk = h.at; add('mta', p.label, 'One toll per crossing', flat.mta(h.gate, tag, t), h); }
      else add('mta', p.label, 'Tolled both ways', flat.mta(h.gate, tag, t), h);
    } else if (p.agency === 'panynj') add('panynj', p.label, 'Tolled into New York only', flat.panynj(tag, t), h);
    else if (p.agency === 'nysta') { const f = flat.thruway(NY_POINT[h.gate], tag, t); if (f.cents) add('nysta', p.label, h.gate === 'ny.spring' ? 'Trucks only, northbound' : 'Fixed toll', f, h); }
    else if (p.agency === 'gsp') add('gsp', p.label, `Garden State Parkway, milepost ${p.mp}`, flat.gsp(p.mp!, tag, t), h);
    else if (p.agency === 'njta') { const id = h.gate === 'nj.6a' ? '6A' : '19W'; if (id === '19W' && h.at - nb18w < 1200) continue; add('njta', p.label, 'Flat ramp toll', njTurnpike(id, id, tag, t)!, h); }
    else if (p.agency === 'other') add('other', p.label, 'Tolled, but this app has no rate for it', { cents: 0, cls: 'Not included' }, h, { unknown: true });
    else add(p.agency as AgencyId, p.label, p.agency === 'nysba' ? 'Tolled eastbound only' : 'Tolled into Pennsylvania only', flat.simple(p.agency as 'nysba', tag, t), h);
  }

  // Corridors: string consecutive links together into entry -> exit trips
  for (const [cid, c] of Object.entries(CORRIDORS)) {
    const mine = hits.filter(h => h.gate.startsWith(cid + ':')); if (!mine.length) continue;
    const link = (h: Hit) => c.links.find(l => `${cid}:${l.a}-${l.b}` === h.gate)!;
    const trips: { nodes: string[]; hits: Hit[] }[] = []; let cur: { nodes: string[]; hits: Hit[] } | null = null;
    for (const h of mine) {
      const l = link(h), last = cur?.hits.at(-1);
      if (cur && last!.gate !== h.gate) {
        const tail = cur.nodes.at(-1)!;
        if (l.a === tail || l.b === tail) { cur.nodes.push(l.a === tail ? l.b : l.a); cur.hits.push(h); continue; }
        // a lone first link may have been oriented the wrong way round on a curve
        if (cur.hits.length === 1 && (l.a === cur.nodes[0] || l.b === cur.nodes[0])) { cur.nodes.reverse(); cur.nodes.push(l.a === cur.nodes[1] ? l.b : l.a); cur.hits.push(h); continue; }
      }
      cur = { nodes: heading(cid, link(h), h), hits: [h] }; trips.push(cur);
    }
    for (const tr of trips) {
      const ids = tr.hits.map(h => h.gate.slice(cid.length + 1)), h0 = tr.hits[0], hN = tr.hits.at(-1)!, t = w(h0.at);
      let [a, b] = [tr.nodes[0], tr.nodes.at(-1)!], p: Price;
      if (cid === 'njtp') {
        const before = hits.filter(h => h.gate.startsWith('njplaza:') && h.at <= h0.at && h0.at - h.at < 420).at(-1), after = hits.find(h => h.gate.startsWith('njplaza:') && h.at >= hN.at && h.at - hN.at < 420);
        if (before && (a === '15E' || a === '15W' )) a = before.gate.slice(8);
        if (after && (b === '15E' || b === '15W')) b = after.gate.slice(8);
      }
      p = tripPrice(cid, a, b, tr.nodes, ids, tag, t);
      if (!p.cents && p.cls !== 'Not included') continue;
      const name = (n: string) => short(c.nodes[n][0]), num = (n: string) => (/^(J|4[03]$)/.test(n) && cid === 'patp' || n === 'J6' ? '' : `Exit ${n} `);
      add(c.agency, c.name, `${num(a)}${name(a)} → ${num(b)}${name(b)}`, p, h0, p.cls === 'Not included' ? { unknown: true } : {});
    }
  }

  // Congestion Relief Zone
  if (z) {
    const p = flat.crz(tag, w(z.at)), via = hits.filter(h => TUNNEL[h.gate] && h.at <= z.at + 30 && z.at - h.at < 420).at(-1);
    if (opt.crzPaidToday && !tag.truck) add('crz', 'Congestion Relief Zone', 'Already paid today (one charge per day)', { cents: 0, cls: 'Once per day' }, z);
    else {
      const credit = p.peak && !isNone(tag) && via ? p.credit[TUNNEL[via.gate]] : 0;
      add('crz', 'Congestion Relief Zone', credit ? `$${(p.cents / 100).toFixed(2)} less $${(credit / 100).toFixed(2)} ${POINTS[via!.gate].label} credit` : tag.truck ? 'Trucks pay each time they enter' : 'Manhattan at or below 60th Street', { ...p, cents: p.cents - credit }, z, credit ? { credit } : {});
    }
  }
  items.sort((a, b) => a.at - b.at);
  return { items, cents: items.reduce((s, i) => s + i.cents, 0), estimated: items.some(i => i.estimated), unknown: items.some(i => i.unknown) };
}

export { CORRIDORS, POINTS };

/** Published toll between two interchanges of one road, without driving it. */
export function quote(cid: string, a: string, b: string, tag: Tag, w: Wall): Price | null {
  if (a === b) return null; if (cid === 'njtp') return [a, b].sort().join() === '16E,18E' ? njTurnpike('17', '17', tag, w) : njTurnpike(a, b, tag, w); if (cid === 'patp') return paTurnpike(a, b, tag, w);
  const c = CORRIDORS[cid], from = new Map<string, { n: string; l: string } | null>([[a, null]]), q = [a];
  const links0: { a: string; b: string }[] = cid === 'nyst' ? [...c.links, { a: '50', b: '55' }] : c.links;   // the Buffalo stretch is free, so it has no gate
  for (const n of q) for (const l of links0) for (const [x, y] of [[l.a, l.b], [l.b, l.a]]) if (x === n && !from.has(y)) { from.set(y, { n, l: `${l.a}-${l.b}` }); q.push(y); }
  if (!from.has(b)) return null; const nodes = [b], links: string[] = [];
  for (let p = from.get(b); p; p = from.get(p.n)) { nodes.unshift(p.n); links.unshift(p.l); }
  return cid === 'nyst' ? thruway(nodes, links, tag, w) : paExtension(cid, nodes, links, tag, w);
}
export interface Notice { kind: 'estimate' | 'proposal' | 'horizon' | 'missing' | 'holiday' | 'truck'; text: string }
/** Honest caveats about the rates behind a set of receipts. */
export function rateNotices(date: string, receipts: Receipt[], trucks?: Truck): Notice[] {
  const has = (f: (i: TollItem) => boolean) => receipts.some(r => r.items.some(f)), out: Notice[] = [];
  if (has(i => !!i.estimated)) out.push({ kind: 'estimate', text: 'NJ Turnpike and Parkway 2027 tolls are estimated: the approved 3% increase applied to 2026 rates. The official table comes out January 1.' });
  if (date >= '2027-03-01' && has(i => i.agency === 'mta')) out.push({ kind: 'proposal', text: 'The MTA has proposed raising bridge and tunnel tolls about 4% in March 2027. It is not adopted, so 2026 rates are shown.' });
  if (date >= '2028-01-01') out.push({ kind: 'horizon', text: 'Most agencies have not published tolls this far ahead. The latest announced rates are shown.' });
  const h = holiday(date), dow = new Date(date + 'T12:00Z').getUTCDay();
  if (h && dow > 0 && dow < 6 && has(i => /peak|overnight/.test(i.rateClass))) out.push({ kind: 'holiday', text: `${h} is priced as a regular weekday. The agencies’ published schedules don’t mention holidays, so peak hours may differ.` });
  if (trucks) out.push({ kind: 'truck', text: `${LIMITS[vehicleOf(trucks) as 1 | 2].text} They avoid parkways and other roads the map marks as closed to trucks. Follow posted signs, New York City truck routes and any permit or cargo rules, which aren’t checked here.` });
  const unknown = [...new Set(receipts.flatMap(r => r.items.filter(i => i.unknown).map(i => i.label)))];
  if (unknown.length) out.push({ kind: 'missing', text: `Not included in totals: ${unknown.join(', ')}. This app has no rate for it.` });
  return out;
}
