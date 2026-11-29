import type { GameDefinition } from '../../platform/games/contracts';
import { ThreeArrowSwordRenderer } from './render/ThreeArrowSwordRenderer';
import {
  ARROW_SWORD_RULE_FIELDS,
  ARROW_SWORD_RULE_GROUPS,
  getDefaultArrowSwordRules,
  migrateArrowSwordRules,
  validateArrowSwordRules,
} from './rules';
import { ArrowSwordSession } from './simulation/engine';
import type { ArrowSwordRules, ArrowSwordWorld } from './types';

export const arrowSwordGame: GameDefinition<ArrowSwordRules, ArrowSwordWorld> = {
  id: 'arrow-sword',
  name: '箭箭剑',
  subtitle: '3D 竖屏肉鸽箭雨御剑闯关',
  description:
    '参考经典《箭箭剑》打造的 3D/2.5D 竖屏动作肉鸽。英雄自动沿石城箭桥突进并持续连射箭矢与御剑飞刃，左右移动一格抉择随机属性强化门、斩杀怪潮与守关 Boss，吸取经验升级并触发三选一强力增益！',
  orientation: 'portrait',
  rendererType: 'threejs',
  minPlayers: 1,
  maxPlayers: 1,
  defaultPlayerCount: 1,
  rulesVersion: 1,
  actions: [
    {
      id: 'moveLeft',
      label: '向左移动一格',
      description: '向左侧车道跨出一步（支持 A / ← / 触屏左键与左滑）',
    },
    {
      id: 'moveRight',
      label: '向右移动一格',
      description: '向右侧车道跨出一步（支持 D / → / 触屏右键与右滑）',
    },
  ],
  defaultBindingsBySlot: {
    p1: {
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
    },
  },
  ruleGroups: ARROW_SWORD_RULE_GROUPS,
  ruleFields: ARROW_SWORD_RULE_FIELDS,
  getDefaultRules: getDefaultArrowSwordRules,
  migrateRules: migrateArrowSwordRules,
  validateRules: validateArrowSwordRules,
  createSession(snapshot) {
    return new ArrowSwordSession(snapshot);
  },
  createRenderer() {
    return new ThreeArrowSwordRenderer();
  },
};
