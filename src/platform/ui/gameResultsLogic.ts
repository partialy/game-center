export type GameResultTabId = 'overview' | 'analytics' | 'history';

export interface GameResultTabDef {
  id: GameResultTabId;
  label: string;
  badgeCount?: number;
}

/**
 * 根据对局类型与历史战绩数量动态解析结算页左侧导轨分类：
 * - 单人益智局（如咩了个咩、水果排对）无多人五维雷达与击杀饼图，自动隐藏「战术分析」；
 * - 无历史记录时隐藏「历史战绩」。
 */
export function resolveResultTabs(
  isPuzzleSolo: boolean,
  historyCount: number
): GameResultTabDef[] {
  const tabs: GameResultTabDef[] = [{ id: 'overview', label: '战绩总览' }];

  if (!isPuzzleSolo) {
    tabs.push({ id: 'analytics', label: '战术分析' });
  }

  if (historyCount > 0) {
    tabs.push({
      id: 'history',
      label: '历史战绩',
      badgeCount: historyCount,
    });
  }

  return tabs;
}

/**
 * 当用户从多人历史记录切换至单人记录时，若当前选中分类不可用则自动回退到「战绩总览」。
 */
export function resolveFallbackResultTab(
  current: GameResultTabId,
  visibleTabs: GameResultTabDef[]
): GameResultTabId {
  if (visibleTabs.some((tab) => tab.id === current)) {
    return current;
  }
  return visibleTabs[0]?.id ?? 'overview';
}

export function formatMatchDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}
