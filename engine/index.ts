import { encode } from '../shared/polyline.ts';
import { POINTS, priceRoute, type Meets } from '../shared/tolls.ts';
import type { LatLon, RouteOption, RouteResponse, Tag, TollOptions } from '../shared/types.ts';
import { vehicleOf, type Vehicle } from '../shared/vehicles.ts';
import { FORMAT, Reader, readRoads, type Roads } from './codec.ts';
import { INF, Net, type Snap, type Sweep } from './net.ts';
import { Planner, type Plan, type Reach } from './planner.ts';
import { frontier, nameOf, tellApart, TRUCK_VOT, VOT, weigh, type Offer } from './select.ts';
import { directions, type Leg } from './steps.ts';

/** Fetches one road file, already unpacked. */
export type Load = (file: string) => Promise<Uint8Array>;
export interface Request { from: LatLon; to: LatLon; departMs: number; tag: Tag; opt: TollOptions }
/** A problem worth telling the driver about, in words they can act on. */
export class RouteError extends Error {}
const NEAR_KM = 3;

/**
 * Finds the best mixes of drive time and tolls.
 *
 * 1. Sweep the toll-free network once outward from the start and once inward to the destination.
 * 2. Join those with ready-made drive times between toll points, and solve for each value of time on the slider.
 * 3. Draw, price and describe the drives worth showing.
 */
export class Engine {
  private tiles = new Map<number, Promise<Roads>>(); private grid: number; private known: Set<number>; private legs = new Map<number, number[]>(); private buf: { out: Sweep; into: Sweep; leg: Sweep };
  private last: { key: string; a: Snap; b: Snap; out: Sweep; into: Sweep; reach: Reach; low: Float64Array; direct: number; same: boolean } | null = null;
  net: Net; planner: Planner; private planners = new Map<Vehicle, Planner>(); private load: Load;
  private constructor(load: Load, net: Net, planner: Planner, index: { grid: number; tiles: number[] }) {
    this.load = load; this.net = net; this.planner = planner; this.planners.set(0, planner); this.grid = index.grid; this.known = new Set(index.tiles); const size = net.dst.length, b = (back: boolean): Sweep => ({ cost: new Int32Array(size), prev: new Int32Array(size), back }); this.buf = { out: b(false), into: b(true), leg: b(false) };
  }
  static async open(load: Load): Promise<Engine> {
    const [index, core, links] = await Promise.all(['index.json', 'core.bin', 'links.bin'].map(load)), net = new Net(core);
    return new Engine(load, net, new Planner(net, links).ready(), JSON.parse(new TextDecoder().decode(index)));
  }
  /** Local tiles within a few kilometres of a point. */
  around([lat, lon]: LatLon): number[] {
    const g = this.grid, dy = NEAR_KM / 110.5, dx = NEAR_KM / (111.3 * Math.cos(lat * Math.PI / 180)), out: number[] = [];
    for (let a = Math.floor((lat - dy - 38) * g); a <= Math.floor((lat + dy - 38) * g); a++) for (let b = Math.floor((lon - dx + 81) * g); b <= Math.floor((lon + dx + 81) * g); b++) if (this.known.has(a * 200 + b)) out.push(a * 200 + b);
    return out;
  }
  /** Start fetching the streets around a place before a route is asked for. */
  warm(p: LatLon) { for (const id of this.around(p)) this.tile(id).catch(() => {}); }
  private tile(id: number): Promise<Roads> {
    let t = this.tiles.get(id); if (t) { this.tiles.delete(id); this.tiles.set(id, t); return t; }
    t = this.load(`${id}.bin`).then(b => { const r = new Reader(b); if (r.u() !== FORMAT) throw new Error('Unknown road data format'); return readRoads(r, true); }); t.catch(() => this.tiles.delete(id));
    this.tiles.set(id, t); if (this.tiles.size > 60) this.tiles.delete(this.tiles.keys().next().value!); return t;
  }
  private async reach(from: LatLon, to: LatLon, vehicle: Vehicle) {
    const key = [...from, ...to, vehicle].join(); if (this.last?.key === key) return this.last; const { net } = this, links = this.planners.has(vehicle) ? null : await this.load(`links-${vehicle === 1 ? 'small' : 'large'}.bin`);
    const roads = await Promise.all([...new Set([...this.around(from), ...this.around(to)])].map(id => this.tile(id)));
    // Nothing below waits, so two requests can never mix up each other's streets.
    this.last = null; if (net.vehicle !== vehicle) { this.legs.clear(); net.setVehicle(vehicle); }
    if (links && !this.planners.has(vehicle)) this.planners.set(vehicle, new Planner(net, links).ready()); const planner = this.planner = this.planners.get(vehicle)!;
    net.setLocal(roads); const a = net.snap(from), b = net.snap(to);
    for (const [s, w] of [[a, 'start'], [b, 'destination']] as const) if (!s || s.metres > NEAR_KM * 1000) throw new RouteError(vehicle && s ? `There’s no road open to trucks near your ${w}.` : `There’s no road near your ${w}. This map covers New York, New Jersey, Pennsylvania, Connecticut and Delaware.`);
    const A = a!, B = b!, part = (r: Snap, d: number) => (d ? 1 - r.at : r.at), ends = (r: Snap) => [0, 1].map(d => r.road * 2 + d).filter(s => net.open[s]);
    const share = (r: Snap, s: number, back: boolean) => (back ? part(r, s & 1) : 1 - part(r, s & 1)), begin = (r: Snap, back: boolean) => ends(r).map((s): [number, number] => [s, Math.round(share(r, s, back) * net.cost[s])]), times = (r: Snap, back: boolean) => new Map(ends(r).map(s => [s, Math.round(share(r, s, back) * net.time[s])]));
    const out = net.sweep(begin(A, false), false, INF, undefined, this.buf.out), into = net.sweep(begin(B, true), true, INF, undefined, this.buf.into), tA = times(A, false), tB = times(B, true), mA = new Int32Array(net.roads * 2).fill(-1), mB = mA.slice();
    let direct = INF, last = -1, low = INF; for (const s of ends(B)) if (out.prev[s] >= 0 && out.cost[s] < INF) { const c = out.cost[s] - share(B, s, false) * net.cost[s]; if (c < low) low = c, last = s, direct = net.timeOf(s, out, tA, mA) - Math.round(share(B, s, false) * net.time[s]); }
    let same = false; if (A.road === B.road) for (const s of ends(A)) { const c = (part(B, s & 1) - part(A, s & 1)) * net.cost[s]; if (c >= 0 && c < low) low = c, last = s, same = true, direct = Math.round((part(B, s & 1) - part(A, s & 1)) * net.time[s]); }
    const reach: Reach = { to: planner.M.slice(0, planner.n), from: planner.M.slice(0, planner.n), direct }; net.links.forEach((l, i) => { if (net.shut(l)) { reach.to[i] = reach.from[i] = INF; return; } const p = net.arrival(l, out), q = net.departure(l, into); reach.to[i] = p < 0 ? INF : net.timeOf(p, out, tA, mA) + net.turnTime(p, l); reach.from[i] = q < 0 ? INF : net.timeOf(q, into, tB, mB) + net.turnTime(l, q); });
    return this.last = { key, a: A, b: B, out, into, reach, low: planner.bounds(reach), direct: last, same };
  }

  async route({ from, to, departMs, tag, opt }: Request): Promise<RouteResponse> {
    const t0 = performance.now(), r = await this.reach(from, to, vehicleOf(tag.truck)), { planner } = this, clock = planner.clock(departMs, tag, opt), found = new Map<string, Plan & Offer>(), vots = tag.truck ? TRUCK_VOT : VOT, top = vots.at(-1)!;
    const keep = (p: Plan) => { const k = p.links.join(), old = found.get(k); if (old) return old; const o = { ...p, seconds: p.time / 10, weight: p.cents }; found.set(k, o); return o; }, solve = (vot: number, slack: number, ban?: Uint8Array) => planner.best(r.reach, r.low, vot, clock, slack, ban).map(keep)[0];
    // The exact answer at every slider position, plus the very quickest and very cheapest drives.
    const picks = new Map<Plan & Offer, number>(); for (const v of [.5, 2, ...vots, top * 2, 1000]) { const p = solve(v, v < 5 || v > top ? 0 : 300); if (p && !picks.has(p)) picks.set(p, v); }
    if (!picks.size) throw new RouteError(tag.truck ? 'No route open to trucks was found between these places.' : 'No drivable route found between these places.');
    // Near misses: the best drive that skips each toll the best drives pay, and each agency's tolls altogether.
    const gates = planner.links.map(l => new Set([...l.hits.map(h => h.gate.startsWith('mta.rfk') ? 'mta.rfk' : h.gate), ...l.hits.map(h => h.gate.split(/[.:]/)[0]), ...(l.zone ? ['zone'] : [])]));
    for (const [p, v] of [...picks]) for (const g of new Set(p.links.flatMap(l => [...gates[l]]))) solve(Math.min(top, Math.max(5, v)), 0, Uint8Array.from(gates, s => (s.has(g) ? 1 : 0)));
    const all = [...found.values()], priced = (p: Plan & Offer) => { const d = this.draw(p, r), receipt = priceRoute(d.meets, departMs, tag, opt); return { ...d, receipt, name: nameOf(d.roads, receipt.items), weight: weigh(receipt.items) }; };
    const shown = frontier(frontier(all, 9, vots).map(priced), 7, vots);
    // Without live traffic a minute or two is a toss-up, so also show the best drive over a different crossing for about the same time and toll.
    const crossing = (p: Plan) => [...new Set(p.links.flatMap(l => planner.links[l].points.filter(g => ['mta', 'panynj'].includes(POINTS[g].agency))))].sort().join(), near = (a: Offer, b: Offer) => Math.abs(a.weight - b.weight) <= 25;
    const listed = shown.map(o => ({ over: crossing(found.get(o.id === 'free' ? '' : o.id.replaceAll('-', ','))!), weight: o.weight, seconds: o.seconds }));
    for (const o of [...listed]) {
      const twin = all.filter(p => crossing(p) && near(p, o) && p.seconds >= o.seconds && p.seconds <= o.seconds + Math.min(300, Math.max(120, o.seconds * .05)) && !listed.some(x => x.over === crossing(p) && near(p, x))).sort((a, b) => a.seconds - b.seconds)[0];
      if (twin) { listed.push({ over: crossing(twin), weight: twin.weight, seconds: twin.seconds }); shown.push(priced(twin)); }
    }
    const options: RouteOption[] = tellApart(shown.sort((a, b) => a.seconds - b.seconds).map(({ weight: _, ...o }) => o));
    return { options, ms: Math.round(performance.now() - t0), gap: [r.a.metres, r.b.metres] };
  }
  /** Roads between two toll links, in order. */
  private leg(t: number, h: number): number[] {
    const { net, planner } = this, key = t * planner.n + h, hit = this.legs.get(key); if (hit) return hit; const s = net.links[t], e = net.links[h], path: number[] = [];
    // Usually the next toll follows straight on.
    const direct = net.dst[s] === net.dst[e ^ 1] ? net.turnCost(s, e) : -1, goal = new Set<number>(); net.leaving(net.dst[e ^ 1], x => { if (net.open[x ^ 1]) goal.add(x ^ 1); });
    {
      const from: [number, number][] = []; net.leaving(net.dst[s], x => { if (net.open[x]) { const c = net.turnCost(s, x); if (c >= 0) from.push([x, c + net.cost[x]]); } });
      const w = net.sweep(from, false, direct < 0 ? INF : direct, goal, this.buf.leg), a = net.arrival(e, w); if (direct < 0 || a >= 0 && w.cost[a] + net.turnCost(a, e) < direct) for (let x = a; x >= 0; x = w.prev[x]) path.unshift(x);
    }
    if (path.every(x => x < net.coreRoads * 2)) { if (this.legs.size > 4000) this.legs.clear(); this.legs.set(key, path); } return path;
  }
  private draw(p: Plan & Offer, r: NonNullable<Engine['last']>) {
    const { net, planner } = this, states: { s: number; link: number }[] = [], put = (list: number[]) => list.forEach(s => states.push({ s, link: -1 })), up = (s: number, w: Sweep) => { const o: number[] = []; for (let x = s; x >= 0; x = w.prev[x]) o.push(x); return w.back ? o : o.reverse(); };
    if (!p.links.length) { put(r.same ? [r.direct] : up(r.direct, r.out)); }
    else { put(up(net.arrival(net.links[p.links[0]], r.out), r.out)); p.links.forEach((l, i) => { if (i) put(this.leg(p.links[i - 1], l)); states.push({ s: net.links[l], link: l }); }); put(up(net.departure(net.links[p.links.at(-1)!], r.into), r.into)); }
    const shape: LatLon[] = [], legs: Leg[] = [], meets: Meets = { hits: [], zone: null }, by = new Map<string, number>(); let t = 0, metres = 0; const n = states.length;
    states.forEach(({ s, link }, i) => {
      const f0 = i ? 0 : s & 1 ? 1 - r.a.at : r.a.at, f1 = i < n - 1 ? 1 : s & 1 ? 1 - r.b.at : r.b.at, share = Math.max(0, f1 - f0), turn = i ? Math.max(0, net.turnTime(states[i - 1].s, s)) / 10 : 0, pts = cut(link < 0 ? net.shape(s) : planner.links[link].shape, f0, f1), m = net.metres(s >> 1) * share, sec = net.time[s] / 10 * share;
      if (link >= 0) { const L = planner.links[link], at = t + turn; for (const h of L.hits) meets.hits.push({ ...h, at: at + h.at }); if (L.zone && !meets.zone) meets.zone = { at: at + L.zone.at, pos: L.zone.pos }; }
      legs.push({ s, idx: Math.max(0, shape.length - 1), metres: m, seconds: turn + sec }); for (const q of pts) { const l = shape.at(-1); if (!l || Math.abs(l[0] - q[0]) + Math.abs(l[1] - q[1]) > 2.5e-5 || pts.length === 2 && q === pts[1]) shape.push(q); }
      t += turn + sec; metres += m; const nm = net.name(s >> 1).split('/')[0]; if (nm) by.set(nm, (by.get(nm) ?? 0) + m);
    });
    if (shape.length < 2) shape.push(shape[0]); let W = 180, S = 90, E = -180, N = -90; for (const [y, x] of shape) { W = Math.min(W, x); E = Math.max(E, x); S = Math.min(S, y); N = Math.max(N, y); }
    return { id: p.links.join('-') || 'free', seconds: t, miles: metres / 1609.344, shape: encode(shape), steps: directions(net, legs, shape), bbox: [W, S, E, N] as [number, number, number, number], meets, roads: [...by].sort((a, b) => b[1] - a[1]).map(x => x[0]) };
  }
}
/** The part of a line between two fractions of its length. */
function cut(p: LatLon[], f0: number, f1: number): LatLon[] {
  if (f0 <= 0 && f1 >= 1) return p; const k = Math.cos(p[0][0] * Math.PI / 180), cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], (p[i][1] - p[i - 1][1]) * k)); const L = cum.at(-1)!;
  const at = (f: number): LatLon => { const d = Math.max(0, Math.min(1, f)) * L; let i = 1; while (i < p.length - 1 && cum[i] < d) i++; const g = cum[i] - cum[i - 1] ? (d - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * g, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * g]; };
  return [at(f0), ...p.filter((_, i) => cum[i] > f0 * L && cum[i] < f1 * L), at(f1)];
}
