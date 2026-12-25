import { LngLatBounds, Map as GL, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import zone from '../../data/zone.json' with { type: 'json' };
import { decode } from '../../shared/polyline.ts';
import type { Place, RouteOption, TollItem } from '../../shared/types.ts';
import { placeAt } from './places.ts';
import { money } from './util.ts';

setWorkerUrl(workerUrl);
const STYLE = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
const INK = { light: { on: '#0B7A4B', case: '#FFFFFF', alt: '#7C8696', altCase: '#FFFFFF', zone: '#7A45C9' }, dark: { on: '#2BBF80', case: '#0E1013', alt: '#77808F', altCase: '#0E1013', zone: '#9A75EA' } };
const lines = (options: RouteOption[], selected: string | null, hover: string | null) => ({ type: 'FeatureCollection' as const, features: options.map(o => ({ type: 'Feature' as const, properties: { id: o.id, on: o.id === selected, hover: o.id === hover }, geometry: { type: 'LineString' as const, coordinates: decode(o.shape).map(([a, b]) => [b, a]) } })) });
interface Props { theme: 'light' | 'dark'; from: Place | null; to: Place | null; options: RouteOption[]; selected: string | null; hover: string | null; focus: [number, number] | null; padLeft: number; onSelect: (id: string) => void; onPlace: (which: 'from' | 'to', p: Place) => void }

export function MapView(p: Props) {
  const box = useRef<HTMLDivElement>(null), map = useRef<GL | null>(null), [ready, setReady] = useState(0), [failed, setFailed] = useState(false), live = useRef(p); live.current = p;

  useEffect(() => {
    let m: GL;
    try { m = new GL({ container: box.current!, style: STYLE[p.theme], center: [-74.02, 40.74], zoom: 9.6, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false }); }
    catch { setFailed(true); return; }
    m.touchZoomRotate.disableRotation(); m.addControl(new NavigationControl({ showCompass: false }), 'bottom-right'); map.current = m;
    m.on('style.load', () => {
      const c = INK[live.current.theme], ls = m.getStyle().layers, last = ls.findLastIndex(l => l.type !== 'symbol'), under = ls[last + 1]?.id; // above every road, below the labels
      m.addSource('zone', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [(zone.rings as number[][][])[0].map(([a, b]) => [b, a])] } } });
      m.addLayer({ id: 'zone', type: 'fill', source: 'zone', paint: { 'fill-color': c.zone, 'fill-opacity': .13 } }, under);
      m.addLayer({ id: 'zone-line', type: 'line', source: 'zone', paint: { 'line-color': c.zone, 'line-width': 1.5, 'line-opacity': .7, 'line-dasharray': [3, 2] } }, under);
      m.addSource('routes', { type: 'geojson', data: lines(live.current.options, live.current.selected, null) });
      const w = (k: number): any => ['interpolate', ['linear'], ['zoom'], 6, 3 * k, 10, 4.5 * k, 14, 8 * k], round = { 'line-cap': 'round', 'line-join': 'round' } as const;
      m.addLayer({ id: 'alt-case', type: 'line', source: 'routes', filter: ['!', ['get', 'on']], layout: round, paint: { 'line-color': c.altCase, 'line-width': w(1.5) } }, under);
      m.addLayer({ id: 'alt', type: 'line', source: 'routes', filter: ['!', ['get', 'on']], layout: round, paint: { 'line-color': ['case', ['get', 'hover'], c.on, c.alt], 'line-opacity': ['case', ['get', 'hover'], .9, .75], 'line-width': w(.8) } }, under);
      m.addLayer({ id: 'on-case', type: 'line', source: 'routes', filter: ['get', 'on'], layout: round, paint: { 'line-color': c.case, 'line-width': w(1.75) } }, under);
      m.addLayer({ id: 'on', type: 'line', source: 'routes', filter: ['get', 'on'], layout: round, paint: { 'line-color': c.on, 'line-width': w(1.1) } }, under);
      setReady(n => n + 1);
    });
    let pop: Popup | null = null;
    m.on('click', e => {
      const near = m.getLayer('alt') ? m.queryRenderedFeatures([[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]], { layers: ['on', 'alt'] })[0] : undefined;
      if (near) return void live.current.onSelect(near.properties.id as string);
      if (pop?.isOpen()) { pop.remove(); return; }
      const el = document.createElement('div'); el.className = 'pick';
      for (const [k, label] of [['from', 'Start here'], ['to', 'Go here']] as const) { const b = document.createElement('button'); b.textContent = label; b.onclick = async () => { pop?.remove(); const { lat, lng } = e.lngLat; live.current.onPlace(k, await placeAt(lat, lng)); }; el.append(b); }
      pop = new Popup({ closeButton: false, offset: 6 }).setLngLat(e.lngLat).setDOMContent(el).addTo(m);
    });
    for (const l of ['alt', 'on']) { m.on('mouseenter', l, () => { m.getCanvas().style.cursor = 'pointer'; }); m.on('mouseleave', l, () => { m.getCanvas().style.cursor = ''; }); }
    const ro = new ResizeObserver(() => m.resize()); ro.observe(box.current!);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } map.current?.setStyle(STYLE[p.theme]); }, [p.theme]);
  useEffect(() => { (map.current?.getSource('routes') as GeoJSONSource | undefined)?.setData(lines(p.options, p.selected, p.hover)); }, [p.options, p.selected, p.hover, ready]);

  // Frame the whole set of routes when a new search arrives, or the two pins before that.
  useEffect(() => {
    const m = map.current; if (!m) return; const b = new LngLatBounds();
    p.options.forEach(o => { if (o.seconds <= p.options[0].seconds * 2.2) b.extend([o.bbox[0], o.bbox[1]]).extend([o.bbox[2], o.bbox[3]]); }); [p.from, p.to].forEach(x => x && b.extend([x.lon, x.lat]));
    const side = p.padLeft ? 60 : 36; if (!b.isEmpty()) m.fitBounds(b, { padding: { top: side, right: side, bottom: side, left: side + p.padLeft }, maxZoom: 14, duration: 700 });
  }, [p.options, p.from, p.to, p.padLeft]);
  useEffect(() => { if (p.focus) map.current?.flyTo({ center: [p.focus[1], p.focus[0]], zoom: 14.2, padding: { top: 0, right: 0, bottom: 0, left: p.padLeft }, duration: 900 }); }, [p.focus]);

  useEffect(() => {
    const m = map.current; if (!m) return; const made = [p.from && ['a', p.from], p.to && ['b', p.to]].filter(Boolean).map(x => { const [k, pl] = x as ['a' | 'b', Place], el = document.createElement('div'); el.className = `end ${k}`; el.title = pl.name; return new Marker({ element: el, anchor: k === 'b' ? 'bottom' : 'center' }).setLngLat([pl.lon, pl.lat]).addTo(m); });
    return () => made.forEach(x => x.remove());
  }, [p.from, p.to]);

  // Toll tags on the selected route; tags that would overlap at this zoom merge into one.
  useEffect(() => {
    const m = map.current, o = p.options.find(x => x.id === p.selected); if (!m || !o) return; let made: Marker[] = [];
    const draw = () => {
      made.forEach(x => x.remove()); const groups: { x: number; y: number; items: [TollItem, number][] }[] = [];
      o.receipt.items.forEach((it, i) => { const q = m.project([it.pos[1], it.pos[0]]), g = groups.find(g => Math.abs(g.x - q.x) < 82 && Math.abs(g.y - q.y) < 30); if (g) g.items.push([it, i]); else groups.push({ x: q.x, y: q.y, items: [[it, i]] }); });
      made = groups.map(g => {
        const el = document.createElement('div'), cents = g.items.reduce((s, [i]) => s + i.cents, 0), some = g.items.some(([i]) => i.unknown); el.className = 'tag'; el.title = g.items.map(([i]) => `${i.label}: ${i.unknown ? 'rate not included' : money(i.cents)}`).join('\n');
        const n = document.createElement('span'); n.textContent = g.items.length > 1 ? `${g.items[0][1] + 1}–${g.items.at(-1)![1] + 1}` : String(g.items[0][1] + 1); el.append(n, some && !cents ? 'toll' : money(cents));
        return new Marker({ element: el, anchor: 'bottom', offset: [0, -7] }).setLngLat([g.items[0][0].pos[1], g.items[0][0].pos[0]]).addTo(m);
      });
    };
    draw(); m.on('zoomend', draw); return () => { m.off('zoomend', draw); made.forEach(x => x.remove()); };
  }, [p.options, p.selected]);

  return <div className="map" ref={box} role="region" aria-label="Map">{failed && <p className="map-fail">This browser can’t draw the map because WebGL is off. Search and tolls still work.</p>}</div>;
}
