// The Sand Circle — fairness and contract harness (Node ESM, no dependencies).
//
// Proves the frozen contract in design/lanes.md against the real logic.js:
//   · sha256Hex() equals node:crypto for 1000 strings (empty, non-ASCII, emoji)
//   · 20 000 live duel fights (validated actions + server ticks) equal
//     replayFight(state.match.seed) and verifyMatch(state.match).ok === true
//   · identical fighters / simultaneous swings / hp >= 0 / coin invariants
//   · any stake change resets both accepts and returns to stage 1
//   · 300 random-policy solo sessions keep every purse/bankroll integer >= 0
//   · reference / weak / idle simulation routes end exactly as designed
//
// Writes tests/fairness-report.json (timestamp-free) and exits non-zero on any
// failure. Run from the game dir:  node tests/fairness.mjs

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const LOGIC_URL = new URL('../logic.js', import.meta.url);
const ROUTES_URL = new URL('./routes.json', import.meta.url);
const REPORT_URL = new URL('./fairness-report.json', import.meta.url);

const FIGHTS = 20000;
const RANDOM_SESSIONS = 300;
const RANDOM_SESSION_TICKS = 6000;
const TOLERANCE = 0.015;
const ROUTE_MAX_TICKS = 10000;
const FIGHT_MAX_TICKS = 20000;

let L = null;

const report = {
  ok: false,
  failures: [],
  sha256: { checked: 0, ok: false },
  fights: {
    n: 0,
    aWins: 0,
    bWins: 0,
    aWinRate: null,
    tolerance: TOLERANCE,
    sigma: Math.sqrt(0.25 / FIGHTS),
    fairnessOk: false,
    suddenDeathFights: 0,
    suddenDeathRate: null,
    suddenDeathRestarts: 0,
    meanRounds: null,
    maxRounds: 0,
    swings: 0,
    zeroSwings: 0,
    zeroShare: null,
    longestZeroRun: 0,
  },
  replay: { compared: 0, ok: false },
  verify: { ok: false },
  invariants: {
    identicalFighters: false,
    bothSwing: false,
    hpNonNegative: false,
    coinsIntegerNonNegative: false,
  },
  acceptReset: { stage1SideA: false, stage1SideB: false, stage2OneSide: false, ok: false },
  randomSessions: { sessions: RANDOM_SESSIONS, ticks: 0, matches: 0, finished: 0, ok: false },
  routes: { reference: { ok: false }, weak: { ok: false }, idle: { ok: false } },
};

// --------------------------------------------------------------------------
// small utilities
// --------------------------------------------------------------------------

function fail(message) {
  throw new Error(message);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomU32(rnd) {
  return Math.floor(rnd() * 4294967296) >>> 0;
}

// Same deterministic ctx.random for every run: matches must never depend on it,
// but keeping it reproducible makes any accidental use show up as a replay mismatch.
function makeCtx() {
  let seed = 0x12345678 >>> 0;
  return {
    tick: 0,
    now: 0,
    random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    },
  };
}

function stepTick(state, ctx) {
  ctx.tick += 1;
  ctx.now = (ctx.tick * 1000) / L.meta.tickRate;
  const next = L.applyAction(state, null, { type: 'tick' }, ctx);
  if (!next || typeof next !== 'object') fail('applyAction(state, null, {type:"tick"}) returned no state');
  return next;
}

function requireValid(state, action, ctx, where) {
  const valid = L.validateAction(state, 'player-1', action, ctx);
  if (valid !== true) {
    fail(
      `${where}: validateAction rejected ${JSON.stringify(action)} (returned ${JSON.stringify(valid)}) — ` +
        `design/lanes.md Actions table says it is valid in mode=${state.mode} phase=${state.phase} stage=${state.stage}`,
    );
  }
  const next = L.applyAction(state, 'player-1', action, ctx);
  if (!next || typeof next !== 'object') fail(`${where}: applyAction returned no state for ${JSON.stringify(action)}`);
  return next;
}

function tryAction(state, action, ctx) {
  const valid = L.validateAction(state, 'player-1', action, ctx);
  if (typeof valid !== 'boolean') {
    fail(`validateAction must return boolean (got ${typeof valid}) for ${JSON.stringify(action)} — runtime contract`);
  }
  if (!valid) return { state, applied: false };
  const next = L.applyAction(state, 'player-1', action, ctx);
  if (!next || typeof next !== 'object') fail(`applyAction returned no state for ${JSON.stringify(action)}`);
  return { state: next, applied: true };
}

// Structural comparison that reports the first difference (JSON key order is
// not part of the contract, so key sets are sorted).
function diff(a, b, path = '$') {
  if (Object.is(a, b)) return null;
  if (typeof a !== typeof b) return `${path}: type ${typeof a} vs ${typeof b}`;
  if (a === null || b === null) return `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return `${path}: array vs non-array`;
    if (a.length !== b.length) return `${path}.length: ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = diff(a[i], b[i], `${path}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.join('\u0000') !== kb.join('\u0000')) return `${path} keys: [${ka}] vs [${kb}]`;
    for (const k of ka) {
      const d = diff(a[k], b[k], `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return `${path}: ${String(a)} vs ${String(b)}`;
}

function maxEventId(state) {
  let max = 0;
  for (const e of state.events || []) if (Number.isInteger(e.id) && e.id > max) max = e.id;
  return max;
}

// --------------------------------------------------------------------------
// contract shape + coin/log invariants
// --------------------------------------------------------------------------

function checkExports() {
  const names = [
    'meta', 'config', 'setup', 'validateAction', 'applyAction', 'isGameOver', 'viewFor',
    'limitsFor', 'termsFor', 'sha256Hex', 'seedString', 'createRng', 'nextU32', 'fightRound',
    'replayFight', 'verifyMatch', 'pilot', 'referenceRoute', 'summarize',
  ];
  const missing = names.filter((n) => L[n] === undefined);
  if (missing.length) fail(`logic.js is missing contract exports: ${missing.join(', ')} — design/lanes.md "Required exports" / "Helper exports"`);
  const fns = names.filter((n) => n !== 'meta' && n !== 'config');
  for (const n of fns) if (typeof L[n] !== 'function') fail(`logic.js export ${n} must be a function (got ${typeof L[n]})`);

  const m = L.meta;
  if (!m || m.minPlayers !== 1 || m.maxPlayers !== 1 || m.tickRate !== 10 || m.serverTick !== true) {
    fail(`meta must be {minPlayers:1,maxPlayers:1,tickRate:10,serverTick:true}, got ${JSON.stringify(m)} — design/lanes.md logic.js contract`);
  }
  const c = L.config;
  if (!c || !c.fighter) fail('config.fighter is missing — design/lanes.md config block');
  for (const k of ['hp', 'accuracy', 'maxHit']) {
    if (typeof c.fighter[k] !== 'number' || !Number.isFinite(c.fighter[k])) fail(`config.fighter.${k} must be a number`);
  }
  for (const k of [
    'swingEveryTicks', 'introTicks', 'koTicks', 'suddenDeathIntroTicks', 'suddenDeathHp',
    'rivalThinkTicks', 'idleCloseTicks', 'closingWarnTicks', 'startPurse', 'duelPurse', 'minStake',
  ]) {
    if (!Number.isInteger(c[k]) || c[k] < 1) fail(`config.${k} must be a positive integer (got ${c[k]}) — design/lanes.md config block`);
  }
  if (!Array.isArray(c.ladder) || c.ladder.length !== 4) fail('config.ladder must list four rivals — design/lanes.md config block');
}

function checkCoins(state, where) {
  const sides = state.sides;
  if (!sides || !sides.a || !sides.b) fail(`${where}: state.sides.{a,b} missing — design/lanes.md State shape`);
  for (const side of ['a', 'b']) {
    const seat = sides[side];
    if (!Number.isInteger(seat.purse) || seat.purse < 0) {
      fail(`${where}: sides.${side}.purse must be an integer >= 0 (got ${seat.purse}) — hard invariant 4 (coins never negative)`);
    }
    if (!Number.isInteger(seat.stake) || seat.stake < 0) {
      fail(`${where}: sides.${side}.stake must be an integer >= 0 (got ${seat.stake}) — hard invariant 4`);
    }
  }
  if (state.match) {
    const stakes = state.match.stakes;
    if (!stakes || !Number.isInteger(stakes.a) || stakes.a < 0 || !Number.isInteger(stakes.b) || stakes.b < 0) {
      fail(`${where}: match.stakes.a/b must be integers >= 0 (got ${JSON.stringify(stakes)}) — hard invariant 4`);
    }
    if (!Number.isInteger(state.match.pot) || state.match.pot < 0) {
      fail(`${where}: match.pot must be an integer >= 0 (got ${state.match.pot}) — hard invariant 4`);
    }
  }
}

function checkIdenticalFighters(match, where) {
  if (!match || !match.stats) fail(`${where}: match.stats missing`);
  const da = diff(match.stats.a, L.config.fighter);
  if (da) fail(`${where}: match.stats.a differs from config.fighter at ${da} — hard invariant 1 (identical fighters)`);
  const db = diff(match.stats.b, L.config.fighter);
  if (db) fail(`${where}: match.stats.b differs from config.fighter at ${db} — hard invariant 1 (identical fighters)`);
}

function checkLog(log, where) {
  if (!Array.isArray(log)) fail(`${where}: match.log must be an array`);
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (!e || typeof e !== 'object') fail(`${where}: log[${i}] is not an object`);
    if (!Number.isInteger(e.r) || e.r < 1) fail(`${where}: log[${i}].r must be an integer >= 1 (got ${e.r})`);
    if (!Number.isInteger(e.sd) || e.sd < 0) fail(`${where}: log[${i}].sd must be an integer >= 0 (got ${e.sd})`);
    for (const side of ['a', 'b']) {
      const s = e[side];
      if (!s || typeof s !== 'object') {
        fail(`${where}: log[${i}] has no ${side} swing — hard invariant 2 (both fighters swing simultaneously)`);
      }
      if (!Array.isArray(s.u) || s.u.length !== 2) fail(`${where}: log[${i}].${side}.u must be [uAcc, uDmg]`);
      for (let j = 0; j < 2; j++) {
        const u = s.u[j];
        if (!Number.isInteger(u) || u < 0 || u > 0xffffffff) {
          fail(`${where}: log[${i}].${side}.u[${j}] must be a uint32 PRNG output (got ${u})`);
        }
      }
      if (!Number.isInteger(s.dmg) || s.dmg < 0 || s.dmg > L.config.fighter.maxHit) {
        fail(`${where}: log[${i}].${side}.dmg must be an integer 0..${L.config.fighter.maxHit} (got ${s.dmg})`);
      }
    }
    for (const hpKey of ['hpA', 'hpB']) {
      if (!Number.isInteger(e[hpKey]) || e[hpKey] < 0) {
        fail(`${where}: log[${i}].${hpKey} must be an integer >= 0 (got ${e[hpKey]}) — hard invariant 3 (hp never negative)`);
      }
    }
  }
}

// --------------------------------------------------------------------------
// 1. SHA-256 against node:crypto
// --------------------------------------------------------------------------

function checkSha256() {
  const rnd = mulberry32(0xc0ffee);
  const charSets = [
    [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'],
    [...'éàçüñßøåæœ'],
    [...'中文测试汉字美术'],
    [...'かなカナ한글'],
    [...'Приветмир'],
    [...'مرحبا'],
    [...' \t\n"\\\u0000\u0301\u200d'],
  ];
  const emoji = ['😀', '🎲', '🥊', '🔥', '🧂', '🏛️', '👊', '🪙'];
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const checked = 1000;
  for (let i = 0; i < checked; i++) {
    let s;
    if (i === 0) {
      s = '';
    } else if (i === 1) {
      s = 'sand-circle/v1:1:0:0';
    } else if (i === 2) {
      s = 'Sand Circle 🥊 — 盐圈 · 砂の輪 · مرحبا';
    } else {
      const len = 1 + Math.floor(rnd() * 40);
      const parts = [];
      for (let j = 0; j < len; j++) {
        if (rnd() < 0.1) parts.push(pick(emoji));
        else parts.push(pick(pick(charSets)));
      }
      s = parts.join('');
    }
    const want = createHash('sha256').update(s, 'utf8').digest('hex');
    const got = L.sha256Hex(s);
    if (got !== want) {
      fail(`sha256Hex mismatch for ${JSON.stringify(s)}: got ${JSON.stringify(got)} want ${JSON.stringify(want)} — design/lanes.md Helper exports`);
    }
    if (!/^[0-9a-f]{64}$/.test(got)) fail(`sha256Hex must return 64 lowercase hex chars, got ${JSON.stringify(got)}`);
  }
  report.sha256 = { checked, ok: true };
}

// --------------------------------------------------------------------------
// 2. 20 000 live duel fights vs replay
// --------------------------------------------------------------------------

function runLiveFight(index, rnd) {
  const ctx = makeCtx();
  let state = L.setup(ctx, ['player-1']);
  const where = `fight ${index + 1}`;

  state = requireValid(
    state,
    { type: 'newSession', mode: 'duel', purse: L.config.duelPurse, purseB: L.config.duelPurse },
    ctx,
    `${where} newSession`,
  );
  if (state.mode !== 'duel') fail(`${where}: newSession mode 'duel' left mode=${state.mode} — design/lanes.md Actions`);
  if (state.phase !== 'stake') fail(`${where}: new duel session must start in phase 'stake' (got ${state.phase})`);
  checkCoins(state, `${where} after newSession`);

  const stake = L.config.minStake;
  state = requireValid(state, { type: 'stake', side: 'a', amount: stake }, ctx, `${where} stake a`);
  state = requireValid(state, { type: 'stake', side: 'b', amount: stake }, ctx, `${where} stake b`);
  checkCoins(state, `${where} after stakes`);

  state = requireValid(state, { type: 'accept', side: 'a' }, ctx, `${where} accept a (1)`);
  state = requireValid(state, { type: 'accept', side: 'b' }, ctx, `${where} accept b (1)`);
  checkCoins(state, `${where} after first accepts`);
  if (state.stage !== 2) fail(`${where}: both first accepts must move stage to 2 (got ${state.stage}) — design/lanes.md Actions`);
  state = requireValid(state, { type: 'accept', side: 'a' }, ctx, `${where} accept a (2)`);
  state = requireValid(state, { type: 'accept', side: 'b' }, ctx, `${where} accept b (2)`);
  checkCoins(state, `${where} after second accepts`);
  if (state.phase !== 'commit') fail(`${where}: both second accepts must enter phase 'commit' (got ${state.phase}) — design/lanes.md Actions`);

  const secretA = randomU32(rnd);
  const secretB = randomU32(rnd);
  state = requireValid(state, { type: 'secret', side: 'a', value: secretA }, ctx, `${where} secret a`);
  state = requireValid(state, { type: 'secret', side: 'b', value: secretB }, ctx, `${where} secret b`);
  checkCoins(state, `${where} after escrow`);
  if (state.phase !== 'intro') fail(`${where}: both secrets must enter phase 'intro' (got ${state.phase}) — design/lanes.md Actions`);

  const m0 = state.match;
  if (!m0) fail(`${where}: match is null after both secrets — design/lanes.md State shape`);
  checkIdenticalFighters(m0, where);
  if (!Number.isInteger(m0.no) || m0.no < 1) fail(`${where}: match.no must be an integer >= 1 (got ${m0.no})`);
  const expectedSeed = L.seedString(m0.no, secretA, secretB);
  if (m0.seed !== expectedSeed) {
    fail(`${where}: match.seed must be seedString(no, secretA, secretB) = ${JSON.stringify(expectedSeed)}, got ${JSON.stringify(m0.seed)} — design/lanes.md Helper exports`);
  }
  const expectedFingerprint = L.sha256Hex(expectedSeed);
  if (m0.fingerprint !== expectedFingerprint) {
    fail(`${where}: match.fingerprint must be sha256Hex(seed) = ${expectedFingerprint}, got ${JSON.stringify(m0.fingerprint)} — design/lanes.md State shape`);
  }
  if (!Array.isArray(m0.rng) || m0.rng.length !== 4 || m0.rng.some((v) => !Number.isInteger(v) || v < 0 || v > 0xffffffff)) {
    fail(`${where}: match.rng must be four uint32 words (got ${JSON.stringify(m0.rng)})`);
  }
  const stakesDiff = diff(m0.stakes, { a: stake, b: stake });
  if (stakesDiff) fail(`${where}: match.stakes must be {a:${stake},b:${stake}} at commit (differs at ${stakesDiff})`);
  if (m0.pot !== stake * 2) fail(`${where}: match.pot must equal the escrowed stakes (${stake * 2}), got ${m0.pot}`);

  let ticks = 0;
  while (state.phase !== 'result') {
    if (state.phase === 'won' || state.phase === 'busted' || state.phase === 'closed' || state.phase === 'over') {
      fail(`${where}: duel fight left the fight before 'result' (phase ${state.phase})`);
    }
    state = stepTick(state, ctx);
    ticks++;
    checkCoins(state, `${where} tick ${ticks}`);
    const m = state.match;
    if (!m) fail(`${where}: match disappeared during the fight`);
    if (!m.hp || !Number.isInteger(m.hp.a) || m.hp.a < 0 || !Number.isInteger(m.hp.b) || m.hp.b < 0) {
      fail(`${where}: match.hp.a/b must be integers >= 0 during the fight (got ${JSON.stringify(m.hp)}) — hard invariant 3`);
    }
    if (ticks > FIGHT_MAX_TICKS) fail(`${where}: did not reach phase 'result' within ${FIGHT_MAX_TICKS} ticks`);
  }

  const m = state.match;
  if (!m) fail(`${where}: match is null in phase 'result'`);
  if (m.done !== true) fail(`${where}: match.done must be true at 'result' (got ${m.done})`);
  if (m.revealed !== true) fail(`${where}: match.revealed must be true at 'result' (got ${m.revealed})`);
  if (m.winner !== 'a' && m.winner !== 'b') fail(`${where}: match.winner must be 'a' or 'b' at 'result' (got ${m.winner})`);
  if (!Number.isInteger(m.round) || m.round < 1) fail(`${where}: match.round must be an integer >= 1 (got ${m.round})`);
  if (!Number.isInteger(m.suddenDeaths) || m.suddenDeaths < 0) fail(`${where}: match.suddenDeaths must be an integer >= 0 (got ${m.suddenDeaths})`);

  checkIdenticalFighters(m, where);
  checkLog(m.log, where);
  checkCoins(state, `${where} result`);

  const replay = L.replayFight(m.seed);
  if (!replay || typeof replay !== 'object') fail(`${where}: replayFight(seed) returned nothing`);
  const logDiff = diff(m.log, replay.log);
  if (logDiff) {
    fail(`${where}: live match.log differs from replayFight(seed).log at ${logDiff} — hard invariant 5 (replay equals original); seed=${m.seed}`);
  }
  if (m.winner !== replay.winner) fail(`${where}: live winner ${m.winner} != replay winner ${replay.winner} (seed ${m.seed}) — hard invariant 5`);
  if (m.fingerprint !== replay.fingerprint) fail(`${where}: live fingerprint ${m.fingerprint} != replay fingerprint ${replay.fingerprint}`);
  if (m.round !== replay.rounds) fail(`${where}: live rounds ${m.round} != replay rounds ${replay.rounds}`);
  if (m.suddenDeaths !== replay.suddenDeaths) fail(`${where}: live suddenDeaths ${m.suddenDeaths} != replay suddenDeaths ${replay.suddenDeaths}`);

  const verify = L.verifyMatch(m);
  if (!verify || verify.ok !== true) {
    fail(
      `${where}: verifyMatch(match).ok must be true (got ${JSON.stringify(verify && { ok: verify.ok, fingerprintOk: verify.fingerprintOk, logOk: verify.logOk, winnerOk: verify.winnerOk })}) — design/lanes.md Helper exports`,
    );
  }
  if (verify.fingerprintOk === false || verify.logOk === false || verify.winnerOk === false) {
    fail(`${where}: verifyMatch(match) reported a failed sub-check ${JSON.stringify({ fingerprintOk: verify.fingerprintOk, logOk: verify.logOk, winnerOk: verify.winnerOk })}`);
  }

  return m;
}

function checkFights() {
  const rnd = mulberry32(0x5eed1234);
  const counts = {
    a: 0,
    b: 0,
    sdFights: 0,
    sdRestarts: 0,
    roundsSum: 0,
    maxRounds: 0,
    swings: 0,
    zeroSwings: 0,
    longestZeroRun: 0,
  };
  for (let i = 0; i < FIGHTS; i++) {
    const m = runLiveFight(i, rnd);
    if (m.winner === 'a') counts.a++;
    else counts.b++;
    if (m.suddenDeaths > 0) counts.sdFights++;
    counts.sdRestarts += m.suddenDeaths;
    counts.roundsSum += m.round;
    if (m.round > counts.maxRounds) counts.maxRounds = m.round;

    // Walk the fight's swings in log order (A then B each round) and keep the
    // longest streak of zero-damage swings across both fighters.
    let run = 0;
    for (const e of m.log) {
      for (const side of ['a', 'b']) {
        counts.swings++;
        if (e[side].dmg === 0) {
          counts.zeroSwings++;
          run++;
          if (run > counts.longestZeroRun) counts.longestZeroRun = run;
        } else {
          run = 0;
        }
      }
    }
    report.replay.compared++;
  }

  if (counts.a + counts.b !== FIGHTS) fail(`winners accounted ${counts.a + counts.b}/${FIGHTS}`);
  const aWinRate = counts.a / FIGHTS;
  const delta = Math.abs(aWinRate - 0.5);
  const fairnessOk = delta <= TOLERANCE + 1e-12;
  report.fights = {
    n: FIGHTS,
    aWins: counts.a,
    bWins: counts.b,
    aWinRate,
    tolerance: TOLERANCE,
    sigma: Math.sqrt(0.25 / FIGHTS),
    fairnessOk,
    suddenDeathFights: counts.sdFights,
    suddenDeathRate: counts.sdFights / FIGHTS,
    suddenDeathRestarts: counts.sdRestarts,
    meanRounds: counts.roundsSum / FIGHTS,
    maxRounds: counts.maxRounds,
    swings: counts.swings,
    zeroSwings: counts.zeroSwings,
    zeroShare: counts.swings ? counts.zeroSwings / counts.swings : 0,
    longestZeroRun: counts.longestZeroRun,
  };
  report.replay.ok = true;
  report.verify.ok = true;
  report.invariants = {
    identicalFighters: true,
    bothSwing: true,
    hpNonNegative: true,
    coinsIntegerNonNegative: true,
  };
  if (!fairnessOk) {
    report.failures.push(
      `A win rate ${(aWinRate * 100).toFixed(3)}% is outside 50% ± ${(TOLERANCE * 100).toFixed(1)}pp after ${FIGHTS} fights — design/lanes.md M1 fairness gate`,
    );
  }
}

// --------------------------------------------------------------------------
// 3. accepts reset on a stake change
// --------------------------------------------------------------------------

function freshDuel(ctx) {
  let s = L.setup(ctx, ['player-1']);
  s = requireValid(s, { type: 'newSession', mode: 'duel', purse: L.config.duelPurse, purseB: L.config.duelPurse }, ctx, 'accept-reset newSession');
  s = requireValid(s, { type: 'stake', side: 'a', amount: L.config.minStake }, ctx, 'accept-reset stake a');
  s = requireValid(s, { type: 'stake', side: 'b', amount: L.config.minStake }, ctx, 'accept-reset stake b');
  return s;
}

function assertAcceptsReset(state, lastEventId, label) {
  if (state.stage !== 1) fail(`accept reset ${label}: stage must be 1 after a stake change (got ${state.stage}) — hard invariant 3 (accepts reset on stake change)`);
  if (state.sides.a.accept !== 0 || state.sides.b.accept !== 0) {
    fail(`accept reset ${label}: both accepts must be 0 (got a=${state.sides.a.accept}, b=${state.sides.b.accept}) — hard invariant 3`);
  }
  const emitted = (state.events || []).some((e) => Number.isInteger(e.id) && e.id > lastEventId && e.kind === 'acceptsReset');
  if (!emitted) fail(`accept reset ${label}: expected an 'acceptsReset' event — design/lanes.md Actions (stake)`);
}

function checkAcceptReset() {
  const out = { stage1SideA: false, stage1SideB: false, stage2OneSide: false, ok: false };

  {
    const ctx = makeCtx();
    let s = freshDuel(ctx);
    s = requireValid(s, { type: 'accept', side: 'a' }, ctx, 'accept-reset stage1 a1');
    s = requireValid(s, { type: 'accept', side: 'b' }, ctx, 'accept-reset stage1 b1');
    if (s.stage !== 2) fail(`accept reset stage1: both first accepts must reach stage 2 (got ${s.stage})`);
    const lastId = maxEventId(s);
    s = requireValid(s, { type: 'stake', side: 'a', amount: L.config.minStake + 1 }, ctx, 'accept-reset stage1 change a');
    assertAcceptsReset(s, lastId, 'stage 1 / side A change');
    out.stage1SideA = true;
  }

  {
    const ctx = makeCtx();
    let s = freshDuel(ctx);
    s = requireValid(s, { type: 'accept', side: 'a' }, ctx, 'accept-reset stage1 a2');
    s = requireValid(s, { type: 'accept', side: 'b' }, ctx, 'accept-reset stage1 b2');
    if (s.stage !== 2) fail(`accept reset stage1 side B: both first accepts must reach stage 2 (got ${s.stage})`);
    const lastId = maxEventId(s);
    s = requireValid(s, { type: 'stake', side: 'b', amount: L.config.minStake + 1 }, ctx, 'accept-reset stage1 change b');
    assertAcceptsReset(s, lastId, 'stage 1 / side B change');
    out.stage1SideB = true;
  }

  {
    // Both second accepts would already be phase 'commit', so only one side can
    // be at level 2 while still in the stake window.
    const ctx = makeCtx();
    let s = freshDuel(ctx);
    s = requireValid(s, { type: 'accept', side: 'a' }, ctx, 'accept-reset stage2 a1');
    s = requireValid(s, { type: 'accept', side: 'b' }, ctx, 'accept-reset stage2 b1');
    s = requireValid(s, { type: 'accept', side: 'a' }, ctx, 'accept-reset stage2 a2');
    if (s.stage !== 2 || s.sides.a.accept !== 2) {
      fail(`accept reset stage2: one side's second accept must leave stage=${2} and accept=2 (got stage=${s.stage}, a=${s.sides.a.accept})`);
    }
    const lastId = maxEventId(s);
    s = requireValid(s, { type: 'stake', side: 'b', amount: L.config.minStake + 2 }, ctx, 'accept-reset stage2 change b');
    assertAcceptsReset(s, lastId, 'stage 2 / side B change');
    out.stage2OneSide = true;
  }

  out.ok = out.stage1SideA && out.stage1SideB && out.stage2OneSide;
  return out;
}

// --------------------------------------------------------------------------
// 4. random solo policy: coins never negative
// --------------------------------------------------------------------------

function checkRandomSessions() {
  const rnd = mulberry32(0xbadf00d);
  let ticks = 0;
  let matches = 0;
  let finished = 0;
  for (let s = 0; s < RANDOM_SESSIONS; s++) {
    const ctx = makeCtx();
    let state = L.setup(ctx, ['player-1']);
    const purse = 1 + Math.floor(rnd() * 200);
    const rung = Math.floor(rnd() * 4);
    state = requireValid(state, { type: 'newSession', mode: 'solo', purse, rung }, ctx, `random session ${s + 1} newSession`);
    checkCoins(state, `random session ${s + 1} start`);
    let lastResultNo = null;

    for (let t = 0; t < RANDOM_SESSION_TICKS; t++) {
      state = stepTick(state, ctx);
      ticks++;
      checkCoins(state, `random session ${s + 1} tick ${t + 1}`);

      if (state.phase === 'result' && state.match && state.match.done && state.match.no !== lastResultNo) {
        matches++;
        lastResultNo = state.match.no;
      }
      if (state.phase === 'won' || state.phase === 'busted' || state.phase === 'closed' || state.phase === 'over') {
        finished++;
        break;
      }

      if (state.phase === 'stake') {
        const roll = rnd();
        if (roll < 0.6) {
          if (state.sides.a.accept < state.stage) {
            const terms = L.termsFor(state);
            if (terms && terms.ok === true) {
              const res = tryAction(state, { type: 'accept', side: 'a' }, ctx);
              if (res.applied) {
                state = res.state;
                checkCoins(state, `random session ${s + 1} accept`);
              }
            }
          }
        } else if (roll < 0.9) {
          const lim = L.limitsFor(state, 'a');
          if (lim && Number.isInteger(lim.min) && Number.isInteger(lim.max) && lim.max >= lim.min) {
            const amount = lim.min + Math.floor(rnd() * (lim.max - lim.min + 1));
            const res = tryAction(state, { type: 'stake', side: 'a', amount }, ctx);
            if (res.applied) {
              state = res.state;
              checkCoins(state, `random session ${s + 1} stake`);
            }
          }
        }
      } else if (state.phase === 'commit') {
        for (const side of ['a', 'b']) {
          if (state.sides[side].secret == null) {
            const res = tryAction(state, { type: 'secret', side, value: randomU32(rnd) }, ctx);
            if (res.applied) {
              state = res.state;
              checkCoins(state, `random session ${s + 1} secret`);
            }
          }
        }
      } else if (state.phase === 'result') {
        if (rnd() < 0.4) {
          const res = tryAction(state, { type: 'continue' }, ctx);
          if (res.applied) {
            state = res.state;
            checkCoins(state, `random session ${s + 1} continue`);
          }
        }
      }
    }
  }
  if (matches === 0) fail('random solo policy completed no matches — the harness is not exercising payouts; check limitsFor/termsFor/accept handling');
  report.randomSessions = { sessions: RANDOM_SESSIONS, ticks, matches, finished, ok: true };
}

// --------------------------------------------------------------------------
// 5. simulation routes (exact openmotion simulate order)
// --------------------------------------------------------------------------

function validateSteps(steps, label) {
  if (!Array.isArray(steps)) fail(`${label} route must be an array of {fromTick,toTick,action}`);
  if (steps.length > 1000) fail(`${label} route has ${steps.length} steps; simulate allows at most 1000`);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!step || typeof step !== 'object') fail(`${label} route[${i}] is not an object`);
    if (!Number.isInteger(step.fromTick) || !Number.isInteger(step.toTick)) fail(`${label} route[${i}] needs integer fromTick/toTick`);
    if (step.fromTick < 1 || step.toTick < step.fromTick || step.toTick > ROUTE_MAX_TICKS) {
      fail(`${label} route[${i}] ticks must be 1 <= fromTick <= toTick <= ${ROUTE_MAX_TICKS} (got ${step.fromTick}..${step.toTick})`);
    }
    if (!step.action || typeof step.action !== 'object') fail(`${label} route[${i}] needs an action object`);
  }
}

function runSimRoute(steps) {
  const ctx = makeCtx();
  let state = L.setup(ctx, ['player-1']);
  const results = [];
  let lastResultKey = null;
  let over = null;
  let overTick = null;
  let invalidSteps = 0;

  for (let tick = 1; tick <= ROUTE_MAX_TICKS; tick++) {
    state = stepTick(state, ctx);
    if (state.phase === 'result' && state.match && state.match.done) {
      const key = `${state.match.no}:${state.match.winner}:${state.match.pot}`;
      if (key !== lastResultKey) {
        results.push({
          no: state.match.no,
          winner: state.match.winner,
          pot: state.match.pot,
          rounds: state.match.round,
          suddenDeaths: state.match.suddenDeaths,
        });
        lastResultKey = key;
      }
    }
    for (const step of steps) {
      if (tick >= step.fromTick && tick <= step.toTick) {
        const valid = L.validateAction(state, 'player-1', step.action, ctx);
        if (typeof valid !== 'boolean') fail(`validateAction must return boolean for route step ${JSON.stringify(step)}`);
        if (valid) {
          const next = L.applyAction(state, 'player-1', step.action, ctx);
          if (!next || typeof next !== 'object') fail(`applyAction returned no state for route step ${JSON.stringify(step)}`);
          state = next;
        } else {
          invalidSteps++;
        }
      }
    }
    const o = L.isGameOver(state, ctx);
    if (!o || typeof o.over !== 'boolean' || (o.winners !== undefined && !Array.isArray(o.winners))) {
      fail(`isGameOver returned an invalid shape: ${JSON.stringify(o)}`);
    }
    if (o.over) {
      over = o;
      overTick = tick;
      break;
    }
  }
  return { state, over, overTick, results, invalidSteps };
}

function readWeakSteps() {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(ROUTES_URL, 'utf8'));
  } catch (error) {
    fail(`tests/routes.json is missing or unreadable (${error.message}); run node tests/routes.mjs first`);
  }
  if (!parsed || !Array.isArray(parsed.weak)) fail('tests/routes.json must be { "weak": [ {fromTick,toTick,action}, ... ] }');
  validateSteps(parsed.weak, 'weak');
  return parsed.weak;
}

function checkRoutes() {
  let refSteps = [];
  try {
    refSteps = L.referenceRoute(0);
    validateSteps(refSteps, 'reference');
    const ref = runSimRoute(refSteps);
    const winnersMatch = ref.over ? diff(ref.over.winners, ['player-1']) === null : false;
    const ok = !!(ref.over && ref.state.phase === 'won' && ref.state.result === 'win' && winnersMatch);
    report.routes.reference = {
      steps: refSteps.length,
      ticks: ref.overTick,
      phase: ref.state.phase,
      result: ref.state.result,
      winners: ref.over ? ref.over.winners : null,
      invalidSteps: ref.invalidSteps,
      ok,
    };
    if (!ok) {
      report.failures.push(
        `referenceRoute(0): expected isGameOver over with phase 'won' and winners ['player-1'] within ${ROUTE_MAX_TICKS} ticks; ` +
          `got over=${!!ref.over} phase=${ref.state.phase} result=${ref.state.result} winners=${JSON.stringify(ref.over ? ref.over.winners : null)} at tick ${ref.overTick ?? '>10000'} — design/lanes.md Simulation routes`,
      );
    }
  } catch (error) {
    report.routes.reference = { ok: false, error: error.message };
    report.failures.push(`referenceRoute(0): ${error.message}`);
  }

  try {
    const weakSteps = readWeakSteps();
    const weak = runSimRoute(weakSteps);
    const stakedLoss = weak.results.some((r) => r.winner === 'b' && Number.isInteger(r.pot) && r.pot >= 1);
    const winnersMatch = weak.over ? diff(weak.over.winners, []) === null : false;
    const purse = weak.state.sides.a.purse;
    const ok = !!(
      weak.over &&
      weak.state.phase === 'closed' &&
      weak.state.result === 'loss' &&
      winnersMatch &&
      purse < L.config.startPurse &&
      stakedLoss
    );
    report.routes.weak = {
      steps: weakSteps.length,
      ticks: weak.overTick,
      phase: weak.state.phase,
      result: weak.state.result,
      winners: weak.over ? weak.over.winners : null,
      purse,
      startPurse: L.config.startPurse,
      matches: weak.results.length,
      losses: weak.results.filter((r) => r.winner === 'b').length,
      stakedLoss,
      invalidSteps: weak.invalidSteps,
      ok,
    };
    if (!ok) {
      report.failures.push(
        `tests/routes.json weak: expected isGameOver over with phase 'closed', winners [], result 'loss', ` +
          `purse < ${L.config.startPurse} after at least one staked match lost; got over=${!!weak.over} phase=${weak.state.phase} ` +
          `result=${weak.state.result} winners=${JSON.stringify(weak.over ? weak.over.winners : null)} purse=${purse} ` +
          `matches=${weak.results.length} stakedLoss=${stakedLoss} at tick ${weak.overTick ?? '>10000'} — design/lanes.md Simulation routes`,
      );
    }
  } catch (error) {
    report.routes.weak = { ok: false, error: error.message };
    report.failures.push(`weak route: ${error.message}`);
  }

  try {
    const idle = runSimRoute([]);
    const winnersMatch = idle.over ? diff(idle.over.winners, []) === null : false;
    const ok = !!(
      idle.over &&
      idle.state.phase === 'closed' &&
      idle.state.result === 'loss' &&
      winnersMatch &&
      idle.overTick !== null &&
      idle.overTick < 2500
    );
    report.routes.idle = {
      steps: 0,
      ticks: idle.overTick,
      phase: idle.state.phase,
      result: idle.state.result,
      winners: idle.over ? idle.over.winners : null,
      ok,
    };
    if (!ok) {
      report.failures.push(
        `idle route (no actions): expected isGameOver over with phase 'closed' before tick 2500; ` +
          `got over=${!!idle.over} phase=${idle.state.phase} result=${idle.state.result} at tick ${idle.overTick ?? '>10000'} — design/lanes.md Simulation routes`,
      );
    }
  } catch (error) {
    report.routes.idle = { ok: false, error: error.message };
    report.failures.push(`idle route: ${error.message}`);
  }
}

// --------------------------------------------------------------------------
// report + summary
// --------------------------------------------------------------------------

function computeOverallOk() {
  const inv = report.invariants;
  const routes = report.routes;
  return !!(
    report.failures.length === 0 &&
    report.sha256.ok &&
    report.fights.fairnessOk &&
    report.replay.ok &&
    report.verify.ok &&
    inv.identicalFighters &&
    inv.bothSwing &&
    inv.hpNonNegative &&
    inv.coinsIntegerNonNegative &&
    report.acceptReset.ok &&
    report.randomSessions.ok &&
    routes.reference.ok &&
    routes.weak.ok &&
    routes.idle.ok
  );
}

async function main() {
  L = await import(LOGIC_URL.href);
  checkExports();
  checkSha256();
  checkFights();

  try {
    report.acceptReset = checkAcceptReset();
  } catch (error) {
    report.failures.push(`accept reset: ${error.message}`);
  }

  try {
    checkRandomSessions();
  } catch (error) {
    report.failures.push(`random solo sessions: ${error.message}`);
  }

  checkRoutes();
}

const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(2)}%`);
const pp = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(2)}pp`);
const flag = (b) => (b ? 'ok' : 'FAIL');

function printSummary(r) {
  const f = r.fights;
  console.log(`SHA-256 cross-check: ${r.sha256.checked} strings vs node:crypto — ${flag(r.sha256.ok)}`);
  if (f.n) {
    console.log(
      `Fights: ${f.n} · A ${f.aWins} (${pct(f.aWinRate)}) · B ${f.bWins} · ` +
        `|A−50%| ${pp(Math.abs(f.aWinRate - 0.5))} ≤ ${pp(f.tolerance)} (σ ${pp(f.sigma)}) — ${flag(f.fairnessOk)}`,
    );
    console.log(
      `Sudden death: ${f.suddenDeathFights} fights (${pct(f.suddenDeathRate)}), ${f.suddenDeathRestarts} restarts · ` +
        `rounds mean ${f.meanRounds == null ? 'n/a' : f.meanRounds.toFixed(2)} max ${f.maxRounds}`,
    );
    console.log(`Zero swings: ${f.zeroSwings}/${f.swings} (${pct(f.zeroShare)}), longest run ${f.longestZeroRun}`);
  }
  console.log(`Replay: ${r.replay.compared}/${f.n || '?'} live fights equal replayFight — ${flag(r.replay.ok)} · verifyMatch ${flag(r.verify.ok)}`);
  const inv = r.invariants;
  console.log(
    `Invariants: identical fighters ${flag(inv.identicalFighters)} · both swing ${flag(inv.bothSwing)} · ` +
      `hp ≥ 0 ${flag(inv.hpNonNegative)} · coins integer ≥ 0 ${flag(inv.coinsIntegerNonNegative)}`,
  );
  const ar = r.acceptReset;
  console.log(
    `Accept reset: stage-1 A ${flag(ar.stage1SideA)} · stage-1 B ${flag(ar.stage1SideB)} · ` +
      `stage-2 ${flag(ar.stage2OneSide)} — ${flag(ar.ok)}`,
  );
  const rs = r.randomSessions;
  console.log(`Random solo sessions: ${rs.sessions} sessions, ${rs.ticks} ticks, ${rs.matches} matches — ${flag(rs.ok)}`);
  for (const name of ['reference', 'weak', 'idle']) {
    const q = r.routes[name];
    if (!q) continue;
    const bits = [`Route ${name}: ${flag(q.ok)}`];
    if (q.phase) bits.push(`phase ${q.phase}`);
    if (q.ticks != null) bits.push(`tick ${q.ticks}`);
    if (q.purse !== undefined) bits.push(`purse ${q.purse}/${q.startPurse}`);
    if (q.steps !== undefined) bits.push(`${q.steps} steps`);
    if (q.matches !== undefined) bits.push(`${q.matches} matches`);
    console.log(bits.join(' · '));
  }
  if (r.ok) {
    console.log('PASS');
  } else {
    console.log('FAIL');
    for (const message of r.failures.slice(0, 8)) console.error(`  - ${message}`);
    if (r.failures.length > 8) console.error(`  … ${r.failures.length - 8} more failure(s) in fairness-report.json`);
  }
}

try {
  await main();
  report.ok = computeOverallOk();
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
}

writeFileSync(REPORT_URL, `${JSON.stringify(report, null, 2)}\n`);
printSummary(report);
process.exitCode = report.ok ? 0 : 1;
