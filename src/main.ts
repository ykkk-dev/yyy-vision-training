import './style.css';
import { BubblePopGame } from './games/bubble-pop';
import { audio } from './audio';

const menuScreen = document.getElementById('menu-screen')!;
const gameScreen = document.getElementById('game-screen')!;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const scoreEl = document.getElementById('score')!;
const comboEl = document.getElementById('combo')!;
const gameOverEl = document.getElementById('game-over')!;
const finalScoreEl = document.getElementById('final-score')!;
const finalComboEl = document.getElementById('final-combo')!;
const backBtn = document.getElementById('back-btn')!;
const restartBtn = document.getElementById('restart-btn')!;
const menuBtn = document.getElementById('menu-btn')!;
const soundToggle = document.getElementById('sound-toggle')!;

let currentGame: BubblePopGame | null = null;
let currentMaxCombo = 0;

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
  soundToggle.textContent = audio.muted ? '🔇' : '🔊';
  soundToggle.classList.toggle('muted', audio.muted);
  soundToggle.title = audio.muted ? '点击开启音效' : '点击关闭音效';
}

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
    });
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
