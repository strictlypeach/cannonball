# Cannonball review v4

Honest note: the six reviewers and the lawyer/judge are role-played perspectives. The hard findings come from diagnostics, code review and the retests below. This is not legal advice.

## Panel (new group of 6, first-time users)
| Who | First impression | Ask |
|---|---|---|
| Rosa, 41, nurse, night-shift commuter | Terms scroll is clear, arrow cue helps | Bigger X buttons (fixed) |
| Tyler, 24, rideshare driver | Permissions card is quick, all-on default is good | Wants account step skippable (it is) |
| Mrs. Pham, 68, retired teacher | Language is plain | Wants larger tap targets (fixed) |
| Dev, 33, software tester | Tried spamming reports | Found no limit (fixed) |
| Carla, 29, long-haul trucker | Likes Move Over alert | Wants Warnings hidden until earned (it is) |
| Mateo, 17, new driver | Setup order made sense | Asked what the serial number is for (account card explains) |

## Diagnostics (3 viewports x light/dark)
- No console or page errors, no horizontal overflow, load about 1.3-1.7 s.
- Close buttons were 34 px: now 44 px.
- Not testable here: live Overpass, real GPS, Bluetooth, voice recognition.

## Developer bounce
1. Dev A (review): no write limits, a single source can confirm its own report, close buttons small.
2. Dev B (fix): in-memory 40 writes/min per source, in-memory 400 m / 10 min duplicate suppression (never stored), 44 px close buttons.
3. Dev A (retest): duplicate ignored, far report stored, 45th write got 429. Pass.

## Lawyer and judge
- Trips are counted from day one but stay on the phone, hidden until 3 strikes, and vanish if the app is deleted. Both accept this, provided the terms say so.
- Server stores no speed, route or trip. Keep it that way.
- Speed leaderboard and showing other drivers' speeds stay declined.
- Open item: have a licensed Texas attorney read the terms before public launch.
