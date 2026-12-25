// Toll-free drive time from the end of every toll link to the start of every other one (tenths of a second), on the core network.
//   node tools/build_matrix.ts [road folder]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Writer } from '../engine/codec.ts';
import { INF, Net, type Sweep } from '../engine/net.ts';
import type { Vehicle } from '../shared/vehicles.ts';

const dir: string = isMainThread ? process.argv[2] ?? 'web/public/roads' : workerData.dir;
const core = new Uint8Array(gunzipSync(readFileSync(`${dir}/core.bin`))), net = new Net(core, 8, 8), L = net.links.length;
function row(l: number, buf: Sweep, memo: Int32Array): Int32Array {
  if (net.shut(net.links[l])) return new Int32Array(L).fill(INF);
  const s = net.links[l], from: [number, number][] = [], start = new Map<number, number>(), out = new Int32Array(L).fill(INF);
  net.leaving(net.dst[s], t => { if (net.open[t]) { const c = net.turnCost(s, t); if (c >= 0) from.push([t, c + net.cost[t]]), start.set(t, net.turnTime(s, t) + net.time[t]); } });
  if (from.length) { net.sweep(from, false, INF, undefined, buf); memo.fill(-1); }
  for (let k = 0; k < L; k++) {
    const e = net.links[k]; if (net.shut(e)) continue; const a = from.length ? net.arrival(e, buf) : -1, via = a < 0 ? INF : buf.cost[a] + net.turnCost(a, e), c = net.dst[s] === net.dst[e ^ 1] ? net.turnCost(s, e) : -1;
    out[k] = c >= 0 && c <= via ? net.turnTime(s, e) : via < INF ? net.timeOf(a, buf, start, memo) + net.turnTime(a, e) : INF;
  }
  return out;
}
if (!isMainThread) {
  const buf: Sweep = { cost: new Int32Array(net.dst.length), prev: new Int32Array(net.dst.length), back: false }, memo = new Int32Array(net.dst.length);
  parentPort!.on('message', ([v, l]: [Vehicle, number]) => { net.setVehicle(v); const r = row(l, buf, memo); parentPort!.postMessage({ v, l, r }); });
} else {
  const t0 = Date.now(), M: Int32Array[][] = [[], [], []], files = ['links.bin', 'links-small.bin', 'links-large.bin']; let next = 0, done = 0; const n = Math.min(8, Math.max(1, availableParallelism() - 2));
  await new Promise<void>(ok => { for (let i = 0; i < n; i++) { const w = new Worker(new URL(import.meta.url), { workerData: { dir } }); const more = () => { if (next < L * 3) w.postMessage([Math.floor(next / L), next++ % L]); else w.terminate(); }; w.on('message', ({ v, l, r }) => { M[v][l] = r; if (++done === L * 3) ok(); more(); }); more(); } });
  // Stored in half seconds plus one; 0 = no way through. Rows are written as differences from the row before.
  const raw = readFileSync(`${dir}/core.bin`), hash = createHash('sha256').update(raw), size = files.map((f, v) => {
    const w = new Writer(); w.u(L); let prev = new Int32Array(L), blocked = 0; for (const r of M[v]) { const q = r.map(x => (x >= INF ? 0 : Math.round(x / 5) + 1)); q.forEach((x, i) => { w.s(x - prev[i]); if (!x) blocked++; }); prev = q; }
    const z = gzipSync(w.done(), { level: 9 }); writeFileSync(`${dir}/${f}`, z); hash.update(z); console.log(`${f} ${(z.length / 1e6).toFixed(2)} MB for ${L} toll links, ${blocked} pairs with no way through`); return z.length;
  });
  // The id changes with the data, so browsers never mix files from two builds. `bytes` is what a car trip downloads.
  const index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8')); writeFileSync(`${dir}/index.json`, JSON.stringify({ ...index, id: hash.digest('hex').slice(0, 10), bytes: raw.length + size[0] }));
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
