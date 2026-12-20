# Cannonball review v5 (three rounds)

**How to read this:** the testers, lawyers and judge are role-played perspectives written by the developer, not real people, and nothing here is legal advice. The hard evidence is the screenshots, the automated server tests (`node --test server/test.js`, 5 of 5 pass) and the before/after checklist below.

## Round 1: panel A (10 people) and the first findings
| Tester | Main criticism | Fixed? |
|---|---|---|
| Rosa, 41, nurse | The permissions card was one dense paragraph | Yes: one short line under each switch |
| Walt, 72, retired | Small grey helper text is hard to read | Yes: helper text raised to 13 px |
| Tyler, 24, rideshare | "Skip" on the account card does not say what he loses | Yes: says Warnings is unavailable without an account |
| Priya, 35, engineer | Settings said "Access code" for the server and "Account code" for the user | Yes: server field is now "Server key" |
| Carlos, 52, long-haul | 14 terms sections, no summary | Yes: "In short" box at the top |
| Mia, 17, new driver | "Sample data" chip looked like an error | Yes: now "Demo data" |
| Dana, 46, paralegal | Mixed "&" and "and" in titles, mixed toast punctuation | Yes: "and" everywhere, no stray periods or spaces |
| Ben, 29, colorblind | Red, orange and yellow zones are hard to tell apart | Not yet: ring thickness or a label per level |
| Lupe, 60, Spanish-first | English only | Not yet: noted for later |
| Omar, 38, rural | Map tiles need signal | Not yet: offline tiles are a larger task |

## Lawyers and judge (role-played walkthrough)
- Voice: say "does not record or save audio", not "does not record", because the phone's own speech service may process audio. Fixed on the permissions card; terms section 10 already says it.
- Terms: add a minimum driving age, a ban on false reports, and a disclosure clause. All three added (sections 4 and 12).
- Speed records are estimates and not evidence (stated), can be deleted, and may be disclosed if the law requires it (added).
- Still open: a licensed Texas attorney must read the terms before launch.

## Code review
- **Front end:** removed dead code (old flame and smoke CSS, unused `.dots`, a leftover callback). `app.js` was split into ten ordered scripts in `web/js/`; the next step would be real modules with a build step.
- **Back end:** token check is now constant-time; write rate limit and duplicate-source check from v4 stay; new automated tests cover keys, accounts, the strike lock, duplicate reports and account deletion.

## Feedback panel: ideas
1. Colorblind-safe zone levels (pattern or label). 2. Spanish. 3. Offline map tiles. 4. A "reports confirmed" notice after a drive. 5. Larger text option.

## Round 2: panel A again
All 7 fixed items were re-checked in screenshots (`docs/walk/`): permissions card fits with Continue visible, terms summary shows, account card explains Skip. Two problems found and fixed during the check: the permissions card overflowed and hid Continue, and a long fine print line was cut off (now a scrolling list above a fixed button).

## Round 3: new group (6 people)
| Tester | Finding | Status |
|---|---|---|
| Greg, 63 | Fine print on the permissions card sits below the fold | Open: it is in the terms too |
| Aisha, 27 | Wants to see her code again at once after creating | Works: Settings shows it |
| Jon, 45, trucker | Asked if the app works with the screen off | Open: needs a real-phone test |
| Nina, 19 | Liked Undo, wants it larger | Open: consider |
| Tom, 55, police buff | Asked if the app stops a ticket | Covered by terms section 4 |
| Keiko, 33 | No way to change the name later | Open: a rename option in Settings |

## Not tested here
Real GPS, voice recognition, Bluetooth, live speed limits, real phones, hosting.
