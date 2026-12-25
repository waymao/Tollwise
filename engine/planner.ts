import { night, peak, step, wall, type Wall } from '../shared/clock.ts';
import { CORRIDORS, crossings, flat, heading, isNone, isTolled, njTurnpike, NY_POINT, pointInZone, POINTS, tripPrice, TUNNEL, UNKNOWN_CENTS, zoneEntry, type Hit, type Link as Stretch } from '../shared/tolls.ts';
import type { LatLon, Tag, TollOptions } from '../shared/types.ts';
import { Reader } from './codec.ts';
import { INF, type Net } from './net.ts';

/** One directed road that crosses one or more toll gates. */
export interface TollLink { road: number; time: number; metres: number; shape: LatLon[]; hits: Hit[]; zone: { at: number; pos: LatLon } | null; points: string[]; trip: { cid: string; from: string; to: string; ids: string[] } | null; plaza: string | null; tunnel: string | null }
/** A run along one toll road, from the link where it starts to the link where it ends. */
interface Trip { end: number; cid: string; a: string; b: string; nodes: string[]; ids: string[]; time: number; path: number[]; key: number }
/** `time` in tenths of a second */
export interface Plan { links: number[]; cents: number; time: number }
export interface Reach { /** drive time from the start to each toll link */ to: Int32Array; /** drive time from each toll link to the finish */ from: Int32Array; direct: number }

export class Planner {
  links: TollLink[]; M: Int32Array; n: number; private trips: Trip[][]; private keys: { cid: string; a: string; b: string; nodes: string[]; ids: string[] }[] = []; private priced = new Map<string, Float64Array>();
  constructor(net: Net, matrix: Uint8Array) {
    const r = new Reader(matrix), n = this.n = r.u(), M = this.M = new Int32Array(n * n); if (n !== net.links.length) throw new Error('Road files do not belong together');
    for (let i = 0; i < n * n; i++) M[i] = r.s() + (i >= n ? M[i - n] : 0); for (let i = 0; i < n * n; i++) M[i] = M[i] ? (M[i] - 1) * 5 : INF;
    this.links = Array.from(net.links, (road): TollLink => {
      const shape = net.shape(road), time = net.time[road], cum = [0]; for (let i = 1; i < shape.length; i++) cum.push(cum[i - 1] + Math.hypot((shape[i][0] - shape[i - 1][0]) * 1.32, shape[i][1] - shape[i - 1][1]));
      const times = cum.map(c => c / (cum.at(-1) || 1) * time / 10), hits = crossings(shape, times).filter(isTolled), into = !pointInZone(shape[0]) && pointInZone(shape.at(-1)!), k = shape.length >> 1;
      const parts = hits.flatMap(h => { const [cid, id] = h.gate.split(':'), l = CORRIDORS[cid]?.links.find(x => `${x.a}-${x.b}` === id); return l ? [{ cid, id, l, h }] : []; });
      return { road, time, metres: net.metres(road >> 1), shape, hits, zone: zoneEntry(shape, times) ?? (into ? { at: times[k], pos: shape[k] } : null), points: hits.map(h => h.gate).filter(g => POINTS[g] && POINTS[g].agency !== 'marker'), trip: parts.length ? { cid: parts[0].cid, from: heading(parts[0].cid, parts[0].l, parts[0].h)[0], to: heading(parts[0].cid, parts.at(-1)!.l, parts.at(-1)!.h)[1], ids: parts.map(p => p.id) } : null, plaza: hits.find(h => h.gate.startsWith('njplaza:'))?.gate.slice(8) ?? null, tunnel: hits.map(h => h.gate).find(g => TUNNEL[g]) ?? null };
    });
    this.orient(); this.trips = this.links.map((_, i) => this.follow(i));
  }
  /** On a sharp curve a gate can be crossed "backwards"; the neighbouring stretches of the same road settle which way it runs. */
  private orient() {
    const { links, M, n } = this, near = (t: number, node: string, after: boolean) => { let m = INF; links.forEach((l, i) => { if (i !== t && l.trip?.cid === links[t].trip!.cid && l.trip.ids[0] !== links[t].trip!.ids[0] && l.trip.ids.some(x => x.split('-').includes(node))) m = Math.min(m, after ? M[t * n + i] : M[i * n + t]); }); return Math.min(m, 36000); };
    for (let t = 0; t < n; t++) { const p = links[t].trip; if (!p || p.ids.length > 1) continue; const keep = near(t, p.to, true) + near(t, p.from, false), swap = near(t, p.from, true) + near(t, p.to, false); if (swap < keep * .6) [p.from, p.to] = [p.to, p.from]; }
  }
  private follow(s: number): Trip[] {
    const { links, M, n } = this, L = links[s], me = L.trip; if (!me && !L.plaza) return [];
    const out: Trip[] = [], best = new Map<number, { time: number; prev: number }>(), done = new Set<number>(), cid = me?.cid ?? 'njtp', PLAZA = 4200, at15 = (x: string) => x === '15E' || x === '15W';
    if (me) best.set(s, { time: L.time, prev: -1 });
    else links.forEach((l, h) => { const m = M[s * n + h]; if (l.trip?.cid === cid && at15(l.trip.from) && m < PLAZA) best.set(h, { time: L.time + m + l.time, prev: -1 }); });
    for (;;) {
      let t = -1, low = Infinity; for (const [k, v] of best) if (!done.has(k) && v.time < low) low = v.time, t = k; if (t < 0) break; done.add(t); const T = links[t].trip!;
      for (let h = 0; h < n; h++) { const H = links[h].trip, m = M[t * n + h]; if (!H || H.cid !== cid || H.from !== T.to || H.ids[0] === T.ids.at(-1) || m >= INF || done.has(h)) continue; const c = low + m + links[h].time, o = best.get(h); if (!o || c < o.time) best.set(h, { time: c, prev: t }); }
    }
    for (const [t, v] of best) {
      const path: number[] = []; for (let x = t; x >= 0; x = best.get(x)!.prev) path.unshift(x); const ids = path.flatMap(x => links[x].trip!.ids), first = links[path[0]].trip!, nodes = [first.from]; for (const id of ids) { const [a, b] = id.split('-'); nodes.push(nodes.at(-1) === a ? b : a); }
      const a = !me && L.plaza ? L.plaza : first.from, b = links[t].trip!.to, all = me ? path : [s, ...path], add = (end: number, b: string, time: number, path: number[]) => out.push({ end, cid, a, b, nodes, ids, time, path, key: this.keyOf(cid, a, b, nodes, ids) });
      add(t, b, v.time, all); if (cid === 'njtp' && at15(b)) links.forEach((l, h) => { const m = M[t * n + h]; if (l.plaza && m < PLAZA) add(h, l.plaza, v.time + m + l.time, [...all, h]); });
    }
    if (!me) out.push({ end: s, cid, a: '', b: '', nodes: [], ids: [], time: L.time, path: [s], key: -1 });
    return out;
  }
  private index = new Map<string, number>();
  private keyOf(cid: string, a: string, b: string, nodes: string[], ids: string[]) { const k = `${cid}|${a}|${b}|${cid === 'njtp' && ids.length === 1 ? ids[0] : ''}`; let i = this.index.get(k); if (i === undefined) { i = this.keys.length; this.index.set(k, i); this.keys.push({ cid, a, b, nodes, ids }); } return i; }
  /** What every toll-road trip costs with this E-ZPass on this date, entering at or off peak. */
  private table(tag: Tag, w: Wall): Float64Array {
    const p = tag.issuer === 'NJ' && !peak.njta(w), k = `${tag.issuer}|${tag.truck ?? 0}|${w.date}|${p}`, hit = this.priced.get(k); if (hit) return hit;
    const t = Float64Array.from(this.keys, x => { const v = tripPrice(x.cid, x.a, x.b, x.nodes, x.ids, tag, w); return v.cls === 'Not included' ? UNKNOWN_CENTS : v.cents; });
    if (this.priced.size > 40) this.priced.clear(); this.priced.set(k, t); return t;
  }

  /** Prices by minute after departure, worked out as they are needed and shared by every minute of the same price period. */
  clock(departMs: number, tag: Tag, opt: TollOptions) {
    interface Period { trips: Float64Array; point: (g: string) => number; zone: (tunnel: string | null) => number }
    const at: Period[] = [], periods = new Map<string, Period>();
    const period = (w: Wall): Period => {
      const seen = new Map<string, number>(), crz = opt.crzPaidToday && !tag.truck ? null : flat.crz(tag, w);
      const price = (g: string) => { const a = POINTS[g].agency; return a === 'mta' ? flat.mta(g, tag, w).cents : a === 'panynj' ? flat.panynj(tag, w).cents : a === 'nysta' ? flat.thruway(NY_POINT[g], tag, w).cents : a === 'gsp' ? flat.gsp(POINTS[g].mp!, tag, w).cents : a === 'njta' ? njTurnpike(g === 'nj.6a' ? '6A' : '19W', g === 'nj.6a' ? '6A' : '19W', tag, w)!.cents : a === 'other' ? UNKNOWN_CENTS : flat.simple(a as 'nysba', tag, w).cents; };
      return { trips: this.table(tag, w), point: g => { let v = seen.get(g); if (v === undefined) seen.set(g, v = price(g)); return v; }, zone: t => (crz ? crz.cents - (crz.peak && t && !isNone(tag) ? crz.credit[TUNNEL[t]] : 0) : 0) };
    };
    return (time: number) => { const m = Math.floor(time / 600); if (at[m]) return at[m]; const w = wall(departMs + m * 60000), k = `${w.date}${peak.njta(w)}${peak.panynj(w)}${peak.crz(w)}${tag.truck ? `${night(w)}${step.cuomo(w)}${step.spring(w)}` : ''}`; let p = periods.get(k); if (!p) periods.set(k, p = period(w)); return at[m] = p; };
  }
  /** Least time from the start of each link to the finish, tolls ignored: no real drive can beat it, so it prunes the search. */
  bounds(reach: Reach): Float64Array {
    const { n, links, M } = this, low = Float64Array.from(links, (l, i) => (reach.from[i] < INF ? l.time + reach.from[i] : Infinity)), done = new Uint8Array(n);
    for (;;) { let h = -1, d = Infinity; for (let i = 0; i < n; i++) if (!done[i] && low[i] < d) d = low[i], h = i; if (h < 0) return low; done[h] = 1; for (let t = 0; t < n; t++) { const m = M[t * n + h]; if (m < INF && !done[t]) { const c = links[t].time + m + d; if (c < low[t]) low[t] = c; } } }
  }
  /**
   * Cheapest combination of tolls and time when an hour is worth `vot` dollars, exact for these prices and drive times, followed by
   * the best drive through each other last toll that comes within `slack` cents of it.
   */
  best(reach: Reach, low: Float64Array, vot: number, clock: ReturnType<Planner['clock']>, slack = 0, banned?: Uint8Array): Plan[] {
    // Labels: 0..2n-1 = about to enter link k (second half: zone already paid); 2n..4n-1 = just left link k. Prices rise along the way.
    const { n, links, M, trips } = this, per = vot * 100 / 36000, V = this.V, W = this.W, from = this.F, via = this.T, done = this.D; V.fill(Infinity); done.fill(0);
    const heapK: number[] = [], heapV: number[] = [];
    const push = (k: number, v: number) => { let i = heapK.length; heapK.push(k); heapV.push(v); while (i) { const p = (i - 1) >> 1; if (heapV[p] <= v) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; } heapK[i] = k; heapV[i] = v; };
    const pop = () => { const k = heapK[0], lk = heapK.pop()!, lv = heapV.pop()!, m = heapK.length; if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && heapV[c + 1] < heapV[c]) c++; if (heapV[c] >= lv) break; heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c; } heapK[i] = lk; heapV[i] = lv; } return k; };
    const ends: { x: number; v: number; t: number }[] = []; let end = Infinity; const finish = (x: number, v: number, t: number) => { ends.push({ x, v, t }); end = Math.min(end, v + slack + 1e-6); };
    if (reach.direct < INF) finish(-1, reach.direct * per, reach.direct);
    const enter = (h: number, z: number, t: number, base: number, cost: number, prev: number) => {
      const H = links[h], T = t < 0 ? null : links[t], m = t < 0 ? reach.to[h] : M[t * n + h]; if (m >= INF || banned?.[h]) return; const c = cost + m; let v = base + m * per; if (v + low[h] * per >= end) return;
      if (T && H.trip) { if (T.trip && T.trip.cid === H.trip.cid && T.trip.to === H.trip.from && T.trip.ids.at(-1) !== H.trip.ids[0]) return; if (T.plaza && H.trip.cid === 'njtp' && (H.trip.from === '15E' || H.trip.from === '15W') && m < 4200) return; }
      const k = clock(c);
      for (const g of H.points) { if (g.startsWith('mta.rfk') && T?.points.some(x => x.startsWith('mta.rfk')) && m < 18000 || g === 'nj.19w' && T?.trip?.ids.at(-1) === '16W-18W' && T.trip.to === '18W' && m < 12000) continue; v += k.point(g); }
      if (H.zone && !z) { v += k.zone(H.tunnel ?? (m < 4200 ? T?.tunnel ?? null : null)); z = 1; }
      const x = z * n + h, b = low[h] * per; if (v < V[x] && v + b < end) { V[x] = v; W[x] = c; from[x] = prev; push(x, v + b); }
    };
    for (let h = 0; h < n; h++) enter(h, 0, -1, 0, 0, -1);
    while (heapK.length) {
      const x = pop(); if (done[x]) continue; done[x] = 1; const v = V[x], c = W[x];
      if (x < 2 * n) {
        const z = x >= n ? 1 : 0, s = x - z * n, leave = (t: number, time: number, toll: number, k: number) => { const y = 2 * n + z * n + t, u = v + time * per + toll, b = (low[t] - links[t].time) * per; if (u < V[y] && u + b < end) { V[y] = u; W[y] = c + time; from[y] = x; via[y] = k; push(y, u + b); } };
        if (!trips[s].length) leave(s, links[s].time, 0, -1); else { const p = clock(c).trips; trips[s].forEach((t, k) => { if (!banned || !t.path.some(q => banned[q])) leave(t.end, t.time, t.key < 0 ? 0 : p[t.key], k); }); }
      } else {
        const z = x >= 3 * n ? 1 : 0, t = x - 2 * n - z * n, f = reach.from[t]; if (f < INF && v + f * per < end) finish(x, v + f * per, c + f);
        for (let h = 0; h < n; h++) enter(h, z, t, v, c, x);
      }
    }
    return ends.filter(e => e.v <= end).sort((a, b) => a.v - b.v).map(({ x: last, v, t }) => {
      const path: number[] = []; for (let x = last; x >= 0; x = from[x]) if (x >= 2 * n) { const s = from[x] % n, k = via[x]; path.unshift(...(k < 0 ? [s] : trips[s][k].path)); }
      return { links: path, cents: Math.round(v - t * per), time: t };
    });
  }
  private V = new Float64Array(0); private W = new Float64Array(0); private F = new Int32Array(0); private T = new Int32Array(0); private D = new Uint8Array(0);
  ready() { if (this.V.length !== this.n * 4) { const k = this.n * 4; this.V = new Float64Array(k); this.W = new Float64Array(k); this.F = new Int32Array(k); this.T = new Int32Array(k); this.D = new Uint8Array(k); } return this; }
  get tripCount() { return this.trips.reduce((s, t) => s + t.length, 0); }
}
