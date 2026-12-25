import { Engine, RouteError, type Request } from '../../engine/index.ts';
import type { LatLon, RouteResponse } from '../../shared/types.ts';
import { loadTruckRates } from './trucks.ts';

declare const __ROADS__: { id: string; bytes: number };
export type Ask = { base: string } | { id: number; route: Request } | { warm: LatLon };
export type Tell = { loaded: number } | { id: number; done?: RouteResponse; error?: string; stale?: boolean };
const tell = (m: Tell) => postMessage(m), STORE = `tollwise-roads-${__ROADS__.id}`;
let base = '', got = 0, engine: Promise<Engine> | null = null, newest = 0, line: Promise<unknown> = Promise.resolve();

// Road files are kept in the browser after the first download. Private windows and plain-http hosts simply fetch them again.
const store = (async () => { if (!('caches' in self)) return null; for (const k of await caches.keys()) if (k.startsWith('tollwise-roads-') && k !== STORE) await caches.delete(k); return caches.open(STORE); })().catch(() => null);
class Offline extends Error {}
async function load(file: string): Promise<Uint8Array> {
  const url = `${base}${file}?v=${__ROADS__.id}`, kept = await store, hit = await kept?.match(url).catch(() => undefined); let r = hit;
  if (!r) { try { r = await fetch(url); } catch { throw new Offline(); } if (!r.ok) throw new Offline(); }
  const save = !hit && kept ? r.clone() : null, big = file === 'core.bin' || file === 'links.bin', parts: Uint8Array[] = []; let n = 0;
  try { for (const s = r.body!.getReader(); ;) { const { done, value } = await s.read(); if (done) break; parts.push(value); n += value.length; if (big) { got += value.length; tell({ loaded: Math.min(1, got / __ROADS__.bytes) }); } } } catch { throw new Offline(); }
  if (save) kept!.put(url, save).catch(() => {}); // a full disk only costs a re-download
  const b = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer()); if (b[0] !== 0x1f || b[1] !== 0x8b) return b;   // some hosts unpack gzip on the way
  return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const open = () => engine ??= (got = 0, Engine.open(load)).catch(e => { engine = null; throw e; });

onmessage = ({ data: m }: MessageEvent<Ask>) => {
  if ('base' in m) { base = m.base; open().catch(() => {}); return; }
  if ('warm' in m) { open().then(e => e.warm(m.warm), () => {}); return; }
  newest = m.id;
  line = line.then(async () => {
    if (m.id !== newest) return tell({ id: m.id, stale: true });
    try { const e = await open(); if (m.route.tag.truck) await loadTruckRates().catch(() => { throw new Offline(); }); tell({ id: m.id, done: await e.route(m.route) }); }
    catch (e) { if (!(e instanceof RouteError || e instanceof Offline)) console.error(e); tell({ id: m.id, error: e instanceof RouteError ? e.message : e instanceof Offline ? 'Couldn’t download the road map. Check your connection.' : 'Something went wrong while working out this route.' }); }
  });
};
