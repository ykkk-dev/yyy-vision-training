import { colorFlash } from '../color-flash';
import { audio } from '../audio';

// ── Settings ──────────────────────────────────────────────────────────────────

export interface GameSettings {
  pipeGap: number;          // vertical gap between pipes (px)
  pipeSpeed: number;        // pipe scroll speed (px/s)
  pipeInterval: number;     // ms between consecutive pipes
  gravity: number;          // gravity acceleration (px/s²)
  bgSwitchMinutes: number;  // minutes between color-flash stimulation
  followLag: number;        // mouse-follow time constant in seconds (0 = instant)
}

export const DEFAULT_SETTINGS: GameSettings = {
  pipeGap: 260,
  pipeSpeed: 220,
  pipeInterval: 2400,
  gravity: 900,
  bgSwitchMinutes: 2,
  followLag: 0.35,
};

const SETTINGS_KEY    = 'vt-flappy-blazar-settings';
const TOTAL_SECS_KEY  = 'vt-flappy-blazar-total-seconds';
const HIGH_SCORE_KEY  = 'vt-flappy-blazar-high-score';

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
export function loadHighScore(): number {
  try { return parseInt(localStorage.getItem(HIGH_SCORE_KEY) ?? '0', 10) || 0; }
  catch { return 0; }
}
export function saveHighScore(s: number): void {
  localStorage.setItem(HIGH_SCORE_KEY, String(s));
}

// ── Callbacks ─────────────────────────────────────────────────────────────────

export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onGameOver:    (score: number) => void;
}

// ── Layout Constants ──────────────────────────────────────────────────────────

const BLAZAR_X_RATIO   = 0.22;   // fixed horizontal position ratio
const BLAZAR_R         = 26;     // draw radius (px)
const HIT_R            = 19;     // collision radius (slightly smaller for fairness)
const GROUND_H         = 0;      // no ground strip — checkerboard fills full screen
const PIPE_W           = 72;
const PIPE_CAP_H       = 22;
const PIPE_CAP_EXTRA   = 9;      // each side wider than pipe body
const FIRST_PIPE_MS    = 2600;   // delay before first pipe
const JUMP_VY          = -440;   // initial jump velocity (px/s)
const PIPE_MARGIN      = 88;     // min gap from top/bottom edges
const ARROW_SPEED      = 300;    // px/s for arrow-key movement (gravity-free mode)
const ORB_X_OFFSET     = 150;    // orb is fixed this many px to the right of the character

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
  life: number;   // 1 → 0
  size: number;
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
  private deathFlash = 0;      // frames to show red death flash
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
  private readonly flickerHz = 3;

  // Arrow key state (gravity-free mode)
  private _upHeld   = false;
  private _downHeld = false;

  // Gravity-free motion
  private _charVy   = 0;  // visual vertical velocity for tilt (gravity-free mode)

  // Cursor orb
  private _cursorX  = -999;
  private _cursorY  = -999;
  private _orbPhase = 0;
  private _orbParticles: OrbParticle[] = [];

  // Event handler references (for cleanup)
  private _onResize:    () => void;
  private _onClick:     () => void;
  private _onTouch:     (e: TouchEvent) => void;
  private _onKey:       (e: KeyboardEvent) => void;
  private _onKeyUp:     (e: KeyboardEvent) => void;
  private _onMouseMove: (e: MouseEvent) => void;

  constructor(canvas: HTMLCanvasElement, cb: GameCallbacks, settings: GameSettings = DEFAULT_SETTINGS) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cb = cb;
    this.settings = { ...settings };

    this._onResize = () => this.resize();
    this._onClick  = () => this.tap();
    this._onTouch  = (e) => { e.preventDefault(); this.tap(); };
    this._onKey    = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        this.tap();
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        if (this.settings.gravity > 0) {
          this.tap();
        } else {
          if (this.dead) return;
          if (!this.started) { this.started = true; this.pipeTimer = 0; }
          this._upHeld = true;
        }
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        if (this.settings.gravity === 0) {
          if (this.dead) return;
          if (!this.started) { this.started = true; this.pipeTimer = 0; }
          this._downHeld = true;
        }
      }
    };
    this._onKeyUp = (e) => {
      if (e.code === 'ArrowUp')   this._upHeld   = false;
      if (e.code === 'ArrowDown') this._downHeld = false;
    };
    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this._cursorX = e.clientX - rect.left;
      this._cursorY = e.clientY - rect.top;

      // Start game on mouse move in gravity-free mode; actual position tracking
      // happens in step() with smooth follow so the lag is frame-rate independent.
      if (this.settings.gravity === 0 && !this.dead && !this.started) {
        this.started = true;
        this.pipeTimer = 0;
      }
    };

    this.resize();
    window.addEventListener('resize', this._onResize);
    canvas.addEventListener('click', this._onClick);
    canvas.addEventListener('touchstart', this._onTouch, { passive: false });
    canvas.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('keydown', this._onKey);
    window.addEventListener('keyup',   this._onKeyUp);

    colorFlash.start(settings.bgSwitchMinutes);
    audio.startBlazarBattleBgm();
    this.loadSprite();
    this.init();
    this.running = true;
    this.raf = requestAnimationFrame((t) => { this.lastT = t; this.loop(t); });
  }

  private get W() { return this.canvas.width; }
  private get H() { return this.canvas.height; }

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
      // Remove white/near-white background pixels that are fully opaque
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
    // Inline style makes CSS display size identical to drawing surface — no gap possible.
    this.canvas.style.width  = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.y = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this.y || (this.H - GROUND_H) / 2));
  }

  private init() {
    this.y           = (this.H - GROUND_H) / 2;
    this.vy          = 0;
    this.pipes       = [];
    this.score       = 0;
    this.started     = false;
    this.dead        = false;
    this.deathFlash  = 0;
    this.bobPhase    = 0;
    this._charVy     = 0;
    this.pipeTimer   = 0;
    this.firstPipeDone = false;
    this.lastGapTop    = -1;
    this.groundScroll  = 0;
    this.cb.onScoreChange(0);
  }

  private tap() {
    if (this.dead) return;
    if (!this.started) { this.started = true; this.pipeTimer = 0; }
    if (this.settings.gravity > 0) {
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
    // Orb cursor always updates
    this._orbPhase += dt * 2.4;
    // Orb X is always fixed relative to character; only Y follows the mouse.
    const orbX = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    if (this._cursorY > 0 && Math.random() < 0.6) {
      this._orbParticles.push({
        x: orbX, y: this._cursorY,
        vx: (Math.random() - 0.5) * 55, vy: (Math.random() - 0.5) * 55,
        life: 1, size: 2 + Math.random() * 3,
      });
    }
    for (const p of this._orbParticles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 3.5;
    }
    this._orbParticles = this._orbParticles.filter(p => p.life > 0);

    if (!this.started) {
      const prevY = this.y;
      this.bobPhase += dt * 2;
      this.y = (this.H - GROUND_H) / 2 + Math.sin(this.bobPhase) * 12;
      this._charVy = (this.y - prevY) / dt;
      return;
    }
    if (this.dead) {
      if (this.deathFlash > 0) this.deathFlash--;
      return;
    }

    // Physics
    if (this.settings.gravity === 0) {
      this.vy = 0;
      const prevY = this.y;

      // Arrow keys: direct control (no lag)
      if (this._upHeld)   this.y -= ARROW_SPEED * dt;
      if (this._downHeld) this.y += ARROW_SPEED * dt;

      // Mouse: smooth exponential follow toward cursor
      if (this._cursorX >= 0) {
        const targetY = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this._cursorY));
        const lag = this.settings.followLag;
        const alpha = lag > 0 ? 1 - Math.exp(-dt / lag) : 1;
        this.y += (targetY - this.y) * alpha;
      }

      this.y = Math.max(BLAZAR_R, Math.min(this.H - GROUND_H - BLAZAR_R, this.y));
      this._charVy = (this.y - prevY) / dt;
    } else {
      this.vy += this.settings.gravity * dt;
      this.y  += this.vy * dt;
      if (this.y - BLAZAR_R <= 0) { this.y = BLAZAR_R; this.vy = 0; }
      if (this.y + BLAZAR_R >= this.H - GROUND_H) { this.die(); return; }
    }

    // Ground scroll animation
    this.groundScroll = (this.groundScroll + this.settings.pipeSpeed * dt) % 60;

    // Pipe spawning
    this.pipeTimer += dt * 1000;
    const interval = this.firstPipeDone ? this.settings.pipeInterval : FIRST_PIPE_MS;
    if (this.pipeTimer >= interval) {
      this.pipeTimer = 0;
      this.firstPipeDone = true;
      this.spawnPipe();
    }

    // Move pipes + score + collision
    const blazarX = this.W * BLAZAR_X_RATIO;
    for (const p of this.pipes) {
      p.x -= this.settings.pipeSpeed * dt;
      if (!p.scored && p.x + PIPE_W < blazarX) {
        p.scored = true;
        this.score++;
        this.cb.onScoreChange(this.score);
        audio.playBlazarScore(this.score);
      }
      if (this.collidesWithPipe(p, blazarX)) { this.die(); return; }
    }
    this.pipes = this.pipes.filter(p => p.x + PIPE_W > -20);
  }

  private spawnPipe() {
    const minTop = PIPE_MARGIN;
    const maxTop = this.H - GROUND_H - this.settings.pipeGap - PIPE_MARGIN;
    const range  = Math.max(0, maxTop - minTop);

    let gapTop: number;
    if (this.lastGapTop < 0 || range === 0) {
      gapTop = minTop + Math.random() * range;
    } else {
      // Limit how far the gap centre can jump between consecutive pipes.
      // Cap at 38% of the total range so kids can react in time.
      const maxJump = range * 0.38;
      const lo = Math.max(minTop, this.lastGapTop - maxJump);
      const hi = Math.min(maxTop, this.lastGapTop + maxJump);
      gapTop = lo + Math.random() * (hi - lo);
    }

    this.lastGapTop = gapTop;
    this.pipes.push({ x: this.W + 20, gapTop, scored: false });
  }

  private collidesWithPipe(p: Pipe, blazarX: number): boolean {
    const left = p.x, right = p.x + PIPE_W;
    if (blazarX + HIT_R <= left || blazarX - HIT_R >= right) return false;
    const gapBottom = p.gapTop + this.settings.pipeGap;
    return this.y - HIT_R < p.gapTop || this.y + HIT_R > gapBottom;
  }

  private die() {
    this.dead = true;
    this.deathFlash = 15;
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
      this.settings.gravity === 0 ? this._charVy : this.vy);

    if (!this.started && !this.dead) {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 26px sans-serif';
      const hint = this.settings.gravity === 0
        ? '↑↓ 方向键 / 移动鼠标  开始飞翔'
        : '点击 / 空格  开始飞翔';
      ctx.fillText(hint, W / 2, (H - GROUND_H) / 2 - 18);
      ctx.font = '16px sans-serif';
      ctx.fillStyle = '#ccc';
      ctx.fillText('布莱泽奥特曼 — Flappy Blazar', W / 2, (H - GROUND_H) / 2 + 16);
      ctx.textAlign = 'left';
    }

    this.drawCursor(ctx);
  }

  private drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const flash = colorFlash.getColor();
    if (flash) {
      const [r, g, b] = flash;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const phase = Math.floor(Date.now() / (1000 / this.flickerHz)) % 2;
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

    // Base fill
    const grad = ctx.createLinearGradient(0, y, 0, H);
    grad.addColorStop(0, '#12063a');
    grad.addColorStop(1, '#06021a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, W, GROUND_H);

    // Scrolling diagonal lines
    ctx.strokeStyle = 'rgba(120, 60, 220, 0.4)';
    ctx.lineWidth = 1;
    const spacing = 60;
    for (let x = -this.groundScroll - spacing; x < W + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + GROUND_H, H);
      ctx.stroke();
    }

    // Top glow line
    ctx.fillStyle = 'rgba(140, 80, 255, 0.75)';
    ctx.fillRect(0, y, W, 2);
  }

  private drawPipes(ctx: CanvasRenderingContext2D, H: number) {
    for (const p of this.pipes) {
      const gapBottom = p.gapTop + this.settings.pipeGap;

      // Top pipe body (0 → gapTop)
      if (p.gapTop > 0) {
        this.fillPipeBody(ctx, p.x, 0, PIPE_W, p.gapTop);
        this.fillPipeCap(ctx, p.x, p.gapTop - PIPE_CAP_H, 'bottom');
      }

      // Bottom pipe body (gapBottom → floor)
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
    // Left highlight
    ctx.fillStyle = 'rgba(150, 80, 255, 0.3)';
    ctx.fillRect(x + 2, y, 3, h);
    // Right shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x + w - 3, y, 3, h);
  }

  private fillPipeCap(ctx: CanvasRenderingContext2D, pipeX: number, capY: number, opening: 'top' | 'bottom') {
    const capX = pipeX - PIPE_CAP_EXTRA;
    const capW = PIPE_W + PIPE_CAP_EXTRA * 2;

    const grad = ctx.createLinearGradient(capX, 0, capX + capW, 0);
    grad.addColorStop(0,    '#100630');
    grad.addColorStop(0.3,  '#4a1a90');
    grad.addColorStop(0.7,  '#321260');
    grad.addColorStop(1,    '#08041a');
    ctx.fillStyle = grad;

    const r = 5;
    ctx.beginPath();
    if (opening === 'bottom') {
      // cap at bottom of top pipe (rounded bottom corners)
      ctx.roundRect(capX, capY, capW, PIPE_CAP_H, [0, 0, r, r]);
    } else {
      // cap at top of bottom pipe (rounded top corners)
      ctx.roundRect(capX, capY, capW, PIPE_CAP_H, [r, r, 0, 0]);
    }
    ctx.fill();

    ctx.strokeStyle = 'rgba(160, 90, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // ── Blazar Ultraman sprite ────────────────────────────────────────────────────

  private drawBlazar(ctx: CanvasRenderingContext2D, x: number, y: number, vy: number) {
    // Gentle tilt: nose up on jump, down on fall (sprite is already in flying pose)
    const angle = Math.max(-0.3, Math.min(0.45, vy / 1000));
    const dead  = this.dead && this.deathFlash > 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (this.blazarSprite) {
      const sw = this.blazarSprite.width;
      const sh = this.blazarSprite.height;
      // Draw at ~100px wide, centred on (0,0)
      const dw = 100;
      const dh = dw * (sh / sw);

      if (dead) {
        // Fade + red tint on death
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
      // Fallback while image loads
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

  private drawCursor(ctx: CanvasRenderingContext2D) {
    // Orb X is always fixed relative to the character; only Y follows the mouse.
    const cx = this.W * BLAZAR_X_RATIO + ORB_X_OFFSET;
    const cy = this._cursorY;
    if (cy < 0) return;

    // Particle trail
    for (const p of this._orbParticles) {
      const alpha = p.life * 0.7;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = `hsl(${180 + p.life * 60}, 100%, 75%)`;
      ctx.shadowColor = '#00ffff';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Energy tether to character (gravity-free mode only, while playing)
    if (this.settings.gravity === 0 && this.started && !this.dead) {
      const blazarX = this.W * BLAZAR_X_RATIO;
      const blazarY = this.y;
      // Start the line just past the character's right edge (sprite half-width ≈ 50px)
      // so the tether never overlaps the character body.
      const tetherStartX = blazarX + 54;
      const dashOffset = -this._orbPhase * 12;

      // Pass 1: thick dark outline — visible on both white and black checkerboard cells
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 5;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = dashOffset;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tetherStartX, blazarY);
      ctx.stroke();
      ctx.restore();

      // Pass 2: bright cyan core
      const tetherAlpha = 0.88 + Math.sin(this._orbPhase * 3) * 0.08;
      ctx.save();
      ctx.globalAlpha = tetherAlpha;
      ctx.strokeStyle = '#00ffee';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = dashOffset;
      ctx.shadowColor = '#00ffff';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tetherStartX, blazarY);
      ctx.stroke();
      ctx.restore();
    }

    // Outer aura — blue-purple halo
    const pulse = 1 + Math.sin(this._orbPhase) * 0.18;
    const auraR = 22 * pulse;
    const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, auraR);
    aura.addColorStop(0,   'rgba(80, 160, 255, 0.22)');
    aura.addColorStop(0.5, 'rgba(120, 60, 255, 0.14)');
    aura.addColorStop(1,   'rgba(80, 0, 200, 0)');
    ctx.save();
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Mid ring — teal glow
    const ringR = 10 * pulse;
    ctx.save();
    ctx.strokeStyle = `rgba(0, 240, 220, ${0.55 + Math.sin(this._orbPhase) * 0.2})`;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#00f0dc';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Core — bright white-cyan center
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 7);
    coreGrad.addColorStop(0,   '#ffffff');
    coreGrad.addColorStop(0.3, '#88ffff');
    coreGrad.addColorStop(1,   'rgba(0, 200, 255, 0)');
    ctx.save();
    ctx.shadowColor = '#00eeff';
    ctx.shadowBlur  = 18;
    ctx.fillStyle   = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────────

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('click', this._onClick);
    this.canvas.removeEventListener('touchstart', this._onTouch);
    this.canvas.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('keyup',   this._onKeyUp);
    colorFlash.stop();
    audio.stopBgMusic();
  }
}
