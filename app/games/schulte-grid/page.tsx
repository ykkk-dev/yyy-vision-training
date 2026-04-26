'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  SchulteGridGame,
  loadSettings,
  saveSettings,
  loadBestTimes,
  loadTotalSeconds,
  saveTotalSeconds,
  DEFAULT_SETTINGS,
} from '@/src/games/schulte-grid';
import type { GameSettings } from '@/src/games/schulte-grid';
import { audio } from '@/src/audio';
import { colorFlash } from '@/src/color-flash';
import styles from './page.module.css';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Format elapsed milliseconds as M:SS.t (tenths of a second). */
function formatElapsed(ms: number): string {
  const totalTenths = Math.floor(ms / 100);
  const tenths = totalTenths % 10;
  const totalSecs = Math.floor(totalTenths / 10);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/** Format total seconds as H:MM:SS or MM:SS. */
function formatTotal(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SchulteGridPage() {
  const router = useRouter();

  const gameRef = useRef<SchulteGridGame | null>(null);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);

  // Lightweight re-render trigger (game calls this on every state change)
  const [tick, setTick] = useState(0);
  const forceUpdate = useCallback(() => setTick(t => t + 1), []);

  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bgmMuted, setBgmMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [flashColor, setFlashColor] = useState<[number, number, number] | null>(null);

  // Completion overlay state
  const [completionData, setCompletionData] = useState<{
    elapsedMs: number;
    isNewBest: boolean;
    bestMs: number;
  } | null>(null);

  // Time tracking
  const totalSecondsRef = useRef(0);
  const gameActiveRef = useRef(false);
  const [totalSeconds, setTotalSeconds] = useState(0);

  // Wrong-tap visual feedback per cell index
  const [shakingCell, setShakingCell] = useState<number | null>(null);

  function launchGame(s: GameSettings) {
    gameRef.current?.destroy();
    gameRef.current = null;

    setCompletionData(null);
    setShakingCell(null);
    gameActiveRef.current = true;

    const game = new SchulteGridGame(s, {
      onStateChange: forceUpdate,
      onComplete: (elapsedMs, isNewBest) => {
        const bestTimes = loadBestTimes();
        const bestMs = bestTimes[s.gridSize] ?? elapsedMs;
        setCompletionData({ elapsedMs, isNewBest, bestMs });
        gameActiveRef.current = false;
        audio.stopBgMusic();
        audio.playGameOver();
      },
      onCorrect: () => audio.playPop(1),
      onWrong: () => audio.playMiss(),
    });

    game.start();
    gameRef.current = game;
    audio.startBgMusic();
  }

  // Mount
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

  // Second-by-second total-time ticker
  useEffect(() => {
    const id = setInterval(() => {
      if (!gameActiveRef.current) return;
      totalSecondsRef.current++;
      setTotalSeconds(totalSecondsRef.current);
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
    if (gameRef.current) {
      gameRef.current.settings[key] = value;
    }
    if (key === 'bgSwitchMinutes') colorFlash.updateInterval(value as number);
  }

  function handleGridSizeChange(size: number) {
    const next = { ...settingsRef.current, gridSize: size };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    // Changing grid size restarts the game
    setSettingsOpen(false);
    launchGame(next);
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

  const game = gameRef.current;
  const bestTimes = loadBestTimes();
  const bestMs = bestTimes[settings.gridSize];

  // Derived: index of the cell containing the next target (for hint mode)
  let hintIndex = -1;
  if (game && settings.showHint && game.running) {
    hintIndex = game.grid.findIndex(c => c.value === game.current && c.state === 'idle');
  }

  return (
    <div className={styles.screen}>
      {/* Background flash overlay */}
      {flashColor && (
        <div
          className={styles.flashOverlay}
          style={{ background: `rgba(${flashColor[0]},${flashColor[1]},${flashColor[2]},0.40)` }}
        />
      )}

      {/* Header */}
      <header className={styles.header}>
        <button className={styles.backBtn} onClick={handleBack}>← 返回</button>

        <div className={styles.centerInfo}>
          {game && game.running && (
            <>
              <span className={styles.targetLabel}>找</span>
              <span className={styles.targetNumber}>{game.current}</span>
            </>
          )}
        </div>

        <div className={styles.rightInfo}>
          <div className={styles.timerRow}>
            <span className={styles.timerLabel}>本局</span>
            <span className={styles.timerValue}>
              {game ? formatElapsed(game.elapsedMs) : '0:00.0'}
            </span>
          </div>
          {bestMs !== undefined && (
            <div className={styles.timerRow}>
              <span className={styles.timerLabel}>最佳</span>
              <span className={styles.timerBest}>{formatElapsed(bestMs)}</span>
            </div>
          )}
          <div className={styles.timerRow}>
            <span className={styles.timerLabel}>累计</span>
            <span className={styles.timerTotal}>{formatTotal(totalSeconds)}</span>
          </div>
        </div>
      </header>

      {/* Grid */}
      {game && (
        <main className={styles.gridWrapper}>
          <div
            className={styles.grid}
            style={{ '--grid-size': settings.gridSize } as React.CSSProperties}
          >
            {game.grid.map((cell, i) => (
              <button
                key={i}
                className={[
                  styles.cell,
                  cell.state === 'found' ? styles.cellFound : '',
                  cell.state === 'wrong' ? styles.cellWrong : '',
                  i === hintIndex ? styles.cellHint : '',
                ].join(' ')}
                onClick={() => {
                  game.clickCell(i);
                  if (game.grid[i]?.state === 'wrong') {
                    setShakingCell(i);
                    setTimeout(() => setShakingCell(null), 500);
                  }
                }}
                disabled={cell.state === 'found'}
                aria-label={`数字 ${cell.value}`}
              >
                <span
                  className={[
                    styles.cellNumber,
                    shakingCell === i ? styles.shake : '',
                  ].join(' ')}
                >
                  {cell.state === 'found' ? '✓' : cell.value}
                </span>
              </button>
            ))}
          </div>
        </main>
      )}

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

              {/* Grid size */}
              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>方格大小</label>
                <div className={styles.settingHint}>数字越大难度越高</div>
                <div className={styles.sizeButtons}>
                  {[3, 4, 5, 6, 7].map(n => (
                    <button
                      key={n}
                      className={[
                        styles.sizeBtn,
                        settings.gridSize === n ? styles.sizeBtnActive : '',
                      ].join(' ')}
                      onClick={() => handleGridSizeChange(n)}
                    >
                      {n}×{n}
                    </button>
                  ))}
                </div>
                {bestTimes[settings.gridSize] !== undefined && (
                  <div className={styles.settingBest}>
                    当前难度最佳: {formatElapsed(bestTimes[settings.gridSize]!)}
                  </div>
                )}
              </div>

              {/* Hint toggle */}
              <div className={styles.settingSection}>
                <label className={styles.settingLabel}>目标提示</label>
                <div className={styles.settingHint}>高亮显示下一个需要点击的数字</div>
                <button
                  className={[styles.toggleBtn, settings.showHint ? styles.toggleOn : ''].join(' ')}
                  onClick={() => updateSetting('showHint', !settings.showHint)}
                >
                  {settings.showHint ? '已开启' : '已关闭'}
                </button>
              </div>

              <SettingSlider
                label="背景切换间隔 (分钟)"
                min={1}
                max={30}
                step={1}
                value={settings.bgSwitchMinutes}
                onChange={(v) => updateSetting('bgSwitchMinutes', v)}
              />

              <div className={styles.divider} />

              <div className={styles.soundRow}>
                <span className={styles.soundLabel}>背景音乐</span>
                <button className={[styles.soundBtn, bgmMuted ? styles.soundMuted : ''].join(' ')} onClick={toggleBgm}>
                  <span>{bgmMuted ? '🔇' : '🎵'}</span>
                  <span>{bgmMuted ? '已关闭' : '已开启'}</span>
                </button>
              </div>
              <div className={styles.soundRow} style={{ marginTop: '0.6rem' }}>
                <span className={styles.soundLabel}>音效</span>
                <button className={[styles.soundBtn, sfxMuted ? styles.soundMuted : ''].join(' ')} onClick={toggleSfx}>
                  <span>{sfxMuted ? '🔇' : '🔊'}</span>
                  <span>{sfxMuted ? '已关闭' : '已开启'}</span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Completion overlay */}
      {completionData && (
        <div className={styles.completeOverlay}>
          <div className={styles.completeBox}>
            <div className={styles.completeTrophy}>🏆</div>
            <h2 className={styles.completeTitle}>完成！</h2>
            {completionData.isNewBest && (
              <div className={styles.newBestBadge}>🎉 新纪录！</div>
            )}
            <div className={styles.completeStats}>
              <div className={styles.completeStatItem}>
                <span className={styles.completeStatLabel}>本局用时</span>
                <strong className={styles.completeStatValue}>
                  {formatElapsed(completionData.elapsedMs)}
                </strong>
              </div>
              <div className={styles.completeStatItem}>
                <span className={styles.completeStatLabel}>历史最佳</span>
                <strong className={styles.completeStatValue}>
                  {formatElapsed(completionData.bestMs)}
                </strong>
              </div>
              <div className={styles.completeStatItem}>
                <span className={styles.completeStatLabel}>累计训练</span>
                <strong className={styles.completeStatValue}>
                  {formatTotal(totalSeconds)}
                </strong>
              </div>
              <div className={styles.completeStatItem}>
                <span className={styles.completeStatLabel}>难度</span>
                <strong className={styles.completeStatValue}>
                  {settings.gridSize}×{settings.gridSize}
                </strong>
              </div>
            </div>
            <div className={styles.completeBtns}>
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
