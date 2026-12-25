import type { LatLon } from './types.ts';
export function decode(s: string, precision = 1e6): LatLon[] {
  const out: LatLon[] = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += next(); lon += next(); out.push([lat / precision, lon / precision]); }
  return out;
}
export function encode(pts: LatLon[], precision = 1e6): string {
  let out = '', a = 0, b = 0;
  const put = (v: number) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const [x, y] of pts) { const p = Math.round(x * precision), q = Math.round(y * precision); put(p - a); put(q - b); a = p; b = q; }
  return out;
}
