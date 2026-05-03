import { colorFlash } from '../color-flash';
import { audio } from '../audio';

// ── Settings ──────────────────────────────────────────────────────────────────

export interface GameSettings {
  difficulty: number;           // 1-5
  mode: 'move' | 'gravity';    // move = mouse/arrow, gravity = tap-to-jump
  followLag: number;            // move mode: mouse-follow time constant (s)
  gravityStrength: number;      // gravity mode: downward acceleration (px/s²)
  bgSwitchMinutes: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  difficulty: 1,
  mode: 'move',
  followLag: 0.35,
  gravityStrength: 900,
  bgSwitchMinutes: 2,
};

interface DifficultyConfig {
  pipeGap: number;
  pipeSpeed: number;
  pipeInterval: number;
  maxJumpRatio: number;   // how far gap centre can jump between consecutive pipes (fraction of range)
  firstPipeMs: number;    // delay before the very first pipe
}

// 5 levels only. Density (speed×interval ms/1000) is linear: ~480 → 429 → 375 → 324 → 269 px/pipe
const DIFFICULTY_CONFIGS: DifficultyConfig[] = [
  { pipeGap: 386, pipeSpeed: 480, pipeInterval: 1000, maxJumpRatio: 0.49, firstPipeMs: 1600 }, // 1 轻松
  { pipeGap: 358, pipeSpeed: 520, pipeInterval:  825, maxJumpRatio: 0.55, firstPipeMs: 1400 }, // 2 普通
  { pipeGap: 330, pipeSpeed: 560, pipeInterval:  670, maxJumpRatio: 0.61, firstPipeMs: 1200 }, // 3 困难
  { pipeGap: 302, pipeSpeed: 600, pipeInterval:  540, maxJumpRatio: 0.66, firstPipeMs: 1100 }, // 4 极难
  { pipeGap: 274, pipeSpeed: 640, pipeInterval:  420, maxJumpRatio: 0.72, firstPipeMs: 1000 }, // 5 地狱
];

const SETTINGS_KEY    = 'vt-flappy-blazar-settings';
const TOTAL_SECS_KEY  = 'vt-flappy-blazar-total-seconds';
const HIGH_SCORES_KEY = 'vt-flappy-blazar-high-scores';  // per-difficulty JSON object

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(s: GameSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}
export function loadTotalSeconds(): number {
  try { return parseInt(localStorage.getItem(TOTAL_SECS_KEY) ?? '0', 10) || 0; }
  catch { return 0; }
}
export function saveTotalSeconds(s: number): void {
  localStorage.setItem(TOTAL_SECS_KEY, String(s));
}
export function loadHighScores(): Record<number, number> {
  try {
    const raw = localStorage.getItem(HIGH_SCORES_KEY);
    if (raw) return JSON.parse(raw) as Record<number, number>;
  } catch { /* ignore */ }
  return {};
}
export function saveHighScore(difficulty: number, score: number): void {
  const all = loadHighScores();
  all[difficulty] = score;
  localStorage.setItem(HIGH_SCORES_KEY, JSON.stringify(all));
}

// ── Callbacks ─────────────────────────────────────────────────────────────────

export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onGameOver:    (score: number) => void;
}

// ── Layout Constants ──────────────────────────────────────────────────────────

const BLAZAR_X_RATIO  = 0.22;
const BLAZAR_R        = 26;
const HIT_R           = 19;
const GROUND_H        = 0;
const PIPE_W          = 72;
const PIPE_CAP_H      = 22;
const PIPE_CAP_EXTRA  = 9;
const JUMP_VY         = -440;
const PIPE_MARGIN     = 88;
const ARROW_SPEED     = 300;
const ORB_X_OFFSET    = 150;
const MILESTONE_EVERY = 50;

interface Pipe {
  x: number;
  gapTop: number;
  scored: boolean;
}

interface OrbParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  decayRate: number;
  rainbow: boolean;
}

interface RingEffect {
  x: number;
  y: number;
  r: number;
  life: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  life: number;
}

// ── FlappyBlazarGame ──────────────────────────────────────────────────────────

export class FlappyBlazarGame {
  settings: GameSettings;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: GameCallbacks;

  // Player state
  private y = 0;
  private vy = 0;
  private bobPhase = 0;

  // Game state
  private pipes: Pipe[] = [];
  private score = 0;
  private started = false;
  private dead = false;
  private paused = false;
  private deathFlash = 0;
  private groundScroll = 0;

  // Pipe timing
  private pipeTimer = 0;
  private firstPipeDone = false;
  private lastGapTop = -1;

  // Sprite
  private blazarSprite: HTMLCanvasElement | null = null;

  // Loop
  private running = false;
  private raf = 0;
  private lastT = 0;

  // Background
  private readonly cell = 32;

  // Arrow key state (move mode)
  private _upHeld   = false;
  private _downHeld = false;
  private _charVy   = 0;

  // Cursor / orb
  private _cursorX  = -999;
  private _cursorY  = -999;
  private _orbPhase = 0;
  private _orbParticles: OrbParticle[] = [];

  // Boost (hold left mouse button)
  private _boosting      = false;
  private _boostLevel    = 0;       // 0..3; reaches max at 15s of continuous hold
  private _boostHoldTime = 0;       // seconds held continuously; resets on release or per-cycle trigger

  // Milestone effect
  private _milestoneTimer = 0;
  private _rings: RingEffect[] = [];
  private _floatingTexts: FloatingText[] = [];

  // Event handler refs
  private _onResize:    () => void;
  private _onMouseDown: (e: MouseEvent) => void;
  private _onMouseUp:   () => void;
  private _onTouch:     (e: TouchEvent) => void;
  private _onKey:       (e: KeyboardEvent) => void;
  private _onKeyUp:     (e: KeyboardEvent) => void;
  private _onMouseMove: (e: MouseEvent) => void;

  constructor(canvas: HTMLCanvasElement, cb: GameCallbacks, settings: GameSettings = DEFAULT_SETTINGS) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cb = cb;
    this.settings = { ...settings };

    this._onResize    = () => this.resize();
    this._onMouseDown = (e) => {
      if (e.button !== 0) return;
      this._boosting = true;
      this.tap();
    };
    this._onMouseUp   = () => { this._boosting = false; };
    this._onTouch     = (e) => { e.preventDefault(); this.tap(); };
    this._onKey       = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        this.tap();
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        if (this.settings.mode === 'gravity') {
          this.tap();
        } else {
          if (this.dead) return;
          if (!this.started) { this.started = true; this.pipeTimer = 0; }
          this._upHeld = true;
        }
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        if (this.settings.mode === 'move') {
          if (this.dead) return;
          if (!this.started) { this.started = true; this.pipeTimer = 0; }
          this._downHeld = true;
        }
      }
    };
    this._onKeyUp     = (e) => {
      if (e.code === 'ArrowUp')   this._upHeld   = false;
      if (e.code === 'ArrowDown') this._downHeld = false;
    };
    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this._cursorX = e.clientX - rect.left;
      this._cursorY = e.clientY - rect.top;
      if (this.settings.mode === 'move' && !this.dead && !this.started) {
        this.started = true;
        this.pipeTimer = 0;
      }
    };

    this.resize();
    window.addEventListener('resize',    this._onResize);
    canvas.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup',   this._onMouseUp);
    canvas.addEventListener('touchstart', this._onTouch, { passive: false });
    canvas.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('keydown',   this._onKey);
    window.addEventListener('keyup',     this._onKeyUp);

    colorFlash.start(settings.bgSwitchMinutes);
    audio.startBlazarBattleBgm();
    this.loadSprite();
    this.init();
    this.running = true;
    this.raf = requestAnimationFrame((t) => { this.lastT = t; this.loop(t); });
  }

  private get W() { return this.canvas.width; }
  private get H() { return this.canvas.height; }

  private get _diffConfig(): DifficultyConfig {
    return DIFFICULTY_CONFIGS[Math.max(0, Math.min(4, this.settings.difficulty - 1))];
  }
  private get _pipeGap()      { return this._diffConfig.pipeGap; }
  private get _pipeInterval() { return this._diffConfig.pipeInterval; }
  private get _basePipeSpeed(){ return this._diffConfig.pipeSpeed; }
  private get _effectiveSpeed() {
    return this._basePipeSpeed * (1 + this._boostLevel);
  }
  // Shrink spawn interval proportionally so spatial density stays constant while boosting.
  private get _effectiveInterval() {
    return this._pipeInterval / (1 + this._boostLevel);
  }
  private get _gravity(): number {
    return this.settings.mode === 'gravity' ? this.settings.gravityStrength : 0;
  }
  private readonly _flickerHz = 3;

  private loadSprite() {
    const img = new Image();
    img.onload = () => {
      const oc = document.createElement('canvas');
      oc.width  = img.width;
      oc.height = img.height;
      const octx = oc.getContext('2d')!;
      octx.drawImage(img, 0, 0);
      const imgData = octx.getImageData(0, 0, oc.width, oc.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 200 && d[i] > 238 && d[i + 1] > 238 && d[i + 2] > 238) {
          d[i + 3] = 0;
        }
      }
      octx.putImageData(imgData, 0, 0);
      this.blazarSprite = oc;
    };
    img.src = '/assets/blazar_ultraman.png';
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width  = w;
    this.canvas.height = h;
    this.canvas.style.width  = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.y = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this.y || (this.H - GROUND_H) / 2));
  }

  private init() {
    this.y             = (this.H - GROUND_H) / 2;
    this.vy            = 0;
    this.pipes         = [];
    this.score         = 0;
    this.started       = false;
    this.dead          = false;
    this.deathFlash    = 0;
    this.bobPhase      = 0;
    this._charVy       = 0;
    this.pipeTimer     = 0;
    this.firstPipeDone = false;
    this.lastGapTop    = -1;
    this.groundScroll  = 0;
    this._boostLevel    = 0;
    this._boosting      = false;
    this._boostHoldTime = 0;
    this._milestoneTimer = 0;
    this._rings        = [];
    this._floatingTexts = [];
    this._orbParticles = [];
    this.cb.onScoreChange(0);
  }

  private tap() {
    if (this.dead) return;
    if (!this.started) { this.started = true; this.pipeTimer = 0; }
    if (this.settings.mode === 'gravity') {
      this.vy = JUMP_VY;
      audio.playPop(0);
    }
  }

  pause()  { this.paused = true; }
  resume() { this.paused = false; this.lastT = 0; }

  private loop(t: number) {
    if (!this.running) return;
    const dt = this.lastT === 0 ? 0 : Math.min((t - this.lastT) / 1000, 0.05);
    this.lastT = t;
    if (!this.paused) this.step(dt);
    this.draw();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  private step(dt: number) {
    // ── Boost accumulation ────────────────────────────────────────────────────
    // Holding mouse: 15s ramp to max speed (0.2/s). Every 15s cycle → orb effect + 50pts.
    // Releasing: speed decays normally, hold timer resets.
    if (this._boosting && this.started && !this.dead) {
      this._boostLevel    = Math.min(3.0, this._boostLevel + dt * 0.2);
      this._boostHoldTime += dt;
      if (this._boostHoldTime >= 15) {
        this._boostHoldTime -= 15;
        this.triggerBoostUnlock();
      }
    } else {
      this._boostLevel    = Math.max(0, this._boostLevel - dt * 5);
      this._boostHoldTime = 0;
    }

    // ── Orb particles ─────────────────────────────────────────────────────────
    this._orbPhase += dt * 2.4;
    const orbX = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    if (this._cursorY > 0 && Math.random() < 0.6) {
      this._orbParticles.push({
        x: orbX, y: this._cursorY,
        vx: (Math.random() - 0.5) * 55,
        vy: (Math.random() - 0.5) * 55,
        life: 1, size: 2 + Math.random() * 3,
        decayRate: 3.5, rainbow: false,
      });
    }
    for (const p of this._orbParticles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= p.decayRate * dt;
    }
    this._orbParticles = this._orbParticles.filter(p => p.life > 0);

    // ── Milestone rings & floating texts ──────────────────────────────────────
    if (this._milestoneTimer > 0) {
      this._milestoneTimer -= dt;
    }
    for (const ring of this._rings) {
      ring.r    += dt * 220;
      ring.life -= dt * 1.0;
    }
    this._rings = this._rings.filter(r => r.life > 0);
    for (const ft of this._floatingTexts) {
      ft.y    -= dt * 55;
      ft.life -= dt * 0.55;
    }
    this._floatingTexts = this._floatingTexts.filter(ft => ft.life > 0);

    if (!this.started) {
      const prevY  = this.y;
      this.bobPhase += dt * 2;
      this.y = (this.H - GROUND_H) / 2 + Math.sin(this.bobPhase) * 12;
      this._charVy = (this.y - prevY) / dt;
      return;
    }
    if (this.dead) {
      if (this.deathFlash > 0) this.deathFlash--;
      return;
    }

    // ── Physics ───────────────────────────────────────────────────────────────
    if (this.settings.mode === 'move') {
      this.vy = 0;
      const prevY = this.y;
      if (this._upHeld)   this.y -= ARROW_SPEED * dt;
      if (this._downHeld) this.y += ARROW_SPEED * dt;
      if (this._cursorX >= 0) {
        const targetY = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this._cursorY));
        const lag = this.settings.followLag;
        const alpha = lag > 0 ? 1 - Math.exp(-dt / lag) : 1;
        this.y += (targetY - this.y) * alpha;
      }
      this.y = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this.y));
      this._charVy = (this.y - prevY) / dt;
    } else {
      this.vy += this.settings.gravityStrength * dt;
      this.y  += this.vy * dt;
      if (this.y - BLAZAR_R <= 0)           { this.y = BLAZAR_R; this.vy = 0; }
      if (this.y + BLAZAR_R >= this.H - GROUND_H) { this.die(); return; }
    }

    // ── Ground scroll ─────────────────────────────────────────────────────────
    this.groundScroll = (this.groundScroll + this._effectiveSpeed * dt) % 60;

    // ── Pipe spawning ─────────────────────────────────────────────────────────
    this.pipeTimer += dt * 1000;
    const interval = this.firstPipeDone ? this._effectiveInterval : this._diffConfig.firstPipeMs;
    if (this.pipeTimer >= interval) {
      this.pipeTimer = 0;
      this.firstPipeDone = true;
      this.spawnPipe();
    }

    // ── Move pipes + score + collision ────────────────────────────────────────
    const blazarX = this.W * BLAZAR_X_RATIO;
    for (const p of this.pipes) {
      p.x -= this._effectiveSpeed * dt;
      if (!p.scored && p.x + PIPE_W < blazarX) {
        p.scored = true;
        this.score++;
        this.cb.onScoreChange(this.score);
        audio.playBlazarScore(this.score);
        if (this.score % MILESTONE_EVERY === 0) {
          this.triggerMilestone();
        }
      }
      if (this.collidesWithPipe(p, blazarX)) { this.die(); return; }
    }
    this.pipes = this.pipes.filter(p => p.x + PIPE_W > -20);
  }

  private triggerMilestone() {
    this._milestoneTimer = 2.2;

    const cx = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    const cy = this._cursorY > 0 ? this._cursorY : this.y;

    // Expanding rings
    for (let i = 0; i < 3; i++) {
      this._rings.push({ x: cx, y: cy, r: 12 + i * 22, life: 1.0 });
    }

    // Burst particles
    for (let i = 0; i < 90; i++) {
      const angle = (Math.PI * 2 * i) / 90 + (Math.random() - 0.5) * 0.2;
      const speed = 90 + Math.random() * 220;
      this._orbParticles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        size: 4 + Math.random() * 5,
        decayRate: 0.6 + Math.random() * 0.5,
        rainbow: true,
      });
    }

    // Floating score text near character
    const blazarX = this.W * BLAZAR_X_RATIO;
    this._floatingTexts.push({
      x: blazarX,
      y: this.y - 40,
      text: `${this.score}分！`,
      life: 1.0,
    });

    // Voice announcement
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const ut = new SpeechSynthesisUtterance(`太棒了，${this.score}分！`);
      ut.lang  = 'zh-CN';
      ut.rate  = 1.1;
      ut.pitch = 1.3;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(ut);
    }
  }

  private triggerBoostUnlock() {
    this.score += 50;
    this.cb.onScoreChange(this.score);

    this._milestoneTimer = 2.8;
    const cx = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    const cy = this._cursorY > 0 ? this._cursorY : this.y;

    for (let i = 0; i < 5; i++) {
      this._rings.push({ x: cx, y: cy, r: 8 + i * 24, life: 1.4 });
    }
    for (let i = 0; i < 120; i++) {
      const angle = (Math.PI * 2 * i) / 120 + (Math.random() - 0.5) * 0.2;
      const speed = 120 + Math.random() * 280;
      this._orbParticles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        size: 5 + Math.random() * 6,
        decayRate: 0.45 + Math.random() * 0.4,
        rainbow: true,
      });
    }

    this._floatingTexts.push({
      x: this.W * BLAZAR_X_RATIO,
      y: this.y - 40,
      text: '⚡ 能量解锁！+50',
      life: 1.5,
    });

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const ut = new SpeechSynthesisUtterance('能量解锁！');
      ut.lang  = 'zh-CN';
      ut.rate  = 1.1;
      ut.pitch = 1.5;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(ut);
    }
  }

  private spawnPipe() {
    const minTop   = PIPE_MARGIN;
    const maxTop   = this.H - GROUND_H - this._pipeGap - PIPE_MARGIN;
    const range    = Math.max(0, maxTop - minTop);
    const maxJump  = range * this._diffConfig.maxJumpRatio;

    let gapTop: number;
    if (this.lastGapTop < 0 || range === 0) {
      gapTop = minTop + Math.random() * range;
    } else {
      const lo = Math.max(minTop, this.lastGapTop - maxJump);
      const hi = Math.min(maxTop, this.lastGapTop + maxJump);
      gapTop   = lo + Math.random() * (hi - lo);
    }

    this.lastGapTop = gapTop;
    this.pipes.push({ x: this.W + 20, gapTop, scored: false });
  }

  private collidesWithPipe(p: Pipe, blazarX: number): boolean {
    const left = p.x, right = p.x + PIPE_W;
    if (blazarX + HIT_R <= left || blazarX - HIT_R >= right) return false;
    const gapBottom = p.gapTop + this._pipeGap;
    return this.y - HIT_R < p.gapTop || this.y + HIT_R > gapBottom;
  }

  private die() {
    this.dead           = true;
    this.deathFlash     = 15;
    this._boosting      = false;
    this._boostLevel    = 0;
    this._boostHoldTime = 0;
    audio.stopBgMusic();
    audio.playGameOver();
    this.cb.onGameOver(this.score);
  }

  // ── Drawing ───────────────────────────────────────────────────────────────────

  private draw() {
    const { ctx } = this;
    const W = this.W, H = this.H;

    this.drawBackground(ctx, W, H);
    this.drawGround(ctx, W, H);
    this.drawPipes(ctx, H);
    this.drawBlazar(ctx, W * BLAZAR_X_RATIO, this.y,
      this.settings.mode === 'move' ? this._charVy : this.vy);
    this.drawBoostVignette(ctx, W, H);
    this.drawMilestoneRings(ctx);
    this.drawCursor(ctx);
    this.drawFloatingTexts(ctx);

    if (!this.started && !this.dead) {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 26px sans-serif';
      const hint = this.settings.mode === 'move'
        ? '↑↓ 方向键 / 移动鼠标  开始飞翔'
        : '点击 / 空格  开始飞翔';
      ctx.fillText(hint, W / 2, (H - GROUND_H) / 2 - 18);
      ctx.font = '16px sans-serif';
      ctx.fillStyle = '#ccc';
      ctx.fillText('布莱泽奥特曼 — Flappy Blazar', W / 2, (H - GROUND_H) / 2 + 16);
      if (this.settings.mode === 'move') {
        ctx.font = '13px sans-serif';
        ctx.fillStyle = '#888';
        ctx.fillText('按住鼠标左键加速，持续15秒触发能量特效+50分', W / 2, (H - GROUND_H) / 2 + 46);
      }
      ctx.textAlign = 'left';
    }
  }

  private drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const flash = colorFlash.getColor();
    if (flash) {
      const [r, g, b] = flash;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const phase = Math.floor(Date.now() / (1000 / this._flickerHz)) % 2;
    const c = this.cell;
    for (let row = 0; row * c < H; row++) {
      for (let col = 0; col * c < W; col++) {
        ctx.fillStyle = (row + col + phase) % 2 === 0 ? '#000' : '#fff';
        ctx.fillRect(col * c, row * c, c, c);
      }
    }
  }

  private drawGround(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const y = H - GROUND_H;
    const grad = ctx.createLinearGradient(0, y, 0, H);
    grad.addColorStop(0, '#12063a');
    grad.addColorStop(1, '#06021a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, W, GROUND_H);
    ctx.strokeStyle = 'rgba(120, 60, 220, 0.4)';
    ctx.lineWidth = 1;
    const spacing = 60;
    for (let x = -this.groundScroll - spacing; x < W + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + GROUND_H, H);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(140, 80, 255, 0.75)';
    ctx.fillRect(0, y, W, 2);
  }

  private drawPipes(ctx: CanvasRenderingContext2D, H: number) {
    for (const p of this.pipes) {
      const gapBottom = p.gapTop + this._pipeGap;
      if (p.gapTop > 0) {
        this.fillPipeBody(ctx, p.x, 0, PIPE_W, p.gapTop);
        this.fillPipeCap(ctx, p.x, p.gapTop - PIPE_CAP_H, 'bottom');
      }
      const floorY = H - GROUND_H;
      if (gapBottom < floorY) {
        this.fillPipeBody(ctx, p.x, gapBottom, PIPE_W, floorY - gapBottom);
        this.fillPipeCap(ctx, p.x, gapBottom, 'top');
      }
    }
  }

  private fillPipeBody(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    if (h <= 0) return;
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0,    '#0c0520');
    grad.addColorStop(0.25, '#311068');
    grad.addColorStop(0.75, '#1e0b4a');
    grad.addColorStop(1,    '#070312');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(150, 80, 255, 0.3)';
    ctx.fillRect(x + 2, y, 3, h);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x + w - 3, y, 3, h);
  }

  private fillPipeCap(ctx: CanvasRenderingContext2D, pipeX: number, capY: number, opening: 'top' | 'bottom') {
    const capX = pipeX - PIPE_CAP_EXTRA;
    const capW = PIPE_W + PIPE_CAP_EXTRA * 2;
    const grad = ctx.createLinearGradient(capX, 0, capX + capW, 0);
    grad.addColorStop(0,   '#100630');
    grad.addColorStop(0.3, '#4a1a90');
    grad.addColorStop(0.7, '#321260');
    grad.addColorStop(1,   '#08041a');
    ctx.fillStyle = grad;
    const r = 5;
    ctx.beginPath();
    if (opening === 'bottom') {
      ctx.roundRect(capX, capY, capW, PIPE_CAP_H, [0, 0, r, r]);
    } else {
      ctx.roundRect(capX, capY, capW, PIPE_CAP_H, [r, r, 0, 0]);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 90, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private drawBlazar(ctx: CanvasRenderingContext2D, x: number, y: number, vy: number) {
    const angle = Math.max(-0.3, Math.min(0.45, vy / 1000));
    const dead  = this.dead && this.deathFlash > 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (this.blazarSprite) {
      const sw = this.blazarSprite.width;
      const sh = this.blazarSprite.height;
      const dw = 100;
      const dh = dw * (sh / sw);
      if (dead) {
        ctx.globalAlpha = 0.55;
        ctx.drawImage(this.blazarSprite, -dw / 2, -dh / 2, dw, dh);
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = '#ff2200';
        ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(this.blazarSprite, -dw / 2, -dh / 2, dw, dh);
      }
    } else {
      ctx.fillStyle = dead ? '#ff4444' : '#4499ff';
      ctx.shadowColor = dead ? '#ff2222' : '#2266ff';
      ctx.shadowBlur  = 12;
      ctx.beginPath();
      ctx.arc(0, 0, BLAZAR_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    ctx.restore();
  }

  private drawBoostVignette(ctx: CanvasRenderingContext2D, W: number, H: number) {
    if (this._boostLevel < 0.05) return;
    const intensity = Math.min(1, this._boostLevel / 3);
    // Pulse only at the border — keeps center clear, avoids strobe fatigue
    const pulse = 0.7 + Math.sin(Date.now() / 55) * 0.3;
    const alpha = intensity * pulse;
    const bw = 18 + intensity * 52;                  // border width: 18..70 px
    const hue = Math.round(25 * (1 - intensity));    // orange → red as boost grows

    const drawEdge = (x1: number, y1: number, x2: number, y2: number, rx: number, ry: number, rw: number, rh: number) => {
      const g = ctx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, `hsla(${hue}, 100%, 58%, ${alpha})`);
      g.addColorStop(1, `hsla(${hue}, 100%, 58%, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };

    drawEdge(0, 0,      0,  bw,     0,      0,     W,  bw);   // top
    drawEdge(0, H - bw, 0,  H,      0,      H - bw, W,  bw);  // bottom
    drawEdge(0, 0,      bw, 0,      0,      0,     bw, H);    // left
    drawEdge(W - bw, 0, W,  0,      W - bw, 0,     bw, H);    // right
  }

  private drawMilestoneRings(ctx: CanvasRenderingContext2D) {
    for (const ring of this._rings) {
      const t = Math.max(0, ring.life);
      ctx.save();
      ctx.globalAlpha = t * 0.85;
      ctx.strokeStyle = `hsl(${(Date.now() / 6 + ring.r * 3) % 360}, 100%, 70%)`;
      ctx.lineWidth   = 3 * t + 1;
      ctx.shadowColor = '#00ffff';
      ctx.shadowBlur  = 20;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCursor(ctx: CanvasRenderingContext2D) {
    const cx = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    const cy = this._cursorY;
    if (cy < 0) return;

    // Particle trail
    for (const p of this._orbParticles) {
      const alpha = p.life * 0.75;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.rainbow) {
        ctx.fillStyle = `hsl(${(Date.now() / 4 + p.x + p.y) % 360}, 100%, 70%)`;
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur  = 10;
      } else {
        ctx.fillStyle  = `hsl(${180 + p.life * 60}, 100%, 75%)`;
        ctx.shadowColor = '#00ffff';
        ctx.shadowBlur  = 6;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Energy tether (move mode only)
    if (this.settings.mode === 'move' && this.started && !this.dead) {
      const blazarX      = this.W * BLAZAR_X_RATIO;
      const blazarY      = this.y;
      const tetherStartX = blazarX + 54;
      const dashOffset   = -this._orbPhase * 12;

      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth   = 5;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = dashOffset;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tetherStartX, blazarY);
      ctx.stroke();
      ctx.restore();

      const tetherAlpha = 0.88 + Math.sin(this._orbPhase * 3) * 0.08;
      ctx.save();
      ctx.globalAlpha    = tetherAlpha;
      ctx.strokeStyle    = '#00ffee';
      ctx.lineWidth      = 2.5;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = dashOffset;
      ctx.shadowColor    = '#00ffff';
      ctx.shadowBlur     = 18;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tetherStartX, blazarY);
      ctx.stroke();
      ctx.restore();
    }

    // Milestone extra aura
    const milestoneGlow = Math.max(0, this._milestoneTimer / 2.2);
    if (milestoneGlow > 0) {
      const bigR  = 48 + milestoneGlow * 32;
      const aura2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, bigR);
      aura2.addColorStop(0,   `rgba(255, 220, 50, ${milestoneGlow * 0.55})`);
      aura2.addColorStop(0.5, `rgba(255, 120, 0, ${milestoneGlow * 0.25})`);
      aura2.addColorStop(1,   'rgba(255, 0, 0, 0)');
      ctx.save();
      ctx.fillStyle = aura2;
      ctx.beginPath();
      ctx.arc(cx, cy, bigR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Outer aura
    const pulse = 1 + Math.sin(this._orbPhase) * 0.18 + milestoneGlow * 0.6;
    const auraR = 22 * pulse;
    const aura  = ctx.createRadialGradient(cx, cy, 0, cx, cy, auraR);
    aura.addColorStop(0,   'rgba(80, 160, 255, 0.22)');
    aura.addColorStop(0.5, 'rgba(120, 60, 255, 0.14)');
    aura.addColorStop(1,   'rgba(80, 0, 200, 0)');
    ctx.save();
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Mid ring
    const ringR = (10 + milestoneGlow * 8) * pulse;
    ctx.save();
    ctx.strokeStyle = `rgba(0, 240, 220, ${0.55 + Math.sin(this._orbPhase) * 0.2})`;
    ctx.lineWidth   = 1.5 + milestoneGlow * 2;
    ctx.shadowColor = '#00f0dc';
    ctx.shadowBlur  = 10 + milestoneGlow * 20;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Core
    const coreR    = 7 + milestoneGlow * 8;
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
    if (milestoneGlow > 0) {
      coreGrad.addColorStop(0,   '#ffffff');
      coreGrad.addColorStop(0.3, `hsl(${(Date.now() / 4) % 360}, 100%, 75%)`);
      coreGrad.addColorStop(1,   'rgba(0, 200, 255, 0)');
    } else {
      coreGrad.addColorStop(0,   '#ffffff');
      coreGrad.addColorStop(0.3, '#88ffff');
      coreGrad.addColorStop(1,   'rgba(0, 200, 255, 0)');
    }
    ctx.save();
    ctx.shadowColor = '#00eeff';
    ctx.shadowBlur  = 18 + milestoneGlow * 24;
    ctx.fillStyle   = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D) {
    for (const ft of this._floatingTexts) {
      ctx.save();
      ctx.globalAlpha = ft.life;
      ctx.font        = 'bold 36px sans-serif';
      ctx.textAlign   = 'center';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur  = 20;
      ctx.fillStyle   = `hsl(${(Date.now() / 6) % 360}, 100%, 75%)`;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────────

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize',   this._onResize);
    this.canvas.removeEventListener('mousedown',  this._onMouseDown);
    this.canvas.removeEventListener('touchstart', this._onTouch);
    this.canvas.removeEventListener('mousemove',  this._onMouseMove);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('keyup',   this._onKeyUp);
    colorFlash.stop();
    audio.stopBgMusic();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}
