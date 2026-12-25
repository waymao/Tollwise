# Tollwise

Driving directions for NY, NJ, PA, CT and DE that weigh time against tolls for cars and trucks, priced for the state that issued your E-ZPass. Everything is worked out in your browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dark.png">
  <img src="docs/desktop.png" alt="Tollwise comparing routes from Princeton to Grand Central by drive time and toll">
</picture>

- **Tolls by E-ZPass state**, departure time and whether your tag is mounted, itemized for each route
- **Time against money:** say what an hour is worth to you and see which route wins
- **Cheaper hours:** see how a route's toll changes with the hour you leave
- **Trucks:** pick 2 to 6 axles under Settings for truck tolls and routes that keep off parkways, low clearances and closed tunnels
- **Recent trips and places** are remembered in your browser, and nowhere else
- **Covers** MTA bridges and tunnels, Port Authority crossings, NYC congestion pricing, the NYS Thruway, the NJ Turnpike and Garden State Parkway, and the PA Turnpike

> [!IMPORTANT]
> Tollwise is provided as is, with no guarantee that its tolls, times or routes are correct or current. Everything it shows is an estimate. Check the real toll with the toll agency and follow posted signs. Tollwise is not affiliated with any toll agency.

## Run it

Needs Node 22.18 or newer. The road map is included, so there is nothing else to set up.

```bash
git clone https://github.com/waymao/Tollwise.git && cd Tollwise
npm install && npm run build
npm start                      # http://127.0.0.1:8787
```

Every push to `main` is tested and published to [waymao.github.io/Tollwise](https://waymao.github.io/Tollwise/) by GitHub Actions (`.github/workflows/deploy.yml`).

There is no server to run: `dist/` is a folder of static files. Copy it to any web host, including a subfolder. It has to be served over http(s), because browsers block background threads on pages opened straight from disk. Use https if you can: browsers only keep the road map between visits on https or localhost.

`npm run dev` starts a hot-reloading copy and `npm test` checks the rates and routes. `PORT` and `HOST` change where `npm start` listens. Use a browser from 2023 or later.

## How it works

1. **Tolls** (`shared/tolls.ts`). Each toll point is a short line across the tolled roadway. A drive pays when it crosses the line in the tolled direction. Turnpike crossings are joined into one entry-to-exit trip and looked up in the published table. Peak rates use the time you reach each toll, in New York time.
2. **Roads** (`web/public/roads`). `core.bin` (7.5 MB) holds every main road in the five states. Side streets come in 3,255 small tiles, and only the ones around your start and destination are downloaded. `links.bin` holds the toll-free drive time between every pair of the 632 tolled road sections, with separate versions for small and large trucks. Each road also carries what trucks may do on it.
3. **Routes** (`engine/`). Two sweeps over the toll-free roads give the time from your start to every toll and from every toll to your destination. The planner then picks the sequence of tolls with the lowest time plus money, for each value of the slider, and keeps the drives no other drive beats on both. This is plain JavaScript in a background thread (`web/src/worker.ts`).
4. **Choice** (`web/src`). The slider sets what an hour is worth to you.

## Rates

`data/rates.json` (cars) and `data/rates-truck.json` (trucks, downloaded only when someone picks a truck) are compiled by `tools/build_rates.py` from the agencies' own schedules and are versioned by effective date.

| Agency | Who gets the E-ZPass rate | Rates included |
|---|---|---|
| MTA bridges and tunnels | NY tags only | Jan 4, 2026 |
| Port Authority | NY and NJ tags, peak and off-peak | Jan 4, 2026 and Jan 3, 2027 |
| Congestion pricing | Any state | Jan 5, 2025 |
| NYS Thruway | NY tags only | 2024 schedule and Jan 1, 2027 |
| NJ Turnpike and Parkway | Any state; off-peak discount for NJ tags only | Jan 1, 2026; 2027 **estimated** |
| PA Turnpike | Any state | Jan 4, 2026 and Jan 3, 2027 |

Delaware River and Hudson Valley toll bridges are priced too, so routes over them don't look free.

Sources: [MTA](https://www.mta.info/fares-tolls/tolls/vehicle-types/cars), [Port Authority](https://www.panynj.gov/bridges-tunnels/en/tolls.html), [congestion pricing](https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/faq), [NYS Thruway](https://thruway.ny.gov/sites/default/files/2025-07/gantry-rate-toll-charts.pdf), [NJ Turnpike Authority](https://www.njta.gov/toll-discounts/), [PA Turnpike](https://www.paturnpike.com/toll-calculator/toll-schedules), [DRJTBC](https://www.drjtbc.org/), [NYS Bridge Authority](https://nysba.ny.gov/). For trucks: [MTA](https://www.mta.info/fares-tolls/tolls/vehicle-types/trucks), [Port Authority Truckers' Guide](https://www.panynj.gov/content/dam/bridges-tunnels/truckers-guides/Truckers%20Guide_Eng_Apr%202026.pdf), [NYS Thruway](https://www.thruway.ny.gov/travelers/tolls/schedules/incentivetolls.html), [DRPA](https://www.drpa.org/travel/toll-schedule.html).

### Known limits

- **No live traffic.** Times assume free-flowing roads: posted limits on highways, plus a wait at each traffic light, and typical averages on city streets (`tools/roads/speeds.ts`). When two crossings come out within a few minutes at the same toll, the app shows both. When two routes come within 3% (at most $2.50) of each other in total cost, it recommends the faster one.
- **Manhattan streets** in the congestion zone are set to about 8.5 mph, close to measured averages, at all hours.
- **Truck routing is a guide, not a clearance check.** It assumes a single-unit truck up to 12 ft tall, 8 ft wide, 33 ft long and 33,000 lb (2–3 axles), or a tractor-trailer up to 13 ft 6 in tall, 8 ft 6 in wide and 80,000 lb (4 or more). Limits come from OpenStreetMap, with a few corrected in `tools/roads/tiles.ts`, and can be missing or wrong. NYC truck routes, 53-foot trailer rules, permits and hazardous cargo are not checked.
- **Truck tolls** use the over-7'6" classes on the Thruway and PA Turnpike. The Parkway's off-peak discount for heavy trucks is left out, because its amount isn't in the published table.
- **NJ 2027 tolls are estimates** (2026 plus the approved 3%). Replace them when NJTA posts its table on January 1.
- **MTA's proposed March 2027 increase** (about 4%) is not adopted, so it is not applied. The app says so for those dates.
- **Holidays** use regular weekday hours. The published schedules don't mention holidays.
- **Not priced, flagged in the app:** Delaware Memorial Bridge, I-95, DE-1 and US-301 in Delaware, Atlantic City Expressway, and the Tacony–Palmyra, Burlington–Bristol and Dingmans bridges.
- **Not confirmed:** the no-E-ZPass rate on the DRPA bridges (Ben Franklin, Walt Whitman, Betsy Ross, Commodore Barry), and whether out-of-state tags get the E-ZPass rate on NYS Bridge Authority bridges.
- **Not modelled:** resident, commuter, low-income, carpool and green-vehicle discounts, and the adjusted Paterson Plank Road exit rate for NJ E-ZPass.

## Updating rates

The agencies' original documents are not in this repository. `tools/build_rates.py` reads them from `data/raw` and lists the file names it expects, so download those first.

Add the new schedule to `data/raw`, extend `tools/build_rates.py`, run it, then `npm test`. The script stops if a table doesn't parse cleanly or fails its cross-checks. If a toll point moves, edit `tools/toll_spec.py`, put the Geofabrik extracts in `valhalla/pbf`, run `extract_osm.py`, `build_gates.py cells`, `extract_near.py`, `build_gates.py` and `build_network.py` from `tools/`, then `npm run roads`.

## Updating roads

`npm run roads` rebuilds `web/public/roads` from OpenStreetMap, using Docker for a one-time conversion with [Valhalla](https://github.com/valhalla/valhalla). It reuses the `valhalla/` folder if there is one; delete that folder first to fetch a newer map. Nothing keeps running afterwards. Then run `npm test && npm run build`.

## Outside services

Address search sends what you type, and any point you click or share as your location, to the public [Photon](https://photon.komoot.io) geocoder. Map pictures come from [OpenFreeMap](https://openfreemap.org). Routes and tolls are worked out on your device.

## Data credits

Road data in `web/public/roads` and toll locations in `data/` are derived from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/).
