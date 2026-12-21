# What 27.4 million Texas traffic stops say

Source: Stanford Open Policing Project, Texas statewide file, 2006-2017 (27,426,840 stops; 15.9 M with GPS, mostly 2008-2016).
Everything below is aggregate. Officers appear only as anonymous hashes, only to measure shift shape. These are **patterns, not proof of intent**;
the file mixes agencies, so counts reflect what was recorded and reported, not only how much policing happened.

## When
![when](1-when.png) ![hours](2-hours.png)
- **Fri and Sat evenings dominate.** 6 pm to midnight Friday is the darkest block on the map by a wide margin, then Saturday evening and the small hours of Saturday/Sunday.
  Likely impact/DWI-style weekend enforcement (inference, not in the data).
- **Weekday rhythm:** a morning bump at 7-10 am, a larger one 1-6 pm (peak 2-5 pm). The quietest hours are 3-4 am.
- **Speeding share** is highest early (65-67% of stops at 6-8 am), falls through the evening to ~52% at night, when other violations (lamps, plates) take over.
- **Ticket rate** is lowest at 8-11 pm (31-33%) and highest 4-6 pm (40%).

## Ticket or warning?
![ticket](3-ticket-vs-warning.png)
- Plain "Speeding Over Limit" ends in a ticket only **9.5%** of the time (9.2 M stops). "Speeding 10%+ over" is ticketed **97.7%** (3.6 M stops).
  So severity, not luck, is what moves a stop from warning to ticket. Paperwork violations (insurance 61%, expired inspection 48%) are ticketed far more than lamp/plate-light stops (13-16%).

## Shifts
- Median officer-day: 9 stops over about 6 hours. No ramp inside a shift: the ticket rate is flat (35-38%) from hour 0 to hour 10.
- Shift starts cluster at 7 am (287 k), then 6, 8, 9 am and 4-5 pm. Late starters (8 pm+) log fewer stops (5-7) and lower ticket rates (27-30%).
- (Starts at "00:00" are mostly overnight shifts split by the date change, not real midnight starts.)

## Calendar
- Month: busiest in July and December; speeding share peaks in December (61.6%) while ticket rate is lowest then (35.9%).
- Day of month: slight bump in the first days of the month (counts), dip in ticket rate around the 24th-28th. Small effects (<1 point); no sign of an end-of-month surge.
- Year: stops fell from 2.7 M (2006) to 1.7 M (2015), then rebounded. Ticket rate 45% (2006) to about 35% since 2010. (2017 has no GPS.)

## Where
- Concentration is extreme: **half of all GPS stops fall in 4.7% of the 1 km cells; 80% in 15.5%.**
- Places have distinct time signatures (6 clusters of the 7,960 busiest cells):
  | pattern | cells | peak | speeding | ticketed |
  |---|---|---|---|---|
  | Evening commute speed zones | 1,139 | 2-5 pm | 76% | 33% |
  | All-afternoon corridors | 2,282 | 2-4 pm | 56% | 35% |
  | Morning commute | 1,239 | 7-9 am | 58% | 39% |
  | Mid-day highway stretches | 1,366 | 10 am-2 pm | 65% | 32% |
  | Late evening | 1,485 | 9-11 pm | 49% | 37% |
  | **Bar-hours** | 449 | 10 pm-1 am | 42% | **45%** (49% of stops at night, 39% on weekends) |
- County mix differs sharply: Smith County 65% speeding / 32% ticketed, Cameron 55% / 56%, Starr 40% / 21%.

## In the app now
Every area carries its weekday counts, time-of-day bins and ticket rate; tapping a dot or zone shows e.g. "busiest noon-4pm (29%) · peak Thu · 91% speeding, 54% ticketed".

## Ideas not built yet
Per-road straightness/limit (needs road geometry), shift-aware "right now" scoring, holiday spikes, officer-level consistency, county-level ticket policy maps.

## Work with the raw data
`python pipeline/make_dataset.py` builds `stops.parquet` (all rows, all columns, dates and times included). Query with DuckDB or pandas.
`pipeline/analyze_agg.py` + `build_from_agg.py` regenerate the app data from it.
