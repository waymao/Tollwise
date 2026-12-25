// Reads the drivable roads out of a Valhalla tile set (format 3.9) into flat arrays.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LIMITS } from '../../shared/vehicles.ts';

export const shared = {
  f64: (n: number) => new Float64Array(new SharedArrayBuffer(n * 8)), f32: (n: number) => new Float32Array(new SharedArrayBuffer(n * 4)),
  u32: (n: number) => new Uint32Array(new SharedArrayBuffer(n * 4)), i32: (n: number) => new Int32Array(new SharedArrayBuffer(n * 4)),
  u16: (n: number) => new Uint16Array(new SharedArrayBuffer(n * 2)), u8: (n: number) => new Uint8Array(new SharedArrayBuffer(n)),
};
/** One entry per directed edge. `arm` is the edge's slot (0-7) among the roads meeting at a node; `mask` lists the slots a driver may not turn into. */
export interface Graph {
  n: number; e: number;
  lat: Float64Array; lon: Float64Array; signal: Uint8Array; roads: Uint8Array; level: Uint8Array;
  from: Uint32Array; to: Uint32Array; len: Uint32Array; speed: Uint8Array; /** posted limit in km/h, 0 when unknown */ limit: Uint8Array; cls: Uint8Array; use: Uint8Array; round: Uint8Array;
  headS: Uint8Array; headE: Uint8Array; armS: Uint8Array; armE: Uint8Array; mask: Uint8Array;
  /** what a small truck (bits 0-1) and a large one (bits 2-3) may do: 0 = open, 1 = local deliveries only, 2 = closed */ truck: Uint8Array;
  /** where to find the edge's name and shape */ tile: Uint16Array; info: Uint32Array; fwd: Uint8Array; sign: Uint32Array;
  /** forbidden sequences of edges, as [from, ...via, to] */ banned: number[][];
}
const files = (d: string): string[] => readdirSync(d).sort().flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.gph') ? [p] : []; });
const KEEP = new Set([0, 1, 2, 9, 10, 11, 12]);   // road, ramp, turn channel, cul-de-sac, living street, service road, cycle street

export class Tile {
  b: Buffer; key: number; level: number; nodes: number; edges: number; n0: number; t0: number; e0: number; s0: number; r0: number; signs: number; infoAt: number; textAt: number; crf: number; crr: number; lon: number; lat: number;
  constructor(path: string) {
    const b = this.b = readFileSync(path), lo = b.readUInt32LE(0), hi = b.readUInt32LE(4); this.key = lo & 0x1ffffff; this.level = lo & 7; void hi;
    const c = b.readBigUInt64LE(40); this.nodes = Number(c & 0x1fffffn); this.edges = Number((c >> 21n) & 0x1fffffn);
    const tr = b.readUInt32LE(48) & 0x3fffff, dep = Number((b.readBigUInt64LE(56) >> 23n) & 0xffffffn); if (dep || hi >>> 31) throw new Error('Unexpected transit or extended tile');
    this.signs = Number((b.readBigUInt64LE(64) >> 24n) & 0xffffffn); const ar = b.readUInt32LE(72) & 0xffffff;
    this.n0 = 272; this.t0 = this.n0 + this.nodes * 32; this.e0 = this.t0 + tr * 8; this.r0 = this.e0 + this.edges * 48; this.s0 = this.r0 + ar * 16;
    this.crf = b.readUInt32LE(96); this.crr = b.readUInt32LE(100); this.infoAt = b.readUInt32LE(104); this.textAt = b.readUInt32LE(108);
    this.lon = b.readFloatLE(8); this.lat = b.readFloatLE(12);
  }
  text(o: number): string { const s = this.textAt + o; return this.b.toString('utf8', s, this.b.indexOf(0, s)); }
  /** street names and route numbers, most prominent first */
  names(info: number): { text: string; ref: boolean }[] {
    const o = this.infoAt + info, k = this.b.readUInt32LE(o + 8) & 15, out: { text: string; ref: boolean }[] = [];
    for (let i = 0; i < k; i++) { const w = this.b.readUInt32LE(o + 12 + i * 4); if (!((w >>> 29) & 1)) out.push({ text: this.text(w & 0xffffff), ref: !!((w >>> 28) & 1) }); }
    return out;
  }
  /** [lat, lon, lat, lon, ...] in millionths of a degree, in the direction the edge was stored */
  shape(info: number): number[] {
    const o = this.infoAt + info, w = this.b.readUInt32LE(o + 8), out: number[] = []; let p = o + 12 + (w & 15) * 4, a = 0, c = 0; const end = p + ((w >>> 4) & 0xffff);
    const next = () => { let r = 0, s = 0, x: number; do { x = this.b[p++]; r |= (x & 127) << s; s += 7; } while (x & 128); return (r >>> 1) ^ -(r & 1); };
    while (p < end) { a += next(); c += next(); out.push(a, c); }
    return out;
  }
  /** exit number, the road it leads to, and the places it points toward */
  signOf(edge: number): { exit: string[]; onto: string[]; toward: string[] } {
    let lo = 0, hi = this.signs; const at = (i: number) => this.b.readUInt32LE(this.s0 + i * 8) & 0x3fffff, out = { exit: [] as string[], onto: [] as string[], toward: [] as string[] };
    while (lo < hi) { const m = (lo + hi) >> 1; if (at(m) < edge) lo = m + 1; else hi = m; }
    for (; lo < this.signs && at(lo) === edge; lo++) {
      const w = this.b.readUInt32LE(this.s0 + lo * 8), t = (w >>> 22) & 255; if (w >>> 31) continue; const s = this.text(this.b.readUInt32LE(this.s0 + lo * 8 + 4));
      if (t === 0) out.exit.push(s); else if (t === 1 || t === 4) out.onto.push(s); else if (t === 2 || t === 5) out.toward.push(s);
    }
    return out;
  }
}

/** Roads trucks may not use whatever the map says: it marks most of each parkway, but not every stretch. */
const PARKWAY = /^(FDR Drive|Franklin D\. Roosevelt East River Drive|(Taconic State|Hutchinson River|Merritt|Wilbur Cross|Sprain Brook|Henry Hudson|Belt|Cross Island|Bronx River|Saw Mill River|Cross County|Northern State|Southern State|Meadowbrook State|Wantagh State|Sagtikos State|Sunken Meadow State|Palisades Interstate) Parkway( (North|South|East|West))?)$/;
/** The Turnpike takes legal 13 ft 6 in trucks end to end; the map has a few miles of it at 13 ft 1 in. */
const TRUCKS_OK = /^Pennsylvania Turnpike( Northeast Extension)?$/;
/** Limits by edge number: [small, large], where 2 = too big and 1 = too big except for deliveries. */
function limits(t: Tile): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>(), b = t.b, sizes = new Map<number, number>();
  for (let o = t.r0; o < t.s0; o += 16) { const w = b.readBigUInt64LE(o), type = Number((w >> 22n) & 63n), v = Number(b.readBigUInt64LE(o + 8)), bit = type === 1 && v === 427 ? 1 : type === 2 && v === 259 ? 2 : 0; if (bit) sizes.set(Number(w & 0x3fffffn), (sizes.get(Number(w & 0x3fffffn)) ?? 0) | bit); }
  for (let o = t.r0; o < t.s0; o += 16) {
    const w = b.readBigUInt64LE(o), edge = Number(w & 0x3fffffn), type = Number((w >> 22n) & 63n), modes = Number((w >> 28n) & 0xfffn), spare = Number((w >> 40n) & 1n), v = Number(b.readBigUInt64LE(o + 8)); if (!(modes & 8)) continue;
    // The map gives the Port Authority bridges and their approaches as 25 tonnes and 10 to an axle, but its Truckers' Guide takes legal five- and six-axle trucks.
    if (type === 4 && v === 2500 || type === 5 && v === 1000) { if (sizes.get(edge) === 3) continue; }
    const has = out.get(edge) ?? [0, 0], over = (k: 1 | 2) => { const L = LIMITS[k], need = [0, L.height, L.width, L.length, L.weight, L.axle, 0, 0, 0, L.axles][type]; return need && v < need ? 2 - spare : 0; };
    out.set(edge, [Math.max(has[0], over(1)), Math.max(has[1], over(2))]);
  }
  return out;
}

export function load(root: string): { g: Graph; tiles: Tile[] } {
  const tiles = files(root).map(p => new Tile(p)), base = new Map<number, number>(), first: number[] = []; let N = 0, E = 0;
  for (const t of tiles) { base.set(t.key, N); first.push(E); N += t.nodes; E += t.edges; }
  const gid = (b: Buffer, o: number) => { const lo = b.readUInt32LE(o), hi = b.readUInt32LE(o + 4), at = base.get(lo & 0x1ffffff); return at === undefined ? -1 : at + ((lo >>> 25) | ((hi & 0x3fff) << 7)); };
  const lat = new Float64Array(N), lon = new Float64Array(N), access = new Uint8Array(N), signal = new Uint8Array(N), roads = new Uint8Array(N), heads = new Uint8Array(N * 8), same = new Uint32Array(N);
  let i = 0;
  for (const t of tiles) {
    const b = t.b;
    for (let k = 0, o = t.n0; k < t.nodes; k++, o += 32, i++) {
      const lo = b.readUInt32LE(o), hi = b.readUInt32LE(o + 4);   // lat 22 + 4 bits, lon 22 + 4 bits, access 12
      lat[i] = t.lat + (lo & 0x3fffff) * 1e-6 + ((lo >>> 22) & 15) * 1e-7; lon[i] = t.lon + (((lo >>> 26) | ((hi & 0xffff) << 6)) >>> 0) * 1e-6 + ((hi >>> 16) & 15) * 1e-7;
      access[i] = (hi >>> 20) & 1; const h2 = b.readUInt32LE(o + 12); signal[i] = (h2 >>> 29) & 1;
      const w2 = b.readBigUInt64LE(o + 16), ti = Number(w2 & 0x1fffffn), tc = Number((w2 >> 21n) & 7n); roads[i] = Number((w2 >> 40n) & 7n) + 1;
      for (let h = 0; h < 8; h++) heads[i * 8 + h] = b[o + 24 + h];
      same[i] = i; for (let x = 0; x < tc; x++) { const m = gid(b, t.t0 + (ti + x) * 8); if (m >= 0 && m < same[i]) same[i] = m; }
    }
  }
  // Directed edges a car may use. Destination-only roads (private drives, gated communities) are left out.
  const edgeId = new Int32Array(E).fill(-1), list = { from: [] as number[], to: [] as number[] }; void list;
  const pick = new Uint8Array(E); let count = 0, at = 0;
  for (const t of tiles) for (let k = 0, o = t.e0; k < t.edges; k++, o += 48, at++) {
    const b = t.b, hi3 = b.readUInt32LE(o + 20), use = (hi3 >>> 8) & 63, hi2 = b.readUInt32LE(o + 12), hi6 = b.readUInt32LE(o + 44);
    if ((hi6 >>> 28) & 1 || !(b[o + 24] & 1) || !KEEP.has(use) || (hi2 >>> 30) & 1 || ((hi3 >>> 25) & 7) === 7) continue;
    pick[at] = 1; edgeId[at] = count++;
  }
  const g: Graph = { n: N, e: count, lat: shared.f64(N), lon: shared.f64(N), signal: shared.u8(N), roads: shared.u8(N), level: shared.u8(N), from: shared.u32(count), to: shared.u32(count), len: shared.u32(count), speed: shared.u8(count), limit: shared.u8(count), cls: shared.u8(count), use: shared.u8(count), round: shared.u8(count), truck: shared.u8(count), headS: shared.u8(count), headE: shared.u8(count), armS: shared.u8(count), armE: shared.u8(count), mask: shared.u8(count), tile: shared.u16(count), info: shared.u32(count), fwd: shared.u8(count), sign: shared.u32(count), banned: [] };
  g.lat.set(lat); g.lon.set(lon); g.signal.set(signal); g.roads.set(roads); at = 0; const ok = new Uint8Array(count);
  tiles.forEach((t, ti) => {
    const lim = limits(t), b = t.b, nb = base.get(t.key)!, owner = new Uint32Array(t.edges);
    for (let k = 0, o = t.n0; k < t.nodes; k++, o += 32) { const w = b.readUInt32LE(o + 8), s = w & 0x1fffff, c = (w >>> 21) & 127; owner.fill(nb + k, s, s + c); }
    for (let k = 0, o = t.e0; k < t.edges; k++, o += 48, at++) {
      if (!pick[at]) continue; const id = edgeId[at], u = owner[k], v = gid(b, o); if (v < 0 || !access[u] || !access[v]) continue; ok[id] = 1;
      const hi1 = b.readUInt32LE(o + 4), lo2 = b.readUInt32LE(o + 8), lo3 = b.readUInt32LE(o + 16), hi3 = b.readUInt32LE(o + 20), hi4 = b.readUInt32LE(o + 28), hi5 = b.readUInt32LE(o + 36), hi6 = b.readUInt32LE(o + 44);
      g.from[id] = same[u]; g.to[id] = same[v]; g.mask[id] = (hi1 >>> 14) & 255; g.fwd[id] = (hi1 >>> 29) & 1; g.info[id] = lo2 & 0x1ffffff; g.tile[id] = ti;
      const posted = b.readUInt8(t.infoAt + g.info[id] + 6); g.limit[id] = posted < 200 ? posted : 0;
      g.speed[id] = Math.max(5, Math.min(140, lo3 & 255)); g.use[id] = (hi3 >>> 8) & 63; g.cls[id] = (hi3 >>> 22) & 7; g.round[id] = (hi3 >>> 29) & 1; g.len[id] = hi5 & 0xffffff;
      const s = hi6 & 127, e = (hi6 >>> 7) & 127; g.armS[id] = Math.min(7, s); g.armE[id] = Math.min(7, e); g.headS[id] = heads[u * 8 + Math.min(7, s)]; g.headE[id] = heads[v * 8 + Math.min(7, e)];
      // Small streets signed against trucks still allow deliveries; on bigger roads and bridges a ban is a ban.
      const small = g.cls[id] >= 5 && !((hi4 >>> 18) & 1), banned = !(b[o + 24] & 8), n = g.cls[id] <= 1 ? t.names(g.info[id]).map(x => x.text) : [], size = !n.some(x => TRUCKS_OK.test(x)) && lim.get(k) || [0, 0]; let rule = banned ? (small ? 1 : 2) : (hi4 >>> 28) & 1;
      if (g.use[id] === 0 && (n.some(x => PARKWAY.test(x)) || g.lat[g.from[id]] > 40.283 && n.includes('Garden State Parkway'))) rule = 2;
      g.truck[id] = Math.max(rule, size[0]) | Math.max(rule, size[1]) << 2;
      g.sign[id] = (hi4 >>> 15) & 1 ? k + 1 : 0;
    }
  });
  // Turn bans that run through one or more connecting roads
  const eg = (b: Buffer, o: number) => { const lo = b.readUInt32LE(o), hi = b.readUInt32LE(o + 4), t = byKey.get(lo & 0x1ffffff); return t === undefined ? -1 : edgeId[first[t] + ((lo >>> 25) | ((hi & 0x3fff) << 7))] ?? -1; };
  const byKey = new Map(tiles.map((t, k) => [t.key, k])), known = new Set<string>();
  for (const t of tiles) for (let o = t.crf; o < t.crr;) {
    const b = t.b, w = b.readBigUInt64LE(o + 16), modes = Number((w >> 4n) & 0xfffn), via = Number((w >> 16n) & 31n), timed = (b.readUInt32LE(o + 4) >>> 14) & 1, type = Number(w & 15n);
    const seq = [eg(b, o), ...Array.from({ length: via }, (_, k) => eg(b, o + 24 + k * 8)), eg(b, o + 8)]; o += 24 + via * 8;
    if (modes & 1 && !timed && type < 10 && seq.every(x => x >= 0)) { const k = seq.join(); if (!known.has(k)) { known.add(k); g.banned.push(seq); } }
  }
  for (let e = 0; e < count; e++) if (!ok[e]) g.len[e] = 0xffffffff;
  return { g, tiles };
}
