#!/usr/bin/env python3
"""Pass 2: turn analyze_agg.py's tables into the app's data files.
  web/data/hotspots.json  1 km cells: [lat, lng, stops, speeding%, [6 time-of-day bins], [7 weekday counts Sun..Sat], ticket%]
  web/data/fine/*.json    100 m cells in 1-degree tiles, at the stops' true centroid: [dy, dx, stops] in 1e-4 degrees
Usage: build_from_agg.py agg.pkl"""
import sys, os, json, pickle, datetime as dt
R = pickle.load(open(sys.argv[1], 'rb'))
co = R['coarse']; co = co[co.n >= 3]
cells = []
for (y, x), r in co.iterrows():
    cells.append([round(y * .01, 4), round(x * .01, 4), int(r.n), round(100 * r.sp / r.n), [int(r[f'b{i}']) for i in range(6)], [int(r[f'w{i}']) for i in range(7)], round(100 * r.cit / r.n)])
cells.sort(key=lambda c: -c[2])
meta = {"sample": False, "source": "Stanford Open Policing Project, Texas statewide stops 2006-2017", "generated": dt.date.today().isoformat(),
        "cell_deg": .01, "rows_read": int(R['rows']), "cells": len(cells), "max_stops": cells[0][2]}
json.dump({"meta": meta, "cells": cells}, open("web/data/hotspots.json", "w"), separators=(",", ":"))
f = R['fine']; f = f[f.n >= 3]
out = "web/data/fine"; os.makedirs(out, exist_ok=True)
for n in os.listdir(out): os.remove(os.path.join(out, n))
tiles = {}
for (y, x), r in f.iterrows():
    la, lo = r.la / r.n, r.lo / r.n
    ty, tx = int(la // 1), int(lo // 1)
    tiles.setdefault((ty, tx), []).append([round((la - ty) * 1e4), round((lo - tx) * 1e4), int(r.n)])
ns = sorted(int(v) for v in f.n); mx = ns[int(len(ns) * .99)]
for (ty, tx), rows in tiles.items(): json.dump(rows, open(f"{out}/{ty}_{tx}.json", "w"), separators=(",", ":"))
json.dump({"max": mx, "scale": 1e4, "tiles": [f"{a}_{b}" for a, b in tiles]}, open(f"{out}/index.json", "w"), separators=(",", ":"))
print(len(cells), "coarse cells;", len(f), "fine cells in", len(tiles), "tiles; p99 =", mx)
