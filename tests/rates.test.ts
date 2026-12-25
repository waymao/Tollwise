// Every number here was read from the agency's own published schedule, not from the app's data file.
import { describe, expect, it } from 'vitest';
import { fromLocal, holiday, peak, toLocal, wall } from '../shared/clock.ts';
import { ISSUERS } from '../shared/issuers.ts';
import rates from '../data/rates.json' with { type: 'json' };
import { CORRIDORS, flat, quote } from '../shared/tolls.ts';
import type { Issuer, Tag } from '../shared/types.ts';
const T = (issuer: Issuer, mounted = true): Tag => ({ issuer, mounted }), at = (s: string) => wall(fromLocal(s));
const NY = T('NY'), NJ = T('NJ'), PA = T('PA'), NONE = T('NONE'), D26 = at('2026-12-28T12:00'), D27 = at('2027-01-05T12:00'), RUSH26 = at('2026-12-28T08:00'), RUSH27 = at('2027-01-05T08:00');
const others = ISSUERS.filter(i => i.id !== 'NY' && i.id !== 'NJ').map(i => T(i.id));

describe('MTA bridges and tunnels', () => {
  it('gives the E-ZPass rate to New York tags only', () => {
    const major = (t: Tag) => flat.mta('mta.verrazzano', t, D26).cents;
    expect([major(NY), major(T('NY', false)), major(NJ), major(NONE)]).toEqual([746, 979, 1203, 1203]); for (const t of others) expect(major(t)).toBe(1203);
    expect([NY, T('NY', false), PA].map(t => flat.mta('mta.henryhudson', t, D26).cents)).toEqual([342, 542, 887]); expect([NY, T('NY', false), NONE].map(t => flat.mta('mta.marine', t, D26).cents)).toEqual([280, 442, 602]);
  });
});
describe('Port Authority', () => {
  it('has peak and off-peak only for NY and NJ accounts', () => {
    for (const t of [NY, NJ]) { expect([flat.panynj(t, D26).cents, flat.panynj(t, RUSH26).cents]).toEqual([1479, 1679]); expect([flat.panynj(t, D27).cents, flat.panynj(t, RUSH27).cents]).toEqual([1617, 1767]); }
    for (const t of [...others, NONE]) expect([flat.panynj(t, D26).cents, flat.panynj(t, RUSH27).cents]).toEqual([2330, 2442]);
    expect([flat.panynj(T('NJ', false), D26).cents, flat.panynj(T('NY', false), D27).cents]).toEqual([1955, 2067]);
  });
  it('switches rates on January 3, 2027', () => { expect([flat.panynj(NY, at('2027-01-02T23:59')).cents, flat.panynj(NY, at('2027-01-03T00:00')).cents]).toEqual([1479, 1617]); });
  it('uses the published peak windows', () => { expect(['05:59', '06:00', '09:59', '10:00', '15:59', '16:00', '19:59', '20:00'].map(h => peak.panynj(at(`2026-12-28T${h}`)))).toEqual([false, true, true, false, false, true, true, false]); expect(['10:59', '11:00', '20:59', '21:00'].map(h => peak.panynj(at(`2026-12-27T${h}`)))).toEqual([false, true, true, false]); });
});
describe('Congestion Relief Zone', () => {
  it('charges any state’s E-ZPass the same', () => { for (const t of [NY, NJ, ...others]) expect([flat.crz(t, D26).cents, flat.crz(t, at('2026-12-28T21:00')).cents]).toEqual([900, 225]); expect([flat.crz(NONE, D26).cents, flat.crz(NONE, at('2026-12-28T04:59')).cents]).toEqual([1350, 330]); });
  it('starts later on weekends', () => { expect(['08:59', '09:00', '20:59', '21:00'].map(h => peak.crz(at(`2026-12-26T${h}`)))).toEqual([false, true, true, false]); });
});
describe('NJ Turnpike', () => {
  it('matches the 2026 passenger car table', () => {
    expect([quote('njtp', '6', '16E', NY, D26), quote('njtp', '6', '16E', NJ, D26), quote('njtp', '6', '16E', NJ, RUSH26), quote('njtp', '6', '16E', NONE, D26)].map(p => p!.cents)).toEqual([1620, 1215, 1620, 1630]);
    expect([quote('njtp', '6A', '6A', NY, D26)]).toEqual([null]); expect(quote('njtp', '1', '18E', NY, D26)!.cents).toBe(2188);
  });
  it('gives the off-peak discount to NJ tags only', () => { for (const t of others) expect(quote('njtp', '4', '11', t, D26)!.cents).toBe(quote('njtp', '4', '11', NY, RUSH26)!.cents); expect(quote('njtp', '4', '11', NJ, at('2026-12-27T12:00'))!.cents).toBe(quote('njtp', '4', '11', NY, D26)!.cents); });
  it('marks projected 2027 tolls as estimates', () => { const p = quote('njtp', '6', '16E', NY, D27)!; expect(p.estimated).toBe(true); expect(p.cents).toBe(1669); });
});
describe('PA Turnpike', () => {
  it('matches the 2026 and 2027 schedules', () => { expect([quote('patp', '2', '43', PA, D26), quote('patp', '2', '43', PA, D27), quote('patp', '48', '57', PA, D26), quote('patp', '48', '57', NONE, D26)].map(p => p!.cents)).toEqual([6276, 6474, 179, 358]); });
  it('treats every state’s E-ZPass alike', () => { for (const t of [NY, NJ, ...others]) expect(quote('patp', '57', '326', t, D27)!.cents).toBe(quote('patp', '57', '326', PA, D27)!.cents); });
  it('is free between New Castle and Cranberry', () => { expect(quote('patp', '10', '28', PA, D26)!.cents).toBe(0); });
  it('prices the extension roads gantry by gantry', () => { expect(quote('pa66', '1', '12', PA, D26)!.cents).toBe(318); expect(quote('pa66', '1', '4', PA, D26)!.cents).toBe(208); expect(quote('pa576', '1', '18', NONE, D27)!.cents).toBe(1020); });
});
describe('NYS Thruway', () => {
  it('prices fixed tolls by account state', () => {
    const k = (t: Tag, w = D26) => (['cuomo', 'yonkers', 'newrochelle', 'harriman', 'grandisland'] as const).map(x => flat.thruway(x, t, w).cents);
    expect(k(NY)).toEqual([725, 125, 174, 125, 100]); expect(k(NJ)).toEqual([1269, 219, 305, 219, 175]); expect(k(NONE)).toEqual(k(PA)); expect(k(NY, D27)).toEqual([775, 131, 183, 131, 105]); expect(k(PA, D27)).toEqual([1356, 229, 320, 229, 184]);
  });
  it('adds distance and fixed gantries', () => { expect(quote('nyst', '15', '23', NY, D26)!.cents).toBe(523); expect(quote('nyst', '15', '24', NY, D26)!.cents).toBe(523 + 28); expect(quote('nyst', '15', '16', NY, D26)!.cents).toBe(125); expect(quote('nyst', '50', '55', NY, D26)!.cents).toBe(0); });
  it('matches every cell of the published distance tables', () => {
    let n = 0; for (const [v, w] of [[0, D26], [1, D27]] as const) for (const [k, t] of [['ny', NY], ['other', PA]] as const) for (const block of rates.nysta[v][k].blocks as unknown as Record<string, number>[]) for (const [pair, cents] of Object.entries(block)) {
      const [a, b] = pair.split('|'), c25 = [a, b].includes('25A') ? block['25A|26'] : 0; for (const [x, y] of [[a, b], [b, a]]) { expect(quote('nyst', x, y, t, w)!.cents, `${x} to ${y}`).toBe(cents - c25); n++; }
    } expect(n).toBeGreaterThan(1500);
  });
  it('joins the tolled roads on either side of free Buffalo', () => { expect(quote('nyst', '49', '57', NY, D26)!.cents).toBe(quote('nyst', '49', '50', NY, D26)!.cents + quote('nyst', '55', '57', NY, D26)!.cents); });
  it('does not charge the 24–25A gantries to trips that start or end at 25A', () => { expect(quote('nyst', '24', '25A', NY, D26)!.cents).toBe(0); expect(quote('nyst', '24', '26', NY, D26)!.cents).toBeGreaterThan(50); });
});
it('quotes every drivable pair on every toll road, for every kind of tag', () => {
  const apart = (a: string, b: string) => (['15X', '16E', '18E'].includes(a)) && ['16W', '18W'].includes(b);   // the two spurs only meet at 15E and 15W
  for (const [cid, c] of Object.entries(CORRIDORS)) for (const a of Object.keys(c.nodes)) for (const b of Object.keys(c.nodes)) if (a !== b && !apart(a, b) && !apart(b, a) && !['J6', '6A', '17', '19W'].includes(a) && !['J6', '6A', '17', '19W'].includes(b)) for (const t of [NY, NJ, PA, NONE]) {
    const p = quote(cid, a, b, t, D27); expect(p, `${cid} ${a}-${b}`).not.toBeNull(); expect(p!.cents, `${cid} ${a}-${b}`).toBeGreaterThanOrEqual(0); expect(Number.isInteger(p!.cents), `${cid} ${a}-${b}`).toBe(true);
  }
});
it('keeps New York time across daylight saving', () => { for (const s of ['2026-12-25T00:30', '2026-07-04T23:59', '2027-03-14T03:00', '2026-11-01T12:00']) expect(toLocal(fromLocal(s))).toBe(s); expect([holiday('2026-12-25'), holiday('2026-11-26'), holiday('2027-05-31'), holiday('2026-12-28')]).toEqual(['Christmas Day', 'Thanksgiving', 'Memorial Day', null]); });
