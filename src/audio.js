// The Sand Circle — sound, synthesized at runtime with Web Audio, plus five
// ElevenLabs signature samples (crowd bed, roar, gasp, brass bell, body punch)
// layered in where synthesis is weakest. The synthesized voices stay as the
// fallback for every cue and remain the whole soundtrack underneath.
//
// No imports. Everything else is layered oscillators, filtered noise and
// envelopes meant to read as a dusty market-town fighting pit at dusk: frame
// drums, a plucked oud-ish lead, bronze bells, wood, coins.
//
// Nothing touches window / AudioContext at import time; the sample files are
// only fetched and decoded after unlock(). Every public method is a safe no-op
// before unlock(), when audio is unavailable, while muted, or while the page is
// hidden; every method swallows its own errors.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dbToGain = (db) => Math.pow(10, db / 20);
// ±5 % pitch variation so repeated cues never sound like the same sample twice.
const jitter = () => 1 + (Math.random() * 0.1 - 0.05);
const midiFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// One eighth note at 96 BPM; eight bars of 4/4 is the loop.
const BPM = 96;
const STEP = 60 / BPM / 2;
const STEPS_PER_BAR = 8;
const LOOP_STEPS = 64;
const LOOKAHEAD = 0.30;
const WAKE_MS = 120;

// Lead line: [step, offsetSteps, midi, lengthSteps, velocity]. D minor-ish
// modal (harmonic-minor colour on the dominant bar), original phrase.
const LEAD = [
  [0, 0, 62, 2, 0.9], [2, 0, 65, 1, 0.72], [3, 0, 69, 1, 0.8], [4, 0, 72, 1, 0.82],
  [5, 0, 70, 1, 0.7], [6, 0, 69, 1, 0.76], [7, 0, 67, 1, 0.68],
  [8, 0, 64, 1, 0.74], [9, 0, 67, 1, 0.7], [10, 0, 70, 1, 0.8], [11, 0, 69, 1.5, 0.8],
  [12, 0.5, 67, 0.5, 0.58], [13, 0, 65, 1, 0.7], [14, 0, 64, 1, 0.64], [15, 0, 62, 1.5, 0.76],
  [16, 0, 65, 1, 0.74], [17, 0, 69, 1, 0.7], [18, 0, 74, 2, 0.9], [20, 0, 72, 1, 0.8],
  [21, 0, 70, 1, 0.7], [22, 0, 69, 2, 0.8],
  [24, 0, 67, 1, 0.7], [25, 0, 69, 1, 0.7], [26, 0, 70, 1, 0.8], [27, 0, 72, 1, 0.8],
  [28, 0, 69, 1, 0.7], [29, 0, 67, 1, 0.68], [30, 0, 65, 1, 0.64], [31, 0, 64, 1, 0.6],
  [32, 0, 62, 1, 0.85], [33, 0, 65, 1, 0.7], [34, 0, 69, 1, 0.76], [35, 0, 74, 2, 0.95],
  [37, 0, 72, 1, 0.8], [38, 0, 70, 1, 0.7], [39, 0, 69, 1, 0.76],
  [40, 0, 70, 1, 0.76], [41, 0, 72, 1, 0.8], [42, 0, 74, 2, 0.9], [44, 0, 69, 1.5, 0.8],
  [45, 0.5, 67, 0.5, 0.58], [46, 0, 65, 2, 0.7],
  [48, 0, 64, 1, 0.7], [49, 0, 65, 1, 0.7], [50, 0, 67, 1, 0.74], [51, 0, 69, 1, 0.76],
  [52, 0, 70, 1, 0.8], [53, 0, 69, 1, 0.7], [54, 0, 67, 1, 0.68], [55, 0, 65, 1, 0.6],
  [56, 0, 64, 1, 0.64], [57, 0, 62, 2, 0.85], [59, 0, 69, 1, 0.58], [60, 0, 62, 3, 0.8],
];

// Step -> lead events, built once at import (pure data, no browser access).
const LEAD_AT = new Map();
for (let i = 0; i < LEAD.length; i++) {
  const e = LEAD[i];
  const key = e[0];
  const list = LEAD_AT.get(key) || [];
  list.push({ o: e[1], m: e[2], len: e[3], vel: e[4] });
  LEAD_AT.set(key, list);
}

// Two notes per bar, low and slow under the plucks: Dm, Bb, F, Gm | Dm, Bb, Gm, A.
const CHORDS = [
  [50, 57], [46, 53], [53, 60], [43, 50],
  [50, 57], [46, 53], [43, 50], [45, 52],
];

// Frame-drum pattern, [stepInBar, kind, velocity]; last bar gets a small fill.
const DRUMS = [
  [[0, 'dum', 1], [1, 'tek', 0.55], [3, 'tek', 0.7], [4, 'dum', 0.8], [6, 'tek', 0.6], [7, 'tek', 0.45]],
  [[0, 'dum', 0.9], [1, 'tek', 0.5], [2, 'tek', 0.35], [3, 'tek', 0.7], [4, 'dum', 0.8], [5, 'tek', 0.4], [6, 'tek', 0.6], [7, 'tek', 0.55]],
];

// Per-scene layer weighting (all four layers still exist; silent fades them).
const SCENES = {
  title: { lead: 0.78, harmony: 0.7, drum: 0.32, drone: 0.78 },
  stake: { lead: 0.72, harmony: 0.62, drum: 0.28, drone: 0.72 },
  fight: { lead: 0.85, harmony: 0.72, drum: 1.0, drone: 0.85 },
  result: { lead: 0.42, harmony: 0.5, drum: 0.14, drone: 0.66 },
  silent: { lead: 0, harmony: 0, drum: 0, drone: 0 },
};
const BASE_LAYER = { lead: 0.7, harmony: 0.5, drum: 0.75, drone: 0.55, heart: 0.95 };

// ElevenLabs signature samples, imported to the workspace asset library. Each
// value is a complete literal URL so the publish step can rewrite the address;
// the bell ring is shared by four cues and is fetched only once (by URL).
const SAMPLES = {
  crowdBed: '/motion-api/assets/f551925d-da34-4542-b22e-4245109e7a1f/versions/04faae7b-eb2c-4488-89ed-5635f6f7f447/media',
  crowdCheer: '/motion-api/assets/9b16bc12-43a5-4604-b637-99e67fa6ec1c/versions/ae96823d-1eba-4a4e-8cb7-36bcbd197741/media',
  crowdGasp: '/motion-api/assets/69216a66-ad2e-41a6-b8cc-b948a5481f7d/versions/54129be7-7fe9-4dd4-8915-2c774faf7349/media',
  bellStart: '/motion-api/assets/88ca36b1-2921-4331-9794-b669f72da314/versions/49ced2f8-ea23-4d0f-b83f-eef530e1fb7d/media',
  bellEnd: '/motion-api/assets/88ca36b1-2921-4331-9794-b669f72da314/versions/49ced2f8-ea23-4d0f-b83f-eef530e1fb7d/media',
  koThud: '/motion-api/assets/88ca36b1-2921-4331-9794-b669f72da314/versions/49ced2f8-ea23-4d0f-b83f-eef530e1fb7d/media',
  doubleKo: '/motion-api/assets/88ca36b1-2921-4331-9794-b669f72da314/versions/49ced2f8-ea23-4d0f-b83f-eef530e1fb7d/media',
  punch: '/motion-api/assets/009e3c56-4c4a-4edc-97bf-4fba99ec2bda/versions/af5a60a0-0d27-45eb-8193-b12381da634f/media',
};
// The same recordings ship as tracked files in assets-src/audio/. Inside the
// OpenGame workspace (play page under /api/games/<id>/play/) the asset library
// URLs above are used; everywhere else (the public site at any sub-path, the
// Android app's bundled files) the tracked files, by path relative to this
// module. Only one source is ever requested; synthesis stays the fallback.
const SAMPLE_FILES = {
  crowdBed: 'crowd-bed-loop.mp3',
  crowdCheer: 'crowd-roar.mp3',
  crowdGasp: 'crowd-gasp.mp3',
  bellStart: 'bell-ring.mp3',
  bellEnd: 'bell-ring.mp3',
  koThud: 'bell-ring.mp3',
  doubleKo: 'bell-ring.mp3',
  punch: 'body-punch.mp3',
};

// Called from loadSamples(), never at import time.
function sampleSources() {
  let workspace = false;
  try {
    workspace = /\/api\/games\/[^/]+\/play\//.test(location.pathname);
  } catch {
    // no location: use the tracked files
  }
  const out = {};
  const keys = Object.keys(SAMPLES);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    out[key] = workspace ? SAMPLES[key] : new URL('../assets-src/audio/' + SAMPLE_FILES[key], import.meta.url).href;
  }
  return out;
}

export function createAudio() {
  let ctx = null;
  let unavailable = false;
  let muted = false;
  let paused = false;
  let visibilityBound = false;

  let noiseBuf = null;
  let compressor = null;
  let master = null;
  let musicBus = null;
  let sfxBus = null;
  let crowdBus = null;

  // Crowd bed.
  let crowdSrc = null;
  let crowdGain = null;
  let crowdMod = null;
  let crowdLow = null;
  let crowdMid = null;
  let crowdLowG = null;
  let crowdMidG = null;
  let crowdLevel = 0;
  let crowdBase = 0;
  let crowdTimer = null;

  // Music.
  let scene = 'silent';
  let danger = 0;
  let musicReady = false;
  let leadLayer = null;
  let harmonyLayer = null;
  let drumLayer = null;
  let droneLayer = null;
  let heartLayer = null;
  let timer = null;
  let nextTime = 0;
  let stepIndex = 0;

  const lastCueAt = new Map();

  // Sampled signature sounds (ElevenLabs), keyed by URL; empty until fetched
  // and decoded after unlock(). The crowd bed source is the only long-lived one.
  let sampleBufs = {};
  let sources = {}; // cue -> URL, chosen by sampleSources() when loading starts
  let samplesRequested = false;
  let crowdSampleSrc = null;
  let crowdSampleLow = null;
  let crowdSampleTrim = null;

  // ---------------------------------------------------------------- helpers

  function makeNoiseBuffer(seconds) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  // One oscillator voice with an optional filter and a pluck/decay envelope.
  function tone(when, o = {}) {
    if (!ctx) return;
    const dur = Math.max(0.01, o.dur || 0.2);
    const peak = Math.max(0.0001, o.gain == null ? 0.2 : o.gain);
    const attack = clamp(o.attack == null ? 0.005 : o.attack, 0.001, dur * 0.6);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    const f0 = Math.max(20, o.f0 || 440);
    osc.frequency.setValueAtTime(f0, when);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), when + dur);
    let node = osc;
    if (o.filterType) {
      const filter = ctx.createBiquadFilter();
      filter.type = o.filterType;
      filter.frequency.setValueAtTime(Math.max(30, o.filterFreq || 800), when);
      filter.Q.value = o.q == null ? 0.7 : o.q;
      osc.connect(filter);
      node = filter;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    node.connect(g).connect(o.dest || sfxBus);
    osc.start(when);
    osc.stop(when + dur + 0.03);
  }

  // One filtered-noise voice: the body of clacks, swishes, crowd and thuds.
  function noiseHit(when, o = {}) {
    if (!ctx || !noiseBuf) return;
    const dur = Math.max(0.01, o.dur || 0.08);
    const peak = Math.max(0.0001, o.gain == null ? 0.2 : o.gain);
    const attack = clamp(o.attack == null ? 0.003 : o.attack, 0.001, dur * 0.6);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = o.rate || 1;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.Q.value = o.q == null ? 1 : o.q;
    filter.frequency.setValueAtTime(Math.max(20, o.freq || 1200), when);
    if (o.freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter).connect(g).connect(o.dest || sfxBus);
    src.start(when, Math.random() * Math.max(0.001, noiseBuf.duration - 0.02));
    src.stop(when + dur + 0.03);
  }

  // Stereo position from opts.side ('a' = left corner, 'b' = right corner).
  function panFor(side) {
    if (!side || !ctx || typeof ctx.createStereoPanner !== 'function') return sfxBus;
    try {
      const panner = ctx.createStereoPanner();
      panner.pan.value = side === 'b' ? 0.3 : side === 'a' ? -0.3 : 0;
      panner.connect(sfxBus);
      return panner;
    } catch {
      return sfxBus;
    }
  }

  // Bell-ish stack: inharmonic partials over a short strike transient.
  function bell(when, base, dur, gain, dest) {
    const partials = [
      [1, 1, 1], [2.01, 0.5, 0.8], [2.98, 0.32, 0.65],
      [4.13, 0.18, 0.5], [5.42, 0.1, 0.36], [6.79, 0.06, 0.26],
    ];
    for (let i = 0; i < partials.length; i++) {
      const ratio = partials[i][0];
      const f = base * ratio * (i === 0 ? jitter() : 1);
      tone(when, {
        type: i < 2 ? 'triangle' : 'sine',
        f0: f,
        f1: f * 0.997,
        dur: dur * partials[i][2],
        gain: gain * partials[i][1],
        attack: 0.003,
        dest: dest || sfxBus,
      });
    }
    noiseHit(when, {
      dur: 0.035,
      type: 'bandpass',
      freq: Math.min(9000, base * 3.2),
      q: 2.4,
      gain: gain * 0.35,
      attack: 0.001,
      dest: dest || sfxBus,
    });
  }

  // Plucked oud-like note: triangle plus a quiet filtered saw, fast body decay.
  function pluck(when, midi, lenSteps, vel, dest) {
    if (!ctx || !dest) return;
    const f = midiFreq(midi) * jitter();
    const dur = clamp(lenSteps * STEP * 1.05, 0.18, 2.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.9;
    lp.frequency.setValueAtTime(Math.min(6500, Math.max(900, f * 9)), when);
    lp.frequency.exponentialRampToValueAtTime(Math.max(180, f * 2.1), when + dur * 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(clamp01(vel) * 0.85, when + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.value = f;
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = f * 1.004;
    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.18;
    tri.connect(lp);
    saw.connect(sawGain).connect(lp);
    lp.connect(g).connect(dest);
    tri.start(when);
    saw.start(when);
    tri.stop(when + dur + 0.02);
    saw.stop(when + dur + 0.02);
    if (vel > 0.82) {
      noiseHit(when, { dur: 0.018, type: 'highpass', freq: 4200, q: 0.7, gain: 0.022, attack: 0.001, dest });
    }
  }

  // Soft chord pad for the harmony layer.
  function pad(when, notes, dur, dest) {
    if (!ctx || !dest) return;
    for (let i = 0; i < notes.length; i++) {
      const f = midiFreq(notes[i]) * jitter();
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.075, when + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      const a = ctx.createOscillator();
      a.type = 'triangle';
      a.frequency.value = f;
      const b = ctx.createOscillator();
      b.type = 'sine';
      b.frequency.value = f * 2.003;
      const bg = ctx.createGain();
      bg.gain.value = 0.35;
      a.connect(g);
      b.connect(bg).connect(g);
      g.connect(dest);
      a.start(when);
      b.start(when);
      a.stop(when + dur + 0.05);
      b.stop(when + dur + 0.05);
    }
  }

  // Frame drum: 'dum' low skin, 'tek' rim tick.
  function drum(when, kind, vel, dest) {
    if (!ctx || !dest) return;
    const p = jitter();
    if (kind === 'dum') {
      tone(when, { type: 'sine', f0: 135 * p, f1: 52, dur: 0.24, gain: 0.9 * vel, attack: 0.003, dest });
      noiseHit(when, { dur: 0.07, type: 'lowpass', freq: 260, freqEnd: 90, q: 0.8, gain: 0.45 * vel, attack: 0.002, dest });
    } else {
      noiseHit(when, { dur: 0.05, type: 'bandpass', freq: 2300 * p, freqEnd: 1600, q: 2.6, gain: 0.42 * vel, attack: 0.001, dest });
      tone(when, { type: 'triangle', f0: 820 * p, f1: 640, dur: 0.035, gain: 0.07 * vel, attack: 0.001, dest });
    }
  }

  // Lub-dub under high danger.
  function heartbeat(when, amount, dest) {
    if (!ctx || !dest) return;
    const p = jitter();
    tone(when, { type: 'sine', f0: 62 * p, f1: 36, dur: 0.17, gain: 0.75 * amount, attack: 0.006, dest });
    tone(when + 0.13, { type: 'sine', f0: 54 * p, f1: 32, dur: 0.14, gain: 0.45 * amount, attack: 0.006, dest });
    noiseHit(when, { dur: 0.1, type: 'lowpass', freq: 140, freqEnd: 60, q: 0.7, gain: 0.2 * amount, dest });
  }

  // A crowd swell (also used for the double-KO burst).
  function crowdBurst(when, level, dur) {
    if (!crowdBusReady()) return;
    const amt = clamp01(level);
    const g = 0.1 + 0.34 * amt;
    noiseHit(when, { dur, type: 'bandpass', freq: 700, freqEnd: 1500, q: 0.55, gain: g, attack: Math.min(0.25, dur * 0.35), dest: crowdBus });
    noiseHit(when + 0.03, { dur: dur * 0.85, type: 'bandpass', freq: 420, q: 0.5, gain: g * 0.7, attack: Math.min(0.3, dur * 0.4), dest: crowdBus });
    noiseHit(when + 0.1, { dur: dur * 0.6, type: 'highpass', freq: 2400, q: 0.7, gain: g * 0.22, attack: 0.12, dest: crowdBus });
  }

  function crowdBusReady() {
    return !!(ctx && crowdBus);
  }

  // Fetch + decode every distinct sample once, in parallel. Any failure is
  // silent: that cue simply keeps its synthesized voice.
  function loadSamples() {
    if (!ctx || samplesRequested) return;
    samplesRequested = true;
    if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') return;
    sources = sampleSources();
    const urls = [];
    const keys = Object.keys(sources);
    for (let i = 0; i < keys.length; i++) {
      const url = sources[keys[i]];
      if (urls.indexOf(url) === -1) urls.push(url);
    }
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      try {
        fetch(url)
          .then((res) => (res && res.ok ? res.arrayBuffer() : null))
          .then((data) => {
            if (!data) return;
            let settled = false;
            const done = (buf) => {
              if (settled) return;
              settled = true;
              if (!buf) return;
              sampleBufs[url] = buf;
              if (url === sources.crowdBed) startCrowdSample();
            };
            try {
              const p = ctx.decodeAudioData(data, done, () => done(null));
              if (p && typeof p.then === 'function') p.then(done, () => done(null));
            } catch {
              done(null);
            }
          })
          .catch(() => {});
      } catch {
        // silent
      }
    }
  }

  // Start a decoded sample if it is there. Returns false when it is missing so
  // the caller can fall back to synthesis.
  function playSample(when, cue, o) {
    const buf = sampleBufs[sources[cue]];
    if (!ctx || !buf || typeof ctx.createBufferSource !== 'function') return false;
    try {
      const opts = o || {};
      const rate = clamp(Number(opts.rate) || 1, 0.25, 4);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = !!opts.loop;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      const gain = opts.gain == null ? 1 : Number(opts.gain) || 0;
      g.gain.value = Math.max(0.0001, gain);
      src.connect(g).connect(opts.dest || sfxBus);
      if (opts.loop) {
        const offset = opts.offset == null ? Math.random() * Math.max(0.001, buf.duration - 0.2) : opts.offset;
        src.start(when, offset);
      } else {
        src.start(when);
      }
      return true;
    } catch {
      return false;
    }
  }

  // Wooden clack used by both accept levels.
  function woodClack(t) {
    const p = jitter();
    noiseHit(t, { dur: 0.06, type: 'bandpass', freq: 1500 * p, freqEnd: 820, q: 1.2, gain: 0.26, attack: 0.001 });
    tone(t, { type: 'triangle', f0: 340 * p, f1: 190, dur: 0.1, gain: 0.22, attack: 0.002 });
    noiseHit(t + 0.018, { dur: 0.045, type: 'lowpass', freq: 950, freqEnd: 500, gain: 0.1, attack: 0.001 });
  }

  // Brighter sustained note for win/lose lines.
  function fanfareNote(when, midi, dur, gain) {
    if (!ctx) return;
    const f = midiFreq(midi) * jitter();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.012);
    g.gain.setValueAtTime(gain, when + Math.max(0.012, Math.min(dur * 0.55, dur - 0.02)));
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const a = ctx.createOscillator();
    a.type = 'triangle';
    a.frequency.value = f;
    const b = ctx.createOscillator();
    b.type = 'sawtooth';
    b.frequency.value = f * 1.002;
    const bg = ctx.createGain();
    bg.gain.value = 0.16;
    a.connect(lp);
    b.connect(bg).connect(lp);
    lp.connect(g).connect(sfxBus);
    a.start(when);
    b.start(when);
    a.stop(when + dur + 0.02);
    b.stop(when + dur + 0.02);
  }

  // ------------------------------------------------------------------ graph

  function buildGraph() {
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 20;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.25;

    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;

    musicBus = ctx.createGain();
    musicBus.gain.value = dbToGain(-19);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = dbToGain(-11);
    crowdBus = ctx.createGain();
    crowdBus.gain.value = dbToGain(-12);

    musicBus.connect(compressor);
    sfxBus.connect(compressor);
    crowdBus.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    noiseBuf = makeNoiseBuffer(3);
  }

  // ------------------------------------------------------------- crowd bed

  function startCrowd() {
    if (!ctx || crowdSrc) return;
    crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = noiseBuf;
    crowdSrc.loop = true;

    crowdLow = ctx.createBiquadFilter();
    crowdLow.type = 'lowpass';
    crowdLow.frequency.value = 380;
    crowdLow.Q.value = 0.5;
    crowdLowG = ctx.createGain();
    crowdLowG.gain.value = 0.55;

    crowdMid = ctx.createBiquadFilter();
    crowdMid.type = 'bandpass';
    crowdMid.frequency.value = 850;
    crowdMid.Q.value = 1;
    crowdMidG = ctx.createGain();
    crowdMidG.gain.value = 0.35;

    crowdMod = ctx.createGain();
    crowdMod.gain.value = 0.8;

    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0.0001;

    // The sampled bed joins the same modulated gain as the synthesized
    // murmur, so setCrowd drives both; its own lowpass brightens with level.
    crowdSampleLow = ctx.createBiquadFilter();
    crowdSampleLow.type = 'lowpass';
    crowdSampleLow.frequency.value = 900;
    crowdSampleLow.Q.value = 0.4;
    crowdSampleTrim = ctx.createGain();
    crowdSampleTrim.gain.value = 0.85;
    crowdSampleLow.connect(crowdSampleTrim).connect(crowdMod);

    crowdSrc.connect(crowdLow).connect(crowdLowG).connect(crowdMod);
    crowdSrc.connect(crowdMid).connect(crowdMidG).connect(crowdMod);
    crowdMod.connect(crowdGain).connect(crowdBus);

    // Two slow, incommensurate LFOs + a random re-target timer = murmur wobble.
    try {
      const lfoA = ctx.createOscillator();
      lfoA.frequency.value = 0.11;
      const depthA = ctx.createGain();
      depthA.gain.value = 0.12;
      lfoA.connect(depthA).connect(crowdMod.gain);
      lfoA.start();

      const lfoB = ctx.createOscillator();
      lfoB.frequency.value = 0.073;
      const depthB = ctx.createGain();
      depthB.gain.value = 0.08;
      lfoB.connect(depthB).connect(crowdMod.gain);
      lfoB.start();
    } catch {
      // LFO-less murmur is still fine.
    }

    crowdSrc.start(0, Math.random() * Math.max(0.001, noiseBuf.duration - 0.5));
    startCrowdSample();
    applyCrowd();

    crowdTimer = setInterval(() => {
      try {
        if (!ctx || !crowdGain) return;
        const depth = 0.16 - 0.06 * crowdLevel;
        const k = 1 - depth + Math.random() * depth * 2;
        crowdGain.gain.setTargetAtTime(Math.max(0.0001, crowdBase * k), ctx.currentTime, 0.45);
      } catch {
        // silent
      }
    }, 2200);
  }

  // The sampled bed loops once its buffer has decoded; before that (or if the
  // file never arrives) the synthesized murmur is the whole bed.
  function startCrowdSample() {
    if (!ctx || crowdSampleSrc || !crowdSampleLow) return;
    const buf = sampleBufs[sources.crowdBed];
    if (!buf) return;
    try {
      crowdSampleSrc = ctx.createBufferSource();
      crowdSampleSrc.buffer = buf;
      crowdSampleSrc.loop = true;
      crowdSampleSrc.connect(crowdSampleLow);
      crowdSampleSrc.start(0, Math.random() * Math.max(0.001, buf.duration - 0.5));
    } catch {
      crowdSampleSrc = null;
    }
  }

  function applyCrowd() {
    if (!ctx || !crowdGain) return;
    const t = ctx.currentTime;
    const lvl = crowdLevel;
    crowdBase = 0.012 + Math.pow(lvl, 1.2) * 0.17;
    crowdGain.gain.setTargetAtTime(crowdBase, t, 0.45);
    if (crowdLow) crowdLow.frequency.setTargetAtTime(320 + 260 * lvl, t, 0.7);
    if (crowdMid) {
      crowdMid.frequency.setTargetAtTime(720 + 820 * lvl, t, 0.7);
      crowdMid.Q.setTargetAtTime(1.2 - 0.55 * lvl, t, 0.7);
    }
    if (crowdLowG) crowdLowG.gain.setTargetAtTime(0.55 + 0.25 * lvl, t, 0.7);
    if (crowdMidG) crowdMidG.gain.setTargetAtTime(0.35 + 0.5 * lvl, t, 0.7);
    if (crowdSampleLow) crowdSampleLow.frequency.setTargetAtTime(620 + 2300 * lvl, t, 0.7);
  }

  // ---------------------------------------------------------------- music

  let musicOut = null;

  function makeLayer() {
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    g.connect(musicOut);
    return g;
  }

  function ensureMusic() {
    if (!ctx || musicReady) return;
    musicReady = true;
    musicOut = ctx.createGain();
    musicOut.gain.value = 1;
    musicOut.connect(musicBus);

    leadLayer = makeLayer();
    harmonyLayer = makeLayer();
    drumLayer = makeLayer();
    droneLayer = makeLayer();
    heartLayer = makeLayer();

    // Low drone: D2 sine plus a soft A2 triangle, slowly breathing.
    try {
      const d1 = ctx.createOscillator();
      d1.type = 'sine';
      d1.frequency.value = 73.42;
      const d2 = ctx.createOscillator();
      d2.type = 'triangle';
      d2.frequency.value = 110;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 320;
      lowpass.Q.value = 0.4;
      const g1 = ctx.createGain();
      g1.gain.value = 0.5;
      const g2 = ctx.createGain();
      g2.gain.value = 0.18;
      d1.connect(g1).connect(lowpass);
      d2.connect(g2).connect(lowpass);
      lowpass.connect(droneLayer);
      const vib = ctx.createOscillator();
      vib.frequency.value = 0.07;
      const vibDepth = ctx.createGain();
      vibDepth.gain.value = 4;
      vib.connect(vibDepth).connect(d2.detune);
      d1.start();
      d2.start();
      vib.start();
    } catch {
      // Drone is optional.
    }

    applyLayers();
  }

  function applyLayers() {
    if (!ctx || !leadLayer) return;
    const cfg = SCENES[scene] || SCENES.silent;
    const d = danger;
    // 1 below `lo`, 0 above `hi`.
    const fade = (lo, hi) => clamp01((hi - d) / (hi - lo));
    const leadF = fade(0.4, 0.5); // lead drops first, above 0.4
    const harmF = fade(0.6, 0.7); // harmony next, above 0.6
    const drumF = fade(0.66, 0.78); // thins out ahead of the 0.8 heartbeat floor
    const droneF = fade(0.72, 0.8); // silent exactly at 0.8
    const heartF = clamp01((d - 0.7) / 0.15); // heartbeat owns 0.8 .. 1
    const t = ctx.currentTime;
    const set = (node, value) => {
      if (node) node.gain.setTargetAtTime(Math.max(0.0001, value), t, 0.35);
    };
    set(leadLayer, BASE_LAYER.lead * cfg.lead * leadF);
    set(harmonyLayer, BASE_LAYER.harmony * cfg.harmony * harmF);
    set(drumLayer, BASE_LAYER.drum * cfg.drum * drumF);
    set(droneLayer, BASE_LAYER.drone * cfg.drone * droneF);
    set(heartLayer, BASE_LAYER.heart * heartF);
  }

  function scheduleStep(i, when) {
    if (!leadLayer) return;
    const bar = Math.floor(i / STEPS_PER_BAR) % 8;
    if (i % STEPS_PER_BAR === 0) {
      const chord = CHORDS[bar];
      pad(when, chord, STEP * STEPS_PER_BAR * 0.96, harmonyLayer);
      pluck(when, chord[0] - 12, 3.5, 0.42, leadLayer);
    }
    const events = LEAD_AT.get(i);
    if (events) {
      for (let k = 0; k < events.length; k++) {
        const ev = events[k];
        pluck(when + ev.o * STEP, ev.m, ev.len * 0.92, ev.vel, leadLayer);
      }
    }
    const pattern = DRUMS[bar === 7 ? 1 : 0];
    const rel = i % STEPS_PER_BAR;
    for (let k = 0; k < pattern.length; k++) {
      if (pattern[k][0] === rel) drum(when, pattern[k][1], pattern[k][2], drumLayer);
    }
    if (danger > 0.72 && i % 4 === 0) {
      heartbeat(when, clamp01((danger - 0.72) / 0.28), heartLayer);
    }
  }

  function tick() {
    try {
      if (!ctx || scene === 'silent' || paused) return;
      const nowT = ctx.currentTime;
      if (nextTime < nowT - 0.5) nextTime = nowT + 0.05;
      const horizon = nowT + LOOKAHEAD;
      let guard = 0;
      while (nextTime < horizon && guard++ < 64) {
        scheduleStep(stepIndex, nextTime);
        nextTime += STEP;
        stepIndex = (stepIndex + 1) % LOOP_STEPS;
      }
    } catch {
      // silent
    }
  }

  function startScheduler() {
    if (!ctx || paused || scene === 'silent' || timer !== null) return;
    nextTime = ctx.currentTime + 0.08;
    stepIndex = 0;
    timer = setInterval(tick, WAKE_MS);
    tick();
  }

  function stopScheduler() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  // ------------------------------------------------------------------ cues

  function punchCue(t, opts) {
    const dmg = clamp(Math.round(Number(opts.dmg) || 4), 1, 8);
    const w = (dmg - 1) / 7;
    const p = jitter();
    const dest = panFor(opts.side);
    tone(t, { type: 'sine', f0: (150 - 26 * w) * p, f1: 52 - 14 * w, dur: 0.12 + 0.11 * w, gain: 0.32 + 0.42 * w, attack: 0.003, dest });
    tone(t, { type: 'triangle', f0: (260 - 40 * w) * p, f1: 120, dur: 0.07 + 0.05 * w, gain: 0.14 + 0.12 * w, attack: 0.002, dest });
    noiseHit(t, { dur: 0.05 + 0.03 * w, type: 'bandpass', freq: (1800 + 420 * w) * p, freqEnd: 620, q: 1.5, gain: 0.15 + 0.2 * w, attack: 0.0015, dest });
    noiseHit(t, { dur: 0.1 + 0.12 * w, type: 'lowpass', freq: 950, freqEnd: 180, q: 0.7, gain: 0.1 + 0.16 * w, attack: 0.002, dest });
    noiseHit(t, { dur: 0.016, type: 'highpass', freq: 3600, q: 0.8, gain: 0.05 + 0.07 * w, attack: 0.0008, dest });
    if (w > 0.5) tone(t, { type: 'sine', f0: 84 * p, f1: 36, dur: 0.3, gain: 0.22 + 0.22 * w, attack: 0.006, dest });
  }

  function whiffCue(t, opts) {
    const p = jitter();
    const dest = panFor(opts.side);
    noiseHit(t, { dur: 0.24, type: 'bandpass', freq: 520 * p, freqEnd: 2100, q: 1.1, gain: 0.16, attack: 0.05, dest });
    noiseHit(t + 0.02, { dur: 0.26, type: 'bandpass', freq: 1700 * p, freqEnd: 520, q: 1.3, gain: 0.12, attack: 0.06, dest });
    noiseHit(t, { dur: 0.2, type: 'highpass', freq: 3200, q: 0.6, gain: 0.045, attack: 0.06, dest });
  }

  function suddenDeathCue(t) {
    const p = jitter();
    for (let k = 0; k < 12; k++) {
      const at = t + k * 0.075 - k * k * 0.0022;
      const vel = 0.24 + (k / 12) * 0.55;
      const f = (95 + k * 6) * p;
      tone(at, { type: 'sine', f0: f, f1: f * 0.55, dur: 0.09 + k * 0.004, gain: vel, attack: 0.003 });
      noiseHit(at, { dur: 0.05, type: 'lowpass', freq: 400, freqEnd: 120, q: 0.8, gain: vel * 0.5, attack: 0.002 });
    }
    const end = t + 11 * 0.075 - 11 * 11 * 0.0022 + 0.12;
    tone(end, { type: 'sine', f0: 130 * p, f1: 42, dur: 0.5, gain: 0.6, attack: 0.006 });
    noiseHit(t + 0.28, { dur: 0.78, type: 'bandpass', freq: 300, freqEnd: 3000, q: 1.2, gain: 0.15, attack: 0.42 });
  }

  const CUES = {
    uiMove(t) {
      const p = jitter();
      tone(t, { type: 'sine', f0: 940 * p, f1: 780, dur: 0.05, gain: 0.09, attack: 0.002 });
      noiseHit(t, { dur: 0.02, type: 'highpass', freq: 4200, q: 0.8, gain: 0.04, attack: 0.001 });
    },
    uiSelect(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 1040 * p, f1: 1000, dur: 0.05, gain: 0.1, attack: 0.001 });
      tone(t + 0.055, { type: 'triangle', f0: 1420 * p, f1: 1390, dur: 0.08, gain: 0.1, attack: 0.001 });
      noiseHit(t, { dur: 0.025, type: 'highpass', freq: 5000, q: 0.7, gain: 0.03, attack: 0.001 });
    },
    uiBack(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 1000 * p, f1: 620, dur: 0.09, gain: 0.11, attack: 0.002 });
      noiseHit(t, { dur: 0.02, type: 'lowpass', freq: 1500, q: 0.8, gain: 0.03, attack: 0.001 });
    },
    stakeUp(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 600 * p, f1: 610, dur: 0.05, gain: 0.09, attack: 0.002 });
      tone(t + 0.06, { type: 'triangle', f0: 820 * p, f1: 830, dur: 0.06, gain: 0.09, attack: 0.002 });
    },
    stakeDown(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 820 * p, f1: 810, dur: 0.05, gain: 0.09, attack: 0.002 });
      tone(t + 0.06, { type: 'triangle', f0: 600 * p, f1: 590, dur: 0.06, gain: 0.09, attack: 0.002 });
    },
    accept(t) {
      woodClack(t);
    },
    acceptSure(t) {
      woodClack(t);
      const p = jitter();
      tone(t + 0.02, { type: 'triangle', f0: 660 * p, f1: 660, dur: 0.12, gain: 0.12, attack: 0.003 });
      tone(t + 0.11, { type: 'triangle', f0: 990 * p, f1: 985, dur: 0.22, gain: 0.12, attack: 0.003 });
      noiseHit(t + 0.11, { dur: 0.06, type: 'bandpass', freq: 2600, q: 3, gain: 0.05, attack: 0.001 });
    },
    acceptsReset(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 640 * p, f1: 250, dur: 0.2, gain: 0.16, attack: 0.003 });
      noiseHit(t, { dur: 0.14, type: 'lowpass', freq: 800, freqEnd: 260, q: 0.8, gain: 0.08, attack: 0.002 });
    },
    seal(t) {
      const p = jitter();
      tone(t, { type: 'sine', f0: 120 * p, f1: 50, dur: 0.26, gain: 0.5, attack: 0.004 });
      noiseHit(t, { dur: 0.09, type: 'lowpass', freq: 350, freqEnd: 120, q: 0.7, gain: 0.32, attack: 0.002 });
      noiseHit(t + 0.015, { dur: 0.05, type: 'bandpass', freq: 1100, q: 1.4, gain: 0.08, attack: 0.001 });
    },
    coins(t) {
      for (let k = 0; k < 6; k++) {
        const at = t + k * 0.05 + Math.random() * 0.035;
        const f = (2100 + k * 210 + Math.random() * 500) * jitter();
        tone(at, { type: 'triangle', f0: f, f1: f * 0.982, dur: 0.09 + Math.random() * 0.07, gain: 0.07, attack: 0.0015 });
        noiseHit(at, { dur: 0.03, type: 'bandpass', freq: Math.min(9000, f * 1.7), q: 3.5, gain: 0.045, attack: 0.001 });
      }
      tone(t + 0.34, { type: 'triangle', f0: 2600 * jitter(), f1: 2500, dur: 0.16, gain: 0.05, attack: 0.002 });
    },
    bellStart(t) {
      if (playSample(t, 'bellStart', { gain: 0.62, rate: 1 })) return;
      bell(t, 520 * jitter(), 1.5, 0.4);
      bell(t + 0.2, 523 * jitter(), 1.2, 0.16);
    },
    bellEnd(t) {
      if (playSample(t, 'bellEnd', { gain: 0.6, rate: 0.72 })) return;
      bell(t, 340 * jitter(), 1.9, 0.38);
      bell(t + 0.22, 338 * jitter(), 1.6, 0.18);
    },
    punch(t, opts) {
      const dmg = clamp(Math.round(Number(opts.dmg) || 4), 1, 8);
      const w = (dmg - 1) / 7;
      playSample(t, 'punch', {
        gain: 0.24 + 0.42 * w,
        rate: (1.06 - 0.09 * w) * jitter(),
        dest: panFor(opts.side),
      });
      punchCue(t, opts);
    },
    whiff(t, opts) {
      whiffCue(t, opts);
    },
    koThud(t) {
      const p = jitter();
      tone(t, { type: 'sine', f0: 96 * p, f1: 30, dur: 0.6, gain: 0.85, attack: 0.004 });
      noiseHit(t, { dur: 0.2, type: 'lowpass', freq: 320, freqEnd: 90, q: 0.7, gain: 0.5, attack: 0.002 });
      if (!playSample(t + 0.02, 'koThud', { gain: 0.44, rate: 0.62 })) bell(t + 0.02, 300 * p, 1.15, 0.3);
      tone(t + 0.02, { type: 'triangle', f0: 150 * p, f1: 60, dur: 0.35, gain: 0.2, attack: 0.004 });
    },
    doubleKo(t) {
      const p = jitter();
      if (playSample(t, 'doubleKo', { gain: 0.5, rate: jitter() })) {
        playSample(t + 0.18, 'doubleKo', { gain: 0.44, rate: jitter() });
      } else {
        bell(t, 480 * p, 0.9, 0.36);
        bell(t + 0.22, 486 * jitter(), 0.85, 0.3);
      }
      crowdBurst(t + 0.08, 0.9, 1.3);
      tone(t, { type: 'sine', f0: 90 * p, f1: 34, dur: 0.4, gain: 0.5, attack: 0.004 });
    },
    suddenDeath(t) {
      suddenDeathCue(t);
    },
    crowdCheer(t, opts) {
      const amt = opts.level == null ? 0.7 : clamp01(Number(opts.level) || 0);
      if (playSample(t, 'crowdCheer', { gain: 0.2 + 0.8 * amt, dest: crowdBus })) return;
      crowdBurst(t, amt, 1);
    },
    crowdGasp(t) {
      if (playSample(t, 'crowdGasp', { gain: 0.85, dest: crowdBus })) return;
      noiseHit(t, { dur: 0.34, type: 'bandpass', freq: 480, freqEnd: 2600, q: 1, gain: 0.25, attack: 0.26, dest: crowdBus });
      noiseHit(t + 0.02, { dur: 0.26, type: 'highpass', freq: 2000, q: 0.7, gain: 0.07, attack: 0.2, dest: crowdBus });
    },
    win(t) {
      const notes = [
        [0, 62, 0.16, 0.5], [0.14, 65, 0.16, 0.55], [0.28, 69, 0.22, 0.6],
        [0.44, 74, 0.55, 0.62], [0.44, 69, 0.55, 0.3],
        [0.6, 77, 0.7, 0.28], [0.6, 81, 0.7, 0.18],
      ];
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        fanfareNote(t + n[0], n[1], n[2], n[3]);
      }
      bell(t + 0.6, 1046 * jitter(), 0.9, 0.12);
    },
    lose(t) {
      const seq = [[0, 69, 0.3, 0.16], [0.22, 67, 0.3, 0.15], [0.44, 65, 0.32, 0.14], [0.68, 62, 0.8, 0.15]];
      for (let i = 0; i < seq.length; i++) {
        const n = seq[i];
        const f = midiFreq(n[1]) * jitter();
        tone(t + n[0], { type: 'triangle', f0: f, f1: f * 0.997, dur: n[2], gain: n[3], attack: 0.01, filterType: 'lowpass', filterFreq: 1500 });
      }
      tone(t + 0.68, { type: 'sine', f0: midiFreq(38), f1: midiFreq(38) * 0.995, dur: 1.1, gain: 0.22, attack: 0.05, filterType: 'lowpass', filterFreq: 300 });
    },
    verifyOk(t) {
      bell(t, 880 * jitter(), 0.7, 0.22);
      bell(t + 0.13, 1320 * jitter(), 0.65, 0.16);
      tone(t + 0.13, { type: 'sine', f0: 2640 * jitter(), f1: 2630, dur: 0.5, gain: 0.045, attack: 0.01 });
    },
    verifyFail(t) {
      const p = jitter();
      tone(t, { type: 'triangle', f0: 230 * p, f1: 170, dur: 0.3, gain: 0.16, attack: 0.01, filterType: 'lowpass', filterFreq: 900 });
      tone(t + 0.17, { type: 'triangle', f0: 180 * p, f1: 118, dur: 0.45, gain: 0.16, attack: 0.01, filterType: 'lowpass', filterFreq: 700 });
      noiseHit(t + 0.17, { dur: 0.18, type: 'lowpass', freq: 420, freqEnd: 140, q: 0.7, gain: 0.1, attack: 0.004 });
    },
    closingWarn(t) {
      const p = jitter();
      tone(t, { type: 'sawtooth', f0: 112 * p, f1: 105, dur: 0.95, gain: 0.16, attack: 0.16, filterType: 'lowpass', filterFreq: 430, q: 1.1 });
      tone(t + 0.04, { type: 'triangle', f0: 166 * p, f1: 158, dur: 0.85, gain: 0.09, attack: 0.18, filterType: 'lowpass', filterFreq: 600 });
      noiseHit(t + 0.05, { dur: 0.6, type: 'lowpass', freq: 240, freqEnd: 120, gain: 0.05, attack: 0.2 });
    },
  };

  function cue(name, opts) {
    try {
      if (!ctx || unavailable || muted || paused) return;
      const fn = CUES[name];
      if (typeof fn !== 'function') return;
      const t0 = ctx.currentTime;
      const options = opts || {};
      const delay = Math.max(0, Number(options.delay) || 0);
      const when = t0 + delay;
      const key = name + '|' + (options.side || '');
      const last = lastCueAt.get(key);
      // Stacked identical cues (same cue, same side, same instant) are 40 ms
      // apart minimum; deliberately offset cues (opts.delay) still play.
      if (last !== undefined && Math.abs(when - last) < 0.04) return;
      lastCueAt.set(key, when);
      fn(when, options);
    } catch {
      // all cue failures are silent
    }
  }

  // ----------------------------------------------------------------- public

  function unlock() {
    try {
      if (unavailable) return;
      if (!ctx) {
        const AC = typeof globalThis !== 'undefined' ? globalThis.AudioContext || globalThis.webkitAudioContext : null;
        if (!AC) {
          unavailable = true;
          return;
        }
        ctx = new AC();
        buildGraph();
        bindVisibility();
      }
      if (typeof document !== 'undefined' && document.hidden) paused = true;
      if (ctx.state !== 'running') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      startCrowd();
      ensureMusic();
      loadSamples();
      applyCrowd();
      applyLayers();
      if (scene !== 'silent' && !paused) startScheduler();
    } catch {
      // no audio: stay a no-op
    }
  }

  function setMuted(value) {
    try {
      muted = !!value;
      if (ctx && master) {
        master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
      }
    } catch {
      // silent
    }
  }

  function setCrowd(level) {
    try {
      const v = clamp(Number(level) || 0, 0, 1);
      if (v === crowdLevel) return;
      crowdLevel = v;
      applyCrowd();
    } catch {
      // silent
    }
  }

  function setDanger(level) {
    try {
      const v = clamp(Number(level) || 0, 0, 1);
      if (v === danger) return;
      danger = v;
      applyLayers();
    } catch {
      // silent
    }
  }

  function setScene(name) {
    try {
      if (!Object.prototype.hasOwnProperty.call(SCENES, name)) return;
      if (name === scene) return;
      scene = name;
      if (!ctx) return;
      applyLayers();
      if (name === 'silent') stopScheduler();
      else startScheduler();
    } catch {
      // silent
    }
  }

  function bindVisibility() {
    if (visibilityBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      try {
        if (document.hidden) {
          paused = true;
          stopScheduler();
          if (ctx && ctx.state === 'running') {
            const p = ctx.suspend();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } else {
          paused = false;
          if (ctx && ctx.state !== 'running') {
            const p = ctx.resume();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
          if (scene !== 'silent') startScheduler();
        }
      } catch {
        // silent
      }
    });
  }

  return {
    unlock,
    setMuted,
    get muted() {
      return muted;
    },
    set muted(value) {
      setMuted(value);
    },
    cue,
    setCrowd,
    setDanger,
    setScene,
  };
}
