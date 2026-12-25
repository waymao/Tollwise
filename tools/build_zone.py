# /// script
# dependencies = ["shapely", "pyproj"]
# ///
"""Congestion Relief Zone: MTA geofence -> data/zone.json."""
import json; from shapely.geometry import shape; from shapely.ops import transform; from pyproj import Transformer
f = Transformer.from_crs(4326, 32618, always_xy=True).transform
P = [shape(r['polygon']) for r in json.load(open('data/raw/mta/cbd.json'))]
ring = lambda p: [[round(y, 6), round(x, 6)] for x, y in p.exterior.coords]
M = [transform(f, p) for p in P]
json.dump(dict(rings=[ring(p) for p in P], areas=[round(m.area) for m in M]), open('data/zone.json', 'w'))
print([round(m.area/1e6, 2) for m in M], 'km2')
