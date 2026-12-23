"""Subset of Houston and San Antonio vehicle stops that have the driver's recorded speed.

Only stops where the record holds a speed are kept. The speed column is renamed OffenderMPH (the speed the
driver was recorded going, not miles over). PostedMPH is the limit there and MPHOver is the difference, when both exist.

Usage: python3 pipeline/speed_subset.py HOUSTON.csv SANANTONIO.csv [OUT.csv]
       (the Stanford Open Policing city files, the same ones build_all.py reads; OUT defaults to speed_subset.csv)
Needs: pip install duckdb
"""
import sys, duckdb

if len(sys.argv) < 3:
    sys.exit(__doc__)
hou, sa = sys.argv[1:3]
out = sys.argv[3] if len(sys.argv) > 3 else 'speed_subset.csv'
RD = "nullstr='NA', sample_size=200000, ignore_errors=true"

def city(name, path):
    return f"""select '{name}' as City, date::date as Date, time::varchar as Time,
      try_cast(lat as double) as Lat, try_cast(lng as double) as Lng,
      violation as Violation, outcome as Outcome,
      try_cast(speed as double) as OffenderMPH, try_cast(posted_speed as double) as PostedMPH
    from read_csv('{path}', {RD}) where type = 'vehicular'"""

q = f"""select *, case when PostedMPH > 0 then OffenderMPH - PostedMPH end as MPHOver
  from ({city('Houston', hou)} union all {city('San Antonio', sa)})
  where OffenderMPH > 0
  order by City, Date, Time"""
c = duckdb.connect()
c.execute(f"copy ({q}) to '{out}' (header, delimiter ',')")
print(c.sql(f"""select City, count(*) stops, min(Date) first, max(Date) last,
  round(median(OffenderMPH)) median_mph, round(median(MPHOver)) median_over, count(PostedMPH) with_limit
  from read_csv('{out}') group by City order by City"""))
print('wrote', out)
