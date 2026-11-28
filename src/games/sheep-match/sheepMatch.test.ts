import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActionInputState, InputFrame, MatchLaunchSnapshot } from '../../platform/games/contracts';
import { FRUIT_CATALOG } from './assets/fruitCatalog';
import {
  doesBoardTileCover,
  generateSheepMatchLevel,
} from './levels/levelGenerator';
import { getDefaultSheepRules } from './rules';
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

test('1. 第 1 关生成 18 张 3 种水果，第 2 关生成 225 张（189 棋盘 + 左右各 18 盲盒）且全水果数量严格为 3 的倍数', () => {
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

  const l2 = generateSheepMatchLevel(2, 67890);
  assert.equal(l2.length, 225);
  assert.equal(l2.filter((t) => t.zone === 'board').length, 189);
  assert.equal(l2.filter((t) => t.zone === 'leftStack').length, 18);
  assert.equal(l2.filter((t) => t.zone === 'rightStack').length, 18);

  const l2Counts = new Map<FruitKind, number>();
  for (const t of l2) {
    l2Counts.set(t.fruit, (l2Counts.get(t.fruit) ?? 0) + 1);
  }
  assert.equal(l2Counts.size, FRUIT_CATALOG.length);
  for (const c of l2Counts.values()) {
    assert.equal(c % 3, 0);
  }
});

test('2. 遮挡规则正确阻止点击被压卡牌，并在取走顶层卡牌后解锁下层或盲盒叠牌', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }));
  const world = session.getWorldState();

  // 左侧盲盒堆仅 stackIndex = 17（最前面）未遮挡
  const coveredLeft = world.tiles.find((t) => t.zone === 'leftStack' && t.stackIndex === 0);
  const topLeft = world.tiles.find((t) => t.zone === 'leftStack' && t.stackIndex === 17);
  const secondLeft = world.tiles.find((t) => t.zone === 'leftStack' && t.stackIndex === 16);
  assert.ok(coveredLeft && topLeft && secondLeft);
  assert.equal(coveredLeft.covered, true);
  assert.equal(secondLeft.covered, true);
  assert.equal(topLeft.covered, false);

  // 点击被遮挡牌必须失败
  assert.equal(session.pickTileById(coveredLeft.id), false);
  // 取走顶牌后，第 16 张立即解锁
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
  assert.ok(solutionPath && solutionPath.length === 225, '第 2 关开局应存在 6 槽以内完整解');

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

test('5. 清空第 1 关全部 18 张卡牌后进入过关状态并自动切换到第 2 关', () => {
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
  assert.equal(world.tiles.length, 225);
});

test('6. 随机抽取 10 个第 2 关种子均可全程在 6 槽内无需任何道具通关（绝不死局卡死）', () => {
  for (let s = 1; s <= 10; s += 1) {
    const seed = s * 7919 + 42;
    const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2, mapCode: `SEED-${seed}` }, seed));
    const world = session.getWorldState();
    const path = solveWithinSixSlots(world.tiles);
    assert.ok(path && path.length === 225, `第 2 关种子 ${seed} 未能找到 6 槽以内通关路径`);

    for (const id of path) {
      assert.equal(session.pickTileById(id), true);
      stepFrames(session, 15);
    }
    assert.equal(session.getWorldState().outcome, 'victory', `第 2 关种子 ${seed} 应达成通关`);
  }
});

test('7. 第 2 关中途先选牌＋使用「移出」＋使用「洗牌」后，残局仍然保证 6 槽以内可通关', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }, 987654));
  const world = session.getWorldState();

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

test('10. 第 2 关（225 张牌）AI 代打单步决策耗时严格低于 15ms（零卡顿）并能稳定推进消除', () => {
  const session = new SheepMatchSession(makeSnapshot({ startingLevel: 2 }, 20261203));
  session.setAiAutoPlay(true);

  let maxStepMs = 0;
  for (let i = 0; i < 600; i += 1) {
    const t0 = performance.now();
    session.step(1 / 60, EMPTY_INPUT);
    const dtMs = performance.now() - t0;
    if (dtMs > maxStepMs) maxStepMs = dtMs;
    if (session.getWorldState().outcome !== 'playing') break;
  }

  const world = session.getWorldState();
  assert.ok(maxStepMs < 15, `第 2 关 AI 单步耗时应严格低于 15ms，实际峰值 ${maxStepMs.toFixed(2)}ms`);
  assert.ok(world.aiMovesCount >= 18, `10 秒模拟内应稳定推进至少 18 步，实际 ${world.aiMovesCount}`);
  assert.ok(world.matchesCount >= 4, `第 2 关 AI 应能稳定触发多组三消，实际 ${world.matchesCount}`);
});

