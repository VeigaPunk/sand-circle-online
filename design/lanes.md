# The Sand Circle — frozen contract

The rules contract every part of the game is built against. All paths below are relative to the repository root.

## Milestones
| # | Milestone | Done when |
| --- | --- | --- |
| M1 | Rules and fair dice provable in Node | `node tests/fairness.mjs` passes: 20 000 fights, side A win rate within ±1.5 pp of 50 %, every live fight equals its replay, SHA-256 matches `node:crypto`, reference/weak/idle routes end as defined |
| M2 | Playable in browser | title → stake → double accept → fight → result → Verify works in headless Chromium, no console errors |
| M3 | Gates green | sync, validate, 3 simulate routes, playtest, cover |
| M4 | Polish | polish pass, gates re-run, `verification.md` written |

## File map
| File | Role |
| --- | --- |
| `logic.js` | Rules |
| `tests/fairness.mjs`, `tests/routes.mjs`, `tests/routes.json`, `tests/fairness-report.json` | Harness |
| `src/render.js` | Render |
| `src/audio.js` | Audio |
| `src/content.js` | Content |
| `index.html`, `style.css`, `client.js`, `src/ui.js`, `assets/icon.svg` | Interface |

## logic.js contract
Runtime limits: named exports only, no import/require/Math.random/Date.now, each call < 50 ms. Required exports `meta, setup, validateAction, applyAction, isGameOver, viewFor`; additional named exports listed below are part of the contract.

```js
export const meta = { minPlayers: 1, maxPlayers: 1, tickRate: 10, serverTick: true };
export const config = {
  fighter: { hp: 40, accuracy: 0.45, maxHit: 8 },   // ONE stat block used for both fighters
  swingEveryTicks: 6,            // 0.6 s per round at 10 Hz
  introTicks: 30,                // walk-in after the fingerprint is shown
  koTicks: 20,                   // pause after a knockout
  suddenDeathIntroTicks: 25,
  suddenDeathHp: 10,
  rivalThinkTicks: 8,            // rival waits this long after the last change before each accept
  idleCloseTicks: 1800,          // stake phase with no player action for this long -> 'closed' (loss)
  closingWarnTicks: 300,         // 'closingSoon' event this many ticks before closing
  startPurse: 100, duelPurse: 100, minStake: 1,
  seedPrefix: 'sand-circle/v1',
  hashName: 'SHA-256', prngName: 'xoshiro128**',
  maxRounds: 5000,               // safety guard only
  ladder: [
    { id: 'pip',    name: 'Pip Wren',              style: 'small',    bankroll: 30,  cap: 10,
      blurb: 'Plays for pocket change only. Never above 10 coins.' },
    { id: 'nell',   name: 'Nell Twice',            style: 'double',   bankroll: 120, base: 10,
      blurb: 'Puts up 10 and doubles it after every loss. Wants half of it matched.' },
    { id: 'brann',  name: 'Brann Oake',            style: 'streak',   bankroll: 150, cap: 60, walkAfter: 2,
      blurb: 'Matches up to 60. Win two in a row and he walks off with the coins.' },
    { id: 'sabine', name: 'Sabine the Sandwarden', style: 'champion', bankroll: 500, minStake: 25,
      blurb: 'The champion. Matches anything from 25 up. Beat her once and the circle is yours.' },
  ],
};
```

### State shape (returned by setup/applyAction; viewFor returns it plus derived fields)
```js
{
  selfId: 'player-1',
  mode: 'solo' | 'duel',
  phase: 'stake' | 'commit' | 'intro' | 'fight' | 'ko' | 'suddenDeath' | 'result' | 'won' | 'busted' | 'closed' | 'over',
  result: null | 'win' | 'loss',      // session result; set only in won/busted/closed/over
  tick: number, phaseTick: number,    // tick of last update / tick the phase was entered
  idleSince: number,                  // tick of the last valid player action (stake phase idle timer)
  stage: 1 | 2,                       // stake window stage: 1 = offer, 2 = "are you sure"
  lastChangeTick: number,             // tick of the last stake change or stage change (rival think timer)
  sides: {
    a: { name: 'You' | 'Left', purse, stake, accept: 0|1|2, secret: null|int, human: true },
    b: { name: <rival name> | 'Right', purse, stake, accept: 0|1|2, secret: null|int, human: bool },
  },                                  // solo: b.purse IS the rival's bankroll
  rung: 0..3,                         // index into config.ladder (solo)
  rival: null | { id, name, style, lossStreak, winStreak },  // streaks are the RIVAL's consecutive losses/wins vs you
  match: null | {
    no,                               // 1-based match counter for the session
    seed: null | string,              // combined seed string, set at commit
    fingerprint: null | string,       // SHA-256 hex of seed
    revealed: false | true,           // true from 'result' onwards
    stats: { a: {hp,accuracy,maxHit}, b: {hp,accuracy,maxHit} },   // copies of config.fighter
    stakes: { a, b }, pot,            // escrowed at commit
    rng: [s0,s1,s2,s3],               // xoshiro128** state (uint32)
    hp: { a, b }, maxHp,              // current hp (clamped >= 0), maxHp of the current bout (40 or suddenDeathHp)
    round,                            // rounds played total (incl. sudden death)
    suddenDeaths,                     // number of sudden-death restarts
    log: [ { r, sd, a: { u: [uAcc, uDmg], dmg }, b: { u: [uAcc, uDmg], dmg }, hpA, hpB } ],
    //   r = 1-based round number; sd = suddenDeaths at that round; a.dmg = damage dealt BY a TO b;
    //   u = the raw uint32 PRNG outputs used; hpA/hpB = hp after the round (clamped >= 0)
    winner: null | 'a' | 'b',
    done: false | true,
  },
  history: [ { no, winner, pot, fingerprint, rounds, suddenDeaths } ],   // last 12
  stats: { matches, wins, losses, suddenDeaths, bestPurse },           // side A perspective (duel: A = Left)
  events: [ { id, kind, tick, ...payload } ],                          // last 60
  serial: number,
}
```
viewFor(state) returns `{ ...state, config, limits: { a: limitsFor(state,'a'), b: limitsFor(state,'b') }, terms: termsFor(state) }`.

### Helper exports
- `limitsFor(state, side)` → `{ min, max }` integer stake bounds for that side right now (max ≤ purse; solo side b bounds are rival-driven).
- `termsFor(state)` → `{ ok: bool, reason: string }` — solo: whether the rival accepts your current stake and why not (plain English, e.g. "Pip only plays for 10 coins or less."); duel: ok unless a stake is below minStake.
- `sha256Hex(string)` → lowercase hex SHA-256 of the UTF-8 string (pure JS).
- `seedString(no, secretA, secretB)` → `` `${config.seedPrefix}:${no}:${secretA}:${secretB}` ``.
- `createRng(seed)` → xoshiro128** state `[4 x uint32]` from the first 16 bytes (big-endian words) of SHA-256(`seed + '|rng'`); an all-zero state becomes `[1,0,0,0]`.
- `nextU32(rngState)` → uint32, advances the array in place (xoshiro128**).
- `fightRound(match, cfg)` → plays exactly one round on a match object (draws A-acc, A-dmg, B-acc, B-dmg in that order, applies both damages simultaneously, pushes the log entry, returns `'a'|'b'|'double'|null` = who is down after the round: `'a'` means A is down). Used by BOTH the live tick and the replay.
- `replayFight(seed, cfg = config)` → `{ fingerprint, log, winner, rounds, suddenDeaths }` from the seed alone (sudden death: both hp reset to `suddenDeathHp`, maxHp too, rolls continue on the same PRNG).
- `verifyMatch(match)` → `{ ok, fingerprintOk, logOk, winnerOk, replay }`.
- `pilot(state, policy = 'reference')` → next action or null; `referenceRoute(playerIndex)`; `summarize(state)` → `{ phase, result, mode, rung, purse, rivalBankroll, matches, wins, losses, suddenDeaths, tick }`.

### Actions (player id is 'player-1' for every human input; `side` picks the seat)
| Action | Valid when | Effect |
| --- | --- | --- |
| `{type:'newSession', mode:'solo'\|'duel', purse?, rung?, purseB?, stats?}` | any phase | fresh session state; purse int ≥1 (default startPurse / duelPurse), rung 0..3, stats optional object to carry over. Solo stakes start at min(10, limits). Emits `session`. |
| `{type:'stake', side, amount}` | phase `stake`; side `'b'` only in duel | amount int, clamped into `limitsFor`; if it differs from the current stake: set it, reset BOTH accepts to 0, stage = 1, emit `stake` + `acceptsReset` (only if any accept was > 0) |
| `{type:'accept', side}` | phase `stake`; side `'b'` only in duel; terms ok; both stakes ≥ minStake and ≤ purses; side's accept < stage | accept = stage; emit `accept {side, level}`; when both ≥1 in stage 1 → stage 2, emit `stage2`; when both = 2 → phase `commit`, emit `commit` |
| `{type:'secret', side, value}` | phase `commit`, that side's secret still null, value int 0..4294967295 (side `'b'` allowed in solo: the client supplies the rival's secret) | store; emit `secret {side}`; when both set: escrow stakes (purses −= stakes, pot = sum), seed = seedString, fingerprint, rng, hp = maxHp = fighter.hp, phase `intro`, emit `fingerprint {fingerprint, matchNo}` |
| `{type:'continue'}` | phase `result` | solo: apply ladder rules (below) → `stake`/`won`/`busted`; duel: `stake` or `over` if a side has purse < minStake. Emits as below. |
| `{type:'endDuel'}` | duel, phase `stake` | phase `over`, result `'win'`, emit `duelOver {winner: 'a'\|'b'\|'even'}` by purse |
| `{type:'tick'}` (playerId null) | serverTick | see timeline |

Any valid player action (not tick) sets `idleSince = tick`.

### Timeline per tick (playerId null, `{type:'tick'}`)
- Amendment (during M1): in solo the rival's b.stake is recomputed IMMEDIATELY inside the same `stake` action that changes a.stake (one combined reset), and at newSession / continue / next rival. The per-tick update below only fires when the desired value actually differs, so a player's stake change followed by an accept is never reset by the next tick.
- `stake` (solo): rival sets b.stake from its style (a change counts as a stake change: reset accepts, stage 1 — no `acceptsReset` event if nothing was accepted). If terms ok, rival accepts its level for the current stage once `tick - lastChangeTick ≥ rivalThinkTicks`; emit `accept {side:'b', level}` (and `stage2`/`commit` as above). Idle: at `idleSince + idleCloseTicks - closingWarnTicks` emit `closingSoon {ticksLeft}` once; at `idleSince + idleCloseTicks` → phase `closed`, result `'loss'`, emit `closed`. (Duel: same idle rule.)
- `intro`: after `introTicks` → phase `fight`, emit `fightStart {sd}`.
- `fight`: every `swingEveryTicks` ticks since phaseTick (first round at phaseTick + swingEveryTicks): `fightRound`; emit `round {r, sd, a:{dmg}, b:{dmg}, hpA, hpB}`. If someone is down → phase `ko`, emit `ko {loser: 'a'|'b'|'double'}`.
- `ko`: after `koTicks`: double → phase `suddenDeath`, suddenDeaths++, hp = maxHp = suddenDeathHp, emit `suddenDeath {count}`; else winner set, pay pot to winner's purse, revealed = true, done = true, stats/history updated, rival streaks updated, phase `result`, emit `result {winner, pot, rounds, suddenDeaths}`.
- `suddenDeath`: after `suddenDeathIntroTicks` → phase `fight`, emit `fightStart {sd}`.

### Rival styles (solo; b.stake = rival stake, always ≤ rival bankroll)
- `small`: b.stake = min(a.stake, cap, bankroll); terms ok iff a.stake ≤ cap.
- `double`: b.stake = min(base · 2^lossStreak, bankroll); terms ok iff a.stake ≥ ceil(b.stake / 2).
- `streak`: b.stake = min(a.stake, cap, bankroll); terms ok iff a.stake ≤ cap.
- `champion`: b.stake = min(a.stake, bankroll); terms ok iff a.stake ≥ min(minStake, a.purse).
- After each result: winner side updates streaks (rival lossStreak/winStreak). On `continue`: if a.purse < minStake → `busted` (result 'loss', emit `busted`). Else if champion lost → `won` (result 'win', emit `won`). Else if rival bankroll is 0 → emit `rungCleared {rung, reason:'broke'}` then next rival. Else if style `streak` and winStreak ≥ walkAfter → emit `rungCleared {rung, reason:'walked'}` then next rival. Next rival: rung++, b = fresh rival seat (purse = bankroll), emit `rival {rung}`. Then phase `stake`, stakes clamped into limits, accepts 0, stage 1, secrets null.

### Events the client consumes
`session, stake, acceptsReset, accept, stage2, commit, secret, fingerprint, fightStart, round, ko, suddenDeath, result, rungCleared, rival, won, busted, closingSoon, closed, duelOver`. Every event has `{ id, kind, tick }` plus the payload above. Ids are strictly increasing within a session and restart from 1 on `newSession`.

### isGameOver
`{ over: phase in won|busted|closed|over, winners: result === 'win' ? [selfId] : [] }`.

### Simulation routes (runtime order each tick: `tick` first, then scripted actions)
- reference: `referenceRoute(0)` = recorded `pilot(state,'reference')` actions (fixed secret scheme constant `REFERENCE_SECRET_BASE`, chosen offline so this one recorded history clears the ladder) → ends `won` within 10 000 ticks and ≤ 1000 steps.
- weak (`tests/routes.json` `weak`): stakes and loses coins over a few matches, then stops acting → `closed`, `result:'loss'`, purse below startPurse.
- idle: no actions → `closed` at tick 1800.

## src/render.js contract
```js
export const STAGE = { W: 960, H: 540 };
export function createRenderer(canvas) -> {
  resize(pixelScale),          // canvas.width = 960*pixelScale, height = 540*pixelScale; drawing stays in logical units
  event(e, nowMs),             // logic event: fightStart, round, ko, suddenDeath, result, fingerprint(intro walk-in), session, rival
  frame(view, hints, nowMs),   // draw one frame
  reset(),
}
```
- `hints = { crowd: 0..1, danger: 0..1, focus: 'menu' | 'arena', winner: null|'a'|'b' }`. `focus:'menu'` = arena with idle fighters in their corners, slightly dimmed.
- Layout (logical px): HUD strip owned by DOM at y 0–56 and y 484–540 — keep important art out of those strips. Fighters' feet at y≈410; A at x≈400 facing right, B at x≈560 facing left; health bars centred over each head (~y 230), 64×8. Damage splats over the target's chest, round, red `#c8312f` for dmg > 0, blue `#3b7dd8` for 0, white number with ink stroke, visible ~1 s, stacking up when they overlap.
- Animations driven by `event`: intro walk-in from the edges (3 s), round = both swing at once (~300 ms, impact at +180 ms; splats and recoil appear at impact; dodge-lean on 0), hp bars tween with a pale damage ghost, KO fall (loser; both on double), sudden death both get back up, result winner raises fists. Crowd bob/arms/noise scale with `hints.crowd`; red vignette + slight zoom with `hints.danger`. Screen shake on dmg ≥ 6 and KO. Sand puffs on hits.
- Pure canvas 2D, no DOM, no audio, no imports.

## src/audio.js contract
```js
export function createAudio() -> {
  unlock(),                    // create/resume AudioContext on first gesture; safe to call often
  setMuted(bool), muted,       // master mute (music + sfx + crowd)
  cue(name, opts = {}),        // opts.delay seconds (schedule ahead), opts.dmg, opts.side, opts.level
  setCrowd(level 0..1),        // continuous crowd bed, louder/brighter as level rises
  setDanger(level 0..1),       // music thins: drop layers as danger rises, near 1 only a heartbeat pulse
  setScene('title'|'stake'|'fight'|'result'|'silent'),  // music arrangement per screen
}
```
Cue names: `uiMove, uiSelect, uiBack, stakeUp, stakeDown, accept, acceptSure, acceptsReset, seal, coins, bellStart, bellEnd, punch (opts.dmg 1..8), whiff, koThud, doubleKo, suddenDeath, crowdCheer (opts.level), crowdGasp, win, lose, verifyOk, verifyFail, closingWarn`. Must not touch `window`/`AudioContext` at import time; all failures silent.

## src/content.js contract
```js
export const RIVAL_LINES = { pip: Lines, nell: Lines, brann: Lines, sabine: Lines };
// Lines = { greet, terms, accept, sure, win, lose, walk, broke, doubled? } arrays of short strings (<= 70 chars), {you} / {stake} / {pot} placeholders allowed
export const DUEL_LINES = { left: { win, lose }, right: { win, lose } };
export const ANNOUNCER = { intro, firstBlood, zeros, nearDown, comeback, doubleKo, suddenDeath, ko, verified };
export const CROWD_SHOUTS = [ ... ];
export function line(list, n, vars = {}) // deterministic pick list[n % len] with placeholder fill
```

## Interface
Title (Play = `#start`, Two players, How to Play, Ladder), stake window (two columns, ± and accept per side, terms text, secret fields), fight HUD (names, hp numbers, pot, round, fingerprint, roll ticker), result card (Verify, Continue), verify screen (algorithm, seed, recomputed fingerprint, full roll log, replay result), ladder board, mute, preloader. `window.__omGame = { getState, getStats, sendAction, runSelfTests }`. Purse persists under `arcade.sand-circle.save`.

## Checks per part
- Rules: `node tests/fairness.mjs`.
- Harness: `node tests/fairness.mjs` exits 0 and prints the report.
- Render: headless Chromium screenshots of menu/fight/ko states from a local http server; no console errors.
- Audio: `node -e "import('./src/audio.js')"` succeeds with no globals touched; a headless Chromium page calling every cue reports no errors.
- Content: a `node -e` import prints line counts; every rival has every key.

## Milestone log
| Milestone | Part | Files | Result |
| --- | --- | --- | --- |
| M1 | Rules | `logic.js` | contract implemented; REFERENCE_SECRET_BASE 0x51560544; amendment (immediate rival re-stake) applied; later review fixes F1/F2/F5/F6 |
| M1 | Harness | `tests/*` | 20 000 fights A 50.15 %, sudden death 4.81 %, replay 20 000/20 000, routes ref/weak/idle as specified |
| M2 | Render | `src/render.js` | arena, identical fighters, splats, bars, KO/sudden death/result animations |
| M2 | Audio | `src/audio.js` | synthesized cues, crowd bed, 5-layer music thinning with danger |
| M2 | Content | `src/content.js` | rival/duel/announcer/crowd lines, all ≤ 70 chars |
| M2 | Interface | `index.html`, `style.css`, `client.js`, `src/ui.js`, `assets/icon.svg` | screens, input, loop, self-tests |
| M3 | Rules review | review report | 2 P0 + 5 P2; P0s and two P2s fixed |
| M4 | Recorded crowd audio | `assets-src/audio/*`, `src/audio.js`, `design/assets.csv` rows | 5 recorded samples with synthesized fallback |
