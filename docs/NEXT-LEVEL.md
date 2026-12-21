# Cannonball: taking it to the next level

*A working brainstorm. The "panel" below is my own role-played perspectives (product designer, growth marketer, backend engineer, risk/legal). They are not real people, and nothing here is legal advice. A real Texas attorney should read the terms before launch.*

## 1. The Google Maps question (the decision that matters most)

What was asked: make the search and directions work exactly like Google Maps, reading Google's data (tolls, back roads, alternates), then pick the best route that avoids cops.

What I found, honestly:

| Attempt | What I tried | Result |
|---|---|---|
| 1 | Google Directions/Places API | Needs an API key with billing on the owner's Google account. This session has none, so nothing can be tested or shipped. No secrets belong in the repo or in a static site. |
| 2 | Google's terms | Google Maps Platform content (routes, places, ETAs) may only be shown on a Google map, and caching/derived scoring is restricted. Cannonball draws its own map (OpenFreeMap + heat), so showing Google results on it would likely breach the terms. A Google-based version would mean moving the whole map to the Google Maps JS API and rebuilding the heat layer as a Google overlay. |
| 3 | Open routing (OSRM) | Works from here: alternatives, steps, road names, and `toll` classes on road segments. The public demo has no `exclude=toll`. |
| 4 | Open toll lookup (Overpass) | Blocked from this build session, so it is coded with a safe fallback and tested with a mock only. |
| 5 | Build the Google-style experience on open data | Done (section 2). The router sits behind one function (`osrm()` in `js/20-routing.js`), so a licensed provider can replace it later. |

Recommendation: ship on the open stack now. If routing quality needs to match Google exactly, pick a provider whose terms allow a custom map (HERE, TomTom or a self-hosted Valhalla/OSRM with toll and avoid profiles) and confirm the terms in writing first. Google itself is only workable if you accept moving to Google's map.

## 2. Built tonight

- Search-as-you-type for From and To: My location, recents, Texas cities, and live address suggestions (Photon/OpenStreetMap). Choosing a suggestion keeps its exact coordinates, and picking a destination goes straight to routes.
- Route cards: time, delta vs fastest, arrival time, "via" roads, hot-spot count, toll chip, tags (Fastest / Fewest cops / Best balance), and a one-line recommendation.
- Best balance: minutes plus a penalty per cop spot (hot ones count triple), so the pick stays efficient.
- Avoid tolls switch; toll detection from road classes plus a best-effort OpenStreetMap lookup.
- Heat map: capillary lines that thin out as you zoom out, glued to the map while zooming and panning (CSS transform, redraw at the end), smooth capsule brush instead of beads, time-aware "right now" glow, light mode, intensity slider.

Not verified: live Photon and Overpass (mocked here), real phone speed and battery, real GPS driving.

## 3. Panel notes

**Product designer**
- One screen, one question: "Is my drive safe right now?" Lead with a single verdict (colour + sentence), details below.
- Keep the colour language fixed: yellow to purple only for enforcement; blue is for you and the route.
- Onboarding in under 20 seconds: location permission, one example route, done.
- Colourblind-safe levels (add shape or pattern), large tap targets, true dark mode.

**Growth marketer**
- Position as "know before you go", not "beat the cops". It is the safer pitch for the app stores and for press.
- Hook: a shareable trip card ("Austin to Houston: 32 hot spots, 12 min slower, 0 tickets avoided"), made for sharing on social.
- Free: map and one route a day. Paid: unlimited routes, drive alerts, Data lab. The current $1.50 lifetime is a good launch offer; move to a small yearly price once there are reports.
- Seed with Texas road-trip, rideshare and delivery driver communities; offer the promo code as a founder reward.
- Naming: "Cannonball" is memorable, but check trademark and the name's reputation with store reviewers.

**Backend engineer**
- Move the report server off a home PC and tunnel to a small always-on host; verify purchases and promo codes server-side.
- Cache route and suggestion results; rate-limit; keep user data anonymous as it is today.
- Pre-generate vector tiles for the heat data so low-end phones do no work at all.

**Risk and legal**
- Say plainly that the data shows past stops, not live enforcement, and show its age.
- Terms and privacy written by a real attorney; check state rules on radar-detector-style alerts and on distracted use (voice only while driving).
- Check data licences (Stanford Open Policing terms) and attribute them in the app.

## 4. Suggested order

1. Real-device drive test, and measure battery.
2. Hosted backend, payment link, server-side promo check.
3. Data-age labels, terms, privacy, attorney review.
4. Decide the routing provider (open stack vs licensed).
5. Trip-share card and a small launch.
