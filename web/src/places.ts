import presets from '../../data/places.json' with { type: 'json' };
import type { Place } from '../../shared/types.ts';
/** Public geocoder run by komoot on OpenStreetMap data. */
const PHOTON = 'https://photon.komoot.io';
/** NY, NJ, PA, CT and DE: the area covered by the road graph. */
const REGION = { west: -80.55, south: 38.4, east: -71.75, north: 45.05 };
const cache = new Map<string, Place[]>();

function toPlace(f: any): Place {
  const p = f.properties, street = [p.housenumber, p.street].filter(Boolean).join(' '), town = p.city ?? p.town ?? p.village ?? p.district ?? p.county, name = p.name ?? (street || town || p.state || 'Dropped pin');
  const detail = [...new Set([p.name && street ? street : null, town !== name ? town : null, p.state && p.state !== name ? p.state : null, p.postcode].filter(Boolean))].join(', ');
  return { name, detail, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
}
async function photon(path: string, stop?: AbortSignal): Promise<Place[]> {
  const hit = cache.get(path); if (hit) return hit;
  const r = await fetch(PHOTON + path, { signal: AbortSignal.any([AbortSignal.timeout(6000), ...(stop ? [stop] : [])]) }); if (!r.ok) throw new Error(`Address search returned ${r.status}`);
  const j: any = await r.json(), seen = new Set<string>();
  const out = (j.features as any[]).map(toPlace).filter(p => { const k = p.name + '|' + p.detail; if (seen.has(k) || p.lon < REGION.west || p.lon > REGION.east || p.lat < REGION.south || p.lat > REGION.north) return false; seen.add(k); return true; });
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(path, out); return out;
}
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
export async function findPlaces(q: string, stop?: AbortSignal): Promise<Place[]> {
  const w = words(q), local = (presets as (Place & { alias: string })[]).filter(p => { const h = words(p.name + ' ' + p.alias); return w.length && w.every(x => h.some(y => y.startsWith(x))); }).slice(0, 3).map(({ alias, ...p }) => p);
  const params = new URLSearchParams({ q, limit: '10', lang: 'en', lat: '40.75', lon: '-73.99', location_bias_scale: '0.4', bbox: `${REGION.west},${REGION.south},${REGION.east},${REGION.north}` });
  const remote = await photon('/api?' + params, stop).catch(e => { if (local.length && !stop?.aborted) return []; throw e; });
  return [...local, ...remote.filter(r => !local.some(l => Math.hypot(l.lat - r.lat, l.lon - r.lon) < 0.004))].slice(0, 7);
}
export async function placeAt(lat: number, lon: number): Promise<Place> {
  const r = await photon(`/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&limit=1&lang=en`).catch(() => []);
  return { ...(r[0] ?? { name: 'Dropped pin', detail: `${lat.toFixed(4)}, ${lon.toFixed(4)}` }), lat, lon };
}
