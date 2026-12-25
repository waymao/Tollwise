import { useEffect, useMemo, useRef, useState } from 'react';
import { fromLocal, toLocal, wall } from '../../shared/clock.ts';
import { explain, ISSUERS } from '../../shared/issuers.ts';
import { decode } from '../../shared/polyline.ts';
import { rateNotices } from '../../shared/tolls.ts';
import type { Issuer, Place, RouteOption, RouteResponse, Step, Truck } from '../../shared/types.ts';
import { VEHICLES } from '../../shared/vehicles.ts';
import { HourStrip, Tradeoff } from './Charts.tsx';
import { findRoutes, useLoaded, warm } from './engine.ts';
import { MapView } from './Map.tsx';
import { Rates } from './Rates.tsx';
import { placesOf, remember, type Trip } from './recent.ts';
import { SearchBox } from './Search.tsx';
import { loadTruckRates } from './trucks.ts';
import { atDay, atTime, dur, miles, money, readHash, recommend, shortlist, total, useMedia, useStored, writeHash } from './util.ts';

const P = (name: string, detail: string, lat: number, lon: number): Place => ({ name, detail, lat, lon });
const EXAMPLES: [Place, Place][] = [
  [P('Newark Penn Station', 'Newark, New Jersey', 40.7347, -74.1642), P('Grand Central Terminal', 'New York', 40.7527, -73.9772)],
  [P('Princeton University', 'Princeton, New Jersey', 40.3431, -74.6551), P('JFK Airport', 'New York', 40.6446, -73.7826)],
  [P('Independence Hall', 'Philadelphia, Pennsylvania', 39.9489, -75.15), P('Point State Park', 'Pittsburgh, Pennsylvania', 40.4416, -80.0079)],
];
const TURN: Record<number, number> = { 9: 45, 10: 90, 11: 135, 12: 180, 13: 180, 14: -135, 15: -90, 16: -45, 18: 45, 19: -45, 20: 45, 21: -45, 23: 25, 24: -25, 37: -25, 38: 25 };

export function App() {
  const init = useMemo(readHash, []), [from, setFrom] = useState(init.from), [to, setTo] = useState(init.to);
  const [issuer, setIssuer] = useStored<Issuer>('issuer', 'NY'), [mounted, setMounted] = useStored('mounted', true), [paid, setPaid] = useState(false);
  const [vehicle, setVehicle] = useStored<Truck | 0>('vehicle', 0), [ready, setReady] = useState(false), [settings, setSettings] = useState(false), truck = vehicle || undefined, waiting = !!truck && !ready;   // ready = truck tolls have arrived
  const [carVot, setCarVot] = useStored('vot', 25), [truckVot, setTruckVot] = useStored('vot.truck', 90), [vot, setVot, topVot, stepVot] = truck ? [truckVot, setTruckVot, 200, 10] : [carVot, setCarVot, 100, 5];
  const [trips, setTrips] = useStored<Trip[]>('trips', []), past = useMemo(() => placesOf(trips, [from, to]), [trips, from, to]), forget = () => setTrips([]);
  const [when, setWhen] = useState<string | null>(null), [now, setNow] = useState(Date.now), departMs = when ? fromLocal(when) : now;
  const [theme, setTheme] = useStored<'light' | 'dark'>('theme', document.documentElement.dataset.theme as 'light' | 'dark'), loaded = useLoaded(), wide = useMedia('(min-width: 861px)');
  const [res, setRes] = useState<RouteResponse | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [retry, setRetry] = useState(0);
  const [pin, setPin] = useState<string | null>(null), [hover, setHover] = useState<string | null>(null), [rates, setRates] = useState(false), [more, setMore] = useState(false), [focus, setFocus] = useState<[number, number] | null>(null);
  const tag = useMemo(() => ({ issuer, mounted, truck: waiting ? undefined : truck }), [issuer, mounted, truck, waiting]), opt = useMemo(() => ({ crzPaidToday: paid }), [paid]);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => writeHash(from, to), [from, to]);
  useEffect(() => setMore(false), [from, to]);
  useEffect(() => { for (const p of [from, to]) if (p) warm([p.lat, p.lon]); }, [from, to]);
  useEffect(() => { const t = setInterval(() => { if (!when) setNow(Date.now()); }, 300e3); return () => clearInterval(t); }, [when]);
  useEffect(() => { if (waiting) loadTruckRates().then(() => { setErr(''); setReady(true); }, () => setErr('Couldn’t download the truck tolls. Check your connection.')); }, [waiting, retry]);
  useEffect(() => { setRes(null); setPin(null); }, [vehicle]);
  useEffect(() => {
    if (waiting) return;
    if (!from || !to) { setRes(null); setErr(''); setBusy(false); return; }
    let live = true; setBusy(true); setErr('');
    const t = setTimeout(() => findRoutes({ from: [from.lat, from.lon], to: [to.lat, to.lon], departMs, tag, opt })
      .then(r => { if (live) { setRes(r); setPin(null); setHover(null); setBusy(false); setTrips(remember(trips, from, to)); } }, e => { if (live) { setErr(e.message); setRes(null); setBusy(false); } }), 60);
    return () => { live = false; clearTimeout(t); };
  }, [from, to, tag, opt, departMs, retry, waiting]);

  const every = useMemo(() => res?.options ?? [], [res]), few = shortlist(every, vot, pin).map(o => o.id).join(), shown = more ? every.map(o => o.id).join() : few;
  const options = useMemo(() => every.filter(o => shown.split(',').includes(o.id)), [every, shown]), extra = every.length - few.split(',').length;   // keeps its identity while the same routes are listed, so the map stays put
  const best = recommend(every, vot), sel = options.find(o => o.id === pin) ?? best;
  const cheapest = every.reduce<RouteOption | null>((a, b) => (!a || b.receipt.cents < a.receipt.cents ? b : a), null);
  const notices = rateNotices(wall(departMs).date, options.map(o => o.receipt), truck), zone = options.some(o => o.receipt.items.some(i => i.agency === 'crz'));
  const place = (k: 'from' | 'to', p: Place) => (k === 'from' ? setFrom : setTo)(p);

  return (
    <div className="app">
      <MapView theme={theme} from={from} to={to} options={options} selected={sel?.id ?? null} hover={hover} focus={focus} padLeft={wide ? 432 : 0} onSelect={setPin} onPlace={place} />
      <main className="panel">
        <header className="top">
          <h1><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" /><path d="M9 24V13a4 4 0 0 1 4-4h10M18 4l5 5-5 5" /></svg>Tollwise</h1>
          <button className="text" onClick={() => setRates(true)}>Toll rates</button>
          <button className="icon" aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="3" /><path d="M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M3.2 12.8l1.1-1.1M11.7 4.3l1.1-1.1" /></svg> : <svg viewBox="0 0 16 16"><path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z" /></svg>}</button>
        </header>

        <section className="trip" aria-label="Trip">
          <div className="ends">
            <SearchBox label="From" value={from} onPick={setFrom} past={past} onForget={forget} locate /><SearchBox label="To" value={to} onPick={setTo} past={past} onForget={forget} />
            <button className="swap" aria-label="Swap start and destination" onClick={() => { setFrom(to); setTo(from); }} disabled={!from && !to}><svg viewBox="0 0 16 16"><path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" /></svg></button>
          </div>
          <div className="pair">
            <label>E-ZPass from<select value={issuer} onChange={e => setIssuer(e.target.value as Issuer)}>{ISSUERS.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}<option value="NONE">No E-ZPass</option></select></label>
            <label>Leave<input type="datetime-local" value={when ?? toLocal(now)} onChange={e => e.target.value && setWhen(e.target.value)} />{when && <button className="text now" onClick={() => { setNow(Date.now()); setWhen(null); }}>Now</button>}</label>
          </div>
          <p className="explain">{explain(issuer, !!truck)}</p>
          <div className="settings">
            <button aria-expanded={settings} aria-controls="settings" onClick={() => setSettings(!settings)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h6M12 5h2M2 11h2M8 11h6" /><circle cx="10" cy="5" r="2" /><circle cx="6" cy="11" r="2" /></svg><b>Settings</b><span>{VEHICLES.find(v => v.id === vehicle)!.short}{!mounted && (issuer === 'NY' || issuer === 'NJ') ? ', tag not mounted' : ''}</span><svg className="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg></button>
            {settings && <div id="settings">
              <label className="field">Vehicle<select value={vehicle} onChange={e => setVehicle(+e.target.value as Truck | 0)}>{VEHICLES.map(v => <option key={v.id} value={v.id}>{v.name}{v.id === 6 ? ' or more' : ''}</option>)}</select></label>
              <p className="explain">{truck ? 'Count every axle that touches the road, including the trailer’s. Routes avoid parkways, low clearances and tunnels closed to this truck.' : 'Pickups and vans with single rear wheels pay car tolls. Pick a truck for dual rear wheels or three or more axles.'}</p>
              {(issuer === 'NY' || issuer === 'NJ') && <label className="check"><input type="checkbox" checked={!mounted} onChange={e => setMounted(!e.target.checked)} />Tag isn’t mounted, so tolls are read from my plate</label>}
            </div>}
          </div>
          {!truck && (zone || paid) && <label className="check"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} />Already paid the congestion charge today</label>}
        </section>

        <div className="results" aria-busy={busy} aria-live="polite">
          {err && <div className="notice bad"><p>{err}</p><button className="text" onClick={() => setRetry(n => n + 1)}>Try again</button></div>}
          {!from || !to ? <Empty trips={trips} onForget={forget} onPick={(a, b) => { setFrom(a); setTo(b); }} /> : (busy || waiting) && !options.length && !err ? <div className="wait"><i /><i /><i /><p>{loaded < 1 ? `Downloading the road map (${Math.round(loaded * 100)}%). This only happens once.` : 'Comparing toll and toll-free routes…'}</p></div> : null}
          {from && to && sel && best && <div className={busy ? 'stale' : ''}>
            <section className="value">
              <label htmlFor="vot">{truck ? 'What’s an hour of driver and truck worth?' : 'What’s an hour of your time worth?'}<output>${vot}</output></label>
              <input id="vot" type="range" min={stepVot} max={topVot} step={stepVot} value={vot} style={{ '--at': `${(vot - stepVot) / (topVot - stepVot) * 100}%` } as React.CSSProperties} onChange={e => { setVot(+e.target.value); setPin(null); }} />
              <div className="ends-x"><span>Save money</span><span>Save time</span></div>
              {options.length > 1 && <Tradeoff options={options} vot={vot} selected={sel.id} best={best.id} onSelect={setPin} onHover={setHover} />}
            </section>
            <ol className="routes">
              {options.map(o => <Card key={o.id} o={o} fast={options[0]} on={o === sel} badges={[o === best && `Best at $${vot}/hr`, o === options[0] && options.length > 1 && 'Fastest', o === cheapest && options.length > 1 && (o.receipt.cents || o.receipt.unknown ? 'Lowest toll' : 'No tolls')].filter(Boolean) as string[]} onSelect={() => setPin(o.id)} onHover={setHover} departMs={departMs} from={from} to={to} truck={!!truck} onFocus={setFocus}
                hours={<HourStrip option={o} departMs={departMs} tag={tag} opt={opt} onPick={setWhen} />} />)}
            </ol>
            {extra > 0 && <button className="text more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Show fewer routes' : `Show ${extra} more ${extra === 1 ? 'route' : 'routes'}`}</button>}
            {res!.gap.map((m, i) => m > 400 && <div key={i} className="notice"><p>{i ? 'The route ends' : 'The route starts'} {miles(m / 1609)} from {(i ? to : from).name}, at the nearest road {truck ? 'open to this truck' : 'on the map'}.</p></div>)}
            {notices.map(n => <div key={n.kind} className="notice"><p>{n.text}</p></div>)}
            <p className="fine">Drive times assume free-flowing roads. They don’t include live traffic, so check it before you leave. When two routes cost about the same, the faster one is marked best. Worked out on this device in {(res!.ms / 1000).toFixed(1)} seconds.</p>
          </div>}
        </div>
        <footer className="legal"><b>Estimates only.</b> Tollwise is provided as is, with no guarantee that its tolls, times or routes are correct or current. Check the real toll with the toll agency and follow posted signs. <button onClick={() => setRates(true)}>Rates and agency links</button></footer>
      </main>
      <Rates open={rates} onClose={() => setRates(false)} departMs={departMs} tag={tag} />
    </div>
  );
}

function Empty({ trips, onForget, onPick }: { trips: Trip[]; onForget: () => void; onPick: (a: Place, b: Place) => void }) {
  const list = trips.length ? trips.slice(0, 6).map(t => [t.from, t.to]) : EXAMPLES;
  return <section className="empty"><h2>Pick a start and a destination</h2><p>Type an address or click the map. You’ll see each worthwhile route with its tolls, from the fastest to the cheapest.</p>
    {trips.length > 0 && <div className="sub"><h3>Recent trips</h3><button className="text" onClick={onForget}>Clear</button></div>}
    <ul>{list.map(([a, b], i) => <li key={i}><button onClick={() => onPick(a, b)}><b>{a.name}</b><span>to {b.name}</span></button></li>)}</ul></section>;
}


function mapsLink(o: RouteOption, a: Place, b: Place) {
  // Pin the route with a few points between tolls so Google Maps follows the same roads.
  const s = decode(o.shape), n = s.length, near = (p: [number, number]) => { let k = 0, d = Infinity; s.forEach((q, i) => { const e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (e < d) d = e, k = i; }); return k; };
  const cuts = [0, ...o.receipt.items.map(i => near(i.pos)), n - 1], mids = cuts.slice(1).map((c, i) => Math.round((c + cuts[i]) / 2)).filter((m, i, all) => m > n * .04 && m < n * .96 && (i === 0 || m - all[i - 1] > n * .06)), pts = (mids.length ? mids : [Math.round(n / 3), Math.round(n * 2 / 3)]).slice(0, 6);
  return 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', origin: `${a.lat},${a.lon}`, destination: `${b.lat},${b.lon}`, travelmode: 'driving', waypoints: pts.map(i => s[i].map(x => x.toFixed(5)).join(',')).join('|') });
}

function Card({ o, fast, on, badges, onSelect, onHover, departMs, from, to, truck, hours, onFocus }: { truck: boolean; o: RouteOption; fast: RouteOption; on: boolean; badges: string[]; onSelect: () => void; onHover: (id: string | null) => void; departMs: number; from: Place; to: Place; hours: React.ReactNode; onFocus: (p: [number, number]) => void }) {
  const [steps, setSteps] = useState(false), ref = useRef<HTMLLIElement>(null), saves = fast.receipt.cents - o.receipt.cents, slower = Math.round(o.seconds / 60) - Math.round(fast.seconds / 60), r = o.receipt, arrive = departMs + o.seconds * 1000;
  return (
    <li ref={ref} className={'card' + (on ? ' on' : '')} onMouseEnter={() => onHover(o.id)} onMouseLeave={() => onHover(null)}>
      <button className="head" aria-expanded={on} onClick={onSelect}>
        <span className="time">{dur(o.seconds)}</span><span className="toll">{r.cents || !r.unknown ? money(r.cents) : 'Toll'}{r.unknown && r.cents ? '+' : ''}</span>
        <span className="name">{o.name}</span><span className="diff">{o === fast ? '' : `${slower > 0 ? `${dur(slower * 60)} longer` : 'Same time'}${saves > 0 ? `, saves ${money(saves)}` : saves < 0 ? `, ${money(-saves)} more` : ', same toll'}`}</span>
        {badges.length > 0 && <span className="badges">{badges.map(b => <em key={b} className={b.startsWith('Best') ? 'best' : ''}>{b}</em>)}</span>}
      </button>
      {on && <div className="body">
        {r.items.length > 0 ? <ul className="receipt">
          {r.items.map((i, k) => <li key={k}><button onClick={() => onFocus([...i.pos])} title="Show on map"><i>{k + 1}</i><span><b>{i.label}</b><small>{i.detail}</small><small>{i.rateClass}{i.estimated ? ' (estimated)' : ''}</small></span><strong>{i.unknown ? 'Not included' : money(i.cents)}</strong></button></li>)}
          <li className="sum"><span>Total tolls</span><strong>{money(r.cents)}{r.unknown ? '+' : ''}</strong></li>
        </ul> : <p className="free">No tolls on this route.</p>}
        {hours}
        <div className="acts"><span>Arrive {atTime(arrive)}{atDay(arrive) !== atDay(departMs) ? `, ${atDay(arrive)}` : ''}, {miles(o.miles)} of driving</span></div>
        <div className="acts"><button className="btn" aria-expanded={steps} onClick={() => setSteps(!steps)}>{steps ? 'Hide directions' : 'Directions'}</button>{!truck && <a className="btn ghost" href={mapsLink(o, from, to)} target="_blank" rel="noreferrer">Open in Google Maps</a>}</div>
        {truck && <p className="hours-flat">There’s no Google Maps link for trucks, because its directions are for cars and can use parkways and low bridges.</p>}
        {steps && <ol className="steps">{o.steps.map((s, k) => <StepRow key={k} s={s} onFocus={onFocus} />)}</ol>}
      </div>}
    </li>
  );
}
function StepRow({ s, onFocus }: { s: Step; onFocus: (p: [number, number]) => void }) {
  const end = s.type >= 4 && s.type <= 6;
  return <li><button onClick={() => onFocus([...s.at])}><svg viewBox="0 0 16 16" aria-hidden="true">{end ? <circle cx="8" cy="8" r="4" /> : <path d="M8 13V3.5M4.5 7L8 3.5 11.5 7" transform={`rotate(${TURN[s.type] ?? 0} 8 8)`} />}</svg><span>{s.text}</span><small>{s.miles > 0 ? miles(s.miles) : ''}</small></button></li>;
}
