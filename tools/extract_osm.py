# /// script
# dependencies = ["osmium"]
# ///
"""Pull toll-relevant features out of one OSM extract into data/osm/<name>.json.

usage: uv run tools/extract_osm.py valhalla/tiles/<state>-latest.osm.pbf
Keeps: toll=* highway ways, motorway/trunk ways on tolled refs, toll booths/gantries, motorway junctions.
"""
import json, sys, re, osmium
src = sys.argv[1]; name = src.split('/')[-1].split('-latest')[0]
KEEP = re.compile(r'Turnpike|Thruway|Garden State|Bridge|Tunnel|Expressway|Beltway|Bypass|Parkway', re.I)
ways, nodes = [], []
fp = (osmium.FileProcessor(src).with_locations()
      .with_filter(osmium.filter.KeyFilter('highway', 'barrier')))
for o in fp:
    t = o.tags
    if o.is_node():
        if t.get('barrier') == 'toll_booth' or t.get('highway') in ('toll_gantry', 'motorway_junction'):
            nodes.append(dict(id=o.id, lat=o.lat, lon=o.lon, tags=dict(t)))
    elif o.is_way():
        hw = t.get('highway', '')
        toll = t.get('toll') not in (None, 'no')
        main = hw in ('motorway', 'motorway_link', 'trunk', 'trunk_link')
        if toll or (main and (KEEP.search(t.get('name', '')) or t.get('ref'))) or (t.get('bridge') and main):
            try: pts = [(round(n.lat, 6), round(n.lon, 6)) for n in o.nodes]
            except osmium.InvalidLocationError: continue
            keep = {k: t[k] for k in ('highway', 'name', 'ref', 'toll', 'oneway', 'bridge', 'tunnel', 'bridge:name',
                    'tunnel:name', 'destination', 'destination:ref', 'access', 'layer', 'lanes', 'operator', 'junction:ref') if k in t}
            ways.append(dict(id=o.id, tags=keep, pts=pts))
json.dump(dict(ways=ways, nodes=nodes), open(f'data/osm/{name}.json', 'w'))
print(name, len(ways), 'ways', sum(w['tags'].get('toll') not in (None, 'no') for w in ways), 'toll', len(nodes), 'nodes')
