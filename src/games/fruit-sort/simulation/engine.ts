import type {
  GameSession,
  HudState,
  InputFrame,
  MatchLaunchSnapshot,
  MatchResultEvent,
  SessionStepResult,
} from '../../../platform/games/contracts';
import { FRUIT_META_BY_KIND } from '../../sheep-match/assets/fruitCatalog';
import {
  computeBufferSlotCenter,
  computeBufferSlotLayout,
  computeColumnSlotCenter,
  encodeFruitSortBoardState,
  findFruitSortAiMove,
  findFruitSortHintMove,
  FRUIT_SORT_COL_CAPACITY,
  FRUIT_SORT_COLS,
  FRUIT_SORT_FRUIT_TYPES,
  FRUIT_SORT_LAYOUT,
  generateFruitSortDeal,
  getExposedTopRunLength,
  hasAnyLegalFruitSortMove,
  isColumnComplete,
  isFruitSortBoardDeadlocked,
} from '../levels/dealGenerator';
import {
  clampBufferSlotCount,
  FRUIT_SORT_DEFAULT_INITIAL_BUFFERS,
  FRUIT_SORT_DEFAULT_MAX_BUFFERS,
  generateFreshFruitSortMapCode,
  getDefaultFruitSortRules,
  seedFromFruitSortMapCode,
} from '../rules';
import type {
  FruitSortCard,
  FruitSortLocation,
  FruitSortMoveSnapshot,
  FruitSortRules,
  FruitSortWorld,
} from '../types';

const AI_SELECT_DELAY_SECONDS = 0.2;
const AI_MOVE_DELAY_SECONDS = 0.22;
const AI_MAX_RECENT_STATES = 24;

export class FruitSortSession implements GameSession<FruitSortWorld> {
  private readonly snapshot: MatchLaunchSnapshot<FruitSortRules>;
  private readonly rules: FruitSortRules;
  private world: FruitSortWorld;
  private matchResult: MatchResultEvent | null = null;
  private aiPhase: 'idle' | 'selecting' | 'moving' = 'idle';
  private aiTimer = 0;
  private aiPlannedMove: { from: FruitSortLocation; to: FruitSortLocation } | null = null;
  private aiRecentStates: string[] = [];

  constructor(snapshot: MatchLaunchSnapshot<FruitSortRules>) {
    this.snapshot = snapshot;
    const rawRules = snapshot.rules ?? getDefaultFruitSortRules();
    const maxBufferSlots = clampBufferSlotCount(
      rawRules.maxBufferSlots,
      FRUIT_SORT_DEFAULT_MAX_BUFFERS
    );
    const initialBufferSlots = Math.min(
      clampBufferSlotCount(rawRules.initialBufferSlots, FRUIT_SORT_DEFAULT_INITIAL_BUFFERS),
      maxBufferSlots
    );
    this.rules = {
      ...getDefaultFruitSortRules(),
      ...rawRules,
      initialBufferSlots,
      maxBufferSlots,
    };
    const mapCode =
      this.rules.mapCode?.trim() || generateFreshFruitSortMapCode(snapshot.sessionSeed);
    const seed = seedFromFruitSortMapCode(mapCode, snapshot.sessionSeed);
    this.world = this.createWorld(seed, mapCode);
  }

  private createWorld(seed: number, mapCode: string): FruitSortWorld {
    const initialBufferSlots = this.rules.initialBufferSlots;
    const maxBufferSlots = this.rules.maxBufferSlots;
    const columns = generateFruitSortDeal(seed, this.rules.visibilityMode, initialBufferSlots);
    const buffers: Array<FruitSortCard | null> = Array.from(
      { length: initialBufferSlots },
      () => null
    );
    this.stopAiAutoPlayInternal();
    const world: FruitSortWorld = {
      outcome: 'playing',
      seed,
      mapCode,
      visibilityMode: this.rules.visibilityMode,
      initialBufferSlots,
      maxBufferSlots,
      extraSlotsUnlocked: 0,
      columns,
      buffers,
      selected: null,
      hoverTarget: null,
      completedColumns: 0,
      validDestinations: [],
      movesCount: 0,
      undoCount: 0,
      hintCount: 0,
      aiAutoPlay: false,
      aiMovesCount: 0,
      deadlockNotice: null,
      elapsedSeconds: 0,
      undoStack: [],
      hint: null,
      particles: [],
      shakeTimer: 0,
      pendingSounds: [],
    };
    this.recomputeBoardStatus(world);
    return world;
  }

  private stopAiAutoPlayInternal(): void {
    this.aiPhase = 'idle';
    this.aiTimer = 0;
    this.aiPlannedMove = null;
    this.aiRecentStates = [];
    if (this.world) {
      this.world.aiAutoPlay = false;
    }
  }

  private buildDeadlockNotice(world: FruitSortWorld = this.world): string {
    return world.buffers.length < world.maxBufferSlots
      ? '死局，请额外开放一个卡槽'
      : '死局，已达最大卡槽上限';
  }

  private triggerDeadlock(world: FruitSortWorld = this.world): void {
    this.stopAiAutoPlayInternal();
    world.outcome = 'failed';
    world.deadlockNotice = this.buildDeadlockNotice(world);
    world.selected = null;
    world.validDestinations = [];
    world.hint = null;
    world.shakeTimer = 0.4;
    world.pendingSounds.push('sheep_fail');
  }

  getWorldState(): FruitSortWorld {
    return this.world;
  }

  getMatchResult(): MatchResultEvent | null {
    return this.matchResult;
  }

  isAiAutoPlay(): boolean {
    return this.world.aiAutoPlay;
  }

  setAiAutoPlay(enabled: boolean): boolean {
    if (!enabled) {
      this.stopAiAutoPlayInternal();
      return false;
    }
    if (this.world.outcome !== 'playing') {
      return false;
    }
    this.world.aiAutoPlay = true;
    this.world.deadlockNotice = null;
    this.aiPhase = 'selecting';
    this.aiTimer = 0.06;
    this.aiPlannedMove = null;
    this.aiRecentStates = [
      encodeFruitSortBoardState(this.world.columns, this.world.buffers),
    ];
    this.world.pendingSounds.push('sheep_tool');
    return true;
  }

  toggleAiAutoPlay(): boolean {
    return this.setAiAutoPlay(!this.world.aiAutoPlay);
  }

  canUnlockExtraBufferSlot(): boolean {
    return (
      this.world.buffers.length < this.world.maxBufferSlots &&
      this.world.outcome !== 'victory'
    );
  }

  /**
   * 额外开放一个底部暂存卡槽（最高不超过 maxBufferSlots <= 10）。
   * 若当前处于死局，则自动解除死局状态并继续当前牌局。
   */
  unlockExtraBufferSlot(): boolean {
    if (!this.canUnlockExtraBufferSlot()) return false;
    this.world.buffers.push(null);
    this.world.extraSlotsUnlocked += 1;
    if (this.world.outcome === 'failed') {
      this.world.outcome = 'playing';
    }
    this.world.deadlockNotice = null;
    this.world.selected = null;
    this.world.hint = null;
    this.world.pendingSounds.push('sheep_tool');
    this.recomputeBoardStatus();
    return true;
  }

  private isSameLocation(a: FruitSortLocation | null, b: FruitSortLocation | null): boolean {
    if (!a || !b) return false;
    return a.kind === b.kind && a.index === b.index;
  }

  private computeValidDestinations(selected: FruitSortLocation | null): FruitSortLocation[] {
    if (!selected) return [];
    const results: FruitSortLocation[] = [];

    let movingFruit: FruitSortCard['fruit'] | null = null;
    if (selected.kind === 'column') {
      const src = this.world.columns[selected.index];
      if (!src || src.length === 0 || isColumnComplete(src)) return [];
      movingFruit = src[src.length - 1].fruit;
    } else {
      const card = this.world.buffers[selected.index];
      if (!card) return [];
      movingFruit = card.fruit;
    }

    for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
      if (selected.kind === 'column' && selected.index === c) continue;
      const dst = this.world.columns[c];
      if (dst.length >= FRUIT_SORT_COL_CAPACITY) continue;
      if (dst.length === 0 || dst[dst.length - 1].fruit === movingFruit) {
        results.push({ kind: 'column', index: c });
      }
    }

    if (selected.kind === 'column') {
      for (let b = 0; b < this.world.buffers.length; b += 1) {
        if (this.world.buffers[b] === null) {
          results.push({ kind: 'buffer', index: b });
        }
      }
    }

    return results;
  }

  private recomputeBoardStatus(world: FruitSortWorld = this.world): void {
    let completed = 0;
    for (const col of world.columns) {
      if (isColumnComplete(col)) {
        completed += 1;
      }
    }
    world.completedColumns = completed;
    world.validDestinations = this.computeValidDestinations(world.selected);

    if (world.outcome === 'playing') {
      const buffersEmpty = world.buffers.every((b) => b === null);
      if (completed === FRUIT_SORT_FRUIT_TYPES && buffersEmpty) {
        this.stopAiAutoPlayInternal();
        world.outcome = 'victory';
        world.deadlockNotice = null;
        world.selected = null;
        world.validDestinations = [];
        world.hint = null;
        world.pendingSounds.push('match_win');
      } else if (
        !hasAnyLegalFruitSortMove(world.columns, world.buffers) ||
        isFruitSortBoardDeadlocked(world.columns, world.buffers)
      ) {
        this.triggerDeadlock(world);
      } else {
        world.deadlockNotice = null;
      }
    }
  }

  /** 根据逻辑坐标定位玩家点击或悬停的列或底部卡槽 */
  findTargetAtLogical(x: number, y: number): FruitSortLocation | null {
    const { trayY, trayH, colStartX, colW, colPitch } = FRUIT_SORT_LAYOUT;

    if (y >= trayY && y <= trayY + trayH) {
      for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
        const left = colStartX + c * colPitch - 3;
        const right = left + colW + 6;
        if (x >= left && x <= right) {
          return { kind: 'column', index: c };
        }
      }
    }

    const bufLayout = computeBufferSlotLayout(this.world.buffers.length);
    const hitPadX = Math.min(6, bufLayout.gap / 2);
    const hitPadY = 8;
    for (let b = 0; b < this.world.buffers.length; b += 1) {
      const center = bufLayout.slotCenters[b];
      if (!center) continue;
      if (
        Math.abs(x - center.x) <= bufLayout.cardW / 2 + hitPadX &&
        Math.abs(y - center.y) <= bufLayout.cardH / 2 + hitPadY
      ) {
        return { kind: 'buffer', index: b };
      }
    }

    return null;
  }

  setHoverLogicalPoint(x: number | null, y: number | null): void {
    if (x === null || y === null || this.world.outcome !== 'playing') {
      this.world.hoverTarget = null;
      return;
    }
    this.world.hoverTarget = this.findTargetAtLogical(x, y);
  }

  clickAtLogical(x: number, y: number): boolean {
    if (this.world.outcome !== 'playing') return false;
    if (this.world.aiAutoPlay) {
      this.stopAiAutoPlayInternal();
    }
    const target = this.findTargetAtLogical(x, y);
    if (!target) {
      if (this.world.selected) {
        this.world.selected = null;
        this.world.validDestinations = [];
      }
      return false;
    }
    return this.clickLocation(target);
  }

  private captureUndoSnapshot(): FruitSortMoveSnapshot {
    return {
      columns: this.world.columns.map((col) =>
        col.map((c) => ({ id: c.id, fruit: c.fruit, revealed: c.revealed }))
      ),
      buffers: this.world.buffers.map((b) =>
        b ? { id: b.id, fruit: b.fruit, revealed: b.revealed } : null
      ),
      movesCount: this.world.movesCount,
    };
  }

  private spawnColumnCompleteParticles(colIndex: number, fruit: FruitSortCard['fruit']): void {
    const accent = FRUIT_META_BY_KIND[fruit].accentColor;
    for (let row = 0; row < FRUIT_SORT_COL_CAPACITY; row += 2) {
      const pos = computeColumnSlotCenter(colIndex, row);
      for (let p = 0; p < 5; p += 1) {
        const angle = (Math.PI * 2 * p) / 5 + Math.random() * 0.6;
        const speed = 55 + Math.random() * 90;
        this.world.particles.push({
          x: pos.x,
          y: pos.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 30,
          radius: 3 + Math.random() * 3,
          color: p % 2 === 0 ? accent : '#FDE047',
          life: 0.5,
          maxLife: 0.5,
        });
      }
    }
  }

  /** 执行点选 / 移动逻辑（同供画布点击与自动化测试直接调用） */
  clickLocation(target: FruitSortLocation): boolean {
    if (this.world.outcome !== 'playing') return false;

    const current = this.world.selected;
    if (!current) {
      return this.trySelectSource(target);
    }

    if (this.isSameLocation(current, target)) {
      this.world.selected = null;
      this.world.validDestinations = [];
      return false;
    }

    const isValidDest = this.world.validDestinations.some((d) =>
      this.isSameLocation(d, target)
    );
    if (isValidDest) {
      return this.executeMove(current, target);
    }

    // 若点击了另一个有效源列/卡槽，直接切换选中目标
    if (this.trySelectSource(target)) {
      return true;
    }

    this.world.selected = null;
    this.world.validDestinations = [];
    return false;
  }

  private trySelectSource(target: FruitSortLocation): boolean {
    if (target.kind === 'column') {
      const col = this.world.columns[target.index];
      if (!col || col.length === 0 || isColumnComplete(col)) return false;
      this.world.selected = target;
      this.world.validDestinations = this.computeValidDestinations(target);
      return true;
    }
    const buf = this.world.buffers[target.index];
    if (!buf) return false;
    this.world.selected = target;
    this.world.validDestinations = this.computeValidDestinations(target);
    return true;
  }

  executeMove(from: FruitSortLocation, to: FruitSortLocation): boolean {
    if (this.world.outcome !== 'playing') return false;
    const allowed = this.computeValidDestinations(from).some((d) =>
      this.isSameLocation(d, to)
    );
    if (!allowed) return false;

    this.world.undoStack.push(this.captureUndoSnapshot());
    if (this.world.undoStack.length > 150) {
      this.world.undoStack.shift();
    }

    let movedToColIndex: number | null = null;

    if (from.kind === 'column' && to.kind === 'buffer') {
      const src = this.world.columns[from.index];
      const card = src.pop();
      if (!card) return false;
      this.world.buffers[to.index] = card;
      if (src.length > 0 && !src[src.length - 1].revealed) {
        src[src.length - 1].revealed = true;
        src[src.length - 1].flipFlash = 1;
      }
    } else if (from.kind === 'buffer' && to.kind === 'column') {
      const card = this.world.buffers[from.index];
      if (!card) return false;
      this.world.buffers[from.index] = null;
      this.world.columns[to.index].push(card);
      movedToColIndex = to.index;
    } else if (from.kind === 'column' && to.kind === 'column') {
      const src = this.world.columns[from.index];
      const dst = this.world.columns[to.index];
      const run = getExposedTopRunLength(src);
      const freeSpace = FRUIT_SORT_COL_CAPACITY - dst.length;
      const moveCount = Math.min(run, freeSpace);
      const popped: FruitSortCard[] = [];
      for (let i = 0; i < moveCount; i += 1) {
        const c = src.pop();
        if (c) popped.push(c);
      }
      // 保持堆叠同序压入目标列
      for (let i = popped.length - 1; i >= 0; i -= 1) {
        dst.push(popped[i]);
      }
      if (src.length > 0 && !src[src.length - 1].revealed) {
        src[src.length - 1].revealed = true;
        src[src.length - 1].flipFlash = 1;
      }
      movedToColIndex = to.index;
    }

    this.world.movesCount += 1;
    this.world.selected = null;
    this.world.hint = null;

    if (
      movedToColIndex !== null &&
      isColumnComplete(this.world.columns[movedToColIndex])
    ) {
      const completedFruit = this.world.columns[movedToColIndex][0].fruit;
      this.spawnColumnCompleteParticles(movedToColIndex, completedFruit);
      this.world.pendingSounds.push('sheep_match');
    } else {
      this.world.pendingSounds.push('sheep_pick');
    }

    this.recomputeBoardStatus();
    return true;
  }

  canUndo(): boolean {
    return this.world.undoStack.length > 0 && this.world.outcome !== 'victory';
  }

  undoLastMove(): boolean {
    if (!this.canUndo()) return false;
    if (this.world.aiAutoPlay) {
      this.stopAiAutoPlayInternal();
    }
    const snap = this.world.undoStack.pop();
    if (!snap) return false;

    // 保留现有卡面坐标以触发平滑飞回动画
    const posById = new Map<number, { x: number; y: number }>();
    for (const col of this.world.columns) {
      for (const c of col) posById.set(c.id, { x: c.renderX, y: c.renderY });
    }
    for (const b of this.world.buffers) {
      if (b) posById.set(b.id, { x: b.renderX, y: b.renderY });
    }

    // 保留本局已额外开放的卡槽数量，避免撤回把新开卡槽退回
    const targetBufferLen = Math.max(this.world.buffers.length, snap.buffers.length);
    this.world.columns = snap.columns.map((col, colIdx) =>
      col.map((c, stackIdx) => {
        const fallback = computeColumnSlotCenter(colIdx, stackIdx);
        const prevPos = posById.get(c.id) ?? fallback;
        return {
          id: c.id,
          fruit: c.fruit,
          revealed: c.revealed,
          renderX: prevPos.x,
          renderY: prevPos.y,
          flipFlash: 0,
        };
      })
    );
    this.world.buffers = Array.from({ length: targetBufferLen }, (_, bufIdx) => {
      const b = snap.buffers[bufIdx] ?? null;
      if (!b) return null;
      const fallback = computeBufferSlotCenter(bufIdx, targetBufferLen);
      const prevPos = posById.get(b.id) ?? fallback;
      return {
        id: b.id,
        fruit: b.fruit,
        revealed: b.revealed,
        renderX: prevPos.x,
        renderY: prevPos.y,
        flipFlash: 0,
      };
    });

    this.world.outcome = 'playing';
    this.world.deadlockNotice = null;
    this.world.movesCount = snap.movesCount;
    this.world.undoCount += 1;
    this.world.selected = null;
    this.world.hint = null;
    this.world.pendingSounds.push('sheep_tool');
    this.recomputeBoardStatus();
    return true;
  }

  triggerHint(): boolean {
    if (this.world.outcome !== 'playing') return false;
    const move = findFruitSortHintMove(this.world.columns, this.world.buffers);
    if (!move) {
      this.recomputeBoardStatus();
      if (this.world.outcome === 'playing') {
        // 搜索未找到任何有效推进操作，说明已陷入死局，直接提示开放卡槽
        this.triggerDeadlock();
      }
      return false;
    }
    this.world.hint = {
      from: move.from,
      to: move.to,
      timer: 2.6,
    };
    this.world.selected = move.from;
    this.world.validDestinations = this.computeValidDestinations(move.from);
    this.world.hintCount += 1;
    this.world.pendingSounds.push('sheep_tool');
    return true;
  }

  retryDeal(freshSeed = false): void {
    const nextSeed = freshSeed
      ? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1)
      : this.world.seed;
    const nextCode = freshSeed
      ? generateFreshFruitSortMapCode(nextSeed)
      : this.world.mapCode;
    this.matchResult = null;
    this.world = this.createWorld(nextSeed, nextCode);
  }

  finishMatchAndReport(): MatchResultEvent {
    this.stopAiAutoPlayInternal();
    const p1 = this.snapshot.players[0];
    const isVictory = this.world.outcome === 'victory';
    const pct = isVictory
      ? 100
      : Math.round((this.world.completedColumns / FRUIT_SORT_FRUIT_TYPES) * 100);

    const result: MatchResultEvent = {
      gameId: 'fruit-sort',
      winnerSlotIds: isVictory ? [p1.slotId] : [],
      isTie: false,
      scores: {
        [p1.slotId]: pct,
      },
      drawRounds: 0,
      totalRounds: this.world.completedColumns,
      totalBattleSeconds: this.world.elapsedSeconds,
      mapCode: this.world.mapCode,
      players: [
        {
          slotId: p1.slotId,
          displayName: p1.displayName,
          colorHex: p1.colorHex,
          score: pct,
          controller: 'human',
          stats: {
            kills: this.world.completedColumns,
            selfEliminations: this.world.outcome === 'failed' ? 1 : 0,
            deaths: this.world.outcome === 'failed' ? 1 : 0,
            shotsFired: this.world.movesCount,
            hitsLanded: this.world.completedColumns * FRUIT_SORT_COL_CAPACITY,
            itemsPicked: this.world.undoCount + this.world.hintCount + this.world.extraSlotsUnlocked,
            itemsUsed: this.world.undoCount + this.world.hintCount + this.world.extraSlotsUnlocked,
            itemUsageByKind: {
              undo: this.world.undoCount,
              hint: this.world.hintCount,
              extraSlot: this.world.extraSlotsUnlocked,
              aiMoves: this.world.aiMovesCount,
            },
          },
        },
      ],
    };
    this.matchResult = result;
    return result;
  }

  private stepAiAutoPlay(dt: number): void {
    if (!this.world.aiAutoPlay || this.world.outcome !== 'playing') return;

    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;

    if (this.aiPhase === 'selecting') {
      const move = findFruitSortAiMove(
        this.world.columns,
        this.world.buffers,
        new Set(this.aiRecentStates)
      );
      if (!move) {
        this.triggerDeadlock();
        return;
      }
      this.aiPlannedMove = move;
      this.world.selected = move.from;
      this.world.validDestinations = this.computeValidDestinations(move.from);
      this.world.hint = {
        from: move.from,
        to: move.to,
        timer: AI_MOVE_DELAY_SECONDS + 0.25,
      };
      this.aiPhase = 'moving';
      this.aiTimer = AI_MOVE_DELAY_SECONDS;
      return;
    }

    if (this.aiPhase === 'moving') {
      const planned = this.aiPlannedMove;
      this.aiPlannedMove = null;
      if (planned && this.executeMove(planned.from, planned.to)) {
        this.world.aiMovesCount += 1;
        const nextKey = encodeFruitSortBoardState(this.world.columns, this.world.buffers);
        this.aiRecentStates.push(nextKey);
        if (this.aiRecentStates.length > AI_MAX_RECENT_STATES) {
          this.aiRecentStates.shift();
        }
        if (this.world.outcome !== 'playing') {
          this.stopAiAutoPlayInternal();
        } else {
          this.aiPhase = 'selecting';
          this.aiTimer = AI_SELECT_DELAY_SECONDS;
        }
      } else {
        this.aiPhase = 'selecting';
        this.aiTimer = 0.12;
      }
    }
  }

  step(dtSeconds: number, input: InputFrame): SessionStepResult {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    const p1Id = this.snapshot.players[0]?.slotId ?? 'p1';

    if (this.world.outcome === 'playing') {
      if (input.getAction(p1Id, 'undoMove').justPressed) {
        this.undoLastMove();
      }
      if (input.getAction(p1Id, 'showHint').justPressed) {
        this.triggerHint();
      }
      if (input.getAction(p1Id, 'toggleAiPlay').justPressed) {
        this.toggleAiAutoPlay();
      }
      this.stepAiAutoPlay(dt);
      if (this.world.outcome === 'playing') {
        this.world.elapsedSeconds += dt;
      }
    }

    if (this.world.shakeTimer > 0) {
      this.world.shakeTimer = Math.max(0, this.world.shakeTimer - dt);
    }

    if (this.world.hint) {
      this.world.hint.timer -= dt;
      if (this.world.hint.timer <= 0) {
        this.world.hint = null;
      }
    }

    // 平滑插值所有牌的位置与翻牌闪烁
    const lerp = 1 - Math.exp(-18 * dt);
    for (let c = 0; c < this.world.columns.length; c += 1) {
      const col = this.world.columns[c];
      for (let i = 0; i < col.length; i += 1) {
        const card = col[i];
        const target = computeColumnSlotCenter(c, i);
        card.renderX += (target.x - card.renderX) * lerp;
        card.renderY += (target.y - card.renderY) * lerp;
        if (card.flipFlash > 0) {
          card.flipFlash = Math.max(0, card.flipFlash - dt * 3.5);
        }
      }
    }

    const bufCount = this.world.buffers.length;
    for (let b = 0; b < bufCount; b += 1) {
      const card = this.world.buffers[b];
      if (!card) continue;
      const target = computeBufferSlotCenter(b, bufCount);
      card.renderX += (target.x - card.renderX) * lerp;
      card.renderY += (target.y - card.renderY) * lerp;
      if (card.flipFlash > 0) {
        card.flipFlash = Math.max(0, card.flipFlash - dt * 3.5);
      }
    }

    for (let i = this.world.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.world.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 240 * dt;
      pt.life -= dt;
      if (pt.life <= 0) {
        this.world.particles.splice(i, 1);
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
    const pct = Math.round((this.world.completedColumns / FRUIT_SORT_FRUIT_TYPES) * 100);
    const bufTotal = this.world.buffers.length;
    return {
      phase: this.matchResult ? 'match_over' : 'playing',
      roundNumber: this.world.completedColumns,
      targetScore: FRUIT_SORT_FRUIT_TYPES,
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
          ammo: bufTotal - this.world.buffers.filter(Boolean).length,
          maxAmmo: bufTotal,
          reloadProgress: 0,
          statusItems: [],
        },
      ],
      roundBanner: null,
      customSignature: [
        this.world.outcome,
        this.world.completedColumns,
        this.world.movesCount,
        bufTotal,
        this.world.maxBufferSlots,
        this.world.aiAutoPlay ? 'ai1' : 'ai0',
        this.world.aiMovesCount,
        this.world.buffers.map((b) => b?.id ?? 0).join(','),
        this.world.selected ? `${this.world.selected.kind}:${this.world.selected.index}` : '',
      ].join('|'),
    };
  }
}
