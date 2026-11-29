import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActionInputState, InputFrame, MatchLaunchSnapshot } from '../../../platform/games/contracts';
import { getDefaultArrowSwordRules } from '../rules';
import { ArrowSwordSession } from './engine';
import type { ArrowSwordRules } from '../types';

const IDLE: ActionInputState = { held: false, justPressed: false, justReleased: false };

function makeInput(actions: Partial<Record<'moveLeft' | 'moveRight', ActionInputState>> = {}): InputFrame {
  return {
    getAction(_slotId, actionId) {
      if (actionId === 'moveLeft') return actions.moveLeft ?? IDLE;
      if (actionId === 'moveRight') return actions.moveRight ?? IDLE;
      return IDLE;
    },
  };
}

function createSession(overrides: Partial<ArrowSwordRules> = {}, seed = 0x20261129): ArrowSwordSession {
  const snapshot: MatchLaunchSnapshot<ArrowSwordRules> = {
    gameId: 'arrow-sword',
    rulesVersion: 1,
    rules: {
      ...getDefaultArrowSwordRules(),
      ...overrides,
    },
    players: [
      {
        slotId: 'p1',
        displayName: 'ARCHER',
        rawName: 'ARCHER',
        colorHex: '#F59E0B',
        bindings: { moveLeft: 'KeyA', moveRight: 'KeyD' },
      },
    ],
    sessionSeed: seed,
  };
  return new ArrowSwordSession(snapshot);
}

test('单次按键精准左右移动一格并限制在三车道 [-1, 0, 1] 内', () => {
  const session = createSession();
  assert.equal(session.getWorldState().hero.lane, 0);

  // 左移一格 -> -1
  session.step(1 / 60, makeInput({ moveLeft: { held: true, justPressed: true, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, -1);

  // 持续按住不重复跳格
  session.step(1 / 60, makeInput({ moveLeft: { held: true, justPressed: false, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, -1);

  // 已在最左道再按左仍保持 -1
  session.step(1 / 60, makeInput({ moveLeft: { held: true, justPressed: true, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, -1);

  // 连续右移两格 -> 0 -> +1
  session.step(1 / 60, makeInput({ moveRight: { held: true, justPressed: true, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, 0);
  session.step(1 / 60, makeInput({ moveRight: { held: true, justPressed: true, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, 1);

  // 超过右边界仍锁定在 +1
  session.step(1 / 60, makeInput({ moveRight: { held: true, justPressed: true, justReleased: false } }));
  assert.equal(session.getWorldState().hero.lane, 1);
});

test('自动前进穿过首排随机属性门并使同排其余门失效破碎', () => {
  const session = createSession();
  const initialWorld = session.getWorldState();
  assert.equal(initialWorld.gates.length, 3, '开局前方应立即刷出 3 扇可见属性门');

  const centerGate = initialWorld.gates.find((g) => g.lane === 0);
  assert.ok(centerGate, '中路应存在属性门');
  const initialAtk = initialWorld.stats.attackDamage;
  const initialArrows = initialWorld.stats.arrowCount;
  const initialSwords = initialWorld.stats.swordCount;

  // 保持中路直行约 2.9 秒，自然穿过 z = -26 的首排中路属性门
  for (let i = 0; i < 180; i += 1) {
    session.step(1 / 60, makeInput());
  }

  const after = session.getWorldState();
  assert.ok(after.distance > 25, '英雄应持续自动向前推进');
  const statChanged =
    after.stats.attackDamage !== initialAtk ||
    after.stats.arrowCount !== initialArrows ||
    after.stats.swordCount !== initialSwords;
  assert.ok(statChanged, '穿过属性门后对应战斗属性应立即提升');

  const remainingFromFirstRow = after.gates.filter((g) => g.rowId === centerGate.rowId && !g.resolved);
  assert.equal(remainingFromFirstRow.length, 0, '穿过一扇门后，同排其余门必须立即锁定失效');
});

test('加成门刷新节奏克制，前 130m 仅出现少量门排避免过快无敌', () => {
  const session = createSession({ startingHp: 200 });
  const seenRowIds = new Set<number>(session.getWorldState().gates.map((g) => g.rowId));

  for (let tick = 0; tick < 15 * 60; tick += 1) {
    const w = session.getWorldState();
    if (w.pendingChoices.length > 0) {
      session.selectUpgrade(w.pendingChoices[0].id);
    }
    session.step(1 / 60, makeInput());
    for (const g of session.getWorldState().gates) {
      seenRowIds.add(g.rowId);
    }
    if (session.getWorldState().distance >= 130 || session.getWorldState().activeBossId !== null) {
      break;
    }
  }

  // 开局 1 排 + 前 130m 最多再刷 1~2 排（总计 <= 3 排），绝不会每 2 秒狂刷
  assert.ok(
    seenRowIds.size >= 2 && seenRowIds.size <= 3,
    `前 130m 应刷出 2~3 排属性门，实际为 ${seenRowIds.size} 排`
  );
});

test('自动连射箭矢与飞剑击杀怪物、吸取经验并触发升级 3 选 1 暂停与恢复', () => {
  const session = createSession();
  let triggeredLevelUp = false;

  // 前 18 秒无操作或轻微走位，自动射击应击杀开局怪潮、吸收经验球并触发升级 3 选 1
  for (let tick = 0; tick < 18 * 60; tick += 1) {
    session.step(1 / 60, makeInput());
    const w = session.getWorldState();
    if (w.pendingChoices.length === 3) {
      triggeredLevelUp = true;
      break;
    }
  }

  assert.ok(triggeredLevelUp, '击杀怪物获取经验后必须触发升级并弹出 3 选 1 增益');
  const pausedWorld = session.getWorldState();
  assert.equal(pausedWorld.pendingChoices.length, 3);
  const uniqueIds = new Set(pausedWorld.pendingChoices.map((c) => c.id));
  assert.equal(uniqueIds.size, 3, '3 选 1 增益卡不得出现重复项');

  // 升级弹窗开启期间，step 不应继续推进里程
  const frozenDist = pausedWorld.distance;
  session.step(1 / 60, makeInput());
  session.step(1 / 60, makeInput());
  assert.equal(session.getWorldState().distance, frozenDist, '升级 3 选 1 期间必须暂停模拟推进');

  // 选择第 1 张增益卡后立即生效并恢复自动推进
  const pickedId = pausedWorld.pendingChoices[0].id;
  const ok = session.selectUpgrade(pickedId);
  assert.equal(ok, true);
  assert.equal(session.getWorldState().pendingChoices.length, 0);

  session.step(1 / 60, makeInput());
  assert.ok(
    session.getWorldState().distance > frozenDist,
    '选定增益后模拟必须立即恢复前进'
  );
});

test('推进至 Boss 里程碑时刷新守关 Boss、释放预警攻击并可击溃通关', () => {
  const session = createSession({ mode: 'normal', startingHp: 200 });
  // 强化测试英雄火力以快速验证完整 Boss 生成、预警与击杀流程
  const stats = session.getWorldState().stats;
  stats.attackDamage = 65;
  stats.arrowCount = 4;
  stats.fireRate = 6;
  stats.swordCount = 3;
  stats.swordDamage = 80;

  let sawBoss = false;
  let reachedVictory = false;

  for (let tick = 0; tick < 50 * 60; tick += 1) {
    const w = session.getWorldState();
    if (w.pendingChoices.length > 0) {
      session.selectUpgrade(w.pendingChoices[0].id);
    }
    if (w.activeBossId !== null) {
      sawBoss = true;
      // 若当前车道出现预警则自动切换安全车道
      const boss = w.enemies.find((e) => e.id === w.activeBossId);
      if (boss && boss.telegraphLanes.includes(w.hero.lane)) {
        session.stepLane(w.hero.lane < 1 ? 1 : -1);
      }
    }
    session.step(1 / 60, makeInput());
    if (session.getWorldState().outcome === 'victory') {
      reachedVictory = true;
      break;
    }
  }

  assert.ok(sawBoss, '到达里程碑时应刷新守关 Boss');
  assert.ok(reachedVictory, '击败全部守关 Boss 并抵达终点后应触发胜利结算');
  assert.ok(session.getWorldState().bossesDefeated >= 2, '标准模式应击败 2 位守关 Boss');
});
