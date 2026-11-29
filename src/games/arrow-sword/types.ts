/**
 * 《箭箭剑》核心类型与常量定义（纯 TypeScript，不依赖 DOM 或 Three.js）。
 *
 * 坐标系约定：
 * - 英雄始终站在 z = 0 的三车道石桥上（laneIndex ∈ {-1, 0, +1}），朝 -Z 方向持续前进与自动射击。
 * - 世界距离 world.distance 随前进不断累加；场景中的敌人、属性门与地面危险区从 z = -SPAWN_Z 向 +Z 推进，
 *   避免无尽模式下坐标数值过大引发浮点精度抖动。
 */

export type ArrowSwordMode = 'normal' | 'hard' | 'endless';

export type LaneIndex = -1 | 0 | 1;

export type ArrowSwordOutcome = 'playing' | 'victory' | 'defeat';

export type GateKind = 'positive' | 'epic' | 'tradeoff';

export type EnemyArchetype = 'slime' | 'goblin' | 'charger' | 'boss';

export type ProjectileKind = 'arrow' | 'sword';

export type UpgradeRarity = 'common' | 'rare' | 'epic';

export interface ArrowSwordRules extends Record<string, unknown> {
  mode: ArrowSwordMode;
  startingHp: number;
  baseForwardSpeed: number;
  stageLengthMeters: number;
}

export interface PlayerCombatStats {
  hp: number;
  maxHp: number;
  attackDamage: number;
  arrowCount: number;
  fireRate: number; // 每秒射击次数
  swordCount: number;
  swordDamage: number;
  swordRate: number; // 每秒飞剑发射次数
  critChance: number; // 0..0.85
  critMultiplier: number;
  pierceCount: number; // 额外穿透敌人数
  lifestealOnKill: number;
  frostLevel: number; // 0..3，命中减速
  lightningLevel: number; // 0..3，命中连锁雷击
}

export interface GateEffectSpec {
  arrowCountDelta?: number;
  swordCountDelta?: number;
  attackDelta?: number;
  fireRatePct?: number; // 如 0.2 表示 +20%
  critChanceDelta?: number;
  pierceDelta?: number;
  hpDelta?: number;
  maxHpDelta?: number;
  swordDamageDelta?: number;
}

export interface AttributeGateEntity {
  id: number;
  rowId: number;
  lane: LaneIndex;
  x: number;
  z: number;
  prevZ: number;
  kind: GateKind;
  title: string;
  effectText: string;
  secondaryText?: string;
  effect: GateEffectSpec;
  /** 同排已触发任意一扇门后，整排其余门失效破碎 */
  resolved: boolean;
  chosen: boolean;
  resolveTimer: number;
}

export interface EnemyEntity {
  id: number;
  archetype: EnemyArchetype;
  name: string;
  lane: LaneIndex;
  x: number;
  prevX: number;
  z: number;
  prevZ: number;
  hp: number;
  maxHp: number;
  contactDamage: number;
  speed: number; // 相对石桥向玩家逼近的额外速度
  radius: number;
  xpValue: number;
  hitFlashTimer: number;
  slowTimer: number;
  /** 冲锋怪/Boss 攻击预警状态 */
  telegraphTimer: number;
  telegraphDuration: number;
  telegraphLanes: LaneIndex[];
  attackCooldown: number;
  /** Boss 巡航阶段标记 */
  isBoss: boolean;
  bossTier: number;
  bossHoldZ: number;
  bossStrafeDir: -1 | 1;
  alive: boolean;
  koTimer: number;
}

export interface ProjectileEntity {
  id: number;
  kind: ProjectileKind;
  x: number;
  prevX: number;
  y: number;
  z: number;
  prevZ: number;
  vx: number;
  vz: number;
  damage: number;
  isCrit: boolean;
  pierceLeft: number;
  hitEnemyIds: number[];
  age: number;
  maxAge: number;
}

export interface EnemyHazardEntity {
  id: number;
  lane: LaneIndex;
  x: number;
  z: number;
  prevZ: number;
  speed: number;
  radius: number;
  damage: number;
  kind: 'boulder' | 'shockwave';
  age: number;
}

export interface XpOrbEntity {
  id: number;
  x: number;
  prevX: number;
  y: number;
  z: number;
  prevZ: number;
  value: number;
  age: number;
}

export interface FxPulseEvent {
  id: number;
  kind: 'hit' | 'crit' | 'lightning' | 'kill' | 'gate_good' | 'gate_risk' | 'levelup' | 'hurt' | 'boss_slam';
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  label?: string;
}

export interface UpgradeCard {
  id: string;
  title: string;
  subtitle: string;
  statDelta: string;
  rarity: UpgradeRarity;
  iconKey:
    | 'arrow'
    | 'sword'
    | 'speed'
    | 'power'
    | 'pierce'
    | 'crit'
    | 'lightning'
    | 'frost'
    | 'heart'
    | 'vamp';
  apply: (stats: PlayerCombatStats) => void;
}

export interface UpgradeChoiceSnapshot {
  id: string;
  title: string;
  subtitle: string;
  statDelta: string;
  rarity: UpgradeRarity;
  iconKey: UpgradeCard['iconKey'];
}

export interface GateBannerToast {
  id: number;
  text: string;
  tone: 'good' | 'epic' | 'risk' | 'boss';
  timer: number;
}

export interface HeroEntity {
  lane: LaneIndex;
  x: number;
  prevX: number;
  tiltRoll: number;
  runPhase: number;
  bowRecoil: number;
  hurtFlashTimer: number;
  invulnTimer: number;
  alive: boolean;
}

export interface ArrowSwordWorld {
  mode: ArrowSwordMode;
  outcome: ArrowSwordOutcome;
  outcomeReason: string;
  elapsedSeconds: number;
  distance: number;
  targetDistance: number | null; // endless 为 null
  forwardSpeed: number;
  waveIndex: number;
  score: number;
  kills: number;
  bossesDefeated: number;
  level: number;
  xp: number;
  xpToNext: number;
  pendingLevelUps: number;
  pendingChoices: UpgradeChoiceSnapshot[];
  chosenUpgradeHistory: string[];
  hero: HeroEntity;
  stats: PlayerCombatStats;
  gates: AttributeGateEntity[];
  enemies: EnemyEntity[];
  projectiles: ProjectileEntity[];
  hazards: EnemyHazardEntity[];
  xpOrbs: XpOrbEntity[];
  fx: FxPulseEvent[];
  activeBossId: number | null;
  toast: GateBannerToast | null;
  cameraShake: number;
  /** 仅用于触发 HUD 更新检测的版本号 */
  hudVersion: number;
}

/** 物理与三车道几何常量 */
export const LANE_WIDTH = 2.65;
export const LANE_INDICES: readonly LaneIndex[] = [-1, 0, 1];
export const SPAWN_Z = -62;
export const DESPAWN_Z = 8;
export const PLAYER_Z = 0;
export const GATE_TRIGGER_HALF_Z = 1.15;
export const HERO_HIT_RADIUS = 0.72;
export const ARROW_SPEED = 46;
export const SWORD_SPEED = 38;
export const FIXED_DT = 1 / 60;

export function laneToX(lane: LaneIndex): number {
  return lane * LANE_WIDTH;
}
