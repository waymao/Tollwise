"""Combine toll_spec + gates into data/network.json, the file the app loads."""
import json
from toll_spec import *
g = json.load(open(f'{ROOT}/data/gates.json')); G = lambda k: [*g[k]['a'], *g[k]['b']]
net = dict(corridors={}, points={})
for cid, c in CORRIDORS.items():
    net['corridors'][cid] = dict(agency=c['agency'], name=c['name'], nodes={k: list(v) for k, v in c['nodes'].items()},
        links=[dict(a=l[0], b=l[1], gate=G(f'{cid}:{l[0]}-{l[1]}')) for l in c['links']])
P = net['points']
for i, ag, label, *_ in POINTS: P[i] = dict(agency=ag, label=label, gate=G(i), **{k: g[i][k] for k in ('heading', 'undivided') if k in g[i]})
for i, n, mp, _, _, h in GSP: P[i] = dict(agency='gsp', label=f'{n} toll plaza', mp=mp, gate=G(i), **({'heading': h} if h is not None else {}))
for i, _ in GSP_SIDE: P[f'{i}.side'] = dict(P[i], gate=G(f'{i}.side'))
for n, mp, _ in GSP_RAMPS:
    for k in sorted(k for k in g if k.startswith(f'gsp.r{mp}.')): P[k] = dict(agency='gsp', label=n if n.endswith('Ramp') else f'{n} ramp', mp=mp, gate=G(k))
for i, n, _ in NJ_RAMPS: P[i] = dict(agency='njta', label=n, gate=G(i))
for n, _ in NJ_PLAZAS: P[f'njplaza:{n}'] = dict(agency='marker', label=n, gate=G(f'njplaza:{n}'))
json.dump(net, open(f'{ROOT}/data/network.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(P), 'points', sum(len(c['links']) for c in net['corridors'].values()), 'links')
