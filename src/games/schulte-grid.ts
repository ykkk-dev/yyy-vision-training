// ── Settings ──────────────────────────────────────────────────────────────────

export interface GameSettings {
  gridSize: number;        // 3 | 4 | 5 | 6 | 7
  showHint: boolean;       // pulse-glow the cell containing the next target
  bgSwitchMinutes: number; // minutes between background color flash
}

export const DEFAULT_SETTINGS: GameSettings = {
  gridSize: 5,
  showHint: false,
  bgSwitchMinutes: 5,
};

const SETTINGS_KEY = 'vt-schulte-settings';
const BEST_TIMES_KEY = 'vt-schulte-best-times';
const TOTAL_SECONDS_KEY = 'vt-schulte-total-seconds';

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

export function loadBestTimes(): Record<number, number> {
  try {
    const raw = localStorage.getItem(BEST_TIMES_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return {};
}

export function saveBestTimes(t: Record<number, number>): void {
  localStorage.setItem(BEST_TIMES_KEY, JSON.stringify(t));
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

// ── Grid State ────────────────────────────────────────────────────────────────

export type CellState = 'idle' | 'found' | 'wrong';

export interface GridCell {
  value: number;
  state: CellState;
}

export interface GameCallbacks {
  /** Called whenever grid/timer state changes — React should re-render. */
  onStateChange: () => void;
  /** Called when all cells are found. */
  onComplete: (elapsedMs: number, isNewBest: boolean) => void;
  /** Called on a correct tap. */
  onCorrect: () => void;
  /** Called on a wrong tap. */
  onWrong: () => void;
}

// ── Game Class ────────────────────────────────────────────────────────────────

export class SchulteGridGame {
  settings: GameSettings;
  grid: GridCell[] = [];
  current = 1;          // next number the player must find
  startTimeMs = 0;
  elapsedMs = 0;
  running = false;
  complete = false;

  private callbacks: GameCallbacks;
  private tickTimer = 0;
  private wrongTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private _pausedAt = 0;

  constructor(settings: GameSettings, callbacks: GameCallbacks) {
    this.settings = { ...settings };
    this.callbacks = callbacks;
  }

  start(): void {
    this.clearTimers();

    const count = this.settings.gridSize * this.settings.gridSize;
    const numbers = Array.from({ length: count }, (_, i) => i + 1);

    // Fisher-Yates shuffle
    for (let i = numbers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [numbers[i], numbers[j]] = [numbers[j]!, numbers[i]!];
    }

    this.grid = numbers.map(v => ({ value: v, state: 'idle' as CellState }));
    this.current = 1;
    this.startTimeMs = Date.now();
    this.elapsedMs = 0;
    this.running = true;
    this.complete = false;

    // Update elapsed every 100 ms for a smooth tenths-of-seconds display
    this.tickTimer = window.setInterval(() => {
      if (this.running) {
        this.elapsedMs = Date.now() - this.startTimeMs;
        this.callbacks.onStateChange();
      }
    }, 100);

    this.callbacks.onStateChange();
  }

  clickCell(index: number): void {
    if (!this.running || this.complete) return;
    const cell = this.grid[index];
    if (!cell || cell.state === 'found') return;

    if (cell.value === this.current) {
      // ── Correct ──────────────────────────────────────────────────────────
      // Clear any pending wrong-flash timer for this cell
      const wt = this.wrongTimers.get(index);
      if (wt !== undefined) {
        clearTimeout(wt);
        this.wrongTimers.delete(index);
      }

      cell.state = 'found';
      this.current++;
      this.callbacks.onCorrect();

      const total = this.settings.gridSize * this.settings.gridSize;
      if (this.current > total) {
        this.elapsedMs = Date.now() - this.startTimeMs;
        this.running = false;
        this.complete = true;
        clearInterval(this.tickTimer);

        const bestTimes = loadBestTimes();
        const prev = bestTimes[this.settings.gridSize];
        const isNewBest = !prev || this.elapsedMs < prev;
        if (isNewBest) {
          bestTimes[this.settings.gridSize] = this.elapsedMs;
          saveBestTimes(bestTimes);
        }
        this.callbacks.onComplete(this.elapsedMs, isNewBest);
        return;
      }
    } else {
      // ── Wrong ─────────────────────────────────────────────────────────────
      if (cell.state === 'wrong') return; // already flashing
      cell.state = 'wrong';
      this.callbacks.onWrong();

      const timer = setTimeout(() => {
        cell.state = 'idle';
        this.wrongTimers.delete(index);
        this.callbacks.onStateChange();
      }, 500);
      this.wrongTimers.set(index, timer);
    }

    this.callbacks.onStateChange();
  }

  private clearTimers(): void {
    clearInterval(this.tickTimer);
    for (const t of this.wrongTimers.values()) clearTimeout(t);
    this.wrongTimers.clear();
  }

  pause(): void {
    if (!this.running || this.complete) return;
    this.running = false;
    this._pausedAt = Date.now();
    clearInterval(this.tickTimer);
  }

  resume(): void {
    if (this.running || this.complete || this.grid.length === 0) return;
    // Shift startTimeMs forward by pause duration so elapsed time is accurate
    this.startTimeMs += Date.now() - this._pausedAt;
    this.running = true;
    this.tickTimer = window.setInterval(() => {
      if (this.running) {
        this.elapsedMs = Date.now() - this.startTimeMs;
        this.callbacks.onStateChange();
      }
    }, 100);
  }

  destroy(): void {
    this.clearTimers();
  }
}
