import { useState } from 'react';
import {
  ArrowLeft,
  LogOut,
  Move,
  Play,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import type { HudState } from '../games/contracts';
import { soundEngine } from '../session/audio';
import {
  GameCheckboxRow,
  GameSectionHeader,
  GameSliderRow,
} from './gameSettingsPrimitives';

interface GamePauseOverlayProps {
  gameName: string;
  isTrainingMode: boolean;
  isSoloPuzzleCanvas: boolean;
  isChromaRunner: boolean;
  isArrowSword: boolean;
  isAiSpectate: boolean;
  isMobileOrTablet: boolean;
  isAbxyGamepadGame: boolean;
  hasPrimaryHuman: boolean;
  pauseReason: string;
  hud: HudState | null;
  muted: boolean;
  desktopVirtualControlsPreview: boolean;
  virtualOverlayActive: boolean;
  virtualControlsOpacity: number;
  onToggleMute: () => void;
  onToggleDesktopVirtualPreview: () => void;
  onChangeVirtualControlsOpacity: (next: number) => void;
  onStartEditingFireLayout: () => void;
  onResume: () => void;
  onOpenSettings: () => void;
  onExitToSetup: () => void;
  onExitToLobby: () => void;
}

/**
 * 游戏原生全屏暂停界面（与设置页、结算页共享同一套暗色战术主机视觉语言）：
 * - 零 backdrop-blur，使用深邃黑曜石半透明遮罩保持画布合成高性能；
 * - 顶部极简状态栏；
 * - 左侧竖向指令导轨 + 细光分割线与选中菱形节点；
 * - 右侧开放式战况与快捷音频/触控调节画布（无网页套盒）。
 */
export function GamePauseOverlay({
  gameName,
  isTrainingMode,
  isSoloPuzzleCanvas,
  isChromaRunner,
  isArrowSword,
  isAiSpectate,
  isMobileOrTablet,
  isAbxyGamepadGame,
  hasPrimaryHuman,
  pauseReason,
  hud,
  muted,
  desktopVirtualControlsPreview,
  virtualOverlayActive,
  virtualControlsOpacity,
  onToggleMute,
  onToggleDesktopVirtualPreview,
  onChangeVirtualControlsOpacity,
  onStartEditingFireLayout,
  onResume,
  onOpenSettings,
  onExitToSetup,
  onExitToLobby,
}: GamePauseOverlayProps) {
  const [masterVolume, setMasterVolume] = useState<number>(() => soundEngine.getVolume());

  const showTouchQuickControls =
    !isAiSpectate && !isSoloPuzzleCanvas && !isArrowSword && hasPrimaryHuman;

  const resumeLabel = isSoloPuzzleCanvas
    ? '继续闯关'
    : isChromaRunner
    ? '继续跑酷'
    : isArrowSword
    ? '继续征途'
    : isTrainingMode
    ? '继续练习'
    : '继续对战';

  const statusText =
    pauseReason === 'background'
      ? '页面切入后台已自动暂停'
      : isTrainingMode
      ? '道场模拟与发球机已冻结'
      : isSoloPuzzleCanvas
      ? '闯关计时与牌面已冻结'
      : '计时与战场模拟均已冻结';

  const handleVolumeChange = (next: number) => {
    setMasterVolume(next);
    soundEngine.setVolume(next);
    if (next > 0 && muted) {
      onToggleMute();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isTrainingMode ? '练习已暂停' : '已暂停'}
      data-testid="game-pause-overlay"
      className="game-settings-shell absolute inset-0 z-40 flex flex-col overflow-hidden select-none"
      style={{
        backgroundColor: 'rgba(9, 14, 25, 0.96)',
        backgroundImage:
          'radial-gradient(ellipse 68% 52% at 14% 12%, rgba(56, 104, 178, 0.22), transparent 68%), radial-gradient(ellipse 56% 46% at 86% 88%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 70%)',
      }}
    >
      {/* 顶部极简暂停栏 */}
      <header className="shrink-0 h-14 sm:h-[62px] px-4 sm:px-8 flex items-center justify-between gap-3 border-b border-white/[0.09] bg-[#0B1120]/98">
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <h2 className="font-display text-base sm:text-xl font-bold tracking-wider text-[#F4F8FF] whitespace-nowrap shrink-0">
            {isTrainingMode ? '练习已暂停' : '已暂停'}
          </h2>
          <span className="h-4 w-px bg-white/16 shrink-0" aria-hidden="true" />
          <span className="text-xs sm:text-sm font-medium text-[#95A7C4] truncate">
            {gameName}
          </span>
          <span className="hidden md:inline text-xs text-[#6E819F] whitespace-nowrap">
            · {statusText}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isMobileOrTablet && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[#8D9FB9] whitespace-nowrap">
              <span>按</span>
              <kbd className="px-1.5 py-0.5 rounded-[3px] bg-white/[0.07] border border-white/16 font-mono-num text-[11px] text-[#E6EEF9]">
                Esc
              </kbd>
              <span>继续</span>
            </span>
          )}
          <span className="sm:hidden text-[11px] text-[#7E90AC] whitespace-nowrap">
            {statusText}
          </span>
        </div>
      </header>

      {/* 主体双栏游戏菜单：左侧竖向指令导轨 + 右侧开放式战况与快捷调节 */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
        {/* 左侧竖向指令导轨（桌面端常驻左导轨，带发光细分割线与菱形节点；手机端位于上方清晰直达） */}
        <aside
          aria-label="暂停操作菜单"
          className="relative w-full md:w-[230px] lg:w-[260px] shrink-0 md:h-full md:overflow-y-auto px-4 py-4 md:px-0 md:py-8 flex flex-col justify-between border-b md:border-b-0 border-white/[0.08]"
        >
          {/* 右侧发光细分割线（桌面端） */}
          <div
            aria-hidden="true"
            className="hidden md:block pointer-events-none absolute top-4 bottom-4 right-[6px] w-px bg-gradient-to-b from-transparent via-[#8EB0E0]/34 to-transparent"
          />

          <nav className="grid grid-cols-2 md:flex md:flex-col gap-2 md:gap-1.5">
            {/* 唯一主操作：继续游戏（桌面端高亮光带 + 菱形节点，手机端全宽主题主按钮） */}
            <button
              type="button"
              data-testid="pause-resume-btn"
              onClick={onResume}
              className="col-span-2 md:col-span-1 relative h-12 md:h-[54px] px-4 md:pl-7 md:pr-6 rounded-[4px] md:rounded-none flex items-center justify-center md:justify-start gap-2.5 text-sm md:text-[15px] font-bold text-[var(--accent-foreground)] md:text-white cursor-pointer transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)] md:bg-transparent md:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <span
                aria-hidden="true"
                className="hidden md:block pointer-events-none absolute inset-y-0.5 left-0 right-[6px]"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--accent) 30%, transparent) 100%)',
                }}
              />
              <span
                aria-hidden="true"
                className="hidden md:block pointer-events-none absolute right-[2.5px] top-1/2 -translate-y-1/2 w-[8px] h-[8px] rotate-45 bg-[#F2F7FF]"
                style={{
                  boxShadow:
                    '0 0 10px 2px color-mix(in srgb, var(--accent) 90%, #ffffff)',
                }}
              />
              <Play className="relative z-10 w-4 h-4 fill-current shrink-0" aria-hidden="true" />
              <span className="relative z-10 whitespace-nowrap">{resumeLabel}</span>
            </button>

            <button
              type="button"
              data-testid="pause-settings-btn"
              onClick={onOpenSettings}
              className="h-11 md:h-[50px] px-3.5 md:pl-7 md:pr-6 rounded-[4px] md:rounded-none bg-white/[0.05] md:bg-transparent hover:bg-white/[0.08] border border-white/12 md:border-0 flex items-center justify-center md:justify-start gap-2.5 text-[13px] md:text-sm font-medium text-[#CBD7EA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#8DA4C6] shrink-0" aria-hidden="true" />
              <span>游戏设置</span>
            </button>

            <button
              type="button"
              data-testid="pause-return-setup-btn"
              onClick={onExitToSetup}
              className="h-11 md:h-[50px] px-3.5 md:pl-7 md:pr-6 rounded-[4px] md:rounded-none bg-white/[0.05] md:bg-transparent hover:bg-white/[0.08] border border-white/12 md:border-0 flex items-center justify-center md:justify-start gap-2.5 text-[13px] md:text-sm font-medium text-[#CBD7EA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 text-[#8DA4C6] shrink-0" aria-hidden="true" />
              <span>游戏大厅</span>
            </button>

            <button
              type="button"
              data-testid="pause-exit-lobby-btn"
              onClick={onExitToLobby}
              className="col-span-2 md:col-span-1 h-11 md:h-[50px] px-3.5 md:pl-7 md:pr-6 rounded-[4px] md:rounded-none bg-white/[0.04] md:bg-transparent hover:bg-rose-500/15 border border-white/10 md:border-0 flex items-center justify-center md:justify-start gap-2.5 text-[13px] md:text-sm font-medium text-[#B9C7DC] hover:text-rose-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 text-[#8DA4C6] shrink-0" aria-hidden="true" />
              <span>退出至主大厅</span>
            </button>
          </nav>

          <div className="hidden md:block px-7 pt-6">
            <p className="text-[11px] leading-relaxed text-[#6E819F]">
              {statusText}
            </p>
          </div>
        </aside>

        {/* 右侧开放式战况与快捷调节画布 */}
        <main className="flex-1 min-w-0 md:h-full md:overflow-y-auto px-4 sm:px-8 lg:px-12 py-5 sm:py-8">
          <div className="max-w-[760px] space-y-7">
            {/* 当前战况 */}
            {hud && hud.players.length > 0 && (
              <section aria-label="当前战况" className="space-y-3.5">
                <GameSectionHeader
                  title="当前战况"
                  action={
                    hud.roundNumber > 0 ? (
                      <span className="font-mono-num text-xs text-[#9BB0CE]">
                        第 {hud.roundNumber} 回合
                        {hud.roundTimeRemainingSeconds !== null && hud.roundTimeRemainingSeconds > 0
                          ? ` · 剩余 ${Math.ceil(hud.roundTimeRemainingSeconds)}s`
                          : ''}
                      </span>
                    ) : undefined
                  }
                />

                <div
                  className={`grid gap-x-8 gap-y-2.5 px-1 ${
                    hud.players.length === 1
                      ? 'grid-cols-1'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {hud.players.map((p) => (
                    <div
                      key={p.slotId}
                      className="py-2.5 border-b border-white/[0.09] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-[2px] shrink-0"
                          style={{ backgroundColor: p.colorHex }}
                          aria-hidden="true"
                        />
                        <span className="text-sm font-semibold text-[#E8F0FC] truncate">
                          {p.displayName}
                        </span>
                        {p.weaponLabel && (
                          <span className="text-xs text-[#8396B5] whitespace-nowrap">
                            · {p.weaponLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-1 shrink-0">
                        <span className="font-mono-num text-xl font-extrabold text-white leading-none">
                          {isSoloPuzzleCanvas ? `${p.score}%` : p.score}
                        </span>
                        {!isSoloPuzzleCanvas && (
                          <span className="text-[11px] text-[#7F92B0]">分</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 快捷音效控制 */}
            <section aria-label="音频快捷调节" className="space-y-3.5">
              <GameSectionHeader
                title="声音调节"
                action={
                  <button
                    type="button"
                    onClick={() => soundEngine.play('pickup')}
                    disabled={muted || masterVolume === 0}
                    className="h-7 px-2.5 rounded-[3px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/14 text-[11px] font-medium text-[#D8E5F8] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Volume2 className="w-3 h-3 text-[var(--accent)]" aria-hidden="true" />
                    试听
                  </button>
                }
              />

              <div className="px-1 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-2">
                  <GameCheckboxRow
                    label="全局游戏音效"
                    checked={!muted}
                    onChange={(enabled) => {
                      if (enabled === muted) onToggleMute();
                    }}
                    testId="pause-sound-toggle"
                  />
                </div>

                <GameSliderRow
                  label="主音量"
                  value={masterVolume}
                  min={0}
                  max={100}
                  step={5}
                  unit="%"
                  disabled={muted}
                  testId="pause-volume-slider"
                  onChange={handleVolumeChange}
                />
              </div>
            </section>

            {/* 触控与按键预览快捷项（仅动作游戏有真人玩家时显示） */}
            {showTouchQuickControls && (
              <section aria-label="触控快捷调节" className="space-y-3.5">
                <GameSectionHeader title="触控操作" />

                <div className="px-1 space-y-3.5">
                  {!isMobileOrTablet && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-2">
                      <GameCheckboxRow
                        label="手游触屏按键预览"
                        checked={desktopVirtualControlsPreview}
                        onChange={onToggleDesktopVirtualPreview}
                        hint="在桌面端显示移动端虚拟摇杆与技能按钮，便于调试键位与透明度。"
                        testId="pause-virtual-preview-toggle"
                      />
                    </div>
                  )}

                  {virtualOverlayActive && (
                    <GameSliderRow
                      label="虚拟按键透明度"
                      value={virtualControlsOpacity}
                      min={10}
                      max={80}
                      step={5}
                      unit="%"
                      testId="pause-virtual-opacity-slider"
                      onChange={onChangeVirtualControlsOpacity}
                    />
                  )}

                  {!isAbxyGamepadGame && !isChromaRunner && virtualOverlayActive && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={onStartEditingFireLayout}
                        className="h-9 px-4 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-xs sm:text-[13px] font-medium text-[#E8F0FC] inline-flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Move className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                        <span>拖动调整开火键位置</span>
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
