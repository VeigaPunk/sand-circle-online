# The Sand Circle — plan

## Routing
- Track: **Full** (built in separate parts, optional ElevenLabs signature audio later) · 3C: `discrete-ui` (watched match, menu-driven staking) · Core loop: `progression-rng` (rival ladder, pure-chance fights) · Runtime: **hybrid** — deterministic `logic.js` (rules, stakes, fair dice) driven by a fixed-step browser client; verified by `simulate`, a Node fairness harness and `runSelfTests()`. · Lookup triggers: none (no named reference game; the duel-arena feel is described in the brief).

## Genre authenticity
1. *First-glance identity:* a side-view sand pit ringed by a cheering crowd, two identical bare-fisted fighters under health bars, round red/blue damage splats popping on every swing (zeros included), and a stake window with two wagers side by side and two accept buttons each.
2. *Native core fun:* the wager and the wait. You set a stake, both sides accept twice, then nobody can act: the fun is watching 50/50 dice land on a slow 0.6 s tick while the crowd rises and the music drops away.
3. *Native outcome model:* each match is win/lose the pot; a solo session ends in **win** (beat the champion at the top of the rival ladder), **loss** (purse busted) or **loss by idleness** (nobody accepts for 3 minutes: the crowd goes home and the circle closes).

## Pitch & signature twist
A browser-era staked boxing pit. Two fighters with identical stats swing at the same instant every 0.6 s until one drops; you only choose how much to risk and against whom. **Signature twist:** the dice are provably fair — both sides seal a secret number, the SHA-256 fingerprint of the combined seed is shown before the bell, and afterwards a Verify button replays the whole fight from the revealed seed and proves the identical roll log and result.

## Experience target & peak moment
"The player feels their stomach drop because the game constantly delays the answer": long runs of blue zeros, both bars sliding into the red, the crowd roaring louder as health drops and the music thinning to a lone heartbeat. **Peak moment:** both fighters fall on the same tick — DOUBLE KNOCKOUT — the crowd explodes, the bell clangs twice, and a sudden-death round starts with both at 10 health.

## Core loop (30 s)
Pick stake (W/S or ±) → first accept (both) → "Are you sure?" second accept (both) → secrets sealed, fingerprint shown → 3 s walk-in → fight ticks (~20 rounds, ~12 s) → KO → result (pot paid, Verify available) → back to the stake window, rival reacts (doubles, refuses, walks away).

## Retention hooks
- Rival ladder of four named computer rivals with different betting personalities; breaking a rival's bankroll (or making him walk away) opens the next rung.
- Purse, rung and best purse persist in `localStorage` (`arcade.sand-circle.*`).
- Near-miss tension: hp numbers and sudden death; crowd/music react to the lowest health.

## Feel channels
Swing animation + recoil, round splats with numbers, health-bar tween with trailing damage ghost, screen shake on big hits and KO, sand puffs, crowd bed volume/pitch tracking danger, music layers dropping out as danger rises, bell cues, coin clinks on payout.

## Modes
- **Solo ladder** [locked]: you are side A ("You"); side B is the current rival, driven by the rules.
- **Two players, same screen** [locked]: Left player W/S stake, D accept; Right player ↑/↓ stake, ← accept. Each confirms with their own key. Mouse buttons also work.
- **Two devices (room play): not built in this pass** [locked scope].

## Rival ladder [target]
| Rung | Rival | Betting style | Bankroll | Rung clears when |
| --- | --- | --- | --- | --- |
| 1 | Pip Wren | Small stakes only: matches your stake up to 10, refuses anything above 10 | 30 | his bankroll is 0 |
| 2 | Nell Twice | Puts up 10, doubles after every loss to you (resets after a win); wants at least half of her stake matched | 120 | her bankroll is 0 |
| 3 | Brann Oake | Matches up to 60; after two wins in a row he walks away with his winnings | 150 | bankroll 0, or he walks away |
| 4 | Sabine the Sandwarden | Champion: matches any stake from 25 (or your whole purse if smaller) | 500 | you beat her once → session **win** |

## Fair dice [locked shape, shared with Five Blooms]
- Each side supplies a secret integer (0 … 2^32−1) as an action; the client generates it (crypto) and the player may type their own.
- Combined seed string: `sand-circle/v1:<matchNo>:<secretA>:<secretB>`. Fingerprint = SHA-256 hex of that string, shown before the fight.
- PRNG: **xoshiro128\*\***, its four 32-bit words taken from SHA-256(`<seed>|rng`) so the fingerprint does not leak the dice. All match rolls come only from this PRNG, never `ctx.random()`.
- Each round draws 4 numbers in fixed order: A accuracy, A damage, B accuracy, B damage. Hit iff u < accuracy; damage = hit ? 1 + floor(u2·maxHit) : 0. Zero means a miss and is shown as a blue 0.
- After the fight the seed and the full roll log are revealed; Verify recomputes the fingerprint and replays the fight from the seed alone and compares log and winner.

## Hard invariants (runSelfTests + harness)
1. **Identical fighters:** both fighters use one stat block (hp, accuracy, maxHit) — any difference fails.
2. **Simultaneous swings:** every round in the log has a swing from both sides, resolved before either KO check; no first-strike edge.
3. **Accepts reset on stake change:** any stake change on either side sets both accepts to 0 and returns to stage 1.
4. **Coins never negative:** purses and bankrolls stay integers ≥ 0; stakes never exceed the owner's purse; pot = sum of escrowed stakes.
5. **Replay equals original:** replaying from the revealed seed reproduces the identical log, fingerprint and winner.

## Config levers
`fighter.hp` (40), `fighter.accuracy` (0.45), `fighter.maxHit` (8), `swingEveryTicks` (6 at 10 Hz = 0.6 s), `suddenDeathHp` (10), `idleCloseTicks` (1800 = 3 min), ladder bankrolls/caps.

## Decisions (brief vs Skill defaults)
- Tick: `meta.tickRate` 10 Hz; a round every 6 ticks = 0.6 s exactly (brief) while the client renders at 60 Hz.
- Simulation reference route: the game is pure chance, so the reference "win" is one recorded history of ordinary actions (fixed secret scheme) that clears the ladder; fairness is proven by the 20 000-fight Node harness, not by the reference route.
- Weak route = a staked losing path (lose coins, then stop acting → circle closes). Idle route = nobody accepts → circle closes at 1800 ticks.
- Stakes are play coins only; a busted purse can be refilled with a fresh 100 from the title (counts a new run).
- Audio is synthesized first; ElevenLabs signature cues only after gates pass.

## Difficulty plan
No skill difficulty by design (pure chance, brief). Variation comes from rival betting styles and bankroll sizes.

## Scope
Must have: solo ladder, same-screen duel, double accept, commit/reveal + Verify, sudden death, crowd/music reacting to health, title/How to Play/result screens, mute, persistence. Not this time: two-device rooms, online play.

## Brief changes
- None to the locked behaviour. Session-ending idle rule (circle closes after 3 min without accepts) added so idle play ends as the rules define.
- Polish pass (2026-12-06): additive `walkAway` action, valid only in the solo stake phase; it ends the session as `closed` (loss, `winners: []`) at once, the outcome the idle timer reaches later, and the client asks before sending it. No existing route sends it; fair-dice seed, RNG order, odds and save format unchanged.
- Client rule (no logic change): a saved purse that cannot meet the saved rival's opening terms (for example 4 coins against Nell, who wants 5 matched) restarts the ladder with a fresh purse, the same refill an empty purse gets, instead of looping through the same dead end.

## Follow-up opportunities
- Add a two-device room mode where a second person joins by link and watches the same seeded fight.
- Add more rivals with new betting styles (all-in gambler, copycat) and a rival rematch board.
- Add a fight history book that lets you re-verify any past match from its seed.
