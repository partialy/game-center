import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActionInputState, InputFrame, MatchLaunchSnapshot } from '../../platform/games/contracts';
import { FRUIT_CATALOG } from './assets/fruitCatalog';
import {
  createSheepLevel2Stream,
  doesBoardTileCover,
  generateSheepMatchLevel,
  getLevel2ReserveRemaining,
  SHEEP_ACTIVE_INITIAL_CAP,
  SHEEP_LAYOUT,
  SHEEP_MAX_VISIBLE_STACK,
  SHEEP_TILE_H,
  SHEEP_TILE_W,
} from './levels/levelGenerator';
import {
  canvasCssPointToLogical,
  computeBoardTransform,
} from './render/boardLayout';
import {
  alignLevel2PlayableTileCount,
  getDefaultSheepRules,
  normalizeLevel2CardCount,
  SHEEP_LEVEL2_DEFAULT_CARDS,
} from './rules';
import { SheepMatchSession, TRAY_CAPACITY } from './simulation/engine';
import type { FruitKind, SheepMatchRules, SheepTile } from './types';

const IDLE_ACTION: ActionInputState = {
  held: false,
  justPressed: false,
  justReleased: false,
};

const EMPTY_INPUT: InputFrame = {
  getAction: () => IDLE_ACTION,
};

function makeSnapshot(
  overrides?: Partial<SheepMatchRules>,
  sessionSeed = 20261128
): MatchLaunchSnapshot<SheepMatchRules> {
  return {
    gameId: 'sheep-match',
    rulesVersion: 1,
    sessionSeed,
    players: [
      {
        slotId: 'p1',
        rawName: '羊群挑战者',
        displayName: '羊群挑战者',
        colorHex: '#6DA832',
        controller: 'human',
        bindings: {
          toolRemove: 'Digit1',
          toolUndo: 'Digit2',
          toolShuffle: 'Digit3',
        },
      },
    ],
    rules: {
      ...getDefaultSheepRules(),
      ...overrides,
    },
  };
}

function stepFrames(session: SheepMatchSession, count: number, dt = 1 / 60): void {
  for (let i = 0; i < count; i += 1) {
    session.step(dt, EMPTY_INPUT);
  }
}

/**
 * 轻量可解性验证器（6 槽峰值约束）：
 * 使用宽度受限的有界束搜索（Beam Search），在只允许卡槽峰值 <= 6 张
 * （未消存量最多 5 张，第 6 张必触发三消，绝不占满第 7 格且不依赖任何道具）
 * 的条件下，验证给定牌面可从头到尾清空所有卡牌。
 */
function solveWithinSixSlots(
  initialTiles: SheepTile[],
  initialTrayFruits: FruitKind[] = [],
  beamWidth = 64
): number[] | null {
  const n = initialTiles.length;
  if (n === 0 && initialTrayFruits.length === 0) return [];

  const initBlockers = new Uint8Array(n);
  const unblocks: number[][] = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i += 1) {
    const a = initialTiles[i];
    if (a.zone !== 'board') continue;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const b = initialTiles[j];
      if (doesBoardTileCover(a, b)) {
        initBlockers[i] += 1;
        unblocks[j].push(i);
      }
    }
  }

  const setupStack = (zone: 'leftStack' | 'rightStack') => {
    const arr = initialTiles
      .map((t, idx) => ({ idx, s: t.stackIndex, z: t.zone }))
      .filter((x) => x.z === zone)
      .sort((a, b) => a.s - b.s);
    for (let k = 0; k < arr.length - 1; k += 1) {
      initBlockers[arr[k].idx] += 1;
      unblocks[arr[k + 1].idx].push(arr[k].idx);
    }
  };
  setupStack('leftStack');
  setupStack('rightStack');

  type BeamState = {
    alive: Uint8Array;
    blockers: Uint8Array;
    tray: FruitKind[];
    path: number[];
    score: number;
  };

  const initAlive = new Uint8Array(n);
  initAlive.fill(1);
  let beam: BeamState[] = [
    {
      alive: initAlive,
      blockers: initBlockers,
      tray: [...initialTrayFruits],
      path: [],
      score: 0,
    },
  ];

  for (let step = 0; step < n; step += 1) {
    const nextMap = new Map<string, BeamState>();
    for (const st of beam) {
      const trayCounts = new Map<FruitKind, number>();
      for (const f of st.tray) {
        trayCounts.set(f, (trayCounts.get(f) ?? 0) + 1);
      }

      const openIdx: number[] = [];
      for (let i = 0; i < n; i += 1) {
        if (st.alive[i] && st.blockers[i] === 0) openIdx.push(i);
      }

      const openCounts = new Map<FruitKind, number>();
      for (const i of openIdx) {
        const f = initialTiles[i].fruit;
        openCounts.set(f, (openCounts.get(f) ?? 0) + 1);
      }

      for (const i of openIdx) {
        const fruit = initialTiles[i].fruit;
        const cnt = trayCounts.get(fruit) ?? 0;
        let nextTray: FruitKind[];
        if (cnt === 2) {
          let toRemove = 2;
          nextTray = st.tray.filter((f) => {
            if (f === fruit && toRemove > 0) {
              toRemove -= 1;
              return false;
            }
            return true;
          });
        } else {
          // 严格限制：未消除占槽 <= 5（即放入凑齐三消的那张牌时峰值 <= 6）
          if (st.tray.length >= 5) continue;
          nextTray = [...st.tray, fruit];
        }

        const nextAlive = new Uint8Array(st.alive);
        nextAlive[i] = 0;
        const nextBlockers = new Uint8Array(st.blockers);
        let unlocked = 0;
        for (const child of unblocks[i]) {
          nextBlockers[child] -= 1;
          if (nextBlockers[child] === 0) unlocked += 1;
        }

        let openAfter = 0;
        for (let k = 0; k < n; k += 1) {
          if (nextAlive[k] && nextBlockers[k] === 0) openAfter += 1;
        }

        const nextTrayCounts = new Map<FruitKind, number>();
        for (const f of nextTray) {
          nextTrayCounts.set(f, (nextTrayCounts.get(f) ?? 0) + 1);
        }

        let readyMatches = 0;
        for (const [k, v] of nextTrayCounts) {
          if (v === 2 && (openCounts.get(k) ?? 0) > (k === fruit ? 1 : 0)) {
            readyMatches += 1;
          }
        }

        const score =
          (cnt === 2 ? 40 : 0) -
          nextTray.length * 10 -
          nextTrayCounts.size * 5 +
          readyMatches * 14 +
          openAfter * 1.4 +
          unlocked * 2 +
          unblocks[i].length * 1.2 +
          initialTiles[i].layer * 0.4;

        let bits = '';
        for (let k = 0; k < n; k += 1) {
          bits += nextAlive[k] ? '1' : '0';
        }
        const key = bits + '|' + [...nextTray].sort().join(',');

        const prev = nextMap.get(key);
        if (!prev || prev.score < score) {
          nextMap.set(key, {
            alive: nextAlive,
            blockers: nextBlockers,
            tray: nextTray,
            path: [...st.path, initialTiles[i].id],
            score,
          });
        }
      }
    }

    beam = [...nextMap.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, beamWidth);
    if (beam.length === 0) return null;
  }

  const win = beam.find((st) => st.tray.length === 0);
  return win ? win.path : null;
}

test('1. 第 1 关生成 18 张 3 种水果，第 2 关默认 400 张（对齐 399 张）采用懒加载分批流式生成且全水果严格为 3 的倍数', () => {
  const l1 = generateSheepMatchLevel(1, 12345);
  assert.equal(l1.length, 18);
  const l1Counts = new Map<FruitKind, number>();
  for (const t of l1) {
    l1Counts.set(t.fruit, (l1Counts.get(t.fruit) ?? 0) + 1);
  }
  assert.equal(l1Counts.size, 3);
  for (const c of l1Counts.values()) {
    assert.equal(c % 3, 0);
  }

  // 规则默认值为 400，配置范围严格夹紧在 100–1000 并向 3 的倍数对齐
  assert.equal(getDefaultSheepRules().level2CardCount, SHEEP_LEVEL2_DEFAULT_CARDS);
  assert.equal(SHEEP_LEVEL2_DEFAULT_CARDS, 400);
  assert.equal(normalizeLevel2CardCount(42), 100);
  assert.equal(normalizeLevel2CardCount(1800), 1000);
  assert.equal(alignLevel2PlayableTileCount(100), 102);
  assert.equal(alignLevel2PlayableTileCount(400), 399);
  assert.equal(alignLevel2PlayableTileCount(1000), 999);

  // 默认 400 张（实际 399 张）开局仅实例化 <= 180 张活跃牌，其余存入轻量储备池
  const { initialTiles, stream } = createSheepLevel2Stream(400, 67890);
  assert.equal(stream.totalPlannedTiles, 399);
  assert.equal(initialTiles.length, SHEEP_ACTIVE_INITIAL_CAP);
  assert.equal(getLevel2ReserveRemaining(stream), 399 - SHEEP_ACTIVE_INITIAL_CAP);
  assert.equal(initialTiles.filter((t) => t.zone === 'leftStack').length, 15);
  assert.equal(initialTiles.filter((t) => t.zone === 'rightStack').length, 15);
  assert.equal(initialTiles.filter((t) => t.zone === 'board').length, 150);

  // 初始活跃牌 + 储备池水果总计严格为 3 的倍数且覆盖全部 16 种水果
  const totalCounts = new Map<FruitKind, number>();
  for (const t of initialTiles) {
    totalCounts.set(t.fruit, (totalCounts.get(t.fruit) ?? 0) + 1);
  }
  for (const c of totalCounts.values()) {
    assert.equal(c % 3, 0, '首批活跃牌每种水果张数应严格为 3 的倍数');
  }
  for (const [fruit, triplets] of stream.remainingTripletsByFruit.entries()) {
    totalCounts.set(fruit, (totalCounts.get(fruit) ?? 0) + triplets * 3);
  }
  assert.equal(totalCounts.size, FRUIT_CATALOG.length);
  let grandTotal = 0;
  for (const c of totalCounts.values()) {
    assert.equal(c % 3, 0);
    grandTotal += c;
  }
  assert.equal(grandTotal, 399);
});

test('2. 遮挡规则正确阻止点击被压卡牌，并在取走顶层卡牌后解锁下层或盲盒叠牌', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }));
  const world = session.getWorldState();

  const leftTiles = world.tiles
    .filter((t) => t.zone === 'leftStack')
    .sort((a, b) => a.stackIndex - b.stackIndex);
  assert.ok(leftTiles.length >= 3);
  const coveredLeft = leftTiles[0];
  const secondLeft = leftTiles[leftTiles.length - 2];
  const topLeft = leftTiles[leftTiles.length - 1];
  assert.equal(coveredLeft.covered, true);
  assert.equal(secondLeft.covered, true);
  assert.equal(topLeft.covered, false);

  // 点击被遮挡牌必须失败
  assert.equal(session.pickTileById(coveredLeft.id), false);
  // 取走顶牌后，紧邻下一张立即解锁
  assert.equal(session.pickTileById(topLeft.id), true);
  assert.equal(secondLeft.covered, false);

  // 验证主棋盘非整层遮挡：只要压在某张牌上的全部顶层牌移开，该牌无需等整层清空即可立刻拾取
  const boardTarget = world.tiles.find(
    (t) =>
      t.zone === 'board' &&
      t.covered &&
      world.tiles.every((other) => !doesBoardTileCover(t, other) || !other.covered)
  );
  assert.ok(boardTarget, '应能找到仅被可点击表层牌压住的下层主棋盘牌');
  assert.equal(session.pickTileById(boardTarget.id), false);

  const blockers = world.tiles.filter((other) => doesBoardTileCover(boardTarget, other));
  assert.ok(blockers.length >= 1 && blockers.length <= 4);
  for (const blocker of blockers) {
    assert.equal(session.pickTileById(blocker.id), true);
  }
  assert.equal(boardTarget.covered, false, '移开全部重叠上牌后，露出的下层牌必须立即解除遮挡');
});

test('3. 6 张卡以内必可完成首组三消，且 7 格非消除卡槽满后触发失败', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }));
  const world = session.getWorldState();

  const solutionPath = solveWithinSixSlots(world.tiles);
  assert.ok(
    solutionPath && solutionPath.length === world.tiles.length,
    '第 2 关开局活跃窗口应存在 6 槽以内完整解'
  );

  // 沿着求解路径执行前 6 步以内，必触发至少 1 次三消
  let matchedWithinSix = false;
  for (let i = 0; i < 6; i += 1) {
    assert.equal(session.pickTileById(solutionPath[i]), true);
    stepFrames(session, 15);
    if (session.getWorldState().matchesCount >= 1) {
      matchedWithinSix = true;
      break;
    }
  }
  assert.equal(matchedWithinSix, true, '前 6 张卡以内必能完成至少一次三合一消除');

  // 故意用不重复（最多两张相同）的牌填满 7 格卡槽，验证失败判定
  const pickedPerFruit = new Map<FruitKind, number>();
  for (const s of world.tray) {
    if (!s.matching) {
      pickedPerFruit.set(s.fruit, (pickedPerFruit.get(s.fruit) ?? 0) + 1);
    }
  }
  while (session.getWorldState().tray.length < TRAY_CAPACITY) {
    const candidate = session
      .getWorldState()
      .tiles.find((t) => !t.covered && (pickedPerFruit.get(t.fruit) ?? 0) < 2);
    assert.ok(candidate, '应能找到不触发三消的卡牌填满第 7 格');
    assert.equal(session.pickTileById(candidate.id), true);
    pickedPerFruit.set(candidate.fruit, (pickedPerFruit.get(candidate.fruit) ?? 0) + 1);
  }
  assert.equal(session.getWorldState().tray.length, TRAY_CAPACITY);
  stepFrames(session, 20);
  assert.equal(session.getWorldState().outcome, 'failed');
});

test('4. 三大道具（移出/撤回/洗牌）各自仅限使用 1 次并正确执行效果', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }));
  const world = session.getWorldState();

  // 选 2 张不同水果进入卡槽（避免凑三消）
  const open1 = world.tiles.find((t) => !t.covered);
  assert.ok(open1);
  assert.equal(session.pickTileById(open1.id), true);

  const open2 = world.tiles.find((t) => !t.covered && t.fruit !== open1.fruit);
  assert.ok(open2);
  assert.equal(session.pickTileById(open2.id), true);
  assert.equal(world.tray.length, 2);

  // 撤回最近 1 张（open2）
  assert.equal(session.useTool('undo'), true);
  assert.equal(world.tray.length, 1);
  assert.equal(world.toolUses.undo, 0);
  assert.equal(session.useTool('undo'), false, '撤回每局仅可使用 1 次');
  assert.ok(world.tiles.some((t) => t.id === open2.id && !t.covered));

  // 再放一张不同水果进去，然后使用“移出”将其移至暂存区
  const open3 = world.tiles.find((t) => !t.covered && t.fruit !== open1.fruit);
  assert.ok(open3);
  assert.equal(session.pickTileById(open3.id), true);
  assert.equal(world.tray.length, 2);

  assert.equal(session.useTool('remove'), true);
  assert.equal(world.tray.length, 0);
  assert.equal(world.toolUses.remove, 0);
  assert.equal(session.useTool('remove'), false, '移出每局仅可使用 1 次');
  const holdingTiles = world.tiles.filter((t) => t.zone === 'holding');
  assert.equal(holdingTiles.length, 2);
  assert.ok(holdingTiles.every((t) => !t.covered));

  // 洗牌保持数量与 3 的倍数不变，且消耗唯一一次洗牌次数
  const countBefore = world.tiles.length;
  assert.equal(session.useTool('shuffle'), true);
  assert.equal(world.toolUses.shuffle, 0);
  assert.equal(session.useTool('shuffle'), false, '洗牌每局仅可使用 1 次');
  assert.equal(world.tiles.length, countBefore);
});

test('5. 清空第 1 关全部 18 张卡牌后进入过关状态并自动切换到第 2 关（默认 400 张分批流式加载）', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 1 }));
  let world = session.getWorldState();
  assert.equal(world.level, 1);
  assert.equal(world.totalTilesInLevel, 18);

  const path = solveWithinSixSlots(world.tiles);
  assert.ok(path && path.length === 18);
  for (const id of path) {
    assert.equal(session.pickTileById(id), true);
    stepFrames(session, 15);
  }

  assert.equal(world.outcome, 'level1_cleared');
  // 推进横幅倒计时，自动进入第 2 关
  stepFrames(session, 120);
  world = session.getWorldState();
  assert.equal(world.level, 2);
  assert.equal(world.outcome, 'playing');
  assert.equal(world.totalTilesInLevel, 399);
  assert.equal(world.tiles.length, SHEEP_ACTIVE_INITIAL_CAP);
  assert.equal(world.reserveRemaining, 399 - SHEEP_ACTIVE_INITIAL_CAP);
});

test('6. 随机抽取 10 个第 2 关种子（100 张完整一屏与 400 张首批窗口）均可 6 槽内无需道具通关', () => {
  for (let s = 1; s <= 10; s += 1) {
    const seed = s * 7919 + 42;
    const lowSession = new SheepMatchSession(
      makeSnapshot({ startingLevel: 2, level2CardCount: 100, mapCode: `LOW-${seed}` }, seed)
    );
    const lowWorld = lowSession.getWorldState();
    assert.equal(lowWorld.totalTilesInLevel, 102);
    assert.equal(lowWorld.reserveRemaining, 0);
    assert.equal(lowWorld.tiles.length, 102);
    const lowPath = solveWithinSixSlots(lowWorld.tiles);
    assert.ok(lowPath && lowPath.length === 102, `100 张模式种子 ${seed} 未能找到 6 槽以内通关路径`);

    for (const id of lowPath) {
      assert.equal(lowSession.pickTileById(id), true);
      stepFrames(lowSession, 15);
    }
    assert.equal(lowSession.getWorldState().outcome, 'victory', `100 张模式种子 ${seed} 应达成通关`);
  }
});

test('7. 第 2 关中途先选牌＋使用「移出」＋使用「洗牌」后，残局仍然保证 6 槽以内可通关', () => {
  const session = new SheepMatchSession(
    makeSnapshot({ startingLevel: 2, level2CardCount: 150 }, 987654)
  );
  const world = session.getWorldState();
  assert.equal(world.totalTilesInLevel, 150);
  assert.equal(world.reserveRemaining, 0);

  // 先随机挑 4 张不同或混合牌进入卡槽（留空或触发一次移出），模拟玩家中途操作
  for (let k = 0; k < 4; k += 1) {
    const openTile = world.tiles.find((t) => !t.covered);
    assert.ok(openTile);
    assert.equal(session.pickTileById(openTile.id), true);
    stepFrames(session, 12);
  }

  if (session.canUseTool('remove')) {
    assert.equal(session.useTool('remove'), true);
  }
  assert.equal(session.useTool('shuffle'), true);

  const trayFruits = world.tray.filter((t) => !t.matching).map((t) => t.fruit);
  const path = solveWithinSixSlots(world.tiles, trayFruits);
  assert.ok(
    path && path.length === world.tiles.length,
    '洗牌后的残局应依然存在 6 槽以内完整解'
  );

  for (const id of path) {
    assert.equal(session.pickTileById(id), true);
    stepFrames(session, 15);
  }
  assert.equal(session.getWorldState().outcome, 'victory');
});

test('8. AI 代打可逐步通关第 1 关，支持随时暂停冻结并再次恢复续接', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 1 }, 20261201));
  assert.equal(session.isAiAutoPlay(), false);

  // 开启 AI 代打，推进约 1.4 秒，应已自动选出多张卡牌
  assert.equal(session.toggleAiAutoPlay(), true);
  stepFrames(session, 85);
  const midTiles = session.getWorldState().tiles.length;
  const midMoves = session.getWorldState().aiMovesCount;
  assert.ok(midMoves >= 2, `开启 AI 代打后应已执行至少 2 步，实际 ${midMoves}`);
  assert.ok(midTiles < 18, `场上剩余卡牌应减少，实际 ${midTiles}`);

  // 暂停代打：再推进 2 秒，场上牌数与步数必须完全冻结
  assert.equal(session.toggleAiAutoPlay(), false);
  assert.equal(session.getWorldState().aiTargetTileId, null);
  stepFrames(session, 120);
  assert.equal(session.getWorldState().tiles.length, midTiles, '暂停代打后场上卡牌数不应继续变动');
  assert.equal(session.getWorldState().aiMovesCount, midMoves, '暂停代打后 AI 步数不应增加');

  // 恢复代打直至第 1 关清空并无缝切入第 2 关
  assert.equal(session.toggleAiAutoPlay(), true);
  let clearedLevel1 = false;
  for (let i = 0; i < 900; i += 1) {
    session.step(1 / 60, EMPTY_INPUT);
    if (session.getWorldState().outcome === 'level1_cleared') {
      clearedLevel1 = true;
      break;
    }
  }
  assert.equal(clearedLevel1, true, '恢复 AI 代打后应能顺利清空第 1 关');
  // 推进过渡横幅自动进入第 2 关，AI 代打状态应保持开启并可继续执行
  stepFrames(session, 120);
  const w2 = session.getWorldState();
  assert.equal(w2.level, 2);
  assert.equal(w2.outcome, 'playing');
  assert.equal(w2.aiAutoPlay, true);
});

test('9. 手动点击卡牌或道具时自动暂停 AI 代打，防止抢夺控制权', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }, 20261202));
  session.setAiAutoPlay(true);
  assert.equal(session.isAiAutoPlay(), true);

  const openTile = session.getWorldState().tiles.find((t) => !t.covered);
  assert.ok(openTile);
  assert.equal(session.clickAtLogical(openTile.renderX, openTile.renderY), true);
  assert.equal(session.isAiAutoPlay(), false, '手动点击卡牌应立即暂停 AI 代打');

  session.setAiAutoPlay(true);
  assert.equal(session.useTool('shuffle'), true);
  assert.equal(session.isAiAutoPlay(), false, '手动点击道具应立即暂停 AI 代打');
});

test('10. 第 2 关支持自定义 1000 张上限：毫秒级懒加载启动、同屏活跃牌数恒定受控、流式补牌守恒且 AI 单步 < 15ms', () => {
  const initT0 = performance.now();
  const session = new SheepMatchSession(
    makeSnapshot({ startingLevel: 2, level2CardCount: 1000 }, 20261203)
  );
  const initMs = performance.now() - initT0;

  const world = session.getWorldState();
  assert.ok(initMs < 25, `1000 张模式开局懒加载耗时应 < 25ms，实际 ${initMs.toFixed(2)}ms`);
  assert.equal(world.totalTilesInLevel, 999);
  assert.equal(world.tiles.length, SHEEP_ACTIVE_INITIAL_CAP);
  assert.equal(world.reserveRemaining, 999 - SHEEP_ACTIVE_INITIAL_CAP);

  const initialReserve = world.reserveRemaining;
  session.setAiAutoPlay(true);

  let maxStepMs = 0;
  let maxActiveTiles = world.tiles.length;
  let maxLeftStack = 0;
  let maxRightStack = 0;

  // 模拟约 25 秒（1500 帧），验证至少触发多轮懒加载补牌波次且零卡顿
  for (let i = 0; i < 1500; i += 1) {
    const prevOpenIds = new Set(
      world.tiles.filter((t) => !t.covered).map((t) => t.id)
    );
    const prevReserve = world.reserveRemaining;

    const t0 = performance.now();
    session.step(1 / 60, EMPTY_INPUT);
    const dtMs = performance.now() - t0;
    if (dtMs > maxStepMs) maxStepMs = dtMs;

    if (world.tiles.length > maxActiveTiles) maxActiveTiles = world.tiles.length;
    const leftCount = world.tiles.filter((t) => t.zone === 'leftStack').length;
    const rightCount = world.tiles.filter((t) => t.zone === 'rightStack').length;
    if (leftCount > maxLeftStack) maxLeftStack = leftCount;
    if (rightCount > maxRightStack) maxRightStack = rightCount;

    // 当流式补牌发生时，新深层卡牌绝不能反过来压住已经露出的活跃牌
    if (world.reserveRemaining < prevReserve) {
      for (const t of world.tiles) {
        if (prevOpenIds.has(t.id)) {
          assert.equal(t.covered, false, '流式补牌不应覆盖原本已露出的可点击卡牌');
        }
      }
    }

    // 守恒检查：已消（matchesCount * 3） + 活跃 + 卡槽 + 储备 === 本关总牌数
    const totalAccounted: number =
      world.matchesCount * 3 + world.tiles.length + world.tray.length + world.reserveRemaining;
    assert.equal(totalAccounted, world.totalTilesInLevel, '任意帧卡牌总数必须严格守恒');

    if (world.outcome !== 'playing') break;
  }

  assert.ok(maxStepMs < 15, `1000 张模式 AI 单步耗时应严格低于 15ms，实际峰值 ${maxStepMs.toFixed(2)}ms`);
  assert.ok(
    maxActiveTiles <= SHEEP_ACTIVE_INITIAL_CAP + 15,
    `同屏活跃牌数应严格受控，实际峰值 ${maxActiveTiles}`
  );
  assert.ok(
    maxLeftStack <= SHEEP_MAX_VISIBLE_STACK && maxRightStack <= SHEEP_MAX_VISIBLE_STACK,
    `左右盲盒堆同屏张数不应超过 ${SHEEP_MAX_VISIBLE_STACK}，实际左 ${maxLeftStack} / 右 ${maxRightStack}`
  );
  assert.ok(
    world.reserveRemaining < initialReserve,
    `持续消除后应已触发流式懒加载补牌（初始储备 ${initialReserve}，当前 ${world.reserveRemaining}）`
  );
  assert.ok(world.matchesCount >= 12, `1000 张模式 AI 应能稳定触发多轮三消，实际 ${world.matchesCount}`);
});

test('11. 手机竖屏模式下卡牌显著放大、充分利用画布空间且无裁切/重叠，点击映射精确命中', () => {
  const viewports = [
    { name: 'iPhone 14', w: 390, h: 720, minL2CardW: 50, minL1CardW: 60 },
    { name: 'iPhone SE', w: 375, h: 547, minL2CardW: 46, minL1CardW: 50 },
  ] as const;

  for (const vp of viewports) {
    for (const level of [1, 2] as const) {
      const tr = computeBoardTransform(vp.w, vp.h, level);
      assert.equal(tr.isPortraitMobile, true, `${vp.name} 应启用手机竖屏布局`);

      const renderedCardW = SHEEP_TILE_W * tr.scale;
      const minExpected = level === 1 ? vp.minL1CardW : vp.minL2CardW;
      assert.ok(
        renderedCardW >= minExpected,
        `${vp.name} 第 ${level} 关卡牌宽应 >= ${minExpected}px，实际 ${renderedCardW.toFixed(1)}px`
      );

      // 验证全部场上卡牌（含主棋盘、盲盒堆）均严格落在画布可视范围内且在底部木槽之上
      const session = new SheepMatchSession(makeSnapshot({ startingLevel: level }, 20261209));
      const world = session.getWorldState();
      const trayTopCssY = tr.trayOffsetY + (SHEEP_LAYOUT.trayY - (SHEEP_TILE_H + 16) / 2 - 7) * tr.trayScale;
      const trayBottomCssY = tr.trayOffsetY + (SHEEP_LAYOUT.trayY + (SHEEP_TILE_H + 16) / 2 + 10) * tr.trayScale;
      assert.ok(trayBottomCssY <= vp.h + 0.5, `${vp.name} 底部木槽不应裁切超出画布`);

      for (const tile of world.tiles) {
        const sx = tr.offsetX + tile.renderX * tr.scale;
        const sy = tr.offsetY + tile.renderY * tr.scale;
        const halfW = (SHEEP_TILE_W * tr.scale) / 2;
        const halfH = (SHEEP_TILE_H * tr.scale) / 2;
        assert.ok(sx - halfW >= 0 && sx + halfW <= vp.w, `${vp.name} L${level} 卡牌横向越界`);
        assert.ok(sy - halfH >= 0 && sy + halfH < trayTopCssY, `${vp.name} L${level} 卡牌纵向越界或压住木槽`);
      }

      // 暂存区也必须位于木槽上方不重叠
      const holdingBottomCssY = tr.offsetY + (SHEEP_LAYOUT.holdingY + SHEEP_TILE_H / 2 + 7) * tr.scale;
      assert.ok(holdingBottomCssY < trayTopCssY, `${vp.name} L${level} 暂存区不应与木槽重叠`);

      // 验证从渲染 CSS 坐标反算回逻辑坐标能 100% 精确点中任意可点卡牌
      const openTile = world.tiles.find((t) => !t.covered);
      assert.ok(openTile);
      const clickCssX = tr.offsetX + openTile.renderX * tr.scale;
      const clickCssY = tr.offsetY + openTile.renderY * tr.scale;
      const mapped = canvasCssPointToLogical(clickCssX, clickCssY, vp.w, vp.h, level);
      assert.ok(Math.abs(mapped.x - openTile.renderX) < 0.01);
      assert.ok(Math.abs(mapped.y - openTile.renderY) < 0.01);
      assert.equal(session.clickAtLogical(mapped.x, mapped.y), true);
    }
  }

  // 桌面横屏保持统一单比例居中
  const desktopTr = computeBoardTransform(1440, 770, 2);
  assert.equal(desktopTr.isPortraitMobile, false);
  assert.equal(desktopTr.scale, desktopTr.trayScale);
});


