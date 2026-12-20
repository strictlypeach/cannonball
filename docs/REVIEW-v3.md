# Trap Radar TX: review of v0.3 + database (round 2)

Seven reviewers looked at the current build (OpenFreeMap base map, route options, heat corridor, new drive screen with the speed color ramp and smoke/fire, "seen" vs "pulled over" reports, Google Maps import, driving prompt, and the new SQLite database with anonymous Scout accounts). After them, the UX designer reviews the feedback and picks what goes in next.

The cop, lawyer and judge are role-played perspectives meant to surface risks. **This is not legal advice.** Before launch, have a Texas attorney review the privacy policy and terms.

---

## 1. Denise, 57: Brenham → Houston commuter, wears reading glasses

**Likes**
- "The speed is just a big number now. I can read it without my readers."
- "The plain speed limit sign is what I see on the road, so I trust it."
- The road names on zones, like "US-290 · Exit 720 (Brenham)": "That's how I think about the drive."
- The real map with buildings: "Now it looks like a map, not a weather chart."

**Problems**
- "I tapped 'Cop here' to see what it does, and now there's a report I didn't mean to make." She wants an **Undo** for about 5 seconds.
- Hold-to-report "pulled over" is hidden. "I'd never find that."
- The three route options are clear, but "+12 min" alone doesn't tell her the cost. She wants "+12 min, 2 fewer cop spots".
- She would never make an account. "But I'd like to know people are confirming the spots, so I know it's not junk."

## 2. Marco, 29: tuned Mustang, runs Waze and a radar detector

**Likes**
- "Smoke and fire on the speed is sick." He likes the color ramp.
- The "Fewest cops" route.
- "Pulled over" reports that never expire: "That's the real data. A sighting is gone in 10 minutes. A ticket spot is a pattern."

**Problems**
- "Badges for reporting? I don't care about that. Give me something for driving."
- He asked for a top-speed or fastest-run board, which was **declined** (see the judge and lawyer).
- He trusts confirmed reports more than single ones and wants confirmations visible on the map pins ("✓3").
- When warnings are on, the 30-second lead time at 95 mph is fine, but "say the distance in miles, not feet."

## 3. Jaylen, 18: provisional license, mostly drives at night

**Likes**
- Badges, the nickname, and "#2 in Brenham this week."
- "No email is huge. I'd never give my number to a cop app."

**Problems**
- "Writing down a code is old. Let me screenshot it or save it to my notes." He wants a **Copy** button and a QR code.
- "Most of my friends wouldn't get to 3 reports for a while." He thinks the unlock is fine but wants a progress hint ("1 more report to unlock badges"), shown only when parked.
- He uses voice for "cop here", and it works.
- Note: under Texas law, he can't use the phone at all while driving (see the lawyer). That pushes voice and auto-prompts even more.

## 4. Sgt. R. Alvarez: Texas Highway Patrol, 14 years (role-played)

- "Apps that show where we are? Waze has done it for 10 years. It's legal. What worries me is **officer safety on the shoulder**." He asks for a **Move Over / Slow Down** alert. Tex. Transp. Code §545.157 requires drivers to change lanes or slow down 20 mph under the limit for stopped emergency vehicles. A fresh "pulled over" report ahead should say: "Stopped vehicle ahead, move over."
  - He calls this "the one feature I'd thank you for."
- **Don't report during a stop.** "If someone's holding a phone when I walk up to the window, that's a problem for everyone." Hold-to-report must never be the expected action during a stop. Better: detect it afterward. The app sees the car stop on a highway shoulder for 5+ minutes, then asks **"Were you pulled over back there?"** once they're moving again or parked.
- Live "seen" pins should expire fast. The app already alerts for 3 hours; he says 30–45 minutes reflects reality and avoids people treating a pin as a permanent hunting spot.
- **Smoke and fire:** "You're rewarding the exact speeds that kill people. 25% over on a 75 is 94 mph."
- On fire-gated badges: "Absolutely not. You'd be handing out a trophy for felony-level speeds. Some departments would use the badge itself as evidence."

## 5. Attorney M. Okafor: Texas tech and privacy law (role-played)

- **Legality of the core feature:** Sharing where police were seen is generally protected speech. Waze-style apps operate in all 50 states. Texas has no law against it. Radar detectors are legal in passenger cars in Texas.
- **Data privacy (TDPSA):** The Texas Data Privacy and Security Act treats *precise geolocation* as **sensitive data**, which needs opt-in consent. Reports are geolocation tied (briefly) to an account.
  - What's already right: no email or phone, 10 m rounding, reporter link erased after 2 h, weekly counts with no locations.
  - Still needed: a plain-language **privacy policy**, a consent checkbox before first sharing, and a delete-my-data path (built: "Delete account").
- **Subpoenas:** "Whatever you store, you can be ordered to produce." The design rule is the right one: **never store speed, routes or trips**. The database has no speed column. Keep it that way, and say so in the policy.
- **Fire-gated account prompt (the new idea):** "This is the worst version for liability. The server would then know *which accounts belong to people who drove 25% over*.
  - Even if you don't store speed, the account's existence becomes evidence: 'This defendant had a Trap Radar account, which the app only offers to people driving 94+.'
  - In a crash lawsuit, a plaintiff's lawyer would put that in front of a jury as the app *rewarding* the defendant for speeding. It also pulls you toward negligence claims, and toward App Store rejection (Apple guideline 1.4.1, apps that encourage dangerous behavior)."
- **Smoke/fire visuals:** The same lawsuit risk, smaller. Recommend reframing it as a warning (red pulse, "Slow down") rather than a flame effect, or making it opt-in.
- **Minors:** §545.424 bans drivers under 18 from using a wireless device while driving, even hands-free, with limited exceptions. The app should not encourage drivers it knows are under 18 to interact while moving. Simplest: keep it hands-off while moving, and show the terms' 17+/18+ rating.
- **Texting while driving:** §545.4251. The driving-detected text and push alerts are fine if the app is meant to be heard, not read. Say so in onboarding.

## 6. Judge (ret.) L. Whitfield: 20 years on a Texas county court at law (role-played)

- "I've seen phone data in dozens of traffic and crash cases. Juries understand 'he was using an app that warns about police.' It reads as someone trying not to get caught, not as a crime. What changes a jury's mind is anything that shows **intent to speed**."
- A badge or account that unlocks at 25% over is "intent in a box. I'd admit it as relevant in a heartbeat."
- "Your 'no speed records' rule is the most important design decision you've made. Defense lawyers will thank you. Don't let a growth idea undo it."
- **Distracted driving:** Courts see a lot of "I was just glancing at the map." Hands-free voice reporting is the right direction. The big tap target is fine. Popups that need a decision while moving are not.
- Supports the Move Over alert. "Judges see the shoulder crashes. That feature would actually save lives, and it changes the story of the whole app."

## 7. UX designer: review of everyone's feedback and what to build next

**The pattern:** the three drivers want *trust* (is this real?) and *ease* (don't make me think while driving). The three professionals agree on one line: **reward helping, never reward speed**, and make nothing need a decision while moving.

**Decision on the new idea (fire-gated accounts and achievements): not building it.** Every professional reviewer flagged it independently. It would:
1. turn each account into evidence of 94+ mph driving (the lawyer and the judge),
2. reward the most dangerous behavior (the cop),
3. risk App Store rejection, and
4. break the anonymity promise to users.

**What I built instead (live now):** Scout badges unlock **after a driver's 3rd report**. That still means only the engaged few ever see it, but they earned it by helping, not by speeding. The announcement appears only after the drive ends, never while moving.

**Next sprint, ranked by impact ÷ effort (Lean ordering):**

| # | Change | Who asked | Effort |
|---|---|---|---|
| 1 | **Move Over alert:** fresh "pulled over" report ahead → "Stopped vehicle ahead, move over" | Cop, judge | S |
| 2 | **Undo** toast for 5 s after any report | Denise | S |
| 3 | **"Were you pulled over back there?"** asked after a 5+ min shoulder stop, instead of hold-to-report | Cop, Denise, lawyer | M |
| 4 | Confirmations on pins ("✓3") + only confirmed sightings alert at full volume | Marco, Denise | S |
| 5 | Sightings alert window 3 h → 45 min | Cop | XS |
| 6 | Route options show "+12 min · 2 fewer cop spots" | Denise | XS |
| 7 | Copy code / QR for the anonymous account; "1 more report to unlock", parked only | Jaylen | S |
| 8 | Privacy policy + consent checkbox before first shared report | Lawyer | S (text) |
| 9 | Smoke/fire → opt-in setting, default a red pulse + "Slow down" | Lawyer, cop | XS |
| 10 | Warnings in miles ("half a mile") not feet | Marco | XS |

**Design rules from this round (add to the style guide):**
- Nothing that needs a tap or a decision while the car is moving, except the one big "Cop here" button and voice.
- Store no speed, trips or routes on the server. Ever.
- Badges come from helping other drivers. Never from speed or time.
- Every report is undoable and deletable.
