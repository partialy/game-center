import type {
  GameSession,
  HudState,
  InputFrame,
  MatchLaunchSnapshot,
  MatchResultEvent,
  PlayerConfig,
  SessionStepResult,
  SoundEventKind,
} from '../../../platform/games/contracts';
import {
  computeEffectiveDifficulty,
  loadChromaRecords,
  saveChromaRecords,
  STAGE_DIFFICULTY_PROFILES,
} from '../rules';
import {
  PARKOUR_PHYSICS,
  POLARITY_THEME,
  type ChromaDifficultyLevel,
  type ChromaRunnerRules,
  type ChromaRunnerWorld,
  type ParkourCoin,
  type ParkourFxEvent,
  type ParkourPlatform,
  type RunnerDeathReason,
  type RunnerEntity,
  type RunnerPolarity,
} from '../types';
import { ParkourCourseGenerator } from './courseGenerator';

const COIN_SCORE_VALUE = 50;
const DISTANCE_SCORE_MULTIPLIER = 10;

export class ChromaRunnerSession implements GameSession<ChromaRunnerWorld> {
  private readonly rules: ChromaRunnerRules;
  private readonly player: PlayerConfig;
  private readonly baseSeed: number;
  private seed: number;
  private generator: ParkourCourseGenerator;
  private world: ChromaRunnerWorld;
  private nextFxId = 1;
  private recordsPersisted = false;

  constructor(snapshot: MatchLaunchSnapshot<ChromaRunnerRules>) {
    this.rules = {
      ...snapshot.rules,
      // 对战模式暂未开放实战逻辑，安全回退至闯关模式以防异常构造
      playMode: snapshot.rules.playMode === 'versus' ? 'stage' : snapshot.rules.playMode,
    };
    this.player = snapshot.players[0] ?? {
      slotId: 'p1',
      displayName: 'P1',
      rawName: 'P1',
      colorHex: POLARITY_THEME.cyan.primaryHex,
      bindings: {},
    };
    this.baseSeed = snapshot.sessionSeed || 20260501;
    this.seed = this.baseSeed;
    this.generator = new ParkourCourseGenerator(this.seed, this.rules);
    this.world = this.createFreshWorld(this.seed);
  }

  /** 支持在结算浮层内零开销一键重开（无需重新挂载 WebGLRenderer） */
  restart(freshSeed = true): void {
    this.seed = freshSeed ? ((this.seed * 1664525 + 1013904223) >>> 0) || 1 : this.baseSeed;
    this.generator = new ParkourCourseGenerator(this.seed, this.rules);
    this.nextFxId = 1;
    this.recordsPersisted = false;
    this.world = this.createFreshWorld(this.seed);
  }

  private createFreshWorld(seed: number): ChromaRunnerWorld {
    const initial = this.generator.createInitialCourse();
    const eff = computeEffectiveDifficulty(this.rules, 0);
    const records = loadChromaRecords();
    const targetMeters =
      this.rules.playMode === 'stage'
        ? STAGE_DIFFICULTY_PROFILES[this.rules.difficultyLevel].targetMeters
        : null;

    const runner: RunnerEntity = {
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: eff.speed,
      vy: 0,
      color: 'cyan',
      grounded: true,
      jumpsRemaining: PARKOUR_PHYSICS.MAX_JUMPS,
      maxJumps: PARKOUR_PHYSICS.MAX_JUMPS,
      fastFalling: false,
      coyoteTimer: PARKOUR_PHYSICS.COYOTE_TIME_SECONDS,
      jumpBufferTimer: 0,
      stridePhase: 0,
      flipAngle: 0,
      flipSpinning: false,
      landingSquash: 0,
      switchFlash: 0,
      groundPlatformId: initial.platforms[0]?.id ?? null,
      boostRemainingSeconds: 0,
      boostBlend: 0,
      lastBoostPlatformId: null,
      alive: true,
      deathReason: 'none',
      deathTimer: 0,
      deathColor: 'cyan',
    };

    return {
      seed,
      playMode: this.rules.playMode,
      difficultyLevel: this.rules.difficultyLevel,
      cameraTiltDeg: this.rules.cameraTiltDeg,
      elapsedSeconds: 0,
      distanceMeters: 0,
      targetMeters,
      currentSpeed: eff.speed,
      difficultyIndex: eff.difficultyIndex,
      coinsCollected: 0,
      score: 0,
      colorSwitches: 0,
      outcome: 'playing',
      isNewBestDistance: false,
      isNewBestScore: false,
      runner,
      platforms: initial.platforms,
      coins: initial.coins,
      fxEvents: [],
      shadowFloorY: 0,
      bestEndlessDistance: records.bestEndlessDistance,
      bestEndlessScore: records.bestEndlessScore,
    };
  }

  step(dtSeconds: number, input: InputFrame): SessionStepResult {
    const dt = Math.max(0, Math.min(0.05, dtSeconds));
    const sounds: SoundEventKind[] = [];
    const w = this.world;
    const r = w.runner;

    // 推进轻量特效生命周期（死亡或通关后仍继续淡出粒子）
    this.advanceFxEvents(dt);

    if (w.outcome === 'dead') {
      r.prevX = r.x;
      r.prevY = r.y;
      r.deathTimer += dt;
      return { sounds };
    }

    if (w.outcome === 'victory') {
      // 通关后角色优雅减速滑行
      r.prevX = r.x;
      r.prevY = r.y;
      r.vx = Math.max(0, r.vx - 18 * dt);
      r.x += r.vx * dt;
      r.stridePhase += Math.min(11.5, r.vx * 0.58) * dt;
      r.boostRemainingSeconds = Math.max(0, r.boostRemainingSeconds - dt);
      r.landingSquash = Math.max(0, r.landingSquash - dt * 5.5);
      r.switchFlash = Math.max(0, r.switchFlash - dt * 4.0);
      return { sounds };
    }

    r.prevX = r.x;
    r.prevY = r.y;
    w.elapsedSeconds += dt;

    // 1. 读取玩家动作输入（跳跃 / 切色 / 空中速降）
    const slotId = this.player.slotId;
    const jumpAct = input.getAction(slotId, 'jump');
    const switchAct = input.getAction(slotId, 'switchColor');
    const fastFallAct = input.getAction(slotId, 'fastFall');

    // 2. 处理双色极性切换（随时瞬时响应）
    if (switchAct.justPressed) {
      r.color = r.color === 'cyan' ? 'gold' : 'cyan';
      r.switchFlash = 1;
      w.colorSwitches += 1;
      sounds.push('runner_switch');
      this.pushFx('switch', r.x, r.y + 0.9, r.color, 0.36);

      // 关键规则：若当前正站立于常规有色平台上且切换为相反颜色，立即异色碰撞出局（终点与白色加速平台双色皆安全）
      if (r.grounded && r.groundPlatformId !== null) {
        const standingPlat = w.platforms.find((p) => p.id === r.groundPlatformId);
        if (standingPlat && !this.isPlatformNeutralSafe(standingPlat) && standingPlat.color !== r.color) {
          this.triggerDeath('color_mismatch', sounds);
          return { sounds };
        }
      }
    }

    // 3. 更新土狼时间与跳跃输入缓冲
    if (r.grounded) {
      r.coyoteTimer = PARKOUR_PHYSICS.COYOTE_TIME_SECONDS;
    } else {
      r.coyoteTimer = Math.max(0, r.coyoteTimer - dt);
    }

    if (jumpAct.justPressed) {
      r.jumpBufferTimer = PARKOUR_PHYSICS.JUMP_BUFFER_SECONDS;
    } else {
      r.jumpBufferTimer = Math.max(0, r.jumpBufferTimer - dt);
    }

    // 4. 处理起跳（一段跳 + 土狼跳 + 空中二段跳）
    if (r.jumpBufferTimer > 0) {
      if (r.grounded || r.coyoteTimer > 0) {
        r.vy = PARKOUR_PHYSICS.JUMP_VY;
        r.grounded = false;
        r.groundPlatformId = null;
        r.coyoteTimer = 0;
        r.jumpBufferTimer = 0;
        r.jumpsRemaining = PARKOUR_PHYSICS.MAX_JUMPS - 1;
        r.fastFalling = false;
        r.flipSpinning = false;
        r.flipAngle = 0;
        sounds.push('runner_jump');
      } else if (r.jumpsRemaining > 0) {
        r.vy = PARKOUR_PHYSICS.DOUBLE_JUMP_VY;
        r.jumpsRemaining -= 1;
        r.jumpBufferTimer = 0;
        r.fastFalling = false;
        r.flipSpinning = true;
        r.flipAngle = 0;
        sounds.push('runner_double_jump');
        this.pushFx('double_jump', r.x, r.y + 0.25, r.color, 0.35);
      }
    }

    // 5. 处理空中快速下坠（切入下层路线利器）
    if (!r.grounded && (fastFallAct.justPressed || fastFallAct.held)) {
      if (!r.fastFalling) {
        r.fastFalling = true;
        r.vy = Math.min(r.vy, PARKOUR_PHYSICS.FAST_FALL_MIN_VY);
        r.flipSpinning = false;
        r.flipAngle = 0;
        sounds.push('runner_fast_fall');
      }
    }

    // 6. 同步当前动态速度（含白色加速平台 5 秒平滑冲刺倍率）并积分 2D 位置
    if (r.boostRemainingSeconds > 0) {
      r.boostRemainingSeconds = Math.max(0, r.boostRemainingSeconds - dt);
      if (r.boostRemainingSeconds === 0 && r.groundPlatformId !== r.lastBoostPlatformId) {
        r.lastBoostPlatformId = null;
      }
    }
    const boostTarget = r.boostRemainingSeconds > 0 ? 1 : 0;
    const boostBlendRate = boostTarget > r.boostBlend ? 8.5 : 3.2;
    r.boostBlend += (boostTarget - r.boostBlend) * (1 - Math.exp(-boostBlendRate * dt));
    if (Math.abs(r.boostBlend - boostTarget) < 0.002) {
      r.boostBlend = boostTarget;
    }

    const eff = computeEffectiveDifficulty(this.rules, Math.max(0, r.x));
    const speedMultiplier = 1 + (PARKOUR_PHYSICS.SPEED_BOOST_MULTIPLIER - 1) * r.boostBlend;
    const effectiveSpeed = eff.speed * speedMultiplier;
    w.currentSpeed = effectiveSpeed;
    w.difficultyIndex = eff.difficultyIndex;
    r.vx = effectiveSpeed;

    const prevX = r.x;
    const prevY = r.y;

    r.x += r.vx * dt;

    const gravity = r.fastFalling
      ? PARKOUR_PHYSICS.FAST_FALL_GRAVITY
      : PARKOUR_PHYSICS.GRAVITY;

    if (!r.grounded) {
      r.vy -= gravity * dt;
      r.vy = Math.max(-36, r.vy);
      r.y += r.vy * dt;
    }

    // 7. 2D 平台碰撞与双色规则判定
    const collisionOutcome = this.resolvePlatformCollisions(prevX, prevY, sounds);
    if (collisionOutcome === 'dead') {
      return { sounds };
    }

    // 8. 动画状态更新（平滑物理步频，避免腿部高速鬼畜抖动 / 二段跳前空翻 / 弹性恢复）
    if (r.grounded) {
      const strideOmega = Math.min(11.8, Math.max(4.8, r.vx * 0.58));
      r.stridePhase += strideOmega * dt;
      r.flipSpinning = false;
      r.flipAngle = 0;
    } else {
      // 空中缓慢推进步态相位，落地衔接更自然流畅
      r.stridePhase += Math.min(3.2, r.vx * 0.16) * dt;
      if (r.flipSpinning) {
        r.flipAngle += dt * 12.2;
        if (r.flipAngle >= Math.PI * 2) {
          r.flipAngle = 0;
          r.flipSpinning = false;
        }
      }
    }
    r.landingSquash = Math.max(0, r.landingSquash - dt * 5.2);
    r.switchFlash = Math.max(0, r.switchFlash - dt * 3.8);

    // 9. 金币收集检测
    this.collectCoins(sounds);

    // 10. 坠渊判定（低于附近最低平台安全阈值）
    let lowestNearbyY = 0;
    let hasNearby = false;
    for (const plat of w.platforms) {
      if (plat.xEnd >= r.x - 16 && plat.xStart <= r.x + 24) {
        if (!hasNearby || plat.y < lowestNearbyY) {
          lowestNearbyY = plat.y;
          hasNearby = true;
        }
      }
    }
    const fallKillY = (hasNearby ? lowestNearbyY : 0) - PARKOUR_PHYSICS.FALL_DEATH_MARGIN;
    if (r.y < fallKillY) {
      this.triggerDeath('fall', sounds);
      return { sounds };
    }

    // 11. 增量扩展前方赛道 & 裁剪过期对象
    this.generator.generateAhead(r.x, w.platforms, w.coins);

    // 12. 更新脚下接触阴影高度、距离与得分
    w.shadowFloorY = this.computeShadowFloorY(r.x, r.y);
    w.distanceMeters = Math.max(w.distanceMeters, Math.floor(Math.max(0, r.x)));
    w.score = w.distanceMeters * DISTANCE_SCORE_MULTIPLIER + w.coinsCollected * COIN_SCORE_VALUE;

    // 13. 闯关模式到达终点里程判定
    if (w.targetMeters !== null && w.distanceMeters >= w.targetMeters) {
      w.outcome = 'victory';
      sounds.push('runner_clear');
      this.persistRecordsIfNeeded();
    }

    return { sounds };
  }

  private isPlatformNeutralSafe(plat: ParkourPlatform): boolean {
    return Boolean(plat.isFinish || plat.isSpeedBoost);
  }

  private activateSpeedBoostIfNeeded(plat: ParkourPlatform, sounds: SoundEventKind[]): void {
    if (!plat.isSpeedBoost) return;
    const r = this.world.runner;
    r.boostRemainingSeconds = PARKOUR_PHYSICS.SPEED_BOOST_DURATION_SECONDS;
    if (r.lastBoostPlatformId !== plat.id) {
      r.lastBoostPlatformId = plat.id;
      sounds.push('runner_boost');
      this.pushFx('boost', r.x, r.y + 0.45, r.color, 0.45);
    }
  }

  private resolvePlatformCollisions(
    prevX: number,
    prevY: number,
    sounds: SoundEventKind[]
  ): 'ok' | 'dead' {
    const w = this.world;
    const r = w.runner;
    const halfW = PARKOUR_PHYSICS.RUNNER_HALF_WIDTH;
    const runnerTop = r.y + PARKOUR_PHYSICS.RUNNER_HEIGHT;
    const runnerLeft = r.x - halfW;
    const runnerRight = r.x + halfW;

    // A. 若上一帧在地面，验证是否仍在脚下平台上（可能跑离边缘进入腾空，或跨入相邻平台）
    if (r.grounded && r.groundPlatformId !== null) {
      const currentPlat = w.platforms.find((p) => p.id === r.groundPlatformId);
      if (currentPlat && runnerRight > currentPlat.xStart && runnerLeft < currentPlat.xEnd) {
        if (!this.isPlatformNeutralSafe(currentPlat) && currentPlat.color !== r.color) {
          this.triggerDeath('color_mismatch', sounds);
          return 'dead';
        }
        r.y = currentPlat.y;
        r.vy = 0;
        if (currentPlat.isSpeedBoost) {
          this.activateSpeedBoostIfNeeded(currentPlat, sounds);
        }
      } else {
        r.grounded = false;
        r.groundPlatformId = null;
      }
    }

    // B. 扫描水平重叠的候选平台：优先处理由上向下的踩踏着陆，再处理身体侧面碰撞
    let landedPlatform: ParkourPlatform | null = null;
    let highestLandY = -Infinity;

    for (const plat of w.platforms) {
      if (runnerRight <= plat.xStart || runnerLeft >= plat.xEnd) {
        continue;
      }
      const platTop = plat.y;
      const platBottom = plat.y - plat.thickness;
      const sameColor = this.isPlatformNeutralSafe(plat) || r.color === plat.color;

      // B1. 下落或平跑跨越顶面（含极小微抬容错）
      if (r.vy <= 0) {
        const crossedTop = prevY >= platTop - 0.18 && r.y <= platTop + 0.08;
        const gentleMantle =
          sameColor &&
          prevX + halfW <= plat.xStart + 0.45 &&
          r.y >= platTop - PARKOUR_PHYSICS.SAME_COLOR_MANTLE_TOLERANCE &&
          r.y <= platTop + 0.08;

        if (crossedTop || gentleMantle) {
          if (!sameColor) {
            r.y = platTop;
            this.triggerDeath('color_mismatch', sounds);
            return 'dead';
          }
          if (platTop > highestLandY) {
            highestLandY = platTop;
            landedPlatform = plat;
          }
          continue;
        }
      }

      // B2. 角色躯干与异色平台实体发生任何重叠碰撞 -> 立即判定异色死亡
      if (!sameColor) {
        const verticalOverlap = runnerTop > platBottom + 0.08 && r.y < platTop - 0.04;
        if (verticalOverlap) {
          this.triggerDeath('color_mismatch', sounds);
          return 'dead';
        }
      }
    }

    if (landedPlatform) {
      const wasAirborne = !r.grounded;
      const wasFastFalling = r.fastFalling;
      const impactVy = Math.abs(r.vy);
      r.y = landedPlatform.y;
      r.vy = 0;
      r.grounded = true;
      r.groundPlatformId = landedPlatform.id;
      r.jumpsRemaining = PARKOUR_PHYSICS.MAX_JUMPS;
      r.fastFalling = false;
      r.flipSpinning = false;
      r.flipAngle = 0;

      if (landedPlatform.isSpeedBoost) {
        this.activateSpeedBoostIfNeeded(landedPlatform, sounds);
      }

      if (wasAirborne && (impactVy > 7.5 || wasFastFalling)) {
        r.landingSquash = wasFastFalling ? 1.0 : Math.min(0.75, impactVy / 24);
        sounds.push('runner_land');
        this.pushFx('land', r.x, r.y + 0.08, r.color, 0.28);
      }
    }

    return 'ok';
  }

  private collectCoins(sounds: SoundEventKind[]): void {
    const w = this.world;
    const r = w.runner;
    const centerX = r.x;
    const centerY = r.y + PARKOUR_PHYSICS.RUNNER_HEIGHT * 0.52;
    const pickupSq = PARKOUR_PHYSICS.COIN_PICKUP_RADIUS * PARKOUR_PHYSICS.COIN_PICKUP_RADIUS;

    for (const coin of w.coins) {
      if (coin.collected) continue;
      if (coin.x < centerX - 2.2) continue;
      if (coin.x > centerX + 2.2) break;
      const dx = coin.x - centerX;
      const dy = coin.y - centerY;
      if (dx * dx + dy * dy <= pickupSq) {
        coin.collected = true;
        w.coinsCollected += 1;
        sounds.push('runner_coin');
        this.pushFx('coin', coin.x, coin.y, 'gold', 0.34);
      }
    }
  }

  private computeShadowFloorY(runnerX: number, runnerY: number): number | null {
    let bestY: number | null = null;
    for (const plat of this.world.platforms) {
      if (runnerX + 0.3 >= plat.xStart && runnerX - 0.3 <= plat.xEnd && plat.y <= runnerY + 0.15) {
        if (bestY === null || plat.y > bestY) {
          bestY = plat.y;
        }
      }
    }
    return bestY;
  }

  private triggerDeath(reason: RunnerDeathReason, sounds: SoundEventKind[]): void {
    const w = this.world;
    const r = w.runner;
    r.alive = false;
    r.deathReason = reason;
    r.deathTimer = 0;
    r.deathColor = r.color;
    w.outcome = 'dead';
    sounds.push('runner_death');
    this.pushFx('death', r.x, r.y + 0.9, r.color, 0.72);
    this.persistRecordsIfNeeded();
  }

  private persistRecordsIfNeeded(): void {
    if (this.recordsPersisted) return;
    this.recordsPersisted = true;
    const w = this.world;
    const records = loadChromaRecords();

    if (w.playMode === 'endless') {
      if (w.distanceMeters > records.bestEndlessDistance) {
        records.bestEndlessDistance = w.distanceMeters;
        w.isNewBestDistance = true;
      }
      if (w.score > records.bestEndlessScore) {
        records.bestEndlessScore = w.score;
        w.isNewBestScore = true;
      }
      w.bestEndlessDistance = records.bestEndlessDistance;
      w.bestEndlessScore = records.bestEndlessScore;
      saveChromaRecords(records);
    } else if (w.playMode === 'stage' && w.outcome === 'victory') {
      const lvl: ChromaDifficultyLevel = w.difficultyLevel;
      const prev = records.clearedStages[lvl];
      const nextCoins = Math.max(prev?.bestCoins ?? 0, w.coinsCollected);
      const nextScore = Math.max(prev?.bestScore ?? 0, w.score);
      if (!prev || w.score > prev.bestScore) {
        w.isNewBestScore = true;
      }
      records.clearedStages[lvl] = { bestCoins: nextCoins, bestScore: nextScore };
      saveChromaRecords(records);
    }
  }

  private pushFx(
    kind: ParkourFxEvent['kind'],
    x: number,
    y: number,
    color: RunnerPolarity,
    maxAge: number
  ): void {
    this.world.fxEvents.push({
      id: this.nextFxId++,
      kind,
      x,
      y,
      color,
      age: 0,
      maxAge,
    });
    if (this.world.fxEvents.length > 24) {
      this.world.fxEvents.shift();
    }
  }

  private advanceFxEvents(dt: number): void {
    const list = this.world.fxEvents;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      list[i].age += dt;
      if (list[i].age >= list[i].maxAge) {
        list.splice(i, 1);
      }
    }
  }

  getWorldState(): ChromaRunnerWorld {
    return this.world;
  }

  getHudState(): HudState {
    const w = this.world;
    const theme = POLARITY_THEME[w.runner.color];
    const progressPct =
      w.targetMeters !== null
        ? Math.min(100, Math.round((w.distanceMeters / Math.max(1, w.targetMeters)) * 100))
        : 0;

    return {
      phase: w.outcome === 'playing' ? 'playing' : 'round_over',
      roundNumber: w.difficultyLevel,
      targetScore: w.targetMeters ?? 0,
      countdownSeconds: 0,
      battleElapsedSeconds: w.elapsedSeconds,
      roundTimeRemainingSeconds: null,
      mapCode: `CR-${w.playMode === 'stage' ? `S${w.difficultyLevel}` : 'END'}-${w.seed
        .toString(16)
        .slice(0, 6)
        .toUpperCase()}`,
      players: [
        {
          slotId: this.player.slotId,
          displayName: this.player.displayName,
          colorHex: theme.primaryHex,
          score: w.score,
          alive: w.runner.alive,
          ammo: w.coinsCollected,
          maxAmmo: w.distanceMeters,
          reloadProgress: progressPct / 100,
          statusItems: [],
        },
      ],
      roundBanner: null,
      customSignature: `${w.outcome}:${w.runner.color}:${w.coinsCollected}:${w.runner.jumpsRemaining}:${
        w.runner.grounded ? 1 : 0
      }:${w.runner.fastFalling ? 1 : 0}:${w.runner.boostRemainingSeconds > 0.01 ? 1 : 0}:${Math.floor(
        w.elapsedSeconds * 6
      )}`,
    };
  }

  /** 单人跑酷使用自带无缝重开结算浮层，不强制切走 WebGL 视图 */
  getMatchResult(): MatchResultEvent | null {
    return null;
  }

  /** 主动结束并构造平台标准战绩快照（供写入历史记录或返回结算） */
  buildFinalMatchResult(): MatchResultEvent {
    const w = this.world;
    return {
      gameId: 'chroma-runner',
      winnerSlotIds: w.outcome === 'victory' ? [this.player.slotId] : [],
      isTie: false,
      scores: { [this.player.slotId]: w.score },
      drawRounds: 0,
      totalRounds: 1,
      totalBattleSeconds: w.elapsedSeconds,
      mapCode: this.getHudState().mapCode,
      players: [
        {
          slotId: this.player.slotId,
          displayName: this.player.displayName,
          colorHex: POLARITY_THEME[w.runner.color].primaryHex,
          score: w.score,
          controller: 'human',
        },
      ],
    };
  }
}

/** 仅用于测试的便捷世界访问辅助 */
export type { ParkourCoin, ParkourPlatform };
