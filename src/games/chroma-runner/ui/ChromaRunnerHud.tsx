import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Coins,
  Gamepad2,
  Maximize2,
  Minimize2,
  Pause,
  RefreshCw,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { STAGE_DIFFICULTY_PROFILES } from '../rules';
import {
  PARKOUR_PHYSICS,
  POLARITY_THEME,
  type ChromaRunnerWorld,
  type RunnerPolarity,
} from '../types';

interface PolarityGlyphProps {
  polarity: RunnerPolarity;
  size?: number;
}

/** 冷青（高频菱形）与暖金（六边光核）双编码几何图形，色弱用户亦能零障碍区分 */
function PolarityGlyph({ polarity, size = 14 }: PolarityGlyphProps) {
  if (polarity === 'cyan') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M8 1.5L14.5 8L8 14.5L1.5 8L8 1.5Z"
          fill="#22D3EE"
          stroke="#ECFEFF"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M8 1.3L13.8 4.65V11.35L8 14.7L2.2 11.35V4.65L8 1.3Z"
        fill="#F59E0B"
        stroke="#FEF3C7"
        strokeWidth="1.4"
      />
    </svg>
  );
}

interface ChromaRunnerTopHudProps {
  world: ChromaRunnerWorld | null;
  fps: number;
  isDesktop: boolean;
  virtualPreviewActive: boolean;
  muted: boolean;
  isFullscreen: boolean;
  canRequestFullscreen: boolean;
  onToggleVirtualPreview: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onTogglePause: () => void;
}

export function ChromaRunnerTopHud({
  world,
  fps,
  isDesktop,
  virtualPreviewActive,
  muted,
  isFullscreen,
  canRequestFullscreen,
  onToggleVirtualPreview,
  onToggleMute,
  onToggleFullscreen,
  onTogglePause,
}: ChromaRunnerTopHudProps) {
  const polarity: RunnerPolarity = world?.runner.color ?? 'cyan';
  const theme = POLARITY_THEME[polarity];
  const distance = world?.distanceMeters ?? 0;
  const targetMeters = world?.targetMeters ?? null;
  const coins = world?.coinsCollected ?? 0;
  const score = world?.score ?? 0;
  const speed = world?.currentSpeed ?? 0;
  const boostRemaining = world?.runner.boostRemainingSeconds ?? 0;
  const isBoosted = boostRemaining > 0.01;
  const boostRatio = Math.max(
    0,
    Math.min(100, (boostRemaining / PARKOUR_PHYSICS.SPEED_BOOST_DURATION_SECONDS) * 100)
  );
  const progressPct =
    targetMeters !== null ? Math.min(100, (distance / Math.max(1, targetMeters)) * 100) : 0;

  const modeLabel =
    world?.playMode === 'endless'
      ? `无尽 · Lv.${(world.difficultyIndex ?? 1).toFixed(1)}`
      : STAGE_DIFFICULTY_PROFILES[world?.difficultyLevel ?? 2].name;

  const fpsToneClass =
    fps <= 0
      ? 'text-[#94A3B8]'
      : fps >= 55
      ? 'text-[#34D399]'
      : fps >= 35
      ? 'text-[#FBBF24]'
      : 'text-[#F87171]';

  return (
    <div
      data-testid="chroma-top-hud"
      data-runner-polarity={polarity}
      data-runner-boosted={isBoosted ? 'true' : 'false'}
      className="pointer-events-none absolute inset-x-0 top-0 z-20 px-2.5 sm:px-4 pt-2 sm:pt-2.5 flex items-start justify-between gap-2"
    >
      {/* 左上角：实时 FPS + 极性状态、模式档位与白色平台加速倒计时 */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div
          data-testid="game-fps-counter"
          data-fps={fps}
          aria-label={`当前帧率 ${fps > 0 ? fps : 0} FPS`}
          className="flex items-center gap-1.5 bg-[#0B111E]/90 border border-white/14 rounded-xl px-2.5 h-10 sm:h-11 shadow-lg shrink-0"
        >
          <span className="text-[10px] font-bold tracking-wider text-[#94A3B8]">FPS</span>
          <span className={`font-mono-num text-xs sm:text-sm font-extrabold ${fpsToneClass}`}>
            {fps > 0 ? fps : '--'}
          </span>
        </div>

        <div className="flex items-center gap-2 bg-[#0B111E]/88 border border-white/12 rounded-xl px-2.5 sm:px-3 h-10 sm:h-11 shadow-lg">
          <div
            data-testid="chroma-polarity-indicator"
            className="flex items-center gap-1.5 pr-2 border-r border-white/12"
          >
            <PolarityGlyph polarity={polarity} size={15} />
            <span
              className="text-xs sm:text-sm font-extrabold tracking-wide"
              style={{ color: theme.brightHex }}
            >
              {theme.shortLabel}
            </span>
          </div>
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] sm:text-xs font-bold text-[#E2E8F0] whitespace-nowrap">
              {modeLabel}
            </span>
            <span
              className={`font-mono-num text-[10px] ${
                isBoosted ? 'text-[#FFFFFF] font-extrabold' : 'text-[#94A3B8]'
              }`}
            >
              {speed.toFixed(1)} m/s
            </span>
          </div>
        </div>

        {isBoosted && (
          <div
            data-testid="chroma-boost-indicator"
            className="flex flex-col justify-center bg-[#0F1B2E]/92 border border-white/45 rounded-xl px-2.5 h-10 sm:h-11 min-w-[92px] shadow-lg"
          >
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-extrabold text-white leading-none">
              <span className="inline-flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-[#BAE6FD]" aria-hidden="true" />
                加速
              </span>
              <span className="font-mono-num text-[#E0F2FE]">{boostRemaining.toFixed(1)}s</span>
            </div>
            <div className="w-full h-1 mt-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-white transition-[width] duration-75"
                style={{ width: `${boostRatio}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 中央：里程（含闯关进度条）、金币与总分 */}
      <div className="pointer-events-none flex flex-col items-center bg-[#0B111E]/88 border border-white/12 rounded-xl px-3 sm:px-4 py-1.5 min-w-[200px] sm:min-w-[270px] shadow-lg">
        <div className="w-full flex items-center justify-between gap-3 sm:gap-5 text-xs sm:text-sm">
          <div className="flex items-baseline gap-1">
            <span className="text-[10px] font-semibold text-[#94A3B8]">里程</span>
            <span
              data-testid="chroma-distance-value"
              className="font-mono-num font-extrabold text-white"
            >
              {distance}
            </span>
            <span className="font-mono-num text-[11px] text-[#94A3B8]">
              {targetMeters !== null ? `/${targetMeters}m` : 'm'}
            </span>
          </div>

          <div className="flex items-center gap-1 text-[#FDE68A]">
            <Coins className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
            <span data-testid="chroma-coins-value" className="font-mono-num font-extrabold">
              {coins}
            </span>
          </div>

          <div className="flex items-baseline gap-1">
            <span className="text-[10px] font-semibold text-[#94A3B8]">分数</span>
            <span
              data-testid="chroma-score-value"
              className="font-mono-num font-extrabold text-[#38BDF8]"
            >
              {score}
            </span>
          </div>
        </div>

        {targetMeters !== null && (
          <div className="w-full h-1 mt-1 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full transition-[width] duration-100"
              style={{
                width: `${progressPct}%`,
                backgroundColor: theme.primaryHex,
              }}
            />
          </div>
        )}
      </div>

      {/* 右侧：桌面触屏预览 + 静音 + 全屏 + 暂停 */}
      <div className="pointer-events-auto flex items-center gap-1.5">
        {isDesktop && (
          <button
            type="button"
            data-testid="toggle-virtual-gamepad-btn"
            onClick={onToggleVirtualPreview}
            aria-pressed={virtualPreviewActive}
            title={virtualPreviewActive ? '关闭触屏分屏热区预览' : '预览手机左右半屏快触'}
            className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              virtualPreviewActive
                ? 'bg-[#22D3EE] border-[#A5F3FC] text-[#08101C]'
                : 'bg-[#0B111E]/88 border-white/12 text-[#E2E8F0] hover:bg-[#162033]'
            }`}
          >
            <Gamepad2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">触屏按键</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? '开启音效' : '静音'}
          className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#0B111E]/88 hover:bg-[#162033] border border-white/12 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
          ) : (
            <Volume2 className="w-4 h-4" aria-hidden="true" />
          )}
        </button>

        {canRequestFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? '退出全屏' : '全屏'}
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#0B111E]/88 hover:bg-[#162033] border border-white/12 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        )}

        <button
          type="button"
          data-testid="hud-pause-btn"
          onClick={onTogglePause}
          aria-label="暂停游戏"
          className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#0B111E]/88 hover:bg-[#162033] border border-white/12 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
        >
          <Pause className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

interface ChromaRunnerTouchOverlayProps {
  polarity: RunnerPolarity;
  jumpsRemaining: number;
  isAirborne: boolean;
  opacityPercent: number;
  onActionChange: (actionId: 'jump' | 'switchColor' | 'fastFall', pressed: boolean) => void;
}

/**
 * 手机横屏（及桌面触屏预览）跑酷专属触控层：
 * - 左侧：独立大号「变色」按钮 + 左半屏快触区，点击即刻切换冷青 / 暖金极性
 * - 右侧：独立大号「跳跃」按钮 + 右半屏快触区，支持一段跳与空中二段跳
 * - 独立按钮：「快速下落」单独按键（阻止冒泡，间距充足），空中一键垂直切入下层路线
 */
export function ChromaRunnerTouchOverlay({
  polarity,
  jumpsRemaining,
  isAirborne,
  opacityPercent,
  onActionChange,
}: ChromaRunnerTouchOverlayProps) {
  const [leftPressed, setLeftPressed] = useState(false);
  const [rightPressed, setRightPressed] = useState(false);
  const [fastFallActive, setFastFallActive] = useState(false);

  const leftPointerIdRef = useRef<number | null>(null);
  const rightPointerIdRef = useRef<number | null>(null);
  const fastFallBtnPointerIdRef = useRef<number | null>(null);

  const nextPolarity: RunnerPolarity = polarity === 'cyan' ? 'gold' : 'cyan';
  const nextTheme = POLARITY_THEME[nextPolarity];
  const controlOpacity = Math.max(0.45, Math.min(0.98, opacityPercent / 100));

  const pressSwitch = (pointerId: number) => {
    leftPointerIdRef.current = pointerId;
    setLeftPressed(true);
    onActionChange('switchColor', true);
  };

  const releaseSwitch = () => {
    leftPointerIdRef.current = null;
    setLeftPressed(false);
    onActionChange('switchColor', false);
  };

  const pressJump = (pointerId: number) => {
    rightPointerIdRef.current = pointerId;
    setRightPressed(true);
    onActionChange('jump', true);
  };

  const releaseJump = () => {
    rightPointerIdRef.current = null;
    setRightPressed(false);
    onActionChange('jump', false);
  };

  const releaseFastFallBtn = () => {
    fastFallBtnPointerIdRef.current = null;
    setFastFallActive(false);
    onActionChange('fastFall', false);
  };

  return (
    <div
      data-testid="chroma-touch-overlay"
      className="absolute inset-0 z-10 flex select-none touch-none"
      style={{ paddingTop: '56px' }}
    >
      {/* 左侧半屏快触区 + 左下显著「变色」按钮 */}
      <div
        data-testid="chroma-touch-switch"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pressSwitch(e.pointerId);
        }}
        onPointerUp={(e) => {
          if (leftPointerIdRef.current !== e.pointerId) return;
          releaseSwitch();
        }}
        onPointerCancel={(e) => {
          if (leftPointerIdRef.current !== e.pointerId) return;
          releaseSwitch();
        }}
        className="relative flex-1 h-full flex items-end justify-start p-4 sm:p-6 cursor-pointer"
        style={{
          backgroundColor: leftPressed ? `${nextTheme.primaryHex}16` : 'transparent',
          transition: 'background-color 90ms ease-out',
        }}
      >
        <button
          type="button"
          data-testid="chroma-touch-switch-btn"
          aria-label="左侧变色"
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            e.stopPropagation();
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            pressSwitch(e.pointerId);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            if (leftPointerIdRef.current !== e.pointerId) return;
            releaseSwitch();
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            if (leftPointerIdRef.current !== e.pointerId) return;
            releaseSwitch();
          }}
          style={{
            opacity: controlOpacity,
            borderColor: leftPressed ? nextTheme.brightHex : `${nextTheme.primaryHex}AA`,
            backgroundColor: leftPressed ? `${nextTheme.primaryHex}38` : 'rgba(11, 17, 30, 0.88)',
          }}
          className={`min-w-[116px] sm:min-w-[128px] h-[70px] sm:h-[76px] px-4 rounded-2xl border-2 shadow-xl flex items-center gap-3 cursor-pointer transition-transform ${
            leftPressed ? 'scale-95' : 'scale-100'
          }`}
        >
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: `${nextTheme.primaryHex}24`,
              borderColor: `${nextTheme.primaryHex}88`,
            }}
          >
            <RefreshCw className="w-5 h-5" style={{ color: nextTheme.brightHex }} aria-hidden="true" />
          </div>
          <div className="text-left leading-tight">
            <div className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
              <span>变色</span>
              <PolarityGlyph polarity={nextPolarity} size={13} />
            </div>
            <div className="text-[11px] font-bold mt-0.5" style={{ color: nextTheme.brightHex }}>
              切至 {nextTheme.shortLabel}
            </div>
          </div>
        </button>
      </div>

      {/* 右侧半屏快触区 + 独立「快速下落」按钮 + 右下显著「跳跃」按钮 */}
      <div
        data-testid="chroma-touch-jump"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pressJump(e.pointerId);
        }}
        onPointerUp={(e) => {
          if (rightPointerIdRef.current !== e.pointerId) return;
          releaseJump();
        }}
        onPointerCancel={(e) => {
          if (rightPointerIdRef.current !== e.pointerId) return;
          releaseJump();
        }}
        className="relative flex-1 h-full flex items-end justify-end p-4 sm:p-6 gap-4 cursor-pointer"
        style={{
          backgroundColor: rightPressed ? 'rgba(226, 232, 240, 0.08)' : 'transparent',
          transition: 'background-color 90ms ease-out',
        }}
      >
        {/* 独立「快速下落」按钮（严格阻止冒泡，间距 >= 16px，绝不误触跳跃） */}
        <button
          type="button"
          data-testid="chroma-touch-fastfall"
          aria-label="快速下落"
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            e.stopPropagation();
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            fastFallBtnPointerIdRef.current = e.pointerId;
            setFastFallActive(true);
            onActionChange('fastFall', true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            if (fastFallBtnPointerIdRef.current !== e.pointerId) return;
            releaseFastFallBtn();
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            if (fastFallBtnPointerIdRef.current !== e.pointerId) return;
            releaseFastFallBtn();
          }}
          style={{ opacity: controlOpacity }}
          className={`min-w-[96px] sm:min-w-[106px] h-[64px] sm:h-[68px] px-3.5 rounded-2xl border-2 shadow-xl flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
            fastFallActive
              ? 'bg-[#F59E0B] border-[#FEF3C7] text-[#08101C] scale-95'
              : isAirborne
              ? 'bg-[#0B111E]/92 border-[#F59E0B] text-[#FDE68A]'
              : 'bg-[#0B111E]/86 border-white/22 text-[#E2E8F0]'
          }`}
        >
          <ArrowDown className="w-5 h-5" aria-hidden="true" />
          <span className="text-xs font-extrabold leading-none whitespace-nowrap">快速下落</span>
        </button>

        {/* 右侧主「跳跃」按钮 */}
        <button
          type="button"
          data-testid="chroma-touch-jump-btn"
          aria-label="右侧跳跃"
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            e.stopPropagation();
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            pressJump(e.pointerId);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            if (rightPointerIdRef.current !== e.pointerId) return;
            releaseJump();
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            if (rightPointerIdRef.current !== e.pointerId) return;
            releaseJump();
          }}
          style={{ opacity: controlOpacity }}
          className={`min-w-[116px] sm:min-w-[128px] h-[70px] sm:h-[76px] px-4 rounded-2xl border-2 shadow-xl flex items-center justify-between gap-3 cursor-pointer transition-all ${
            rightPressed
              ? 'bg-[#22D3EE]/30 border-[#A5F3FC] text-white scale-95'
              : 'bg-[#0B111E]/88 border-white/26 text-white'
          }`}
        >
          <div className="text-left leading-tight">
            <div className="text-sm sm:text-base font-extrabold text-white">跳跃</div>
            <div className="flex items-center gap-1.5 mt-1">
              <span
                className={`w-2 h-2 rounded-full ${
                  jumpsRemaining >= 1 ? 'bg-[#22D3EE]' : 'bg-white/20'
                }`}
              />
              <span
                className={`w-2 h-2 rounded-full ${
                  jumpsRemaining >= 2 ? 'bg-[#22D3EE]' : 'bg-white/20'
                }`}
              />
              <span className="text-[10px] font-bold text-[#94A3B8] ml-0.5">
                {jumpsRemaining >= 2 ? '二段跳' : jumpsRemaining === 1 ? '可再跳' : '滞空'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/12 border border-white/20 flex items-center justify-center text-white shrink-0">
            <ArrowUp className="w-5 h-5" aria-hidden="true" />
          </div>
        </button>
      </div>
    </div>
  );
}

interface ChromaRunnerDesktopHintProps {
  polarity: RunnerPolarity;
}

/** 桌面端未开启触屏预览时的极简按键提示条（贴底不遮视野） */
export function ChromaRunnerDesktopHint({ polarity }: ChromaRunnerDesktopHintProps) {
  const nextTheme = POLARITY_THEME[polarity === 'cyan' ? 'gold' : 'cyan'];
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex justify-center px-3">
      <div className="flex items-center gap-4 px-3.5 py-1.5 rounded-xl bg-[#0B111E]/78 border border-white/10 text-[11px] font-semibold text-[#CBD5E1]">
        <span>
          <strong className="text-white">Space / W / ↑</strong> 跳跃与二段跳
        </span>
        <span className="text-white/20">|</span>
        <span>
          <strong style={{ color: nextTheme.brightHex }}>Shift / J / K</strong> 切换极性
        </span>
        <span className="text-white/20">|</span>
        <span>
          <strong className="text-[#FDE68A]">S / ↓</strong> 空中速降
        </span>
      </div>
    </div>
  );
}

interface ChromaRunnerOutcomeOverlayProps {
  world: ChromaRunnerWorld;
  onRetry: () => void;
  onExitToHub: () => void;
}

export function ChromaRunnerOutcomeOverlay({
  world,
  onRetry,
  onExitToHub,
}: ChromaRunnerOutcomeOverlayProps) {
  const isVictory = world.outcome === 'victory';
  const isColorMismatch = world.runner.deathReason === 'color_mismatch';
  const profile = STAGE_DIFFICULTY_PROFILES[world.difficultyLevel];

  const title = isVictory
    ? '实验关卡通关'
    : isColorMismatch
    ? '异色碰撞出局'
    : '坠落深渊';

  const subtitle = isVictory
    ? `${profile.name}（${profile.targetMeters}m）已顺利抵达终点门户`
    : isColorMismatch
    ? '火柴人极性与接触平台颜色不同，能量发生排斥过载'
    : '跃迁偏移跑道落差区，可尝试二段跳或空中速降衔接下层平台';

  const accentColor = isVictory ? '#22D3EE' : isColorMismatch ? '#F59E0B' : '#F87171';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="chroma-outcome-overlay"
      data-outcome={world.outcome}
      data-death-reason={world.runner.deathReason}
      className="game-settings-shell absolute inset-0 z-30 flex items-center justify-center p-4 select-none"
      style={{
        backgroundColor: 'rgba(8, 12, 22, 0.88)',
        backgroundImage: `radial-gradient(ellipse 62% 48% at 50% 22%, color-mix(in srgb, ${accentColor} 20%, transparent), transparent 68%)`,
      }}
    >
      <div className="w-full max-w-[560px] space-y-6">
        <div
          className="py-4 px-4 sm:px-6 rounded-[4px] border-y border-white/14 space-y-1.5"
          style={{
            backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${accentColor} 20%, transparent) 0%, rgba(16, 24, 40, 0.5) 60%, transparent 100%)`,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wider" style={{ color: accentColor }}>
              {world.playMode === 'endless' ? '无尽线性挑战 · 结算' : `${profile.name} · 结算`}
            </span>
            {(world.isNewBestDistance || world.isNewBestScore) && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#FDE68A]">
                <Trophy className="w-3.5 h-3.5 text-[#F59E0B]" aria-hidden="true" />
                刷新最佳纪录
              </span>
            )}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            {title}
          </h2>
          <p className="text-xs sm:text-sm text-[#95A7C4] leading-relaxed">{subtitle}</p>
        </div>

        <div className="grid grid-cols-3 gap-5 px-2">
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">奔跑里程</div>
            <div className="font-mono-num text-2xl font-extrabold text-white mt-1">
              {world.distanceMeters}m
            </div>
          </div>
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">收集金币</div>
            <div className="font-mono-num text-2xl font-extrabold text-[#FDE68A] mt-1">
              {world.coinsCollected}
            </div>
          </div>
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">最终得分</div>
            <div className="font-mono-num text-2xl font-extrabold text-[#22D3EE] mt-1">
              {world.score}
            </div>
          </div>
        </div>

        {world.playMode === 'endless' && (
          <div className="flex items-center justify-between text-xs text-[#8D9FB9] px-2">
            <span>
              历史最远 · <strong className="font-mono-num text-white">{world.bestEndlessDistance}m</strong>
            </span>
            <span>
              历史最高分 · <strong className="font-mono-num text-white">{world.bestEndlessScore}</strong>
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            data-testid="chroma-exit-hub-btn"
            onClick={onExitToHub}
            className="min-h-[44px] px-4 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-sm font-semibold text-[#EAF1FC] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#9BB0CE]" aria-hidden="true" />
            返回游戏大厅
          </button>

          <button
            type="button"
            data-testid="chroma-retry-btn"
            data-start="true"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-[4px] font-display text-sm font-bold text-[#08101C] inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-95"
            style={{
              backgroundColor: isVictory ? '#22D3EE' : '#F59E0B',
              boxShadow: `0 0 20px color-mix(in srgb, ${accentColor} 35%, transparent)`,
            }}
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            再来一局
          </button>
        </div>
      </div>
    </div>
  );
}
