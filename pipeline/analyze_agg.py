#!/usr/bin/env python3
"""Pass 1 of the data analysis: stream the Stanford Open Policing Texas statewide file and boil it
down to small aggregate tables (pickle). Nothing per-person is kept: officers appear only as
anonymous hashes and only to measure shift shapes. Usage: analyze_agg.py tx.zip out.pkl"""
import sys, pickle, numpy as np, pandas as pd
src, out = sys.argv[1], sys.argv[2]
cols = ['date', 'time', 'lat', 'lng', 'county_name', 'violation', 'outcome', 'officer_id_hash']
P = {k: [] for k in ['hd', 'ym', 'county', 'viol', 'dom', 'date', 'offday', 'pos', 'fine', 'coarse']}
tot = 0
for ch in pd.read_csv(src, usecols=cols, chunksize=1_000_000, low_memory=False):
    tot += len(ch)
    ch = ch[ch.date.notna() & ch.time.notna()]
    d = pd.to_datetime(ch.date, format='%Y-%m-%d', errors='coerce'); ch = ch[d.notna()]; d = d[d.notna()]
    hh = ch.time.str.slice(0, 2).astype(int); mm = ch.time.str.slice(3, 5).astype(int)
    t = hh + mm / 60
    dow = d.dt.dayofweek.values; hour = hh.values; yr = d.dt.year.values; mo = d.dt.month.values
    v = ch.violation.fillna('').astype(str); first = v.str.split('|').str[0]
    sp = v.str.contains('speed', case=False).values; hi = v.str.contains('10%', regex=False).values
    cit = (ch.outcome == 'citation').values
    df = pd.DataFrame({'dow': dow, 'h': hour, 'yr': yr, 'mo': mo, 'sp': sp, 'hi': hi, 'cit': cit})
    P['hd'].append(df.groupby(['dow', 'h']).agg(n=('sp', 'size'), sp=('sp', 'sum'), cit=('cit', 'sum'), hi=('hi', 'sum')))
    P['ym'].append(df.groupby(['yr', 'mo']).agg(n=('sp', 'size'), sp=('sp', 'sum'), cit=('cit', 'sum')))
    c = pd.DataFrame({'c': ch.county_name.fillna('?').values, 'sp': sp, 'cit': cit})
    P['county'].append(c.groupby('c').agg(n=('sp', 'size'), sp=('sp', 'sum'), cit=('cit', 'sum')))
    vv = pd.DataFrame({'v': first.values, 'cit': cit}); P['viol'].append(vv.groupby('v').agg(n=('cit', 'size'), cit=('cit', 'sum')))
    P['dom'].append(pd.DataFrame({'dom': d.dt.day.values, 'cit': cit, 'sp': sp}).groupby('dom').agg(n=('sp', 'size'), sp=('sp', 'sum'), cit=('cit', 'sum')))
    P['date'].append(pd.DataFrame({'d': d.dt.strftime('%Y-%m-%d').values}).groupby('d').size().to_frame('n'))
    # officer shifts (anonymous hash + day): first/last stop, count, tickets; and ticket share by hours into the shift
    o = pd.DataFrame({'o': ch.officer_id_hash.values, 'd': d.dt.strftime('%Y-%m-%d').values, 't': t.values, 'cit': cit, 'sp': sp}); o = o[o.o.notna()]
    P['offday'].append(o.groupby(['o', 'd']).agg(t0=('t', 'min'), t1=('t', 'max'), n=('t', 'size'), cit=('cit', 'sum'), sp=('sp', 'sum')))
    o['pos'] = np.minimum(11, (o.t - o.groupby(['o', 'd']).t.transform('min')).astype(int))
    P['pos'].append(o.groupby('pos').agg(n=('cit', 'size'), cit=('cit', 'sum'), sp=('sp', 'sum')))
    # places: 100 m cells (centroid kept so dots sit where stops really were) and 1 km cells with time profiles
    m = ch.lat.notna().values & ch.lat.between(25.8, 36.6).values & ch.lng.between(-106.7, -93.5).values
    if m.any():
        la = ch.lat.values[m].astype(float); lo = ch.lng.values[m].astype(float)
        g = pd.DataFrame({'y': np.round(la / .001).astype(int), 'x': np.round(lo / .001).astype(int), 'la': la, 'lo': lo, 'sp': sp[m], 'cit': cit[m]})
        P['fine'].append(g.groupby(['y', 'x']).agg(n=('la', 'size'), la=('la', 'sum'), lo=('lo', 'sum'), sp=('sp', 'sum'), cit=('cit', 'sum')))
        k = pd.DataFrame({'y': np.round(la / .01).astype(int), 'x': np.round(lo / .01).astype(int), 'b': hour[m] // 4, 'w': dow[m], 'sp': sp[m], 'cit': cit[m]})
        base = k.groupby(['y', 'x']).agg(n=('b', 'size'), sp=('sp', 'sum'), cit=('cit', 'sum'))
        bins = k.groupby(['y', 'x', 'b']).size().unstack(fill_value=0).reindex(columns=range(6), fill_value=0).add_prefix('b')
        dws = k.groupby(['y', 'x', 'w']).size().unstack(fill_value=0).reindex(columns=range(7), fill_value=0).add_prefix('w')
        P['coarse'].append(pd.concat([base, bins, dws], axis=1))
    print(f'{tot:,} rows', file=sys.stderr, flush=True)
R = {}
for k, lst in P.items():
    if lst:
        df = pd.concat(lst)
        R[k] = df.groupby(level=list(range(df.index.nlevels))).agg('min' if False else 'sum') if k != 'offday' else df.groupby(level=[0, 1]).agg({'t0': 'min', 't1': 'max', 'n': 'sum', 'cit': 'sum', 'sp': 'sum'})
R['rows'] = tot
pickle.dump(R, open(out, 'wb'))
print('saved', out, file=sys.stderr)
