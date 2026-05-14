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

// Silence unused-import warnings until Task 2 uses them.
void colorFlash;
void audio;
