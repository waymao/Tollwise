# /// script
# dependencies = ["osmium"]
# ///
"""List every drivable OSM way close to a candidate gate. usage: uv run tools/extract_near.py <state>"""
import json, sys, osmium
st = sys.argv[1]; G = 0.004
cells = {tuple(c) for c in json.load(open('data/build/cells.json'))}
SKIP = {'footway', 'cycleway', 'path', 'steps', 'pedestrian', 'track', 'bridleway', 'service', 'proposed', 'construction', 'corridor', 'raceway', 'platform', 'rest_area', 'services', 'abandoned', 'razed'}
out = []
for o in (osmium.FileProcessor(f'valhalla/pbf/{st}-latest.osm.pbf', osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('highway'))):
    if o.tags['highway'] in SKIP: continue
    try: pts = [(n.lat, n.lon) for n in o.nodes]
    except osmium.InvalidLocationError: continue
    if any((int(a / G), int(b / G)) in cells for a, b in pts):
        t = o.tags; out.append(dict(id=o.id, hw=t['highway'], name=t.get('name', ''), bname=t.get('bridge:name', ''), ref=t.get('ref', ''), oneway=t.get('oneway', ''), toll=t.get('toll', ''), pts=pts))
json.dump(out, open(f'data/build/near-{st}.json', 'w')); print(st, len(out))
