"""Compile data/rates.json from the agencies' published schedules in data/raw. Fails loudly on anything unexpected."""
import json, re, os
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/data/raw'
txt = lambda p: open(f'{R}/{p}').read()
c = lambda x: round(float(x) * 100)            # dollars -> integer cents

# ---------------------------------------------------------------- PA Turnpike
def pa_matrix(f):
    m = {}
    for page in txt(f'pa/{f}.txt').split('\f'):
        if not re.search(r'#\s*\d+|Toll Schedule', page) or '2 Axle' not in page: continue
        rows = re.findall(r'^\s*(\d{1,3})\s+([A-Z][^\n$]*?)(?:\s+(\$[\d.]+[^\n]*))?$', page, re.M)
        rows = [r for r in rows if not re.match(r'(Axle|2 Axle)', r[1])]
        if len(rows) < 3: continue
        blank = [r[0] for r in rows if not r[2] and not re.search(r'No Toll|See Maps', r[1])]
        assert len(blank) == 1, (f, blank, rows[:4]); e = blank[0]; assert e not in m, (f, e)
        m[e] = {r[0]: c(r[2].split()[0].strip('$')) for r in rows if r[2]}
    return m
def pa_points27(f):
    out, pend = {}, None
    for l in txt(f'pa/{f}.txt').split('\n'):
        k = re.search(r'\(([BSGM]\d\d)\)', l); v = re.findall(r'\$(\d+\.\d\d)', l)
        if k and v: out[k[1]] = c(v[0]); pend = None
        elif k and re.search(r'^\s*(Old|Searights|Hill|Bull|Coyle|PA 136|Exit|S\d)', l): pend = k[1]
        elif pend and v: out[pend] = c(v[0]); pend = None
    return out
# 2026 extension rates are printed on maps rather than tables; transcribed from pages 55, 57, 58 and 59.
PTS26 = {'ez': dict(B17=1.65, B18=3.18, B20=1.65, B29=1.65, B30=1.65, S03=1.65, S07=1.65, S14=1.65, G04=2.08, G05=3.18, G06=2.08, G08=1.65, G09=1.65,
                    M04=1.65, M05=2.08, M15=1.65, M18=1.65, M19=3.18, M22=1.65, M26=1.65, M35=2.08, M39=1.65, M44=1.65, M48=1.65, M52=3.18, M55=0.97),
         'plate': dict(B17=3.30, B18=6.36, B20=3.30, B29=3.30, B30=3.30, S03=3.28, S07=3.28, S14=3.28, G04=4.16, G05=6.36, G06=4.16, G08=3.30, G09=3.30,
                    M04=3.72, M05=5.14, M15=3.72, M18=3.72, M19=6.12, M22=3.72, M26=3.72, M35=5.14, M39=3.72, M44=3.72, M48=3.72, M52=6.12, M55=1.94)}
pts27 = {'ez': pa_points27('ez27'), 'plate': pa_points27('tbp27')}
for k in pts27:
    miss = set(PTS26[k]) - set(pts27[k])
    if miss: print('2027 PA', k, 'points not machine-readable:', sorted(miss))
    for p in miss:                       # multi-line rows: same tariff group as M04 in every published year
        assert p[0] == 'M' and PTS26[k][p] == PTS26[k]['M04']; pts27[k][p] = pts27[k]['M04']
    for p, v in PTS26[k].items(): assert p == 'M55' or 1.03 < pts27[k][p] / c(v) < 1.045, (k, p, v, pts27[k][p])
pa = [dict(frm='2026-01-04', ez=pa_matrix('ez26'), plate=pa_matrix('tbp26'), pts={k: {p: c(v) for p, v in d.items()} for k, d in PTS26.items()}),
      dict(frm='2027-01-03', ez=pa_matrix('ez27'), plate=pa_matrix('tbp27'), pts=pts27)]
IDS = '2 10 13 28 39 48 57 67 75 91 110 146 161 180 189 201 226 236 242 247 266 286 298 312 320 326 333 339 343 351 42 43 31 44 56 74 87 95 105 115 122 131'.split()
for v in pa:
    for k in ('ez', 'plate'): assert not set(IDS) - set(v[k]), set(IDS) - set(v[k])
# published headline checks: Ohio line to New Jersey line; Allegheny Valley to Pittsburgh
assert pa[0]['ez']['2']['43'] == 6276 and pa[1]['ez']['2']['43'] == 6474, (pa[0]['ez']['2']['43'], pa[1]['ez']['2']['43'])
assert pa[0]['ez']['48']['57'] == 179 and pa[0]['plate']['48']['57'] == 358

# ---------------------------------------------------------------- NJ Turnpike
NJ = "1 2 3 4 5 6 6A 7 7A 8 8A 9 10 11 12 13 13A 14 14A 14B 14C 15E 15W 15X 16E 16W 17 18E 18W 19W".split()
nj = {'cash': {}, 'ez': {}, 'off': {}}
for page in txt('nj/c1-2026.txt').split('\f'):
    L = page.split('\n'); h = next((i for i, l in enumerate(L) if ' 19W*' in l), None)
    if h is None: continue
    cols = [(m.group().rstrip('*'), (m.start()+m.end())/2) for m in re.finditer(r'\S+', L[h]) if m.group() != 'Entry']
    assert [x for x, _ in cols] == NJ; block = []
    for l in L[h+1:]:
        m = re.match(r'^(.{0,14}?)(Cash|NJ E-ZPass Off-Peak|E-ZPass)', l)
        if not m: continue
        block.append((m[1].strip(), {'Cash': 'cash', 'E-ZPass': 'ez'}.get(m[2], 'off'), [(c(v[0]), (v.start()+v.end())/2) for v in re.finditer(r'\d+\.\d\d', l)]))
        if block[-1][1] == 'off':
            assert [b[1] for b in block] == ['cash', 'ez', 'off']; e = next(b[0] for b in block if b[0])
            for _, k, vs in block:
                row = {}
                for v, x in vs: n, cx = min(cols, key=lambda q: abs(q[1]-x)); assert abs(cx-x) < 4 and n not in row, (e, k, n, x, cx); row[n] = v
                nj[k][e] = row
            block = []
assert list(nj['ez']) == NJ
for k in nj:                                   # the published matrix is symmetric; a column slip would break that
    for a in nj[k]:
        for b in nj[k][a]: assert nj[k][b][a] == nj[k][a][b], (k, a, b)
nj['cash'].setdefault('19W', {}).setdefault('19W', nj['ez']['19W']['19W'])
for a in nj['ez']:
    for b in nj['ez'][a]: assert nj['off'][a][b] <= nj['ez'][a][b] <= nj['cash'][a][b]
# NJTA indexes tolls 3% on 2027-01-01 but publishes the tables that day: project them and say so.
up = lambda d, step: {a: {b: round(v*1.03/step)*step for b, v in r.items()} for a, r in d.items()}
njta = [dict(frm='2026-01-01', **nj), dict(frm='2027-01-01', estimated=True, cash=up(nj['cash'], 5), ez=up(nj['ez'], 1), off=up(nj['off'], 1))]

def gsp(f):
    out = {}
    for l in txt(f'nj/{f}.txt').split('\n'):
        m = re.match(r'^\s*\*?\s*[A-Z][A-Za-z/ ()]+?\s+(\d+\.\d)\s.*?\$(\d+\.\d\d)', l)
        if m: out[m[1]] = c(m[2])
    return out
gez, gcash = gsp('gsp-ez-2026'), gsp('gsp-cash-2026'); assert len(gez) == len(gcash) == 34, (len(gez), len(gcash)); assert gez['166.1'] == 225 and gcash['142.7'] == 240
gspv = [dict(frm='2026-01-01', ez=gez, cash=gcash), dict(frm='2027-01-01', estimated=True, ez={k: round(v*1.03) for k, v in gez.items()}, cash={k: round(v*1.03/5)*5 for k, v in gcash.items()})]

# ---------------------------------------------------------------- NYS Thruway
BLOCKS = [('15 16 17 18 19 20 21 21B B1 B2 B3 22 23'.split(), 2), ('25A 26 27 28 29 29A 30 31 32 33 34 34A'.split(), 1), ('36 37 38 39'.split(), 1),
          ('39 40 41 42 43 44'.split(), 1), ('47 48 48A 49 50'.split(), 1), ('55 56 57 57A 58 59 60 61'.split(), 1)]
FIXED = ['23-24', '24-25', '25-25A', '34A-35', '35-36', '44-45', '45-46', '46-47']
def thruway(f):
    L = [l for l in txt(f'ny/{f}.txt').split('\f')[0].split('\n') if l.strip()]
    fixed = [c(re.search(r'Fixed toll\s+(\d+\.\d\d)', l)[1]) for l in L if 'Fixed toll' in l]; assert len(fixed) == 8, fixed
    rows = []
    for l in L:
        m = re.match(r'^\s*(\d+[AB]?|B\d)\s+[A-Z]', l)
        if m: rows.append((m[1], [c(v) for v in re.findall(r'(?<![\d$])\d?\d?\.\d\d(?!\d)|\d+\.\d\d', l[30:])]))
    mats, i = [], 0
    for ids, skip in BLOCKS:
        mat = {}
        for k in range(skip, len(ids)):
            while rows[i][0] != ids[k] or (len(rows[i][1]) != k): i += 1
            for a, v in zip(ids, rows[i][1]): mat[f'{a}|{ids[k]}'] = v
            i += 1
        mats.append(mat)
    return dict(blocks=mats, fixed=dict(zip(FIXED, fixed)))
g = lambda i, yonk, nr, harr, gi, cuomo: dict(yonkers=c(yonk), newrochelle=c(nr), harriman=c(harr), grandisland=c(gi), cuomo=c(cuomo))
ny = [dict(frm='2026-01-01', ny=dict(thruway('2024-ny-ezpass'), **g(0, 1.25, 1.74, 1.25, 1.00, 7.25)), other=dict(thruway('2024-non-ny'), **g(0, 2.19, 3.05, 2.19, 1.75, 12.69))),
      dict(frm='2027-01-01', ny=dict(thruway('2027-ny-ezpass'), **g(0, 1.31, 1.83, 1.31, 1.05, 7.75)), other=dict(thruway('2027-non-ny'), **g(0, 2.29, 3.20, 2.29, 1.84, 13.56)))]
t = txt('ny/gantry-rates.txt'); rows2l = [re.findall(r'\$([\d.]+)', l) for l in t.split('\n') if l.strip().startswith('2L')]; assert len(rows2l) == 4
for r, v in zip(rows2l, (ny[0]['ny'], ny[0]['other'], ny[1]['ny'], ny[1]['other'])):
    assert [c(x) for x in r[2:6]] == [v['grandisland'], v['harriman'], v['yonkers'], v['newrochelle']], r
    mi = float(r[0]) * 100                       # matrix must agree with the published per-mile rate (exits 24-ish to 50)
    assert abs(v['blocks'][1]['25A|34A'] / ((276.58-158.82) * mi) - 1) < .02 and abs(v['blocks'][0]['17|21'] / ((113.89-60.1) * mi) - 1) < .02
cu = [re.findall(r'\$([\d.]+)', l) for l in txt('ny/gmmcb-2024-2027.txt').split('\n') if l.strip().startswith('2L')]
assert [c(cu[2][0]), c(cu[2][2]), c(cu[3][0]), c(cu[3][2])] == [ny[0]['ny']['cuomo'], ny[0]['other']['cuomo'], ny[1]['ny']['cuomo'], ny[1]['other']['cuomo']]

# ---------------------------------------------------------------- Port Authority (read straight from the agency's page data)
pj = re.sub(r'<[^>]*>|\\r|\\n|&nbsp;|\s|\|', ' ', json.dumps(json.load(open(f'{R}/panynj/tolls.model.json')), ensure_ascii=False)); pj = re.sub(r' +', ' ', pj)
def panynj(title):
    t = pj[re.search(title + r' Toll Rates TOLLS ARE COLLECTED', pj).start():][:2500]      # this table only, never the next one
    m = re.search(r'Single Rear Wheels[^$]*\$([\d.]+) \$([\d.]+) \$([\d.]+) N/A \$([\d.]+)', t, re.I)
    return dict(zip(('off', 'peak', 'mid', 'mail'), map(c, m.groups())))
pan = [dict(frm='2026-01-04', **panynj('July 2026')), dict(frm='2027-01-03', **panynj('2027'))]
assert pan[0] == dict(frm='2026-01-04', off=1479, peak=1679, mid=1955, mail=2330) and pan[1] == dict(frm='2027-01-03', off=1617, peak=1767, mid=2067, mail=2442), pan

out = dict(
  ptc=pa, njta=njta, gsp=gspv, nysta=ny, panynj=pan,
  mta=[dict(frm='2026-01-04', major=dict(ez=746, mid=979, mail=1203), henryhudson=dict(ez=342, mid=542, mail=887), rockaway=dict(ez=280, mid=442, mail=602))],
  crz=[dict(frm='2025-01-05', ez=dict(peak=900, off=225), mail=dict(peak=1350, off=330), credit=dict(lincoln=300, holland=300, qmt=150, carey=150))],   # next step ($12) is due in 2028
  nysba=[dict(frm='2023-05-01', ez=165, mail=215)], drjtbc=[dict(frm='2026-01-01', ez=200, mail=500)], drpa=[dict(frm='2024-09-01', ez=600, mail=600)])
json.dump(out, open(f'{R}/../rates.json', 'w'), separators=(',', ':'))
print('ok', os.path.getsize(f'{R}/../rates.json') // 1024, 'KB', '| Cape May-GWB NJTP ez', nj['ez']['1']['18E'], '| PA entries', len(pa[0]['ez']), len(pa[1]['ez']), sorted(set(pa[1]['ez'])-set(IDS)), '| Thruway 15-23', ny[0]['ny']['blocks'][0]['15|23'])
