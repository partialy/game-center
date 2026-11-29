import type { GameDefinition } from '../../platform/games/contracts';
import { ThreeParkourRenderer } from './render/ThreeParkourRenderer';
import {
  CHROMA_RULE_FIELDS,
  CHROMA_RULE_GROUPS,
  getDefaultChromaRunnerRules,
  migrateChromaRunnerRules,
  validateChromaRunnerRules,
} from './rules';
import { ChromaRunnerSession } from './simulation/engine';
import type { ChromaRunnerRules, ChromaRunnerWorld } from './types';

export const chromaRunnerGame: GameDefinition<ChromaRunnerRules, ChromaRunnerWorld> = {
  id: 'chroma-runner',
  name: '光能跃迁',
  subtitle: '伪 2.5D 冷暖双色火柴人跑酷',
  description:
    '在向屏幕纵深倾斜 15° 的冷暖光能实验室内高速奔跑。掌握二段跳、空中速降与冷青/暖金双色瞬时切换，仅与同色平台安全接触，收集金币并突破五档关卡或无尽加速赛道。',
  orientation: 'landscape',
  rendererType: 'threejs',
  minPlayers: 1,
  maxPlayers: 1,
  defaultPlayerCount: 1,
  rulesVersion: 1,
  actions: [
    {
      id: 'jump',
      label: '跳跃 / 二段跳',
      description: '单段起跳，空中再按触发前空翻二段跳（也支持 W / ↑）',
    },
    {
      id: 'switchColor',
      label: '切换极性颜色',
      description: '在冷青与暖金之间瞬时切换，仅可安全通过同色平台（也支持 J / K / 右Shift）',
    },
    {
      id: 'fastFall',
      label: '空中快速下坠',
      description: '滞空时按下立即俯冲下落，精准切入下层路线（也支持 ↓）',
    },
  ],
  defaultBindingsBySlot: {
    p1: {
      jump: 'Space',
      switchColor: 'ShiftLeft',
      fastFall: 'KeyS',
    },
  },
  ruleGroups: CHROMA_RULE_GROUPS,
  ruleFields: CHROMA_RULE_FIELDS,
  getDefaultRules: getDefaultChromaRunnerRules,
  migrateRules: migrateChromaRunnerRules,
  validateRules: validateChromaRunnerRules,
  createSession(snapshot) {
    return new ChromaRunnerSession(snapshot);
  },
  createRenderer() {
    return new ThreeParkourRenderer();
  },
};
