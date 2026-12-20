# Cannonball

![Route check](docs/phone-route.png) ![Driving](docs/phone-drive.png) ![Move over](docs/drive-move-over.png)

A Texas map app that shows where traffic stops cluster, plans routes with fewer of them, and
warns you out loud before you reach one. Drivers share what they see ("cop here", "pulled over",
"accident"), and everyone behind them gets the heads-up.

> Ships with **sample data** (the "Sample data" badge). Load real Texas stop data with the pipeline below.

## Quick start

```bash
cd web && python3 -m http.server 8000                                     # the app: http://localhost:8000
TOKEN=pick-a-secret node --no-warnings server/server.js                   # optional: shared reports + accounts
```
Phones need **HTTPS** for GPS. Host `web/` free on GitHub Pages, Netlify or Cloudflare Pages, then
**Add to Home Screen**. The server needs Node 22.5+ and nothing else.

## Features

### Look and feel
- **Palettes:** iOS, Android, Pastel and Redline (crimson on carbon), each with light and dark (Settings, Appearance). They shift the accent and lightly tint the background; text stays easy to read.
- **Bare bones for now:** no decorative animation. Speed color changes with how far over the limit you are, and at 25% over (opt-in) static pixel flames sit on the digits.
- **Tone:** short, plain, no emojis.

### First launch (three swipe cards)
Swipe right to accept, left to decline, or use the buttons. It never shows again unless the app is reinstalled.
1. **Terms of use**: opens straight to the GPS-located city and state, then the terms (including what Cannonball is), then that state's driving rules. The text fades at the bottom with a pulsing arrow until you scroll to the end; only then does Accept light up and swiping work. Declining keeps you on the card, since the app cannot run without accepting.
2. **Voice and permissions**: voice commands, spoken alerts, speed readout, notifications and map turns with me (all on; location is required so it has no switch), plus flame display (off). Turn off what you do not want. The same switches are in Settings.
3. **Account (optional)**: skip, or create an anonymous account (code and random community name shown on one card; tap the name to change it, real and speed-related names are blocked; nothing is copied automatically).

Trips are counted from the first drive, kept only on this phone, and not viewable until 3 strikes unlock Warnings. Deleting the app erases them.

State rules are written for Texas; other states show a generic notice until their rules are added.

### Plan
| | |
|---|---|
| Heat map | Stop records grouped into ~1 km cells. The whole state while exploring; just a fading corridor once a route is picked |
| Route options | Up to 4, tagged **Fastest** and **Fewest cops**. Tap a gray route to switch |
| Zone names | Highway + nearest exit, e.g. "US-290 · Exit 720 (Brenham)" |
| Copy from Google Maps | Android: Share → Cannonball. iPhone: link button → paste. Start, stops and destination carry over |
| Likely hiding spots | Where the limit drops 10+ mph (OpenStreetMap) |
| Time of day | Zones busier at the current hour count more |

### Drive
| | |
|---|---|
| Spoken alerts | About 30 s ahead at your speed: "Cop zone ahead in half a mile" |
| Speed readout | Plain number beside a speed-limit sign. Green at the limit → yellow → orange → red → dark red. Smoke at 20% over and flames at 25%+ only with Enhanced Visual Effects |
| **Cop here** button | Grows with speed. Tap = cop seen, hold = I got pulled over. Then it fades into **Undo** for ~3 s; an undone report never leaves the phone |
| Voice commands | Keywords only: "cop", "pulled over", "I got pulled over", "accident", "undo". Pauses for calls and voice assistants, resumes after |
| **Move Over alert** | "Pulled over" warns drivers behind you of a stopped vehicle for 10 min, +1 min each time another driver confirms. "Accident" works the same (30 min) |
| Map | Turns with you (or north up), keeps the screen on |

### Reports
Pins fade as they age. Tap one for what, when (date and time), where, and confirmations.
**✓** = one other driver confirmed it, **✓✓** = two or more. Sightings alert for 3 hours; pulled-over
spots stay as history.

### Scout badges and account (optional)
Unlock after your 3rd report. Tap **Get an anonymous code**: a code like `TR-X24H-QQ5B` is created and
copied to your clipboard as

```
Cannonball
Account code login
TR-X24H-QQ5B
```
Then pick a community name, or leave it blank for a random one ("PeachyCherry"). The code stays on the phone
until you **Log off** (log back in with the code) or **Delete account**. No email, phone or name, ever.

### Auto "pulled over" + end-of-drive review
- **Automatic pin:** if you were over the limit and then suddenly stop (within 45 s) on a 40+ mph road for 90 s,
  the app quietly drops a "pulled over" pin. No tapping, no voice, nothing to touch during a stop.
  The pin stays **on the phone only** until you confirm it.
- **Last drive screen:** swipe left to remove, right to keep (or tap). When the drive ends (End button, or the car-disconnect automation opening
  `?drive=end`, or the next launch if the app was closed mid-drive) you see every spot from that drive:
  *Cops notified or seen* and *Pulled over*. Uncheck the ones that were wrong. Unchecked spots are deleted
  from the map **and the shared database** (their confirmations are taken back too), so a cop who wasn't
  there doesn't stay on the map. Checked auto pins are shared only then.

### Warnings (permanent after 3 strikes)
A strike is a separate time at 25%+ over the limit. After the 3rd, a short "Three strikes" notice appears once. From then on, **Settings, Warnings** shows one card per route you have driven **at least 3 times** (after unlocking), grouped into **City trips** and **Major cities** (a major city to another major city, or over an hour), with sorting by Most taken, Fastest or Longest. Each card holds everything for that route: distance, limit, trip count, your top average speed and time, and the **Normal** pace and time. Tap a card for the detail screen. The record changes only after a drive ends, and the fine print and **Delete everything** sit small at the very bottom and grow when you scroll all the way down.

## Privacy by design
- **No personal data.** Accounts are a random code + nickname.
- **Reports** hold a spot rounded to ~10 m, type, time and town. The link to the reporter's code is erased after 2 hours.
- **Speed records are never kept on the phone.** With an account, a finished drive adds one row per town-to-town stretch (highest average, distance, trip count) plus a strike count to the server, under the account code. No route, trace or timestamp is stored. Locked until 3 strikes; deleted with the account or by Delete everything. Without an account nothing is recorded. Anyone who enters your code sees the record, so the code is the only key.
- Auto-detected pull-overs are never shared unless you confirm them after the drive.
- The voice feature matches keywords and drops everything else; the phone's own speech service does the recognizing.

## Server and database

`server/server.js` (zero dependencies) + `server/db.js` (SQLite built into Node).

| Table | Holds | Never holds |
|---|---|---|
| accounts | code, nickname, creation date, strike count | email, phone, name, device id |
| stretches | per account: town to town, highest average, distance, trips | routes, locations, times |
| reports | rounded spot, seen / stop / roadside / crash, time, town, confirmations | speed, route, trip |
| account_stats | weekly report and confirmation counts per town | locations, times |
| hotspot_cells | historical stop data from the pipeline | |

| Endpoint | Does |
|---|---|
| `POST /report`, `GET /reports` | Share and fetch reports |
| `POST /account`, `GET /me` | Create / rename / delete an account; badges |
| `GET /leaderboard?town=` | Weekly top reporters by confirmed reports |
| `GET /hotspots` | Historical cells + pulled-over reports in the app's format |
| `POST /report/remove` | Takes a report back (needs the key only the sending phone has, valid 12 h) |
| `GET /drive-start` | Called by a car-Bluetooth automation → texts "Driving detected. Start the cop tracker?" |
| `POST /owntracks`, `POST /ping` | Background GPS → push or SMS alerts with the app closed |
| `GET /resolve?url=` | Expands a Google Maps short link |

Settings in `server/.env.example`: `TOKEN`, `DB`, `APP_URL`, `NTFY_TOPIC`, `TWILIO_*`, `ALERT_TO`, `WARN_METERS`.

### Alerts with the app closed
```
OwnTracks app (background GPS) ──► server ──► ntfy push and/or Twilio SMS
```
Install **ntfy** (free) and subscribe to your secret topic, or set up Twilio (~$1/mo).
In **OwnTracks**: Mode HTTP → `https://your-server/owntracks`, password = `TOKEN`.
Let CarPlay / Android Auto read alerts aloud; don't pick up the phone.

## Load real data

```bash
pip install pandas
python3 pipeline/build_hotspots.py tx_statewide_2020_04_01.csv.zip --since 2014-01-01   # Stanford Open Policing, Texas
python3 pipeline/build_hotspots.py austin_stops.csv --lat-col latitude --lng-col longitude --time-col time
node --no-warnings server/db.js import web/data/hotspots.json "Stanford TX"            # also load into the database
```
Or on the phone: Settings → **Load my own hotspot data**.

## Files

```
web/                 the app (static, no build step): index.html, js/ (ten small scripts, loaded in order, see the header of each), style.css, places.js, sw.js
web/data/            hotspots.json (sample)
web/vendor/          Leaflet, leaflet.heat, leaflet-rotate, MapLibre (local copies)
pipeline/            build_hotspots.py (real data), make_sample.py
server/              server.js (API + alerts), db.js (SQLite)
docs/                screenshots, REVIEW-v3.md (reviewer panel)
ROADMAP.md           what's next
```

## Honest limits
- Historical stops show where enforcement **tends** to happen, not where an officer is now.
- Waze and Google don't share their police reports; live reports here come from Cannonball users only.
- Free routing, search and speed-limit services have fair-use limits.
- Alerts are for awareness. Obey all traffic laws. This is not legal advice; have a Texas attorney review the terms before launch.

## Tests
`node --test server/test.js` starts a throwaway server and checks keys, accounts, the strike lock, duplicate reports and account deletion.
