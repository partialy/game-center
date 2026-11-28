import type { SoundEventKind } from '../../platform/games/contracts';

export type FruitKind =
  | 'apple'
  | 'banana'
  | 'strawberry'
  | 'watermelon'
  | 'grape'
  | 'orange'
  | 'peach'
  | 'pineapple'
  | 'cherry'
  | 'lemon'
  | 'kiwi'
  | 'blueberry'
  | 'pear'
  | 'mango'
  | 'avocado'
  | 'coconut';

export type SheepMatchLevel = 1 | 2;
export type SheepMatchToolKind = 'remove' | 'undo' | 'shuffle';

export interface SheepMatchRules {
  startingLevel: SheepMatchLevel;
  mapCode: string;
  enableLevel1: boolean;
}

export interface SheepTile {
  id: number;
  fruit: FruitKind;
  /** 逻辑棋盘坐标（以“卡牌格”为单位，支持 0.5 错层） */
  gx: number;
  gy: number;
  /** 层高（越大越靠上） */
  layer: number;
  /** 所在区域：主棋盘 | 左侧盲盒叠牌 | 右侧盲盒叠牌 | 顶部临时移出区 */
  zone: 'board' | 'leftStack' | 'rightStack' | 'holding';
  /** 叠牌堆内的顺序索引（越大越靠前可点）；holding 区为 0..2 */
  stackIndex: number;
  /** 原始坐标备份（用于撤回还原） */
  originGx: number;
  originGy: number;
  originLayer: number;
  originZone: 'board' | 'leftStack' | 'rightStack' | 'holding';
  originStackIndex: number;
  /** 运行时派生：是否被上层或前层遮挡 */
  covered: boolean;
  /** 渲染用坐标（逻辑像素空间，含动画插值） */
  renderX: number;
  renderY: number;
  scale: number;
  alpha: number;
}

export interface TraySlotTile {
  tileId: number;
  fruit: FruitKind;
  originGx: number;
  originGy: number;
  originLayer: number;
  originZone: 'board' | 'leftStack' | 'rightStack' | 'holding';
  originStackIndex: number;
  /** 飞行动画进度 0..1 */
  animProgress: number;
  startX: number;
  startY: number;
  renderX: number;
  renderY: number;
  /** 标记是否已参与三消并等待爆裂 */
  matching: boolean;
  matchTimer: number;
}

export interface MatchParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface UndoMoveRecord {
  tileId: number;
}

export type SheepMatchRoundOutcome = 'playing' | 'level1_cleared' | 'victory' | 'failed';

export interface SheepMatchWorld {
  level: SheepMatchLevel;
  outcome: SheepMatchRoundOutcome;
  level1BannerTimer: number;
  seed: number;
  mapCode: string;
  totalTilesInLevel: number;
  clearedCount: number;
  matchesCount: number;
  elapsedSeconds: number;
  tiles: SheepTile[];
  tray: TraySlotTile[];
  toolUses: Record<SheepMatchToolKind, number>;
  undoHistory: UndoMoveRecord[];
  particles: MatchParticle[];
  hoverTileId: number | null;
  aiAutoPlay: boolean;
  aiMovesCount: number;
  aiTargetTileId: number | null;
  /** 场上卡牌拓扑或位置发生变动时自增，供渲染器缓存绘制排序避免每帧 O(N log N) 拷贝排序 */
  layoutRevision: number;
  shakeTimer: number;
  shuffleAnimTimer: number;
  /** 逻辑画布坐标参数（供渲染器与点击命中检测共用） */
  layout: {
    boardCenterX: number;
    boardOriginY: number;
    tileW: number;
    tileH: number;
    trayY: number;
    holdingY: number;
  };
  pendingSounds: SoundEventKind[];
}
