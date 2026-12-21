#!/usr/bin/env python3
"""Split a 0.001-degree hotspot file (build_hotspots.py --cell 0.001) into 1-degree tiles
for web/data/fine/. The app loads only the tiles in view when zoomed in, so close-up heat
follows individual streets instead of a 1 km grid.  Usage: tile_fine.py fine.json"""
import json, sys, os, math, collections
d = json.load(open(sys.argv[1]))["cells"]
out = "web/data/fine"; os.makedirs(out, exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out, f))
tiles = collections.defaultdict(list)
for la, lo, n, *_ in d:
    y, x = round(la * 1000), round(lo * 1000)
    ty, tx = y // 1000, x // 1000
    tiles[(ty, tx)].append([y - ty * 1000, x - tx * 1000, n])
ns = sorted(c[2] for c in d)
mx = ns[int(len(ns) * 0.99)]
for (ty, tx), c in tiles.items():
    json.dump(c, open(f"{out}/{ty}_{tx}.json", "w"), separators=(",", ":"))
json.dump({"max": mx, "tiles": [f"{a}_{b}" for a, b in tiles]}, open(f"{out}/index.json", "w"), separators=(",", ":"))
sz = sorted(os.path.getsize(f"{out}/{f}") for f in os.listdir(out))
print(len(tiles), "tiles; biggest", sz[-1] // 1024, "KB; total", sum(sz) // 1024, "KB; p99 stops/cell", mx)
