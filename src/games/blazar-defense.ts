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
  easy:   { gridSize: 3, drainPerSec: 3,  spawnInterval: 2.5, monsterHp: 2, monsterSpeed: 0.07 },
  normal: { gridSize: 4, drainPerSec: 5,  spawnInterval: 2.0, monsterHp: 3, monsterSpeed: 0.10 },
  hard:   { gridSize: 5, drainPerSec: 7,  spawnInterval: 1.5, monsterHp: 4, monsterSpeed: 0.14 },
};

export const ENERGY_PER_CLICK        = 10;  // % energy per correct click
export const ENERGY_COMPLETION_BONUS = 25;  // % bonus on completing full grid
export const HP_DAMAGE_PER_MONSTER   = 15;  // % HP lost per monster reaching Blazar with no energy
export const VICTORY_SECONDS         = 600; // 10 minutes
export const SHOOT_INTERVAL          = 0.9;  // seconds between auto-shots
const MIN_SHOOT_PROGRESS             = 0.12; // don't fire until monster has moved down 12%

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
  spriteIdx: number;  // index into monsterSprites[]
  hitFlash: number;   // 1→0, white flash on hit
}

interface BeamEffect {
  x1: number; y1: number;  // Blazar muzzle position
  x2: number; y2: number;  // monster centre at time of shot
  life: number;             // 1→0
}

interface FloatingText {
  x: number; y: number;
  text: string;
  life: number;  // 1→0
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

  private monsters:      Monster[]      = [];
  private beams:         BeamEffect[]   = [];
  private particles:     Particle[]     = [];
  private floatingTexts: FloatingText[] = [];
  private monsterIdSeq   = 0;
  private monstersKilled = 0;
  private spawnTimer = 0;
  private shootTimer = 0;
  private superFlash  = 0;  // 1→0 white super-attack overlay
  private superBeam   = 0;  // 0 = off; 0→1 = extending; 1→2 = fading
  private blazarFlash = 0;  // 0|1 red flash when energy=0
  private bobPhase    = 0;  // breathing animation phase

  private blazarSprite: HTMLCanvasElement | null = null;
  private beamSprite:   HTMLCanvasElement | null = null;
  private monsterSprites: (HTMLCanvasElement | null)[] = [];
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
    this.loadBeamSprite();
    this.loadMonsterSprites();
    colorFlash.start(settings.bgSwitchMinutes);

    this.running = true;
    this.raf = requestAnimationFrame(t => { this.lastT = t; this.loop(t); });
  }

  // ── Derived geometry ────────────────────────────────────────────────────────

  private get W() { return this.canvas.width; }
  private get H() { return this.canvas.height; }
  private get cfg(): DifficultyConfig { return DIFFICULTY_CONFIGS[this.settings.difficulty]; }
  private get blazarX() { return this.W / 2; }
  private get blazarY() { return this.H * 0.90; } // lower so feet are near/below bottom edge

  private laneX(lane: Lane): number { return this.W * LANE_X_RATIOS[lane]; }

  private monsterY(progress: number): number {
    return this.H * 0.06 + progress * (this.blazarY - this.H * 0.06);
  }

  private monsterSize(progress: number): number {
    return 54 + progress * 72; // 54 px at top → 126 px at Blazar level
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  private init() {
    this.energy  = 100;
    this.hp      = 100;
    this.elapsed = 0;
    this.dead    = false;
    this.won     = false;
    this.monsters      = [];
    this.beams         = [];
    this.particles     = [];
    this.floatingTexts = [];
    this.spawnTimer    = 0;
    this.shootTimer    = 0;
    this.superFlash    = 0;
    this.superBeam     = 0;
    this.blazarFlash   = 0;
    this.bobPhase      = 0;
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
      this.blazarSprite = oc;
    };
    // Attack-pose image (back view, arms raised toward enemies)
    img.src = '/assets/blazar_defense.png';
  }

  private static readonly MONSTER_FILES = [
    'Alien_Mephilas.webp',
    'Bemlar.webp',
    'Bemstar_movie_I.webp',
    'Gabora_Emage.webp',
    'Gomora.webp',
    'Jirahs-removebg.webp',
    'Tyrant_info.webp',
    'Zetton.webp',
  ];

  private loadMonsterSprites() {
    const files = BlazerDefenseGame.MONSTER_FILES;
    this.monsterSprites = new Array(files.length).fill(null);
    for (let i = 0; i < files.length; i++) {
      const img = new Image();
      const idx = i;
      img.onload = () => {
        const oc = document.createElement('canvas');
        oc.width = img.width; oc.height = img.height;
        oc.getContext('2d')!.drawImage(img, 0, 0);
        this.monsterSprites[idx] = oc;
      };
      img.src = `/assets/monsters/${files[i]}`;
    }
  }

  private loadBeamSprite() {
    const img = new Image();
    img.onload = () => {
      const oc = document.createElement('canvas');
      oc.width = img.width; oc.height = img.height;
      oc.getContext('2d')!.drawImage(img, 0, 0);
      this.beamSprite = oc;
    };
    img.src = '/assets/blazar_beam.png';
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

  private step(dt: number) {
    if (this.dead || this.won) return;

    this.elapsed += dt;

    // Victory check
    if (this.elapsed >= VICTORY_SECONDS) {
      this.won = true;
      colorFlash.stop();
      audio.stopBgMusic();
      audio.playCombo(5);
      this.cb.onVictory(this.monstersKilled);
      return;
    }

    // Energy drain while playing
    if (this.energy > 0) {
      this.energy = Math.max(0, this.energy - this.cfg.drainPerSec * dt);
      this.cb.onEnergyChange(this.energy);
    }

    // Blazar red flash when energy empty
    this.blazarFlash = this.energy < 1
      ? (Math.sin(Date.now() / 200) > 0 ? 1 : 0)
      : 0;

    // Breathing bob
    this.bobPhase += dt * 0.9;

    // Super attack flash decay
    if (this.superFlash > 0) this.superFlash = Math.max(0, this.superFlash - dt * 1.8);

    // Super beam arc sweep: 0→1 = sweeping left→right, 1→2 = fading
    if (this.superBeam > 0) {
      this.superBeam = Math.min(2, this.superBeam + dt / 1.1);
      if (this.superBeam < 1) {
        const { startAngle, endAngle, handsX, handsY } = this._beamAngles();
        const currentAngle = startAngle + (endAngle - startAngle) * this.superBeam;
        this.monsters = this.monsters.filter(m => {
          if (m.progress < MIN_SHOOT_PROGRESS) return true;
          const mx  = this.laneX(m.lane);
          const my  = this.monsterY(m.progress);
          const ang = Math.atan2(my - handsY, mx - handsX);
          if (ang >= startAngle && ang <= currentAngle) {
            this.monstersKilled++;
            for (let i = 0; i < 16; i++) {
              const a = Math.random() * Math.PI * 2;
              const s = 70 + Math.random() * 130;
              this.particles.push({
                x: mx, y: my, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
                life: 1, size: 4 + Math.random() * 6,
                color: i % 2 === 0 ? '#00ffff' : '#ffffff',
              });
            }
            return false;
          }
          return true;
        });
      }
      if (this.superBeam >= 2) this.superBeam = 0;
    }

    // Monster spawn
    this.spawnTimer += dt;
    if (this.spawnTimer >= this.cfg.spawnInterval) {
      this.spawnTimer = 0;
      this.spawnMonster();
    }

    // Move monsters + decay hit flash
    for (const m of this.monsters) {
      m.progress += this.cfg.monsterSpeed * dt;
      if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt * 4);
    }

    // Handle monsters that reached Blazar
    const reached = this.monsters.filter(m => m.progress >= 1);
    this.monsters  = this.monsters.filter(m => m.progress < 1);
    for (const _ of reached) {
      if (this.energy < 1) {
        this.hp = Math.max(0, this.hp - HP_DAMAGE_PER_MONSTER);
        this.cb.onHpChange(this.hp);
        if (this.hp <= 0) { this.die(); return; }
      }
    }

    // Auto-shoot when energy available
    if (this.energy > 0) {
      this.shootTimer += dt;
      if (this.shootTimer >= SHOOT_INTERVAL) {
        this.shootTimer = 0;
        this.shoot();
      }
    } else {
      this.shootTimer = 0;
    }

    // Decay beams
    for (const b of this.beams) b.life = Math.max(0, b.life - dt * 3);
    this.beams = this.beams.filter(b => b.life > 0);

    // Move particles
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life = Math.max(0, p.life - dt * 1.4);
    }
    this.particles = this.particles.filter(p => p.life > 0);

    // Move floating texts upward and fade
    for (const ft of this.floatingTexts) {
      ft.y -= dt * 52;
      ft.life = Math.max(0, ft.life - dt * 0.75);
    }
    this.floatingTexts = this.floatingTexts.filter(ft => ft.life > 0);
  }

  private die() {
    this.dead = true;
    colorFlash.stop();
    audio.stopBgMusic();
    audio.playGameOver();
    this.cb.onGameOver(Math.floor(this.elapsed), this.monstersKilled);
  }

  // ── Drawing ─────────────────────────────────────────────────────────────────

  private draw() {
    const { ctx, W, H } = this;
    this.drawBackground(ctx, W, H);
    this.drawMonsters(ctx);
    this.drawBeams(ctx);
    this.drawSuperBeam(ctx);
    this.drawParticles(ctx);
    this.drawBlazar(ctx);
    this.drawFloatingTexts(ctx);
    this.drawLowEnergyWarning(ctx, W, H);
    if (this.superFlash > 0) {
      ctx.fillStyle = `rgba(200,255,255,${Math.min(1, this.superFlash) * 0.88})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Helper: compute the start/end sweep angles and hands position
  private _beamAngles() {
    const dw     = 55;
    const dh     = dw * ((this.blazarSprite?.height ?? 1595) / (this.blazarSprite?.width ?? 500));
    const handsX = this.blazarX;
    const handsY = this.blazarY + this.blazarBob - dh * 0.92;
    // Start: beam points toward upper-left corner
    // End:   beam points toward upper-right corner
    const startAngle = Math.atan2(0 - handsY, 0 - handsX);
    const endAngle   = Math.atan2(0 - handsY, this.W - handsX);
    return { startAngle, endAngle, handsX, handsY };
  }

  private drawSuperBeam(ctx: CanvasRenderingContext2D) {
    if (this.superBeam <= 0) return;
    const sweepT = Math.min(1, this.superBeam);               // 0→1 during arc sweep
    const fade   = this.superBeam > 1 ? 2 - this.superBeam : 1; // 1→0 during fade

    const { startAngle, endAngle, handsX, handsY } = this._beamAngles();
    const currentAngle = startAngle + (endAngle - startAngle) * sweepT;

    // Beam extends from hands to well past the screen edge
    const beamLen = Math.hypot(this.W, this.H) + 80;
    const tipX    = handsX + Math.cos(currentAngle) * beamLen;
    const tipY    = handsY + Math.sin(currentAngle) * beamLen;

    ctx.save();
    ctx.globalAlpha = fade;

    // ── Swept fan (translucent arc sector) ─────────────────────────────
    if (sweepT > 0.005) {
      ctx.save();
      ctx.globalAlpha = fade * 0.18;
      ctx.fillStyle   = '#00ddff';
      ctx.beginPath();
      ctx.moveTo(handsX, handsY);
      ctx.arc(handsX, handsY, beamLen, startAngle, currentAngle);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // ── Leading beam line (outer glow) ─────────────────────────────────
    ctx.strokeStyle = '#00eeff';
    ctx.lineWidth   = 22;
    ctx.shadowColor = '#00ffff';
    ctx.shadowBlur  = 55;
    ctx.lineCap     = 'round';
    ctx.beginPath(); ctx.moveTo(handsX, handsY); ctx.lineTo(tipX, tipY); ctx.stroke();

    // ── Bright white core ───────────────────────────────────────────────
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth   = 5;
    ctx.shadowBlur  = 18;
    ctx.beginPath(); ctx.moveTo(handsX, handsY); ctx.lineTo(tipX, tipY); ctx.stroke();

    // ── Beam sprite at leading tip ──────────────────────────────────────
    if (this.beamSprite && sweepT < 0.99) {
      const scale = 65 / this.beamSprite.width;
      const bw    = this.beamSprite.width  * scale;
      const bh    = this.beamSprite.height * scale;
      ctx.save();
      ctx.translate(tipX, tipY);
      // Rotate sprite so its base points back along the beam toward hands
      ctx.rotate(currentAngle + Math.PI / 2);
      ctx.globalAlpha = fade * 0.92;
      ctx.drawImage(this.beamSprite, -bw / 2, 0, bw, bh); // base at tip, extends back
      ctx.restore();
    }

    // ── Origin glow at hands ────────────────────────────────────────────
    const originR  = ctx.createRadialGradient(handsX, handsY, 0, handsX, handsY, 28);
    originR.addColorStop(0,   `rgba(255,255,255,${fade * 0.95})`);
    originR.addColorStop(0.4, `rgba(0,220,255,${fade * 0.7})`);
    originR.addColorStop(1,   'rgba(0,120,255,0)');
    ctx.fillStyle = originR;
    ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.arc(handsX, handsY, 28, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D) {
    for (const ft of this.floatingTexts) {
      ctx.save();
      ctx.globalAlpha    = ft.life;
      ctx.font           = `bold ${Math.round(32 + (1 - ft.life) * 16)}px sans-serif`;
      ctx.textAlign      = 'center';
      ctx.textBaseline   = 'middle';
      ctx.fillStyle      = `hsl(${(Date.now() / 5) % 360}, 100%, 72%)`;
      ctx.shadowColor    = '#ffffff';
      ctx.shadowBlur     = 24;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
    ctx.textAlign    = 'left';
    ctx.textBaseline = 'alphabetic';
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

  private drawMonsters(ctx: CanvasRenderingContext2D) {
    for (const m of this.monsters) {
      const x      = this.laneX(m.lane);
      const y      = this.monsterY(m.progress);
      const size   = this.monsterSize(m.progress);
      const sprite = this.monsterSprites[m.spriteIdx] ?? null;

      ctx.save();
      ctx.shadowColor = m.hitFlash > 0 ? '#ffffff' : '#ff3300';
      ctx.shadowBlur  = 18 + m.progress * 28;

      if (sprite) {
        const sw = size;
        const sh = sw * (sprite.height / sprite.width);
        const dx = x - sw / 2;
        const dy = y - sh / 2;

        if (m.hitFlash > 0) {
          // Draw sprite twice: normal + white overlay for flash
          ctx.globalAlpha = 0.85;
          ctx.drawImage(sprite, dx, dy, sw, sh);
          ctx.globalAlpha = m.hitFlash * 0.6;
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(dx, dy, sw, sh);
          ctx.globalCompositeOperation = 'source-over';
        } else {
          ctx.drawImage(sprite, dx, dy, sw, sh);
        }

        // HP bar below sprite
        if (m.maxHp > 1) {
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
          const barY = dy + sh + 3;
          ctx.fillStyle = '#333';
          ctx.fillRect(dx, barY, sw, 4);
          ctx.fillStyle = '#ff4400';
          ctx.fillRect(dx, barY, sw * (m.hp / m.maxHp), 4);
        }
      } else {
        // Fallback: colored box while sprite loads
        const half = size / 2;
        ctx.fillStyle = m.hitFlash > 0 ? '#ffffff' : '#882200';
        ctx.beginPath();
        ctx.roundRect(x - half, y - half, size, size, Math.max(3, size * 0.14));
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private shoot() {
    // Only target monsters that have moved down enough to be visible
    const eligible = this.monsters.filter(m => m.progress >= MIN_SHOOT_PROGRESS);
    const target = eligible.reduce<Monster | null>(
      (best, m) => (best === null || m.progress > best.progress) ? m : best,
      null,
    );
    if (!target) return;

    target.hp--;
    target.hitFlash = 1;

    // Beam fires from Blazar's raised hands, tracking the breathing bob
    const dw = 55;
    const dh = this.blazarSprite
      ? dw * (this.blazarSprite.height / this.blazarSprite.width)
      : dw * 3.2;
    const bx = this.blazarX;
    const by = this.blazarY + this.blazarBob - dh + 18; // top of sprite (hands)
    const tx = this.laneX(target.lane);
    const ty = this.monsterY(target.progress);

    this.beams.push({ x1: bx, y1: by, x2: tx, y2: ty, life: 1 });

    // Muzzle-flash particles burst toward monster
    const muzzleAngle = Math.atan2(ty - by, tx - bx);
    for (let i = 0; i < 10; i++) {
      const a = muzzleAngle + (Math.random() - 0.5) * 0.7;
      const spd = 70 + Math.random() * 110;
      this.particles.push({
        x: bx, y: by,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        life: 1, size: 2 + Math.random() * 3,
        color: i % 2 === 0 ? '#00ffee' : '#ffffff',
      });
    }

    if (target.hp <= 0) {
      this.monstersKilled++;
      for (let i = 0; i < 22; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 55 + Math.random() * 110;
        this.particles.push({
          x: tx, y: ty,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          size: 3 + Math.random() * 5,
          color: i % 2 === 0 ? '#ff6600' : '#ffcc00',
        });
      }
      this.monsters = this.monsters.filter(m => m.id !== target.id);
      audio.playPop(0);
    }
  }

  private spawnMonster() {
    const lane      = Math.floor(Math.random() * 3) as Lane;
    const spriteIdx = Math.floor(Math.random() * BlazerDefenseGame.MONSTER_FILES.length);
    this.monsters.push({
      id: this.monsterIdSeq++,
      lane,
      progress: 0,
      spriteIdx,
      hp: this.cfg.monsterHp,
      maxHp: this.cfg.monsterHp,
      hitFlash: 0,
    });
  }
  private drawBeams(ctx: CanvasRenderingContext2D) {
    for (const b of this.beams) {
      ctx.save();
      ctx.globalAlpha = b.life;

      // Outer glow beam
      ctx.strokeStyle = '#00ffee';
      ctx.lineWidth   = 3 + b.life * 5;
      ctx.shadowColor = '#00ffff';
      ctx.shadowBlur  = 20;
      ctx.lineCap     = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Inner white-hot core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth   = 1.5;
      ctx.shadowBlur  = 6;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Impact flash at the monster position (bright at start, fades)
      if (b.life > 0.55) {
        const t = (b.life - 0.55) / 0.45;
        ctx.globalAlpha = t * b.life;
        ctx.fillStyle   = '#00ffff';
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur  = 28;
        ctx.beginPath();
        ctx.arc(b.x2, b.y2, 10 * t, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle   = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Slow breathing bob: ±4 px at ~1.8 s period
  private get blazarBob(): number {
    return Math.sin(Date.now() / 1800) * 4;
  }

  private drawBlazar(ctx: CanvasRenderingContext2D) {
    const x   = this.blazarX;
    const bob = this.blazarBob;
    const y   = this.blazarY + bob; // feet float up/down slightly

    ctx.save();
    if (this.blazarSprite) {
      const dw = 55; // half of previous 110px
      const dh = dw * (this.blazarSprite.height / this.blazarSprite.width);
      const drawX = x - dw / 2;
      const drawY = y - dh; // feet anchored at y, arms point upward
      if (this.blazarFlash) {
        ctx.globalAlpha = 0.55;
        ctx.drawImage(this.blazarSprite, drawX, drawY, dw, dh);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(drawX, drawY, dw, dh);
      } else {
        ctx.drawImage(this.blazarSprite, drawX, drawY, dw, dh);
      }
    } else {
      ctx.fillStyle = this.blazarFlash ? '#ff4444' : '#4499ff';
      ctx.shadowColor = '#2266ff'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  private drawLowEnergyWarning(ctx: CanvasRenderingContext2D, W: number, H: number) {
    if (this.energy > 20) return;
    const pulse = 0.5 + Math.sin(Date.now() / 120) * 0.5;
    const alpha = ((20 - this.energy) / 20) * pulse * 0.45;
    const bw = 28;
    const edge = (
      x1: number, y1: number, x2: number, y2: number,
      rx: number, ry: number, rw: number, rh: number,
    ) => {
      const g = ctx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, `rgba(255,0,0,${alpha})`);
      g.addColorStop(1, 'rgba(255,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    edge(0,    0,    0,    bw,   0,      0,      W,  bw);  // top
    edge(0,    H,    0,    H-bw, 0,      H - bw, W,  bw);  // bottom
    edge(0,    0,    bw,   0,    0,      0,      bw, H);   // left
    edge(W,    0,    W-bw, 0,    W - bw, 0,      bw, H);   // right
  }

  // ── Public API for React ────────────────────────────────────────────────────

  rechargeEnergy(amount: number): void {
    this.energy = Math.min(100, this.energy + amount);
    this.cb.onEnergyChange(this.energy);
  }

  triggerSuperAttack(): void {
    const { handsX, handsY } = this._beamAngles();

    // Kill ALL monsters immediately — the sweep is purely visual
    this.monstersKilled += this.monsters.length;
    for (const m of this.monsters) {
      const mx = this.laneX(m.lane);
      const my = this.monsterY(m.progress);
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 70 + Math.random() * 150;
        this.particles.push({ x: mx, y: my, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
          life: 1, size: 4 + Math.random() * 7,
          color: i % 3 === 0 ? '#00ffff' : i % 3 === 1 ? '#ffffff' : '#ffff44' });
      }
    }
    this.monsters = [];

    this.energy = Math.min(100, this.energy + ENERGY_COMPLETION_BONUS);
    this.cb.onEnergyChange(this.energy);
    this.superFlash = 0.9;
    this.superBeam  = 0.001; // start visual sweep

    this.floatingTexts.push({ x: this.W / 2, y: this.H * 0.28, text: '⚡ 大招！', life: 1 });

    // Charge-up burst from hands
    for (let i = 0; i < 45; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 180;
      this.particles.push({ x: handsX, y: handsY, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
        life: 1, size: 3 + Math.random() * 7,
        color: i % 3 === 0 ? '#00ffff' : i % 3 === 1 ? '#ffffff' : '#aaffff' });
    }

    audio.playBlazarSuperAttack();
  }

  /** Immediately fire one beam shot (called on correct grid-number tap).
   *  Always produces a visible beam — hits nearest eligible monster if any,
   *  otherwise fires straight up toward the top of the screen. */
  fireOnce(): void {
    if (this.dead || this.won || this.energy < 1) return;
    this.shootTimer = 0;

    // Target any visible monster (no MIN_SHOOT_PROGRESS limit — user fired deliberately)
    const eligible = this.monsters.filter(m => m.progress > 0);
    const target = eligible.reduce<Monster | null>(
      (best, m) => (best === null || m.progress > best.progress) ? m : best,
      null,
    );

    const dw = 55;
    const dh = dw * ((this.blazarSprite?.height ?? 1595) / (this.blazarSprite?.width ?? 500));
    const bx = this.blazarX;
    const by = this.blazarY + this.blazarBob - dh + 18;

    if (target) {
      // Hit the monster
      target.hp--;
      target.hitFlash = 1;
      const tx = this.laneX(target.lane);
      const ty = this.monsterY(target.progress);
      this.beams.push({ x1: bx, y1: by, x2: tx, y2: ty, life: 1 });
      const muzzleAngle = Math.atan2(ty - by, tx - bx);
      for (let i = 0; i < 10; i++) {
        const a = muzzleAngle + (Math.random() - 0.5) * 0.7;
        const s = 70 + Math.random() * 110;
        this.particles.push({ x: bx, y: by, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
          life: 1, size: 2 + Math.random() * 3, color: i%2===0 ? '#00ffee' : '#ffffff' });
      }
      if (target.hp <= 0) {
        this.monstersKilled++;
        const mx = this.laneX(target.lane), my = this.monsterY(target.progress);
        for (let i = 0; i < 22; i++) {
          const a = Math.random() * Math.PI * 2, s = 55 + Math.random() * 110;
          this.particles.push({ x: mx, y: my, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
            life: 1, size: 3 + Math.random() * 5, color: i%2===0 ? '#ff6600' : '#ffcc00' });
        }
        this.monsters = this.monsters.filter(m => m.id !== target.id);
        audio.playPop(0);
      }
    } else {
      // No eligible monster — fire straight up toward screen top as visual feedback
      const tx = bx + (Math.random() - 0.5) * this.W * 0.5; // slight random spread
      const ty = this.H * 0.05;
      this.beams.push({ x1: bx, y1: by, x2: tx, y2: ty, life: 1 });
      for (let i = 0; i < 8; i++) {
        const a = Math.atan2(ty - by, tx - bx) + (Math.random() - 0.5) * 0.5;
        const s = 60 + Math.random() * 90;
        this.particles.push({ x: bx, y: by, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
          life: 1, size: 2 + Math.random() * 3, color: i%2===0 ? '#00ffee' : '#ffffff' });
      }
      audio.playPop(0);
    }
  }

  // ── Destroy ─────────────────────────────────────────────────────────────────

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this._onResize);
    colorFlash.stop();
    audio.stopBgMusic();
  }
}
