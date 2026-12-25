import { expect, it } from 'vitest';
import type { Place } from '../shared/types.ts';
import { placesOf, remember, withPast, type Trip } from '../web/src/recent.ts';
const p = (name: string, lat: number, detail = ''): Place => ({ name, detail, lat, lon: -74 }), home = p('12 Oak Street', 40.1, 'Edison, New Jersey'), jfk = p('JFK Airport', 40.6), work = p('Grand Central Terminal', 40.7);
it('keeps recent trips newest first, once each, whichever way they were driven', () => {
  let t: Trip[] = []; for (const [a, b] of [[home, work], [home, jfk], [work, home]]) t = remember(t, a, b);
  expect(t.map(x => `${x.from.name} > ${x.to.name}`)).toEqual(['Grand Central Terminal > 12 Oak Street', '12 Oak Street > JFK Airport']);
  for (let i = 0; i < 20; i++) t = remember(t, home, p(`Stop ${i}`, 41 + i)); expect(t.length).toBe(8);
});
it('lists each past place once and leaves out the ones in use', () => { const t = remember(remember([], home, work), home, jfk); expect(placesOf(t, [work, null]).map(x => x.name)).toEqual(['JFK Airport', '12 Oak Street']); });
it('puts matching past places ahead of search results without repeats', () => { expect(withPast('oak edi', [jfk, home], [p('Oakland', 42), home]).map(x => x.name)).toEqual(['12 Oak Street', 'Oakland']); });
