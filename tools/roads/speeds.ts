import type { Graph } from './tiles.ts';

/** East of the Hudson, inside the five boroughs or close to them. */
const city = (lat: number, lon: number) => lat > 40.55 && lat < 40.92 && lon < -73.7 && lon > -74.05 + Math.max(0, lat - 40.7) * .55;
/**
 * Valhalla's speeds are averages per kind of road, about 29 mph for any highway with traffic lights, whatever its limit. That made
 * US-1 or US-22 look far slower than they are next to a turnpike. Use the posted limit on roads built for speed instead, plus a wait at each light.
 * City streets keep the averages: a posted 25 says little about driving in Manhattan.
 * Returns the extra seconds to spend at the light at the end of each edge.
 */
export function useLimits(g: Graph): Uint8Array {
  const wait = new Uint8Array(g.e);
  for (let e = 0; e < g.e; e++) {
    const u = g.from[e], c = g.cls[e]; if (g.use[e] !== 0 || g.round[e] || c > 5) continue;
    if (c === 0) { if (g.limit[e] >= 64) g.speed[e] = Math.round(g.limit[e] * .95); continue; }
    const town = city(g.lat[u], g.lon[u]), limit = g.limit[e] || (c === 1 && !town ? 72 : 0); if (limit < 64 || town && c > 1 || limit * .9 <= g.speed[e]) continue;
    g.speed[e] = Math.round(limit * .9); if (g.signal[g.to[e]]) wait[e] = 8;
  }
  return wait;
}
