// Turns a Valhalla tile set into the files the browser routes on: one core network plus a grid of local tiles.
//   node tools/build_roads.ts [tile folder] [output folder]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { FINE, FORMAT, RAMP, ROUND, SERVICE, stepOf, Writer, writeRoads, type Roads } from '../engine/codec.ts';
import { SIGNAL, turnAngle, turnSeconds } from '../engine/turns.ts';
import { crossings, isTolled, tollCells, zoneEntry, pointInZone } from '../shared/tolls.ts';
import type { LatLon } from '../shared/types.ts';
import { findCarriers } from './roads/reach.ts';
import { useLimits } from './roads/speeds.ts';
import { load } from './roads/tiles.ts';

const [src = 'valhalla/tiles/valhalla_tiles', dst = 'web/public/roads'] = process.argv.slice(2), t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${s}`);
const { g, tiles } = load(src), N = g.n, E = g.e; log(`${E} drivable edges read`);
const wait = useLimits(g);
const KM = 110.54, kx = (la: number) => 111.32 * Math.cos(la * Math.PI / 180);

// ------------------------------------------------------------ which roads to keep
const alive = new Uint8Array(E); for (let e = 0; e < E; e++) alive[e] = g.len[e] !== 0xffffffff && g.from[e] !== g.to[e] ? 1 : 0;
{ // Service roads matter only where no public road is close: airport terminals, large campuses, parks.
  const CELL = 0.0012, near = new Set<number>(), cell = (u: number) => Math.floor(g.lat[u] / CELL) * 1e6 + Math.floor((g.lon[u] + 90) / CELL / 1.3);
  for (let e = 0; e < E; e++) if (alive[e] && g.use[e] !== 11) {
    const u = g.from[e], v = g.to[e], k = Math.ceil(g.len[e] / 100); for (let i = 0; i <= k; i++) near.add(Math.floor((g.lat[u] + (g.lat[v] - g.lat[u]) * i / k) / CELL) * 1e6 + Math.floor((g.lon[u] + (g.lon[v] - g.lon[u]) * i / k + 90) / CELL / 1.3));
  }
  const close = (c: number) => { for (const d of [0, 1e6, -1e6]) for (const f of [0, 1, -1]) if (near.has(c + d + f)) return true; return false; };
  // drop dead ends, then keep each connected cluster of service roads that reaches somewhere remote
  for (let round = 0; round < 12; round++) {
    const a = new Int32Array(N).fill(-1), b = new Int32Array(N).fill(-1), add = (u: number, v: number) => { if (a[u] < 0 || a[u] === v) a[u] = v; else if (b[u] < 0) b[u] = v; };
    for (let e = 0; e < E; e++) if (alive[e]) { add(g.from[e], g.to[e]); add(g.to[e], g.from[e]); }
    let d = 0; for (let e = 0; e < E; e++) if (alive[e] && g.use[e] === 11 && (b[g.from[e]] < 0 || b[g.to[e]] < 0)) alive[e] = 0, d++; if (!d) break;
  }
  const pub = new Uint8Array(N), up = new Int32Array(N).map((_, i) => i), root = (x: number) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (let e = 0; e < E; e++) if (alive[e] && g.use[e] !== 11) pub[g.from[e]] = pub[g.to[e]] = 1;
  for (let e = 0; e < E; e++) if (alive[e] && g.use[e] === 11 && !pub[g.from[e]] && !pub[g.to[e]]) up[root(g.from[e])] = root(g.to[e]);
  const far = new Uint8Array(N); for (let e = 0; e < E; e++) if (alive[e] && g.use[e] === 11) for (const u of [g.from[e], g.to[e]]) if (!pub[u] && !close(cell(u))) far[root(u)] = 1;
  let kept = 0; for (let e = 0; e < E; e++) if (alive[e] && g.use[e] === 11) { const u = g.from[e], v = g.to[e]; if ((!pub[u] && far[root(u)]) || (!pub[v] && far[root(v)])) kept++; else alive[e] = 0; }
  log(`${kept} service road edges kept`);
}
/** edges leaving (or entering) each junction */
function star(key: Uint32Array, use: Uint8Array) { const at = new Uint32Array(N + 1); for (let e = 0; e < E; e++) if (use[e]) at[key[e] + 1]++; for (let i = 0; i < N; i++) at[i + 1] += at[i]; const list = new Uint32Array(at[N]), p = at.slice(); for (let e = 0; e < E; e++) if (use[e]) list[p[key[e]]++] = e; return { at, list }; }
let out = star(g.from, alive);
{ // Keep only places you can both reach and leave.
  const into = star(g.to, alive), hub = (() => { let b = 0, d = 9; for (let u = 0; u < N; u++) { const x = Math.hypot(g.lat[u] - 40.8517, g.lon[u] + 73.9527); if (x < d && out.at[u + 1] > out.at[u]) d = x, b = u; } return b; })();
  const flood = (s: typeof out, far: Uint32Array) => { const seen = new Uint8Array(N), q = [hub]; seen[hub] = 1; while (q.length) { const u = q.pop()!; for (let i = s.at[u]; i < s.at[u + 1]; i++) { const v = far[s.list[i]]; if (!seen[v]) seen[v] = 1, q.push(v); } } return seen; };
  const f = flood(out, g.to), b = flood(into, g.from); let gone = 0; for (let e = 0; e < E; e++) if (alive[e] && !(f[g.from[e]] && b[g.from[e]] && f[g.to[e]] && b[g.to[e]])) alive[e] = 0, gone++;
  out = star(g.from, alive); log(`${gone} edges on islands dropped, ${out.list.length} left`);
}
// The same for trucks: a street boxed in by truck bans is no use to one, so close it and let trips start from the nearest road that isn't.
for (const bit of [0, 2]) {
  const fits = Uint8Array.from(alive, (a, e) => (a && ((g.truck[e] >> bit) & 3) < 2 ? 1 : 0)), away = star(g.from, fits), into = star(g.to, fits), hub = (() => { let b = 0, d = 9; for (let u = 0; u < N; u++) { const x = Math.hypot(g.lat[u] - 40.8517, g.lon[u] + 73.9527); if (x < d && away.at[u + 1] > away.at[u] && into.at[u + 1] > into.at[u]) d = x, b = u; } return b; })();
  const flood = (s: typeof out, far: Uint32Array) => { const seen = new Uint8Array(N), q = [hub]; seen[hub] = 1; while (q.length) { const u = q.pop()!; for (let i = s.at[u]; i < s.at[u + 1]; i++) { const v = far[s.list[i]]; if (!seen[v]) seen[v] = 1, q.push(v); } } return seen; }, f = flood(away, g.to), b = flood(into, g.from);
  let shut = 0; for (let e = 0; e < E; e++) if (fits[e] && !(f[g.from[e]] && b[g.from[e]] && f[g.to[e]] && b[g.to[e]])) g.truck[e] |= 2 << bit, g.truck[e] &= ~(1 << bit), shut++; if (shut > E * .1) throw new Error('Trucks are cut off from most roads'); log(`${shut} edges boxed in by truck bans (${bit ? 'large' : 'small'} trucks)`);
}
const opp = new Int32Array(E).fill(-1);
for (let e = 0; e < E; e++) if (alive[e]) { const v = g.to[e]; for (let i = out.at[v]; i < out.at[v + 1]; i++) { const f = out.list[i]; if (g.to[f] === g.from[e] && g.armS[f] === g.armE[e] && g.armE[f] === g.armS[e] && Math.abs(g.len[f] - g.len[e]) < 3) { opp[e] = f; break; } } }

// ------------------------------------------------------------ tolls
const shape = (e: number): LatLon[] => { const s = tiles[g.tile[e]].shape(g.info[e]), p: LatLon[] = []; for (let i = 0; i < s.length; i += 2) p.push([s[i] / 1e6, s[i + 1] / 1e6]); return g.fwd[e] ? p : p.reverse(); };
const toll = new Uint8Array(E); let nToll = 0;
for (let e = 0; e < E; e++) if (alive[e]) {
  const u = g.from[e], v = g.to[e], pad = g.len[e] / 2 / 90000;
  if (!tollCells(Math.min(g.lat[u], g.lat[v]) - pad, Math.min(g.lon[u], g.lon[v]) - pad * 1.3, Math.max(g.lat[u], g.lat[v]) + pad, Math.max(g.lon[u], g.lon[v]) + pad * 1.3)) continue;
  const s = shape(e), t = s.map((_, i) => i);
  if (crossings(s, t).some(isTolled) || zoneEntry(s, t) || (!pointInZone(s[0]) && pointInZone(s.at(-1)!))) toll[e] = 1, nToll++;
}
log(`${nToll} edges cross a toll`);

// ------------------------------------------------------------ contraction: joins edges into roads between junctions
interface Layer { r: Roads; nodeOf: Uint32Array; ref: Int32Array }
function build(use: Uint8Array, unit: number, slack: number, order: (u: number) => number): Layer & { lengths: number[]; first: number[] } {
  const n1 = new Int32Array(N).fill(-1), n2 = new Int32Array(N).fill(-1), more = new Uint8Array(N), od = new Uint8Array(N), id = new Uint8Array(N);
  const add = (u: number, v: number) => { if (n1[u] < 0 || n1[u] === v) n1[u] = v; else if (n2[u] < 0 || n2[u] === v) n2[u] = v; else more[u] = 1; };
  for (let e = 0; e < E; e++) if (use[e]) { const u = g.from[e], v = g.to[e]; add(u, v); add(v, u); if (od[u] < 9) od[u]++; if (id[v] < 9) id[v]++; if (toll[e]) more[u] = more[v] = 1; }
  // A point is a junction unless exactly two roads meet there and every way in has the matching way out.
  const inn = (u: number, v: number) => { for (let i = out.at[v]; i < out.at[v + 1]; i++) if (use[out.list[i]] && g.to[out.list[i]] === u) return true; return false; };
  const goes = (u: number, v: number) => inn(v, u), J = new Uint8Array(N);
  for (let u = 0; u < N; u++) if (n1[u] >= 0) J[u] = more[u] || n2[u] < 0 || od[u] > 2 || id[u] > 2 || goes(u, n2[u]) !== inn(u, n1[u]) || goes(u, n1[u]) !== inn(u, n2[u]) ? 1 : 0;
  const step = (e: number) => { const x = g.to[e]; for (let i = out.at[x]; i < out.at[x + 1]; i++) { const f = out.list[i]; if (use[f] && g.to[f] !== g.from[e]) return f; } return -1; };
  const ids: number[] = []; for (let u = 0; u < N; u++) if (J[u]) ids.push(u); const key = new Float64Array(N); for (const u of ids) key[u] = order(u); ids.sort((a, b) => key[a] - key[b]);
  const nodeOf = new Uint32Array(N).fill(0xffffffff); ids.forEach((u, i) => { nodeOf[u] = i; });
  const ref = new Int32Array(E).fill(-1), chains: { list: number[]; back: boolean }[] = [];
  for (const u of ids) for (let i = out.at[u]; i < out.at[u + 1]; i++) {
    const e = out.list[i]; if (!use[e] || ref[e] >= 0) continue; const list = [e]; let c = e; while (!J[g.to[c]]) { c = step(c); if (c < 0 || list.length > 5000) break; list.push(c); } if (c < 0) continue;
    const back = list.every(x => opp[x] >= 0 && use[opp[x]] && toll[opp[x]] === toll[x] || opp[x] >= 0 && use[opp[x]] && list.length === 1), k = chains.length;
    list.forEach(x => { ref[x] = k * 2; if (back) ref[opp[x]] = k * 2 + 1; }); chains.push({ list, back });
  }
  const m = chains.length, U = () => new Uint32Array(m), B = () => new Uint8Array(m), names = new Map([['', 0]]), signs = new Map([['', 0]]), idx = (t: Map<string, number>, s: string) => t.get(s) ?? (t.set(s, t.size), t.size - 1);
  const r: Roads = { unit, nodes: ids.length, lat: Int32Array.from(ids, u => Math.round(g.lat[u] * unit)), lon: Int32Array.from(ids, u => Math.round(g.lon[u] * unit)), flags: Uint8Array.from(ids, u => (g.signal[u] ? 1 : 0) | (g.roads[u] > 2 ? 2 : 0) | (n2[u] < 0 ? 4 : 0)), core: new Int32Array(0), gid: new Uint32Array(0), count: m, a: U(), b: U(), dirs: B(), truck: B(), tab: U(), tba: U(), len: U(), kind: B(), arms: B(), headA: B(), headB: B(), maskA: B(), maskB: B(), name: U(), signAB: U(), signBA: U(), shape: new Uint32Array(m + 1), blob: new Uint8Array(0), names: [], signs: [], bans: new Uint32Array(0) };
  const time = (list: number[]) => { let s = 0; list.forEach((e, i) => { s += g.len[e] * 3.6 / g.speed[e] + wait[e]; if (i) { const x = g.from[e], p = list[i - 1]; s += (g.signal[x] ? SIGNAL / 10 : 0) + (g.roads[x] > 2 ? turnSeconds(turnAngle(g.headE[p], g.headS[e])) : 0); } }); return Math.max(1, Math.round(s * 10)); };
  const sign = (e: number) => { if (!g.sign[e]) return 0; const s = tiles[g.tile[e]].signOf(g.sign[e] - 1), t = [s.exit.slice(0, 1), s.onto.slice(0, 2), s.toward.slice(0, 2)].map(x => x.join('/')); return t.some(Boolean) ? idx(signs, t.join('|')) : 0; };
  const w = new Writer(), lengths: number[] = [];
  chains.forEach(({ list, back }, i) => {
    const e0 = list[0], eN = list.at(-1)!, rev = back ? list.map(x => opp[x]).reverse() : null, by = new Map<string, number>(), kinds = new Map<number, number>();
    r.a[i] = nodeOf[g.from[e0]]; r.b[i] = nodeOf[g.to[eN]]; r.dirs[i] = back ? 3 : 1; r.tab[i] = time(list); r.tba[i] = rev ? time(rev) : r.tab[i];
    let len = 0; for (const e of list) { len += g.len[e]; const nm = tiles[g.tile[e]].names(g.info[e]).slice(0, 3).map(x => x.text).join('/'), kd = g.cls[e] | (g.use[e] === 1 || g.use[e] === 2 ? RAMP : 0) | (g.round[e] ? ROUND : 0) | (g.use[e] === 11 ? SERVICE : 0); by.set(nm, (by.get(nm) ?? 0) + g.len[e] + 1); kinds.set(kd, (kinds.get(kd) ?? 0) + g.len[e] + 1); }
    const worst = (l: number[]) => l.reduce((a, e) => Math.max(a & 3, g.truck[e] & 3) | Math.max(a & 12, g.truck[e] & 12), 0), p = worst(list), q0 = rev ? worst(rev) : 10; r.truck[i] = p & 3 | (q0 & 3) << 2 | (p & 12) << 2 | (q0 & 12) << 4;
    const top = <T>(q: Map<T, number>) => [...q].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    r.len[i] = len; r.kind[i] = top(kinds) | (toll[e0] ? FINE : 0); r.name[i] = idx(names, top(by)); r.arms[i] = g.armS[e0] | g.armE[eN] << 4; r.headA[i] = g.headS[e0]; r.headB[i] = g.headE[eN]; r.maskB[i] = g.mask[eN]; r.maskA[i] = rev ? g.mask[rev.at(-1)!] : 0; r.signAB[i] = sign(e0); r.signBA[i] = rev ? sign(rev[0]) : 0;
    const pts: [number, number][] = []; for (const e of list) for (const p of shape(e)) { const q: [number, number] = [Math.round(p[0] * unit), Math.round(p[1] * unit)], l = pts.at(-1); if (!l || l[0] !== q[0] || l[1] !== q[1]) pts.push(q); }
    const slim = toll[e0] ? pts : simplify(pts, slack, unit); const q = stepOf(unit, r.kind[i]), y0 = r.lat[r.a[i]], x0 = r.lon[r.a[i]], at = w.n; let y = 0, x = 0; for (let k = 1; k + 1 < slim.length; k++) { const a = Math.round((slim[k][0] - y0) / q), b = Math.round((slim[k][1] - x0) / q); w.s(a - y); w.s(b - x); y = a; x = b; } r.shape[i + 1] = r.shape[i] + w.n - at;
  });
  r.blob = w.done(); r.names = [...names.keys()]; r.signs = [...signs.keys()];
  const bans: number[] = []; let folded = 0, long = 0;
  for (const seq of g.banned) {
    const c = seq.map(e => ref[e]); if (c.some(x => x < 0)) continue; const q = seq.filter((_, i) => !i || c[i] !== c[i - 1]), f = q[0], t = q.at(-1)!;
    if (q.length === 2) { const k = ref[f]; if (k & 1) r.maskA[k >> 1] |= 1 << g.armS[t]; else r.maskB[k >> 1] |= 1 << g.armS[t]; folded++; } else if (q.length === 3) { const last = seq.filter(e => ref[e] === ref[f]).at(-1)!; bans.push(ref[q[1]], g.armE[last], g.armS[t]); } else if (q.length > 3) long++;
  }
  r.bans = Uint32Array.from(bans); log(`layer: ${r.nodes} junctions, ${m} roads, ${bans.length / 3} multi-road bans (${folded} folded, ${long} too long)`);
  return { r, nodeOf, ref, lengths, first: ids };
}
/** Douglas-Peucker; `tol` in metres. */
function simplify(p: [number, number][], tol: number, unit: number): [number, number][] {
  if (p.length < 3) return p; const k = kx(p[0][0] / unit) / KM, keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1; const lim = (tol * unit / 110540) ** 2;
  while (st.length) { const [a, b] = st.pop()!, dy = p[b][0] - p[a][0], dx = (p[b][1] - p[a][1]) * k, L = dx * dx + dy * dy; let m = -1, w = lim; for (let i = a + 1; i < b; i++) { const y = p[i][0] - p[a][0], x = (p[i][1] - p[a][1]) * k, t = L ? Math.max(0, Math.min(1, (x * dx + y * dy) / L)) : 0, d = (x - t * dx) ** 2 + (y - t * dy) ** 2; if (d > w) w = d, m = i; } if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); } }
  return p.filter((_, i) => keep[i]);
}
const spread = (x: number) => { x &= 0xffff; x = (x | x << 8) & 0xff00ff; x = (x | x << 4) & 0xf0f0f0f; x = (x | x << 2) & 0x33333333; return (x | x << 1) & 0x55555555; };
const morton = (u: number, s: number) => spread(Math.floor((g.lat[u] - 38) / s)) + spread(Math.floor((g.lon[u] + 81) / s)) * 2;

// ------------------------------------------------------------ core network: every road above local street, and every toll
const core = new Uint8Array(E); for (let e = 0; e < E; e++) core[e] = alive[e] && (toll[e] || g.cls[e] <= 4 && g.use[e] !== 11) ? 1 : 0;
{ // Tolls on small streets need the streets around them too.
  const ends: number[] = []; for (let e = 0; e < E; e++) if (toll[e] && g.cls[e] > 4) ends.push(g.from[e], g.to[e]); let c = 0;
  for (const s of new Set(ends)) { const q = [s], seen = new Set(q); for (const u of q) for (let i = out.at[u]; i < out.at[u + 1]; i++) for (const e of [out.list[i], opp[out.list[i]]]) if (e >= 0 && alive[e]) { const v = g.to[e]; if (Math.hypot((g.lat[v] - g.lat[s]) * KM, (g.lon[v] - g.lon[s]) * kx(g.lat[s])) > .5) continue; if (!core[e]) core[e] = 1, c++; if (!seen.has(v)) seen.add(v), q.push(v); } }
  log(`${ends.length / 2} tolls on local streets, ${c} street edges added around them`);
}
rmSync(dst, { recursive: true, force: true }); mkdirSync(dst, { recursive: true });
const save = (name: string, w: Writer) => { const z = gzipSync(w.done(), { level: 9 }); writeFileSync(`${dst}/${name}`, z); return z.length; };
let C = writeCore();
function writeCore() {
  const c = build(core, 1e6, 5, u => morton(u, 0.0005)), w = new Writer(), links: number[] = []; w.u(FORMAT); writeRoads(w, c.r); for (let e = 0; e < E; e++) if (toll[e] && c.ref[e] >= 0) links.push(c.ref[e]);
  links.sort((a, b) => a - b); w.u(links.length); let x = 0; for (const l of links) { w.u(l - x); x = l; } log(`core.bin ${(save('core.bin', w) / 1e6).toFixed(2)} MB, ${links.length} toll links`); return c;
}

// ------------------------------------------------------------ local tiles: every road, a tenth of a degree at a time
const local = new Uint8Array(E); for (let e = 0; e < E; e++) local[e] = alive[e] && !toll[e] ? 1 : 0;
const GRID = 10, cellOf = (u: number) => Math.floor((g.lat[u] - 38) * GRID) * 200 + Math.floor((g.lon[u] + 81) * GRID);
const L = build(local, 1e5, 3, u => cellOf(u) * 2 ** 32 + morton(u, 0.0001));
const cells = new Map<number, { lo: number; hi: number; roads: number[] }>(), roadsOf = new Map<number, number[]>();
writeTiles();
{ // Second pass: streets that long drives rely on join the core.
  const chain = new Uint8Array(L.r.count); let c = 0; for (const v of [0, 1, 2] as const) for (const [t, set] of await findCarriers(dst, [...roadsOf.keys()], v ? 36 : 48, 6, 3000, v)) for (const k of set) chain[roadsOf.get(t)![k]] = 1;
  for (let e = 0; e < E; e++) if (L.ref[e] >= 0 && chain[L.ref[e] >> 1] && !core[e]) core[e] = 1, c++; log(`${c} street edges carry longer drives, added to the core`); C = writeCore(); writeTiles();
}
function writeTiles() {
  cells.clear(); roadsOf.clear(); const R = L.r;
  L.first.forEach((u, i) => { const c = cellOf(u), t = cells.get(c); if (t) t.hi = i + 1; else cells.set(c, { lo: i, hi: i + 1, roads: [] }); });
  for (let i = 0; i < R.count; i++) cells.get(cellOf(L.first[R.a[i]]))!.roads.push(i);
  const banOf = new Map<number, number[]>(); for (let k = 0; k < R.bans.length; k += 3) { const i = R.bans[k] >> 1; (banOf.get(i) ?? banOf.set(i, []).get(i)!).push(k); }
  let total = 0, big = 0; const index: string[] = [];
  for (const [c, t] of cells) {
    if (!t.roads.length) continue; const own = t.hi - t.lo, extra: number[] = [], at = new Map<number, number>(), node = (i: number) => { if (i >= t.lo && i < t.hi) return i - t.lo; let k = at.get(i); if (k === undefined) { k = 0; at.set(i, k); extra.push(i); } return k; };
    for (const i of t.roads) { node(R.a[i]); node(R.b[i]); } extra.sort((a, b) => a - b).forEach((i, k) => at.set(i, own + k));
    const roads = t.roads.sort((a, b) => node(R.a[a]) - node(R.a[b]) || a - b), m = roads.length, all = [...Array.from({ length: own }, (_, k) => t.lo + k), ...extra], nm = new Map([[0, 0]]), sg = new Map([[0, 0]]), sub = (q: Map<number, number>, v: number) => q.get(v) ?? (q.set(v, q.size), q.size - 1);
    const pick32 = (s: Uint32Array) => Uint32Array.from(roads, i => s[i]), pick8 = (s: Uint8Array) => Uint8Array.from(roads, i => s[i]), sh = new Uint32Array(m + 1); roads.forEach((i, k) => { sh[k + 1] = sh[k] + R.shape[i + 1] - R.shape[i]; });
    const blob = new Uint8Array(sh[m]); roads.forEach((i, k) => blob.set(R.blob.subarray(R.shape[i], R.shape[i + 1]), sh[k]));
    const bans: number[] = []; roads.forEach((i, k) => { for (const q of banOf.get(i) ?? []) bans.push(k * 2 + (R.bans[q] & 1), R.bans[q + 1], R.bans[q + 2]); });
    const r: Roads = { unit: 1e5, nodes: all.length, lat: Int32Array.from(all, i => R.lat[i]), lon: Int32Array.from(all, i => R.lon[i]), flags: Uint8Array.from(all, i => R.flags[i]), core: Int32Array.from(all, i => { const k = C.nodeOf[L.first[i]]; return k === 0xffffffff ? -1 : k; }), gid: Uint32Array.from(all), count: m, a: Uint32Array.from(roads, i => node(R.a[i])), b: Uint32Array.from(roads, i => node(R.b[i])), dirs: pick8(R.dirs), truck: pick8(R.truck), tab: pick32(R.tab), tba: pick32(R.tba), len: pick32(R.len), kind: pick8(R.kind), arms: pick8(R.arms), headA: pick8(R.headA), headB: pick8(R.headB), maskA: pick8(R.maskA), maskB: pick8(R.maskB), name: Uint32Array.from(roads, i => sub(nm, R.name[i])), signAB: Uint32Array.from(roads, i => sub(sg, R.signAB[i])), signBA: Uint32Array.from(roads, i => sub(sg, R.signBA[i])), shape: sh, blob, names: [], signs: [], bans: Uint32Array.from(bans) };
    r.names = [...nm.keys()].map(k => R.names[k]); r.signs = [...sg.keys()].map(k => R.signs[k]);
    const w = new Writer(); w.u(FORMAT); writeRoads(w, r, own, t.lo); roadsOf.set(c, roads); const s = save(`${c}.bin`, w); total += s; big = Math.max(big, s); index.push(String(c));
  }
  writeFileSync(`${dst}/index.json`, JSON.stringify({ built: new Date().toISOString().slice(0, 10), grid: GRID, junctions: R.nodes, tiles: index.map(Number) }));
  log(`${index.length} local tiles, ${(total / 1e6).toFixed(1)} MB in all, largest ${(big / 1e3).toFixed(0)} kB`);
}
