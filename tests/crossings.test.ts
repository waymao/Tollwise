// Drives every crossing in both directions on the road files the browser uses.
import { describe, expect, it } from 'vitest';
import { fromLocal } from '../shared/clock.ts';
import type { LatLon, TollItem } from '../shared/types.ts';
import { engine, NOON, NY, routes } from './roads.ts';
const drive = async (a: LatLon, b: LatLon, tag = NY, t = NOON): Promise<TollItem[]> => (await routes(a, b, tag, t))[0].receipt.items;
/** [name, tolled-side start, far side, cents toward b, cents back, fixed-toll label] */
const X: [string, LatLon, LatLon, number, number][] = [
  ['George Washington Bridge', [40.8545, -73.9660], [40.8480, -73.9350], 1479, 0], ['Lincoln Tunnel', [40.7690, -74.0215], [40.7575, -73.9940], 1479, 0], ['Holland Tunnel', [40.7290, -74.0370], [40.7245, -74.0060], 1479, 0],
  ['Goethals Bridge', [40.6440, -74.2060], [40.6255, -74.1760], 1479, 0], ['Bayonne Bridge', [40.6560, -74.1220], [40.6320, -74.1500], 1479, 0], ['Outerbridge Crossing', [40.5290, -74.2720], [40.5330, -74.2250], 1479, 0],
  ['Gov. Mario M. Cuomo Bridge', [41.0905, -73.9230], [41.0710, -73.8600], 725, 0],
  ['RFK (Triborough) Bridge', [40.7730, -73.9200], [40.8060, -73.9200], 746, 746], ['Bronx–Whitestone Bridge', [40.8290, -73.8350], [40.7880, -73.8230], 746, 746], ['Throgs Neck Bridge', [40.8230, -73.8180], [40.7790, -73.7800], 746, 746],
  ['Verrazzano-Narrows Bridge', [40.6030, -74.0700], [40.6150, -74.0290], 746, 746], ['Queens-Midtown Tunnel', [40.7420, -73.9500], [40.7455, -73.9760], 746, 746], ['Hugh L. Carey Tunnel', [40.6790, -74.0060], [40.7080, -74.0160], 746, 746],
  ['Henry Hudson Bridge', [40.8480, -73.9400], [40.9010, -73.9080], 342, 342], ['Cross Bay Bridge', [40.6080, -73.8190], [40.5850, -73.8160], 280, 280], ['Marine Parkway Bridge', [40.5900, -73.9000], [40.5660, -73.8870], 280, 280],
  ['Bear Mountain Bridge', [41.3130, -73.9900], [41.3180, -73.9700], 165, 0], ['Newburgh–Beacon Bridge', [41.5200, -74.0200], [41.5060, -73.9650], 165, 0], ['Ben Franklin Bridge', [39.9440, -75.1080], [39.9560, -75.1450], 600, 0], ['Walt Whitman Bridge', [39.9000, -75.1030], [39.9120, -75.1560], 600, 0],
];
const zone = (i: TollItem[]) => i.filter(x => x.agency === 'crz').map(x => x.cents);
describe('crossings', () => {
  it.each(X)('%s', async (name, a, b, there, back) => {
    const plain = (x: string) => x.replace(/[–-]/g, '-'), sum = (i: TollItem[]) => i.filter(x => plain(x.label) === plain(name)).map(x => x.cents), go = await drive(a, b), ret = await drive(b, a);
    expect(sum(go), `toward: ${go.map(i => i.label)}`).toEqual([there]); expect(sum(ret), `back: ${ret.map(i => i.label)}`).toEqual(back ? [back] : []);
  });
  it('charges the toll lanes beside the main Parkway plazas too', async () => {
    const at = (g: string) => engine.planner.links.filter(l => l.points.includes(g)).length; for (const g of ['gsp.union.side', 'gsp.bergen.side', 'gsp.capemay.side']) expect(at(g), g).toBeGreaterThan(0);
    const [o] = await routes([40.5576, -74.2846], [40.7065, -74.2360]); expect(o.receipt.items.map(i => i.label)).toEqual(['Union toll plaza']);   // Parkway north, then I-78 east
  });
  it('charges the zone once on the way in, and never on the way out or inside', async () => {
    const ues: LatLon = [40.7736, -73.9566], penn: LatLon = [40.7514, -73.995], soho: LatLon = [40.7233, -74.0003];
    expect(zone(await drive(ues, penn))).toEqual([900]); expect(zone(await drive(penn, ues))).toEqual([]); expect((await routes(penn, soho)).at(-1)!.receipt.cents).toBe(0);
    const paid = await routes(ues, penn, NY, NOON, true); expect(paid[0].receipt.cents).toBe(0);
  });
  it('leaves the FDR Drive, West Side Highway and Battery Underpass free', async () => {
    const ues: LatLon = [40.7726, -73.9480], bk: LatLon = [40.6930, -73.9900], uws: LatLon = [40.7830, -73.9830], redhook: LatLon = [40.6790, -74.0060];
    for (const [a, b] of [[ues, bk], [bk, ues], [uws, redhook], [redhook, uws]]) { const free = (await routes(a, b)).at(-1)!; expect(free.receipt.cents, `${a} to ${b}`).toBe(0); expect(free.miles).toBeLessThan(13); }
  });
  it('applies tunnel credits at peak with E-ZPass only', async () => {
    const nj: LatLon = [40.7690, -74.0215], mid: LatLon = [40.7540, -73.9870], lic: LatLon = [40.7420, -73.9500], e39: LatLon = [40.7490, -73.9790], late = fromLocal('2026-12-28T22:00');
    expect(zone(await drive(nj, mid))).toEqual([600]); expect(zone(await drive(lic, e39))).toEqual([750]); expect(zone(await drive(nj, mid, NY, late))).toEqual([225]); expect(zone(await drive(nj, mid, { issuer: 'NONE', mounted: true }))).toEqual([1350]);
  });
});
