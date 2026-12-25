import { useMemo, useState } from 'react';
import { fromLocal, wall } from '../../shared/clock.ts';
import { priceRoute } from '../../shared/tolls.ts';
import type { RouteOption, Tag, TollOptions } from '../../shared/types.ts';
import { dur, money, total } from './util.ts';

const step = (span: number, n: number, nice: number[]) => nice.find(s => span / s <= n) ?? nice.at(-1)!;
/** Every route as time against toll, with the line of equal total cost at the chosen value of time. */
export function Tradeoff({ options, vot, selected, best, onSelect, onHover }: { options: RouteOption[]; vot: number; selected: string; best: string; onSelect: (id: string) => void; onHover: (id: string | null) => void }) {
  const [tip, setTip] = useState<string | null>(null), W = 372, H = 168, L = 34, R = 12, T = 12, B = 26;
  const mins = options.map(o => o.seconds / 60), tolls = options.map(o => o.receipt.cents / 100);
  const sx = step(Math.max(...mins) - Math.min(...mins), 4, [2, 5, 10, 15, 30, 60, 120, 240]), sy = step(Math.max(...tolls), 4, [1, 2, 5, 10, 20, 25, 50]);
  const x0 = Math.floor((Math.min(...mins) - sx * .3) / sx) * sx, x1 = Math.max(Math.ceil((Math.max(...mins) + sx * .2) / sx) * sx, x0 + sx), y1 = Math.max(Math.ceil(Math.max(...tolls) * 1.04 / sy) * sy, sy);
  const X = (m: number) => L + (m - x0) / (x1 - x0) * (W - L - R), Y = (d: number) => T + (1 - d / y1) * (H - T - B);
  const b = options.find(o => o.id === best)!, C = b.receipt.cents / 100 + b.seconds / 3600 * vot, at = (m: number) => C - m / 60 * vot, t = options.find(o => o.id === tip);
  const xs = Array.from({ length: Math.round((x1 - x0) / sx) + 1 }, (_, i) => x0 + i * sx), ys = Array.from({ length: Math.round(y1 / sy) + 1 }, (_, i) => i * sy);
  return (
    <figure className="chart">
      <figcaption>Toll against drive time <span><i className="dash" />Same total cost at ${vot}/hr</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Routes by drive time and toll">
        <defs><clipPath id="plot"><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath></defs>
        {ys.map(v => <g key={v}><line className="grid" x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} /><text x={L - 6} y={Y(v) + 3.5} textAnchor="end">${v}</text></g>)}
        {xs.map((v, i) => <text key={v} x={X(v)} y={H - 8} textAnchor={i === xs.length - 1 ? 'end' : 'middle'}>{v >= 60 ? dur(v * 60).replace(' hr', 'h').replace(' min', 'm') : `${v} min`}</text>)}
        <line className="iso" clipPath="url(#plot)" x1={X(x0)} y1={Y(at(x0))} x2={X(x1)} y2={Y(at(x1))} />
        {[...options].sort((a, c) => +(a.id === selected) - +(c.id === selected)).map(o => (
          <g key={o.id} className={'dot' + (o.id === selected ? ' on' : '')} role="button" tabIndex={0} aria-pressed={o.id === selected} aria-label={`${o.name}: ${dur(o.seconds)}, ${money(o.receipt.cents)} in tolls`}
            onClick={() => onSelect(o.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(o.id); } }}
            onMouseEnter={() => { setTip(o.id); onHover(o.id); }} onMouseLeave={() => { setTip(null); onHover(null); }} onFocus={() => setTip(o.id)} onBlur={() => setTip(null)}>
            <circle className="hit" cx={X(o.seconds / 60)} cy={Y(o.receipt.cents / 100)} r="14" /><circle className="mark" cx={X(o.seconds / 60)} cy={Y(o.receipt.cents / 100)} r={o.id === selected ? 7 : 5} />
          </g>))}
      </svg>
      {t && <div className="tip" style={{ left: `${Math.min(74, Math.max(26, X(t.seconds / 60) / W * 100))}%`, top: `${Y(t.receipt.cents / 100) / H * 100}%` }} data-below={Y(t.receipt.cents / 100) < 74 || undefined}><b>{dur(t.seconds)}, {money(t.receipt.cents)}</b><span>{t.name}</span><span>{money(total(t, vot))} with time at ${vot}/hr</span></div>}
    </figure>
  );
}

const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
/** The selected route's toll for each departure hour of the chosen day. */
export function HourStrip({ option, departMs, tag, opt, onPick }: { option: RouteOption; departMs: number; tag: Tag; opt: TollOptions; onPick: (local: string) => void }) {
  const [hover, setHover] = useState<number | null>(null), w = wall(departMs), now = Math.floor(w.minutes / 60);
  const cents = useMemo(() => Array.from({ length: 24 }, (_, h) => priceRoute(option.meets, fromLocal(`${w.date}T${String(h).padStart(2, '0')}:00`), tag, opt).cents), [option, w.date, tag, opt]);
  const max = Math.max(...cents), min = Math.min(...cents); if (max === 0) return null;
  if (max === min) return <p className="hours-flat">The toll is the same at any hour on this day.</p>;
  const here = option.receipt.cents, shown = hover ?? now, H = 44, runs: [number, number][] = [];
  cents.forEach((c, h) => { if (c === min) { const r = runs.at(-1); if (r && r[1] === h) r[1] = h + 1; else runs.push([h, h + 1]); } });
  if (runs.length > 1 && runs[0][0] === 0 && runs.at(-1)![1] === 24) runs[0] = [runs.pop()![0], runs[0][1]];
  // Only claim the hours actually priced: peak windows are at least two hours long, so none can hide between two low samples.
  const span = runs.slice(0, 2).map(([a, b]) => (b - 1 === a ? `around ${hourName(a)}` : `between ${hourName(a)} and ${hourName((b + 23) % 24)}`)).join(' or ');
  return (
    <div className="hours">
      <p>{here - min >= 25 ? <>Leave {span} to pay <b>{money(min)}</b>, saving {money(here - min)}.</> : <>You’re leaving at the cheapest time for this route.</>}</p>
      <div className="bars" role="group" aria-label="Toll by departure hour" onMouseLeave={() => setHover(null)}>
        {cents.map((c, h) => <button key={h} className={h === now ? 'on' : ''} aria-label={`Leave at ${hourName(h)}: ${money(c)}`} onMouseEnter={() => setHover(h)} onFocus={() => setHover(h)} onBlur={() => setHover(null)} onClick={() => onPick(`${w.date}T${String(h).padStart(2, '0')}:00`)}><i style={{ height: Math.max(3, c / max * H) }} /></button>)}
      </div>
      <div className="bars-x"><span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>12 AM</span></div>
      <output>{hover === null ? 'Your departure' : `Leave at ${hourName(shown)}`}: <b>{money(hover === null ? here : cents[shown])}</b></output>
    </div>
  );
}
