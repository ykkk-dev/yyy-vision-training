/**
 * AudioManager — all sounds synthesized via Web Audio API, no external files.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgNodes: AudioNode[] = [];
  private _muted = false;
  private _bgPlaying = false;

  /** Whether audio is globally muted */
  get muted() { return this._muted; }

  private getCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);
    }
    // Resume if suspended (browser autoplay policy)
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  private get gain(): GainNode {
    this.getCtx();
    return this.masterGain!;
  }

  setMuted(muted: boolean) {
    this._muted = muted;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.getCtx().currentTime, 0.05);
    }
    localStorage.setItem('vt-audio-muted', muted ? '1' : '0');
  }

  loadMutedState() {
    this._muted = localStorage.getItem('vt-audio-muted') === '1';
  }

  // ─── Background Music ──────────────────────────────────────────────────────

  startBgMusic() {
    if (this._bgPlaying) return;
    this._bgPlaying = true;
    const ctx = this.getCtx();
    this.bgNodes = [];

    const bgGain = ctx.createGain();
    bgGain.gain.value = 0.18;
    bgGain.connect(this.gain);
    this.bgNodes.push(bgGain);

    // Bass drone — two detuned oscillators for thickness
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

    // Pad — slow LFO-modulated filtered noise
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

    // LFO slowly sweeps filter frequency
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

    // Arpeggio — gentle plucked notes on a pentatonic scale
    this.scheduleArpeggio(ctx, bgGain);
  }

  private scheduleArpeggio(ctx: AudioContext, dest: GainNode) {
    const scale = [220, 261.6, 293.7, 349.2, 392, 440, 523.3]; // A pentatonic-ish
    let step = 0;
    const interval = 0.55; // seconds between notes
    let nextTime = ctx.currentTime + 0.5;

    const tick = () => {
      if (!this._bgPlaying) return;
      const now = ctx.currentTime;

      // Schedule a few notes ahead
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
        // Randomize rhythm slightly
        if (Math.random() < 0.3) nextTime += interval;
      }

      setTimeout(tick, 400);
    };
    tick();
  }

  stopBgMusic() {
    this._bgPlaying = false;
    for (const node of this.bgNodes) {
      try { (node as OscillatorNode).stop?.(); } catch {}
      try { node.disconnect(); } catch {}
    }
    this.bgNodes = [];
  }

  // ─── Sound Effects ─────────────────────────────────────────────────────────

  /** Bubble pop — short pitched noise burst + pitch drop */
  playPop(comboLevel = 0) {
    const ctx = this.getCtx();
    const t = ctx.currentTime;

    // Pitch rises with combo for satisfying escalation
    const baseFreq = 500 + comboLevel * 80;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.3, t + 0.12);

    // Noise layer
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
    env.connect(this.gain);

    osc.start(t); osc.stop(t + 0.2);
    noise.start(t); noise.stop(t + 0.2);
  }

  /** Blazar score — energy beam whoosh + crystal resonance, escalates with score */
  playBlazarScore(score: number) {
    const ctx = this.getCtx();
    const t = ctx.currentTime;

    // Rising energy sweep — Spiral Burrade feel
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
    sweepEnv.connect(this.gain);
    sweepOsc.start(t); sweepOsc.stop(t + 0.25);

    // Crystal resonance — Blazar Stone shimmer
    const crystalFreqs = [1047, 1319, 1568];
    crystalFreqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * (1 + i * 0.004); // slight detune for shimmer
      const env = ctx.createGain();
      const st = t + i * 0.018;
      env.gain.setValueAtTime(0, st);
      env.gain.linearRampToValueAtTime(0.14, st + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, st + 0.28);
      osc.connect(env);
      env.connect(this.gain);
      osc.start(st); osc.stop(st + 0.32);
    });

    // Milestone chord burst at score 5, 10, 15 …
    if (score > 0 && score % 5 === 0) {
      const milestoneFreqs = score % 10 === 0
        ? [523, 659, 784, 1047, 1319]   // big burst every 10
        : [523, 659, 784, 1047];         // smaller burst every 5
      milestoneFreqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const env = ctx.createGain();
        const st = t + 0.08 + i * 0.055;
        env.gain.setValueAtTime(0, st);
        env.gain.linearRampToValueAtTime(0.22, st + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, st + 0.35);
        osc.connect(env);
        env.connect(this.gain);
        osc.start(st); osc.stop(st + 0.4);
      });
    }
  }

  /** Combo milestone — ascending chime */
  playCombo(level: number) {
    if (level < 3) return;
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
      osc.connect(env);
      env.connect(this.gain);
      osc.start(t + i * 0.07);
      osc.stop(t + i * 0.07 + 0.35);
    });
  }

  /** Miss / combo reset — dull thud */
  playMiss() {
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.1);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(env);
    env.connect(this.gain);
    osc.start(t); osc.stop(t + 0.18);
  }

  /** Game over — descending sad melody */
  playGameOver() {
    const ctx = this.getCtx();
    const t = ctx.currentTime;
    const notes = [523, 440, 392, 330, 294];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      const start = t + i * 0.18;
      env.gain.setValueAtTime(0.35, start);
      env.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
      osc.connect(env);
      env.connect(this.gain);
      osc.start(start); osc.stop(start + 0.35);
    });
  }
}

export const audio = new AudioManager();
