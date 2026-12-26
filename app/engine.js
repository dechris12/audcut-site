'use strict';
/* AudCut PC engine. Same DSP design as the Android app: streaming effect chain,
   WSOLA time-stretch, cubic resampler, mixer, procedural sounds, BPM detection. */
(function (root) {
  const SR = 44100;
  const PAD = 4096;
  const TWO_PI = Math.PI * 2;

  // ------------------------------------------------------------------ effect definitions
  const S = (key, label, min, max, def, step, unit, section) => ({ key, label, min, max, def, step, unit, section });
  const FX_SPECS = [
    S('gainDb', 'Gain', -40, 24, 0, 0.5, ' dB', 'Level'),
    S('pan', 'Balance', -1, 1, 0, 0.05, '', 'Level'),
    S('fadeIn', 'Fade in', 0, 10000, 0, 50, ' ms', 'Level'),
    S('fadeOut', 'Fade out', 0, 10000, 0, 50, ' ms', 'Level'),
    S('fadeCurve', 'Fade shape (0 line, 1 smooth, 2 curve)', 0, 2, 0, 1, '', 'Level'),
    S('normalize', 'Normalize', 0, 1, 0, 1, 'on', 'Level'),
    S('tempo', 'Speed (keeps pitch)', 0.25, 4, 1, 0.01, 'x', 'Time and pitch'),
    S('pitch', 'Pitch', -24, 24, 0, 0.1, ' st', 'Time and pitch'),
    S('vari', 'Varispeed (speed + pitch)', 0.25, 4, 1, 0.01, 'x', 'Time and pitch'),
    S('reverse', 'Reverse', 0, 1, 0, 1, 'on', 'Time and pitch'),
    S('eqLow', 'Bass', -18, 18, 0, 0.5, ' dB', 'EQ and filters'),
    S('eqMid', 'Mid', -18, 18, 0, 0.5, ' dB', 'EQ and filters'),
    S('midFreq', 'Mid frequency', 200, 8000, 1200, 50, ' Hz', 'EQ and filters'),
    S('eqHigh', 'Treble', -18, 18, 0, 0.5, ' dB', 'EQ and filters'),
    S('lowCut', 'Low cut', 20, 2000, 20, 10, ' Hz', 'EQ and filters'),
    S('highCut', 'High cut', 500, 20000, 20000, 100, ' Hz', 'EQ and filters'),
    S('comp', 'Compressor', 0, 1, 0, 0.05, '', 'Dynamics'),
    S('gate', 'Noise gate', -80, -10, -80, 1, ' dB', 'Dynamics'),
    S('echoMs', 'Echo time', 0, 1500, 0, 10, ' ms', 'Space'),
    S('echoFb', 'Echo feedback', 0, 0.9, 0.4, 0.05, '', 'Space'),
    S('echoMix', 'Echo mix', 0, 1, 0, 0.05, '', 'Space'),
    S('echoPing', 'Ping-pong echo', 0, 1, 0, 1, 'on', 'Space'),
    S('reverbMix', 'Reverb mix', 0, 1, 0, 0.05, '', 'Space'),
    S('reverbSize', 'Reverb size', 0, 1, 0.5, 0.05, '', 'Space'),
    S('reverbDamp', 'Reverb damping', 0, 1, 0.5, 0.05, '', 'Space'),
    S('drive', 'Drive / distortion', 0, 1, 0, 0.05, '', 'Color'),
    S('crush', 'Bit crush', 0, 14, 0, 1, ' bits', 'Color'),
    S('downsample', 'Sample hold', 1, 40, 1, 1, 'x', 'Color'),
    S('tremRate', 'Tremolo rate', 0, 20, 0, 0.5, ' Hz', 'Color'),
    S('tremDepth', 'Tremolo depth', 0, 1, 0.5, 0.05, '', 'Color'),
    S('robot', 'Ring mod (robot)', 0, 2000, 0, 10, ' Hz', 'Color'),
    S('chorus', 'Chorus', 0, 1, 0, 0.05, '', 'Modulation'),
    S('flanger', 'Flanger', 0, 1, 0, 0.05, '', 'Modulation'),
    S('autoPan', 'Auto-pan (8D) rate', 0, 8, 0, 0.05, ' Hz', 'Modulation'),
    S('autoPanDepth', 'Auto-pan depth', 0, 1, 1, 0.05, '', 'Modulation'),
    S('width', 'Stereo width', 0, 2, 1, 0.05, '', 'Stereo'),
    S('mono', 'Mono', 0, 1, 0, 1, 'on', 'Stereo'),
    S('swap', 'Swap left / right', 0, 1, 0, 1, 'on', 'Stereo'),
    S('invert', 'Invert phase', 0, 1, 0, 1, 'on', 'Stereo'),
    S('vocalCut', 'Remove vocals (center cut)', 0, 1, 0, 1, 'on', 'Stereo'),
    S('autotune', 'Auto-tune (slow)', 0, 1, 0, 0.05, '', 'Repair'),
    S('tuneKey', 'Auto-tune key (0 = C, 11 = B)', 0, 11, 0, 1, '', 'Repair'),
    S('tuneScale', 'Scale (0 all, 1 major, 2 minor)', 0, 2, 0, 1, '', 'Repair'),
    S('denoise', 'Noise reduction (slow)', 0, 1, 0, 0.05, '', 'Repair')
  ];
  const FX_DEF = {};
  FX_SPECS.forEach(s => { FX_DEF[s.key] = s.def; });
  const HEAVY_KEYS = ['tempo', 'pitch', 'vari', 'reverse', 'normalize', 'denoise', 'autotune', 'tuneKey', 'tuneScale'];
  const CLIP_ONLY = ['tempo', 'pitch', 'vari', 'reverse', 'normalize', 'denoise', 'autotune', 'tuneKey', 'tuneScale', 'fadeIn', 'fadeOut', 'fadeCurve'];

  const fxGet = (fx, k) => (fx && fx[k] !== undefined) ? fx[k] : FX_DEF[k];
  const fxOn = (fx, k) => fxGet(fx, k) >= 0.5;
  function fxSet(fx, k, v) { if (Math.abs(v - FX_DEF[k]) < 1e-6) delete fx[k]; else fx[k] = v; }
  const fxKey = fx => Object.keys(fx || {}).sort().map(k => k + '=' + fx[k]).join(',');
  const fxHeavyKey = fx => HEAVY_KEYS.map(k => k + '=' + fxGet(fx, k)).join(',');
  const fxNeedsHeavy = fx => fxGet(fx, 'tempo') !== 1 || fxGet(fx, 'pitch') !== 0 || fxGet(fx, 'vari') !== 1 || fxOn(fx, 'reverse') || fxGet(fx, 'denoise') > 0 || fxGet(fx, 'autotune') > 0;

  const PRESETS = [
    ['Clean', {}],
    ["Giant", {"pitch": -10.0, "reverbMix": 0.2}],
    ["Child", {"pitch": 4.0, "eqHigh": 3.0}],
    ["Alien", {"pitch": 5.0, "robot": 400.0, "flanger": 0.6}],
    ["Choir", {"chorus": 0.9, "reverbMix": 0.35, "width": 1.5}],
    ["Stadium", {"reverbMix": 0.45, "reverbSize": 0.95, "echoMs": 350.0, "echoMix": 0.2}],
    ["Studio vocal", {"lowCut": 90.0, "denoise": 0.3, "comp": 0.55, "eqMid": 2.5, "midFreq": 3200.0, "eqHigh": 3.0, "normalize": 1.0, "reverbMix": 0.12}],
    ["Rap vocal", {"lowCut": 100.0, "denoise": 0.3, "comp": 0.75, "eqMid": 3.5, "midFreq": 3200.0, "eqHigh": 2.0, "normalize": 1.0, "reverbMix": 0.05}],
    ["Singer (warm, airy)", {"lowCut": 80.0, "denoise": 0.3, "comp": 0.45, "eqMid": 1.5, "midFreq": 3200.0, "eqHigh": 4.0, "normalize": 1.0, "reverbMix": 0.25, "eqLow": 2.0, "width": 1.2}],
    ["Dancehall vocal", {"lowCut": 100.0, "denoise": 0.3, "comp": 0.65, "eqMid": 3.0, "midFreq": 3200.0, "eqHigh": 3.0, "normalize": 1.0, "reverbMix": 0.1, "echoMs": 300.0, "echoMix": 0.18, "echoFb": 0.3}],
    ['Bass boost', { eqLow: 9, eqHigh: 1.5, comp: 0.2 }],
    ['Vocal clarity', { lowCut: 90, eqMid: 3, midFreq: 3000, eqHigh: 2, comp: 0.4 }],
    ['Podcast', { lowCut: 80, denoise: 0.4, comp: 0.6, normalize: 1, eqMid: 2, midFreq: 2500 }],
    ['Telephone', { lowCut: 400, highCut: 3400, eqMid: 6, midFreq: 1500, drive: 0.2 }],
    ['Radio', { lowCut: 300, highCut: 5000, drive: 0.15, comp: 0.5 }],
    ['Megaphone', { lowCut: 600, highCut: 4000, drive: 0.6 }],
    ['Underwater', { highCut: 700, chorus: 0.5, reverbMix: 0.2 }],
    ['Cathedral', { reverbMix: 0.5, reverbSize: 0.95, reverbDamp: 0.3 }],
    ['Echo room', { echoMs: 320, echoMix: 0.35, echoFb: 0.45 }],
    ['Dream', { reverbMix: 0.45, chorus: 0.5, eqHigh: 3 }],
    ['Slowed + reverb', { vari: 0.85, reverbMix: 0.35, reverbSize: 0.8, eqHigh: -2 }],
    ['Nightcore', { vari: 1.25 }],
    ['Chipmunk', { pitch: 7 }],
    ['Deep voice', { pitch: -5, eqLow: 3 }],
    ['Robot', { robot: 70, flanger: 0.6 }],
    ['Lo-fi', { highCut: 4500, lowCut: 120, crush: 5, downsample: 3, drive: 0.2 }],
    ['8D audio', { autoPan: 0.2, reverbMix: 0.25 }],
    ['Wide and shiny', { width: 1.6, eqHigh: 4 }],
    ['Karaoke (cut vocals)', { vocalCut: 1 }],
    ['Tremolo', { tremRate: 6, tremDepth: 0.7 }],
    ['Distorted', { drive: 0.8, highCut: 8000 }]
  ];
  function applyPreset(fx, name, keep) {
    const p = PRESETS.find(x => x[0] === name);
    if (!p) return;
    const kept = {};
    keep.forEach(k => { if (fx[k] !== undefined) kept[k] = fx[k]; });
    Object.keys(fx).forEach(k => delete fx[k]);
    Object.keys(kept).forEach(k => fxSet(fx, k, kept[k]));
    Object.keys(p[1]).forEach(k => fxSet(fx, k, p[1][k]));
  }

  // ------------------------------------------------------------------ clip helpers
  const clipRate = c => fxGet(c.fx, 'tempo') * fxGet(c.fx, 'vari');
  const clipRev = c => fxOn(c.fx, 'reverse');
  const clipNat = c => Math.max(1, Math.round(c.sl / clipRate(c)));
  const clipDur = c => c.ld > 0 ? c.ld : clipNat(c);
  const clipEnd = c => c.start + clipDur(c);

  // ------------------------------------------------------------------ biquad
  class Biquad {
    constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
    set(b0, b1, b2, a0, a1, a2) { this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; }
    p(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
    lowpass(f, q) { const w = TWO_PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); this.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al); }
    highpass(f, q) { const w = TWO_PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); this.set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al); }
    peak(f, q, db) { const a = Math.pow(10, db / 40), w = TWO_PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); this.set(1 + al * a, -2 * c, 1 - al * a, 1 + al / a, -2 * c, 1 - al / a); }
    lowShelf(f, db) {
      const a = Math.pow(10, db / 40), w = TWO_PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / 2 * Math.SQRT2, sa = 2 * Math.sqrt(a) * al;
      this.set(a * ((a + 1) - (a - 1) * c + sa), 2 * a * ((a - 1) - (a + 1) * c), a * ((a + 1) - (a - 1) * c - sa), (a + 1) + (a - 1) * c + sa, -2 * ((a - 1) + (a + 1) * c), (a + 1) + (a - 1) * c - sa);
    }
    highShelf(f, db) {
      const a = Math.pow(10, db / 40), w = TWO_PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / 2 * Math.SQRT2, sa = 2 * Math.sqrt(a) * al;
      this.set(a * ((a + 1) + (a - 1) * c + sa), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - sa), (a + 1) - (a - 1) * c + sa, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - sa);
    }
  }

  class Comb {
    constructor(n) { this.b = new Float32Array(n); this.i = 0; this.f = 0; }
    p(x, fb, damp) { const y = this.b[this.i]; this.f = y * (1 - damp) + this.f * damp; this.b[this.i] = x + this.f * fb; if (++this.i >= this.b.length) this.i = 0; return y; }
  }
  class Allpass {
    constructor(n) { this.b = new Float32Array(n); this.i = 0; }
    p(x) { const bo = this.b[this.i]; const y = -x + bo; this.b[this.i] = x + bo * 0.5; if (++this.i >= this.b.length) this.i = 0; return y; }
  }

  // ------------------------------------------------------------------ chain
  const COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const APS = [556, 441, 341, 225];

  class Chain {
    constructor(fx, master) {
      const g = k => fxGet(fx, k);
      this.master = !!master;
      this.gain = Math.pow(10, g('gainDb') / 20);
      this.fadeIn = Math.floor(g('fadeIn') * SR / 1000);
      this.fadeOut = Math.floor(g('fadeOut') * SR / 1000);
      this.curve = Math.floor(g('fadeCurve'));
      this.eqLow = g('eqLow'); this.eqMid = g('eqMid'); this.eqHigh = g('eqHigh');
      this.lowCut = g('lowCut'); this.highCut = g('highCut');
      this.hpOn = this.lowCut > 20.5; this.lpOn = this.highCut < 19900;
      const mk = () => [new Biquad(), new Biquad()];
      this.bLow = mk(); this.bMid = mk(); this.bHigh = mk(); this.hp1 = mk(); this.hp2 = mk(); this.lp1 = mk(); this.lp2 = mk();
      for (let c = 0; c < 2; c++) {
        if (this.eqLow) this.bLow[c].lowShelf(200, this.eqLow);
        if (this.eqMid) this.bMid[c].peak(g('midFreq'), 0.9, this.eqMid);
        if (this.eqHigh) this.bHigh[c].highShelf(6000, this.eqHigh);
        if (this.hpOn) { this.hp1[c].highpass(this.lowCut, 0.707); this.hp2[c].highpass(this.lowCut, 0.707); }
        if (this.lpOn) { this.lp1[c].lowpass(this.highCut, 0.707); this.lp2[c].lowpass(this.highCut, 0.707); }
      }
      this.vocalCut = fxOn(fx, 'vocalCut'); this.swap = fxOn(fx, 'swap'); this.invert = fxOn(fx, 'invert'); this.mono = fxOn(fx, 'mono'); this.width = g('width');
      const gateDb = g('gate');
      this.gateOn = gateDb > -79; this.gateThr = Math.pow(10, gateDb / 20); this.gEnv = 0; this.gGain = 1;
      this.drive = g('drive'); this.driveK = 1 + this.drive * 14; this.driveComp = 1 / (1 + this.drive * 3.5);
      this.crushBits = Math.floor(g('crush')); this.crushLevels = Math.pow(2, Math.max(1, 16 - this.crushBits) - 1);
      this.hold = Math.floor(g('downsample')); this.holdCnt = 0; this.holdL = 0; this.holdR = 0;
      this.tremRate = g('tremRate'); this.tremDepth = g('tremDepth'); this.tremPh = 0;
      this.robot = g('robot'); this.robotPh = 0;
      this.chorus = g('chorus');
      if (this.chorus > 0) { this.chL = new Float32Array(4096); this.chR = new Float32Array(4096); this.chW = 0; this.chPh = 0; }
      this.flanger = g('flanger');
      if (this.flanger > 0) { this.flL = new Float32Array(2048); this.flR = new Float32Array(2048); this.flW = 0; this.flPh = 0; }
      this.comp = g('comp'); this.compRatio = 1 + this.comp * 7; this.compThr = -10 - this.comp * 20;
      this.compMakeup = (-this.compThr) * (1 - 1 / this.compRatio) * 0.55; this.cEnv = 0;
      this.cAtt = 1 - Math.exp(-1 / (0.005 * SR)); this.cRel = 1 - Math.exp(-1 / (0.12 * SR));
      this.echoD = Math.floor(g('echoMs') * SR / 1000); this.echoFb = g('echoFb'); this.echoMix = g('echoMix'); this.echoPing = fxOn(fx, 'echoPing');
      this.echoOn = this.echoD > 64 && this.echoMix > 0;
      if (this.echoOn) { this.eL = new Float32Array(this.echoD); this.eR = new Float32Array(this.echoD); this.eW = 0; }
      this.revMix = g('reverbMix'); this.revOn = this.revMix > 0;
      this.revFb = 0.7 + 0.28 * g('reverbSize'); this.revDamp = g('reverbDamp') * 0.4;
      if (this.revOn) {
        this.cL = COMB.map(n => new Comb(n)); this.cR = COMB.map(n => new Comb(n + 23));
        this.aL = APS.map(n => new Allpass(n)); this.aR = APS.map(n => new Allpass(n + 23));
      }
      this.pan = g('pan'); this.autoRate = g('autoPan'); this.autoDepth = g('autoPanDepth'); this.apPh = 0;
      this.limGain = 1;
    }
    shape(t) { const x = t < 0 ? 0 : t > 1 ? 1 : t; return this.curve === 1 ? x * x * (3 - 2 * x) : this.curve === 2 ? x * x : x; }
    run(bq, l, r, n) { const a = bq[0], b = bq[1]; for (let i = 0; i < n; i++) { l[i] = a.p(l[i]); r[i] = b.p(r[i]); } }
    frac(buf, w, delay) {
      const sz = buf.length; let rp = w - delay; while (rp < 0) rp += sz;
      const i0 = Math.floor(rp), f = rp - i0, i1 = i0 + 1 >= sz ? 0 : i0 + 1;
      return buf[i0 >= sz ? 0 : i0] * (1 - f) + buf[i1] * f;
    }
    process(l, r, n, pos0, dur) {
      let i;
      if (this.gain !== 1 || this.fadeIn > 0 || this.fadeOut > 0) {
        for (i = 0; i < n; i++) {
          let g = this.gain; const p = pos0 + i;
          if (this.fadeIn > 0 && p < this.fadeIn) g *= this.shape(p / this.fadeIn);
          if (this.fadeOut > 0 && dur !== Infinity) { const rem = dur - p; if (rem < this.fadeOut) g *= this.shape(rem / this.fadeOut); }
          l[i] *= g; r[i] *= g;
        }
      }
      if (this.eqLow) this.run(this.bLow, l, r, n);
      if (this.eqMid) this.run(this.bMid, l, r, n);
      if (this.eqHigh) this.run(this.bHigh, l, r, n);
      if (this.hpOn) { this.run(this.hp1, l, r, n); this.run(this.hp2, l, r, n); }
      if (this.lpOn) { this.run(this.lp1, l, r, n); this.run(this.lp2, l, r, n); }
      if (this.vocalCut) for (i = 0; i < n; i++) { const m = (l[i] - r[i]) * 0.5; l[i] = m; r[i] = m; }
      if (this.swap) for (i = 0; i < n; i++) { const t = l[i]; l[i] = r[i]; r[i] = t; }
      if (this.invert) for (i = 0; i < n; i++) { l[i] = -l[i]; r[i] = -r[i]; }
      if (this.width !== 1) for (i = 0; i < n; i++) { const mid = (l[i] + r[i]) * 0.5, side = (l[i] - r[i]) * 0.5 * this.width; l[i] = mid + side; r[i] = mid - side; }
      if (this.mono) for (i = 0; i < n; i++) { const m = (l[i] + r[i]) * 0.5; l[i] = m; r[i] = m; }
      if (this.gateOn) for (i = 0; i < n; i++) {
        const a = Math.max(Math.abs(l[i]), Math.abs(r[i]));
        this.gEnv = a > this.gEnv ? a : this.gEnv * 0.9995;
        const target = this.gEnv > this.gateThr ? 1 : 0;
        this.gGain += (target - this.gGain) * (target > this.gGain ? 0.011 : 0.00076);
        l[i] *= this.gGain; r[i] *= this.gGain;
      }
      if (this.drive > 0) for (i = 0; i < n; i++) { l[i] = Math.tanh(l[i] * this.driveK) * this.driveComp; r[i] = Math.tanh(r[i] * this.driveK) * this.driveComp; }
      if (this.crushBits > 0) for (i = 0; i < n; i++) { l[i] = Math.round(l[i] * this.crushLevels) / this.crushLevels; r[i] = Math.round(r[i] * this.crushLevels) / this.crushLevels; }
      if (this.hold > 1) for (i = 0; i < n; i++) { if (this.holdCnt <= 0) { this.holdL = l[i]; this.holdR = r[i]; this.holdCnt = this.hold; } this.holdCnt--; l[i] = this.holdL; r[i] = this.holdR; }
      if (this.tremRate > 0) for (i = 0; i < n; i++) {
        this.tremPh += TWO_PI * this.tremRate / SR; if (this.tremPh > TWO_PI) this.tremPh -= TWO_PI;
        const g = 1 - this.tremDepth * (0.5 + 0.5 * Math.sin(this.tremPh)); l[i] *= g; r[i] *= g;
      }
      if (this.robot > 0) for (i = 0; i < n; i++) {
        this.robotPh += TWO_PI * this.robot / SR; if (this.robotPh > TWO_PI) this.robotPh -= TWO_PI;
        const g = Math.sin(this.robotPh); l[i] *= g; r[i] *= g;
      }
      if (this.chorus > 0) {
        const bl = this.chL, br = this.chR, sz = bl.length;
        for (i = 0; i < n; i++) {
          this.chPh += TWO_PI * 0.8 / SR; if (this.chPh > TWO_PI) this.chPh -= TWO_PI;
          bl[this.chW] = l[i]; br[this.chW] = r[i];
          const dl = this.frac(bl, this.chW, (0.014 + 0.005 * Math.sin(this.chPh)) * SR);
          const dr = this.frac(br, this.chW, (0.014 + 0.005 * Math.sin(this.chPh + 1.7)) * SR);
          l[i] = l[i] * (1 - 0.4 * this.chorus) + dl * this.chorus * 0.6;
          r[i] = r[i] * (1 - 0.4 * this.chorus) + dr * this.chorus * 0.6;
          if (++this.chW >= sz) this.chW = 0;
        }
      }
      if (this.flanger > 0) {
        const bl = this.flL, br = this.flR, sz = bl.length;
        for (i = 0; i < n; i++) {
          this.flPh += TWO_PI * 0.3 / SR; if (this.flPh > TWO_PI) this.flPh -= TWO_PI;
          const d = (0.0035 + 0.0025 * Math.sin(this.flPh)) * SR;
          const dl = this.frac(bl, this.flW, d), dr = this.frac(br, this.flW, d);
          bl[this.flW] = l[i] + dl * 0.55; br[this.flW] = r[i] + dr * 0.55;
          l[i] = l[i] + dl * this.flanger * 0.8; r[i] = r[i] + dr * this.flanger * 0.8;
          if (++this.flW >= sz) this.flW = 0;
        }
      }
      if (this.comp > 0) for (i = 0; i < n; i++) {
        const lvl = Math.max(Math.abs(l[i]), Math.abs(r[i]));
        this.cEnv += (lvl - this.cEnv) * (lvl > this.cEnv ? this.cAtt : this.cRel);
        const db = Math.log(this.cEnv + 1e-9) * 8.685889;
        const over = db - this.compThr;
        const gdb = (over > 0 ? -over * (1 - 1 / this.compRatio) : 0) + this.compMakeup;
        const g = Math.exp(gdb * 0.1151293); l[i] *= g; r[i] *= g;
      }
      if (this.echoOn) {
        const bl = this.eL, br = this.eR;
        for (i = 0; i < n; i++) {
          const dl = bl[this.eW], dr = br[this.eW], xl = l[i], xr = r[i];
          if (this.echoPing) { bl[this.eW] = xl + dr * this.echoFb; br[this.eW] = xr + dl * this.echoFb; }
          else { bl[this.eW] = xl + dl * this.echoFb; br[this.eW] = xr + dr * this.echoFb; }
          l[i] = xl + dl * this.echoMix; r[i] = xr + dr * this.echoMix;
          if (++this.eW >= this.echoD) this.eW = 0;
        }
      }
      if (this.revOn) {
        const wet = this.revMix * 2.5;
        for (i = 0; i < n; i++) {
          const inp = (l[i] + r[i]) * 0.015; let oL = 0, oR = 0;
          for (let k = 0; k < 8; k++) { oL += this.cL[k].p(inp, this.revFb, this.revDamp); oR += this.cR[k].p(inp, this.revFb, this.revDamp); }
          for (let k = 0; k < 4; k++) { oL = this.aL[k].p(oL); oR = this.aR[k].p(oR); }
          l[i] += oL * wet; r[i] += oR * wet;
        }
      }
      if (this.pan !== 0 || this.autoRate > 0) for (i = 0; i < n; i++) {
        let p = this.pan;
        if (this.autoRate > 0) { this.apPh += TWO_PI * this.autoRate / SR; if (this.apPh > TWO_PI) this.apPh -= TWO_PI; p += this.autoDepth * Math.sin(this.apPh); }
        if (p > 1) p = 1; if (p < -1) p = -1;
        if (p > 0) l[i] *= (1 - p); else if (p < 0) r[i] *= (1 + p);
      }
      if (this.master) for (i = 0; i < n; i++) {
        const pk = Math.max(Math.abs(l[i]), Math.abs(r[i]));
        const target = pk > 0.98 ? 0.98 / pk : 1;
        this.limGain = target < this.limGain ? target : this.limGain + (target - this.limGain) * 0.0008;
        let a = l[i] * this.limGain, b = r[i] * this.limGain;
        l[i] = a > 1 ? 1 : a < -1 ? -1 : a; r[i] = b > 1 ? 1 : b < -1 ? -1 : b;
      }
    }
  }

  // ------------------------------------------------------------------ FFT (spectral denoise)
  class Fft {
    constructor(n) {
      this.n = n; this.cs = new Float32Array(n / 2); this.sn = new Float32Array(n / 2); this.rev = new Uint32Array(n);
      for (let i = 0; i < n / 2; i++) { this.cs[i] = Math.cos(TWO_PI * i / n); this.sn[i] = -Math.sin(TWO_PI * i / n); }
      const bits = Math.log2(n);
      for (let i = 0; i < n; i++) { let x = i, r = 0; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } this.rev[i] = r; }
    }
    forward(re, im) {
      const n = this.n;
      for (let i = 0; i < n; i++) { const j = this.rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1, step = n / len;
        for (let i = 0; i < n; i += len) {
          let k = 0;
          for (let j = i; j < i + half; j++) {
            const wr = this.cs[k], wi = this.sn[k];
            const xr = re[j + half] * wr - im[j + half] * wi, xi = re[j + half] * wi + im[j + half] * wr;
            re[j + half] = re[j] - xr; im[j + half] = im[j] - xi; re[j] += xr; im[j] += xi; k += step;
          }
        }
      }
    }
    inverse(re, im) {
      const n = this.n;
      for (let i = 0; i < n; i++) im[i] = -im[i];
      this.forward(re, im);
      for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
    }
  }

  // ------------------------------------------------------------------ stretch / resample / heavy
  function cubic(arr, last, pos) {
    const i1 = Math.floor(pos), f = pos - i1;
    const y0 = arr[Math.max(0, i1 - 1)], y1 = arr[Math.min(last, i1)], y2 = arr[Math.min(last, i1 + 1)], y3 = arr[Math.min(last, i1 + 2)];
    const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3, b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c = -0.5 * y0 + 0.5 * y2;
    return ((a * f + b) * f + c) * f + y1;
  }
  function resample(L, R, frames, ratio) {
    const outN = Math.max(1, Math.round(frames / ratio));
    const oL = new Float32Array(outN + PAD), oR = new Float32Array(outN + PAD), last = frames - 1;
    for (let i = 0; i < outN; i++) { const pos = i * ratio; oL[i] = cubic(L, last, pos); oR[i] = cubic(R, last, pos); }
    return { L: oL, R: oR, frames: outN };
  }
  /* Input arrays must be zero padded by PAD frames. */
  function wsola(L, R, frames, tempo) {
    const win = 2048, hs = 1024, tol = 512;
    const target = Math.max(1, Math.round(frames / tempo));
    if (frames < win * 2) return resample(L, R, frames, tempo);
    const oL = new Float32Array(target + PAD), oR = new Float32Array(target + PAD);
    const ha = hs * tempo, limit = frames + PAD - win;
    const hann = new Float32Array(win);
    for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos(TWO_PI * i / win);
    const aL = new Float32Array(win), aR = new Float32Array(win);
    let prevC = 0, k = 0, outPos = 0;
    while (outPos < target) {
      const nominal = Math.min(Math.floor(k * ha), limit);
      let c = nominal;
      if (k > 0) {
        const lo = Math.max(0, nominal - tol), hi = Math.min(limit, nominal + tol), ref = prevC + hs;
        let best = -1e30; c = Math.min(Math.max(nominal, lo), hi);
        for (let cand = lo; cand <= hi; cand += 2) {
          let dot = 0, en = 0;
          for (let j = 0; j < hs; j += 8) {
            const a = L[ref + j] + R[ref + j], b = L[cand + j] + R[cand + j];
            dot += a * b; en += b * b;
          }
          const score = dot / Math.sqrt(en + 1e-9);
          if (score > best) { best = score; c = cand; }
        }
      }
      for (let i = 0; i < win; i++) { const w = hann[i]; aL[i] += L[c + i] * w; aR[i] += R[c + i] * w; }
      for (let i = 0; i < hs; i++) { const o = outPos + i; if (o < target) { oL[o] = aL[i]; oR[o] = aR[i]; } }
      aL.copyWithin(0, hs, win); aR.copyWithin(0, hs, win); aL.fill(0, hs); aR.fill(0, hs);
      outPos += hs; prevC = c; k++;
    }
    return { L: oL, R: oR, frames: target };
  }
  function denoiseCh(x, frames, amount) {
    const n = 2048, h = 512, fft = new Fft(n);
    const win = new Float32Array(n); for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos(TWO_PI * i / n);
    const nFr = Math.max(1, Math.floor((frames - n) / h) + 1), alpha = 1 + 2 * amount;
    const re = new Float32Array(n), im = new Float32Array(n), en = new Float32Array(nFr);
    for (let f = 0; f < nFr; f++) { let e = 0; for (let i = 0; i < n; i += 4) { const v = x[Math.min(frames - 1, f * h + i)]; e += v * v; } en[f] = e; }
    const sorted = Float32Array.from(en).sort(); const thr = sorted[Math.max(0, Math.floor(nFr * 0.1))];
    const noise = new Float32Array(n / 2 + 1); let cnt = 0;
    for (let f = 0; f < nFr; f++) {
      if (en[f] > thr) continue;
      for (let i = 0; i < n; i++) { re[i] = x[Math.min(frames - 1, f * h + i)] * win[i]; im[i] = 0; }
      fft.forward(re, im); for (let k = 0; k <= n / 2; k++) noise[k] += Math.hypot(re[k], im[k]); cnt++;
    }
    if (cnt) for (let k = 0; k < noise.length; k++) noise[k] /= cnt;
    const y = new Float32Array(frames + n * 2);
    for (let f = 0; f < nFr; f++) {
      const base = f * h;
      for (let i = 0; i < n; i++) { re[i] = x[Math.min(frames - 1, base + i)] * win[i]; im[i] = 0; }
      fft.forward(re, im);
      for (let k = 0; k <= n / 2; k++) {
        const mag = Math.hypot(re[k], im[k]); const nm = Math.max(mag - alpha * noise[k], 0.06 * mag); const g = mag > 1e-9 ? nm / mag : 0;
        re[k] *= g; im[k] *= g; if (k > 0 && k < n / 2) { re[n - k] = re[k]; im[n - k] = -im[k]; }
      }
      fft.inverse(re, im);
      for (let i = 0; i < n; i++) y[base + i] += re[i] * win[i] / 1.5;
    }
    return y;
  }
  /* media: {L,R,frames}. Returns {L,R,off,frames,gain}. */
  function prepareClip(media, c) {
    const fx = c.fx;
    const ss = Math.min(Math.max(0, c.ss), Math.max(0, media.frames - 1));
    const sl = Math.max(1, Math.min(c.sl, media.frames - ss));
    const peak = (L, R, off, n) => { let pk = 0; for (let i = off; i < off + n; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > pk) pk = a; if (b > pk) pk = b; } return pk < 0.0005 ? 1 : 0.95 / pk; };
    if (!fxNeedsHeavy(fx)) return { L: media.L, R: media.R, off: ss, frames: sl, gain: fxOn(fx, 'normalize') ? peak(media.L, media.R, ss, sl) : 1 };
    let L = new Float32Array(sl + PAD), R = new Float32Array(sl + PAD);
    if (!clipRev(c)) { L.set(media.L.subarray(ss, ss + sl)); R.set(media.R.subarray(ss, ss + sl)); }
    else for (let i = 0; i < sl; i++) { L[i] = media.L[ss + sl - 1 - i]; R[i] = media.R[ss + sl - 1 - i]; }
    let frames = sl;
    const dn = fxGet(fx, 'denoise');
    if (dn > 0) { const a = denoiseCh(L, frames, dn), b = denoiseCh(R, frames, dn); L = new Float32Array(frames + PAD); R = new Float32Array(frames + PAD); L.set(a.subarray(0, frames)); R.set(b.subarray(0, frames)); }
    const at = fxGet(fx, 'autotune');
    if (at > 0) { const o = autoTune(L, R, frames, at, Math.round(fxGet(fx, 'tuneKey')), Math.round(fxGet(fx, 'tuneScale'))); L = o.L; R = o.R; }
    const p = Math.pow(2, fxGet(fx, 'pitch') / 12), t1 = fxGet(fx, 'tempo') / p, rr = p * fxGet(fx, 'vari');
    if (Math.abs(t1 - 1) > 0.0005) { const o = wsola(L, R, frames, t1); L = o.L; R = o.R; frames = Math.max(1, Math.round(frames / t1)); }
    if (Math.abs(rr - 1) > 0.0005) { const o = resample(L, R, frames, rr); L = o.L; R = o.R; frames = Math.max(1, Math.round(frames / rr)); }
    return { L, R, off: 0, frames, gain: fxOn(fx, 'normalize') ? peak(L, R, 0, frames) : 1 };
  }

  // ------------------------------------------------------------------ auto-tune (TD-PSOLA)
  function pitchPeriod(x, at) {
    const WIN = 1024, LO = 55, HI = 630;
    if (at + WIN + HI >= x.length) return 0;
    let e0 = 0; for (let i = 0; i < WIN; i += 2) e0 += x[at + i] * x[at + i];
    if (e0 < 0.05) return 0;
    const c = new Float32Array(HI + 1); let top = 0;
    for (let lag = LO; lag <= HI; lag++) {
      let s = 0, e = 0;
      for (let i = 0; i < WIN; i += 2) { const y = x[at + i + lag]; s += x[at + i] * y; e += y * y; }
      c[lag] = s / Math.sqrt(e0 * e + 1e-9); if (c[lag] > top) top = c[lag];
    }
    if (top < 0.6) return 0;
    for (let lag = LO + 1; lag < HI; lag++) if (c[lag] >= top * 0.9 && c[lag] >= c[lag - 1] && c[lag] >= c[lag + 1]) return lag;
    return 0;
  }
  function snapNote(note, key, scale) {
    let best = Math.round(note);
    if (!scale) return best;
    const steps = scale === 1 ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10], near = best; let d = 99;
    for (let n = near - 2; n <= near + 2; n++) if (steps.includes((((n - key) % 12) + 12) % 12) && Math.abs(n - note) < d) { d = Math.abs(n - note); best = n; }
    return best;
  }
  function autoTune(L, R, frames, amount, key, scale) {
    const HOP = 512, mono = new Float32Array(frames);
    for (let i = 0; i < frames; i++) mono[i] = (L[i] + R[i]) / 2;
    const periods = []; for (let a = 0; a <= frames; a += HOP) periods.push(pitchPeriod(mono, a));
    const marks = [];
    for (let a = 0; a < frames;) {
      marks.push(a);
      const p = periods[Math.floor(a / HOP)];
      if (!p) { a += 256; continue; }
      let best = a + p;
      for (let i = a + p - (p >> 3); i <= Math.min(frames - 1, a + p + (p >> 3)); i++) if (best < frames && mono[i] > mono[best]) best = i;
      a = best;
    }
    const l = new Float32Array(L.length), r = new Float32Array(R.length), w = new Float32Array(frames);
    for (let t = 0, m = 0; t < frames && marks.length;) {
      while (m + 1 < marks.length && Math.abs(marks[m + 1] - t) <= Math.abs(marks[m] - t)) m++;
      const src = marks[m], period = periods[Math.floor(src / HOP)], len = period || 256, out = Math.round(t);
      for (let k = -len; k < len; k++) {
        const i = src + k, o = out + k;
        if (i < 0 || i >= frames || o < 0 || o >= frames) continue;
        const h = 0.5 + 0.5 * Math.cos(Math.PI * k / len);
        l[o] += L[i] * h; r[o] += R[i] * h; w[o] += h;
      }
      let ratio = 1;
      if (period) { const note = 69 + 12 * Math.log2(SR / period / 440); ratio = Math.pow(2, (snapNote(note, key, scale) - note) * amount / 12); }
      t += len / ratio;
    }
    for (let i = 0; i < frames; i++) if (w[i] >= 0.001) { l[i] /= w[i]; r[i] /= w[i]; } else { l[i] = L[i]; r[i] = R[i]; }
    return { L: l, R: r };
  }

  // ------------------------------------------------------------------ mixer
  class Mixer {
    constructor() {
      this.snap = null; this.metronome = false; this.nextPos = -1;
      this.clipRt = new Map(); this.trackRt = new Map(); this.masterRt = null; this.duckEnv = new Map();
      this.tl = new Float32Array(8192); this.tr = new Float32Array(8192); this.buses = [];
    }
    reset() { this.clipRt.clear(); this.trackRt.clear(); this.masterRt = null; this.duckEnv.clear(); }
    chain(map, id, key, fx) { const c = map.get(id); if (c && c.key === key) return c.ch; const ch = new Chain(fx); map.set(id, { key, ch }); return ch; }
    render(start, n, outL, outR) {
      outL.fill(0, 0, n); outR.fill(0, 0, n);
      const s = this.snap; if (!s) return;
      if (start !== this.nextPos) this.reset();
      this.nextPos = start + n;
      const anySolo = s.tracks.some(t => t.solo);
      while (this.buses.length < s.tracks.length) this.buses.push({ l: new Float32Array(8192), r: new Float32Array(8192) });
      s.tracks.forEach((t, ti) => {
        const bl = this.buses[ti].l, br = this.buses[ti].r; bl.fill(0, 0, n); br.fill(0, 0, n);
        if (!this.only && (t.mute || (anySolo && !t.solo))) return;
        for (const c of t.clips) {
          if (this.only && c.id !== this.only) continue;
          if (start + n <= c.start || start >= c.start + c.dur + c.tail) continue;
          this.renderClip(c, start, n);
          for (let i = 0; i < n; i++) { bl[i] += this.tl[i]; br[i] += this.tr[i]; }
        }
        this.chain(this.trackRt, t.id, t.fxKey, t.fx).process(bl, br, n, 0, Infinity);
      });
      s.tracks.forEach((t, ti) => {
        if (t.duckBy < 0 || t.mute) return;
        const si = s.tracks.findIndex(o => o.id === t.duckBy); if (si < 0 || si === ti) return;
        const sl = this.buses[si].l, sr = this.buses[si].r, bl = this.buses[ti].l, br = this.buses[ti].r;
        let env = this.duckEnv.get(t.id) || 0;
        for (let i = 0; i < n; i++) {
          const a = Math.max(Math.abs(sl[i]), Math.abs(sr[i])); env += (a - env) * (a > env ? 0.01 : 0.0003);
          const g = 1 - t.duckAmt * Math.min(1, env * 6); bl[i] *= g; br[i] *= g;
        }
        this.duckEnv.set(t.id, env);
      });
      for (let ti = 0; ti < s.tracks.length; ti++) { const bl = this.buses[ti].l, br = this.buses[ti].r; for (let i = 0; i < n; i++) { outL[i] += bl[i]; outR[i] += br[i]; } }
      if (this.metronome) this.click(start, n, outL, outR, s.bpm);
      if (!this.masterRt || this.masterRt.key !== s.masterKey) this.masterRt = { key: s.masterKey, ch: new Chain(s.master, true) };
      this.masterRt.ch.process(outL, outR, n, 0, Infinity);
    }
    renderClip(c, start, n) {
      const tl = this.tl, tr = this.tr; tl.fill(0, 0, n); tr.fill(0, 0, n);
      const p = c.prep, p0 = start - c.start;
      if (p && p.frames > 0) {
        const i0 = Math.max(0, -p0), i1 = Math.min(n, c.dur - p0), g = p.gain;
        for (let i = i0; i < i1; i++) {
          const lp = p0 + i + (c.loop ? c.phase : 0), idx = c.loop ? lp % p.frames : lp;
          if (idx >= p.frames) continue;
          tl[i] = p.L[p.off + idx] * g; tr[i] = p.R[p.off + idx] * g;
        }
      }
      this.chain(this.clipRt, c.id, c.fxKey, c.fx).process(tl, tr, n, p0, c.dur);
    }
    click(start, n, l, r, bpm) {
      const spb = SR * 60 / bpm;
      for (let i = 0; i < n; i++) {
        const f = start + i, beat = Math.floor(f / spb), ph = f - beat * spb;
        if (ph < 2000) { const fr = beat % 4 === 0 ? 1500 : 1000; const v = Math.sin(TWO_PI * fr * ph / SR) * Math.exp(-ph / 280) * 0.35; l[i] += v; r[i] += v; }
      }
    }
  }

  /* project: {tracks, master, bpm}; getMedia(id) -> media. Caches prepared audio by key. */
  const prepCache = new Map();
  function buildSnap(p, getMedia, allowHeavy) {
    let missing = 0, length = 0;
    const tracks = p.tracks.map(t => {
      const clips = t.clips.map(c => {
        const m = getMedia(c.mid); let prep = null;
        if (m) {
          const key = c.mid + '|' + c.ss + '|' + c.sl + '|' + fxHeavyKey(c.fx);
          prep = prepCache.get(key) || null;
          if (!prep && (allowHeavy || !fxNeedsHeavy(c.fx))) { prep = prepareClip(m, c); prepCache.set(key, prep); }
        }
        if (!prep) missing++;
        const fx = Object.assign({}, c.fx), dur = clipDur(c);
        const tail = ((fxGet(fx, 'echoMix') > 0 && fxGet(fx, 'echoMs') > 0) || fxGet(fx, 'reverbMix') > 0) ? 66150 : 0;
        length = Math.max(length, c.start + dur);
        return { id: c.id, id: c.id, start: c.start, dur, tail, phase: c.ph || 0, loop: c.ld > 0, fx, fxKey: fxKey(fx), prep };
      });
      const fx = Object.assign({}, t.fx);
      return { id: t.id, fx, fxKey: fxKey(fx), mute: t.mute, solo: t.solo, duckBy: t.duckBy == null ? -1 : t.duckBy, duckAmt: t.duckAmt == null ? 0.6 : t.duckAmt, clips };
    });
    const mfx = Object.assign({}, p.master);
    return { tracks, master: mfx, masterKey: fxKey(mfx), bpm: p.bpm, length, missing };
  }
  function trimPrepCache(p) {
    const keep = new Set();
    p.tracks.forEach(t => t.clips.forEach(c => keep.add(c.mid + '|' + c.ss + '|' + c.sl + '|' + fxHeavyKey(c.fx))));
    for (const k of Array.from(prepCache.keys())) if (!keep.has(k)) prepCache.delete(k);
  }

  // ------------------------------------------------------------------ synth sounds
  const SYNTH_NAMES = ['Kick', 'Kick deep', 'Snare', 'Clap', 'Hi-hat closed', 'Hi-hat open', 'Tom', 'Rim shot', 'Cowbell', 'Shaker', '808 bass', 'Sub drop', 'Riser', 'Impact', 'Whoosh', 'Laser', 'Siren', 'Beep', 'Sine 440 Hz', 'Square lead', 'White noise', 'Pink noise', 'Brown noise', 'Vinyl crackle'];
  const synthCache = new Map();
  function synthMono(name) {
    if (synthCache.has(name)) return synthCache.get(name);
    let seed = 0; for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const D = { 'Kick': 0.45, 'Kick deep': 0.8, 'Snare': 0.3, 'Clap': 0.3, 'Hi-hat closed': 0.07, 'Hi-hat open': 0.4, 'Tom': 0.5, 'Rim shot': 0.1, 'Cowbell': 0.4, 'Shaker': 0.15, '808 bass': 1.2, 'Sub drop': 2, 'Riser': 4, 'Impact': 2, 'Whoosh': 1.5, 'Laser': 0.5, 'Siren': 3, 'Beep': 0.3, 'Sine 440 Hz': 2, 'Square lead': 1, 'White noise': 5, 'Pink noise': 5, 'Brown noise': 5, 'Vinyl crackle': 10 };
    const n = Math.floor((D[name] || 0.5) * SR), o = new Float32Array(n);
    let ph = 0, lp = 0, b0 = 0, b1 = 0, b2 = 0;
    const env = (t, d) => Math.exp(-t * d);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      switch (name) {
        case 'Kick': ph += TWO_PI * (45 + 130 * Math.exp(-t * 28)) / SR; v = Math.sin(ph) * env(t, 7) + (t < 0.004 ? (rnd() - 0.5) * 0.6 : 0); break;
        case 'Kick deep': ph += TWO_PI * (38 + 90 * Math.exp(-t * 20)) / SR; v = Math.sin(ph) * env(t, 3.5); break;
        case 'Snare': ph += TWO_PI * 185 / SR; v = (rnd() * 2 - 1) * env(t, 16) * 0.8 + Math.sin(ph) * env(t, 25) * 0.6; break;
        case 'Clap': { const b = (t < 0.012 || (t > 0.02 && t < 0.032) || (t > 0.04 && t < 0.052)) ? 1 : 0; v = (rnd() * 2 - 1) * (b * 0.9 + env(t, 14) * 0.5); lp += (v - lp) * 0.35; v = lp * 1.6; break; }
        case 'Hi-hat closed': case 'Hi-hat open': { const x = rnd() * 2 - 1; v = (x - lp); lp = x; v *= env(t, name === 'Hi-hat closed' ? 55 : 9) * 0.8; break; }
        case 'Tom': ph += TWO_PI * (110 + 90 * Math.exp(-t * 14)) / SR; v = Math.sin(ph) * env(t, 8); break;
        case 'Rim shot': ph += TWO_PI * 1700 / SR; v = (Math.sin(ph) * 0.6 + (rnd() * 2 - 1) * 0.4) * env(t, 60); break;
        case 'Cowbell': v = ((Math.sin(TWO_PI * 540 * t) > 0 ? 1 : -1) + (Math.sin(TWO_PI * 800 * t) > 0 ? 1 : -1)) * 0.25 * env(t, 10); break;
        case 'Shaker': { const x = rnd() * 2 - 1; v = (x - lp) * 0.5; lp = x; v *= Math.sqrt(Math.sin(Math.PI * Math.min(1, t / 0.15))) * env(t, 6); break; }
        case '808 bass': ph += TWO_PI * (52 + 40 * Math.exp(-t * 18)) / SR; v = Math.tanh(Math.sin(ph) * env(t, 2.2) * 2.2) * 0.8; break;
        case 'Sub drop': ph += TWO_PI * (90 * Math.exp(-t * 1.3) + 28) / SR; v = Math.sin(ph) * Math.max(0, 1 - t / 2); break;
        case 'Riser': { const x = rnd() * 2 - 1, a = 0.02 + 0.8 * (t / 4) * (t / 4); lp += (x - lp) * a; v = lp * (0.2 + 0.8 * t / 4); if (t > 3.9) v *= (4 - t) * 10; break; }
        case 'Impact': { ph += TWO_PI * (50 * Math.exp(-t * 3) + 30) / SR; const x = rnd() * 2 - 1; lp += (x - lp) * 0.08; v = Math.sin(ph) * env(t, 2) + lp * env(t, 3) * 1.5; break; }
        case 'Whoosh': { const x = rnd() * 2 - 1, a = 0.02 + 0.5 * Math.sin(Math.PI * t / 1.5); lp += (x - lp) * a; v = lp * Math.sin(Math.PI * t / 1.5) * 1.6; break; }
        case 'Laser': ph += TWO_PI * (2400 * Math.exp(-t * 7) + 200) / SR; v = Math.sin(ph) * env(t, 4); break;
        case 'Siren': ph += TWO_PI * (700 + 300 * Math.sin(TWO_PI * 0.8 * t)) / SR; v = Math.sin(ph) * 0.7 * (t > 2.8 ? (3 - t) * 5 : 1); break;
        case 'Beep': ph += TWO_PI * 1000 / SR; v = Math.sin(ph) * Math.min(1, Math.max(0, t < 0.01 ? t / 0.01 : t > 0.28 ? (0.3 - t) / 0.02 : 1)); break;
        case 'Sine 440 Hz': ph += TWO_PI * 440 / SR; v = Math.sin(ph) * 0.8 * (t > 1.95 ? (2 - t) * 20 : 1); break;
        case 'Square lead': ph += TWO_PI * 220 / SR; v = (Math.sin(ph) > 0 ? 0.35 : -0.35) * env(t, 2.5); break;
        case 'White noise': v = (rnd() * 2 - 1) * 0.5; break;
        case 'Pink noise': { const w = rnd() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; v = (b0 + b1 + b2 + w * 0.1848) * 0.11; break; }
        case 'Brown noise': { const w = rnd() * 2 - 1; lp = (lp + 0.02 * w) / 1.02; v = lp * 3.5; break; }
        case 'Vinyl crackle': v = rnd() < 0.0008 ? (rnd() * 2 - 1) * 0.9 : 0; lp += (v - lp) * 0.6; v = lp + (rnd() * 2 - 1) * 0.012; break;
      }
      o[i] = Math.max(-1, Math.min(1, v));
    }
    const fo = Math.min(n, 200); for (let i = 0; i < fo; i++) o[n - 1 - i] *= i / fo;
    synthCache.set(name, o); return o;
  }
  const BEAT_ROWS = ['Kick', 'Snare', 'Clap', 'Hi-hat closed', 'Hi-hat open', 'Tom', 'Cowbell', '808 bass'];
  function renderBeat(pat, bpm, swing, bars) {
    const stepF = SR * 60 / bpm / 4, total = Math.round(stepF * 16 * bars);
    const L = new Float32Array(total);
    BEAT_ROWS.forEach((row, r) => {
      const snd = synthMono(row);
      for (let s = 0; s < 16 * bars; s++) {
        if (!pat[r][s % 16]) continue;
        let t = s * stepF; if (s % 2 === 1) t += swing * 0.33 * stepF;
        const st = Math.round(t);
        for (let i = 0; i < snd.length; i++) L[(st + i) % total] += snd[i] * 0.7;
      }
    });
    for (let i = 0; i < total; i++) L[i] = Math.tanh(L[i]);
    return { L, R: Float32Array.from(L), frames: total };
  }

  // ------------------------------------------------------------------ BPM detection
  function detectBpm(L, R, frames) {
    const hop = 256, usable = Math.min(frames, SR * 150), n = Math.floor(usable / hop);
    if (n < 400) return null;
    const env = new Float32Array(n);
    for (let k = 0; k < n; k++) { let e = 0, prev = 0; for (let i = 0; i < hop; i += 2) { const m = (L[k * hop + i] + R[k * hop + i]) * 0.5; const d = m - prev; prev = m; e += d * d; } env[k] = Math.sqrt(e); }
    const on = new Float32Array(n); let mean = 0;
    for (let k = 1; k < n; k++) { const d = Math.log(1 + 100 * env[k]) - Math.log(1 + 100 * env[k - 1]); on[k] = d > 0 ? d : 0; mean += on[k]; }
    mean /= n; for (let k = 0; k < n; k++) on[k] = Math.max(0, on[k] - mean * 0.8);
    const hopSec = hop / SR, lagMin = Math.round(60 / 190 / hopSec), lagMax = Math.round(60 / 65 / hopSec);
    const ac = new Float64Array(lagMax * 2 + 3);
    for (let lag = lagMin - 1; lag <= Math.min(lagMax * 2 + 1, ac.length - 1); lag++) { let s = 0; for (let i = 0; i + lag < n; i++) s += on[i] * on[i + lag]; ac[lag] = s / (n - lag); }
    let bestLag = lagMin, best = -1;
    for (let lag = lagMin; lag <= lagMax; lag++) { const sc = ac[lag] + 0.5 * ac[lag * 2] + 0.25 * ac[Math.min(lag * 3, ac.length - 1)] + 0.3 * (ac[lag - 1] + ac[lag + 1]); if (sc > best) { best = sc; bestLag = lag; } }
    if (best <= 0) return null;
    const y0 = ac[bestLag - 1], y1 = ac[bestLag], y2 = ac[bestLag + 1], den = y0 - 2 * y1 + y2;
    const shift = Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0;
    let bpm = 60 / ((bestLag + Math.max(-1, Math.min(1, shift))) * hopSec);
    while (bpm > 160) bpm /= 2;
    while (bpm < 80) bpm *= 2;
    bpm = Math.round(bpm * 10) / 10;
    const useLag = Math.max(2, Math.round(60 / (bpm * hopSec)));
    let bestPh = 0, bestS = -1;
    for (let p = 0; p < useLag; p++) { let s = 0; for (let i = p; i < n; i += useLag) s += on[i]; if (s > bestS) { bestS = s; bestPh = p; } }
    return { bpm, offset: bestPh * hop };
  }

  // ------------------------------------------------------------------ encoders
  function le32(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]; }
  function le16(v) { return [v & 255, (v >> 8) & 255]; }
  function ascii(s) { return Array.from(s).map(c => c.charCodeAt(0) & 255); }
  /* chunks: array of {L,R,n} already rendered; tags: {title,artist,album,year,genre} */
  function encodeWav(chunks, totalFrames, bits, isFloat, tags, noDither) {
    const bytes = bits / 8, dataLen = totalFrames * 2 * bytes;
    const info = [];
    const tag = (id, v) => { if (!v) return; const b = Array.from(new TextEncoder().encode(v)); b.push(0); info.push(...ascii(id), ...le32(b.length), ...b); if (b.length % 2) info.push(0); };
    tag('INAM', tags.title); tag('IART', tags.artist); tag('IPRD', tags.album); tag('ICRD', tags.year); tag('IGNR', tags.genre); tag('ISFT', 'AudCut');
    const list = info.length ? [...ascii('LIST'), ...le32(4 + info.length), ...ascii('INFO'), ...info] : [];
    const head = [...ascii('RIFF'), ...le32(4 + 24 + list.length + 8 + dataLen), ...ascii('WAVE'), ...ascii('fmt '), ...le32(16), ...le16(isFloat ? 3 : 1), ...le16(2), ...le32(SR), ...le32(SR * 2 * bytes), ...le16(2 * bytes), ...le16(bits), ...list, ...ascii('data'), ...le32(dataLen)];
    const buf = new ArrayBuffer(head.length + dataLen), dv = new DataView(buf);
    new Uint8Array(buf).set(head, 0);
    let o = head.length;
    for (const ch of chunks) for (let i = 0; i < ch.n; i++) for (let c = 0; c < 2; c++) {
      const v = Math.max(-1, Math.min(1, c === 0 ? ch.L[i] : ch.R[i]));
      if (isFloat) { dv.setFloat32(o, v, true); o += 4; }
      else if (bits === 16) { dv.setInt16(o, Math.round(v * 32767 + (noDither ? 0 : (Math.random() - Math.random()))), true); o += 2; }
      else { const x = Math.round(v * 8388607); dv.setUint8(o, x & 255); dv.setUint8(o + 1, (x >> 8) & 255); dv.setUint8(o + 2, (x >> 16) & 255); o += 3; }
    }
    return new Blob([buf], { type: 'audio/wav' });
  }
  function id3Tag(tags, coverBytes) {
    const frames = [];
    const textFrame = (id, v) => {
      if (!v) return;
      const u = [0x01, 0xFF, 0xFE]; for (const ch of v) { const cp = ch.codePointAt(0); if (cp > 0xFFFF) { const x = cp - 0x10000; const hi = 0xD800 + (x >> 10), lo = 0xDC00 + (x & 1023); u.push(hi & 255, hi >> 8, lo & 255, lo >> 8); } else u.push(cp & 255, cp >> 8); }
      u.push(0, 0); frames.push(...ascii(id), (u.length >>> 24) & 255, (u.length >> 16) & 255, (u.length >> 8) & 255, u.length & 255, 0, 0, ...u);
    };
    textFrame('TIT2', tags.title); textFrame('TPE1', tags.artist); textFrame('TALB', tags.album); textFrame('TYER', tags.year); textFrame('TCON', tags.genre);
    if (coverBytes && coverBytes.length) {
      const body = [0, ...ascii('image/jpeg'), 0, 3, 0, ...coverBytes], n = body.length;
      frames.push(...ascii('APIC'), (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255, 0, 0);
      for (let i = 0; i < body.length; i++) frames.push(body[i]);
    }
    if (!frames.length) return new Uint8Array(0);
    const sz = frames.length, ss = [(sz >> 21) & 127, (sz >> 14) & 127, (sz >> 7) & 127, sz & 127];
    return Uint8Array.from([...ascii('ID3'), 3, 0, 0, ...ss, ...frames]);
  }

  const api = {
    SR, PAD, FX_SPECS, FX_DEF, HEAVY_KEYS, CLIP_ONLY, PRESETS, SYNTH_NAMES, BEAT_ROWS,
    fxGet, fxOn, fxSet, fxKey, fxHeavyKey, fxNeedsHeavy, applyPreset,
    clipRate, clipRev, clipNat, clipDur, clipEnd,
    Chain, Fft, Mixer, wsola, resample, prepareClip, buildSnap, trimPrepCache, prepCache,
    synthMono, renderBeat, detectBpm, encodeWav, id3Tag
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WF = api;
})(typeof window !== 'undefined' ? window : globalThis);
