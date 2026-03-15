/**
 * Manages the periodic background color-flash effect.
 * Sequence every 0.5 s: 红→蓝→红蓝→红→蓝 (5-phase cycle), lasting 10 s total.
 * After 10 s the canvas returns to normal black/white stripes.
 */
class ColorFlashSystem {
  private _active = false;
  private startTime = 0;
  private timer = 0;
  private intervalMs = 5 * 60 * 1000;

  readonly flashDuration = 10_000; // 10 seconds

  /** Start (or restart) the repeating timer. */
  start(minutes: number): void {
    this.intervalMs = minutes * 60 * 1000;
    this.schedule();
  }

  /** Update the interval and reschedule (does not interrupt an active flash). */
  updateInterval(minutes: number): void {
    this.intervalMs = minutes * 60 * 1000;
    this.schedule();
  }

  stop(): void {
    clearTimeout(this.timer);
    this._active = false;
  }

  /** Manually trigger a flash (e.g. for testing). */
  trigger(): void {
    this._active = true;
    this.startTime = Date.now();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.trigger();
      this.schedule();
    }, this.intervalMs);
  }

  get isActive(): boolean {
    if (!this._active) return false;
    if (Date.now() - this.startTime >= this.flashDuration) {
      this._active = false;
      return false;
    }
    return true;
  }

  /**
   * Returns [r, g, b] for the current 0.5-s phase, or null when inactive.
   * Phase sequence (repeating): red, blue, red+blue, red, blue
   */
  getColor(): [number, number, number] | null {
    if (!this.isActive) return null;
    const elapsed = Date.now() - this.startTime;
    const phase = Math.floor(elapsed / 500) % 5;
    switch (phase) {
      case 0: case 3: return [210, 0, 0];        // red
      case 1: case 4: return [0, 20, 210];       // blue
      case 2:         return [160, 0, 210];      // red+blue = purple
      default:        return null;
    }
  }
}

export const colorFlash = new ColorFlashSystem();
