# Roadmap

Built in one session (Dec 20, 2026). Lean lens: ship the smallest thing that removes the
real pain (surprise stops), measure, then improve.

## ✅ v0.1 — done today
- [x] Heat map + cop zones from stop data (sample data included)
- [x] Route A → B with risk grade, risk strip, top 5 zones with mile markers
- [x] Time-of-day weighting
- [x] Speed-limit-drop "hiding spot" detection from OpenStreetMap
- [x] Drive mode: GPS, voice and vibration, banner, wake lock, notifications
- [x] Simulate drive (demo and testing)
- [x] "Cop here" one-tap reports (on device) + CSV export
- [x] KML export → Google My Maps → visible inside the Google Maps app
- [x] Real-data pipeline (Stanford Open Policing + any city CSV)
- [x] Alert server for app-closed alerts (OwnTracks → ntfy push / Twilio SMS)
- [x] Installable PWA, works offline for the shell

## ✅ v0.2 — UX pass (same day)
- [x] Plain count first ("17 cop spots on this drive"), zone names by highway + exit
- [x] Mile ticks on the strip; map mile markers with zoom levels, decluttering and drive-mode fade
- [x] Heading-up map, speed-limit sign, red / on-fire speed, speed-based warning distance, live countdown
- [x] Big Cop here button opposite the speed, grows with speed; voice reporting
- [x] Share card (secondary)

## ✅ v0.3 — maps look + sharing (same day)
- [x] Free vector base map (OpenFreeMap) with buildings and road hierarchy
- [x] Up to 4 route options incl. **Fewest cops**; heat corridor around the chosen route
- [x] Speed color ramp; seen vs pulled-over reports; shared reports; Google Maps import; car-Bluetooth prompt

## ✅ v0.4 — database + trust (same day)
- [x] SQLite: anonymous code accounts, reports with confirmations, weekly counts (no personal data, no speed)
- [x] First-launch screens: hands-off agreement, keyword-only voice consent, privacy, motion, display style
- [x] Account code auto-copied; username (or random "PeachyCherry"); log off / log back in
- [x] Undo (Cop here fades into Undo for ~3 s); ✓ / ✓✓ confirmations; tappable, aging pins
- [x] Move Over alert ("pulled over", 10 min + 1 per confirmation) and crash alerts ("accident")
- [x] Warnings after 3 strikes (permanent): highest town-to-town average speed vs limit, on the phone only
- [x] Auto pulled-over pin (speeding → sudden 90 s stop), held until the end-of-drive review; review removes wrong spots from the database

## Next — v0.5 (real data, ~1 evening)
1. Download the Stanford TX statewide file, run the pipeline, check the top 20 cells against what you know.
2. Add city sets: Austin, Dallas, San Antonio, Houston open-data stop/citation files.
3. Deploy `web/` to GitHub Pages; install on the phone.
4. Tune thresholds after real drives: zone cutoff (15%), radius, warn distance. **Metric:** % of alerts you'd call useful. Target 70%+.

## v0.4 — smarter hiding-spot score
- Add more OSM signals along the route: overpasses and bridges, wide medians and crossovers, town limits,
  school zones, church and business lots next to highways.
- Combine them into one "likely sitting spot" score per 200 m.
- Texas Comptroller traffic-fine revenue by city → flag towns that rely heavily on tickets.

## v0.5 — shared reports
- Move "cop here" reports to a small shared database (Supabase free tier) so friends' sightings show up.
- Reports expire after 2 hours (live layer) but feed the historical heat map.

## v1.0 — native app
- Wrap in Capacitor (or Expo) for real background GPS and geofencing → no OwnTracks needed.
- Android Auto / CarPlay audio-only alerts.
- On-device stop data so it works with no signal at all.

## Ideas parking lot
- "Calm route" option: ask the router for alternatives and pick the lowest-risk one.
- Day-of-week weighting (Friday nights, holiday weekends, end of month).
- Weekly email: "your commute's hottest zone this week".

## Later: all 50 states
- Keep the data layer state-agnostic: `hotspot_cells` gets a `state` column; the pipeline takes a `--state` flag.
- Replace `places.js` (Texas towns) with a per-state places file loaded on demand.
- Add a state picker; routes that cross state lines load each state's cells.
- State-specific law text (move-over, phone use) in the terms screen.
