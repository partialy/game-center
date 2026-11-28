import assert from 'node:assert/strict';
import test from 'node:test';
import type { InputFrame } from '../../platform/games/contracts';
import {
  FRUIT_SORT_BUFFER_COUNT,
  FRUIT_SORT_COL_CAPACITY,
  FRUIT_SORT_COLS,
  FRUIT_SORT_FRUIT_TYPES,
  FRUIT_SORT_MAX_BUFFER_SLOTS,
  FRUIT_SORT_TOTAL_CARDS,
  computeBufferSlotLayout,
  findFruitSortHintMove,
  generateFruitSortDeal,
  hasAnyLegalFruitSortMove,
  hasInitialMatchingTriple,
  isColumnComplete,
  isFruitSortBoardDeadlocked,
  isFruitSortDealSolvable,
} from './levels/dealGenerator';
import {
  getDefaultFruitSortRules,
  migrateFruitSortRules,
  validateFruitSortRules,
} from './rules';
import { FruitSortSession } from './simulation/engine';
import type { FruitKind } from '../sheep-match/types';
import type { FruitSortCard, FruitSortRules } from './types';

function makeSnapshot(
  mapCode = 'SORT-1001',
  seed = 1001,
  ruleOverrides: Partial<FruitSortRules> = {}
) {
  return {
    gameId: 'fruit-sort',
    rulesVersion: 2,
    rules: {
      ...getDefaultFruitSortRules(),
      mapCode,
      ...ruleOverrides,
    },
    players: [
      {
        slotId: 'p1' as const,
        displayName: '玩家 1',
        rawName: '玩家 1',
        colorHex: '#2563EB',
        bindings: { undoMove: 'Digit1', showHint: 'Digit2', toggleAiPlay: 'Digit3' },
        controller: 'human' as const,
      },
    ],
    sessionSeed: seed,
  };
}

function makeCard(id: number, fruit: FruitKind, revealed = true): FruitSortCard {
  return {
    id,
    fruit,
    revealed,
    renderX: 0,
    renderY: 0,
    flipFlash: 0,
  };
}

test('水果排对开局生成 10 列 × 9 张 = 90 张牌（9 种水果各 10 张），首张恒明牌且含 ？ 盲牌', () => {
  const columns = generateFruitSortDeal(4242, 'standard');
  assert.equal(columns.length, FRUIT_SORT_COLS);

  const counts = new Map<FruitKind, number>();
  let revealedCount = 0;
  let hiddenCount = 0;

  for (const col of columns) {
    assert.equal(col.length, 9);
    assert.equal(col[col.length - 1].revealed, true, '每列最顶部卡牌必须可见');
    assert.equal(isColumnComplete(col), false);
    for (const card of col) {
      counts.set(card.fruit, (counts.get(card.fruit) ?? 0) + 1);
      if (card.revealed) revealedCount += 1;
      else hiddenCount += 1;
    }
  }

  assert.equal(revealedCount + hiddenCount, FRUIT_SORT_TOTAL_CARDS);
  assert.equal(counts.size, FRUIT_SORT_FRUIT_TYPES);
  for (const [, count] of counts) {
    assert.equal(count, FRUIT_SORT_COL_CAPACITY);
  }
  assert.ok(revealedCount > FRUIT_SORT_COLS, '除每列顶部外应有部分随机可见牌');
  assert.ok(hiddenCount > 20, '应包含较多 ？ 号未知盲牌');
  assert.equal(hasInitialMatchingTriple(columns), true, '开局至少存在一组 3 张相同水果的可行组合');
});

test('连续同种明牌可批量合并，卡槽暂存、自动翻开 ？ 牌与撤回完整还原', () => {
  const session = new FruitSortSession(makeSnapshot('SORT-TEST', 77));
  const world = session.getWorldState();

  // 手动构造一盘可控牌面用于精确验证移动、翻牌与撤回逻辑
  world.columns = [
    [makeCard(1, 'apple', false), makeCard(2, 'banana', true), makeCard(3, 'banana', true)],
    [makeCard(4, 'banana', true)],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
  ];
  world.buffers = [null, null];
  world.undoStack = [];
  world.movesCount = 0;
  world.outcome = 'playing';

  // 列 0 顶部连续 2 张 banana 可一起移动到列 1
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'column', index: 1 }), true);

  assert.equal(world.columns[0].length, 1);
  assert.equal(world.columns[0][0].revealed, true, '前面移走后，原本的 ？ 牌应自动翻开');
  assert.equal(world.columns[1].length, 3);
  assert.equal(world.movesCount, 1);

  // 将列 0 剩下的 apple 移至暂存卡槽 0
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'buffer', index: 0 }), true);
  assert.equal(world.columns[0].length, 0);
  assert.equal(world.buffers[0]?.fruit, 'apple');

  // 撤回两次后应精确恢复 ？ 牌隐藏状态与 2 张 banana 原位
  assert.equal(session.undoLastMove(), true);
  assert.equal(world.buffers[0], null);
  assert.equal(world.columns[0].length, 1);
  assert.equal(world.columns[0][0].revealed, true);

  assert.equal(session.undoLastMove(), true);
  assert.equal(world.columns[0].length, 3);
  assert.equal(world.columns[0][0].revealed, false, '撤回翻牌步后应恢复为 ？ 未知态');
  assert.equal(world.columns[1].length, 1);
  assert.equal(world.movesCount, 0);
});

test('提示寻路、卡槽归位、死局判定与全列集齐胜利判定正确', () => {
  const session = new FruitSortSession(makeSnapshot('SORT-HINT', 88));
  const world = session.getWorldState();

  const nineFruits: FruitKind[] = [
    'apple',
    'banana',
    'cherry',
    'orange',
    'grape',
    'lemon',
    'peach',
    'strawberry',
    'watermelon',
  ];

  // 构造差 1 张卡槽即可通关的局面
  world.columns = nineFruits.map((fruit, colIdx) => {
    const len = colIdx === 8 ? 9 : 10;
    return Array.from({ length: len }, (_, r) =>
      makeCard(colIdx * 10 + r + 1, fruit, true)
    );
  });
  world.columns.push([]);
  world.buffers = [makeCard(999, 'watermelon', true), null];
  world.outcome = 'playing';

  const hint = findFruitSortHintMove(world.columns, world.buffers);
  assert.ok(hint);
  assert.equal(hint.from.kind, 'buffer');
  assert.equal(hint.to.kind, 'column');
  assert.equal(hint.to.index, 8);

  assert.equal(session.clickLocation(hint.from), true);
  assert.equal(session.clickLocation(hint.to), true);
  assert.equal(world.completedColumns, 9);
  assert.equal(world.outcome, 'victory');

  // 验证无路可走时触发死局 failed
  const deadCols = Array.from({ length: FRUIT_SORT_COLS }, (_, c) =>
    Array.from({ length: FRUIT_SORT_COL_CAPACITY }, (__, r) =>
      makeCard(c * 10 + r + 1, r % 2 === 0 ? 'apple' : 'banana', true)
    )
  );
  const fullBuffers = Array.from({ length: FRUIT_SORT_BUFFER_COUNT }, (_, b) =>
    makeCard(500 + b, 'grape', true)
  );
  assert.equal(hasAnyLegalFruitSortMove(deadCols, fullBuffers), false);
});

test('含 ？ 未翻开牌的 10 张同水果列绝不算完整，移出顶段翻开后才计入完成', () => {
  const session = new FruitSortSession(makeSnapshot('SORT-REVEAL', 99));
  const world = session.getWorldState();

  const hiddenBottomCol = [
    makeCard(1, 'pear', false),
    makeCard(2, 'pear', false),
    ...Array.from({ length: 8 }, (_, idx) => makeCard(idx + 3, 'pear', true)),
  ];
  assert.equal(isColumnComplete(hiddenBottomCol), false, '仍有 ？ 牌时不能判为完整列');

  world.columns = [
    hiddenBottomCol,
    [],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
  ];
  world.buffers = [null, null];
  world.outcome = 'playing';

  // 先将顶段 8 张明牌梨移到空列 1，翻出下面第 2 张 ？ 牌
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'column', index: 1 }), true);
  assert.equal(world.columns[0].length, 2);
  assert.equal(world.columns[0][1].revealed, true);

  // 将第 2 张移到暂存槽，翻出最底层 ？ 牌后收回全部 10 张明牌
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'buffer', index: 0 }), true);
  assert.equal(world.columns[0][0].revealed, true);

  assert.equal(session.clickLocation({ kind: 'buffer', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);
  assert.equal(session.clickLocation({ kind: 'column', index: 1 }), true);
  assert.equal(session.clickLocation({ kind: 'column', index: 0 }), true);

  assert.equal(isColumnComplete(world.columns[0]), true, '全部翻开且同色满 10 张才算完整');
});

test('连续抽取 15 个不同局号，均具备开局 3 连同牌组合且在 ？ 盲牌＋2 卡槽规则下 100% 无死局可通关', () => {
  for (let i = 1; i <= 15; i += 1) {
    const seed = 202600 + i * 137;
    const cols = generateFruitSortDeal(seed, 'standard');
    assert.equal(
      hasInitialMatchingTriple(cols),
      true,
      `Seed ${seed} 初始布局必须至少存在一组 3 张相同卡牌的可行组合`
    );
    assert.equal(
      hasAnyLegalFruitSortMove(cols, [null, null]),
      true,
      `Seed ${seed} 开局不能处于死局状态`
    );
    assert.equal(
      isFruitSortDealSolvable(cols, 55, 220),
      true,
      `Seed ${seed} 必须在 ？ 盲牌规则下存在完整通关路径`
    );
  }
});

test('复现两列部分拆挪死局（菠萝 5 张对 2 张 + 1 空暂存槽）：不来回跳动提示且准确判为死局', () => {
  let nextId = 1;
  const q = (fruit: FruitKind = 'apple') => makeCard(nextId++, fruit, false);
  const r = (fruit: FruitKind) => makeCard(nextId++, fruit, true);

  // 严格复现截图中的 10 列布局（共 89 张在列 + 1 张樱桃在卡槽）
  const columns: FruitSortCard[][] = [
    [q('coconut'), q('coconut'), q('coconut'), r('lemon'), q('lemon'), q('lemon'), r('lemon'), r('lemon'), r('lemon')],
    [q('peach'), q('peach'), q('peach'), q('peach'), r('lemon'), r('pineapple'), r('pineapple'), r('pineapple'), r('pineapple'), r('pineapple')],
    [q('watermelon'), q('watermelon'), r('mango'), q('watermelon'), q('watermelon'), r('coconut'), r('coconut')],
    [q('cherry'), q('cherry'), q('cherry'), q('cherry'), q('peach'), q('peach'), q('peach'), r('mango'), r('mango'), r('mango')],
    [q('orange'), r('orange'), r('avocado'), r('orange'), r('peach'), r('cherry'), r('pineapple'), r('pineapple')],
    [q('lemon'), q('lemon'), q('lemon'), q('lemon'), q('lemon'), r('cherry'), r('cherry'), r('cherry'), r('cherry'), r('cherry')],
    [q('orange'), q('orange'), q('avocado'), q('avocado'), q('avocado'), q('coconut'), q('coconut'), q('coconut'), r('peach'), r('peach')],
    [q('mango'), q('mango'), q('mango'), r('watermelon'), r('watermelon'), r('watermelon'), r('watermelon')],
    [q('pineapple'), q('pineapple'), q('pineapple'), q('pineapple'), r('orange'), r('orange'), r('orange'), r('orange'), r('orange')],
    [q('mango'), q('mango'), q('mango'), q('avocado'), r('avocado'), r('avocado'), r('avocado'), r('avocado')],
  ];
  const buffers: (FruitSortCard | null)[] = [null, r('cherry')];

  assert.equal(isFruitSortBoardDeadlocked(columns, buffers), true, '该局部死锁局面应被精确识别为死局');
  assert.equal(findFruitSortHintMove(columns, buffers), null, '死局下不得在两列之间来回跳动提示');

  const session = new FruitSortSession(makeSnapshot('SORT-PINGPONG', 123));
  const world = session.getWorldState();
  world.columns = columns;
  world.buffers = buffers;
  world.undoStack = [
    {
      columns: columns.map((col) => col.map((c) => ({ id: c.id, fruit: c.fruit, revealed: c.revealed }))),
      buffers: buffers.map((b) => (b ? { id: b.id, fruit: b.fruit, revealed: b.revealed } : null)),
      movesCount: 10,
    },
  ];
  world.outcome = 'playing';

  assert.equal(session.triggerHint(), false);
  assert.equal(world.outcome, 'failed', '死局应进入 failed 状态以便玩家选择撤回上一步');
  assert.equal(session.canUndo(), true);
});

test('连续调用提示一步能够真实推进局面（翻牌或成列），不会陷入两步往返循环', () => {
  const session = new FruitSortSession(makeSnapshot('SORT-PROGRESS', 202737));
  const world = session.getWorldState();

  const countHidden = () =>
    world.columns.reduce(
      (acc, col) => acc + col.reduce((s, c) => s + (c.revealed ? 0 : 1), 0),
      0
    );

  const initialHidden = countHidden();
  const seenEdges: string[] = [];

  for (let step = 0; step < 16 && world.outcome === 'playing'; step += 1) {
    const hint = findFruitSortHintMove(world.columns, world.buffers);
    if (!hint) break;
    const edge = `${hint.from.kind}:${hint.from.index}->${hint.to.kind}:${hint.to.index}`;
    seenEdges.push(edge);
    if (seenEdges.length >= 4) {
      const n = seenEdges.length;
      const isTwoCycle =
        seenEdges[n - 1] === seenEdges[n - 3] && seenEdges[n - 2] === seenEdges[n - 4];
      assert.equal(isTwoCycle, false, `提示步骤陷入循环往返: ${seenEdges.slice(-4).join(' | ')}`);
    }
    assert.equal(session.executeMove(hint.from, hint.to), true);
  }

  const progressed = countHidden() < initialHidden || world.completedColumns > 0;
  assert.equal(progressed, true, '连续提示执行应真实翻开 ？ 牌或完成至少一列');
});

test('支持配置初始与最大卡槽数（1～10 格），规则校验与迁移正确', () => {
  const valid = validateFruitSortRules({
    visibilityMode: 'standard',
    initialBufferSlots: 4,
    maxBufferSlots: 10,
    mapCode: 'SORT-8888',
  });
  assert.equal(valid.length, 0, '合法的 4/10 卡槽配置不应有校验错误');

  const invalidOrder = validateFruitSortRules({
    visibilityMode: 'standard',
    initialBufferSlots: 6,
    maxBufferSlots: 4,
    mapCode: '',
  });
  assert.ok(
    invalidOrder.some((i) => i.field === 'initialBufferSlots' && i.severity === 'error'),
    '初始卡槽数大于最大卡槽数时必须报错'
  );

  const invalidLimit = validateFruitSortRules({
    visibilityMode: 'standard',
    initialBufferSlots: 2,
    maxBufferSlots: 11,
    mapCode: '',
  });
  assert.ok(
    invalidLimit.some((i) => i.field === 'maxBufferSlots' && i.severity === 'error'),
    '最大卡槽数超过 10 时必须报错'
  );

  const migrated = migrateFruitSortRules({ visibilityMode: 'relaxed', mapCode: 'SORT-1234' });
  assert.equal(migrated.rules.initialBufferSlots, 2);
  assert.equal(migrated.rules.maxBufferSlots, FRUIT_SORT_MAX_BUFFER_SLOTS);

  // 动态开局卡槽数量与 10 格点击命中精确对齐
  const session10 = new FruitSortSession(
    makeSnapshot('SORT-TEN', 555, { initialBufferSlots: 10, maxBufferSlots: 10 })
  );
  const world10 = session10.getWorldState();
  assert.equal(world10.buffers.length, 10);
  assert.equal(world10.maxBufferSlots, 10);
  const layout10 = computeBufferSlotLayout(10);
  for (let i = 0; i < 10; i += 1) {
    const hit = session10.findTargetAtLogical(layout10.slotCenters[i].x, layout10.slotCenters[i].y);
    assert.deepEqual(hit, { kind: 'buffer', index: i }, `第 ${i + 1} 个卡槽点击坐标应精确命中`);
  }
});

test('遇到死局时提示「死局，请额外开放一个卡槽」，点击开放卡槽后解除死局且受最大上限约束', () => {
  let nextId = 1;
  const q = (fruit: FruitKind = 'apple') => makeCard(nextId++, fruit, false);
  const r = (fruit: FruitKind) => makeCard(nextId++, fruit, true);

  const columns: FruitSortCard[][] = [
    [q('coconut'), q('coconut'), q('coconut'), r('lemon'), q('lemon'), q('lemon'), r('lemon'), r('lemon'), r('lemon')],
    [q('peach'), q('peach'), q('peach'), q('peach'), r('lemon'), r('pineapple'), r('pineapple'), r('pineapple'), r('pineapple'), r('pineapple')],
    [q('watermelon'), q('watermelon'), r('mango'), q('watermelon'), q('watermelon'), r('coconut'), r('coconut')],
    [q('cherry'), q('cherry'), q('cherry'), q('cherry'), q('peach'), q('peach'), q('peach'), r('mango'), r('mango'), r('mango')],
    [q('orange'), r('orange'), r('avocado'), r('orange'), r('peach'), r('cherry'), r('pineapple'), r('pineapple')],
    [q('lemon'), q('lemon'), q('lemon'), q('lemon'), q('lemon'), r('cherry'), r('cherry'), r('cherry'), r('cherry'), r('cherry')],
    [q('orange'), q('orange'), q('avocado'), r('avocado'), r('avocado'), q('coconut'), q('coconut'), q('coconut'), r('peach'), r('peach')],
    [q('mango'), q('mango'), q('mango'), r('watermelon'), r('watermelon'), r('watermelon'), r('watermelon')],
    [q('pineapple'), q('pineapple'), q('pineapple'), q('pineapple'), r('orange'), r('orange'), r('orange'), r('orange'), r('orange')],
    [q('mango'), q('mango'), q('mango'), q('avocado'), r('avocado'), r('avocado'), r('avocado'), r('avocado')],
  ];
  const buffers: (FruitSortCard | null)[] = [null, r('cherry')];

  const session = new FruitSortSession(
    makeSnapshot('SORT-DEADLOCK-UNLOCK', 777, { initialBufferSlots: 2, maxBufferSlots: 4 })
  );
  const world = session.getWorldState();
  world.columns = columns;
  world.buffers = buffers;
  world.outcome = 'playing';

  assert.equal(session.triggerHint(), false);
  assert.equal(world.outcome, 'failed');
  assert.equal(world.deadlockNotice, '死局，请额外开放一个卡槽');
  assert.equal(session.canUnlockExtraBufferSlot(), true);

  // 额外开放第 3 个卡槽
  assert.equal(session.unlockExtraBufferSlot(), true);
  assert.equal(world.buffers.length, 3);
  assert.equal(world.extraSlotsUnlocked, 1);
  assert.equal(world.outcome, 'playing', '额外开放卡槽后应解除死局状态');
  assert.equal(world.deadlockNotice, null);

  // 开放第 4 个卡槽达到上限后不可再继续开放
  assert.equal(session.unlockExtraBufferSlot(), true);
  assert.equal(world.buffers.length, 4);
  assert.equal(session.canUnlockExtraBufferSlot(), false);
  assert.equal(session.unlockExtraBufferSlot(), false);
});

test('AI 代打可一步步推进局面，支持随时停止，且手动点击或遇死局时自动停止', () => {
  const session = new FruitSortSession(
    makeSnapshot('SORT-AI-PLAY', 202811, { initialBufferSlots: 2, maxBufferSlots: 10 })
  );
  const world = session.getWorldState();
  const idle: InputFrame = {
    getAction: () => ({ held: false, justPressed: false, justReleased: false }),
  };

  assert.equal(session.isAiAutoPlay(), false);
  assert.equal(session.toggleAiAutoPlay(), true);
  assert.equal(world.aiAutoPlay, true);

  // 逐步模拟推进约 3 秒，验证 AI 会一步一步执行多次有效操作
  for (let i = 0; i < 180 && world.outcome === 'playing'; i += 1) {
    session.step(1 / 60, idle);
  }
  assert.ok(world.aiMovesCount >= 3, `AI 代打应在 3 秒内逐步执行多步操作，实际 ${world.aiMovesCount} 步`);
  assert.equal(world.movesCount, world.aiMovesCount);

  // 点击停止代打后立即冻结步数，不再自动移动
  const movesBeforeStop = world.movesCount;
  assert.equal(session.toggleAiAutoPlay(), false);
  assert.equal(world.aiAutoPlay, false);
  for (let i = 0; i < 120; i += 1) {
    session.step(1 / 60, idle);
  }
  assert.equal(world.movesCount, movesBeforeStop, '停止 AI 代打后局面不应再被脚本操作');

  // 再次开启后若玩家手动点选画布，应自动停止代打把控制权交回玩家
  assert.equal(session.setAiAutoPlay(true), true);
  assert.equal(world.aiAutoPlay, true);
  session.clickAtLogical(10, 10);
  assert.equal(world.aiAutoPlay, false, '玩家手动点击画布时应自动停止 AI 代打');
});


