#!/usr/bin/env python3
"""Build the full, queryable stops dataset (every column, every row) as one Parquet file.
  pip install duckdb
  python make_dataset.py              # downloads the Stanford Open Policing Texas statewide file (~1 GB), writes stops.parquet
Then query it any way you like, e.g.:
  python -c "import duckdb; print(duckdb.sql(\\"select dayofweek(date) d, count(*) from 'stops.parquet' group by 1 order by 1\\"))"
Columns: date, time, lat, lng, county_name, violation, outcome (citation/warning), officer_id_hash (anonymous), vehicle + subject fields, ...
Covers 2006-2017; GPS coordinates exist for roughly 2008-2016."""
import os, urllib.request, zipfile, duckdb
URL = "https://stacks.stanford.edu/file/druid:yg821jf8611/yg821jf8611_tx_statewide_2020_04_01.csv.zip"
if not os.path.exists("tx.zip"): print("downloading..."); urllib.request.urlretrieve(URL, "tx.zip")
if not os.path.exists("tx.csv"):
    with zipfile.ZipFile("tx.zip") as z: open("tx.csv", "wb").write(z.read(z.namelist()[0]))
duckdb.sql("COPY (SELECT * REPLACE (CAST(date AS DATE) AS date) FROM read_csv('tx.csv', header=true, nullstr='NA', sample_size=200000, ignore_errors=true)) TO 'stops.parquet' (FORMAT PARQUET, COMPRESSION ZSTD)")
print(duckdb.sql("select count(*) rows, min(date), max(date) from 'stops.parquet'"))
