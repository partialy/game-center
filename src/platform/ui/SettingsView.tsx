import { useMemo, useRef, useState } from 'react';
import { Button, Modal } from '@heroui/react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Code2,
  Cpu,
  Eye,
  RotateCcw,
  Trash2,
  Undo2,
  Volume2,
} from 'lucide-react';
import type {
  ArenaSeatConfig,
  CustomBotScriptRecord,
  GameDefinition,
  GameMode,
  PlayerProfile,
  PlayerSlotId,
  RulePreset,
  SingleMatchup,
  SoundEventKind,
  ValidationIssue,
} from '../games/contracts';
import { RulePresetsPanel, RulesForm } from '../settings/RulesForm';
import type { KeyCaptureTarget } from '../input/keyboardVisualizer';
import { useMobileViewport } from '../mobile/MobileViewportContext';
import { soundEngine } from '../session/audio';
import { useTheme } from '../theme/ThemeContext';
import {
  ACCENT_PRESETS,
  normalizeHexColor,
  type ThemeMode,
} from '../theme/themeStore';
import { TankItemsArmoryPanel } from '../../games/tank-battle/ui/TankItemsArmoryPanel';
import type { TankBattleRules } from '../../games/tank-battle/types';
import { StickmanItemsArmoryPanel } from '../../games/stickman-duel/ui/StickmanItemsArmoryPanel';
import type { StickmanDuelRules } from '../../games/stickman-duel/types';
import { ArenaRosterPanel } from './ArenaRosterPanel';
import {
  PlayerSetupPanel,
  resolveSlotAiSelection,
  resolveSlotController,
} from './PlayerSetupPanel';
import { VisualKeyboard } from './VisualKeyboard';
import {
  resolveFallbackCategory,
  resolveVisibleSettingsCategories,
  type SettingsCategoryId,
} from './gameSettingsLogic';
import {
  GameCheckboxRow,
  GameSectionHeader,
  GameSegmentedRow,
  GameSliderRow,
} from './gameSettingsPrimitives';

interface SettingsViewProps<TRules extends Record<string, unknown>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  games: GameDefinition<any, any>[];
  selectedGame: GameDefinition<TRules, unknown>;
  onSelectGame: (gameId: string) => void;
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  singleMatchup: SingleMatchup;
  onSingleMatchupChange: (matchup: SingleMatchup) => void;
  aiModelBySlot: Record<PlayerSlotId, string>;
  onAiModelChange: (slotId: PlayerSlotId, modelId: string) => void;
  customBotScripts: CustomBotScriptRecord[];
  arenaSeats: ArenaSeatConfig[];
  onArenaSeatsChange: (next: ArenaSeatConfig[]) => void;
  onOpenAiStudio: (tab?: 'prompt' | 'editor') => void;
  profiles: PlayerProfile[];
  bindingsBySlot: Record<PlayerSlotId, Record<string, string>>;
  rules: TRules;
  presets: RulePreset<TRules>[];
  activePresetId: string | null;
  ruleIssues: ValidationIssue[];
  storageNotice: string | null;
  inPausedMatch?: boolean;
  onBack: () => void;
  onProfileChange: (slotId: PlayerSlotId, patch: Partial<PlayerProfile>) => void;
  onBindingChange: (slotId: PlayerSlotId, actionId: string, keyCode: string) => void;
  onResetBindings: () => void;
  onChangeRules: (next: TRules) => void;
  onSelectPreset: (presetId: string | null) => void;
  onSaveNewPreset: (name: string) => void;
  onDeletePreset: (presetId: string) => void;
  onResetAllRules: () => void;
  onResetGroupRules: (groupId: string) => void;
  devDebugMode?: boolean;
  onToggleDevDebugMode?: () => void;
  matchHistoryCount?: number;
  onClearMatchHistory?: () => void;
}

/**
 * 游戏原生全屏设置界面：
 * - 顶部精简返回与标题条 + 右上角功能操作按钮
 * - 左侧竖向分类导轨（发光分割线 + 当前项菱形定位指示）
 * - 右侧开放式设置画布（无网页套盒卡片，采用双列勾选开关、连体挡位分段器与开放步进/滑块）
 */
export function SettingsView<TRules extends Record<string, unknown>>({
  games,
  selectedGame,
  onSelectGame,
  gameMode,
  onGameModeChange,
  singleMatchup,
  onSingleMatchupChange,
  aiModelBySlot,
  onAiModelChange,
  customBotScripts,
  arenaSeats,
  onArenaSeatsChange,
  onOpenAiStudio,
  profiles,
  bindingsBySlot,
  rules,
  presets,
  activePresetId,
  ruleIssues,
  storageNotice,
  inPausedMatch = false,
  onBack,
  onProfileChange,
  onBindingChange,
  onResetBindings,
  onChangeRules,
  onSelectPreset,
  onSaveNewPreset,
  onDeletePreset,
  onResetAllRules,
  onResetGroupRules,
  devDebugMode = false,
  onToggleDevDebugMode,
  matchHistoryCount = 0,
  onClearMatchHistory,
}: SettingsViewProps<TRules>) {
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('basic');
  const [navDirection, setNavDirection] = useState<1 | -1>(1);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<PlayerSlotId>(
    () => profiles[0]?.slotId ?? 'p1'
  );
  const [capturingTarget, setCapturingTarget] = useState<KeyCaptureTarget | null>(null);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [volume, setVolume] = useState(() => soundEngine.getVolume());
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const {
    mode: themeMode,
    accentHex,
    setMode: setThemeMode,
    setAccentHex,
    resetTheme,
  } = useTheme();

  const {
    virtualControlsOpacity,
    setVirtualControlsOpacity,
    fireButtonPos,
    setFireButtonPos,
    isFullscreen,
    canRequestFullscreen,
    requestLandscapeFullscreen,
    exitFullscreen,
  } = useMobileViewport();

  const mappedActions =
    rules.controlMode === 'intuitive'
      ? selectedGame.actions.map((a) => {
          if (a.id === 'forward') return { ...a, label: '向上' };
          if (a.id === 'backward') return { ...a, label: '向下' };
          if (a.id === 'turnLeft') return { ...a, label: '向左' };
          if (a.id === 'turnRight') return { ...a, label: '向右' };
          return a;
        })
      : selectedGame.actions;

  const isSinglePlayerOnly = selectedGame.maxPlayers === 1;
  const visibleCategories = useMemo(
    () => resolveVisibleSettingsCategories(selectedGame),
    [selectedGame]
  );

  const effectiveCategory = resolveFallbackCategory(activeCategory, visibleCategories);

  const isBrawl = !isSinglePlayerOnly && gameMode === 'brawl';
  const brawlHumanCount = arenaSeats.filter((s) => s.controller === 'human').length;
  const humanProfiles = isSinglePlayerOnly
    ? profiles.slice(0, 1)
    : isBrawl
    ? profiles.slice(0, Math.min(2, brawlHumanCount))
    : profiles.filter(
        (p) => resolveSlotController(p.slotId, gameMode, singleMatchup) === 'human'
      );

  const effectiveSelectedSlotId = humanProfiles.some((p) => p.slotId === selectedSlotId)
    ? selectedSlotId
    : humanProfiles[0]?.slotId ?? profiles[0]?.slotId ?? 'p1';

  const errorCountByCategory = useMemo(() => {
    const fieldToGroup = new Map(selectedGame.ruleFields.map((f) => [f.key, f.group]));
    const counts = new Map<SettingsCategoryId, number>();
    for (const issue of ruleIssues) {
      if (issue.severity !== 'error') continue;
      const g = fieldToGroup.get(issue.field);
      if (!g) continue;
      const cat = visibleCategories.find((c) => c.ruleGroups?.includes(g));
      if (cat) counts.set(cat.id, (counts.get(cat.id) ?? 0) + 1);
    }
    return counts;
  }, [ruleIssues, selectedGame.ruleFields, visibleCategories]);

  const botModels = selectedGame.botModels ?? [];

  const showToast = (msg: string) => {
    setActionFeedback(msg);
    window.setTimeout(() => {
      setActionFeedback((cur) => (cur === msg ? null : cur));
    }, 2400);
  };

  const handleSelectCategory = (nextId: SettingsCategoryId) => {
    if (nextId === effectiveCategory) return;
    const prevIdx = visibleCategories.findIndex((c) => c.id === effectiveCategory);
    const nextIdx = visibleCategories.findIndex((c) => c.id === nextId);
    setNavDirection(nextIdx >= prevIdx ? 1 : -1);
    setActiveCategory(nextId);
    workspaceRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleApplyCustomHex = (raw: string) => {
    setHexDraft(raw);
    const trimmed = raw.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(trimmed) || /^#?[0-9a-fA-F]{3}$/.test(trimmed)) {
      setAccentHex(normalizeHexColor(trimmed));
    }
  };

  const handleConfirmClearHistory = () => {
    onClearMatchHistory?.();
    setClearModalOpen(false);
    showToast('已清空全部历史战绩与录像记录');
  };

  const handleResetActiveCategory = () => {
    if (effectiveCategory === 'basic') {
      if (selectedGame.ruleGroups.some((g) => g.id === 'match')) {
        onResetGroupRules('match');
      }
      showToast('已恢复基础赛制默认设置');
      return;
    }
    if (effectiveCategory === 'appearance') {
      resetTheme();
      setHexDraft(null);
      showToast('已恢复默认图像与主题配色');
      return;
    }
    if (effectiveCategory === 'gameplay') {
      if (selectedGame.ruleGroups.some((g) => g.id === 'combat')) {
        onResetGroupRules('combat');
      }
      if (selectedGame.ruleGroups.some((g) => g.id === 'advanced')) {
        onResetGroupRules('advanced');
      }
      showToast('已恢复战斗规则默认参数');
      return;
    }
    if (effectiveCategory === 'map') {
      onResetGroupRules('map');
      showToast('已恢复地图默认配置');
      return;
    }
    if (effectiveCategory === 'items') {
      for (const gid of ['drops', 'items', 'special']) {
        if (selectedGame.ruleGroups.some((g) => g.id === gid)) {
          onResetGroupRules(gid);
        }
      }
      showToast('已恢复道具默认配置');
      return;
    }
    if (effectiveCategory === 'controls') {
      onResetBindings();
      setVirtualControlsOpacity(55);
      setFireButtonPos(null);
      showToast('已恢复默认键位与触控设置');
      return;
    }
    if (effectiveCategory === 'audio') {
      soundEngine.resetDefaults();
      setMuted(false);
      setVolume(100);
      showToast('已恢复默认声音设置');
      return;
    }
    onResetAllRules();
    showToast('已恢复当前游戏全部默认规则');
  };

  const handlePlaySoundSample = (kind: SoundEventKind) => {
    if (muted) {
      soundEngine.setMuted(false);
      setMuted(false);
    }
    soundEngine.play(kind);
  };

  const audioSamples = useMemo<Array<{ label: string; kind: SoundEventKind }>>(() => {
    if (selectedGame.id === 'sheep-match' || selectedGame.id === 'fruit-sort') {
      return [
        { label: '选牌音效', kind: 'sheep_pick' },
        { label: '三消音效', kind: 'sheep_match' },
        { label: '过关结算', kind: 'sheep_level_clear' },
      ];
    }
    if (selectedGame.id === 'chroma-runner') {
      return [
        { label: '跃迁切色', kind: 'runner_switch' },
        { label: '加速踏板', kind: 'runner_boost' },
        { label: '赛道通关', kind: 'runner_clear' },
      ];
    }
    if (selectedGame.id === 'arrow-sword') {
      return [
        { label: '箭雨齐射', kind: 'arrow_shoot' },
        { label: '强化升级', kind: 'arrow_levelup' },
        { label: '击败 Boss', kind: 'arrow_boss_down' },
      ];
    }
    if (selectedGame.id === 'stickman-duel') {
      return [
        { label: '重拳挥剑', kind: 'stick_sword' },
        { label: '格挡金鸣', kind: 'stick_sword_clang' },
        { label: '回合胜利', kind: 'round_win' },
      ];
    }
    return [
      { label: '炮火发射', kind: 'fire_shotgun' },
      { label: '道具拾取', kind: 'pickup' },
      { label: '对局胜利', kind: 'match_win' },
    ];
  }, [selectedGame.id]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-testid="settings-shell"
        className="game-settings-shell h-full w-full overflow-hidden flex flex-col select-none"
      >
        {/* 顶部游戏设置顶栏（返回 + 标题 + 快捷切换游戏 / 右侧战术按钮） */}
        <header className="shrink-0 h-14 sm:h-[62px] px-2.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3 border-b border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent">
          <div className="flex-1 flex items-center gap-1.5 sm:gap-4 min-w-0">
            <button
              type="button"
              data-testid="settings-back-btn"
              aria-label={inPausedMatch ? '返回暂停界面' : '返回'}
              onClick={onBack}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-[4px] flex items-center justify-center text-[#DCE6F5] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <Undo2 className="w-5 h-5" aria-hidden="true" />
            </button>

            <h1 className="font-display text-sm sm:text-lg font-bold tracking-wider text-[#F3F7FE] whitespace-nowrap shrink-0">
              设置
            </h1>

            {games.length > 1 && (
              <>
                <span className="h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />
                <select
                  aria-label="选择要配置的游戏"
                  data-testid="settings-game-select"
                  value={selectedGame.id}
                  onChange={(e) => onSelectGame(e.target.value)}
                  className="h-8 sm:h-9 px-2 sm:px-3 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.1] border border-white/12 text-xs sm:text-[13px] font-medium text-[#E5EEF9] focus:outline-none focus:border-[var(--accent)] cursor-pointer min-w-0 w-full max-w-[104px] sm:max-w-[180px] truncate"
                >
                  {games.map((g) => (
                    <option key={g.id} value={g.id} className="bg-[#11192B] text-[#EDF2FA]">
                      {g.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {selectedGame.aiSdk && (
              <button
                type="button"
                data-testid="settings-open-studio-btn"
                onClick={() => onOpenAiStudio('prompt')}
                className="h-8 sm:h-9 px-2.5 sm:px-4 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-xs sm:text-[13px] font-medium text-[#EAF1FC] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Code2 className="hidden sm:block w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>AI工坊</span>
                {customBotScripts.length > 0 && (
                  <span className="font-mono-num text-[var(--accent)]">
                    {customBotScripts.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="settings-reset-active-btn"
              onClick={handleResetActiveCategory}
              className="h-8 sm:h-9 px-2.5 sm:px-4 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-xs sm:text-[13px] font-medium text-[#EAF1FC] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <RotateCcw className="hidden sm:block w-3.5 h-3.5 text-[#9BB0CE]" aria-hidden="true" />
              <span>恢复默认</span>
            </button>
          </div>
        </header>

        {/* 主体双栏游戏布局：左侧竖向分类导轨 + 右侧开放式设置画布 */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* 左侧竖向分类导轨（桌面与移动端统一保持游戏原生竖排导轨） */}
          <aside
            aria-label="设置分类导航"
            className="relative w-[84px] sm:w-[138px] md:w-[170px] shrink-0 h-full overflow-y-auto py-4 sm:py-6 flex flex-col"
          >
            {/* 右侧发光细分割线（内缩 6px 以给发光菱形留足完整展示空间，避免被滚动区裁切） */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-3 bottom-3 right-[6px] w-px bg-gradient-to-b from-transparent via-[#8EB0E0]/32 to-transparent"
            />

            <nav className="flex flex-col gap-1 sm:gap-1.5">
              {visibleCategories.map((cat) => {
                const active = cat.id === effectiveCategory;
                const errCount = errorCountByCategory.get(cat.id) ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`settings-cat-${cat.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`relative w-full h-12 sm:h-[52px] pl-2 pr-3 sm:pl-4 sm:pr-5 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--accent)] ${
                      active
                        ? 'text-white font-semibold'
                        : 'text-[#899AB5] hover:text-[#DDE7F6] font-medium'
                    }`}
                  >
                    {/* 当前项柔和横向光晕 */}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0.5 left-0 right-[6px]"
                        style={{
                          background:
                            'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--accent) 26%, transparent) 100%)',
                        }}
                      />
                    )}

                    {/* 竖向导轨边缘发光菱形节点（居中落于发光细分割线上，完整无裁切） */}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-[2.5px] top-1/2 -translate-y-1/2 w-[8px] h-[8px] rotate-45 bg-[var(--accent)] border border-white/85 shadow-[0_0_10px_var(--accent)]"
                      />
                    )}

                    <span className="relative text-[13px] sm:text-[15px] tracking-wide">
                      {cat.label}
                    </span>

                    {errCount > 0 && (
                      <span className="relative font-mono-num text-[11px] font-bold text-red-400">
                        {errCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* 右侧开放式设置画布 */}
          <main
            ref={workspaceRef}
            data-testid="settings-workspace"
            className="flex-1 min-w-0 min-h-0 overflow-y-auto px-4 sm:px-9 md:px-14 py-5 sm:py-7 select-text"
          >
            <div className="max-w-[920px] space-y-6 pb-8">
              {inPausedMatch && (
                <div
                  role="status"
                  className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-[4px] bg-sky-500/12 border border-sky-400/30 text-sky-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>对局已暂停，规则修改将在下场开局生效。</span>
                </div>
              )}

              {storageNotice && (
                <div
                  role="status"
                  className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-[4px] bg-amber-500/12 border border-amber-400/30 text-amber-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{storageNotice}</span>
                </div>
              )}

              {actionFeedback && (
                <div
                  role="status"
                  className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-[4px] bg-emerald-500/14 border border-emerald-400/35 text-emerald-200"
                >
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{actionFeedback}</span>
                </div>
              )}

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${selectedGame.id}-${effectiveCategory}`}
                  data-testid={`settings-panel-${effectiveCategory}`}
                  initial={{ opacity: 0, y: navDirection * 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -navDirection * 5 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                >
                  {/* 1. 基础：对战模式挡位 + 赛制开放式规则 + 玩家与 AI 阵容 */}
                  {effectiveCategory === 'basic' && (
                    <div className="space-y-7">
                      {!isSinglePlayerOnly && (
                        <GameSegmentedRow
                          label="对战模式"
                          selectedId={gameMode}
                          onChange={(id) => onGameModeChange(id as GameMode)}
                          hint="单人可与 AI 交手或观战；多人支持同屏双人；AI 乱斗支持 2～8 席混战。"
                          options={[
                            { id: 'single', label: '单人模式', testId: 'settings-mode-single' },
                            { id: 'multi', label: '多人模式', testId: 'settings-mode-multi' },
                            { id: 'brawl', label: 'AI 乱斗', testId: 'settings-mode-brawl' },
                          ]}
                        />
                      )}

                      {selectedGame.ruleGroups.some((g) => g.id === 'match') && (
                        <RulesForm
                          game={selectedGame}
                          rules={rules}
                          presets={presets}
                          activePresetId={activePresetId}
                          issues={ruleIssues}
                          onChangeRules={onChangeRules}
                          onSelectPreset={onSelectPreset}
                          onSaveNewPreset={onSaveNewPreset}
                          onDeletePreset={onDeletePreset}
                          onResetAllRules={onResetAllRules}
                          onResetGroupRules={onResetGroupRules}
                          filterGroupIds={['match']}
                          layout="game"
                          hideHeader
                          hidePresetBar
                        />
                      )}

                      <div className="space-y-4">
                        <GameSectionHeader
                          title={isBrawl ? '乱斗席位编排' : '玩家与对手配置'}
                        />
                        {isBrawl ? (
                          <ArenaRosterPanel
                            game={selectedGame}
                            seats={arenaSeats}
                            customBotScripts={customBotScripts}
                            rules={rules}
                            onSeatsChange={onArenaSeatsChange}
                            onApplyRecommendedMapSize={(cols, rows) =>
                              onChangeRules({
                                ...rules,
                                gridCols: cols,
                                gridRows: rows,
                                mapCode: '',
                              } as TRules)
                            }
                            onOpenAiStudio={onOpenAiStudio}
                          />
                        ) : (
                          <PlayerSetupPanel
                            profiles={isSinglePlayerOnly ? profiles.slice(0, 1) : profiles}
                            actions={mappedActions}
                            bindingsBySlot={bindingsBySlot}
                            gameMode={isSinglePlayerOnly ? 'multi' : gameMode}
                            singleMatchup={singleMatchup}
                            onSingleMatchupChange={onSingleMatchupChange}
                            botModels={selectedGame.botModels}
                            customBotScripts={customBotScripts}
                            aiModelBySlot={aiModelBySlot}
                            onAiModelChange={onAiModelChange}
                            onOpenAiStudio={selectedGame.aiSdk ? onOpenAiStudio : undefined}
                            onProfileChange={onProfileChange}
                            onBindingChange={onBindingChange}
                            onResetBindings={onResetBindings}
                            selectedSlotId={effectiveSelectedSlotId}
                            onSelectSlot={setSelectedSlotId}
                            capturingTarget={capturingTarget}
                            onCapturingTargetChange={setCapturingTarget}
                            hideKeybindings
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* 2. 图像：主题挡位 + 强调色盘 + 画面/显示双列勾选 */}
                  {effectiveCategory === 'appearance' && (
                    <div className="space-y-7">
                      <GameSegmentedRow
                        label="界面风格"
                        selectedId={themeMode}
                        onChange={(key) => setThemeMode(key as ThemeMode)}
                        hint="控制平台通用界面与弹窗的明暗模式，即时生效。"
                        options={[
                          { id: 'dark', label: '深色', testId: 'theme-mode-dark' },
                          { id: 'light', label: '浅色', testId: 'theme-mode-light' },
                          { id: 'system', label: '跟随系统', testId: 'theme-mode-system' },
                        ]}
                      />

                      <div className="space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-5">
                          <span className="sm:w-36 shrink-0 text-[13px] sm:text-sm font-medium text-[#DCE6F5] sm:pt-2">
                            主题强调色
                          </span>

                          <div className="flex-1 space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-w-[540px]">
                              {ACCENT_PRESETS.map((preset) => {
                                const active =
                                  accentHex.toUpperCase() === preset.hex.toUpperCase();
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    data-testid={`accent-preset-${preset.id}`}
                                    aria-pressed={active}
                                    onClick={() => {
                                      setAccentHex(preset.hex);
                                      setHexDraft(null);
                                    }}
                                    className={`h-10 px-3 rounded-[4px] border flex items-center gap-2.5 transition-colors cursor-pointer ${
                                      active
                                        ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-white'
                                        : 'border-white/12 bg-[#11192A]/85 text-[#B9C8DF] hover:border-white/25 hover:text-white'
                                    }`}
                                  >
                                    <span
                                      className="w-4 h-4 rounded-[3px] shrink-0 flex items-center justify-center"
                                      style={{ backgroundColor: preset.hex }}
                                    >
                                      {active && (
                                        <Check
                                          className="w-3 h-3 text-white stroke-[3]"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </span>
                                    <span className="text-xs font-medium truncate">
                                      {preset.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <label
                                htmlFor="custom-accent-color-picker"
                                className="inline-flex items-center gap-2 text-xs text-[#9BB0CE] cursor-pointer"
                              >
                                <span>自定义色值</span>
                                <input
                                  id="custom-accent-color-picker"
                                  data-testid="accent-color-picker"
                                  type="color"
                                  value={accentHex}
                                  onChange={(e) => {
                                    setAccentHex(e.target.value);
                                    setHexDraft(null);
                                  }}
                                  className="w-7 h-7 rounded-[3px] border border-white/20 bg-transparent cursor-pointer p-0.5"
                                />
                              </label>

                              <input
                                aria-label="自定义强调色 HEX 值"
                                data-testid="accent-hex-input"
                                type="text"
                                maxLength={7}
                                value={hexDraft ?? accentHex}
                                onChange={(e) => handleApplyCustomHex(e.target.value)}
                                onBlur={() => setHexDraft(null)}
                                placeholder="#E85D3F"
                                className="w-24 h-8 px-2.5 rounded-[4px] font-mono-num text-xs bg-[#11192A]/90 text-[#F1F6FE] border border-white/16 focus:outline-none focus:border-[var(--accent)]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <GameSectionHeader title="显示与调试选项" />
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 lg:gap-x-14 gap-y-4">
                          {onToggleDevDebugMode && (
                            <GameCheckboxRow
                              label="帧率与调试叠加层"
                              hint="对局内按 F3 亦可快速开关，实时展示 FPS、AI 决策耗时与弹道预测。"
                              testId="settings-dev-debug-switch"
                              checked={devDebugMode}
                              onChange={() => onToggleDevDebugMode()}
                            />
                          )}

                          {canRequestFullscreen && (
                            <GameCheckboxRow
                              label="全屏沉浸显示"
                              hint="进入全屏游玩以获得更大视野与更顺手的移动端触控空间。"
                              checked={isFullscreen}
                              onChange={(next) =>
                                void (next
                                  ? requestLandscapeFullscreen()
                                  : exitFullscreen())
                              }
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 3. 战斗：开放式战斗与高级手感参数 */}
                  {effectiveCategory === 'gameplay' && (
                    <RulesForm
                      game={selectedGame}
                      rules={rules}
                      presets={presets}
                      activePresetId={activePresetId}
                      issues={ruleIssues}
                      onChangeRules={onChangeRules}
                      onSelectPreset={onSelectPreset}
                      onSaveNewPreset={onSaveNewPreset}
                      onDeletePreset={onDeletePreset}
                      onResetAllRules={onResetAllRules}
                      onResetGroupRules={onResetGroupRules}
                      filterGroupIds={['combat', 'advanced']}
                      excludeFieldKeys={['controlMode']}
                      layout="game"
                      hideHeader
                      hidePresetBar
                    />
                  )}

                  {/* 4. 地图：开放式地图尺寸/模板/种子配置 */}
                  {effectiveCategory === 'map' && (
                    <RulesForm
                      game={selectedGame}
                      rules={rules}
                      presets={presets}
                      activePresetId={activePresetId}
                      issues={ruleIssues}
                      onChangeRules={onChangeRules}
                      onSelectPreset={onSelectPreset}
                      onSaveNewPreset={onSaveNewPreset}
                      onDeletePreset={onDeletePreset}
                      onResetAllRules={onResetAllRules}
                      onResetGroupRules={onResetGroupRules}
                      filterGroupIds={['map']}
                      layout="game"
                      hideHeader
                      hidePresetBar
                    />
                  )}

                  {/* 5. 道具：专属军械库或开放式掉落参数 */}
                  {effectiveCategory === 'items' &&
                    (selectedGame.id === 'tank-battle' ? (
                      <TankItemsArmoryPanel
                        rules={rules as unknown as TankBattleRules}
                        issues={ruleIssues}
                        onChangeRules={(next) =>
                          onChangeRules(next as unknown as TRules)
                        }
                      />
                    ) : selectedGame.id === 'stickman-duel' ? (
                      <StickmanItemsArmoryPanel
                        rules={rules as unknown as StickmanDuelRules}
                        issues={ruleIssues}
                        onChangeRules={(next) =>
                          onChangeRules(next as unknown as TRules)
                        }
                      />
                    ) : (
                      <RulesForm
                        game={selectedGame}
                        rules={rules}
                        presets={presets}
                        activePresetId={activePresetId}
                        issues={ruleIssues}
                        onChangeRules={onChangeRules}
                        onSelectPreset={onSelectPreset}
                        onSaveNewPreset={onSaveNewPreset}
                        onDeletePreset={onDeletePreset}
                        onResetAllRules={onResetAllRules}
                        onResetGroupRules={onResetGroupRules}
                        filterGroupIds={['drops', 'items', 'special']}
                        layout="game"
                        hideHeader
                        hidePresetBar
                      />
                    ))}

                  {/* 6. 操作：方向操控挡位 + 触控虚拟按键调节 + 键盘映射 */}
                  {effectiveCategory === 'controls' && (
                    <div className="space-y-7">
                      {typeof rules.controlMode === 'string' && (
                        <GameSegmentedRow
                          label="方向操控模式"
                          selectedId={rules.controlMode}
                          onChange={(key) =>
                            onChangeRules({ ...rules, controlMode: key } as TRules)
                          }
                          description={
                            rules.controlMode === 'intuitive'
                              ? '直觉转向：按屏幕上下左右方向直接移动，炮口平滑跟随。'
                              : '经典坦克：前进/后退沿车头轴线运动，左右键旋转车体。'
                          }
                          options={[
                            { id: 'intuitive', label: '直觉转向' },
                            { id: 'classic', label: '经典坦克' },
                          ]}
                        />
                      )}

                      <div className="space-y-4">
                        <GameSectionHeader title="触控与屏幕按键" />

                        <GameSliderRow
                          label="虚拟按键透明度"
                          hint="调节移动端摇杆与技能按钮的显示不透明度。"
                          testId="settings-virtual-opacity-slider"
                          value={virtualControlsOpacity}
                          min={10}
                          max={80}
                          step={5}
                          unit="%"
                          onChange={setVirtualControlsOpacity}
                        />

                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5">
                          <span className="sm:w-36 shrink-0 text-[13px] sm:text-sm font-medium text-[#DCE6F5]">
                            开火按键位置
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="text-xs text-[#8E9FB9]">
                              {fireButtonPos ? '已自定义拖拽位置' : '默认右下角锚点'}
                            </span>
                            <button
                              type="button"
                              disabled={!fireButtonPos}
                              onClick={() => {
                                setFireButtonPos(null);
                                showToast('已重置开火按键位置');
                              }}
                              className="h-8 px-3 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 border border-white/14 text-xs font-medium text-[#E8F0FC] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                            >
                              重置默认位置
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <GameSectionHeader
                          title="键盘按键映射"
                          action={
                            humanProfiles.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onResetBindings();
                                  showToast('已恢复默认键位绑定');
                                }}
                                className="inline-flex items-center gap-1.5 text-xs text-[#90A2BE] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                恢复默认键位
                              </button>
                            ) : undefined
                          }
                        />

                        {humanProfiles.length > 0 ? (
                          <div className="space-y-4">
                            <VisualKeyboard
                              profiles={humanProfiles}
                              actions={mappedActions}
                              bindingsBySlot={bindingsBySlot}
                              selectedSlotId={effectiveSelectedSlotId}
                              capturingTarget={capturingTarget}
                              onSelectSlot={setSelectedSlotId}
                              onAssignKeyFromClick={(keyCode) => {
                                if (!capturingTarget) return;
                                onBindingChange(
                                  capturingTarget.slotId,
                                  capturingTarget.actionId,
                                  keyCode
                                );
                                setCapturingTarget(null);
                              }}
                            />

                            <PlayerSetupPanel
                              profiles={humanProfiles}
                              actions={mappedActions}
                              bindingsBySlot={bindingsBySlot}
                              gameMode="multi"
                              singleMatchup="human_vs_ai"
                              onProfileChange={onProfileChange}
                              onBindingChange={onBindingChange}
                              onResetBindings={onResetBindings}
                              selectedSlotId={effectiveSelectedSlotId}
                              onSelectSlot={setSelectedSlotId}
                              capturingTarget={capturingTarget}
                              onCapturingTargetChange={setCapturingTarget}
                              keybindingsOnly
                            />
                          </div>
                        ) : (
                          <div
                            data-testid="ai-spectate-keyboard-placeholder"
                            aria-label="全 AI 观战模式说明"
                            className="space-y-3"
                          >
                            <div className="flex items-center gap-2 text-xs text-[#95A7C4]">
                              <Eye className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
                              <span>
                                {isBrawl
                                  ? `当前为全 AI 乱斗观战（${arenaSeats.length} 席），无需配置键盘映射`
                                  : '当前为 AI vs AI 观战模式，无需配置键盘映射'}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              {(isBrawl
                                ? arenaSeats.map((seat) => ({
                                    slotId: seat.slotId,
                                    label: seat.name || seat.slotId.toUpperCase(),
                                    colorHex: seat.colorHex,
                                    selection: resolveSlotAiSelection(
                                      seat.aiSource === 'custom'
                                        ? `custom:${seat.aiModelId}`
                                        : seat.aiModelId,
                                      botModels,
                                      customBotScripts
                                    ),
                                  }))
                                : profiles.map((p) => ({
                                    slotId: p.slotId,
                                    label: p.slotId.toUpperCase(),
                                    colorHex: p.colorHex,
                                    selection: resolveSlotAiSelection(
                                      aiModelBySlot[p.slotId],
                                      botModels,
                                      customBotScripts
                                    ),
                                  }))
                              ).map((entry) => (
                                <div
                                  key={entry.slotId}
                                  className="rounded-[4px] bg-white/[0.04] border border-white/10 px-3 py-2 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EAF1FC] truncate">
                                      <span
                                        className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                        style={{ backgroundColor: entry.colorHex }}
                                      />
                                      {entry.label}
                                    </span>
                                    {entry.selection && (
                                      <span
                                        className="text-[10px] font-mono-num font-bold shrink-0"
                                        style={{ color: entry.selection.accentColor }}
                                      >
                                        {entry.selection.tierText.split(' · ')[0]}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 text-[11px] text-[#8E9FB9] truncate">
                                    <Cpu className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span className="truncate">
                                      {entry.selection?.displayName ?? '战术游击'}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 7. 声音：开关 + 主音量滑块 + 实时音效试听 */}
                  {effectiveCategory === 'audio' && (
                    <div className="space-y-7">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 lg:gap-x-14 gap-y-4">
                        <GameCheckboxRow
                          label="局内合成音效"
                          hint="包含射击、碰撞、卡牌消除、道具触发与结算提示音。"
                          testId="settings-audio-mute-checkbox"
                          checked={!muted}
                          onChange={(enabled) => {
                            soundEngine.setMuted(!enabled);
                            setMuted(!enabled);
                          }}
                        />
                      </div>

                      <GameSliderRow
                        label="总音效音量"
                        testId="settings-audio-volume-slider"
                        value={volume}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                        disabled={muted}
                        onChange={(nextVol) => {
                          setVolume(soundEngine.setVolume(nextVol));
                        }}
                      />

                      <div className="space-y-4">
                        <GameSectionHeader title="当前游戏音效试听" />
                        <div className="flex flex-wrap items-center gap-2.5">
                          {audioSamples.map((sample) => (
                            <button
                              key={sample.kind}
                              type="button"
                              onClick={() => handlePlaySoundSample(sample.kind)}
                              className="h-9 px-4 rounded-[4px] bg-[#131C2E] hover:bg-[#1A263E] border border-white/14 text-xs sm:text-[13px] font-medium text-[#E6EFFB] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                              <span>{sample.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 8. 数据：规则预设 + 本地数据开放式统计行 */}
                  {effectiveCategory === 'data' && (
                    <div className="space-y-7">
                      <div className="space-y-4">
                        <GameSectionHeader title="规则预设管理" />
                        <RulePresetsPanel
                          presets={presets}
                          activePresetId={activePresetId}
                          issues={ruleIssues}
                          onSelectPreset={onSelectPreset}
                          onSaveNewPreset={onSaveNewPreset}
                          onDeletePreset={onDeletePreset}
                          onResetAllRules={onResetAllRules}
                        />
                      </div>

                      <div className="space-y-4">
                        <GameSectionHeader title="本地存储与战绩" />

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 lg:gap-x-14 gap-y-5">
                          <div className="flex items-center justify-between gap-4 py-1">
                            <div className="min-w-0">
                              <div className="text-[13px] sm:text-sm font-medium text-[#DCE6F5]">
                                本地 AI 脚本库
                              </div>
                              <div className="text-xs text-[#8899B4] font-mono-num mt-0.5">
                                已保存 {customBotScripts.length} 份自定义脚本
                              </div>
                            </div>
                            {selectedGame.aiSdk && (
                              <button
                                type="button"
                                onClick={() => onOpenAiStudio('editor')}
                                className="h-9 px-3.5 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-medium text-[#EAF1FC] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              >
                                管理脚本
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-4 py-1">
                            <div className="min-w-0">
                              <div className="text-[13px] sm:text-sm font-medium text-[#DCE6F5]">
                                对局历史战绩
                              </div>
                              <div className="text-xs text-[#8899B4] font-mono-num mt-0.5">
                                共计 {matchHistoryCount} 场对局记录
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid="settings-clear-history-btn"
                              disabled={!onClearMatchHistory || matchHistoryCount === 0}
                              onClick={() => setClearModalOpen(true)}
                              className="h-9 px-3.5 rounded-[4px] bg-red-500/14 hover:bg-red-500/24 disabled:opacity-35 border border-red-400/35 text-xs font-medium text-red-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              清空记录
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>
        </div>

        {/* 二次确认清空历史战绩弹窗 */}
        <Modal.Backdrop
          isOpen={clearModalOpen}
          onOpenChange={setClearModalOpen}
          variant="opaque"
        >
          <Modal.Container placement="center" size="sm">
            <Modal.Dialog className="bg-[#131C2E] text-[#EDF2FA] border border-white/16 rounded-lg p-5 shadow-2xl space-y-4">
              <Modal.Header className="space-y-1">
                <Modal.Heading className="text-base font-bold text-[#F3F7FE]">
                  确认清空历史战绩？
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body className="text-xs text-[#94A5C0] leading-relaxed">
                将永久删除 {matchHistoryCount} 场对局战绩与录像数据，规则预设与 AI 脚本库不受影响。
              </Modal.Body>
              <Modal.Footer className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => setClearModalOpen(false)}
                  className="h-9 px-4 !rounded-[4px]"
                >
                  取消
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  data-testid="confirm-clear-history-btn"
                  onPress={handleConfirmClearHistory}
                  className="h-9 px-4 !rounded-[4px] font-bold"
                >
                  确认清空
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </div>
    </MotionConfig>
  );
}
