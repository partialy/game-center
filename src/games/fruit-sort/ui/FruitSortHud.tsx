import {
  AlertTriangle,
  Bot,
  Lightbulb,
  Maximize2,
  Minimize2,
  PlusSquare,
  RotateCcw,
  Settings,
  Shuffle,
  Square,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FRUIT_SORT_FRUIT_TYPES } from '../levels/dealGenerator';
import type { FruitSortWorld } from '../types';

interface FruitSortTopBarProps {
  world: FruitSortWorld | null;
  muted: boolean;
  isFullscreen: boolean;
  canRequestFullscreen: boolean;
  compact: boolean;
  onOpenMenu: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onRetryDeal: () => void;
}

export function FruitSortTopBar({
  world,
  muted,
  isFullscreen,
  canRequestFullscreen,
  compact,
  onOpenMenu,
  onToggleMute,
  onToggleFullscreen,
  onRetryDeal,
}: FruitSortTopBarProps) {
  const completed = world?.completedColumns ?? 0;
  const moves = world?.movesCount ?? 0;
  const pct = Math.min(100, Math.round((completed / FRUIT_SORT_FRUIT_TYPES) * 100));
  const aiActive = Boolean(world?.aiAutoPlay);

  return (
    <header
      data-testid="fruit-sort-topbar"
      className={`shrink-0 bg-[#EFECE4] border-b border-[#D6D0C2] flex items-center justify-between gap-2 select-none ${
        compact ? 'px-3 py-1.5' : 'px-4 sm:px-6 py-2.5'
      }`}
    >
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="菜单与设置"
        data-testid="fruit-sort-menu-btn"
        className="w-10 h-10 rounded-xl bg-white hover:bg-slate-50 active:translate-y-[1px] border-2 border-[#CBD5E1] shadow-[0_2px_0_#CBD5E1] flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
      >
        <Settings className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
      </button>

      <div className="flex flex-col items-center gap-1 min-w-0">
        <div className="px-4 py-1 rounded-full bg-slate-900 text-white shadow-sm flex items-center gap-2 text-xs sm:text-sm font-bold tracking-wide whitespace-nowrap">
          <span>水果排对</span>
          <span aria-hidden="true" className="text-slate-400">
            ·
          </span>
          <span className="font-mono-num text-amber-300">
            已归位 {completed} / {FRUIT_SORT_FRUIT_TYPES} 列
          </span>
          <span aria-hidden="true" className="text-slate-400 hidden sm:inline">
            ·
          </span>
          <span
            data-testid="fruit-sort-moves-counter"
            className="font-mono-num text-slate-300 text-xs hidden sm:inline"
          >
            {moves} 步
          </span>
          {aiActive && (
            <span
              data-testid="fruit-sort-ai-badge"
              className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold"
            >
              <Bot className="w-3 h-3" aria-hidden="true" />
              AI 代打中
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="w-28 sm:w-36 h-2 rounded-full bg-slate-300 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="font-mono-num text-[11px] font-bold text-slate-700">
            {pct}%
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onRetryDeal}
          title="重开本局"
          aria-label="重开本局"
          data-testid="fruit-sort-restart-btn"
          className="w-9 h-9 rounded-xl bg-white hover:bg-slate-50 active:translate-y-[1px] border-2 border-[#CBD5E1] text-slate-700 flex items-center justify-center cursor-pointer shadow-[0_2px_0_#CBD5E1]"
        >
          <RotateCcw className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? '开启音效' : '静音'}
          aria-label={muted ? '开启音效' : '静音'}
          className="w-9 h-9 rounded-xl bg-white hover:bg-slate-50 active:translate-y-[1px] border-2 border-[#CBD5E1] text-slate-700 flex items-center justify-center cursor-pointer shadow-[0_2px_0_#CBD5E1]"
        >
          {muted ? (
            <VolumeX className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <Volume2 className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
          )}
        </button>

        {canRequestFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? '退出全屏' : '全屏'}
            aria-label={isFullscreen ? '退出全屏' : '全屏'}
            className="w-9 h-9 rounded-xl bg-white hover:bg-slate-50 active:translate-y-[1px] border-2 border-[#CBD5E1] text-slate-700 flex items-center justify-center cursor-pointer shadow-[0_2px_0_#CBD5E1]"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </header>
  );
}

interface FruitSortBottomBarProps {
  world: FruitSortWorld | null;
  canUndo: boolean;
  canUnlockExtraSlot: boolean;
  compact: boolean;
  onUndo: () => void;
  onHint: () => void;
  onToggleAiPlay: () => void;
  onUnlockExtraSlot: () => void;
  onNewDeal: () => void;
}

export function FruitSortBottomBar({
  world,
  canUndo,
  canUnlockExtraSlot,
  compact,
  onUndo,
  onHint,
  onToggleAiPlay,
  onUnlockExtraSlot,
  onNewDeal,
}: FruitSortBottomBarProps) {
  const isPlaying = world?.outcome === 'playing';
  const isDeadlocked = world?.outcome === 'failed';
  const aiActive = Boolean(world?.aiAutoPlay);
  const buffersUsed = world ? world.buffers.filter(Boolean).length : 0;
  const buffersTotal = world?.buffers.length ?? 2;
  const maxBuffers = world?.maxBufferSlots ?? 10;

  return (
    <footer
      data-testid="fruit-sort-bottombar"
      className={`shrink-0 bg-[#E5E0D4] border-t border-[#D1CAB9] flex flex-wrap items-center justify-center select-none ${
        compact ? 'px-2.5 py-2 gap-1.5' : 'px-4 py-2.5 gap-2.5'
      }`}
    >
      <button
        type="button"
        disabled={!canUndo}
        onClick={onUndo}
        data-testid="fruit-sort-undo-btn"
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-all ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        } ${
          canUndo
            ? 'bg-white hover:bg-slate-50 active:translate-y-[1px] border-slate-300 text-slate-800 shadow-[0_2px_0_#CBD5E1] cursor-pointer'
            : 'bg-slate-200/70 border-slate-300/80 text-slate-400 cursor-not-allowed'
        }`}
      >
        <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>撤回</span>
      </button>

      <button
        type="button"
        disabled={!isPlaying || aiActive}
        onClick={onHint}
        data-testid="fruit-sort-hint-btn"
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-all ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        } ${
          isPlaying && !aiActive
            ? 'bg-blue-600 hover:bg-blue-500 active:translate-y-[1px] border-blue-800 text-white shadow-[0_2px_0_#1E40AF] cursor-pointer'
            : 'bg-slate-200/70 border-slate-300/80 text-slate-400 cursor-not-allowed'
        }`}
      >
        <Lightbulb className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>提示一步</span>
      </button>

      <button
        type="button"
        disabled={!isPlaying && !aiActive}
        aria-pressed={aiActive}
        onClick={onToggleAiPlay}
        data-testid="fruit-sort-ai-btn"
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-all ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        } ${
          aiActive
            ? 'bg-rose-600 hover:bg-rose-500 active:translate-y-[1px] border-rose-800 text-white shadow-[0_2px_0_#9F1239] cursor-pointer'
            : isPlaying
            ? 'bg-emerald-600 hover:bg-emerald-500 active:translate-y-[1px] border-emerald-800 text-white shadow-[0_2px_0_#065F46] cursor-pointer'
            : 'bg-slate-200/70 border-slate-300/80 text-slate-400 cursor-not-allowed'
        }`}
      >
        {aiActive ? (
          <>
            <Square className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
            <span>停止代打</span>
          </>
        ) : (
          <>
            <Bot className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>AI 代打</span>
          </>
        )}
      </button>

      {canUnlockExtraSlot && (
        <button
          type="button"
          onClick={onUnlockExtraSlot}
          data-testid="fruit-sort-unlock-slot-btn"
          className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-all cursor-pointer active:translate-y-[1px] ${
            compact ? 'px-3 py-2' : 'px-4 py-2.5'
          } ${
            isDeadlocked
              ? 'bg-amber-500 hover:bg-amber-400 border-amber-700 text-slate-950 shadow-[0_2px_0_#B45309]'
              : 'bg-amber-50 hover:bg-amber-100 border-amber-400 text-amber-900 shadow-[0_2px_0_#D97706]'
          }`}
        >
          <PlusSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="font-mono-num">
            +1 卡槽 ({buffersTotal}/{maxBuffers})
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={onNewDeal}
        data-testid="fruit-sort-newdeal-btn"
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 bg-white hover:bg-slate-50 active:translate-y-[1px] border-slate-300 text-slate-800 shadow-[0_2px_0_#CBD5E1] cursor-pointer ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        }`}
      >
        <Shuffle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>换一局</span>
      </button>

      {!compact && (
        <span
          data-testid="fruit-sort-slot-status"
          className="hidden lg:inline text-xs font-medium text-slate-600 whitespace-nowrap ml-1 font-mono-num"
        >
          暂存槽 {buffersUsed}/{buffersTotal}（上限 {maxBuffers}）
        </span>
      )}
    </footer>
  );
}

interface FruitSortOutcomeOverlayProps {
  world: FruitSortWorld;
  canUndo: boolean;
  canUnlockExtraSlot: boolean;
  onUnlockExtraSlot: () => void;
  onUndoLast: () => void;
  onRetrySameDeal: () => void;
  onStartFreshDeal: () => void;
  onFinishToResults: () => void;
}

export function FruitSortOutcomeOverlay({
  world,
  canUndo,
  canUnlockExtraSlot,
  onUnlockExtraSlot,
  onUndoLast,
  onRetrySameDeal,
  onStartFreshDeal,
  onFinishToResults,
}: FruitSortOutcomeOverlayProps) {
  if (world.outcome === 'playing') return null;

  const isVictory = world.outcome === 'victory';
  const curSlots = world.buffers.length;
  const maxSlots = world.maxBufferSlots;

  const accentColor = isVictory ? '#22C55E' : '#F59E0B';

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="fruit-sort-outcome-modal"
      className="game-settings-shell absolute inset-0 z-30 flex items-center justify-center p-4 select-none"
      style={{
        backgroundColor: 'rgba(8, 12, 22, 0.90)',
        backgroundImage: `radial-gradient(ellipse 62% 46% at 50% 22%, color-mix(in srgb, ${accentColor} 20%, transparent), transparent 68%)`,
      }}
    >
      <div className="w-full max-w-[440px] space-y-6">
        <div
          className="py-4 px-5 rounded-[4px] border-y border-white/14 flex items-center gap-4"
          style={{
            backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${accentColor} 20%, transparent) 0%, rgba(16, 24, 40, 0.5) 65%, transparent 100%)`,
          }}
        >
          <div
            className="w-12 h-12 rounded-[4px] flex items-center justify-center shrink-0 border border-white/18"
            style={{ backgroundColor: `color-mix(in srgb, ${accentColor} 20%, #0D1526)` }}
          >
            {isVictory ? (
              <Trophy className="w-6 h-6 text-emerald-300" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-amber-300" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-wider" style={{ color: accentColor }}>
              水果排对 · 对局结算
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white mt-0.5">
              {isVictory
                ? '恭喜通关【水果排对】'
                : canUnlockExtraSlot
                ? '死局，可额外开放卡槽'
                : '死局，已达最大卡槽上限'}
            </h2>
            <p className="text-xs text-[#95A7C4] mt-0.5 leading-relaxed">
              {isVictory
                ? '90 张水果卡牌已全部归类满 9 列，暂存卡槽清零'
                : canUnlockExtraSlot
                ? `当前 ${curSlots} 个卡槽暂无可推进组合（已归位 ${world.completedColumns} / ${FRUIT_SORT_FRUIT_TYPES} 列），可额外开放 1 个暂存卡槽继续解局（上限 ${maxSlots} 个）`
                : `已开放全部 ${maxSlots} 个暂存卡槽（已归位 ${world.completedColumns} / ${FRUIT_SORT_FRUIT_TYPES} 列），可撤回上一步继续推理或重新开始`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-5 px-2">
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">已归位</div>
            <div className="font-mono-num text-xl font-extrabold text-white mt-0.5">
              {world.completedColumns} / {FRUIT_SORT_FRUIT_TYPES}
            </div>
          </div>
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">暂存卡槽</div>
            <div className="font-mono-num text-xl font-extrabold text-white mt-0.5">
              {curSlots} / {maxSlots}
            </div>
          </div>
          <div className="pb-2.5 border-b border-white/[0.1]">
            <div className="text-xs text-[#8396B5]">步数 / 用时</div>
            <div className="font-mono-num text-xl font-extrabold text-white mt-0.5">
              {world.movesCount} · {Math.floor(world.elapsedSeconds)}s
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          {!isVictory && canUnlockExtraSlot ? (
            <button
              type="button"
              onClick={onUnlockExtraSlot}
              data-testid="fruit-sort-modal-unlock-slot-btn"
              className="w-full min-h-[46px] rounded-[4px] bg-amber-500 hover:bg-amber-400 text-[#0B0F19] font-display font-bold text-sm cursor-pointer flex items-center justify-center gap-2 transition-colors"
            >
              <PlusSquare className="w-4 h-4" aria-hidden="true" />
              <span>
                额外开放一个卡槽（{curSlots} → {curSlots + 1} / {maxSlots}）
              </span>
            </button>
          ) : !isVictory && canUndo ? (
            <button
              type="button"
              onClick={onUndoLast}
              data-testid="fruit-sort-modal-undo-btn"
              className="w-full min-h-[46px] rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] font-display font-bold text-sm cursor-pointer transition-colors"
            >
              撤回上一步继续挑战
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartFreshDeal}
              data-testid="fruit-sort-fresh-btn"
              data-start="true"
              className="w-full min-h-[46px] rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] font-display font-bold text-sm cursor-pointer transition-colors"
            >
              挑战新牌局
            </button>
          )}

          {!isVictory && canUnlockExtraSlot && canUndo && (
            <button
              type="button"
              onClick={onUndoLast}
              data-testid="fruit-sort-modal-undo-btn"
              className="w-full min-h-[42px] rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-[#EAF1FC] font-semibold text-xs cursor-pointer transition-colors"
            >
              撤回上一步
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRetrySameDeal}
              className="min-h-[42px] rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-[#EAF1FC] font-semibold text-xs cursor-pointer transition-colors"
            >
              重开本局
            </button>
            <button
              type="button"
              onClick={onFinishToResults}
              data-testid="fruit-sort-finish-btn"
              className="min-h-[42px] rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-[#EAF1FC] font-semibold text-xs cursor-pointer transition-colors"
            >
              查看战绩结算
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
