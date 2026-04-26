import { colorFlash } from '../color-flash';

// ── Settings (colocated with the game that owns them) ─────────────────────────

export interface GameSettings {
  maxBubbles: number;       // max simultaneous bubbles on screen
  bubbleRiseMs: number;     // ms for a bubble to cross full screen height (lower = faster)
  maxMisses: number;        // escaped bubbles before game over
  bgSwitchMinutes: number;  // minutes between background color flash
}

export const DEFAULT_SETTINGS: GameSettings = {
  maxBubbles: 5,
  bubbleRiseMs: 15000,
  maxMisses: 30,
  bgSwitchMinutes: 5,
};

const SETTINGS_KEY = 'vt-bubble-pop-settings';
const TOTAL_SECONDS_KEY = 'vt-bubble-pop-total-seconds';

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
  try {
    const raw = localStorage.getItem(TOTAL_SECONDS_KEY);
    return raw ? parseInt(raw, 10) : 0;
  } catch { return 0; }
}

export function saveTotalSeconds(s: number): void {
  localStorage.setItem(TOTAL_SECONDS_KEY, String(s));
}

// ── Game ──────────────────────────────────────────────────────────────────────

export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onComboChange: (combo: number) => void;
  onMissedChange?: (count: number) => void;
  onGameOver: (score: number, maxCombo: number) => void;
  onPop?: (combo: number) => void;
  onMiss?: () => void;
}

interface Bubble {
  id: number;
  x: number;
  y: number;
  radius: number;
  speed: number;
  wobble: number;
  wobbleSpeed: number;
  wobbleAmp: number;
  baseX: number;
  opacity: number;
  popping: boolean;
  popProgress: number;
  glowPhase: number;
}

export class BubblePopGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: GameCallbacks;
  settings: GameSettings;

  private bubbles: Bubble[] = [];
  private nextId = 0;
  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private running = false;
  private paused  = false;
  private animFrame = 0;
  private missedCount = 0;

  // Stripe animation
  private stripeOffset = 0;
  private readonly stripeWidth = 40;
  private stripeSpeed = 0.7;

  // Spawn control
  private spawnTimer = 0;
  private readonly baseSpawnInterval = 90; // frames

  private resizeHandler: () => void;
  private clickHandler: (e: MouseEvent) => void;

  constructor(canvas: HTMLCanvasElement, callbacks: GameCallbacks, settings: GameSettings = DEFAULT_SETTINGS) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.settings = { ...settings };

    this.resizeHandler = () => this.resize();
    this.clickHandler = (e: MouseEvent) => this.handleClick(e);

    this.resize();
    window.addEventListener('resize', this.resizeHandler);
    canvas.addEventListener('click', this.clickHandler);
  }

  private resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  start() {
    this.bubbles = [];
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.running = true;
    this.spawnTimer = 0;
    this.missedCount = 0;
    this.stripeSpeed = 0.7;

    this.callbacks.onScoreChange(0);
    this.callbacks.onComboChange(0);
    this.callbacks.onMissedChange?.(0);

    this.loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animFrame);
  }

  pause()  { this.paused = true; }
  resume() { this.paused = false; }

  private endGame() {
    this.stop();
    this.callbacks.onGameOver(this.score, this.maxCombo);
  }

  private spawnBubble() {
    const active = this.bubbles.filter(b => !b.popping).length;
    if (active >= this.settings.maxBubbles) return;

    const margin = 60;
    const x = margin + Math.random() * (this.canvas.width - margin * 2);
    const radius = 22 + Math.random() * 18;

    // Convert bubbleRiseMs to px/frame; add ±35% randomness
    const baseSpeed = this.canvas.height / (this.settings.bubbleRiseMs / 1000 * 60);
    const speed = baseSpeed * (0.65 + Math.random() * 0.7);

    const bubble: Bubble = {
      id: this.nextId++,
      x,
      y: this.canvas.height + radius,
      baseX: x,
      radius,
      speed,
      wobble: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.018 + Math.random() * 0.012,
      wobbleAmp: 20 + Math.random() * 30,
      opacity: 1,
      popping: false,
      popProgress: 0,
      glowPhase: Math.random() * Math.PI * 2,
    };
    this.bubbles.push(bubble);
  }

  private handleClick(e: MouseEvent) {
    if (!this.running) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let hit = false;
    for (const b of this.bubbles) {
      if (b.popping) continue;
      const dx = mx - b.x;
      const dy = my - b.y;
      if (Math.sqrt(dx * dx + dy * dy) <= b.radius + 8) {
        b.popping = true;
        hit = true;

        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        const points = 10 + (this.combo - 1) * 5;
        this.score += points;
        this.callbacks.onScoreChange(this.score);
        this.callbacks.onComboChange(this.combo);
        this.callbacks.onPop?.(this.combo);

        this.showPopEffect(e.clientX, e.clientY, `+${points}`);
        break;
      }
    }

    if (!hit && this.combo > 0) {
      this.combo = 0;
      this.callbacks.onComboChange(0);
      this.callbacks.onMiss?.();
    }
  }

  private showPopEffect(x: number, y: number, text: string) {
    const el = document.createElement('div');
    el.className = 'pop-effect';
    el.textContent = text;
    el.style.left = `${x - 20}px`;
    el.style.top = `${y - 20}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  private loop() {
    if (!this.running) return;
    this.animFrame = requestAnimationFrame(() => this.loop());
    if (!this.paused) this.update();
    this.render();
  }

  private update() {
    // Ramp stripe speed as miss ratio increases (creates visual tension)
    if (this.settings.maxMisses > 0) {
      const ratio = this.missedCount / this.settings.maxMisses;
      this.stripeSpeed = ratio >= 0.8 ? 1.6 : ratio >= 0.5 ? 1.1 : 0.7;
    }

    this.stripeOffset = (this.stripeOffset + this.stripeSpeed) % (this.stripeWidth * 2);

    // Ramp spawn rate with score (harder as player does better)
    this.spawnTimer++;
    const interval = Math.max(40, this.baseSpawnInterval - Math.floor(this.score / 50) * 2);
    if (this.spawnTimer >= interval) {
      this.spawnTimer = 0;
      this.spawnBubble();
      if (Math.random() < 0.25) this.spawnBubble();
    }

    for (const b of this.bubbles) {
      b.glowPhase += 0.08;
      if (b.popping) {
        b.popProgress += 0.12;
        b.opacity = Math.max(0, 1 - b.popProgress);
      } else {
        b.y -= b.speed;
        b.wobble += b.wobbleSpeed;
        b.x = b.baseX + Math.sin(b.wobble) * b.wobbleAmp;
      }
    }

    let triggerGameOver = false;
    this.bubbles = this.bubbles.filter((b) => {
      if (b.popping && b.popProgress >= 1) return false;
      if (!b.popping && b.y + b.radius < 0) {
        if (this.combo > 0) {
          this.combo = 0;
          this.callbacks.onComboChange(0);
        }
        this.missedCount++;
        this.callbacks.onMissedChange?.(this.missedCount);
        if (this.missedCount >= this.settings.maxMisses) {
          triggerGameOver = true;
        }
        return false;
      }
      return true;
    });

    if (triggerGameOver) this.endGame();
  }

  private render() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.drawStripes();
    this.drawBubbles();
  }

  private drawStripes() {
    const { ctx, canvas } = this;
    const flashColor = colorFlash.getColor();

    if (flashColor) {
      const [r, g, b] = flashColor;
      ctx.fillStyle = `rgb(${Math.round(r * 0.2)},${Math.round(g * 0.2)},${Math.round(b * 0.2)})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
    } else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff';
    }

    const totalWidth = this.stripeWidth * 2;
    const start = -totalWidth + (this.stripeOffset % totalWidth);
    for (let x = start; x < canvas.width + totalWidth; x += totalWidth) {
      ctx.fillRect(x, 0, this.stripeWidth, canvas.height);
    }

    ctx.fillStyle = 'rgba(0, 150, 80, 0.04)';
    for (let y = 0; y < canvas.height; y += 4) {
      ctx.fillRect(0, y, canvas.width, 2);
    }
  }

  private drawBubbles() {
    const { ctx } = this;
    for (const b of this.bubbles) {
      ctx.save();
      ctx.globalAlpha = b.opacity;
      b.popping ? this.drawPopBurst(b) : this.drawBubble(b);
      ctx.restore();
    }
  }

  private drawBubble(b: Bubble) {
    const { ctx } = this;
    const glow = 0.7 + 0.3 * Math.sin(b.glowPhase);
    const glowRadius = b.radius + 12 * glow;

    const outerGrad = ctx.createRadialGradient(b.x, b.y, b.radius * 0.5, b.x, b.y, glowRadius);
    outerGrad.addColorStop(0, `rgba(0,255,120,${0.3 * glow})`);
    outerGrad.addColorStop(1, 'rgba(0,255,120,0)');
    ctx.beginPath();
    ctx.arc(b.x, b.y, glowRadius, 0, Math.PI * 2);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    const grad = ctx.createRadialGradient(
      b.x - b.radius * 0.3, b.y - b.radius * 0.3, b.radius * 0.1,
      b.x, b.y, b.radius
    );
    grad.addColorStop(0, '#afffce');
    grad.addColorStop(0.3, '#00e864');
    grad.addColorStop(0.7, '#00a040');
    grad.addColorStop(1, '#006028');
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    const hlGrad = ctx.createRadialGradient(
      b.x - b.radius * 0.35, b.y - b.radius * 0.35, 0,
      b.x - b.radius * 0.2, b.y - b.radius * 0.2, b.radius * 0.55
    );
    hlGrad.addColorStop(0, 'rgba(255,255,255,0.75)');
    hlGrad.addColorStop(0.6, 'rgba(255,255,255,0.15)');
    hlGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fillStyle = hlGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(100,255,160,${0.6 * glow})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawPopBurst(b: Bubble) {
    const { ctx } = this;
    const p = b.popProgress;

    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const dist = p * b.radius * 3;
      ctx.beginPath();
      ctx.arc(b.x + Math.cos(angle) * dist, b.y + Math.sin(angle) * dist, b.radius * 0.4 * (1 - p), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0,255,120,${1 - p})`;
      ctx.fill();
    }

    if (p < 0.4) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * (1 - p * 2), 0, Math.PI * 2);
      const flash = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
      flash.addColorStop(0, 'rgba(255,255,255,0.9)');
      flash.addColorStop(1, 'rgba(0,255,120,0)');
      ctx.fillStyle = flash;
      ctx.fill();
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.resizeHandler);
    this.canvas.removeEventListener('click', this.clickHandler);
  }
}
