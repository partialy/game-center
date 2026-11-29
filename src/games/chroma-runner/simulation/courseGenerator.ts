import { computeEffectiveDifficulty, STAGE_DIFFICULTY_PROFILES } from '../rules';
import {
  PARKOUR_PHYSICS,
  type ChromaRunnerRules,
  type ParkourCoin,
  type ParkourPlatform,
  type RunnerPolarity,
} from '../types';

/** 确定性 32 位伪随机数生成器（Mulberry32） */
export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 运动学可达性计算：给定水平跑速 `speed` 与目标高度差 `deltaY = nextY - prevY`，
 * 计算使用二段跳在保留安全容错余量后的理论最大可跨越水平间距。
 *
 * 物理模型：
 * - 第一段跳起跳初速 v1 = JUMP_VY，上升至顶点时间 t1 = v1 / G，上升高度 h1 = v1^2 / (2G)
 * - 在接近顶点（约 0.85 * t1）触发二段跳初速 v2 = DOUBLE_JUMP_VY，
 *   获得总峰值高度 hPeak ≈ 0.94 * h1 + v2^2 / (2G)
 * - 下落高度 drop = hPeak - deltaY，下落耗时 tDown = sqrt(2 * drop / G)
 * - 总有效滞空时间 T_air = 0.85 * t1 + t2 + tDown
 * - 取 74% 安全系数作为最大安全水平间距，确保玩家无需极限帧起跳即可稳健通过
 */
export function computeMaxReachableGap(speed: number, deltaY: number): number {
  const g = PARKOUR_PHYSICS.GRAVITY;
  const v1 = PARKOUR_PHYSICS.JUMP_VY;
  const v2 = PARKOUR_PHYSICS.DOUBLE_JUMP_VY;

  const t1 = (v1 / g) * 0.85;
  const hAtSecondJump = v1 * t1 - 0.5 * g * t1 * t1;
  const t2 = v2 / g;
  const hPeak = hAtSecondJump + (v2 * v2) / (2 * g);

  const drop = hPeak - deltaY;
  if (drop <= 0.25) {
    return 0;
  }
  const tDown = Math.sqrt((2 * drop) / g);
  const totalAirTime = t1 + t2 + tDown;
  // 留足起跳提前量、落地边距与人类操作余量
  return Math.max(1.2, speed * totalAirTime * 0.68);
}

/** 校验从平台 A 到平台 B 是否必然可跳达（纯数学断言，供生成器与单元测试共用） */
export function isPlatformTransitionReachable(
  from: Pick<ParkourPlatform, 'xEnd' | 'y'>,
  to: Pick<ParkourPlatform, 'xStart' | 'y'>,
  speed: number
): boolean {
  const gap = Math.max(0, to.xStart - from.xEnd);
  const deltaY = to.y - from.y;
  // 向上爬升不得超过二段跳安全高度上限（留出 0.85m 以上净空）
  const maxSafeClimb = PARKOUR_PHYSICS.DOUBLE_JUMP_MAX_HEIGHT - 0.95;
  if (deltaY > maxSafeClimb) {
    return false;
  }
  const maxGap = computeMaxReachableGap(speed, deltaY);
  return gap <= maxGap;
}

export class ParkourCourseGenerator {
  private readonly rng: () => number;
  private readonly rules: ChromaRunnerRules;
  private readonly targetMeters: number | null;
  private nextPlatformId = 1;
  private nextCoinId = 1;
  private cursorX = 0;
  private lastMainY = 0;
  private lastMainColor: RunnerPolarity = 'cyan';
  private lastMainWasBoost = false;
  private finishSpawned = false;
  private segmentIndex = 0;
  private segmentsSinceBoost = 0;

  constructor(seed: number, rules: ChromaRunnerRules) {
    this.rng = createSeededRng(seed);
    this.rules = rules;
    this.targetMeters =
      rules.playMode === 'stage'
        ? STAGE_DIFFICULTY_PROFILES[rules.difficultyLevel].targetMeters
        : null;
  }

  /** 生成初始安全起跑平台并预铺前方 115 米赛道 */
  createInitialCourse(): { platforms: ParkourPlatform[]; coins: ParkourCoin[] } {
    const platforms: ParkourPlatform[] = [];
    const coins: ParkourCoin[] = [];

    // 起跑安全平台：冷青色，长度 28m，确保零输入开局 2+ 秒绝对安全
    const startPlat: ParkourPlatform = {
      id: this.nextPlatformId++,
      xStart: -6,
      xEnd: 26,
      y: 0,
      thickness: 0.72,
      color: 'cyan',
      tier: 'main',
    };
    platforms.push(startPlat);
    this.cursorX = startPlat.xEnd;
    this.lastMainY = 0;
    this.lastMainColor = 'cyan';

    // 起跑引导金币（直观展示奔跑方向与收集反馈）
    for (let i = 0; i < 4; i += 1) {
      coins.push({
        id: this.nextCoinId++,
        x: 11 + i * 2.2,
        y: 1.05,
        collected: false,
        phaseOffset: i * 0.45,
      });
    }

    this.generateAhead(0, platforms, coins);
    return { platforms, coins };
  }

  /** 增量生成至 runnerX + 115m，并自动裁剪身后已离开视野的平台与金币 */
  generateAhead(
    runnerX: number,
    platforms: ParkourPlatform[],
    coins: ParkourCoin[]
  ): void {
    const horizonX = runnerX + 118;

    while (this.cursorX < horizonX && !this.finishSpawned) {
      if (this.targetMeters !== null && this.cursorX >= this.targetMeters - 6) {
        this.spawnFinishRunway(platforms, coins);
        break;
      }
      this.spawnNextSegment(platforms, coins);
    }

    // 清理 runner 身后 34m 以外的过期平台与金币，控制内存常驻上限
    const pruneBeforeX = runnerX - 34;
    let firstKeepPlat = 0;
    while (firstKeepPlat < platforms.length && platforms[firstKeepPlat].xEnd < pruneBeforeX) {
      firstKeepPlat += 1;
    }
    if (firstKeepPlat > 0) {
      platforms.splice(0, firstKeepPlat);
    }

    let firstKeepCoin = 0;
    while (firstKeepCoin < coins.length && coins[firstKeepCoin].x < pruneBeforeX) {
      firstKeepCoin += 1;
    }
    if (firstKeepCoin > 0) {
      coins.splice(0, firstKeepCoin);
    }
  }

  private spawnFinishRunway(platforms: ParkourPlatform[], coins: ParkourCoin[]): void {
    const eff = computeEffectiveDifficulty(this.rules, this.cursorX);
    const targetX = Math.max(this.cursorX + 3.2, this.targetMeters ?? this.cursorX + 4);
    const gap = Math.min(computeMaxReachableGap(eff.speed, 0) * 0.55, targetX - this.cursorX);
    const xStart = this.cursorX + Math.max(2.4, gap);
    const y = Math.max(-2.0, Math.min(2.5, this.lastMainY));

    const finishPlat: ParkourPlatform = {
      id: this.nextPlatformId++,
      xStart,
      xEnd: xStart + 44,
      y,
      thickness: 0.84,
      color: this.lastMainColor,
      tier: 'main',
      isFinish: true,
    };
    platforms.push(finishPlat);

    // 终点凯旋金币列
    for (let i = 0; i < 6; i += 1) {
      coins.push({
        id: this.nextCoinId++,
        x: xStart + 3 + i * 2.2,
        y: y + 1.15,
        collected: false,
        phaseOffset: i * 0.35,
      });
    }

    this.cursorX = finishPlat.xEnd;
    this.finishSpawned = true;
  }

  private spawnNextSegment(platforms: ParkourPlatform[], coins: ParkourCoin[]): void {
    this.segmentIndex += 1;
    const eff = computeEffectiveDifficulty(this.rules, Math.max(0, this.cursorX));
    const speed = eff.speed;

    // 1. 决定是否为白色加速平台（不分颜色，双色均可踩踏并加速 5s）或常规冷暖双色平台
    const isSpeedBoost =
      this.segmentIndex === 2 ||
      (this.segmentIndex > 2 && this.segmentsSinceBoost >= 3 && this.rng() < 0.28);

    if (isSpeedBoost) {
      this.segmentsSinceBoost = 0;
    } else {
      this.segmentsSinceBoost += 1;
    }

    // 首段后的第 1 段强制引入暖金，让玩家迅速体验双色核心机制；第 2 段引入白色加速平台
    let nextColor: RunnerPolarity = this.lastMainColor;
    if (this.segmentIndex === 1) {
      nextColor = 'gold';
    } else if (!isSpeedBoost && this.rng() < eff.colorSwitchChance) {
      nextColor = this.lastMainColor === 'cyan' ? 'gold' : 'cyan';
    }

    // 2. 随机高度变化（受限于 [-3.8, 5.2] 视觉舒适带与二段跳可达爬升上限）
    const maxClimb = Math.min(
      PARKOUR_PHYSICS.DOUBLE_JUMP_MAX_HEIGHT - 1.25,
      1.7 + 1.65 * eff.heightScale
    );
    const maxDrop = 2.0 + 1.9 * eff.heightScale;

    let rawDeltaY: number;
    const r = this.rng();
    if (r < 0.22) {
      // 平稳过渡段
      rawDeltaY = (this.rng() - 0.5) * 0.7;
    } else if (r < 0.62) {
      // 向上跃升段
      rawDeltaY = 0.65 + this.rng() * (maxClimb - 0.65);
    } else {
      // 向下落差段（鼓励自然下落或速降）
      rawDeltaY = -(0.85 + this.rng() * (maxDrop - 0.85));
    }

    let nextY = this.lastMainY + rawDeltaY;
    if (nextY > 5.0) nextY = 5.0 - this.rng() * 1.1;
    if (nextY < -3.6) nextY = -3.6 + this.rng() * 1.1;
    nextY = Math.round(nextY * 10) / 10;

    const deltaY = nextY - this.lastMainY;

    // 3. 按物理可达性严格约束水平间距
    const maxSafeGap = computeMaxReachableGap(speed, deltaY);
    const minGap = Math.min(maxSafeGap * 0.45, Math.max(2.1, speed * 0.21 * eff.gapScale));
    const desiredMaxGap = Math.min(maxSafeGap * 0.82, speed * 0.44 * eff.gapScale);
    const gap =
      desiredMaxGap > minGap
        ? minGap + this.rng() * (desiredMaxGap - minGap)
        : Math.max(1.8, maxSafeGap * 0.58);

    // 若涉及颜色切换或刚离开白色加速平台，保留视觉反应间距（>= 2.8m）让玩家从容变色
    const needsReactionGap = !isSpeedBoost && (nextColor !== this.lastMainColor || this.lastMainWasBoost);
    const finalGap = Math.min(
      maxSafeGap * 0.86,
      needsReactionGap ? Math.max(gap, Math.min(3.0, maxSafeGap * 0.68)) : gap
    );

    const xStart = Math.round((this.cursorX + finalGap) * 100) / 100;
    const baseLength = 7.8 + this.rng() * (8.5 - Math.min(3.2, eff.difficultyIndex * 0.55));
    const length = Math.round((isSpeedBoost ? Math.max(9.2, baseLength) : baseLength) * 100) / 100;
    const xEnd = Math.round((xStart + length) * 100) / 100;

    const mainPlat: ParkourPlatform = {
      id: this.nextPlatformId++,
      xStart,
      xEnd,
      y: nextY,
      thickness: 0.72,
      color: nextColor,
      tier: 'main',
      ...(isSpeedBoost ? { isSpeedBoost: true } : {}),
    };
    platforms.push(mainPlat);

    // 4. 在跳越间隙上布置平滑抛物线金币弧
    if (this.rng() < 0.72) {
      const coinCount = finalGap > 4.2 ? 4 : 3;
      const arcPeakY = Math.max(this.lastMainY, nextY) + 1.55 + (deltaY > 1.2 ? 0.5 : 0);
      for (let i = 0; i < coinCount; i += 1) {
        const t = (i + 1) / (coinCount + 1);
        const cx = this.cursorX + finalGap * t;
        const baseLine = this.lastMainY + deltaY * t;
        const parabola = 4 * t * (1 - t);
        const cy = baseLine + (arcPeakY - baseLine) * parabola + 0.55;
        coins.push({
          id: this.nextCoinId++,
          x: Math.round(cx * 100) / 100,
          y: Math.round(cy * 100) / 100,
          collected: false,
          phaseOffset: i * 0.5,
        });
      }
    } else {
      // 平台表面直线金币
      const count = Math.min(5, Math.max(2, Math.floor(length / 3.0)));
      const startCoinX = xStart + 1.8;
      for (let i = 0; i < count; i += 1) {
        coins.push({
          id: this.nextCoinId++,
          x: Math.round((startCoinX + i * 2.0) * 100) / 100,
          y: Math.round((nextY + 1.05) * 100) / 100,
          collected: false,
          phaseOffset: i * 0.4,
        });
      }
    }

    // 5. 高低双层可选分叉路线（上层高能奖励 或 下层速降安全捷径）
    const canSpawnSplit =
      this.segmentIndex >= 2 &&
      length >= 8.5 &&
      (this.targetMeters === null || xEnd < this.targetMeters - 28) &&
      this.rng() < eff.splitRouteChance;

    if (canSpawnSplit) {
      const spawnLower = nextY > -1.2 && (nextY > 2.2 || this.rng() < 0.58);
      if (spawnLower) {
        // 下层速降/下落可选路线：位于主平台下方 2.6m~3.3m，并向后多延伸 2.5m 以便自然起跳回主线
        const lowerY = Math.round((nextY - (2.6 + this.rng() * 0.7)) * 10) / 10;
        const lowerColor: RunnerPolarity =
          this.rng() < 0.5 ? nextColor : nextColor === 'cyan' ? 'gold' : 'cyan';
        const lowerStart = Math.round((xStart - 0.6) * 100) / 100;
        const lowerEnd = Math.round((xEnd + 1.6) * 100) / 100;
        platforms.push({
          id: this.nextPlatformId++,
          xStart: lowerStart,
          xEnd: lowerEnd,
          y: lowerY,
          thickness: 0.68,
          color: lowerColor,
          tier: 'lower',
        });

        // 下层速降奖励金币线
        const lowCoins = 4;
        for (let i = 0; i < lowCoins; i += 1) {
          coins.push({
            id: this.nextCoinId++,
            x: Math.round((lowerStart + 2.0 + i * 2.1) * 100) / 100,
            y: Math.round((lowerY + 1.05) * 100) / 100,
            collected: false,
            phaseOffset: i * 0.55,
          });
        }
      } else if (nextY < 2.8) {
        // 上层二段跳高收益路线：位于主平台上方 2.5m~3.1m，可轻松通过二段跳跃上
        const upperY = Math.round((nextY + (2.4 + this.rng() * 0.65)) * 10) / 10;
        const upperColor: RunnerPolarity = nextColor === 'cyan' ? 'gold' : 'cyan';
        const upperStart = Math.round((xStart + 1.4) * 100) / 100;
        const upperEnd = Math.round((xEnd - 0.5) * 100) / 100;
        if (upperEnd - upperStart >= 5.2) {
          platforms.push({
            id: this.nextPlatformId++,
            xStart: upperStart,
            xEnd: upperEnd,
            y: upperY,
            thickness: 0.64,
            color: upperColor,
            tier: 'upper',
          });
          // 上层高密度奖励金币
          const upCoins = Math.min(5, Math.floor((upperEnd - upperStart) / 1.55));
          for (let i = 0; i < upCoins; i += 1) {
            coins.push({
              id: this.nextCoinId++,
              x: Math.round((upperStart + 1.2 + i * 1.55) * 100) / 100,
              y: Math.round((upperY + 1.1) * 100) / 100,
              collected: false,
              phaseOffset: i * 0.45,
            });
          }
        }
      }
    }

    this.cursorX = xEnd;
    this.lastMainY = nextY;
    this.lastMainColor = nextColor;
    this.lastMainWasBoost = isSpeedBoost;
  }
}
