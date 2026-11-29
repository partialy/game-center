import type {
  RuleFieldSchema,
  RuleGroupSchema,
  ValidationIssue,
} from '../../platform/games/contracts';
import type {
  ChromaDifficultyLevel,
  ChromaPlayMode,
  ChromaRunnerRecords,
  ChromaRunnerRules,
  EffectiveDifficultyParams,
  StageDifficultyProfile,
} from './types';

const RECORDS_STORAGE_KEY = 'ai-game:chroma-runner:records:v1';

/** 闯关模式 5 档难度配置（速度、平台间距、高低落差、切色密度与里程终点逐级递增） */
export const STAGE_DIFFICULTY_PROFILES: Record<ChromaDifficultyLevel, StageDifficultyProfile> = {
  1: {
    level: 1,
    name: 'Lv.1 见习校准',
    tagline: '节奏平稳 · 熟悉切色与二段跳',
    baseSpeed: 10.6,
    gapScale: 0.72,
    heightScale: 0.65,
    colorSwitchChance: 0.34,
    splitRouteChance: 0.24,
    targetMeters: 420,
  },
  2: {
    level: 2,
    name: 'Lv.2 稳态巡航',
    tagline: '双层分叉增加 · 善用速降吃币',
    baseSpeed: 12.6,
    gapScale: 0.85,
    heightScale: 0.82,
    colorSwitchChance: 0.48,
    splitRouteChance: 0.34,
    targetMeters: 640,
  },
  3: {
    level: 3,
    name: 'Lv.3 高能跃迁',
    tagline: '高低落差显著 · 空中变色连跳',
    baseSpeed: 14.8,
    gapScale: 0.96,
    heightScale: 0.96,
    colorSwitchChance: 0.58,
    splitRouteChance: 0.42,
    targetMeters: 900,
  },
  4: {
    level: 4,
    name: 'Lv.4 极限过载',
    tagline: '高速密频切色 · 精准把控落点',
    baseSpeed: 17.0,
    gapScale: 1.06,
    heightScale: 1.08,
    colorSwitchChance: 0.68,
    splitRouteChance: 0.48,
    targetMeters: 1200,
  },
  5: {
    level: 5,
    name: 'Lv.5 奇点试炼',
    tagline: '极速全频光能 · 终极跑酷挑战',
    baseSpeed: 19.2,
    gapScale: 1.15,
    heightScale: 1.16,
    colorSwitchChance: 0.76,
    splitRouteChance: 0.52,
    targetMeters: 1500,
  },
};

export const STAGE_DIFFICULTY_LIST: StageDifficultyProfile[] = [
  STAGE_DIFFICULTY_PROFILES[1],
  STAGE_DIFFICULTY_PROFILES[2],
  STAGE_DIFFICULTY_PROFILES[3],
  STAGE_DIFFICULTY_PROFILES[4],
  STAGE_DIFFICULTY_PROFILES[5],
];

export function getDefaultChromaRunnerRules(): ChromaRunnerRules {
  return {
    playMode: 'stage',
    difficultyLevel: 2,
    endlessRampRate: 1.0,
    cameraTiltDeg: 15,
  };
}

export const CHROMA_RULE_GROUPS: RuleGroupSchema[] = [
  {
    id: 'mode',
    title: '模式与难度',
    description: '切换闯关 5 档难度或无尽线性提速参数',
  },
  {
    id: 'camera',
    title: '伪 2.5D 视角参数',
    description: '调节跑道向屏幕纵深倾斜的角度',
    advanced: true,
  },
];

export const CHROMA_RULE_FIELDS: RuleFieldSchema[] = [
  {
    key: 'playMode',
    group: 'mode',
    label: '游玩模式',
    type: 'select',
    options: [
      { value: 'stage', label: '闯关模式（5 档难度）' },
      { value: 'endless', label: '无尽模式（线性递增难度）' },
    ],
  },
  {
    key: 'difficultyLevel',
    group: 'mode',
    label: '闯关难度档位',
    type: 'integer',
    min: 1,
    max: 5,
    step: 1,
    helperText: '影响跑速、平台间距、高低起伏幅度与目标终点距离',
    isHidden: (rules) => rules.playMode === 'endless',
  },
  {
    key: 'endlessRampRate',
    group: 'mode',
    label: '无尽线性递增倍率',
    type: 'number',
    min: 0.5,
    max: 2.0,
    step: 0.1,
    unit: 'x',
    helperText: '倍率越高，无尽模式随里程提速与地形升级越快',
    isHidden: (rules) => rules.playMode !== 'endless',
  },
  {
    key: 'cameraTiltDeg',
    group: 'camera',
    label: '赛道纵深倾角',
    type: 'integer',
    min: 10,
    max: 22,
    step: 1,
    unit: '°',
    helperText: '默认 15° 向屏幕内侧斜入，兼顾立体纵深与落点可读性',
  },
];

function clampDifficultyLevel(raw: unknown): ChromaDifficultyLevel {
  const n = Math.round(Number(raw));
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return 5;
}

function normalizePlayMode(raw: unknown): ChromaPlayMode {
  if (raw === 'stage' || raw === 'endless' || raw === 'versus') {
    return raw;
  }
  return 'stage';
}

export function migrateChromaRunnerRules(raw: unknown): {
  rules: ChromaRunnerRules;
  migrated: boolean;
  recoveredFromError: boolean;
} {
  const defaults = getDefaultChromaRunnerRules();
  if (!raw || typeof raw !== 'object') {
    return { rules: defaults, migrated: false, recoveredFromError: raw !== undefined && raw !== null };
  }
  const obj = raw as Record<string, unknown>;
  const playMode = normalizePlayMode(obj.playMode);
  const difficultyLevel = clampDifficultyLevel(obj.difficultyLevel ?? defaults.difficultyLevel);
  const rawRamp = Number(obj.endlessRampRate ?? defaults.endlessRampRate);
  const endlessRampRate = Number.isFinite(rawRamp)
    ? Math.max(0.5, Math.min(2.0, Math.round(rawRamp * 10) / 10))
    : defaults.endlessRampRate;
  const rawTilt = Number(obj.cameraTiltDeg ?? defaults.cameraTiltDeg);
  const cameraTiltDeg = Number.isFinite(rawTilt)
    ? Math.max(10, Math.min(22, Math.round(rawTilt)))
    : defaults.cameraTiltDeg;

  return {
    rules: {
      playMode,
      difficultyLevel,
      endlessRampRate,
      cameraTiltDeg,
    },
    migrated: false,
    recoveredFromError: false,
  };
}

export function validateChromaRunnerRules(rules: ChromaRunnerRules): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (rules.difficultyLevel < 1 || rules.difficultyLevel > 5) {
    issues.push({
      field: 'difficultyLevel',
      severity: 'error',
      message: '闯关难度需在 1 ~ 5 档之间',
    });
  }
  if (!Number.isFinite(rules.endlessRampRate) || rules.endlessRampRate < 0.5 || rules.endlessRampRate > 2.0) {
    issues.push({
      field: 'endlessRampRate',
      severity: 'error',
      message: '无尽递增倍率需在 0.5 ~ 2.0 之间',
    });
  }
  if (!Number.isFinite(rules.cameraTiltDeg) || rules.cameraTiltDeg < 10 || rules.cameraTiltDeg > 22) {
    issues.push({
      field: 'cameraTiltDeg',
      severity: 'error',
      message: '纵深倾角需在 10° ~ 22° 之间',
    });
  }
  return issues;
}

/**
 * 计算当前时刻生效的跑酷难度参数：
 * - 闯关模式：锁定在所选 1~5 档，并在冲刺后半段提供 <= 6% 温和张力微升
 * - 无尽模式：从 Lv.1 平滑起步，按距离线性增加速度、平台间距、落差与切色频率，并设置物理安全上限
 */
export function computeEffectiveDifficulty(
  rules: ChromaRunnerRules,
  distanceMeters: number
): EffectiveDifficultyParams {
  const safeDist = Math.max(0, distanceMeters);

  if (rules.playMode === 'endless') {
    const rampRate = Math.max(0.5, Math.min(2.0, rules.endlessRampRate || 1.0));
    // 每跑 320m / rampRate 线性跨越约 1 档难度，直到 5.5 档上限
    const progress = Math.min(4.5, (safeDist / 320) * rampRate);
    const difficultyIndex = 1 + progress;
    const norm = progress / 4.5; // 0..1 线性插值

    return {
      speed: 10.6 + norm * 10.4, // 10.6 -> 21.0 m/s 线性增长
      gapScale: 0.72 + norm * 0.48, // 0.72 -> 1.20
      heightScale: 0.65 + norm * 0.55, // 0.65 -> 1.20
      colorSwitchChance: 0.34 + norm * 0.46, // 0.34 -> 0.80
      splitRouteChance: 0.24 + norm * 0.30, // 0.24 -> 0.54
      difficultyIndex,
    };
  }

  const profile = STAGE_DIFFICULTY_PROFILES[clampDifficultyLevel(rules.difficultyLevel)];
  const stageRatio = Math.min(1, safeDist / Math.max(1, profile.targetMeters));
  const subtleSpeedBoost = 1 + stageRatio * 0.06;

  return {
    speed: profile.baseSpeed * subtleSpeedBoost,
    gapScale: profile.gapScale,
    heightScale: profile.heightScale,
    colorSwitchChance: profile.colorSwitchChance,
    splitRouteChance: profile.splitRouteChance,
    difficultyIndex: profile.level,
  };
}

export function loadChromaRecords(): ChromaRunnerRecords {
  const fallback: ChromaRunnerRecords = {
    bestEndlessDistance: 0,
    bestEndlessScore: 0,
    clearedStages: {},
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChromaRunnerRecords>;
    return {
      bestEndlessDistance: Math.max(0, Number(parsed.bestEndlessDistance) || 0),
      bestEndlessScore: Math.max(0, Number(parsed.bestEndlessScore) || 0),
      clearedStages: parsed.clearedStages && typeof parsed.clearedStages === 'object'
        ? parsed.clearedStages
        : {},
    };
  } catch {
    return fallback;
  }
}

export function saveChromaRecords(records: ChromaRunnerRecords): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // 静默忽略隐私模式配额限制
  }
}
