import { pointInZone } from '../../shared/tolls.ts';
import type { Graph } from './tiles.ts';

/** Trips inside the congestion zone average about 8.5 mph, lights included; the map's own speeds come out at 14 or so. */
const ZONE_PACE = .55;

/** East of the Hudson, inside the five boroughs or close to them. */
const city = (lat: number, lon: number) => lat > 40.55 && lat < 40.92 && lon < -73.7 && lon > -74.05 + Math.max(0, lat - 40.7) * .55;
/**
 * Valhalla's speeds are averages per kind of road, about 29 mph for any highway with traffic lights, whatever its limit. That made
 * US-1 or US-22 look far slower than they are next to a turnpike. Use the posted limit on roads built for speed instead, plus a wait at each light.
 * City streets keep the averages: a posted 25 says little about driving in the city. Streets in the congestion zone are slowed to match measured trips.
 * Returns the extra seconds to spend at the light at the end of each edge.
 */
export function useLimits(g: Graph): Uint8Array {
  const wait = new Uint8Array(g.e);
  for (let e = 0; e < g.e; e++) {
    const u = g.from[e], c = g.cls[e]; if (c > 1 && c < 7 && g.use[e] === 0 && g.lon[u] > -74.02 && g.lon[u] < -73.95 && g.lat[u] < 40.78 && g.lat[u] > 40.69 && pointInZone([g.lat[u], g.lon[u]])) { g.speed[e] = Math.max(5, Math.round(g.speed[e] * ZONE_PACE)); continue; }
    if (g.use[e] !== 0 || g.round[e] || c > 5) continue;
    if (c === 0) { if (g.limit[e] >= 64) g.speed[e] = Math.round(g.limit[e] * .95); continue; }
    const town = city(g.lat[u], g.lon[u]), limit = g.limit[e] || (c === 1 && !town ? 72 : 0); if (limit < 64 || town && c > 1 || limit * .9 <= g.speed[e]) continue;
    g.speed[e] = Math.round(limit * .9); if (g.signal[g.to[e]]) wait[e] = 13;   // with the 2 s every light costs, 15 s in all
  }
  return wait;
}
