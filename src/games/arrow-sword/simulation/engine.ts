import type {
  GameSession,
  HudState,
  InputFrame,
  MatchLaunchSnapshot,
  MatchResultEvent,
  SoundEventKind,
} from '../../../platform/games/contracts';
import {
  ARROW_SWORD_MODE_PROFILES,
  EPIC_GATE_TEMPLATES,
  POSITIVE_GATE_TEMPLATES,
  TRADEOFF_GATE_TEMPLATES,
  applyGateEffect,
  computeXpForNextLevel,
  createInitialStats,
  findUpgradeCard,
  migrateArrowSwordRules,
  rollUpgradeChoices,
  saveArrowSwordRunRecord,
  type GateTemplate,
} from '../rules';
import {
  ARROW_SPEED,
  DESPAWN_Z,
  GATE_TRIGGER_HALF_Z,
  HERO_HIT_RADIUS,
  LANE_INDICES,
  LANE_WIDTH,
  PLAYER_Z,
  SPAWN_Z,
  SWORD_SPEED,
  laneToX,
  type ArrowSwordRules,
  type ArrowSwordWorld,
  type AttributeGateEntity,
  type EnemyArchetype,
  type EnemyEntity,
  type FxPulseEvent,
  type LaneIndex,
} from '../types';

/** 轻量可复现伪随机数生成器（Mulberry32） */
class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 0x12345678;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  pick<T>(list: readonly T[]): T {
    const idx = Math.min(list.length - 1, Math.floor(this.next() * list.length));
    return list[idx];
  }
}

const BOSS_NAMES = [
  '铁甲巨魔领主',
  '深渊龙角魔将',
  '熔岩战斧霸主',
  '暗影圣殿暴君',
  '永夜毁灭魔神',
] as const;

export class ArrowSwordSession implements GameSession<ArrowSwordWorld> {
  private readonly snapshot: MatchLaunchSnapshot<ArrowSwordRules>;
  private readonly rules: ArrowSwordRules;
  private readonly primarySlotId: string;
  private seed: number;
  private rng!: SeededRng;
  private world!: ArrowSwordWorld;
  private nextEntityId = 1;
  private nextGateRowId = 1;
  private arrowCooldown = 0;
  private swordCooldown = 0;
  private nextGateDistance = 0;
  private nextWaveDistance = 0;
  private bossMilestones: number[] = [];
  private nextBossMilestoneIdx = 0;
  private nextEndlessBossDistance = 150;
  private queuedExternalSounds: SoundEventKind[] = [];
  private queuedLaneDelta = 0;
  private resultRecorded = false;

  constructor(snapshot: MatchLaunchSnapshot<ArrowSwordRules>) {
    this.snapshot = snapshot;
    this.rules = migrateArrowSwordRules(snapshot.rules).rules;
    this.primarySlotId = snapshot.players[0]?.slotId ?? 'p1';
    this.seed = snapshot.sessionSeed || 0x20261129;
    this.initWorld(this.seed);
  }

  private initWorld(seed: number): void {
    this.rng = new SeededRng(seed);
    this.nextEntityId = 1;
    this.nextGateRowId = 1;
    this.arrowCooldown = 0.08;
    this.swordCooldown = 0.45;
    this.queuedExternalSounds = [];
    this.queuedLaneDelta = 0;
    this.resultRecorded = false;

    const profile = ARROW_SWORD_MODE_PROFILES[this.rules.mode];
    const stats = createInitialStats(this.rules.startingHp);

    if (this.rules.mode === 'normal') {
      this.bossMilestones = [135, 285];
    } else if (this.rules.mode === 'hard') {
      this.bossMilestones = [135, 265, 405];
    } else {
      this.bossMilestones = [];
      this.nextEndlessBossDistance = 145;
    }
    this.nextBossMilestoneIdx = 0;

    this.world = {
      mode: this.rules.mode,
      outcome: 'playing',
      outcomeReason: '',
      elapsedSeconds: 0,
      distance: 0,
      targetDistance: profile.targetMeters,
      forwardSpeed: this.rules.baseForwardSpeed,
      waveIndex: 1,
      score: 0,
      kills: 0,
      bossesDefeated: 0,
      level: 1,
      xp: 0,
      xpToNext: computeXpForNextLevel(1),
      pendingLevelUps: 0,
      pendingChoices: [],
      chosenUpgradeHistory: [],
      hero: {
        lane: 0,
        x: 0,
        prevX: 0,
        tiltRoll: 0,
        runPhase: 0,
        bowRecoil: 0,
        hurtFlashTimer: 0,
        invulnTimer: 0,
        alive: true,
      },
      stats,
      gates: [],
      enemies: [],
      projectiles: [],
      hazards: [],
      xpOrbs: [],
      fx: [],
      activeBossId: null,
      toast: null,
      cameraShake: 0,
      hudVersion: 1,
    };

    // 开局铺设前方可见的首排基础属性门与初始小怪；后续属性门大幅拉大间隔，避免频繁叠满无敌
    this.spawnGateRowAtZ(-26, true);
    this.spawnInitialMonsterWave();
    this.nextGateDistance = 62;
    this.nextWaveDistance = 13;
  }

  /** 重新开始一局（可选换新随机种子） */
  restart(freshSeed = true): void {
    if (freshSeed) {
      this.seed = ((this.seed * 1664525 + 1013904223) >>> 0) || 0x20261201;
    }
    this.initWorld(this.seed);
  }

  /** 供触屏按钮或滑动手势直接触发单格左/右移动 */
  stepLane(delta: -1 | 1): void {
    if (this.world.outcome !== 'playing' || this.world.pendingChoices.length > 0) return;
    this.queuedLaneDelta += delta;
  }

  /** 升级 3 选 1 增益确认：立即应用属性并在没有剩余队列升级时恢复战斗 */
  selectUpgrade(choiceId: string): boolean {
    if (this.world.pendingChoices.length === 0) return false;
    const valid = this.world.pendingChoices.find((c) => c.id === choiceId);
    if (!valid) return false;

    const card = findUpgradeCard(valid.id);
    if (card) {
      card.apply(this.world.stats);
    }
    // 升级附带小幅生命振奋与视觉光环
    this.world.stats.hp = Math.min(this.world.stats.maxHp, this.world.stats.hp + 8);
    this.world.chosenUpgradeHistory.push(valid.title);
    this.world.pendingChoices = [];
    this.pushFx('levelup', this.world.hero.x, 1.2, PLAYER_Z, 0.75, `升级：${valid.title}`);
    this.setToast(`获得增益：${valid.title}（${valid.statDelta}）`, 'epic');
    this.queuedExternalSounds.push('arrow_levelup');

    if (this.world.pendingLevelUps > 0) {
      this.world.pendingLevelUps -= 1;
      this.world.pendingChoices = rollUpgradeChoices(() => this.rng.next(), this.world.stats);
    }

    this.world.hudVersion += 1;
    return true;
  }

  getWorldState(): ArrowSwordWorld {
    return this.world;
  }

  getHudState(): HudState {
    const w = this.world;
    const primaryPlayer = this.snapshot.players[0];
    return {
      phase: w.outcome === 'playing' ? 'playing' : 'match_over',
      roundNumber: w.waveIndex,
      targetScore: w.targetDistance ?? 9999,
      countdownSeconds: 0,
      battleElapsedSeconds: w.elapsedSeconds,
      roundTimeRemainingSeconds: null,
      mapCode: `${w.mode.toUpperCase()}-${Math.floor(w.distance)}M`,
      players: [
        {
          slotId: this.primarySlotId,
          displayName: primaryPlayer?.displayName ?? '游侠',
          colorHex: primaryPlayer?.colorHex ?? '#F59E0B',
          score: w.score,
          alive: w.hero.alive,
          ammo: w.stats.arrowCount,
          maxAmmo: 7,
          reloadProgress: 0,
          hp: Math.ceil(w.stats.hp),
          maxHp: w.stats.maxHp,
          statusItems: [],
        },
      ],
      roundBanner: null,
      customSignature: [
        w.hudVersion,
        w.outcome,
        Math.floor(w.distance),
        Math.ceil(w.stats.hp),
        w.stats.maxHp,
        w.level,
        w.xp,
        w.kills,
        w.pendingChoices.length,
        w.activeBossId ?? 0,
        w.activeBossId
          ? Math.ceil(w.enemies.find((e) => e.id === w.activeBossId)?.hp ?? 0)
          : 0,
        w.toast?.id ?? 0,
      ].join('|'),
    };
  }

  getMatchResult(): MatchResultEvent | null {
    if (this.world.outcome === 'playing') return null;
    const primaryPlayer = this.snapshot.players[0];
    return {
      gameId: 'arrow-sword',
      winnerSlotIds: this.world.outcome === 'victory' ? [this.primarySlotId] : [],
      isTie: false,
      scores: { [this.primarySlotId]: this.world.score },
      drawRounds: 0,
      totalRounds: this.world.waveIndex,
      totalBattleSeconds: this.world.elapsedSeconds,
      mapCode: `${this.world.mode.toUpperCase()}-${Math.floor(this.world.distance)}M`,
      players: [
        {
          slotId: this.primarySlotId,
          displayName: primaryPlayer?.displayName ?? '游侠',
          colorHex: primaryPlayer?.colorHex ?? '#F59E0B',
          score: this.world.score,
        },
      ],
    };
  }

  step(dtSeconds: number, input: InputFrame) {
    const sounds: SoundEventKind[] = [];
    if (this.queuedExternalSounds.length > 0) {
      sounds.push(...this.queuedExternalSounds);
      this.queuedExternalSounds = [];
    }

    const w = this.world;

    // 结局或升级 3 选 1 期间暂停战斗模拟（保留 3D 场景清晰定格）
    if (w.outcome !== 'playing' || w.pendingChoices.length > 0) {
      w.hero.prevX = w.hero.x;
      return { sounds };
    }

    const dt = Math.min(0.05, Math.max(0.001, dtSeconds));
    w.elapsedSeconds += dt;
    w.cameraShake = Math.max(0, w.cameraShake - dt * 2.8);

    if (w.toast) {
      w.toast.timer -= dt;
      if (w.toast.timer <= 0) {
        w.toast = null;
        w.hudVersion += 1;
      }
    }

    // 1. 左右移动一格输入（单次按下精准切 1 车道）
    const leftAction = input.getAction(this.primarySlotId, 'moveLeft');
    const rightAction = input.getAction(this.primarySlotId, 'moveRight');
    let laneDelta = this.queuedLaneDelta;
    this.queuedLaneDelta = 0;
    if (leftAction.justPressed) laneDelta -= 1;
    if (rightAction.justPressed) laneDelta += 1;

    if (laneDelta !== 0) {
      const nextLane = Math.max(-1, Math.min(1, w.hero.lane + Math.sign(laneDelta))) as LaneIndex;
      if (nextLane !== w.hero.lane) {
        w.hero.lane = nextLane;
        w.hero.tiltRoll = -Math.sign(laneDelta) * 0.32;
        sounds.push('arrow_step');
      }
    }

    // 英雄横向平滑位移与奔跑姿态更新
    w.hero.prevX = w.hero.x;
    const targetX = laneToX(w.hero.lane);
    const lerpFactor = 1 - Math.exp(-18 * dt);
    w.hero.x += (targetX - w.hero.x) * lerpFactor;
    w.hero.tiltRoll *= Math.exp(-10 * dt);
    w.hero.bowRecoil = Math.max(0, w.hero.bowRecoil - dt * 5.5);
    w.hero.hurtFlashTimer = Math.max(0, w.hero.hurtFlashTimer - dt);
    w.hero.invulnTimer = Math.max(0, w.hero.invulnTimer - dt);

    const activeBoss = w.activeBossId !== null
      ? w.enemies.find((e) => e.id === w.activeBossId && e.alive) ?? null
      : null;

    // 2. 自动往前走（Boss 对决期放缓桥面推进并锁定里程，击败 Boss 后继续突进）
    const speedScale = 1 + Math.min(0.45, w.distance / 750);
    w.forwardSpeed = this.rules.baseForwardSpeed * speedScale;
    const worldAdvanceSpeed = activeBoss ? w.forwardSpeed * 0.35 : w.forwardSpeed;
    w.hero.runPhase += dt * (activeBoss ? 8.5 : 11.5);

    if (!activeBoss) {
      w.distance += w.forwardSpeed * dt;
      w.waveIndex = Math.max(1, Math.floor(w.distance / 32) + 1);
      this.checkSpawners(sounds);
    }

    // 3. 自动射击（箭矢齐射 + 穿刺飞剑）
    this.updateAutoFire(dt, sounds);

    // 4. 更新属性门并检测玩家穿过增益
    this.updateGates(dt, worldAdvanceSpeed, sounds);

    // 5. 更新子弹与飞剑
    this.updateProjectiles(dt, sounds);

    // 6. 更新怪物与 Boss AI、预警技能与碰撞
    this.updateEnemies(dt, worldAdvanceSpeed, sounds);

    // 7. 更新 Boss 投掷物/冲击波危险区
    this.updateHazards(dt, sounds);

    // 8. 更新经验球磁吸与升级 3 选 1 触发
    this.updateXpOrbs(dt, sounds);

    // 9. 更新粒子脉冲生命周期
    for (let i = w.fx.length - 1; i >= 0; i -= 1) {
      w.fx[i].age += dt;
      if (w.fx[i].age >= w.fx[i].duration) {
        w.fx.splice(i, 1);
      }
    }

    // 10. 胜负判定
    if (w.stats.hp <= 0) {
      w.stats.hp = 0;
      w.hero.alive = false;
      w.outcome = 'defeat';
      w.outcomeReason = `行进 ${Math.floor(w.distance)}m，倒在怪潮冲锋下`;
      sounds.push('arrow_defeat');
      this.recordOutcomeOnce(false);
      w.hudVersion += 1;
      return { sounds, matchResult: this.getMatchResult() ?? undefined };
    }

    if (
      w.targetDistance !== null &&
      w.distance >= w.targetDistance &&
      w.activeBossId === null &&
      this.nextBossMilestoneIdx >= this.bossMilestones.length
    ) {
      w.outcome = 'victory';
      w.outcomeReason = `击破全部守关 Boss，征服 ${w.targetDistance}m 石城箭桥！`;
      w.score += 500;
      sounds.push('arrow_victory');
      this.recordOutcomeOnce(true);
      w.hudVersion += 1;
      return { sounds, matchResult: this.getMatchResult() ?? undefined };
    }

    return { sounds };
  }

  private recordOutcomeOnce(victory: boolean): void {
    if (this.resultRecorded) return;
    this.resultRecorded = true;
    saveArrowSwordRunRecord({
      mode: this.world.mode,
      victory,
      distance: this.world.distance,
      score: this.world.score,
      bossesDefeated: this.world.bossesDefeated,
    });
  }

  private spawnInitialMonsterWave(): void {
    // 初始 3 只中低血量史莱姆（中路 2 只 + 左/右路 1 只），开局即可享受连射爆经验爽感
    this.spawnEnemy('slime', 0, -34, 1);
    this.spawnEnemy('slime', 0, -42, 1);
    this.spawnEnemy('slime', -1, -46, 1);
    this.spawnEnemy('slime', 1, -52, 1);
  }

  private checkSpawners(sounds: SoundEventKind[]): void {
    const w = this.world;

    // 检查是否到达 Boss 里程碑
    if (w.mode !== 'endless') {
      if (
        this.nextBossMilestoneIdx < this.bossMilestones.length &&
        w.distance >= this.bossMilestones[this.nextBossMilestoneIdx]
      ) {
        const tier = this.nextBossMilestoneIdx + 1;
        this.nextBossMilestoneIdx += 1;
        this.spawnBoss(tier, sounds);
        return;
      }
    } else if (w.distance >= this.nextEndlessBossDistance) {
      const tier = w.bossesDefeated + 1;
      this.nextEndlessBossDistance += 150;
      this.spawnBoss(tier, sounds);
      return;
    }

    // 定时刷出属性门排（间隔 68~88m，约 6.5~8.5 秒一排，随推进略微拉长，保持战斗张力）
    if (w.distance >= this.nextGateDistance) {
      this.spawnGateRowAtZ(SPAWN_Z, false);
      const distanceStretch = Math.min(24, w.distance * 0.05);
      this.nextGateDistance = w.distance + 68 + distanceStretch + this.rng.next() * 14;
    }

    // 定时刷出普通怪物波次
    if (w.distance >= this.nextWaveDistance) {
      this.spawnMonsterWave();
      const spacing = Math.max(9.5, 14.5 - w.waveIndex * 0.35);
      this.nextWaveDistance = w.distance + spacing;
    }
  }

  private spawnGateRowAtZ(z: number, isOpeningRow: boolean): void {
    const rowId = this.nextGateRowId++;
    const lanes: LaneIndex[] = isOpeningRow
      ? [-1, 0, 1]
      : this.rng.next() < 0.35
      ? [-1, 0, 1]
      : this.rng.next() < 0.5
      ? [-1, 1]
      : this.rng.next() < 0.5
      ? [-1, 0]
      : [0, 1];

    const usedTitles = new Set<string>();
    let hasRiskAlready = false;
    let hasEpicAlready = false;

    for (let i = 0; i < lanes.length; i += 1) {
      const lane = lanes[i];
      let tpl: GateTemplate;

      if (isOpeningRow) {
        // 首排提供克制的基础三选一（疾风射速 / 锋刃攻击 / 剑气淬炼），避免开局即雪球失控
        const openingPool = [
          POSITIVE_GATE_TEMPLATES[1],
          POSITIVE_GATE_TEMPLATES[0],
          POSITIVE_GATE_TEMPLATES[2],
        ];
        tpl = openingPool[i % openingPool.length];
      } else {
        const roll = this.rng.next();
        if (!hasRiskAlready && lanes.length >= 2 && roll < 0.32 && this.world.distance > 50) {
          hasRiskAlready = true;
          tpl = this.pickUniqueTemplate(TRADEOFF_GATE_TEMPLATES, usedTitles);
        } else if (!hasEpicAlready && roll > 0.89 && this.world.distance > 75) {
          hasEpicAlready = true;
          tpl = this.pickUniqueTemplate(EPIC_GATE_TEMPLATES, usedTitles);
        } else {
          tpl = this.pickUniqueTemplate(POSITIVE_GATE_TEMPLATES, usedTitles);
        }
      }

      usedTitles.add(tpl.title);
      const gate: AttributeGateEntity = {
        id: this.nextEntityId++,
        rowId,
        lane,
        x: laneToX(lane),
        z,
        prevZ: z,
        kind: tpl.kind,
        title: tpl.title,
        effectText: tpl.effectText,
        secondaryText: tpl.secondaryText,
        effect: { ...tpl.effect },
        resolved: false,
        chosen: false,
        resolveTimer: 0,
      };
      this.world.gates.push(gate);
    }
  }

  private pickUniqueTemplate(
    pool: readonly GateTemplate[],
    usedTitles: Set<string>
  ): GateTemplate {
    const filtered = pool.filter((t) => !usedTitles.has(t.title));
    return this.rng.pick(filtered.length > 0 ? filtered : pool);
  }

  private spawnMonsterWave(): void {
    const w = this.world;
    const tier = Math.max(1, 1 + w.distance / 85);
    const count = Math.min(4, 2 + Math.floor(w.waveIndex / 3));

    for (let i = 0; i < count; i += 1) {
      const lane = this.rng.pick(LANE_INDICES);
      const zOffset = SPAWN_Z - i * (3.8 + this.rng.next() * 2.4);
      const roll = this.rng.next();
      let arch: EnemyArchetype = 'slime';
      if (w.distance > 55 && roll > 0.78) {
        arch = 'charger';
      } else if (w.distance > 25 && roll > 0.48) {
        arch = 'goblin';
      }
      this.spawnEnemy(arch, lane, zOffset, tier);
    }
  }

  private spawnEnemy(
    archetype: EnemyArchetype,
    lane: LaneIndex,
    z: number,
    tier: number
  ): EnemyEntity {
    const profile = ARROW_SWORD_MODE_PROFILES[this.world.mode];
    const scale = profile.enemyHpScale * (0.85 + tier * 0.35);

    let name = '深渊史莱姆';
    let maxHp = Math.round(22 * scale);
    let speed = 2.6;
    let contactDamage = 14;
    let radius = 0.85;
    let xpValue = 10;

    if (archetype === 'goblin') {
      name = '持盾哥布林';
      maxHp = Math.round(48 * scale);
      speed = 1.9;
      contactDamage = 18;
      radius = 0.95;
      xpValue = 18;
    } else if (archetype === 'charger') {
      name = '狂暴冲锋兽';
      maxHp = Math.round(38 * scale);
      speed = 3.2;
      contactDamage = 22;
      radius = 0.92;
      xpValue = 22;
    }

    const x = laneToX(lane);
    const enemy: EnemyEntity = {
      id: this.nextEntityId++,
      archetype,
      name,
      lane,
      x,
      prevX: x,
      z,
      prevZ: z,
      hp: maxHp,
      maxHp,
      contactDamage,
      speed,
      radius,
      xpValue,
      hitFlashTimer: 0,
      slowTimer: 0,
      telegraphTimer: 0,
      telegraphDuration: 1.0,
      telegraphLanes: [],
      attackCooldown: archetype === 'charger' ? 1.8 : 99,
      isBoss: false,
      bossTier: 0,
      bossHoldZ: -18,
      bossStrafeDir: 1,
      alive: true,
      koTimer: 0,
    };
    this.world.enemies.push(enemy);
    return enemy;
  }

  private spawnBoss(tier: number, sounds: SoundEventKind[]): void {
    const w = this.world;
    const profile = ARROW_SWORD_MODE_PROFILES[w.mode];
    const baseHp = 380 + (tier - 1) * 340;
    const maxHp = Math.round(baseHp * profile.enemyHpScale);
    const bossName = BOSS_NAMES[(tier - 1) % BOSS_NAMES.length];

    const boss: EnemyEntity = {
      id: this.nextEntityId++,
      archetype: 'boss',
      name: `Lv.${tier} ${bossName}`,
      lane: 0,
      x: 0,
      prevX: 0,
      z: SPAWN_Z + 8,
      prevZ: SPAWN_Z + 8,
      hp: maxHp,
      maxHp,
      contactDamage: 30,
      speed: 7.5,
      radius: 1.75,
      xpValue: 85 + tier * 35,
      hitFlashTimer: 0,
      slowTimer: 0,
      telegraphTimer: 0,
      telegraphDuration: 1.35,
      telegraphLanes: [],
      attackCooldown: 1.9,
      isBoss: true,
      bossTier: tier,
      bossHoldZ: -19.5,
      bossStrafeDir: tier % 2 === 0 ? -1 : 1,
      alive: true,
      koTimer: 0,
    };
    w.enemies.push(boss);
    w.activeBossId = boss.id;
    w.cameraShake = 0.45;
    this.setToast(`警告！守关 Boss「${bossName}」现身！`, 'boss');
    sounds.push('arrow_boss_warn');
    w.hudVersion += 1;
  }

  private updateAutoFire(dt: number, sounds: SoundEventKind[]): void {
    const w = this.world;
    const s = w.stats;

    // 1. 自动齐射箭矢
    this.arrowCooldown -= dt;
    if (this.arrowCooldown <= 0) {
      this.arrowCooldown = 1 / Math.max(1, s.fireRate);
      w.hero.bowRecoil = 1;
      const count = s.arrowCount;
      const spacing = count <= 3 ? 0.42 : 0.34;
      for (let i = 0; i < count; i += 1) {
        const offsetIdx = i - (count - 1) / 2;
        const spawnX = w.hero.x + offsetIdx * spacing;
        const spreadVx = count >= 4 ? offsetIdx * 0.65 : 0;
        const isCrit = this.rng.next() < s.critChance;
        const damage = Math.round(s.attackDamage * (isCrit ? s.critMultiplier : 1));
        w.projectiles.push({
          id: this.nextEntityId++,
          kind: 'arrow',
          x: spawnX,
          prevX: spawnX,
          y: 1.28,
          z: PLAYER_Z - 0.9,
          prevZ: PLAYER_Z - 0.9,
          vx: spreadVx,
          vz: -ARROW_SPEED,
          damage,
          isCrit,
          pierceLeft: s.pierceCount,
          hitEnemyIds: [],
          age: 0,
          maxAge: 1.75,
        });
      }
      sounds.push('arrow_shoot');
    }

    // 2. 自动御剑发射（每把飞剑自带穿透与高额剑伤）
    if (s.swordCount > 0) {
      this.swordCooldown -= dt;
      if (this.swordCooldown <= 0) {
        this.swordCooldown = 1 / Math.max(0.4, s.swordRate);
        const count = s.swordCount;
        for (let i = 0; i < count; i += 1) {
          const offsetIdx = i - (count - 1) / 2;
          const spawnX = w.hero.x + offsetIdx * 0.72;
          const isCrit = this.rng.next() < s.critChance;
          const damage = Math.round(s.swordDamage * (isCrit ? s.critMultiplier : 1));
          w.projectiles.push({
            id: this.nextEntityId++,
            kind: 'sword',
            x: spawnX,
            prevX: spawnX,
            y: 1.55,
            z: PLAYER_Z - 0.5,
            prevZ: PLAYER_Z - 0.5,
            vx: offsetIdx * 0.45,
            vz: -SWORD_SPEED,
            damage,
            isCrit,
            pierceLeft: 2 + s.pierceCount,
            hitEnemyIds: [],
            age: 0,
            maxAge: 1.9,
          });
        }
        sounds.push('arrow_sword_cast');
      }
    }
  }

  private updateGates(
    dt: number,
    worldAdvanceSpeed: number,
    sounds: SoundEventKind[]
  ): void {
    const w = this.world;

    for (let i = w.gates.length - 1; i >= 0; i -= 1) {
      const g = w.gates[i];
      g.prevZ = g.z;
      g.z += worldAdvanceSpeed * dt;

      if (g.resolved) {
        g.resolveTimer += dt;
        if (g.resolveTimer >= 0.45 || g.z > DESPAWN_Z) {
          w.gates.splice(i, 1);
        }
        continue;
      }

      // 判定玩家穿过属性门（横向同车道且纵向穿过 z = 0）
      if (
        Math.abs(g.z - PLAYER_Z) <= GATE_TRIGGER_HALF_Z &&
        Math.abs(g.x - w.hero.x) <= LANE_WIDTH * 0.48
      ) {
        g.resolved = true;
        g.chosen = true;
        applyGateEffect(w.stats, g.effect);
        w.score += g.kind === 'epic' ? 45 : 20;

        // 同排其他门立即破碎锁定（经典箭箭剑三选一/二选一博弈）
        for (const sibling of w.gates) {
          if (sibling.rowId === g.rowId && sibling.id !== g.id) {
            sibling.resolved = true;
            sibling.chosen = false;
          }
        }

        const label = g.secondaryText
          ? `${g.effectText} / ${g.secondaryText}`
          : g.effectText;
        this.pushFx(
          g.kind === 'tradeoff' ? 'gate_risk' : 'gate_good',
          g.x,
          1.4,
          PLAYER_Z,
          0.6,
          label
        );
        this.setToast(
          `${g.title}：${label}`,
          g.kind === 'epic' ? 'epic' : g.kind === 'tradeoff' ? 'risk' : 'good'
        );
        sounds.push(g.kind === 'tradeoff' ? 'arrow_gate_risk' : 'arrow_gate_good');
        w.hudVersion += 1;
        continue;
      }

      if (g.z > DESPAWN_Z) {
        w.gates.splice(i, 1);
      }
    }
  }

  private updateProjectiles(dt: number, sounds: SoundEventKind[]): void {
    const w = this.world;

    for (let i = w.projectiles.length - 1; i >= 0; i -= 1) {
      const p = w.projectiles[i];
      p.prevX = p.x;
      p.prevZ = p.z;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.age += dt;

      if (p.age >= p.maxAge || p.z < SPAWN_Z - 8) {
        w.projectiles.splice(i, 1);
        continue;
      }

      let removed = false;
      for (const e of w.enemies) {
        if (!e.alive || p.hitEnemyIds.includes(e.id)) continue;
        const hitX = Math.abs(p.x - e.x) <= e.radius + (p.kind === 'sword' ? 0.55 : 0.38);
        const hitZ = p.z <= e.z + e.radius + 0.8 && p.prevZ >= e.z - e.radius - 1.4;
        if (!hitX || !hitZ) continue;

        p.hitEnemyIds.push(e.id);
        this.damageEnemy(e, p.damage, p.isCrit, p.kind, sounds);

        if (p.pierceLeft > 0) {
          p.pierceLeft -= 1;
        } else {
          w.projectiles.splice(i, 1);
          removed = true;
          break;
        }
      }
      if (removed) continue;
    }
  }

  private damageEnemy(
    e: EnemyEntity,
    damage: number,
    isCrit: boolean,
    sourceKind: 'arrow' | 'sword' | 'lightning',
    sounds: SoundEventKind[]
  ): void {
    if (!e.alive) return;
    const w = this.world;
    e.hp -= damage;
    e.hitFlashTimer = 0.14;

    // 轻微击退反馈（Boss 霸体减半）
    if (!e.isBoss) {
      e.z -= sourceKind === 'sword' ? 0.45 : 0.22;
    }

    // 寒冰减速
    if (w.stats.frostLevel > 0 && sourceKind !== 'lightning') {
      e.slowTimer = Math.max(e.slowTimer, 2.0 + w.stats.frostLevel * 0.5);
    }

    this.pushFx(isCrit ? 'crit' : 'hit', e.x, e.isBoss ? 2.1 : 1.15, e.z, 0.28);

    // 雷霆连锁溅射（命中后自动弹射附近 1~3 名敌人）
    if (w.stats.lightningLevel > 0 && sourceKind === 'arrow') {
      const chainCount = w.stats.lightningLevel;
      const chainDmg = Math.max(4, Math.round(damage * (0.45 + w.stats.lightningLevel * 0.12)));
      let bounced = 0;
      for (const other of w.enemies) {
        if (!other.alive || other.id === e.id) continue;
        const dist = Math.hypot(other.x - e.x, other.z - e.z);
        if (dist <= 6.8) {
          this.pushFx('lightning', other.x, 1.3, other.z, 0.25);
          this.damageEnemy(other, chainDmg, false, 'lightning', sounds);
          bounced += 1;
          if (bounced >= chainCount) break;
        }
      }
    }

    if (e.hp <= 0) {
      e.hp = 0;
      e.alive = false;
      e.koTimer = 0.38;
      w.kills += 1;
      w.score += e.isBoss ? 250 * e.bossTier : e.archetype === 'goblin' ? 30 : 20;

      if (w.stats.lifestealOnKill > 0) {
        w.stats.hp = Math.min(w.stats.maxHp, w.stats.hp + w.stats.lifestealOnKill);
      }

      // 爆出可磁吸经验球
      const orbCount = e.isBoss ? 8 : e.archetype === 'slime' ? 1 : 2;
      const perOrbXp = Math.max(4, Math.round(e.xpValue / orbCount));
      for (let k = 0; k < orbCount; k += 1) {
        const ox = e.x + (this.rng.next() - 0.5) * (e.isBoss ? 3.2 : 1.0);
        const oz = e.z + (this.rng.next() - 0.5) * 1.4;
        w.xpOrbs.push({
          id: this.nextEntityId++,
          x: ox,
          prevX: ox,
          y: 0.7,
          z: oz,
          prevZ: oz,
          value: perOrbXp,
          age: 0,
        });
      }

      this.pushFx('kill', e.x, e.isBoss ? 2.0 : 1.0, e.z, 0.45);

      if (e.isBoss) {
        w.bossesDefeated += 1;
        w.activeBossId = null;
        w.cameraShake = 0.65;
        w.stats.hp = Math.min(w.stats.maxHp, w.stats.hp + 25);
        this.setToast(`Boss「${e.name}」已被击溃！回复 +25 HP`, 'epic');
        sounds.push('arrow_boss_down');
      } else {
        sounds.push('arrow_hit');
      }
      w.hudVersion += 1;
    } else if (sourceKind !== 'lightning') {
      sounds.push('arrow_hit');
    }
  }

  private updateEnemies(
    dt: number,
    worldAdvanceSpeed: number,
    sounds: SoundEventKind[]
  ): void {
    const w = this.world;

    for (let i = w.enemies.length - 1; i >= 0; i -= 1) {
      const e = w.enemies[i];
      e.prevX = e.x;
      e.prevZ = e.z;
      e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
      e.slowTimer = Math.max(0, e.slowTimer - dt);

      if (!e.alive) {
        e.koTimer -= dt;
        e.z += worldAdvanceSpeed * 0.4 * dt;
        if (e.koTimer <= 0) {
          w.enemies.splice(i, 1);
        }
        continue;
      }

      const slowFactor = e.slowTimer > 0 ? Math.max(0.42, 0.72 - w.stats.frostLevel * 0.1) : 1;

      if (e.isBoss) {
        // Boss 进场停驻在 bossHoldZ 附近展开三车道压迫战
        if (e.z < e.bossHoldZ) {
          e.z = Math.min(e.bossHoldZ, e.z + e.speed * dt);
        } else {
          // 缓慢横移巡弋
          e.x += e.bossStrafeDir * 1.9 * slowFactor * dt;
          if (e.x > LANE_WIDTH * 0.85) {
            e.x = LANE_WIDTH * 0.85;
            e.bossStrafeDir = -1;
          } else if (e.x < -LANE_WIDTH * 0.85) {
            e.x = -LANE_WIDTH * 0.85;
            e.bossStrafeDir = 1;
          }

          // Boss 周期性预警 1~2 条车道并释放巨石/震荡波，引导玩家左右移动一格闪避
          if (e.telegraphTimer > 0) {
            e.telegraphTimer -= dt;
            if (e.telegraphTimer <= 0) {
              for (const targetLane of e.telegraphLanes) {
                w.hazards.push({
                  id: this.nextEntityId++,
                  lane: targetLane,
                  x: laneToX(targetLane),
                  z: e.z + 1.6,
                  prevZ: e.z + 1.6,
                  speed: 23 + e.bossTier * 2.5,
                  radius: 0.95,
                  damage: 18 + e.bossTier * 4,
                  kind: e.bossTier >= 2 ? 'shockwave' : 'boulder',
                  age: 0,
                });
              }
              this.pushFx('boss_slam', e.x, 0.6, e.z + 1.5, 0.4);
              w.cameraShake = Math.max(w.cameraShake, 0.35);
              e.telegraphLanes = [];
              e.attackCooldown = Math.max(1.5, 2.6 - e.bossTier * 0.25);
              sounds.push('arrow_boss_warn');
            }
          } else {
            e.attackCooldown -= dt;
            if (e.attackCooldown <= 0) {
              // 总是留出至少 1 条安全车道，确保 100% 公平可躲
              const safeLane = this.rng.pick(LANE_INDICES);
              const dangerLanes = LANE_INDICES.filter((l) => l !== safeLane);
              e.telegraphLanes =
                e.bossTier >= 2 || this.rng.next() < 0.6
                  ? dangerLanes
                  : [this.rng.pick(dangerLanes)];
              e.telegraphDuration = Math.max(1.05, 1.4 - e.bossTier * 0.08);
              e.telegraphTimer = e.telegraphDuration;
              w.hudVersion += 1;
            }
          }
        }
        continue;
      }

      // 冲锋怪：进入中段后短暂红光预警并加速冲刺
      if (e.archetype === 'charger' && e.z > -32 && e.z < -8) {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.z += (worldAdvanceSpeed * 0.35) * dt;
          if (e.telegraphTimer <= 0) {
            e.speed = 11.5;
            e.telegraphLanes = [];
          }
        } else if (e.attackCooldown > 0) {
          e.attackCooldown -= dt;
          e.z += (worldAdvanceSpeed + e.speed * slowFactor) * dt;
          if (e.attackCooldown <= 0) {
            e.telegraphDuration = 0.72;
            e.telegraphTimer = 0.72;
            e.telegraphLanes = [e.lane];
          }
        } else {
          e.z += (worldAdvanceSpeed + e.speed * slowFactor) * dt;
        }
      } else {
        e.z += (worldAdvanceSpeed + e.speed * slowFactor) * dt;
      }

      // 怪物撞击英雄检测
      if (
        Math.abs(e.z - PLAYER_Z) <= e.radius + HERO_HIT_RADIUS &&
        Math.abs(e.x - w.hero.x) <= e.radius + HERO_HIT_RADIUS * 0.85
      ) {
        this.damageHero(e.contactDamage, sounds);
        e.alive = false;
        e.koTimer = 0.15;
        continue;
      }

      if (e.z > DESPAWN_Z) {
        w.enemies.splice(i, 1);
      }
    }
  }

  private updateHazards(dt: number, sounds: SoundEventKind[]): void {
    const w = this.world;

    for (let i = w.hazards.length - 1; i >= 0; i -= 1) {
      const h = w.hazards[i];
      h.prevZ = h.z;
      h.z += h.speed * dt;
      h.age += dt;

      if (
        Math.abs(h.z - PLAYER_Z) <= h.radius + HERO_HIT_RADIUS &&
        Math.abs(h.x - w.hero.x) <= LANE_WIDTH * 0.44
      ) {
        this.damageHero(h.damage, sounds);
        w.hazards.splice(i, 1);
        continue;
      }

      if (h.z > DESPAWN_Z) {
        w.hazards.splice(i, 1);
      }
    }
  }

  private damageHero(amount: number, sounds: SoundEventKind[]): void {
    const w = this.world;
    if (w.hero.invulnTimer > 0 || w.outcome !== 'playing') return;
    w.stats.hp = Math.max(0, w.stats.hp - amount);
    w.hero.hurtFlashTimer = 0.35;
    w.hero.invulnTimer = 0.55;
    w.cameraShake = Math.max(w.cameraShake, 0.55);
    this.pushFx('hurt', w.hero.x, 1.2, PLAYER_Z, 0.4, `-${amount}`);
    sounds.push('arrow_hurt');
    w.hudVersion += 1;
  }

  private updateXpOrbs(dt: number, sounds: SoundEventKind[]): void {
    const w = this.world;

    for (let i = w.xpOrbs.length - 1; i >= 0; i -= 1) {
      const orb = w.xpOrbs[i];
      orb.prevX = orb.x;
      orb.prevZ = orb.z;
      orb.age += dt;

      // 经验球快速磁吸飞向英雄，保证战斗节奏流畅不漏经验
      const dx = w.hero.x - orb.x;
      const dz = PLAYER_Z - orb.z;
      const dist = Math.hypot(dx, dz);
      const pullSpeed = 16 + Math.min(24, orb.age * 26);

      if (dist <= 1.05 || orb.age > 2.4) {
        this.grantXp(orb.value, sounds);
        w.xpOrbs.splice(i, 1);
        continue;
      }

      const stepDist = Math.min(dist, pullSpeed * dt);
      orb.x += (dx / dist) * stepDist;
      orb.z += (dz / dist) * stepDist;
    }
  }

  private grantXp(amount: number, sounds: SoundEventKind[]): void {
    const w = this.world;
    w.xp += amount;

    while (w.xp >= w.xpToNext) {
      w.xp -= w.xpToNext;
      w.level += 1;
      w.xpToNext = computeXpForNextLevel(w.level);

      if (w.pendingChoices.length === 0) {
        w.pendingChoices = rollUpgradeChoices(() => this.rng.next(), w.stats);
        sounds.push('arrow_levelup');
      } else {
        w.pendingLevelUps += 1;
      }
    }
    w.hudVersion += 1;
  }

  private pushFx(
    kind: FxPulseEvent['kind'],
    x: number,
    y: number,
    z: number,
    duration: number,
    label?: string
  ): void {
    this.world.fx.push({
      id: this.nextEntityId++,
      kind,
      x,
      y,
      z,
      age: 0,
      duration,
      label,
    });
    if (this.world.fx.length > 48) {
      this.world.fx.shift();
    }
  }

  private setToast(text: string, tone: 'good' | 'epic' | 'risk' | 'boss'): void {
    this.world.toast = {
      id: this.nextEntityId++,
      text,
      tone,
      timer: 2.3,
    };
  }
}
