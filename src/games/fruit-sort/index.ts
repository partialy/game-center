import type { GameDefinition } from '../../platform/games/contracts';
import { FruitSortRenderer } from './render/drawBoard';
import {
  FRUIT_SORT_RULE_FIELDS,
  FRUIT_SORT_RULE_GROUPS,
  FRUIT_SORT_RULES_VERSION,
  generateFreshFruitSortMapCode,
  getDefaultFruitSortRules,
  migrateFruitSortRules,
  validateFruitSortRules,
} from './rules';
import { FruitSortSession } from './simulation/engine';
import type { FruitSortRules, FruitSortWorld } from './types';

export const fruitSortGame: GameDefinition<FruitSortRules, FruitSortWorld> = {
  id: 'fruit-sort',
  name: '水果排对',
  subtitle: '10 列竖排 90 张水果归类 · 可扩至 10 格暂存卡槽 · AI 代打',
  description:
    '经典 10 列竖排卡牌分类益智挑战！9 种简约水果各 10 张共 90 张铺满 10 列，部分卡牌藏在 ？ 牌背之下。支持自定义初始与最大暂存卡槽（最高 10 格），遇死局可一键额外开放卡槽破局，亦支持 AI 脚本一步步代打并随时停止。',
  orientation: 'portrait',
  minPlayers: 1,
  maxPlayers: 1,
  defaultPlayerCount: 1,
  rulesVersion: FRUIT_SORT_RULES_VERSION,
  actions: [
    { id: 'undoMove', label: '撤回（快捷 1）' },
    { id: 'showHint', label: '提示（快捷 2）' },
    { id: 'toggleAiPlay', label: 'AI 代打（快捷 3）' },
  ],
  defaultBindingsBySlot: {
    p1: {
      undoMove: 'Digit1',
      showHint: 'Digit2',
      toggleAiPlay: 'Digit3',
    },
  },
  ruleGroups: FRUIT_SORT_RULE_GROUPS,
  ruleFields: FRUIT_SORT_RULE_FIELDS,
  getDefaultRules: getDefaultFruitSortRules,
  migrateRules: migrateFruitSortRules,
  validateRules: validateFruitSortRules,
  finalizeMatchRules: (rules, seed) => {
    const code = rules.mapCode?.trim()
      ? rules.mapCode.trim().toUpperCase()
      : generateFreshFruitSortMapCode(seed);
    return {
      ...rules,
      mapCode: code,
    };
  },
  createSession: (snapshot) => new FruitSortSession(snapshot),
  createRenderer: () => new FruitSortRenderer(),
};
