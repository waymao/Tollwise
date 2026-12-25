import type { LatLon } from '../shared/types.ts';
import type { Vehicle } from '../shared/vehicles.ts';
import { FORMAT, RAMP, Reader, readRoads, SERVICE, shapeOf, type Roads } from './codec.ts';
import { SIGNAL, TURN } from './turns.ts';

/** Searching prefers simple, bigger roads a little: quiet streets count extra and turns count one and a half times. */
const FACTOR = [1, 1, 1, 1, 1, 1.08, 1.15, 1.4], TURN_COST = TURN.map(t => t * 1.5), INF = 0x3fffffff;
/** Trucks keep off streets signed for local deliveries unless there is no other way, and are taken to top out at 60 mph. */
const LOCAL = 4, TRUCK_PACE = 10 / 26.8;
const VALID = 1 << 30, BAN = 1 << 31, BUCKETS = 1 << 16;
export interface Snap { road: number; /** 0 at the road's first end, 1 at its other end */ at: number; pos: LatLon; metres: number }
/** Shortest drives from one start (or to one end). `cost` is in tenths of a second, by directed road; unreached = INF. */
export interface Sweep { cost: Int32Array; prev: Int32Array; back: boolean }
export { INF };

/**
 * The road network: the core (all bigger roads in five states) plus whichever local tiles are loaded. A directed road is
 * numbered road * 2, or road * 2 + 1 when driven from its second end. Toll links are left out of every search: the toll planner
 * joins toll-free legs together itself.
 */
export class Net {
  layers: { r: Roads; at: number }[] = []; roads = 0; nodes = 0; coreNodes: number; coreRoads: number; links: Uint32Array; vehicle: Vehicle = 0;
  /** millionths of a degree */ lat: Int32Array; lon: Int32Array; flag: Uint8Array;
  dst: Int32Array; time: Int32Array; cost: Int32Array; /** out heading 8 | in heading 8 | out arm 3 | in arm 3 | banned arms 8 */ turn: Int32Array; /** direction open and toll-free */ open: Uint8Array; ban: Uint8Array;
  private at: Uint32Array; private list: Uint32Array; private head: Int32Array; private next: Int32Array; private bans = new Set<number>(); private touched: number[] = [];
  private bucket = new Int32Array(BUCKETS); private slotState = new Int32Array(1 << 20); private slotNext = new Int32Array(1 << 20);
  private capRoads: number; private capNodes: number;

  constructor(core: Uint8Array, roomRoads = 260000, roomNodes = 200000) {
    const r = new Reader(core); if (r.u() !== FORMAT) throw new Error('Unknown road data format'); const g = readRoads(r, false), k = r.u(); this.links = new Uint32Array(k); let x = 0; for (let i = 0; i < k; i++) this.links[i] = x += r.u();
    const R = this.capRoads = g.count + roomRoads, N = this.capNodes = g.nodes + roomNodes;
    this.coreNodes = g.nodes; this.coreRoads = g.count; this.lat = new Int32Array(N); this.lon = new Int32Array(N); this.flag = new Uint8Array(N); this.lat.set(g.lat); this.lon.set(g.lon); this.flag.set(g.flags);
    this.dst = new Int32Array(R * 2); this.time = new Int32Array(R * 2); this.cost = new Int32Array(R * 2); this.turn = new Int32Array(R * 2); this.open = new Uint8Array(R * 2); this.ban = new Uint8Array(R * 2);
    this.head = new Int32Array(N).fill(-1); this.next = new Int32Array(R * 2); this.nodes = g.nodes; this.put(g, i => i, false);
    for (const l of this.links) this.open[l] = 0;
    this.at = new Uint32Array(g.nodes + 1); for (let i = 0; i < g.count; i++) { this.at[g.a[i] + 1]++; this.at[g.b[i] + 1]++; } for (let i = 0; i < g.nodes; i++) this.at[i + 1] += this.at[i];
    this.list = new Uint32Array(g.count * 2); const p = this.at.slice(); for (let i = 0; i < g.count; i++) { this.list[p[g.a[i]]++] = i * 2; this.list[p[g.b[i]]++] = i * 2 + 1; }
  }
  private put(g: Roads, node: (i: number) => number, chain: boolean) {
    const at = this.roads; if (at + g.count > this.capRoads) throw new Error('Too many local roads loaded'); this.layers.push({ r: g, at });
    for (let i = 0; i < g.count; i++) {
      const s = (at + i) * 2, a = node(g.a[i]), b = node(g.b[i]), ar = g.arms[i] & 7, br = (g.arms[i] >> 4) & 7;
      this.dst[s] = b; this.dst[s + 1] = a;
      this.turn[s] = g.headA[i] | g.headB[i] << 8 | ar << 16 | br << 19 | g.maskB[i] << 22; this.turn[s + 1] = g.headB[i] | g.headA[i] << 8 | br << 16 | ar << 19 | g.maskA[i] << 22;
      this.ban[s] = this.ban[s + 1] = 0;
      if (chain) { this.next[s] = this.head[a]; this.head[a] = s; this.next[s + 1] = this.head[b]; this.head[b] = s + 1; this.touched.push(a, b); }
    }
    for (let k = 0; k < g.bans.length; k += 3) { const s = at * 2 + g.bans[k]; this.ban[s] = 1; this.bans.add(s * 64 + g.bans[k + 1] * 8 + g.bans[k + 2]); }
    this.roads += g.count; this.pace(g, at);
  }
  /** Drive times, and which roads are open, for the current vehicle. */
  private pace(g: Roads, at: number) {
    const v = this.vehicle; for (let i = 0; i < g.count; i++) for (const d of [0, 1]) {
      const s = (at + i) * 2 + d, t = d ? g.tba[i] : g.tab[i], rule = v ? (g.truck[i] >> (v - 1) * 4 + d * 2) & 3 : 0;
      this.time[s] = v ? Math.max(t, Math.round(g.len[i] * TRUCK_PACE)) : t; this.cost[s] = Math.round(this.time[s] * FACTOR[g.kind[i] & 7] * (g.kind[i] & SERVICE ? 1.3 : 1) * (rule === 1 ? LOCAL : 1)); this.open[s] = rule === 2 ? 0 : (g.dirs[i] >> d) & 1;
    }
  }
  /** Switch between a car and a truck. Local tiles must be loaded again afterwards. */
  setVehicle(v: Vehicle) { if (v === this.vehicle) return; this.vehicle = v; this.setLocal([]); this.pace(this.layers[0].r, 0); for (const l of this.links) this.open[l] = 0; }
  /** Whether the current vehicle is banned from this directed road. */
  shut(s: number) { const v = this.vehicle; if (!v) return false; const l = this.layerOf(s >> 1); return ((l.r.truck[(s >> 1) - l.at] >> (v - 1) * 4 + (s & 1) * 2) & 3) === 2; }
  /** Replace the loaded local tiles. */
  setLocal(tiles: Roads[]) {
    for (const u of this.touched) this.head[u] = -1; this.touched = []; this.layers.length = 1; this.roads = this.coreRoads; this.nodes = this.coreNodes;
    for (const b of this.bans) if (Math.floor(b / 64) >= this.coreRoads * 2) this.bans.delete(b);
    const seen = new Map<number, number>();
    for (const g of tiles) {
      const id = new Int32Array(g.nodes);
      for (let i = 0; i < g.nodes; i++) {
        let n = g.core[i]; if (n < 0) { const k = seen.get(g.gid[i]); if (k !== undefined) n = k; else { n = this.nodes++; if (n >= this.capNodes) throw new Error('Too many local roads loaded'); seen.set(g.gid[i], n); this.lat[n] = g.lat[i] * 10; this.lon[n] = g.lon[i] * 10; this.flag[n] = g.flags[i] & 7; } } id[i] = n;
      }
      this.put(g, i => id[i], true);
    }
  }
  /** Every directed road that starts at this junction, open or not. */
  leaving(u: number, f: (s: number) => void) { if (u < this.coreNodes) for (let i = this.at[u]; i < this.at[u + 1]; i++) f(this.list[i]); for (let s = this.head[u]; s >= 0; s = this.next[s]) f(s); }
  /** Tenths of a second to turn from road s into road t, or -1 when that turn is not allowed. */
  turnTime(s: number, t: number, table: ArrayLike<number> = TURN): number {
    const p = this.turn[s], q = this.turn[t], out = (q >> 16) & 7, v = this.dst[s], f = this.flag[v];
    if (((p >> 19) & 7) === out && !(f & 4) || (p >> 22) & (1 << out) || (p >>> 22) & (1 << out)) return -1;
    return (f & 2 || ((p >> 19) & 7) === out ? table[(p & 0xff00) | (q & 255)] : 0) + (f & 1 ? SIGNAL : 0);
  }
  turnCost(s: number, t: number) { return this.turnTime(s, t, TURN_COST); }

  /**
   * Dijkstra over directed roads with a bucket queue. Forward, `cost[s]` is the cost to reach the far end of s; backward, the cost
   * from the near end of s to the finish. `from` lists starting roads and their costs. Stops past `limit`, or once the first road
   * in `goal` is settled and any other could only be reached a full turn later.
   */
  sweep(from: [number, number][], back: boolean, limit = INF, goal?: Set<number>, into?: Sweep): Sweep {
    const S = this.roads * 2, cost = into ? into.cost : new Int32Array(this.capRoads * 2), prev = into ? into.prev : new Int32Array(this.capRoads * 2); cost.fill(INF, 0, S);
    const { bucket, dst, turn, open, ban, bans, at, list, head, next, flag, coreNodes } = this, w = this.cost, M = BUCKETS - 1; let { slotState, slotNext } = this; bucket.fill(-1);
    let slots = 0, live = 0;
    const push = (s: number, d: number) => {
      if (slots === slotState.length) { const a = new Int32Array(slots * 2), b = new Int32Array(slots * 2); a.set(slotState); b.set(slotNext); this.slotState = slotState = a; this.slotNext = slotNext = b; }
      slotState[slots] = s; slotNext[slots] = bucket[d & M]; bucket[d & M] = slots++; live++;
    };
    const done = new Uint8Array(S); let first = INF; for (const [s, d] of from) if (d < cost[s]) { cost[s] = d; prev[s] = -1; push(s, d); if (d < first) first = d; }
    for (let d = first; live > 0 && d <= limit; d++) {
      for (let q = bucket[d & M]; q >= 0; q = bucket[d & M]) {
        bucket[d & M] = slotNext[q]; live--; const s = slotState[q]; if (done[s] || cost[s] !== d) continue; done[s] = 1; if (goal?.has(s)) limit = Math.min(limit, d + 450);
        const p = turn[s], v = back ? dst[s ^ 1] : dst[s], f = flag[v], isBan = ban[s] && prev[s] >= 0, light = f & 1 ? SIGNAL : 0, core = v < coreNodes; let i = core ? at[v] : 0; const end = core ? at[v + 1] : 0; let x = head[v];
        while (i < end || x >= 0) {
          let t: number; if (i < end) t = list[i++]; else { t = x; x = next[x]; }
          let c: number;
          if (back) {   // t leaves v, so the road arriving at v is its reverse
            t ^= 1; if (!open[t] || done[t]) continue; const r = turn[t], out = (p >> 16) & 7, same = ((r >> 19) & 7) === out;
            if (same && !(f & 4) || (r >>> 22) & (1 << out) || isBan && bans.has(s * 64 + ((r >> 19) & 7) * 8 + ((turn[prev[s]] >> 16) & 7))) continue;
            c = d + w[t] + light + (f & 2 || same ? TURN_COST[(r & 0xff00) | (p & 255)] : 0);
          } else {
            if (!open[t] || done[t]) continue; const r = turn[t], out = (r >> 16) & 7, same = ((p >> 19) & 7) === out;
            if (same && !(f & 4) || (p >>> 22) & (1 << out) || isBan && bans.has(s * 64 + ((turn[prev[s]] >> 19) & 7) * 8 + out)) continue;
            c = d + w[t] + light + (f & 2 || same ? TURN_COST[(p & 0xff00) | (r & 255)] : 0);
          }
          if (c < cost[t]) { cost[t] = c; prev[t] = s; push(t, c); }
        }
      }
    }
    return { cost, prev, back };
  }
  /** The road from which a forward sweep best turns into directed road `l`, or -1. */
  arrival(l: number, w: Sweep): number {
    let best = -1, low = INF; this.leaving(this.dst[l ^ 1], t => { const s = t ^ 1; if (!this.open[s] || w.cost[s] >= low) return; const c = this.turnCost(s, l); if (c >= 0 && w.cost[s] + c < low) low = w.cost[s] + c, best = s; }); return best;
  }
  /** The road to take after `l` on the way to the finish of a backward sweep. */
  departure(l: number, w: Sweep): number {
    let best = -1, low = INF; this.leaving(this.dst[l], t => { if (!this.open[t] || w.cost[t] >= low) return; const c = this.turnCost(l, t); if (c >= 0 && w.cost[t] + c < low) low = w.cost[t] + c, best = t; }); return best;
  }
  /** True drive time (tenths of a second) of the sweep's path through road s, without the search's preferences. `memo` starts at -1. */
  timeOf(s: number, w: Sweep, start: Map<number, number>, memo: Int32Array): number {
    const chain: number[] = []; let x = s; while (memo[x] < 0 && w.prev[x] >= 0) { chain.push(x); x = w.prev[x]; } if (memo[x] < 0) memo[x] = start.get(x) ?? this.time[x];
    let t = memo[x]; for (let i = chain.length - 1; i >= 0; i--) { const y = chain[i]; t += this.time[y] + Math.max(0, w.back ? this.turnTime(y, x) : this.turnTime(x, y)); memo[y] = t; x = y; } return t;
  }
  /** Open to cars in this direction, tolled or not. */
  drivable(s: number) { if (this.open[s]) return true; const l = this.layerOf(s >> 1); return !!(l.r.dirs[(s >> 1) - l.at] & (s & 1 ? 2 : 1)); }
  layerOf(road: number) { let i = this.layers.length - 1; while (this.layers[i].at > road) i--; return this.layers[i]; }
  shape(s: number): LatLon[] { const l = this.layerOf(s >> 1); return shapeOf(l.r, (s >> 1) - l.at, !!(s & 1)); }
  metres(road: number) { const l = this.layerOf(road); return l.r.len[road - l.at]; }
  kind(road: number) { const l = this.layerOf(road); return l.r.kind[road - l.at]; }
  name(road: number) { const l = this.layerOf(road); return l.r.names[l.r.name[road - l.at]]; }
  sign(s: number) { const l = this.layerOf(s >> 1), i = (s >> 1) - l.at; return l.r.signs[(s & 1 ? l.r.signBA : l.r.signAB)[i]]; }
  /** Closest local road to a point. Highways and ramps are only used when nothing else is near. */
  snap(p: LatLon): Snap | null {
    const kx = Math.cos(p[0] * Math.PI / 180) * 1.1132, ky = 1.1054, y0 = p[0] * 1e5, x0 = p[1] * 1e5; let best: Snap | null = null, low = Infinity;
    for (const { r, at } of this.layers.slice(1)) for (let i = 0; i < r.count; i++) {
      if (this.vehicle && !this.open[(at + i) * 2] && !this.open[(at + i) * 2 + 1]) continue; const a = r.a[i], b = r.b[i], reach = r.len[i] / 2 + 3000; if (Math.hypot(((r.lat[a] + r.lat[b]) / 2 - y0) * ky, ((r.lon[a] + r.lon[b]) / 2 - x0) * kx) > reach) continue;
      const pen = r.kind[i] & RAMP || (r.kind[i] & 7) === 0 ? 600 : (r.kind[i] & 7) === 1 ? 60 : r.kind[i] & SERVICE ? 15 : 0; if (pen >= low) continue;
      const pts = shapeOf(r, i); let run = 0, hit = -1, d = low - pen, pos: LatLon = p;
      for (let k = 0; k + 1 < pts.length; k++) {
        const y = pts[k][0] * 1e5, x = pts[k][1] * 1e5, dy = (pts[k + 1][0] * 1e5 - y) * ky, dx = (pts[k + 1][1] * 1e5 - x) * kx, L = Math.hypot(dx, dy), t = L ? Math.max(0, Math.min(1, ((x0 - x) * kx * dx + (y0 - y) * ky * dy) / (L * L))) : 0, m = Math.hypot((x0 - x) * kx - t * dx, (y0 - y) * ky - t * dy);
        if (m < d) { d = m; hit = run + t * L; pos = [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t]; } run += L;
      }
      if (hit >= 0) { low = d + pen; best = { road: at + i, at: run ? Math.min(1, hit / run) : 0, pos, metres: d }; }
    }
    return best;
  }
}
