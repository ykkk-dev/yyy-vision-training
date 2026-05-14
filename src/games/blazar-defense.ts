// src/games/blazar-defense.ts
import { colorFlash } from '../color-flash';
import { audio } from '../audio';

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Lane = 0 | 1 | 2;

export interface DifficultyConfig {
  gridSize: number;       // N for NxN grid
  drainPerSec: number;    // energy % drained per second
  spawnInterval: number;  // seconds between monster spawns
  monsterHp: number;      // hits to kill
  monsterSpeed: number;   // progress units/sec (0→1)
}

export const DIFFICULTY_CONFIGS: Record<Difficulty, DifficultyConfig> = {
  easy:   { gridSize: 3, drainPerSec: 5,  spawnInterval: 4.0, monsterHp: 2, monsterSpeed: 0.07 },
  normal: { gridSize: 4, drainPerSec: 7,  spawnInterval: 3.0, monsterHp: 3, monsterSpeed: 0.10 },
  hard:   { gridSize: 5, drainPerSec: 9,  spawnInterval: 2.0, monsterHp: 4, monsterSpeed: 0.14 },
};

export const ENERGY_PER_CLICK        = 6;   // % energy per correct click
export const ENERGY_COMPLETION_BONUS = 25;  // % bonus on completing full grid
export const HP_DAMAGE_PER_MONSTER   = 15;  // % HP lost per monster reaching Blazar with no energy
export const VICTORY_SECONDS         = 600; // 10 minutes
export const SHOOT_INTERVAL          = 0.7; // seconds between auto-shots

export const MONSTER_EMOJIS = ['👹', '👾', '🐉', '👺', '🦖'] as const;

export interface GameSettings {
  difficulty: Difficulty;
  bgSwitchMinutes: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  difficulty: 'easy',
  bgSwitchMinutes: 5,
};

export interface GameCallbacks {
  onEnergyChange: (energy: number) => void;
  onHpChange:     (hp: number) => void;
  onGameOver:     (survivedSecs: number, monstersKilled: number) => void;
  onVictory:      (monstersKilled: number) => void;
}

const SETTINGS_KEY = 'vt-blazar-defense-settings';
const BEST_KEY     = 'vt-blazar-defense-best';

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

export function loadBest(): Record<Difficulty, number> {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (raw) return { easy: 0, normal: 0, hard: 0, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { easy: 0, normal: 0, hard: 0 };
}

export function saveBest(d: Difficulty, secs: number): void {
  const all = loadBest();
  if (secs > (all[d] ?? 0)) {
    all[d] = secs;
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  }
}

/** Fisher-Yates shuffle of [1 .. size*size]. */
export function generateGrid(size: number): number[] {
  const n = size * size;
  const arr = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ── Private types (not exported) ──────────────────────────────────────────────

interface Monster {
  id: number;
  lane: Lane;
  progress: number;  // 0 = top (small/far), 1 = Blazar level (huge/close)
  hp: number;
  maxHp: number;
  emoji: string;
  hitFlash: number;  // 1→0, white flash on hit
}

interface BeamEffect {
  lane: Lane;
  targetProgress: number; // monster's progress at time of shot
  life: number;           // 1→0
}

interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  life: number;  // 1→0
  size: number;
  color: string;
}

// ── Layout constants ──────────────────────────────────────────────────────────

const LANE_X_RATIOS: [number, number, number] = [0.25, 0.5, 0.75];
const BG_CELL = 32;

// ── BlazerDefenseGame ─────────────────────────────────────────────────────────

export class BlazerDefenseGame {
  settings: GameSettings;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: GameCallbacks;

  private energy  = 100;
  private hp      = 100;
  private elapsed = 0;
  private dead    = false;
  private won     = false;
  private paused  = false;

  private monsters:  Monster[]    = [];
  private beams:     BeamEffect[] = [];
  private particles: Particle[]   = [];
  private monsterIdSeq   = 0;
  private monstersKilled = 0;
  private spawnTimer = 0;
  private shootTimer = 0;
  private superFlash  = 0;  // 1→0 white super-attack overlay
  private blazarFlash = 0;  // 0|1 red flash when energy=0

  private blazarSprite: HTMLCanvasElement | null = null;
  private running = false;
  private raf = 0;
  private lastT = 0;

  private _onResize: () => void;

  constructor(canvas: HTMLCanvasElement, cb: GameCallbacks, settings: GameSettings) {
    this.canvas = canvas;
    this.ctx    = canvas.getContext('2d')!;
    this.cb     = cb;
    this.settings = { ...settings };

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.resize();
    this.init();
    this.loadSprite();
    colorFlash.start(settings.bgSwitchMinutes);

    this.running = true;
    this.raf = requestAnimationFrame(t => { this.lastT = t; this.loop(t); });
  }

  // ── Derived geometry ────────────────────────────────────────────────────────

  private get W() { return this.canvas.width; }
  private get H() { return this.canvas.height; }
  private get cfg(): DifficultyConfig { return DIFFICULTY_CONFIGS[this.settings.difficulty]; }
  private get blazarX() { return this.W / 2; }
  private get blazarY() { return this.H * 0.82; }

  private laneX(lane: Lane): number { return this.W * LANE_X_RATIOS[lane]; }

  private monsterY(progress: number): number {
    return this.H * 0.06 + progress * (this.blazarY - this.H * 0.06);
  }

  private monsterSize(progress: number): number {
    return 18 + progress * 72; // 18 px at top → 90 px at Blazar level
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  private init() {
    this.energy  = 100;
    this.hp      = 100;
    this.elapsed = 0;
    this.dead    = false;
    this.won     = false;
    this.monsters  = [];
    this.beams     = [];
    this.particles = [];
    this.spawnTimer    = 0;
    this.shootTimer    = 0;
    this.superFlash    = 0;
    this.blazarFlash   = 0;
    this.monsterIdSeq  = 0;
    this.monstersKilled = 0;
  }

  private resize() {
    this.canvas.width  = this.canvas.clientWidth  || window.innerWidth;
    this.canvas.height = this.canvas.clientHeight || Math.round(window.innerHeight * 0.65);
  }

  private loadSprite() {
    const img = new Image();
    img.onload = () => {
      const oc = document.createElement('canvas');
      oc.width = img.width; oc.height = img.height;
      const octx = oc.getContext('2d')!;
      octx.drawImage(img, 0, 0);
      const data = octx.getImageData(0, 0, oc.width, oc.height);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i+3] > 200 && d[i] > 238 && d[i+1] > 238 && d[i+2] > 238) d[i+3] = 0;
      }
      octx.putImageData(data, 0, 0);
      this.blazarSprite = oc;
    };
    img.src = '/assets/blazar_ultraman.png';
  }

  pause()  { this.paused = true; }
  resume() { this.paused = false; this.lastT = 0; }

  // ── Game loop ───────────────────────────────────────────────────────────────

  private loop(t: number) {
    if (!this.running) return;
    const dt = this.lastT === 0 ? 0 : Math.min((t - this.lastT) / 1000, 0.05);
    this.lastT = t;
    if (!this.paused) this.step(dt);
    this.draw();
    this.raf = requestAnimationFrame(t => this.loop(t));
  }

  private step(_dt: number) { /* filled in Task 3–5 */ }

  // ── Drawing ─────────────────────────────────────────────────────────────────

  private draw() {
    const { ctx, W, H } = this;
    this.drawBackground(ctx, W, H);
    this.drawMonsters(ctx);
    this.drawBeams(ctx);
    this.drawParticles(ctx);
    this.drawBlazar(ctx);
    this.drawLowEnergyWarning(ctx, W, H);
    if (this.superFlash > 0) {
      ctx.fillStyle = `rgba(200,255,255,${this.superFlash * 0.85})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  private drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const flash = colorFlash.getColor();
    if (flash) {
      ctx.fillStyle = `rgb(${flash[0]},${flash[1]},${flash[2]})`;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const phase = Math.floor(Date.now() / (1000 / 3)) % 2; // 3 Hz flicker
    for (let row = 0; row * BG_CELL < H; row++) {
      for (let col = 0; col * BG_CELL < W; col++) {
        ctx.fillStyle = (row + col + phase) % 2 === 0 ? '#000' : '#fff';
        ctx.fillRect(col * BG_CELL, row * BG_CELL, BG_CELL, BG_CELL);
      }
    }
  }

  private drawMonsters(_ctx: CanvasRenderingContext2D) { /* Task 3 */ }
  private drawBeams(_ctx: CanvasRenderingContext2D)    { /* Task 4 */ }
  private drawParticles(_ctx: CanvasRenderingContext2D){ /* Task 4 */ }

  private drawBlazar(ctx: CanvasRenderingContext2D) {
    const x = this.blazarX, y = this.blazarY;
    ctx.save();
    if (this.blazarSprite) {
      const dw = 90, dh = dw * (this.blazarSprite.height / this.blazarSprite.width);
      if (this.blazarFlash) {
        ctx.globalAlpha = 0.55;
        ctx.drawImage(this.blazarSprite, x - dw/2, y - dh/2, dw, dh);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(x - dw/2, y - dh/2, dw, dh);
      } else {
        ctx.drawImage(this.blazarSprite, x - dw/2, y - dh/2, dw, dh);
      }
    } else {
      ctx.fillStyle = this.blazarFlash ? '#ff4444' : '#4499ff';
      ctx.shadowColor = '#2266ff'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  private drawLowEnergyWarning(_ctx: CanvasRenderingContext2D, _W: number, _H: number) { /* Task 5 */ }

  // ── Public API for React ────────────────────────────────────────────────────

  rechargeEnergy(_amount: number): void { /* Task 5 */ }
  triggerSuperAttack(): void { /* Task 5 */ }

  // ── Destroy ─────────────────────────────────────────────────────────────────

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this._onResize);
    colorFlash.stop();
    audio.stopBgMusic();
  }
}
