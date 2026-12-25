// Truck tolls were read from the agencies' own published schedules, not from the app's data file.
import { beforeAll, describe, expect, it } from 'vitest';
import truckRates from '../data/rates-truck.json' with { type: 'json' };
import { fromLocal, night, step, wall } from '../shared/clock.ts';
import { flat, quote, setTruckRates } from '../shared/tolls.ts';
import type { Issuer, LatLon, Tag, Truck } from '../shared/types.ts';
import { engine, NOON, routes } from './roads.ts';
const T = (truck?: Truck, issuer: Issuer = 'NY', mounted = true): Tag => ({ issuer, mounted, truck }), at = (s: string) => wall(fromLocal(s)), D = at('2026-12-28T12:00'), AXLES: Truck[] = [2, 3, 4, 5, 6];
beforeAll(() => setTruckRates(truckRates));

describe('truck tolls', () => {
  it('match the MTA truck table', () => {
    expect(AXLES.map(a => flat.mta('mta.verrazzano', T(a), D).cents)).toEqual([1349, 2210, 2826, 3684, 4298]); expect(AXLES.map(a => flat.mta('mta.qmt', T(a, 'NJ'), D).cents)).toEqual([2407, 3962, 4954, 6510, 7500]);
    expect(flat.mta('mta.verrazzano', T(5, 'NY', false), D).cents).toBe(5119);
  });
  it('match the Port Authority table, with its overnight rate', () => {
    expect(['12:00', '08:00', '23:00'].map(h => flat.panynj(T(5), at(`2026-12-28T${h}`)).cents)).toEqual([10835, 11335, 10085]); expect([T(5, 'PA'), T(5, 'NY', false)].map(t => flat.panynj(t, D).cents)).toEqual([12835, 12085]);
    // Sunday to Thursday nights: Sunday 10 PM counts, Friday 10 PM does not, Friday 5 AM still does.
    expect(['2026-12-27T21:59', '2026-12-27T22:00', '2026-12-25T05:59', '2026-12-25T06:00', '2026-12-25T22:00', '2026-12-27T05:00', '2026-12-28T05:00'].map(x => night(at(x)))).toEqual([false, true, true, false, false, false, true]);
    expect(flat.panynj({ issuer: 'NY', mounted: true }, at('2026-12-28T23:00')).cents).toBe(1479);
  });
  it('match the other bridges, per axle', () => {
    expect(AXLES.map(a => flat.simple('drjtbc', T(a), D).cents)).toEqual([1300, 1950, 2600, 3250, 3900]); expect(AXLES.map(a => flat.simple('drpa', T(a), D).cents)).toEqual([1800, 2700, 3600, 4500, 5400]); expect(AXLES.map(a => flat.simple('nysba', T(a), D).cents)).toEqual([610, 915, 1220, 1525, 1830]);
  });
  it('step up and down around the Thruway peaks', () => {
    expect(['06:14', '06:15', '06:30', '06:45', '07:00', '08:59', '09:00', '09:15', '09:30', '09:45'].map(h => step.cuomo(at(`2026-12-28T${h}`)))).toEqual([0, 1, 2, 3, 4, 4, 3, 2, 1, 0]); expect(['15:14', '15:15', '16:00', '17:59', '18:00', '18:45'].map(h => step.spring(at(`2026-12-28T${h}`)))).toEqual([0, 1, 4, 4, 3, 0]);
    expect(step.cuomo(at('2026-12-26T08:00'))).toBe(0); expect(flat.thruway('cuomo', T(5), at('2026-12-28T08:00')).cents).toBe(2 * flat.thruway('cuomo', T(5), D).cents);
    expect(flat.thruway('spring', T(), D).cents).toBe(0); expect(flat.thruway('spring', T(5), D).cents).toBeGreaterThan(0);
  });
  it('charge small and large trucks in the congestion zone', () => { expect([2, 3, 4, 6].map(a => flat.crz(T(a as Truck), D).cents)).toEqual([1440, 1440, 2160, 2160]); expect(flat.crz(T(5, 'NONE'), D).cents).toBe(3240); });
  it('never cost less with more axles, and never less than a car', () => {
    for (const [c, a, b] of [['njtp', '6', '16E'], ['patp', '57', '326'], ['nyst', '16', '24']]) for (const d of [D, at('2027-01-05T12:00')]) { const p = [T(), ...AXLES.map(x => T(x))].map(t => quote(c, a, b, t, d)!.cents); for (let i = 1; i < p.length; i++) expect(p[i], `${c} ${p}`).toBeGreaterThanOrEqual(p[i - 1]); }
  });
});

const newark: LatLon = [40.7347, -74.1642], tribeca: LatLon = [40.7195, -74.0060], princeton: LatLon = [40.3431, -74.6551], jfk: LatLon = [40.6446, -73.7826], philly: LatLon = [39.9526, -75.1652], city: LatLon = [40.7268, -73.6343], paramus: LatLon = [40.9445, -74.0754], toms: LatLon = [39.9537, -74.1979];
describe('truck routes', () => {
  it('let small trucks use the Holland Tunnel and send large ones to the George Washington Bridge', async () => {
    const labels = async (t: Truck) => (await routes(newark, tribeca, T(t)))[0].receipt.items.map(i => i.label); expect(await labels(2)).toContain('Holland Tunnel'); expect(await labels(5)).toContain('George Washington Bridge');
    for (const o of await routes(newark, tribeca, T(5))) expect(o.receipt.items.some(i => /Tunnel/.test(i.label)), o.name).toBe(false);
  });
  it('stay off parkways', async () => {
    const parkway = /(onto|on) (?:(?!toward).)*((State|Belt|Cross Island|Hutchinson River|Henry Hudson|Merritt|Palisades Interstate|Bronx River|Saw Mill River|Cross County) Parkway|FDR Drive)/;
    for (const [a, b] of [[city, philly], [jfk, paramus], [toms, paramus], [princeton, jfk]]) for (const t of [2, 5] as Truck[]) for (const o of await routes(a, b, T(t))) for (const s of o.steps) if (s.miles > .3 && parkway.test(s.text)) expect(/Garden State/.test(s.text) && s.at[0] < 40.29, `${t} axles: ${s.text}`).toBe(true);
    for (const o of await routes(toms, paramus, T(5))) for (const i of o.receipt.items) expect(i.label).not.toMatch(/Union|Essex|Bergen|Raritan/);
  });
  it('open the Staten Island bridges and the PA Turnpike to tractor-trailers', async () => {
    expect((await routes(princeton, jfk, T(5)))[0].receipt.items.map(i => i.label)).toEqual(expect.arrayContaining(['Outerbridge Crossing', 'Verrazzano-Narrows Bridge']));
    expect((await routes([39.9489, -75.15], [40.4416, -80.0079], T(5)))[0].receipt.items.map(i => i.label)).toContain('Pennsylvania Turnpike');
  });
  it('charge the congestion zone at every entry, and leave car routes alone afterwards', async () => {
    const paid = (tag: Tag) => routes([40.7736, -73.9566], [40.7514, -73.995], tag, NOON, true), zone = (o: Awaited<ReturnType<typeof paid>>) => o[0].receipt.items.filter(i => i.agency === 'crz').map(i => i.cents);
    const before = await routes(princeton, jfk); expect(zone(await paid(T(5)))).toEqual([2160]); expect(zone(await paid(T()))).toEqual([0]);
    expect((await routes(princeton, jfk)).map(o => [o.id, o.seconds, o.receipt.cents])).toEqual(before.map(o => [o.id, o.seconds, o.receipt.cents])); expect(engine.net.vehicle).toBe(0);
  });
});
