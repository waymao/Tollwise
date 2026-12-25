/** Compact binary columns: variable-length integers, written by the builder and read by the browser. */
export class Writer {
  b = new Uint8Array(1 << 16); n = 0;
  byte(x: number) { if (this.n === this.b.length) { const b = new Uint8Array(this.b.length * 2); b.set(this.b); this.b = b; } this.b[this.n++] = x; }
  u(x: number) { while (x > 127) { this.byte((x & 127) | 128); x = Math.floor(x / 128); } this.byte(x); }
  s(x: number) { this.u(x < 0 ? -x * 2 - 1 : x * 2); }
  text(t: string) { const e = new TextEncoder().encode(t); this.u(e.length); for (const x of e) this.byte(x); }
  bytes(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.byte(a[i]); }
  done() { return this.b.slice(0, this.n); }
}
export class Reader {
  n = 0; b: Uint8Array;
  constructor(b: Uint8Array) { this.b = b; }
  byte() { return this.b[this.n++]; }
  u() { let x = this.b[this.n++]; if (x < 128) return x; x &= 127; let m = 128; for (;;) { const c = this.b[this.n++]; x += (c & 127) * m; if (c < 128) return x; m *= 128; } }
  s() { const x = this.u(); return x & 1 ? -(x + 1) / 2 : x / 2; }
  text() { const k = this.u(), t = new TextDecoder().decode(this.b.subarray(this.n, this.n + k)); this.n += k; return t; }
  bytes(k: number) { const a = this.b.subarray(this.n, this.n + k); this.n += k; return a; }
}

/**
 * Roads between junctions. A road is stored once; `dirs` says which way it can be driven (1 = a to b, 2 = b to a).
 * `arm` numbers the roads meeting at a junction, `head` is the compass direction leaving it (0-255), and `mask` lists the arms
 * a driver arriving there may not turn into.
 */
export interface Roads {
  /** coordinate steps per degree: finer for the core, so toll gates are crossed exactly where they are on the ground */ unit: number;
  nodes: number; lat: Int32Array; lon: Int32Array; /** 1 = traffic light, 2 = more than two roads meet, 4 = dead end */ flags: Uint8Array;
  /** local tiles only: junction number in the core network, or -1 */ core: Int32Array; /** local tiles only: network-wide junction number */ gid: Uint32Array;
  count: number; a: Uint32Array; b: Uint32Array; dirs: Uint8Array; tab: Uint32Array; tba: Uint32Array; len: Uint32Array; kind: Uint8Array;
  arms: Uint8Array; headA: Uint8Array; headB: Uint8Array; maskA: Uint8Array; maskB: Uint8Array;
  name: Uint32Array; signAB: Uint32Array; signBA: Uint32Array; /** what trucks may do, two bits each: small truck a to b, small b to a, large a to b, large b to a. 0 = open, 1 = local deliveries only, 2 = closed */ truck: Uint8Array; /** byte offset of each shape */ shape: Uint32Array; blob: Uint8Array;
  names: string[]; signs: string[]; /** turn bans that span three roads: [middle road * 2 + reversed, arm arrived by, arm left by] */ bans: Uint32Array;
}
/** kind = road class (0-7) + 8 ramp or turn lane + 16 roundabout + 32 service road + 64 shape kept at full precision */
export const RAMP = 8, ROUND = 16, SERVICE = 32, FINE = 64;
/** Version of the road files. */
export const FORMAT = 2;
/** Shape steps are a metre or so, except on toll links, where it matters exactly where a gate is crossed. */
export const stepOf = (unit: number, kind: number) => (unit === 1e5 || kind & FINE ? 1 : unit / 1e5);

export function readRoads(r: Reader, local: boolean): Roads {
  const nodes = r.u(), own = local ? r.u() : nodes, base = local ? r.u() : 0, lat = new Int32Array(nodes), lon = new Int32Array(nodes), core = new Int32Array(local ? nodes : 0).fill(-1), gid = new Uint32Array(local ? nodes : 0);
  let x = 0; for (let i = 0; i < nodes; i++) lat[i] = x += r.s(); x = 0; for (let i = 0; i < nodes; i++) lon[i] = x += r.s();
  const flags = r.bytes(nodes).slice();
  if (local) { x = 0; for (let i = 0; i < nodes; i++) if (flags[i] & 128) core[i] = x += r.s(); for (let i = 0; i < own; i++) gid[i] = base + i; x = 0; for (let i = own; i < nodes; i++) gid[i] = x += r.s(); }
  const count = r.u(), U = () => new Uint32Array(count), B = () => r.bytes(count).slice(), a = U(), b = U(), tab = U(), tba = U(), len = U(), name = U(), signAB = U(), signBA = U(), shape = new Uint32Array(count + 1);
  x = 0; for (let i = 0; i < count; i++) a[i] = x += r.u(); for (let i = 0; i < count; i++) b[i] = a[i] + r.s();
  const dirs = B(), truck = B(), kind = B(), arms = B(), headA = B(), headB = B(), maskA = B(), maskB = B();
  for (let i = 0; i < count; i++) tab[i] = r.u(); for (let i = 0; i < count; i++) tba[i] = tab[i] + r.s(); for (let i = 0; i < count; i++) len[i] = r.u(); for (let i = 0; i < count; i++) name[i] = r.u();
  let k = r.u(); x = 0; for (let i = 0; i < k; i++) { x += r.u(); const s = r.u(); if (x & 1) signBA[x >> 1] = s; else signAB[x >> 1] = s; }
  for (let i = 0; i < count; i++) shape[i + 1] = shape[i] + r.u();
  const blob = r.bytes(shape[count]).slice(), names = Array.from({ length: r.u() }, () => r.text()), signs = Array.from({ length: r.u() }, () => r.text());
  k = r.u(); const bans = new Uint32Array(k * 3); for (let i = 0; i < k * 3; i++) bans[i] = r.u();
  return { unit: local ? 1e5 : 1e6, nodes, lat, lon, flags, core, gid, count, a, b, dirs, truck, tab, tba, len, kind, arms, headA, headB, maskA, maskB, name, signAB, signBA, shape, blob, names, signs, bans };
}
export function writeRoads(w: Writer, g: Roads, own?: number, base?: number) {
  const local = own !== undefined; w.u(g.nodes); if (local) { w.u(own); w.u(base!); }
  let x = 0; for (let i = 0; i < g.nodes; i++) { w.s(g.lat[i] - x); x = g.lat[i]; } x = 0; for (let i = 0; i < g.nodes; i++) { w.s(g.lon[i] - x); x = g.lon[i]; }
  for (let i = 0; i < g.nodes; i++) w.byte(g.flags[i] | (local && g.core[i] >= 0 ? 128 : 0));
  if (local) { x = 0; for (let i = 0; i < g.nodes; i++) if (g.core[i] >= 0) { w.s(g.core[i] - x); x = g.core[i]; } x = 0; for (let i = own; i < g.nodes; i++) { w.s(g.gid[i] - x); x = g.gid[i]; } }
  const n = g.count; w.u(n); x = 0; for (let i = 0; i < n; i++) { w.u(g.a[i] - x); x = g.a[i]; } for (let i = 0; i < n; i++) w.s(g.b[i] - g.a[i]);
  for (const c of [g.dirs, g.truck, g.kind, g.arms, g.headA, g.headB, g.maskA, g.maskB]) w.bytes(c);
  for (let i = 0; i < n; i++) w.u(g.tab[i]); for (let i = 0; i < n; i++) w.s(g.tba[i] - g.tab[i]); for (let i = 0; i < n; i++) w.u(g.len[i]); for (let i = 0; i < n; i++) w.u(g.name[i]);
  const s: [number, number][] = []; for (let i = 0; i < n; i++) { if (g.signAB[i]) s.push([i * 2, g.signAB[i]]); if (g.signBA[i]) s.push([i * 2 + 1, g.signBA[i]]); }
  w.u(s.length); x = 0; for (const [k, v] of s) { w.u(k - x); w.u(v); x = k; }
  for (let i = 0; i < n; i++) w.u(g.shape[i + 1] - g.shape[i]); w.bytes(g.blob); w.u(g.names.length); g.names.forEach(t => w.text(t)); w.u(g.signs.length); g.signs.forEach(t => w.text(t));
  w.u(g.bans.length / 3); for (const v of g.bans) w.u(v);
}
/** Points between the two ends of a road, as steps from its first junction. */
export function shapeOf(g: Roads, i: number, back = false): [number, number][] {
  const r = new Reader(g.blob); r.n = g.shape[i]; const k = stepOf(g.unit, g.kind[i]); let y = g.lat[g.a[i]], x = g.lon[g.a[i]]; const out: [number, number][] = [[y / g.unit, x / g.unit]];
  while (r.n < g.shape[i + 1]) { y += r.s() * k; x += r.s() * k; out.push([y / g.unit, x / g.unit]); }
  out.push([g.lat[g.b[i]] / g.unit, g.lon[g.b[i]] / g.unit]); return back ? out.reverse() : out;
}
