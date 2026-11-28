import type { SoundEventKind } from '../../platform/games/contracts';
import type { FruitKind } from '../sheep-match/types';

export type FruitSortVisibilityMode = 'standard' | 'relaxed';

export interface FruitSortRules {
  visibilityMode: FruitSortVisibilityMode;
  /** 开局初始开放的暂存卡槽数量（1..10，默认 2） */
  initialBufferSlots: number;
  /** 本局允许开放的最大暂存卡槽数量（1..10，默认 10） */
  maxBufferSlots: number;
  mapCode: string;
}

export interface FruitSortCard {
  id: number;
  fruit: FruitKind;
  /** 是否可见（false 时显示 ？ 号牌背） */
  revealed: boolean;
  /** 当前逻辑渲染中心坐标（用于平滑飞牌动画） */
  renderX: number;
  renderY: number;
  /** 翻牌高光脉冲 0..1 */
  flipFlash: number;
}

export type FruitSortLocation =
  | { kind: 'column'; index: number }
  | { kind: 'buffer'; index: number };

export interface FruitSortMoveSnapshot {
  columns: Array<Array<{ id: number; fruit: FruitKind; revealed: boolean }>>;
  buffers: Array<{ id: number; fruit: FruitKind; revealed: boolean } | null>;
  movesCount: number;
}

export interface FruitSortParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FruitSortHint {
  from: FruitSortLocation;
  to: FruitSortLocation;
  timer: number;
}

export type FruitSortOutcome = 'playing' | 'victory' | 'failed';

export interface FruitSortWorld {
  outcome: FruitSortOutcome;
  seed: number;
  mapCode: string;
  visibilityMode: FruitSortVisibilityMode;
  /** 开局配置的初始卡槽数（1..10） */
  initialBufferSlots: number;
  /** 本局允许的最大卡槽数（1..10） */
  maxBufferSlots: number;
  /** 本局已额外开放的卡槽数 */
  extraSlotsUnlocked: number;
  /** 10 列，每列最多 10 张（索引 0 为最底部，索引 length-1 为最顶部可拾取牌） */
  columns: FruitSortCard[][];
  /** 底部动态暂存卡槽（长度从 initialBufferSlots 起，最高可扩展至 maxBufferSlots <= 10） */
  buffers: Array<FruitSortCard | null>;
  /** 当前选中的源列或卡槽 */
  selected: FruitSortLocation | null;
  /** 当前悬停的列或卡槽 */
  hoverTarget: FruitSortLocation | null;
  /** 已集齐满 10 张同种水果的列数（目标 9 列） */
  completedColumns: number;
  /** 合法可放置的目标位置（当 selected 非空时用于高亮提示） */
  validDestinations: FruitSortLocation[];
  /** 操作步数 */
  movesCount: number;
  undoCount: number;
  hintCount: number;
  /** AI 代打是否正在接管局面 */
  aiAutoPlay: boolean;
  /** AI 代打已执行的步数 */
  aiMovesCount: number;
  /** 死局提示文案 */
  deadlockNotice: string | null;
  elapsedSeconds: number;
  undoStack: FruitSortMoveSnapshot[];
  hint: FruitSortHint | null;
  particles: FruitSortParticle[];
  shakeTimer: number;
  pendingSounds: SoundEventKind[];
}
