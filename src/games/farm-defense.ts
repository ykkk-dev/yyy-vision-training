import { colorFlash } from '../color-flash';

// ── Settings ──────────────────────────────────────────────────────────────────

export interface GameSettings {
  chickenCount: number;    // initial number of chickens
  maxWolves: number;       // max simultaneous wolves on screen
  wolfSpeed: number;       // px/s
  fenceMaxHp: number;      // hits to break a fence
  bgSwitchMinutes: number; // minutes between background color flash
  winMinutes: number;      // minutes to survive for victory (0 = no win condition)
}

export const DEFAULT_SETTINGS: GameSettings = {
  chickenCount: 10,
  maxWolves: 3,
  wolfSpeed: 80,
  fenceMaxHp: 5,
  bgSwitchMinutes: 2,
  winMinutes: 10,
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

// ── Callbacks ─────────────────────────────────────────────────────────────────

export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onChickenChange: (count: number) => void;
  onKillsChange: (kills: number) => void;
  onGameOver: (score: number, kills: number) => void;
  onGameWin?: (score: number, kills: number) => void;
  onWolfKilled?: () => void;
  onChickenStolen?: () => void;
  onFenceBroken?: () => void;
}

// ── Entity interfaces ─────────────────────────────────────────────────────────

export type FenceSide = 'top' | 'bottom' | 'left' | 'right';
export type WolfState = 'approaching' | 'attacking' | 'entering' | 'stealing' | 'leaving';

interface Fence {
  side: FenceSide;
  hp: number;
  maxHp: number;
  broken: boolean;
  hitFlash: number;  // frames remaining for red flash on wolf attack
  healFlash: number; // frames remaining for green flash on player repair
}

interface Wolf {
  id: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetFence: FenceSide;
  state: WolfState;
  attackTimer: number; // ms accumulated since last fence attack
  targetChicken: Chicken | null;
  flipX: boolean; // mirror sprite for leftward movement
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

// ── Layout Constants ──────────────────────────────────────────────────────────

// ── Layout Constants ──────────────────────────────────────────────────────────

const FENCE_ZONE = 220;      // px from canvas edge to fence centre
const FENCE_HALF = 20;       // fence is 40px thick
const ATTACK_INTERVAL = 800; // ms between wolf attacks on fence
const CHICKEN_SPEED = 30;    // px/s wandering speed
const CHICKEN_SIZE = 48;     // draw size px
const WOLF_SIZE = 64;        // draw size px

// ── FarmDefenseGame ───────────────────────────────────────────────────────────

export class FarmDefenseGame {
  // public so React page can mutate live
  settings: GameSettings;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: GameCallbacks;

  private fences: Fence[] = [];
  private wolves: Wolf[] = [];
  private chickens: Chicken[] = [];
  private explosions: Explosion[] = [];

  private nextId = 0;
  private score = 0;
  private kills = 0;
  private running = false;
  private paused  = false;
  private animFrame = 0;
  private lastTime = 0;

  // Images
  private chickenImg: HTMLImageElement | null = null;
  private wolfImg: HTMLImageElement | null = null;

  // Checkerboard background (clinical: 2–4 Hz reversal for amblyopia training)
  private readonly mosaicCell = 32; // px per checkerboard cell
  private readonly flickerHz = 3;   // reversals per second (3 Hz = clinically effective range)

  // Spawn control
  private spawnTimer = 0;
  private readonly spawnInterval = 3000; // ms

  private resizeHandler: () => void;
  private clickHandler: (e: MouseEvent) => void;
  private mousemoveHandler: (e: MouseEvent) => void;
  private mouseleaveHandler: () => void;

  // Custom cursor
  private mouseX = -999;
  private mouseY = -999;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: GameCallbacks,
    settings: GameSettings = DEFAULT_SETTINGS
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.settings = { ...settings };

    this.resizeHandler = () => this.resize();
    this.clickHandler = (e: MouseEvent) => this.handleClick(e);
    this.mousemoveHandler = (e: MouseEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseX = e.clientX - rect.left;
      this.mouseY = e.clientY - rect.top;
    };
    this.mouseleaveHandler = () => {
      this.mouseX = -999;
      this.mouseY = -999;
    };

    this.resize();
    window.addEventListener('resize', this.resizeHandler);
    canvas.addEventListener('click', this.clickHandler);
    canvas.addEventListener('mousemove', this.mousemoveHandler);
    canvas.addEventListener('mouseleave', this.mouseleaveHandler);

    this.loadImages();
  }

  private loadImages() {
    const ci = new Image();
    ci.onload = () => { this.chickenImg = ci; };
    ci.src = '/assets/farm-defense/chicken.png';

    const wi = new Image();
    wi.onload = () => { this.wolfImg = wi; };
    wi.src = '/assets/farm-defense/wolf.png';
  }

  private resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  // ── Layout Helpers ───────────────────────────────────────────────────────────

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

  private fenceRect(side: FenceSide): { x: number; y: number; w: number; h: number } {
    const { W, H } = this;
    switch (side) {
      case 'top':
        return { x: FENCE_ZONE, y: FENCE_ZONE - FENCE_HALF, w: W - 2 * FENCE_ZONE, h: FENCE_HALF * 2 };
      case 'bottom':
        return { x: FENCE_ZONE, y: H - FENCE_ZONE - FENCE_HALF, w: W - 2 * FENCE_ZONE, h: FENCE_HALF * 2 };
      case 'left':
        return { x: FENCE_ZONE - FENCE_HALF, y: FENCE_ZONE, w: FENCE_HALF * 2, h: H - 2 * FENCE_ZONE };
      case 'right':
        return { x: W - FENCE_ZONE - FENCE_HALF, y: FENCE_ZONE, w: FENCE_HALF * 2, h: H - 2 * FENCE_ZONE };
    }
  }

  private fenceApproachPt(side: FenceSide, spawnX: number, spawnY: number): { x: number; y: number } {
    const { W, H } = this;
    switch (side) {
      case 'top':    return { x: spawnX, y: FENCE_ZONE };
      case 'bottom': return { x: spawnX, y: H - FENCE_ZONE };
      case 'left':   return { x: FENCE_ZONE, y: spawnY };
      case 'right':  return { x: W - FENCE_ZONE, y: spawnY };
    }
  }

  private fenceEntryPt(side: FenceSide, wx: number, wy: number): { x: number; y: number } {
    const { W, H } = this;
    const offset = FENCE_HALF + 30;
    switch (side) {
      case 'top':    return { x: wx, y: FENCE_ZONE + offset };
      case 'bottom': return { x: wx, y: H - FENCE_ZONE - offset };
      case 'left':   return { x: FENCE_ZONE + offset, y: wy };
      case 'right':  return { x: W - FENCE_ZONE - offset, y: wy };
    }
  }

  private fenceExitPt(side: FenceSide, wx: number, wy: number): { x: number; y: number } {
    const { W, H } = this;
    switch (side) {
      case 'top':    return { x: wx, y: -80 };
      case 'bottom': return { x: wx, y: H + 80 };
      case 'left':   return { x: -80, y: wy };
      case 'right':  return { x: W + 80, y: wy };
    }
  }

  private randomSpawnPt(side: FenceSide): { x: number; y: number } {
    const { W, H } = this;
    switch (side) {
      case 'top':    return { x: FENCE_ZONE + Math.random() * (W - 2 * FENCE_ZONE), y: -70 };
      case 'bottom': return { x: FENCE_ZONE + Math.random() * (W - 2 * FENCE_ZONE), y: H + 70 };
      case 'left':   return { x: -70, y: FENCE_ZONE + Math.random() * (H - 2 * FENCE_ZONE) };
      case 'right':  return { x: W + 70, y: FENCE_ZONE + Math.random() * (H - 2 * FENCE_ZONE) };
    }
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  start() {
    this.wolves = [];
    this.chickens = [];
    this.explosions = [];
    this.score = 0;
    this.kills = 0;
    this.spawnTimer = 0;
    this.lastTime = 0;
    this.nextId = 0;

    this.initFences();
    this.initChickens();

    this.running = true;

    this.callbacks.onScoreChange(0);
    this.callbacks.onChickenChange(this.chickens.length);
    this.callbacks.onKillsChange(0);

    this.animFrame = requestAnimationFrame(t => this.loop(t));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animFrame);
  }

  pause()  { this.paused = true; }
  resume() { this.paused = false; this.lastTime = 0; }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.resizeHandler);
    this.canvas.removeEventListener('click', this.clickHandler);
    this.canvas.removeEventListener('mousemove', this.mousemoveHandler);
    this.canvas.removeEventListener('mouseleave', this.mouseleaveHandler);
  }

  addScore(points: number) {
    this.score += points;
    this.callbacks.onScoreChange(this.score);
  }

  /** Update maxHp on all fences when fenceMaxHp setting changes live. */
  syncFenceMaxHp(newMaxHp: number) {
    for (const f of this.fences ?? []) {
      f.maxHp = newMaxHp;
      if (f.hp > newMaxHp) f.hp = newMaxHp;
    }
  }

  // ── Initialization ───────────────────────────────────────────────────────────

  private initFences() {
    const sides: FenceSide[] = ['top', 'bottom', 'left', 'right'];
    this.fences = sides.map(side => ({
      side,
      hp: this.settings.fenceMaxHp,
      maxHp: this.settings.fenceMaxHp,
      broken: false,
      hitFlash: 0,
      healFlash: 0,
    }));
  }

  private initChickens() {
    const fr = this.farmRect;
    this.chickens = [];
    for (let i = 0; i < this.settings.chickenCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      this.chickens.push({
        id: this.nextId++,
        x: fr.x + Math.random() * fr.w,
        y: fr.y + Math.random() * fr.h,
        vx: Math.cos(angle) * CHICKEN_SPEED,
        vy: Math.sin(angle) * CHICKEN_SPEED,
        wobble: Math.random() * Math.PI * 2,
      });
    }
  }

  // ── Game Loop ─────────────────────────────────────────────────────────────────

  private loop(time: number) {
    if (!this.running) return;
    this.animFrame = requestAnimationFrame(t => this.loop(t));
    if (this.paused) { this.render(); return; }
    const dt = this.lastTime ? Math.min(time - this.lastTime, 50) : 16;
    this.lastTime = time;
    this.update(dt);
    this.render();
  }

  private update(dt: number) {
    // Spawn wolves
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

  // ── Spawn ─────────────────────────────────────────────────────────────────────

  private spawnWolf() {
    const sides: FenceSide[] = ['top', 'bottom', 'left', 'right'];
    const side = sides[Math.floor(Math.random() * sides.length)];
    const spawn = this.randomSpawnPt(side);
    const approach = this.fenceApproachPt(side, spawn.x, spawn.y);

    const wolf: Wolf = {
      id: this.nextId++,
      x: spawn.x,
      y: spawn.y,
      targetX: approach.x,
      targetY: approach.y,
      targetFence: side,
      state: 'approaching',
      attackTimer: 0,
      targetChicken: null,
      flipX: side === 'right', // approaching from right side → moving left → flipX
    };

    this.wolves.push(wolf);
  }

  // ── Update Fences ─────────────────────────────────────────────────────────────

  private updateFences() {
    for (const f of this.fences) {
      if (f.hitFlash > 0) f.hitFlash--;
      if (f.healFlash > 0) f.healFlash--;
    }
  }

  // ── Update Chickens ───────────────────────────────────────────────────────────

  private updateChickens(dt: number) {
    const fr = this.farmRect;
    const sec = dt / 1000;

    for (const c of this.chickens) {
      c.wobble += dt * 0.003;

      c.x += c.vx * sec;
      c.y += c.vy * sec;

      // Bounce off farmRect edges (with half-size padding so chickens don't clip fences)
      const half = CHICKEN_SIZE / 2;
      if (c.x < fr.x + half) { c.x = fr.x + half; c.vx = Math.abs(c.vx); }
      if (c.x > fr.x + fr.w - half) { c.x = fr.x + fr.w - half; c.vx = -Math.abs(c.vx); }
      if (c.y < fr.y + half) { c.y = fr.y + half; c.vy = Math.abs(c.vy); }
      if (c.y > fr.y + fr.h - half) { c.y = fr.y + fr.h - half; c.vy = -Math.abs(c.vy); }

      // Occasional direction changes
      if (Math.random() < 0.002) {
        const angle = Math.random() * Math.PI * 2;
        c.vx = Math.cos(angle) * CHICKEN_SPEED;
        c.vy = Math.sin(angle) * CHICKEN_SPEED;
      }
    }
  }

  // ── Update Wolves ─────────────────────────────────────────────────────────────

  private updateWolves(dt: number) {
    const speed = this.settings.wolfSpeed;
    const sec = dt / 1000;

    const toRemove: number[] = [];

    for (const wolf of this.wolves) {
      switch (wolf.state) {
        case 'approaching': {
          const dx = wolf.targetX - wolf.x;
          const dy = wolf.targetY - wolf.y;
          const dist = Math.hypot(dx, dy);

          if (dist > 3) {
            wolf.x += (dx / dist) * speed * sec;
            wolf.y += (dy / dist) * speed * sec;
            // Set flipX based on movement direction
            if (Math.abs(dx) > Math.abs(dy)) {
              wolf.flipX = dx < 0;
            }
          } else {
            wolf.x = wolf.targetX;
            wolf.y = wolf.targetY;

            const fence = this.getFence(wolf.targetFence);
            if (fence.broken) {
              // Go straight in
              const entry = this.fenceEntryPt(wolf.targetFence, wolf.x, wolf.y);
              wolf.targetX = entry.x;
              wolf.targetY = entry.y;
              wolf.state = 'entering';
            } else {
              wolf.state = 'attacking';
              wolf.attackTimer = 0;
            }
          }
          break;
        }

        case 'attacking': {
          wolf.attackTimer += dt;
          if (wolf.attackTimer >= ATTACK_INTERVAL) {
            wolf.attackTimer -= ATTACK_INTERVAL;
            const fence = this.getFence(wolf.targetFence);
            if (!fence.broken) {
              fence.hp = Math.max(0, fence.hp - 1);
              fence.hitFlash = 8;
              if (fence.hp <= 0) {
                fence.broken = true;
                this.callbacks.onFenceBroken?.();
              }
            }
          }

          // Transition to entering if fence is now broken
          const fence = this.getFence(wolf.targetFence);
          if (fence.broken) {
            const entry = this.fenceEntryPt(wolf.targetFence, wolf.x, wolf.y);
            wolf.targetX = entry.x;
            wolf.targetY = entry.y;
            wolf.state = 'entering';
          }
          break;
        }

        case 'entering': {
          const dx = wolf.targetX - wolf.x;
          const dy = wolf.targetY - wolf.y;
          const dist = Math.hypot(dx, dy);

          if (dist > 3) {
            wolf.x += (dx / dist) * speed * sec;
            wolf.y += (dy / dist) * speed * sec;
            if (Math.abs(dx) > Math.abs(dy)) {
              wolf.flipX = dx < 0;
            }
          } else {
            wolf.x = wolf.targetX;
            wolf.y = wolf.targetY;

            // Find nearest chicken
            const nearest = this.findNearestChicken(wolf.x, wolf.y);
            if (nearest) {
              wolf.targetChicken = nearest;
              wolf.state = 'stealing';
            } else {
              // No chickens, leave
              const exit = this.fenceExitPt(wolf.targetFence, wolf.x, wolf.y);
              wolf.targetX = exit.x;
              wolf.targetY = exit.y;
              wolf.state = 'leaving';
            }
          }
          break;
        }

        case 'stealing': {
          // Verify target chicken still exists
          if (wolf.targetChicken && !this.chickens.find(c => c.id === wolf.targetChicken!.id)) {
            const nearest = this.findNearestChicken(wolf.x, wolf.y);
            if (nearest) {
              wolf.targetChicken = nearest;
            } else {
              wolf.targetChicken = null;
              const exit = this.fenceExitPt(wolf.targetFence, wolf.x, wolf.y);
              wolf.targetX = exit.x;
              wolf.targetY = exit.y;
              wolf.state = 'leaving';
              break;
            }
          }

          if (!wolf.targetChicken) {
            const exit = this.fenceExitPt(wolf.targetFence, wolf.x, wolf.y);
            wolf.targetX = exit.x;
            wolf.targetY = exit.y;
            wolf.state = 'leaving';
            break;
          }

          const tc = wolf.targetChicken;
          const dx = tc.x - wolf.x;
          const dy = tc.y - wolf.y;
          const dist = Math.hypot(dx, dy);

          if (dist < 22) {
            // Steal the chicken
            this.chickens = this.chickens.filter(c => c.id !== tc.id);
            this.callbacks.onChickenStolen?.();
            this.callbacks.onChickenChange(this.chickens.length);

            if (this.chickens.length === 0) {
              this.stop();
              this.callbacks.onGameOver(this.score, this.kills);
              return; // stop processing all wolves
            }

            // Head for exit
            const exit = this.fenceExitPt(wolf.targetFence, wolf.x, wolf.y);
            wolf.targetX = exit.x;
            wolf.targetY = exit.y;
            wolf.targetChicken = null;
            wolf.state = 'leaving';
          } else {
            // Move toward chicken
            wolf.x += (dx / dist) * speed * sec;
            wolf.y += (dy / dist) * speed * sec;
            if (Math.abs(dx) > Math.abs(dy)) wolf.flipX = dx < 0;
          }
          break;
        }

        case 'leaving': {
          const dx = wolf.targetX - wolf.x;
          const dy = wolf.targetY - wolf.y;
          const dist = Math.hypot(dx, dy);

          if (dist > 3) {
            wolf.x += (dx / dist) * speed * sec;
            wolf.y += (dy / dist) * speed * sec;
            if (Math.abs(dx) > Math.abs(dy)) {
              wolf.flipX = dx < 0;
            }
          }

          const offScreen =
            wolf.x < -120 || wolf.x > this.W + 120 ||
            wolf.y < -120 || wolf.y > this.H + 120;

          if (dist < 3 || offScreen) {
            toRemove.push(wolf.id);
          }
          break;
        }
      }
    }

    if (toRemove.length > 0) {
      this.wolves = this.wolves.filter(w => !toRemove.includes(w.id));
    }
  }

  private getFence(side: FenceSide): Fence {
    return this.fences.find(f => f.side === side)!;
  }

  private findNearestChicken(wx: number, wy: number): Chicken | null {
    if (this.chickens.length === 0) return null;
    let nearest: Chicken | null = null;
    let minDist = Infinity;
    for (const c of this.chickens) {
      const d = Math.hypot(c.x - wx, c.y - wy);
      if (d < minDist) {
        minDist = d;
        nearest = c;
      }
    }
    return nearest;
  }

  // ── Update Explosions ─────────────────────────────────────────────────────────

  private updateExplosions() {
    for (const ex of this.explosions) {
      ex.progress += 0.06;
    }
    this.explosions = this.explosions.filter(ex => ex.progress < 1);
  }

  // ── Click Handling ────────────────────────────────────────────────────────────

  private handleClick(e: MouseEvent) {
    if (!this.running) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Check wolves first
    for (const wolf of this.wolves) {
      if (Math.hypot(mx - wolf.x, my - wolf.y) < WOLF_SIZE * 0.8) {
        // Kill wolf
        this.wolves = this.wolves.filter(w => w.id !== wolf.id);
        this.kills++;
        this.score += 10;
        this.callbacks.onKillsChange(this.kills);
        this.callbacks.onScoreChange(this.score);
        this.callbacks.onWolfKilled?.();
        this.explosions.push({ x: wolf.x, y: wolf.y, progress: 0 });
        return;
      }
    }

    // Check fences for repair
    const pad = 16;
    for (const fence of this.fences) {
      const fr = this.fenceRect(fence.side);
      if (
        mx >= fr.x - pad && mx <= fr.x + fr.w + pad &&
        my >= fr.y - pad && my <= fr.y + fr.h + pad
      ) {
        if (fence.hp < fence.maxHp) {
          fence.hp = Math.min(fence.hp + 1, fence.maxHp);
          if (fence.hp > 0) fence.broken = false;
          fence.healFlash = 12;
          return;
        }
      }
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  private render() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.drawBackground();
    this.drawFarm();
    this.drawFences();
    this.drawChickens();
    this.drawWolves();
    this.drawExplosions();
    this.drawCursor();
  }

  private drawCursor() {
    const { ctx } = this;
    const mx = this.mouseX;
    const my = this.mouseY;
    if (mx < 0 || my < 0) return;

    const r = 14;
    const arm = 22;

    ctx.save();
    // Outer ring
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();

    // Inner ring
    ctx.strokeStyle = '#ff6600';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair arms — shadow
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(mx - arm, my); ctx.lineTo(mx - r - 2, my);
    ctx.moveTo(mx + r + 2, my); ctx.lineTo(mx + arm, my);
    ctx.moveTo(mx, my - arm); ctx.lineTo(mx, my - r - 2);
    ctx.moveTo(mx, my + r + 2); ctx.lineTo(mx, my + arm);
    ctx.stroke();

    // Crosshair arms — colour
    ctx.strokeStyle = '#ff6600';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - arm, my); ctx.lineTo(mx - r - 2, my);
    ctx.moveTo(mx + r + 2, my); ctx.lineTo(mx + arm, my);
    ctx.moveTo(mx, my - arm); ctx.lineTo(mx, my - r - 2);
    ctx.moveTo(mx, my + r + 2); ctx.lineTo(mx, my + arm);
    ctx.stroke();
    ctx.restore();
  }

  private drawBackground() {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const cell = this.mosaicCell;
    const flashColor = colorFlash.getColor();

    if (flashColor) {
      // Periodic solid-color flash: entire background becomes one pure color.
      // This matches clinical dichoptic/color-light amblyopia training protocols
      // where the whole visual field switches to a saturated color (red/blue) briefly.
      ctx.fillStyle = `rgb(${flashColor[0]},${flashColor[1]},${flashColor[2]})`;
      ctx.fillRect(0, 0, W, H);
      return;
    }

    // Normal state: black-and-white checkerboard reversing at flickerHz.
    // Clinical research: 2–7 Hz checkerboard reversal is the standard stimulus for amblyopia training.
    const phase = Math.floor(Date.now() / (1000 / this.flickerHz)) % 2;

    const cols = Math.ceil(W / cell) + 1;
    const rows = Math.ceil(H / cell) + 1;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const isWhite = (col + row + phase) % 2 === 0;
        ctx.fillStyle = isWhite ? '#fff' : '#000';
        ctx.fillRect(col * cell, row * cell, cell, cell);
      }
    }
  }

  private drawFarm() {
    const { ctx } = this;
    const fr = this.farmRect;

    // Very transparent green overlay — lets mosaic background show through
    ctx.fillStyle = 'rgba(30, 100, 30, 0.18)';
    ctx.fillRect(fr.x, fr.y, fr.w, fr.h);

    // Subtle dashed border to mark the farm boundary
    ctx.strokeStyle = 'rgba(80, 200, 80, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
    ctx.setLineDash([]);
  }

  private drawFences() {
    for (const fence of this.fences) {
      this.drawFence(fence);
    }
  }

  private drawFence(fence: Fence) {
    const { ctx } = this;
    const fr = this.fenceRect(fence.side);
    const ratio = fence.hp / fence.maxHp;

    // Determine color
    let color: string;
    if (fence.broken) {
      color = 'rgba(80,40,10,0.25)';
    } else if (fence.hitFlash > 0) {
      color = '#ff2222';
    } else if (fence.healFlash > 0) {
      color = '#44ff44';
    } else if (ratio > 0.5) {
      color = '#8B4513'; // brown = healthy
    } else if (ratio > 0.25) {
      color = '#cc8800'; // orange = half
    } else {
      color = '#cc3300'; // red = low
    }

    ctx.fillStyle = color;
    ctx.fillRect(fr.x, fr.y, fr.w, fr.h);

    if (!fence.broken) {
      // Plank dividers
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 2;
      const isHorizontal = fence.side === 'top' || fence.side === 'bottom';
      if (isHorizontal) {
        for (let px = fr.x; px < fr.x + fr.w; px += 40) {
          ctx.beginPath();
          ctx.moveTo(px, fr.y);
          ctx.lineTo(px, fr.y + fr.h);
          ctx.stroke();
        }
      } else {
        for (let py = fr.y; py < fr.y + fr.h; py += 40) {
          ctx.beginPath();
          ctx.moveTo(fr.x, py);
          ctx.lineTo(fr.x + fr.w, py);
          ctx.stroke();
        }
      }

      // Crack marks based on damage level
      const damageRatio = 1 - ratio;
      if (damageRatio > 0.2) {
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1;
        const cx = fr.x + fr.w / 2;
        const cy = fr.y + fr.h / 2;
        const numCracks = Math.floor(damageRatio * 5);
        for (let i = 0; i < numCracks; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + i * 8 - 16, cy - 6);
          ctx.lineTo(cx + i * 8 - 12, cy + 6);
          ctx.stroke();
        }
      }
    } else {
      // Orange X mark for broken fence
      const cx = fr.x + fr.w / 2;
      const cy = fr.y + fr.h / 2;
      const s = Math.min(fr.w, fr.h) * 0.35;
      ctx.strokeStyle = 'rgba(255,140,0,0.9)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s);
      ctx.lineTo(cx + s, cy + s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + s, cy - s);
      ctx.lineTo(cx - s, cy + s);
      ctx.stroke();
    }

    // HP bar (inside the farm)
    const barW = 60;
    const barH = 8;
    let bx: number;
    let by: number;

    switch (fence.side) {
      case 'top':
        bx = fr.x + fr.w / 2 - barW / 2;
        by = fr.y + fr.h + 4;
        break;
      case 'bottom':
        bx = fr.x + fr.w / 2 - barW / 2;
        by = fr.y - barH - 4;
        break;
      case 'left':
        bx = fr.x + fr.w + 6;
        by = fr.y + fr.h / 2 - barH / 2;
        break;
      case 'right':
        bx = fr.x - barW - 6;
        by = fr.y + fr.h / 2 - barH / 2;
        break;
    }

    // Bar background
    ctx.fillStyle = '#333';
    ctx.fillRect(bx, by, barW, barH);

    // Bar fill color
    if (fence.broken) {
      ctx.fillStyle = '#555';
    } else if (ratio > 0.5) {
      ctx.fillStyle = '#44cc44';
    } else if (ratio > 0.25) {
      ctx.fillStyle = '#cc8800';
    } else {
      ctx.fillStyle = '#cc3300';
    }
    ctx.fillRect(bx, by, barW * (fence.broken ? 0 : ratio), barH);

    // Bar border
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, barW, barH);
  }

  private drawChickens() {
    for (const c of this.chickens) {
      this.drawChicken(c);
    }
  }

  private drawChicken(c: Chicken) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(Math.sin(c.wobble) * 0.2);

    const img = this.chickenImg;
    if (img && img.naturalWidth > 0) {
      ctx.drawImage(img, -CHICKEN_SIZE / 2, -CHICKEN_SIZE / 2, CHICKEN_SIZE, CHICKEN_SIZE);
    } else {
      this.drawChickenFallback();
    }

    ctx.restore();
  }

  private drawChickenFallback() {
    const { ctx } = this;
    const s = CHICKEN_SIZE;
    const r = s / 2;

    // Yellow body
    ctx.fillStyle = '#f5c518';
    ctx.beginPath();
    ctx.ellipse(0, 4, r * 0.72, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    // Yellow head
    ctx.fillStyle = '#f5c518';
    ctx.beginPath();
    ctx.arc(0, -r * 0.38, r * 0.32, 0, Math.PI * 2);
    ctx.fill();

    // Red comb
    ctx.fillStyle = '#e03030';
    ctx.beginPath();
    ctx.arc(-4, -r * 0.62, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -r * 0.7, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(4, -r * 0.62, 4, 0, Math.PI * 2);
    ctx.fill();

    // Orange beak (triangle)
    ctx.fillStyle = '#e07800';
    ctx.beginPath();
    ctx.moveTo(r * 0.3, -r * 0.38);
    ctx.lineTo(r * 0.55, -r * 0.3);
    ctx.lineTo(r * 0.3, -r * 0.22);
    ctx.closePath();
    ctx.fill();

    // Black eye
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(r * 0.14, -r * 0.45, 3, 0, Math.PI * 2);
    ctx.fill();

    // White eye highlight
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(r * 0.18, -r * 0.48, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawWolves() {
    for (const wolf of this.wolves) {
      this.drawWolf(wolf);
    }
  }

  private drawWolf(wolf: Wolf) {
    const { ctx } = this;

    // Attack glow
    if (wolf.state === 'attacking') {
      const pulse = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.2 * pulse;
      ctx.fillStyle = '#ff8800';
      ctx.beginPath();
      ctx.arc(wolf.x, wolf.y, WOLF_SIZE * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(wolf.x, wolf.y);
    if (wolf.flipX) ctx.scale(-1, 1);

    const img = this.wolfImg;
    if (img && img.naturalWidth > 0) {
      ctx.drawImage(img, -WOLF_SIZE / 2, -WOLF_SIZE / 2, WOLF_SIZE, WOLF_SIZE);
    } else {
      this.drawWolfFallback();
    }

    ctx.restore();
  }

  private drawWolfFallback() {
    const { ctx } = this;
    const s = WOLF_SIZE;
    const r = s / 2;

    // Grey body
    ctx.fillStyle = '#888';
    ctx.beginPath();
    ctx.ellipse(0, 8, r * 0.7, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pointed ears
    ctx.fillStyle = '#888';
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.28);
    ctx.lineTo(-r * 0.38, -r * 0.65);
    ctx.lineTo(-r * 0.05, -r * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(r * 0.05, -r * 0.28);
    ctx.lineTo(r * 0.28, -r * 0.6);
    ctx.lineTo(r * 0.38, -r * 0.28);
    ctx.closePath();
    ctx.fill();

    // Grey head
    ctx.fillStyle = '#999';
    ctx.beginPath();
    ctx.arc(0, -r * 0.22, r * 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Snout
    ctx.fillStyle = '#bbb';
    ctx.beginPath();
    ctx.ellipse(r * 0.18, -r * 0.14, r * 0.2, r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Red menacing eye
    ctx.fillStyle = '#dd0000';
    ctx.beginPath();
    ctx.arc(-r * 0.06, -r * 0.3, 4, 0, Math.PI * 2);
    ctx.fill();

    // Black pupil
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(-r * 0.04, -r * 0.29, 2, 0, Math.PI * 2);
    ctx.fill();

    // Curved tail
    ctx.strokeStyle = '#777';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 4);
    ctx.quadraticCurveTo(-r * 0.9, -r * 0.4, -r * 0.65, -r * 0.55);
    ctx.stroke();
  }

  private drawExplosions() {
    const { ctx } = this;
    for (const ex of this.explosions) {
      const p = ex.progress;
      ctx.save();
      ctx.globalAlpha = 1 - p;

      // Expanding ring
      ctx.strokeStyle = '#ff8800';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, p * 70, 0, Math.PI * 2);
      ctx.stroke();

      // Inner burst shrinking circle
      const innerR = 28 + 5 - (28 + 5 - 5) * p; // from 33 down to 5
      ctx.fillStyle = '#ffcc00';
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, Math.max(0, innerR), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }
}
