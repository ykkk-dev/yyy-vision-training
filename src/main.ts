import './style.css';
import { BubblePopGame } from './games/bubble-pop';
import { audio } from './audio';
import { colorFlash } from './color-flash';
import { loadSettings, saveSettings } from './settings';
import type { GameSettings } from './settings';

// ── DOM refs ──────────────────────────────────────────────────────────────────
const menuScreen    = document.getElementById('menu-screen')!;
const gameScreen    = document.getElementById('game-screen')!;
const canvas        = document.getElementById('game-canvas') as HTMLCanvasElement;
const scoreEl       = document.getElementById('score')!;
const comboEl       = document.getElementById('combo')!;
const gameOverEl    = document.getElementById('game-over')!;
const finalScoreEl  = document.getElementById('final-score')!;
const finalComboEl  = document.getElementById('final-combo')!;
const backBtn       = document.getElementById('back-btn')!;
const restartBtn    = document.getElementById('restart-btn')!;
const menuBtn       = document.getElementById('menu-btn')!;

// Settings panel
const settingsBtn      = document.getElementById('settings-btn')!;
const settingsPanel    = document.getElementById('settings-panel')!;
const settingsBackdrop = document.getElementById('settings-backdrop')!;
const settingsClose    = document.getElementById('settings-close')!;

const sliderMaxBubbles  = document.getElementById('set-max-bubbles') as HTMLInputElement;
const valMaxBubbles     = document.getElementById('set-max-bubbles-val')!;
const sliderBubbleSpeed = document.getElementById('set-bubble-speed') as HTMLInputElement;
const valBubbleSpeed    = document.getElementById('set-bubble-speed-val')!;
const sliderMaxMisses   = document.getElementById('set-max-misses') as HTMLInputElement;
const valMaxMisses      = document.getElementById('set-max-misses-val')!;
const sliderBgSwitch    = document.getElementById('set-bg-switch') as HTMLInputElement;
const valBgSwitch       = document.getElementById('set-bg-switch-val')!;

// Sound toggle (now inside settings panel)
const soundToggle = document.getElementById('sound-toggle')!;
const soundIcon   = document.getElementById('sound-icon')!;
const soundLabel  = document.getElementById('sound-label')!;

// BG flash overlay
const bgFlashOverlay = document.getElementById('bg-flash-overlay')!;

// ── State ─────────────────────────────────────────────────────────────────────
let settings: GameSettings = loadSettings();
let currentGame: BubblePopGame | null = null;
let currentMaxCombo = 0;

// ── Apply loaded settings to UI sliders ───────────────────────────────────────
sliderMaxBubbles.value  = String(settings.maxBubbles);
valMaxBubbles.textContent = String(settings.maxBubbles);

sliderBubbleSpeed.value = String(settings.bubbleRiseMs);
valBubbleSpeed.textContent = String(settings.bubbleRiseMs);

sliderMaxMisses.value   = String(settings.maxMisses);
valMaxMisses.textContent = String(settings.maxMisses);

sliderBgSwitch.value    = String(settings.bgSwitchMinutes);
valBgSwitch.textContent = String(settings.bgSwitchMinutes);

// ── Audio init ────────────────────────────────────────────────────────────────
audio.loadMutedState();
updateSoundToggleUI();

soundToggle.addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  updateSoundToggleUI();
  if (!audio.muted) audio.startBgMusic();
  else audio.stopBgMusic();
});

function updateSoundToggleUI() {
  const muted = audio.muted;
  soundIcon.textContent  = muted ? '🔇' : '🔊';
  soundLabel.textContent = muted ? '已关闭' : '已开启';
  soundToggle.classList.toggle('muted', muted);
  soundToggle.title = muted ? '点击开启音效' : '点击关闭音效';
}

// ── Color-flash timer ─────────────────────────────────────────────────────────
colorFlash.start(settings.bgSwitchMinutes);

// rAF loop: apply flash overlay to menu screen background
(function rafFlash() {
  requestAnimationFrame(rafFlash);
  const isMenu = menuScreen.classList.contains('active');
  const color  = colorFlash.getColor();
  if (color && isMenu) {
    const [r, g, b] = color;
    bgFlashOverlay.style.background = `rgba(${r}, ${g}, ${b}, 0.45)`;
  } else {
    bgFlashOverlay.style.background = '';
  }
})();

// ── Settings panel ────────────────────────────────────────────────────────────
function openSettings() {
  settingsPanel.classList.remove('hidden');
  settingsBackdrop.classList.remove('hidden');
  // Trigger CSS transition on next paint
  requestAnimationFrame(() => settingsPanel.classList.add('open'));
}

function closeSettings() {
  settingsPanel.classList.remove('open');
  settingsBackdrop.classList.add('hidden');
  settingsPanel.addEventListener('transitionend', () => {
    if (!settingsPanel.classList.contains('open')) {
      settingsPanel.classList.add('hidden');
    }
  }, { once: true });
}

settingsBtn.addEventListener('click', openSettings);
settingsClose.addEventListener('click', closeSettings);
settingsBackdrop.addEventListener('click', closeSettings);

// Slider wiring — update settings & live-patch current game
sliderMaxBubbles.addEventListener('input', () => {
  settings.maxBubbles = Number(sliderMaxBubbles.value);
  valMaxBubbles.textContent = sliderMaxBubbles.value;
  if (currentGame) currentGame.settings.maxBubbles = settings.maxBubbles;
  saveSettings(settings);
});

sliderBubbleSpeed.addEventListener('input', () => {
  settings.bubbleRiseMs = Number(sliderBubbleSpeed.value);
  valBubbleSpeed.textContent = sliderBubbleSpeed.value;
  if (currentGame) currentGame.settings.bubbleRiseMs = settings.bubbleRiseMs;
  saveSettings(settings);
});

sliderMaxMisses.addEventListener('input', () => {
  settings.maxMisses = Number(sliderMaxMisses.value);
  valMaxMisses.textContent = sliderMaxMisses.value;
  if (currentGame) currentGame.settings.maxMisses = settings.maxMisses;
  saveSettings(settings);
});

sliderBgSwitch.addEventListener('input', () => {
  settings.bgSwitchMinutes = Number(sliderBgSwitch.value);
  valBgSwitch.textContent = sliderBgSwitch.value;
  colorFlash.updateInterval(settings.bgSwitchMinutes);
  saveSettings(settings);
});

// ── Navigation ────────────────────────────────────────────────────────────────
function showMenu() {
  currentGame?.destroy();
  currentGame = null;
  menuScreen.classList.add('active');
  gameScreen.style.display = 'none';
  gameOverEl.classList.add('hidden');
  if (!audio.muted) audio.startBgMusic();
}

function startGame(gameId: string) {
  menuScreen.classList.remove('active');
  gameScreen.style.display = 'flex';
  gameOverEl.classList.add('hidden');

  scoreEl.textContent = '0';
  comboEl.textContent = '0';
  currentMaxCombo = 0;

  if (!audio.muted) audio.startBgMusic();

  if (gameId === 'bubble-pop') {
    currentGame = new BubblePopGame(canvas, {
      onScoreChange: (s) => { scoreEl.textContent = String(s); },
      onComboChange: (c) => {
        comboEl.textContent = String(c);
        if (c > currentMaxCombo) currentMaxCombo = c;
        comboEl.parentElement!.style.color = c >= 5 ? '#ff6600' : c >= 3 ? '#ffcc00' : '#00ff88';
      },
      onGameOver: (score, maxCombo) => {
        finalScoreEl.textContent = String(score);
        finalComboEl.textContent = String(maxCombo);
        gameOverEl.classList.remove('hidden');
        audio.stopBgMusic();
        audio.playGameOver();
      },
      onPop: (combo) => {
        audio.playPop(combo);
        if (combo === 3 || combo === 5 || combo % 10 === 0) audio.playCombo(combo);
      },
      onMiss: () => audio.playMiss(),
    }, settings);
    currentGame.start();
  }
}

// ── Event listeners ───────────────────────────────────────────────────────────
document.querySelectorAll('.play-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    const gameId = (e.target as HTMLElement).dataset.game!;
    startGame(gameId);
  });
});

backBtn.addEventListener('click', showMenu);
menuBtn.addEventListener('click', showMenu);
restartBtn.addEventListener('click', () => {
  currentGame?.destroy();
  currentGame = null;
  gameOverEl.classList.add('hidden');
  startGame('bubble-pop');
});

// Start bg music on first user interaction (autoplay policy)
document.addEventListener('click', () => {
  if (!audio.muted) audio.startBgMusic();
}, { once: true });
