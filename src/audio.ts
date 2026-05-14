/**
 * AudioManager — all sounds synthesized via Web Audio API, no external files.
 * BGM and SFX can be muted independently.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private _bgmGainNode: GainNode | null = null;
  private _sfxGainNode: GainNode | null = null;
  private bgNodes: AudioNode[] = [];
  private _bgmTimeouts: ReturnType<typeof setTimeout>[] = [];
  private _bgmMuted = false;
  private _sfxMuted = false;
  private _bgPlaying = false;

  get bgmMuted() { return this._bgmMuted; }
  get sfxMuted()  { return this._sfxMuted; }
  /** Backward-compat: true only when both are muted. */
  get muted()     { return this._bgmMuted && this._sfxMuted; }

  private getCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();

      this._bgmGainNode = this.ctx.createGain();
      this._bgmGainNode.gain.value = this._bgmMuted ? 0 : 1;
      this._bgmGainNode.connect(this.ctx.destination);

      this._sfxGainNode = this.ctx.createGain();
      this._sfxGainNode.gain.value = this._sfxMuted ? 0 : 1;
      this._sfxGainNode.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  private get bgmOut(): GainNode { this.getCtx(); return this._bgmGainNode!; }
  private get sfxOut(): GainNode { this.getCtx(); return this._sfxGainNode!; }

  // ─── Mute controls ─────────────────────────────────────────────────────────

  setBgmMuted(v: boolean) {
    this._bgmMuted = v;
    if (this._bgmGainNode) {
      this._bgmGainNode.gain.setTargetAtTime(v ? 0 : 1, this.getCtx().currentTime, 0.05);
    }
    localStorage.setItem('vt-audio-bgm-muted', v ? '1' : '0');
  }

  setSfxMuted(v: boolean) {
    this._sfxMuted = v;
    if (this._sfxGainNode) {
      this._sfxGainNode.gain.setTargetAtTime(v ? 0 : 1, this.getCtx().currentTime, 0.05);
    }
    localStorage.setItem('vt-audio-sfx-muted', v ? '1' : '0');
  }

  /** Backward-compat: sets both. */
  setMuted(v: boolean) { this.setBgmMuted(v); this.setSfxMuted(v); }

  loadMutedState() {
    const legacy = localStorage.getItem('vt-audio-muted');
    const hasBgm = localStorage.getItem('vt-audio-bgm-muted') !== null;
    const hasSfx = localStorage.getItem('vt-audio-sfx-muted') !== null;
    this._bgmMuted = hasBgm
      ? localStorage.getItem('vt-audio-bgm-muted') === '1'
      : legacy === '1';
    this._sfxMuted = hasSfx
      ? localStorage.getItem('vt-audio-sfx-muted') === '1'
      : legacy === '1';
  }

  // ─── Ambient BGM (bubble-pop, etc.) ────────────────────────────────────────

  startBgMusic() {
    if (this._bgPlaying) return;
    this._bgPlaying = true;
    const ctx = this.getCtx();
    this.bgNodes = [];

    const bgGain = ctx.createGain();
    bgGain.gain.value = 0.18;
    bgGain.connect(this.bgmOut);
    this.bgNodes.push(bgGain);

    const bassFreqs = [55, 55.3];
    for (const freq of bassFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.6;
      osc.connect(g);
      g.connect(bgGain);
      osc.start();
      this.bgNodes.push(osc, g);
    }

    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 200;
    filter.Q.value = 3;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.15;
    noiseSource.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(bgGain);
    noiseSource.start();
    lfo.start();
    this.bgNodes.push(noiseSource, filter, lfo, lfoGain, noiseGain);

    this.scheduleArpeggio(ctx, bgGain);
  }

  private scheduleArpeggio(ctx: AudioContext, dest: GainNode) {
    const scale = [220, 261.6, 293.7, 349.2, 392, 440, 523.3];
    let step = 0;
    const interval = 0.55;
    let nextTime = ctx.currentTime + 0.5;

    const tick = () => {
      if (!this._bgPlaying) return;
      const now = ctx.currentTime;
      while (nextTime < now + 1.5) {
        const freq = scale[step % scale.length] ?? 440;
        step++;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, nextTime);
        env.gain.linearRampToValueAtTime(0.12, nextTime + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, nextTime + 0.4);
        osc.connect(env);
        env.connect(dest);
        osc.start(nextTime);
        osc.stop(nextTime + 0.45);
        nextTime += interval;
        if (Math.random() < 0.3) nextTime += interval;
      }
      setTimeout(tick, 400);
    };
    tick();
  }

  // ─── Blazar Battle BGM ──────────────────────────────────────────────────────

  startBlazarBattleBgm() {
    if (this._bgPlaying) return;
    this._bgPlaying = true;
    const ctx = this.getCtx();
    this.bgNodes = [];
    this._bgmTimeouts = [];

    const masterVol = ctx.createGain();
    masterVol.gain.value = 0.28;
    masterVol.connect(this.bgmOut);
    this.bgNodes.push(masterVol);

    // Pre-generate noise buffer for drums
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    const bpm = 140;
    const beat = 60 / bpm;          // quarter note duration
    const s16 = beat / 4;           // sixteenth note

    // ── Patterns (16 sixteenths = 1 bar) ──
    const kickPat  = [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,1,0];
    const snarePat = [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0];
    const hihatPat = [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0];

    // Bass: one note per beat, 4-bar loop (16 notes)
    // Chord progression: Em - G - Am - B
    const bassLoop = [
      82.4,  82.4,  73.4,  82.4,   // Em (E2 E2 D2 E2)
      98.0,  98.0,  87.3,  98.0,   // G  (G2 G2 F2 G2)
      110.0, 110.0, 98.0,  110.0,  // Am (A2 A2 G2 A2)
      123.5, 110.0, 98.0,  110.0,  // B  (B2 A2 G2 A2)
    ];

    // Melody: quarter notes, 4-bar phrase (16 notes), 0 = rest
    const melLoop = [
      329.6, 392.0, 493.9, 587.3,  // bar 1: E4 G4 B4 D5
      659.3, 659.3, 493.9, 392.0,  // bar 2: E5(held 2) B4 G4
      440.0, 523.3, 493.9, 392.0,  // bar 3: A4 C5 B4 G4
      329.6, 0,     0,     0,      // bar 4: E4 then rest
    ];

    let drumTime  = ctx.currentTime + 0.05;
    let drumIdx   = 0;
    let bassTime  = ctx.currentTime + 0.05;
    let bassIdx   = 0;
    let melTime   = ctx.currentTime + 0.05;
    let melIdx    = 0;

    const tick = () => {
      if (!this._bgPlaying) return;
      const until = ctx.currentTime + 2.5;

      // Drums (16ths)
      while (drumTime < until) {
        const p = drumIdx % 16;
        if (kickPat[p])  this._battleKick(ctx, masterVol, drumTime);
        if (snarePat[p]) this._battleSnare(ctx, masterVol, drumTime, noiseBuf);
        if (hihatPat[p]) this._battleHihat(ctx, masterVol, drumTime, noiseBuf);
        drumTime += s16;
        drumIdx++;
      }

      // Bass (quarter notes)
      while (bassTime < until) {
        const freq = bassLoop[bassIdx % bassLoop.length]!;
        this._battleBass(ctx, masterVol, bassTime, freq, beat * 0.88);
        bassTime += beat;
        bassIdx++;
      }

      // Melody (quarter notes, but bar 2 first note = half note)
      while (melTime < until) {
        const idx = melIdx % melLoop.length;
        const freq = melLoop[idx]!;
        // Bar 2 beat 1 (idx 4): held as half note
        const dur = idx === 4 ? beat * 2 : beat;
        if (freq > 0) this._battleMel(ctx, masterVol, melTime, freq, dur * 0.88);
        melTime  += dur;
        melIdx++;
        // Skip idx 5 (already covered by half note)
        if (idx === 4) { melIdx++; }
      }

      const tid = setTimeout(tick, 900);
      this._bgmTimeouts.push(tid);
    };

    tick();
  }

  private _battleKick(ctx: AudioContext, dest: GainNode, t: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.18);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.9, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

    osc.connect(env); env.connect(dest);
    osc.start(t); osc.stop(t + 0.32);
  }

  private _battleSnare(ctx: AudioContext, dest: GainNode, t: number, noiseBuf: AudioBuffer) {
    const ns = ctx.createBufferSource();
    ns.buffer = noiseBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.55, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    ns.connect(hp); hp.connect(env); env.connect(dest);
    ns.start(t); ns.stop(t + 0.18);

    // Tone snap
    const snap = ctx.createOscillator();
    snap.type = 'sine';
    snap.frequency.setValueAtTime(220, t);
    snap.frequency.exponentialRampToValueAtTime(120, t + 0.06);
    const sEnv = ctx.createGain();
    sEnv.gain.setValueAtTime(0.3, t);
    sEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    snap.connect(sEnv); sEnv.connect(dest);
    snap.start(t); snap.stop(t + 0.1);
  }

  private _battleHihat(ctx: AudioContext, dest: GainNode, t: number, noiseBuf: AudioBuffer) {
    const ns = ctx.createBufferSource();
    ns.buffer = noiseBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8000;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.12, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

    ns.connect(hp); hp.connect(env); env.connect(dest);
    ns.start(t); ns.stop(t + 0.08);
  }

  private _battleBass(ctx: AudioContext, dest: GainNode, t: number, freq: number, dur: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(200, t + dur * 0.6);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.45, t + 0.015);
    env.gain.setValueAtTime(0.38, t + dur * 0.7);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(lp); lp.connect(env); env.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  private _battleMel(ctx: AudioContext, dest: GainNode, t: number, freq: number, dur: number) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;

    const bp = ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.linearRampToValueAtTime(2800, t + 0.04);
    bp.frequency.exponentialRampToValueAtTime(1400, t + dur * 0.5);
    bp.Q.value = 3;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.22, t + 0.02);
    env.gain.setValueAtTime(0.20, t + dur * 0.75);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(bp); bp.connect(env); env.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.04);
  }

  // ─── Stop BGM ───────────────────────────────────────────────────────────────

  stopBgMusic() {
    this._bgPlaying = false;
    for (const id of this._bgmTimeouts) clearTimeout(id);
    this._bgmTimeouts = [];
    for (const node of this.bgNodes) {
      try { (node as OscillatorNode).stop?.(); } catch { /* already stopped */ }
      try { node.disconnect(); } catch { /* already disconnected */ }
    }
    this.bgNodes = [];
  }

  // ─── Sound Effects ──────────────────────────────────────────────────────────

  /** Bubble pop / flap — short pitched noise burst. */
  playPop(comboLevel = 0) {
    if (this._sfxMuted) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    const baseFreq = 500 + comboLevel * 80;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.3, t + 0.12);

    const bufSize = ctx.sampleRate * 0.15;
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = baseFreq;
    noiseFilter.Q.value = 2;
    noise.connect(noiseFilter);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.5, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

    osc.connect(env);
    noiseFilter.connect(env);
    env.connect(this.sfxOut);

    osc.start(t); osc.stop(t + 0.2);
    noise.start(t); noise.stop(t + 0.2);
  }

  /** Blazar pipe-pass — energy beam whoosh + crystal resonance. */
  playBlazarScore(score: number) {
    if (this._sfxMuted) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;

    const sweepOsc = ctx.createOscillator();
    sweepOsc.type = 'sawtooth';
    const baseFreq = 180 + Math.min(score, 20) * 18;
    sweepOsc.frequency.setValueAtTime(baseFreq, t);
    sweepOsc.frequency.exponentialRampToValueAtTime(baseFreq * 6, t + 0.18);

    const sweepFilter = ctx.createBiquadFilter();
    sweepFilter.type = 'bandpass';
    sweepFilter.frequency.setValueAtTime(400, t);
    sweepFilter.frequency.exponentialRampToValueAtTime(2400, t + 0.18);
    sweepFilter.Q.value = 2.5;

    const sweepEnv = ctx.createGain();
    sweepEnv.gain.setValueAtTime(0.28, t);
    sweepEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    sweepOsc.connect(sweepFilter);
    sweepFilter.connect(sweepEnv);
    sweepEnv.connect(this.sfxOut);
    sweepOsc.start(t); sweepOsc.stop(t + 0.25);

    [1047, 1319, 1568].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * (1 + i * 0.004);
      const env = ctx.createGain();
      const st = t + i * 0.018;
      env.gain.setValueAtTime(0, st);
      env.gain.linearRampToValueAtTime(0.14, st + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, st + 0.28);
      osc.connect(env); env.connect(this.sfxOut);
      osc.start(st); osc.stop(st + 0.32);
    });

    if (score > 0 && score % 5 === 0) {
      const freqs = score % 10 === 0 ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const env = ctx.createGain();
        const st = t + 0.08 + i * 0.055;
        env.gain.setValueAtTime(0, st);
        env.gain.linearRampToValueAtTime(0.22, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, st + 0.35);
        osc.connect(env); env.connect(this.sfxOut);
        osc.start(st); osc.stop(st + 0.4);
      });
    }
  }

  /** Combo milestone — ascending chime. */
  playCombo(level: number) {
    if (this._sfxMuted || level < 3) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    const freqs = level >= 5 ? [523, 659, 784, 1047] : [523, 659, 784];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t + i * 0.07);
      env.gain.linearRampToValueAtTime(0.25, t + i * 0.07 + 0.02);
      env.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.3);
      osc.connect(env); env.connect(this.sfxOut);
      osc.start(t + i * 0.07); osc.stop(t + i * 0.07 + 0.35);
    });
  }

  /** Blazar super attack — dramatic power charge + blast sweep. */
  playBlazarSuperAttack() {
    if (this._sfxMuted) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;

    // Charge-up noise (rising bandpass sweep)
    const chargeBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.4), ctx.sampleRate);
    const cd = chargeBuf.getChannelData(0);
    for (let i = 0; i < cd.length; i++) cd[i] = Math.random() * 2 - 1;
    const charge = ctx.createBufferSource();
    charge.buffer = chargeBuf;
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass'; cf.Q.value = 2;
    cf.frequency.setValueAtTime(200, t);
    cf.frequency.exponentialRampToValueAtTime(4000, t + 0.35);
    const ce = ctx.createGain();
    ce.gain.setValueAtTime(0.7, t);
    ce.gain.linearRampToValueAtTime(0.001, t + 0.38);
    charge.connect(cf); cf.connect(ce); ce.connect(this.sfxOut);
    charge.start(t); charge.stop(t + 0.4);

    // Main blast sweep (BWOOOSH)
    const blastOsc = ctx.createOscillator();
    blastOsc.type = 'sawtooth';
    blastOsc.frequency.setValueAtTime(60, t + 0.32);
    blastOsc.frequency.exponentialRampToValueAtTime(800, t + 0.6);
    blastOsc.frequency.exponentialRampToValueAtTime(180, t + 1.3);
    const blastFilter = ctx.createBiquadFilter();
    blastFilter.type = 'bandpass'; blastFilter.Q.value = 1.8;
    blastFilter.frequency.setValueAtTime(300, t + 0.32);
    blastFilter.frequency.exponentialRampToValueAtTime(2800, t + 0.6);
    blastFilter.frequency.exponentialRampToValueAtTime(500, t + 1.3);
    const blastEnv = ctx.createGain();
    blastEnv.gain.setValueAtTime(0, t + 0.30);
    blastEnv.gain.linearRampToValueAtTime(0.9, t + 0.34);
    blastEnv.gain.setValueAtTime(0.7, t + 0.6);
    blastEnv.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    blastOsc.connect(blastFilter); blastFilter.connect(blastEnv); blastEnv.connect(this.sfxOut);
    blastOsc.start(t + 0.30); blastOsc.stop(t + 1.45);

    // High-freq energy crackle
    const crackBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.1), ctx.sampleRate);
    const ck = crackBuf.getChannelData(0);
    for (let i = 0; i < ck.length; i++) ck[i] = Math.random() * 2 - 1;
    const crack = ctx.createBufferSource();
    crack.buffer = crackBuf;
    const ckf = ctx.createBiquadFilter();
    ckf.type = 'highpass'; ckf.frequency.value = 5500;
    const cke = ctx.createGain();
    cke.gain.setValueAtTime(0, t + 0.30);
    cke.gain.linearRampToValueAtTime(0.28, t + 0.36);
    cke.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
    crack.connect(ckf); ckf.connect(cke); cke.connect(this.sfxOut);
    crack.start(t + 0.30); crack.stop(t + 1.35);

    // Deep resonant harmonics (impact body)
    [55, 110, 220, 440, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 3 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      const st = t + 0.32 + i * 0.012;
      env.gain.setValueAtTime(0, st);
      env.gain.linearRampToValueAtTime(Math.max(0.05, 0.38 - i * 0.06), st + 0.025);
      env.gain.exponentialRampToValueAtTime(0.001, st + 0.9 + i * 0.06);
      osc.connect(env); env.connect(this.sfxOut);
      osc.start(st); osc.stop(st + 1.1);
    });
  }

  /** Miss / combo reset — dull thud. */
  playMiss() {
    if (this._sfxMuted) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.1);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(env); env.connect(this.sfxOut);
    osc.start(t); osc.stop(t + 0.18);
  }

  /** Game over — descending sad melody. */
  playGameOver() {
    if (this._sfxMuted) return;
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    [523, 440, 392, 330, 294].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      const start = t + i * 0.18;
      env.gain.setValueAtTime(0.35, start);
      env.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
      osc.connect(env); env.connect(this.sfxOut);
      osc.start(start); osc.stop(start + 0.35);
    });
  }
}

export const audio = new AudioManager();
