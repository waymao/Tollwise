"""Hand-written description of the toll network: which roads, nodes, links and bridges exist.
Coordinates only need to be roughly right; build_gates.py snaps them onto OSM geometry."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def _pa_nodes():
    s = open(f'{ROOT}/data/raw/pa/calc.html', encoding='utf-8-sig').read()
    i = s.index('var serverData =') + len('var serverData =')
    d, _ = json.JSONDecoder().raw_decode(s[i:].lstrip())
    out = {}
    for x in d['tollInterchanges']:
        road = x['title'].split('[')[1].split(']')[0]; num = x['title'].split(' - ')[0].strip()
        out.setdefault((road, num), (x['title'].split('] ')[1], x['latitude'], x['longitude']))
    return out

def _ny_nodes():
    out = {}
    for r in json.load(open(f'{ROOT}/data/raw/ny/interchanges.json')):
        if r.get('type') == 'Interchange': out[(r['route_id'], r['exit'])] = (r['description'], float(r['latitude']), float(r['longitude']))
    return out

PA, NY = _pa_nodes(), _ny_nodes()
N = lambda name, lat, lon: (name, lat, lon)

NJTP = {
 '1': N('Exit 1 · Delaware Memorial Bridge', 39.6808, -75.4729), '2': N('Exit 2 · US-322 Swedesboro', 39.7540, -75.2757),
 '3': N('Exit 3 · NJ-168 Runnemede', 39.8600, -75.0729), '4': N('Exit 4 · NJ-73 Mount Laurel', 39.9320, -74.9520),
 '5': N('Exit 5 · Burlington–Mount Holly', 40.0263, -74.8217), 'J6': N('PA Extension junction', 40.0910, -74.7354),
 '6': N('Exit 6 · Pennsylvania Turnpike', 40.1023, -74.7917), '7': N('Exit 7 · US-206 Bordentown', 40.1268, -74.6972),
 '7A': N('Exit 7A · I-195 Trenton', 40.1941, -74.6008), '8': N('Exit 8 · NJ-33 Hightstown', 40.2638, -74.5115),
 '8A': N('Exit 8A · Jamesburg–Cranbury', 40.3512, -74.4731), '9': N('Exit 9 · NJ-18 New Brunswick', 40.4796, -74.4035),
 '10': N('Exit 10 · I-287 Metuchen', 40.5269, -74.3408), '11': N('Exit 11 · Garden State Parkway', 40.5451, -74.2894),
 '12': N('Exit 12 · Carteret', 40.5958, -74.2339), '13': N('Exit 13 · I-278 Goethals Bridge', 40.6362, -74.2089),
 '13A': N('Exit 13A · Newark Airport', 40.6654, -74.1815), '14': N('Exit 14 · I-78 Newark', 40.7005, -74.1545),
 '14A': N('Exit 14A · Bayonne', 40.6872, -74.0987), '14B': N('Exit 14B · Liberty State Park', 40.7027, -74.0668),
 '14C': N('Exit 14C · Holland Tunnel', 40.7120, -74.0560), '15E': N('Exit 15E · Newark–Jersey City', 40.7295, -74.1290),
 '15W': N('Exit 15W · I-280', 40.7541, -74.1183), '15X': N('Exit 15X · Secaucus Junction', 40.7607, -74.0790),
 '16E': N('Exit 16E/17 · Lincoln Tunnel', 40.7780, -74.0580), '16W': N('Exit 16W · NJ-3 Meadowlands', 40.7999, -74.0758),
 '18E': N('Exit 18E · George Washington Bridge', 40.8252, -74.0267), '18W': N('Exit 18W · George Washington Bridge', 40.8178, -74.0438),
}
def pick(road, ids, sep='-'):
    return {i: (f'Exit {i} · ' + PA[(road, i)][0].split(' (')[0], *PA[(road, i)][1:]) for i in ids}
def nyp(route, ids): return {i: (f'Exit {i} · ' + NY[(route, i)][0].split(' - ')[0].split(' (')[0].strip(), *NY[(route, i)][1:]) for i in ids}
chain = lambda ids: list(zip(ids, ids[1:]))

PA_MAIN = '2 10 13 28 39 48 57 67 75 91 110 146 161 180 189 201 226 236 242 247 266 286 298 312 320 326 333 339 340 343 351 352'.split()
PA_NE = '31 44 56 74 87 95 105 115 122 131'.split()
NY_E = '15 16 17 18 19 20 21 21B 21A 22 23 24 25 25A 26 27 28 29 29A 30 31 32 33 34 34A 35 36 37 38 39 40 41 42 43 44 45 46 47 48 48A 49 50'.split()
NY_ERIE = '55 56 57 57A 58 59 60 61'.split()

pa_nodes = {**{i: (f'Exit {i} · ' + PA[('276' if ('276', i) in PA else '76', i)][0], *PA[('276' if ('276', i) in PA else '76', i)][1:]) for i in PA_MAIN},
            **pick('476', PA_NE),
            '40': (PA[('I-95', '40')][0] and 'I-95 Connector', *PA[('I-95', '40')][1:]), '42': ('Exit 42 · Levittown/Bristol', *PA[('I-95', '42')][1:]),
            '43': ('Delaware River Bridge', 40.1170, -74.8304)}
ny_nodes = {**nyp('ML', NY_E + NY_ERIE), **nyp('B', ['B1', 'B2', 'B3'])}

# Links list pairs of adjacent interchanges. An optional third item pins the gate location by hand.
CORRIDORS = {
 'njtp': dict(agency='njta', name='New Jersey Turnpike', match=r'New Jersey Turnpike', nodes=NJTP, links=[
    *chain('1 2 3 4 5 J6 7 7A 8 8A 9 10 11 12 13 13A 14'.split()), ('J6', '6', (40.0935, -74.7640)),
    ('14', '14A', (40.6945, -74.1200)), ('14A', '14B', (40.6935, -74.0850)), ('14B', '14C', (40.7062, -74.0619)),
    ('14', '15E', (40.7255, -74.1323)), ('15E', '15X', (40.7560, -74.0960), r'Eastern Spur'), ('15X', '16E', (40.7665, -74.0675)), ('16E', '18E', (40.8080, -74.0330)),
    ('15E', '15W', (40.7490, -74.1204), r'Western Spur'), ('15W', '16W', (40.7750, -74.1010), r'Western Spur'), ('16W', '18W', (40.8113, -74.0598))]),
 'patp': dict(agency='ptc', name='Pennsylvania Turnpike', match=r'Pennsylvania Turnpike', nodes=pa_nodes, links=[
    *chain(PA_MAIN), ('333', '31'), *chain(PA_NE), ('352', '40'), ('40', '42'), ('42', '43')]),
 'pa43': dict(agency='ptc', name='Mon/Fayette Expressway', match=r'Mon/Fayette', nodes=pick('43', '2 4 8 15 18 22 26 28 30 32 34 36 39 44 48 54 57'.split()),
    links=chain('2 4 8 15 18 22 26 28 30 32 34 36 39 44 48 54 57'.split())),
 'pa66': dict(agency='ptc', name='Amos K. Hutchinson Bypass', match=r'Hutchinson', nodes=pick('66', '1 4 6 8 9 12'.split()), links=chain('1 4 6 8 9 12'.split())),
 'pa376': dict(agency='ptc', name='Beaver Valley Expressway', match=r'Beaver Valley', nodes=pick('376', '15 17 20 26 29 31'.split()), links=chain('15 17 20 26 29 31'.split())),
 'pa576': dict(agency='ptc', name='Southern Beltway', match=r'Southern Beltway', nodes=pick('576', '1 2 4 6 8 11 16 18'.split()), links=chain('1 2 4 6 8 11 16 18'.split())),
 'nyst': dict(agency='nysta', name='New York State Thruway', match=r'New York State Thruway', nodes=ny_nodes, links=[
    ('15', '16', (41.2300, -74.1800)), *chain(NY_E[1:]), ('21A', 'B1'), ('B1', 'B2'), ('B2', 'B3'), *chain(NY_ERIE)]),
}

# id: (agency, label, lat, lon, regex, tolled heading in degrees or None for both ways)
B = dict
POINTS = [
 # MTA Bridges & Tunnels (tolled both ways)
 ('mta.rfk.q', 'mta', 'RFK (Triborough) Bridge', 40.7795, -73.9265, r'Kennedy', None),
 ('mta.rfk.m', 'mta', 'RFK (Triborough) Bridge', 40.8004, -73.9283, r'Kennedy', None),
 ('mta.rfk.b', 'mta', 'RFK (Triborough) Bridge', 40.8017, -73.9169, r'Kennedy', None),
 ('mta.whitestone', 'mta', 'Bronx–Whitestone Bridge', 40.8015, -73.8293, r'Whitestone Bridge', None),
 ('mta.throgs', 'mta', 'Throgs Neck Bridge', 40.8009, -73.7930, r'Throgs Neck Bridge', None),
 ('mta.verrazzano', 'mta', 'Verrazzano-Narrows Bridge', 40.6066, -74.0447, r'Verrazzano', None),
 ('mta.qmt', 'mta', 'Queens-Midtown Tunnel', 40.7455, -73.9630, r'Midtown Tunnel', None),
 ('mta.carey', 'mta', 'Hugh L. Carey Tunnel', 40.6950, -74.0135, r'Battery Tunnel|Carey', None),
 ('mta.henryhudson', 'mta', 'Henry Hudson Bridge', 40.8778, -73.9222, r'Henry Hudson', None),
 ('mta.crossbay', 'mta', 'Cross Bay Bridge', 40.5925, -73.8200, r'Cross Bay Bridge', None),
 ('mta.marine', 'mta', 'Marine Parkway Bridge', 40.5735, -73.8850, r'Marine Parkway', None),
 # Port Authority (tolled entering New York)
 ('pa.gwb', 'panynj', 'George Washington Bridge', 40.8517, -73.9527, r'George Washington Bridge', 115),
 ('pa.lincoln', 'panynj', 'Lincoln Tunnel', 40.7627, -74.0100, r'^Lincoln Tunnel$', 130),
 ('pa.holland', 'panynj', 'Holland Tunnel', 40.7274, -74.0210, r'^Holland Tunnel$', 100),
 ('pa.goethals', 'panynj', 'Goethals Bridge', 40.6354, -74.1964, r'Goethals Bridge', 110),
 ('pa.bayonne', 'panynj', 'Bayonne Bridge', 40.6420, -74.1421, r'Bayonne Bridge', 200),
 ('pa.outerbridge', 'panynj', 'Outerbridge Crossing', 40.5247, -74.2470, r'Outerbridge', 90),
 # Thruway fixed barriers
 ('ny.cuomo', 'nysta', 'Gov. Mario M. Cuomo Bridge', 41.0709, -73.8870, r'New York State Thruway', 90),
 ('ny.yonkers', 'nysta', 'Yonkers Toll Barrier', 40.9756, -73.8586, r'New York State Thruway', None),
 ('ny.newrochelle', 'nysta', 'New Rochelle Toll Barrier', 40.9268, -73.7699, r'New England Thruway', 45),
 ('ny.sgi', 'nysta', 'South Grand Island Bridge', 42.9985, -78.9369, r'South Grand Island|Niagara Thruway', 315),
 ('ny.ngi', 'nysta', 'North Grand Island Bridge', 43.0690, -78.9907, r'Niagara Thruway|Niagara Expressway', 180),
 ('ny.spring', 'nysta', 'Spring Valley Toll Barrier', 41.0984, -74.0546, r'New York State Thruway', 310),   # trucks only
 # New York State Bridge Authority (tolled eastbound)
 ('nysba.bear', 'nysba', 'Bear Mountain Bridge', 41.3199, -73.9820, r'Bear Mountain Bridge', 90),
 ('nysba.newburgh', 'nysba', 'Newburgh–Beacon Bridge', 41.5195, -73.9990, r'Newburgh', 105),
 ('nysba.mid', 'nysba', 'Mid-Hudson Bridge', 41.7031, -73.9459, r'Mid-Hudson', 90),
 ('nysba.kingston', 'nysba', 'Kingston–Rhinecliff Bridge', 41.9786, -73.9490, r'Kingston', 110),
 ('nysba.rvw', 'nysba', 'Rip Van Winkle Bridge', 42.2235, -73.8460, r'Rip Van', 80),
 # Delaware River Joint Toll Bridge Commission (tolled entering Pennsylvania)
 ('jt.trenton', 'drjtbc', 'Trenton–Morrisville Bridge', 40.2078, -74.7705, r'Trenton-Morrisville', 225),
 ('jt.scudder', 'drjtbc', 'Scudder Falls Bridge', 40.2582, -74.8484, r'Scudder|Delaware Expressway', 235),
 ('jt.lambertville', 'drjtbc', 'New Hope–Lambertville Bridge', 40.3803, -74.9545, r'New Hope-Lambertville', 260),
 ('jt.i78', 'drjtbc', 'I-78 Toll Bridge', 40.6700, -75.1840, r'Interstate 78 Toll Bridge', 327),
 ('jt.easton', 'drjtbc', 'Easton–Phillipsburg Bridge', 40.6945, -75.2035, r'Easton|William Penn|Lehigh Valley', 270),
 ('jt.portland', 'drjtbc', 'Portland–Columbia Bridge', 40.9215, -75.0919, r'Portland-Columbia', 225),
 ('jt.watergap', 'drjtbc', 'Delaware Water Gap Bridge', 40.9755, -75.1290, r'', 330),
 ('jt.milford', 'drjtbc', 'Milford–Montague Bridge', 41.3085, -74.8014, r'Milford-Montague', 328),
 # Delaware River Port Authority (tolled entering Pennsylvania)
 ('dr.franklin', 'drpa', 'Ben Franklin Bridge', 39.9529, -75.1344, r'Benjamin Franklin Bridge', 290),
 ('dr.whitman', 'drpa', 'Walt Whitman Bridge', 39.9060, -75.1300, r'Walt Whitman', 300),
 ('dr.ross', 'drpa', 'Betsy Ross Bridge', 39.9857, -75.0672, r'Betsy Ross', 320),
 ('dr.barry', 'drpa', 'Commodore Barry Bridge', 39.8290, -75.3725, r'Barry', 325),
 # Tolled, but with no rate in this app: shown as a warning so totals are never silently low.
 ('x.tacony', 'other', 'Tacony–Palmyra Bridge', 40.0120, -75.0430, r'Tacony', 320),
 ('x.burlington', 'other', 'Burlington–Bristol Bridge', 40.0820, -74.8697, r'Burlington', 340),
 ('x.dingmans', 'other', 'Dingmans Bridge', 41.2201, -74.8602, r'Dingmans', None),
 ('x.delmem', 'other', 'Delaware Memorial Bridge', 39.6890, -75.5190, r'Delaware Memorial', 293),
 ('x.de95', 'other', 'Delaware Turnpike (I-95)', 39.6456, -75.7622, r'Delaware Turnpike|Kennedy Memorial', None),
 ('x.de1n', 'other', 'Delaware Route 1', 39.5255, -75.6508, r'Korean War', None),
 ('x.de1s', 'other', 'Delaware Route 1 (Dover)', 39.1849, -75.5147, r'Korean War', None),
 ('x.us301', 'other', 'US-301 (Delaware)', 39.4327, -75.7599, r'First Responders', None),
 ('x.ace1', 'other', 'Atlantic City Expressway (Egg Harbor)', 39.5151, -74.6884, r'Atlantic City Expressway', None),
 ('x.ace2', 'other', 'Atlantic City Expressway (Pleasantville)', 39.4215, -74.5701, r'Atlantic City Expressway', None),
]

# Garden State Parkway: (id, label, milepost, OSM toll-node position, tolled heading or None)
GSP = [
 ('gsp.pascack', 'Pascack Valley', '166.1', 40.97963, -74.07104, 190), ('gsp.bergen', 'Bergen', '160.5', 40.90839, -74.0975, 20),
 ('gsp.essex', 'Essex', '150.7', 40.80511, -74.1843, 200), ('gsp.union', 'Union', '142.7', 40.70347, -74.24645, 20),
 ('gsp.raritan', 'Raritan', '125.4', 40.48537, -74.30346, 180), ('gsp.asbury', 'Asbury Park', '104.0', 40.25039, -74.08165, 0),
 ('gsp.toms', 'Toms River', '84.7', 39.99711, -74.20635, None), ('gsp.barnegat', 'Barnegat', '68.9', 39.77451, -74.24523, 190),
 ('gsp.newgretna', 'New Gretna', '53.5', 39.61299, -74.42424, 40), ('gsp.greategg', 'Great Egg', '28.8', 39.30675, -74.61827, 200),
 ('gsp.capemay', 'Cape May', '19.4', 39.19375, -74.70967, 20),
]
# Separate booths beside a mainline plaza: (plaza, OSM toll-node position). Same toll, one gate each.
GSP_SIDE = [('gsp.union', (40.70262, -74.24673)), ('gsp.bergen', (40.90888, -74.09585)), ('gsp.capemay', (39.19361, -74.71008)), ('gsp.barnegat', (39.77465, -74.2449))]
GSP_RAMPS = [
 ('Paramus', '164.6', [(40.95784, -74.06653), (40.95998, -74.06549)]), ('Saddle Brook', '160.3', [(40.90545, -74.10023)]),
 ('Clifton', '156.1', [(40.87693, -74.16878), (40.87827, -74.16572)]), ('Passaic', '154.5', [(40.85029, -74.17513), (40.85237, -74.17448)]),
 ('Watchung', '152.6', [(40.82943, -74.17788)]), ('Bloomfield', '148.9', [(40.78397, -74.20068), (40.78692, -74.19979)]),
 ('East Orange', '147.1', [(40.75572, -74.20779)]), ('Irvington', '146.1', [(40.73915, -74.21738)]),
 ('Union Ramp', '142.8', [(40.70929, -74.24808)]), ('Sayreville', '125.0', [(40.49737, -74.30181)]),
 ('Matawan', '117.1', [(40.42129, -74.21499)]), ('Keyport', '118.6', [(40.42163, -74.20613)]),
 ('Holmdel', '113.6', [(40.37271, -74.14351), (40.37516, -74.15056)]), ('Red Bank', '110.3', [(40.33781, -74.10275), (40.33981, -74.10131)]),
 ('Eatontown', '106.5', [(40.28491, -74.08351)]), ('Belmar/Wall', '98.0', [(40.17496, -74.09883)]),
 ('Brick', '93.0', [(40.10165, -74.13901)]), ('Lakewood', '90.1', [(40.064, -74.16397)]),
 ('Berkeley', '77.9', [(39.89365, -74.21129), (39.90596, -74.21288)]), ('Forked River', '75.3', [(39.8633, -74.22177), (39.86444, -74.21814)]),
 ('Waretown', '70.4', [(39.79353, -74.23458), (39.79508, -74.23917)]), ('Somers Point', '30.2', [(39.32194, -74.61484)]),
 ('Wildwood', '3.8', [(39.007, -74.86534), (39.0106, -74.86735)]),
]
# Flat-rate NJ Turnpike ramps that sit outside the ticket matrix.
NJ_RAMPS = [('nj.6a', 'Exit 6A · US-130 ramp', (40.10143, -74.78938)), ('nj.19w', 'Exit 19W · Meadowlands', (40.81409, -74.05874))]
# Plazas that pin down which spur a Turnpike trip really used.
NJ_PLAZAS = [('15E', (40.73085, -74.12463)), ('15W', (40.75441, -74.12317))]
