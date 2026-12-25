import { useEffect, useRef, useState } from 'react';
import type { Wall } from '../../shared/clock.ts';
import { wall } from '../../shared/clock.ts';
import { VEHICLES } from '../../shared/vehicles.ts';
import { CORRIDORS, flat, quote } from '../../shared/tolls.ts';
import type { Issuer, Tag } from '../../shared/types.ts';
import { atDate, money } from './util.ts';

const COLS: [string, Tag, (i: Issuer) => boolean][] = [['NY E-ZPass', { issuer: 'NY', mounted: true }, i => i === 'NY'], ['NJ E-ZPass', { issuer: 'NJ', mounted: true }, i => i === 'NJ'], ['Other E-ZPass', { issuer: 'PA', mounted: true }, i => i !== 'NY' && i !== 'NJ' && i !== 'NONE'], ['No E-ZPass', { issuer: 'NONE', mounted: true }, i => i === 'NONE']];
type Row = [string, string, (t: Tag, w: Wall) => number];
const peakW = (w: Wall): Wall => ({ ...w, weekend: false, minutes: 8 * 60 }), offW = (w: Wall): Wall => ({ ...w, weekend: false, minutes: 23 * 60 }), noonW = (w: Wall): Wall => ({ ...w, weekend: false, minutes: 12 * 60 }), eveW = (w: Wall): Wall => ({ ...w, weekend: false, minutes: 17 * 60 });
/** A time the overnight truck rate applies: 3 AM, on Friday if the day is a weekend. */
const nightW = (w: Wall): Wall => { const d = new Date(w.date + 'T12:00Z'), k = d.getUTCDay(); d.setUTCDate(d.getUTCDate() - (k === 6 ? 1 : 0)); return k === 0 ? { ...w, minutes: 23 * 60 } : { ...w, date: d.toISOString().slice(0, 10), weekend: false, minutes: 3 * 60 }; };
const groups = (truck: Tag['truck']): { title: string; note?: string; rows: Row[] }[] => [
  { title: 'NYC congestion pricing', note: truck ? `Each time you drive into Manhattan at or below 60th Street. With E-ZPass at peak times, ${truck < 4 ? '$7.20 off via the Lincoln or Holland Tunnel and $3.60 off via the Queens-Midtown Tunnel' : 'tunnel credits exist, but trucks this size don’t fit the tunnels'}.` : 'Once per day when you drive into Manhattan at or below 60th Street. With E-ZPass at peak times, $3 off via the Lincoln or Holland Tunnel and $1.50 off via the Queens-Midtown or Carey Tunnel.', rows: [['Peak', 'Weekdays 5 AM–9 PM, weekends 9 AM–9 PM', (t, w) => flat.crz(t, peakW(w)).cents], ['Overnight', 'All other hours', (t, w) => flat.crz(t, offW(w)).cents]] },
  { title: 'Port Authority of NY & NJ', note: 'George Washington, Goethals and Bayonne bridges, Outerbridge Crossing, Lincoln and Holland tunnels. Charged entering New York only.', rows: [['Peak', 'Weekdays 6–10 AM and 4–8 PM, weekends 11 AM–9 PM', (t, w) => flat.panynj(t, peakW(w)).cents], ['Off-peak', 'All other hours', (t, w) => flat.panynj(t, noonW(w)).cents], ...(truck ? [['Overnight', 'Sunday–Thursday, 10 PM–6 AM', (t, w) => flat.panynj(t, nightW(w)).cents] as Row] : []), ['Tag not read', 'E-ZPass account billed by plate', (t, w) => flat.panynj({ ...t, mounted: false }, noonW(w)).cents]] },
  { title: 'MTA Bridges and Tunnels', note: 'Charged in both directions. Only tags issued in New York get the E-ZPass rate.', rows: [['Major crossings', 'RFK, Whitestone, Throgs Neck and Verrazzano bridges, Queens-Midtown and Carey tunnels', (t, w) => flat.mta('mta.qmt', t, w).cents], ...(truck ? [] : [['Henry Hudson Bridge', '', (t, w) => flat.mta('mta.henryhudson', t, w).cents] as Row]), ['Rockaway bridges', 'Cross Bay and Marine Parkway', (t, w) => flat.mta('mta.marine', t, w).cents], ['Major, tag not read', 'NY E-ZPass account billed by plate', (t, w) => flat.mta('mta.qmt', { ...t, mounted: false }, w).cents]] },
  { title: 'NYS Thruway fixed tolls', rows: [...(truck ? [['Mario Cuomo Bridge, peak', 'Southbound, weekdays 7–9 AM; steps up and down for 45 minutes either side', (t, w) => flat.thruway('cuomo', t, peakW(w)).cents], ['Mario Cuomo Bridge, off-peak', 'Southbound, all other hours', (t, w) => flat.thruway('cuomo', t, noonW(w)).cents], ['Spring Valley, peak', 'Northbound, weekdays 4–6 PM, with the same steps', (t, w) => flat.thruway('spring', t, eveW(w)).cents], ['Spring Valley, off-peak', 'Northbound, all other hours', (t, w) => flat.thruway('spring', t, noonW(w)).cents]] as Row[] : [['Mario Cuomo Bridge', 'Southbound', (t, w) => flat.thruway('cuomo', t, w).cents] as Row]), ['Yonkers', 'Both ways', (t, w) => flat.thruway('yonkers', t, w).cents], ['New Rochelle', 'Northbound', (t, w) => flat.thruway('newrochelle', t, w).cents], ['Harriman', 'Both ways', (t, w) => flat.thruway('harriman', t, w).cents], ['Grand Island bridges', 'Entering the island', (t, w) => flat.thruway('grandisland', t, w).cents]] },
  { title: 'Other crossings on these routes', note: 'Included so route totals are complete.', rows: [['Bear Mountain to Rip Van Winkle bridges', 'NYS Bridge Authority, eastbound', (t, w) => flat.simple('nysba', t, w).cents], ['Trenton to Milford toll bridges', 'Delaware River Joint Toll Bridge Commission, into PA', (t, w) => flat.simple('drjtbc', t, w).cents], ['Franklin, Whitman, Ross, Barry bridges', 'DRPA, into PA', (t, w) => flat.simple('drpa', t, w).cents], ['Garden State Parkway barrier', truck ? 'South of Exit 105 only; trucks are banned farther north' : 'Most toll plazas', (t, w) => flat.gsp(truck ? '104' : '142.7', t, w).cents]] },
];
const ROADS: [string, string, string, string][] = [['njtp', 'New Jersey Turnpike', '6', '16E'], ['patp', 'Pennsylvania Turnpike and Northeast Extension', '57', '326'], ['nyst', 'New York State Thruway', '16', '24'], ['pa43', 'PA 43 Mon/Fayette Expressway', '2', '54'], ['pa66', 'PA 66 Hutchinson Bypass', '1', '12'], ['pa376', 'I-376 Beaver Valley Expressway', '15', '31'], ['pa576', 'PA 576 Southern Beltway', '1', '18']];
const SOURCES: [string, string, string][] = [['Port Authority', 'https://www.panynj.gov/bridges-tunnels/en/tolls.html', 'Jan 4, 2026 and Jan 3, 2027'], ['MTA bridges and tunnels', 'https://www.mta.info/fares-tolls/tolls/vehicle-types/cars', 'Jan 4, 2026'], ['Congestion pricing', 'https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/faq', 'Jan 5, 2025'], ['NYS Thruway', 'https://thruway.ny.gov/sites/default/files/2025-07/gantry-rate-toll-charts.pdf', 'Jan 1, 2024 and Jan 1, 2027'], ['NJ Turnpike', 'https://www.njta.gov/document/2026-turnpike-class-1-passenger-cars-2-axles/', 'Jan 1, 2026; 2027 estimated at +3%'], ['Garden State Parkway', 'https://www.njta.gov/document/2026-parkway-nj-e-zpass-rates', 'Jan 1, 2026; 2027 estimated at +3%'], ['PA Turnpike', 'https://www.paturnpike.com/toll-calculator/toll-schedules', 'Jan 4, 2026 and Jan 3, 2027'], ['Delaware River Joint Toll Bridge Commission', 'https://www.drjtbc.org/', 'Jan 1, 2026'], ['NYS Bridge Authority', 'https://nysba.ny.gov/', 'May 1, 2023']];

const TRUCK_SOURCES: typeof SOURCES = [['Port Authority', 'https://www.panynj.gov/bridges-tunnels/en/tolls.html', 'Jan 4, 2026 and Jan 3, 2027'], ['Port Authority Truckers’ Guide', 'https://www.panynj.gov/content/dam/bridges-tunnels/truckers-guides/Truckers%20Guide_Eng_Apr%202026.pdf', 'April 2026'], ['MTA bridges and tunnels', 'https://www.mta.info/fares-tolls/tolls/vehicle-types/trucks', 'Jan 4, 2026'], ['Congestion pricing', 'https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/faq', 'Jan 5, 2025'], ['NYS Thruway', 'https://www.thruway.ny.gov/travelers/tolls/schedules/incentivetolls.html', 'Jan 1, 2024 and Jan 1, 2027'], ['NJ Turnpike', 'https://www.njta.gov/toll-discounts/', 'Jan 1, 2026; 2027 estimated at +3%'], ['PA Turnpike', 'https://www.paturnpike.com/toll-calculator/toll-schedules', 'Jan 4, 2026 and Jan 3, 2027'], ['Delaware River Joint Toll Bridge Commission', 'https://www.drjtbc.org/currenttolls', 'Jan 1, 2026'], ['DRPA bridges', 'https://www.drpa.org/travel/toll-schedule.html', 'Current schedule'], ['NYS Bridge Authority', 'https://nysba.ny.gov/', 'May 1, 2023']];

function Turnpike({ w, tag }: { w: Wall; tag: Tag }) {
  const [road, setRoad] = useState(0), [a, setA] = useState(ROADS[0][2]), [b, setB] = useState(ROADS[0][3]), cid = ROADS[road][0], c = CORRIDORS[cid];
  const ids = Object.keys(c.nodes).filter(n => !['J6', '21A'].includes(n) && !(cid === 'patp' && n === '20')), names = ids.map(n => <option key={n} value={n}>{c.nodes[n][0].replace(' · ', ': ')}</option>), nj = cid === 'njtp';
  const rows: [string, Wall][] = nj ? [['Peak', peakW(w)], ['Off-peak', offW(w)]] : [['Toll', w]];
  return (
    <section>
      <h3>Turnpikes and the Thruway</h3>
      <div className="calc">
        <label>Road<select value={road} onChange={e => { const i = +e.target.value; setRoad(i); setA(ROADS[i][2]); setB(ROADS[i][3]); }}>{ROADS.map((r, i) => <option key={r[0]} value={i}>{r[1]}</option>)}</select></label>
        <label>Get on<select value={a} onChange={e => setA(e.target.value)}>{names}</select></label><label>Get off<select value={b} onChange={e => setB(e.target.value)}>{names}</select></label>
      </div>
      <Table head={nj ? 'Weekdays 7–9 AM and 4:30–6:30 PM and all weekend are peak' : VEHICLES.find(v => v.id === (tag.truck ?? 0))!.short} tag={tag} rows={rows.map(([n, at]) => [n, '', t => quote(cid, a, b, t, at)?.cents ?? NaN])} w={w} />
    </section>
  );
}
function Table({ rows, w, tag: { issuer, truck }, head }: { rows: Row[]; w: Wall; tag: Tag; head?: string }) {
  return (
    <div className="scroll"><table>
      <thead><tr><th>{head ?? ''}</th>{COLS.map(([n, , mine]) => <th key={n} className={mine(issuer) ? 'mine' : ''}>{n}</th>)}</tr></thead>
      <tbody>{rows.map(([n, d, f]) => <tr key={n}><th scope="row">{n}{d && <small>{d}</small>}</th>{COLS.map(([k, t, mine]) => { const v = f({ ...t, truck }, w); return <td key={k} className={mine(issuer) ? 'mine' : ''}>{Number.isNaN(v) ? '–' : v ? money(v) : 'Free'}</td>; })}</tr>)}</tbody>
    </table></div>
  );
}
export function Rates({ open, onClose, departMs, tag }: { open: boolean; onClose: () => void; departMs: number; tag: Tag }) {
  const ref = useRef<HTMLDialogElement>(null), w = wall(departMs);
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} className="rates" onClose={onClose} onClick={e => { if (e.target === ref.current) onClose(); }} aria-label="Toll rates">
      {open && <div className="rates-in">
        <header><div><h2>Toll rates</h2><p>{tag.truck ? `${VEHICLES.find(v => v.id === tag.truck)!.short}s${tag.truck === 6 ? ' and larger' : ''}` : 'Passenger cars'}, rates in effect {atDate(departMs)}. Your E-ZPass column is highlighted. These are copies, so check the agency’s own page when the exact amount matters.</p></div><button className="icon" aria-label="Close toll rates" onClick={onClose}><svg viewBox="0 0 16 16"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg></button></header>
        <Turnpike w={w} tag={tag} />
        {groups(tag.truck).map(g => <section key={g.title}><h3>{g.title}</h3>{g.note && <p>{g.note}</p>}<Table rows={g.rows} w={w} tag={tag} /></section>)}
        <section><h3>Where these come from</h3><ul className="sources">{(tag.truck ? TRUCK_SOURCES : SOURCES).map(([n, u, d]) => <li key={n}><a href={u} target="_blank" rel="noreferrer">{n}</a><span>{d}</span></li>)}</ul></section>
      </div>}
    </dialog>
  );
}
