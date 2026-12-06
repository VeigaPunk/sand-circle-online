// DOM screens for The Sand Circle: stake window, HUD, ticker, banners, result, verify, ladder, end card.
// Pure presentation: reads the logic view, never mutates it. Controller logic lives in ../client.js.

export const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const short = name => String(name).split(' ')[0];
export const fpShort = fp => fp ? `${fp.slice(0, 10)}…${fp.slice(-6)}` : '';
const coins = n => `${n} coin${n === 1 ? '' : 's'}`;

const SCREENS = ['scr-loading', 'scr-title', 'scr-howto', 'scr-ladder', 'scr-stake', 'scr-seal', 'scr-result', 'scr-verify', 'scr-end'];
export function showScreens(visible, dataScreen) {
  for (const id of SCREENS) $(id).hidden = !visible.includes(id);
  $('stage').dataset.screen = dataScreen;
}

// ---------- stage scaling ----------
// Landscape (and any wide window): the fixed 960x540 stage, letterboxed and scaled crisply.
// Narrow portrait (phones): the 960x540 arena letterboxes across the top at full width, and the
// DOM interface reflows into a PORTRAIT_W-wide column below it (style.css, #stage.portrait), so
// text stays legible and buttons stay thumb-sized instead of shrinking to 40 % with the arena.
// Both layouts keep clear of notches and gesture bars (safe-area insets via #safe-probe).
const PORTRAIT_W = 400;
function safeInsets() {
  const cs = getComputedStyle($('safe-probe'));
  return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
}
export function fitStage(onScale) {
  const stage = $('stage'), canvas = $('game'), ins = safeInsets();
  const W = Math.max(1, innerWidth - ins.l - ins.r), H = Math.max(1, innerHeight - ins.t - ins.b);
  const portrait = W < 700 && H > W * 1.15;
  let s, sw = 960, sh = 540, cw, ch, cx, cy, sx, sy;
  if (portrait) {
    s = W / PORTRAIT_W; sw = PORTRAIT_W; sh = H / s;
    cw = W; ch = W * 540 / 960; cx = sx = ins.l; cy = sy = ins.t;
  } else {
    s = Math.min(W / 960, H / 540);
    cw = 960 * s; ch = 540 * s; cx = sx = ins.l + (W - cw) / 2; cy = sy = ins.t + (H - ch) / 2;
  }
  stage.classList.toggle('portrait', portrait);
  stage.style.width = `${sw}px`; stage.style.height = `${sh}px`;
  stage.style.transform = `scale(${s})`;
  stage.style.left = `${Math.round(sx)}px`; stage.style.top = `${Math.round(sy)}px`;
  stage.style.setProperty('--s', s);
  stage.style.setProperty('--arena-h', `${(sw * 540 / 960) * (portrait ? 1 : 0)}px`);
  canvas.style.left = `${Math.round(cx)}px`; canvas.style.top = `${Math.round(cy)}px`;
  canvas.style.width = `${cw}px`; canvas.style.height = `${ch}px`;
  onScale?.(Math.max(1, Math.min(3, (cw / 960) * (devicePixelRatio || 1))));
  return portrait;
}

// Logical (unscaled stage) box of an element, for anchoring the coach bubble in either layout.
export function stageBox(el) {
  const stage = $('stage'), sr = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
  const s = sr.width / stage.offsetWidth || 1;
  return { x: (r.left - sr.left) / s, y: (r.top - sr.top) / s, w: r.width / s, h: r.height / s, sw: stage.offsetWidth, sh: stage.offsetHeight };
}

// ---------- stake window ----------
let lastStake = { a: null, b: null }, stakeSig = '';

// One plain line on the current rival's betting rule, from the live view (no rule change).
function rivalBook(v) {
  const rung = v.config.ladder[v.rung], r = v.rival, b = v.sides.b, first = short(rung.name);
  if (!r) return '';
  if (rung.style === 'small') return `${first} never stakes more than ${rung.cap}. Clean out the ${b.purse} left in the bankroll to climb.`;
  if (rung.style === 'double') return r.lossStreak > 0
    ? `${first} has lost ${r.lossStreak} in a row, so she puts up ${b.stake} and doubles again if she loses.`
    : `${first} puts up ${rung.base} and doubles it after every loss to you.`;
  if (rung.style === 'streak') return r.winStreak >= rung.walkAfter - 1
    ? `${first} has won ${r.winStreak} in a row. One more win and he walks off with his coins.`
    : `${first} walks away after ${rung.walkAfter} wins in a row. Beat him or clean him out.`;
  return `Beat ${first} once and the circle is yours.`;
}

export function renderStake(v, ui) {
  const { a, b } = v.sides, duel = v.mode === 'duel';
  const left = v.idleSince + v.config.idleCloseTicks - v.tick;
  const closing = left <= v.config.closingWarnTicks ? `The crowd is drifting home… ${Math.ceil(left / ui.tickRate)} s` : '';
  // The panel only changes on input or rule events: skip the DOM writes when nothing moved.
  const sig = [v.mode, v.stage, v.rung, ui.quote, ui.quoteWho, a.stake, a.accept, a.purse, b.stake, b.accept, b.purse,
    v.terms.ok, v.terms.reason, v.limits.a.min, v.limits.a.max, v.limits.b.min, v.limits.b.max, closing, !!v.match?.done,
    ui.deadEnd, v.rival?.lossStreak, v.rival?.winStreak].join('|');
  if (sig === stakeSig) return;
  stakeSig = sig;
  $('stage').dataset.mode = v.mode;
  const s2 = v.stage === 2;
  $('stage-label').textContent = s2 ? 'Stage 2 · Are you sure?' : 'Stage 1 · Make your offer';
  $('stage-label').classList.toggle('s2', s2);
  const rival = v.config.ladder[v.rung];
  $('rung-label').textContent = duel ? 'Same-screen duel' : `Rung ${v.rung + 1} of ${v.config.ladder.length} · ${rival.name}`;
  $('quote').innerHTML = ui.quote ? `<b>${esc(ui.quoteWho)}:</b> “${esc(ui.quote)}”` : (duel ? 'Each player sets a stake and confirms with their own key.' : esc(rival.blurb));
  $('book').textContent = duel ? '' : rivalBook(v);
  $('sa-name').textContent = a.name; $('sb-name').textContent = b.name;
  $('sa-purse').textContent = a.purse; $('sb-purse').textContent = b.purse;
  $('sb-purse-label').textContent = duel ? 'Purse' : 'Bankroll';
  // What this stake means for the purse: the win is the other side's stake, the loss is your own.
  $('sa-risk').textContent = a.stake > 0 ? `Win +${b.stake} · Lose −${a.stake} (${a.purse - a.stake} left)` : '';
  $('sb-risk').textContent = duel && b.stake > 0 ? `Win +${a.stake} · Lose −${b.stake} (${b.purse - b.stake} left)` : '';
  for (const side of ['a', 'b']) {
    const st = v.sides[side], el = $(`s${side}-stake`);
    if (lastStake[side] !== null && lastStake[side] !== st.stake) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 90); }
    lastStake[side] = st.stake; el.textContent = st.stake;
    $(`s${side}-l1`).className = st.accept >= 1 ? 'on1' : '';
    $(`s${side}-l2`).className = st.accept >= 2 ? 'on2' : '';
    const btn = $(`s${side}-accept`), lim = v.limits[side];
    const waitingOther = st.accept >= v.stage;
    btn.textContent = waitingOther ? (s2 ? 'Sure ✓' : 'Accepted ✓') : (s2 ? 'Yes, I am sure' : 'Accept');
    btn.classList.toggle('sure', s2 && !waitingOther); btn.classList.toggle('done', waitingOther);
    btn.disabled = waitingOther || !v.terms.ok || st.stake < v.config.minStake;
    for (const bt of document.querySelectorAll(`[data-stake^="${side}:"]`)) {
      const d = +bt.dataset.stake.split(':')[1];
      bt.disabled = d < 0 ? st.stake <= lim.min : st.stake >= lim.max;
    }
    let state;
    if (st.accept >= 2) state = 'Sure. Waiting…';
    else if (st.accept >= 1 && !s2) state = 'Accepted the offer';
    else if (st.accept >= 1) state = side === 'b' && !duel ? 'Thinking it over…' : 'Second accept needed';
    else if (side === 'b' && !duel) state = v.terms.ok ? 'Thinking…' : 'Refuses these terms';
    else state = 'Not accepted';
    $(`s${side}-state`).textContent = state;
  }
  $('pot').textContent = a.stake + b.stake;
  $('terms').textContent = v.terms.ok ? (s2 ? 'Last chance to back out: change a stake and every accept resets.' : 'Terms are agreeable.')
    : v.terms.reason + (ui.deadEnd ? ' No stake you can cover meets that. Walk away to keep your purse.' : '');
  $('terms').classList.toggle('ok', v.terms.ok);
  $('btn-leave').classList.toggle('gold', !!ui.deadEnd);
  $('btn-leave').textContent = duel ? 'Leave' : 'Walk away';
  $('sa-keys').innerHTML = duel ? '<kbd>W</kbd>/<kbd>S</kbd> stake · <kbd>D</kbd> accept' : '<kbd>↑</kbd>/<kbd>↓</kbd> stake (<kbd>Shift</kbd> ×10) · <kbd>Enter</kbd> accept';
  $('sb-keys').innerHTML = duel ? '<kbd>↑</kbd>/<kbd>↓</kbd> stake · <kbd>←</kbd> accept' : '';
  $('closing').textContent = closing;
  $('btn-last').hidden = !(v.match && v.match.done);
}
export function resetStakeBumps() { lastStake = { a: null, b: null }; stakeSig = ''; }
export function flashReset() { const p = $('scr-stake'); p.classList.remove('flash-reset'); void p.offsetWidth; p.classList.add('flash-reset'); }

// ---------- fight HUD & ticker ----------
export function renderHud(v) {
  const m = v.match, { a, b } = v.sides;
  $('hud-name-a').textContent = a.name; $('hud-name-b').textContent = b.name;
  const maxHp = m?.maxHp ?? v.config.fighter.hp;
  for (const side of ['a', 'b']) {
    const hp = m ? m.hp[side] : maxHp, el = $(`hud-hp-${side}`);
    el.textContent = `♥ ${hp}/${maxHp}`;
    el.classList.toggle('low', !!m && hp <= maxHp * 0.25);
    $(`hud-sub-${side}`).textContent = m ? `stake ${m.stakes[side]}` : '';
  }
  $('hud-pot').textContent = `POT ${m ? m.pot : a.stake + b.stake}`;
  $('hud-round').textContent = m ? (m.round ? `swing ${m.round}${m.suddenDeaths ? ` · sudden death ${m.suddenDeaths}` : ''}` : 'walk-in') : '';
  $('hud-fp').textContent = m?.fingerprint ? `seed fingerprint ${fpShort(m.fingerprint)}` : '';
}
let tickerCount = 0;
export function renderTicker(v, reset) {
  const t = $('ticker'), log = v.match?.log ?? [];
  if (reset) tickerCount = 0;
  if (log.length === tickerCount && !reset) return;
  tickerCount = log.length;
  const an = short(v.sides.a.name), bn = short(v.sides.b.name);
  t.innerHTML = log.slice(-6).map((e, i, arr) => {
    const c = d => d > 0 ? `<span class="d">${d}</span>` : '<span class="zz">0</span>';
    return `<span class="r${i === arr.length - 1 ? ' new' : ''}">${e.r}: ${esc(an)} ${c(e.a.dmg)} · ${esc(bn)} ${c(e.b.dmg)}</span>`;
  }).join('');
}

let bannerTimer = 0, calloutTimer = 0;
export function banner(big, small = '', cls = '', ms = 1400) {
  const el = $('banner');
  $('banner-big').textContent = big; $('banner-small').textContent = small;
  el.className = `banner ${cls}`; el.hidden = false; void el.offsetWidth; el.classList.add('show');
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { el.hidden = true; }, ms);
}
export function hideBanner() { clearTimeout(bannerTimer); $('banner').hidden = true; }
export function callout(text, ms = 2200) {
  const el = $('callout'); if (!text) return;
  el.textContent = text; el.hidden = false; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(calloutTimer); calloutTimer = setTimeout(() => { el.hidden = true; }, ms);
}
export function hideCallout() { clearTimeout(calloutTimer); $('callout').hidden = true; }

// ---------- result ----------
export function renderResult(v, quote, quoteWho) {
  const m = v.match, w = m.winner, duel = v.mode === 'duel';
  const winName = v.sides[w].name, h = $('res-title');
  if (duel) { h.textContent = `${winName} takes the pot!`; h.className = 'win'; }
  else if (w === 'a') { h.textContent = `You win ${coins(m.pot)}!`; h.className = 'win'; }
  else { h.textContent = `${winName} takes the pot`; h.className = 'lose'; }
  $('res-sub').textContent = w === 'a' || duel ? `${coins(m.pot - m.stakes[w])} won on a ${coins(m.stakes[w])} stake.` : `You lost your ${coins(m.stakes.a)} stake.`;
  $('res-quote').innerHTML = quote ? `<b>${esc(quoteWho)}:</b> “${esc(quote)}”` : '';
  const zeros = m.log.reduce((n, e) => n + (e.a.dmg === 0) + (e.b.dmg === 0), 0);
  $('res-facts').innerHTML = [
    ['Swings', m.round], ['Zeros rolled', `${zeros} of ${m.round * 2}`], ['Sudden deaths', m.suddenDeaths],
    [duel ? v.sides.a.name + ' purse' : 'Your purse', v.sides.a.purse], [duel ? v.sides.b.name + ' purse' : v.sides.b.name + ' bankroll', v.sides.b.purse],
    ['Seed', `${m.seed.length > 34 ? m.seed.slice(0, 34) + '…' : m.seed}`],
  ].map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join('');
}

// ---------- verify ----------
export function renderVerify(v, check, hash) {
  const m = v.match, cfg = v.config, f = cfg.fighter;
  const ok = b => b ? '<span class="ok">✓ match</span>' : '<span class="bad">✗ MISMATCH</span>';
  $('vf-seed').textContent = m.seed;
  $('vf-fp').textContent = m.fingerprint;
  $('vf-fp2').textContent = hash;
  $('vf-fp-ok').innerHTML = ok(check.fingerprintOk);
  $('vf-algo').innerHTML = `Fingerprint: <b>${esc(cfg.hashName)}</b> of the seed string. Dice: <b>${esc(cfg.prngName)}</b>, its four 32-bit words taken from ${esc(cfg.hashName)}(seed + "|rng"). Every swing draws two numbers u in [0, 2³²): it hits if u/2³² &lt; ${f.accuracy}, and a hit deals 1 + ⌊u/2³² × ${f.maxHit}⌋. Order per round: ${esc(v.sides.a.name)} accuracy, ${esc(v.sides.a.name)} damage, ${esc(v.sides.b.name)} accuracy, ${esc(v.sides.b.name)} damage. Both fighters: ${f.hp} health, accuracy ${f.accuracy}, max hit ${f.maxHit}.`;
  const r = check.replay;
  $('vf-replay').innerHTML = `${r.rounds} swings replayed · roll log ${ok(check.logOk)} · winner ${esc(v.sides[r.winner]?.name ?? '?')} ${ok(check.winnerOk)}${check.ok ? ' — <b class="ok">the dice are honest</b>' : ''}`;
  $('vf-ha').textContent = v.sides.a.name; $('vf-hb').textContent = v.sides.b.name;
  const u = x => (x / 4294967296).toFixed(4);
  const cell = s => `<td>${u(s.u[0])} ${s.dmg > 0 ? '<span class="h">hit</span>' : '<span class="m">miss</span>'}</td><td class="${s.dmg > 0 ? 'h' : 'm'}">${s.dmg}</td>`;
  $('vf-log').innerHTML = m.log.map(e => `<tr${e.sd ? ' class="sd"' : ''}><td>${e.r}${e.sd ? ` <small>SD${e.sd}</small>` : ''}</td>${cell(e.a)}${cell(e.b)}<td>${e.hpA}–${e.hpB}</td></tr>`).join('');
}

// ---------- ladder ----------
export function renderLadder(ladder, rung, bankrollNow) {
  $('ladder-list').innerHTML = ladder.map((r, i) => {
    const cls = i < rung ? 'done' : i === rung ? 'now' : 'locked';
    const st = i < rung ? 'Beaten' : i === rung ? 'Current' : 'Locked';
    const bank = i === rung && bankrollNow != null ? bankrollNow : r.bankroll;
    return `<li class="${cls}"><span class="n">${i + 1}</span><span><b>${esc(r.name)}</b><br>${esc(r.blurb)}</span><span>Bankroll ${bank}</span><span class="st">${st}</span></li>`;
  }).join('');
}

// ---------- end card ----------
export function renderEnd(v, save, freshNext = false) {
  const t = $('end-title'), st = v.stats;
  let rank, title, sub, cls;
  if (v.phase === 'won') { rank = 'CHAMPION OF THE CIRCLE'; title = 'The circle is yours!'; sub = `You beat ${v.config.ladder.at(-1).name}. The ladder resets; your purse stays.`; cls = 'win'; }
  else if (v.phase === 'busted') { rank = 'OUT OF COINS'; title = 'Cleaned out'; sub = 'The house will spot you a fresh purse for a new run.'; cls = 'lose'; }
  else if (v.phase === 'closed' && v.events.findLast(e => e.kind === 'closed')?.reason === 'walked') {
    rank = 'WALKED AWAY'; title = `You leave with ${coins(v.sides.a.purse)}`; cls = 'win';
    sub = freshNext
      ? `${v.sides.b.name} wants more than your purse can cover, so next time the house spots you a fresh purse of ${v.config.startPurse}.`
      : `Your purse and your place on the ladder are saved. ${v.sides.b.name} will be waiting.`;
  }
  else if (v.phase === 'closed') { rank = 'THE CROWD WENT HOME'; title = 'Nobody shook on it'; sub = 'Three minutes without a deal and the circle closed. Your purse is safe.'; cls = 'lose'; }
  else {
    const { a, b } = v.sides;
    rank = 'NIGHT OVER';
    title = a.purse === b.purse ? 'Dead even!' : `${a.purse > b.purse ? a.name : b.name} wins the night`;
    sub = `${a.name} ${a.purse} · ${b.name} ${b.purse}`; cls = 'win';
  }
  $('end-rank').textContent = rank; t.textContent = title; t.className = cls; $('end-sub').textContent = sub;
  const rows = v.mode === 'duel' ? [['Bouts', st.matches], ['Sudden deaths', st.suddenDeaths]] :
    [['Purse', v.sides.a.purse], ['Best purse ever', save.best], ['Bouts', st.matches], ['Won / lost', `${st.wins} / ${st.losses}`], ['Sudden deaths', st.suddenDeaths]];
  $('end-facts').innerHTML = rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join('');
  $('btn-end-again').textContent = v.phase === 'busted' || freshNext ? `Fresh purse (${v.config.startPurse})` : 'Play again';
  $('btn-end-verify').hidden = !(v.match && v.match.done);
}

// ---------- first-run coach ----------
// A bubble anchored to one control, with a pulsing ring on the control itself. Positions come
// from the live layout, so the same steps work in the landscape stage and the portrait column.
let coachEl = null, coachSig = '';
export function coach(step, total, text, anchor, prefer = 'below') {
  const box = $('coach');
  if (!text || !anchor || !anchor.offsetParent) { hideCoach(); return; }
  // The anchor's live position is part of the key, so the tip follows panels that animate in.
  const a = stageBox(anchor);
  const sig = `${step}|${text}|${anchor.id}|${prefer}|${Math.round(a.x)},${Math.round(a.y)}|${a.sw}x${a.sh}`;
  if (sig === coachSig && !box.hidden) return;
  coachSig = sig;
  if (coachEl !== anchor) { coachEl?.classList.remove('coach-target'); anchor.classList.add('coach-target'); coachEl = anchor; }
  $('coach-step').textContent = total ? `Tip ${step} of ${total}` : 'Tip';
  $('coach-text').textContent = text;
  box.hidden = false;
  box.classList.remove('above', 'side');
  let bw = box.offsetWidth, bh = box.offsetHeight;
  const fitsBelow = a.y + a.h + 14 + bh <= a.sh - 4, fitsAbove = a.y - bh - 14 >= 4;
  // An 'above' tip with no room above sits beside its anchor (narrower) instead of dropping
  // over the buttons below it.
  if (prefer === 'above' && !fitsAbove) {
    box.classList.add('side');
    bw = box.offsetWidth; bh = box.offsetHeight;
    if (a.x + a.w + 14 + bw <= a.sw - 4) {
      box.style.left = `${a.x + a.w + 14}px`;
      box.style.top = `${Math.max(4, Math.min(a.sh - bh - 4, a.y + a.h / 2 - bh / 2))}px`;
      box.style.setProperty('--ay', `${Math.max(14, Math.min(bh - 14, a.y + a.h / 2 - parseFloat(box.style.top)))}px`);
      return;
    }
    box.classList.remove('side');
    bw = box.offsetWidth; bh = box.offsetHeight;
  }
  const below = prefer === 'below' ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
  const x = Math.max(6, Math.min(a.sw - bw - 6, a.x + a.w / 2 - bw / 2));
  box.style.left = `${x}px`;
  box.style.top = `${below ? a.y + a.h + 12 : a.y - bh - 12}px`;
  box.classList.toggle('above', !below);
  box.style.setProperty('--ax', `${Math.max(14, Math.min(bw - 14, a.x + a.w / 2 - x))}px`);
}
export function hideCoach() {
  coachSig = '';
  $('coach').hidden = true;
  coachEl?.classList.remove('coach-target'); coachEl = null;
}

// ---------- sound captions ----------
let captionTimer = 0;
export function caption(text, ms = 1800) {
  const el = $('caption');
  el.textContent = `♪ ${text}`; el.hidden = false;
  clearTimeout(captionTimer); captionTimer = setTimeout(() => { el.hidden = true; }, ms);
}
export function hideCaption() { clearTimeout(captionTimer); $('caption').hidden = true; }
