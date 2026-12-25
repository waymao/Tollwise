// Finds the small streets that long drives depend on. The browser only loads streets within a few kilometres of each end of a
// trip, so any street used further out than that has to be part of the core network. Runs exact searches over every road.
import { readFileSync } from 'node:fs';
import { parentPort, Worker, workerData, isMainThread } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import type { Vehicle } from '../../shared/vehicles.ts';
import { Reader, readRoads } from '../../engine/codec.ts';
import { INF, Net, type Sweep } from '../../engine/net.ts';

/** Returns [tile, road] pairs, flattened. */
export async function findCarriers(dir: string, tiles: number[], sources: number, threads: number, metres: number, vehicle: Vehicle): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>(), jobs = Array.from({ length: sources }, (_, i) => i); let live = 0;
  await new Promise<void>((ok, fail) => { for (let i = 0; i < threads; i++) { live++; const w = new Worker(new URL(import.meta.url), { workerData: { dir, tiles, sources, metres, vehicle }, resourceLimits: { maxOldGenerationSizeMb: 6000 } }), more = () => w.postMessage(jobs.length ? jobs.shift() : -1); w.on('error', fail); w.on('message', (m: null | Uint32Array) => { if (!m) { more(); return; } for (let k = 0; k < m.length; k += 2) (out.get(m[k]) ?? out.set(m[k], new Set()).get(m[k])!).add(m[k + 1]); w.terminate(); if (!--live) ok(); }); more(); } });
  return out;
}
if (!isMainThread && workerData?.metres) {
  const { dir, tiles, sources, metres, vehicle } = workerData as { dir: string; tiles: number[]; sources: number; metres: number; vehicle: Vehicle }, rd = (f: string) => new Uint8Array(gunzipSync(readFileSync(`${dir}/${f}`)));
  const all = tiles.map(i => { const r = new Reader(rd(`${i}.bin`)); r.u(); return readRoads(r, true); }), roads = all.reduce((s, g) => s + g.count, 0), net = new Net(rd('core.bin'), roads + 8, 1900000); net.setVehicle(vehicle); net.setLocal(all);
  const S = net.roads * 2, first = net.coreRoads * 2, used = new Uint8Array(net.roads), buf: Sweep = { cost: new Int32Array(net.dst.length), prev: new Int32Array(net.dst.length), back: false }, len = new Int32Array(net.roads); for (const { r, at } of net.layers) for (let i = 0; i < r.count; i++) len[at + i] = r.len[i];
  const deep = new Int32Array(S);
  parentPort!.on('message', (job: number) => {
    if (job < 0) { const o: number[] = []; for (const { r, at } of net.layers.slice(1)) { const t = tiles[net.layers.findIndex(l => l.r === r) - 1]; for (let i = 0; i < r.count; i++) if (used[at + i]) o.push(t, i); } parentPort!.postMessage(Uint32Array.from(o)); return; }
    // spread the starting points evenly over the roads, alternating outward and inward searches
    const back = !!(job & 1); let s = first + Math.floor((job + .5) / sources * (S - first)); while (!net.open[s]) s = s + 1 < S ? s + 1 : first; const w = net.sweep([[s, net.cost[s]]], back, INF, undefined, buf);
    const top = (() => { let m = 0; for (let x = 0; x < S; x++) if (w.cost[x] < INF && w.cost[x] > m) m = w.cost[x]; return m; })(), at = new Uint32Array(top + 2); for (let x = 0; x < S; x++) if (w.cost[x] < INF) at[w.cost[x] + 1]++; for (let i = 0; i <= top; i++) at[i + 1] += at[i];
    const order = new Uint32Array(at[top + 1]); for (let x = 0; x < S; x++) if (w.cost[x] < INF) order[at[w.cost[x]]++] = x;
    // `deep`: metres of road beyond this one that the best drives reach through it
    deep.fill(0); for (let i = order.length - 1; i >= 0; i--) { const x = order[i], p = w.prev[x]; if (deep[x] >= metres && x >= first) used[x >> 1] = 1; if (p >= 0) { const d = deep[x] + len[x >> 1]; if (d > deep[p]) deep[p] = d; } }
    // tolls have no streets loaded around them, so everything on the way to one counts
    for (const l of net.links) if (!net.shut(l)) for (let x = back ? net.departure(l, w) : net.arrival(l, w), k = 0; x >= 0 && k < 4000; x = w.prev[x], k++) if (x >= first) used[x >> 1] = 1;
    parentPort!.postMessage(null);
  });
}
