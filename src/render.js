// The Sand Circle — arena renderer.
// Flat-vector dusk market square: adobe terraces, a packed crowd, two identical
// bare-fisted fighters, damage splats and health bars. Pure canvas 2D: no imports,
// no DOM queries, no audio. Every animation is driven by the nowMs the caller passes.

export const STAGE = { W: 960, H: 540 };

const TAU = Math.PI * 2;

// Palette (design/style.md).
const INK = '#2a1a14';
const SKY_TOP = '#6b3a5e';
const SKY_HORIZON = '#f2a65a';
const ADOBE = '#b5583a';
const ADOBE_DARK = '#8e3f2a';
const SAND_LIGHT = '#e8c27a';
const SAND_SHADE = '#c99a52';
const STONE = '#9c8a74';
const SKIN = '#c98b5e';
const SKIN_SHADE = '#a76a42';
const SASH_A = '#d1495b';
const SASH_B = '#3c6e91';
const SPLAT_HIT = '#c8312f';
const SPLAT_MISS = '#3b7dd8';
const HP_GREEN = '#5fb34a';
const HP_RED = '#b83a2e';
const PARCH = '#f4e4c1';
const DANGER = '#7a1020';

// Stage layout.
const GROUND_Y = 410;
const HOME_X = { a: 400, b: 560 };
const CHEST_Y = 312;
const BAR_Y = 230;
const PARAPETS = [200, 234, 268];
const SAND_TOP = 279;

// Timings (ms).
const WALK_MS = 3000;
const SWING_MS = 320;
const IMPACT_MS = 180;
const FALL_MS = 620;
const FALL_ANGLE = Math.PI * 0.5 * 0.97;
const RISE_MS = 520;
const RAISE_MS = 420;
const SPLAT_LIFE = 1000;
const GHOST_DELAY = 420;

// Presentation-only hit feel: these bend the drawn fighter clock, never the rules clock.
const CONTACT = IMPACT_MS / SWING_MS; // swing phase at which the blow lands (audio is timed to it)
const WIND = 0.14;                    // anticipation: how far the fist draws back before the punch
const HITSTOP_LIGHT = 50;             // fighters freeze on any landed blow...
const HITSTOP_HEAVY = 85;             // ...longer on 6+ damage...
const HITSTOP_KO = 120;               // ...longest on the blow that drops a fighter
const FLASH_FADE = 90;                // white impact frame fades this fast once the freeze ends
const KNOCK_MS = 280;
const SQUASH_MS = 220;
const FIGHTER_TIMERS = ['walkStart', 'swingStart', 'fallStart', 'riseStart', 'hitStart', 'leanStart', 'flashStart', 'raiseStart'];
const HP_CB = '#eef3f6';              // colour-blind bars: white health, orange ghost, hatched dark loss
const GHOST_CB = '#f2a65a';

const MAX_SPLATS = 24;
const MAX_PARTICLES = 170;
const EMPTY = Object.freeze({});
const EMPTY_HINTS = Object.freeze({ crowd: 0.2, danger: 0, focus: 'arena', winner: null, calm: false, cb: false });

const BLOB = [1, 0.9, 1.05, 0.94, 1.08, 0.92, 1.03, 0.95, 1.06, 0.9, 1.01, 0.96];

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
function numOr(v, d) { return isNum(v) ? v : d; }

function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

function fallEase(t) {
  if (t < 0.86) return Math.pow(t / 0.86, 2.3);
  return 1 - 0.03 * Math.sin(((t - 0.86) / 0.14) * Math.PI);
}

export function createRenderer(canvas) {
  const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

  let pixelScale = 1;

  // Small deterministic visual RNG so puffs and flag colours are stable for screenshots.
  let rngState = 0x1f123bb5;
  function rnd() {
    rngState ^= rngState << 13; rngState >>>= 0;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5; rngState >>>= 0;
    return rngState / 4294967296;
  }

  // ---------- gradients (logical coordinates, created once) ----------
  const skyGrad = ctx ? ctx.createLinearGradient(0, 0, 0, SAND_TOP) : null;
  if (skyGrad) {
    skyGrad.addColorStop(0, SKY_TOP);
    skyGrad.addColorStop(0.55, mixHex(SKY_TOP, SKY_HORIZON, 0.55));
    skyGrad.addColorStop(1, SKY_HORIZON);
  }
  const sandGrad = ctx ? ctx.createLinearGradient(0, SAND_TOP, 0, STAGE.H) : null;
  if (sandGrad) {
    sandGrad.addColorStop(0, SAND_LIGHT);
    sandGrad.addColorStop(0.6, mixHex(SAND_LIGHT, SAND_SHADE, 0.5));
    sandGrad.addColorStop(1, SAND_SHADE);
  }
  const vignette = ctx ? ctx.createRadialGradient(480, 300, 140, 480, 300, 560) : null;
  if (vignette) {
    vignette.addColorStop(0, 'rgba(122,16,32,0)');
    vignette.addColorStop(0.55, 'rgba(122,16,32,0.32)');
    vignette.addColorStop(1, 'rgba(122,16,32,0.92)');
  }
  // Soft shadow: one unit radial gradient scaled into each ellipse, so the edge has a penumbra.
  const shadowGrad = ctx ? ctx.createRadialGradient(0, 0, 0, 0, 0, 1) : null;
  if (shadowGrad) {
    shadowGrad.addColorStop(0, 'rgba(42,26,20,0.30)');
    shadowGrad.addColorStop(0.6, 'rgba(42,26,20,0.15)');
    shadowGrad.addColorStop(1, 'rgba(42,26,20,0)');
  }
  // Diagonal hatch for lost health in colour-blind mode: luminance and texture carry it, not hue.
  let hatch = null;
  if (ctx && typeof document !== 'undefined') {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 6;
    const g = tile.getContext('2d');
    if (g) {
      g.fillStyle = '#3a1f18';
      g.fillRect(0, 0, 6, 6);
      g.strokeStyle = 'rgba(244,228,193,0.6)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-1, 7); g.lineTo(7, -1);
      g.moveTo(-1, 1); g.lineTo(1, -1);
      g.moveTo(5, 7); g.lineTo(7, 5);
      g.stroke();
      hatch = ctx.createPattern(tile, 'repeat');
    }
  }

  // ---------- crowd and floor decoration (generated once) ----------
  const CROWD_SEEDS = [ADOBE, ADOBE_DARK, STONE, SKY_TOP, SKIN_SHADE, SAND_SHADE];
  const CROWD_COLORS = [];
  for (let i = 0; i < 9; i++) {
    CROWD_COLORS.push(mixHex(CROWD_SEEDS[i % CROWD_SEEDS.length], INK, 0.28 + (i % 4) * 0.05));
  }

  const crowdRows = [[], [], []];
  const ROW_META = [
    { base: PARAPETS[0], scale: 0.9, dim: 0.32 },
    { base: PARAPETS[1], scale: 1.0, dim: 0.24 },
    { base: PARAPETS[2], scale: 1.09, dim: 0.16 },
  ];
  for (let r = 0; r < 3; r++) {
    const meta = ROW_META[r];
    let x = 2 + r * 9 + rnd() * 7;
    while (x < 958) {
      const baseColor = CROWD_COLORS[Math.floor(rnd() * CROWD_COLORS.length)];
      const color = mixHex(baseColor, INK, meta.dim + rnd() * 0.08);
      crowdRows[r].push({
        x,
        base: meta.base,
        scale: meta.scale * (0.9 + rnd() * 0.2),
        color,
        hatColor: mixHex(color, INK, 0.4),
        flagColor: rnd() < 0.5 ? PARCH : mixHex(SAND_LIGHT, ADOBE, 0.28),
        phase: rnd() * TAU,
        rate: 0.75 + rnd() * 0.7,
        armAt: 0.26 + rnd() * 0.62,
        flag: rnd() < 0.085,
        hat: rnd() < 0.22,
      });
      x += 19 + rnd() * 7;
    }
  }

  const pebbles = [];
  for (let i = 0; i < 18; i++) {
    pebbles.push({ x: 110 + rnd() * 740, y: 322 + rnd() * 138, r: 1.1 + rnd() * 1.9 });
  }

  // ---------- fighters ----------
  function makeFighter(side, sash, home, facing, phase) {
    return {
      side, sash, home, facing, phase,
      x: home, walkStart: -1, walkFrom: home, walkP: 1, walking: false, stepIdx: -1,
      stride: 0, bob: 0,
      pose: 'idle', fallStart: -1, riseStart: -1, fallDir: side === 'a' ? -1 : 1,
      angle: 0, downPose: false,
      swingStart: -1, swingKind: 'jab', swingExt: 0, lunge: 0,
      hitStart: -1, hitDmg: 0, knock: 0,
      leanStart: -1, leanDir: side === 'a' ? -1 : 1, lean: 0,
      flashStart: -1, flashA: 0,
      raiseStart: -1, raiseP: 0,
      squash: 0, squashK: 0,
    };
  }

  const fighters = {
    a: makeFighter('a', SASH_A, HOME_X.a, 1, 0.4),
    b: makeFighter('b', SASH_B, HOME_X.b, -1, 2.3),
  };

  // ---------- health bars ----------
  function makeBar() {
    return { known: false, max: 40, shown: 0, ghost: 0, target: 0, ghostAt: 0 };
  }
  const bars = { a: makeBar(), b: makeBar() };

  // ---------- effect pools ----------
  const splats = [];
  const pending = [];
  const particles = [];

  const S = {
    now: 0,
    lastNow: -1,
    showBars: false,
    shakeStart: -1,
    shakeDur: 1,
    shakeMag: 0,
    stopFrom: -1,   // hitstop window (real ms); fighters hold their pose inside it
    stopUntil: -1,
    calm: false,    // reduced motion: no shake, no zoom, softer flashes
    cb: false,      // colour-blind health bars
  };
  let shakeX = 0;
  let shakeY = 0;

  // =====================================================================
  // Event handling
  // =====================================================================
  function event(e, nowMs) {
    if (!ctx || !e || typeof e !== 'object') return;
    const kind = e.kind;
    const now = isNum(nowMs) ? nowMs : S.now;
    switch (kind) {
      case 'session':
      case 'rival':
        resetArena();
        break;
      case 'fingerprint':
        startWalkIn(now);
        break;
      case 'fightStart':
        guardUp();
        break;
      case 'round':
        roundSwing(e, now);
        break;
      case 'ko':
        knockOut(e, now);
        break;
      case 'suddenDeath':
        revive(now);
        break;
      case 'result':
        applyResult(e.winner, now);
        break;
      default:
        break;
    }
  }

  function resetArena() {
    settleFighter(fighters.a);
    settleFighter(fighters.b);
    splats.length = 0;
    pending.length = 0;
    for (let i = 0; i < particles.length; i++) particles[i].alive = false;
    bars.a.known = false;
    bars.b.known = false;
    S.shakeStart = -1;
    S.shakeMag = 0;
    shakeX = 0;
    shakeY = 0;
    S.stopFrom = -1;
    S.stopUntil = -1;
  }

  function settleFighter(f) {
    f.x = f.home;
    f.walkStart = -1;
    f.walkP = 1;
    f.walking = false;
    f.stepIdx = -1;
    f.stride = 0;
    f.pose = 'idle';
    f.fallStart = -1;
    f.riseStart = -1;
    f.angle = 0;
    f.downPose = false;
    f.swingStart = -1;
    f.swingExt = 0;
    f.lunge = 0;
    f.hitStart = -1;
    f.hitDmg = 0;
    f.knock = 0;
    f.leanStart = -1;
    f.lean = 0;
    f.flashStart = -1;
    f.flashA = 0;
    f.raiseStart = -1;
    f.raiseP = 0;
    f.bob = 0;
  }

  function startWalkIn(now) {
    splats.length = 0;
    pending.length = 0;
    S.shakeStart = -1;
    S.shakeMag = 0;
    S.stopFrom = -1;
    S.stopUntil = -1;
    bars.a.known = false;
    bars.b.known = false;
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      settleFighter(f);
      f.walkFrom = side === 'a' ? -95 : 1055;
      f.x = f.walkFrom;
      f.walkStart = now;
      f.walkP = 0;
      f.stepIdx = -1;
    }
  }

  function guardUp() {
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      f.walkStart = -1;
      f.x = f.home;
      f.walkP = 1;
      f.walking = false;
      f.pose = 'idle';
      f.fallStart = -1;
      f.riseStart = -1;
      f.angle = 0;
      f.downPose = false;
      f.swingStart = -1;
      f.swingExt = 0;
      f.lunge = 0;
      f.raiseStart = -1;
      f.raiseP = 0;
    }
  }

  function roundSwing(e, now) {
    const r = numOr(e.r, 0);
    const kind = r % 2 === 0 ? 'hook' : 'jab';
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      if (f.pose === 'down' || f.fallStart >= 0) continue;
      f.pose = f.pose === 'raise' ? 'raise' : 'idle';
      f.swingStart = now;
      f.swingKind = kind;
      f.swingExt = 0;
    }
    const dmgA = e.a && isNum(e.a.dmg) ? e.a.dmg : 0;
    const dmgB = e.b && isNum(e.b.dmg) ? e.b.dmg : 0;
    // a.dmg is damage A deals to B: splat over B. Both swings land together.
    pending.push({ at: now + IMPACT_MS, kind: 'impact', target: 'b', dmg: dmgA });
    pending.push({ at: now + IMPACT_MS, kind: 'impact', target: 'a', dmg: dmgB });
  }

  function knockOut(e, now) {
    const loser = e.loser;
    const sides = loser === 'double' ? ['a', 'b'] : (loser === 'a' || loser === 'b' ? [loser] : []);
    // Both still throw this round's swing; the loser drops when the blows land, after the freeze.
    for (const p of pending) if (p.kind === 'impact' && sides.includes(p.target)) p.ko = true;
    for (const side of sides) {
      pending.push({ at: now + IMPACT_MS, kind: 'fall', side, double: sides.length > 1 });
      pending.push({ at: now + IMPACT_MS + 480, kind: 'thud', side });
    }
  }

  function applyFall(p, now) {
    const f = fighters[p.side];
    if (!f || f.pose === 'down' || f.fallStart >= 0) return;
    f.pose = 'falling';
    f.fallStart = now;
    f.fallDir = p.side === 'a' ? -1 : 1;
    f.riseStart = -1;
    f.raiseStart = -1;
    f.raiseP = 0;
    addShake(p.double ? 13 : 9.5, 640, now);
  }

  function revive(now) {
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      f.fallStart = -1;
      f.riseStart = now;
      f.pose = 'rising';
      f.swingStart = -1;
      f.swingExt = 0;
      f.lunge = 0;
      f.hitStart = -1;
      f.knock = 0;
      f.flashStart = -1;
      f.flashA = 0;
      f.leanStart = -1;
      f.lean = 0;
      f.raiseStart = -1;
      f.raiseP = 0;
    }
    splats.length = 0;
    addShake(4, 260, now);
  }

  function applyResult(winner, now) {
    if (winner !== 'a' && winner !== 'b') return;
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      if (side === winner) {
        const wasDown = f.pose === 'down' || f.fallStart >= 0;
        if (f.pose !== 'raise') {
          f.pose = 'raise';
          f.raiseStart = now;
          f.raiseP = 0;
        }
        if (wasDown) {
          f.fallStart = -1;
          if (f.riseStart < 0) f.riseStart = now;
        }
        f.swingStart = -1;
        f.swingExt = 0;
      } else {
        if (f.pose !== 'down' && f.fallStart < 0 && f.riseStart < 0) {
          f.pose = 'falling';
          f.fallStart = now;
          f.fallDir = side === 'a' ? -1 : 1;
        }
        f.swingStart = -1;
        f.swingExt = 0;
        f.raiseStart = -1;
        f.raiseP = 0;
      }
    }
  }

  // =====================================================================
  // World updates
  // =====================================================================
  function settleIdle(f) {
    if (f.walkStart >= 0) return;
    f.x = f.home;
    f.pose = 'idle';
    f.fallStart = -1;
    f.riseStart = -1;
    f.angle = 0;
    f.downPose = false;
    f.swingStart = -1;
    f.swingExt = 0;
    f.lunge = 0;
    f.hitStart = -1;
    f.knock = 0;
    f.leanStart = -1;
    f.lean = 0;
    f.flashStart = -1;
    f.flashA = 0;
    f.raiseStart = -1;
    f.raiseP = 0;
  }

  function updateFighter(f, now) {
    if (f.walkStart >= 0) {
      const p = clamp((now - f.walkStart) / WALK_MS, 0, 1);
      f.walkP = p;
      f.x = lerp(f.walkFrom, f.home, easeInOutCubic(p));
      f.stride = Math.sin(p * Math.PI * 6) * 8.5;
      f.walking = p < 1;
      if (p >= 1) {
        f.walkStart = -1;
        f.x = f.home;
        f.stride = 0;
        f.walking = false;
      } else {
        const step = Math.floor(p * 6);
        if (step !== f.stepIdx) {
          f.stepIdx = step;
          puffSand(f.x + f.facing * 8, GROUND_Y - 3, 2, 0.7, f.facing * -28);
        }
      }
    } else {
      f.walking = false;
      f.stride = 0;
    }

    if (f.swingStart >= 0) {
      // Wind-up (fist and shoulder draw back), snap out to a slight overshoot exactly at contact
      // (CONTACT = IMPACT_MS, where the audio lands), short follow-through hold, then retract.
      const p = (now - f.swingStart) / SWING_MS;
      if (p < 0) {
        f.swingExt = 0;
      } else if (p >= 1.15) {
        f.swingStart = -1;
        f.swingExt = 0;
      } else if (p < 0.22) {
        f.swingExt = -WIND * easeOutCubic(p / 0.22);
      } else if (p < CONTACT) {
        const t = (p - 0.22) / (CONTACT - 0.22);
        f.swingExt = lerp(-WIND, 1.05, 1 - (1 - t) * (1 - t));
      } else if (p < 0.72) {
        f.swingExt = lerp(1.05, 1, (p - CONTACT) / (0.72 - CONTACT));
      } else {
        f.swingExt = 1 - easeInOutCubic(clamp((p - 0.72) / 0.43, 0, 1));
      }
    } else {
      f.swingExt = 0;
    }
    f.lunge = f.swingExt * (f.swingKind === 'hook' ? 10 : 13);

    let angle = 0;
    let downPose = false;
    if (f.riseStart >= 0) {
      const p = clamp((now - f.riseStart) / RISE_MS, 0, 1);
      angle = f.fallDir * FALL_ANGLE * (1 - easeOutCubic(p));
      downPose = p < 0.45;
      if (p >= 1) {
        f.riseStart = -1;
        f.angle = 0;
        angle = 0;
        downPose = false;
        if (f.pose === 'rising') f.pose = 'idle';
      }
    } else if (f.fallStart >= 0) {
      const p = clamp((now - f.fallStart) / FALL_MS, 0, 1);
      angle = f.fallDir * FALL_ANGLE * fallEase(p);
      downPose = p > 0.55;
      if (p >= 1) {
        f.fallStart = -1;
        f.pose = 'down';
      }
    } else if (f.pose === 'down') {
      angle = f.fallDir * FALL_ANGLE;
      downPose = true;
    }
    f.angle = angle;
    f.downPose = downPose;

    if (f.walking) {
      f.bob = -Math.abs(Math.sin(f.walkP * Math.PI * 6)) * 2.4;
      f.raiseP = 0;
    } else if (f.pose === 'raise') {
      f.raiseP = f.raiseStart >= 0 ? clamp((now - f.raiseStart) / RAISE_MS, 0, 1) : 1;
      f.bob = -Math.abs(Math.sin((now - f.raiseStart) * 0.009)) * (1.2 + 2.4 * f.raiseP);
    } else {
      f.raiseP = 0;
      f.bob = Math.sin(now * 0.0022 + f.phase) * 1.25;
    }

    if (f.flashStart >= 0) {
      f.flashA = clamp(1 - (now - f.flashStart) / FLASH_FADE, 0, 1);
      if (f.flashA <= 0) f.flashStart = -1;
    } else {
      f.flashA = 0;
    }

    if (f.hitStart >= 0) {
      // Knockback scales with damage, so an 8 moves the body and a 1 barely rocks it.
      const p = clamp((now - f.hitStart) / KNOCK_MS, 0, 1);
      f.knock = (4 + f.hitDmg * 1.9) * Math.sin(p * Math.PI);
      const q = clamp((now - f.hitStart) / SQUASH_MS, 0, 1);
      f.squash = (1 - q) * (1 - q);
      if (p >= 1) {
        f.hitStart = -1;
        f.knock = 0;
      }
    } else {
      f.knock = 0;
      f.squash = 0;
    }

    if (f.leanStart >= 0) {
      const p = clamp((now - f.leanStart) / 300, 0, 1);
      f.lean = f.leanDir * 0.12 * Math.sin(p * Math.PI);
      if (p >= 1) {
        f.leanStart = -1;
        f.lean = 0;
      }
    } else {
      f.lean = 0;
    }
  }

  function processPending(now) {
    for (let i = 0; i < pending.length;) {
      const p = pending[i];
      if (now < p.at) {
        i++;
        continue;
      }
      pending.splice(i, 1);
      if (now - p.at > 1600) continue; // stale leftovers after a long stall
      if (p.kind === 'impact') applyImpact(p, now);
      else if (p.kind === 'fall') applyFall(p, now);
      else if (p.kind === 'thud') applyThud(p, now);
    }
  }

  function applyImpact(p, now) {
    const target = fighters[p.target];
    if (!target) return;
    const dmg = clamp(Math.round(numOr(p.dmg, 0)), 0, 99);
    const sx = target.x + target.facing * 9;
    spawnSplat(sx, CHEST_Y, dmg, now);
    if (dmg > 0) {
      target.hitStart = now;
      target.hitDmg = dmg;
      target.flashStart = now;
      target.flashA = 1;
      target.squash = 1;
      target.squashK = 0.45 + dmg / 14;
      target.leanStart = now;
      target.leanDir = target.side === 'a' ? -1 : 1;
      puffSand(target.x + target.facing * 12, GROUND_Y - 4, 7, 1, target.facing * 24);
      if (dmg >= 6) addShake(3 + (dmg - 6) * 0.85, 300, now);
      startHitstop(p.ko ? HITSTOP_KO : dmg >= 6 ? HITSTOP_HEAVY : HITSTOP_LIGHT, now);
    } else {
      target.leanStart = now;
      target.leanDir = target.side === 'a' ? -1 : 1;
    }
  }

  function applyThud(p, now) {
    const f = fighters[p.side];
    if (!f) return;
    const dir = f.fallDir;
    puffDust(f.x + dir * 18, GROUND_Y + 2, 10, 1);
    puffDust(f.x + dir * 62, GROUND_Y + 2, 12, 1.15);
    puffDust(f.x + dir * 104, GROUND_Y + 2, 8, 0.9);
  }

  function syncBars(view, now) {
    if (!S.showBars) return;
    const match = view.match;
    if (!match) return;
    let maxHp = numOr(match.maxHp, 0);
    if (!(maxHp > 0)) {
      const cfgHp = view.config && view.config.fighter ? view.config.fighter.hp : 0;
      maxHp = numOr(cfgHp, 40);
    }
    if (!(maxHp > 0)) maxHp = 40;
    const hp = match.hp && typeof match.hp === 'object' ? match.hp : EMPTY;
    setBar(bars.a, numOr(hp.a, maxHp), maxHp, now);
    setBar(bars.b, numOr(hp.b, maxHp), maxHp, now);
  }

  function setBar(bar, hp, maxHp, now) {
    hp = clamp(hp, 0, maxHp);
    if (!bar.known || bar.max !== maxHp) {
      bar.known = true;
      bar.max = maxHp;
      bar.shown = hp;
      bar.ghost = hp;
      bar.target = hp;
      bar.ghostAt = now + GHOST_DELAY;
      return;
    }
    if (hp > bar.target) {
      // Sudden death refill: snap both layers to the new health.
      bar.target = hp;
      bar.shown = hp;
      bar.ghost = hp;
      bar.ghostAt = now + GHOST_DELAY;
      return;
    }
    if (hp < bar.target) {
      bar.ghostAt = now + GHOST_DELAY;
      bar.ghost = Math.max(bar.ghost, bar.shown);
    }
    bar.target = hp;
  }

  function updateBars(now, dt) {
    for (const side of ['a', 'b']) {
      const b = bars[side];
      if (!b.known) continue;
      const k = 1 - Math.exp(-dt / 85);
      b.shown += (b.target - b.shown) * k;
      if (b.shown > b.ghost) b.ghost = b.shown;
      if (now >= b.ghostAt) {
        const kg = 1 - Math.exp(-dt / 190);
        b.ghost += (b.shown - b.ghost) * kg;
        if (b.ghost < b.shown) b.ghost = b.shown;
      }
      if (Math.abs(b.target - b.shown) < 0.02) b.shown = b.target;
      if (Math.abs(b.ghost - b.shown) < 0.02) b.ghost = b.shown;
    }
  }

  function cleanupSplats(now) {
    for (let i = splats.length - 1; i >= 0; i--) {
      if (now - splats[i].t0 > SPLAT_LIFE + 40) splats.splice(i, 1);
    }
  }

  function updateParticles(dt) {
    const f = dt / 1000;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      p.vy += p.grav * f;
      p.vx *= Math.exp(-p.drag * f);
      p.x += p.vx * f;
      p.y += p.vy * f;
    }
  }

  function addShake(mag, dur, now) {
    const left = S.shakeStart >= 0 ? S.shakeMag * (1 - clamp((now - S.shakeStart) / S.shakeDur, 0, 1)) : 0;
    S.shakeStart = now;
    S.shakeDur = Math.max(1, dur);
    S.shakeMag = Math.max(left, mag);
  }

  function computeShake(now) {
    shakeX = 0;
    shakeY = 0;
    if (S.shakeStart < 0) return;
    const p = clamp((now - S.shakeStart) / S.shakeDur, 0, 1);
    if (p >= 1) {
      S.shakeStart = -1;
      S.shakeMag = 0;
      return;
    }
    const env = (1 - p) * (1 - p);
    shakeX = Math.sin(now * 0.108) * S.shakeMag * env;
    shakeY = Math.cos(now * 0.147) * S.shakeMag * env * 0.7;
  }

  // Hitstop: both fighters hold their contact pose for a beat while particles, shake, bars and
  // audio run on. Rule timing never sees it; fighter timers are shifted forward when it ends.
  function startHitstop(ms, now) {
    let extra = ms;
    if (S.stopUntil >= 0 && now < S.stopUntil) {
      // Both blows land on the same frame: the heavier one sets the length.
      if (now !== S.stopFrom) return;
      extra = now + ms - S.stopUntil;
      if (extra <= 0) return;
      S.stopUntil += extra;
    } else {
      S.stopFrom = now;
      S.stopUntil = now + ms;
    }
    for (const p of pending) if (p.kind === 'thud' && p.at > now) p.at += extra;
  }

  function endHitstop() {
    for (const side of ['a', 'b']) {
      const f = fighters[side];
      for (const key of FIGHTER_TIMERS) {
        const t = f[key];
        if (t >= 0 && t < S.stopUntil) f[key] = t + (S.stopUntil - Math.max(t, S.stopFrom));
      }
    }
    S.stopFrom = -1;
    S.stopUntil = -1;
  }

  // =====================================================================
  // Effects
  // =====================================================================
  function spawnParticle(x, y, vx, vy, life, size, color, grav, drag, alpha) {
    let p = null;
    for (let i = 0; i < particles.length; i++) {
      if (!particles[i].alive) {
        p = particles[i];
        break;
      }
    }
    if (!p) {
      if (particles.length >= MAX_PARTICLES) return;
      p = {
        alive: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1,
        size: 2, color: SAND_LIGHT, grav: 260, drag: 2, alpha: 0.85,
      };
      particles.push(p);
    }
    p.alive = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.color = color;
    p.grav = grav;
    p.drag = drag;
    p.alpha = alpha;
  }

  function puffSand(x, y, n, power, biasX) {
    for (let i = 0; i < n; i++) {
      const dir = rnd() < 0.5 ? -1 : 1;
      spawnParticle(
        x + (rnd() - 0.5) * 18,
        y - rnd() * 4,
        dir * (22 + rnd() * 62) + (biasX || 0) * rnd(),
        -(48 + rnd() * 108) * power,
        380 + rnd() * 300,
        1.5 + rnd() * 2.8,
        rnd() < 0.5 ? SAND_LIGHT : SAND_SHADE,
        300,
        2.6,
        0.85,
      );
    }
  }

  function puffDust(x, y, n, power) {
    for (let i = 0; i < n; i++) {
      const dir = rnd() < 0.5 ? -1 : 1;
      spawnParticle(
        x + (rnd() - 0.5) * 40,
        y - rnd() * 9,
        dir * (30 + rnd() * 120) * power,
        -(10 + rnd() * 72) * power,
        700 + rnd() * 550,
        3.6 + rnd() * 5.4,
        rnd() < 0.55 ? mixHex(SAND_LIGHT, PARCH, 0.35) : SAND_SHADE,
        95,
        1.5,
        0.42,
      );
    }
  }

  function spawnSplat(x, y, dmg, now) {
    // Pick the lowest free stack level among splats that are still opaque and close.
    let level = 0;
    for (let guard = 0; guard < 3; guard++) {
      let occupied = false;
      for (let i = 0; i < splats.length; i++) {
        const s = splats[i];
        if (s.stack === level && now - s.t0 < 720 && Math.abs(s.baseX - x) < 44) {
          occupied = true;
          break;
        }
      }
      if (!occupied) break;
      level++;
    }
    if (level > 2) level = 2;
    const hash = (dmg * 37 + splats.length * 53) % 100;
    const splat = {
      baseX: x,
      x: x + (hash % 7) - 3,
      y: y + level * 36,
      num: dmg,
      label: String(dmg),
      hit: dmg > 0,
      r: 14.5 + Math.min(8, dmg) * 0.85,
      t0: now,
      stack: level,
      rot: (hash / 100) * TAU,
    };
    splats.push(splat);
    if (splats.length > MAX_SPLATS) splats.shift();
  }

  // =====================================================================
  // Drawing — helpers
  // =====================================================================
  function fillStroke(color, lineWidth) {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  function crowdArm(x1, y1, x2, y2, color) {
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.7;
    ctx.stroke();
  }

  function drawCrowdFig(fig, now, crowd) {
    const amp = 1 + crowd * 3.4;
    const bob = Math.sin(now * 0.0032 * fig.rate + fig.phase) * amp;
    let jump = 0;
    if (crowd > 0.62) {
      const cyc = (now * 0.001 + fig.phase * 0.83) % 4.4;
      if (cyc < 0.26) jump = Math.sin((cyc / 0.26) * Math.PI) * (2 + 4 * crowd);
    }
    const arms = crowd > fig.armAt;
    const wave = Math.sin(now * 0.007 + fig.phase) * 2.4;

    ctx.save();
    ctx.translate(fig.x, fig.base + bob - jump);
    ctx.scale(fig.scale, fig.scale);

    ctx.beginPath();
    ctx.moveTo(-8, 1);
    ctx.lineTo(-9, -13);
    ctx.quadraticCurveTo(0, -16.5, 9, -13);
    ctx.lineTo(8, 1);
    ctx.closePath();
    fillStroke(fig.color, 1.7);

    if (arms) {
      crowdArm(-7, -10, -12 - wave, -22 - wave * 0.6, fig.color);
      crowdArm(7, -10, 12 + wave, -21 + wave * 0.4, fig.color);
    }

    ctx.beginPath();
    ctx.arc(0, -21, 6.2, 0, TAU);
    fillStroke(fig.color, 1.7);

    if (fig.hat) {
      ctx.fillStyle = fig.hatColor;
      ctx.fillRect(-6.4, -29.5, 12.8, 4.4);
      ctx.fillRect(-9, -26.2, 18, 2.6);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-6.4, -29.5, 12.8, 4.4);
      ctx.strokeRect(-9, -26.2, 18, 2.6);
    }

    if (fig.flag && crowd > 0.48) {
      const a = clamp((crowd - 0.48) / 0.25, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(10, -16);
      ctx.lineTo(10, -35);
      ctx.stroke();
      ctx.strokeStyle = ADOBE_DARK;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(10, -35);
      ctx.quadraticCurveTo(17 + wave, -31, 20 + wave * 1.4, -26);
      ctx.lineTo(10, -23.5);
      ctx.closePath();
      ctx.fillStyle = fig.flagColor;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawParapet(y) {
    ctx.fillStyle = ADOBE;
    ctx.fillRect(-40, y, 1040, 11);
    ctx.fillStyle = ADOBE_DARK;
    ctx.fillRect(-40, y + 7, 1040, 4);

    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-40, y + 1.5);
    ctx.lineTo(1000, y + 1.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(42,26,20,0.45)';
    ctx.lineWidth = 2;
    for (let x = -24; x < 984; x += 92) {
      ctx.beginPath();
      ctx.moveTo(x, y + 2);
      ctx.lineTo(x, y + 11);
      ctx.stroke();
    }
  }

  function drawSkyAndTown(now, crowd) {
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-60, -60, 1080, SAND_TOP + 60);

    // Low sun behind the rooftops.
    ctx.fillStyle = 'rgba(242,166,90,0.55)';
    ctx.beginPath();
    ctx.arc(714, 116, 43, 0, TAU);
    ctx.fill();

    // Town wall that the terraces stand in front of.
    ctx.fillStyle = ADOBE_DARK;
    ctx.fillRect(-60, 156, 1080, SAND_TOP - 156 + 2);

    // Flat rooftop silhouettes along the top.
    const roofs = [
      [-50, 140, 128, 24],
      [78, 150, 96, 16],
      [206, 132, 148, 32],
      [380, 148, 122, 18],
      [522, 136, 166, 30],
      [704, 152, 108, 18],
      [836, 128, 154, 36],
    ];
    for (let i = 0; i < roofs.length; i++) {
      const r = roofs[i];
      ctx.beginPath();
      ctx.rect(r[0], r[1], r[2], r[3]);
      fillStroke(ADOBE_DARK, 2.5);
      if (i % 2 === 0) {
        ctx.beginPath();
        ctx.rect(r[0] + 16, r[1] - 8, 18, 9);
        ctx.rect(r[0] + r[2] - 46, r[1] - 7, 16, 8);
        fillStroke(ADOBE_DARK, 2);
      }
    }

    // A shadowed band where the terraces meet the wall.
    ctx.fillStyle = 'rgba(42,26,20,0.16)';
    ctx.fillRect(-60, 156, 1080, 34);

    for (let r = 0; r < crowdRows.length; r++) {
      const row = crowdRows[r];
      for (let i = 0; i < row.length; i++) drawCrowdFig(row[i], now, crowd);
      drawParapet(PARAPETS[r]);
    }
  }

  function drawSand() {
    ctx.fillStyle = sandGrad;
    ctx.fillRect(-60, SAND_TOP, 1080, STAGE.H - SAND_TOP + 60);

    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-60, SAND_TOP + 1.5);
    ctx.lineTo(1020, SAND_TOP + 1.5);
    ctx.stroke();

    // Raked lines.
    ctx.strokeStyle = 'rgba(150,110,62,0.34)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(480, 430, 292 + i * 19, 72 + i * 4, 0, 0, TAU);
      ctx.stroke();
    }

    for (let i = 0; i < pebbles.length; i++) {
      const p = pebbles[i];
      ctx.fillStyle = 'rgba(156,138,116,0.8)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r * 0.62, 0, 0, TAU);
      ctx.fill();
    }
  }

  function drawStoneRing() {
    ctx.fillStyle = 'rgba(42,26,20,0.12)';
    ctx.beginPath();
    ctx.ellipse(480, 424, 280, 58, 0, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = STONE;
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.ellipse(480, 418, 262, 46, 0, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(480, 418, 270.5, 54.5, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(480, 418, 253.5, 37.5, 0, 0, TAU);
    ctx.stroke();

    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU + 0.09;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(480 + c * 253.5, 418 + s * 37.5);
      ctx.lineTo(480 + c * 270.5, 418 + s * 54.5);
      ctx.stroke();
    }
  }

  function drawBanner(x, topY, bottomY) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, topY - 12);
    ctx.lineTo(x, bottomY + 22);
    ctx.stroke();
    ctx.strokeStyle = ADOBE_DARK;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, topY - 14, 5, 0, TAU);
    fillStroke(STONE, 2.5);

    ctx.beginPath();
    ctx.moveTo(x - 21, topY + 6);
    ctx.lineTo(x + 21, topY + 6);
    ctx.lineTo(x + 21, bottomY - 18);
    ctx.lineTo(x, bottomY);
    ctx.lineTo(x - 21, bottomY - 18);
    ctx.closePath();
    fillStroke(ADOBE_DARK, 3);

    ctx.strokeStyle = 'rgba(42,26,20,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 7, topY + 12);
    ctx.lineTo(x - 9, bottomY - 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 7, topY + 12);
    ctx.lineTo(x + 9, bottomY - 12);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, topY + 42, 8, 0, TAU);
    ctx.strokeStyle = PARCH;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 8, topY + 42);
    ctx.lineTo(x + 8, topY + 42);
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // =====================================================================
  // Drawing — fighters
  // =====================================================================
  function limb(x1, y1, x2, y2, x3, y3, width, color) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.strokeStyle = INK;
    ctx.lineWidth = width + 6;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function fist(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    fillStroke(color, 3);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 2.6, y - 2.6);
    ctx.lineTo(x + 0.4, y - 3.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1.2, y + 0.1);
    ctx.lineTo(x + 3.1, y - 0.8);
    ctx.stroke();
  }

  function foot(x, y, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, 7.4, 3.3, 0, 0, TAU);
    fillStroke(color, 2.5);
  }

  function drawBody(f) {
    const ext = f.downPose ? 0 : f.swingExt;
    const stride = f.walking ? f.stride : 0;
    const down = f.downPose;
    const raise = down ? 0 : f.raiseP;

    // Back leg and foot.
    limb(-5, -68, -12 - stride * 0.7, -36, -15 - stride, -9, 12, SKIN_SHADE);
    foot(-21 - stride, -4, SKIN_SHADE);

    // Front leg and foot.
    limb(7, -68, 14 + stride * 0.7, -36, 18 + stride, -9, 12, SKIN);
    foot(25 + stride, -4, SKIN);

    // Rear arm (behind the torso and head).
    let rex = -19, rey = -98, rfx = -6, rfy = -121;
    if (down) {
      rex = -20; rey = -100; rfx = -26; rfy = -86;
    } else if (raise > 0) {
      rex = lerp(-19, -24, raise);
      rey = lerp(-98, -124, raise);
      rfx = lerp(-6, -14, raise);
      rfy = lerp(-121, -153, raise);
    }
    limb(-6, -114, rex, rey, rfx, rfy, 9.5, SKIN_SHADE);
    fist(rfx, rfy, 6.4, SKIN_SHADE);

    // Sash tails at the back of the waist.
    limb(-18, -92, -27, -82, -23, -71, 4.5, f.sash);
    limb(-15, -92, -20, -81, -13, -69, 4, f.sash);

    // Trunks.
    ctx.beginPath();
    ctx.moveTo(-20, -91);
    ctx.lineTo(20, -91);
    ctx.lineTo(17, -63);
    ctx.lineTo(9, -59);
    ctx.lineTo(-10, -59);
    ctx.lineTo(-17, -65);
    ctx.closePath();
    fillStroke(f.sash, 3);
    ctx.strokeStyle = 'rgba(42,26,20,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, -89);
    ctx.lineTo(0, -61);
    ctx.stroke();

    // Sash band.
    ctx.beginPath();
    ctx.moveTo(-21, -96);
    ctx.lineTo(21, -96);
    ctx.lineTo(21, -89);
    ctx.lineTo(-21, -89);
    ctx.closePath();
    fillStroke(f.sash, 3);
    ctx.strokeStyle = 'rgba(42,26,20,0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-19, -93.4);
    ctx.lineTo(19, -93.4);
    ctx.stroke();

    // Torso.
    ctx.beginPath();
    ctx.moveTo(-13, -116);
    ctx.lineTo(13, -117);
    ctx.lineTo(18, -109);
    ctx.lineTo(14, -92);
    ctx.lineTo(-11, -90);
    ctx.lineTo(-15, -104);
    ctx.closePath();
    fillStroke(SKIN, 3);
    // Shaded back edge of the torso.
    ctx.beginPath();
    ctx.moveTo(-13, -116);
    ctx.lineTo(-5, -115);
    ctx.lineTo(-3, -90);
    ctx.lineTo(-11, -90);
    ctx.lineTo(-15, -104);
    ctx.closePath();
    ctx.fillStyle = SKIN_SHADE;
    ctx.fill();
    // Pec and rib hints.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(3, -108);
    ctx.quadraticCurveTo(10, -107, 16, -109);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, -100);
    ctx.quadraticCurveTo(4, -98.5, 10, -100);
    ctx.stroke();

    // Neck.
    ctx.beginPath();
    ctx.moveTo(-2, -121);
    ctx.lineTo(8, -121);
    ctx.lineTo(8, -111);
    ctx.lineTo(-3, -111);
    ctx.closePath();
    fillStroke(SKIN_SHADE, 2.5);

    // Ear.
    ctx.beginPath();
    ctx.ellipse(-8, -134, 4.2, 5, 0, 0, TAU);
    fillStroke(SKIN_SHADE, 2.5);

    // Head.
    ctx.beginPath();
    ctx.ellipse(4, -134, 14.5, 15.5, 0, 0, TAU);
    fillStroke(SKIN, 3);

    // Short dark hair across the top-back of the skull.
    ctx.beginPath();
    ctx.moveTo(-9, -142);
    ctx.quadraticCurveTo(-7, -151, 3, -152);
    ctx.quadraticCurveTo(13, -151, 18, -142);
    ctx.lineTo(13, -139);
    ctx.quadraticCurveTo(3, -145, -5, -140);
    ctx.closePath();
    ctx.fillStyle = INK;
    ctx.fill();

    // Nose.
    ctx.beginPath();
    ctx.moveTo(17, -136);
    ctx.lineTo(23, -130.5);
    ctx.lineTo(16, -127);
    ctx.closePath();
    fillStroke(SKIN, 2.4);

    // Brow.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(9, -140.5);
    ctx.lineTo(16.5, -140);
    ctx.stroke();

    if (down) {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(9.5, -139);
      ctx.lineTo(15.5, -133.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(15.5, -139);
      ctx.lineTo(9.5, -133.5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(12.5, -136.5, 1.8, 0, TAU);
      ctx.fillStyle = INK;
      ctx.fill();
    }

    // Mouth.
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, -126.5);
    ctx.lineTo(17, -126);
    ctx.stroke();

    // Front arm (guard, jab, hook, victory raise, or limp when down).
    let ex = 24, ey = -97, fx = 23, fy = -126;
    if (down) {
      ex = 22; ey = -102; fx = 27; fy = -87;
    } else if (raise > 0) {
      ex = lerp(24, 27, raise);
      ey = lerp(-97, -125, raise);
      fx = lerp(23, 16, raise);
      fy = lerp(-126, -153, raise);
    } else if (ext !== 0) {
      if (f.swingKind === 'hook') {
        ex = 24 + 44 * ext;
        ey = -97 - 14 * ext;
        fx = 23 + 92 * ext;
        fy = -126 + 12 * ext - Math.sin(Math.PI * ext) * 6;
      } else {
        ex = 24 + 50 * ext;
        ey = -97 - 4 * ext;
        fx = 23 + 105 * ext;
        fy = -126 + 20 * ext;
      }
    }
    limb(10, -114, ex, ey, fx, fy, 9.5, SKIN);
    fist(fx, fy, 7, SKIN);
  }

  // Soft shadow ellipse: the cached unit gradient scaled into place (flat fill without a context).
  function softEllipse(cx, cy, rx, ry) {
    if (!shadowGrad) {
      ctx.fillStyle = 'rgba(42,26,20,0.16)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawFighter(f, now) {
    // The low sun sits behind the crowd on the right, so shadows fall forward and to the left.
    // A soft cast shadow follows the feet through lunge and knockback; a tight dark core seats
    // the body where it meets the sand, and both stretch out along a fall.
    const fallAmount = Math.min(1, Math.abs(f.angle) / FALL_ANGLE);
    const footX = f.x + f.facing * (f.lunge - f.knock);
    if (fallAmount > 0.35) {
      softEllipse(footX + f.fallDir * 56 * fallAmount - 8, GROUND_Y + 4, 36 + 50 * fallAmount, 10);
      ctx.fillStyle = 'rgba(42,26,20,0.24)';
      ctx.beginPath();
      ctx.ellipse(footX + f.fallDir * 60 * fallAmount, GROUND_Y + 2, 18 + 34 * fallAmount, 4, 0, 0, TAU);
      ctx.fill();
    } else {
      softEllipse(footX - 10, GROUND_Y + 4, 36 + Math.abs(f.lunge) * 0.5 + 5 * f.squash * f.squashK, 8);
      ctx.fillStyle = 'rgba(42,26,20,0.24)';
      ctx.beginPath();
      ctx.ellipse(footX + f.facing * 2, GROUND_Y + 1, 24, 3.2, 0, 0, TAU);
      ctx.fill();
    }

    drawFighterPass(f, now, false);
    if (f.flashA > 0.02) {
      // Impact frame: a near-solid white silhouette held through the hitstop, then a quick fade.
      // Reduced motion keeps only a soft tint.
      const held = S.stopUntil >= 0 && S.now < S.stopUntil;
      ctx.save();
      ctx.globalAlpha = f.flashA * (S.calm ? 0.3 : held ? 0.72 : 0.5);
      drawFighterPass(f, now, true);
      ctx.restore();
    }
  }

  function drawFighterPass(f, now, flash) {
    const ext = f.downPose ? 0 : f.swingExt;
    // Lean into the punch; lean back harder (relative to its size) on the wind-up.
    const attackLean = f.facing * (ext < 0 ? 0.25 : 0.05) * ext;
    // Squash on a landed blow, stretch along the punch, compress on the wind-up. Pivot = feet.
    const k = f.squash * f.squashK;
    let sx = 1 + 0.08 * k;
    let sy = 1 - 0.11 * k;
    if (ext > 0) {
      sx *= 1 + 0.045 * ext;
      sy *= 1 - 0.02 * ext;
    } else if (ext < 0) {
      sx *= 1 + 0.2 * ext;
      sy *= 1 - 0.08 * ext;
    }
    ctx.save();
    ctx.translate(f.x + f.facing * (f.lunge - f.knock), GROUND_Y);
    ctx.rotate(f.angle + f.lean + attackLean);
    ctx.scale(f.facing * sx, sy);
    ctx.translate(0, f.bob);
    if (flash) drawFlashOverlay(f);
    else drawBody(f);
    ctx.restore();
  }

  // One compound white fill for the hit flash: overlapping subpaths are filled
  // once, so the overlay cannot pile up into a ghost of the fighter.
  function flashQuad(x1, y1, x2, y2, w) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = (-dy / len) * (w / 2);
    const ny = (dx / len) * (w / 2);
    const ax = x1 + nx, ay = y1 + ny;
    const bx = x2 + nx, by = y2 + ny;
    const cx = x2 - nx, cy = y2 - ny;
    const dx2 = x1 - nx, dy2 = y1 - ny;
    const area = ax * by - bx * ay + bx * cy - cx * by + cx * dy2 - dx2 * cy + dx2 * ay - ax * dy2;
    if (area >= 0) {
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.lineTo(dx2, dy2);
    } else {
      ctx.moveTo(ax, ay);
      ctx.lineTo(dx2, dy2);
      ctx.lineTo(cx, cy);
      ctx.lineTo(bx, by);
    }
    ctx.closePath();
  }

  function drawFlashOverlay(f) {
    const ext = f.downPose ? 0 : f.swingExt;
    const stride = f.walking ? f.stride : 0;
    let fx = 23, fy = -126, rfx = -6, rfy = -121;
    if (f.downPose) {
      fx = 27; fy = -87; rfx = -26; rfy = -86;
    } else if (f.pose === 'raise') {
      fx = 16; fy = -153; rfx = -14; rfy = -153;
    } else if (ext !== 0) {
      if (f.swingKind === 'hook') {
        fx = 23 + 92 * ext;
        fy = -126 + 12 * ext - Math.sin(Math.PI * ext) * 6;
      } else {
        fx = 23 + 105 * ext;
        fy = -126 + 20 * ext;
      }
    }
    ctx.beginPath();
    ctx.ellipse(4, -134, 16, 17, 0, 0, TAU);
    ctx.ellipse(1, -103, 21, 25, 0, 0, TAU);
    ctx.ellipse(0, -76, 21, 15, 0, 0, TAU);
    flashQuad(-8, -66, -18 - stride, -8, 19);
    flashQuad(6, -66, 22 + stride, -8, 19);
    flashQuad(10, -114, fx, fy, 17);
    flashQuad(-6, -114, rfx, rfy, 16);
    ctx.ellipse(fx, fy, 7.5, 7.5, 0, 0, TAU);
    ctx.ellipse(rfx, rfy, 7, 7, 0, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  // =====================================================================
  // Drawing — effects and bars
  // =====================================================================
  function drawSplats(now) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = 'bold 18px "Trebuchet MS", Verdana, sans-serif';
    for (let i = 0; i < splats.length; i++) {
      const s = splats[i];
      const age = now - s.t0;
      if (age < 0) continue;
      const alpha = age > SPLAT_LIFE - 240 ? clamp((SPLAT_LIFE - age) / 240, 0, 1) : 1;
      const rise = easeOutCubic(clamp(age / 900, 0, 1)) * 15;
      const pop = age < 110 ? 0.55 + 0.55 * easeOutCubic(age / 110) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y - rise);
      ctx.rotate(s.rot * 0.18);
      ctx.scale(pop, pop);

      ctx.beginPath();
      for (let k = 0; k < BLOB.length; k++) {
        const a = (k / BLOB.length) * TAU;
        const r = s.r * BLOB[k];
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r * 0.92;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      fillStroke(s.hit ? SPLAT_HIT : SPLAT_MISS, 3);

      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.strokeText(s.label, 0, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(s.label, 0, 1);
      ctx.restore();
    }
  }

  function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      const t = clamp(p.age / p.life, 0, 1);
      const r = p.size * (1 - 0.45 * t);
      if (r <= 0.1) continue;
      ctx.globalAlpha = p.alpha * (1 - t * t);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function barSegment(mirror, left, right, x0, x1) {
    if (x1 <= x0) return;
    ctx.fillRect(mirror ? right - x1 : left + x0, BAR_Y - 4, x1 - x0, 8);
  }

  function drawBar(side) {
    const bar = bars[side];
    if (!bar.known) return;
    const f = fighters[side];
    const x = clamp(f.x, 46, 914);
    const w = 64;
    const maxHp = bar.max > 0 ? bar.max : 40;
    const shown = clamp(bar.shown / maxHp, 0, 1) * w;
    const ghost = clamp(bar.ghost / maxHp, 0, 1) * w;
    const left = x - w / 2;
    const right = x + w / 2;
    const mirror = side === 'b';

    // Drop shadow then ink frame.
    ctx.fillStyle = 'rgba(42,26,20,0.35)';
    ctx.fillRect(left - 1, BAR_Y - 5, w + 6, 14);
    ctx.fillStyle = INK;
    ctx.fillRect(left - 3, BAR_Y - 7, w + 6, 14);

    // Lost-health track: red, or a dark hatch in colour-blind mode.
    ctx.fillStyle = S.cb && hatch ? hatch : HP_RED;
    barSegment(mirror, left, right, 0, w);

    // Pale ghost of the health just lost.
    if (ghost > shown) {
      ctx.fillStyle = S.cb ? GHOST_CB : PARCH;
      barSegment(mirror, left, right, shown, ghost);
    }

    // Current health: green, or near-white in colour-blind mode.
    ctx.fillStyle = S.cb ? HP_CB : HP_GREEN;
    barSegment(mirror, left, right, 0, shown);

    // Quarter ticks.
    ctx.fillStyle = 'rgba(42,26,20,0.22)';
    for (let i = 1; i < 4; i++) {
      const tx = mirror ? right - (w * i) / 4 : left + (w * i) / 4;
      ctx.fillRect(tx - 0.5, BAR_Y - 4, 1, 8);
    }
  }

  function drawBars() {
    if (!S.showBars) return;
    drawBar('a');
    drawBar('b');
  }

  // =====================================================================
  // Frame
  // =====================================================================
  function frame(view, hints, nowMs) {
    if (!ctx) return;
    const v = view && typeof view === 'object' ? view : EMPTY;
    const h = hints && typeof hints === 'object' ? hints : EMPTY_HINTS;
    const now = isNum(nowMs) ? nowMs : S.now + 16;
    let dt = S.lastNow < 0 ? 16 : clamp(now - S.lastNow, 0, 64);
    if (now < S.lastNow) dt = 0;
    S.now = now;
    S.lastNow = now;

    const crowd = clamp(numOr(h.crowd, EMPTY_HINTS.crowd), 0, 1);
    const danger = clamp(numOr(h.danger, 0), 0, 1);
    const focus = h.focus === 'menu' ? 'menu' : 'arena';
    S.calm = !!h.calm;
    S.cb = !!h.cb;

    const match = v.match && typeof v.match === 'object' ? v.match : null;
    const phase = typeof v.phase === 'string' ? v.phase : '';
    S.showBars = !!match && focus !== 'menu' && phase !== 'stake' && phase !== 'commit';

    // Pre-fight screens keep both fighters upright at their marks.
    if (focus === 'menu' || phase === 'stake' || phase === 'commit') {
      settleIdle(fighters.a);
      settleIdle(fighters.b);
    }

    // Result fallback if the event stream is late but the view already knows.
    if (phase === 'result' && match && (match.winner === 'a' || match.winner === 'b')) {
      const w = match.winner;
      if (fighters[w].pose !== 'raise' || fighters[w === 'a' ? 'b' : 'a'].pose !== 'down') {
        applyResult(w, now);
      }
    }

    // During a hitstop the fighters hold their contact pose; everything else keeps moving.
    const stopped = S.stopUntil >= 0 && now < S.stopUntil;
    if (S.stopUntil >= 0 && !stopped) endHitstop();
    if (!stopped) {
      updateFighter(fighters.a, now);
      updateFighter(fighters.b, now);
    }
    processPending(now);
    syncBars(v, now);
    updateBars(now, dt);
    updateParticles(dt);
    cleanupSplats(now);
    computeShake(now);
    if (S.calm) {
      shakeX = 0;
      shakeY = 0;
    }

    // ---------- draw ----------
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    ctx.clearRect(0, 0, STAGE.W, STAGE.H);
    ctx.fillStyle = SKY_TOP;
    ctx.fillRect(0, 0, STAGE.W, STAGE.H);

    // Camera: `cam` > 1 crops in on the ring (portrait phones, where the full 960-wide arena
    // would leave the fighters a few dozen pixels tall); the danger push-in rides on top.
    const cam = clamp(numOr(h.cam, 1), 1, 2);
    ctx.save();
    const zoom = cam * (1 + (S.calm ? 0 : 0.04 * danger));
    ctx.translate(480, 322);
    ctx.scale(zoom, zoom);
    ctx.translate(-480, -322);
    ctx.translate(shakeX, shakeY);

    drawSkyAndTown(now, crowd);
    drawSand();
    drawStoneRing();
    drawBanner(206, 126, 258);
    drawBanner(754, 120, 252);
    drawFighter(fighters.a, now);
    drawFighter(fighters.b, now);
    drawParticles();
    drawSplats(now);

    ctx.restore();

    // Bars follow the camera crop but not the shake or danger push-in, as before.
    ctx.save();
    ctx.translate(480, 322);
    ctx.scale(cam, cam);
    ctx.translate(-480, -322);
    drawBars();
    ctx.restore();

    if (focus === 'menu') {
      ctx.fillStyle = 'rgba(42,26,20,0.26)';
      ctx.fillRect(0, 0, STAGE.W, STAGE.H);
    }
    if (danger > 0.01) {
      ctx.globalAlpha = danger * 0.62;
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, STAGE.W, STAGE.H);
      ctx.globalAlpha = 1;
    }
  }

  // =====================================================================
  // Public API
  // =====================================================================
  function resize(scale) {
    pixelScale = isNum(scale) && scale > 0 ? scale : 1;
    if (!canvas) return;
    canvas.width = STAGE.W * pixelScale;
    canvas.height = STAGE.H * pixelScale;
  }

  function reset() {
    resetArena();
    S.now = 0;
    S.lastNow = -1;
    S.showBars = false;
    splats.length = 0;
    pending.length = 0;
    for (let i = 0; i < particles.length; i++) particles[i].alive = false;
  }

  reset();

  return { resize, event, frame, reset };
}
