import type { GameDefinition } from '../../platform/games/contracts';
import { SheepMatchRenderer } from './render/drawBoard';
import {
  generateFreshSheepMapCode,
  getDefaultSheepRules,
  migrateSheepRules,
  SHEEP_RULE_FIELDS,
  SHEEP_RULE_GROUPS,
  SHEEP_RULES_VERSION,
  validateSheepRules,
} from './rules';
import { SheepMatchSession } from './simulation/engine';
import type { SheepMatchRules, SheepMatchWorld } from './types';

export const sheepMatchGame: GameDefinition<SheepMatchRules, SheepMatchWorld> = {
  id: 'sheep-match',
  name: '咩了个咩',
  subtitle: '水果三合一卡牌消除 · 第一关轻松热身 · 第二关地狱难度',
  description:
    '经典多层叠牌三合一消除挑战！点击未被上层遮挡的简约水果卡牌送入 7 格木栅栏卡槽，凑齐 3 张相同水果自动消除。第一关轻松热身，第二关重现多叠层＋左右盲盒堆的地狱难度，支持每局各 1 次的移出、撤回、洗牌道具以及可随时暂停的 AI 代打。',
  orientation: 'portrait',
  minPlayers: 1,
  maxPlayers: 1,
  defaultPlayerCount: 1,
  rulesVersion: SHEEP_RULES_VERSION,
  actions: [
    { id: 'toolRemove', label: '移出（快捷 1）' },
    { id: 'toolUndo', label: '撤回（快捷 2）' },
    { id: 'toolShuffle', label: '洗牌（快捷 3）' },
    { id: 'toggleAiPlay', label: 'AI 代打（快捷 4）' },
  ],
  defaultBindingsBySlot: {
    p1: {
      toolRemove: 'Digit1',
      toolUndo: 'Digit2',
      toolShuffle: 'Digit3',
      toggleAiPlay: 'Digit4',
    },
  },
  ruleGroups: SHEEP_RULE_GROUPS,
  ruleFields: SHEEP_RULE_FIELDS,
  getDefaultRules: getDefaultSheepRules,
  migrateRules: migrateSheepRules,
  validateRules: validateSheepRules,
  finalizeMatchRules: (rules, seed) => {
    const code = rules.mapCode?.trim()
      ? rules.mapCode.trim().toUpperCase()
      : generateFreshSheepMapCode(seed);
    return {
      ...rules,
      mapCode: code,
    };
  },
  createSession: (snapshot) => new SheepMatchSession(snapshot),
  createRenderer: () => new SheepMatchRenderer(),
};
