#!/usr/bin/env python3
"""
Generate SAMPLE hotspot data so the app works before real data is loaded.

It is NOT real enforcement data. It scatters made-up stop counts along real Texas
interstate corridors, heavier where highways enter towns (where speed limits drop),
which is the pattern real data tends to show. Replace it with build_hotspots.py output.
"""
import json, math, random, datetime as dt

random.seed(7)
CELL = 0.01

CITY = {
    "El Paso": (31.76, -106.49), "Van Horn": (31.04, -104.83), "Fort Stockton": (30.89, -102.88),
    "Ozona": (30.71, -101.20), "Junction": (30.49, -99.77), "Kerrville": (30.05, -99.14),
    "Boerne": (29.79, -98.73), "San Antonio": (29.42, -98.49), "Seguin": (29.57, -97.96),
    "Luling": (29.68, -97.65), "Schulenburg": (29.68, -96.90), "Columbus": (29.71, -96.54),
    "Sealy": (29.78, -96.16), "Katy": (29.79, -95.82), "Houston": (29.76, -95.37),
    "Baytown": (29.74, -94.98), "Winnie": (29.82, -94.38), "Beaumont": (30.08, -94.13),
    "Orange": (30.09, -93.74), "Laredo": (27.53, -99.49), "Cotulla": (28.44, -99.24),
    "Pearsall": (28.89, -99.09), "Devine": (29.14, -98.90), "New Braunfels": (29.70, -98.12),
    "San Marcos": (29.88, -97.94), "Kyle": (29.99, -97.88), "Austin": (30.27, -97.74),
    "Round Rock": (30.51, -97.68), "Georgetown": (30.63, -97.68), "Salado": (30.95, -97.54),
    "Temple": (31.10, -97.34), "Waco": (31.55, -97.15), "West": (31.80, -97.09),
    "Hillsboro": (32.01, -97.13), "Waxahachie": (32.39, -96.85), "Dallas": (32.78, -96.80),
    "Denton": (33.21, -97.13), "Gainesville": (33.63, -97.13), "Conroe": (30.31, -95.46),
    "Huntsville": (30.72, -95.55), "Madisonville": (30.95, -95.91), "Buffalo": (31.46, -96.06),
    "Fairfield": (31.72, -96.16), "Corsicana": (32.10, -96.47), "Ennis": (32.33, -96.63),
    "Galveston": (29.30, -94.80), "League City": (29.51, -95.09), "Midland": (31.99, -102.08),
    "Big Spring": (32.25, -101.48), "Sweetwater": (32.47, -100.41), "Abilene": (32.45, -99.73),
    "Cisco": (32.39, -98.98), "Weatherford": (32.76, -97.80), "Fort Worth": (32.75, -97.33),
    "Terrell": (32.74, -96.28), "Canton": (32.56, -95.86), "Lindale": (32.52, -95.41),
    "Longview": (32.50, -94.74), "Marshall": (32.54, -94.37), "Elgin": (30.35, -97.37),
    "Giddings": (30.18, -96.94), "Brenham": (30.17, -96.40), "Hempstead": (30.10, -96.08),
    "Sugar Land": (29.62, -95.63), "Rosenberg": (29.56, -95.81), "Wharton": (29.31, -96.10),
    "El Campo": (29.20, -96.27), "Victoria": (28.81, -97.00), "Refugio": (28.31, -97.28),
    "Corpus Christi": (27.80, -97.40), "Pleasanton": (28.97, -98.48), "George West": (28.33, -98.12),
    "Three Rivers": (28.46, -98.18), "Lubbock": (33.58, -101.85), "Amarillo": (35.22, -101.83),
    "Tulia": (34.54, -101.77), "Plainview": (34.18, -101.71), "Wichita Falls": (33.91, -98.49),
    "Bowie": (33.56, -97.85), "Decatur": (33.23, -97.59), "Tyler": (32.35, -95.30),
    "Jacksonville": (31.96, -95.27), "Lufkin": (31.34, -94.73), "Livingston": (30.71, -94.93),
    "Cleveland": (30.34, -95.09), "Humble": (29.99, -95.26), "Bryan": (30.67, -96.37),
    "Navasota": (30.39, -96.09), "Waller": (30.06, -95.93),
}
BIG = {"El Paso", "San Antonio", "Houston", "Austin", "Dallas", "Fort Worth", "Corpus Christi",
       "Lubbock", "Amarillo", "Laredo"}

CORRIDORS = {
    "I-10": ["El Paso", "Van Horn", "Fort Stockton", "Ozona", "Junction", "Kerrville", "Boerne",
             "San Antonio", "Seguin", "Luling", "Schulenburg", "Columbus", "Sealy", "Katy",
             "Houston", "Baytown", "Winnie", "Beaumont", "Orange"],
    "I-35": ["Laredo", "Cotulla", "Pearsall", "Devine", "San Antonio", "New Braunfels", "San Marcos",
             "Kyle", "Austin", "Round Rock", "Georgetown", "Salado", "Temple", "Waco", "West",
             "Hillsboro", "Waxahachie", "Dallas", "Denton", "Gainesville"],
    "I-45": ["Galveston", "League City", "Houston", "Conroe", "Huntsville", "Madisonville", "Buffalo",
             "Fairfield", "Corsicana", "Ennis", "Dallas"],
    "I-20": ["Midland", "Big Spring", "Sweetwater", "Abilene", "Cisco", "Weatherford", "Fort Worth",
             "Dallas", "Terrell", "Canton", "Lindale", "Longview", "Marshall"],
    "US-290": ["Austin", "Elgin", "Giddings", "Brenham", "Hempstead", "Waller", "Houston"],
    "I-69/US-59": ["Houston", "Sugar Land", "Rosenberg", "Wharton", "El Campo", "Victoria",
                   "Refugio", "Corpus Christi"],
    "I-37": ["San Antonio", "Pleasanton", "Three Rivers", "George West", "Corpus Christi"],
    "I-27": ["Lubbock", "Plainview", "Tulia", "Amarillo"],
    "US-287": ["Fort Worth", "Decatur", "Bowie", "Wichita Falls"],
    "US-69": ["Tyler", "Jacksonville", "Lufkin"],
    "US-59 N": ["Humble", "Cleveland", "Livingston", "Lufkin"],
    "TX-6": ["Bryan", "Navasota", "Hempstead"],
}

cells = {}


def add(lat, lng, n, speed_pct, night_bias):
    k = (round(lat / CELL), round(lng / CELL))
    c = cells.setdefault(k, [0, 0, [0] * 6])
    c[0] += n
    c[1] += round(n * speed_pct / 100)
    # time-of-day profile: commute peaks, plus late-night for some spots
    w = [0.04 + 0.10 * night_bias, 0.14, 0.22, 0.22, 0.26, 0.12 + 0.18 * night_bias]
    for i in range(6):
        c[2][i] += round(n * w[i] * random.uniform(0.6, 1.4))


for road, names in CORRIDORS.items():
    pts = [CITY[n] for n in names]
    for (a, b), (na, nb) in zip(zip(pts, pts[1:]), zip(names, names[1:])):
        d = math.dist(a, b)
        steps = max(2, int(d / 0.012))
        for i in range(steps + 1):
            t = i / steps
            lat = a[0] + (b[0] - a[0]) * t + random.gauss(0, 0.004)
            lng = a[1] + (b[1] - a[1]) * t + random.gauss(0, 0.004)
            # distance (deg) to the nearest town on this leg
            near = min(t, 1 - t) * d
            town = na if t < 0.5 else nb
            edge = 0.10 if town in BIG else 0.045  # where the limit drops coming into town
            bump = math.exp(-((near - edge) ** 2) / (2 * 0.02 ** 2))
            base = random.expovariate(1 / 2.0)
            n = int(base + bump * random.uniform(15, 60) * (1.6 if town not in BIG else 1.0))
            if random.random() < 0.025:  # random "known sitting spot" on open highway
                n += random.randint(25, 90)
            if n >= 3:
                add(lat, lng, n, random.uniform(55, 85), random.random())


# --- Side roads: town streets and farm-to-market roads, so heat isn't only on interstates ---
def line(a, b, base, spike):
    d = math.dist(a, b); steps = max(2, int(d / 0.008))
    for i in range(steps + 1):
        t = i / steps
        lat = a[0] + (b[0] - a[0]) * t + random.gauss(0, 0.002)
        lng = a[1] + (b[1] - a[1]) * t + random.gauss(0, 0.002)
        n = int(random.expovariate(1 / base))
        if random.random() < spike: n += random.randint(20, 70)
        if n >= 3: add(lat, lng, n, random.uniform(45, 80), random.random())

for name, (la, ln) in CITY.items():
    r = 0.05 if name in BIG else 0.025
    k = 14 if name in BIG else 6
    for j in range(k):  # streets radiating through the town in a loose grid
        ang = j * math.pi / k * 2 + random.uniform(-.2, .2)
        c = random.uniform(-r * .6, r * .6)
        o = (la + c * math.cos(ang + 1.57), ln + c * math.sin(ang + 1.57))
        line((o[0] - r * math.cos(ang), o[1] - r * math.sin(ang)),
             (o[0] + r * math.cos(ang), o[1] + r * math.sin(ang)), 6, 0.15)
names = list(CITY)
for i, a in enumerate(names):  # FM/county roads linking nearby towns
    for b in names[i + 1:]:
        d = math.dist(CITY[a], CITY[b])
        if 0.15 < d < 0.55 and random.random() < 0.5:
            line(CITY[a], CITY[b], 5, 0.12)

out = [[round(y * CELL, 4), round(x * CELL, 4), n, round(100 * s / n), bins]
       for (y, x), (n, s, bins) in cells.items() if n >= 3]
out.sort(key=lambda r: -r[2])
meta = {"sample": True,
        "source": "SAMPLE data generated by pipeline/make_sample.py, not real stops",
        "generated": dt.date.today().isoformat(), "cell_deg": CELL,
        "cells": len(out), "max_stops": out[0][2]}
json.dump({"meta": meta, "cells": out}, open("web/data/hotspots.json", "w"), separators=(",", ":"))
print(f"wrote {len(out)} sample cells, max {out[0][2]}")
