import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  ChevronRight,
  Copy,
  Film,
  Home,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Undo2,
} from 'lucide-react';
import {
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  buildMatchAnalytics,
  type PieSliceDatum,
} from '../analytics/matchAnalytics';
import { gameRegistry } from '../games/registry';
import type { MatchResultEvent } from '../games/contracts';
import {
  formatHistoryTimestamp,
  type MatchHistoryRecord,
} from '../history/matchHistoryStore';
import { MatchReplayModal } from './MatchReplayModal';
import {
  formatMatchDuration,
  resolveFallbackResultTab,
  resolveResultTabs,
  type GameResultTabId,
} from './gameResultsLogic';
import { GameSectionHeader } from './gameSettingsPrimitives';

interface MatchResultsViewProps {
  result: MatchResultEvent;
  history?: MatchHistoryRecord[];
  activeHistoryId?: string | null;
  onSelectHistoryMatch?: (record: MatchHistoryRecord) => void;
  onPlayAgainNewMap: () => void;
  onReplaySameMap: () => void;
  onBackToSetup: () => void;
  onBackToLobby: () => void;
}

type PieMode = 'kills' | 'itemPlayers' | 'itemKinds';

/**
 * 游戏原生全屏结算界面（与设置页、暂停页共享同一套暗色战术主机布局与视觉语言）：
 * - 顶部极简返回栏 + 对局标题 + 右侧矩形战术操作按钮（录像 / 复玩 / 再来一场）；
 * - 左侧常驻竖向分类导轨（战绩总览 / 战术分析 / 历史战绩），附带发光细分割线与选中菱形节点；
 * - 右侧开放式战报画布（移除网页套盒卡片，采用渐变分组条、等宽数据行与深色 Recharts 战术图表）。
 */
export function MatchResultsView({
  result,
  history = [],
  activeHistoryId = null,
  onSelectHistoryMatch,
  onPlayAgainNewMap,
  onReplaySameMap,
  onBackToSetup,
  onBackToLobby,
}: MatchResultsViewProps) {
  const [activeTab, setActiveTab] = useState<GameResultTabId>('overview');
  const [copied, setCopied] = useState(false);
  const [pieMode, setPieMode] = useState<PieMode>('kills');
  const [replayOpen, setReplayOpen] = useState(false);

  useEffect(() => {
    setReplayOpen(false);
    setCopied(false);
  }, [activeHistoryId, result]);

  const gameName = gameRegistry.get(result.gameId)?.name ?? '对局';
  const isFruitSortResult = result.gameId === 'fruit-sort';
  const isPuzzleSolo =
    result.gameId === 'sheep-match' || isFruitSortResult || result.players.length === 1;
  const soloPlayer = result.players[0];
  const soloVictory = isPuzzleSolo && result.winnerSlotIds.length > 0;

  const visibleTabs = useMemo(
    () => resolveResultTabs(isPuzzleSolo, history.length),
    [history.length, isPuzzleSolo]
  );

  const effectiveTab = resolveFallbackResultTab(activeTab, visibleTabs);

  const hasReplay = Boolean(result.replay && result.replay.events.length > 0);
  const analytics = useMemo(() => buildMatchAnalytics(result), [result]);
  const isMultiSeat = analytics.players.length >= 3;
  const rankedPlayers = useMemo(
    () =>
      isMultiSeat
        ? [...analytics.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
        : analytics.players,
    [analytics.players, isMultiSeat]
  );
  const radarPlayers = useMemo(() => rankedPlayers.slice(0, 4), [rankedPlayers]);
  const latestHistoryRecord = history[0] ?? null;
  const isViewingPastMatch = Boolean(
    activeHistoryId && latestHistoryRecord && activeHistoryId !== latestHistoryRecord.id
  );

  const winnerPlayers = result.players.filter((p) =>
    result.winnerSlotIds.includes(p.slotId)
  );
  const heroAccentColor = isPuzzleSolo
    ? soloVictory
      ? '#22C55E'
      : '#F43F5E'
    : result.isTie
    ? '#64748B'
    : winnerPlayers[0]?.colorHex ?? '#E85D3F';

  const headline = isPuzzleSolo
    ? soloVictory
      ? `${soloPlayer?.displayName ?? '挑战者'} 成功通关`
      : isFruitSortResult
      ? `${soloPlayer?.displayName ?? '挑战者'} 已归位 ${result.totalRounds} / 9 列`
      : `${soloPlayer?.displayName ?? '挑战者'} 止步第 ${result.totalRounds} 关`
    : result.isTie
    ? isMultiSeat
      ? '多方战平'
      : '双方战平'
    : `${winnerPlayers[0]?.displayName ?? '获胜方'} 赢得本场对局`;

  const outcomeSubline = isPuzzleSolo
    ? soloVictory
      ? isFruitSortResult
        ? '已集齐全部 9 列水果，暂存卡槽清零'
        : '已打穿全部关卡，达成满进度通关'
      : `当前完成度 ${soloPlayer?.score ?? 0}% · 用时 ${formatMatchDuration(result.totalBattleSeconds)}`
    : `${result.totalRounds} 回合 · 平局 ${result.drawRounds} 回合 · 交战时长 ${formatMatchDuration(
        result.totalBattleSeconds
      )}`;

  const handleCopyCode = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(result.mapCode).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const activePieSlices: PieSliceDatum[] =
    pieMode === 'kills'
      ? analytics.killSharePie
      : pieMode === 'itemPlayers'
      ? analytics.itemPlayerPie
      : analytics.itemKindPie;

  const pieCenterValue =
    pieMode === 'kills'
      ? analytics.totalKills > 0
        ? analytics.totalKills
        : result.totalRounds
      : analytics.totalItemsUsed;

  const pieCenterLabel =
    pieMode === 'kills'
      ? analytics.totalKills > 0
        ? '总击杀'
        : '总回合'
      : '道具使用';

  return (
    <div
      data-testid="match-results-shell"
      className="game-settings-shell h-full w-full overflow-hidden flex flex-col select-none"
    >
      {/* 顶部游戏结算顶栏（与设置页严格对齐的极简结构） */}
      <header className="shrink-0 h-14 sm:h-[62px] px-2.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3 border-b border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent">
        <div className="flex-1 flex items-center gap-1.5 sm:gap-4 min-w-0">
          <button
            type="button"
            data-testid="results-back-setup-btn"
            aria-label="返回游戏大厅"
            onClick={onBackToSetup}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-[4px] flex items-center justify-center text-[#DCE6F5] hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            <Undo2 className="w-5 h-5" aria-hidden="true" />
          </button>

          <h1 className="font-display text-sm sm:text-lg font-bold tracking-wider text-[#F3F7FE] whitespace-nowrap shrink-0">
            {isViewingPastMatch ? '历史回顾' : '对局结算'}
          </h1>

          <span className="h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <span className="text-xs sm:text-sm font-medium text-[#95A7C4] truncate">
            {gameName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {hasReplay && (
            <button
              type="button"
              data-testid="open-replay-btn"
              onClick={() => setReplayOpen(true)}
              className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-xs sm:text-[13px] font-medium text-[#EAF1FC] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Film className="hidden sm:block w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>录像</span>
            </button>
          )}

          <button
            type="button"
            onClick={onReplaySameMap}
            className="hidden sm:inline-flex h-9 px-3.5 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-[13px] font-medium text-[#EAF1FC] items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#9BB0CE]" aria-hidden="true" />
            <span>{isPuzzleSolo ? '复玩同局' : '复玩同图'}</span>
          </button>

          <button
            type="button"
            data-start="true"
            onClick={onPlayAgainNewMap}
            className="h-8 sm:h-9 px-3 sm:px-4 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shadow-[0_0_16px_color-mix(in_srgb,var(--accent)_35%,transparent)]"
          >
            <Play className="hidden sm:block w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>{isPuzzleSolo ? '新牌局' : '再来一场'}</span>
          </button>
        </div>
      </header>

      {/* 主体双栏游戏布局：左侧竖向分类导轨 + 右侧开放式战报画布 */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 左侧竖向分类导轨（与设置页一致的发光细分割线 + 居中菱形节点） */}
        <aside
          aria-label="结算分类导航"
          className="relative w-[84px] sm:w-[138px] md:w-[170px] shrink-0 h-full overflow-y-auto py-4 sm:py-6 flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 bottom-3 right-[6px] w-px bg-gradient-to-b from-transparent via-[#8EB0E0]/32 to-transparent"
          />

          <nav className="flex flex-col gap-1 sm:gap-1.5">
            {visibleTabs.map((tab) => {
              const active = tab.id === effectiveTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`results-tab-${tab.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative w-full h-12 sm:h-[52px] pl-2 pr-3 sm:pl-4 sm:pr-5 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--accent)] ${
                    active
                      ? 'text-white font-semibold'
                      : 'text-[#899AB5] hover:text-[#DDE7F6] font-medium'
                  }`}
                >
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

                  {active && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-[2.5px] top-1/2 -translate-y-1/2 w-[8px] h-[8px] rotate-45 bg-[#F2F7FF]"
                      style={{
                        boxShadow:
                          '0 0 10px 2px color-mix(in srgb, var(--accent) 90%, #ffffff)',
                      }}
                    />
                  )}

                  <span className="relative z-10 text-xs sm:text-[15px] tracking-wide">
                    {tab.label}
                  </span>
                  {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                    <span className="relative z-10 hidden sm:inline font-mono-num text-[11px] text-[#8DA4C6]">
                      {tab.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* 底部轻入口：主大厅 */}
          <div className="px-2 sm:px-4 pt-6 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={onBackToSetup}
              className="h-9 px-2 rounded-[4px] text-[#899AB5] hover:text-white hover:bg-white/[0.06] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>赛前配置</span>
            </button>
            <button
              type="button"
              onClick={onBackToLobby}
              className="h-9 px-2 rounded-[4px] text-[#899AB5] hover:text-white hover:bg-white/[0.06] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Home className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>主大厅</span>
            </button>
          </div>
        </aside>

        {/* 右侧开放式战报内容区 */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-8 lg:px-12 py-5 sm:py-8">
          <div className="max-w-[920px] space-y-7">
            {/* 历史对局回看提示条 */}
            {isViewingPastMatch && latestHistoryRecord && onSelectHistoryMatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.09] text-xs text-[#9BB0CE]">
                <span>当前正在回看历史战绩记录</span>
                <button
                  type="button"
                  data-testid="back-to-latest-match-btn"
                  onClick={() => onSelectHistoryMatch(latestHistoryRecord)}
                  className="h-7 px-3 rounded-[4px] bg-white/[0.07] hover:bg-white/[0.13] border border-white/14 text-xs font-medium text-[#EEF4FD] cursor-pointer transition-colors"
                >
                  回到最新对局
                </button>
              </div>
            )}

            {/* === Tab 1: 战绩总览 === */}
            {effectiveTab === 'overview' && (
              <div className="space-y-7">
                {/* 胜负主横幅（开放式渐变光带 + 几何徽章，无网页大盒子） */}
                <section
                  aria-label="对局胜负结果"
                  className="relative py-5 px-4 sm:px-6 rounded-[4px] border-y border-white/[0.12] flex flex-wrap items-center justify-between gap-4"
                  style={{
                    backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${heroAccentColor} 20%, transparent) 0%, rgba(16, 24, 40, 0.55) 55%, transparent 100%)`,
                  }}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-[4px] flex items-center justify-center shrink-0 border border-white/20"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${heroAccentColor} 24%, #0D1526)`,
                        boxShadow: `0 0 24px color-mix(in srgb, ${heroAccentColor} 32%, transparent)`,
                      }}
                    >
                      <Trophy
                        className="w-6 h-6 sm:w-7 sm:h-7"
                        style={{ color: heroAccentColor }}
                        aria-hidden="true"
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#9BB0CE] tracking-wide">
                        {gameName} · {isViewingPastMatch ? '历史战报' : '本场结算'}
                      </div>
                      <h2 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight text-white mt-0.5 text-balance">
                        {headline}
                      </h2>
                      <p className="text-xs sm:text-[13px] text-[#95A7C4] mt-1 font-mono-num">
                        {outcomeSubline}
                      </p>
                    </div>
                  </div>

                  {isPuzzleSolo && (
                    <div className="flex items-baseline gap-2 shrink-0">
                      <span className="font-mono-num text-3xl sm:text-4xl font-extrabold text-white leading-none">
                        {soloPlayer?.score ?? 0}%
                      </span>
                      <span
                        className="text-xs font-bold tracking-wide"
                        style={{ color: heroAccentColor }}
                      >
                        {soloVictory ? '通关' : '未通关'}
                      </span>
                    </div>
                  )}
                </section>

                {/* 选手成绩表 / 单人益智成绩 */}
                {isPuzzleSolo ? (
                  <section aria-label="闯关明细" className="space-y-6">
                    <div className="space-y-3.5">
                      <GameSectionHeader title="核心战绩" />
                      {isFruitSortResult ? (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 px-1">
                          {[
                            { label: '完成列数', value: `${soloPlayer?.stats?.kills ?? 0} / 9` },
                            { label: '操作步数', value: `${soloPlayer?.stats?.shotsFired ?? 0}` },
                            { label: '归位卡牌', value: `${soloPlayer?.stats?.hitsLanded ?? 0} 张` },
                            { label: '挑战用时', value: formatMatchDuration(result.totalBattleSeconds) },
                          ].map((item) => (
                            <div
                              key={item.label}
                              className="pb-2.5 border-b border-white/[0.08]"
                            >
                              <div className="text-xs text-[#8396B5]">{item.label}</div>
                              <div className="font-mono-num text-xl font-bold text-[#F3F7FE] mt-1">
                                {item.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 px-1">
                          {[
                            { label: '到达关卡', value: `第 ${result.totalRounds} 关` },
                            { label: '三消次数', value: `${soloPlayer?.stats?.kills ?? 0}` },
                            { label: '消除卡牌', value: `${soloPlayer?.stats?.hitsLanded ?? 0} 张` },
                            { label: '挑战用时', value: formatMatchDuration(result.totalBattleSeconds) },
                          ].map((item) => (
                            <div
                              key={item.label}
                              className="pb-2.5 border-b border-white/[0.08]"
                            >
                              <div className="text-xs text-[#8396B5]">{item.label}</div>
                              <div className="font-mono-num text-xl font-bold text-[#F3F7FE] mt-1">
                                {item.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3.5">
                      <GameSectionHeader title="道具与辅助消耗" />
                      <div
                        className={`grid gap-x-6 gap-y-3 px-1 ${
                          isFruitSortResult ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                        }`}
                      >
                        {(isFruitSortResult
                          ? [
                              { key: 'undo', label: '撤回使用', suffix: '次' },
                              { key: 'hint', label: '提示使用', suffix: '次' },
                              { key: 'extraSlot', label: '额外开槽', suffix: '格' },
                              { key: 'aiMoves', label: 'AI 代打', suffix: '步' },
                            ]
                          : [
                              { key: 'remove', label: '移出使用', suffix: '/ 1' },
                              { key: 'undo', label: '撤回使用', suffix: '/ 1' },
                              { key: 'shuffle', label: '洗牌使用', suffix: '/ 1' },
                            ]
                        ).map((tool) => (
                          <div
                            key={tool.key}
                            className="pb-2.5 border-b border-white/[0.08]"
                          >
                            <div className="text-xs text-[#8396B5]">{tool.label}</div>
                            <div className="font-mono-num text-lg font-bold text-[#E6EEF9] mt-1">
                              {soloPlayer?.stats?.itemUsageByKind?.[tool.key] ?? 0} {tool.suffix}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                ) : (
                  <section aria-label="选手积分与战术数据" className="space-y-6">
                    <div className="space-y-3">
                      <GameSectionHeader
                        title={isMultiSeat ? '席位排名与积分' : '双方战绩对照'}
                        action={
                          <button
                            type="button"
                            onClick={() => setActiveTab('analytics')}
                            className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            查看五维雷达与饼图
                          </button>
                        }
                      />

                      <div className="divide-y divide-white/[0.08] px-1">
                        {rankedPlayers.map((p, idx) => {
                          const isWinner = !result.isTie && result.winnerSlotIds.includes(p.slotId);
                          const rawPlayer = result.players.find((rp) => rp.slotId === p.slotId);
                          const isAi = rawPlayer?.controller === 'ai';
                          return (
                            <div
                              key={p.slotId}
                              className={`py-3.5 px-2 -mx-2 rounded-[4px] flex flex-wrap items-center justify-between gap-3 transition-colors ${
                                isWinner
                                  ? 'bg-gradient-to-r from-[color-mix(in_srgb,var(--accent)_14%,transparent)] via-white/[0.03] to-transparent'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isMultiSeat && (
                                  <span className="font-mono-num text-xs font-bold text-[#7F92B0] w-6 shrink-0">
                                    #{idx + 1}
                                  </span>
                                )}
                                <span
                                  className="w-3 h-3 rounded-[2px] shrink-0"
                                  style={{ backgroundColor: p.colorHex }}
                                  aria-hidden="true"
                                />
                                <span className="text-sm sm:text-base font-bold text-[#F3F7FE] truncate">
                                  {p.displayName}
                                </span>
                                {isAi && (
                                  <span className="inline-flex items-center gap-1 text-xs text-[#8EA6C9] whitespace-nowrap">
                                    <Bot className="w-3 h-3 text-[var(--accent)]" aria-hidden="true" />
                                    {rawPlayer?.aiModelName ?? 'AI'}
                                  </span>
                                )}
                                {isWinner && (
                                  <span className="text-xs font-bold text-[var(--accent)] whitespace-nowrap">
                                    · 胜者
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-4 sm:gap-7 ml-auto">
                                <div className="flex items-center gap-4 sm:gap-6 text-right">
                                  <div>
                                    <div className="text-[11px] text-[#7E90AC]">击杀</div>
                                    <div className="font-mono-num text-xs sm:text-sm font-bold text-[#E6EEF9]">
                                      {isMultiSeat ? p.kills : `${p.kills} (${p.killRatePct}%)`}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[11px] text-[#7E90AC]">命中率</div>
                                    <div className="font-mono-num text-xs sm:text-sm font-bold text-[#E6EEF9]">
                                      {p.hitRatePct}%
                                    </div>
                                  </div>
                                  {!isMultiSeat && (
                                    <div className="hidden sm:block">
                                      <div className="text-[11px] text-[#7E90AC]">道具频率</div>
                                      <div className="font-mono-num text-xs sm:text-sm font-bold text-[#E6EEF9]">
                                        {p.itemFreqPerMin} 次/分
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-baseline gap-1 pl-3 border-l border-white/12 min-w-[54px] justify-end">
                                  <span className="font-mono-num text-2xl sm:text-3xl font-extrabold text-white leading-none">
                                    {p.score}
                                  </span>
                                  <span className="text-[11px] text-[#8396B5]">分</span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 场次基础摘要 */}
                    <div className="space-y-3">
                      <GameSectionHeader title="对局概况" />
                      <div className="grid grid-cols-3 gap-6 px-1">
                        <div className="pb-2 border-b border-white/[0.08]">
                          <div className="text-xs text-[#8396B5]">总回合数</div>
                          <div className="font-mono-num text-xl font-bold text-white mt-1">
                            {result.totalRounds}
                          </div>
                        </div>
                        <div className="pb-2 border-b border-white/[0.08]">
                          <div className="text-xs text-[#8396B5]">平局回合</div>
                          <div className="font-mono-num text-xl font-bold text-white mt-1">
                            {result.drawRounds}
                          </div>
                        </div>
                        <div className="pb-2 border-b border-white/[0.08]">
                          <div className="text-xs text-[#8396B5]">累计交战时长</div>
                          <div className="font-mono-num text-xl font-bold text-white mt-1">
                            {formatMatchDuration(result.totalBattleSeconds)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* 地图 / 牌局编号复玩 */}
                <section aria-label="地图与牌局复玩" className="space-y-3">
                  <GameSectionHeader title={isPuzzleSolo ? '牌局编号' : '地形编号'} />
                  <div className="px-1 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs text-[#8396B5] shrink-0">
                        {isPuzzleSolo ? '本局种子' : '地图代码'}
                      </span>
                      <span className="font-mono-num text-sm sm:text-base font-bold text-[#F3F7FE] truncate">
                        {result.mapCode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="h-9 px-3.5 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/14 text-xs font-medium text-[#E8F0FC] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#9BB0CE]" aria-hidden="true" />
                        )}
                        <span>
                          {copied
                            ? '已复制'
                            : isPuzzleSolo
                            ? '复制编号'
                            : '复制地图码'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={onReplaySameMap}
                        className="sm:hidden h-9 px-3.5 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/14 text-xs font-medium text-[#E8F0FC] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#9BB0CE]" aria-hidden="true" />
                        <span>{isPuzzleSolo ? '复玩同局' : '复玩同图'}</span>
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* === Tab 2: 战术分析（仅多人 / AI 对战显示） === */}
            {effectiveTab === 'analytics' && !isPuzzleSolo && (
              <section
                data-testid="match-analytics-section"
                aria-label="对局战术数据可视化"
                className="space-y-8"
              >
                {/* 综合战力雷达图 */}
                <div data-testid="radar-chart-card" className="space-y-4">
                  <GameSectionHeader
                    title="综合战力雷达图"
                    action={
                      <span className="text-[11px] text-[#8396B5]">
                        0～100 标准化指数{analytics.players.length > 4 ? ' · 前 4 名' : ''}
                      </span>
                    }
                  />

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center px-1">
                    <div className="lg:col-span-7 h-[270px] w-full">
                      <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={220}>
                        <RadarChart cx="50%" cy="52%" outerRadius="74%" data={analytics.radarData}>
                          <PolarGrid stroke="rgba(148, 175, 214, 0.2)" />
                          <PolarAngleAxis
                            dataKey="metric"
                            tick={{
                              fill: '#CBD7EA',
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          />
                          <PolarRadiusAxis
                            angle={18}
                            domain={[0, 100]}
                            tickCount={5}
                            tick={{ fill: '#6F82A1', fontSize: 10 }}
                            axisLine={false}
                          />
                          {radarPlayers.map((p) => (
                            <Radar
                              key={p.slotId}
                              name={p.displayName}
                              dataKey={p.slotId}
                              stroke={p.colorHex}
                              fill={p.colorHex}
                              fillOpacity={0.24}
                              strokeWidth={2}
                              isAnimationActive={false}
                            />
                          ))}
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#101829',
                              borderColor: 'rgba(148, 175, 214, 0.28)',
                              borderRadius: '4px',
                              color: '#F3F7FE',
                              fontSize: '12px',
                              padding: '8px 10px',
                            }}
                            itemStyle={{ fontSize: '12px', padding: '1px 0' }}
                            formatter={(value) => [`${value ?? 0}`, '']}
                          />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="lg:col-span-5 divide-y divide-white/[0.08]">
                      {radarPlayers.map((p) => (
                        <div key={p.slotId} className="py-2.5 flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#EDF2FA] truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                              style={{ backgroundColor: p.colorHex }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{p.displayName}</span>
                          </span>
                          <span className="font-mono-num text-xs text-[#95A7C4] whitespace-nowrap">
                            击杀 {p.kills} · 命中 {p.hitsLanded}/{p.shotsFired}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 占比分析饼图 */}
                <div data-testid="pie-chart-card" className="space-y-4">
                  <GameSectionHeader
                    title="占比分析饼图"
                    action={
                      <div
                        role="radiogroup"
                        aria-label="切换饼图数据维度"
                        className="inline-flex items-stretch rounded-[4px] overflow-hidden border border-white/14 bg-[#11192A]/90 divide-x divide-white/10"
                      >
                        {(
                          [
                            { id: 'kills', label: '击杀占比', testId: 'pie-tab-kills' },
                            { id: 'itemPlayers', label: '道具频率', testId: 'pie-tab-item-players' },
                            { id: 'itemKinds', label: '道具分布', testId: 'pie-tab-item-kinds' },
                          ] as const
                        ).map((opt) => {
                          const active = pieMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              data-testid={opt.testId}
                              onClick={() => setPieMode(opt.id)}
                              className={`h-7 px-2.5 text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                                  : 'text-[#96A7C2] hover:text-white hover:bg-white/[0.06] font-medium'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  {activePieSlices.length === 0 ? (
                    <div
                      data-testid="pie-empty-state"
                      className="py-12 px-4 text-center border-y border-dashed border-white/12 text-xs text-[#8A9DB8]"
                    >
                      <p className="font-semibold text-[#E6EEF9]">本场对局暂未触发道具使用</p>
                      <p className="mt-1">
                        拾取并使用战术道具后，此处将展示双方道具使用占比与类型分布。
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center px-1">
                      <div className="lg:col-span-6 relative h-[240px] w-full">
                        <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={210}>
                          <PieChart>
                            <Pie
                              data={activePieSlices}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              innerRadius={52}
                              outerRadius={86}
                              paddingAngle={3}
                              stroke="#0C1322"
                              strokeWidth={2}
                              isAnimationActive={false}
                            >
                              {activePieSlices.map((slice) => (
                                <Cell key={slice.id} fill={slice.color} />
                              ))}
                            </Pie>
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#101829',
                                borderColor: 'rgba(148, 175, 214, 0.28)',
                                borderRadius: '4px',
                                color: '#F3F7FE',
                                fontSize: '12px',
                                padding: '8px 10px',
                              }}
                              itemStyle={{ color: '#F3F7FE', fontSize: '12px' }}
                              formatter={(value, name, item) => {
                                const payload = item?.payload as PieSliceDatum | undefined;
                                const suffix = payload ? ` (${payload.sharePct}%)` : '';
                                return [`${value ?? 0}${suffix}`, String(name ?? '')];
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>

                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                          <span className="font-mono-num text-2xl font-extrabold text-white leading-none">
                            {pieCenterValue}
                          </span>
                          <span className="text-[11px] font-medium text-[#8B9DB8] mt-1">
                            {pieCenterLabel}
                          </span>
                        </div>
                      </div>

                      <div className="lg:col-span-6 divide-y divide-white/[0.08]">
                        {activePieSlices.slice(0, 6).map((slice) => (
                          <div
                            key={slice.id}
                            className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-[13px]"
                          >
                            <span className="inline-flex items-center gap-2 text-[#E6EEF9] font-medium truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                style={{ backgroundColor: slice.color }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{slice.name}</span>
                            </span>
                            <span className="font-mono-num text-[#95A7C4] whitespace-nowrap">
                              {slice.value} ({slice.sharePct}%)
                              {slice.subtitle && pieMode === 'itemPlayers'
                                ? ` · ${slice.subtitle}`
                                : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* === Tab 3: 历史战绩 === */}
            {effectiveTab === 'history' && history.length > 0 && (
              <section
                data-testid="match-history-section"
                aria-label="历史对局记录"
                className="space-y-4"
              >
                <GameSectionHeader
                  title="历史对局记录"
                  action={
                    <span className="font-mono-num text-xs text-[#8396B5]">
                      最近 {history.length} 场 · 点击切换查看
                    </span>
                  }
                />

                <div className="divide-y divide-white/[0.08]">
                  {history.map((rec, idx) => {
                    const isActive = rec.id === activeHistoryId;
                    const p1 = rec.result.players[0];
                    const p2 = rec.result.players[1];
                    const winner = rec.result.isTie
                      ? null
                      : rec.result.players.find((p) =>
                          rec.result.winnerSlotIds.includes(p.slotId)
                        ) ?? null;
                    const isRecFruitSort = rec.result.gameId === 'fruit-sort';
                    const isRecSolo =
                      rec.result.gameId === 'sheep-match' ||
                      isRecFruitSort ||
                      rec.result.players.length === 1;
                    const recGameName = gameRegistry.get(rec.result.gameId)?.name ?? '对局';
                    const accentColor = isRecSolo
                      ? rec.result.winnerSlotIds.length > 0
                        ? '#22C55E'
                        : '#F43F5E'
                      : winner?.colorHex ?? '#64748B';
                    const outcomeText = isRecSolo
                      ? rec.result.winnerSlotIds.length > 0
                        ? '通关'
                        : '未通关'
                      : rec.result.isTie
                      ? '平局'
                      : `${winner?.displayName ?? '胜方'} 胜`;
                    const recHasReplay = Boolean(
                      rec.result.replay && rec.result.replay.events.length > 0
                    );

                    return (
                      <button
                        key={rec.id}
                        type="button"
                        data-testid={`history-item-${rec.id}`}
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          onSelectHistoryMatch?.(rec);
                          setActiveTab('overview');
                        }}
                        className={`group w-full text-left py-3.5 px-3 rounded-[4px] transition-colors flex items-center justify-between gap-4 cursor-pointer ${
                          isActive
                            ? 'bg-gradient-to-r from-[color-mix(in_srgb,var(--accent)_16%,transparent)] via-white/[0.04] to-transparent'
                            : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                            style={{ backgroundColor: accentColor }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                              {isRecSolo ? (
                                <>
                                  <span className="font-bold text-[#F3F7FE]">{recGameName}</span>
                                  <span className="font-mono-num text-[#95A7C4]">
                                    {isRecFruitSort
                                      ? `${rec.result.totalRounds}/9 列`
                                      : `第 ${rec.result.totalRounds} 关`}{' '}
                                    · {p1?.score ?? 0}%
                                  </span>
                                </>
                              ) : rec.result.players.length > 2 ? (
                                <span className="font-bold text-[#F3F7FE]">
                                  {recGameName} · {rec.result.players.length} 席 AI 乱斗
                                </span>
                              ) : (
                                <>
                                  <span className="font-semibold text-[#E8F0FC]">
                                    {p1?.displayName}
                                  </span>
                                  <span className="font-mono-num font-extrabold text-white">
                                    {p1?.score ?? 0} : {p2?.score ?? 0}
                                  </span>
                                  <span className="font-semibold text-[#E8F0FC]">
                                    {p2?.displayName}
                                  </span>
                                </>
                              )}
                              <span
                                className="text-xs font-bold"
                                style={{ color: accentColor }}
                              >
                                · {outcomeText}
                              </span>
                            </div>

                            <div className="font-mono-num text-[11px] text-[#7E90AC] truncate">
                              {idx === 0 ? '最新 · ' : ''}
                              {isRecSolo
                                ? isRecFruitSort
                                  ? `${rec.result.totalRounds}/9 列`
                                  : `第 ${rec.result.totalRounds} 关`
                                : `${rec.result.totalRounds} 回合`}{' '}
                              · {formatMatchDuration(rec.result.totalBattleSeconds)} ·{' '}
                              {formatHistoryTimestamp(rec.completedAt)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-xs">
                          {recHasReplay && (
                            <Film
                              className="w-3.5 h-3.5 text-amber-400/80"
                              aria-label="含对局录像"
                            />
                          )}
                          <span
                            className={
                              isActive
                                ? 'font-semibold text-[var(--accent)]'
                                : 'text-[#899AB5] group-hover:text-white inline-flex items-center'
                            }
                          >
                            {isActive ? '当前查看' : '查看'}
                            {!isActive && (
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      {replayOpen && result.replay && (
        <MatchReplayModal
          replay={result.replay}
          mapCode={result.mapCode}
          onClose={() => setReplayOpen(false)}
        />
      )}
    </div>
  );
}
