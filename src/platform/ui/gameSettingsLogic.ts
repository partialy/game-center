import type { GameDefinition } from '../games/contracts';

export type SettingsCategoryId =
  | 'basic'
  | 'appearance'
  | 'gameplay'
  | 'map'
  | 'controls'
  | 'items'
  | 'audio'
  | 'data';

export interface SettingsCategoryMeta {
  id: SettingsCategoryId;
  label: string;
  ruleGroups?: string[];
}

export const ALL_GAME_SETTINGS_CATEGORIES: readonly SettingsCategoryMeta[] = [
  { id: 'basic', label: '基础', ruleGroups: ['match'] },
  { id: 'appearance', label: '图像' },
  { id: 'gameplay', label: '战斗', ruleGroups: ['combat', 'advanced'] },
  { id: 'map', label: '地图', ruleGroups: ['map'] },
  { id: 'items', label: '道具', ruleGroups: ['drops', 'items', 'special'] },
  { id: 'controls', label: '操作' },
  { id: 'audio', label: '声音' },
  { id: 'data', label: '数据' },
];

/**
 * 按当前选定游戏的真实规则分组动态解析左侧导航分类，
 * 避免出现空置占位页签（例如单人益智游戏不显示「战斗 / 地图 / 道具」）。
 */
export function resolveVisibleSettingsCategories(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  game: Pick<GameDefinition<any, any>, 'id' | 'maxPlayers' | 'ruleGroups'>
): SettingsCategoryMeta[] {
  const groupIds = new Set(game.ruleGroups.map((g) => g.id));
  const hasArmory = game.id === 'tank-battle' || game.id === 'stickman-duel';

  return ALL_GAME_SETTINGS_CATEGORIES.filter((cat) => {
    if (cat.id === 'basic' || cat.id === 'appearance' || cat.id === 'controls' || cat.id === 'audio' || cat.id === 'data') {
      return true;
    }
    if (cat.id === 'items') {
      return hasArmory || Boolean(cat.ruleGroups?.some((g) => groupIds.has(g)));
    }
    if (cat.ruleGroups) {
      return cat.ruleGroups.some((g) => groupIds.has(g));
    }
    return true;
  });
}

export function resolveFallbackCategory(
  current: SettingsCategoryId,
  visible: readonly SettingsCategoryMeta[]
): SettingsCategoryId {
  if (visible.some((c) => c.id === current)) return current;
  return visible[0]?.id ?? 'basic';
}
