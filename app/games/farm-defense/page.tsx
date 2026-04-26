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

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FarmDefensePage() {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<FarmDefenseGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  // Game UI state
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [score, setScore] = useState(0);
  const [chickens, setChickens] = useState(DEFAULT_SETTINGS.chickenCount);
  const [kills, setKills] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [gameWin, setGameWin] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [finalKills, setFinalKills] = useState(0);
  const [finalRoundSeconds, setFinalRoundSeconds] = useState(0);
  const [bgmMuted, setBgmMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);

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
    setChickens(s.chickenCount);
    setKills(0);
    setGameOver(false);
    setGameWin(false);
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
    audio.startBgMusic();
  }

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
      // Survival score: +1 every 10 seconds
      if (roundSecondsRef.current % 10 === 0) {
        gameRef.current?.addScore(1);
      }
      // Persist total every 10 s to avoid excessive writes
      if (totalSecondsRef.current % 10 === 0) {
        saveTotalSeconds(totalSecondsRef.current);
      }
      // Win condition: survived long enough
      const winSecs = settingsRef.current.winMinutes * 60;
      if (winSecs > 0 && roundSecondsRef.current >= winSecs) {
        gameRef.current?.stop();
        gameActiveRef.current = false;
        setFinalRoundSeconds(roundSecondsRef.current);
        setGameWin(true);
        audio.stopBgMusic();
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);


  function updateSetting<K extends keyof GameSettings>(key: K, value: GameSettings[K]) {
    const next = { ...settingsRef.current, [key]: value };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    if (gameRef.current) {
      gameRef.current.settings[key] = value;
      if (key === 'fenceMaxHp') gameRef.current.syncFenceMaxHp(value as number);
    }
    if (key === 'bgSwitchMinutes') colorFlash.updateInterval(value as number);
  }

  function toggleBgm() { audio.setBgmMuted(!audio.bgmMuted); setBgmMuted(audio.bgmMuted); }
  function toggleSfx() { audio.setSfxMuted(!audio.sfxMuted); setSfxMuted(audio.sfxMuted); }

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setSettingsOpen(p => !p); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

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

  return (
    <div className={styles.screen}>
      {/* Header */}
      <header className={styles.header}>
        <button className={styles.backBtn} onClick={handleBack}>← 返回</button>

        <div className={styles.gameInfo}>
          {/* Row 1: score / chickens / kills */}
          <div className={styles.statsRow}>
            <span>
              得分: <strong className={styles.statValue}>{score}</strong>
            </span>
            <span>
              🐔 <strong className={styles.statValue}>{chickens}</strong>
            </span>
            <span>
              击杀: <strong className={styles.statValue}>{kills}</strong>
            </span>
          </div>

          {/* Row 2: round time / total time / win countdown */}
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
            {settings.winMinutes > 0 && (
              <>
                <span className={styles.timeSep}>|</span>
                <span className={styles.timeItem}>
                  <span className={styles.timeLabel}>胜利倒计时</span>
                  <strong className={styles.winCountdown}>
                    {formatTime(Math.max(0, settings.winMinutes * 60 - roundSeconds))}
                  </strong>
                </span>
              </>
            )}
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
                label="小鸡数量"
                min={3} max={30} step={1}
                value={settings.chickenCount}
                onChange={(v) => updateSetting('chickenCount', v)}
              />
              <SettingSlider
                label="同时最多狼数"
                min={1} max={10} step={1}
                value={settings.maxWolves}
                onChange={(v) => updateSetting('maxWolves', v)}
              />
              <SettingSlider
                label="狼的速度 px/s"
                hint="数值越大狼跑得越快"
                min={40} max={200} step={10}
                value={settings.wolfSpeed}
                onChange={(v) => updateSetting('wolfSpeed', v)}
              />
              <SettingSlider
                label="栅栏血量"
                hint="需要攻击多少次才能破坏"
                min={3} max={10} step={1}
                value={settings.fenceMaxHp}
                onChange={(v) => updateSetting('fenceMaxHp', v)}
              />
              <SettingSlider
                label="背景切换间隔 分钟"
                min={1} max={30} step={1}
                value={settings.bgSwitchMinutes}
                onChange={(v) => updateSetting('bgSwitchMinutes', v)}
              />
              <SettingSlider
                label="胜利时间 分钟"
                hint="坚持这么多分钟即获胜（0 = 无限制）"
                min={0} max={60} step={1}
                value={settings.winMinutes}
                onChange={(v) => updateSetting('winMinutes', v)}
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

      {/* Win overlay */}
      {gameWin && (
        <div className={styles.winOverlay}>
          <div className={styles.winBox}>
            <h2 className={styles.winTitle}>农场保卫成功！</h2>
            <p className={styles.winSub}>坚持了 {settings.winMinutes} 分钟，所有小鸡都平安 🎉</p>
            <div className={styles.gameOverStats}>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>最终得分</span>
                <strong className={styles.gameOverValue}>{score}</strong>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>击杀狼</span>
                <strong className={styles.gameOverValue}>{kills}</strong>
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
