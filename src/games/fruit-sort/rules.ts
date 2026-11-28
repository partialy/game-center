import type {
  RuleFieldSchema,
  RuleGroupSchema,
  ValidationIssue,
} from '../../platform/games/contracts';
import type { FruitSortRules, FruitSortVisibilityMode } from './types';

export const FRUIT_SORT_RULES_VERSION = 2;
export const FRUIT_SORT_MIN_BUFFER_SLOTS = 1;
export const FRUIT_SORT_MAX_BUFFER_LIMIT = 10;
export const FRUIT_SORT_DEFAULT_INITIAL_BUFFERS = 2;
export const FRUIT_SORT_DEFAULT_MAX_BUFFERS = 10;

export function clampBufferSlotCount(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(
    FRUIT_SORT_MIN_BUFFER_SLOTS,
    Math.min(FRUIT_SORT_MAX_BUFFER_LIMIT, Math.round(num))
  );
}

export function getDefaultFruitSortRules(): FruitSortRules {
  return {
    visibilityMode: 'standard',
    initialBufferSlots: FRUIT_SORT_DEFAULT_INITIAL_BUFFERS,
    maxBufferSlots: FRUIT_SORT_DEFAULT_MAX_BUFFERS,
    mapCode: '',
  };
}

export function migrateFruitSortRules(raw: unknown): {
  rules: FruitSortRules;
  migrated: boolean;
  recoveredFromError: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return {
      rules: getDefaultFruitSortRules(),
      migrated: false,
      recoveredFromError: Boolean(raw),
    };
  }
  const obj = raw as Record<string, unknown>;
  const visibilityMode: FruitSortVisibilityMode =
    obj.visibilityMode === 'relaxed' ? 'relaxed' : 'standard';
  const hadSlotConfig =
    obj.initialBufferSlots !== undefined || obj.maxBufferSlots !== undefined;
  const maxBufferSlots = clampBufferSlotCount(
    obj.maxBufferSlots,
    FRUIT_SORT_DEFAULT_MAX_BUFFERS
  );
  const rawInitial = clampBufferSlotCount(
    obj.initialBufferSlots,
    FRUIT_SORT_DEFAULT_INITIAL_BUFFERS
  );
  const initialBufferSlots = Math.min(rawInitial, maxBufferSlots);
  const mapCode = typeof obj.mapCode === 'string' ? obj.mapCode.trim().toUpperCase() : '';
  return {
    rules: {
      visibilityMode,
      initialBufferSlots,
      maxBufferSlots,
      mapCode,
    },
    migrated: !hadSlotConfig,
    recoveredFromError: false,
  };
}

export function validateFruitSortRules(rules: FruitSortRules): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const initSlots = Number(rules.initialBufferSlots);
  const maxSlots = Number(rules.maxBufferSlots);

  if (
    !Number.isInteger(initSlots) ||
    initSlots < FRUIT_SORT_MIN_BUFFER_SLOTS ||
    initSlots > FRUIT_SORT_MAX_BUFFER_LIMIT
  ) {
    issues.push({
      field: 'initialBufferSlots',
      severity: 'error',
      message: `初始卡槽数需为 ${FRUIT_SORT_MIN_BUFFER_SLOTS}～${FRUIT_SORT_MAX_BUFFER_LIMIT} 的整数`,
    });
  }

  if (
    !Number.isInteger(maxSlots) ||
    maxSlots < FRUIT_SORT_MIN_BUFFER_SLOTS ||
    maxSlots > FRUIT_SORT_MAX_BUFFER_LIMIT
  ) {
    issues.push({
      field: 'maxBufferSlots',
      severity: 'error',
      message: `最大卡槽数需为 ${FRUIT_SORT_MIN_BUFFER_SLOTS}～${FRUIT_SORT_MAX_BUFFER_LIMIT} 的整数`,
    });
  }

  if (
    Number.isInteger(initSlots) &&
    Number.isInteger(maxSlots) &&
    initSlots > maxSlots
  ) {
    issues.push({
      field: 'initialBufferSlots',
      severity: 'error',
      message: '初始卡槽数不能大于最大卡槽数',
    });
  }

  if (rules.mapCode.length > 24) {
    issues.push({
      field: 'mapCode',
      severity: 'error',
      message: '牌局编号长度不能超过 24 个字符',
    });
  }
  return issues;
}

export function generateFreshFruitSortMapCode(seed: number): string {
  const clean = (Math.abs(seed >>> 0) % 9000) + 1000;
  return `SORT-${clean}`;
}

export function seedFromFruitSortMapCode(mapCode: string, fallbackSeed: number): number {
  const trimmed = mapCode.trim().toUpperCase();
  if (!trimmed) return fallbackSeed >>> 0 || 1;
  let hash = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0 || 1;
}

export const FRUIT_SORT_RULE_GROUPS: RuleGroupSchema[] = [
  {
    id: 'match',
    title: '牌局与卡槽设置',
    description:
      '配置初始与最大暂存卡槽数（最高 10 格）、明牌比例与牌局编号；遇死局可额外开放卡槽或开启 AI 代打。',
  },
];

export const FRUIT_SORT_RULE_FIELDS: RuleFieldSchema[] = [
  {
    key: 'initialBufferSlots',
    group: 'match',
    label: '初始卡槽数',
    type: 'integer',
    min: FRUIT_SORT_MIN_BUFFER_SLOTS,
    max: FRUIT_SORT_MAX_BUFFER_LIMIT,
    step: 1,
    unit: '格',
    helperText: '开局默认开放的底部暂存卡槽数量（1～10 格，默认 2 格）。',
  },
  {
    key: 'maxBufferSlots',
    group: 'match',
    label: '最大卡槽数',
    type: 'integer',
    min: FRUIT_SORT_MIN_BUFFER_SLOTS,
    max: FRUIT_SORT_MAX_BUFFER_LIMIT,
    step: 1,
    unit: '格',
    helperText: '遇到死局时允许额外扩展到的最大卡槽上限（最高支持 10 格）。',
  },
  {
    key: 'visibilityMode',
    group: 'match',
    label: '初始明牌比例',
    type: 'select',
    options: [
      { value: 'standard', label: '经典挑战（约 30% 明牌 + 70% ？盲牌）' },
      { value: 'relaxed', label: '轻松视角（约 45% 明牌）' },
    ],
    helperText: '每列顶部首张恒定可见，其余卡牌随机保留部分明牌与 ？ 号未知牌。',
  },
  {
    key: 'mapCode',
    group: 'match',
    label: '牌局编号（可留空随机）',
    type: 'string',
    placeholder: '留空自动生成，例如 SORT-5201',
    helperText: '输入相同编号可复现完全一致的 90 张排布与 ？ 号分布。',
  },
];
