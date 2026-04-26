'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BubblePopGame,
  loadSettings,
  saveSettings,
  loadTotalSeconds,
  saveTotalSeconds,
  DEFAULT_SETTINGS,
} from '@/src/games/bubble-pop';
import type { GameSettings } from '@/src/games/bubble-pop';
import { audio } from '@/src/audio';
import { colorFlash } from '@/src/color-flash';
import styles from './page.module.css';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function BubblePopPage() {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<BubblePopGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  // Game UI state
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [missed, setMissed] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [finalCombo, setFinalCombo] = useState(0);
  const [finalMissed, setFinalMissed] = useState(0);
  const [bgmMuted, setBgmMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [flashColor, setFlashColor] = useState<[number, number, number] | null>(null);

  // Time tracking state
  const [roundSeconds, setRoundSeconds] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState(0);

  // Refs for time tracking (avoid stale closures in setInterval)
  const roundSecondsRef = useRef(0);
  const totalSecondsRef = useRef(0);
  const gameActiveRef = useRef(false); // false when game-over screen is showing

  // Launch (or re-launch) the game
  function launchGame(s: GameSettings) {
    if (!canvasRef.current) return;
    gameRef.current?.destroy();
    gameRef.current = null;

    setScore(0);
    setCombo(0);
    setMissed(0);
    setGameOver(false);
    roundSecondsRef.current = 0;
    setRoundSeconds(0);
    gameActiveRef.current = true;

    const game = new BubblePopGame(
      canvasRef.current,
      {
        onScoreChange: setScore,
        onComboChange: setCombo,
        onMissedChange: setMissed,
        onGameOver: (sc, mc) => {
          // Snapshot the current missed count for the game-over screen
          setFinalScore(sc);
          setFinalCombo(mc);
          setFinalMissed(missedSnapshot.current);
          setFinalRoundSeconds(roundSecondsRef.current);
          setGameOver(true);
          gameActiveRef.current = false;
          audio.stopBgMusic();
          audio.playGameOver();
        },
        onPop: (c) => {
          audio.playPop(c);
          if (c === 3 || c === 5 || c % 10 === 0) audio.playCombo(c);
        },
        onMiss: () => audio.playMiss(),
      },
      s,
    );

    game.start();
    gameRef.current = game;
    audio.startBgMusic();
  }

  // We need to snapshot missed count at game-over time — track it in a ref
  const missedSnapshot = useRef(0);
  useEffect(() => {
    missedSnapshot.current = missed;
  }, [missed]);

  const [finalRoundSeconds, setFinalRoundSeconds] = useState(0);

  // Mount: load settings, audio, start game, start flash
  useEffect(() => {
    audio.loadMutedState();
    setBgmMuted(audio.bgmMuted);
    setSfxMuted(audio.sfxMuted);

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

  // Second-by-second timer (runs for the entire component lifetime)
  useEffect(() => {
    const id = setInterval(() => {
      if (!gameActiveRef.current) return;
      roundSecondsRef.current++;
      totalSecondsRef.current++;
      setRoundSeconds(roundSecondsRef.current);
      setTotalSeconds(totalSecondsRef.current);
      // Persist total every 10 s to avoid excessive writes
      if (totalSecondsRef.current % 10 === 0) {
        saveTotalSeconds(totalSecondsRef.current);
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // rAF loop for flash overlay colour
  useEffect(() => {
    let frame: number;
    const tick = () => {
      setFlashColor(colorFlash.getColor());
      frame = requestAnimationFrame(tick);
    };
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

  function toggleBgm() {
    audio.setBgmMuted(!audio.bgmMuted);
    setBgmMuted(audio.bgmMuted);
  }
  function toggleSfx() {
    audio.setSfxMuted(!audio.sfxMuted);
    setSfxMuted(audio.sfxMuted);
  }

  // ESC toggles settings
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setSettingsOpen(p => !p); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // Pause / resume on settings open / close
  useEffect(() => {
    if (settingsOpen) gameRef.current?.pause();
    else              gameRef.current?.resume();
  }, [settingsOpen]);

  function handleBack() {
    saveTotalSeconds(totalSecondsRef.current);
    gameRef.current?.destroy();
    audio.stopBgMusic();
    router.push('/');
  }

  function handleRestart() {
    launchGame(settingsRef.current);
  }

  const maxMisses = settings.maxMisses;
  const missRatio = maxMisses > 0 ? missed / maxMisses : 0;
  const missColor = missRatio >= 0.8 ? '#ff3333' : missRatio >= 0.5 ? '#ff9900' : '#00ff88';
  const comboColor = combo >= 5 ? '#ff6600' : combo >= 3 ? '#ffcc00' : '#00ff88';

  return (
    <div className={styles.screen}>
      {/* Background flash overlay */}
      {flashColor && (
        <div
          className={styles.flashOverlay}
          style={{ background: `rgba(${flashColor[0]},${flashColor[1]},${flashColor[2]},0.45)` }}
        />
      )}

      {/* Header */}
      <header className={styles.header}>
        <button className={styles.backBtn} onClick={handleBack}>← 返回</button>

        <div className={styles.gameInfo}>
          {/* Row 1: score / miss / combo */}
          <div className={styles.statsRow}>
            <span>
              得分: <strong className={styles.statValue}>{score}</strong>
            </span>
            <span>
              Miss:{' '}
              <strong className={styles.statValue} style={{ color: missColor }}>
                {missed}
              </strong>
              {maxMisses > 0 && (
                <span className={styles.statMax}>/{maxMisses}</span>
              )}
            </span>
            <span>
              连击: <strong className={styles.statValue} style={{ color: comboColor }}>{combo}</strong>
            </span>
          </div>

          {/* Row 2: round time / total time */}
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

      {/* Canvas */}
      <canvas ref={canvasRef} className={styles.canvas} />

      {/* Settings button */}
      <button
        className={styles.settingsBtn}
        onClick={() => setSettingsOpen(true)}
        title="游戏设置"
        aria-label="游戏设置"
      >
        ⚙
      </button>

      {/* Settings panel */}
      {settingsOpen && (
        <>
          <div className={styles.backdrop} onClick={() => setSettingsOpen(false)} />
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h3 className={styles.panelTitle}>游戏设置</h3>
              <button className={styles.closeBtn} onClick={() => setSettingsOpen(false)}>✕</button>
            </div>

            <div className={styles.panelBody}>
              <SettingSlider
                label="同屏最多气泡数"
                min={1} max={20} step={1}
                value={settings.maxBubbles}
                onChange={(v) => updateSetting('maxBubbles', v)}
              />
              <SettingSlider
                label="气泡上升时长 (ms)"
                hint="数值越小，速度越快"
                min={3000} max={30000} step={1000}
                value={settings.bubbleRiseMs}
                onChange={(v) => updateSetting('bubbleRiseMs', v)}
              />
              <SettingSlider
                label="错过泡泡结束游戏"
                hint="达到此数量即游戏结束"
                min={5} max={100} step={1}
                value={settings.maxMisses}
                onChange={(v) => updateSetting('maxMisses', v)}
              />
              <SettingSlider
                label="背景切换间隔 (分钟)"
                min={1} max={30} step={1}
                value={settings.bgSwitchMinutes}
                onChange={(v) => updateSetting('bgSwitchMinutes', v)}
              />

              <div className={styles.divider} />

              <div className={styles.soundRow}>
                <span className={styles.soundLabel}>背景音乐</span>
                <button className={`${styles.soundBtn} ${bgmMuted ? styles.soundMuted : ''}`} onClick={toggleBgm}>
                  <span>{bgmMuted ? '🔇' : '🎵'}</span>
                  <span>{bgmMuted ? '已关闭' : '已开启'}</span>
                </button>
              </div>
              <div className={styles.soundRow} style={{ marginTop: '0.6rem' }}>
                <span className={styles.soundLabel}>音效</span>
                <button className={`${styles.soundBtn} ${sfxMuted ? styles.soundMuted : ''}`} onClick={toggleSfx}>
                  <span>{sfxMuted ? '🔇' : '🔊'}</span>
                  <span>{sfxMuted ? '已关闭' : '已开启'}</span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Game over overlay */}
      {gameOver && (
        <div className={styles.gameOverOverlay}>
          <div className={styles.gameOverBox}>
            <h2 className={styles.gameOverTitle}>游戏结束！</h2>
            <div className={styles.gameOverStats}>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>最终得分</span>
                <strong className={styles.gameOverValue}>{finalScore}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>最高连击</span>
                <strong className={styles.gameOverValue}>{finalCombo}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>错过气泡</span>
                <strong className={styles.gameOverValue}>{finalMissed}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>本局时长</span>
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

// ── Settings slider helper ─────────────────────────────────────────────────────

function SettingSlider({
  label,
  hint,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className={styles.settingSection}>
      <label className={styles.settingLabel}>{label}</label>
      {hint && <div className={styles.settingHint}>{hint}</div>}
      <div className={styles.settingRow}>
        <input
          type="range"
          className={styles.slider}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className={styles.settingVal}>{value}</span>
      </div>
    </div>
  );
}
