'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FlappyBlazarGame,
  loadSettings,
  saveSettings,
  loadTotalSeconds,
  saveTotalSeconds,
  loadHighScores,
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

const DIFFICULTY_LABELS = ['', '轻松', '普通', '困难', '极难', '地狱', '深渊', '炼狱', '混沌', '噩梦', '超神'];
const DIFFICULTY_DESCS  = [
  '',
  '间距宽，速度慢，通道基本平稳',
  '适中难度，轻微抖动',
  '间距收窄，速度加快，通道跳跃明显',
  '间距较小，速度较快，大幅随机跳跃',
  '最窄间距，极速，通道剧烈随机',
  '比地狱更密更快，没有喘息空间',
  '极窄通道，反应时间不足半秒',
  '屏幕几乎被柱子填满，精准到像素',
  '只有超人类反应才能存活',
  '理论上可以通过的最高难度',
];

export default function FlappyBlazarPage() {
  const router = useRouter();
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const gameRef     = useRef<FlappyBlazarGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  const [settings,     setSettings]     = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [score,        setScore]        = useState(0);
  const [highScores,   setHighScores]   = useState<Record<number, number>>({});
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

  // Derived: high score for whichever difficulty is currently selected
  const highScore = highScores[settings.difficulty] ?? 0;

  function announceNewRecord() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const ut = new SpeechSynthesisUtterance('恭喜严佑一小朋友创造了一个新纪录！');
    ut.lang   = 'zh-CN';
    ut.pitch  = 0.6;   // deep, heroic
    ut.rate   = 0.82;
    ut.volume = 1.0;
    const voices = window.speechSynthesis.getVoices();
    const zh = voices.find(v => v.lang === 'zh-CN') ?? voices.find(v => v.lang.startsWith('zh'));
    if (zh) ut.voice = zh;
    window.speechSynthesis.speak(ut);
  }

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

          const diff = settingsRef.current.difficulty;
          const hs   = loadHighScores();
          const prev = hs[diff] ?? 0;
          if (sc > prev) {
            saveHighScore(diff, sc);
            setHighScores(all => ({ ...all, [diff]: sc }));
            setIsNewRecord(true);
            announceNewRecord();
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
    const hs    = loadHighScores();
    const ts    = loadTotalSeconds();

    settingsRef.current = saved;
    setSettings(saved);
    setHighScores(hs);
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

  function handleSettingChange<K extends keyof GameSettings>(key: K, value: GameSettings[K]) {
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

              {/* Difficulty */}
              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>难度级别</label>
                <div className={styles.settingRow}>
                  <input
                    className={styles.slider}
                    type="range"
                    min={1} max={10} step={1}
                    value={settings.difficulty}
                    onChange={(e) => handleSettingChange('difficulty', +e.target.value)}
                  />
                  <span className={`${styles.settingVal} ${styles.difficultyVal}`}>
                    {settings.difficulty}
                  </span>
                </div>
                <div className={styles.difficultyMeta}>
                  <span className={styles.difficultyName}>{DIFFICULTY_LABELS[settings.difficulty]}</span>
                  <span className={styles.difficultyDesc}>{DIFFICULTY_DESCS[settings.difficulty]}</span>
                </div>
              </div>

              <div className={styles.divider} />

              {/* Mode */}
              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>游戏模式</label>
                <div className={styles.modeToggle}>
                  <button
                    className={`${styles.modeBtn} ${settings.mode === 'move' ? styles.modeBtnActive : ''}`}
                    onClick={() => handleSettingChange('mode', 'move')}
                  >
                    <span className={styles.modeBtnIcon}>🎯</span>
                    <span className={styles.modeBtnText}>移动模式</span>
                    <span className={styles.modeBtnSub}>鼠标/方向键</span>
                  </button>
                  <button
                    className={`${styles.modeBtn} ${settings.mode === 'gravity' ? styles.modeBtnActive : ''}`}
                    onClick={() => handleSettingChange('mode', 'gravity')}
                  >
                    <span className={styles.modeBtnIcon}>🪂</span>
                    <span className={styles.modeBtnText}>重力模式</span>
                    <span className={styles.modeBtnSub}>点击跳跃</span>
                  </button>
                </div>
              </div>

              {/* Mode-specific settings */}
              {settings.mode === 'move' && (
                <div className={styles.settingSection}>
                  <label className={styles.settingLabel}>鼠标跟随延迟</label>
                  <p className={styles.settingHint}>角色跟随鼠标的平滑程度（0 = 即时）</p>
                  <div className={styles.settingRow}>
                    <input className={styles.slider} type="range" min={0} max={1.5} step={0.05}
                      value={settings.followLag}
                      onChange={(e) => handleSettingChange('followLag', +e.target.value)} />
                    <span className={styles.settingVal}>
                      {settings.followLag === 0 ? '即时' : `${settings.followLag.toFixed(2)}s`}
                    </span>
                  </div>
                </div>
              )}

              {settings.mode === 'gravity' && (
                <div className={styles.settingSection}>
                  <label className={styles.settingLabel}>重力强度</label>
                  <p className={styles.settingHint}>下落加速度（越大下落越快）</p>
                  <div className={styles.settingRow}>
                    <input className={styles.slider} type="range" min={400} max={1800} step={50}
                      value={settings.gravityStrength}
                      onChange={(e) => handleSettingChange('gravityStrength', +e.target.value)} />
                    <span className={styles.settingVal}>{settings.gravityStrength}</span>
                  </div>
                </div>
              )}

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
