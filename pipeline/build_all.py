#!/usr/bin/env python3
"""One DuckDB pass over every source -> the app's data files (replaces analyze_agg + build_from_agg).
Sources: Stanford Open Policing Texas statewide (2006-2017) + Houston (to 2020) + San Antonio (to 2020), vehicle stops only.
  web/data/hotspots.json  1 km cells [lat,lng,stops,speeding%,[6 time bins],[7 weekday counts Sun..Sat],ticket%,[speeding,equipment,paperwork,moving]]
  web/data/fine/*.json    100 m cells at true centroid, 1-degree tiles: [dy,dx,speeding,equipment,paperwork,moving,tickets] (dy,dx in 1e-4 deg)
  web/data/insights.json  small tables behind the in-app Data tab
Usage: build_all.py STATEWIDE.parquet HOUSTON.csv SANANTONIO.csv"""
import sys, os, json, datetime as dt, duckdb
sw, hou, sa = sys.argv[1:4]
c = duckdb.connect(); c.execute("pragma threads=8")
RD = "nullstr='NA', sample_size=200000, ignore_errors=true"
CAT = """case when violation ilike '%speed%' then 0
 when violation ilike '%lamp%' or violation ilike '%headlight%' or violation ilike '%tail%light%' or violation ilike '%tint%' or violation ilike '%window%' or violation ilike '%muffler%' or violation ilike '%exhaust%'
   or violation ilike '%tire%' or violation ilike '%brake%' or violation ilike '%windshield%' or violation ilike '%mirror%' or violation ilike '%equipment%' or violation ilike '%horn%' then 1
 when violation ilike '%licen%' or violation ilike '%regist%' or violation ilike '%plate%' or violation ilike '%inspect%' or violation ilike '%insur%' or violation ilike '%financial resp%' or violation ilike '%address%' or violation ilike '%sticker%' then 2
 else 3 end"""
def src(name, sql): c.execute(f"create or replace view {name} as {sql}")
src('a', f"select 'tx' src, date::date date, time, try_cast(lat as double) lat, try_cast(lng as double) lng, coalesce(violation,'') violation, outcome, null::double speed, null::double posted from '{sw}'")
src('b', f"select 'hou', date::date, time::varchar, try_cast(lat as double), try_cast(lng as double), coalesce(violation,''), outcome, try_cast(speed as double), try_cast(posted_speed as double) from read_csv('{hou}', {RD}) where type='vehicular'")
src('c2', f"select 'sat', date::date, time::varchar, try_cast(lat as double), try_cast(lng as double), coalesce(violation,''), outcome, try_cast(speed as double), try_cast(posted_speed as double) from read_csv('{sa}', {RD}) where type='vehicular'")
c.execute(f"""create or replace table st as select src, date, violation, try_cast(time as time) tm, lat, lng, {CAT} cat, (case when src='tx' then (outcome='citation')::int end) cit, speed, posted from (select * from a union all select * from b union all select * from c2) where date is not null""")
print(c.execute("select src, count(*), min(date), max(date), count(lat), round(100*avg(cit),1) from st group by 1 order by 1").fetchall())
c.execute("create or replace table g as select *, extract(hour from tm)::int h, dayofweek(date) dow from st where lat between 25.8 and 36.6 and lng between -106.7 and -93.5")
# ---- 1 km cells
co = c.execute("""select round(lat/.01)::int y, round(lng/.01)::int x, count(*) n, sum(cit) cit, count(cit) ntx,
  sum((cat=0)::int) c0, sum((cat=1)::int) c1, sum((cat=2)::int) c2, sum((cat=3)::int) c3,
  sum((h//4=0)::int) b0, sum((h//4=1)::int) b1, sum((h//4=2)::int) b2, sum((h//4=3)::int) b3, sum((h//4=4)::int) b4, sum((h//4=5)::int) b5,
  sum((dow=0)::int) w0, sum((dow=1)::int) w1, sum((dow=2)::int) w2, sum((dow=3)::int) w3, sum((dow=4)::int) w4, sum((dow=5)::int) w5, sum((dow=6)::int) w6
  from g group by 1,2 having count(*)>=3 order by n desc""").fetchall()
cells = [[round(r[0] * .01, 4), round(r[1] * .01, 4), r[2], round(100 * r[5] / r[2]), list(r[9:15]), list(r[15:22]), round(100 * r[3] / r[4]) if r[4] >= 5 else -1, list(r[5:9])] for r in co]
meta = {"sample": False, "source": "Stanford Open Policing Project: Texas statewide 2006-2017, Houston and San Antonio to 2020", "generated": dt.date.today().isoformat(),
        "cell_deg": .01, "cells": len(cells), "max_stops": cells[0][2]}
json.dump({"meta": meta, "cells": cells}, open("web/data/hotspots.json", "w"), separators=(",", ":"))
# ---- 100 m cells at true centroid
fi = c.execute("""select round(lat/.001)::int y, round(lng/.001)::int x, avg(lat) la, avg(lng) lo, sum((cat=0)::int) c0, sum((cat=1)::int) c1, sum((cat=2)::int) c2, sum((cat=3)::int) c3, count(*) n
  from g group by 1,2 having count(*)>=3""").fetchall()
out = "web/data/fine"; os.makedirs(out, exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out, f))
tiles = {}
for y, x, la, lo, c0, c1, c2, c3, n in fi:
    ty, tx = int(la // 1), int(lo // 1)
    tiles.setdefault((ty, tx), []).append([round((la - ty) * 1e4), round((lo - tx) * 1e4), c0, c1, c2, c3])
def p99(col): v = sorted(r[col] for r in fi if r[col] > 0); return v[int(len(v) * .99)] if v else 1
mx = {"all": p99(8), "speed": p99(4), "equip": p99(5), "paper": p99(6), "moving": p99(7)}
for (ty, tx), rows in tiles.items(): json.dump(rows, open(f"{out}/{ty}_{tx}.json", "w"), separators=(",", ":"))
json.dump({"max": mx, "scale": 1e4, "tiles": [f"{a}_{b}" for a, b in tiles]}, open(f"{out}/index.json", "w"), separators=(",", ":"))
print(len(cells), "coarse;", len(fi), "fine in", len(tiles), "tiles; max", mx)
# ---- insights for the Data tab
q = lambda s: c.execute(s).fetchall()
ins = {"rows": q("select count(*) from st")[0][0], "years": q("select min(year(date)), max(year(date)) from st")[0],
  "hd": q("select dayofweek(date) dow, extract(hour from tm)::int h, count(*), sum((cat=0)::int), sum(cit), sum((cat=1)::int), sum((cat=2)::int), sum((cat=3)::int), count(cit) from st where tm is not null group by 1,2 order by 1,2"),
  "year": q("select year(date), count(*), round(100*avg(cit),1), round(100*avg((cat=0)::int),1) from st group by 1 order by 1"),
  "cat": q("select cat, count(*), round(100*avg(cit),1) from st group by 1 order by 1"),
  "sev": q("""select case when violation ilike '%10%' and violation ilike '%speed%' then '10%+ over (coded)' when cat=0 then 'Speeding (plain)' else 'Not speeding' end k, count(*), round(100*avg(cit),1) from st where src='tx' group by 1"""),
  "houston_over": q("""select case when speed-posted<=5 then '1-5' when speed-posted<=10 then '6-10' when speed-posted<=15 then '11-15' when speed-posted<=20 then '16-20' when speed-posted<=30 then '21-30' else '31+' end b, count(*), round(100*avg(cit),1) from st where src='hou' and cat=0 and speed>posted and posted>0 group by 1"""),
  "src": q("select src, count(*), round(100*avg(cit),1) from st group by 1")}
json.dump(ins, open("web/data/insights.json", "w"), separators=(",", ":"), default=str)
print("insights written")
