import { UNKNOWN_CENTS } from '../shared/tolls.ts';
import type { RouteOption, TollItem } from '../shared/types.ts';

/** Values of time ($/hour) routes are compared at; the slider stays inside this range. */
export const VOT = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
/** An hour of a truck is worth more, and its tolls are several times a car's. */
export const TRUCK_VOT = VOT.map(v => v * 2);
export interface Offer { seconds: number; weight: number }
export const weigh = (items: TollItem[]) => items.reduce((s, i) => s + (i.unknown ? UNKNOWN_CENTS : i.cents), 0);
const cost = (o: Offer, v: number) => o.weight + o.seconds / 36 * v;

/** Keep drives nobody beats on both time and tolls, then only those that are best, or nearly best, for some value of time. */
export function frontier<T extends Offer>(all: T[], max = 7, vots = VOT): T[] {
  const s = [...all].sort((a, b) => a.seconds - b.seconds || a.weight - b.weight), pareto: T[] = [];
  for (const o of s) if (!pareto.length || o.weight <= pareto.at(-1)!.weight - 25) pareto.push(o);
  if (!pareto.length) return [];
  const low = vots.map(v => Math.min(...pareto.map(o => cost(o, v)))), regret = (o: T) => Math.min(...vots.map((v, i) => cost(o, v) - low[i]));
  const useful = pareto.filter(o => regret(o) < 1), cheapest = pareto.at(-1)!;
  // The cheapest drive is always worth seeing unless it is an absurd detour.
  if (!useful.includes(cheapest) && cheapest.seconds < pareto[0].seconds * 2 + 1200) useful.push(cheapest);
  const close = pareto.filter(o => !useful.includes(o) && regret(o) < 300).sort((a, b) => regret(a) - regret(b));
  return [...useful, ...close.slice(0, Math.max(0, max - useful.length))].sort((a, b) => a.seconds - b.seconds);
}

const brief = (x: string) => x.replace('New York State Thruway', 'NYS Thruway').replace('New Jersey Turnpike', 'NJ Turnpike').replace('Pennsylvania Turnpike', 'PA Turnpike');
const pretty = (x: string) => x.replace(/^(I|US|NY|NJ|PA|CT|DE) (\d+\w?)( (North|South|East|West))?$/, '$1-$2');
/** `roads`: the drive's roads, longest first. */
export function nameOf(roads: string[], items: TollItem[]): string {
  const main = items.filter(i => i.agency !== 'crz' && i.agency !== 'gsp'), top = [...main].sort((a, b) => b.cents - a.cents).slice(0, 3), big = main.filter(i => top.includes(i)).map(i => brief(i.label));   // the tolls that matter most, in the order they come
  const known = /Thruway|Turnpike|Tunnel|Bridge|Crossing/, rest = roads.map(pretty).filter(x => !big.length || !known.test(x));
  return [...new Set([...big, ...rest])].slice(0, Math.max(2, new Set(big).size)).join(' + ') || 'Local streets';
}
/** Give routes that share a name the detail that separates them: turnpike exits, else a road the others don't use. */
export function tellApart(list: (RouteOption & { roads: string[] })[]): RouteOption[] {
  const exits = (o: RouteOption) => o.receipt.items.flatMap(i => { const m = i.detail.match(/^Exit (\S+) .*→ Exit (\S+) /); return m ? [`${brief(i.label)} exits ${m[1]} to ${m[2]}`] : []; }).join(', ');
  const taken = new Set<string>();
  return list.map(({ roads, ...o }) => {
    const twins = list.filter(x => x.id !== o.id && x.name === o.name), first = o.name.split(' + ')[0]; let name = o.name;
    if (twins.length) { const mine = exits(o), own = roads.map(pretty).find(r => !o.name.includes(r) && twins.every(t => !t.roads.map(pretty).includes(r))); name = mine && twins.every(t => exits(t) !== mine) ? (mine.startsWith(first) ? mine : `${first}, ${mine}`) : own ? `${first} + ${own}` : name; }
    for (const r of roads.map(pretty)) { if (!taken.has(name)) break; if (!name.includes(r)) name = `${o.name}, ${r}`; } taken.add(name); return { ...o, name };
  });
}
