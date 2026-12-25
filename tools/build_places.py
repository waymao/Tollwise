"""Well-known places people type by nickname -> data/places.json (coordinates from the public Photon geocoder)."""
import json, time, urllib.parse, urllib.request
Q = [("JFK Airport","jfk kennedy john f","John F. Kennedy International Airport",40.6446,-73.7826),("LaGuardia Airport","lga la guardia","LaGuardia Airport",40.7747,-73.872),("Newark Liberty Airport","ewr newark international","Newark Liberty International Airport",40.6912,-74.1815),("Philadelphia Airport","phl international","Philadelphia International Airport",39.8765,-75.2415),
 ("Times Square","42nd","Times Square Manhattan",40.758,-73.9855),("Penn Station","nyc new york moynihan","Moynihan Train Hall",40.7514,-73.995),("Grand Central Terminal","station gct","Grand Central Terminal",40.7527,-73.9772),("World Trade Center","wtc one 9/11","One World Trade Center",40.7127,-74.0134),
 ("Yankee Stadium","bronx","Yankee Stadium",40.8296,-73.9262),("Citi Field","mets queens","Citi Field",40.7571,-73.8458),("MetLife Stadium","giants jets meadowlands","MetLife Stadium",40.8135,-74.0745),("Barclays Center","brooklyn nets","Barclays Center",40.6826,-73.9754),("Madison Square Garden","msg knicks","Madison Square Garden",40.7505,-73.9934),
 ("Woodbury Common","outlets premium central valley","Woodbury Common Premium Outlets",41.3155,-74.1255),("American Dream","mall rutherford","American Dream Meadowlands",40.809,-74.068),("Princeton University","","Princeton University",40.3431,-74.6551),("Independence Hall","philadelphia liberty bell","Independence Hall Philadelphia",39.9489,-75.15),
 ("Atlantic City Boardwalk","ac casino","Atlantic City Boardwalk",39.3573,-74.4237),("Niagara Falls State Park","","Niagara Falls State Park",43.0828,-79.0676),("Hersheypark","hershey","Hersheypark",40.288,-76.6547),("Coney Island","luna park brooklyn","Coney Island",40.5749,-73.9786),("Port Authority Bus Terminal","","Port Authority Bus Terminal",40.7569,-73.9903)]
out = []
for name, alias, q, lat, lon in Q:
    u = 'https://photon.komoot.io/api?' + urllib.parse.urlencode(dict(q=q, limit=5, lang='en', lat=lat, lon=lon))
    try: fs = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'python'}), timeout=8))['features']
    except Exception as e: print('ERR', name, e); fs = []
    near = [f for f in fs if abs(f['geometry']['coordinates'][1]-lat) < .015 and abs(f['geometry']['coordinates'][0]-lon) < .02]
    p = near[0]['properties'] if near else {}; ok = bool(near); print('ok ' if ok else 'UNCONFIRMED', name, p.get('name'), near[0]['geometry']['coordinates'] if near else None)
    if ok: out.append(dict(name=name, alias=alias, detail=', '.join(x for x in (p.get('city') or p.get('district') or p.get('county'), p.get('state')) if x), lat=lat, lon=lon))
    time.sleep(.3)
json.dump(out, open('data/places.json', 'w'), indent=1); print(len(out), 'of', len(Q))
