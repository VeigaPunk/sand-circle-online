// The Sand Circle — deterministic rules, fair dice, ladder and reference pilot.
// Pure ES module: named exports only, no imports, no wall clock, no ambient randomness.
// Every match roll comes from the xoshiro128** state stored in match.rng.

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

// ---------------------------------------------------------------------------------------------
// SHA-256 over UTF-8, pure JS (no TextEncoder), lowercase hex out.
// ---------------------------------------------------------------------------------------------

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr32(x, n) {
  return ((x >>> n) | (x << (32 - n)));
}

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        code = 0xfffd;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      code = 0xfffd;
    }
    if (code <= 0x7f) {
      out.push(code);
    } else if (code <= 0x7ff) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    } else if (code <= 0xffff) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    } else {
      out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
  }
  return Uint8Array.from(out);
}

export function sha256Hex(value) {
  const str = typeof value === 'string' ? value : String(value);
  const bytes = utf8Bytes(str);
  const len = bytes.length;
  const total = Math.ceil((len + 1 + 8) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes, 0);
  buf[len] = 0x80;
  const bitHi = Math.floor(len / 536870912);
  const bitLo = (len * 8) >>> 0;
  buf[total - 8] = (bitHi >>> 24) & 255;
  buf[total - 7] = (bitHi >>> 16) & 255;
  buf[total - 6] = (bitHi >>> 8) & 255;
  buf[total - 5] = bitHi & 255;
  buf[total - 4] = (bitLo >>> 24) & 255;
  buf[total - 3] = (bitLo >>> 16) & 255;
  buf[total - 2] = (bitLo >>> 8) & 255;
  buf[total - 1] = bitLo & 255;

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      const p = off + i * 4;
      w[i] = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = (rotr32(x, 7) ^ rotr32(x, 18) ^ (x >>> 3)) >>> 0;
      const s1 = (rotr32(y, 17) ^ rotr32(y, 19) ^ (y >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  let hex = '';
  for (const word of [h0, h1, h2, h3, h4, h5, h6, h7]) {
    const part = (word >>> 0).toString(16);
    hex += '00000000'.slice(part.length) + part;
  }
  return hex;
}

// ---------------------------------------------------------------------------------------------
// xoshiro128** — four uint32 words, advanced in place.
// ---------------------------------------------------------------------------------------------

export function seedString(no, secretA, secretB) {
  return `${config.seedPrefix}:${no}:${secretA}:${secretB}`;
}

function rotl32(x, k) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export function createRng(seed) {
  const hex = sha256Hex(String(seed) + '|rng');
  const state = [
    parseInt(hex.slice(0, 8), 16) >>> 0,
    parseInt(hex.slice(8, 16), 16) >>> 0,
    parseInt(hex.slice(16, 24), 16) >>> 0,
    parseInt(hex.slice(24, 32), 16) >>> 0,
  ];
  if ((state[0] | state[1] | state[2] | state[3]) === 0) return [1, 0, 0, 0];
  return state;
}

export function nextU32(rngState) {
  const s = rngState;
  const result = Math.imul(rotl32(Math.imul(s[1], 5), 7), 9) >>> 0;
  const t = (s[1] << 9) >>> 0;
  s[2] = (s[2] ^ s[0]) >>> 0;
  s[3] = (s[3] ^ s[1]) >>> 0;
  s[1] = (s[1] ^ s[2]) >>> 0;
  s[0] = (s[0] ^ s[3]) >>> 0;
  s[2] = (s[2] ^ t) >>> 0;
  s[3] = rotl32(s[3], 11);
  return result;
}

const TWO32 = 4294967296;

// ---------------------------------------------------------------------------------------------
// One round of the fight. Both fighters swing on the same tick; damages land together.
// Returns null while both stand, otherwise who is down after the round ('a', 'b' or 'double').
// ---------------------------------------------------------------------------------------------

export function fightRound(match, cfg = config) {
  const statsA = match.stats.a;
  const statsB = match.stats.b;
  const uA1 = nextU32(match.rng);
  const uA2 = nextU32(match.rng);
  const uB1 = nextU32(match.rng);
  const uB2 = nextU32(match.rng);

  const hitA = uA1 / TWO32 < statsA.accuracy;
  const hitB = uB1 / TWO32 < statsB.accuracy;
  const dmgA = hitA ? 1 + Math.floor((uA2 / TWO32) * statsA.maxHit) : 0;
  const dmgB = hitB ? 1 + Math.floor((uB2 / TWO32) * statsB.maxHit) : 0;

  match.round += 1;
  const hpA = Math.max(0, match.hp.a - dmgB);
  const hpB = Math.max(0, match.hp.b - dmgA);
  match.hp.a = hpA;
  match.hp.b = hpB;
  match.log.push({
    r: match.round,
    sd: match.suddenDeaths,
    a: { u: [uA1, uA2], dmg: dmgA },
    b: { u: [uB1, uB2], dmg: dmgB },
    hpA,
    hpB,
  });

  if (hpA <= 0 && hpB <= 0) return 'double';
  if (hpA <= 0) return 'a';
  if (hpB <= 0) return 'b';
  return null;
}

export function replayFight(seed, cfg = config) {
  const match = {
    rng: createRng(seed),
    hp: { a: cfg.fighter.hp, b: cfg.fighter.hp },
    maxHp: cfg.fighter.hp,
    stats: { a: { ...cfg.fighter }, b: { ...cfg.fighter } },
    round: 0,
    suddenDeaths: 0,
    log: [],
    winner: null,
    done: false,
  };
  const limit = Math.max(1, cfg.maxRounds || 100000);
  while (!match.done && match.round < limit) {
    const down = fightRound(match, cfg);
    if (down === 'double') {
      match.suddenDeaths += 1;
      match.maxHp = cfg.suddenDeathHp;
      match.hp = { a: cfg.suddenDeathHp, b: cfg.suddenDeathHp };
    } else if (down === 'a') {
      match.winner = 'b';
      match.done = true;
    } else if (down === 'b') {
      match.winner = 'a';
      match.done = true;
    }
  }
  if (!match.done) match.winner = match.hp.a >= match.hp.b ? 'a' : 'b';
  return {
    fingerprint: sha256Hex(seed),
    log: match.log,
    winner: match.winner,
    rounds: match.round,
    suddenDeaths: match.suddenDeaths,
  };
}

export function verifyMatch(match) {
  if (!match || typeof match.seed !== 'string' || !match.seed) {
    return { ok: false, fingerprintOk: false, logOk: false, winnerOk: false, replay: null };
  }
  const replay = replayFight(match.seed, config);
  const fingerprintOk = match.fingerprint === replay.fingerprint;
  const logOk = JSON.stringify(match.log) === JSON.stringify(replay.log);
  const winnerOk = match.winner === replay.winner;
  return { ok: fingerprintOk && logOk && winnerOk, fingerprintOk, logOk, winnerOk, replay };
}

// ---------------------------------------------------------------------------------------------
// Stakes, terms and rival styles.
// ---------------------------------------------------------------------------------------------

function sideOf(state, side) {
  return side === 'a' || side === 'b' ? state.sides[side] : null;
}

export function limitsFor(state, side) {
  const seat = sideOf(state, side);
  if (!seat) return { min: 0, max: 0 };
  const purse = Math.max(0, Math.floor(seat.purse));
  if (state.mode === 'duel' || side === 'a') {
    return { min: config.minStake, max: purse };
  }
  const rung = config.ladder[state.rung] || config.ladder[0];
  if (rung.style === 'small' || rung.style === 'streak') {
    return { min: config.minStake, max: Math.max(0, Math.min(rung.cap, purse)) };
  }
  return { min: config.minStake, max: purse };
}

function clampStake(state, side, value) {
  const limits = limitsFor(state, side);
  const raw = Math.floor(Number(value));
  if (limits.max < limits.min) return limits.max;
  if (!Number.isFinite(raw)) return limits.min;
  return Math.max(limits.min, Math.min(limits.max, raw));
}

function rivalStake(state) {
  const rung = config.ladder[state.rung];
  if (!rung || !state.rival) return 0;
  const aStake = Math.max(0, state.sides.a.stake);
  const bank = Math.max(0, state.sides.b.purse);
  if (rung.style === 'small' || rung.style === 'streak') {
    return Math.max(0, Math.min(aStake, rung.cap, bank));
  }
  if (rung.style === 'double') {
    const wanted = rung.base * Math.pow(2, state.rival.lossStreak);
    return Math.max(0, Math.min(wanted, bank));
  }
  if (rung.style === 'champion') {
    return Math.max(0, Math.min(aStake, bank));
  }
  return 0;
}

function canSideAccept(state, side) {
  const seat = sideOf(state, side);
  if (!seat) return false;
  if (seat.accept >= state.stage) return false;
  if (seat.stake < config.minStake || seat.stake > seat.purse) return false;
  const other = side === 'a' ? state.sides.b : state.sides.a;
  if (other.stake < config.minStake || other.stake > other.purse) return false;
  if (!termsFor(state).ok) return false;
  return true;
}

export function termsFor(state) {
  if (!state || !state.sides) return { ok: false, reason: 'The circle is not open.' };
  const a = state.sides.a;
  const b = state.sides.b;
  if (state.mode === 'duel') {
    if (a.stake < config.minStake) return { ok: false, reason: `The Left stake is below the ${config.minStake} coin minimum.` };
    if (b.stake < config.minStake) return { ok: false, reason: `The Right stake is below the ${config.minStake} coin minimum.` };
    if (a.stake > a.purse) return { ok: false, reason: 'Left cannot cover that stake.' };
    if (b.stake > b.purse) return { ok: false, reason: 'Right cannot cover that stake.' };
    return { ok: true, reason: 'Both sides are in.' };
  }
  const rung = config.ladder[state.rung];
  if (!rung || !state.rival) return { ok: false, reason: 'No rival is waiting.' };
  if (a.stake < config.minStake) return { ok: false, reason: `Stakes start at ${config.minStake} coin.` };
  if (a.stake > a.purse) return { ok: false, reason: 'Your purse cannot cover that stake.' };
  if (rung.style === 'small') {
    if (a.stake > rung.cap) return { ok: false, reason: `${rung.name} only plays for ${rung.cap} coins or less.` };
    return { ok: true, reason: `${rung.name} matches your ${a.stake}.` };
  }
  if (rung.style === 'streak') {
    if (a.stake > rung.cap) return { ok: false, reason: `${rung.name} matches up to ${rung.cap} coins.` };
    return { ok: true, reason: `${rung.name} matches your ${a.stake}.` };
  }
  if (rung.style === 'double') {
    const wanted = Math.ceil(b.stake / 2);
    if (a.stake < wanted) return { ok: false, reason: `${rung.name} wants at least ${wanted} coins matched.` };
    return { ok: true, reason: `${rung.name} puts up ${b.stake} against your ${a.stake}.` };
  }
  if (rung.style === 'champion') {
    const wanted = Math.min(rung.minStake, a.purse);
    if (a.stake < wanted) return { ok: false, reason: `${rung.name} needs ${wanted} coins on the table.` };
    return { ok: true, reason: `${rung.name} meets your ${a.stake}.` };
  }
  return { ok: false, reason: 'This rival is not taking bets.' };
}

// ---------------------------------------------------------------------------------------------
// Session construction.
// ---------------------------------------------------------------------------------------------

const MAX_PURSE = 1000000000;

function nonNegativeInt(value) {
  return Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.floor(Number(value)) : 0;
}

function makeStats(purse, carried) {
  const source = carried && typeof carried === 'object' && !Array.isArray(carried) ? carried : {};
  return {
    matches: nonNegativeInt(source.matches),
    wins: nonNegativeInt(source.wins),
    losses: nonNegativeInt(source.losses),
    suddenDeaths: nonNegativeInt(source.suddenDeaths),
    bestPurse: Math.max(purse, Math.min(MAX_PURSE, nonNegativeInt(source.bestPurse))),
  };
}

function pushEvent(state, kind, payload = {}) {
  state.events.push({ id: ++state.serial, kind, tick: state.tick, ...payload });
  if (state.events.length > 60) state.events.splice(0, state.events.length - 60);
}

function freshState(tick, selfId, options = {}) {
  const mode = options.mode === 'duel' ? 'duel' : 'solo';
  const rawRung = Number.isInteger(options.rung) ? options.rung : 0;
  const rung = mode === 'solo' ? Math.max(0, Math.min(config.ladder.length - 1, rawRung)) : 0;
  const ladder = config.ladder[rung];
  const purseA = Number.isInteger(options.purse) && options.purse >= 1 ? options.purse : config.startPurse;
  const purseB = mode === 'duel'
    ? (Number.isInteger(options.purseB) && options.purseB >= 1 ? options.purseB : config.duelPurse)
    : ladder.bankroll;
  const state = {
    selfId,
    mode,
    phase: 'stake',
    result: null,
    tick,
    phaseTick: tick,
    idleSince: tick,
    stage: 1,
    lastChangeTick: tick,
    sides: {
      a: { name: mode === 'duel' ? 'Left' : 'You', purse: purseA, stake: 0, accept: 0, secret: null, human: true },
      b: { name: mode === 'duel' ? 'Right' : ladder.name, purse: purseB, stake: 0, accept: 0, secret: null, human: mode === 'duel' },
    },
    rung,
    rival: mode === 'solo'
      ? { id: ladder.id, name: ladder.name, style: ladder.style, lossStreak: 0, winStreak: 0 }
      : null,
    match: null,
    history: [],
    stats: makeStats(purseA, options.stats),
    events: [],
    serial: 0,
  };
  state.sides.a.stake = clampStake(state, 'a', Math.min(10, state.sides.a.purse));
  state.sides.b.stake = mode === 'solo'
    ? rivalStake(state)
    : clampStake(state, 'b', Math.min(10, state.sides.b.purse));
  pushEvent(state, 'session', { mode, rung: state.rung, purse: state.sides.a.purse });
  return state;
}

export function setup(ctx, players) {
  const tick = ctx && Number.isFinite(ctx.tick) ? ctx.tick : 0;
  const selfId = players && players[0] ? players[0] : 'player-1';
  return freshState(tick, selfId, { mode: 'solo' });
}

// ---------------------------------------------------------------------------------------------
// Actions.
// ---------------------------------------------------------------------------------------------

function validStakeSide(state, side) {
  if (side === 'a') return true;
  if (side === 'b') return state.mode === 'duel';
  return false;
}

export function validateAction(state, playerId, action, ctx) {
  if (!state || !action || typeof action !== 'object' || Array.isArray(action)) return false;
  if (playerId === null) return action.type === 'tick' && meta.serverTick === true;
  if (playerId !== state.selfId && playerId !== 'player-1') return false;
  if (action.type === 'tick') return false;

  if (action.type === 'newSession') {
    if (action.mode !== 'solo' && action.mode !== 'duel') return false;
    if (action.purse !== undefined && (!Number.isInteger(action.purse) || action.purse < 1 || action.purse > MAX_PURSE)) return false;
    if (action.purseB !== undefined && (!Number.isInteger(action.purseB) || action.purseB < 1 || action.purseB > MAX_PURSE)) return false;
    if (action.rung !== undefined && (!Number.isInteger(action.rung) || action.rung < 0 || action.rung >= config.ladder.length)) return false;
    if (action.stats !== undefined && (!action.stats || typeof action.stats !== 'object' || Array.isArray(action.stats))) return false;
    return true;
  }
  if (action.type === 'stake') {
    if (state.phase !== 'stake') return false;
    if (!validStakeSide(state, action.side)) return false;
    return Number.isInteger(action.amount) && action.amount >= 0;
  }
  if (action.type === 'accept') {
    if (state.phase !== 'stake') return false;
    if (!validStakeSide(state, action.side)) return false;
    const seat = state.sides[action.side];
    if (!seat || seat.accept >= state.stage) return false;
    return canSideAccept(state, action.side);
  }
  if (action.type === 'secret') {
    if (state.phase !== 'commit') return false;
    const seat = sideOf(state, action.side);
    if (!seat || seat.secret !== null) return false;
    return Number.isInteger(action.value) && action.value >= 0 && action.value <= 4294967295 && !Object.is(action.value, -0);
  }
  if (action.type === 'continue') return state.phase === 'result';
  if (action.type === 'endDuel') return state.mode === 'duel' && state.phase === 'stake';
  // Additive, opt-in exit from the stake window (solo): ends the session as 'closed' at once,
  // the same outcome the idle timer would reach later. No existing route sends it.
  if (action.type === 'walkAway') return state.mode === 'solo' && state.phase === 'stake';
  return false;
}

function applyAccept(state, side, tick) {
  const level = state.stage;
  state.sides[side].accept = level;
  pushEvent(state, 'accept', { side, level });
  if (state.stage === 1 && state.sides.a.accept >= 1 && state.sides.b.accept >= 1) {
    state.stage = 2;
    state.lastChangeTick = tick;
    pushEvent(state, 'stage2', {});
  }
  if (state.stage === 2 && state.sides.a.accept === 2 && state.sides.b.accept === 2) {
    state.phase = 'commit';
    state.phaseTick = tick;
    pushEvent(state, 'commit', {});
  }
}

function beginMatch(state, tick) {
  const a = state.sides.a;
  const b = state.sides.b;
  const no = state.stats.matches + 1;
  const seed = seedString(no, a.secret, b.secret);
  const fingerprint = sha256Hex(seed);
  a.purse = Math.max(0, a.purse - a.stake);
  b.purse = Math.max(0, b.purse - b.stake);
  const match = {
    no,
    seed,
    fingerprint,
    revealed: false,
    stats: {
      a: { hp: config.fighter.hp, accuracy: config.fighter.accuracy, maxHit: config.fighter.maxHit },
      b: { hp: config.fighter.hp, accuracy: config.fighter.accuracy, maxHit: config.fighter.maxHit },
    },
    stakes: { a: a.stake, b: b.stake },
    pot: a.stake + b.stake,
    rng: createRng(seed),
    hp: { a: config.fighter.hp, b: config.fighter.hp },
    maxHp: config.fighter.hp,
    round: 0,
    suddenDeaths: 0,
    log: [],
    winner: null,
    done: false,
  };
  state.match = match;
  state.phase = 'intro';
  state.phaseTick = tick;
  pushEvent(state, 'fingerprint', { fingerprint, matchNo: no });
}

function finishMatch(state, winner, tick) {
  const match = state.match;
  match.winner = winner;
  match.done = true;
  match.revealed = true;
  state.sides[winner].purse = Math.max(0, state.sides[winner].purse + match.pot);
  state.stats.matches += 1;
  if (winner === 'a') state.stats.wins += 1;
  else state.stats.losses += 1;
  if (state.sides.a.purse > state.stats.bestPurse) state.stats.bestPurse = state.sides.a.purse;
  if (state.rival) {
    if (winner === 'a') {
      state.rival.lossStreak += 1;
      state.rival.winStreak = 0;
    } else {
      state.rival.winStreak += 1;
      state.rival.lossStreak = 0;
    }
  }
  state.history.push({
    no: match.no,
    winner,
    pot: match.pot,
    fingerprint: match.fingerprint,
    rounds: match.round,
    suddenDeaths: match.suddenDeaths,
  });
  if (state.history.length > 12) state.history.splice(0, state.history.length - 12);
  state.phase = 'result';
  state.phaseTick = tick;
  pushEvent(state, 'result', {
    winner,
    pot: match.pot,
    rounds: match.round,
    suddenDeaths: match.suddenDeaths,
  });
}

function resetForStake(state, tick) {
  state.phase = 'stake';
  state.phaseTick = tick;
  state.stage = 1;
  state.lastChangeTick = tick;
  state.result = null;
  state.sides.a.accept = 0;
  state.sides.b.accept = 0;
  state.sides.a.secret = null;
  state.sides.b.secret = null;
  state.sides.a.stake = clampStake(state, 'a', state.sides.a.stake);
  state.sides.b.stake = state.mode === 'solo'
    ? rivalStake(state)
    : clampStake(state, 'b', state.sides.b.stake);
}

function nextRival(state, tick, reason) {
  const clearedRung = state.rung;
  pushEvent(state, 'rungCleared', { rung: clearedRung, reason });
  if (state.rung >= config.ladder.length - 1) {
    state.phase = 'won';
    state.result = 'win';
    state.phaseTick = tick;
    pushEvent(state, 'won', {});
    return;
  }
  state.rung += 1;
  const rung = config.ladder[state.rung];
  state.sides.b = { name: rung.name, purse: rung.bankroll, stake: 0, accept: 0, secret: null, human: false };
  state.rival = { id: rung.id, name: rung.name, style: rung.style, lossStreak: 0, winStreak: 0 };
  pushEvent(state, 'rival', { rung: state.rung, rivalId: rung.id });
  resetForStake(state, tick);
}

function comparePurses(state) {
  if (state.sides.a.purse > state.sides.b.purse) return 'a';
  if (state.sides.b.purse > state.sides.a.purse) return 'b';
  return 'even';
}

function applyContinue(state, tick) {
  if (state.mode === 'duel') {
    if (state.sides.a.purse < config.minStake || state.sides.b.purse < config.minStake) {
      const winner = comparePurses(state);
      state.phase = 'over';
      state.phaseTick = tick;
      state.result = winner === 'a' ? 'win' : winner === 'b' ? 'loss' : null;
      pushEvent(state, 'duelOver', { winner });
      return;
    }
    resetForStake(state, tick);
    return;
  }

  if (state.sides.a.purse < config.minStake) {
    state.phase = 'busted';
    state.result = 'loss';
    state.phaseTick = tick;
    pushEvent(state, 'busted', {});
    return;
  }
  const rung = config.ladder[state.rung];
  const championWon = rung.style === 'champion' && state.match && state.match.winner === 'a';
  if (championWon) {
    state.phase = 'won';
    state.result = 'win';
    state.phaseTick = tick;
    pushEvent(state, 'won', {});
    return;
  }
  if (state.sides.b.purse <= 0) {
    nextRival(state, tick, 'broke');
    return;
  }
  if (rung.style === 'streak' && state.rival && state.rival.winStreak >= rung.walkAfter) {
    nextRival(state, tick, 'walked');
    return;
  }
  resetForStake(state, tick);
}

// ---------------------------------------------------------------------------------------------
// Per-tick timeline.
// ---------------------------------------------------------------------------------------------

function stakeTick(state, tick) {
  if (state.mode === 'solo') {
    const wanted = rivalStake(state);
    if (wanted !== state.sides.b.stake) {
      const hadAccept = state.sides.a.accept > 0 || state.sides.b.accept > 0;
      state.sides.b.stake = wanted;
      state.sides.a.accept = 0;
      state.sides.b.accept = 0;
      state.stage = 1;
      state.lastChangeTick = tick;
      pushEvent(state, 'stake', { side: 'b', amount: wanted });
      if (hadAccept) pushEvent(state, 'acceptsReset', { side: 'b' });
    }
    if (state.phase === 'stake'
      && tick - state.lastChangeTick >= config.rivalThinkTicks
      && state.sides.b.accept < state.stage
      && canSideAccept(state, 'b')) {
      applyAccept(state, 'b', tick);
    }
  }
  if (state.phase !== 'stake') return;
  const closeAt = state.idleSince + config.idleCloseTicks;
  if (tick >= closeAt) {
    state.phase = 'closed';
    state.result = 'loss';
    state.phaseTick = tick;
    pushEvent(state, 'closed', {});
    return;
  }
  if (tick >= closeAt - config.closingWarnTicks) {
    const warned = state.events.some((entry) => entry.kind === 'closingSoon' && entry.tick >= state.idleSince);
    if (!warned) pushEvent(state, 'closingSoon', { ticksLeft: closeAt - tick });
  }
}

function tickStep(state, tick) {
  state.tick = tick;
  const phase = state.phase;

  if (phase === 'stake') {
    stakeTick(state, tick);
    return;
  }
  if (phase === 'intro') {
    if (tick - state.phaseTick >= config.introTicks) {
      state.phase = 'fight';
      state.phaseTick = tick;
      pushEvent(state, 'fightStart', { sd: state.match.suddenDeaths });
    }
    return;
  }
  if (phase === 'fight') {
    if (state.match.round >= config.maxRounds) {
      const match = state.match;
      const aLoses = match.hp.a < match.hp.b;
      if (aLoses) match.hp.a = 0;
      else match.hp.b = 0;
      state.phase = 'ko';
      state.phaseTick = tick;
      pushEvent(state, 'ko', { loser: aLoses ? 'a' : 'b' });
      return;
    }
    if (tick > state.phaseTick && (tick - state.phaseTick) % config.swingEveryTicks === 0) {
      const match = state.match;
      const down = fightRound(match, config);
      const entry = match.log[match.log.length - 1];
      pushEvent(state, 'round', {
        r: entry.r,
        sd: entry.sd,
        a: { dmg: entry.a.dmg },
        b: { dmg: entry.b.dmg },
        hpA: entry.hpA,
        hpB: entry.hpB,
      });
      if (down) {
        state.phase = 'ko';
        state.phaseTick = tick;
        pushEvent(state, 'ko', { loser: down });
      }
    }
    return;
  }
  if (phase === 'ko') {
    if (tick - state.phaseTick < config.koTicks) return;
    const match = state.match;
    const aDown = match.hp.a <= 0;
    const bDown = match.hp.b <= 0;
    if (aDown && bDown) {
      state.phase = 'suddenDeath';
      state.phaseTick = tick;
      match.suddenDeaths += 1;
      state.stats.suddenDeaths += 1;
      match.maxHp = config.suddenDeathHp;
      match.hp = { a: config.suddenDeathHp, b: config.suddenDeathHp };
      pushEvent(state, 'suddenDeath', { count: match.suddenDeaths });
      return;
    }
    const winner = aDown ? 'b' : 'a';
    finishMatch(state, winner, tick);
    return;
  }
  if (phase === 'suddenDeath') {
    if (tick - state.phaseTick >= config.suddenDeathIntroTicks) {
      state.phase = 'fight';
      state.phaseTick = tick;
      pushEvent(state, 'fightStart', { sd: state.match.suddenDeaths });
    }
  }
}

export function applyAction(state, playerId, action, ctx) {
  if (!validateAction(state, playerId, action, ctx)) return state;
  const tick = ctx && Number.isFinite(ctx.tick) ? ctx.tick : state.tick;

  if (playerId === null) {
    tickStep(state, tick);
    return state;
  }
  if (action.type === 'newSession') {
    return freshState(tick, state.selfId, {
      mode: action.mode,
      purse: action.purse,
      rung: action.rung,
      purseB: action.purseB,
      stats: action.stats,
    });
  }

  state.tick = tick;
  state.idleSince = tick;

  if (action.type === 'stake') {
    const seat = state.sides[action.side];
    const amount = clampStake(state, action.side, action.amount);
    if (amount !== seat.stake) {
      const hadAccept = state.sides.a.accept > 0 || state.sides.b.accept > 0;
      seat.stake = amount;
      let rivalStakeNow = null;
      if (state.mode === 'solo') {
        rivalStakeNow = rivalStake(state);
        state.sides.b.stake = rivalStakeNow;
      }
      state.sides.a.accept = 0;
      state.sides.b.accept = 0;
      state.stage = 1;
      state.lastChangeTick = tick;
      pushEvent(state, 'stake', rivalStakeNow === null
        ? { side: action.side, amount }
        : { side: action.side, amount, rivalStake: rivalStakeNow });
      if (hadAccept) pushEvent(state, 'acceptsReset', { side: action.side });
    }
    return state;
  }

  if (action.type === 'accept') {
    applyAccept(state, action.side, tick);
    return state;
  }

  if (action.type === 'secret') {
    state.sides[action.side].secret = action.value + 0;
    pushEvent(state, 'secret', { side: action.side });
    if (state.sides.a.secret !== null && state.sides.b.secret !== null) beginMatch(state, tick);
    return state;
  }

  if (action.type === 'continue') {
    applyContinue(state, tick);
    return state;
  }

  if (action.type === 'endDuel') {
    state.phase = 'over';
    state.result = 'win';
    state.phaseTick = tick;
    pushEvent(state, 'duelOver', { winner: comparePurses(state) });
    return state;
  }

  if (action.type === 'walkAway') {
    state.phase = 'closed';
    state.result = 'loss';
    state.phaseTick = tick;
    pushEvent(state, 'closed', { reason: 'walked' });
    return state;
  }

  return state;
}

// ---------------------------------------------------------------------------------------------
// Views and results.
// ---------------------------------------------------------------------------------------------

export function isGameOver(state) {
  const over = state.phase === 'won' || state.phase === 'busted' || state.phase === 'closed' || state.phase === 'over';
  return { over, winners: state.result === 'win' ? [state.selfId] : [] };
}

export function viewFor(state) {
  return {
    ...state,
    config,
    limits: { a: limitsFor(state, 'a'), b: limitsFor(state, 'b') },
    terms: termsFor(state),
  };
}

// ---------------------------------------------------------------------------------------------
// Reference pilot and recorded route.
// ---------------------------------------------------------------------------------------------

// Chosen offline so this recorded reference history wins the ladder (pure chance game).
const REFERENCE_SECRET_BASE = 0x51560544;
const WEAK_SECRET_BASE = 0x2b7e1516;
const RESULT_WAIT_TICKS = 10;

function referenceTarget(state) {
  const purse = Math.max(0, state.sides.a.purse);
  let target = Math.min(10, purse);
  if (state.mode === 'solo' && state.rival) {
    const id = state.rival.id;
    if (id === 'pip') target = 10;
    else if (id === 'nell') target = Math.ceil(state.sides.b.stake / 2);
    else if (id === 'brann') target = Math.min(60, purse);
    else if (id === 'sabine') target = purse < 25 ? purse : Math.max(25, Math.min(purse, 50));
  }
  const limits = limitsFor(state, 'a');
  if (limits.max < limits.min) return limits.max;
  return Math.max(limits.min, Math.min(limits.max, Math.floor(target)));
}

function secretFor(base, side, state) {
  const matchNo = state.stats.matches + 1;
  if (side === 'a') return (base + 7919 * matchNo) >>> 0;
  return (base * 31 + 104729 * matchNo) >>> 0;
}

export function pilot(state, policy = 'reference') {
  if (!state || !state.sides) return null;
  const base = policy === 'weak' ? WEAK_SECRET_BASE : REFERENCE_SECRET_BASE;

  if (state.phase === 'stake') {
    const target = referenceTarget(state);
    if (state.sides.a.stake !== target) return { type: 'stake', side: 'a', amount: target };
    if (canSideAccept(state, 'a')) return { type: 'accept', side: 'a' };
    return null;
  }
  if (state.phase === 'commit') {
    if (state.sides.a.secret === null) return { type: 'secret', side: 'a', value: secretFor(base, 'a', state) };
    if (state.sides.b.secret === null) return { type: 'secret', side: 'b', value: secretFor(base, 'b', state) };
    return null;
  }
  if (state.phase === 'result') {
    if (state.tick - state.phaseTick >= RESULT_WAIT_TICKS) return { type: 'continue' };
    return null;
  }
  return null;
}

function actionKey(action) {
  return JSON.stringify(action);
}

export function referenceRoute(playerIndex) {
  void playerIndex;
  const ctx = { tick: 0, now: 0 };
  let state = setup(ctx, ['player-1']);
  const route = [];
  const done = () => state.phase === 'won' || state.phase === 'busted' || state.phase === 'closed' || state.phase === 'over';

  for (let tick = 1; tick <= 10000; tick++) {
    ctx.tick = tick;
    ctx.now = tick * 1000 / meta.tickRate;
    state = applyAction(state, null, { type: 'tick' }, ctx);
    if (done()) break;
    const action = pilot(state, 'reference');
    if (!action || !validateAction(state, 'player-1', action, ctx)) continue;
    const last = route[route.length - 1];
    if (last && last.toTick === tick - 1 && actionKey(last.action) === actionKey(action)) last.toTick = tick;
    else route.push({ fromTick: tick, toTick: tick, action });
    state = applyAction(state, 'player-1', action, ctx);
    if (done()) break;
  }
  return route;
}

export function summarize(state) {
  return {
    phase: state.phase,
    result: state.result,
    mode: state.mode,
    rung: state.rung,
    purse: state.sides.a.purse,
    rivalBankroll: state.sides.b.purse,
    matches: state.stats.matches,
    wins: state.stats.wins,
    losses: state.stats.losses,
    suddenDeaths: state.stats.suddenDeaths,
    tick: state.tick,
  };
}
