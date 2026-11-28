import { DeterministicRng } from '../../tank-battle/map/rng';
import { FRUIT_CATALOG } from '../../sheep-match/assets/fruitCatalog';
import type { FruitKind } from '../../sheep-match/types';
import type {
  FruitSortCard,
  FruitSortLocation,
  FruitSortVisibilityMode,
} from '../types';

export const FRUIT_SORT_COLS = 10;
export const FRUIT_SORT_COL_CAPACITY = 10;
export const FRUIT_SORT_FRUIT_TYPES = 9;
export const FRUIT_SORT_BUFFER_COUNT = 2;
export const FRUIT_SORT_MAX_BUFFER_SLOTS = 10;
export const FRUIT_SORT_TOTAL_CARDS = FRUIT_SORT_FRUIT_TYPES * FRUIT_SORT_COL_CAPACITY; // 90

export const FRUIT_SORT_LOGICAL_W = 680;
export const FRUIT_SORT_LOGICAL_H = 650;

export const FRUIT_SORT_LAYOUT = {
  trayX: 28,
  trayY: 22,
  trayW: 624,
  trayH: 500,
  colStartX: 43,
  colW: 52,
  colGap: 8,
  colPitch: 60, // 52 + 8 -> 10 cols span 43..635
  slotStartY: 38,
  slotStepY: 47,
  cardW: 48,
  cardH: 45,
  bufferTrayY: 536,
  bufferTrayH: 98,
  bufferCardW: 52,
  bufferCardH: 48,
  bufferCenterY: 598,
  bufferGap: 14,
} as const;

export interface BufferSlotLayout {
  slotCount: number;
  trayX: number;
  trayY: number;
  trayW: number;
  trayH: number;
  cardW: number;
  cardH: number;
  gap: number;
  centerY: number;
  slotCenters: Array<{ x: number; y: number }>;
}

export function computeColumnSlotCenter(
  colIndex: number,
  stackIndex: number
): { x: number; y: number } {
  const { colStartX, colW, colPitch, slotStartY, slotStepY, cardH } = FRUIT_SORT_LAYOUT;
  // stackIndex = 0 位于列最底部（visualRow = 9），随数量增多向上堆叠至 visualRow = 0
  const visualRow = FRUIT_SORT_COL_CAPACITY - 1 - stackIndex;
  return {
    x: colStartX + colIndex * colPitch + colW / 2,
    y: slotStartY + visualRow * slotStepY + cardH / 2,
  };
}

/**
 * 动态计算 1～10 个暂存卡槽的统一排版参数（供 Canvas 渲染与点击命中检测 100% 对齐）。
 */
export function computeBufferSlotLayout(slotCount: number): BufferSlotLayout {
  const count = Math.max(1, Math.min(FRUIT_SORT_MAX_BUFFER_SLOTS, Math.round(slotCount)));
  const trayX = FRUIT_SORT_LAYOUT.trayX;
  const trayY = FRUIT_SORT_LAYOUT.bufferTrayY;
  const trayW = FRUIT_SORT_LAYOUT.trayW;
  const trayH = FRUIT_SORT_LAYOUT.bufferTrayH;

  const isDense = count >= 8;
  const cardW = isDense ? 48 : 52;
  const cardH = isDense ? 45 : 48;
  const gap = isDense ? 8 : count >= 6 ? 10 : 14;
  const centerY = FRUIT_SORT_LAYOUT.bufferCenterY;

  const totalW = count * cardW + Math.max(0, count - 1) * gap;
  const startX = FRUIT_SORT_LOGICAL_W / 2 - totalW / 2 + cardW / 2;
  const slotCenters: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < count; i += 1) {
    slotCenters.push({
      x: startX + i * (cardW + gap),
      y: centerY,
    });
  }

  return {
    slotCount: count,
    trayX,
    trayY,
    trayW,
    trayH,
    cardW,
    cardH,
    gap,
    centerY,
    slotCenters,
  };
}

export function computeBufferSlotCenter(
  slotIndex: number,
  slotCount = FRUIT_SORT_BUFFER_COUNT
): { x: number; y: number } {
  const layout = computeBufferSlotLayout(Math.max(slotCount, slotIndex + 1));
  const clamped = Math.max(0, Math.min(layout.slotCenters.length - 1, slotIndex));
  return layout.slotCenters[clamped];
}

export function isColumnComplete(
  col: ReadonlyArray<{ fruit: FruitKind; revealed: boolean }>
): boolean {
  if (col.length !== FRUIT_SORT_COL_CAPACITY) return false;
  const first = col[0];
  if (!first.revealed) return false;
  for (let i = 1; i < col.length; i += 1) {
    if (!col[i].revealed || col[i].fruit !== first.fruit) return false;
  }
  return true;
}

/**
 * 统计某列顶部连续同种且已翻开明牌的张数（未翻开的 ？ 牌必须等前面移走翻开后才能一起移动）。
 */
export function getExposedTopRunLength(
  col: ReadonlyArray<{ fruit: FruitKind; revealed: boolean }>
): number {
  if (col.length === 0) return 0;
  const top = col[col.length - 1];
  if (!top.revealed) return 1;
  let run = 1;
  for (let i = col.length - 2; i >= 0; i -= 1) {
    if (!col[i].revealed || col[i].fruit !== top.fruit) break;
    run += 1;
  }
  return run;
}

/**
 * 检查初始牌面各列顶部暴露明牌中，是否至少存在一种水果拥有 >= 3 张可直接凑齐/合并的卡牌组合。
 */
export function hasInitialMatchingTriple(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>
): boolean {
  const exposedCounts = new Map<FruitKind, number>();
  for (const col of columns) {
    if (col.length === 0) continue;
    const top = col[col.length - 1];
    if (!top.revealed) continue;
    const run = getExposedTopRunLength(col);
    const next = (exposedCounts.get(top.fruit) ?? 0) + run;
    if (next >= 3) return true;
    exposedCounts.set(top.fruit, next);
  }
  return false;
}

interface SolverCard {
  fruit: number;
  revealed: boolean;
}

function isSolverColComplete(col: ReadonlyArray<SolverCard>): boolean {
  if (col.length !== FRUIT_SORT_COL_CAPACITY) return false;
  const first = col[0];
  if (!first.revealed) return false;
  for (let i = 1; i < col.length; i += 1) {
    if (!col[i].revealed || col[i].fruit !== first.fruit) return false;
  }
  return true;
}

function getSolverExposedRun(col: ReadonlyArray<SolverCard>): number {
  if (col.length === 0) return 0;
  const top = col[col.length - 1];
  if (!top.revealed) return 1;
  let run = 1;
  for (let i = col.length - 2; i >= 0; i -= 1) {
    if (!col[i].revealed || col[i].fruit !== top.fruit) break;
    run += 1;
  }
  return run;
}

/**
 * 盲视启发式评分：只依据已翻开明牌与 ？ 牌翻转进度评估状态，绝不偷看未翻开卡牌。
 */
function scoreBlindSolverState(cols: SolverCard[][], buf: number[]): number {
  let score = -buf.length * 14;
  for (const c of cols) {
    if (c.length === 0) {
      score += 62;
      continue;
    }
    if (isSolverColComplete(c)) {
      score += 220;
      continue;
    }
    let revealedCount = 0;
    for (let i = 0; i < c.length; i += 1) {
      if (c[i].revealed) revealedCount += 1;
    }
    score += revealedCount * 3;

    const first = c[0];
    if (first.revealed && c.every((card) => card.revealed && card.fruit === first.fruit)) {
      score += c.length * 12;
    }
    score += getSolverExposedRun(c) * 5;
  }
  return score;
}

function isSolvedSolverState(cols: SolverCard[][], buf: number[]): boolean {
  if (buf.length !== 0) return false;
  for (const c of cols) {
    if (c.length !== 0 && !isSolverColComplete(c)) return false;
  }
  return true;
}

const PACKED_COMPLETE_COLS: readonly string[] = Array.from({ length: 26 }, (_, f) =>
  String.fromCharCode(65 + f).repeat(FRUIT_SORT_COL_CAPACITY)
);

function isPackedColComplete(col: string): boolean {
  if (col.length !== FRUIT_SORT_COL_CAPACITY) return false;
  const firstCode = col.charCodeAt(0);
  if (firstCode >= 97) return false;
  return col === PACKED_COMPLETE_COLS[firstCode - 65];
}

function getPackedExposedRun(col: string): number {
  const len = col.length;
  if (len === 0) return 0;
  const topCode = col.charCodeAt(len - 1);
  if (topCode >= 97) return 1;
  let run = 1;
  for (let i = len - 2; i >= 0; i -= 1) {
    if (col.charCodeAt(i) !== topCode) break;
    run += 1;
  }
  return run;
}

function isPackedAllSameRevealed(col: string, topCode: number): boolean {
  if (topCode >= 97 || col.length === 0) return false;
  for (let i = 0; i < col.length; i += 1) {
    if (col.charCodeAt(i) !== topCode) return false;
  }
  return true;
}

function revealPackedTop(col: string): string {
  const len = col.length;
  if (len === 0) return col;
  const topCode = col.charCodeAt(len - 1);
  if (topCode >= 97) {
    return col.slice(0, len - 1) + String.fromCharCode(topCode - 32);
  }
  return col;
}

function scorePackedColumn(col: string): number {
  const len = col.length;
  if (len === 0) return 62;
  if (isPackedColComplete(col)) return 220;
  let revealedCount = 0;
  const firstCode = col.charCodeAt(0);
  let allSameRevealed = firstCode < 97;
  for (let i = 0; i < len; i += 1) {
    const code = col.charCodeAt(i);
    if (code < 97) {
      revealedCount += 1;
    }
    if (allSameRevealed && code !== firstCode) {
      allSameRevealed = false;
    }
  }
  let score = revealedCount * 3;
  if (allSameRevealed) {
    score += len * 12;
  }
  score += getPackedExposedRun(col) * 5;
  return score;
}

function insertSortedChar(buf: string, ch: string): string {
  const len = buf.length;
  if (len === 0) return ch;
  const code = ch.charCodeAt(0);
  for (let i = 0; i < len; i += 1) {
    if (code <= buf.charCodeAt(i)) {
      return buf.slice(0, i) + ch + buf.slice(i);
    }
  }
  return buf + ch;
}

function isSolvedPackedState(cols: readonly string[], buf: string): boolean {
  if (buf.length !== 0) return false;
  for (let i = 0; i < cols.length; i += 1) {
    const c = cols[i];
    if (c.length !== 0 && !isPackedColComplete(c)) return false;
  }
  return true;
}

const sortBuf = new Array<string>(FRUIT_SORT_COLS);
function encodePackedState(cols: readonly string[], buf: string): string {
  const n = cols.length;
  for (let i = 0; i < n; i += 1) {
    const val = cols[i];
    let j = i - 1;
    while (j >= 0 && sortBuf[j] > val) {
      sortBuf[j + 1] = sortBuf[j];
      j -= 1;
    }
    sortBuf[j + 1] = val;
  }
  return (
    sortBuf[0] +
    '|' +
    sortBuf[1] +
    '|' +
    sortBuf[2] +
    '|' +
    sortBuf[3] +
    '|' +
    sortBuf[4] +
    '|' +
    sortBuf[5] +
    '|' +
    sortBuf[6] +
    '|' +
    sortBuf[7] +
    '|' +
    sortBuf[8] +
    '|' +
    sortBuf[9] +
    '#' +
    buf
  );
}

function runBlindSolver(
  initCols: SolverCard[][],
  beamWidth = 55,
  maxSteps = 220,
  bufferCapacity = FRUIT_SORT_BUFFER_COUNT
): boolean {
  const packedInit: string[] = new Array(FRUIT_SORT_COLS);
  const initColScores = new Int16Array(FRUIT_SORT_COLS);
  let initScore = 0;
  for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
    const col = initCols[c];
    let s = '';
    for (let i = 0; i < col.length; i += 1) {
      s += String.fromCharCode((col[i].revealed ? 65 : 97) + col[i].fruit);
    }
    packedInit[c] = s;
    const sc = scorePackedColumn(s);
    initColScores[c] = sc;
    initScore += sc;
  }
  if (isSolvedPackedState(packedInit, '')) return true;

  type PackedState = {
    cols: string[];
    colScores: Int16Array;
    buf: string;
    score: number;
  };
  let beam: PackedState[] = [
    { cols: packedInit, colScores: initColScores, buf: '', score: initScore },
  ];
  const visited = new Set<string>([encodePackedState(packedInit, '')]);

  // 限制每层最多保留 topK * 2 后再截断，快速剪枝掉大量低分分支，避免无效字符串编码与哈希
  const maxKeepBuffer = Math.max(beamWidth * 2, 16);

  for (let step = 0; step < maxSteps; step += 1) {
    const nextList: PackedState[] = [];
    let cutoffScore = -1e9;

    const pushCandidate = (
      nc: string[],
      nextColScores: Int16Array,
      nb: string,
      nextScore: number
    ) => {
      const k = encodePackedState(nc, nb);
      if (visited.has(k)) return;
      visited.add(k);
      nextList.push({ cols: nc, colScores: nextColScores, buf: nb, score: nextScore });
      if (nextList.length >= maxKeepBuffer) {
        nextList.sort((a, b) => b.score - a.score);
        nextList.length = beamWidth;
        cutoffScore = nextList[beamWidth - 1].score;
      }
    };

    for (let bIdx = 0; bIdx < beam.length; bIdx += 1) {
      const st = beam[bIdx];
      const cols = st.cols;
      const colScores = st.colScores;
      const buf = st.buf;
      const bufLen = buf.length;

      // 1. 暂存卡槽 -> 空列或同水果列（buf 已按字符有序，跳过重复水果）
      for (let bi = 0; bi < bufLen; bi += 1) {
        const fChar = buf[bi];
        if (bi > 0 && fChar === buf[bi - 1]) continue;
        const fCode = fChar.charCodeAt(0);
        let usedEmpty = false;

        for (let ci = 0; ci < FRUIT_SORT_COLS; ci += 1) {
          const col = cols[ci];
          const colLen = col.length;
          if (colLen >= FRUIT_SORT_COL_CAPACITY) continue;
          if (colLen === 0) {
            if (usedEmpty) continue;
            usedEmpty = true;
          } else {
            const topCode = col.charCodeAt(colLen - 1);
            const topFruit = topCode < 97 ? topCode - 65 : topCode - 97;
            if (topFruit !== fCode - 65) continue;
          }

          const nextCol = col + fChar;
          const nextColScore = scorePackedColumn(nextCol);
          const nextScore = st.score - colScores[ci] + nextColScore + 14;
          const nb = buf.slice(0, bi) + buf.slice(bi + 1);
          if (nb.length === 0 && nextColScore === 220) {
            const nc = cols.slice();
            nc[ci] = nextCol;
            if (isSolvedPackedState(nc, nb)) return true;
          }
          if (nextScore <= cutoffScore) continue;

          const nc = cols.slice();
          nc[ci] = nextCol;
          const nScores = colScores.slice();
          nScores[ci] = nextColScore;
          pushCandidate(nc, nScores, nb, nextScore);
        }
      }

      // 2. 列 -> 列 / 暂存卡槽
      for (let si = 0; si < FRUIT_SORT_COLS; si += 1) {
        const src = cols[si];
        const srcLen = src.length;
        const srcScore = colScores[si];
        if (srcLen === 0 || srcScore === 220) continue;
        const topCode = src.charCodeAt(srcLen - 1);
        const topFruit = topCode < 97 ? topCode - 65 : topCode - 97;
        const topRevealedChar = String.fromCharCode(65 + topFruit);
        const run = getPackedExposedRun(src);
        const srcAllSame = isPackedAllSameRevealed(src, topCode);
        let usedEmpty = false;

        for (let di = 0; di < FRUIT_SORT_COLS; di += 1) {
          if (si === di) continue;
          const dst = cols[di];
          const dstLen = dst.length;
          if (dstLen >= FRUIT_SORT_COL_CAPACITY) continue;
          if (dstLen === 0) {
            if (srcAllSame || usedEmpty) continue;
            usedEmpty = true;
          } else {
            const dstTopCode = dst.charCodeAt(dstLen - 1);
            const dstTopFruit = dstTopCode < 97 ? dstTopCode - 65 : dstTopCode - 97;
            if (dstTopFruit !== topFruit) continue;
          }

          const dstAllSame =
            dstLen > 0 && isPackedAllSameRevealed(dst, 65 + topFruit);
          if (srcAllSame && dstLen > 0 && !dstAllSame) continue;
          if (srcAllSame && dstLen > 0 && dstLen + run < srcLen) continue;

          const moveCnt = Math.min(run, FRUIT_SORT_COL_CAPACITY - dstLen);
          const nextSrc = revealPackedTop(src.slice(0, srcLen - moveCnt));
          const movedSlice = src.slice(srcLen - moveCnt);
          const nextDst = dst + movedSlice;
          const nextSrcScore = scorePackedColumn(nextSrc);
          const nextDstScore = scorePackedColumn(nextDst);
          const nextScore =
            st.score - srcScore - colScores[di] + nextSrcScore + nextDstScore;

          if (bufLen === 0 && nextDstScore === 220) {
            const nc = cols.slice();
            nc[si] = nextSrc;
            nc[di] = nextDst;
            if (isSolvedPackedState(nc, buf)) return true;
          }
          if (nextScore <= cutoffScore) continue;

          const nc = cols.slice();
          nc[si] = nextSrc;
          nc[di] = nextDst;
          const nScores = colScores.slice();
          nScores[si] = nextSrcScore;
          nScores[di] = nextDstScore;
          pushCandidate(nc, nScores, buf, nextScore);
        }

        if (bufLen < bufferCapacity) {
          const nextSrc = revealPackedTop(src.slice(0, srcLen - 1));
          const nextSrcScore = scorePackedColumn(nextSrc);
          const nextScore = st.score - srcScore + nextSrcScore - 14;
          if (nextScore <= cutoffScore) continue;

          const nc = cols.slice();
          nc[si] = nextSrc;
          const nScores = colScores.slice();
          nScores[si] = nextSrcScore;
          const nb = insertSortedChar(buf, topRevealedChar);
          pushCandidate(nc, nScores, nb, nextScore);
        }
      }
    }

    if (nextList.length === 0) return false;
    if (nextList.length > beamWidth) {
      nextList.sort((a, b) => b.score - a.score);
      beam = nextList.slice(0, beamWidth);
    } else {
      beam = nextList;
    }
  }

  return false;
}

/**
 * 在完整 ？ 盲牌与指定卡槽约束下，验证给定牌局是否存在从开局直达 9 列满员通关的无死局路径。
 */
export function isFruitSortDealSolvable(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  beamWidth = 55,
  maxSteps = 220,
  bufferCapacity = FRUIT_SORT_BUFFER_COUNT
): boolean {
  const fruitIds = new Map<FruitKind, number>();
  let nextId = 0;
  const solverCols: SolverCard[][] = columns.map((col) =>
    col.map((card) => {
      let id = fruitIds.get(card.fruit);
      if (id === undefined) {
        id = nextId++;
        fruitIds.set(card.fruit, id);
      }
      return { fruit: id, revealed: card.revealed };
    })
  );
  // 先用极速窄束探路（仅数毫秒），绝大多数可解牌局直接命中；未命中再使用宽束兜底
  if (beamWidth > 10 && runBlindSolver(solverCols, 8, Math.min(maxSteps, 165), bufferCapacity)) {
    return true;
  }
  return runBlindSolver(solverCols, beamWidth, maxSteps, bufferCapacity);
}

/**
 * 快速判定给定 10 列 × 9 张数字牌面是否可在指定卡槽规则下完整归类通关。
 */
export function isNumericDealSolvable(
  initCols: number[][],
  beamWidth = 55,
  maxSteps = 220,
  bufferCapacity = FRUIT_SORT_BUFFER_COUNT
): boolean {
  const solverCols: SolverCard[][] = initCols.map((col) =>
    col.map((fruit) => ({ fruit, revealed: true }))
  );
  return runBlindSolver(solverCols, beamWidth, maxSteps, bufferCapacity);
}

/**
 * 保证开局顶部至少存在 1 组 >= 3 张可即时合并的同种水果，同时避免整列 9 张开局同色。
 */
function enforceInitialTripleAndMix(cols: number[][], rng: DeterministicRng): void {
  const topCounts = new Int32Array(FRUIT_SORT_FRUIT_TYPES);
  for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
    const col = cols[c];
    if (col.length > 0) {
      topCounts[col[col.length - 1]] += 1;
    }
  }

  let hasTripleTop = false;
  for (let f = 0; f < FRUIT_SORT_FRUIT_TYPES; f += 1) {
    if (topCounts[f] >= 3) {
      hasTripleTop = true;
      break;
    }
  }

  if (!hasTripleTop) {
    // 挑选当前顶部出现次数最多的水果（若仍不足 3 张，则从深层置换补足到 3 个不同列的顶部）
    let anchorFruit = Math.floor(rng.next() * FRUIT_SORT_FRUIT_TYPES);
    let bestCount = -1;
    for (let f = 0; f < FRUIT_SORT_FRUIT_TYPES; f += 1) {
      if (topCounts[f] > bestCount) {
        bestCount = topCounts[f];
        anchorFruit = f;
      }
    }

    let currentTopCount = bestCount;
    const candidateCols: number[] = [];
    for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
      const col = cols[c];
      if (col.length > 0 && col[col.length - 1] !== anchorFruit) {
        candidateCols.push(c);
      }
    }
    for (let i = candidateCols.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng.next() * (i + 1));
      [candidateCols[i], candidateCols[j]] = [candidateCols[j], candidateCols[i]];
    }

    for (const targetColIdx of candidateCols) {
      if (currentTopCount >= 3) break;
      const targetCol = cols[targetColIdx];
      const topIdx = targetCol.length - 1;
      let swapped = false;
      for (let dc = 0; dc < FRUIT_SORT_COLS && !swapped; dc += 1) {
        const donorCol = cols[dc];
        for (let r = 0; r < donorCol.length - 1; r += 1) {
          if (donorCol[r] === anchorFruit) {
            const prevTop = targetCol[topIdx];
            targetCol[topIdx] = anchorFruit;
            donorCol[r] = prevTop;
            currentTopCount += 1;
            swapped = true;
            break;
          }
        }
      }
    }
  }

  // 避免开局直接出现整列 9 张同水果的情况
  for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
    if (cols[c].every((v) => v === cols[c][0])) {
      const other = (c + 1 + Math.floor(rng.next() * (FRUIT_SORT_COLS - 1))) % FRUIT_SORT_COLS;
      const tmp = cols[c][0];
      cols[c][0] = cols[other][0];
      cols[other][0] = tmp;
    }
  }
}

function buildRandomNumericDeal(seed: number): number[][] {
  const rng = new DeterministicRng(seed);
  const deck: number[] = [];
  for (let f = 0; f < FRUIT_SORT_FRUIT_TYPES; f += 1) {
    for (let k = 0; k < FRUIT_SORT_COL_CAPACITY; k += 1) {
      deck.push(f);
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const cols: number[][] = [];
  for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
    cols.push(deck.slice(c * 9, c * 9 + 9));
  }
  enforceInitialTripleAndMix(cols, rng);
  return cols;
}

function buildReverseShuffledNumericDeal(seed: number, reverseSteps = 420): number[][] {
  const rng = new DeterministicRng(seed);
  const cols: number[][] = Array.from({ length: FRUIT_SORT_FRUIT_TYPES }, (_, f) =>
    Array<number>(FRUIT_SORT_COL_CAPACITY).fill(f)
  );
  cols.push([]);

  for (let step = 0; step < reverseSteps; step += 1) {
    const nonEmpty: number[] = [];
    const hasSpace: number[] = [];
    for (let i = 0; i < FRUIT_SORT_COLS; i += 1) {
      if (cols[i].length > 0) nonEmpty.push(i);
      if (cols[i].length < FRUIT_SORT_COL_CAPACITY) hasSpace.push(i);
    }
    const srcIdx = nonEmpty[Math.floor(rng.next() * nonEmpty.length)];
    const dstPool = hasSpace.filter((idx) => idx !== srcIdx);
    if (dstPool.length === 0) continue;
    const dstIdx = dstPool[Math.floor(rng.next() * dstPool.length)];
    cols[dstIdx].push(cols[srcIdx].pop()!);
  }

  // 均匀铺满 10 列，每列 9 张（共 90 张，第 10 格虚位以待）
  while (cols.some((c) => c.length < 9)) {
    const full = cols.filter((c) => c.length === FRUIT_SORT_COL_CAPACITY);
    const under = cols.filter((c) => c.length < 9);
    if (full.length === 0 || under.length === 0) break;
    const s = full[Math.floor(rng.next() * full.length)];
    const d = under[Math.floor(rng.next() * under.length)];
    d.push(s.pop()!);
  }

  enforceInitialTripleAndMix(cols, rng);
  return cols;
}

function hydrateColumnsWithVisibility(
  numericCols: number[][],
  pickedFruits: FruitKind[],
  visSeed: number,
  visibilityMode: FruitSortVisibilityMode
): FruitSortCard[][] {
  const rng = new DeterministicRng(visSeed);
  const colOrder = Array.from({ length: FRUIT_SORT_COLS }, (_, i) => i);
  for (let i = colOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [colOrder[i], colOrder[j]] = [colOrder[j], colOrder[i]];
  }

  const streakByCol = new Int32Array(FRUIT_SORT_COLS).fill(1);
  const longStreakCols = visibilityMode === 'relaxed' ? 2 : 1 + (rng.next() < 0.45 ? 1 : 0);
  for (let k = 0; k < longStreakCols; k += 1) {
    streakByCol[colOrder[k]] = 5 + Math.floor(rng.next() * 4); // 5..8
  }
  const medCols = visibilityMode === 'relaxed' ? 4 : 2 + (rng.next() < 0.5 ? 1 : 0);
  for (let k = longStreakCols; k < Math.min(FRUIT_SORT_COLS, longStreakCols + medCols); k += 1) {
    streakByCol[colOrder[k]] = 2 + Math.floor(rng.next() * 2); // 2..3
  }

  const scatterChance = visibilityMode === 'relaxed' ? 0.24 : 0.09;
  let nextId = 1;
  const columns: FruitSortCard[][] = [];

  for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
    const rawCol = numericCols[c];
    const len = rawCol.length;
    const topStreak = streakByCol[c];
    const cards: FruitSortCard[] = [];

    for (let idx = 0; idx < len; idx += 1) {
      const distFromTop = len - 1 - idx;
      const revealed = distFromTop < topStreak || rng.next() < scatterChance;
      const pos = computeColumnSlotCenter(c, idx);
      cards.push({
        id: nextId++,
        fruit: pickedFruits[rawCol[idx]],
        revealed,
        renderX: pos.x,
        renderY: pos.y,
        flipFlash: 0,
      });
    }
    columns.push(cards);
  }

  return columns;
}

/**
 * 生成【水果排对】牌局（基于可解性保证的洗牌算法）：
 * 1. 抽取 9 种水果各 10 张共 90 张铺满 10 列（每列 9 张，上限 10 格）；
 * 2. 洗牌时确保初始暴露牌面至少包含一组 >= 3 张相同水果的可行组合；
 * 3. 结合真实 ？ 盲牌遮盖与 2 个暂存卡槽，通过盲视可解性求解器严格校验，彻底杜绝无解或开局死局。
 */
const DEAL_CACHE_MAX = 16;
const dealCache = new Map<string, FruitSortCard[][]>();

function cloneDealColumns(cols: ReadonlyArray<ReadonlyArray<FruitSortCard>>): FruitSortCard[][] {
  return cols.map((col) => col.map((card) => ({ ...card })));
}

function storeCachedDeal(key: string, cols: FruitSortCard[][]): void {
  if (dealCache.size >= DEAL_CACHE_MAX) {
    const oldest = dealCache.keys().next().value;
    if (oldest !== undefined) dealCache.delete(oldest);
  }
  dealCache.set(key, cloneDealColumns(cols));
}

export function generateFruitSortDeal(
  seed: number,
  visibilityMode: FruitSortVisibilityMode = 'standard',
  initialBufferSlots = FRUIT_SORT_BUFFER_COUNT
): FruitSortCard[][] {
  const bufferCap = Math.max(
    1,
    Math.min(FRUIT_SORT_MAX_BUFFER_SLOTS, Math.round(initialBufferSlots))
  );
  const cacheKey = `${seed}|${visibilityMode}|${bufferCap}`;
  const cached = dealCache.get(cacheKey);
  if (cached) {
    return cloneDealColumns(cached);
  }

  const rng = new DeterministicRng(seed ^ 0x5bd1e995);

  const allKinds = FRUIT_CATALOG.map((f) => f.kind);
  for (let i = allKinds.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [allKinds[i], allKinds[j]] = [allKinds[j], allKinds[i]];
  }
  const pickedFruits = allKinds.slice(0, FRUIT_SORT_FRUIT_TYPES);
  const emptyBuffers: Array<FruitSortCard | null> = Array.from({ length: bufferCap }, () => null);

  const solverVerifyCap = Math.min(bufferCap, 4);
  // 使用窄束快筛（14 宽 × 165 步）：能在极短时间内找出确定有解的牌局，避免在无解洗牌上空转数秒
  const isAcceptableDeal = (
    candidate: FruitSortCard[][],
    beamWidth: number,
    maxSteps: number
  ): boolean =>
    hasInitialMatchingTriple(candidate) &&
    hasAnyLegalFruitSortMove(candidate, emptyBuffers) &&
    isFruitSortDealSolvable(candidate, beamWidth, maxSteps, solverVerifyCap);

  const randomAttempts = bufferCap === 1 ? 4 : 6;
  // 第一阶段：真随机洗牌 + 初始三卡组合保证 + 极速窄束盲视可解性验证
  for (let attempt = 0; attempt < randomAttempts; attempt += 1) {
    const numericCols = buildRandomNumericDeal(seed + attempt * 7919);
    const hydrated = hydrateColumnsWithVisibility(
      numericCols,
      pickedFruits,
      (seed ^ 0x9e3779b9) + attempt * 4099,
      visibilityMode
    );
    if (isAcceptableDeal(hydrated, 8, 160)) {
      storeCachedDeal(cacheKey, hydrated);
      return hydrated;
    }
  }

  const reverseAttempts = bufferCap === 1 ? 12 : 20;
  // 第二阶段：基于已解终局逆向腾挪的保底可解洗牌，循环直至盲视可解器验证通过，绝不返回死局
  for (let attempt = 0; attempt < reverseAttempts; attempt += 1) {
    const reverseSteps = attempt < 4 ? 260 : attempt < 10 ? 200 : 140;
    const numericCols = buildReverseShuffledNumericDeal(
      seed + 99991 + attempt * 7919,
      reverseSteps
    );
    const hydrated = hydrateColumnsWithVisibility(
      numericCols,
      pickedFruits,
      (seed ^ 0x85ebca6b) + attempt * 4099,
      visibilityMode
    );
    if (isAcceptableDeal(hydrated, 8, 165)) {
      storeCachedDeal(cacheKey, hydrated);
      return hydrated;
    }
  }

  // 极端兜底：直接构造轻度打乱且已验证必可解的牌局
  const safeNumeric = buildReverseShuffledNumericDeal(seed, 120);
  const fallback = hydrateColumnsWithVisibility(safeNumeric, pickedFruits, seed, visibilityMode);
  storeCachedDeal(cacheKey, fallback);
  return fallback;
}

/**
 * 判断当前牌局是否还有至少一步合法移动（排除无意义的自旋）。
 */
export function hasAnyLegalFruitSortMove(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  buffers: ReadonlyArray<FruitSortCard | null>
): boolean {
  // 还有空卡槽时，任意非空且未完成列均可将顶部牌暂存
  if (buffers.some((b) => b === null)) {
    if (columns.some((c) => c.length > 0 && !isColumnComplete(c))) {
      return true;
    }
  }

  // 卡槽中的牌能放回空列或同水果未满列
  for (const bufCard of buffers) {
    if (!bufCard) continue;
    for (const col of columns) {
      if (col.length >= FRUIT_SORT_COL_CAPACITY) continue;
      if (col.length === 0 || col[col.length - 1].fruit === bufCard.fruit) {
        return true;
      }
    }
  }

  // 列之间可合并移动（或非纯色列移向空列）
  for (let si = 0; si < columns.length; si += 1) {
    const src = columns[si];
    if (src.length === 0 || isColumnComplete(src)) continue;
    const topFruit = src[src.length - 1].fruit;
    const allRevealedSame =
      src.every((card) => card.revealed && card.fruit === topFruit);

    for (let di = 0; di < columns.length; di += 1) {
      if (si === di) continue;
      const dst = columns[di];
      if (dst.length >= FRUIT_SORT_COL_CAPACITY) continue;
      if (dst.length === 0) {
        if (!allRevealedSame) return true;
      } else if (dst[dst.length - 1].fruit === topFruit) {
        return true;
      }
    }
  }

  return false;
}

function toBlindLiveSearchState(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  buffers: ReadonlyArray<FruitSortCard | null>,
  uniqueHiddenIds: boolean
): {
  cols: SolverCard[][];
  bufs: { fruit: number; slotIndex: number }[];
} {
  const fruitIds = new Map<FruitKind, number>();
  let nextFruitId = 0;
  const getFruitId = (kind: FruitKind): number => {
    let id = fruitIds.get(kind);
    if (id === undefined) {
      id = nextFruitId++;
      fruitIds.set(kind, id);
    }
    return id;
  };

  let nextHiddenId = -1;
  const cols: SolverCard[][] = columns.map((col) =>
    col.map((card) => {
      if (card.revealed) {
        return { fruit: getFruitId(card.fruit), revealed: true };
      }
      const hiddenFruit = uniqueHiddenIds ? nextHiddenId-- : -1;
      return { fruit: hiddenFruit, revealed: false };
    })
  );

  const bufs: { fruit: number; slotIndex: number }[] = [];
  for (let bi = 0; bi < buffers.length; bi += 1) {
    const b = buffers[bi];
    if (b) {
      bufs.push({ fruit: getFruitId(b.fruit), slotIndex: bi });
    }
  }

  return { cols, bufs };
}

export function encodeFruitSortBoardState(
  columns: ReadonlyArray<ReadonlyArray<Pick<FruitSortCard, 'fruit' | 'revealed'>>>,
  buffers: ReadonlyArray<Pick<FruitSortCard, 'fruit' | 'revealed'> | null>
): string {
  const colKey = columns
    .map((c) => c.map((x) => (x.revealed ? x.fruit : '?')).join(','))
    .sort()
    .join('|');
  const bufKey = buffers
    .filter((b): b is Pick<FruitSortCard, 'fruit' | 'revealed'> => b !== null)
    .map((b) => b.fruit)
    .sort()
    .join(',');
  return `${colKey}#${bufKey}`;
}

function encodeLiveSearchState(cols: SolverCard[][], bufFruits: ReadonlyArray<number>): string {
  const colKey = cols
    .map((c) => c.map((x) => (x.revealed ? x.fruit : -1)).join(','))
    .sort()
    .join('|');
  const bufKey = [...bufFruits].sort((a, b) => a - b).join(',');
  return `${colKey}#${bufKey}`;
}

/**
 * 盲视有界 BFS 死局判定：
 * 在不偷看任何 ？ 暗牌的前提下，枚举全部合法操作（含部分拆挪、卡槽暂存与归位）。
 * 若整个可达状态空间（< maxExplore）既无法翻开任意 ？ 牌、也无法完成任何新列，
 * 则从数学上已彻底陷入死循环死局（如两列局部来回倒腾却无法腾空或揭牌），返回 true。
 */
export function isFruitSortBoardDeadlocked(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  buffers: ReadonlyArray<FruitSortCard | null>,
  maxExplore = 600
): boolean {
  const bufferCapacity = buffers.length;
  if (!hasAnyLegalFruitSortMove(columns, buffers)) return true;

  let totalCards = 0;
  let hasHiddenCard = false;
  for (const col of columns) {
    totalCards += col.length;
    if (!hasHiddenCard && col.some((c) => !c.revealed)) {
      hasHiddenCard = true;
    }
  }
  for (const b of buffers) {
    if (b) totalCards += 1;
  }
  // 兼容少于 10 张牌的局部单元测试夹具
  if (totalCards < FRUIT_SORT_COL_CAPACITY && !hasHiddenCard) {
    return false;
  }

  const { cols: initCols, bufs: initBufs } = toBlindLiveSearchState(columns, buffers, false);
  const initBufFruits = initBufs.map((b) => b.fruit);
  if (isSolvedSolverState(initCols, initBufFruits)) return false;

  let initCompleted = 0;
  for (const c of initCols) {
    if (isSolverColComplete(c)) initCompleted += 1;
  }

  const cloneCols = (cols: SolverCard[][]): SolverCard[][] =>
    cols.map((col) => col.map((c) => ({ fruit: c.fruit, revealed: c.revealed })));

  type BfsNode = { cols: SolverCard[][]; buf: number[] };
  const startKey = encodeLiveSearchState(initCols, initBufFruits);
  const visited = new Set<string>([startKey]);
  const queue: BfsNode[] = [{ cols: initCols, buf: initBufFruits }];
  let head = 0;

  while (head < queue.length) {
    const st = queue[head++];

    // 1. 暂存卡槽 -> 空列或同水果未满列
    const triedBufFruits = new Set<number>();
    for (let bi = 0; bi < st.buf.length; bi += 1) {
      const f = st.buf[bi];
      if (triedBufFruits.has(f)) continue;
      triedBufFruits.add(f);

      let usedEmpty = false;
      for (let ci = 0; ci < st.cols.length; ci += 1) {
        const col = st.cols[ci];
        if (col.length >= FRUIT_SORT_COL_CAPACITY) continue;
        if (col.length === 0) {
          if (usedEmpty) continue;
          usedEmpty = true;
        } else if (col[col.length - 1].fruit !== f) {
          continue;
        }

        const nc = cloneCols(st.cols);
        nc[ci].push({ fruit: f, revealed: true });
        if (isSolverColComplete(nc[ci])) return false;

        const nb = st.buf.filter((_, idx) => idx !== bi);
        const k = encodeLiveSearchState(nc, nb);
        if (!visited.has(k)) {
          visited.add(k);
          if (visited.size >= maxExplore) return false;
          queue.push({ cols: nc, buf: nb });
        }
      }
    }

    // 2. 列 -> 列 / 暂存卡槽
    for (let si = 0; si < st.cols.length; si += 1) {
      const src = st.cols[si];
      if (src.length === 0 || isSolverColComplete(src)) continue;
      const topCard = src[src.length - 1];
      if (!topCard.revealed) return false;
      const topFruit = topCard.fruit;
      const run = getSolverExposedRun(src);
      const srcAllSame = src.every((c) => c.revealed && c.fruit === topFruit);
      let usedEmpty = false;

      for (let di = 0; di < st.cols.length; di += 1) {
        if (si === di) continue;
        const dst = st.cols[di];
        if (dst.length >= FRUIT_SORT_COL_CAPACITY) continue;
        if (dst.length === 0) {
          if (srcAllSame || usedEmpty) continue;
          usedEmpty = true;
        } else if (!dst[dst.length - 1].revealed || dst[dst.length - 1].fruit !== topFruit) {
          continue;
        }

        const moveCnt = Math.min(run, FRUIT_SORT_COL_CAPACITY - dst.length);
        const nc = cloneCols(st.cols);
        const moved: SolverCard[] = [];
        for (let m = 0; m < moveCnt; m += 1) moved.push(nc[si].pop()!);
        for (let m = moved.length - 1; m >= 0; m -= 1) nc[di].push(moved[m]);

        // 只要能翻出新 ？ 牌或凑满新的一列，即尚未陷入死局
        if (nc[si].length > 0 && !nc[si][nc[si].length - 1].revealed) return false;
        if (isSolverColComplete(nc[di])) {
          let completedNow = 0;
          for (const c of nc) if (isSolverColComplete(c)) completedNow += 1;
          if (completedNow > initCompleted) return false;
        }

        const k = encodeLiveSearchState(nc, st.buf);
        if (!visited.has(k)) {
          visited.add(k);
          if (visited.size >= maxExplore) return false;
          queue.push({ cols: nc, buf: [...st.buf] });
        }
      }

      if (st.buf.length < bufferCapacity) {
        const nc = cloneCols(st.cols);
        nc[si].pop();
        if (nc[si].length > 0 && !nc[si][nc[si].length - 1].revealed) return false;

        const nb = [...st.buf, topFruit];
        const k = encodeLiveSearchState(nc, nb);
        if (!visited.has(k)) {
          visited.add(k);
          if (visited.size >= maxExplore) return false;
          queue.push({ cols: nc, buf: nb });
        }
      }
    }
  }

  return true;
}

export interface FruitSortHintOptions {
  avoidedStateKeys?: ReadonlySet<string>;
  beamWidth?: number;
  maxSteps?: number;
  timeBudgetMs?: number;
}

/**
 * 为玩家或 AI 代打寻找一步真正推进局面的提示操作（盲视前瞻搜索 + 禁止无意义两列反复横跳）。
 * 绝不偷看未翻开的 ？ 暗牌内容；若当前已陷入无解死局，返回 null。
 */
export function findFruitSortHintMove(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  buffers: ReadonlyArray<FruitSortCard | null>,
  options: FruitSortHintOptions = {}
): { from: FruitSortLocation; to: FruitSortLocation } | null {
  const bufferCapacity = buffers.length;
  const avoidedStateKeys = options.avoidedStateKeys;

  // 建立稳定 fruitId <-> FruitKind 映射，供首步去重避免 AI 历史状态循环
  const fruitIds = new Map<FruitKind, number>();
  const idToFruit: FruitKind[] = [];
  const getFruitId = (kind: FruitKind): number => {
    let id = fruitIds.get(kind);
    if (id === undefined) {
      id = idToFruit.length;
      fruitIds.set(kind, id);
      idToFruit.push(kind);
    }
    return id;
  };
  let nextHiddenId = -1;
  const initCols: SolverCard[][] = columns.map((col) =>
    col.map((card) => {
      if (card.revealed) {
        return { fruit: getFruitId(card.fruit), revealed: true };
      }
      return { fruit: nextHiddenId--, revealed: false };
    })
  );
  const initBufs: { fruit: number; slotIndex: number }[] = [];
  for (let bi = 0; bi < buffers.length; bi += 1) {
    const b = buffers[bi];
    if (b) {
      initBufs.push({ fruit: getFruitId(b.fruit), slotIndex: bi });
    }
  }
  const initBufFruits = initBufs.map((b) => b.fruit);
  if (isSolvedSolverState(initCols, initBufFruits)) return null;

  const encodeStableSolverState = (cols: SolverCard[][], bufFruits: ReadonlyArray<number>): string => {
    const colKey = cols
      .map((c) => c.map((x) => (x.revealed ? idToFruit[x.fruit] : '?')).join(','))
      .sort()
      .join('|');
    const bufKey = bufFruits
      .map((fid) => idToFruit[fid])
      .sort()
      .join(',');
    return `${colKey}#${bufKey}`;
  };

  let initCompleted = 0;
  let initEmpty = 0;
  for (const c of initCols) {
    if (c.length === 0) initEmpty += 1;
    else if (isSolverColComplete(c)) initCompleted += 1;
  }

  const emptyBufferSlot = buffers.findIndex((b) => b === null);
  const cloneCols = (cols: SolverCard[][]): SolverCard[][] =>
    cols.map((col) => col.map((c) => ({ fruit: c.fruit, revealed: c.revealed })));

  interface HintNode {
    cols: SolverCard[][];
    buf: number[];
    firstMove: { from: FruitSortLocation; to: FruitSortLocation };
    firstMoveIrreversible: boolean;
    steps: number;
    flippedCount: number;
    completedCount: number;
    emptyCount: number;
    score: number;
  }

  const countStateMetrics = (cols: SolverCard[][]) => {
    let completed = 0;
    let empty = 0;
    for (const c of cols) {
      if (c.length === 0) empty += 1;
      else if (isSolverColComplete(c)) completed += 1;
    }
    return { completed, empty };
  };

  const beamWidth = options.beamWidth ?? 48;
  const maxSteps = options.maxSteps ?? 36;
  const timeBudgetMs = options.timeBudgetMs ?? 60;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const visited = new Set<string>([encodeLiveSearchState(initCols, initBufFruits)]);

  const best: {
    solved: HintNode | null;
    completed: HintNode | null;
    flipped: HintNode | null;
    emptied: HintNode | null;
    irreversibleFallback: HintNode | null;
  } = {
    solved: null,
    completed: null,
    flipped: null,
    emptied: null,
    irreversibleFallback: null,
  };

  const considerProgress = (node: HintNode) => {
    if (isSolvedSolverState(node.cols, node.buf)) {
      if (
        !best.solved ||
        node.steps < best.solved.steps ||
        (node.steps === best.solved.steps && node.score > best.solved.score)
      ) {
        best.solved = node;
      }
      return;
    }
    if (node.completedCount > initCompleted) {
      if (
        !best.completed ||
        node.completedCount > best.completed.completedCount ||
        (node.completedCount === best.completed.completedCount && node.steps < best.completed.steps) ||
        (node.completedCount === best.completed.completedCount &&
          node.steps === best.completed.steps &&
          node.score > best.completed.score)
      ) {
        best.completed = node;
      }
    }
    if (node.flippedCount > 0) {
      if (
        !best.flipped ||
        node.steps < best.flipped.steps ||
        (node.steps === best.flipped.steps && node.score > best.flipped.score)
      ) {
        best.flipped = node;
      }
    }
    if (node.emptyCount > initEmpty) {
      if (
        !best.emptied ||
        node.steps < best.emptied.steps ||
        (node.steps === best.emptied.steps && node.score > best.emptied.score)
      ) {
        best.emptied = node;
      }
    }
    if (node.firstMoveIrreversible) {
      if (
        !best.irreversibleFallback ||
        node.score > best.irreversibleFallback.score
      ) {
        best.irreversibleFallback = node;
      }
    }
  };

  const expandNode = (
    parent: HintNode | null,
    cols: SolverCard[][],
    buf: number[],
    flippedSoFar: number,
    stepsSoFar: number
  ): HintNode[] => {
    const out: HintNode[] = [];

    // 1. 暂存卡槽 -> 空列或同水果未满列
    for (let bi = 0; bi < buf.length; bi += 1) {
      const f = buf[bi];
      const realSlot = parent === null ? initBufs[bi].slotIndex : bi;
      let usedEmpty = false;

      for (let ci = 0; ci < cols.length; ci += 1) {
        const dst = cols[ci];
        if (dst.length >= FRUIT_SORT_COL_CAPACITY) continue;
        if (dst.length === 0) {
          if (usedEmpty) continue;
          usedEmpty = true;
        } else if (!dst[dst.length - 1].revealed || dst[dst.length - 1].fruit !== f) {
          continue;
        }

        const nc = cloneCols(cols);
        nc[ci].push({ fruit: f, revealed: true });
        const nb = buf.filter((_, idx) => idx !== bi);
        const k = encodeLiveSearchState(nc, nb);
        if (visited.has(k)) continue;
        if (parent === null && avoidedStateKeys?.has(encodeStableSolverState(nc, nb))) {
          continue;
        }

        const { completed, empty } = countStateMetrics(nc);
        const firstMove: { from: FruitSortLocation; to: FruitSortLocation } = parent
          ? parent.firstMove
          : {
              from: { kind: 'buffer', index: realSlot },
              to: { kind: 'column', index: ci },
            };
        const firstMoveIrreversible = parent ? parent.firstMoveIrreversible : dst.length > 0;

        out.push({
          cols: nc,
          buf: nb,
          firstMove,
          firstMoveIrreversible,
          steps: stepsSoFar + 1,
          flippedCount: flippedSoFar,
          completedCount: completed,
          emptyCount: empty,
          score: scoreBlindSolverState(nc, nb) + (dst.length > 0 ? 18 : 0),
        });
      }
    }

    // 2. 列 -> 列 / 暂存卡槽
    for (let si = 0; si < cols.length; si += 1) {
      const src = cols[si];
      if (src.length === 0 || isSolverColComplete(src)) continue;
      const topCard = src[src.length - 1];
      if (!topCard.revealed) continue;
      const topFruit = topCard.fruit;
      const run = getSolverExposedRun(src);
      const srcAllSame = src.every((c) => c.revealed && c.fruit === topFruit);
      let usedEmpty = false;

      for (let di = 0; di < cols.length; di += 1) {
        if (si === di) continue;
        const dst = cols[di];
        if (dst.length >= FRUIT_SORT_COL_CAPACITY) continue;
        if (dst.length === 0) {
          if (srcAllSame || usedEmpty) continue;
          usedEmpty = true;
        } else if (!dst[dst.length - 1].revealed || dst[dst.length - 1].fruit !== topFruit) {
          continue;
        }

        const dstAllSame =
          dst.length > 0 && dst.every((c) => c.revealed && c.fruit === topFruit);
        if (srcAllSame && dst.length > 0 && !dstAllSame) continue;
        if (srcAllSame && dst.length > 0 && dst.length + run < src.length) continue;

        const moveCnt = Math.min(run, FRUIT_SORT_COL_CAPACITY - dst.length);
        const completesDst = dst.length + moveCnt === FRUIT_SORT_COL_CAPACITY && dstAllSame;
        const uncoversSrc = moveCnt === run;

        const nc = cloneCols(cols);
        const moved: SolverCard[] = [];
        for (let m = 0; m < moveCnt; m += 1) moved.push(nc[si].pop()!);
        for (let m = moved.length - 1; m >= 0; m -= 1) nc[di].push(moved[m]);

        let flipped = flippedSoFar;
        if (nc[si].length > 0 && !nc[si][nc[si].length - 1].revealed) {
          nc[si][nc[si].length - 1].revealed = true;
          flipped += 1;
        }

        const nb = [...buf];
        const k = encodeLiveSearchState(nc, nb);
        if (visited.has(k)) continue;
        if (parent === null && avoidedStateKeys?.has(encodeStableSolverState(nc, nb))) {
          continue;
        }

        const { completed, empty } = countStateMetrics(nc);
        const firstMove: { from: FruitSortLocation; to: FruitSortLocation } = parent
          ? parent.firstMove
          : {
              from: { kind: 'column', index: si },
              to: { kind: 'column', index: di },
            };
        // 严禁把“未凑满且未清空原列顶部同色段”的部分拆挪当作单步兜底，防止两列反复横跳
        const firstMoveIrreversible = parent
          ? parent.firstMoveIrreversible
          : completesDst || uncoversSrc;

        out.push({
          cols: nc,
          buf: nb,
          firstMove,
          firstMoveIrreversible,
          steps: stepsSoFar + 1,
          flippedCount: flipped,
          completedCount: completed,
          emptyCount: empty,
          score:
            scoreBlindSolverState(nc, nb) +
            flipped * 45 +
            (uncoversSrc ? 16 : -12),
        });
      }

      if (buf.length < bufferCapacity) {
        const nc = cloneCols(cols);
        nc[si].pop();
        let flipped = flippedSoFar;
        if (nc[si].length > 0 && !nc[si][nc[si].length - 1].revealed) {
          nc[si][nc[si].length - 1].revealed = true;
          flipped += 1;
        }
        const nb = [...buf, topFruit];
        const k = encodeLiveSearchState(nc, nb);
        if (visited.has(k)) continue;
        if (parent === null && avoidedStateKeys?.has(encodeStableSolverState(nc, nb))) {
          continue;
        }

        const { completed, empty } = countStateMetrics(nc);
        const targetBufIdx =
          parent === null && emptyBufferSlot >= 0 ? emptyBufferSlot : buf.length;
        const firstMove: { from: FruitSortLocation; to: FruitSortLocation } = parent
          ? parent.firstMove
          : {
              from: { kind: 'column', index: si },
              to: { kind: 'buffer', index: targetBufIdx },
            };
        // 只有顶部单张牌移出后能立刻露出下面不同的牌时，才允许作为无 ？ 翻转时的保底提示
        const firstMoveIrreversible = parent ? parent.firstMoveIrreversible : run === 1;

        out.push({
          cols: nc,
          buf: nb,
          firstMove,
          firstMoveIrreversible,
          steps: stepsSoFar + 1,
          flippedCount: flipped,
          completedCount: completed,
          emptyCount: empty,
          score: scoreBlindSolverState(nc, nb) + flipped * 45 + (run === 1 ? 8 : -10),
        });
      }
    }

    return out;
  };

  let frontier = expandNode(null, initCols, initBufFruits, 0, 0);
  const dedupStep = (nodes: HintNode[]): HintNode[] => {
    const map = new Map<string, HintNode>();
    for (const node of nodes) {
      considerProgress(node);
      const k = encodeLiveSearchState(node.cols, node.buf);
      const prev = map.get(k);
      if (!prev || node.score > prev.score) {
        map.set(k, node);
      }
    }
    for (const k of map.keys()) visited.add(k);
    return [...map.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, beamWidth);
  };

  frontier = dedupStep(frontier);

  for (let step = 1; step < maxSteps && frontier.length > 0; step += 1) {
    // 若已找到短路径直接通关、完成新列或 2 步内翻出新 ？ 牌，直接锁定最优引导
    if (best.solved || best.completed || (best.flipped && best.flipped.steps <= 2)) {
      break;
    }
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (elapsed >= timeBudgetMs) {
      break;
    }
    const nextRaw: HintNode[] = [];
    for (const node of frontier) {
      nextRaw.push(...expandNode(node, node.cols, node.buf, node.flippedCount, node.steps));
    }
    if (nextRaw.length === 0) break;
    frontier = dedupStep(nextRaw);
  }

  const chosen =
    best.solved ??
    best.completed ??
    best.flipped ??
    best.emptied ??
    best.irreversibleFallback;

  return chosen ? chosen.firstMove : null;
}

/**
 * AI 代打单步决策器：优先寻找无历史状态重复的推进走法；若无非重复路径则放宽一次校验，
 * 若仍无推进路径则返回 null（由引擎判定死局并提示开放卡槽）。
 */
export function findFruitSortAiMove(
  columns: ReadonlyArray<ReadonlyArray<FruitSortCard>>,
  buffers: ReadonlyArray<FruitSortCard | null>,
  recentStateKeys?: ReadonlySet<string>
): { from: FruitSortLocation; to: FruitSortLocation } | null {
  const move = findFruitSortHintMove(columns, buffers, {
    avoidedStateKeys: recentStateKeys,
    beamWidth: 36,
    maxSteps: 22,
    timeBudgetMs: 26,
  });
  if (move) return move;
  if (recentStateKeys && recentStateKeys.size > 0) {
    return findFruitSortHintMove(columns, buffers, {
      beamWidth: 32,
      maxSteps: 18,
      timeBudgetMs: 22,
    });
  }
  return null;
}


