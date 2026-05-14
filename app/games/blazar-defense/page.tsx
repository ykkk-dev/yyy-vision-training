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
  const gameActiveRef   = useRef(false);
  const elapsedRef      = useRef(0);
  const settingsOpenRef = useRef(false);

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
      gameRef.current.fireOnce(); // correct tap → immediate beam shot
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
      if (!gameActiveRef.current || settingsOpenRef.current) return;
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
    settingsOpenRef.current = settingsOpen;
    if (settingsOpen) gameRef.current?.pause();
    else              gameRef.current?.resume();
  }, [settingsOpen]);

  const remaining = Math.max(0, VICTORY_SECONDS - elapsed);

  return (
    <div className={styles.screen}>
      {/* Left: battle area (canvas + HUD) */}
      <div className={styles.battleArea}>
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
      </div>{/* end battleArea */}

      {/* Right: number grid */}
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
            return (
              <button
                key={num}
                className={[
                  styles.cell,
                  clicked ? styles.cellClicked : '',
                  isWrong ? styles.cellWrong   : '',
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

      {/* Settings panel */}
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

      {/* Game over overlay */}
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

      {/* Victory overlay */}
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
