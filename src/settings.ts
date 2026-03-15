export interface GameSettings {
  maxBubbles: number;       // max simultaneous bubbles on screen
  bubbleRiseMs: number;     // ms for a bubble to cross the full screen height (lower = faster)
  maxMisses: number;        // escaped bubbles before game over; 0 = unlimited
  bgSwitchMinutes: number;  // minutes between background color flash
}

export const DEFAULT_SETTINGS: GameSettings = {
  maxBubbles: 5,
  bubbleRiseMs: 15000,
  maxMisses: 0,
  bgSwitchMinutes: 5,
};

const KEY = 'vt-settings';

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: GameSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}
