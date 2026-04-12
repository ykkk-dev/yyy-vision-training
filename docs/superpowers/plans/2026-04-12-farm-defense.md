# Farm Defense 保卫农场 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a children's tower-defense-style canvas game where players click wolves to kill them and click fences to repair them, protecting chickens from being stolen.

**Architecture:** Pure Canvas game engine in `src/games/farm-defense.ts` (class-based, mirrors bubble-pop.ts pattern), wrapped by a Next.js React page at `app/games/farm-defense/page.tsx`. Images loaded from `public/assets/farm-defense/`. Fallback canvas drawing if images fail to load.

**Tech Stack:** Next.js 14, TypeScript, Canvas 2D API, Web Audio API (via existing `src/audio.ts`), `src/color-flash.ts` for bg flashes.

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `public/assets/farm-defense/chicken.png` | Create | Chicken sprite image |
| `public/assets/farm-defense/wolf.png` | Create | Wolf sprite image |
| `src/games/farm-defense.ts` | Create | Full game engine (settings, types, FarmDefenseGame class) |
| `app/games/farm-defense/page.tsx` | Create | React page: UI overlays, settings panel, game-over screen |
| `app/games/farm-defense/page.module.css` | Create | Styles (reuse bubble-pop patterns) |
| `app/page.tsx` | Modify | Add farm-defense card to game list |

---

## Task 1: Directory setup and homepage card

**Files:**
- Modify: `app/page.tsx`
- Create dirs: `public/assets/farm-defense/`, `app/games/farm-defense/`

- [ ] **Step 1: Create directories**

```bash
mkdir -p public/assets/farm-defense
mkdir -p app/games/farm-defense
```

- [ ] **Step 2: Add game card to homepage**

Edit `app/page.tsx` — replace the `GAMES` array:

```typescript
const GAMES = [
  {
    id: 'bubble-pop',
    title: '泡泡消消乐',
    description: '在黑白条纹背景中，点击上升的绿色泡泡',
    icon: '🫧',
    href: '/games/bubble-pop',
  },
  {
    id: 'farm-defense',
    title: '保卫农场',
    description: '保护小鸡！点击狼来击杀它们，点击栅栏来修复',
    icon: '🐔',
    href: '/games/farm-defense',
  },
];
```

- [ ] **Step 3: Verify homepage renders both cards**

Run `bun run dev` and open `http://localhost:3000` — two cards should appear.

- [ ] **Step 4: Commit**

```bash
git add app/page.tsx
git commit -m "feat: add farm-defense game card to homepage"
```

---

## Task 2: Download sprite assets

**Files:**
- Create: `public/assets/farm-defense/chicken.png`
- Create: `public/assets/farm-defense/wolf.png`

- [ ] **Step 1: Download chicken sprite**

Try downloading a free CC0 chicken sprite. If the URL fails, skip — the game has a built-in fallback drawing.

```bash
curl -L "https://opengameart.org/sites/default/files/chicken.png" \
  -o public/assets/farm-defense/chicken.png 2>/dev/null || \
curl -L "https://kenney.nl/content/2/58/1_kenny_animal-pack.zip" \
  -o /tmp/animals.zip 2>/dev/null
```

If both fail, the game will use its built-in fallback canvas drawing (cute cartoon chicken drawn with paths). Proceed regardless.

- [ ] **Step 2: Download wolf sprite**

```bash
curl -L "https://bevouliin.com/wp-content/uploads/2019/04/wolf.png" \
  -o public/assets/farm-defense/wolf.png 2>/dev/null || true
```

If download fails, built-in wolf fallback drawing will be used. Proceed regardless.

- [ ] **Step 3: Commit whatever was downloaded**

```bash
git add public/assets/farm-defense/ 2>/dev/null || true
git commit -m "feat: add farm-defense sprite assets" --allow-empty
```

---

## Task 3: Game engine — Settings, types, and interfaces

**Files:**
- Create: `src/games/farm-defense.ts`

- [ ] **Step 1: Create `src/games/farm-defense.ts` with settings and types**

```typescript
import { colorFlash } from '../color-flash';

// ── Settings ──────────────────────────────────────────────────────────────────

export interface GameSettings {
  chickenCount: number;    // initial number of chickens
  maxWolves: number;       // max simultaneous wolves on screen
  wolfSpeed: number;       // px/s
  fenceMaxHp: number;      // hits to break a fence
  bgSwitchMinutes: number; // minutes between background color flash
}

export const DEFAULT_SETTINGS: GameSettings = {
  chickenCount: 10,
  maxWolves: 3,
  wolfSpeed: 80,
  fenceMaxHp: 5,
  bgSwitchMinutes: 5,
};

const SETTINGS_KEY = 'vt-farm-defense-settings';
const TOTAL_SECONDS_KEY = 'vt-farm-defense-total-seconds';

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

// ── Entity types ──────────────────────────────────────────────────────────────

export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onChickenChange: (count: number) => void;
  onKillsChange: (kills: number) => void;
  onGameOver: (score: number, kills: number) => void;
  onWolfKilled?: () => void;
  onChickenStolen?: () => void;
  onFenceBroken?: () => void;
}

export type FenceSide = 'top' | 'bottom' | 'left' | 'right';
export type WolfState = 'approaching' | 'attacking' | 'entering' | 'stealing' | 'leaving';

interface Fence {
  side: FenceSide;
  hp: number;
  maxHp: number;
  broken: boolean;
  hitFlash: number;  // frames remaining for red-flash on wolf hit
  healFlash: number; // frames remaining for green-flash on player repair
}

interface Wolf {
  id: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetFence: FenceSide;
  state: WolfState;
  attackTimer: number;          // ms accumulated since last fence attack
  targetChicken: Chicken | null;
  flipX: boolean;               // mirror sprite for leftward movement
}

interface Chicken {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobble: number; // phase for bobbing animation
}

interface Explosion {
  x: number;
  y: number;
  progress: number; // 0 → 1
}
```

- [ ] **Step 2: Verify the file has no TypeScript errors**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors (empty output or only pre-existing warnings).

---

## Task 4: Game engine — FarmDefenseGame class skeleton and layout helpers

**Files:**
- Modify: `src/games/farm-defense.ts` (append after Task 3 content)

- [ ] **Step 1: Add layout constants and class declaration**

Append to `src/games/farm-defense.ts`:

```typescript
// ── Layout constants ──────────────────────────────────────────────────────────

const FENCE_ZONE = 80;       // distance from canvas edge to fence centre
const FENCE_HALF = 20;       // fence is 40 px thick
const ATTACK_INTERVAL = 800; // ms between wolf attacks on fence
const CHICKEN_SPEED = 30;    // px/s wandering speed
const CHICKEN_SIZE = 48;     // draw size in px
const WOLF_SIZE = 64;        // draw size in px

// ── FarmDefenseGame ───────────────────────────────────────────────────────────

export class FarmDefenseGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: GameCallbacks;
  settings: GameSettings;

  private fences!: Fence[];
  private wolves: Wolf[] = [];
  private chickens: Chicken[] = [];
  private explosions: Explosion[] = [];

  private nextId = 0;
  private score = 0;
  private kills = 0;
  private running = false;
  private animFrame = 0;
  private lastTime = 0;

  private chickenImg: HTMLImageElement | null = null;
  private wolfImg: HTMLImageElement | null = null;

  private stripeOffset = 0;
  private readonly stripeWidth = 40;
  private readonly stripeSpeed = 0.7;

  private spawnTimer = 0;
  private readonly spawnInterval = 3000; // ms

  private resizeHandler: () => void;
  private clickHandler: (e: MouseEvent) => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: GameCallbacks,
    settings: GameSettings = DEFAULT_SETTINGS,
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.settings = { ...settings };

    this.resizeHandler = () => this.resize();
    this.clickHandler = (e: MouseEvent) => this.handleClick(e);

    this.resize();
    window.addEventListener('resize', this.resizeHandler);
    canvas.addEventListener('click', this.clickHandler);
    this.loadImages();
  }

  private loadImages() {
    const load = (src: string, assign: (img: HTMLImageElement) => void) => {
      const img = new Image();
      img.onload = () => assign(img);
      img.src = src;
    };
    load('/assets/farm-defense/chicken.png', img => { this.chickenImg = img; });
    load('/assets/farm-defense/wolf.png', img => { this.wolfImg = img; });
  }

  private resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  private get W() { return this.canvas.width; }
  private get H() { return this.canvas.height; }

  private get farmRect() {
    return {
      x: FENCE_ZONE + FENCE_HALF,
      y: FENCE_ZONE + FENCE_HALF,
      w: this.W - 2 * (FENCE_ZONE + FENCE_HALF),
      h: this.H - 2 * (FENCE_ZONE + FENCE_HALF),
    };
  }

  private fenceRect(side: FenceSide) {
    const { W, H } = this;
    switch (side) {
      case 'top':    return { x: FENCE_ZONE, y: FENCE_ZONE - FENCE_HALF, w: W - 2 * FENCE_ZONE, h: FENCE_HALF * 2 };
      case 'bottom': return { x: FENCE_ZONE, y: H - FENCE_ZONE - FENCE_HALF, w: W - 2 * FENCE_ZONE, h: FENCE_HALF * 2 };
      case 'left':   return { x: FENCE_ZONE - FENCE_HALF, y: FENCE_ZONE, w: FENCE_HALF * 2, h: H - 2 * FENCE_ZONE };
      case 'right':  return { x: W - FENCE_ZONE - FENCE_HALF, y: FENCE_ZONE, w: FENCE_HALF * 2, h: H - 2 * FENCE_ZONE };
    }
  }

  // Fence centre point (where wolf stops to attack)
  private fenceApproachPt(side: FenceSide, spawnX: number, spawnY: number) {
    switch (side) {
      case 'top':    return { x: spawnX, y: FENCE_ZONE };
      case 'bottom': return { x: spawnX, y: this.H - FENCE_ZONE };
      case 'left':   return { x: FENCE_ZONE, y: spawnY };
      case 'right':  return { x: this.W - FENCE_ZONE, y: spawnY };
    }
  }

  // Just inside the farm (past the fence, wolf transitions here after breaking in)
  private fenceEntryPt(side: FenceSide, wx: number, wy: number) {
    const pad = FENCE_HALF + 30;
    switch (side) {
      case 'top':    return { x: wx, y: FENCE_ZONE + pad };
      case 'bottom': return { x: wx, y: this.H - FENCE_ZONE - pad };
      case 'left':   return { x: FENCE_ZONE + pad, y: wy };
      case 'right':  return { x: this.W - FENCE_ZONE - pad, y: wy };
    }
  }

  // Off-screen exit point for a leaving wolf
  private fenceExitPt(side: FenceSide, wx: number, wy: number) {
    switch (side) {
      case 'top':    return { x: wx, y: -80 };
      case 'bottom': return { x: wx, y: this.H + 80 };
      case 'left':   return { x: -80, y: wy };
      case 'right':  return { x: this.W + 80, y: wy };
    }
  }

  private randomSpawnPt(side: FenceSide) {
    const { W, H } = this;
    switch (side) {
      case 'top':    return { x: FENCE_ZONE + Math.random() * (W - 2 * FENCE_ZONE), y: -70 };
      case 'bottom': return { x: FENCE_ZONE + Math.random() * (W - 2 * FENCE_ZONE), y: H + 70 };
      case 'left':   return { x: -70, y: FENCE_ZONE + Math.random() * (H - 2 * FENCE_ZONE) };
      case 'right':  return { x: W + 70, y: FENCE_ZONE + Math.random() * (H - 2 * FENCE_ZONE) };
    }
  }

  private makeFence(side: FenceSide): Fence {
    return { side, hp: this.settings.fenceMaxHp, maxHp: this.settings.fenceMaxHp, broken: false, hitFlash: 0, healFlash: 0 };
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.resizeHandler);
    this.canvas.removeEventListener('click', this.clickHandler);
  }
}
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no new errors.

---

## Task 5: Game engine — start/stop/loop, chickens, spawning

**Files:**
- Modify: `src/games/farm-defense.ts` (add methods inside the class, before the closing `}`)

- [ ] **Step 1: Add `start`, `stop`, `addScore`, `initChickens`, `loop`, `update`, `updateFences`, `updateChickens`, `spawnWolf`**

Add these methods inside `FarmDefenseGame`, before the final `}`:

```typescript
  start() {
    this.wolves = [];
    this.chickens = [];
    this.explosions = [];
    this.score = 0;
    this.kills = 0;
    this.spawnTimer = 0;
    this.running = true;
    this.lastTime = 0;
    this.fences = (['top', 'bottom', 'left', 'right'] as FenceSide[]).map(s => this.makeFence(s));

    this.initChickens();
    this.callbacks.onScoreChange(0);
    this.callbacks.onChickenChange(this.chickens.length);
    this.callbacks.onKillsChange(0);

    this.animFrame = requestAnimationFrame(t => this.loop(t));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animFrame);
  }

  /** Called by React page timer to award survival score */
  addScore(points: number) {
    this.score += points;
    this.callbacks.onScoreChange(this.score);
  }

  private initChickens() {
    const fr = this.farmRect;
    for (let i = 0; i < this.settings.chickenCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      this.chickens.push({
        id: this.nextId++,
        x: fr.x + 40 + Math.random() * (fr.w - 80),
        y: fr.y + 40 + Math.random() * (fr.h - 80),
        vx: Math.cos(angle) * CHICKEN_SPEED,
        vy: Math.sin(angle) * CHICKEN_SPEED,
        wobble: Math.random() * Math.PI * 2,
      });
    }
  }

  private loop(time: number) {
    if (!this.running) return;
    const dt = this.lastTime ? Math.min(time - this.lastTime, 50) : 16;
    this.lastTime = time;
    this.update(dt);
    this.render();
    this.animFrame = requestAnimationFrame(t => this.loop(t));
  }

  private update(dt: number) {
    this.stripeOffset = (this.stripeOffset + this.stripeSpeed) % (this.stripeWidth * 2);

    this.spawnTimer += dt;
    if (this.spawnTimer >= this.spawnInterval && this.wolves.length < this.settings.maxWolves) {
      this.spawnTimer = 0;
      this.spawnWolf();
    }

    this.updateFences();
    this.updateChickens(dt);
    this.updateWolves(dt);
    this.updateExplosions();
  }

  private updateFences() {
    for (const f of this.fences) {
      if (f.hitFlash > 0) f.hitFlash--;
      if (f.healFlash > 0) f.healFlash--;
    }
  }

  private updateChickens(dt: number) {
    const fr = this.farmRect;
    for (const c of this.chickens) {
      c.wobble += dt * 0.003;
      c.x += c.vx * dt / 1000;
      c.y += c.vy * dt / 1000;
      // Bounce off farm inner boundaries
      if (c.x < fr.x + CHICKEN_SIZE / 2)         { c.x = fr.x + CHICKEN_SIZE / 2; c.vx = Math.abs(c.vx); }
      if (c.x > fr.x + fr.w - CHICKEN_SIZE / 2)  { c.x = fr.x + fr.w - CHICKEN_SIZE / 2; c.vx = -Math.abs(c.vx); }
      if (c.y < fr.y + CHICKEN_SIZE / 2)         { c.y = fr.y + CHICKEN_SIZE / 2; c.vy = Math.abs(c.vy); }
      if (c.y > fr.y + fr.h - CHICKEN_SIZE / 2)  { c.y = fr.y + fr.h - CHICKEN_SIZE / 2; c.vy = -Math.abs(c.vy); }
    }
  }

  private spawnWolf() {
    const sides: FenceSide[] = ['top', 'bottom', 'left', 'right'];
    const side = sides[Math.floor(Math.random() * 4)];
    const spawn = this.randomSpawnPt(side);
    const approach = this.fenceApproachPt(side, spawn.x, spawn.y);
    this.wolves.push({
      id: this.nextId++,
      x: spawn.x,
      y: spawn.y,
      targetX: approach.x,
      targetY: approach.y,
      targetFence: side,
      state: 'approaching',
      attackTimer: 0,
      targetChicken: null,
      flipX: side === 'right',
    });
  }

  private updateExplosions() {
    for (const e of this.explosions) e.progress += 0.06;
    this.explosions = this.explosions.filter(e => e.progress < 1);
  }
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

---

## Task 6: Game engine — Wolf state machine

**Files:**
- Modify: `src/games/farm-defense.ts` (add `updateWolves` method inside the class)

- [ ] **Step 1: Add `updateWolves` method**

Add inside `FarmDefenseGame`, after `spawnWolf`:

```typescript
  private updateWolves(dt: number) {
    const speed = this.settings.wolfSpeed;
    const toRemove = new Set<number>();

    for (const w of this.wolves) {
      switch (w.state) {

        case 'approaching': {
          const dx = w.targetX - w.x;
          const dy = w.targetY - w.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 3) {
            const fence = this.fences.find(f => f.side === w.targetFence)!;
            if (fence.broken) {
              const ep = this.fenceEntryPt(w.targetFence, w.x, w.y);
              w.targetX = ep.x; w.targetY = ep.y;
              w.state = 'entering';
            } else {
              w.state = 'attacking';
              w.attackTimer = 0;
            }
          } else {
            w.x += (dx / dist) * speed * dt / 1000;
            w.y += (dy / dist) * speed * dt / 1000;
            w.flipX = dx < 0;
          }
          break;
        }

        case 'attacking': {
          const fence = this.fences.find(f => f.side === w.targetFence)!;
          w.attackTimer += dt;
          if (w.attackTimer >= ATTACK_INTERVAL) {
            w.attackTimer -= ATTACK_INTERVAL;
            fence.hp = Math.max(0, fence.hp - 1);
            fence.hitFlash = 8;
            if (fence.hp <= 0 && !fence.broken) {
              fence.broken = true;
              this.callbacks.onFenceBroken?.();
            }
          }
          if (fence.broken) {
            const ep = this.fenceEntryPt(w.targetFence, w.x, w.y);
            w.targetX = ep.x; w.targetY = ep.y;
            w.state = 'entering';
          }
          break;
        }

        case 'entering': {
          const dx = w.targetX - w.x;
          const dy = w.targetY - w.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 3) {
            // Find nearest alive chicken
            let nearest: Chicken | null = null;
            let nearestDist = Infinity;
            for (const c of this.chickens) {
              const d = Math.hypot(c.x - w.x, c.y - w.y);
              if (d < nearestDist) { nearestDist = d; nearest = c; }
            }
            if (nearest) {
              w.targetChicken = nearest;
              w.state = 'stealing';
            } else {
              const xp = this.fenceExitPt(w.targetFence, w.x, w.y);
              w.targetX = xp.x; w.targetY = xp.y;
              w.state = 'leaving';
            }
          } else {
            w.x += (dx / dist) * speed * dt / 1000;
            w.y += (dy / dist) * speed * dt / 1000;
            w.flipX = dx < 0;
          }
          break;
        }

        case 'stealing': {
          const tc = w.targetChicken;
          if (!tc || !this.chickens.includes(tc)) {
            // Pick another chicken if available
            w.targetChicken = this.chickens[0] ?? null;
            if (!w.targetChicken) {
              const xp = this.fenceExitPt(w.targetFence, w.x, w.y);
              w.targetX = xp.x; w.targetY = xp.y;
              w.state = 'leaving';
            }
            break;
          }
          const dx = tc.x - w.x;
          const dy = tc.y - w.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 22) {
            // Steal the chicken
            this.chickens = this.chickens.filter(c => c !== tc);
            this.callbacks.onChickenChange(this.chickens.length);
            this.callbacks.onChickenStolen?.();
            if (this.chickens.length === 0) {
              this.stop();
              this.callbacks.onGameOver(this.score, this.kills);
              return; // exit update entirely — game over
            }
            const xp = this.fenceExitPt(w.targetFence, w.x, w.y);
            w.targetX = xp.x; w.targetY = xp.y;
            w.state = 'leaving';
          } else {
            w.x += (dx / dist) * speed * dt / 1000;
            w.y += (dy / dist) * speed * dt / 1000;
            w.flipX = dx < 0;
          }
          break;
        }

        case 'leaving': {
          const dx = w.targetX - w.x;
          const dy = w.targetY - w.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 3 || w.x < -120 || w.x > this.W + 120 || w.y < -120 || w.y > this.H + 120) {
            toRemove.add(w.id);
          } else {
            w.x += (dx / dist) * speed * dt / 1000;
            w.y += (dy / dist) * speed * dt / 1000;
            w.flipX = dx < 0;
          }
          break;
        }
      }
    }

    this.wolves = this.wolves.filter(w => !toRemove.has(w.id));
  }
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

---

## Task 7: Game engine — Click handling

**Files:**
- Modify: `src/games/farm-defense.ts` (add `handleClick` method inside the class)

- [ ] **Step 1: Add `handleClick` method**

Add inside `FarmDefenseGame`, after `updateWolves`:

```typescript
  private handleClick(e: MouseEvent) {
    if (!this.running) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Check wolves first (kill on click)
    for (const w of this.wolves) {
      if (Math.hypot(mx - w.x, my - w.y) < WOLF_SIZE * 0.8) {
        this.wolves = this.wolves.filter(wolf => wolf !== w);
        this.kills++;
        this.score += 10;
        this.callbacks.onKillsChange(this.kills);
        this.callbacks.onScoreChange(this.score);
        this.callbacks.onWolfKilled?.();
        this.explosions.push({ x: w.x, y: w.y, progress: 0 });
        return;
      }
    }

    // Check fence clicks (repair on click)
    for (const fence of this.fences) {
      const fr = this.fenceRect(fence.side);
      const pad = 16; // expand click zone slightly
      if (
        mx >= fr.x - pad && mx <= fr.x + fr.w + pad &&
        my >= fr.y - pad && my <= fr.y + fr.h + pad
      ) {
        if (fence.hp < fence.maxHp) {
          fence.hp = Math.min(fence.hp + 1, fence.maxHp);
          if (fence.hp > 0) fence.broken = false;
          fence.healFlash = 12;
        }
        return;
      }
    }
  }
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

---

## Task 8: Game engine — Draw methods (background, farm, fences)

**Files:**
- Modify: `src/games/farm-defense.ts` (add draw methods inside the class)

- [ ] **Step 1: Add `render`, `drawBackground`, `drawFarm`, `drawFences`**

Add inside `FarmDefenseGame`, after `handleClick`:

```typescript
  private render() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.drawBackground();
    this.drawFarm();
    this.drawFences();
    this.drawChickens();
    this.drawWolves();
    this.drawExplosions();
  }

  private drawBackground() {
    const { ctx, canvas } = this;
    const flashColor = colorFlash.getColor();

    if (flashColor) {
      const [r, g, b] = flashColor;
      ctx.fillStyle = `rgb(${Math.round(r * 0.2)},${Math.round(g * 0.2)},${Math.round(b * 0.2)})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
    } else {
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#2a2a2a';
    }

    const totalW = this.stripeWidth * 2;
    const start = -totalW + (this.stripeOffset % totalW);
    for (let x = start; x < canvas.width + totalW; x += totalW) {
      ctx.fillRect(x, 0, this.stripeWidth, canvas.height);
    }
  }

  private drawFarm() {
    const { ctx } = this;
    const fr = this.farmRect;

    // Grass base
    ctx.fillStyle = '#4a8c3f';
    ctx.fillRect(fr.x, fr.y, fr.w, fr.h);

    // Grass texture (deterministic dots so they don't flicker)
    ctx.fillStyle = '#5aad4e';
    for (let i = 0; i < 40; i++) {
      const gx = fr.x + ((i * 137) % fr.w);
      const gy = fr.y + ((i * 89) % fr.h);
      ctx.fillRect(gx, gy, 4, 4);
    }

    // Inner border
    ctx.strokeStyle = '#3a7030';
    ctx.lineWidth = 3;
    ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
  }

  private drawFences() {
    const { ctx } = this;

    for (const fence of this.fences) {
      const fr = this.fenceRect(fence.side);
      const ratio = fence.maxHp > 0 ? fence.hp / fence.maxHp : 0;

      // Fence fill colour
      let fillColor: string;
      if (fence.hitFlash > 0) {
        fillColor = '#ff2222';
      } else if (fence.healFlash > 0) {
        fillColor = '#44ff44';
      } else if (fence.broken) {
        fillColor = 'rgba(80,40,10,0.25)';
      } else if (ratio <= 0.3) {
        fillColor = '#cc3300';
      } else if (ratio <= 0.6) {
        fillColor = '#cc8800';
      } else {
        fillColor = '#8B4513';
      }

      ctx.fillStyle = fillColor;
      ctx.fillRect(fr.x, fr.y, fr.w, fr.h);

      if (!fence.broken) {
        // Plank dividers
        ctx.strokeStyle = 'rgba(60,20,0,0.6)';
        ctx.lineWidth = 2;
        const isHoriz = fence.side === 'top' || fence.side === 'bottom';
        const len = isHoriz ? fr.w : fr.h;
        for (let i = 40; i < len; i += 40) {
          ctx.beginPath();
          if (isHoriz) {
            ctx.moveTo(fr.x + i, fr.y);
            ctx.lineTo(fr.x + i, fr.y + fr.h);
          } else {
            ctx.moveTo(fr.x, fr.y + i);
            ctx.lineTo(fr.x + fr.w, fr.y + i);
          }
          ctx.stroke();
        }

        // Damage cracks
        const damage = 1 - ratio;
        if (damage > 0.15) {
          ctx.strokeStyle = '#3a1500';
          ctx.lineWidth = 1.5;
          const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2;
          ctx.beginPath();
          ctx.moveTo(cx - 6, cy - 10); ctx.lineTo(cx + 4, cy); ctx.lineTo(cx - 3, cy + 10);
          ctx.stroke();
        }
        if (damage > 0.5) {
          const cx = fr.x + fr.w * 0.35, cy = fr.y + fr.h / 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy + 7);
          ctx.stroke();
        }
      } else {
        // Broken: orange X
        ctx.strokeStyle = 'rgba(255,100,0,0.8)';
        ctx.lineWidth = 4;
        const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2, s = 14;
        ctx.beginPath();
        ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx + s, cy + s);
        ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx - s, cy + s);
        ctx.stroke();
      }

      // HP bar — placed just inside the farm boundary to stay on-screen
      const barW = 60, barH = 8;
      let bx: number, by: number;
      switch (fence.side) {
        case 'top':    bx = fr.x + fr.w / 2 - barW / 2; by = fr.y + fr.h + 4; break;
        case 'bottom': bx = fr.x + fr.w / 2 - barW / 2; by = fr.y - barH - 4; break;
        case 'left':   bx = fr.x + fr.w + 6; by = fr.y + fr.h / 2 - barH / 2; break;
        case 'right':  bx = fr.x - barW - 6; by = fr.y + fr.h / 2 - barH / 2; break;
      }
      ctx.fillStyle = '#333';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = fence.broken ? '#555' : (ratio > 0.5 ? '#44cc44' : ratio > 0.25 ? '#ccaa00' : '#cc2200');
      ctx.fillRect(bx, by, barW * Math.max(ratio, 0), barH);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, barW, barH);
    }
  }
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

---

## Task 9: Game engine — Draw methods (chickens, wolves, explosions, fallbacks)

**Files:**
- Modify: `src/games/farm-defense.ts` (add remaining draw methods inside the class)

- [ ] **Step 1: Add `drawChickens`, `drawChickenFallback`, `drawWolves`, `drawWolfFallback`, `drawExplosions`**

Add inside `FarmDefenseGame`, after `drawFences`:

```typescript
  private drawChickens() {
    const { ctx } = this;
    for (const c of this.chickens) {
      const angle = Math.sin(c.wobble) * 0.2;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(angle);
      if (this.chickenImg && this.chickenImg.naturalWidth > 0) {
        ctx.drawImage(this.chickenImg, -CHICKEN_SIZE / 2, -CHICKEN_SIZE / 2, CHICKEN_SIZE, CHICKEN_SIZE);
      } else {
        this.drawChickenFallback(ctx);
      }
      ctx.restore();
    }
  }

  private drawChickenFallback(ctx: CanvasRenderingContext2D) {
    const r = CHICKEN_SIZE / 2;
    // Body
    ctx.fillStyle = '#FFD700';
    ctx.beginPath();
    ctx.ellipse(0, 4, r * 0.65, r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    // Head
    ctx.beginPath();
    ctx.arc(0, -r * 0.55, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
    // Wing
    ctx.fillStyle = '#FFC200';
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, 4, r * 0.28, r * 0.42, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Beak
    ctx.fillStyle = '#FF8C00';
    ctx.beginPath();
    ctx.moveTo(r * 0.33, -r * 0.58);
    ctx.lineTo(r * 0.62, -r * 0.52);
    ctx.lineTo(r * 0.33, -r * 0.46);
    ctx.closePath();
    ctx.fill();
    // Eye
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(r * 0.1, -r * 0.64, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
    // White eye dot
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(r * 0.13, -r * 0.67, r * 0.03, 0, Math.PI * 2);
    ctx.fill();
    // Comb
    ctx.fillStyle = '#FF3333';
    ctx.beginPath();
    ctx.arc(-r * 0.08, -r * 0.92, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.08, -r * 0.98, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawWolves() {
    const { ctx } = this;
    for (const w of this.wolves) {
      // Attacking glow
      if (w.state === 'attacking') {
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(Date.now() * 0.01);
        ctx.fillStyle = '#ff4400';
        ctx.beginPath();
        ctx.arc(w.x, w.y, WOLF_SIZE * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(w.x, w.y);
      if (w.flipX) ctx.scale(-1, 1);

      if (this.wolfImg && this.wolfImg.naturalWidth > 0) {
        ctx.drawImage(this.wolfImg, -WOLF_SIZE / 2, -WOLF_SIZE / 2, WOLF_SIZE, WOLF_SIZE);
      } else {
        this.drawWolfFallback(ctx);
      }
      ctx.restore();
    }
  }

  private drawWolfFallback(ctx: CanvasRenderingContext2D) {
    const r = WOLF_SIZE / 2;
    // Body
    ctx.fillStyle = '#666677';
    ctx.beginPath();
    ctx.ellipse(0, 5, r * 0.62, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    // Head
    ctx.beginPath();
    ctx.arc(0, -r * 0.5, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    // Snout
    ctx.fillStyle = '#888899';
    ctx.beginPath();
    ctx.ellipse(r * 0.3, -r * 0.48, r * 0.2, r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    // Eye — menacing red
    ctx.fillStyle = '#ff2222';
    ctx.beginPath();
    ctx.arc(r * 0.1, -r * 0.6, r * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(r * 0.12, -r * 0.6, r * 0.05, 0, Math.PI * 2);
    ctx.fill();
    // Ears
    ctx.fillStyle = '#555566';
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.84);
    ctx.lineTo(-r * 0.38, -r * 1.12);
    ctx.lineTo(-r * 0.06, -r * 0.86);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 0.06, -r * 0.84);
    ctx.lineTo(r * 0.22, -r * 1.08);
    ctx.lineTo(r * 0.32, -r * 0.84);
    ctx.fill();
    // Tail
    ctx.strokeStyle = '#666677';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, r * 0.3);
    ctx.quadraticCurveTo(-r * 0.9, r * 0.1, -r * 0.75, -r * 0.2);
    ctx.stroke();
  }

  private drawExplosions() {
    const { ctx } = this;
    for (const ex of this.explosions) {
      const p = ex.progress;
      ctx.save();
      ctx.globalAlpha = 1 - p;

      // Expanding ring
      ctx.strokeStyle = `rgb(255,${Math.round(150 * (1 - p))},0)`;
      ctx.lineWidth = 5 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, p * 70, 0, Math.PI * 2);
      ctx.stroke();

      // Inner burst
      ctx.fillStyle = `rgba(255,220,0,${0.8 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, (1 - p) * 28 + 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

- [ ] **Step 3: Commit game engine**

```bash
git add src/games/farm-defense.ts
git commit -m "feat: implement FarmDefenseGame canvas engine"
```

---

## Task 10: React page — page.tsx

**Files:**
- Create: `app/games/farm-defense/page.tsx`

- [ ] **Step 1: Create `app/games/farm-defense/page.tsx`**

```typescript
'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FarmDefenseGame,
  loadSettings,
  saveSettings,
  loadTotalSeconds,
  saveTotalSeconds,
  DEFAULT_SETTINGS,
} from '@/src/games/farm-defense';
import type { GameSettings } from '@/src/games/farm-defense';
import { audio } from '@/src/audio';
import { colorFlash } from '@/src/color-flash';
import styles from './page.module.css';

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function FarmDefensePage() {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<FarmDefenseGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [score, setScore] = useState(0);
  const [chickens, setChickens] = useState(DEFAULT_SETTINGS.chickenCount);
  const [kills, setKills] = useState(0);
  const [muted, setMuted] = useState(false);
  const [flashColor, setFlashColor] = useState<[number, number, number] | null>(null);
  const [gameOver, setGameOver] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [finalKills, setFinalKills] = useState(0);
  const [finalRoundSeconds, setFinalRoundSeconds] = useState(0);

  const [roundSeconds, setRoundSeconds] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState(0);

  const roundSecondsRef = useRef(0);
  const totalSecondsRef = useRef(0);
  const gameActiveRef = useRef(false);

  function launchGame(s: GameSettings) {
    if (!canvasRef.current) return;
    gameRef.current?.destroy();
    gameRef.current = null;

    setScore(0);
    setChickens(s.chickenCount);
    setKills(0);
    setGameOver(false);
    roundSecondsRef.current = 0;
    setRoundSeconds(0);
    gameActiveRef.current = true;

    const game = new FarmDefenseGame(
      canvasRef.current,
      {
        onScoreChange: setScore,
        onChickenChange: setChickens,
        onKillsChange: setKills,
        onGameOver: (sc, kl) => {
          setFinalScore(sc);
          setFinalKills(kl);
          setFinalRoundSeconds(roundSecondsRef.current);
          setGameOver(true);
          gameActiveRef.current = false;
          audio.stopBgMusic();
          audio.playGameOver();
        },
        onWolfKilled: () => audio.playPop(1),
        onChickenStolen: () => audio.playMiss(),
        onFenceBroken: () => audio.playMiss(),
      },
      s,
    );

    game.start();
    gameRef.current = game;
    if (!audio.muted) audio.startBgMusic();
  }

  useEffect(() => {
    audio.loadMutedState();
    setMuted(audio.muted);

    const s = loadSettings();
    settingsRef.current = s;
    setSettings(s);

    const total = loadTotalSeconds();
    totalSecondsRef.current = total;
    setTotalSeconds(total);

    colorFlash.start(s.bgSwitchMinutes);
    launchGame(s);

    return () => {
      gameRef.current?.destroy();
      gameRef.current = null;
      colorFlash.stop();
      audio.stopBgMusic();
      saveTotalSeconds(totalSecondsRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Score timer: +1 every 10 s
  useEffect(() => {
    const id = setInterval(() => {
      if (!gameActiveRef.current) return;
      roundSecondsRef.current++;
      totalSecondsRef.current++;
      setRoundSeconds(roundSecondsRef.current);
      setTotalSeconds(totalSecondsRef.current);
      if (roundSecondsRef.current % 10 === 0) {
        gameRef.current?.addScore(1);
      }
      if (totalSecondsRef.current % 10 === 0) {
        saveTotalSeconds(totalSecondsRef.current);
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Flash overlay rAF
  useEffect(() => {
    let frame: number;
    const tick = () => { setFlashColor(colorFlash.getColor()); frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  function updateSetting<K extends keyof GameSettings>(key: K, value: GameSettings[K]) {
    const next = { ...settingsRef.current, [key]: value };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    if (gameRef.current) gameRef.current.settings[key] = value;
    if (key === 'bgSwitchMinutes') colorFlash.updateInterval(value as number);
  }

  function toggleSound() {
    audio.setMuted(!audio.muted);
    setMuted(audio.muted);
    if (!audio.muted) audio.startBgMusic();
    else audio.stopBgMusic();
  }

  function handleBack() {
    saveTotalSeconds(totalSecondsRef.current);
    gameRef.current?.destroy();
    audio.stopBgMusic();
    router.push('/');
  }

  function handleRestart() {
    launchGame(settingsRef.current);
  }

  return (
    <div className={styles.screen}>
      {flashColor && (
        <div
          className={styles.flashOverlay}
          style={{ background: `rgba(${flashColor[0]},${flashColor[1]},${flashColor[2]},0.45)` }}
        />
      )}

      <header className={styles.header}>
        <button className={styles.backBtn} onClick={handleBack}>← 返回</button>
        <div className={styles.gameInfo}>
          <div className={styles.statsRow}>
            <span>得分 <strong className={styles.statValue}>{score}</strong></span>
            <span>🐔 <strong className={styles.statValue}>{chickens}</strong></span>
            <span>击杀 <strong className={styles.statValue} style={{ color: '#ff6644' }}>{kills}</strong></span>
          </div>
          <div className={styles.timeRow}>
            <span className={styles.timeItem}>
              <span className={styles.timeLabel}>本局</span>
              <strong className={styles.timeValue}>{formatTime(roundSeconds)}</strong>
            </span>
            <span className={styles.timeSep}>|</span>
            <span className={styles.timeItem}>
              <span className={styles.timeLabel}>累计</span>
              <strong className={styles.timeValue}>{formatTime(totalSeconds)}</strong>
            </span>
          </div>
        </div>
      </header>

      <canvas ref={canvasRef} className={styles.canvas} />

      <button className={styles.settingsBtn} onClick={() => setSettingsOpen(true)} title="游戏设置" aria-label="游戏设置">⚙</button>

      {settingsOpen && (
        <>
          <div className={styles.backdrop} onClick={() => setSettingsOpen(false)} />
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h3 className={styles.panelTitle}>游戏设置</h3>
              <button className={styles.closeBtn} onClick={() => setSettingsOpen(false)}>✕</button>
            </div>
            <div className={styles.panelBody}>
              <SettingSlider label="小鸡数量" min={3} max={30} step={1} value={settings.chickenCount}
                onChange={(v) => updateSetting('chickenCount', v)} />
              <SettingSlider label="同时最多狼数" min={1} max={10} step={1} value={settings.maxWolves}
                onChange={(v) => updateSetting('maxWolves', v)} />
              <SettingSlider label="狼的速度 (px/s)" hint="数值越大狼跑得越快" min={40} max={200} step={10}
                value={settings.wolfSpeed} onChange={(v) => updateSetting('wolfSpeed', v)} />
              <SettingSlider label="栅栏血量" hint="需要攻击多少次才能破坏" min={3} max={10} step={1}
                value={settings.fenceMaxHp} onChange={(v) => updateSetting('fenceMaxHp', v)} />
              <SettingSlider label="背景切换间隔 (分钟)" min={1} max={30} step={1}
                value={settings.bgSwitchMinutes} onChange={(v) => updateSetting('bgSwitchMinutes', v)} />
              <div className={styles.divider} />
              <div className={styles.soundRow}>
                <span className={styles.soundLabel}>音效</span>
                <button className={`${styles.soundBtn} ${muted ? styles.soundMuted : ''}`} onClick={toggleSound}>
                  <span>{muted ? '🔇' : '🔊'}</span>
                  <span>{muted ? '已关闭' : '已开启'}</span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {gameOver && (
        <div className={styles.gameOverOverlay}>
          <div className={styles.gameOverBox}>
            <h2 className={styles.gameOverTitle}>农场失守！</h2>
            <p className={styles.gameOverSub}>所有小鸡都被狼偷走了 😢</p>
            <div className={styles.gameOverStats}>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>最终得分</span>
                <strong className={styles.gameOverValue}>{finalScore}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>击杀狼</span>
                <strong className={styles.gameOverValue}>{finalKills}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>坚持时长</span>
                <strong className={styles.gameOverValue}>{formatTime(finalRoundSeconds)}</strong>
              </div>
            </div>
            <div className={styles.gameOverBtns}>
              <button className={styles.restartBtn} onClick={handleRestart}>再来一次</button>
              <button className={styles.menuBtn} onClick={handleBack}>返回菜单</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SettingSlider({ label, hint, min, max, step, value, onChange }: {
  label: string; hint?: string; min: number; max: number; step: number;
  value: number; onChange: (v: number) => void;
}) {
  return (
    <div className={styles.settingSection}>
      <label className={styles.settingLabel}>{label}</label>
      {hint && <div className={styles.settingHint}>{hint}</div>}
      <div className={styles.settingRow}>
        <input type="range" className={styles.slider} min={min} max={max} step={step} value={value}
          onChange={(e) => onChange(Number(e.target.value))} />
        <span className={styles.settingVal}>{value}</span>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

---

## Task 11: CSS — page.module.css

**Files:**
- Create: `app/games/farm-defense/page.module.css`

- [ ] **Step 1: Create CSS (mirrors bubble-pop, with farm-defense game-over styling)**

```css
/* ── Layout ─────────────────────────────────────────────────────────────── */
.screen {
  position: relative;
  width: 100vw;
  height: 100vh;
  background: #000;
  overflow: hidden;
}

.canvas {
  display: block;
  cursor: crosshair;
  width: 100%;
  height: 100%;
}

/* ── Flash overlay ──────────────────────────────────────────────────────── */
.flashOverlay {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 5;
}

/* ── Header ─────────────────────────────────────────────────────────────── */
.header {
  position: fixed;
  top: 0; left: 0; right: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1.5rem;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(8px);
}

.backBtn {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  padding: 0.5rem 1rem;
  cursor: pointer;
  font-size: 0.9rem;
  transition: background 0.2s;
}
.backBtn:hover { background: rgba(255, 255, 255, 0.2); }

.gameInfo {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.2rem;
}

.statsRow {
  display: flex;
  gap: 1.5rem;
  font-size: 0.95rem;
  color: #ccc;
  align-items: baseline;
}

.statValue {
  color: #00ff88;
  font-size: 1.1rem;
}

.timeRow {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.8rem;
  color: #777;
}

.timeItem { display: flex; align-items: baseline; gap: 0.3rem; }
.timeLabel { font-size: 0.72rem; color: #555; letter-spacing: 0.03em; }
.timeValue { color: #aaa; font-size: 0.85rem; font-variant-numeric: tabular-nums; font-weight: 600; }
.timeSep { color: #444; font-size: 0.75rem; }

/* ── Settings button ─────────────────────────────────────────────────────── */
.settingsBtn {
  position: fixed;
  bottom: 1.5rem; left: 1.5rem;
  z-index: 400;
  width: 2.8rem; height: 2.8rem;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(6px);
  color: #fff;
  font-size: 1.3rem;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.2s, transform 0.2s;
  line-height: 1;
}
.settingsBtn:hover {
  background: rgba(255, 255, 255, 0.15);
  transform: scale(1.1) rotate(30deg);
}

/* ── Backdrop ────────────────────────────────────────────────────────────── */
.backdrop {
  position: fixed; inset: 0;
  z-index: 390;
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(2px);
}

/* ── Settings panel ──────────────────────────────────────────────────────── */
.panel {
  position: fixed;
  top: 0; left: 0; bottom: 0;
  width: 300px;
  z-index: 400;
  background: #12122a;
  border-right: 1px solid rgba(255, 255, 255, 0.1);
  display: flex; flex-direction: column;
  box-shadow: 4px 0 24px rgba(0,0,0,0.6);
  animation: slideIn 0.25s cubic-bezier(0.4,0,0.2,1) both;
}

@keyframes slideIn {
  from { transform: translateX(-100%); }
  to   { transform: translateX(0); }
}

.panelHeader {
  display: flex; align-items: center; justify-content: space-between;
  padding: 1.25rem 1.25rem 1rem;
  border-bottom: 1px solid rgba(255,255,255,0.08);
  flex-shrink: 0;
}

.panelTitle {
  font-size: 1.1rem; font-weight: 700;
  background: linear-gradient(90deg, #ffaa00, #ff6600);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.closeBtn {
  background: rgba(255,255,255,0.08);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: 6px;
  color: #ccc; font-size: 0.85rem;
  width: 1.8rem; height: 1.8rem;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, color 0.15s;
}
.closeBtn:hover { background: rgba(255,80,80,0.25); color: #fff; }

.panelBody { flex: 1; overflow-y: auto; padding: 1rem 1.25rem 1.5rem; }

.settingSection { margin-bottom: 1.4rem; }
.settingLabel { display: block; font-size: 0.88rem; font-weight: 600; color: #ccc; margin-bottom: 0.35rem; }
.settingHint { font-size: 0.75rem; color: #666; margin-bottom: 0.35rem; }
.settingRow { display: flex; align-items: center; gap: 0.75rem; }
.slider { flex: 1; accent-color: #ffaa00; cursor: pointer; }
.settingVal { min-width: 3.4rem; text-align: right; font-size: 0.85rem; font-weight: 600; color: #ffaa00; font-variant-numeric: tabular-nums; }

.divider { height: 1px; background: rgba(255,255,255,0.08); margin: 0.5rem 0 1.4rem; }

.soundRow { display: flex; align-items: center; justify-content: space-between; }
.soundLabel { font-size: 0.88rem; font-weight: 600; color: #ccc; }
.soundBtn {
  display: flex; align-items: center; gap: 0.45rem;
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.2);
  background: rgba(255,170,0,0.12);
  color: #ffaa00; font-size: 0.85rem; font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}
.soundBtn:hover { background: rgba(255,170,0,0.22); }
.soundMuted { background: rgba(120,0,0,0.3); border-color: rgba(255,80,80,0.4); color: #ff6666; }

/* ── Game over ───────────────────────────────────────────────────────────── */
.gameOverOverlay {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.82);
  display: flex; align-items: center; justify-content: center;
  z-index: 200;
}

.gameOverBox {
  background: #1a1a0e;
  border: 2px solid #ff8800;
  border-radius: 20px;
  padding: 3rem;
  text-align: center;
  min-width: 300px;
}

.gameOverTitle {
  font-size: 2.2rem;
  color: #ff8800;
  margin-bottom: 0.5rem;
}

.gameOverSub {
  font-size: 1rem;
  color: #aaa;
  margin-bottom: 1.5rem;
}

.gameOverStats {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 1rem 1rem;
  margin-bottom: 0.5rem;
}

.gameOverStatItem { display: flex; flex-direction: column; align-items: center; gap: 0.2rem; }
.gameOverStatLabel { font-size: 0.78rem; color: #777; }
.gameOverValue { color: #ffcc44; font-size: 1.4rem; font-weight: 700; font-variant-numeric: tabular-nums; }

.gameOverBtns { display: flex; gap: 1rem; justify-content: center; margin-top: 2rem; }

.restartBtn {
  background: linear-gradient(90deg, #ff8800, #ffcc00);
  color: #000; border: none; border-radius: 8px;
  padding: 0.75rem 1.5rem; font-size: 1rem; font-weight: 700;
  cursor: pointer; transition: opacity 0.2s;
}

.menuBtn {
  background: rgba(255,255,255,0.1);
  color: #fff; border: 1px solid rgba(255,255,255,0.3);
  border-radius: 8px; padding: 0.75rem 1.5rem;
  font-size: 1rem; font-weight: 700; cursor: pointer; transition: opacity 0.2s;
}

.restartBtn:hover, .menuBtn:hover { opacity: 0.85; }
```

- [ ] **Step 2: Type-check and start dev server**

```bash
bunx tsc --noEmit 2>&1 | head -20
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/games/farm-defense/ app/page.tsx src/games/farm-defense.ts public/
git commit -m "feat: implement 保卫农场 farm defense game"
```

---

## Task 12: End-to-end verification

- [ ] **Step 1: Start dev server**

```bash
bun run dev
```

- [ ] **Step 2: Verify homepage**

Open `http://localhost:3000`. Both game cards should appear.

- [ ] **Step 3: Verify game loads**

Click "保卫农场". Canvas should render: dark striped background, green farm area in center, 4 brown fence sections, chickens wandering inside.

- [ ] **Step 4: Verify wolf spawning**

Wait 3 seconds — a wolf should appear from a random edge, walk toward the nearest fence.

- [ ] **Step 5: Verify fence attack**

Let a wolf reach a fence without clicking it. The fence should flash red each attack. HP bar decreases. After 5 attacks fence breaks (orange X appears).

- [ ] **Step 6: Verify wolf entry and chicken steal**

After fence breaks, wolf enters farm, heads toward a chicken. When it reaches the chicken: chicken disappears, chicken counter in header decreases.

- [ ] **Step 7: Verify click-to-kill**

Click a wolf — explosion animation plays, kill counter increments, score +10.

- [ ] **Step 8: Verify fence repair**

Click a damaged (but not fully healthy) fence — it flashes green, HP bar increases.

- [ ] **Step 9: Verify game over**

Let all chickens be stolen — game over overlay appears with "农场失守！", showing score, kills, and time survived.

- [ ] **Step 10: Verify settings panel**

Open ⚙ panel, adjust wolf count, speed, chicken count. Settings persist on page reload.

- [ ] **Step 11: Verify restart**

Click "再来一次" — game resets with fresh chickens and full fences.

- [ ] **Step 12: Final commit**

```bash
git add -A
git commit -m "feat: 保卫农场 game complete and verified"
```
