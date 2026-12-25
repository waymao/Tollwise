import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Engine } from '../engine/index.ts';
import { fromLocal } from '../shared/clock.ts';
import type { LatLon, RouteOption, Tag } from '../shared/types.ts';
export const NY: Tag = { issuer: 'NY', mounted: true }, NOON = fromLocal('2026-12-28T12:00');
/** The engine on the same road files the browser downloads. */
export const engine = await Engine.open(async f => { const b = readFileSync(`web/public/roads/${f}`); return new Uint8Array(f.endsWith('.bin') ? gunzipSync(b) : b); });
export const routes = async (from: LatLon, to: LatLon, tag = NY, departMs = NOON, paid = false): Promise<RouteOption[]> => (await engine.route({ from, to, departMs, tag, opt: { crzPaidToday: paid } })).options;
