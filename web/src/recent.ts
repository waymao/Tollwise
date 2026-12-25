import type { Place } from '../../shared/types.ts';
/** Trips that found a route, newest first. Kept in this browser only. */
export interface Trip { from: Place; to: Place }
const same = (a: Place, b: Place) => Math.abs(a.lat - b.lat) < 2e-4 && Math.abs(a.lon - b.lon) < 2e-4, bare = (p: Place): Place => ({ name: p.name, detail: p.detail, lat: p.lat, lon: p.lon });
/** Add a trip on top. The same two places in either direction count as one trip. */
export function remember(trips: Trip[], from: Place, to: Place, max = 8): Trip[] {
  return [{ from: bare(from), to: bare(to) }, ...trips.filter(t => !(same(t.from, from) && same(t.to, to) || same(t.from, to) && same(t.to, from)))].slice(0, max);
}
/** Every place in those trips once, leaving out the ones already chosen. */
export function placesOf(trips: Trip[], skip: (Place | null)[]): Place[] {
  const out: Place[] = []; for (const p of trips.flatMap(t => [t.to, t.from])) if (![...out, ...skip].some(q => q && same(p, q))) out.push(p); return out;
}
/** Past places that match what is being typed, ahead of the search results. */
export function withPast(q: string, past: Place[], found: Place[]): Place[] {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), hits = past.filter(p => { const t = `${p.name} ${p.detail}`.toLowerCase().split(/[\s,]+/); return w.every(x => t.some(y => y.startsWith(x))); }).slice(0, 3);
  return [...hits, ...found.filter(p => !hits.some(h => same(h, p) || h.name === p.name && h.detail === p.detail))];
}
