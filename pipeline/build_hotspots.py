#!/usr/bin/env python3
"""
Build web/data/hotspots.json from REAL traffic-stop data.

Works with:
  * Stanford Open Policing Project - Texas statewide file (tx_statewide_*.csv or .csv.zip)
    https://openpolicing.stanford.edu/data/  (columns: date, time, lat, lng, violation, ...)
  * Any city open-data CSV that has latitude/longitude columns (Austin, Dallas, San Antonio...)
    -> pass --lat-col / --lng-col / --time-col / --violation-col to match its headers.

Several input files can be merged in one run; counts are summed per grid cell.

Usage:
  python3 pipeline/build_hotspots.py tx_statewide_2020_04_01.csv.zip
  python3 pipeline/build_hotspots.py austin.csv --lat-col latitude --lng-col longitude --time-col occ_time
  python3 pipeline/build_hotspots.py a.csv b.csv --since 2014-01-01 --min-stops 5

Output cell format (same as the sample file, so the app doesn't care where data came from):
  [lat, lng, stops, speeding_pct, [stops in 00-04h, 04-08, 08-12, 12-16, 16-20, 20-24]]
"""
import argparse, json, math, sys, datetime as dt
from collections import defaultdict

import pandas as pd

TX_BBOX = (25.8, 36.6, -106.7, -93.5)  # lat_min, lat_max, lng_min, lng_max


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--out", default="web/data/hotspots.json")
    ap.add_argument("--cell", type=float, default=0.01, help="grid size in degrees (~1.1 km)")
    ap.add_argument("--lat-col", default="lat")
    ap.add_argument("--lng-col", default="lng")
    ap.add_argument("--time-col", default="time")
    ap.add_argument("--date-col", default="date")
    ap.add_argument("--violation-col", default="violation")
    ap.add_argument("--since", help="only stops on/after this date, YYYY-MM-DD")
    ap.add_argument("--min-stops", type=int, default=3, help="drop cells with fewer stops (noise)")
    ap.add_argument("--chunk", type=int, default=500_000)
    a = ap.parse_args()

    cells = defaultdict(lambda: [0, 0, [0] * 6])  # stops, speeding, hour bins
    total = kept = 0
    for f in a.files:
        print(f"reading {f} ...", file=sys.stderr)
        head = pd.read_csv(f, nrows=0)
        cols = [c for c in (a.lat_col, a.lng_col, a.time_col, a.date_col, a.violation_col) if c in head.columns]
        if a.lat_col not in cols or a.lng_col not in cols:
            sys.exit(f"{f}: needs columns {a.lat_col!r} and {a.lng_col!r}; has {list(head.columns)[:30]}")
        for ch in pd.read_csv(f, usecols=cols, chunksize=a.chunk, low_memory=False):
            total += len(ch)
            ch = ch.dropna(subset=[a.lat_col, a.lng_col])
            la, lo = ch[a.lat_col].astype(float), ch[a.lng_col].astype(float)
            ok = la.between(TX_BBOX[0], TX_BBOX[1]) & lo.between(TX_BBOX[2], TX_BBOX[3])
            if a.since and a.date_col in ch:
                ok &= pd.to_datetime(ch[a.date_col], errors="coerce") >= pd.Timestamp(a.since)
            ch, la, lo = ch[ok], la[ok], lo[ok]
            kept += len(ch)
            gy = (la / a.cell).round().astype(int)
            gx = (lo / a.cell).round().astype(int)
            hrs = (pd.to_datetime(ch[a.time_col], format="mixed", errors="coerce").dt.hour
                   if a.time_col in ch else pd.Series([None] * len(ch), index=ch.index))
            spd = (ch[a.violation_col].astype(str).str.contains("speed", case=False)
                   if a.violation_col in ch else pd.Series([False] * len(ch), index=ch.index))
            for y, x, h, s in zip(gy, gx, hrs, spd):
                c = cells[(y, x)]
                c[0] += 1
                c[1] += bool(s)
                if h == h and h is not None:  # not NaN
                    c[2][int(h) // 4] += 1
            print(f"  {total:,} rows read, {kept:,} usable", file=sys.stderr)

    out = []
    for (y, x), (n, s, bins) in cells.items():
        if n >= a.min_stops:
            out.append([round(y * a.cell, 4), round(x * a.cell, 4), n, round(100 * s / n), bins])
    out.sort(key=lambda r: -r[2])
    meta = {
        "sample": False,
        "source": ", ".join(a.files),
        "generated": dt.date.today().isoformat(),
        "cell_deg": a.cell,
        "rows_read": total,
        "rows_used": kept,
        "cells": len(out),
        "max_stops": out[0][2] if out else 0,
    }
    with open(a.out, "w") as fh:
        json.dump({"meta": meta, "cells": out}, fh, separators=(",", ":"))
    print(f"wrote {a.out}: {len(out):,} hotspot cells from {kept:,} stops", file=sys.stderr)


if __name__ == "__main__":
    main()
