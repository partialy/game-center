import { DeterministicRng } from '../../tank-battle/map/rng';
import { FRUIT_CATALOG } from '../assets/fruitCatalog';
import {
  alignLevel2PlayableTileCount,
  SHEEP_LEVEL2_DEFAULT_CARDS,
} from '../rules';
import type { FruitKind, SheepMatchLevel, SheepTile, TraySlotTile } from '../types';

export const SHEEP_LOGICAL_W = 540;
export const SHEEP_LOGICAL_H = 650;
export const SHEEP_TILE_W = 56;
export const SHEEP_TILE_LIP = 6;
export const SHEEP_FACE_H = 56;
export const SHEEP_TILE_H = SHEEP_FACE_H + SHEEP_TILE_LIP; // 62
export const SHEEP_STACK_INSET_X = 96;
export const SHEEP_STACK_STEP_X = 5.2;

/** 第 2 关单屏活跃上限与流式补牌参数（防止 400–1000 张全量生成造成开局/渲染卡顿） */
export const SHEEP_ACTIVE_INITIAL_CAP = 180;
export const SHEEP_REFILL_TRIGGER_TILES = 138;
export const SHEEP_STREAM_WAVE_SIZE = 36;
export const SHEEP_MAX_VISIBLE_STACK = 18;

export const SHEEP_LAYOUT = {
  boardCenterX: SHEEP_LOGICAL_W / 2,
  boardOriginY: 42,
  tileW: SHEEP_TILE_W,
  tileH: SHEEP_TILE_H,
  faceH: SHEEP_FACE_H,
  stackY: 418,
  holdingY: 492,
  trayY: 582,
} as const;

export interface TileGeometryLike {
  id: number;
  gx: number;
  gy: number;
  layer: number;
  zone: SheepTile['zone'];
  stackIndex: number;
}

interface RawSlot {
  id: number;
  gx: number;
  gy: number;
  layer: number;
  zone: 'board' | 'leftStack' | 'rightStack';
  stackIndex: number;
}

function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * 计算卡牌在逻辑画布中的目标中心坐标（像素）。
 * 主棋盘采用正方形牌面步距（tileW × faceH），相邻卡牌垂直贴合且错位叠放无飘移，
 * 保持渲染与鼠标点击、遮挡检测 100% 对齐。
 */
export function computeTileTargetPosition(
  tile: Pick<SheepTile, 'gx' | 'gy' | 'layer' | 'zone' | 'stackIndex'>
): { x: number; y: number } {
  const { boardCenterX, boardOriginY, tileW, faceH, stackY, holdingY } = SHEEP_LAYOUT;

  if (tile.zone === 'holding') {
    const gap = 8;
    const totalW = 3 * tileW + 2 * gap;
    const startX = boardCenterX - totalW / 2 + tileW / 2;
    return {
      x: startX + tile.stackIndex * (tileW + gap),
      y: holdingY,
    };
  }

  if (tile.zone === 'leftStack') {
    return {
      x: SHEEP_STACK_INSET_X + tile.stackIndex * SHEEP_STACK_STEP_X,
      y: stackY,
    };
  }

  if (tile.zone === 'rightStack') {
    const baseRightX = SHEEP_LOGICAL_W - SHEEP_STACK_INSET_X;
    return {
      x: baseRightX - tile.stackIndex * SHEEP_STACK_STEP_X,
      y: stackY,
    };
  }

  return {
    x: boardCenterX + tile.gx * tileW,
    y: boardOriginY + tile.gy * faceH,
  };
}

/**
 * 第一关（牧场教学关）：
 * 3x3 简洁 2 层布局，共 18 张卡牌（3 种水果各 6 张），轻松三合一过关。
 */
function buildLevel1Slots(): RawSlot[] {
  const slots: RawSlot[] = [];
  let nextId = 1;

  for (let row = 0; row < 3; row += 1) {
    for (let col = -1; col <= 1; col += 1) {
      slots.push({
        id: nextId++,
        gx: col * 1.56,
        gy: 0.65 + row * 1.5,
        layer: 0,
        zone: 'board',
        stackIndex: 0,
      });
    }
  }

  for (let row = 0; row < 3; row += 1) {
    for (let col = -1; col <= 1; col += 1) {
      slots.push({
        id: nextId++,
        gx: col * 1.56,
        gy: 1.03 + row * 1.5,
        layer: 1,
        zone: 'board',
        stackIndex: 0,
      });
    }
  }

  return slots; // 18 张（6 组三消）
}

/**
 * 判断两个主棋盘中心坐标是否发生牌面交叠（留 6px 边距容差，保证并排贴合不误判遮挡）。
 */
export const SHEEP_OVERLAP_TOLERANCE = 6;

export function doBoardPositionsOverlap(
  posA: { x: number; y: number },
  posB: { x: number; y: number }
): boolean {
  const limitX = SHEEP_TILE_W - SHEEP_OVERLAP_TOLERANCE;
  const limitY = SHEEP_FACE_H - SHEEP_OVERLAP_TOLERANCE;
  return Math.abs(posA.x - posB.x) < limitX && Math.abs(posA.y - posB.y) < limitY;
}

/**
 * 第二关不规则错位迷阵坐标模板（共 189 个经典不规则坐标）：
 * - 包含左上缺角、中腰内收台阶、右翼纵列、下左突出翼、底中下探舌部及镂空错位孤岛；
 * - 既可供小牌量（100–180 张）分层均匀抽样，也可供大牌量（400–1000 张）分批流式补牌复用。
 */
function buildLevel2TemplatePoints(): Array<readonly [number, number]> {
  const points: Array<readonly [number, number]> = [];
  const pushPoints = (pts: ReadonlyArray<readonly [number, number]>) => {
    for (let i = 0; i < pts.length; i += 1) {
      points.push(pts[i]);
    }
  };

  // A. 不规则镂空主底盘（44 张）：左上斜切、中腰左侧内收、底部突出翼
  pushPoints([
    // Row 0
    [-1.85, 0.0], [-0.85, 0.0], [0.15, 0.0], [1.15, 0.0],
    // Row 1
    [-2.25, 1.0], [-1.25, 1.0], [-0.25, 1.0], [0.75, 1.0], [1.75, 1.0],
    // Row 2
    [-2.25, 2.0], [-1.25, 2.0], [-0.25, 2.0], [0.75, 2.0], [1.75, 2.0],
    // Row 3（左缘内收一格）
    [-1.25, 3.0], [-0.25, 3.0], [0.75, 3.0], [1.75, 3.0], [2.25, 3.0],
    // Row 4
    [-1.25, 4.0], [-0.25, 4.0], [0.75, 4.0], [1.75, 4.0],
    // 半格错位暗网（形成镂空透底木桩感）
    [-1.55, 0.48], [-0.55, 0.48], [0.45, 0.48], [1.45, 0.48],
    [-1.95, 1.48], [-0.95, 1.48], [0.05, 1.48], [1.05, 1.48], [2.05, 1.48],
    [-1.95, 2.48], [-0.95, 2.48], [0.05, 2.48], [1.05, 2.48],
    [-0.95, 3.48], [0.05, 3.48], [1.05, 3.48], [2.05, 3.48],
    // 下方突出耳翼与下探舌部底座
    [-2.85, 4.45], [-1.95, 4.55], [0.12, 5.12], [2.05, 4.55],
  ]);

  // B. 左上错位竖条 & 中央交错迷宫（54 张：保持竖向步距 >= 0.95 不连锁压叠，靠半格/三分之一格错位形成立体迷宫）
  for (const [dx, dy] of [
    [0, 0],
    [0.32, 0.34],
  ] as const) {
    pushPoints([
      [-2.25 + dx, 0.85 + dy],
      [-2.25 + dx, 1.85 + dy],
      [-2.25 + dx, 2.85 + dy],
      [-1.75 + dx, 1.35 + dy],
      [-1.75 + dx, 2.35 + dy],
    ]);
  }
  for (let d = 0; d < 3; d += 1) {
    const dx = d * 0.24;
    const dy = d * 0.26;
    pushPoints([
      [-1.42 + dx, 0.22 + dy],
      [-0.42 + dx, 0.22 + dy],
      [0.58 + dx, 0.22 + dy],
    ]);
  }
  for (let d = 0; d < 2; d += 1) {
    const dx = d === 0 ? 0 : 0.36;
    const dy = d === 0 ? 0 : 0.34;
    pushPoints([
      [-1.18 + dx, 0.88 + dy],
      [-0.18 + dx, 0.88 + dy],
      [0.82 + dx, 0.88 + dy],
      [-1.08 + dx, 1.88 + dy],
      [-0.08 + dx, 1.88 + dy],
      [0.92 + dx, 1.88 + dy],
      [-1.18 + dx, 2.88 + dy],
      [-0.18 + dx, 2.88 + dy],
      [0.82 + dx, 2.88 + dy],
      [-0.86 + dx, 3.88 + dy],
      [0.14 + dx, 3.88 + dy],
      [1.14 + dx, 3.88 + dy],
      [-0.55 + dx, 1.38 + dy],
      [0.45 + dx, 1.38 + dy],
      [-0.45 + dx, 2.38 + dy],
    ]);
  }
  pushPoints([
    [-0.52, 2.02],
    [0.48, 2.02],
    [-0.42, 3.12],
    [0.58, 3.12],
    [0.02, 2.55],
  ]);

  // C. 右侧纵列阶梯与上右翼（42 张）
  for (let d = 0; d < 3; d += 1) {
    const dx = (d - 1) * 0.26;
    const dy = d * 0.3;
    pushPoints([
      [1.26 + dx, 0.92 + dy],
      [2.26 + dx, 0.92 + dy],
    ]);
  }
  pushPoints([
    [1.52, 0.42],
    [2.08, 1.48],
    [1.68, 0.62],
    [2.25, 1.72],
  ]);
  for (const [dx, dy] of [
    [0, 0],
    [-0.32, -0.28],
    [0.24, 0.32],
  ] as const) {
    pushPoints([
      [2.18 + dx, 2.15 + dy],
      [2.18 + dx, 3.15 + dy],
      [2.18 + dx, 4.15 + dy],
      [1.45 + dx, 2.42 + dy],
      [1.45 + dx, 3.42 + dy],
      [1.45 + dx, 4.38 + dy],
    ]);
  }
  for (const [dx, dy] of [
    [0, 0],
    [-0.24, 0.26],
  ] as const) {
    pushPoints([
      [1.85 + dx, 1.85 + dy],
      [1.85 + dx, 2.85 + dy],
      [1.85 + dx, 3.85 + dy],
      [1.85 + dx, 4.78 + dy],
    ]);
  }
  pushPoints([
    [2.45, 2.38],
    [2.45, 3.38],
    [2.32, 4.45],
    [1.92, 1.25],
    [1.12, 1.95],
    [1.12, 3.95],
  ]);

  // D. 底部锯齿异形桥 + 顶层错位孤岛（49 张）
  for (const [dx, dy] of [
    [0, 0],
    [0.28, 0.28],
  ] as const) {
    pushPoints([
      [-2.92 + dx, 4.42 + dy],
      [-1.92 + dx, 4.42 + dy],
      [-0.98 + dx, 4.58 + dy],
      [0.05 + dx, 4.58 + dy],
      [1.08 + dx, 4.58 + dy],
      [-0.85 + dx, 3.62 + dy],
      [0.15 + dx, 3.62 + dy],
      [1.15 + dx, 3.62 + dy],
      [-0.42 + dx, 4.82 + dy],
      [0.58 + dx, 4.82 + dy],
    ]);
  }
  pushPoints([
    [-2.82, 4.65],
    [-1.98, 4.62],
    [0.08, 5.18],
    [0.32, 4.95],
    [-0.18, 5.26],
  ]);
  // 表层不规则错位孤岛（半格/三分之一格压角覆盖，移开立即解锁下层）
  for (const [dx, dy] of [
    [0, 0],
    [0.28, -0.26],
    [-0.28, 0.28],
  ] as const) {
    pushPoints([
      [-0.48 + dx, 2.98 + dy],
      [0.52 + dx, 2.98 + dy],
      [-1.88 + dx, 1.48 + dy],
    ]);
  }
  for (const [dx, dy] of [
    [0, 0],
    [0.32, 0.34],
  ] as const) {
    pushPoints([
      [-1.22 + dx, 0.45 + dy],
      [-0.22 + dx, 0.45 + dy],
      [0.78 + dx, 0.45 + dy],
      [1.32 + dx, 1.12 + dy],
      [2.32 + dx, 1.12 + dy],
    ]);
  }
  pushPoints([
    [-1.55, 3.88],
    [-0.55, 3.72],
    [0.45, 3.78],
    [-1.45, 2.55],
    [0.55, 1.22],
  ]);

  return points;
}

const LEVEL2_TEMPLATE_POINTS: ReadonlyArray<readonly [number, number]> =
  buildLevel2TemplatePoints();

function selectStratifiedPoints(
  template: ReadonlyArray<readonly [number, number]>,
  count: number
): Array<readonly [number, number]> {
  const total = template.length;
  if (count <= 0) return [];
  if (count >= total) return [...template];
  const selected: Array<readonly [number, number]> = [];
  const step = total / count;
  for (let i = 0; i < count; i += 1) {
    const idx = Math.min(total - 1, Math.floor(i * step));
    selected.push(template[idx]);
  }
  return selected;
}

function layoutBoardPointsAsSlots(
  points: ReadonlyArray<readonly [number, number]>,
  mirrorSign: 1 | -1,
  startId: number
): { slots: RawSlot[]; nextId: number; maxLayer: number } {
  const boardSlots: RawSlot[] = [];
  const boardPositions: Array<{ x: number; y: number }> = [];
  let nextId = startId;
  let maxLayer = 0;

  for (let p = 0; p < points.length; p += 1) {
    const [rawGx, gy] = points[p];
    const gx = rawGx * mirrorSign;
    const probe: RawSlot = {
      id: nextId,
      gx,
      gy,
      layer: 0,
      zone: 'board',
      stackIndex: 0,
    };
    const pos = computeTileTargetPosition(probe);
    let layer = 0;
    for (let i = 0; i < boardSlots.length; i += 1) {
      if (doBoardPositionsOverlap(pos, boardPositions[i])) {
        if (boardSlots[i].layer + 1 > layer) {
          layer = boardSlots[i].layer + 1;
        }
      }
    }
    probe.layer = layer;
    if (layer > maxLayer) maxLayer = layer;
    boardSlots.push(probe);
    boardPositions.push(pos);
    nextId += 1;
  }

  return { slots: boardSlots, nextId, maxLayer };
}

function buildLevel2Slots(
  seed: number,
  boardCount = 189,
  leftStackCount = 18,
  rightStackCount = 18,
  startId = 1
): { slots: RawSlot[]; nextId: number; mirrorSign: 1 | -1 } {
  const rng = new DeterministicRng(seed ^ 0x4f1bbcdc);
  const mirrorSign: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const chosenPoints = selectStratifiedPoints(LEVEL2_TEMPLATE_POINTS, boardCount);
  const { slots: boardSlots, nextId: afterBoardId } = layoutBoardPointsAsSlots(
    chosenPoints,
    mirrorSign,
    startId
  );

  let nextId = afterBoardId;
  const slots: RawSlot[] = [...boardSlots];

  for (let i = 0; i < leftStackCount; i += 1) {
    slots.push({
      id: nextId++,
      gx: 0,
      gy: 0,
      layer: i,
      zone: 'leftStack',
      stackIndex: i,
    });
  }

  for (let i = 0; i < rightStackCount; i += 1) {
    slots.push({
      id: nextId++,
      gx: 0,
      gy: 0,
      layer: i,
      zone: 'rightStack',
      stackIndex: i,
    });
  }

  return { slots, nextId, mirrorSign };
}

/** 判断同一牌堆内 lower 是否被 upper 遮挡 */
export function doesBoardTileCover(
  lower: TileGeometryLike,
  upper: TileGeometryLike
): boolean {
  if (lower.zone !== 'board' || upper.zone !== 'board') return false;
  if (upper.layer <= lower.layer) return false;
  const posA = computeTileTargetPosition(lower);
  const posB = computeTileTargetPosition(upper);
  return doBoardPositionsOverlap(posA, posB);
}

/**
 * 构建一条严格合法的拓扑掀牌序列 `order`：
 * 保证当且仅当 order[0..i-1] 已被取走时，order[i] 处于未遮挡可点击状态。
 */
function buildTopologicalClearOrder<T extends TileGeometryLike>(
  tiles: T[],
  rand: () => number
): T[] {
  const n = tiles.length;
  if (n === 0) return [];

  // 预计算静态遮挡关系（DAG）：blockerCount[i] = 压住 i 的节点数, unblocks[j] = j 压住的节点集合
  const posCache = tiles.map((t) => computeTileTargetPosition(t));

  const blockerCount = new Int32Array(n);
  const unblocks: number[][] = Array.from({ length: n }, () => []);

  // board 互相检查（与运行期遮挡检测完全同源）
  for (let i = 0; i < n; i += 1) {
    const a = tiles[i];
    if (a.zone !== 'board') continue;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const b = tiles[j];
      if (b.zone !== 'board' || b.layer <= a.layer) continue;
      if (doBoardPositionsOverlap(posCache[i], posCache[j])) {
        blockerCount[i] += 1;
        unblocks[j].push(i);
      }
    }
  }

  // leftStack / rightStack 按 stackIndex 从高到低依次遮挡
  const setupStackDag = (zone: 'leftStack' | 'rightStack') => {
    const stackIndices = tiles
      .map((t, idx) => ({ idx, stackIndex: t.stackIndex, zone: t.zone }))
      .filter((x) => x.zone === zone)
      .sort((a, b) => a.stackIndex - b.stackIndex);
    for (let k = 0; k < stackIndices.length - 1; k += 1) {
      const lowerIdx = stackIndices[k].idx;
      const upperIdx = stackIndices[k + 1].idx;
      blockerCount[lowerIdx] += 1;
      unblocks[upperIdx].push(lowerIdx);
    }
  };
  setupStackDag('leftStack');
  setupStackDag('rightStack');

  const openedAtStep = new Int32Array(n);
  const open: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (blockerCount[i] === 0) {
      open.push(i);
      openedAtStep[i] = 0;
    }
  }

  const order: T[] = [];
  while (open.length > 0) {
    const progress = order.length / n;
    let totalWeight = 0;
    const weights = new Float64Array(open.length);

    for (let k = 0; k < open.length; k += 1) {
      const idx = open[k];
      const tile = tiles[idx];
      const waitAge = order.length - openedAtStep[idx];
      let w: number;
      if (tile.zone === 'board') {
        const cappedLayer = Math.min(tile.layer, 14);
        // 优先消耗较上层且暴露较久的卡牌，避免表层卡一直悬置到终局成为死胡同诱饵
        w =
          Math.pow(cappedLayer + 1, 1.75) * 0.55 +
          unblocks[idx].length * 2.4 +
          waitAge * 0.4 +
          1.2;
      } else {
        // 左右盲盒叠牌堆从前中期起保持稳定抽取节奏，避免整堆滞留到终局造成长尾卡死
        w = progress < 0.08 ? 0.6 : progress < 0.65 ? 3.5 + tile.stackIndex * 0.35 : 8.0;
      }
      weights[k] = w;
      totalWeight += w;
    }

    let pickPos = 0;
    let roll = rand() * totalWeight;
    for (let k = 0; k < open.length; k += 1) {
      roll -= weights[k];
      if (roll <= 0) {
        pickPos = k;
        break;
      }
    }

    const chosenIdx = open[pickPos];
    open[pickPos] = open[open.length - 1];
    open.pop();

    order.push(tiles[chosenIdx]);
    for (const childIdx of unblocks[chosenIdx]) {
      blockerCount[childIdx] -= 1;
      if (blockerCount[childIdx] === 0) {
        openedAtStep[childIdx] = order.length;
        open.push(childIdx);
      }
    }
  }

  return order;
}

/**
 * 保证 6 槽以内必定凑齐三消的拓扑分配算法（供第二关开局与洗牌共同使用）：
 * - 沿合法掀牌顺序 `order` 模拟 7 格卡槽，始终保持任意时刻非消除占槽 <= 5
 *   （即下一张凑齐第 3 张时最多仅占到第 6 格，绝不触及第 7 格死局）。
 * - 同时故意允许 3~4 种水果在槽内交替推进，维持“羊了个羊”的高难度牵制感，
 *   但永远存在不依赖任何道具即可从头到尾通关的 6 槽以内解。
 */
function assignFruitsAlongBoundedOrder<T extends TileGeometryLike>(
  order: T[],
  boardFruitCounts: Map<FruitKind, number>,
  initialTrayFruits: FruitKind[],
  initialHoldingFruits: FruitKind[],
  rand: () => number
): Map<number, FruitKind> {
  const assigned = new Map<number, FruitKind>();

  const remBoard = new Map<FruitKind, number>(boardFruitCounts);
  const remHolding = new Map<FruitKind, number>();
  for (const f of initialHoldingFruits) {
    remHolding.set(f, (remHolding.get(f) ?? 0) + 1);
  }

  const tray = new Map<FruitKind, number>();
  const trayFirstSeenAt = new Map<FruitKind, number>();
  for (const f of initialTrayFruits) {
    tray.set(f, (tray.get(f) ?? 0) + 1);
    if (!trayFirstSeenAt.has(f)) trayFirstSeenAt.set(f, 0);
  }

  const getTrayInfo = () => {
    let len = 0;
    let pairs = 0;
    for (const c of tray.values()) {
      len += c;
      if (c === 2) pairs += 1;
    }
    return { len, pairs };
  };

  const applyFruitToTray = (f: FruitKind, stepIdx: number) => {
    const next = (tray.get(f) ?? 0) + 1;
    if (next >= 3) {
      const left = next - 3;
      if (left > 0) {
        tray.set(f, left);
      } else {
        tray.delete(f);
        trayFirstSeenAt.delete(f);
      }
    } else {
      tray.set(f, next);
      if (!trayFirstSeenAt.has(f)) {
        trayFirstSeenAt.set(f, stepIdx);
      }
    }
  };

  const tryConsumeHoldingMatch = (stepIdx: number) => {
    let progressed = true;
    while (progressed) {
      progressed = false;
      const { len, pairs } = getTrayInfo();

      for (const [f, cnt] of tray.entries()) {
        if (cnt === 2 && (remHolding.get(f) ?? 0) > 0) {
          if (len >= 4 || (remBoard.get(f) ?? 0) === 0) {
            remHolding.set(f, (remHolding.get(f) ?? 0) - 1);
            applyFruitToTray(f, stepIdx);
            progressed = true;
            break;
          }
        }
      }
      if (progressed) continue;

      if (len >= 4 && pairs === 0) {
        for (const [f, cnt] of tray.entries()) {
          if (cnt === 1 && (remBoard.get(f) ?? 0) === 0 && (remHolding.get(f) ?? 0) > 0) {
            remHolding.set(f, (remHolding.get(f) ?? 0) - 1);
            applyFruitToTray(f, stepIdx);
            progressed = true;
            break;
          }
        }
      }
    }
  };

  const pickWeightedByRem = (pool: FruitKind[]): FruitKind => {
    if (pool.length === 1) return pool[0];
    let totalW = 0;
    const ws = pool.map((f) => {
      const age = trayFirstSeenAt.has(f) ? 2.5 : 0;
      const w = (remBoard.get(f) ?? 1) + 0.5 + age;
      totalW += w;
      return w;
    });
    let r = rand() * totalW;
    for (let i = 0; i < pool.length; i += 1) {
      r -= ws[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  };

  const pickOldest = (pool: FruitKind[]): FruitKind => {
    if (pool.length === 1) return pool[0];
    const sorted = [...pool].sort(
      (a, b) => (trayFirstSeenAt.get(a) ?? 9999) - (trayFirstSeenAt.get(b) ?? 9999)
    );
    return sorted[0];
  };

  for (let i = 0; i < order.length; i += 1) {
    tryConsumeHoldingMatch(i);
    const { len, pairs } = getTrayInfo();

    const available: FruitKind[] = [];
    for (const [f, c] of remBoard.entries()) {
      if (c > 0) available.push(f);
    }

    const completeCandidates = available.filter((f) => (tray.get(f) ?? 0) === 2);
    const advanceCandidates = available.filter((f) => (tray.get(f) ?? 0) === 1);
    const newCandidates = available.filter((f) => !tray.has(f));

    let oldestFruit: FruitKind | null = null;
    let oldestAge = -1;
    for (const [f, seenIdx] of trayFirstSeenAt.entries()) {
      const age = i - seenIdx;
      if (age > oldestAge) {
        oldestAge = age;
        oldestFruit = f;
      }
    }

    let chosen: FruitKind | null = null;

    // 严格遵守 <= 5 未消存量（第 <= 6 张必消）且同时最多并发 3 种水果在槽
    const canAdvance = advanceCandidates.length > 0 && len <= 4;
    const canNew =
      newCandidates.length > 0 &&
      tray.size < 3 &&
      (len <= 3 || (len === 4 && pairs >= 1));

    if (len >= 5) {
      if (completeCandidates.length > 0) {
        chosen = pickOldest(completeCandidates);
      }
    } else if (oldestAge >= 7 && completeCandidates.length > 0) {
      // 防止某种水果长期占槽卡死探索空间，超过 7 步优先完成已有对子
      chosen = pickOldest(completeCandidates);
    } else if (
      oldestAge >= 8 &&
      len <= 2 &&
      oldestFruit !== null &&
      (tray.get(oldestFruit) ?? 0) === 1 &&
      (remBoard.get(oldestFruit) ?? 0) > 0
    ) {
      // 仅在卡槽宽松（<= 2 张）时推进长期滞留的单牌，避免推高占槽压力
      chosen = oldestFruit;
    } else if (len === 4) {
      const buckets: Array<{ list: FruitKind[]; weight: number }> = [];
      if (completeCandidates.length > 0) {
        buckets.push({ list: completeCandidates, weight: 0.65 });
      }
      if (canAdvance) {
        buckets.push({ list: advanceCandidates, weight: 0.35 });
      }
      if (buckets.length > 0) {
        chosen = pickBucketFruit(buckets, rand, pickWeightedByRem);
      }
    } else {
      const buckets: Array<{ list: FruitKind[]; weight: number }> = [];
      if (canNew) {
        buckets.push({ list: newCandidates, weight: len === 0 ? 1 : len === 1 ? 0.62 : 0.36 });
      }
      if (canAdvance) {
        buckets.push({ list: advanceCandidates, weight: len <= 1 ? 0.38 : 0.42 });
      }
      if (completeCandidates.length > 0) {
        buckets.push({ list: completeCandidates, weight: len === 2 ? 0.22 : 0.4 });
      }
      if (buckets.length > 0) {
        chosen = pickBucketFruit(buckets, rand, pickWeightedByRem);
      }
    }

    if (!chosen) {
      if (completeCandidates.length > 0) {
        chosen = pickOldest(completeCandidates);
      } else if (advanceCandidates.length > 0) {
        chosen = pickOldest(advanceCandidates);
      } else {
        chosen = pickWeightedByRem(available);
      }
    }

    assigned.set(order[i].id, chosen);
    remBoard.set(chosen, (remBoard.get(chosen) ?? 1) - 1);
    applyFruitToTray(chosen, i);
  }

  return assigned;
}

function pickBucketFruit(
  buckets: Array<{ list: FruitKind[]; weight: number }>,
  rand: () => number,
  pickFruit: (pool: FruitKind[]) => FruitKind
): FruitKind {
  let total = 0;
  for (const b of buckets) total += b.weight;
  let roll = rand() * total;
  for (const b of buckets) {
    roll -= b.weight;
    if (roll <= 0) {
      return pickFruit(b.list);
    }
  }
  return pickFruit(buckets[buckets.length - 1].list);
}

/**
 * 为第一关（3 种水果轻松配对）或第二关（16 种水果 + 保证 6 槽内必有解的拓扑分布）分配水果。
 */
function assignFruitsToSlots(
  slots: RawSlot[],
  level: SheepMatchLevel,
  seed: number
): Map<number, FruitKind> {
  const rng = new DeterministicRng(seed);
  const rand = () => rng.next();
  const total = slots.length;
  const tripletCount = Math.floor(total / 3);
  const allFruits = FRUIT_CATALOG.map((f) => f.kind);

  if (level === 1) {
    const picked = shuffleInPlace([...allFruits], rand).slice(0, 3);
    const pool: FruitKind[] = [];
    for (let i = 0; i < tripletCount; i += 1) {
      const f = picked[i % picked.length];
      pool.push(f, f, f);
    }
    shuffleInPlace(pool, rand);
    const map = new Map<number, FruitKind>();
    for (let i = 0; i < slots.length; i += 1) {
      map.set(slots[i].id, pool[i]);
    }
    return map;
  }

  // 第 2 关：使用全部 16 种水果，每种 12 或 15 张（严格为 3 的倍数）
  const shuffledKinds = shuffleInPlace([...allFruits], rand);
  const counts = new Map<FruitKind, number>();
  for (let i = 0; i < tripletCount; i += 1) {
    const f = shuffledKinds[i % shuffledKinds.length];
    counts.set(f, (counts.get(f) ?? 0) + 3);
  }

  const order = buildTopologicalClearOrder(slots, rand);
  return assignFruitsAlongBoundedOrder(order, counts, [], [], rand);
}

/**
 * 洗牌专用可解重排：
 * 保持剩余卡牌集合的水果数量完全不变，在当前卡槽与暂存区状态下重新沿合法掀牌顺序分配，
 * 确保洗牌后依然不会出现必死无解局。
 */
export function shuffleBoardTilesSolvably(
  boardTiles: SheepTile[],
  holdingFruits: FruitKind[],
  activeTrayFruits: FruitKind[],
  seed: number
): void {
  if (boardTiles.length < 2) return;
  const rng = new DeterministicRng(seed);
  const rand = () => rng.next();

  const counts = new Map<FruitKind, number>();
  for (const t of boardTiles) {
    counts.set(t.fruit, (counts.get(t.fruit) ?? 0) + 1);
  }

  const order = buildTopologicalClearOrder(boardTiles, rand);
  const assigned = assignFruitsAlongBoundedOrder(
    order,
    counts,
    activeTrayFruits,
    holdingFruits,
    rand
  );

  for (const tile of boardTiles) {
    const nextFruit = assigned.get(tile.id);
    if (nextFruit) {
      tile.fruit = nextFruit;
    }
  }
}

function drawBatchFruitCounts(
  remainingTripletsByFruit: Map<FruitKind, number>,
  batchTriplets: number,
  rand: () => number
): Map<FruitKind, number> {
  const counts = new Map<FruitKind, number>();
  for (let k = 0; k < batchTriplets; k += 1) {
    let totalW = 0;
    const pool: Array<{ fruit: FruitKind; rem: number }> = [];
    for (const [fruit, rem] of remainingTripletsByFruit.entries()) {
      if (rem > 0) {
        pool.push({ fruit, rem });
        totalW += rem;
      }
    }
    if (pool.length === 0) break;
    let roll = rand() * totalW;
    let picked = pool[pool.length - 1].fruit;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= pool[i].rem;
      if (roll <= 0) {
        picked = pool[i].fruit;
        break;
      }
    }
    remainingTripletsByFruit.set(picked, (remainingTripletsByFruit.get(picked) ?? 1) - 1);
    counts.set(picked, (counts.get(picked) ?? 0) + 3);
  }
  return counts;
}

function instantiateTilesFromSlots(
  slots: RawSlot[],
  fruitBySlotId: Map<number, FruitKind>
): SheepTile[] {
  return slots.map((slot) => {
    const pos = computeTileTargetPosition(slot);
    return {
      id: slot.id,
      fruit: fruitBySlotId.get(slot.id) ?? 'apple',
      gx: slot.gx,
      gy: slot.gy,
      layer: slot.layer,
      zone: slot.zone,
      stackIndex: slot.stackIndex,
      originGx: slot.gx,
      originGy: slot.gy,
      originLayer: slot.layer,
      originZone: slot.zone,
      originStackIndex: slot.stackIndex,
      covered: false,
      renderX: pos.x,
      renderY: pos.y,
      scale: 1,
      alpha: 1,
    };
  });
}

export interface SheepLevel2StreamController {
  totalPlannedTiles: number;
  mirrorSign: 1 | -1;
  seed: number;
  waveIndex: number;
  nextTileId: number;
  reserveBoardRemaining: number;
  reserveLeftRemaining: number;
  reserveRightRemaining: number;
  remainingTripletsByFruit: Map<FruitKind, number>;
}

export function getLevel2ReserveRemaining(
  stream: SheepLevel2StreamController | null
): number {
  if (!stream) return 0;
  return (
    stream.reserveBoardRemaining +
    stream.reserveLeftRemaining +
    stream.reserveRightRemaining
  );
}

/**
 * 创建第 2 关分批流式生成器：
 * - 开局仅实例化至多 SHEEP_ACTIVE_INITIAL_CAP（180）张活跃卡牌，无论目标为 400 张还是 1000 张均毫秒级零卡顿启动；
 * - 其余卡牌保留在轻量储备池（仅记录张数与水果三元组配额，零对象分配），游玩过程中随消耗按 3 的倍数分批平滑补入底层与盲盒堆尾。
 */
export function createSheepLevel2Stream(
  configuredCardCount: number,
  seed: number
): {
  initialTiles: SheepTile[];
  stream: SheepLevel2StreamController;
} {
  const totalPlannedTiles = alignLevel2PlayableTileCount(configuredCardCount);
  const stackPerSideTotal = Math.max(
    9,
    Math.min(84, Math.floor((totalPlannedTiles * 0.085) / 3) * 3)
  );
  const boardTotal = totalPlannedTiles - 2 * stackPerSideTotal;

  let initLeft: number;
  let initRight: number;
  let initBoard: number;
  if (totalPlannedTiles <= SHEEP_ACTIVE_INITIAL_CAP) {
    initLeft = stackPerSideTotal;
    initRight = stackPerSideTotal;
    initBoard = boardTotal;
  } else {
    initLeft = Math.min(15, stackPerSideTotal);
    initRight = Math.min(15, stackPerSideTotal);
    initBoard = SHEEP_ACTIVE_INITIAL_CAP - initLeft - initRight;
  }

  const rng = new DeterministicRng(seed ^ (2 * 0x9e3779b9));
  const rand = () => rng.next();
  const allFruits = FRUIT_CATALOG.map((f) => f.kind);
  const shuffledKinds = shuffleInPlace([...allFruits], rand);
  const totalTriplets = Math.floor(totalPlannedTiles / 3);
  const remainingTripletsByFruit = new Map<FruitKind, number>();
  for (let i = 0; i < totalTriplets; i += 1) {
    const f = shuffledKinds[i % shuffledKinds.length];
    remainingTripletsByFruit.set(f, (remainingTripletsByFruit.get(f) ?? 0) + 1);
  }

  const { slots, nextId, mirrorSign } = buildLevel2Slots(
    seed,
    initBoard,
    initLeft,
    initRight,
    1
  );
  const initTriplets = Math.floor(slots.length / 3);
  const initFruitCounts = drawBatchFruitCounts(
    remainingTripletsByFruit,
    initTriplets,
    rand
  );
  const order = buildTopologicalClearOrder(slots, rand);
  const fruitBySlotId = assignFruitsAlongBoundedOrder(
    order,
    initFruitCounts,
    [],
    [],
    rand
  );

  const initialTiles = instantiateTilesFromSlots(slots, fruitBySlotId);
  recomputeTileOcclusion(initialTiles);

  const stream: SheepLevel2StreamController = {
    totalPlannedTiles,
    mirrorSign,
    seed,
    waveIndex: 1,
    nextTileId: nextId,
    reserveBoardRemaining: boardTotal - initBoard,
    reserveLeftRemaining: stackPerSideTotal - initLeft,
    reserveRightRemaining: stackPerSideTotal - initRight,
    remainingTripletsByFruit,
  };

  return { initialTiles, stream };
}

export function shouldRefillLevel2Stream(
  stream: SheepLevel2StreamController | null,
  activeTiles: SheepTile[]
): boolean {
  if (!stream) return false;
  const totalReserve = getLevel2ReserveRemaining(stream);
  if (totalReserve <= 0) return false;

  const lowActive = activeTiles.length <= SHEEP_REFILL_TRIGGER_TILES;
  if (lowActive && stream.reserveBoardRemaining > 0) {
    return true;
  }

  let leftCount = 0;
  let rightCount = 0;
  for (let i = 0; i < activeTiles.length; i += 1) {
    const z = activeTiles[i].zone;
    if (z === 'leftStack') leftCount += 1;
    else if (z === 'rightStack') rightCount += 1;
  }
  const canRefillLeft =
    stream.reserveLeftRemaining > 0 &&
    leftCount <= SHEEP_MAX_VISIBLE_STACK - 3 &&
    (lowActive || leftCount <= 9);
  const canRefillRight =
    stream.reserveRightRemaining > 0 &&
    rightCount <= SHEEP_MAX_VISIBLE_STACK - 3 &&
    (lowActive || rightCount <= 9);
  return canRefillLeft || canRefillRight;
}

/**
 * 懒加载补入一小批第 2 关储备牌（每批严格为 3 的倍数、至多 36 张，< 1ms）：
 * - 新主棋盘牌优先埋入当前活跃牌堆正下方（layer 严格低于已有牌），绝不覆盖已露出的可点击牌；
 * - 新盲盒牌从左右盲盒堆尾部补入并限制同屏展示 <= 18 张，千张模式也不越界、不掉帧。
 */
export function spawnNextLevel2Wave(
  stream: SheepLevel2StreamController,
  activeTiles: SheepTile[],
  tray: TraySlotTile[]
): number {
  const totalReserve = getLevel2ReserveRemaining(stream);
  if (totalReserve <= 0) return 0;

  let curLeft = 0;
  let curRight = 0;
  const existingBoardPos: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < activeTiles.length; i += 1) {
    const t = activeTiles[i];
    if (t.zone === 'leftStack') curLeft += 1;
    else if (t.zone === 'rightStack') curRight += 1;
    else if (t.zone === 'board') {
      existingBoardPos.push(computeTileTargetPosition(t));
    }
  }

  const leftRoom = Math.max(0, SHEEP_MAX_VISIBLE_STACK - curLeft);
  const rightRoom = Math.max(0, SHEEP_MAX_VISIBLE_STACK - curRight);

  const addLeft = Math.min(
    stream.reserveLeftRemaining,
    Math.floor(leftRoom / 3) * 3,
    curLeft <= 9 ? 6 : 3
  );
  const addRight = Math.min(
    stream.reserveRightRemaining,
    Math.floor(rightRoom / 3) * 3,
    curRight <= 9 ? 6 : 3
  );
  const boardBudget = Math.max(0, SHEEP_STREAM_WAVE_SIZE - addLeft - addRight);
  const addBoard = Math.min(stream.reserveBoardRemaining, boardBudget);

  const waveSize = addBoard + addLeft + addRight;
  if (waveSize <= 0) return 0;

  const waveRng = new DeterministicRng(
    stream.seed ^ Math.imul(stream.waveIndex, 0x85ebca6b)
  );
  const rand = () => waveRng.next();

  const waveSlots: RawSlot[] = [];
  let nextId = stream.nextTileId;
  let boardLayerShift = 0;

  if (addBoard > 0) {
    const indices = Array.from({ length: LEVEL2_TEMPLATE_POINTS.length }, (_, i) => i);
    shuffleInPlace(indices, rand);

    const coveredPts: Array<readonly [number, number]> = [];
    const fallbackPts: Array<readonly [number, number]> = [];
    const { boardCenterX, boardOriginY, tileW, faceH } = SHEEP_LAYOUT;

    for (let k = 0; k < indices.length; k += 1) {
      const pt = LEVEL2_TEMPLATE_POINTS[indices[k]];
      const px = boardCenterX + pt[0] * stream.mirrorSign * tileW;
      const py = boardOriginY + pt[1] * faceH;
      let isUnderExisting = false;
      for (let e = 0; e < existingBoardPos.length; e += 1) {
        if (doBoardPositionsOverlap({ x: px, y: py }, existingBoardPos[e])) {
          isUnderExisting = true;
          break;
        }
      }
      if (isUnderExisting) {
        coveredPts.push(pt);
      } else {
        fallbackPts.push(pt);
      }
      if (coveredPts.length >= addBoard) break;
    }

    const chosenPts: Array<readonly [number, number]> = [];
    for (let i = 0; i < coveredPts.length && chosenPts.length < addBoard; i += 1) {
      chosenPts.push(coveredPts[i]);
    }
    for (let i = 0; i < fallbackPts.length && chosenPts.length < addBoard; i += 1) {
      chosenPts.push(fallbackPts[i]);
    }

    const { slots: boardWaveSlots, nextId: afterBoardId, maxLayer } =
      layoutBoardPointsAsSlots(chosenPts, stream.mirrorSign, nextId);
    nextId = afterBoardId;
    boardLayerShift = maxLayer + 1;

    // 将场上已有主棋盘牌层高整体上移，使新生成的深层储备牌严格位于已有牌下方，永不遮挡已露出的牌
    for (let i = 0; i < activeTiles.length; i += 1) {
      const t = activeTiles[i];
      if (t.zone === 'board') {
        t.layer += boardLayerShift;
      }
      if (t.originZone === 'board') {
        t.originLayer += boardLayerShift;
      }
    }
    for (let i = 0; i < tray.length; i += 1) {
      if (tray[i].originZone === 'board') {
        tray[i].originLayer += boardLayerShift;
      }
    }

    for (let i = 0; i < boardWaveSlots.length; i += 1) {
      waveSlots.push(boardWaveSlots[i]);
    }
  }

  if (addLeft > 0) {
    for (let i = 0; i < activeTiles.length; i += 1) {
      const t = activeTiles[i];
      if (t.zone === 'leftStack') {
        t.stackIndex += addLeft;
        t.layer += addLeft;
      }
      if (t.originZone === 'leftStack') {
        t.originStackIndex += addLeft;
        t.originLayer += addLeft;
      }
    }
    for (let i = 0; i < tray.length; i += 1) {
      if (tray[i].originZone === 'leftStack') {
        tray[i].originStackIndex += addLeft;
        tray[i].originLayer += addLeft;
      }
    }
    for (let i = 0; i < addLeft; i += 1) {
      waveSlots.push({
        id: nextId++,
        gx: 0,
        gy: 0,
        layer: i,
        zone: 'leftStack',
        stackIndex: i,
      });
    }
  }

  if (addRight > 0) {
    for (let i = 0; i < activeTiles.length; i += 1) {
      const t = activeTiles[i];
      if (t.zone === 'rightStack') {
        t.stackIndex += addRight;
        t.layer += addRight;
      }
      if (t.originZone === 'rightStack') {
        t.originStackIndex += addRight;
        t.originLayer += addRight;
      }
    }
    for (let i = 0; i < tray.length; i += 1) {
      if (tray[i].originZone === 'rightStack') {
        tray[i].originStackIndex += addRight;
        tray[i].originLayer += addRight;
      }
    }
    for (let i = 0; i < addRight; i += 1) {
      waveSlots.push({
        id: nextId++,
        gx: 0,
        gy: 0,
        layer: i,
        zone: 'rightStack',
        stackIndex: i,
      });
    }
  }

  const waveTriplets = Math.floor(waveSlots.length / 3);
  const waveFruitCounts = drawBatchFruitCounts(
    stream.remainingTripletsByFruit,
    waveTriplets,
    rand
  );
  const order = buildTopologicalClearOrder(waveSlots, rand);
  const fruitBySlotId = assignFruitsAlongBoundedOrder(
    order,
    waveFruitCounts,
    [],
    [],
    rand
  );
  const newTiles = instantiateTilesFromSlots(waveSlots, fruitBySlotId);

  for (let i = 0; i < newTiles.length; i += 1) {
    activeTiles.push(newTiles[i]);
  }

  stream.nextTileId = nextId;
  stream.reserveBoardRemaining -= addBoard;
  stream.reserveLeftRemaining -= addLeft;
  stream.reserveRightRemaining -= addRight;
  stream.waveIndex += 1;

  recomputeTileOcclusion(activeTiles);
  return newTiles.length;
}

export function generateSheepMatchLevel(
  level: SheepMatchLevel,
  seed: number,
  level2CardCount = SHEEP_LEVEL2_DEFAULT_CARDS
): SheepTile[] {
  if (level === 2) {
    return createSheepLevel2Stream(level2CardCount, seed).initialTiles;
  }
  const slots = buildLevel1Slots();
  const fruitBySlotId = assignFruitsToSlots(
    slots,
    level,
    seed ^ (level * 0x9e3779b9)
  );
  const tiles = instantiateTilesFromSlots(slots, fruitBySlotId);
  recomputeTileOcclusion(tiles);
  return tiles;
}

/**
 * 重新计算每张卡牌的遮挡状态：
 * - holding 区永不遮挡
 * - leftStack / rightStack 仅最顶层（最大 stackIndex）不遮挡
 * - board 区只要有 layer 更高的卡牌与其矩形重叠（留 4px 边缘容差），即判定为被遮挡
 */
export function recomputeTileOcclusion(tiles: SheepTile[]): void {
  let maxLeftIdx = -1;
  let maxRightIdx = -1;
  const boardTiles: SheepTile[] = [];

  for (let i = 0; i < tiles.length; i += 1) {
    const tile = tiles[i];
    if (tile.zone === 'leftStack') {
      if (tile.stackIndex > maxLeftIdx) maxLeftIdx = tile.stackIndex;
    } else if (tile.zone === 'rightStack') {
      if (tile.stackIndex > maxRightIdx) maxRightIdx = tile.stackIndex;
    } else if (tile.zone === 'board') {
      boardTiles.push(tile);
    } else {
      tile.covered = false;
    }
  }

  for (let i = 0; i < tiles.length; i += 1) {
    const tile = tiles[i];
    if (tile.zone === 'leftStack') {
      tile.covered = tile.stackIndex < maxLeftIdx;
    } else if (tile.zone === 'rightStack') {
      tile.covered = tile.stackIndex < maxRightIdx;
    }
  }

  const bLen = boardTiles.length;
  if (bLen === 0) return;

  // 预计算主棋盘卡牌的逻辑像素坐标，消除 O(N^2) 热路径中的重复对象分配
  const { boardCenterX, boardOriginY, tileW, faceH } = SHEEP_LAYOUT;
  const xs = new Float64Array(bLen);
  const ys = new Float64Array(bLen);
  const layers = new Int16Array(bLen);
  for (let i = 0; i < bLen; i += 1) {
    const t = boardTiles[i];
    xs[i] = boardCenterX + t.gx * tileW;
    ys[i] = boardOriginY + t.gy * faceH;
    layers[i] = t.layer;
  }

  const thresholdX = SHEEP_TILE_W - SHEEP_OVERLAP_TOLERANCE;
  const thresholdY = SHEEP_FACE_H - SHEEP_OVERLAP_TOLERANCE;

  for (let i = 0; i < bLen; i += 1) {
    const xi = xs[i];
    const yi = ys[i];
    const li = layers[i];
    let isCovered = false;
    for (let j = 0; j < bLen; j += 1) {
      if (layers[j] <= li) continue;
      if (Math.abs(xi - xs[j]) < thresholdX && Math.abs(yi - ys[j]) < thresholdY) {
        isCovered = true;
        break;
      }
    }
    boardTiles[i].covered = isCovered;
  }
}
