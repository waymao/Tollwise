import { describe, expect, it } from 'vitest';
import { VOT } from '../engine/select.ts';
import { wall } from '../shared/clock.ts';
import { decode, encode } from '../shared/polyline.ts';
import { CORRIDORS, priceRoute, quote, type Meets } from '../shared/tolls.ts';
import type { LatLon, Tag } from '../shared/types.ts';
import { recommend, shortlist } from '../web/src/util.ts';
import { engine, NOON, NY, routes } from './roads.ts';
const P: Record<string, LatLon> = { newark: [40.7357, -74.1724], midtown: [40.7527, -73.9772], princeton: [40.35, -74.659], jfk: [40.6446, -73.7826], philly: [39.9526, -75.1652], pitt: [40.4406, -79.9959], si: [40.5795, -74.1502], wp: [41.034, -73.7629], albany: [42.6526, -73.7562], buffalo: [42.8864, -78.8784] };
const TRIPS = [['newark', 'midtown'], ['princeton', 'jfk'], ['si', 'wp'], ['philly', 'pitt'], ['albany', 'buffalo']];
it('round-trips polylines', () => { const p: LatLon[] = [[40.7357, -74.1724], [40.7, -74], [-1.5, 2.25]]; expect(decode(encode(p))).toEqual(p); });
describe('route search', () => {
  it.each(TRIPS)('%s to %s is a real time and toll trade-off', async (a, b) => {
    const o = await routes(P[a], P[b]); expect(o.length).toBeGreaterThan(1);
    for (let i = 1; i < o.length; i++) { expect(o[i].seconds).toBeGreaterThanOrEqual(o[i - 1].seconds); const low = Math.min(...o.slice(0, i).map(x => x.receipt.cents)); if (o[i].receipt.cents >= low) expect(o.some((x, k) => k < i && Math.abs(x.receipt.cents - o[i].receipt.cents) <= 25 && o[i].seconds <= x.seconds + 300), 'a toss-up with a quicker drive').toBe(true); }
    expect(new Set(o.map(x => x.name)).size).toBe(o.length);
    for (const x of o) {
      const s = decode(x.shape), far = (p: LatLon, q: LatLon) => Math.hypot(p[0] - q[0], (p[1] - q[1]) * .76) * 111;
      expect(priceRoute(x.meets, NOON, NY).cents).toBe(x.receipt.cents); expect(x.receipt.items.reduce((t, i) => t + i.cents, 0)).toBe(x.receipt.cents);
      expect(far(s[0], P[a])).toBeLessThan(.4); expect(far(s.at(-1)!, P[b])).toBeLessThan(.4); // the drawn line is as long as the drive, so no stretch is missing
      const drawn = s.slice(1).reduce((t, p, i) => t + Math.hypot((p[0] - s[i][0]) * 110.9, (p[1] - s[i][1]) * 111.3 * Math.cos(p[0] * Math.PI / 180)), 0) / 1.609344; expect(Math.abs(drawn / x.miles - 1)).toBeLessThan(.01);
      expect(x.steps.reduce((t, q) => t + q.seconds, 0)).toBeCloseTo(x.seconds, 0); expect(x.steps.reduce((t, q) => t + q.miles, 0)).toBeCloseTo(x.miles, 1);
    }
  });
  it('offers the best drive the planner knows for every slider position', async () => {
    for (const [a, b] of TRIPS) {
      const o = await routes(P[a], P[b]), { reach, low } = (engine as any).last, clock = engine.planner.clock(NOON, NY, { crzPaidToday: false });
      for (const v of VOT) { const [best] = engine.planner.best(reach, low, v, clock); expect(Math.min(...o.map(x => x.receipt.cents + x.seconds / 36 * v)), `${a} to ${b} at $${v}`).toBeLessThan(best.cents + best.time / 360 * v + 5); }
    }
  });
  it('offers toll-free US-1 instead of the Turnpike, and both tunnels when they are a toss-up', async () => {
    const o = await routes([40.3431, -74.6551], P.midtown), pike = o.find(x => x.receipt.items.some(i => i.agency === 'njta')), free = o.filter(x => x.receipt.items.every(i => i.agency !== 'njta') && x.receipt.items.some(i => i.agency === 'panynj'));
    expect(pike!.receipt.cents - free[0].receipt.cents).toBeGreaterThan(900); expect(free[0].seconds - pike!.seconds).toBeLessThan(900);
    expect(new Set(free.flatMap(x => x.receipt.items.filter(i => i.agency === 'panynj').map(i => i.label)))).toEqual(new Set(['Lincoln Tunnel', 'Holland Tunnel']));
  });
  it('sends Long Island to Philadelphia over Staten Island, whatever the tag', async () => {
    for (const issuer of ['NY', 'NJ', 'PA', 'NONE'] as const) for (const from of [[40.7268, -73.6343], [40.7596, -73.8303], [40.8007, -73.7285]] as LatLon[]) {
      const o = await routes(from, P.philly, { issuer, mounted: true }), best = recommend(o, 25)!; expect(best.receipt.items.map(i => i.label), `${issuer} from ${from}`).toContain('Verrazzano-Narrows Bridge');
      expect(shortlist(o, 25, null)[0].receipt.items.map(i => i.label)).toContain('New Jersey Turnpike');
    }
  });
  it('stays free when both ends are inside the congestion zone', async () => { expect((await routes([40.7514, -73.995], [40.7233, -74.0003])).at(-1)!.receipt.cents).toBe(0); });
  it('handles two places on the same street', async () => { const [o] = await routes([40.7575, -73.9857], [40.7580, -73.9854]); expect(o.miles).toBeLessThan(1); expect(o.steps.length).toBeGreaterThan(1); });
  it('explains when there is no road nearby', async () => { await expect(routes(P.newark, [40.2, -73.2])).rejects.toThrow(/no road near your destination/); });
});
describe('toll road trips', () => {
  // Every trip the planner can put in a route has to be billed as one trip, at the published price between those two exits.
  it.each(['njtp', 'nyst', 'patp', 'pa43', 'pa66', 'pa376', 'pa576'])('%s bills each pair of exits once, at the published toll', cid => {
    const { links, M, n } = engine.planner, trips = (engine.planner as any).trips.flat() as { cid: string; a: string; b: string; path: number[] }[], pairs = new Set<string>(), w = wall(NOON);
    for (const tag of [NY, { issuer: 'NJ', mounted: true }, { issuer: 'NONE', mounted: true }] as Tag[]) for (const t of trips) {
      if (t.cid !== cid || !t.a) continue; const meets: Meets = { hits: [], zone: null }; let at = 0; t.path.forEach((l, i) => { if (i) at += M[t.path[i - 1] * n + l] / 10; for (const h of links[l].hits) meets.hits.push({ ...h, at: at + h.at }); at += links[l].time / 10; });
      const items = priceRoute(meets, NOON, tag).items.filter(i => i.agency !== 'other'), want = quote(cid, t.a, t.b, tag, w)?.cents ?? 0;
      expect(items.length, `${cid} ${t.a} to ${t.b}: ${items.map(i => i.detail)}`).toBeLessThanOrEqual(1); expect(items[0]?.cents ?? 0, `${cid} ${t.a} to ${t.b} (${tag.issuer})`).toBe(want); pairs.add(`${t.a}>${t.b}`);
    }
    const k = Object.keys(CORRIDORS[cid].nodes).length; expect(pairs.size).toBeGreaterThan(k * (k - 1) * .3);
  });
});
