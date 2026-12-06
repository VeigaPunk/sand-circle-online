# The Sand Circle — verification

Only checks that actually ran are listed.

## Polish pass, 2026-12-06 (local only; OpenGame gates not re-run in this pass)
Changes: first-run coach (stake → accept → accept again → seal → Verify, Skip tips, replay from How to Play); presentation-only hitstop with a held impact frame, wind-up, follow-through, squash/stretch, damage-scaled knockback and the knockdown landing on contact; soft sun-offset fighter shadows with contact cores; narrow-portrait layout (arena across the top with a 1.45× ring crop, interface in a 400-wide column), ≥ 44 px touch targets, safe-area insets; Comfort options (reduce motion — also follows the OS setting —, colour-blind health bars, sound captions, captions always on while muted); confirm-guarded Walk away (additive `walkAway` rule) with a dead-end hint; held-key guard on accept and a throttled stake repeat; Tab-focused buttons take Enter/Space; stake-panel dirty check; rival's betting-rule line and a win/lose line under the stake; secret number behind a disclosure; save written when a new rival steps in; unplayable saved purse refilled.

| Check | Command | Result |
| --- | --- | --- |
| Syntax | `node --check` on client.js, logic.js, src/*.js, tests/*.mjs | all ok |
| Routes | `node tests/routes.mjs` | output identical to the pre-pass baseline; `tests/routes.json` byte-identical |
| Fairness | `node tests/fairness.mjs` | output identical to baseline (A 10 030 / B 9 970, 963 double KOs, 20 000/20 000 replays, routes reference won @1886, weak closed @2292 purse 90, idle closed @1800), `PASS`; `tests/fairness-report.json` byte-identical |
| walkAway rule | Node one-off against logic.js | valid in solo stake only (not duel, not commit, not after closing); ends `closed`, `result: 'loss'`, event `closed {reason:'walked'}`, `isGameOver → {over:true, winners:[]}` |
| Headless walk 960×540 | `node tests/smoke.mjs --size 960x540 --query '?speed=4'` (Playwright + /usr/bin/chromium, server on :4305) | title → stake (tips 1–3 shown in order) → double accept → seal → fight → result → Verify (`roll log ✓ · winner ✓`) → continue → Esc asks, Esc stays, Walk away → end card "You leave with N coins"; 0 console errors, 0 failed requests (the 5 `/motion-api/` samples 404 locally and fall back to synth), runSelfTests 5/5 pass, no horizontal overflow |
| Headless walk 390×844 (touch) | same with `--size 390x844` | same route and results; smallest enabled button 44 px on every screen (was 9.3 px); smallest text 11.7 px (was 4.1 px); no overflow; stake panel fits without scrolling |
| Reduced motion | same with `--reduced` (OS `prefers-reduced-motion: reduce`) | same route and results, 0 errors, runSelfTests 5/5; the comfort scene below read `body.calm` set under the same emulation. Absence of shake/zoom was not measured, only the code path |
| Normal-speed frames | `--video` at 960×540 and 390×844, ffmpeg frame sheets | wind-up, held white impact frame (2–3 frames at 25 fps), knockback after the freeze, whiffs without freeze; portrait ring crop shows the fighters about 90 px tall |
| Scenes (scratch script) | duel at 390×844, touch landscape 844×390, How to Play options, colour-blind + captions + OS reduced motion mid-fight, muted captions, held Enter, held ↑, Tab + Enter | duel stake scrolls inside its panel (pot between the players); 844×390 touch: 44 px targets, panel fits; toggles persist in `arcade.sand-circle.prefs`; captions seen ("Bell: fight!", "The crowd roars", "The seal presses down" while muted); held Enter leaves stage 2 with one accept (no auto-seal); 30 repeats of ↑ apply 10–11 steps; Tab to Walk away + Enter opens the confirm |
| In-session dead end | scratch script: 9-coin purse at Nell, lose a 5-coin bout | terms line adds "No stake you can cover meets that. Walk away to keep your purse.", Walk away turns gold; walking away ends the session; end card and title both say the next Play starts a fresh purse of 100 |

Not verified in this pass: how the hit feel, coach copy and captions land with real first-time players; real touch hardware and notched phones (safe-area insets were 0 in headless); vibration (no device); audio of any kind; the OpenGame validate/simulate/playtest gates (not re-run in this pass).

## Build pass, 2026-12-01 (workspace game `26319390-6178-479a-9e6b-f84f25056eaf`): the sections below are from that pass
## Fairness harness (`node tests/fairness.mjs`, after `node tests/routes.mjs`)
| Check | Result |
| --- | --- |
| SHA-256 (pure JS in logic.js) vs `node:crypto`, 1000 strings incl. empty and non-ASCII | 0 mismatches |
| 20 000 seeded fights driven through the live rules (validated actions + ticks) | A 10 030 (50.15 %), B 9 970; tolerance ±1.5 pp (σ 0.35 pp) — pass |
| Sudden death | 963 fights (4.81 %) had a double knockout; 1 075 sudden-death restarts in total |
| Fight length | mean 17.69 rounds (≈ 10.6 s at 0.6 s), max 45 |
| Zeros | 54.89 % of swings are 0; longest run of consecutive zero swings 20 |
| Replay | 20 000 / 20 000 live logs equal `replayFight(seed)`; `verifyMatch` ok for every fight |
| Invariants | identical fighter stats, both swing every round, hp ≥ 0, coins integer ≥ 0 — all pass |
| Accept reset | stage-1 change by A, by B, and stage-2 change after one second accept — all reset to 0/0, stage 1 |
| Random-policy solo sessions | 300 sessions, 1 392 811 ticks, 888 matches, purses/bankrolls always integer ≥ 0 |
| Wall time | 2.3 s |

## OpenGame gates (after final sync)
- `openmotion_game_validate`: passed, 0 diagnostics.
- `openmotion_game_simulate` reference (10 000 ticks): over at tick 1886, winners `[player-1]`, phase `won`, 10 matches (8 won, 2 lost), purse 180.
- `openmotion_game_simulate` weak route (`tests/routes.json`, 15 steps): over at tick 2292, winners `[]`, phase `closed`, 3 staked matches (1 won, 2 lost), purse 90 of 100.
- `openmotion_game_simulate` idle (2500 ticks): over at tick 1800, winners `[]`, phase `closed`.
- `openmotion_game_playtest` (1 client, 56 s, keyboard script: Enter accept → Enter "are you sure" → full fight → V verify → Esc → Enter continue): 0 console errors, 0 failed requests (incl. the 5 ElevenLabs sample URLs), all 9 assertions passed: playerCount, phase, scriptedMovement (skipped, threshold 0), mobileHorizontalOverflow (390×844), and self-tests identicalFighters, simultaneousSwings, replayEqualsOriginal, acceptsResetOnStakeChange, coinsNeverNegative. Final state: stake window of match 2, purse 110 after an 18-round win, match revealed; fps 60 (rAF pacing, SwiftShader).
- `openmotion_game_capture_cover`: `assets/cover.png`, 1280×720, mid-fight frame with splats and health bars.

## Contract review (adversarial review of logic.js)
2 P0 found and fixed (event payload overwrote the numeric event id; purses up to 1e308 could overflow the pot) plus 2 P2 fixed (non-integer stakes, `-0` secret). After the fixes the harness and all three simulate routes were re-run with the results above. Not fixed (P2, accepted): carried stats make the first match number of a resumed session > 1 (only changes the seed string); `limitsFor('b')` in solo reports the seat's purse rather than the rival rule; `termsFor` in duel reports not-ok after stakes are escrowed (never shown then).

## Local headless walks (Playwright + /usr/bin/chromium, `?speed=` debug multiplier)
- Solo: title → stake → both accepts → seal/fingerprint → fight → result → Verify (`N swings replayed · roll log ✓ · winner ✓`) → continue; no console errors.
- Duel: W/W/↑ stakes, D and ← first accepts → stage 2, ↓ change resets both accepts to 0 and stage 1, then D/←/D/← → fight → result → "Call it a night" end card.
- Ladder: Pip → Nell → Brann → Sabine transitions observed with the farewell banner and the new rival's greeting.

## Not verified
- Audible quality, mix balance and whether the crowd/music swell actually feels tense (headless runs cannot judge sound).
- Fun, pacing and readability on real hardware, touch devices and real GPUs.
- Two-device room play: not built in this pass.

## Known gaps (P2)
1. Fighters are drawn fairly small inside the wide landscape arena; a closer camera during the last few hp could sell the suspense more. (Portrait phones now crop in on the ring.)
2. The rival only speaks through the quote line and result card; there is no portrait.
3. The banner and the "Secrets sealed" card briefly cover the walk-in.
4. In the two-player duel at 390×844 the stake panel scrolls to reach Leave and Call it a night.
