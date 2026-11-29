import type {
  RuleFieldSchema,
  RuleGroupSchema,
  ValidationIssue,
} from '../../platform/games/contracts';
import type {
  ArrowSwordMode,
  ArrowSwordRules,
  GateEffectSpec,
  GateKind,
  PlayerCombatStats,
  UpgradeCard,
  UpgradeChoiceSnapshot,
} from './types';

export interface ArrowSwordModeProfile {
  mode: ArrowSwordMode;
  name: string;
  tagline: string;
  targetMeters: number | null;
  startingHp: number;
  baseForwardSpeed: number;
  enemyHpScale: number;
}

export const ARROW_SWORD_MODE_PROFILES: Record<ArrowSwordMode, ArrowSwordModeProfile> = {
  normal: {
    mode: 'normal',
    name: '标准征途',
    tagline: '300m 双 Boss 关卡，平衡发育体验',
    targetMeters: 300,
    startingHp: 100,
    baseForwardSpeed: 10.2,
    enemyHpScale: 1.0,
  },
  hard: {
    mode: 'hard',
    name: '炼狱远征',
    tagline: '420m 密集怪潮与高血强敌挑战',
    targetMeters: 420,
    startingHp: 90,
    baseForwardSpeed: 11.4,
    enemyHpScale: 1.38,
  },
  endless: {
    mode: 'endless',
    name: '无尽箭阵',
    tagline: '里程无限延伸，每 150m 刷新强化 Boss',
    targetMeters: null,
    startingHp: 100,
    baseForwardSpeed: 10.4,
    enemyHpScale: 1.05,
  },
};

export const ARROW_SWORD_RULE_GROUPS: RuleGroupSchema[] = [
  {
    id: 'mode',
    title: '关卡与难度',
    description: '选择标准双 Boss 闯关、炼狱高难或无尽征途模式。',
  },
  {
    id: 'combat',
    title: '初始属性',
    description: '调整开局生命值与推进速度。',
    advanced: true,
  },
];

export const ARROW_SWORD_RULE_FIELDS: RuleFieldSchema[] = [
  {
    key: 'mode',
    group: 'mode',
    label: '游玩模式',
    type: 'select',
    options: [
      { value: 'normal', label: '标准征途（300m · 2 Boss）' },
      { value: 'hard', label: '炼狱远征（420m · 高难）' },
      { value: 'endless', label: '无尽箭阵（无限波次）' },
    ],
  },
  {
    key: 'startingHp',
    group: 'combat',
    label: '初始生命值',
    type: 'integer',
    min: 50,
    max: 200,
    step: 10,
    unit: 'HP',
  },
  {
    key: 'baseForwardSpeed',
    group: 'combat',
    label: '自动前进速度',
    type: 'number',
    min: 7.5,
    max: 15,
    step: 0.5,
    unit: 'm/s',
  },
];

export function getDefaultArrowSwordRules(): ArrowSwordRules {
  return {
    mode: 'normal',
    startingHp: 100,
    baseForwardSpeed: 10.2,
    stageLengthMeters: 300,
  };
}

export function migrateArrowSwordRules(raw: unknown): {
  rules: ArrowSwordRules;
  migrated: boolean;
  recoveredFromError: boolean;
} {
  const defaults = getDefaultArrowSwordRules();
  if (!raw || typeof raw !== 'object') {
    return { rules: defaults, migrated: false, recoveredFromError: raw !== undefined && raw !== null };
  }
  const obj = raw as Record<string, unknown>;
  const mode: ArrowSwordMode =
    obj.mode === 'hard' || obj.mode === 'endless' ? obj.mode : 'normal';
  const profile = ARROW_SWORD_MODE_PROFILES[mode];
  const startingHp =
    typeof obj.startingHp === 'number' && Number.isFinite(obj.startingHp)
      ? Math.max(50, Math.min(200, Math.round(obj.startingHp)))
      : profile.startingHp;
  const baseForwardSpeed =
    typeof obj.baseForwardSpeed === 'number' && Number.isFinite(obj.baseForwardSpeed)
      ? Math.max(7.5, Math.min(15, Number(obj.baseForwardSpeed)))
      : profile.baseForwardSpeed;
  return {
    rules: {
      mode,
      startingHp,
      baseForwardSpeed,
      stageLengthMeters: profile.targetMeters ?? 300,
    },
    migrated: false,
    recoveredFromError: false,
  };
}

export function validateArrowSwordRules(rules: ArrowSwordRules): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (rules.startingHp < 50 || rules.startingHp > 200) {
    issues.push({
      field: 'startingHp',
      severity: 'error',
      message: '初始生命需在 50–200 之间',
    });
  }
  if (rules.baseForwardSpeed < 7.5 || rules.baseForwardSpeed > 15) {
    issues.push({
      field: 'baseForwardSpeed',
      severity: 'error',
      message: '推进速度需在 7.5–15 m/s 之间',
    });
  }
  return issues;
}

export function createInitialStats(startingHp: number): PlayerCombatStats {
  return {
    hp: startingHp,
    maxHp: startingHp,
    attackDamage: 12,
    arrowCount: 1,
    fireRate: 3.1,
    swordCount: 1,
    swordDamage: 18,
    swordRate: 0.9,
    critChance: 0.1,
    critMultiplier: 1.75,
    pierceCount: 0,
    lifestealOnKill: 0,
    frostLevel: 0,
    lightningLevel: 0,
  };
}

export function computeXpForNextLevel(level: number): number {
  return Math.round(28 + (level - 1) * 20 + (level - 1) * (level - 1) * 4);
}

/**
 * 升级 3 选 1 肉鸽增益卡池（12 种流派强化，覆盖箭雨、御剑、元素、暴击与续航）
 */
export const UPGRADE_POOL: readonly UpgradeCard[] = [
  {
    id: 'multi_arrow',
    title: '多重箭矢',
    subtitle: '齐射箭列增加，火力覆盖更宽阔',
    statDelta: '箭矢数 +1',
    rarity: 'rare',
    iconKey: 'arrow',
    apply: (s) => {
      s.arrowCount = Math.min(7, s.arrowCount + 1);
    },
  },
  {
    id: 'spirit_sword',
    title: '御剑术·灵剑',
    subtitle: '额外凝聚一柄穿刺飞剑随行出击',
    statDelta: '飞剑 +1 · 剑伤 +4',
    rarity: 'rare',
    iconKey: 'sword',
    apply: (s) => {
      s.swordCount = Math.min(6, s.swordCount + 1);
      s.swordDamage += 4;
    },
  },
  {
    id: 'rapid_fire',
    title: '疾风连射',
    subtitle: '拉弓节奏提速，箭幕如暴雨倾泻',
    statDelta: '射速 +24%',
    rarity: 'common',
    iconKey: 'speed',
    apply: (s) => {
      s.fireRate = Math.min(10, Number((s.fireRate * 1.24).toFixed(2)));
    },
  },
  {
    id: 'heavy_arrowhead',
    title: '重铸精钢箭',
    subtitle: '强化箭矢与剑气的基础穿透破坏力',
    statDelta: '攻击 +6 · 剑伤 +5',
    rarity: 'common',
    iconKey: 'power',
    apply: (s) => {
      s.attackDamage += 6;
      s.swordDamage += 5;
    },
  },
  {
    id: 'pierce_bolt',
    title: '穿甲破阵箭',
    subtitle: '箭矢可贯通前排护盾直击后方目标',
    statDelta: '穿透目标 +1 · 攻击 +2',
    rarity: 'rare',
    iconKey: 'pierce',
    apply: (s) => {
      s.pierceCount = Math.min(5, s.pierceCount + 1);
      s.attackDamage += 2;
    },
  },
  {
    id: 'deadly_crit',
    title: '致命鹰眼',
    subtitle: '精准锁定弱点，爆发高额金色暴击',
    statDelta: '暴击率 +15% · 暴伤 +30%',
    rarity: 'common',
    iconKey: 'crit',
    apply: (s) => {
      s.critChance = Math.min(0.85, Number((s.critChance + 0.15).toFixed(2)));
      s.critMultiplier = Number((s.critMultiplier + 0.3).toFixed(2));
    },
  },
  {
    id: 'thunder_arrow',
    title: '雷霆连锁箭',
    subtitle: '箭矢命中时唤出雷弧弹射周围敌人',
    statDelta: '雷电链等级 +1 · 攻击 +3',
    rarity: 'epic',
    iconKey: 'lightning',
    apply: (s) => {
      s.lightningLevel = Math.min(3, s.lightningLevel + 1);
      s.attackDamage += 3;
    },
  },
  {
    id: 'frost_tip',
    title: '极寒霜箭',
    subtitle: '箭矢附着寒霜，显著延缓怪潮推进',
    statDelta: '寒冰减速 +1 阶 · 射速 +10%',
    rarity: 'common',
    iconKey: 'frost',
    apply: (s) => {
      s.frostLevel = Math.min(3, s.frostLevel + 1);
      s.fireRate = Math.min(10, Number((s.fireRate * 1.1).toFixed(2)));
    },
  },
  {
    id: 'sword_storm',
    title: '剑阵狂潮',
    subtitle: '大幅提升飞剑出鞘频率与斩击威力',
    statDelta: '飞剑频率 +35% · 剑伤 +8',
    rarity: 'rare',
    iconKey: 'sword',
    apply: (s) => {
      s.swordRate = Math.min(3.5, Number((s.swordRate * 1.35).toFixed(2)));
      s.swordDamage += 8;
    },
  },
  {
    id: 'vitality_spring',
    title: '生命涌泉',
    subtitle: '强化体魄并立刻恢复大量生命值',
    statDelta: '生命上限 +30 · 回复 40 HP',
    rarity: 'common',
    iconKey: 'heart',
    apply: (s) => {
      s.maxHp += 30;
      s.hp = Math.min(s.maxHp, s.hp + 40);
    },
  },
  {
    id: 'vampiric_aura',
    title: '嗜血战意',
    subtitle: '每次击杀怪物吸取生机维持续航',
    statDelta: '击杀回血 +3 · 攻击 +4',
    rarity: 'rare',
    iconKey: 'vamp',
    apply: (s) => {
      s.lifestealOnKill = Math.min(15, s.lifestealOnKill + 3);
      s.attackDamage += 4;
    },
  },
  {
    id: 'golden_barrage',
    title: '黄金箭雨',
    subtitle: '史诗级火力跃升，同时扩展箭阵与飞剑',
    statDelta: '箭矢 +1 · 飞剑 +1 · 射速 +15%',
    rarity: 'epic',
    iconKey: 'arrow',
    apply: (s) => {
      s.arrowCount = Math.min(7, s.arrowCount + 1);
      s.swordCount = Math.min(6, s.swordCount + 1);
      s.fireRate = Math.min(10, Number((s.fireRate * 1.15).toFixed(2)));
    },
  },
];

export function findUpgradeCard(id: string): UpgradeCard | undefined {
  return UPGRADE_POOL.find((card) => card.id === id);
}

/**
 * 每次升级抽取 3 张互不重复的增益卡，按玩家当前状态动态规避已满级词条
 */
export function rollUpgradeChoices(
  nextFloat: () => number,
  stats: PlayerCombatStats
): UpgradeChoiceSnapshot[] {
  const candidates = UPGRADE_POOL.filter((card) => {
    if (card.id === 'multi_arrow' && stats.arrowCount >= 7) return false;
    if (card.id === 'spirit_sword' && stats.swordCount >= 6) return false;
    if (card.id === 'pierce_bolt' && stats.pierceCount >= 5) return false;
    if (card.id === 'thunder_arrow' && stats.lightningLevel >= 3) return false;
    if (card.id === 'frost_tip' && stats.frostLevel >= 3) return false;
    if (card.id === 'deadly_crit' && stats.critChance >= 0.85) return false;
    return true;
  });

  const pool = candidates.length >= 3 ? [...candidates] : [...UPGRADE_POOL];
  const chosen: UpgradeCard[] = [];

  for (let i = 0; i < 3 && pool.length > 0; i += 1) {
    let totalWeight = 0;
    const weights = pool.map((card) => {
      let w = card.rarity === 'common' ? 1.25 : card.rarity === 'rare' ? 1.0 : 0.62;
      if (card.id === 'vitality_spring' && stats.hp < stats.maxHp * 0.6) {
        w *= 1.65;
      }
      totalWeight += w;
      return w;
    });

    let pick = nextFloat() * totalWeight;
    let pickIdx = 0;
    for (let j = 0; j < weights.length; j += 1) {
      pick -= weights[j];
      if (pick <= 0) {
        pickIdx = j;
        break;
      }
    }

    const [card] = pool.splice(pickIdx, 1);
    chosen.push(card);
  }

  return chosen.map((card) => ({
    id: card.id,
    title: card.title,
    subtitle: card.subtitle,
    statDelta: card.statDelta,
    rarity: card.rarity,
    iconKey: card.iconKey,
  }));
}

export interface GateTemplate {
  kind: GateKind;
  title: string;
  effectText: string;
  secondaryText?: string;
  effect: GateEffectSpec;
}

export const POSITIVE_GATE_TEMPLATES: readonly GateTemplate[] = [
  {
    kind: 'positive',
    title: '锋刃磨砺',
    effectText: '攻击 +2',
    effect: { attackDelta: 2 },
  },
  {
    kind: 'positive',
    title: '疾风祝福',
    effectText: '射速 +10%',
    effect: { fireRatePct: 0.1 },
  },
  {
    kind: 'positive',
    title: '剑气淬炼',
    effectText: '剑伤 +3',
    effect: { swordDamageDelta: 3 },
  },
  {
    kind: 'positive',
    title: '弱点洞察',
    effectText: '暴击 +8%',
    effect: { critChanceDelta: 0.08 },
  },
  {
    kind: 'positive',
    title: '治愈圣泉',
    effectText: '生命 +18',
    effect: { hpDelta: 18 },
  },
  {
    kind: 'positive',
    title: '穿云箭簇',
    effectText: '穿透 +1',
    effect: { pierceDelta: 1 },
  },
];

export const EPIC_GATE_TEMPLATES: readonly GateTemplate[] = [
  {
    kind: 'epic',
    title: '黄金箭阵',
    effectText: '箭矢 +1',
    effect: { arrowCountDelta: 1 },
  },
  {
    kind: 'epic',
    title: '御剑秘传',
    effectText: '飞剑 +1',
    effect: { swordCountDelta: 1 },
  },
  {
    kind: 'epic',
    title: '天赐神佑',
    effectText: '攻击 +4',
    secondaryText: '生命 +20',
    effect: { attackDelta: 4, hpDelta: 20 },
  },
];

export const TRADEOFF_GATE_TEMPLATES: readonly GateTemplate[] = [
  {
    kind: 'tradeoff',
    title: '血祭狂攻',
    effectText: '攻击 +6',
    secondaryText: '生命 -20',
    effect: { attackDelta: 6, hpDelta: -20 },
  },
  {
    kind: 'tradeoff',
    title: '献祭重箭',
    effectText: '箭矢 +1',
    secondaryText: '生命 -24',
    effect: { arrowCountDelta: 1, hpDelta: -24 },
  },
  {
    kind: 'tradeoff',
    title: '燃血剑阵',
    effectText: '飞剑 +1',
    secondaryText: '生命 -24',
    effect: { swordCountDelta: 1, hpDelta: -24 },
  },
  {
    kind: 'tradeoff',
    title: '强弓蓄势',
    effectText: '攻击 +5',
    secondaryText: '射速 -12%',
    effect: { attackDelta: 5, fireRatePct: -0.12 },
  },
];

export function applyGateEffect(stats: PlayerCombatStats, effect: GateEffectSpec): void {
  if (effect.arrowCountDelta) {
    stats.arrowCount = Math.max(1, Math.min(7, stats.arrowCount + effect.arrowCountDelta));
  }
  if (effect.swordCountDelta) {
    stats.swordCount = Math.max(0, Math.min(6, stats.swordCount + effect.swordCountDelta));
  }
  if (effect.attackDelta) {
    stats.attackDamage = Math.max(5, stats.attackDamage + effect.attackDelta);
  }
  if (effect.swordDamageDelta) {
    stats.swordDamage = Math.max(8, stats.swordDamage + effect.swordDamageDelta);
  }
  if (effect.fireRatePct) {
    stats.fireRate = Math.max(1.4, Math.min(10, Number((stats.fireRate * (1 + effect.fireRatePct)).toFixed(2))));
  }
  if (effect.critChanceDelta) {
    stats.critChance = Math.max(0, Math.min(0.85, Number((stats.critChance + effect.critChanceDelta).toFixed(2))));
  }
  if (effect.pierceDelta) {
    stats.pierceCount = Math.max(0, Math.min(5, stats.pierceCount + effect.pierceDelta));
  }
  if (effect.maxHpDelta) {
    stats.maxHp = Math.max(50, stats.maxHp + effect.maxHpDelta);
  }
  if (effect.hpDelta) {
    if (effect.hpDelta < 0) {
      // 风险交换门不会直接扣死玩家，最低保留 1 点生命
      stats.hp = Math.max(1, stats.hp + effect.hpDelta);
    } else {
      stats.hp = Math.min(stats.maxHp, stats.hp + effect.hpDelta);
    }
  }
}

// ==================== 本地成绩记录 ====================

const RECORDS_STORAGE_KEY = 'ai-game:arrow-sword:records:v1';

export interface ArrowSwordRecords {
  clearedNormal: boolean;
  clearedHard: boolean;
  bestEndlessDistance: number;
  bestScore: number;
  totalBossesDefeated: number;
}

export function loadArrowSwordRecords(): ArrowSwordRecords {
  const empty: ArrowSwordRecords = {
    clearedNormal: false,
    clearedHard: false,
    bestEndlessDistance: 0,
    bestScore: 0,
    totalBossesDefeated: 0,
  };
  if (typeof window === 'undefined' || !window.localStorage) return empty;
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<ArrowSwordRecords>;
    return {
      clearedNormal: Boolean(parsed.clearedNormal),
      clearedHard: Boolean(parsed.clearedHard),
      bestEndlessDistance: Number(parsed.bestEndlessDistance ?? 0) || 0,
      bestScore: Number(parsed.bestScore ?? 0) || 0,
      totalBossesDefeated: Number(parsed.totalBossesDefeated ?? 0) || 0,
    };
  } catch {
    return empty;
  }
}

export function saveArrowSwordRunRecord(params: {
  mode: ArrowSwordMode;
  victory: boolean;
  distance: number;
  score: number;
  bossesDefeated: number;
}): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const cur = loadArrowSwordRecords();
    const next: ArrowSwordRecords = {
      clearedNormal: cur.clearedNormal || (params.mode === 'normal' && params.victory),
      clearedHard: cur.clearedHard || (params.mode === 'hard' && params.victory),
      bestEndlessDistance:
        params.mode === 'endless'
          ? Math.max(cur.bestEndlessDistance, Math.floor(params.distance))
          : cur.bestEndlessDistance,
      bestScore: Math.max(cur.bestScore, Math.floor(params.score)),
      totalBossesDefeated: cur.totalBossesDefeated + params.bossesDefeated,
    };
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 忽略隐私模式或配额异常
  }
}
