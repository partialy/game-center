import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActionInputState, InputFrame, MatchLaunchSnapshot } from '../../../platform/games/contracts';
import { computeEffectiveDifficulty, getDefaultChromaRunnerRules, STAGE_DIFFICULTY_PROFILES } from '../rules';
import {
  isPlatformTransitionReachable,
  ParkourCourseGenerator,
} from './courseGenerator';
import { ChromaRunnerSession } from './engine';
import type { ChromaDifficultyLevel, ChromaRunnerRules } from '../types';

const IDLE: ActionInputState = { held: false, justPressed: false, justReleased: false };

function makeInput(actions: Partial<Record<'jump' | 'switchColor' | 'fastFall', Partial<ActionInputState>>>): InputFrame {
  return {
    getAction(_slotId, actionId) {
      const a = actions[actionId as 'jump' | 'switchColor' | 'fastFall'];
      if (!a) return IDLE;
      return {
        held: Boolean(a.held),
        justPressed: Boolean(a.justPressed),
        justReleased: Boolean(a.justReleased),
      };
    },
  };
}

function makeSnapshot(overrides: Partial<ChromaRunnerRules> = {}, seed = 424242): MatchLaunchSnapshot<ChromaRunnerRules> {
  return {
    gameId: 'chroma-runner',
    rulesVersion: 1,
    rules: {
      ...getDefaultChromaRunnerRules(),
      ...overrides,
    },
    players: [
      {
        slotId: 'p1',
        displayName: 'P1',
        rawName: 'P1',
        colorHex: '#22D3EE',
        bindings: {},
        controller: 'human',
      },
    ],
    sessionSeed: seed,
  };
}

test('course generator guarantees every main-line transition is reachable across all 5 stage difficulties and endless mode', () => {
  const levels: ChromaDifficultyLevel[] = [1, 2, 3, 4, 5];

  for (const level of levels) {
    const rules: ChromaRunnerRules = {
      ...getDefaultChromaRunnerRules(),
      playMode: 'stage',
      difficultyLevel: level,
    };
    const gen = new ParkourCourseGenerator(1000 + level * 77, rules);
    const { platforms, coins } = gen.createInitialCourse();
    const target = STAGE_DIFFICULTY_PROFILES[level].targetMeters;

    // 逐步推进至终点，保留完整主线历史用于逐段可达性断言
    const allMainPlatforms = [...platforms.filter((p) => p.tier === 'main')];
    const seenIds = new Set(allMainPlatforms.map((p) => p.id));

    for (let x = 0; x <= target + 20; x += 25) {
      gen.generateAhead(x, platforms, coins);
      for (const p of platforms) {
        if (p.tier === 'main' && !seenIds.has(p.id)) {
          seenIds.add(p.id);
          allMainPlatforms.push(p);
        }
      }
    }

    assert.ok(allMainPlatforms.length >= 10, `Lv.${level} should generate multiple main platforms`);
    assert.ok(
      allMainPlatforms.some((p) => p.isFinish),
      `Lv.${level} stage mode should spawn a finish runway`
    );

    for (let i = 1; i < allMainPlatforms.length; i += 1) {
      const prev = allMainPlatforms[i - 1];
      const next = allMainPlatforms[i];
      const eff = computeEffectiveDifficulty(rules, Math.max(0, prev.xEnd));
      assert.equal(
        isPlatformTransitionReachable(prev, next, eff.speed),
        true,
        `Lv.${level} transition ${prev.id}->${next.id} (gap=${(next.xStart - prev.xEnd).toFixed(2)}, dy=${(next.y - prev.y).toFixed(2)}, v=${eff.speed.toFixed(2)}) must be reachable`
      );
    }
  }

  // 无尽模式推进到 1600m 依然 100% 满足可达性与线性增速
  const endlessRules: ChromaRunnerRules = {
    ...getDefaultChromaRunnerRules(),
    playMode: 'endless',
    endlessRampRate: 1.2,
  };
  const d0 = computeEffectiveDifficulty(endlessRules, 0);
  const d500 = computeEffectiveDifficulty(endlessRules, 500);
  const d1000 = computeEffectiveDifficulty(endlessRules, 1000);
  assert.ok(d500.speed > d0.speed && d1000.speed > d500.speed, 'endless speed increases linearly with distance');

  const eGen = new ParkourCourseGenerator(99911, endlessRules);
  const { platforms, coins } = eGen.createInitialCourse();
  const mainTrack = [...platforms.filter((p) => p.tier === 'main')];
  const seen = new Set(mainTrack.map((p) => p.id));
  for (let x = 0; x <= 1400; x += 30) {
    eGen.generateAhead(x, platforms, coins);
    for (const p of platforms) {
      if (p.tier === 'main' && !seen.has(p.id)) {
        seen.add(p.id);
        mainTrack.push(p);
      }
    }
  }
  for (let i = 1; i < mainTrack.length; i += 1) {
    const prev = mainTrack[i - 1];
    const next = mainTrack[i];
    const eff = computeEffectiveDifficulty(endlessRules, Math.max(0, prev.xEnd));
    assert.equal(isPlatformTransitionReachable(prev, next, eff.speed), true);
  }
});

test('runner survives initial runway with zero input and collects starting coins', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 1 }));
  const idle = makeInput({});

  // 运行 1.5 秒无输入：应稳定在起跑平台上奔跑并收集到引导金币
  for (let i = 0; i < 90; i += 1) {
    session.step(1 / 60, idle);
  }
  const w = session.getWorldState();
  assert.equal(w.outcome, 'playing');
  assert.equal(w.runner.alive, true);
  assert.equal(w.runner.grounded, true);
  assert.ok(w.distanceMeters >= 14, 'runner should advance forward along the track');
  assert.ok(w.coinsCollected >= 2, 'runner should collect initial runway coins');
  assert.ok(w.score > 0);
});

test('switching to opposite color while standing on a platform triggers immediate color_mismatch death', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 2 }));
  // 起跑平台为冷青色，角色初始也是冷青色；切为暖金色应立刻异色死亡
  const res = session.step(1 / 60, makeInput({ switchColor: { held: true, justPressed: true } }));
  const w = session.getWorldState();
  assert.equal(w.outcome, 'dead');
  assert.equal(w.runner.alive, false);
  assert.equal(w.runner.deathReason, 'color_mismatch');
  assert.ok(res.sounds.includes('runner_death'));
});

test('double jump, fast-fall, and safe mid-air color switch + landing work accurately', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 1 }));

  // 1. 地面起跳
  const j1 = session.step(1 / 60, makeInput({ jump: { held: true, justPressed: true } }));
  assert.ok(j1.sounds.includes('runner_jump'));
  assert.equal(session.getWorldState().runner.grounded, false);
  assert.equal(session.getWorldState().runner.jumpsRemaining, 1);

  // 2. 滞空数帧后触发二段跳
  for (let i = 0; i < 12; i += 1) {
    session.step(1 / 60, makeInput({}));
  }
  const j2 = session.step(1 / 60, makeInput({ jump: { held: true, justPressed: true } }));
  assert.ok(j2.sounds.includes('runner_double_jump'));
  assert.equal(session.getWorldState().runner.jumpsRemaining, 0);
  assert.equal(session.getWorldState().runner.flipSpinning, true);

  // 3. 空中切换两次颜色（冷青 -> 暖金 -> 冷青），空中不会因起跑平台颜色致死
  session.step(1 / 60, makeInput({ switchColor: { held: true, justPressed: true } }));
  assert.equal(session.getWorldState().runner.color, 'gold');
  assert.equal(session.getWorldState().outcome, 'playing');

  session.step(1 / 60, makeInput({ switchColor: { held: true, justPressed: true } }));
  assert.equal(session.getWorldState().runner.color, 'cyan');

  // 4. 触发空中速降，快速落回同色平台安全着陆
  const ff = session.step(1 / 60, makeInput({ fastFall: { held: true, justPressed: true } }));
  assert.ok(ff.sounds.includes('runner_fast_fall'));
  assert.equal(session.getWorldState().runner.fastFalling, true);
  assert.ok(session.getWorldState().runner.vy <= -17);

  for (let i = 0; i < 30; i += 1) {
    session.step(1 / 60, makeInput({}));
    if (session.getWorldState().runner.grounded) break;
  }
  assert.equal(session.getWorldState().runner.grounded, true);
  assert.equal(session.getWorldState().outcome, 'playing');
});

test('landing on a mismatched color platform kills runner while matching color lands safely', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 1 }));

  // 起跳后空中切为暖金，然后直接速降落回冷青起跑平台 -> 应判定异色碰撞死亡
  session.step(1 / 60, makeInput({ jump: { held: true, justPressed: true } }));
  session.step(1 / 60, makeInput({ switchColor: { held: true, justPressed: true } }));
  session.step(1 / 60, makeInput({ fastFall: { held: true, justPressed: true } }));

  for (let i = 0; i < 45; i += 1) {
    session.step(1 / 60, makeInput({}));
    if (session.getWorldState().outcome !== 'playing') break;
  }
  const w = session.getWorldState();
  assert.equal(w.outcome, 'dead');
  assert.equal(w.runner.deathReason, 'color_mismatch');

  // 重开后应完整恢复可玩状态
  session.restart(false);
  const reset = session.getWorldState();
  assert.equal(reset.outcome, 'playing');
  assert.equal(reset.runner.alive, true);
  assert.equal(reset.runner.color, 'cyan');
  assert.equal(reset.distanceMeters, 0);
  assert.equal(reset.runner.boostRemainingSeconds, 0);
});

test('white speed-boost platforms spawn early, accept both colors safely, and boost speed for 5 seconds', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 2 }, 778899));
  const w = session.getWorldState();

  // 1. 生成器应在早期生成白色加速平台
  const hasGeneratedBoost = w.platforms.some((p) => p.isSpeedBoost);
  assert.equal(hasGeneratedBoost, true, 'initial course should contain a white speed-boost platform');

  // 2. 将第 0 块平台之后直接铺设一块白色加速平台，精确验证双色安全与 5 秒加速时序
  const baseSpeed = computeEffectiveDifficulty(getDefaultChromaRunnerRules(), 0).speed;
  w.platforms = [
    {
      id: 901,
      xStart: -6,
      xEnd: 120,
      y: 0,
      thickness: 0.72,
      color: 'cyan',
      tier: 'main',
      isSpeedBoost: true,
    },
  ];
  w.runner.groundPlatformId = 901;

  // 在白色加速平台上先以冷青奔跑并触发加速
  const step1 = session.step(1 / 60, makeInput({}));
  assert.equal(w.outcome, 'playing');
  assert.ok(step1.sounds.includes('runner_boost'), 'entering white boost pad should emit runner_boost sound once');
  assert.ok(w.runner.boostRemainingSeconds >= 4.95, 'boost duration should initialize to ~5.0s');

  // 站在白色加速平台上切换为暖金 -> 依然 100% 安全，绝不触发异色死亡
  session.step(1 / 60, makeInput({ switchColor: { held: true, justPressed: true } }));
  assert.equal(w.runner.color, 'gold');
  assert.equal(w.outcome, 'playing');
  assert.equal(w.runner.alive, true);

  // 推进 0.5 秒：速度应显著高于基础速度，且同一平台不重复刷音效
  let extraBoostSounds = 0;
  for (let i = 0; i < 30; i += 1) {
    const res = session.step(1 / 60, makeInput({}));
    if (res.sounds.includes('runner_boost')) extraBoostSounds += 1;
  }
  assert.equal(extraBoostSounds, 0, 'standing on the same white boost pad should not spam boost SFX');
  assert.ok(
    w.currentSpeed > baseSpeed * 1.25,
    `boosted speed (${w.currentSpeed.toFixed(2)}) should exceed base speed (${baseSpeed.toFixed(2)})`
  );

  // 离开白色平台后进入普通暖金跑道，验证 5 秒后加速平稳结束并回落至基础速度
  w.platforms = [
    {
      id: 902,
      xStart: -10,
      xEnd: 300,
      y: 0,
      thickness: 0.72,
      color: 'gold',
      tier: 'main',
    },
  ];
  w.runner.groundPlatformId = 902;

  // 经过 4.0 秒时仍应处于加速状态
  for (let i = 0; i < 240; i += 1) {
    session.step(1 / 60, makeInput({}));
  }
  assert.ok(w.runner.boostRemainingSeconds > 0.5, 'boost should still be active before 5s elapse');
  assert.ok(w.currentSpeed > baseSpeed * 1.25);

  // 再经过 2.2 秒后（总计 > 6s），加速计时归零且速度平滑回落至基准速度
  for (let i = 0; i < 132; i += 1) {
    session.step(1 / 60, makeInput({}));
  }
  assert.equal(w.runner.boostRemainingSeconds, 0);
  assert.ok(
    Math.abs(w.currentSpeed - baseSpeed) < 0.25,
    `speed (${w.currentSpeed.toFixed(2)}) should smoothly return to base speed (${baseSpeed.toFixed(2)})`
  );
});

test('running stride phase advances at a smooth athletic cadence without jittery high frequency', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 5 }));
  const idle = makeInput({});
  const startPhase = session.getWorldState().runner.stridePhase;

  // 即使在 Lv.5 最高速下奔跑 1 秒，步频角速度也严格受控在自然流畅区间（<= 12 rad/s）
  for (let i = 0; i < 60; i += 1) {
    session.step(1 / 60, idle);
  }
  const deltaPhase = session.getWorldState().runner.stridePhase - startPhase;
  assert.ok(deltaPhase >= 5.0 && deltaPhase <= 12.2, `expected smooth stride delta in [5, 12.2], got ${deltaPhase.toFixed(2)}`);
});

test('runner tracks prevX and prevY accurately across fixed steps for high-FPS sub-frame interpolation', () => {
  const session = new ChromaRunnerSession(makeSnapshot({ playMode: 'stage', difficultyLevel: 2 }));
  const w = session.getWorldState();
  assert.equal(w.runner.prevX, 0);
  assert.equal(w.runner.prevY, 0);

  // 第一帧奔跑并起跳：prevX/prevY 应严格等于本步开始前的位置，而 x/y 向前向上推进
  session.step(1 / 60, makeInput({ jump: { held: true, justPressed: true } }));
  assert.equal(w.runner.prevX, 0);
  assert.equal(w.runner.prevY, 0);
  assert.ok(w.runner.x > 0.15, 'runner.x should advance forward');
  assert.ok(w.runner.y > 0.15, 'runner.y should rise after jump');

  const xAfterStep1 = w.runner.x;
  const yAfterStep1 = w.runner.y;
  session.step(1 / 60, makeInput({}));
  assert.equal(w.runner.prevX, xAfterStep1);
  assert.equal(w.runner.prevY, yAfterStep1);
  assert.ok(w.runner.x > xAfterStep1);
});


