import type { LatLon, Step } from '../shared/types.ts';
import { RAMP, ROUND, SERVICE } from './codec.ts';
import type { Net } from './net.ts';
import { degrees, turnAngle } from './turns.ts';

/** One road of a finished drive: where it starts on the drawn line, and how long it takes including the turn onto it. */
export interface Leg { s: number; idx: number; metres: number; seconds: number }
const LONG: Record<string, string> = { NJTP: 'New Jersey Turnpike', GSP: 'Garden State Parkway' };
const pretty = (x: string) => LONG[x] ?? x.replace(/\b(I|US|NY|NJ|PA|CT|DE|CR) (\d+\w?)\b/g, '$1-$2');
const parts = (n: string) => n.split('/').filter(Boolean), bare = (x: string) => x.replace(/ (North|South|East|West)$/, '');
const title = (n: string) => { const p = parts(n), q = p.filter((x, i) => !p.some((y, j) => j !== i && y !== x && y.startsWith(x + ' '))); return q.slice(0, 2).map(pretty).join(' / '); };
const list = (x: string) => x.split('/').filter(Boolean).map(pretty).join(' / ');
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'], ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function directions(net: Net, legs: Leg[], shape: LatLon[]): Step[] {
  const n = legs.length, kind = legs.map(l => net.kind(l.s >> 1)), name = legs.map(l => net.name(l.s >> 1)), ramp = (i: number) => !!(kind[i] & RAMP) && !(kind[i] & ROUND), big = (i: number) => (kind[i] & 7) <= 1 && !(kind[i] & RAMP);
  const enter = (i: number) => degrees(net.turn[legs[i].s] & 255), arrive = (i: number) => (net.turn[legs[i].s] >> 8) & 255, angle = (i: number, j: number) => turnAngle(arrive(i), net.turn[legs[j].s] & 255);
  const same = (a: string, b: string) => { const p = parts(a).map(bare), q = parts(b).map(bare); return !p.length && !q.length || p.some(x => q.includes(x)); };
  /** angles of the other roads a driver could take where road i ends, besides turning back */
  const others = (i: number) => { const out: { a: number; k: number }[] = [], v = net.dst[legs[i].s]; net.leaving(v, t => { if (t === legs[i + 1].s || (t ^ 1) === legs[i].s || !net.drivable(t) || ((net.turn[t] >> 16) & 7) === ((net.turn[legs[i + 1].s] >> 16) & 7) || ((net.turn[t] >> 16) & 7) === ((net.turn[legs[i].s] >> 19) & 7)) return; const a = turnAngle(arrive(i), net.turn[t] & 255); out.push({ a: a > 180 ? a - 360 : a, k: net.kind(t >> 1) }); }); return out; };
  const signed = (a: number) => (a > 180 ? a - 360 : a);
  const steps: { text: string; type: number; at: number }[] = [], say = (at: number, type: number, text: string) => steps.push({ at, type, text: text + '.' });
  const onto = (i: number, word = ' onto ') => (name[i] ? word + title(name[i]) : '');
  const turn = (at: number, a: number, i: number) => {
    const d = Math.abs(a), side = a > 0 ? 'right' : 'left', R = a > 0;
    if (d < 30) say(at, 8, `Continue${onto(i)}`); else if (d < 45) say(at, R ? 9 : 16, `Bear ${side}${onto(i)}`); else if (d < 136) say(at, R ? 10 : 15, `Turn ${side}${onto(i)}`); else if (d < 160) say(at, R ? 11 : 14, `Make a sharp ${side}${onto(i)}`); else say(at, 13, `Make a U-turn${onto(i)}`);
  };
  const sign = (i: number) => { const [exit = '', on = '', toward = ''] = net.sign(legs[i].s).split('|'); return { exit, on, toward, any: !!(exit || on || toward) }; };
  const where = (i: number, end: number) => { const s = sign(i), to = s.on ? ` onto ${list(s.on)}` : end < n && name[end] ? onto(end) : ''; return to + (s.toward ? ` toward ${list(s.toward)}` : ''); };

  say(0, 1, `Head ${COMPASS[Math.round(bearing(shape) / 45) % 8]}${onto(0, ' on ')}`);
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1, a = signed(angle(i, j));
    if (kind[j] & ROUND && !(kind[i] & ROUND)) {
      let e = j, exits = 0; while (e < n && kind[e] & ROUND) { if (e + 1 < n) { const v = net.dst[legs[e].s], arms = new Set<number>(); net.leaving(v, t => { if (net.drivable(t) && !(net.kind(t >> 1) & (ROUND | SERVICE))) arms.add((net.turn[t] >> 16) & 7); }); arms.delete((net.turn[legs[e].s] >> 19) & 7); exits += kind[e + 1] & ROUND ? arms.size : 1; } e++; }
      if (e < n) say(j, 26, `At the roundabout, take the ${ORDINAL[Math.min(7, Math.max(0, exits - 1))]} exit${onto(e)}`); i = e - 1; continue;
    }
    if (ramp(j) && !ramp(i)) {
      let e = j, len = 0; while (e < n && ramp(e)) len += legs[e++].metres;
      if (!big(i) && len < 200 && e < n && !big(e)) { // a turning lane, not a real ramp
        const t = signed((enter(e) - (degrees(arrive(i)) + 180) + 720) % 360); if (Math.abs(t) >= 30 || !same(name[i], name[e])) turn(j, t, e); i = e - 1; continue;
      }
      const s = sign(j), right = a >= 0 ? others(i).every(o => o.a <= a) : !others(i).some(o => o.a > a);
      if (big(i)) say(j, right ? 20 : 21, `Take ${s.exit ? `exit ${s.exit}` : 'the exit'}${right ? '' : ' on the left'}${where(j, e)}`);
      else if (Math.abs(a) > 45) say(j, a > 0 ? 18 : 19, `Turn ${a > 0 ? 'right' : 'left'} onto the ramp${where(j, e).replace(' onto ', ' to ')}`); else say(j, 17, `Take the ramp${where(j, e)}`);
      continue;
    }
    if (ramp(i) && ramp(j)) {
      const o = others(i).filter(x => Math.abs(x.a - a) < 70), s = sign(j); if (!o.length || !s.any && Math.abs(a) < 8 && o.every(x => Math.abs(x.a) > 25)) continue; let e = j; while (e < n && ramp(e)) e++;
      const right = o.every(x => x.a < a), left = o.every(x => x.a > a); say(j, right ? 23 : left ? 24 : 22, `Keep ${right ? 'right' : left ? 'left' : 'straight'}${s.exit ? ` at exit ${s.exit}` : ''}${where(j, e)}`); continue;
    }
    if (ramp(i) && big(j)) { say(j, 25, `Merge${onto(j)}`); continue; }
    if (big(i) && big(j)) {
      const o = others(i).filter(x => (x.k & 7) <= 1 && !(x.k & RAMP) && Math.abs(x.a - a) < 70);
      if (o.length) { const right = o.every(x => x.a < a), keep = same(name[i], name[j]); if (sign(j).any || !keep) say(j, right ? 23 : 24, `Keep ${right ? 'right' : 'left'}${keep ? ` to stay on ${title(name[j])}` : where(j, j)}`); continue; }
      if (!same(name[i], name[j]) && name[j]) turn(j, Math.abs(a) < 45 ? 0 : a, j); continue;
    }
    if (ramp(i) || !same(name[i], name[j])) { if (name[j] || Math.abs(a) >= 45 || ramp(i)) turn(j, a, j); continue; }
    if (Math.abs(a) >= 50 && others(i).length) { if (name[j]) say(j, a > 0 ? 10 : 15, `Turn ${a > 0 ? 'right' : 'left'} to stay on ${title(name[j])}`); else turn(j, a, j); }
  }
  const metres = (k: number) => legs.slice(steps[k].at, steps[k + 1]?.at ?? n).reduce((s, l) => s + l.metres, 0);
  // Very short name changes only add noise.
  for (let k = steps.length - 1; k > 0; k--) if (steps[k].type === 8 && metres(k) < 160 || steps[k].type === 8 && steps[k].text === 'Continue.') steps.splice(k, 1);
  const out = steps.map((s, k): Step => ({ text: s.text, type: s.type, miles: metres(k) / 1609.344, seconds: legs.slice(s.at, steps[k + 1]?.at ?? n).reduce((t, l) => t + l.seconds, 0), at: shape[legs[s.at].idx], idx: legs[s.at].idx }));
  return [...out, { text: 'Arrive at your destination.', type: 4, miles: 0, seconds: 0, at: shape.at(-1)!, idx: shape.length - 1 }];
}
/** Compass direction of the first 30 metres or so. */
function bearing(p: LatLon[]): number { const k = Math.cos(p[0][0] * Math.PI / 180); let q = p[1] ?? p[0]; for (const x of p) { q = x; if (Math.hypot(x[0] - p[0][0], (x[1] - p[0][1]) * k) > 3e-4) break; } return (Math.atan2((q[1] - p[0][1]) * k, q[0] - p[0][0]) * 180 / Math.PI + 360) % 360; }
