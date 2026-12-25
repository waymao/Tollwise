import { useEffect, useId, useRef, useState } from 'react';
import type { Place } from '../../shared/types.ts';
import { findPlaces, placeAt } from './places.ts';
import { withPast } from './recent.ts';
export function SearchBox({ label, value, onPick, past, onForget, locate, autoFocus }: { label: string; past: Place[]; onForget: () => void; value: Place | null; onPick: (p: Place | null) => void; locate?: boolean; autoFocus?: boolean }) {
  const [text, setText] = useState(value?.name ?? ''), [open, setOpen] = useState(false), [found, setList] = useState<Place[]>([]), [at, setAt] = useState(0), [note, setNote] = useState('');
  const browsing = !text || text === value?.name, list = browsing ? past.slice(0, 5) : found;   // nothing typed yet: offer recent places
  const id = useId(), typed = useRef(false), eager = useRef(false), input = useRef<HTMLInputElement>(null);
  useEffect(() => { typed.current = false; setText(value?.name ?? ''); }, [value]);
  useEffect(() => {
    const q = text.trim(); if (!typed.current) return; if (q.length < 2) { setList([]); setNote(''); return; }
    const known = withPast(q, past, []); if (known.length) { setList(known); setAt(0); }
    const c = new AbortController(), t = setTimeout(() => findPlaces(q, c.signal).then(got => { if (c.signal.aborted) return; const r = withPast(q, past, got); if (eager.current && r[0]) { eager.current = false; return pick(r[0]); } eager.current = false; setList(r); setAt(0); setNote(r.length ? '' : 'No match in NY, NJ, PA, CT or DE'); }).catch(e => { if (!c.signal.aborted) { setList(known); setNote('Address search is unavailable right now. You can click the map instead.'); } }), 220);
    return () => { clearTimeout(t); c.abort(); };
  }, [text]);
  const pick = (p: Place) => { typed.current = false; setText(p.name); setOpen(false); setList([]); onPick(p); input.current?.blur(); };
  const here = () => { setNote('Finding your location…'); navigator.geolocation.getCurrentPosition(async g => { setNote(''); const p = { lat: g.coords.latitude, lon: g.coords.longitude }; const at = await placeAt(p.lat, p.lon); pick(at.name === 'Dropped pin' ? { name: 'My location', detail: '', ...p } : at); }, () => setNote('Your browser did not share a location. Type an address instead.'), { timeout: 8000 }); };
  const showHere = locate && open && !text && 'geolocation' in navigator;
  return (
    <div className="search">
      <label htmlFor={id}>{label}</label>
      <input ref={input} id={id} value={text} placeholder={locate ? 'Address, place or airport' : 'Where are you going?'} autoFocus={autoFocus} autoComplete="off" spellCheck={false} role="combobox" aria-expanded={open && list.length > 0} aria-controls={id + 'l'} aria-activedescendant={open && list[at] ? `${id}o${at}` : undefined}
        onChange={e => { typed.current = true; eager.current = false; setList([]); setText(e.target.value); setOpen(true); }} onFocus={e => { setOpen(true); setAt(-1); e.target.select(); }} onBlur={() => setTimeout(() => { setOpen(false); if (typed.current) { typed.current = false; setText(value?.name ?? ''); setNote(''); } }, 160)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(a => Math.min(a + 1, list.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(a => Math.max(a - 1, 0)); } else if (e.key === 'Enter') { if (list[at]) pick(list[at]); else if (typed.current && text.trim().length > 1) { eager.current = true; setNote('Searching…'); } } else if (e.key === 'Escape') input.current?.blur(); }} />
      {value && <button className="clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { onPick(null); setText(''); setAt(-1); input.current?.focus(); }}><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>}
      {open && (list.length > 0 || note || showHere) && (
        <ul className="menu" id={id + 'l'} role="listbox">
          {showHere && <li role="option" aria-selected={false} onMouseDown={e => { e.preventDefault(); here(); }}><b>Use my location</b></li>}
          {browsing && list.length > 0 && <li className="sub" role="presentation"><span>Recent</span><button className="text" tabIndex={-1} onMouseDown={e => { e.preventDefault(); onForget(); }}>Clear</button></li>}
          {list.map((p, i) => <li key={i} id={`${id}o${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={e => { e.preventDefault(); pick(p); }}><b>{p.name}</b><span>{p.detail}</span></li>)}
          {note && <li className="note" role="status">{note}</li>}
        </ul>
      )}
    </div>
  );
}
