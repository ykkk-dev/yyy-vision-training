'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FlappyBlazarGame,
  loadSettings,
  saveSettings,
  loadTotalSeconds,
  saveTotalSeconds,
  loadHighScore,
  saveHighScore,
  DEFAULT_SETTINGS,
} from '@/src/games/flappy-blazar';
import type { GameSettings } from '@/src/games/flappy-blazar';
import { audio } from '@/src/audio';
import { colorFlash } from '@/src/color-flash';
import styles from './page.module.css';

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function FlappyBlazarPage() {
  const router = useRouter();
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const gameRef     = useRef<FlappyBlazarGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  const [settings,     setSettings]     = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [score,        setScore]        = useState(0);
  const [highScore,    setHighScore]    = useState(0);
  const [gameOver,     setGameOver]     = useState(false);
  const [finalScore,   setFinalScore]   = useState(0);
  const [isNewRecord,  setIsNewRecord]  = useState(false);
  const [bgmMuted,     setBgmMuted]     = useState(false);
  const [sfxMuted,     setSfxMuted]     = useState(false);

  const [roundSeconds, setRoundSeconds] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState(0);
  const roundSecondsRef = useRef(0);
  const totalSecondsRef = useRef(0);
  const gameActiveRef   = useRef(false);

  function launchGame(s: GameSettings) {
    if (!canvasRef.current) return;
    gameRef.current?.destroy();
    gameRef.current = null;

    setScore(0);
    setGameOver(false);
    setIsNewRecord(false);
    roundSecondsRef.current = 0;
    setRoundSeconds(0);
    gameActiveRef.current = true;

    const game = new FlappyBlazarGame(
      canvasRef.current,
      {
        onScoreChange: setScore,
        onGameOver: (sc) => {
          setFinalScore(sc);
          setGameOver(true);
          gameActiveRef.current = false;

          const hs = loadHighScore();
          const newRecord = sc > hs;
          if (newRecord) {
            saveHighScore(sc);
            setHighScore(sc);
            setIsNewRecord(true);
          }
          saveTotalSeconds(totalSecondsRef.current);
        },
      },
      s,
    );
    gameRef.current = game;
  }

  // Mount
  useEffect(() => {
    const saved = loadSettings();
    const hs    = loadHighScore();
    const ts    = loadTotalSeconds();

    settingsRef.current = saved;
    setSettings(saved);
    setHighScore(hs);
    totalSecondsRef.current = ts;
    setTotalSeconds(ts);

    audio.loadMutedState();
    setBgmMuted(audio.bgmMuted);
    setSfxMuted(audio.sfxMuted);

    launchGame(saved);

    const timer = setInterval(() => {
      if (!gameActiveRef.current) return;
      roundSecondsRef.current++;
      totalSecondsRef.current++;
      setRoundSeconds(roundSecondsRef.current);
      setTotalSeconds(totalSecondsRef.current);
    }, 1000);

    return () => {
      clearInterval(timer);
      gameRef.current?.destroy();
      gameRef.current = null;
      colorFlash.stop();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ESC toggles settings
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(prev => !prev);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Pause / resume when settings panel opens / closes
  useEffect(() => {
    if (settingsOpen) gameRef.current?.pause();
    else              gameRef.current?.resume();
  }, [settingsOpen]);

  function handleSettingChange(key: keyof GameSettings, value: number) {
    const next = { ...settingsRef.current, [key]: value };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    if (gameRef.current) {
      gameRef.current.settings = next;
      if (key === 'bgSwitchMinutes') colorFlash.updateInterval(next.bgSwitchMinutes);
    }
  }

  function handleRestart() {
    roundSecondsRef.current = 0;
    setRoundSeconds(0);
    gameActiveRef.current = true;
    launchGame(settingsRef.current);
  }

  function toggleBgm() {
    const next = !audio.bgmMuted;
    audio.setBgmMuted(next);
    setBgmMuted(next);
  }

  function toggleSfx() {
    const next = !audio.sfxMuted;
    audio.setSfxMuted(next);
    setSfxMuted(next);
  }

  function closeSettings() { setSettingsOpen(false); }

  return (
    <div className={styles.screen}>
      <canvas ref={canvasRef} className={styles.canvas} />

      {/* Header */}
      <div className={styles.header}>
        <button
          className={styles.backBtn}
          onClick={() => { gameRef.current?.destroy(); router.push('/'); }}
        >
          ← 返回
        </button>

        <div className={styles.gameInfo}>
          <div className={styles.statsRow}>
            <span>得分 <span className={styles.statValue}>{score}</span></span>
            <span>最高 <span className={styles.statValue}>{highScore}</span></span>
          </div>
          <div className={styles.timeRow}>
            <span className={styles.timeItem}>
              <span className={styles.timeLabel}>本轮</span>
              <span className={styles.timeValue}>{formatTime(roundSeconds)}</span>
            </span>
            <span className={styles.timeSep}>·</span>
            <span className={styles.timeItem}>
              <span className={styles.timeLabel}>累计</span>
              <span className={styles.timeValue}>{formatTime(totalSeconds)}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Settings button */}
      <button className={styles.settingsBtn} onClick={() => setSettingsOpen(true)}>⚙</button>

      {/* Settings panel */}
      {settingsOpen && (
        <>
          <div className={styles.backdrop} onClick={closeSettings} />
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <span className={styles.panelTitle}>游戏设置</span>
              <button className={styles.closeBtn} onClick={closeSettings}>✕</button>
            </div>
            <div className={styles.panelBody}>

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>通道间距</label>
                <p className={styles.settingHint}>柱子之间的空隙大小（越大越容易）</p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={120} max={420} step={10}
                    value={settings.pipeGap}
                    onChange={(e) => handleSettingChange('pipeGap', +e.target.value)} />
                  <span className={styles.settingVal}>{settings.pipeGap}px</span>
                </div>
              </div>

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>柱子间隔</label>
                <p className={styles.settingHint}>两根柱子之间的时间（越长越稀疏）</p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={1200} max={4000} step={100}
                    value={settings.pipeInterval}
                    onChange={(e) => handleSettingChange('pipeInterval', +e.target.value)} />
                  <span className={styles.settingVal}>{(settings.pipeInterval / 1000).toFixed(1)}s</span>
                </div>
              </div>

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>柱子速度</label>
                <p className={styles.settingHint}>障碍物横向移动速度</p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={100} max={400} step={20}
                    value={settings.pipeSpeed}
                    onChange={(e) => handleSettingChange('pipeSpeed', +e.target.value)} />
                  <span className={styles.settingVal}>{settings.pipeSpeed}</span>
                </div>
              </div>

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>重力强度</label>
                <p className={styles.settingHint}>
                  {settings.gravity === 0
                    ? '无重力模式：↑↓方向键 / 鼠标控制'
                    : '下落加速度（0 = 无重力，用方向键/鼠标控制）'}
                </p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={0} max={1500} step={50}
                    value={settings.gravity}
                    onChange={(e) => handleSettingChange('gravity', +e.target.value)} />
                  <span className={styles.settingVal}>{settings.gravity === 0 ? '无重力' : settings.gravity}</span>
                </div>
              </div>

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>鼠标跟随延迟</label>
                <p className={styles.settingHint}>无重力模式下角色跟随鼠标的平滑程度（0 = 即时）</p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={0} max={1.5} step={0.05}
                    value={settings.followLag}
                    onChange={(e) => handleSettingChange('followLag', +e.target.value)} />
                  <span className={styles.settingVal}>
                    {settings.followLag === 0 ? '即时' : `${settings.followLag.toFixed(2)}s`}
                  </span>
                </div>
              </div>

              <div className={styles.divider} />

              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>色彩闪烁间隔</label>
                <p className={styles.settingHint}>弱视刺激间隔（分钟）</p>
                <div className={styles.settingRow}>
                  <input className={styles.slider} type="range" min={1} max={10} step={1}
                    value={settings.bgSwitchMinutes}
                    onChange={(e) => handleSettingChange('bgSwitchMinutes', +e.target.value)} />
                  <span className={styles.settingVal}>{settings.bgSwitchMinutes} min</span>
                </div>
              </div>

              <div className={styles.divider} />

              <div className={styles.soundRow}>
                <span className={styles.soundLabel}>背景音乐</span>
                <button
                  className={`${styles.soundBtn} ${bgmMuted ? styles.soundMuted : ''}`}
                  onClick={toggleBgm}
                >
                  {bgmMuted ? '🔇 已关闭' : '🎵 开启'}
                </button>
              </div>
              <div className={styles.soundRow} style={{ marginTop: '0.6rem' }}>
                <span className={styles.soundLabel}>音效</span>
                <button
                  className={`${styles.soundBtn} ${sfxMuted ? styles.soundMuted : ''}`}
                  onClick={toggleSfx}
                >
                  {sfxMuted ? '🔇 已关闭' : '🔊 开启'}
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
            {isNewRecord && (
              <div className={styles.trophyRow}>
                <span className={styles.trophyIcon}>🏆</span>
                <span className={styles.trophyLabel}>新纪录！</span>
              </div>
            )}
            <div className={styles.gameOverTitle}>撞上去了！</div>
            <div className={styles.gameOverSub}>布莱泽奥特曼 · Flappy Blazar</div>
            <div className={styles.gameOverStats}>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>得分</span>
                <span className={styles.gameOverValue}>{finalScore}</span>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>最高分</span>
                <span className={styles.gameOverValue}>{highScore}</span>
              </div>
              <div className={styles.gameOverStatItem}>
                <span className={styles.gameOverStatLabel}>本轮时间</span>
                <span className={styles.gameOverValue}>{formatTime(roundSeconds)}</span>
              </div>
            </div>
            <div className={styles.gameOverBtns}>
              <button className={styles.restartBtn} onClick={handleRestart}>再来一局</button>
              <button
                className={styles.menuBtn}
                onClick={() => { gameRef.current?.destroy(); router.push('/'); }}
              >
                返回菜单
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
