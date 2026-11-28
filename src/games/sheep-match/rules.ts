import type {
  RuleFieldSchema,
  RuleGroupSchema,
  ValidationIssue,
} from '../../platform/games/contracts';
import type { SheepMatchLevel, SheepMatchRules } from './types';

export const SHEEP_RULES_VERSION = 1;

export const SHEEP_RULE_GROUPS: RuleGroupSchema[] = [
  {
    id: 'match',
    title: '关卡与难度',
    description: '选择开局关卡与牌局种子，挑战水果三合一消除。',
  },
];

export const SHEEP_RULE_FIELDS: RuleFieldSchema[] = [
  {
    key: 'startingLevel',
    group: 'match',
    label: '开局关卡',
    type: 'select',
    options: [
      { value: '1', label: '第 1 关热身 -> 第 2 关地狱（经典）' },
      { value: '2', label: '直接挑战第 2 关（地狱难度）' },
    ],
    helperText: '经典流程会先通过简单的第 1 关教学，随后自动进入极高难度的第 2 关。',
  },
  {
    key: 'mapCode',
    group: 'match',
    label: '牌局编号',
    type: 'string',
    placeholder: '留空自动生成今日牌局编号',
    helperText: '输入相同牌局编号可复玩完全一致的叠牌分布。',
  },
];

export function getDefaultSheepRules(): SheepMatchRules {
  return {
    startingLevel: 1,
    mapCode: '',
    enableLevel1: true,
  };
}

export function normalizeSheepMapCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
}

export function generateFreshSheepMapCode(seed: number): string {
  const num = (Math.abs(Math.trunc(seed)) % 900000) + 100000;
  return `MEEH-${num}`;
}

export function seedFromSheepMapCode(code: string, fallbackSeed: number): number {
  const normalized = normalizeSheepMapCode(code);
  if (!normalized) return fallbackSeed;
  let h = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h || 1;
}

export function migrateSheepRules(raw: unknown): {
  rules: SheepMatchRules;
  migrated: boolean;
  recoveredFromError: boolean;
} {
  const defaults = getDefaultSheepRules();
  if (!raw || typeof raw !== 'object') {
    return { rules: defaults, migrated: false, recoveredFromError: Boolean(raw) };
  }
  const obj = raw as Record<string, unknown>;
  const rawLevel = Number(obj.startingLevel);
  const startingLevel: SheepMatchLevel = rawLevel === 2 ? 2 : 1;
  const mapCode = typeof obj.mapCode === 'string' ? normalizeSheepMapCode(obj.mapCode) : '';
  return {
    rules: {
      startingLevel,
      mapCode,
      enableLevel1: startingLevel === 1,
    },
    migrated: false,
    recoveredFromError: false,
  };
}

export function validateSheepRules(rules: SheepMatchRules): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (rules.startingLevel !== 1 && rules.startingLevel !== 2) {
    issues.push({
      field: 'startingLevel',
      severity: 'error',
      message: '开局关卡仅支持第 1 关或第 2 关',
    });
  }
  return issues;
}
