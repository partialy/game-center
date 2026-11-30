import type {
  GameSession,
  HudState,
  InputFrame,
  MatchLaunchSnapshot,
  MatchResultEvent,
  SessionStepResult,
  SoundEventKind,
} from '../../../platform/games/contracts';
import { FRUIT_META_BY_KIND } from '../assets/fruitCatalog';
import {
  chooseSheepMatchAiAction,
  type SheepMatchAiDecision,
} from '../levels/aiPlanner';
import {
  createSheepLevel2Stream,
  generateSheepMatchLevel,
  getLevel2ReserveRemaining,
  recomputeTileOcclusion,
  SHEEP_LAYOUT,
  SHEEP_LOGICAL_W,
  SHEEP_STACK_INSET_X,
  SHEEP_STACK_STEP_X,
  SHEEP_TILE_H,
  SHEEP_TILE_W,
  type SheepLevel2StreamController,
  shouldRefillLevel2Stream,
  shuffleBoardTilesSolvably,
  spawnNextLevel2Wave,
} from '../levels/levelGenerator';
import {
  alignLevel2PlayableTileCount,
  generateFreshSheepMapCode,
  getDefaultSheepRules,
  normalizeLevel2CardCount,
  seedFromSheepMapCode,
} from '../rules';
import type {
  FruitKind,
  SheepMatchLevel,
  SheepMatchRules,
  SheepMatchToolKind,
  SheepMatchWorld,
  SheepTile,
  TraySlotTile,
} from '../types';

export const TRAY_CAPACITY = 7;
export const TRAY_SLOT_GAP = 3.5;
export const TRAY_INNER_PAD_X = 12;

const AI_PREVIEW_SECONDS = 0.16;
const AI_INTERVAL_SECONDS = 0.22;

export function computeTraySlotCenter(index: number): { x: number; y: number } {
  const slotW = SHEEP_TILE_W;
  const gap = TRAY_SLOT_GAP;
  const totalW = TRAY_CAPACITY * slotW + (TRAY_CAPACITY - 1) * gap;
  const startX = SHEEP_LAYOUT.boardCenterX - totalW / 2 + slotW / 2;
  return {
    x: startX + index * (slotW + gap),
    y: SHEEP_LAYOUT.trayY,
  };
}

export class SheepMatchSession implements GameSession<SheepMatchWorld> {
  private readonly snapshot: MatchLaunchSnapshot<SheepMatchRules>;
  private readonly rules: SheepMatchRules;
  private world: SheepMatchWorld;
  private level2Stream: SheepLevel2StreamController | null = null;
  private matchResult: MatchResultEvent | null = null;
  private shuffleCounter = 0;
  private aiTimer = 0;
  private aiPendingAction: SheepMatchAiDecision | null = null;

  constructor(snapshot: MatchLaunchSnapshot<SheepMatchRules>) {
    this.snapshot = snapshot;
    const rawRules = snapshot.rules ?? getDefaultSheepRules();
    this.rules = {
      ...rawRules,
      level2CardCount: normalizeLevel2CardCount(rawRules.level2CardCount),
    };
    const startLevel: SheepMatchLevel = this.rules.startingLevel === 2 ? 2 : 1;
    const mapCode =
      this.rules.mapCode?.trim() || generateFreshSheepMapCode(snapshot.sessionSeed);
    const seed = seedFromSheepMapCode(mapCode, snapshot.sessionSeed);
    this.world = this.createLevelWorld(startLevel, seed, mapCode, 0, 0, false, 0);
  }

  private createLevelWorld(
    level: SheepMatchLevel,
    seed: number,
    mapCode: string,
    carryElapsedSeconds: number,
    carryMatchesCount: number,
    carryAiAutoPlay = false,
    carryAiMovesCount = 0
  ): SheepMatchWorld {
    const level2PlannedTiles = alignLevel2PlayableTileCount(this.rules.level2CardCount);
    let tiles: SheepTile[];
    let totalTilesInLevel: number;
    let reserveRemaining = 0;

    if (level === 2) {
      const created = createSheepLevel2Stream(this.rules.level2CardCount, seed);
      this.level2Stream = created.stream;
      tiles = created.initialTiles;
      totalTilesInLevel = created.stream.totalPlannedTiles;
      reserveRemaining = getLevel2ReserveRemaining(created.stream);
    } else {
      this.level2Stream = null;
      tiles = generateSheepMatchLevel(1, seed);
      totalTilesInLevel = tiles.length;
      reserveRemaining = 0;
    }

    this.aiPendingAction = null;
    this.aiTimer = carryAiAutoPlay ? 0.18 : 0;
    return {
      level,
      outcome: 'playing',
      level1BannerTimer: 0,
      seed,
      mapCode,
      totalTilesInLevel,
      reserveRemaining,
      level2PlannedTiles,
      clearedCount: 0,
      matchesCount: carryMatchesCount,
      elapsedSeconds: carryElapsedSeconds,
      tiles,
      tray: [],
      toolUses: {
        remove: 1,
        undo: 1,
        shuffle: 1,
      },
      undoHistory: [],
      particles: [],
      hoverTileId: null,
      aiAutoPlay: carryAiAutoPlay,
      aiMovesCount: carryAiMovesCount,
      aiTargetTileId: null,
      layoutRevision: 1,
      shakeTimer: 0,
      shuffleAnimTimer: 0,
      layout: {
        boardCenterX: SHEEP_LAYOUT.boardCenterX,
        boardOriginY: SHEEP_LAYOUT.boardOriginY,
        tileW: SHEEP_TILE_W,
        tileH: SHEEP_TILE_H,
        trayY: SHEEP_LAYOUT.trayY,
        holdingY: SHEEP_LAYOUT.holdingY,
      },
      pendingSounds: [],
    };
  }

  /** 按需懒加载补入一小批第 2 关储备牌（每批 <= 36 张，< 1ms），避免大牌量卡顿 */
  private tryRefillLevel2Stream(): void {
    if (!this.level2Stream || this.world.level !== 2) return;
    if (!shouldRefillLevel2Stream(this.level2Stream, this.world.tiles)) return;

    const spawned = spawnNextLevel2Wave(
      this.level2Stream,
      this.world.tiles,
      this.world.tray
    );
    if (spawned > 0) {
      this.world.reserveRemaining = getLevel2ReserveRemaining(this.level2Stream);
      this.world.layoutRevision += 1;
    }
  }

  getWorldState(): SheepMatchWorld {
    return this.world;
  }

  getMatchResult(): MatchResultEvent | null {
    return this.matchResult;
  }

  isAiAutoPlay(): boolean {
    return this.world.aiAutoPlay;
  }

  /** 开启或暂停 AI 代打；暂停立即生效并清除预览锁定，再次开启后从当前局面续接 */
  setAiAutoPlay(enabled: boolean): void {
    if (enabled && this.world.outcome !== 'playing') {
      return;
    }
    this.world.aiAutoPlay = enabled;
    this.world.aiTargetTileId = null;
    this.aiPendingAction = null;
    this.aiTimer = enabled ? 0.06 : 0;
  }

  toggleAiAutoPlay(): boolean {
    this.setAiAutoPlay(!this.world.aiAutoPlay);
    return this.world.aiAutoPlay;
  }

  /** 鼠标/触摸悬停位置更新（仅在逻辑坐标下检测最上层未遮挡卡牌） */
  setHoverLogicalPoint(x: number | null, y: number | null): void {
    if (x === null || y === null || this.world.outcome !== 'playing') {
      this.world.hoverTileId = null;
      return;
    }
    const hit = this.findTopUncoveredTileAt(x, y);
    this.world.hoverTileId = hit ? hit.id : null;
  }

  /** 根据逻辑坐标寻找最上层且未被遮挡的可点击卡牌 */
  findTopUncoveredTileAt(x: number, y: number): SheepTile | null {
    const halfW = SHEEP_TILE_W / 2;
    const halfH = SHEEP_TILE_H / 2 + 3; // 包含底部 3D 厚度区域，点感更自然

    let best: SheepTile | null = null;
    let bestPriority = -Infinity;

    for (const tile of this.world.tiles) {
      if (tile.covered) continue;
      if (
        Math.abs(x - tile.renderX) <= halfW &&
        Math.abs(y - tile.renderY) <= halfH
      ) {
        const priority =
          tile.zone === 'holding'
            ? 10000 + tile.stackIndex
            : tile.zone === 'board'
            ? 1000 + tile.layer * 10 + tile.gy
            : 500 + tile.stackIndex;
        if (priority > bestPriority) {
          bestPriority = priority;
          best = tile;
        }
      }
    }
    return best;
  }

  /** 在逻辑坐标处点击卡牌（手动点击会自动暂停 AI 代打，防止抢夺控制权） */
  clickAtLogical(x: number, y: number): boolean {
    if (this.world.outcome !== 'playing') return false;
    const tile = this.findTopUncoveredTileAt(x, y);
    if (!tile) return false;
    if (this.world.aiAutoPlay) {
      this.setAiAutoPlay(false);
    }
    return this.pickTileById(tile.id, false);
  }

  /** 按卡牌 ID 选牌入槽（同时供点击、AI 代打与测试脚本直接调用） */
  pickTileById(tileId: number, fromAi = false): boolean {
    if (this.world.outcome !== 'playing') return false;
    if (this.world.tray.length >= TRAY_CAPACITY) return false;

    const idx = this.world.tiles.findIndex((t) => t.id === tileId);
    if (idx < 0) return false;
    const tile = this.world.tiles[idx];
    if (tile.covered) return false;

    if (fromAi) {
      this.world.aiMovesCount += 1;
    }

    // 从场景中移除该牌并刷新其余牌遮挡状态，随后按需流式补入少量底层储备牌
    this.world.tiles.splice(idx, 1);
    recomputeTileOcclusion(this.world.tiles);
    this.world.layoutRevision += 1;
    this.tryRefillLevel2Stream();

    // 决定插入卡槽的位置（同水果相邻聚合）
    let insertIdx = this.world.tray.length;
    for (let i = this.world.tray.length - 1; i >= 0; i -= 1) {
      if (this.world.tray[i].fruit === tile.fruit) {
        insertIdx = i + 1;
        break;
      }
    }

    const slotTile: TraySlotTile = {
      tileId: tile.id,
      fruit: tile.fruit,
      originGx: tile.originGx,
      originGy: tile.originGy,
      originLayer: tile.originLayer,
      originZone: tile.originZone,
      originStackIndex: tile.originStackIndex,
      animProgress: 0,
      startX: tile.renderX,
      startY: tile.renderY,
      renderX: tile.renderX,
      renderY: tile.renderY,
      matching: false,
      matchTimer: 0,
    };

    this.world.tray.splice(insertIdx, 0, slotTile);
    this.world.undoHistory.push({ tileId: tile.id });
    this.world.hoverTileId = null;
    this.world.pendingSounds.push('sheep_pick');

    // 检查是否凑齐 3 张相同水果
    const sameFruitIndices: number[] = [];
    for (let i = 0; i < this.world.tray.length; i += 1) {
      if (!this.world.tray[i].matching && this.world.tray[i].fruit === tile.fruit) {
        sameFruitIndices.push(i);
      }
    }

    if (sameFruitIndices.length >= 3) {
      const matchedIds = new Set<number>();
      for (let k = 0; k < 3; k += 1) {
        const s = this.world.tray[sameFruitIndices[k]];
        s.matching = true;
        s.matchTimer = 0.16;
        matchedIds.add(s.tileId);
      }
      // 已成三消的牌不可再撤回
      this.world.undoHistory = this.world.undoHistory.filter(
        (rec) => !matchedIds.has(rec.tileId)
      );
    }

    return true;
  }

  /** 使用底部三大道具之一：移出 / 撤回 / 洗牌（每关限 1 次） */
  useTool(tool: SheepMatchToolKind, fromAi = false): boolean {
    if (this.world.outcome !== 'playing') return false;
    if (this.world.toolUses[tool] <= 0) return false;
    if (!fromAi && this.world.aiAutoPlay) {
      this.setAiAutoPlay(false);
    }

    if (tool === 'remove') {
      const candidates = this.world.tray.filter((t) => !t.matching);
      if (candidates.length === 0) return false;

      // 找出顶部暂存区空闲位置 (0, 1, 2)
      const usedHoldingSlots = new Set(
        this.world.tiles
          .filter((t) => t.zone === 'holding')
          .map((t) => t.stackIndex)
      );
      const freeSlots = [0, 1, 2].filter((s) => !usedHoldingSlots.has(s));
      if (freeSlots.length === 0) return false;

      const moveCount = Math.min(3, candidates.length, freeSlots.length);
      const movedIds = new Set<number>();

      for (let i = 0; i < moveCount; i += 1) {
        const trayItem = candidates[i];
        const holdingSlotIdx = freeSlots[i];
        movedIds.add(trayItem.tileId);

        const restoredTile: SheepTile = {
          id: trayItem.tileId,
          fruit: trayItem.fruit,
          gx: 0,
          gy: 0,
          layer: 100 + holdingSlotIdx,
          zone: 'holding',
          stackIndex: holdingSlotIdx,
          originGx: trayItem.originGx,
          originGy: trayItem.originGy,
          originLayer: trayItem.originLayer,
          originZone: trayItem.originZone,
          originStackIndex: trayItem.originStackIndex,
          covered: false,
          renderX: trayItem.renderX,
          renderY: trayItem.renderY,
          scale: 1,
          alpha: 1,
        };
        this.world.tiles.push(restoredTile);
      }

      this.world.tray = this.world.tray.filter((t) => !movedIds.has(t.tileId));
      this.world.undoHistory = this.world.undoHistory.filter(
        (rec) => !movedIds.has(rec.tileId)
      );
      recomputeTileOcclusion(this.world.tiles);
      this.world.layoutRevision += 1;
      this.world.toolUses.remove -= 1;
      this.world.pendingSounds.push('sheep_tool');
      return true;
    }

    if (tool === 'undo') {
      // 寻找卡槽中最近一次且未进入三消的牌
      let targetIdx = -1;
      let targetHistoryIdx = -1;
      for (let h = this.world.undoHistory.length - 1; h >= 0; h -= 1) {
        const rec = this.world.undoHistory[h];
        const trayIdx = this.world.tray.findIndex(
          (t) => t.tileId === rec.tileId && !t.matching
        );
        if (trayIdx >= 0) {
          targetIdx = trayIdx;
          targetHistoryIdx = h;
          break;
        }
      }
      if (targetIdx < 0 || targetHistoryIdx < 0) return false;

      const [trayItem] = this.world.tray.splice(targetIdx, 1);
      this.world.undoHistory.splice(targetHistoryIdx, 1);

      // 若原位置在 holding，需要确保 stackIndex 不冲突
      let targetZone = trayItem.originZone;
      let targetStackIdx = trayItem.originStackIndex;
      if (
        targetZone === 'holding' &&
        this.world.tiles.some(
          (t) => t.zone === 'holding' && t.stackIndex === targetStackIdx
        )
      ) {
        const free = [0, 1, 2].find(
          (s) =>
            !this.world.tiles.some(
              (t) => t.zone === 'holding' && t.stackIndex === s
            )
        );
        if (free !== undefined) {
          targetStackIdx = free;
        } else {
          targetZone = 'board';
        }
      }

      const restored: SheepTile = {
        id: trayItem.tileId,
        fruit: trayItem.fruit,
        gx: trayItem.originGx,
        gy: trayItem.originGy,
        layer: trayItem.originLayer,
        zone: targetZone,
        stackIndex: targetStackIdx,
        originGx: trayItem.originGx,
        originGy: trayItem.originGy,
        originLayer: trayItem.originLayer,
        originZone: trayItem.originZone,
        originStackIndex: trayItem.originStackIndex,
        covered: false,
        renderX: trayItem.renderX,
        renderY: trayItem.renderY,
        scale: 1,
        alpha: 1,
      };

      this.world.tiles.push(restored);
      recomputeTileOcclusion(this.world.tiles);
      this.world.layoutRevision += 1;
      this.world.toolUses.undo -= 1;
      this.world.pendingSounds.push('sheep_tool');
      return true;
    }

    if (tool === 'shuffle') {
      const boardTiles = this.world.tiles.filter((t) => t.zone !== 'holding');
      if (boardTiles.length < 2) return false;

      this.shuffleCounter += 1;
      const holdingFruits = this.world.tiles
        .filter((t) => t.zone === 'holding')
        .map((t) => t.fruit);
      const activeTrayFruits = this.world.tray
        .filter((t) => !t.matching)
        .map((t) => t.fruit);

      shuffleBoardTilesSolvably(
        boardTiles,
        holdingFruits,
        activeTrayFruits,
        this.world.seed ^ (this.shuffleCounter * 0x85ebca6b)
      );

      this.world.layoutRevision += 1;
      this.world.shuffleAnimTimer = 0.36;
      this.world.toolUses.shuffle -= 1;
      this.world.pendingSounds.push('sheep_tool');
      return true;
    }

    return false;
  }

  /** 判断某道具当前是否可用 */
  canUseTool(tool: SheepMatchToolKind): boolean {
    if (this.world.outcome !== 'playing' || this.world.toolUses[tool] <= 0) {
      return false;
    }
    if (tool === 'remove') {
      const hasTray = this.world.tray.some((t) => !t.matching);
      const holdingCount = this.world.tiles.filter((t) => t.zone === 'holding').length;
      return hasTray && holdingCount < 3;
    }
    if (tool === 'undo') {
      return this.world.undoHistory.some((rec) =>
        this.world.tray.some((t) => t.tileId === rec.tileId && !t.matching)
      );
    }
    if (tool === 'shuffle') {
      return this.world.tiles.filter((t) => t.zone !== 'holding').length >= 2;
    }
    return false;
  }

  /** 立即进入第二关（若开启了 AI 代打则无缝续接至第 2 关） */
  advanceToLevel2(): void {
    const nextSeed = (this.world.seed ^ 0x517cc1b7) >>> 0 || 1;
    this.world = this.createLevelWorld(
      2,
      nextSeed,
      this.world.mapCode,
      this.world.elapsedSeconds,
      this.world.matchesCount,
      this.world.aiAutoPlay,
      this.world.aiMovesCount
    );
  }

  /** 本局重试（保留在当前关卡或指定关卡，重置牌面与道具次数并暂停 AI 代打） */
  retryLevel(targetLevel?: SheepMatchLevel, freshSeed = false): void {
    const level = targetLevel ?? this.world.level;
    const nextSeed = freshSeed
      ? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1)
      : this.world.seed;
    const nextCode = freshSeed
      ? generateFreshSheepMapCode(nextSeed)
      : this.world.mapCode;
    this.matchResult = null;
    this.world = this.createLevelWorld(level, nextSeed, nextCode, 0, 0, false, 0);
  }

  /** 结束本次挑战并生成平台结算事件（跳转 MatchResultsView 与历史战绩） */
  finishMatchAndReport(): MatchResultEvent {
    const p1 = this.snapshot.players[0];
    const isVictory = this.world.outcome === 'victory';
    const progressPct =
      this.world.totalTilesInLevel > 0
        ? Math.round((this.world.clearedCount / this.world.totalTilesInLevel) * 100)
        : 0;

    const result: MatchResultEvent = {
      gameId: 'sheep-match',
      winnerSlotIds: isVictory ? [p1.slotId] : [],
      isTie: false,
      scores: {
        [p1.slotId]: isVictory ? 100 : progressPct,
      },
      drawRounds: 0,
      totalRounds: this.world.level,
      totalBattleSeconds: this.world.elapsedSeconds,
      mapCode: this.world.mapCode,
      players: [
        {
          slotId: p1.slotId,
          displayName: p1.displayName,
          colorHex: p1.colorHex,
          score: isVictory ? 100 : progressPct,
          controller: 'human',
          stats: {
            kills: this.world.matchesCount,
            selfEliminations: this.world.outcome === 'failed' ? 1 : 0,
            deaths: this.world.outcome === 'failed' ? 1 : 0,
            shotsFired: this.world.clearedCount,
            hitsLanded: this.world.clearedCount,
            itemsPicked: 3 - (this.world.toolUses.remove + this.world.toolUses.undo + this.world.toolUses.shuffle),
            itemsUsed: 3 - (this.world.toolUses.remove + this.world.toolUses.undo + this.world.toolUses.shuffle),
            itemUsageByKind: {
              remove: 1 - this.world.toolUses.remove,
              undo: 1 - this.world.toolUses.undo,
              shuffle: 1 - this.world.toolUses.shuffle,
              aiMoves: this.world.aiMovesCount,
            },
          },
        },
      ],
    };

    this.matchResult = result;
    return result;
  }

  /** AI 代打两段式推进：先短暂高亮目标牌，再落子入槽或使用保命道具，绝不阻塞主线程 */
  private stepAiAutoPlay(dt: number): void {
    if (!this.world.aiAutoPlay || this.world.outcome !== 'playing') return;

    // 等待卡槽内正在爆裂的三消动画清空，避免误判卡槽占用或顶爆第 7 格
    if (this.world.tray.some((slot) => slot.matching)) {
      return;
    }
    if (this.world.shuffleAnimTimer > 0.08) {
      return;
    }

    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;

    if (!this.aiPendingAction) {
      const decision = chooseSheepMatchAiAction(this.world, {
        timeBudgetMs: 10,
        trayCapacity: TRAY_CAPACITY,
      });
      if (!decision) {
        this.setAiAutoPlay(false);
        return;
      }
      if (decision.kind === 'pick') {
        this.aiPendingAction = decision;
        this.world.aiTargetTileId = decision.tileId;
        this.aiTimer = AI_PREVIEW_SECONDS;
        return;
      }
      // 道具动作直接执行
      const ok = this.useTool(decision.tool, true);
      if (!ok) {
        this.setAiAutoPlay(false);
        return;
      }
      this.world.aiMovesCount += 1;
      this.world.aiTargetTileId = null;
      this.aiTimer = AI_INTERVAL_SECONDS + 0.14;
      return;
    }

    const action = this.aiPendingAction;
    this.aiPendingAction = null;
    this.world.aiTargetTileId = null;

    if (action.kind === 'pick') {
      const ok = this.pickTileById(action.tileId, true);
      if (!ok) {
        // 若牌面已变动，立即重新规划下一拍
        this.aiTimer = 0.05;
        return;
      }
      this.aiTimer = AI_INTERVAL_SECONDS;
    }
  }

  step(dtSeconds: number, input: InputFrame): SessionStepResult {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    const p1Id = this.snapshot.players[0]?.slotId ?? 'p1';

    // 键盘快捷操作道具（1/2/3）与 AI 代打开关（4）
    if (this.world.outcome === 'playing') {
      if (input.getAction(p1Id, 'toolRemove').justPressed) {
        this.useTool('remove');
      }
      if (input.getAction(p1Id, 'toolUndo').justPressed) {
        this.useTool('undo');
      }
      if (input.getAction(p1Id, 'toolShuffle').justPressed) {
        this.useTool('shuffle');
      }
      if (input.getAction(p1Id, 'toggleAiPlay').justPressed) {
        this.toggleAiAutoPlay();
      }
      this.world.elapsedSeconds += dt;
    }

    if (this.world.shakeTimer > 0) {
      this.world.shakeTimer = Math.max(0, this.world.shakeTimer - dt);
    }
    if (this.world.shuffleAnimTimer > 0) {
      this.world.shuffleAnimTimer = Math.max(0, this.world.shuffleAnimTimer - dt);
    }

    // 平滑插值场上卡牌位置（内联坐标计算，静止牌零分配）
    const tileLerp = 1 - Math.exp(-16 * dt);
    const { boardCenterX, boardOriginY, tileW, faceH, stackY, holdingY } = SHEEP_LAYOUT;
    const holdingStartX = boardCenterX - (3 * tileW + 16) / 2 + tileW / 2;

    for (let i = 0; i < this.world.tiles.length; i += 1) {
      const tile = this.world.tiles[i];
      let tx: number;
      let ty: number;
      if (tile.zone === 'board') {
        tx = boardCenterX + tile.gx * tileW;
        ty = boardOriginY + tile.gy * faceH;
      } else if (tile.zone === 'leftStack') {
        tx = SHEEP_STACK_INSET_X + tile.stackIndex * SHEEP_STACK_STEP_X;
        ty = stackY;
      } else if (tile.zone === 'rightStack') {
        tx = SHEEP_LOGICAL_W - SHEEP_STACK_INSET_X - tile.stackIndex * SHEEP_STACK_STEP_X;
        ty = stackY;
      } else {
        tx = holdingStartX + tile.stackIndex * (tileW + 8);
        ty = holdingY;
      }
      const dx = tx - tile.renderX;
      const dy = ty - tile.renderY;
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        tile.renderX += dx * tileLerp;
        tile.renderY += dy * tileLerp;
      } else {
        tile.renderX = tx;
        tile.renderY = ty;
      }
    }

    // 推进卡槽飞行动画与三消倒计时
    let anyEliminated = false;
    const burstFruits: Array<{ x: number; y: number; fruit: FruitKind }> = [];

    for (let i = 0; i < this.world.tray.length; i += 1) {
      const slot = this.world.tray[i];
      const target = computeTraySlotCenter(i);
      if (slot.animProgress < 1) {
        slot.animProgress = Math.min(1, slot.animProgress + dt * 6.5);
      }
      const ease = 1 - Math.pow(1 - slot.animProgress, 3);
      if (slot.animProgress < 1) {
        slot.renderX = slot.startX + (target.x - slot.startX) * ease;
        slot.renderY = slot.startY + (target.y - slot.startY) * ease;
      } else {
        slot.renderX += (target.x - slot.renderX) * tileLerp;
        slot.renderY += (target.y - slot.renderY) * tileLerp;
      }

      if (slot.matching) {
        slot.matchTimer -= dt;
        if (slot.matchTimer <= 0) {
          anyEliminated = true;
          burstFruits.push({ x: slot.renderX, y: slot.renderY, fruit: slot.fruit });
        }
      }
    }

    if (anyEliminated) {
      this.world.tray = this.world.tray.filter((s) => !(s.matching && s.matchTimer <= 0));
      this.world.clearedCount += burstFruits.length;
      this.world.matchesCount += Math.max(1, Math.round(burstFruits.length / 3));
      this.world.pendingSounds.push('sheep_match');

      for (const b of burstFruits) {
        const accent = FRUIT_META_BY_KIND[b.fruit].accentColor;
        for (let p = 0; p < 10; p += 1) {
          const angle = (Math.PI * 2 * p) / 10 + Math.random() * 0.4;
          const speed = 70 + Math.random() * 120;
          this.world.particles.push({
            x: b.x,
            y: b.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 40,
            radius: 3.5 + Math.random() * 3.5,
            color: p % 2 === 0 ? accent : '#FFF7C2',
            life: 0.45,
            maxLife: 0.45,
          });
        }
      }
    }

    // 更新粒子
    for (let i = this.world.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.world.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 260 * dt;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.world.particles.splice(i, 1);
      }
    }

    // 若储备池尚有未生成卡牌，按需分批补入
    if (this.world.outcome === 'playing' && this.world.reserveRemaining > 0) {
      this.tryRefillLevel2Stream();
    }

    // 推进 AI 代打（在三消结算完成后决策，确保状态最新）
    this.stepAiAutoPlay(dt);

    // 胜负判定
    if (this.world.outcome === 'playing') {
      if (
        this.world.tiles.length === 0 &&
        this.world.tray.length === 0 &&
        this.world.reserveRemaining === 0
      ) {
        this.world.aiTargetTileId = null;
        this.aiPendingAction = null;
        if (this.world.level === 1) {
          this.world.outcome = 'level1_cleared';
          this.world.level1BannerTimer = 1.6;
          this.world.pendingSounds.push('sheep_level_clear');
        } else {
          this.world.outcome = 'victory';
          this.world.aiAutoPlay = false;
          this.world.pendingSounds.push('match_win');
        }
      } else if (
        this.world.tray.length >= TRAY_CAPACITY &&
        this.world.tray.every((t) => t.animProgress >= 1 && !t.matching)
      ) {
        this.world.outcome = 'failed';
        this.world.aiAutoPlay = false;
        this.world.aiTargetTileId = null;
        this.aiPendingAction = null;
        this.world.shakeTimer = 0.45;
        this.world.pendingSounds.push('sheep_fail');
      }
    } else if (this.world.outcome === 'level1_cleared') {
      this.world.level1BannerTimer -= dt;
      if (this.world.level1BannerTimer <= 0) {
        this.advanceToLevel2();
      }
    }

    const sounds = this.world.pendingSounds.splice(0);
    return {
      sounds,
      matchResult: this.matchResult ?? undefined,
    };
  }

  getHudState(): HudState {
    const p1 = this.snapshot.players[0];
    const remaining = this.world.tiles.length + this.world.reserveRemaining;
    const pct =
      this.world.totalTilesInLevel > 0
        ? Math.round((this.world.clearedCount / this.world.totalTilesInLevel) * 100)
        : 0;

    return {
      phase: this.matchResult ? 'match_over' : 'playing',
      roundNumber: this.world.level,
      targetScore: 2,
      countdownSeconds: 0,
      battleElapsedSeconds: this.world.elapsedSeconds,
      roundTimeRemainingSeconds: null,
      mapCode: this.world.mapCode,
      players: [
        {
          slotId: p1.slotId,
          displayName: p1.displayName,
          colorHex: p1.colorHex,
          score: pct,
          alive: this.world.outcome !== 'failed',
          ammo: TRAY_CAPACITY - this.world.tray.length,
          maxAmmo: TRAY_CAPACITY,
          reloadProgress: 0,
          statusItems: [],
        },
      ],
      roundBanner: null,
      customSignature: [
        this.world.level,
        this.world.outcome,
        remaining,
        this.world.reserveRemaining,
        this.world.tray.length,
        this.world.toolUses.remove,
        this.world.toolUses.undo,
        this.world.toolUses.shuffle,
        this.world.aiAutoPlay ? 1 : 0,
        this.world.aiMovesCount,
        this.world.aiTargetTileId ?? -1,
      ].join('|'),
    };
  }
}
