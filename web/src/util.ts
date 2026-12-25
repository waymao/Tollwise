import { useEffect, useState } from 'react';
import { UNKNOWN_CENTS } from '../../shared/tolls.ts';
import type { Place, RouteOption } from '../../shared/types.ts';
export const money = (c: number) => `$${(c / 100).toFixed(2)}`;
export const dur = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`; };
export const miles = (m: number) => (m < 0.1 ? `${Math.max(50, Math.round(m * 52.8) * 100)} ft` : m < 10 ? `${m.toFixed(1)} mi` : `${Math.round(m)} mi`);
const ny = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o });
const clock = ny({ hour: 'numeric', minute: '2-digit' }), day = ny({ weekday: 'short', month: 'short', day: 'numeric' }), full = ny({ month: 'short', day: 'numeric', year: 'numeric' });
export const atTime = (ms: number) => clock.format(ms), atDay = (ms: number) => day.format(ms), atDate = (ms: number) => full.format(ms);
export const total = (o: RouteOption, vot: number) => o.receipt.cents + UNKNOWN_CENTS * o.receipt.items.filter(i => i.unknown).length + o.seconds / 36 * vot;
export function useStored<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => { try { const s = localStorage.getItem('tw.' + key); return s === null ? init : JSON.parse(s); } catch { return init; } });
  return [v, (x: T) => { set(x); try { localStorage.setItem('tw.' + key, JSON.stringify(x)); } catch { /* private window */ } }];
}
const enc = (p: Place) => [p.lat.toFixed(5), p.lon.toFixed(5), p.name, p.detail].map(encodeURIComponent).join(',');
const dec = (s: string | undefined): Place | null => { if (!s) return null; const [a, b, name, detail] = s.split(',').map(decodeURIComponent); return Number.isFinite(+a) && Number.isFinite(+b) ? { lat: +a, lon: +b, name: name || 'Dropped pin', detail: detail ?? '' } : null; };
export const readHash = () => { const m = Object.fromEntries(location.hash.slice(1).split('&').map(x => x.split('='))); try { return { from: dec(m.from), to: dec(m.to) }; } catch { return { from: null, to: null }; } };
export const writeHash = (from: Place | null, to: Place | null) => history.replaceState(null, '', from || to ? '#' + [from && `from=${enc(from)}`, to && `to=${enc(to)}`].filter(Boolean).join('&') : location.pathname);
export function useMedia(q: string) { const [m, set] = useState(() => matchMedia(q).matches); useEffect(() => { const l = matchMedia(q), f = () => set(l.matches); l.addEventListener('change', f); return () => l.removeEventListener('change', f); }, [q]); return m; }
