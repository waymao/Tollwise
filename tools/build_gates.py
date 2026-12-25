"""Build the toll geometry. Two passes:
  python3 tools/build_gates.py cells      -> data/build/cells.json (areas to scan)
  python3 tools/build_gates.py            -> data/gates.json (a line across the road for every toll point/link)
"""
import json, math, re, sys
from toll_spec import *
KX = lambda lat: 111320 * math.cos(math.radians(lat)); KY = 110540; G = 0.004
def d(a, b): return math.hypot((a[0]-b[0])*KY, (a[1]-b[1])*KX(a[0]))

def load(kind):
    seen = {}
    for s in ('new-york', 'new-jersey', 'pennsylvania', 'delaware'):
        try: j = json.load(open(f'{ROOT}/data/{kind}-{s}.json' if kind.startswith('build') else f'{ROOT}/data/osm/{s}.json'))
        except FileNotFoundError: continue
        for w in (j if isinstance(j, list) else j['ways']): seen[w['id']] = w
    return list(seen.values())

def names(w):
    t = w.get('tags'); 
    return [t.get('name', ''), t.get('bridge:name', ''), t.get('tunnel:name', '')] if t is not None else [w['name'], w['bname']]
def hw(w): return w['tags'].get('highway', '') if 'tags' in w else w['hw']

osm = load('osm')
def mainline(rx): 
    r = re.compile(rx); return [w for w in osm if not hw(w).endswith('_link') and any(r.search(n) for n in names(w) if n)]

def candidates(rx, a, b, pin, _c={}):
    """Points along the mainline between two interchanges, best (most central) first."""
    if rx not in _c: _c[rx] = mainline(rx)
    segs = []
    if pin:
        for w in _c[rx]:
            for p, q in zip(w['pts'], w['pts'][1:]):
                m = ((p[0]+q[0])/2, (p[1]+q[1])/2)
                if d(m, pin) < 3000: segs.append((d(m, pin), m))
    else:
        L = d(a, b)
        for w in _c[rx]:
            for p, q in zip(w['pts'], w['pts'][1:]):
                n = max(1, int(d(p, q) // 60))
                for k in range(n):
                    f = (k + .5) / n; m = (p[0]+(q[0]-p[0])*f, p[1]+(q[1]-p[1])*f); x, y = d(m, a), d(m, b)
                    if x + y < 1.9 * L + 500: segs.append((abs(x - y) + .5 * (x + y - L), m))
    segs.sort(); out = []
    for s, m in segs:
        if all(d(m, o) > 120 for o in out): out.append(m)
        if len(out) >= 14: break
    return out

SPEC = []   # (id, kind, candidate points, regex, heading, half-width metres)
for cid, c in CORRIDORS.items():
    for l in c['links']:
        a, b = c['nodes'][l[0]][1:], c['nodes'][l[1]][1:]
        rx = l[3] if len(l) > 3 else c['match']
        SPEC.append((f'{cid}:{l[0]}-{l[1]}', candidates(rx, a, b, l[2] if len(l) > 2 else None), rx, None, 170))
for p in POINTS:
    c = [w for w in mainline(p[5])] if p[5] else [w for w in osm if hw(w) in ('motorway', 'trunk')]
    m = sorted((d(((x[0]+y[0])/2, (x[1]+y[1])/2), (p[3], p[4])), ((x[0]+y[0])/2, (x[1]+y[1])/2)) for w in c for x, y in zip(w['pts'], w['pts'][1:]))[:8]
    assert m and m[0][0] < 700, (p[0], m[:1]); SPEC.append((p[0], [(p[3], p[4])] if m[0][0] < 60 else [m[0][1]], p[5], p[6], 90))
    SPEC[-1] = (SPEC[-1][0], [m[0][1]] + [q for _, q in m[1:]], *SPEC[-1][2:])
_gsp = [((x[0]+y[0])/2, (x[1]+y[1])/2) for w in mainline('Garden State Parkway') for x, y in zip(w['pts'], w['pts'][1:])]
for g in GSP: SPEC.append((g[0], sorted((m for m in _gsp if d(m, g[3:5]) < 700), key=lambda m: d(m, g[3:5])), r'Garden State Parkway', g[5], 90))
for i, p in GSP_SIDE: SPEC.append((f'{i}.side', [p], None, next(g[5] for g in GSP if g[0] == i), 22))
_toll_nodes = [(n['lat'], n['lon']) for n in json.load(open(f'{ROOT}/data/osm/new-jersey.json'))['nodes'] if n['tags'].get('barrier') == 'toll_booth' or n['tags'].get('highway') == 'toll_gantry']
_main_ids = [m for m in _gsp]
def booths(pts, r=330):
    out = []
    for n in sorted((n for n in _toll_nodes if any(d(n, p) < r for p in pts)), key=lambda n: min(d(n, p) for p in pts)):
        if all(d(n, o) > 12 for o in out) and not any(d(n, g[3:5]) < 60 for g in GSP): out.append(n)
    return out
for n, mp, pts in GSP_RAMPS:
    for i, p in enumerate(booths(pts)): SPEC.append((f'gsp.r{mp}.{i}', [p], None, None, 22))
for i, n, p in NJ_RAMPS: SPEC.append((i, [p], None, None, 25))
for n, p in NJ_PLAZAS: SPEC.append((f'njplaza:{n}', [p], None, None, 60))

if sys.argv[1:] == ['cells']:
    cells = {(int(p[0]/G)+i, int(p[1]/G)+j) for s in SPEC for p in s[1] for i in (-1, 0, 1) for j in (-1, 0, 1)}
    # long straight ways may have no node near the gate: pull in the ends of every mainline segment used
    json.dump(sorted(cells), open(f'{ROOT}/data/build/cells.json', 'w')); print(len(SPEC), 'gates', len(cells), 'cells'); sys.exit()

near = load('build/near'); grid = {}
ids = {w['id'] for w in near}
for w in osm:                      # make sure long mainline spans are present even with no node nearby
    if w['id'] not in ids: near.append(dict(id=w['id'], hw=hw(w), name=w['tags'].get('name', ''), bname=w['tags'].get('bridge:name', '') or w['tags'].get('tunnel:name', ''), ref=w['tags'].get('ref', ''), oneway=w['tags'].get('oneway', ''), toll=w['tags'].get('toll', ''), pts=w['pts']))
for w in near:
    w['pts'] = [tuple(p) for p in w['pts']]
    for p, q in zip(w['pts'], w['pts'][1:]):
        n = max(1, int(max(abs(p[0]-q[0]), abs(p[1]-q[1])) / G * 2) + 1)
        for k in range(n + 1): grid.setdefault((int((p[0]+(q[0]-p[0])*k/n)/G), int((p[1]+(q[1]-p[1])*k/n)/G)), set()).add((w['id'], p, q))
byid = {w['id']: w for w in near}

def gate(pt, rx, half, toll_only, head=None):
    """Line across every matching carriageway at pt -> (a, b, bearing, lanes, conflicts)."""
    r = re.compile(rx) if rx else None; kx = KX(pt[0])
    xy = lambda p: ((p[1]-pt[1])*kx, (p[0]-pt[0])*KY)
    segs = {s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in grid.get((int(pt[0]/G)+i, int(pt[1]/G)+j), ())}
    def ok(w):
        if toll_only: return (w['hw'] != 'motorway' or half == 60) and (w['toll'] == 'yes' or w['hw'].endswith('_link'))
        if r and any(r.search(n) for n in (w['name'], w['bname']) if n): return True
        return w['hw'] in ('motorway', 'trunk') and not (w['name'] and rx)
    def dist(s):
        (x1, y1), (x2, y2) = xy(s[1]), xy(s[2]); L = (x2-x1)**2+(y2-y1)**2 or 1e-9; t = max(0, min(1, -(x1*(x2-x1)+y1*(y2-y1))/L)); return math.hypot(x1+t*(x2-x1), y1+t*(y2-y1))
    mine = [s for s in segs if ok(byid[s[0]]) and dist(s) < half + 60]
    if not mine: return None
    s0 = min(mine, key=dist); (x1, y1), (x2, y2) = xy(s0[1]), xy(s0[2]); th = math.atan2(y2-y1, x2-x1); ux, uy = math.cos(th), math.sin(th); nx, ny = -uy, ux
    def hit(s):   # offset along the gate line where this segment crosses it
        (x1, y1), (x2, y2) = xy(s[1]), xy(s[2]); a, b = x1*ux+y1*uy, x2*ux+y2*uy
        if (a > 0) == (b > 0): return None
        t = a/(a-b); return (x1+(x2-x1)*t)*nx + (y1+(y2-y1)*t)*ny
    hs = [(hit(s), s) for s in segs]; hs = [(h, s) for h, s in hs if h is not None and abs(h) <= half + 40]
    def against(s):   # one-way roadway running opposite to the tolled direction
        if head is None or byid[s[0]]['oneway'] != 'yes': return False
        (x1, y1), (x2, y2) = xy(s[1]), xy(s[2]); return (x2-x1)*math.sin(math.radians(head)) + (y2-y1)*math.cos(math.radians(head)) < 0
    own = sorted(h for h, s in hs if ok(byid[s[0]]) and abs(h) <= half and not against(s))
    if not own: return None
    other = [h for h, s in hs if ok(byid[s[0]]) and against(s)]; m = 9 if not toll_only else 4
    lo = own[0] - min([m] + [(own[0]-h)*.45 for h in other if h < own[0]]); hi = own[-1] + min([m] + [(h-own[-1])*.45 for h in other if h > own[-1]])
    inner = [round(h) for h in other if lo <= h <= hi]; undiv = any(byid[s[0]]['oneway'] != 'yes' for h, s in hs if ok(byid[s[0]]) and lo <= h <= hi)
    bad = [(round(h), byid[s[0]]['hw'], byid[s[0]]['name'] or byid[s[0]]['ref']) for h, s in hs if not ok(byid[s[0]]) and lo <= h <= hi]
    P = lambda o: [round(pt[0]+o*ny/KY, 6), round(pt[1]+o*nx/kx, 6)]
    return P(lo), P(hi), (90-math.degrees(th)) % 360, len(own), bad, hi-lo, undiv, inner

out, warn = {}, []
for gid, cands, rx, head, half in SPEC:
    best = None
    for c in cands:
        g = gate(c, rx, half, rx is None, head)
        if g and (best is None or (len(g[4]), g[3] < 2) < (len(best[4]), best[3] < 2)): best = g
        if best and not best[4] and (best[3] > 1 or ':' not in gid or gid.startswith('njplaza')): break
    if not best: warn.append((gid, 'NO GATE')); continue
    a, b, brg, n, bad, width, undiv, inner = best
    if inner: warn.append((gid, 'free direction inside gate', inner))
    if bad: warn.append((gid, 'crossed by', bad))
    out[gid] = dict(a=a, b=b, w=round(width), n=n)
    if head is not None:
        out[gid]['heading'] = head
        if undiv: out[gid]['undivided'] = 1
        if min(abs((brg-head+180) % 360-180), abs((brg+180-head+180) % 360-180)) > 35: warn.append((gid, 'heading off', head, round(brg)))
json.dump(out, open(f'{ROOT}/data/gates.json', 'w'), indent=0)
print(len(out), 'gates'); [print('WARN', *w) for w in warn]
print('single-carriageway links:', [k for k, v in out.items() if ':' in k and v['n'] < 2 and not k.startswith('njplaza')])
print('widest:', sorted(((v['w'], k) for k, v in out.items()), reverse=True)[:8])
