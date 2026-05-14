# 布莱泽防御战 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a dual-task vision-training game where Blazar auto-shoots monsters while the player taps number grids to recharge energy, surviving 10 minutes to win.

**Architecture:** Canvas (top 65% of screen) drives the battle scene via `requestAnimationFrame`; HTML DOM (bottom 35%) renders the number grid and HUD. `BlazerDefenseGame` exposes `rechargeEnergy()` and `triggerSuperAttack()` for React to call. React owns grid state and receives energy/HP via callbacks. Background flicker + color-flash reuses existing `color-flash.ts`.

**Tech Stack:** Next.js 15 App Router, React, TypeScript, Canvas 2D, Bun, `color-flash.ts`, `audio.ts`.

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `src/games/blazar-defense.ts` | Create | Game class, types, constants, helpers, `generateGrid` |
| `src/games/blazar-defense.test.ts` | Create | Unit tests for `generateGrid` |
| `app/games/blazar-defense/page.tsx` | Create | React page: canvas, HUD, number grid, overlays |
| `app/games/blazar-defense/page.module.css` | Create | All styles |
| `app/page.tsx` | Modify | Add game card to home page list |

---

## Task 1: Types, constants, settings helpers, and `generateGrid`

**Files:**
- Create: `src/games/blazar-defense.ts` (types + exports only, no class yet)
- Create: `src/games/blazar-defense.test.ts`

- [ ] **Step 1: Write the failing tests**

```typescript
// src/games/blazar-defense.test.ts
import { test, expect } from 'bun:test';
import { generateGrid } from './blazar-defense';

test('generateGrid(3) has 9 elements containing exactly 1–9', () => {
  const grid = generateGrid(3);
  expect(grid).toHaveLength(9);
  expect([...grid].sort((a, b) => a - b)).toEqual([1,2,3,4,5,6,7,8,9]);
});

test('generateGrid(4) has 16 elements containing exactly 1–16', () => {
  const grid = generateGrid(4);
  expect(grid).toHaveLength(16);
  expect([...grid].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 16 }, (_, i) => i + 1)
  );
});

test('generateGrid(5) has 25 elements containing exactly 1–25', () => {
  const grid = generateGrid(5);
  expect(grid).toHaveLength(25);
  expect([...grid].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 25 }, (_, i) => i + 1)
  );
});
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
bun test src/games/blazar-defense.test.ts
```
Expected: `Cannot find module './blazar-defense'`

- [ ] **Step 3: Write `src/games/blazar-defense.ts` (types + helpers only)**

```typescript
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
    if (raw) return JSON.parse(raw) as Record<Difficulty, number>;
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
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
bun test src/games/blazar-defense.test.ts
```
Expected: 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/games/blazar-defense.ts src/games/blazar-defense.test.ts
git commit -m "feat: add blazar-defense types, helpers, generateGrid + tests"
```

---

## Task 2: `BlazerDefenseGame` skeleton — constructor, init, loop, background, Blazar

**Files:**
- Modify: `src/games/blazar-defense.ts` (append the class)

- [ ] **Step 1: Append private interfaces and the class skeleton to `src/games/blazar-defense.ts`**

Add after the `generateGrid` export:

```typescript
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
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
bun run build 2>&1 | head -30
```
Expected: no errors about `blazar-defense.ts` (warnings about empty methods are fine).

- [ ] **Step 3: Commit**

```bash
git add src/games/blazar-defense.ts
git commit -m "feat: add BlazerDefenseGame skeleton with background and Blazar drawing"
```

---

## Task 3: Monster system

**Files:**
- Modify: `src/games/blazar-defense.ts`

- [ ] **Step 1: Replace `drawMonsters` stub with implementation**

```typescript
  private drawMonsters(ctx: CanvasRenderingContext2D) {
    for (const m of this.monsters) {
      const x    = this.laneX(m.lane);
      const y    = this.monsterY(m.progress);
      const size = this.monsterSize(m.progress);
      const half = size / 2;

      ctx.save();
      ctx.shadowColor = m.hitFlash > 0 ? '#ffffff' : '#ff2200';
      ctx.shadowBlur  = 15 + m.progress * 20;

      const grad = ctx.createLinearGradient(x - half, y - half, x - half, y + half);
      if (m.hitFlash > 0) {
        grad.addColorStop(0, `rgba(255,255,255,${m.hitFlash})`);
        grad.addColorStop(1, `rgba(210,210,210,${m.hitFlash * 0.8})`);
      } else {
        grad.addColorStop(0, '#aa0000');
        grad.addColorStop(1, '#440000');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x - half, y - half, size, size, Math.max(3, size * 0.14));
      ctx.fill();
      ctx.restore();

      // Emoji face
      ctx.font = `${Math.round(size * 0.68)}px sans-serif`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.emoji, x, y);
      ctx.textAlign    = 'left';
      ctx.textBaseline = 'alphabetic';

      // HP bar (only if monster has >1 max HP)
      if (m.maxHp > 1) {
        const bw = size, barY = y + half + 3;
        ctx.fillStyle = '#222';
        ctx.fillRect(x - bw / 2, barY, bw, 4);
        ctx.fillStyle = '#ff4400';
        ctx.fillRect(x - bw / 2, barY, bw * (m.hp / m.maxHp), 4);
      }
    }
  }
```

- [ ] **Step 2: Add `spawnMonster` private method**

```typescript
  private spawnMonster() {
    const lane  = Math.floor(Math.random() * 3) as Lane;
    const emoji = MONSTER_EMOJIS[Math.floor(Math.random() * MONSTER_EMOJIS.length)]!;
    this.monsters.push({
      id: this.monsterIdSeq++,
      lane,
      progress: 0,
      emoji,
      hp: this.cfg.monsterHp,
      maxHp: this.cfg.monsterHp,
      hitFlash: 0,
    });
  }
```

- [ ] **Step 3: Replace `step` stub with monster movement logic**

```typescript
  private step(dt: number) {
    if (this.dead || this.won) return;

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
      // If energy > 0, Blazar blocked the monster automatically (no damage)
    }
  }

  private die() {
    this.dead = true;
    colorFlash.stop();
    audio.stopBgMusic();
    audio.playGameOver();
    this.cb.onGameOver(Math.floor(this.elapsed), this.monstersKilled);
  }
```

- [ ] **Step 4: Commit**

```bash
git add src/games/blazar-defense.ts
git commit -m "feat: add monster spawn, movement, and damage system"
```

---

## Task 4: Shooting, beams, and particles

**Files:**
- Modify: `src/games/blazar-defense.ts`

- [ ] **Step 1: Replace `drawBeams` and `drawParticles` stubs**

```typescript
  private drawBeams(ctx: CanvasRenderingContext2D) {
    for (const b of this.beams) {
      const x = this.laneX(b.lane);
      ctx.save();
      ctx.globalAlpha = b.life;
      ctx.strokeStyle = '#00ffee';
      ctx.lineWidth   = 2 + b.life * 3;
      ctx.shadowColor = '#00ffff';
      ctx.shadowBlur  = 14;
      ctx.beginPath();
      ctx.moveTo(x, this.blazarY);
      ctx.lineTo(x, this.monsterY(b.targetProgress));
      ctx.stroke();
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
```

- [ ] **Step 2: Add `shoot` private method**

```typescript
  private shoot() {
    // Target the nearest monster (highest progress) across all lanes
    const target = this.monsters.reduce<Monster | null>(
      (best, m) => (best === null || m.progress > best.progress) ? m : best,
      null,
    );
    if (!target) return;

    target.hp--;
    target.hitFlash = 1;

    this.beams.push({ lane: target.lane, targetProgress: target.progress, life: 1 });

    if (target.hp <= 0) {
      this.monstersKilled++;
      const mx = this.laneX(target.lane);
      const my = this.monsterY(target.progress);
      for (let i = 0; i < 22; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 55 + Math.random() * 110;
        this.particles.push({
          x: mx, y: my,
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
```

- [ ] **Step 3: Extend `step` with energy drain, shooting, and particle/beam updates**

Replace the full `step` method:

```typescript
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

    // Super attack flash decay
    if (this.superFlash > 0) this.superFlash = Math.max(0, this.superFlash - dt * 2);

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
  }
```

- [ ] **Step 4: Commit**

```bash
git add src/games/blazar-defense.ts
git commit -m "feat: add shooting, beams, particles, energy drain, victory check"
```

---

## Task 5: Energy recharge, super attack, low-energy warning

**Files:**
- Modify: `src/games/blazar-defense.ts`

- [ ] **Step 1: Replace `rechargeEnergy` and `triggerSuperAttack` stubs**

```typescript
  rechargeEnergy(amount: number): void {
    this.energy = Math.min(100, this.energy + amount);
    this.cb.onEnergyChange(this.energy);
  }

  triggerSuperAttack(): void {
    this.monsters = []; // wipe all monsters
    this.energy = Math.min(100, this.energy + ENERGY_COMPLETION_BONUS);
    this.cb.onEnergyChange(this.energy);
    this.superFlash = 1.0;

    // Burst particles from screen centre
    const cx = this.W / 2, cy = this.H * 0.38;
    for (let i = 0; i < 80; i++) {
      const angle = (Math.PI * 2 * i) / 80;
      const speed = 90 + Math.random() * 200;
      this.particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        size: 4 + Math.random() * 6,
        color: i % 3 === 0 ? '#00ffff' : i % 3 === 1 ? '#ffffff' : '#88ffff',
      });
    }
    audio.playPop(1);
  }
```

- [ ] **Step 2: Replace `drawLowEnergyWarning` stub**

```typescript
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
    edge(0,    H-bw, 0,    H,    0,      H - bw, W,  bw);  // bottom
    edge(0,    0,    bw,   0,    0,      0,      bw, H);   // left
    edge(W-bw, 0,    W,    0,    W - bw, 0,      bw, H);   // right
  }
```

- [ ] **Step 3: Run existing tests to confirm nothing broke**

```bash
bun test src/games/blazar-defense.test.ts
```
Expected: 3 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/games/blazar-defense.ts
git commit -m "feat: add rechargeEnergy, triggerSuperAttack, low-energy warning"
```

---

## Task 6: React page shell — canvas, HUD, useEffect

**Files:**
- Create: `app/games/blazar-defense/page.tsx`

- [ ] **Step 1: Create `app/games/blazar-defense/page.tsx`**

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BlazerDefenseGame,
  DEFAULT_SETTINGS,
  DIFFICULTY_CONFIGS,
  ENERGY_PER_CLICK,
  VICTORY_SECONDS,
  generateGrid,
  loadSettings,
  saveSettings,
  loadBest,
  saveBest,
} from '@/src/games/blazar-defense';
import type { GameSettings, GameCallbacks, Difficulty } from '@/src/games/blazar-defense';
import { colorFlash } from '@/src/color-flash';
import { audio } from '@/src/audio';
import styles from './page.module.css';

function formatTime(s: number): string {
  const m = Math.floor(s / 60), sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default function BlazerDefensePage() {
  const router = useRouter();
  const canvasRef     = useRef<HTMLCanvasElement>(null);
  const gameRef       = useRef<BlazerDefenseGame | null>(null);
  const settingsRef   = useRef<GameSettings>(DEFAULT_SETTINGS);
  const gameActiveRef = useRef(false);
  const elapsedRef    = useRef(0);

  const [settings,     setSettings]     = useState<GameSettings>(DEFAULT_SETTINGS);
  const [energy,       setEnergy]       = useState(100);
  const [hp,           setHp]           = useState(100);
  const [elapsed,      setElapsed]      = useState(0);
  const [gameOver,     setGameOver]     = useState(false);
  const [victory,      setVictory]      = useState(false);
  const [finalSecs,    setFinalSecs]    = useState(0);
  const [finalKills,   setFinalKills]   = useState(0);
  const [bestTimes,    setBestTimes]    = useState<Record<Difficulty, number>>({ easy: 0, normal: 0, hard: 0 });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bgmMuted,     setBgmMuted]     = useState(false);
  const [sfxMuted,     setSfxMuted]     = useState(false);

  // Number grid state
  const [gridNumbers,    setGridNumbers]    = useState<number[]>([]);
  const [nextExpected,   setNextExpected]   = useState(1);
  const [clickedNumbers, setClickedNumbers] = useState<Set<number>>(new Set());
  const [wrongFlash,     setWrongFlash]     = useState<number | null>(null);

  const gridSize  = DIFFICULTY_CONFIGS[settings.difficulty].gridSize;
  const gridTotal = gridSize * gridSize;

  function resetGrid(diff: Difficulty = settings.difficulty) {
    const size = DIFFICULTY_CONFIGS[diff].gridSize;
    setGridNumbers(generateGrid(size));
    setNextExpected(1);
    setClickedNumbers(new Set());
    setWrongFlash(null);
  }

  function handleNumberClick(num: number) {
    if (!gameActiveRef.current || !gameRef.current) return;
    const total = DIFFICULTY_CONFIGS[settingsRef.current.difficulty].gridSize ** 2;

    if (num === nextExpected) {
      setClickedNumbers(prev => { const s = new Set(prev); s.add(num); return s; });
      gameRef.current.rechargeEnergy(ENERGY_PER_CLICK);
      if (num === total) {
        gameRef.current.triggerSuperAttack();
        setTimeout(() => resetGrid(settingsRef.current.difficulty), 300);
      } else {
        setNextExpected(num + 1);
      }
    } else {
      setWrongFlash(num);
      setTimeout(() => setWrongFlash(null), 400);
    }
  }

  function launchGame(s: GameSettings) {
    if (!canvasRef.current) return;
    gameRef.current?.destroy();
    gameRef.current = null;

    setEnergy(100); setHp(100);
    setGameOver(false); setVictory(false);
    elapsedRef.current = 0; setElapsed(0);
    gameActiveRef.current = true;

    const callbacks: GameCallbacks = {
      onEnergyChange: setEnergy,
      onHpChange:     setHp,
      onGameOver: (secs, kills) => {
        gameActiveRef.current = false;
        setFinalSecs(secs); setFinalKills(kills);
        setGameOver(true);
        saveBest(s.difficulty, secs);
        setBestTimes(loadBest());
      },
      onVictory: (kills) => {
        gameActiveRef.current = false;
        setFinalSecs(VICTORY_SECONDS); setFinalKills(kills);
        setVictory(true);
        saveBest(s.difficulty, VICTORY_SECONDS);
        setBestTimes(loadBest());
      },
    };

    gameRef.current = new BlazerDefenseGame(canvasRef.current, callbacks, s);
    audio.startBlazarBattleBgm();
    resetGrid(s.difficulty);
  }

  function handleRestart() {
    setSettingsOpen(false);
    launchGame(settingsRef.current);
  }

  function handleDifficultyChange(diff: Difficulty) {
    const next = { ...settingsRef.current, difficulty: diff };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }

  useEffect(() => {
    const saved = loadSettings();
    settingsRef.current = saved;
    setSettings(saved);
    setBestTimes(loadBest());
    audio.loadMutedState();
    setBgmMuted(audio.bgmMuted);
    setSfxMuted(audio.sfxMuted);
    launchGame(saved);

    const timer = setInterval(() => {
      if (!gameActiveRef.current) return;
      elapsedRef.current++;
      setElapsed(elapsedRef.current);
    }, 1000);

    return () => {
      clearInterval(timer);
      gameRef.current?.destroy();
      gameRef.current = null;
      colorFlash.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (settingsOpen) gameRef.current?.pause();
    else              gameRef.current?.resume();
  }, [settingsOpen]);

  const remaining = Math.max(0, VICTORY_SECONDS - elapsed);

  return (
    <div className={styles.screen}>
      {/* Battle canvas */}
      <canvas ref={canvasRef} className={styles.canvas} />

      {/* HUD overlay */}
      <div className={styles.hud}>
        <button
          className={styles.backBtn}
          onClick={() => { gameRef.current?.destroy(); router.push('/'); }}
        >
          ← 返回
        </button>

        <div className={styles.bars}>
          <div className={styles.barGroup}>
            <span className={styles.barLabel}>⚡</span>
            <div className={styles.barTrack}>
              <div
                className={`${styles.barFill} ${energy <= 20 ? styles.barFillLow : styles.barFillNormal}`}
                style={{ width: `${energy}%` }}
              />
            </div>
            <span className={styles.barValue}>{Math.round(energy)}%</span>
          </div>
          <div className={styles.barGroup}>
            <span className={styles.barLabel}>❤️</span>
            <div className={styles.barTrack}>
              <div className={styles.barFillHp} style={{ width: `${hp}%` }} />
            </div>
            <span className={styles.barValue}>{hp}%</span>
          </div>
        </div>

        <div className={styles.timer}>{formatTime(remaining)}</div>
        <button className={styles.settingsBtn} onClick={() => setSettingsOpen(true)}>⚙</button>
      </div>

      {/* Number grid — Task 7 */}
      <div className={styles.gridArea}>
        <div className={styles.gridLabel}>
          按顺序点击数字补充能量 — 完成整轮发出大招！
          {energy <= 20 && <span className={styles.lowAlert}> ⚠️ 能量告急！</span>}
        </div>
        <div
          className={styles.grid}
          style={{ gridTemplateColumns: `repeat(${gridSize}, 1fr)` }}
        >
          {gridNumbers.map(num => {
            const clicked = clickedNumbers.has(num);
            const isWrong = wrongFlash === num;
            const isNext  = num === nextExpected && !clicked;
            return (
              <button
                key={num}
                className={[
                  styles.cell,
                  clicked ? styles.cellClicked : '',
                  isWrong ? styles.cellWrong   : '',
                  isNext  ? styles.cellNext    : '',
                ].join(' ')}
                onClick={() => handleNumberClick(num)}
                disabled={clicked}
              >
                {clicked ? '✓' : num}
              </button>
            );
          })}
        </div>
      </div>

      {/* Settings panel — Task 8 */}
      {settingsOpen && (
        <>
          <div className={styles.backdrop} onClick={() => setSettingsOpen(false)} />
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <span>游戏设置</span>
              <button onClick={() => setSettingsOpen(false)}>✕</button>
            </div>
            <div className={styles.panelBody}>
              <label className={styles.panelLabel}>难度</label>
              <div className={styles.diffRow}>
                {(['easy', 'normal', 'hard'] as Difficulty[]).map(d => (
                  <button
                    key={d}
                    className={`${styles.diffBtn} ${settings.difficulty === d ? styles.diffBtnActive : ''}`}
                    onClick={() => handleDifficultyChange(d)}
                  >
                    {d === 'easy' ? '简单 3×3' : d === 'normal' ? '普通 4×4' : '困难 5×5'}
                    <span className={styles.bestTime}>最佳: {formatTime(bestTimes[d])}</span>
                  </button>
                ))}
              </div>
              <div className={styles.soundRow}>
                <span>背景音乐</span>
                <button onClick={() => { audio.setBgmMuted(!audio.bgmMuted); setBgmMuted(audio.bgmMuted); }}>
                  {bgmMuted ? '🔇 关' : '🎵 开'}
                </button>
              </div>
              <div className={styles.soundRow}>
                <span>音效</span>
                <button onClick={() => { audio.setSfxMuted(!audio.sfxMuted); setSfxMuted(audio.sfxMuted); }}>
                  {sfxMuted ? '🔇 关' : '🔊 开'}
                </button>
              </div>
              <button className={styles.restartBtn} onClick={handleRestart}>重新开始</button>
            </div>
          </div>
        </>
      )}

      {/* Game over overlay — Task 8 */}
      {gameOver && (
        <div className={styles.overlay}>
          <div className={styles.overlayBox}>
            <div className={styles.overlayTitle}>💀 撑不住了…</div>
            <div className={styles.overlaySub}>布莱泽防御战</div>
            <div className={styles.overlayStats}>
              <span>坚持了 {formatTime(finalSecs)}</span>
              <span>消灭怪兽 {finalKills} 只</span>
              <span>本难度最佳 {formatTime(bestTimes[settings.difficulty])}</span>
            </div>
            <div className={styles.overlayBtns}>
              <button className={styles.restartBtn} onClick={handleRestart}>再来一局</button>
              <button className={styles.menuBtn}
                onClick={() => { gameRef.current?.destroy(); router.push('/'); }}>
                返回菜单
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory overlay — Task 8 */}
      {victory && (
        <div className={styles.overlay}>
          <div className={styles.overlayBox}>
            <div className={styles.overlayTitle}>🏆 胜利！</div>
            <div className={styles.overlaySub}>坚持了完整的 10 分钟！</div>
            <div className={styles.overlayStats}>
              <span>消灭怪兽 {finalKills} 只</span>
              <span>本难度最佳 {formatTime(bestTimes[settings.difficulty])}</span>
            </div>
            <div className={styles.overlayBtns}>
              <button className={styles.restartBtn} onClick={handleRestart}>再来一局</button>
              <button className={styles.menuBtn}
                onClick={() => { gameRef.current?.destroy(); router.push('/'); }}>
                返回菜单
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add app/games/blazar-defense/page.tsx
git commit -m "feat: add BlazerDefense React page with canvas, HUD, grid, overlays"
```

---

## Task 7: CSS styles

**Files:**
- Create: `app/games/blazar-defense/page.module.css`

- [ ] **Step 1: Create `app/games/blazar-defense/page.module.css`**

```css
/* ── Layout ──────────────────────────────────────────────────────────── */

.screen {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  overflow: hidden;
  background: #000;
  position: relative;
  user-select: none;
  -webkit-user-select: none;
}

.canvas {
  flex: 0 0 65%;
  width: 100%;
  display: block;
}

/* ── HUD ─────────────────────────────────────────────────────────────── */

.hud {
  position: absolute;
  top: 0; left: 0; right: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(4px);
  z-index: 10;
}

.backBtn {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid #444;
  border-radius: 6px;
  color: #ccc;
  padding: 3px 9px;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.bars { display: flex; flex-direction: column; gap: 4px; flex: 1; }
.barGroup { display: flex; align-items: center; gap: 5px; }
.barLabel { font-size: 13px; width: 20px; }

.barTrack {
  flex: 1;
  height: 10px;
  background: #222;
  border-radius: 5px;
  overflow: hidden;
  border: 1px solid #444;
}

.barFill { height: 100%; border-radius: 5px; transition: width 0.15s linear; }
.barFillNormal { background: linear-gradient(90deg, #ff8800, #ffcc00); }
.barFillLow    { background: linear-gradient(90deg, #ff2200, #ff5500); animation: blink 0.4s infinite alternate; }
.barFillHp     { height: 100%; border-radius: 5px; background: linear-gradient(90deg, #cc0000, #ff6666); transition: width 0.2s linear; }

@keyframes blink { from { opacity: 1; } to { opacity: 0.35; } }

.barValue { font-size: 11px; color: #aaa; width: 30px; text-align: right; }

.timer {
  font-family: monospace;
  font-size: 15px;
  font-weight: bold;
  color: #fff;
  white-space: nowrap;
  letter-spacing: 1px;
}

.settingsBtn {
  background: transparent;
  border: 1px solid #555;
  border-radius: 6px;
  color: #ccc;
  font-size: 16px;
  padding: 2px 7px;
  cursor: pointer;
}

/* ── Grid area ───────────────────────────────────────────────────────── */

.gridArea {
  flex: 1;
  background: #060e06;
  border-top: 2px solid #1c4a1c;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 6px 10px;
  gap: 6px;
  min-height: 0;
}

.gridLabel {
  font-size: 11px;
  color: #4d9;
  text-align: center;
  flex-shrink: 0;
}

.lowAlert {
  color: #ff4444;
  font-weight: bold;
  animation: blink 0.35s infinite alternate;
}

.grid {
  display: grid;
  gap: 5px;
}

.cell {
  width: 48px;
  height: 48px;
  background: #111e11;
  border: 2px solid #2d8c3a;
  border-radius: 7px;
  font-size: 16px;
  font-weight: bold;
  color: #5db86a;
  cursor: pointer;
  transition: transform 0.08s;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.cell:active:not(:disabled) { transform: scale(0.88); }

.cellNext {
  border-color: #00ff88;
  color: #00ff88;
  box-shadow: 0 0 8px rgba(0, 255, 136, 0.5);
}

.cellClicked {
  background: #0d2a0d;
  border-color: #1c5c22;
  color: #2c7c35;
  cursor: default;
  font-size: 13px;
}

.cellWrong {
  background: #2a0808;
  border-color: #cc2200;
  color: #cc2200;
  animation: shake 0.3s ease;
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  25%       { transform: translateX(-5px); }
  75%       { transform: translateX(5px); }
}

/* ── Settings panel ──────────────────────────────────────────────────── */

.backdrop {
  position: absolute; inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 20;
}

.panel {
  position: absolute;
  top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  background: #0d0d1a;
  border: 2px solid #6633cc;
  border-radius: 14px;
  padding: 20px 24px;
  z-index: 30;
  min-width: 280px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panelHeader {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 16px;
  font-weight: bold;
  color: #fff;
}

.panelHeader button { background: none; border: none; color: #888; font-size: 18px; cursor: pointer; }

.panelBody { display: flex; flex-direction: column; gap: 12px; }
.panelLabel { font-size: 13px; color: #888; }

.diffRow { display: flex; gap: 8px; }

.diffBtn {
  flex: 1;
  padding: 8px 4px;
  background: #181828;
  border: 1px solid #444;
  border-radius: 8px;
  color: #aaa;
  font-size: 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}

.diffBtnActive { border-color: #8844ff; color: #fff; background: #1a0e33; }

.bestTime { font-size: 10px; color: #666; }

.soundRow {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: #aaa;
}

.soundRow button {
  background: #181828;
  border: 1px solid #444;
  border-radius: 6px;
  color: #ccc;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}

/* ── Overlays ─────────────────────────────────────────────────────────── */

.overlay {
  position: absolute; inset: 0;
  background: rgba(0, 0, 0, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 40;
}

.overlayBox {
  background: #0d0d1a;
  border: 2px solid #8844ff;
  border-radius: 16px;
  padding: 28px 36px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 260px;
}

.overlayTitle { font-size: 26px; font-weight: bold; color: #fff; }
.overlaySub   { font-size: 13px; color: #888; }

.overlayStats {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #aaa;
  font-size: 14px;
}

.overlayBtns { display: flex; gap: 12px; justify-content: center; margin-top: 4px; }

.restartBtn {
  background: #7733cc;
  border: none;
  border-radius: 8px;
  color: #fff;
  padding: 10px 20px;
  font-size: 14px;
  cursor: pointer;
}

.menuBtn {
  background: transparent;
  border: 1px solid #555;
  border-radius: 8px;
  color: #aaa;
  padding: 10px 20px;
  font-size: 14px;
  cursor: pointer;
}
```

- [ ] **Step 2: Commit**

```bash
git add app/games/blazar-defense/page.module.css
git commit -m "feat: add BlazerDefense CSS styles"
```

---

## Task 8: Add game to home page

**Files:**
- Modify: `app/page.tsx`

- [ ] **Step 1: Add entry to `GAMES` array in `app/page.tsx`**

In `app/page.tsx`, in the `GAMES` array after the `flappy-blazar` entry, add:

```typescript
  {
    id: 'blazar-defense',
    title: '布莱泽防御战',
    description: '发射光波消灭怪兽！点击数字格补充能量，坚持10分钟胜利',
    img: '/assets/blazar_ultraman.png',
    href: '/games/blazar-defense',
  },
```

- [ ] **Step 2: Start dev server and verify the game card appears**

```bash
bun run dev
```

Open `http://localhost:3000` — confirm "布莱泽防御战" card appears with the Blazar image.
Click it — confirm it navigates to `/games/blazar-defense` and the game loads.

- [ ] **Step 3: Smoke test the game**

Play through the following:
- ✓ Battle canvas renders (black/white flicker background)
- ✓ Blazar image appears at the bottom
- ✓ Monsters spawn from top and grow as they approach
- ✓ Cyan beams fire automatically at monsters
- ✓ Number grid renders in the bottom area
- ✓ Tapping numbers in order highlights them and energy bar increases
- ✓ Wrong tap causes red flash on that cell
- ✓ Completing 1–9 triggers white flash + monsters clear
- ✓ Energy bar drains over time; at 0% Blazar flashes red
- ✓ Monsters reaching Blazar with 0 energy deduct HP
- ✓ HP → 0 shows game-over overlay
- ✓ "再来一局" restarts correctly
- ✓ Settings panel opens with ⚙, difficulty and mute work
- ✓ ← 返回 goes back to home

- [ ] **Step 4: Commit**

```bash
git add app/page.tsx
git commit -m "feat: add blazar-defense to home page game list"
```

---

## Done

All tasks complete. The game is live at `/games/blazar-defense`.
