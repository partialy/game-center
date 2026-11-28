import {
  SHEEP_FACE_H,
  SHEEP_LAYOUT,
  SHEEP_OVERLAP_TOLERANCE,
  SHEEP_TILE_W,
} from './levelGenerator';
import type { FruitKind, SheepMatchWorld, SheepTile } from '../types';

export type SheepMatchAiDecision =
  | { kind: 'pick'; tileId: number }
  | { kind: 'tool'; tool: 'remove' | 'shuffle' };

export interface SheepAiPlanOptions {
  /** 单步决策硬时间预算（毫秒），严格防止主线程掉帧卡顿 */
  timeBudgetMs?: number;
  trayCapacity?: number;
}

interface OcclusionGraph {
  /** 每个索引位置当前被多少张上层/前层牌遮挡 */
  blockerCount: Uint16Array;
  /** 移走某张牌后，会减少阻挡计数的下层牌索引列表 */
  childrenOf: number[][];
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * 构建当前牌面的轻量遮挡依赖图（O(N^2) 但无对象分配，225 张牌 < 0.25ms）。
 */
function buildOcclusionGraph(tiles: SheepTile[]): OcclusionGraph {
  const n = tiles.length;
  const blockerCount = new Uint16Array(n);
  const childrenOf: number[][] = Array.from({ length: n }, () => []);

  const boardIndices: number[] = [];
  const leftStack: Array<{ idx: number; stackIndex: number }> = [];
  const rightStack: Array<{ idx: number; stackIndex: number }> = [];

  for (let i = 0; i < n; i += 1) {
    const t = tiles[i];
    if (t.zone === 'board') {
      boardIndices.push(i);
    } else if (t.zone === 'leftStack') {
      leftStack.push({ idx: i, stackIndex: t.stackIndex });
    } else if (t.zone === 'rightStack') {
      rightStack.push({ idx: i, stackIndex: t.stackIndex });
    }
  }

  // 左右盲盒堆：每张牌仅被紧邻其前方的那张牌阻挡
  const linkStack = (stack: Array<{ idx: number; stackIndex: number }>) => {
    if (stack.length <= 1) return;
    stack.sort((a, b) => a.stackIndex - b.stackIndex);
    for (let k = 0; k < stack.length - 1; k += 1) {
      const below = stack[k].idx;
      const above = stack[k + 1].idx;
      blockerCount[below] += 1;
      childrenOf[above].push(below);
    }
  };
  linkStack(leftStack);
  linkStack(rightStack);

  const bLen = boardIndices.length;
  if (bLen > 1) {
    const { boardCenterX, boardOriginY, tileW, faceH } = SHEEP_LAYOUT;
    const xs = new Float64Array(bLen);
    const ys = new Float64Array(bLen);
    const layers = new Int16Array(bLen);
    for (let k = 0; k < bLen; k += 1) {
      const t = tiles[boardIndices[k]];
      xs[k] = boardCenterX + t.gx * tileW;
      ys[k] = boardOriginY + t.gy * faceH;
      layers[k] = t.layer;
    }

    const thresholdX = SHEEP_TILE_W - SHEEP_OVERLAP_TOLERANCE;
    const thresholdY = SHEEP_FACE_H - SHEEP_OVERLAP_TOLERANCE;

    for (let a = 0; a < bLen; a += 1) {
      const xa = xs[a];
      const ya = ys[a];
      const la = layers[a];
      const idxA = boardIndices[a];
      for (let b = 0; b < bLen; b += 1) {
        if (layers[b] <= la) continue;
        if (Math.abs(xa - xs[b]) < thresholdX && Math.abs(ya - ys[b]) < thresholdY) {
          blockerCount[idxA] += 1;
          childrenOf[boardIndices[b]].push(idxA);
        }
      }
    }
  }

  return { blockerCount, childrenOf };
}

/**
 * 咩了个咩 AI 代打决策器（零卡顿时间预算保障）：
 * 1. 若有未遮挡牌可直接凑齐卡槽三消（槽内已有 2 张同款），优先完成三消并挑选解锁收益最高的一张；
 * 2. 若卡槽告急（已占 6 格且无即时三消），优先触发「移出」或「洗牌」保命，绝不盲目塞满第 7 格暴毙；
 * 3. 综合评估直接三连、2 步解锁三消、直接解锁张数、盲盒堆推进度与卡槽拥挤惩罚，在 10ms 预算内输出最优下一步。
 */
export function chooseSheepMatchAiAction(
  world: SheepMatchWorld,
  options?: SheepAiPlanOptions
): SheepMatchAiDecision | null {
  if (world.outcome !== 'playing') return null;

  const trayCapacity = options?.trayCapacity ?? 7;
  const timeBudgetMs = options?.timeBudgetMs ?? 10;
  const deadlineMs = nowMs() + timeBudgetMs;

  const tiles = world.tiles;
  if (tiles.length === 0) return null;

  const activeTray = world.tray.filter((slot) => !slot.matching);
  const activeTrayCount = activeTray.length;
  if (activeTrayCount >= trayCapacity) return null;

  const trayCounts = new Map<FruitKind, number>();
  for (let i = 0; i < activeTray.length; i += 1) {
    const f = activeTray[i].fruit;
    trayCounts.set(f, (trayCounts.get(f) ?? 0) + 1);
  }

  const openIndices: number[] = [];
  const openCounts = new Map<FruitKind, number>();
  const totalBoardFruitCounts = new Map<FruitKind, number>();
  let holdingCount = 0;

  for (let i = 0; i < tiles.length; i += 1) {
    const t = tiles[i];
    totalBoardFruitCounts.set(t.fruit, (totalBoardFruitCounts.get(t.fruit) ?? 0) + 1);
    if (t.zone === 'holding') holdingCount += 1;
    if (!t.covered) {
      openIndices.push(i);
      openCounts.set(t.fruit, (openCounts.get(t.fruit) ?? 0) + 1);
    }
  }

  if (openIndices.length === 0) return null;

  const { blockerCount, childrenOf } = buildOcclusionGraph(tiles);

  const countDirectUnblocks = (idx: number): { count: number; fruits: FruitKind[] } => {
    const children = childrenOf[idx];
    const fruits: FruitKind[] = [];
    for (let k = 0; k < children.length; k += 1) {
      const childIdx = children[k];
      if (blockerCount[childIdx] === 1) {
        fruits.push(tiles[childIdx].fruit);
      }
    }
    return { count: fruits.length, fruits };
  };

  // 1. 即时三消：卡槽已有 2 张同款，直接收走并按解锁收益选最佳同款牌
  let bestTripleId: number | null = null;
  let bestTripleScore = -Infinity;
  for (let k = 0; k < openIndices.length; k += 1) {
    const idx = openIndices[k];
    const tile = tiles[idx];
    if ((trayCounts.get(tile.fruit) ?? 0) !== 2) continue;
    const direct = countDirectUnblocks(idx);
    let score =
      direct.count * 18 +
      childrenOf[idx].length * 3 +
      tile.layer * 1.6 +
      (tile.zone === 'holding' ? 24 : 0) +
      (tile.zone === 'leftStack' || tile.zone === 'rightStack' ? 12 + tile.stackIndex * 0.4 : 0);

    // 若移走此牌还能顺手露出另一张卡槽已有对子或单张的水果，额外加分
    for (let m = 0; m < direct.fruits.length; m += 1) {
      const rf = direct.fruits[m];
      if (rf === tile.fruit) continue;
      const tc = trayCounts.get(rf) ?? 0;
      if (tc === 2) score += 28;
      else if (tc === 1) score += 10;
    }

    if (score > bestTripleScore) {
      bestTripleScore = score;
      bestTripleId = tile.id;
    }
  }
  if (bestTripleId !== null) {
    return { kind: 'pick', tileId: bestTripleId };
  }

  // 2. 濒死急救：卡槽只剩 1 格且没有即时三消，任意选牌都会撑爆第 7 格 -> 优先动用「移出」或「洗牌」
  const canUseRemove = world.toolUses.remove > 0 && activeTrayCount > 0 && holdingCount < 3;
  const canUseShuffle =
    world.toolUses.shuffle > 0 && tiles.length - holdingCount >= 2;

  if (activeTrayCount >= trayCapacity - 1) {
    if (canUseRemove) return { kind: 'tool', tool: 'remove' };
    if (canUseShuffle) return { kind: 'tool', tool: 'shuffle' };
  }

  // 3. 综合启发式 + 轻量 2 步前瞻评分（严格受 timeBudgetMs 限制）
  const freeSlotsAfterPick = trayCapacity - (activeTrayCount + 1);

  interface ScoredCandidate {
    idx: number;
    tile: SheepTile;
    score: number;
    directFruits: FruitKind[];
  }

  const scored: ScoredCandidate[] = [];

  for (let k = 0; k < openIndices.length; k += 1) {
    const idx = openIndices[k];
    const tile = tiles[idx];
    const fruit = tile.fruit;
    const trayCnt = trayCounts.get(fruit) ?? 0;
    const openCnt = openCounts.get(fruit) ?? 0;
    const direct = countDirectUnblocks(idx);

    let score = 0;

    // 检查此步之后是否能立刻在下一步触发三消（2 步完成三消）
    let enablesNextTriple = false;
    if (trayCnt === 1) {
      const remainingOpenSame = openCnt - 1;
      const revealsSame = direct.fruits.includes(fruit);
      if ((remainingOpenSame >= 1 || revealsSame) && freeSlotsAfterPick >= 1) {
        enablesNextTriple = true;
        score += 135;
      } else {
        // 即使不能立刻三消，给已有 1 张凑成对子也有一定价值（前提是剩余空位充裕）
        score += freeSlotsAfterPick >= 2 ? 26 : -18;
      }
    } else {
      // trayCnt === 0
      const remainingOpenSame = openCnt - 1;
      const revealsSameCount = direct.fruits.filter((f) => f === fruit).length;
      if (remainingOpenSame + revealsSameCount >= 2 && freeSlotsAfterPick >= 2) {
        // 场上有 >= 3 张可见同款且空间充足，可直接整组清掉
        score += 95;
      } else if (remainingOpenSame + revealsSameCount === 1 && freeSlotsAfterPick >= 3) {
        score += 22;
      } else {
        // 引入全新孤张：卡槽越挤惩罚越重
        score -= 10 + activeTrayCount * 11;
      }
    }

    // 若此牌直接揭开一张「槽里已有 2 张」的急需牌，且揭开后还放得下，极大加分
    for (let m = 0; m < direct.fruits.length; m += 1) {
      const rf = direct.fruits[m];
      const rtc = trayCounts.get(rf) ?? 0;
      if (rtc === 2 && freeSlotsAfterPick >= 1) {
        enablesNextTriple = true;
        score += 150;
      } else if (rtc === 1 && freeSlotsAfterPick >= 2) {
        // 揭开一张能配对的牌
        const openForRf = openCounts.get(rf) ?? 0;
        if (openForRf >= 1) {
          score += 58;
        } else {
          score += 18;
        }
      } else if (rtc === 0 && (openCounts.get(rf) ?? 0) >= 2 && freeSlotsAfterPick >= 2) {
        // 揭开后凑满场上 3 张同款
        score += 42;
      }
    }

    // 剥离深层与盲盒栈顶的长期结构收益
    score += direct.count * 15;
    score += childrenOf[idx].length * 2.6;
    score += tile.layer * 1.5;

    if (tile.zone === 'leftStack' || tile.zone === 'rightStack') {
      // 适当推进左右盲盒堆，避免后期被深层盲盒拖死
      score += 9 + tile.stackIndex * 0.35;
    } else if (tile.zone === 'holding') {
      // 暂存区的牌已经移出占位，若不能促成三消/配对则尽量别白白拿回卡槽
      if (!enablesNextTriple && trayCnt === 0) {
        score -= 34;
      } else if (enablesNextTriple) {
        score += 20;
      }
    }

    // 场上仅剩少量同款且已露出多张时优先清理尾牌
    if ((totalBoardFruitCounts.get(fruit) ?? 0) + trayCnt === 3 && openCnt + trayCnt >= 3) {
      score += 14;
    }

    scored.push({ idx, tile, score, directFruits: direct.fruits });
  }

  scored.sort((a, b) => b.score - a.score);

  // 4. 在剩余时间预算内，对 Top-8 候选用 2 步前瞻做微调（看选完后的二次局势）
  const topK = Math.min(8, scored.length);
  let bestChoice = scored[0];
  let bestFinalScore = -Infinity;

  for (let i = 0; i < topK; i += 1) {
    const cand = scored[i];
    let bonus = 0;

    if (nowMs() < deadlineMs) {
      const f = cand.tile.fruit;
      const nextTrayCountOfF = (trayCounts.get(f) ?? 0) + 1;
      const nextTrayLen = activeTrayCount + 1;

      // 统计走完此步后，场上还存在多少组“立即可消”或“2 步可消”的组合
      let readyNextTriples = 0;
      let readyOpenTriples = 0;

      // 快速累加新露出牌
      let addedMap: Map<FruitKind, number> | null = null;
      if (cand.directFruits.length > 0) {
        addedMap = new Map<FruitKind, number>();
        for (let m = 0; m < cand.directFruits.length; m += 1) {
          const rf = cand.directFruits[m];
          addedMap.set(rf, (addedMap.get(rf) ?? 0) + 1);
        }
      }

      // 检查卡槽中各水果在下一步的就绪度
      const checkedFruits = new Set<FruitKind>();
      for (const [tf, tc] of trayCounts) {
        checkedFruits.add(tf);
        const effTray = tf === f ? nextTrayCountOfF : tc;
        const effOpen =
          (openCounts.get(tf) ?? 0) - (tf === f ? 1 : 0) + (addedMap?.get(tf) ?? 0);
        if (effTray === 2 && effOpen >= 1 && nextTrayLen <= trayCapacity - 1) {
          readyNextTriples += 1;
        } else if (effTray === 1 && effOpen >= 2 && nextTrayLen <= trayCapacity - 2) {
          readyOpenTriples += 1;
        }
      }
      if (!checkedFruits.has(f)) {
        const effOpen = (openCounts.get(f) ?? 0) - 1 + (addedMap?.get(f) ?? 0);
        if (nextTrayCountOfF === 1 && effOpen >= 2 && nextTrayLen <= trayCapacity - 2) {
          readyOpenTriples += 1;
        }
      }

      bonus = readyNextTriples * 24 + readyOpenTriples * 10;
    }

    const total = cand.score + bonus;
    if (total > bestFinalScore) {
      bestFinalScore = total;
      bestChoice = cand;
    }
  }

  return { kind: 'pick', tileId: bestChoice.tile.id };
}
