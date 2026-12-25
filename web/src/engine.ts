import { useSyncExternalStore } from 'react';
import type { Request } from '../../engine/index.ts';
import type { LatLon, RouteResponse } from '../../shared/types.ts';
import type { Ask, Tell } from './worker.ts';

/** Routing runs in a background thread, so the page never freezes. */
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), ask = (m: Ask) => worker.postMessage(m);
const waiting = new Map<number, { ok: (r: RouteResponse) => void; no: (e: Error) => void }>(), watchers = new Set<() => void>(); let next = 1, loaded = 0;
worker.onmessage = ({ data: m }: MessageEvent<Tell>) => {
  if ('loaded' in m) { loaded = m.loaded; watchers.forEach(f => f()); return; }
  const w = waiting.get(m.id); waiting.delete(m.id); if (m.done) w?.ok(m.done); else if (m.error) w?.no(new Error(m.error));   // a superseded request just never answers
};
worker.onerror = () => { for (const w of waiting.values()) w.no(new Error('This browser couldn’t start the route finder. Try updating it.')); waiting.clear(); };
ask({ base: new URL('roads/', document.baseURI).href });
export const findRoutes = (route: Request) => new Promise<RouteResponse>((ok, no) => { const id = next++; waiting.set(id, { ok, no }); ask({ id, route }); });
/** Fetch the streets around a place ahead of time. */
export const warm = (p: LatLon) => ask({ warm: p });
/** How much of the road map has arrived, 0 to 1. */
export const useLoaded = () => useSyncExternalStore(f => { watchers.add(f); return () => { watchers.delete(f); }; }, () => loaded);
