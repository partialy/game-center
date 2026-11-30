import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Code2,
  Gamepad2,
  Play,
  Settings,
  SlidersHorizontal,
  Target,
  Users,
  X,
} from 'lucide-react';
import {
  BOSS_TIER_THEME,
  type ArenaSeatConfig,
  type BotModelDefinition,
  type CustomBotScriptRecord,
  type GameDefinition,
  type GameMode,
  type PlayerProfile,
  type PlayerSlotId,
  type RulePreset,
  type SingleMatchup,
  type ValidationIssue,
} from '../games/contracts';
import {
  validateBindings,
  validatePlayerColors,
  validatePlayerName,
} from '../input/bindings';
import { useMobileViewport } from '../mobile/MobileViewportContext';
import {
  alignLevel2PlayableTileCount,
  normalizeLevel2CardCount,
  SHEEP_LEVEL2_DEFAULT_CARDS,
  SHEEP_LEVEL2_MAX_CARDS,
  SHEEP_LEVEL2_MIN_CARDS,
} from '../../games/sheep-match/rules';
import { RulePresetsPanel, RulesForm } from '../settings/RulesForm';
import { ArenaRosterPanel, validateArenaSeats } from './ArenaRosterPanel';
import { LobbyShowcaseCanvas } from './LobbyShowcaseCanvas';
import { PlayerSetupPanel, resolveSlotAiSelection, resolveSlotController } from './PlayerSetupPanel';
import { PillSegmentedControl } from './heroUiHelpers';
import { buildLobbyCatalog } from './lobbyReel';
import { loadChromaRecords, STAGE_DIFFICULTY_LIST } from '../../games/chroma-runner/rules';
import type { ChromaDifficultyLevel, ChromaPlayMode } from '../../games/chroma-runner/types';
import {
  ARROW_SWORD_MODE_PROFILES,
  loadArrowSwordRecords,
} from '../../games/arrow-sword/rules';
import type { ArrowSwordMode } from '../../games/arrow-sword/types';

interface GameHubViewProps<TRules extends Record<string, unknown>> {
  game: GameDefinition<TRules, unknown>;
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  singleMatchup: SingleMatchup;
  onSingleMatchupChange: (matchup: SingleMatchup) => void;
  aiModelBySlot: Record<PlayerSlotId, string>;
  onAiModelChange: (slotId: PlayerSlotId, modelId: string) => void;
  customBotScripts: CustomBotScriptRecord[];
  arenaSeats: ArenaSeatConfig[];
  onArenaSeatsChange: (next: ArenaSeatConfig[]) => void;
  onQuickSetArenaSeatCount: (count: number) => void;
  onOpenAiStudio: (tab?: 'prompt' | 'editor') => void;
  onOpenSettings: () => void;
  profiles: PlayerProfile[];
  bindingsBySlot: Record<PlayerSlotId, Record<string, string>>;
  rules: TRules;
  presets: RulePreset<TRules>[];
  activePresetId: string | null;
  ruleIssues: ValidationIssue[];
  storageNotice: string | null;
  onBackToLobby: () => void;
  onProfileChange: (slotId: PlayerSlotId, patch: Partial<PlayerProfile>) => void;
  onBindingChange: (slotId: PlayerSlotId, actionId: string, keyCode: string) => void;
  onResetBindings: () => void;
  onChangeRules: (next: TRules) => void;
  onSelectPreset: (presetId: string | null) => void;
  onSaveNewPreset: (name: string) => void;
  onDeletePreset: (presetId: string) => void;
  onResetAllRules: () => void;
  onResetGroupRules: (groupId: string) => void;
  onStartMatch: () => void;
  onStartTraining?: () => void;
}

/**
 * 第二层 · 专属游戏大厅（按游戏方向自动呈现横屏大厅或自然竖屏大厅）：
 * - 左上角返回主大厅，右上角统一设置入口
 * - 大厅内直接切换模式、预览实机演示、进入 AI 工坊并一键开局
 * - 详细规则、命名预设、2～8 人席位编排与卡槽高阶选项收进滑出式抽屉弹窗
 */
export function GameHubView<TRules extends Record<string, unknown>>({
  game,
  gameMode,
  onGameModeChange,
  singleMatchup,
  onSingleMatchupChange,
  aiModelBySlot,
  onAiModelChange,
  customBotScripts,
  arenaSeats,
  onArenaSeatsChange,
  onQuickSetArenaSeatCount,
  onOpenAiStudio,
  onOpenSettings,
  profiles,
  bindingsBySlot,
  rules,
  presets,
  activePresetId,
  ruleIssues,
  storageNotice,
  onBackToLobby,
  onProfileChange,
  onBindingChange,
  onResetBindings,
  onChangeRules,
  onSelectPreset,
  onSaveNewPreset,
  onDeletePreset,
  onResetAllRules,
  onResetGroupRules,
  onStartMatch,
  onStartTraining,
}: GameHubViewProps<TRules>) {
  const { logicalHeight } = useMobileViewport();
  const isCompactLandscape = logicalHeight > 0 && logicalHeight < 460;

  const isPortraitGame = (game.orientation ?? 'landscape') === 'portrait';
  const isSinglePlayerOnly = game.maxPlayers === 1;
  const isBrawl = !isSinglePlayerOnly && gameMode === 'brawl';

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'roster' | 'rules'>(
    isSinglePlayerOnly ? 'rules' : 'roster'
  );

  const catalogEntry = useMemo(
    () => buildLobbyCatalog([game]).find((e) => e.id === game.id),
    [game]
  );

  const botModels: BotModelDefinition<unknown>[] = useMemo(
    () => (game.botModels ?? []) as BotModelDefinition<unknown>[],
    [game.botModels]
  );

  const arenaValidation = validateArenaSeats(arenaSeats);
  const visibleProfiles = isSinglePlayerOnly ? profiles.slice(0, 1) : profiles;
  const humanSlotIds = isSinglePlayerOnly
    ? visibleProfiles.map((p) => p.slotId)
    : isBrawl
    ? arenaSeats
        .filter((s) => s.controller === 'human')
        .slice(0, 2)
        .map((_, idx) => (idx === 0 ? 'p1' : 'p2'))
    : visibleProfiles
        .filter((p) => resolveSlotController(p.slotId, gameMode, singleMatchup) === 'human')
        .map((p) => p.slotId);

  const nameHasError = isBrawl
    ? Object.keys(arenaValidation.nameErrors).length > 0
    : visibleProfiles.some((p) => validatePlayerName(p.name) !== null);
  const colorHasError = isBrawl
    ? Object.keys(arenaValidation.colorErrors).length > 0
    : !isSinglePlayerOnly && Object.keys(validatePlayerColors(visibleProfiles)).length > 0;
  const bindingRes = validateBindings(humanSlotIds, game.actions, bindingsBySlot);
  const ruleHasError = ruleIssues.some((i) => i.severity === 'error');

  const canStart = isBrawl
    ? arenaValidation.valid && bindingRes.valid && !ruleHasError
    : !nameHasError && !colorHasError && bindingRes.valid && !ruleHasError;

  const blockerReasons: string[] = [];
  if (nameHasError) blockerReasons.push('名称无效');
  if (colorHasError) blockerReasons.push('涂装颜色重复');
  if (!bindingRes.valid) blockerReasons.push('存在按键冲突');
  if (ruleHasError) blockerReasons.push('规则参数存在错误');

  const selectedOpponentModelId =
    aiModelBySlot.p2 ?? game.defaultBotModelId ?? botModels[0]?.id ?? 'tactical';
  const selectedOpponent = resolveSlotAiSelection(
    selectedOpponentModelId,
    botModels,
    customBotScripts
  );

  const isChromaRunner = game.id === 'chroma-runner';
  const chromaPlayMode: ChromaPlayMode =
    rules.playMode === 'endless' || rules.playMode === 'versus' ? rules.playMode : 'stage';
  const chromaDifficultyLevel: ChromaDifficultyLevel = ([1, 2, 3, 4, 5].includes(
    Number(rules.difficultyLevel)
  )
    ? Number(rules.difficultyLevel)
    : 2) as ChromaDifficultyLevel;
  const isChromaVersus = isChromaRunner && chromaPlayMode === 'versus';
  const chromaRecords = useMemo(
    () => (isChromaRunner ? loadChromaRecords() : null),
    [isChromaRunner, game.id]
  );

  const isArrowSword = game.id === 'arrow-sword';
  const arrowSwordMode: ArrowSwordMode =
    rules.mode === 'hard' || rules.mode === 'endless' ? rules.mode : 'normal';
  const arrowSwordRecords = useMemo(
    () => (isArrowSword ? loadArrowSwordRecords() : null),
    [isArrowSword, game.id]
  );

  const startButtonLabel = isChromaVersus
    ? '对战模式开发中'
    : isChromaRunner
    ? chromaPlayMode === 'endless'
      ? '开始无尽跑酷'
      : `开始 Lv.${chromaDifficultyLevel} 闯关`
    : isArrowSword
    ? `开始${ARROW_SWORD_MODE_PROFILES[arrowSwordMode].name}`
    : isSinglePlayerOnly
    ? '开始挑战'
    : isBrawl
    ? `开始 ${arenaSeats.length} 席乱斗`
    : gameMode === 'single' && singleMatchup === 'ai_vs_ai'
    ? '开始 AI 观战'
    : '开始游戏';

  const hasControlMode = typeof rules.controlMode === 'string';

  const handlePrimaryStart = () => {
    if (isChromaVersus) return;
    if (!canStart) {
      setDrawerTab(ruleHasError ? 'rules' : 'roster');
      setDrawerOpen(true);
      return;
    }
    onStartMatch();
  };

  // ==================== 滑出式规则与阵容抽屉 ====================
  const configDrawer = drawerOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${game.name} 详细规则与配置`}
      data-testid="hub-rules-drawer"
      className="fixed inset-0 z-50 bg-black/72 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) setDrawerOpen(false);
      }}
    >
      <div className="w-full max-w-[680px] h-full bg-[var(--surface)] text-[var(--foreground)] border-l border-[var(--border)] shadow-2xl flex flex-col">
        {/* 抽屉顶栏 */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[#F5A524] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-base font-extrabold truncate">
              {game.name} · 详细配置
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isSinglePlayerOnly && (
              <div className="inline-flex rounded-lg bg-[var(--surface-secondary)] p-0.5 border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setDrawerTab('roster')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    drawerTab === 'roster'
                      ? 'bg-[#F5A524] text-[#0B0D12]'
                      : 'text-[var(--muted)] hover:text-[var(--foreground)]'
                  }`}
                >
                  席位与对手
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('rules')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    drawerTab === 'rules'
                      ? 'bg-[#F5A524] text-[#0B0D12]'
                      : 'text-[var(--muted)] hover:text-[var(--foreground)]'
                  }`}
                >
                  规则与预设
                </button>
              </div>
            )}

            <button
              type="button"
              data-testid="hub-drawer-close-btn"
              onClick={() => setDrawerOpen(false)}
              aria-label="关闭详细配置抽屉"
              className="w-10 h-10 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] border border-[var(--border)] flex items-center justify-center text-[var(--foreground)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 抽屉可滚动主体 */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {!canStart && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl bg-red-500/10 border border-red-500/30 text-red-500"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>请先修正：{blockerReasons.join(' / ')}</span>
            </div>
          )}

          {!isSinglePlayerOnly && drawerTab === 'roster' ? (
            isBrawl ? (
              <ArenaRosterPanel
                game={game}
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
                profiles={visibleProfiles}
                actions={resolveActionsForControlMode(game.actions, rules.controlMode)}
                bindingsBySlot={bindingsBySlot}
                gameMode={gameMode}
                singleMatchup={singleMatchup}
                onSingleMatchupChange={onSingleMatchupChange}
                botModels={game.botModels}
                customBotScripts={customBotScripts}
                aiModelBySlot={aiModelBySlot}
                onAiModelChange={onAiModelChange}
                onOpenAiStudio={game.aiSdk ? onOpenAiStudio : undefined}
                onProfileChange={onProfileChange}
                onBindingChange={onBindingChange}
                onResetBindings={onResetBindings}
              />
            )
          ) : (
            <div className="space-y-4">
              <RulePresetsPanel
                presets={presets}
                activePresetId={activePresetId}
                issues={ruleIssues}
                onSelectPreset={onSelectPreset}
                onSaveNewPreset={onSaveNewPreset}
                onDeletePreset={onDeletePreset}
                onResetAllRules={onResetAllRules}
              />

              {hasControlMode && (
                <div className="bg-[var(--surface-secondary)]/55 border border-[var(--border)] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <Gamepad2 className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-bold text-[var(--foreground)]">操控模式</span>
                  </div>
                  <PillSegmentedControl
                    ariaLabel="操控模式"
                    compact
                    selectedKey={String(rules.controlMode)}
                    onChange={(mode) =>
                      onChangeRules({ ...rules, controlMode: mode } as TRules)
                    }
                    options={[
                      { id: 'intuitive', label: '直觉转向', testId: 'prematch-ctrl-intuitive' },
                      { id: 'classic', label: '经典坦克', testId: 'prematch-ctrl-classic' },
                    ]}
                  />
                </div>
              )}

              <RulesForm
                game={game}
                rules={rules}
                presets={presets}
                activePresetId={activePresetId}
                issues={ruleIssues}
                columns={2}
                hideHeader
                hidePresetBar
                onChangeRules={onChangeRules}
                onSelectPreset={onSelectPreset}
                onSaveNewPreset={onSaveNewPreset}
                onDeletePreset={onDeletePreset}
                onResetAllRules={onResetAllRules}
                onResetGroupRules={onResetGroupRules}
              />
            </div>
          )}
        </div>

        {/* 抽屉底部操作栏 */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] border border-[var(--border)] text-xs sm:text-sm font-bold text-[var(--foreground)] cursor-pointer"
          >
            完成配置
          </button>
          <button
            type="button"
            disabled={!canStart || isChromaVersus}
            onClick={() => {
              if (isChromaVersus) return;
              setDrawerOpen(false);
              onStartMatch();
            }}
            className="min-h-[44px] px-6 rounded-xl bg-[#F5A524] hover:bg-[#FFB63D] disabled:opacity-45 disabled:cursor-not-allowed text-[#0B0D12] font-display text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            {startButtonLabel}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // ==================== 竖屏游戏大厅（咩了个咩 / 水果排对） ====================
  if (isPortraitGame) {
    const isFruitSort = game.id === 'fruit-sort';
    const isSheepMatch = game.id === 'sheep-match';
    const currentInitialSlots = Number(rules.initialBufferSlots ?? 2);
    const currentMaxSlots = Number(rules.maxBufferSlots ?? 10);
    const currentStartLevel = Number(rules.startingLevel ?? 1);
    const currentLevel2Cards = normalizeLevel2CardCount(
      rules.level2CardCount ?? SHEEP_LEVEL2_DEFAULT_CARDS
    );
    const alignedLevel2Cards = alignLevel2PlayableTileCount(currentLevel2Cards);

    return (
      <div
        data-testid="game-hub-view"
        data-hub-orientation="portrait"
        className="h-full w-full bg-[#0B0D12] text-[#F3F5F8] flex flex-col items-center overflow-hidden select-none"
      >
        <div className="w-full max-w-[540px] h-full flex flex-col bg-[#10141D] sm:border-x sm:border-white/8">
          {/* 顶栏：左上返回，右上设置 */}
          <header className="shrink-0 h-14 px-4 flex items-center justify-between border-b border-white/8">
            <button
              type="button"
              data-testid="hub-back-lobby-btn"
              onClick={onBackToLobby}
              aria-label="返回主大厅"
              className="min-h-[44px] px-3 rounded-xl bg-white/6 hover:bg-white/12 border border-white/10 inline-flex items-center gap-1.5 text-sm font-bold text-[#F3F5F8] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              大厅
            </button>

            <span className="font-display text-base font-extrabold tracking-tight text-white truncate px-2">
              {game.name}
            </span>

            <button
              type="button"
              data-testid="hub-settings-btn"
              onClick={onOpenSettings}
              aria-label="游戏设置"
              className="w-11 h-11 rounded-xl bg-white/6 hover:bg-white/12 border border-white/10 flex items-center justify-center text-[#F3F5F8] cursor-pointer"
            >
              <Settings className="w-5 h-5" aria-hidden="true" />
            </button>
          </header>

          {/* 竖屏可滚动主区域 */}
          <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
            {/* 主题实机预览卡片 */}
            <div className="relative rounded-2xl overflow-hidden border border-white/10 aspect-[16/10] bg-[#141822]">
              {catalogEntry && (
                <LobbyShowcaseCanvas kind={catalogEntry.previewKind} title={game.name} />
              )}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(11,13,18,0.08) 0%, rgba(11,13,18,0.22) 55%, rgba(11,13,18,0.92) 100%)',
                }}
              />
              <div className="absolute inset-x-0 bottom-0 p-4">
                <div className="text-[11px] font-semibold text-[#CBD5E1]">
                  {isArrowSword
                    ? '竖屏 3D 肉鸽 · 自动连射与飞剑 · 自然竖屏适配'
                    : '竖屏益智 · 单人挑战 · 自然竖屏适配'}
                </div>
                <h1 className="font-display text-2xl font-extrabold text-white mt-0.5">
                  {game.name}
                </h1>
              </div>
            </div>

            {storageNotice && (
              <div
                role="status"
                className="flex items-center gap-2 px-3.5 py-2.5 text-xs rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{storageNotice}</span>
              </div>
            )}

            {/* 游戏简介与核心玩法 */}
            <section className="rounded-2xl bg-[#161B26] border border-white/8 p-4 space-y-3">
              <p className="text-xs sm:text-sm leading-relaxed text-[#CBD5E1]">
                {catalogEntry?.description ?? game.description}
              </p>
              {catalogEntry && (
                <div className="space-y-2 pt-2 border-t border-white/8">
                  {catalogEntry.highlights.map((h) => (
                    <div key={h.label} className="flex items-baseline gap-2.5 text-xs">
                      <span className="font-bold text-[#F5A524] shrink-0 w-16">
                        {h.label}
                      </span>
                      <span className="text-[#A5B1C6] leading-relaxed">{h.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 竖屏游戏直达模式/参数快选 */}
            {isArrowSword && (
              <section
                data-testid="arrow-hub-mode-panel"
                className="rounded-2xl bg-[#161B26] border border-white/8 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#94A3B8]">征途模式选择</span>
                  {arrowSwordRecords && arrowSwordRecords.bestScore > 0 && (
                    <span className="font-mono-num text-[11px] font-bold text-[#FDE68A]">
                      最高分 {arrowSwordRecords.bestScore} · 击败 Boss {arrowSwordRecords.totalBossesDefeated}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['normal', 'hard', 'endless'] as ArrowSwordMode[]).map((modeKey) => {
                    const profile = ARROW_SWORD_MODE_PROFILES[modeKey];
                    const active = arrowSwordMode === modeKey;
                    const cleared =
                      (modeKey === 'normal' && arrowSwordRecords?.clearedNormal) ||
                      (modeKey === 'hard' && arrowSwordRecords?.clearedHard);
                    return (
                      <button
                        key={modeKey}
                        type="button"
                        data-testid={`arrow-mode-${modeKey}`}
                        onClick={() =>
                          onChangeRules({
                            ...rules,
                            mode: modeKey,
                            startingHp: profile.startingHp,
                            baseForwardSpeed: profile.baseForwardSpeed,
                            stageLengthMeters: profile.targetMeters ?? 300,
                          } as TRules)
                        }
                        className={`min-h-[62px] px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F5A524]/16 border-[#F5A524] text-white'
                            : 'bg-white/4 border-white/10 text-[#CBD5E1] hover:bg-white/8'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs sm:text-sm font-extrabold truncate">
                            {profile.name}
                          </span>
                          {cleared && (
                            <span className="text-[10px] font-bold text-[#6EE7B7] shrink-0">
                              已通
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num text-[10px] text-[#94A3B8] mt-1">
                          {profile.targetMeters ? `${profile.targetMeters}m` : '无限波次'}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="text-xs text-[#CBD5E1] leading-relaxed">
                  {ARROW_SWORD_MODE_PROFILES[arrowSwordMode].tagline}
                  {arrowSwordMode === 'endless' && arrowSwordRecords && arrowSwordRecords.bestEndlessDistance > 0 && (
                    <span className="ml-2 font-mono-num text-[#FDE68A]">
                      （无尽最远 {arrowSwordRecords.bestEndlessDistance}m）
                    </span>
                  )}
                </div>
              </section>
            )}

            {isSheepMatch && (
              <section className="rounded-2xl bg-[#161B26] border border-white/8 p-4 space-y-3.5">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#94A0B8]">开局关卡选择</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { level: 1, title: '第 1 关热身', sub: '18 张入门 -> 第 2 关' },
                      {
                        level: 2,
                        title: '直通地狱第 2 关',
                        sub: `${alignedLevel2Cards} 张流式叠牌`,
                      },
                    ].map((opt) => {
                      const active = currentStartLevel === opt.level;
                      return (
                        <button
                          key={opt.level}
                          type="button"
                          onClick={() =>
                            onChangeRules({ ...rules, startingLevel: opt.level } as TRules)
                          }
                          className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#F5A524]/15 border-[#F5A524] text-white'
                              : 'bg-white/4 border-white/10 text-[#CBD5E1] hover:bg-white/8'
                          }`}
                        >
                          <div className="text-sm font-extrabold">{opt.title}</div>
                          <div className="text-[11px] text-[#94A0B8] mt-0.5">{opt.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 第 2 关自定义卡牌总数（100–1000，默认 400，分批流式生成防卡顿） */}
                <div className="pt-3 border-t border-white/8 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#94A0B8]">
                      第 2 关卡牌数量（{SHEEP_LEVEL2_MIN_CARDS}–{SHEEP_LEVEL2_MAX_CARDS}）
                    </span>
                    <span
                      data-testid="sheep-l2-count-display"
                      className="font-mono-num text-xs font-extrabold text-[#F5A524]"
                    >
                      {currentLevel2Cards} 张
                      {alignedLevel2Cards !== currentLevel2Cards
                        ? `（实际 ${alignedLevel2Cards} 张）`
                        : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="减少第 2 关卡牌数量"
                      disabled={currentLevel2Cards <= SHEEP_LEVEL2_MIN_CARDS}
                      onClick={() =>
                        onChangeRules({
                          ...rules,
                          level2CardCount: normalizeLevel2CardCount(currentLevel2Cards - 30),
                        } as TRules)
                      }
                      className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white shrink-0 cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="range"
                      aria-label="第 2 关卡牌数量滑块"
                      data-testid="sheep-l2-count-slider"
                      min={SHEEP_LEVEL2_MIN_CARDS}
                      max={SHEEP_LEVEL2_MAX_CARDS}
                      step={1}
                      value={currentLevel2Cards}
                      onChange={(e) =>
                        onChangeRules({
                          ...rules,
                          level2CardCount: normalizeLevel2CardCount(Number(e.target.value)),
                        } as TRules)
                      }
                      className="flex-1 accent-[#F5A524] cursor-pointer"
                    />
                    <button
                      type="button"
                      aria-label="增加第 2 关卡牌数量"
                      disabled={currentLevel2Cards >= SHEEP_LEVEL2_MAX_CARDS}
                      onClick={() =>
                        onChangeRules({
                          ...rules,
                          level2CardCount: normalizeLevel2CardCount(currentLevel2Cards + 30),
                        } as TRules)
                      }
                      className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white shrink-0 cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {[150, 400, 700, 1000].map((preset) => {
                      const active = currentLevel2Cards === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          data-testid={`sheep-l2-preset-${preset}`}
                          onClick={() =>
                            onChangeRules({
                              ...rules,
                              level2CardCount: preset,
                            } as TRules)
                          }
                          className={`py-1.5 rounded-lg border text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#F5A524]/20 border-[#F5A524] text-[#FDE68A]'
                              : 'bg-white/4 border-white/10 text-[#CBD5E1] hover:bg-white/8'
                          }`}
                        >
                          {preset}张
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {isFruitSort && (
              <section className="rounded-2xl bg-[#161B26] border border-white/8 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#94A0B8]">暂存卡槽配置（最高 10 格）</span>
                  <span className="font-mono-num text-xs font-bold text-[#F5A524]">
                    初始 {currentInitialSlots} / 最大 {currentMaxSlots}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[#0F131C] border border-white/8 p-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#CBD5E1]">初始卡槽</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="减少初始卡槽"
                        disabled={currentInitialSlots <= 1}
                        onClick={() =>
                          onChangeRules({
                            ...rules,
                            initialBufferSlots: Math.max(1, currentInitialSlots - 1),
                          } as TRules)
                        }
                        className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono-num w-6 text-center text-sm font-extrabold">
                        {currentInitialSlots}
                      </span>
                      <button
                        type="button"
                        aria-label="增加初始卡槽"
                        disabled={currentInitialSlots >= currentMaxSlots}
                        onClick={() =>
                          onChangeRules({
                            ...rules,
                            initialBufferSlots: Math.min(currentMaxSlots, currentInitialSlots + 1),
                          } as TRules)
                        }
                        className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0F131C] border border-white/8 p-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#CBD5E1]">最大卡槽</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="减少最大卡槽"
                        disabled={currentMaxSlots <= 1}
                        onClick={() => {
                          const nextMax = Math.max(1, currentMaxSlots - 1);
                          onChangeRules({
                            ...rules,
                            maxBufferSlots: nextMax,
                            initialBufferSlots: Math.min(currentInitialSlots, nextMax),
                          } as TRules);
                        }}
                        className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono-num w-6 text-center text-sm font-extrabold">
                        {currentMaxSlots}
                      </span>
                      <button
                        type="button"
                        aria-label="增加最大卡槽"
                        disabled={currentMaxSlots >= 10}
                        onClick={() =>
                          onChangeRules({
                            ...rules,
                            maxBufferSlots: Math.min(10, currentMaxSlots + 1),
                          } as TRules)
                        }
                        className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-30 font-bold text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </main>

          {/* 底部拇指区主行动条 */}
          <footer className="shrink-0 p-4 border-t border-white/8 bg-[#10141D] flex items-center gap-3">
            <button
              type="button"
              data-testid="hub-rules-drawer-btn"
              onClick={() => {
                setDrawerTab('rules');
                setDrawerOpen(true);
              }}
              className="min-h-[52px] px-4 rounded-xl bg-white/6 hover:bg-white/12 border border-white/12 text-sm font-bold text-[#F3F5F8] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#F5A524]" aria-hidden="true" />
              规则配置
            </button>

            <button
              type="button"
              data-start="true"
              data-testid="hub-start-game-btn"
              onClick={handlePrimaryStart}
              className="flex-1 min-h-[52px] px-6 rounded-xl bg-[#F5A524] hover:bg-[#FFB63D] active:scale-[0.98] text-[#0B0D12] font-display text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(245,165,36,0.28)] cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" aria-hidden="true" />
              {startButtonLabel}
            </button>
          </footer>
        </div>

        {configDrawer}
      </div>
    );
  }

  // ==================== 横屏游戏大厅（坦克大战 / 星渊火柴人决斗） ====================
  return (
    <div
      data-testid="game-hub-view"
      data-hub-orientation="landscape"
      className="relative h-full w-full overflow-hidden bg-[#0B0D12] text-[#F3F5F8] flex flex-col select-none"
    >
      {/* 实时实机演示背景舞台 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {catalogEntry && (
          <LobbyShowcaseCanvas kind={catalogEntry.previewKind} title={game.name} />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(11,13,18,0.94) 0%, rgba(11,13,18,0.82) 44%, rgba(11,13,18,0.42) 76%, rgba(11,13,18,0.68) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(11,13,18,0.65) 0%, rgba(11,13,18,0.08) 28%, rgba(11,13,18,0.12) 72%, rgba(11,13,18,0.92) 100%)',
          }}
        />
      </div>

      {/* 极简顶部导航：左上返回大厅，右上设置入口 */}
      <header
        className={`relative z-10 shrink-0 flex items-center justify-between px-4 sm:px-7 ${
          isCompactLandscape ? 'h-12' : 'h-14 sm:h-16'
        }`}
      >
        <button
          type="button"
          data-testid="hub-back-lobby-btn"
          onClick={onBackToLobby}
          aria-label="返回主大厅"
          className="min-h-[42px] px-3.5 rounded-xl bg-[#141822]/85 hover:bg-[#1E2433] border border-white/12 inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#F3F5F8] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          返回大厅
        </button>

        <button
          type="button"
          data-testid="hub-settings-btn"
          onClick={onOpenSettings}
          aria-label="游戏设置"
          className="min-h-[42px] px-3.5 rounded-xl bg-[#141822]/85 hover:bg-[#1E2433] border border-white/12 inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#F3F5F8] cursor-pointer"
        >
          <Settings className="w-4 h-4 text-[#F5A524]" aria-hidden="true" />
          设置
        </button>
      </header>

      {/* 主体：左侧游戏简介 + 模式直选，右侧留白透出实机对战演示 */}
      <main
        className={`relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-7 flex flex-col justify-center ${
          isCompactLandscape ? 'py-1' : 'py-4'
        }`}
      >
        <div className={`max-w-[540px] ${isCompactLandscape ? 'space-y-2.5' : 'space-y-4 sm:space-y-5'}`}>
          <div>
            <div className="text-[11px] sm:text-xs font-semibold tracking-wide text-[#94A0B8]">
              {isChromaRunner
                ? '横屏 3D 跑酷 · 冷青 / 暖金双色切换 · 触屏与键盘双适配'
                : `横屏对战 · ${game.minPlayers}–${game.maxPlayers} 席 · 触屏与键盘双适配`}
            </div>
            <h1
              className={`font-display font-extrabold tracking-tight text-white leading-tight mt-0.5 ${
                isCompactLandscape ? 'text-2xl' : 'text-3xl sm:text-4xl'
              }`}
            >
              {game.name}
            </h1>
            <p
              className={`text-[#CBD5E1] leading-relaxed mt-1.5 ${
                isCompactLandscape ? 'text-xs line-clamp-2' : 'text-xs sm:text-sm'
              }`}
            >
              {catalogEntry?.description ?? game.description}
            </p>
          </div>

          {/* 玩法模式直选 */}
          {isChromaRunner ? (
            <div className="space-y-3" data-testid="chroma-hub-mode-panel">
              <div
                role="tablist"
                aria-label="光能跃迁模式选择"
                className="inline-flex rounded-xl bg-[#141822]/90 border border-white/12 p-1 gap-1"
              >
                {[
                  { id: 'stage' as ChromaPlayMode, label: '闯关模式', testId: 'chroma-mode-stage' },
                  { id: 'endless' as ChromaPlayMode, label: '无尽模式', testId: 'chroma-mode-endless' },
                  { id: 'versus' as ChromaPlayMode, label: '双人对战', testId: 'chroma-mode-versus' },
                ].map((m) => {
                  const active = chromaPlayMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={m.testId}
                      onClick={() =>
                        onChangeRules({
                          ...rules,
                          playMode: m.id,
                        } as TRules)
                      }
                      className={`min-h-[38px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                        active
                          ? m.id === 'versus'
                            ? 'bg-white/16 text-white'
                            : 'bg-[#22D3EE] text-[#08101C] shadow-sm'
                          : 'text-[#CBD5E1] hover:text-white hover:bg-white/6'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {chromaPlayMode === 'stage' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                    {STAGE_DIFFICULTY_LIST.map((profile) => {
                      const active = chromaDifficultyLevel === profile.level;
                      const cleared = Boolean(chromaRecords?.clearedStages[profile.level]);
                      return (
                        <button
                          key={profile.level}
                          type="button"
                          data-testid={`chroma-diff-${profile.level}`}
                          onClick={() =>
                            onChangeRules({
                              ...rules,
                              playMode: 'stage',
                              difficultyLevel: profile.level,
                            } as TRules)
                          }
                          className={`min-h-[54px] px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#22D3EE]/18 border-[#22D3EE] text-white'
                              : 'bg-[#141822]/88 border-white/10 text-[#CBD5E1] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono-num text-xs font-extrabold">
                              Lv.{profile.level}
                            </span>
                            {cleared && (
                              <span className="text-[10px] font-bold text-[#FDE68A]">已通</span>
                            )}
                          </div>
                          <div className="font-mono-num text-[10px] text-[#94A3B8] mt-0.5">
                            {profile.targetMeters}m
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-xs text-[#A5F3FC] font-medium">
                    {STAGE_DIFFICULTY_LIST[chromaDifficultyLevel - 1].name} ·{' '}
                    <span className="text-[#CBD5E1]">
                      {STAGE_DIFFICULTY_LIST[chromaDifficultyLevel - 1].tagline}（初速{' '}
                      <span className="font-mono-num">
                        {STAGE_DIFFICULTY_LIST[chromaDifficultyLevel - 1].baseSpeed.toFixed(1)}
                      </span>{' '}
                      m/s）
                    </span>
                  </div>
                </div>
              )}

              {chromaPlayMode === 'endless' && (
                <div className="rounded-xl bg-[#141822]/90 border border-white/12 p-3.5 space-y-2">
                  <div className="text-xs text-[#CBD5E1] leading-relaxed">
                    无尽赛道从 <strong className="text-[#22D3EE]">Lv.1</strong> 平稳起步，速度、平台间距、落差幅度与双色切换频率随奔跑里程线性递增。
                  </div>
                  <div className="flex items-center gap-5 pt-1 text-xs text-[#94A3B8]">
                    <span>
                      历史最远：
                      <strong className="font-mono-num text-white ml-1">
                        {chromaRecords?.bestEndlessDistance ?? 0}m
                      </strong>
                    </span>
                    <span>
                      历史最高分：
                      <strong className="font-mono-num text-[#FDE68A] ml-1">
                        {chromaRecords?.bestEndlessScore ?? 0}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {chromaPlayMode === 'versus' && (
                <div
                  data-testid="chroma-versus-placeholder"
                  className="rounded-xl bg-[#141822]/92 border border-[#F59E0B]/35 p-3.5 space-y-2.5"
                >
                  <div className="text-xs sm:text-sm font-extrabold text-[#FDE68A]">
                    双人同屏光能竞速 · 敬请期待
                  </div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">
                    双人对战模式正在规划中，暂未开放实战逻辑。当前可先体验 5 档难度闯关或无尽线性递增挑战。
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeRules({ ...rules, playMode: 'stage' } as TRules)
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-[#22D3EE]/18 border border-[#22D3EE]/60 text-xs font-bold text-[#A5F3FC] hover:bg-[#22D3EE]/28 cursor-pointer"
                    >
                      切回闯关模式
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeRules({ ...rules, playMode: 'endless' } as TRules)
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-white/8 border border-white/14 text-xs font-bold text-white hover:bg-white/14 cursor-pointer"
                    >
                      切回无尽模式
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
          <div className="space-y-2.5">
            <div
              role="tablist"
              aria-label="对战模式选择"
              className="inline-flex rounded-xl bg-[#141822]/90 border border-white/12 p-1 gap-1"
            >
              {[
                { id: 'single' as GameMode, label: '单人挑战', testId: 'hub-mode-single' },
                { id: 'multi' as GameMode, label: '双人对战', testId: 'hub-mode-multi' },
                { id: 'brawl' as GameMode, label: '多席乱斗', testId: 'hub-mode-brawl' },
              ].map((m) => {
                const active = gameMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={m.testId}
                    onClick={() => onGameModeChange(m.id)}
                    className={`min-h-[38px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#F5A524] text-[#0B0D12] shadow-sm'
                        : 'text-[#CBD5E1] hover:text-white hover:bg-white/6'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* 模式上下文快选行 */}
            {gameMode === 'single' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-[#141822]/90 border border-white/10 p-0.5">
                  {[
                    { id: 'human_vs_ai' as SingleMatchup, label: '人机对战' },
                    { id: 'ai_vs_ai' as SingleMatchup, label: 'AI 观战' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSingleMatchupChange(opt.id)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                        singleMatchup === opt.id
                          ? 'bg-white/14 text-white'
                          : 'text-[#94A0B8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* 内置 AI 档位直选（含 Lv.5 终极 Boss） */}
                {botModels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {botModels.map((model) => {
                      const active =
                        selectedOpponent?.source === 'builtin' &&
                        selectedOpponent.modelId === model.id;
                      const isBoss = Boolean(model.isBoss);
                      return (
                        <button
                          key={model.id}
                          type="button"
                          onClick={() => onAiModelChange('p2', model.id)}
                          style={
                            isBoss && active
                              ? {
                                  backgroundColor: BOSS_TIER_THEME.bgHex,
                                  borderColor: BOSS_TIER_THEME.accentHex,
                                  color: BOSS_TIER_THEME.textHex,
                                }
                              : undefined
                          }
                          className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            active && !isBoss
                              ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-white'
                              : isBoss
                              ? 'bg-[#23102B]/80 border-[#9E1B32]/70 text-[#FCE7F3] hover:border-[#C81E3D]'
                              : 'bg-[#141822]/85 border-white/10 text-[#CBD5E1] hover:border-white/25'
                          }`}
                        >
                          <Bot className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>
                            Lv.{model.difficultyLevel} {model.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {gameMode === 'brawl' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#94A0B8]">
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  参战席位
                </span>
                {[3, 4, 6, 8].map((count) => {
                  const active = arenaSeats.length === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => onQuickSetArenaSeatCount(count)}
                      className={`min-h-[34px] px-3 rounded-lg border font-mono-num text-xs font-bold cursor-pointer ${
                        active
                          ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-white'
                          : 'bg-[#141822]/85 border-white/10 text-[#CBD5E1] hover:border-white/25'
                      }`}
                    >
                      {count} 席
                    </button>
                  );
                })}
              </div>
            )}

            {gameMode === 'multi' && (
              <div className="flex items-center gap-3 text-xs text-[#CBD5E1]">
                {profiles.slice(0, 2).map((p) => (
                  <span key={p.slotId} className="inline-flex items-center gap-1.5 font-semibold">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: p.colorHex }}
                    />
                    <span>{p.name.trim() || p.slotId.toUpperCase()}</span>
                  </span>
                ))}
                <span className="text-[#8B97AD]">· 同屏本地键盘对抗</span>
              </div>
            )}
          </div>
          )}

          {/* 非紧凑屏下展示精炼特性要点 */}
          {!isCompactLandscape && catalogEntry && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              {catalogEntry.highlights.slice(0, 2).map((h) => (
                <div key={h.label} className="flex items-baseline gap-2.5 text-xs">
                  <span className="font-bold text-[#F5A524] shrink-0">{h.label}</span>
                  <span className="text-[#A5B1C6]">{h.value}</span>
                </div>
              ))}
            </div>
          )}

          {!canStart && (
            <div
              role="alert"
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-500/15 border border-red-500/35 text-red-200"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>开局前需在规则配置中修正：{blockerReasons.join(' / ')}</span>
            </div>
          )}
        </div>
      </main>

      {/* 底部行动栏：规则抽屉 + AI工坊 + 练习关卡（按需） | 主开始游戏 CTA */}
      <footer
        className={`relative z-10 shrink-0 px-4 sm:px-7 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/8 bg-[#0B0D12]/82 ${
          isCompactLandscape ? 'py-2' : 'py-3.5 sm:py-4'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="hub-rules-drawer-btn"
            onClick={() => {
              setDrawerTab('rules');
              setDrawerOpen(true);
            }}
            className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-[#141822]/90 hover:bg-[#1E2433] border border-white/12 text-xs sm:text-sm font-bold text-[#F3F5F8] inline-flex items-center gap-2 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#F5A524]" aria-hidden="true" />
            {isChromaRunner ? '规则配置' : '规则与阵容'}
          </button>

          {game.aiSdk && (
            <button
              type="button"
              data-testid="open-ai-studio-btn"
              onClick={() => onOpenAiStudio('prompt')}
              className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-[#141822]/90 hover:bg-[#1E2433] border border-white/12 text-xs sm:text-sm font-bold text-[#F3F5F8] inline-flex items-center gap-2 cursor-pointer"
            >
              <Code2 className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
              AI 工坊
              {customBotScripts.length > 0 && (
                <span className="font-mono-num text-[#38BDF8]">({customBotScripts.length})</span>
              )}
            </button>
          )}

          {game.supportsTraining && onStartTraining && (
            <button
              type="button"
              data-testid="hub-training-btn"
              onClick={onStartTraining}
              className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-[#141822]/90 hover:bg-[#1E2433] border border-white/12 text-xs sm:text-sm font-bold text-[#F3F5F8] inline-flex items-center gap-2 cursor-pointer"
            >
              <Target className="w-4 h-4 text-[#F5A524]" aria-hidden="true" />
              练习模式
            </button>
          )}
        </div>

        <button
          type="button"
          data-start="true"
          data-testid="hub-start-game-btn"
          disabled={isChromaVersus}
          onClick={handlePrimaryStart}
          className="min-h-[48px] px-7 sm:px-9 rounded-xl bg-[#F5A524] hover:bg-[#FFB63D] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] text-[#0B0D12] font-display text-sm sm:text-base font-extrabold inline-flex items-center gap-2 shadow-[0_10px_28px_rgba(245,165,36,0.3)] cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          {startButtonLabel}
        </button>
      </footer>

      {configDrawer}
    </div>
  );
}

function resolveActionsForControlMode(
  actions: GameDefinition<Record<string, unknown>, unknown>['actions'],
  controlMode: unknown
) {
  if (controlMode !== 'intuitive') return actions;
  return actions.map((a) => {
    if (a.id === 'forward') return { ...a, label: '向上' };
    if (a.id === 'backward') return { ...a, label: '向下' };
    if (a.id === 'turnLeft') return { ...a, label: '向左' };
    if (a.id === 'turnRight') return { ...a, label: '向右' };
    return a;
  });
}
