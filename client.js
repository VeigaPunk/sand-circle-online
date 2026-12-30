// The Sand Circle — browser client. Drives the deterministic rules in logic.js on a fixed 60 Hz step
// (one rules tick every 6 steps = 10 Hz, a swing every 0.6 s), handles input on the same frame,
// and routes rule events to the renderer, the audio engine and the DOM screens.
import * as L from './logic.js';
import { createRenderer } from './src/render.js';
import { createAudio } from './src/audio.js';
import { RIVAL_LINES, DUEL_LINES, ANNOUNCER, CROWD_SHOUTS, line } from './src/content.js';
import * as UI from './src/ui.js';

const { $ } = UI;
const SAVE_KEY = 'arcade.sand-circle.save';
const PLAYER = 'player-1';
const params = new URLSearchParams(location.search);
const SPEED = Math.max(1, Math.min(8, +params.get('speed') || 1)); // debug: rules ticks per 6 frames
const STEPS_PER_TICK = 60 / L.meta.tickRate;

// ---------- persistence ----------
function loadSave() {
  const fresh = { purse: L.config.startPurse, rung: 0, best: L.config.startPurse, runs: 1, stats: null };
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && Number.isInteger(s.purse) && s.purse >= 0) return { ...fresh, ...s, purse: Math.min(1e9, s.purse), rung: Math.max(0, Math.min(L.config.ladder.length - 1, s.rung | 0)) }; } catch {}
  return fresh;
}
let save = loadSave();
function persist() {
  if (view.mode !== 'solo') return;
  save.purse = view.sides.a.purse;
  save.rung = view.phase === 'won' ? 0 : view.rung;
  if (view.phase === 'result') {
    // Apply Continue's ladder outcome now so a reload here resumes on the cleared/next rung.
    const ladder = L.config.ladder, rung = ladder[view.rung];
    if (save.purse < L.config.minStake || (rung.style === 'champion' && view.match?.winner === 'a')) save.rung = 0;
    else if (view.sides.b.purse <= 0 || (view.rival?.style === 'streak' && view.rival.winStreak >= rung.walkAfter)) save.rung = Math.min(ladder.length - 1, view.rung + 1);
  }
  save.best = Math.max(save.best, view.sides.a.purse, view.stats?.bestPurse ?? 0);
  save.stats = view.stats;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {}
}

// ---------- rules driver ----------
const ctx = { tick: 0, now: 0 };
let state = L.setup(ctx, [PLAYER]);
let view = L.viewFor(state, PLAYER, ctx);
let lastEvent = 0;
function refresh() { view = L.viewFor(state, PLAYER, ctx); }
function send(action) {
  ctx.now = ctx.tick * 1000 / L.meta.tickRate;
  if (!L.validateAction(state, PLAYER, action, ctx)) return false;
  if (action.type === 'newSession') lastEvent = 0;
  state = L.applyAction(state, PLAYER, action, ctx);
  pump();
  return true;
}
function tick() {
  ctx.tick++; ctx.now = ctx.tick * 1000 / L.meta.tickRate;
  state = L.applyAction(state, null, { type: 'tick' }, ctx);
  pump();
}
function pump() {
  refresh();
  for (const e of state.events) if (e.id > lastEvent) { lastEvent = e.id; onEvent(e); }
}

// ---------- presentation state ----------
const canvas = $('game');
const renderer = createRenderer(canvas);
const audio = createAudio();
let screen = 'loading';      // loading | title | game
let overlay = null;          // null | howto | ladder | verify
let overlayFrom = null;
const talk = { quote: '', who: '', n: 0, resultQuote: '', resultWho: '' };
const fight = { zeroRun: 0, firstBlood: false, nearDown: false, lowSide: null };
let frames = 0, fps = 60;

// ---------- comfort options (How to Play → Comfort) ----------
// Reduce motion follows the OS setting until the player picks; captions also show while muted.
const PREFS_KEY = 'arcade.sand-circle.prefs';
const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
// A touch screen as the main input: tips leave out the keyboard keys.
const touchFirst = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const prefs = (() => { try { const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; } })();
const calm = () => typeof prefs.calm === 'boolean' ? prefs.calm : !!motionQuery?.matches;
function applyPrefs() {
  document.body.classList.toggle('calm', calm());
  document.body.classList.toggle('cb', !!prefs.cb);
  for (const [id, on] of [['opt-motion', calm()], ['opt-cb', !!prefs.cb], ['opt-cap', !!prefs.captions]]) $(id).setAttribute('aria-pressed', String(on));
}
function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
  applyPrefs(); sfx('uiMove');
}
motionQuery?.addEventListener?.('change', applyPrefs);

// ---------- sound cues, with an optional caption line for the ones that carry meaning ----------
const CAPTIONS = {
  bellStart: 'Bell: fight!', bellEnd: 'The bell rings out', koThud: 'A body hits the sand', doubleKo: 'Both bodies hit the sand',
  crowdGasp: 'The crowd gasps', coins: 'Coins clink', seal: 'The seal presses down', win: 'Winning fanfare', lose: 'Losing sting',
  closingWarn: 'The crowd mutters, restless', suddenDeath: 'Drum roll: sudden death', verifyOk: 'Chime: the dice check out',
  verifyFail: 'Buzzer: the dice do not match', acceptsReset: 'Clack: accepts reset',
};
function sfx(name, opts = {}) {
  audio.cue(name, opts);
  if (!prefs.captions && !audio.muted) return;
  let text = CAPTIONS[name];
  if (name === 'crowdCheer') text = (opts.level ?? 0) >= 0.7 ? 'The crowd roars' : '';
  else if (name === 'punch') text = opts.dmg >= 6 ? 'A heavy blow lands' : '';
  if (text) UI.caption(text);
}
// Phone buzz on heavy blows and knockdowns, timed to the visual impact; off with reduced motion.
function buzz(pattern, delayMs) {
  if (calm() || typeof navigator.vibrate !== 'function') return;
  setTimeout(() => { try { navigator.vibrate(pattern); } catch {} }, delayMs);
}

// ---------- first-run coach: set a stake, accept, accept again; then the seal and Verify ----------
const COACH_KEY = 'arcade.sand-circle.coached';
let coachOn = (() => { try { return localStorage.getItem(COACH_KEY) !== '1'; } catch { return true; } })();
const coachSeen = { touched: false, shownAt: 0, result: false };
function coachDone() {
  coachOn = false; UI.hideCoach();
  try { localStorage.setItem(COACH_KEY, '1'); } catch {}
}
function coachRestart() {
  coachOn = true; Object.assign(coachSeen, { touched: false, shownAt: 0, result: false });
  try { localStorage.removeItem(COACH_KEY); } catch {}
  sfx('uiMove');
}
// Free areas where a tip can sit without covering what it explains: the arena above the portrait
// panel, the empty lower half of the rival's column in the landscape stake window, the sand
// beside the landscape result card.
const arenaSpot = () => { const { sw } = UI.stageBox($('stage')); return { x: 0, y: 0, w: sw, h: sw * 540 / 960 }; };
const stakeSpot = () => portrait ? arenaSpot() : UI.stageBox($('side-b'));
const resultSpot = () => {
  if (portrait) return arenaSpot();
  const r = UI.stageBox($('result-card'));
  return { x: r.x + r.w + 4, y: r.y, w: r.sw - r.x - r.w - 8, h: r.h };
};
function updateCoach(now) {
  if (!coachOn || screen !== 'game' || overlay || view.mode !== 'solo' || !$('confirm').hidden) return UI.hideCoach();
  const ph = view.phase, a = view.sides.a, rival = view.sides.b.name.split(' ')[0];
  if (coachSeen.result && ph !== 'result') return coachDone();
  if (ph === 'stake') {
    if (view.stage === 1 && a.accept < 1) {
      if (!view.terms.ok) return UI.coach(1, 3, `${view.terms.reason} Change your stake until the terms are agreeable.`, $('sa-wager'), stakeSpot(), true);
      if (!coachSeen.shownAt) coachSeen.shownAt = now;
      if (!coachSeen.touched && now - coachSeen.shownAt < 6000) return UI.coach(1, 3, `Set your stake: the coins you risk. Use − and +${touchFirst ? '' : ' (or ↑ ↓)'}. The winner takes the whole pot in the middle.`, $('sa-wager'), stakeSpot(), true);
      return UI.coach(2, 3, `Happy with ${a.stake}? Accept. ${rival} accepts too when the terms suit.`, $('sa-accept'), stakeSpot(), true);
    }
    if (view.stage === 2 && a.accept < 2) return UI.coach(3, 3, 'Are you sure? Accept once more to seal the deal. Change a stake now and both accepts reset.', $('sa-accept'), stakeSpot(), true);
    return UI.hideCoach();
  }
  if (ph === 'commit' || ph === 'intro') return UI.coach(0, 0, 'This fingerprint locks the dice before the bell: nobody can change them now.', $('seal-card'));
  if (ph === 'result') { coachSeen.result = true; return UI.coach(0, 0, 'Verify replays every roll from the revealed seed and proves the fight was fair.', $('btn-verify'), resultSpot()); }
  UI.hideCoach();
}

// ---------- walk away (confirm-guarded) ----------
// True when no stake the player can cover satisfies the rival (e.g. Nell's doubled stake wants
// more than the whole purse): the only ways on are walking away or the idle close.
function anyStakeWorks(v) {
  const { min, max } = v.limits.a;
  const okAt = n => L.termsFor({ ...v, sides: { ...v.sides, a: { ...v.sides.a, stake: n } } }).ok;
  return max >= min && (okAt(min) || okAt(max));
}
function stakeDeadEnd() {
  return view.phase === 'stake' && !view.terms.ok && view.mode === 'solo' && !anyStakeWorks(view);
}
// A saved purse that cannot meet the saved rival's opening terms (4 coins against Nell, who wants
// 5 matched) would loop through the same dead end on every Play; like an empty purse, it restarts
// the ladder with a fresh purse. Read-only use of the rules (a scratch session), no rule change.
function rungPlayable(purse, rung) {
  if (purse < L.config.minStake) return false;
  const c = { tick: 0, now: 0 };
  const s = L.applyAction(L.setup(c, [PLAYER]), PLAYER, { type: 'newSession', mode: 'solo', purse, rung }, c);
  return anyStakeWorks(L.viewFor(s, PLAYER, c));
}
function askWalkAway() {
  if (view.phase !== 'stake' || !$('confirm').hidden) return;
  const duel = view.mode === 'duel';
  $('confirm-text').textContent = duel
    ? 'Leave the duel? Both purses start fresh next time.'
    : `Walk away with ${view.sides.a.purse} coins? Your purse and your place on the ladder (rung ${view.rung + 1}, ${view.sides.b.name}) are saved.`;
  $('confirm-yes').textContent = duel ? 'Leave' : 'Walk away';
  $('confirm').hidden = false; UI.hideCoach();
  $('stake-panel').inert = true; $('stake-panel').style.pointerEvents = 'none';
  $('confirm-no').focus();
  sfx('uiMove');
}
function closeConfirm() {
  if ($('confirm').hidden) return false;
  $('confirm').hidden = true;
  $('stake-panel').inert = false; $('stake-panel').style.pointerEvents = '';
  if ($('btn-leave').offsetParent) { tabbing = true; $('btn-leave').focus({ preventScroll: true }); } else document.activeElement?.blur?.();
  return true;
}
function confirmWalkAway() {
  closeConfirm();
  if (view.mode === 'duel') return toTitle();
  send({ type: 'walkAway' });
}

function say(key, vars = {}, rung = view.rung) {
  if (view.mode === 'duel') return '';
  const rival = L.config.ladder[rung];
  const text = line(RIVAL_LINES[rival?.id]?.[key], talk.n++, { you: 'friend', ...vars });
  if (text) { talk.quote = text; talk.who = rival.name; }
  return text;
}
function announce(key, vars) { const t = line(ANNOUNCER[key], talk.n++, vars); UI.callout(t, 2400); return t; }
function randomSecret() { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0]; }
function parseSecret(text) { const t = String(text).trim(); return /^\d{1,10}$/.test(t) && +t <= 4294967295 ? +t : randomSecret(); }
function rollSecrets() { $('sa-secret').value = randomSecret(); $('sb-secret').value = randomSecret(); }

// ---------- events from the rules ----------
function onEvent(e) {
  renderer.event(e, performance.now());
  switch (e.kind) {
    case 'session':
      UI.resetStakeBumps(); rollSecrets(); talk.quote = ''; talk.termsOk = true; say('greet'); audio.setScene('stake'); break;
    case 'rival':
      talk.termsOk = true; say('greet'); UI.callout(`New rival steps into the circle: ${view.sides.b.name}`, 2600); sfx('crowdCheer', { level: 0.5 });
      persist(); break; // a reload now resumes on the rival who is actually next
    case 'rungCleared': {
      const gone = L.config.ladder[e.rung];
      const bye = view.mode === 'solo' ? line(RIVAL_LINES[gone.id]?.[e.reason === 'walked' ? 'walk' : 'broke'], talk.n++, { you: 'friend' }) : '';
      UI.banner(e.reason === 'walked' ? 'HE WALKS!' : 'CLEANED OUT!', bye ? `${gone.name}: “${bye}”` : `${gone.name} leaves the ladder`, '', 3200);
      sfx('coins'); break;
    }
    case 'stake':
      if (e.side === 'b' && view.mode === 'solo') sfx('stakeUp', { side: 'b' });
      break;
    case 'acceptsReset':
      UI.flashReset(); sfx('acceptsReset'); break;
    case 'accept':
      sfx(e.level === 2 ? 'acceptSure' : 'accept', { side: e.side });
      if (e.side === 'b' && view.mode === 'solo') say(e.level === 2 ? 'sure' : 'accept', { stake: view.sides.b.stake });
      break;
    case 'stage2':
      sfx('uiSelect'); break;
    case 'commit': {
      const a = parseSecret($('sa-secret').value);
      const b = view.mode === 'duel' ? parseSecret($('sb-secret').value) : randomSecret();
      sfx('seal');
      send({ type: 'secret', side: 'a', value: a });
      send({ type: 'secret', side: 'b', value: b });
      break;
    }
    case 'fingerprint':
      $('seal-fp').textContent = e.fingerprint;
      Object.assign(fight, { zeroRun: 0, firstBlood: false, nearDown: false });
      UI.renderTicker(view, true);
      sfx('seal', { delay: 0.12 }); audio.setScene('fight'); sfx('crowdCheer', { level: 0.35, delay: 0.3 });
      break;
    case 'fightStart':
      if (e.sd) UI.banner('SUDDEN DEATH', 'First to drop loses', 'red', 1300); else UI.banner('FIGHT!', '', '', 1000);
      sfx('bellStart'); fight.zeroRun = 0; fight.nearDown = false; break;
    case 'round': onRound(e); break;
    case 'ko':
      if (e.loser === 'double') { UI.banner('DOUBLE KNOCKOUT!', 'Both fighters are down', 'red', 2000); sfx('doubleKo'); announce('doubleKo'); }
      else { const down = view.sides[e.loser].name; UI.banner('K.O.!', down === 'You' ? 'You are down' : `${down} is down`, '', 2000); sfx('koThud'); announce('ko', { name: view.sides[e.loser === 'a' ? 'b' : 'a'].name }); }
      sfx('crowdCheer', { level: 1, delay: 0.15 }); buzz([30, 40, 30], 180); break;
    case 'suddenDeath':
      UI.banner('SUDDEN DEATH', `Both back up at ${L.config.suddenDeathHp} health`, 'red', 2200); announce('suddenDeath'); sfx('suddenDeath'); break;
    case 'result': {
      const youWin = e.winner === 'a';
      talk.resultQuote = ''; talk.resultWho = '';
      if (view.mode === 'duel') { const who = e.winner === 'a' ? 'left' : 'right'; talk.resultQuote = line(DUEL_LINES[who].win, talk.n++); talk.resultWho = view.sides[e.winner].name; }
      else { talk.resultQuote = say(youWin ? 'lose' : 'win'); talk.resultWho = view.sides.b.name; }
      sfx(youWin || view.mode === 'duel' ? 'win' : 'lose', { delay: 0.2 }); sfx('bellEnd');
      if (youWin || view.mode === 'duel') sfx('coins', { delay: 0.7 });
      audio.setScene('result'); persist();
      UI.renderResult(view, talk.resultQuote, talk.resultWho);
      break;
    }
    case 'won': sfx('win'); sfx('crowdCheer', { level: 1 }); persist(); break;
    case 'busted': sfx('lose'); persist(); break;
    case 'closingSoon': sfx('closingWarn'); UI.callout('The crowd is getting restless. Make a deal or the circle closes.', 3000); break;
    case 'closed': sfx(e.reason === 'walked' ? 'coins' : 'closingWarn'); persist(); break;
    case 'duelOver': sfx('win'); break;
  }
}

function onRound(e) {
  const delay = 0.18;
  for (const side of ['a', 'b']) {
    const dmg = e[side].dmg;
    if (dmg > 0) sfx('punch', { dmg, side, delay: delay + (side === 'b' ? 0.015 : 0) });
    else sfx('whiff', { side, delay: delay + (side === 'b' ? 0.02 : 0) });
  }
  const m = view.match, maxHp = m.maxHp;
  const both0 = e.a.dmg === 0 && e.b.dmg === 0;
  fight.zeroRun = both0 ? fight.zeroRun + 1 : 0;
  if (Math.max(e.a.dmg, e.b.dmg) >= 6) { sfx('crowdCheer', { level: 0.7, delay }); buzz(14, delay * 1000); }
  if (!fight.firstBlood && (e.a.dmg || e.b.dmg)) { fight.firstBlood = true; if (!e.sd) announce('firstBlood'); }
  else if (fight.zeroRun === 4) announce('zeros');
  else if (fight.zeroRun >= 2 && fight.zeroRun % 2 === 0) UI.callout(line(CROWD_SHOUTS, talk.n++), 1100);
  const low = Math.min(e.hpA, e.hpB);
  if (!fight.nearDown && low > 0 && low <= maxHp * 0.25) { fight.nearDown = true; sfx('crowdGasp', { delay }); announce('nearDown', { name: view.sides[e.hpA <= e.hpB ? 'a' : 'b'].name }); }
  UI.renderTicker(view);
}

// ---------- screens ----------
function sectionFor(phase) {
  switch (phase) {
    case 'stake': return [['scr-stake'], 'stake'];
    case 'commit': case 'intro': return [['scr-seal'], 'seal'];
    case 'fight': case 'ko': case 'suddenDeath': return [[], 'fight'];
    case 'result': return [['scr-result'], 'result'];
    default: return [['scr-end'], 'end'];
  }
}
let lastLayout = '';
function layout() {
  let list, data;
  if (screen === 'loading') [list, data] = [['scr-loading'], 'loading'];
  else if (screen === 'title') [list, data] = [['scr-title'], 'title'];
  else [list, data] = sectionFor(view.phase);
  if (overlay) list = [`scr-${overlay}`];
  const key = list.join() + data + view.phase;
  if (key === lastLayout) return;
  lastLayout = key;
  closeConfirm();
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  UI.showScreens(list, data);
  $('stage').toggleAttribute('data-overlay', !!overlay);
  const inBout = screen === 'game' && !overlay && ['commit', 'intro', 'fight', 'ko', 'suddenDeath', 'result'].includes(view.phase);
  $('hud').hidden = !inBout;
  $('ticker').hidden = !(inBout && view.phase !== 'result');
  if (screen !== 'game' || overlay) { UI.hideBanner(); UI.hideCallout(); }
  if (screen === 'game' && !overlay && view.phase === 'stake') audio.setScene('stake');
  if (screen === 'game' && ['won', 'busted', 'closed', 'over'].includes(view.phase)) { UI.renderEnd(view, save, view.mode === 'solo' && view.phase !== 'won' && !rungPlayable(save.purse, save.rung)); audio.setScene('title'); }
  if (screen === 'title') renderTitle();
  if (screen === 'game' && !overlay) {
    if (view.phase === 'result') $('res-title').focus({ preventScroll: true });
    else if (['won', 'busted', 'closed', 'over'].includes(view.phase)) $('end-title').focus({ preventScroll: true });
  }
}
function renderTitle() {
  const r = L.config.ladder[save.rung];
  $('title-purse').textContent = save.purse < L.config.minStake
    ? `Out of coins. Play starts a fresh purse of ${L.config.startPurse}.`
    : !rungPlayable(save.purse, save.rung)
      ? `Purse ${save.purse} is too small for ${r.name}. Play starts a fresh purse of ${L.config.startPurse}.`
      : `Purse ${save.purse} coins · Rung ${save.rung + 1}: ${r.name} · Best ${save.best}`;
}
let overlayTrigger = null;
function openOverlay(name) {
  overlayFrom = screen; overlay = name; sfx('uiSelect');
  overlayTrigger = document.activeElement;
  if (name === 'ladder') UI.renderLadder(L.config.ladder, screen === 'game' && view.mode === 'solo' ? view.rung : save.rung, screen === 'game' && view.mode === 'solo' ? view.sides.b.purse : null);
  if (name === 'verify') {
    const check = L.verifyMatch(view.match);
    UI.renderVerify(view, check, L.sha256Hex(view.match.seed));
    sfx(check.ok ? 'verifyOk' : 'verifyFail', { delay: 0.1 });
  }
  layout();
  document.querySelector(`#scr-${name} h2`)?.focus({ preventScroll: true });
}
function closeOverlay() {
  if (!overlay) return;
  overlay = null; sfx('uiBack'); lastLayout = ''; layout();
  const t = overlayTrigger; overlayTrigger = null;
  const fallback = ['btn-leave', 'btn-verify', 'btn-end-verify', 'btn-continue', 'start'].map($).find(el => el.offsetParent);
  const target = t && t.isConnected && t.offsetParent ? t : fallback;
  if (target instanceof HTMLButtonElement) tabbing = true;
  target?.focus({ preventScroll: true });
}

function startSolo() {
  audio.unlock();
  const fresh = !rungPlayable(save.purse, save.rung);
  if (fresh) { save.purse = L.config.startPurse; save.rung = 0; save.runs = (save.runs || 1) + 1; }
  screen = 'game'; overlay = null;
  send({ type: 'newSession', mode: 'solo', purse: save.purse, rung: save.rung, ...(save.stats ? { stats: save.stats } : {}) });
  sfx('uiSelect'); persist(); lastLayout = ''; layout();
}
function startDuel() {
  audio.unlock(); screen = 'game'; overlay = null;
  send({ type: 'newSession', mode: 'duel', purse: L.config.duelPurse, purseB: L.config.duelPurse });
  sfx('uiSelect'); lastLayout = ''; layout();
}
function toTitle() {
  persist(); screen = 'title'; overlay = null; audio.setScene('title'); sfx('uiBack');
  state = L.setup(ctx, [PLAYER]); lastEvent = 0; refresh(); lastLayout = ''; layout();
}

// ---------- input ----------
const repeatAt = { a: 0, b: 0 };
function stake(side, delta, repeat = false) {
  if (view.phase !== 'stake') return;
  // A held key repeats at most ~14 times a second, so the amount does not overshoot and the
  // accept lamps and reset sound do not chatter.
  if (repeat) { const t = performance.now(); if (t - repeatAt[side] < 70) return; repeatAt[side] = t; }
  const cur = view.sides[side].stake;
  if (send({ type: 'stake', side, amount: cur + delta })) { sfx(delta > 0 ? 'stakeUp' : 'stakeDown', { side }); if (side === 'a') coachSeen.touched = true; }
}
function accept(side) {
  if (view.phase !== 'stake') return;
  if (!send({ type: 'accept', side })) sfx('uiBack');
  else if (side === 'a') coachSeen.touched = true;
}
function continueOn() { if (view.phase === 'result') { send({ type: 'continue' }); sfx('uiSelect'); } }

const ACT_KEYS = ['Enter', 'Space', 'KeyD', 'ArrowLeft', 'Escape', 'KeyV'];
let tabbing = false; // true after Tab, false after any pointer press
addEventListener('keydown', e => {
  audio.unlock();
  const typing = e.target instanceof HTMLInputElement;
  if (typing && e.key !== 'Enter' && e.key !== 'Escape') return;
  if (typing) { e.target.blur(); e.preventDefault(); return; }
  const k = e.code;
  if (e.repeat && ACT_KEYS.includes(k)) { if (k !== 'Escape' && k !== 'KeyV') e.preventDefault(); return; } // a held key never double-accepts
  // The walk-away question owns the keyboard: Esc stays, Enter/Space press the focused choice.
  if (!$('confirm').hidden) {
    if (k === 'Tab') { e.preventDefault(); (document.activeElement === $('confirm-yes') ? $('confirm-no') : $('confirm-yes')).focus(); }
    else if (k === 'Escape') { e.preventDefault(); closeConfirm(); sfx('uiBack'); }
    else if (k === 'Enter' || k === 'Space') { e.preventDefault(); document.activeElement === $('confirm-yes') ? confirmWalkAway() : (closeConfirm(), sfx('uiBack')); }
    else if (k === 'KeyM') toggleMute();
    return;
  }
  // A button reached with Tab takes Enter/Space itself (native click), so focus and action agree.
  // Focus left behind by a mouse or touch press does not: Enter still means the screen's action.
  if (k === 'Tab') tabbing = true;
  const fb = document.activeElement;
  if ((k === 'Enter' || k === 'Space') && tabbing && (fb instanceof HTMLButtonElement && !fb.disabled || fb?.tagName === 'SUMMARY') && $('stage').contains(fb)) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(k)) e.preventDefault();
  if (k === 'KeyM') return toggleMute();
  if (overlay) { if (k === 'Escape' || k === 'Enter' || k === 'Space' || (overlay === 'verify' && k === 'KeyV')) { e.preventDefault(); closeOverlay(); } return; }
  if (screen === 'title') { if (k === 'Enter' || k === 'Space') { e.preventDefault(); startSolo(); } return; }
  if (screen !== 'game') return;
  const step = e.shiftKey ? 10 : 1, ph = view.phase, rep = e.repeat;
  if (ph === 'stake') {
    if (view.mode === 'duel') {
      if (k === 'KeyW') stake('a', step, rep); else if (k === 'KeyS') stake('a', -step, rep); else if (k === 'KeyD') accept('a');
      else if (k === 'ArrowUp') stake('b', step, rep); else if (k === 'ArrowDown') stake('b', -step, rep); else if (k === 'ArrowLeft') accept('b');
    } else {
      if (k === 'ArrowUp' || k === 'KeyW') stake('a', step, rep); else if (k === 'ArrowDown' || k === 'KeyS') stake('a', -step, rep);
      else if (k === 'Enter' || k === 'Space' || k === 'KeyD') { e.preventDefault(); accept('a'); }
    }
    if (k === 'Escape') askWalkAway();
    if (k === 'KeyV' && view.match?.done) openOverlay('verify');
  } else if (ph === 'result') {
    if (k === 'Enter' || k === 'Space') { e.preventDefault(); continueOn(); } else if (k === 'KeyV') openOverlay('verify');
  } else if (['won', 'busted', 'closed', 'over'].includes(ph)) {
    if (k === 'Enter' || k === 'Space') { e.preventDefault(); view.mode === 'duel' ? startDuel() : startSolo(); }
    else if (k === 'KeyV' && view.match?.done) openOverlay('verify'); else if (k === 'Escape') toTitle();
  }
});
addEventListener('pointerdown', () => { tabbing = false; audio.unlock(); }, { capture: true });
$('stage').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (!$('confirm').hidden && !b.closest('#confirm')) return;
  if (b.dataset.stake) { const [side, d] = b.dataset.stake.split(':'); stake(side, +d); }
  else if (b.dataset.accept) accept(b.dataset.accept);
  else if (b.dataset.reroll) { $(`s${b.dataset.reroll}-secret`).value = randomSecret(); sfx('uiMove'); }
  else if (b.hasAttribute('data-back')) closeOverlay();
});
const editSecret = e => { const v = e.target.value.replace(/\D/g, '').slice(0, 10); e.target.value = v && Number(v) > 4294967295 ? '4294967295' : v; };
$('sa-secret').addEventListener('input', editSecret);
$('sb-secret').addEventListener('input', editSecret);
const on = (id, fn) => $(id).addEventListener('click', fn);
on('start', startSolo); on('btn-duel', startDuel);
on('btn-howto', () => openOverlay('howto')); on('btn-ladder', () => openOverlay('ladder')); on('btn-ladder2', () => openOverlay('ladder'));
on('btn-leave', askWalkAway); on('btn-endduel', () => send({ type: 'endDuel' }));
on('confirm-yes', confirmWalkAway); on('confirm-no', () => { closeConfirm(); sfx('uiBack'); });
on('opt-motion', () => setPref('calm', !calm())); on('opt-cb', () => setPref('cb', !prefs.cb)); on('opt-cap', () => setPref('captions', !prefs.captions));
on('opt-coach', coachRestart);
on('coach-skip', () => { coachDone(); sfx('uiBack'); });
on('btn-last', () => openOverlay('verify')); on('btn-verify', () => openOverlay('verify')); on('btn-end-verify', () => openOverlay('verify'));
on('btn-continue', continueOn);
on('btn-end-again', () => view.mode === 'duel' ? startDuel() : startSolo()); on('btn-end-title', toTitle);
on('btn-copy', () => { navigator.clipboard?.writeText(view.match?.seed ?? '').catch(() => {}); $('btn-copy').textContent = 'Copied'; setTimeout(() => { $('btn-copy').textContent = 'Copy seed'; }, 1200); });
on('mute', toggleMute);
function toggleMute() { audio.setMuted(!audio.muted); $('mute').classList.toggle('off', audio.muted); try { localStorage.setItem('arcade.sand-circle.muted', audio.muted ? '1' : '0'); } catch {} }
try { if (localStorage.getItem('arcade.sand-circle.muted') === '1') { audio.setMuted(true); $('mute').classList.add('off'); } } catch {}
applyPrefs();

// ---------- where the page runs: the Android app, the OpenGame workspace or the public site ----------
// The app serves its bundled files from the WebView asset host; the workspace serves the play page
// under /api/games/<id>/play/. The Android app link on the title screen is for the public site only.
const inApp = location.hostname === 'appassets.androidplatform.net';
const inWorkspace = /\/api\/games\/[^/]+\/play\//.test(location.pathname);
$('app-link').hidden = inApp || inWorkspace;
if (inApp) $('title-note').textContent = 'Play coins only. They live in this app and nowhere else.';

// Android Back (the app asks this before leaving): does what Esc does where Esc does something
// and returns true; elsewhere returns false and the app goes to the background.
window.sandCircleBack = () => {
  if (!$('confirm').hidden) { closeConfirm(); sfx('uiBack'); return true; }
  if (overlay) { closeOverlay(); return true; }
  if (screen !== 'game') return false;
  if (view.phase === 'stake') { askWalkAway(); return true; }
  if (['won', 'busted', 'closed', 'over'].includes(view.phase)) { toTitle(); return true; }
  return false;
};

// ---------- layout ----------
let portrait = false;
const fit = () => { portrait = UI.fitStage(s => renderer.resize(s)); };
addEventListener('resize', fit); fit();

// ---------- loop: fixed 60 Hz step, rules tick every 6 steps ----------
let acc = 0, last = performance.now(), stepCount = 0, fpsFrames = 0, fpsT = last;
function hints() {
  const m = view.match, inBout = screen === 'game' && ['intro', 'fight', 'ko', 'suddenDeath', 'result'].includes(view.phase) && m;
  let crowd = screen === 'title' ? 0.12 : 0.2, danger = 0;
  if (inBout) {
    const frac = Math.min(m.hp.a, m.hp.b) / (m.maxHp || 1);
    crowd = Math.min(1, 0.3 + 0.7 * (1 - frac) + (m.suddenDeaths ? 0.25 : 0) + (view.phase === 'ko' ? 0.3 : 0));
    danger = Math.min(1, Math.max(0, (0.45 - frac) / 0.45) + (m.suddenDeaths ? 0.45 : 0));
    if (view.phase === 'result') danger = 0;
  }
  const focus = screen === 'game' && view.phase !== 'stake' && !['won', 'busted', 'closed', 'over'].includes(view.phase) ? 'arena' : 'menu';
  return { crowd, danger, focus, winner: view.phase === 'result' ? m?.winner ?? null : null, calm: calm(), cb: !!prefs.cb, cam: portrait ? 1.45 : 1 };
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, now - last); last = now; fpsFrames++;
  if (now - fpsT >= 1000) { fps = fpsFrames; fpsFrames = 0; fpsT = now; }
  acc += dt;
  while (acc >= 1000 / 60) {
    acc -= 1000 / 60; stepCount++; frames++;
    if (screen === 'game' && stepCount % STEPS_PER_TICK === 0 && !overlay && $('confirm').hidden && !['won', 'busted', 'closed', 'over'].includes(view.phase)) for (let i = 0; i < SPEED; i++) tick();
  }
  const h = hints();
  audio.setCrowd(h.crowd); audio.setDanger(h.danger);
  layout();
  if (screen === 'game' && !overlay) {
    if (view.phase === 'stake') {
      if (view.terms.ok !== talk.termsOk) { talk.termsOk = view.terms.ok; if (!view.terms.ok) say('terms'); }
      const round = `${view.rung}:${view.match?.no ?? 0}`;
      if (round !== talk.stakeRound) {
        talk.stakeRound = round;
        if (view.mode === 'solo' && view.rival?.style === 'double' && view.rival.lossStreak > 0 && view.match?.done) say('doubled', { stake: view.sides.b.stake });
      }
      UI.renderStake(view, { quote: talk.quote, quoteWho: talk.who, tickRate: L.meta.tickRate, deadEnd: stakeDeadEnd() });
    }
    if (!$('hud').hidden) UI.renderHud(view);
  }
  updateCoach(now);
  renderer.frame(view, h, now);
}

// ---------- self tests (invariants from design/plan.md) ----------
function runSelfTests() {
  const out = {}, c = { tick: 0, now: 0 };
  const act = (s, a) => (L.validateAction(s, PLAYER, a, c) ? L.applyAction(s, PLAYER, a, c) : s);
  const tk = s => { c.tick++; c.now = c.tick * 100; return L.applyAction(s, null, { type: 'tick' }, c); };
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const duelMatch = (sa, sb) => {
    let s = L.setup(c, [PLAYER]);
    s = act(s, { type: 'newSession', mode: 'duel', purse: 50, purseB: 50 });
    s = act(s, { type: 'stake', side: 'a', amount: 5 }); s = act(s, { type: 'stake', side: 'b', amount: 5 });
    for (const side of ['a', 'b', 'a', 'b']) s = act(s, { type: 'accept', side });
    s = act(s, { type: 'secret', side: 'a', value: sa }); s = act(s, { type: 'secret', side: 'b', value: sb });
    const rounds = [];
    for (let i = 0; i < 20000 && s.phase !== 'result'; i++) { const seen = s.serial; s = tk(s); for (const e of s.events) if (e.id > seen && e.kind === 'round') rounds.push(e); }
    return { s, rounds };
  };
  try {
    const { s, rounds } = duelMatch(1234567, 7654321);
    const st = s.match.stats;
    out.identicalFighters = { pass: same(st.a, st.b) && same(st.a, L.config.fighter), detail: `A ${JSON.stringify(st.a)} B ${JSON.stringify(st.b)}` };
    const allBoth = s.match.log.length > 0 && s.match.log.every(e => e.a && e.b && Number.isInteger(e.a.dmg) && Number.isInteger(e.b.dmg) && e.a.u.length === 2 && e.b.u.length === 2);
    const eventsBoth = rounds.length === s.match.log.length && rounds.every(e => e.a && e.b);
    out.simultaneousSwings = { pass: allBoth && eventsBoth, detail: `${s.match.log.length} rounds, each with one swing per side resolved together` };
    const ver = L.verifyMatch(s.match), rep = L.replayFight(s.match.seed);
    const liveOk = view.match?.done ? L.verifyMatch(view.match).ok : true;
    out.replayEqualsOriginal = { pass: ver.ok && same(rep.log, s.match.log) && rep.winner === s.match.winner && liveOk, detail: `replay ${rep.rounds} rounds winner ${rep.winner}; live match ${view.match?.done ? (liveOk ? 'verified' : 'FAILED') : 'n/a'}` };
  } catch (err) { out.identicalFighters = out.simultaneousSwings = out.replayEqualsOriginal = { pass: false, detail: String(err) }; }
  try {
    let s = L.setup(c, [PLAYER]);
    s = act(s, { type: 'newSession', mode: 'duel', purse: 50, purseB: 50 });
    s = act(s, { type: 'accept', side: 'a' }); s = act(s, { type: 'accept', side: 'b' });
    const stage2 = s.stage === 2;
    s = act(s, { type: 'accept', side: 'a' });
    const before = [s.sides.a.accept, s.sides.b.accept];
    s = act(s, { type: 'stake', side: 'b', amount: s.sides.b.stake + 3 });
    const reset1 = s.sides.a.accept === 0 && s.sides.b.accept === 0 && s.stage === 1;
    s = act(s, { type: 'accept', side: 'a' });
    s = act(s, { type: 'stake', side: 'a', amount: s.sides.a.stake - 1 });
    const reset2 = s.sides.a.accept === 0 && s.sides.b.accept === 0;
    out.acceptsResetOnStakeChange = { pass: stage2 && before[0] === 2 && reset1 && reset2, detail: `before change ${before.join('/')}, after: stage ${s.stage}, accepts ${s.sides.a.accept}/${s.sides.b.accept}` };
  } catch (err) { out.acceptsResetOnStakeChange = { pass: false, detail: String(err) }; }
  try {
    let bad = '', checked = 0, seed = 99;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const okCoins = s => [s.sides.a.purse, s.sides.b.purse, s.sides.a.stake, s.sides.b.stake].every(n => Number.isInteger(n) && n >= 0) && (!s.match?.pot || s.match.pot === s.match.stakes.a + s.match.stakes.b);
    for (let run = 0; run < 12 && !bad; run++) {
      let s = L.setup(c, [PLAYER]);
      s = act(s, { type: 'newSession', mode: run % 3 ? 'solo' : 'duel', purse: 5 + run * 7, purseB: 20, rung: run % 4 });
      for (let t = 0; t < 2500 && !bad && !['won', 'busted', 'closed', 'over'].includes(s.phase); t++) {
        s = tk(s);
        const r = rnd(), side = s.mode === 'duel' && r > 0.5 ? 'b' : 'a';
        if (s.phase === 'stake') s = r < 0.3 ? act(s, { type: 'stake', side, amount: Math.floor(rnd() * 80) }) : act(s, { type: 'accept', side });
        else if (s.phase === 'commit') { s = act(s, { type: 'secret', side: 'a', value: Math.floor(rnd() * 4294967295) }); s = act(s, { type: 'secret', side: 'b', value: Math.floor(rnd() * 4294967295) }); }
        else if (s.phase === 'result') s = act(s, { type: 'continue' });
        checked++;
        if (!okCoins(s)) bad = `run ${run} tick ${t}: ${JSON.stringify(s.sides)}`;
      }
    }
    if (!okCoins(state)) bad = bad || 'live state has a negative purse';
    out.coinsNeverNegative = { pass: !bad, detail: bad || `${checked} random-policy steps over 12 sessions, all purses and stakes integers >= 0` };
  } catch (err) { out.coinsNeverNegative = { pass: false, detail: String(err) }; }
  return out;
}

// ---------- test hook ----------
const PHASE_MAP = { won: 'win', over: 'win', busted: 'loss', closed: 'loss' };
window.__omGame = {
  getState: () => ({
    phase: screen === 'loading' ? 'loading' : screen === 'title' ? 'ready' : PHASE_MAP[view.phase] ?? 'playing',
    screen, overlay, logicPhase: view.phase, mode: view.mode, selfId: PLAYER, result: view.result,
    players: { [PLAYER]: { connected: true, x: 0, z: 0 } },
    stage: view.stage, rung: view.rung,
    sides: { a: { ...view.sides.a, secret: undefined }, b: { ...view.sides.b, secret: undefined } },
    terms: view.terms,
    match: view.match && { no: view.match.no, round: view.match.round, hp: view.match.hp, maxHp: view.match.maxHp, winner: view.match.winner, pot: view.match.pot, suddenDeaths: view.match.suddenDeaths, fingerprint: view.match.fingerprint, revealed: view.match.revealed },
    purse: save.purse,
  }),
  getStats: () => ({ fps, tick: state.tick, frames, entities: view.match?.log.length ?? 0, drawCalls: 1 }),
  sendAction: a => { if (screen !== 'game') (a?.mode === 'duel' ? startDuel : startSolo)(); return send(a); },
  runSelfTests,
};

// ---------- boot: short preloader, then title ----------
refresh();
requestAnimationFrame(frame);
const bootStart = performance.now();
(function preload() {
  const p = Math.min(1, (performance.now() - bootStart) / 650);
  $('loadbar').style.width = `${Math.round(p * 100)}%`;
  if (p < 1) return requestAnimationFrame(preload);
  screen = 'title'; lastLayout = ''; layout();
  if (params.has('autostart')) startSolo();
})();
