import {
  ArrowUpFromLine,
  Bot,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
  Settings,
  Shuffle,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SheepMatchToolKind, SheepMatchWorld } from '../types';

interface SheepMatchTopBarProps {
  world: SheepMatchWorld | null;
  muted: boolean;
  isFullscreen: boolean;
  canRequestFullscreen: boolean;
  compact: boolean;
  onOpenMenu: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onRestartLevel: () => void;
}

export function SheepMatchTopBar({
  world,
  muted,
  isFullscreen,
  canRequestFullscreen,
  compact,
  onOpenMenu,
  onToggleMute,
  onToggleFullscreen,
  onRestartLevel,
}: SheepMatchTopBarProps) {
  const level = world?.level ?? 1;
  const remaining = world?.tiles.length ?? 0;
  const total = world?.totalTilesInLevel ?? 1;
  const cleared = world?.clearedCount ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((cleared / total) * 100)) : 0;

  return (
    <header
      data-testid="sheep-match-topbar"
      className={`shrink-0 bg-[#C7F680] flex items-center justify-between gap-2 select-none ${
        compact ? 'px-3 py-1.5' : 'px-4 sm:px-6 py-2.5'
      }`}
    >
      {/* 左侧蓝色齿轮设置按钮（复刻截图风格） */}
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="菜单与设置"
        data-testid="sheep-menu-btn"
        className="w-10 h-10 rounded-xl bg-[#3D93F7] hover:bg-[#52A2FF] active:translate-y-[2px] border-[2.5px] border-[#1E2E14] shadow-[0_3px_0_#1E5CA8] flex items-center justify-center text-white cursor-pointer transition-transform shrink-0"
      >
        <Settings className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
      </button>

      {/* 中央黑色药丸进度条 */}
      <div className="flex flex-col items-center gap-1 min-w-0">
        <div className="px-4 py-1 rounded-full bg-[#15181C] text-white border border-black/40 shadow-sm flex items-center gap-2 text-xs sm:text-sm font-extrabold tracking-wide whitespace-nowrap">
          <span>- 第 {level} 关 · {level === 1 ? '牧场热身' : '地狱挑战'} -</span>
          <span className="font-mono-num text-[#B7F267] text-xs">
            余 {remaining} 张
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#15181C]" />
          <div className="w-20 sm:w-32 h-2 rounded-full bg-[#15181C]/90 p-0.5 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#92E336] transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="font-mono-num text-[11px] font-extrabold text-[#264212]">
            {pct}%
          </span>
          {world?.aiAutoPlay && (
            <span
              data-testid="sheep-ai-badge"
              className="px-2 py-0.5 rounded-full bg-[#059669] text-white text-[10px] font-extrabold tracking-wide whitespace-nowrap shadow-xs"
            >
              AI 代打中
            </span>
          )}
        </div>
      </div>

      {/* 右侧紧凑功能按钮 */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onRestartLevel}
          title="重开本关"
          aria-label="重开本关"
          data-testid="sheep-restart-btn"
          className="w-9 h-9 rounded-xl bg-white/85 hover:bg-white active:translate-y-[1px] border-2 border-[#264212] text-[#264212] flex items-center justify-center cursor-pointer shadow-[0_2px_0_#598F28]"
        >
          <RotateCcw className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? '开启音效' : '静音'}
          aria-label={muted ? '开启音效' : '静音'}
          className="w-9 h-9 rounded-xl bg-white/85 hover:bg-white active:translate-y-[1px] border-2 border-[#264212] text-[#264212] flex items-center justify-center cursor-pointer shadow-[0_2px_0_#598F28]"
        >
          {muted ? (
            <VolumeX className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Volume2 className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>

        {canRequestFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? '退出全屏' : '全屏'}
            aria-label={isFullscreen ? '退出全屏' : '全屏'}
            className="w-9 h-9 rounded-xl bg-white/85 hover:bg-white active:translate-y-[1px] border-2 border-[#264212] text-[#264212] flex items-center justify-center cursor-pointer shadow-[0_2px_0_#598F28]"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </header>
  );
}

interface SheepMatchBottomToolsProps {
  world: SheepMatchWorld | null;
  canUse: Record<SheepMatchToolKind, boolean>;
  compact: boolean;
  onUseTool: (tool: SheepMatchToolKind) => void;
  onToggleAiPlay: () => void;
}

export function SheepMatchBottomTools({
  world,
  canUse,
  compact,
  onUseTool,
  onToggleAiPlay,
}: SheepMatchBottomToolsProps) {
  const aiActive = Boolean(world?.aiAutoPlay);
  const canToggleAi = Boolean(world && world.outcome === 'playing');

  const tools: Array<{
    id: SheepMatchToolKind;
    label: string;
    hint: string;
    icon: typeof ArrowUpFromLine;
  }> = [
    { id: 'remove', label: '移出', hint: '移出前3张至暂存区（快捷键 1）', icon: ArrowUpFromLine },
    { id: 'undo', label: '撤回', hint: '退回最近1张选牌（快捷键 2）', icon: Undo2 },
    { id: 'shuffle', label: '洗牌', hint: '打乱场上剩余水果（快捷键 3）', icon: Shuffle },
  ];

  return (
    <footer
      data-testid="sheep-match-tools"
      className={`shrink-0 bg-[#B9EE6D] flex items-center justify-center select-none ${
        compact ? 'px-2.5 py-2 gap-2' : 'px-4 py-3 gap-3 sm:gap-5'
      }`}
    >
      {tools.map((tool) => {
        const Icon = tool.icon;
        const usesLeft = world?.toolUses[tool.id] ?? 0;
        const enabled = canUse[tool.id];
        return (
          <button
            key={tool.id}
            type="button"
            disabled={!enabled}
            onClick={() => onUseTool(tool.id)}
            title={tool.hint}
            data-testid={`sheep-tool-${tool.id}`}
            className={`relative flex flex-col items-center justify-center rounded-2xl border-[2.5px] border-[#1E2E14] transition-all ${
              compact ? 'flex-1 max-w-[88px] h-13' : 'w-24 sm:w-28 h-15'
            } ${
              enabled
                ? 'bg-[#459BFF] hover:bg-[#5AA6FF] active:translate-y-[2px] shadow-[0_4px_0_#1D5CB0] cursor-pointer text-white'
                : usesLeft === 0
                ? 'bg-[#7A9A84] border-[#3B4C38] shadow-[0_2px_0_#4E6555] text-white/65 cursor-not-allowed'
                : 'bg-[#6DA7E8] border-[#283B22] shadow-[0_3px_0_#3A669C] text-white/80 cursor-not-allowed opacity-75'
            }`}
          >
            {/* 右上角黑色角标 */}
            <span
              className={`absolute -top-2 -right-2 w-6 h-6 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-mono-num font-extrabold shadow-xs ${
                usesLeft > 0 ? 'bg-[#15181C] text-white' : 'bg-[#475569] text-white/75'
              }`}
            >
              {usesLeft > 0 ? usesLeft : '0'}
            </span>

            <Icon
              className={compact ? 'w-4 h-4' : 'w-5 h-5'}
              strokeWidth={2.5}
              aria-hidden="true"
            />
            <span
              className="text-xs sm:text-sm font-extrabold tracking-wide leading-tight mt-0.5 drop-shadow-[0_1.5px_0_rgba(16,38,68,0.85)]"
            >
              {tool.label}
            </span>
          </button>
        );
      })}

      {/* AI 代打 / 暂停代打 按钮（快捷键 4） */}
      <button
        type="button"
        disabled={!canToggleAi}
        onClick={onToggleAiPlay}
        title={aiActive ? '暂停 AI 代打（快捷键 4）' : '启动 AI 逐步代打（快捷键 4）'}
        aria-pressed={aiActive}
        data-testid="sheep-ai-btn"
        className={`relative flex flex-col items-center justify-center rounded-2xl border-[2.5px] border-[#1E2E14] transition-all ${
          compact ? 'flex-1 max-w-[96px] h-13' : 'w-26 sm:w-30 h-15'
        } ${
          !canToggleAi
            ? 'bg-[#7A9A84] border-[#3B4C38] shadow-[0_2px_0_#4E6555] text-white/65 cursor-not-allowed'
            : aiActive
            ? 'bg-[#EF4444] hover:bg-[#F87171] active:translate-y-[2px] shadow-[0_4px_0_#991B1B] cursor-pointer text-white'
            : 'bg-[#10B981] hover:bg-[#34D399] active:translate-y-[2px] shadow-[0_4px_0_#047857] cursor-pointer text-white'
        }`}
      >
        {aiActive ? (
          <Pause
            className={compact ? 'w-4 h-4' : 'w-5 h-5'}
            strokeWidth={2.6}
            aria-hidden="true"
          />
        ) : (
          <Bot
            className={compact ? 'w-4 h-4' : 'w-5 h-5'}
            strokeWidth={2.5}
            aria-hidden="true"
          />
        )}
        <span className="text-xs sm:text-sm font-extrabold tracking-wide leading-tight mt-0.5 whitespace-nowrap drop-shadow-[0_1.5px_0_rgba(12,32,22,0.7)]">
          {aiActive ? '暂停代打' : 'AI 代打'}
        </span>
      </button>
    </footer>
  );
}

interface SheepMatchOutcomeOverlayProps {
  world: SheepMatchWorld;
  onAdvanceToLevel2: () => void;
  onRetryCurrentLevel: () => void;
  onRestartFromLevel1: () => void;
  onFinishToResults: () => void;
}

export function SheepMatchOutcomeOverlay({
  world,
  onAdvanceToLevel2,
  onRetryCurrentLevel,
  onRestartFromLevel1,
  onFinishToResults,
}: SheepMatchOutcomeOverlayProps) {
  if (world.outcome === 'playing') return null;

  const pct =
    world.totalTilesInLevel > 0
      ? Math.round((world.clearedCount / world.totalTilesInLevel) * 100)
      : 0;

  if (world.outcome === 'level1_cleared') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        data-testid="sheep-level1-cleared-modal"
        className="absolute inset-0 z-30 bg-black/45 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-sm rounded-3xl bg-[#FBFDF1] border-[3px] border-[#253816] shadow-[0_8px_0_#598F28] p-6 text-center space-y-4 text-[#1E2E14]">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#92E336] border-[2.5px] border-[#253816] mx-auto">
            <Trophy className="w-7 h-7 text-[#253816]" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-extrabold">第 1 关通过！</h2>
            <p className="text-xs font-semibold text-[#4D6B2A]">
              热身完成！即将迎接地狱难度的第 2 关（225 张多叠层＋双侧盲盒堆）
            </p>
          </div>
          <button
            type="button"
            onClick={onAdvanceToLevel2}
            className="w-full py-3 rounded-2xl bg-[#459BFF] hover:bg-[#5AA6FF] active:translate-y-[2px] border-[2.5px] border-[#1E2E14] shadow-[0_4px_0_#1D5CB0] text-white font-extrabold text-sm cursor-pointer"
          >
            立即挑战第 2 关
          </button>
        </div>
      </div>
    );
  }

  const isVictory = world.outcome === 'victory';

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="sheep-outcome-modal"
      className="absolute inset-0 z-30 bg-black/55 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#FBFDF1] border-[3px] border-[#253816] shadow-[0_8px_0_#598F28] p-6 text-center space-y-4 text-[#1E2E14]">
        <div
          className={`inline-flex items-center justify-center w-14 h-14 rounded-2xl border-[2.5px] border-[#253816] mx-auto ${
            isVictory ? 'bg-[#FACC15]' : 'bg-[#FCA5A5]'
          }`}
        >
          <Trophy className="w-7 h-7 text-[#253816]" aria-hidden="true" />
        </div>

        <div className="space-y-1">
          <h2 className="font-display text-2xl font-extrabold">
            {isVictory ? '恭喜通关【咩了个咩】！' : '卡槽已满 · 挑战失败'}
          </h2>
          <p className="text-xs font-semibold text-[#4D6B2A]">
            {isVictory
              ? '你居然打穿了第 2 关地狱水果阵！'
              : `第 ${world.level} 关还差 ${world.tiles.length} 张卡牌未能消完`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-2xl bg-[#EEF7D6] border-2 border-[#B8D97B] text-center">
          <div>
            <div className="text-[10px] font-bold text-[#5A7835]">完成进度</div>
            <div className="font-mono-num text-base font-extrabold">{pct}%</div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-[#5A7835]">三消次数</div>
            <div className="font-mono-num text-base font-extrabold">{world.matchesCount}</div>
          </div>
          <div>
            <div className="text-[10px] font-bold text-[#5A7835]">用时</div>
            <div className="font-mono-num text-base font-extrabold">
              {Math.floor(world.elapsedSeconds)}s
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onRetryCurrentLevel}
            data-testid="sheep-retry-btn"
            className="w-full py-3 rounded-2xl bg-[#459BFF] hover:bg-[#5AA6FF] active:translate-y-[2px] border-[2.5px] border-[#1E2E14] shadow-[0_4px_0_#1D5CB0] text-white font-extrabold text-sm cursor-pointer"
          >
            {isVictory ? '挑战全新第 2 关牌局' : `再试一次（第 ${world.level} 关重开）`}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRestartFromLevel1}
              className="py-2.5 rounded-xl bg-white hover:bg-[#F3F8E4] border-2 border-[#253816] text-[#253816] font-bold text-xs cursor-pointer"
            >
              从第 1 关重来
            </button>
            <button
              type="button"
              onClick={onFinishToResults}
              data-testid="sheep-finish-btn"
              className="py-2.5 rounded-xl bg-white hover:bg-[#F3F8E4] border-2 border-[#253816] text-[#253816] font-bold text-xs cursor-pointer"
            >
              查看战绩结算
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
