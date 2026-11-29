/**
 * 《光能跃迁 · Chroma Runner》纯 TypeScript 数据契约与物理常量（零 DOM / 零 Three.js 依赖）。
 */

export type RunnerPolarity = 'cyan' | 'gold';
export type ChromaPlayMode = 'stage' | 'endless' | 'versus';
export type ChromaDifficultyLevel = 1 | 2 | 3 | 4 | 5;
export type PlatformTier = 'main' | 'upper' | 'lower';
export type RunnerOutcome = 'playing' | 'dead' | 'victory';
export type RunnerDeathReason = 'none' | 'color_mismatch' | 'fall';

export interface ChromaRunnerRules extends Record<string, unknown> {
  playMode: ChromaPlayMode;
  difficultyLevel: ChromaDifficultyLevel;
  /** 无尽模式每 100m 难度线性递增强度（0.5 ~ 2.0，默认 1.0） */
  endlessRampRate: number;
  /** 伪 2.5D 赛道向屏幕内倾斜角度（度，默认 15°） */
  cameraTiltDeg: number;
}

export interface StageDifficultyProfile {
  level: ChromaDifficultyLevel;
  name: string;
  tagline: string;
  baseSpeed: number;
  gapScale: number;
  heightScale: number;
  colorSwitchChance: number;
  splitRouteChance: number;
  targetMeters: number;
}

export interface EffectiveDifficultyParams {
  speed: number;
  gapScale: number;
  heightScale: number;
  colorSwitchChance: number;
  splitRouteChance: number;
  /** 1.0 ~ 5.5 连续难度指数（用于 HUD 与生成器平滑插值） */
  difficultyIndex: number;
}

export interface ParkourPlatform {
  id: number;
  xStart: number;
  xEnd: number;
  /** 平台顶面世界 Y 坐标 */
  y: number;
  thickness: number;
  color: RunnerPolarity;
  tier: PlatformTier;
  /** 闯关终点安全跑道：双色皆可安全通行 */
  isFinish?: boolean;
  /** 白色加速平台：不分颜色双色均可安全踩踏，触发 5 秒极速冲刺 */
  isSpeedBoost?: boolean;
}

export interface ParkourCoin {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  phaseOffset: number;
}

export interface ParkourFxEvent {
  id: number;
  kind: 'switch' | 'coin' | 'land' | 'double_jump' | 'boost' | 'death';
  x: number;
  y: number;
  color: RunnerPolarity;
  age: number;
  maxAge: number;
}

export interface RunnerEntity {
  x: number;
  /** 脚底所在 Y 坐标 */
  y: number;
  /** 上一个固定物理步的坐标（用于渲染层高帧率平滑插值，消除 60Hz/120Hz 抖动） */
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  color: RunnerPolarity;
  grounded: boolean;
  jumpsRemaining: number;
  maxJumps: number;
  fastFalling: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  /** 自然跑步周期相位（弧度） */
  stridePhase: number;
  /** 二段跳前空翻旋转角（弧度） */
  flipAngle: number;
  flipSpinning: boolean;
  /** 落地弹性压缩系数（0..1） */
  landingSquash: number;
  /** 切色光环闪光强度（0..1） */
  switchFlash: number;
  /** 当前所站平台 ID（用于脚下阴影与同色检查） */
  groundPlatformId: number | null;
  /** 白色加速平台触发后的剩余加速时长（秒，最大 5.0s） */
  boostRemainingSeconds: number;
  /** 加速平滑插值因子（0..1，确保提速与回落流畅无顿挫） */
  boostBlend: number;
  /** 最近一次触发加速的平台 ID（避免在同块白色平台上重复刷音效） */
  lastBoostPlatformId: number | null;
  alive: boolean;
  deathReason: RunnerDeathReason;
  deathTimer: number;
  deathColor: RunnerPolarity;
}

export interface ChromaRunnerWorld {
  seed: number;
  playMode: ChromaPlayMode;
  difficultyLevel: ChromaDifficultyLevel;
  cameraTiltDeg: number;
  elapsedSeconds: number;
  distanceMeters: number;
  targetMeters: number | null;
  currentSpeed: number;
  difficultyIndex: number;
  coinsCollected: number;
  score: number;
  colorSwitches: number;
  outcome: RunnerOutcome;
  isNewBestDistance: boolean;
  isNewBestScore: boolean;
  runner: RunnerEntity;
  platforms: ParkourPlatform[];
  coins: ParkourCoin[];
  fxEvents: ParkourFxEvent[];
  /** 角色正下方最近平台高度（供 3D 接触阴影投射使用） */
  shadowFloorY: number | null;
  /** 历史最佳记录快照（用于结算面板对比） */
  bestEndlessDistance: number;
  bestEndlessScore: number;
}

export interface ChromaRunnerRecords {
  bestEndlessDistance: number;
  bestEndlessScore: number;
  /** 已通关的最高闯关难度及各档位最佳金币数 */
  clearedStages: Partial<Record<ChromaDifficultyLevel, { bestCoins: number; bestScore: number }>>;
}

/** 2D 跑酷物理核心常量（与关卡可达性生成器严格共享，确保 100% 可玩） */
export const PARKOUR_PHYSICS = {
  GRAVITY: 38,
  FAST_FALL_GRAVITY: 92,
  FAST_FALL_MIN_VY: -17.5,
  JUMP_VY: 14.4,
  DOUBLE_JUMP_VY: 13.0,
  MAX_JUMPS: 2,
  COYOTE_TIME_SECONDS: 0.095,
  JUMP_BUFFER_SECONDS: 0.11,
  RUNNER_HALF_WIDTH: 0.34,
  RUNNER_HEIGHT: 1.72,
  COIN_PICKUP_RADIUS: 0.96,
  /** 同色平台前缘自动微抬容错，避免贴边绊脚 */
  SAME_COLOR_MANTLE_TOLERANCE: 0.44,
  /** 最低可容忍坠落深度（低于附近最低平台此值判定坠渊） */
  FALL_DEATH_MARGIN: 9.5,
  /** 单段跳理论最大高度 H1 = JUMP_VY^2 / (2 * G) ≈ 2.728m */
  SINGLE_JUMP_MAX_HEIGHT: (14.4 * 14.4) / (2 * 38),
  /** 二段跳理论最大爬升高度（在近顶点触发二段跳）≈ 4.95m */
  DOUBLE_JUMP_MAX_HEIGHT: (14.4 * 14.4 + 13.0 * 13.0) / (2 * 38),
  /** 白色加速平台持续时间（秒） */
  SPEED_BOOST_DURATION_SECONDS: 5.0,
  /** 白色加速平台速度倍率 */
  SPEED_BOOST_MULTIPLIER: 1.38,
} as const;

/** 冷暖光能实验室双极性视觉编码（色彩 + 几何标记双通道） */
export const POLARITY_THEME: Record<
  RunnerPolarity,
  {
    label: string;
    shortLabel: string;
    primaryHex: string;
    brightHex: string;
    darkHex: string;
    emissiveHex: number;
    colorHexNum: number;
  }
> = {
  cyan: {
    label: '冷青极性',
    shortLabel: '冷青',
    primaryHex: '#22D3EE',
    brightHex: '#A5F3FC',
    darkHex: '#0E7490',
    emissiveHex: 0x22d3ee,
    colorHexNum: 0x22d3ee,
  },
  gold: {
    label: '暖金极性',
    shortLabel: '暖金',
    primaryHex: '#F59E0B',
    brightHex: '#FDE68A',
    darkHex: '#B45309',
    emissiveHex: 0xf59e0b,
    colorHexNum: 0xf59e0b,
  },
};
