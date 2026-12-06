// Builds the "weak" simulation route for The Sand Circle.
//
// Degraded pilot: stake 10 against Pip, accept twice, seal fixed-scheme
// secrets, continue; it plays exactly three matches and then stops acting, so
// the staking window goes idle and the circle closes ('closed', result 'loss')
// with a purse below the 100-coin start.
//
// The fights are pure chance: both fighters share one stat block and the dice
// come only from the committed seed. The fixed secret constant below is chosen
// by scanning candidates and keeping the first whose three recorded fights lose
// at least two; that is a recorded history, not skill, and proves nothing about
// fairness (tests/fairness.mjs proves that separately).
//
// Emits tests/routes.json: { "weak": [ {fromTick,toTick,action}, ... ] }.
// Run from the game dir:  node tests/routes.mjs

import { writeFileSync } from 'node:fs';

const LOGIC_URL = new URL('../logic.js', import.meta.url);
const OUT_URL = new URL('./routes.json', import.meta.url);

const MATCHES = 3;
const STAKE = 10;
const MAX_CANDIDATES = 4096;
const MAX_BUILD_TICKS = 20000;
const REPORT_MAX_TICKS = 10000;

let L = null;

function fail(message) {
  throw new Error(message);
}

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

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.join('\u0000') !== kb.join('\u0000')) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

// Fixed secret scheme. The scan varies `base`; match number keeps the three
// matches distinct. Values are uint32, as the secret action requires.
function secretFor(base, matchNo, side) {
  if (side === 'a') return (base + Math.imul(matchNo, 0x9e3779b9)) >>> 0;
  return (base ^ Math.imul(matchNo, 0x85ebca6b)) >>> 0;
}

function actionsFor(state, matchNo, base) {
  if (state.phase === 'stake') {
    if (state.sides.a.stake !== STAKE) return [{ type: 'stake', side: 'a', amount: STAKE }];
    if (state.sides.a.accept < state.stage) {
      const terms = L.termsFor(state);
      if (terms && terms.ok === true) return [{ type: 'accept', side: 'a' }];
    }
    return [];
  }
  if (state.phase === 'commit') {
    const actions = [];
    if (state.sides.a.secret == null) actions.push({ type: 'secret', side: 'a', value: secretFor(base, matchNo, 'a') });
    if (state.sides.b.secret == null) actions.push({ type: 'secret', side: 'b', value: secretFor(base, matchNo, 'b') });
    return actions;
  }
  if (state.phase === 'result') return [{ type: 'continue' }];
  return [];
}

function collectResult(state, results, lastNo) {
  if (state.phase === 'result' && state.match && state.match.done && state.match.no !== lastNo) {
    results.push({
      no: state.match.no,
      winner: state.match.winner,
      pot: state.match.pot,
      rounds: state.match.round,
      suddenDeaths: state.match.suddenDeaths,
    });
    return state.match.no;
  }
  return lastNo;
}

// Plays the degraded pilot with a candidate base. With capture=true every
// applied action is recorded at the tick where it was validated and applied.
function runCandidate(base, capture) {
  const ctx = makeCtx();
  let state = L.setup(ctx, ['player-1']);
  const raw = [];
  const results = [];
  let lastNo = null;
  let finalPhase = state.phase;

  for (let tick = 1; tick <= MAX_BUILD_TICKS; tick++) {
    state = stepTick(state, ctx);
    lastNo = collectResult(state, results, lastNo);

    if (state.phase === 'won' || state.phase === 'busted' || state.phase === 'closed' || state.phase === 'over') {
      finalPhase = state.phase;
      break;
    }

    const actions = actionsFor(state, results.length + 1, base);
    for (const action of actions) {
      const valid = L.validateAction(state, 'player-1', action, ctx);
      if (typeof valid !== 'boolean') fail(`validateAction must return boolean (got ${typeof valid}) for ${JSON.stringify(action)}`);
      if (!valid) continue;
      state = L.applyAction(state, 'player-1', action, ctx);
      if (!state || typeof state !== 'object') fail(`applyAction returned no state for ${JSON.stringify(action)}`);
      if (capture) raw.push({ tick, action });
    }

    lastNo = collectResult(state, results, lastNo);
    if (results.length >= MATCHES && state.phase !== 'result') {
      finalPhase = state.phase;
      break;
    }
    finalPhase = state.phase;
  }

  return { state, raw, results, finalPhase, ticks: ctx.tick };
}

function compress(raw) {
  const steps = [];
  for (const { tick, action } of raw) {
    const last = steps[steps.length - 1];
    if (last && last.toTick === tick - 1 && deepEqual(last.action, action)) last.toTick = tick;
    else steps.push({ fromTick: tick, toTick: tick, action });
  }
  return steps;
}

function replayRoute(steps) {
  const ctx = makeCtx();
  let state = L.setup(ctx, ['player-1']);
  const results = [];
  let lastNo = null;
  let over = null;
  let overTick = null;
  let invalidSteps = 0;

  for (let tick = 1; tick <= REPORT_MAX_TICKS; tick++) {
    state = stepTick(state, ctx);
    lastNo = collectResult(state, results, lastNo);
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
    if (!o || typeof o.over !== 'boolean') fail(`isGameOver returned an invalid shape: ${JSON.stringify(o)}`);
    if (o.over) {
      over = o;
      overTick = tick;
      break;
    }
  }

  return { state, results, over, overTick, invalidSteps };
}

function validateSteps(steps) {
  if (steps.length > 1000) fail(`weak route has ${steps.length} steps; simulate allows at most 1000`);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!Number.isInteger(step.fromTick) || !Number.isInteger(step.toTick)) fail(`route step ${i} needs integer ticks`);
    if (step.fromTick < 1 || step.toTick < step.fromTick || step.toTick > REPORT_MAX_TICKS) {
      fail(`route step ${i} ticks out of range: ${step.fromTick}..${step.toTick}`);
    }
    if (!step.action || typeof step.action !== 'object') fail(`route step ${i} needs an action object`);
  }
}

async function main() {
  L = await import(LOGIC_URL.href);
  for (const name of ['setup', 'validateAction', 'applyAction', 'isGameOver', 'termsFor', 'meta']) {
    if (L[name] === undefined) fail(`logic.js is missing contract export ${name} — design/lanes.md`);
  }

  let chosen = null;
  let trial = null;
  for (let base = 0; base < MAX_CANDIDATES; base++) {
    const run = runCandidate(base, false);
    if (run.results.length !== MATCHES) continue;
    if (run.finalPhase !== 'stake') continue;
    if (run.state.sides.a.purse >= L.config.startPurse) continue;
    const losses = run.results.filter((r) => r.winner === 'b' && r.pot >= 1).length;
    if (losses < 2) continue;
    chosen = base;
    trial = run;
    break;
  }
  if (chosen === null) {
    fail(
      `scanned ${MAX_CANDIDATES} secret bases without finding one that loses at least 2 of ${MATCHES} fights and returns to the stake window; ` +
        `that is not expected from a fair 50/50 game — check logic.js fight resolution`,
    );
  }

  const built = runCandidate(chosen, true);
  const trialSignature = JSON.stringify(trial.results);
  const builtSignature = JSON.stringify(built.results);
  if (trialSignature !== builtSignature) {
    fail(`logic.js is not deterministic: replaying the same base gave different results (${trialSignature} vs ${builtSignature})`);
  }

  const steps = compress(built.raw);
  validateSteps(steps);

  const replay = replayRoute(steps);
  const losses = replay.results.filter((r) => r.winner === 'b' && Number.isInteger(r.pot) && r.pot >= 1).length;
  const stakedLoss = losses >= 1;
  const winnersOk = replay.over ? deepEqual(replay.over.winners, []) : false;
  if (!replay.over) fail(`weak route did not end the session within ${REPORT_MAX_TICKS} ticks`);
  if (replay.state.phase !== 'closed') fail(`weak route ended in phase '${replay.state.phase}', expected 'closed'`);
  if (replay.state.result !== 'loss') fail(`weak route ended with result '${replay.state.result}', expected 'loss'`);
  if (!winnersOk) fail(`weak route ended with winners ${JSON.stringify(replay.over.winners)}, expected []`);
  if (replay.state.sides.a.purse >= L.config.startPurse) {
    fail(`weak route purse ${replay.state.sides.a.purse} is not below startPurse ${L.config.startPurse}`);
  }
  if (!stakedLoss) fail('weak route did not record a staked match loss (result winner "b", pot >= 1)');
  if (replay.invalidSteps !== 0) fail(`weak route replay had ${replay.invalidSteps} invalid route steps; the recorded actions must stay valid`);
  if (replay.results.length !== MATCHES) fail(`weak route recorded ${replay.results.length} matches, expected ${MATCHES}`);

  writeFileSync(OUT_URL, `${JSON.stringify({ weak: steps }, null, 2)}\n`);

  const winners = built.results.map((r) => r.winner).join(',');
  console.log(
    `weak route: base ${chosen} · match winners ${winners} · losses ${losses}/${MATCHES} · ` +
      `${steps.length} steps · closes at tick ${replay.overTick} in phase '${replay.state.phase}' ` +
      `with purse ${replay.state.sides.a.purse} (< ${L.config.startPurse})`,
  );
  console.log(`wrote ${OUT_URL.pathname}`);
}

try {
  await main();
} catch (error) {
  console.error(`routes.mjs FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
