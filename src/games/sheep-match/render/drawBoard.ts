import type { GameRenderer } from '../../../platform/games/contracts';
import {
  FRUIT_CATALOG,
  FRUIT_META_BY_KIND,
  getFruitImage,
  preloadFruitSprites,
} from '../assets/fruitSprites';
import {
  SHEEP_LAYOUT,
  SHEEP_LOGICAL_H,
  SHEEP_LOGICAL_W,
  SHEEP_STACK_INSET_X,
  SHEEP_STACK_STEP_X,
  SHEEP_TILE_H,
  SHEEP_TILE_W,
} from '../levels/levelGenerator';
import { computeTraySlotCenter, TRAY_CAPACITY } from '../simulation/engine';
import type { FruitKind, SheepMatchWorld, SheepTile } from '../types';
import {
  type BoardTransform,
  canvasCssPointToLogical,
  computeBoardTransform,
  TRAY_INNER_H,
  TRAY_INNER_W,
} from './boardLayout';

export { type BoardTransform, canvasCssPointToLogical, computeBoardTransform };

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const GRASS_TUFTS = [
  { rx: 0.08, ry: 0.14, type: 0 },
  { rx: 0.89, ry: 0.18, type: 1 },
  { rx: 0.15, ry: 0.36, type: 1 },
  { rx: 0.85, ry: 0.42, type: 0 },
  { rx: 0.06, ry: 0.64, type: 0 },
  { rx: 0.93, ry: 0.69, type: 1 },
  { rx: 0.22, ry: 0.82, type: 1 },
  { rx: 0.78, ry: 0.83, type: 0 },
  { rx: 0.38, ry: 0.1, type: 0 },
  { rx: 0.66, ry: 0.11, type: 1 },
];

const CARD_SPRITE_SCALE = 2;
const CARD_SPRITE_PAD = 4;
const CARD_CELL_LOGICAL_W = SHEEP_TILE_W + CARD_SPRITE_PAD * 2;
const CARD_CELL_LOGICAL_H = SHEEP_TILE_H + CARD_SPRITE_PAD * 2 + 2;
const CARD_CELL_PX_W = Math.ceil(CARD_CELL_LOGICAL_W * CARD_SPRITE_SCALE);
const CARD_CELL_PX_H = Math.ceil(CARD_CELL_LOGICAL_H * CARD_SPRITE_SCALE);
const ATLAS_COLS = FRUIT_CATALOG.length;
const ATLAS_ROWS = 2;

const FRUIT_INDEX_BY_KIND: Record<FruitKind, number> = FRUIT_CATALOG.reduce(
  (acc, item, index) => {
    acc[item.kind] = index;
    return acc;
  },
  {} as Record<FruitKind, number>
);

// 所有常规/遮挡态卡牌统一烘焙到单张图集画布（16×2 格），避免绘制 225 张牌时反复切换多张离屏 Canvas 纹理导致卡顿
let sharedCardAtlasCanvas: HTMLCanvasElement | null = null;
let sharedCardAtlasCtx: CanvasRenderingContext2D | null = null;
const sharedCardAtlasBaked = new Uint8Array(ATLAS_COLS * ATLAS_ROWS);

export class SheepMatchRenderer implements GameRenderer<SheepMatchWorld> {
  private cssWidth = 960;
  private cssHeight = 640;
  private dpr = 1;
  private animTime = 0;
  private cachedBgGrad: CanvasGradient | null = null;
  private cachedBgHeight = -1;
  private cachedSortedTiles: SheepTile[] = [];
  private cachedTilesRef: SheepTile[] | null = null;
  private cachedLayoutRevision = -1;
  private boardLayerCanvas: HTMLCanvasElement | null = null;
  private boardLayerCtx: CanvasRenderingContext2D | null = null;
  private boardLayerKey = '';
  private boardBaseKey = '';
  private lastRenderedFrameSig = '';
  private prevBoardState = new Map<
    number,
    { x: number; y: number; fruit: FruitKind; covered: boolean }
  >();

  constructor() {
    preloadFruitSprites();
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.dpr = Math.max(1, dpr);
    this.lastRenderedFrameSig = '';
  }

  private areTilesSettled(tiles: SheepTile[]): boolean {
    const { boardCenterX, boardOriginY, tileW, faceH, stackY, holdingY } = SHEEP_LAYOUT;
    const holdingStartX = boardCenterX - (3 * tileW + 16) / 2 + tileW / 2;
    for (let i = 0; i < tiles.length; i += 1) {
      const t = tiles[i];
      let tx: number;
      let ty: number;
      if (t.zone === 'board') {
        tx = boardCenterX + t.gx * tileW;
        ty = boardOriginY + t.gy * faceH;
      } else if (t.zone === 'leftStack') {
        tx = SHEEP_STACK_INSET_X + t.stackIndex * SHEEP_STACK_STEP_X;
        ty = stackY;
      } else if (t.zone === 'rightStack') {
        tx = SHEEP_LOGICAL_W - SHEEP_STACK_INSET_X - t.stackIndex * SHEEP_STACK_STEP_X;
        ty = stackY;
      } else {
        tx = holdingStartX + t.stackIndex * (tileW + 8);
        ty = holdingY;
      }
      if (Math.abs(t.renderX - tx) > 0.25 || Math.abs(t.renderY - ty) > 0.25) {
        return false;
      }
    }
    return true;
  }

  private syncPrevBoardState(sortedTiles: SheepTile[]): void {
    this.prevBoardState.clear();
    for (let i = 0; i < sortedTiles.length; i += 1) {
      const t = sortedTiles[i];
      this.prevBoardState.set(t.id, {
        x: t.renderX,
        y: t.renderY,
        fruit: t.fruit,
        covered: t.covered,
      });
    }
  }

  private ensureBoardLayer(
    sortedTiles: SheepTile[],
    world: SheepMatchWorld,
    layerScale: number
  ): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;

    let readyFruitKinds = 0;
    for (let i = 0; i < FRUIT_CATALOG.length; i += 1) {
      if (getFruitImage(FRUIT_CATALOG[i].kind)) readyFruitKinds += 1;
    }

    // 不包含 hover/AI 高亮 ID：悬浮或 AI 切换预览目标时完全复用底图，零重建开销
    const baseKey = `${world.level}|${world.seed}|${readyFruitKinds}|${layerScale}`;
    const key = `${baseKey}|${world.layoutRevision}|${sortedTiles.length}`;

    if (this.boardLayerCanvas && this.boardLayerKey === key) {
      return this.boardLayerCanvas;
    }

    const targetW = Math.ceil(SHEEP_LOGICAL_W * layerScale);
    const targetH = Math.ceil(SHEEP_LOGICAL_H * layerScale);
    let sizeChanged = false;
    if (!this.boardLayerCanvas) {
      this.boardLayerCanvas = document.createElement('canvas');
      this.boardLayerCtx = this.boardLayerCanvas.getContext('2d');
      sizeChanged = true;
    }
    if (!this.boardLayerCtx) return null;

    if (
      this.boardLayerCanvas.width !== targetW ||
      this.boardLayerCanvas.height !== targetH
    ) {
      this.boardLayerCanvas.width = targetW;
      this.boardLayerCanvas.height = targetH;
      sizeChanged = true;
    }

    const bctx = this.boardLayerCtx;

    // 增量脏矩形更新：单次点牌/AI 拾牌仅重绘局部重叠区域（约 8~15 张牌），避免每步全量重绘 225 张牌导致 GPU 管线拥堵
    if (
      !sizeChanged &&
      this.boardBaseKey === baseKey &&
      this.prevBoardState.size > 0
    ) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let changedCount = 0;
      const seenIds = new Set<number>();

      const expandDirty = (x: number, y: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      };

      for (let i = 0; i < sortedTiles.length; i += 1) {
        const t = sortedTiles[i];
        seenIds.add(t.id);
        const prev = this.prevBoardState.get(t.id);
        if (
          !prev ||
          Math.abs(prev.x - t.renderX) > 0.25 ||
          Math.abs(prev.y - t.renderY) > 0.25 ||
          prev.covered !== t.covered ||
          prev.fruit !== t.fruit
        ) {
          changedCount += 1;
          expandDirty(t.renderX, t.renderY);
          if (prev) expandDirty(prev.x, prev.y);
        }
      }

      for (const [id, prev] of this.prevBoardState) {
        if (!seenIds.has(id)) {
          changedCount += 1;
          expandDirty(prev.x, prev.y);
        }
      }

      if (changedCount === 0) {
        this.boardLayerKey = key;
        return this.boardLayerCanvas;
      }

      if (changedCount <= 20) {
        const halfW = CARD_CELL_LOGICAL_W / 2 + 2;
        const halfH = CARD_CELL_LOGICAL_H / 2 + 2;
        const rx = Math.max(0, Math.floor(minX - halfW));
        const ry = Math.max(0, Math.floor(minY - halfH));
        const rx2 = Math.min(SHEEP_LOGICAL_W, Math.ceil(maxX + halfW));
        const ry2 = Math.min(SHEEP_LOGICAL_H, Math.ceil(maxY + halfH));
        const rw = rx2 - rx;
        const rh = ry2 - ry;

        if (rw > 0 && rh > 0 && rw * rh < SHEEP_LOGICAL_W * SHEEP_LOGICAL_H * 0.55) {
          bctx.save();
          bctx.setTransform(layerScale, 0, 0, layerScale, 0, 0);
          bctx.beginPath();
          bctx.rect(rx, ry, rw, rh);
          bctx.clip();
          bctx.clearRect(rx, ry, rw, rh);

          for (let i = 0; i < sortedTiles.length; i += 1) {
            const tile = sortedTiles[i];
            if (
              tile.renderX + halfW < rx ||
              tile.renderX - halfW > rx2 ||
              tile.renderY + halfH < ry ||
              tile.renderY - halfH > ry2
            ) {
              continue;
            }
            this.drawCard(
              bctx,
              tile.renderX,
              tile.renderY,
              tile.fruit,
              tile.covered,
              false,
              1,
              false
            );
          }

          bctx.restore();
          this.syncPrevBoardState(sortedTiles);
          this.boardLayerKey = key;
          return this.boardLayerCanvas;
        }
      }
    }

    // 全量重绘（新关卡、洗牌、窗口缩放或素材首次就绪）
    bctx.setTransform(layerScale, 0, 0, layerScale, 0, 0);
    bctx.clearRect(0, 0, SHEEP_LOGICAL_W, SHEEP_LOGICAL_H);

    for (let i = 0; i < sortedTiles.length; i += 1) {
      const tile = sortedTiles[i];
      this.drawCard(
        bctx,
        tile.renderX,
        tile.renderY,
        tile.fruit,
        tile.covered,
        false,
        1,
        false
      );
    }

    this.syncPrevBoardState(sortedTiles);
    this.boardBaseKey = baseKey;
    this.boardLayerKey = key;
    return this.boardLayerCanvas;
  }

  private areTrayTilesSettled(tray: SheepMatchWorld['tray']): boolean {
    for (let i = 0; i < tray.length; i += 1) {
      const slot = tray[i];
      if (slot.matching || slot.animProgress < 0.999) {
        return false;
      }
      const target = computeTraySlotCenter(i);
      if (
        Math.abs(slot.renderX - target.x) > 0.25 ||
        Math.abs(slot.renderY - target.y) > 0.25
      ) {
        return false;
      }
    }
    return true;
  }

  private countReadyFruitKinds(): number {
    let ready = 0;
    for (let i = 0; i < FRUIT_CATALOG.length; i += 1) {
      if (getFruitImage(FRUIT_CATALOG[i].kind)) ready += 1;
    }
    return ready;
  }

  render(
    ctx: CanvasRenderingContext2D,
    world: SheepMatchWorld,
    realDtSeconds: number
  ): void {
    this.animTime += Math.max(0, Math.min(0.05, realDtSeconds));

    const activeAiTargetId = world.aiAutoPlay ? world.aiTargetTileId : null;
    const highlightId = activeAiTargetId ?? world.hoverTileId;
    const tilesSettled = this.areTilesSettled(world.tiles);
    const traySettled = this.areTrayTilesSettled(world.tray);
    const isAnimating =
      world.shakeTimer > 0 ||
      world.shuffleAnimTimer > 0 ||
      world.particles.length > 0 ||
      !tilesSettled ||
      !traySettled;

    if (!isAnimating && realDtSeconds > 0) {
      const readyFruits = this.countReadyFruitKinds();
      const grassBucket = Math.floor(this.animTime * 4);
      const frameSig = `${this.cssWidth}x${this.cssHeight}@${this.dpr}|${world.level}|${world.seed}|${world.layoutRevision}|${world.tiles.length}|${world.tray.length}|${highlightId ?? -1}|${readyFruits}|${grassBucket}`;
      if (frameSig === this.lastRenderedFrameSig) {
        return;
      }
      this.lastRenderedFrameSig = frameSig;
    } else {
      this.lastRenderedFrameSig = '';
    }

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. 全屏春意草地背景 + 手绘草丛（缓存背景渐变避免每帧重复创建）
    if (!this.cachedBgGrad || this.cachedBgHeight !== this.cssHeight) {
      const bgGrad = ctx.createLinearGradient(0, 0, 0, this.cssHeight);
      bgGrad.addColorStop(0, '#C7F680');
      bgGrad.addColorStop(1, '#B9EE6D');
      this.cachedBgGrad = bgGrad;
      this.cachedBgHeight = this.cssHeight;
    }
    ctx.fillStyle = this.cachedBgGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    this.drawGrassTufts(ctx);

    // 2. 响应式映射到棋盘空间与底部卡槽空间
    const tr = computeBoardTransform(this.cssWidth, this.cssHeight, world.level);
    const shakeX =
      world.shakeTimer > 0
        ? Math.sin(world.shakeTimer * 52) * 5 * (world.shakeTimer / 0.45)
        : 0;

    // 3. 底部 7 格木栅栏卡槽背板（卡槽空间）
    ctx.save();
    ctx.translate(tr.trayOffsetX + shakeX, tr.trayOffsetY);
    ctx.scale(tr.trayScale, tr.trayScale);
    this.drawWoodenTrayBack(ctx);
    ctx.restore();

    // 4. 上方主棋盘 / 左右盲盒堆 / 暂存区（棋盘空间）
    ctx.save();
    ctx.translate(tr.offsetX + shakeX, tr.offsetY);
    ctx.scale(tr.scale, tr.scale);

    // 暂存区（仅当有移出卡牌时显示整洁木托框，零数组分配）
    if (world.tiles.some((t) => t.zone === 'holding')) {
      this.drawHoldingShelf(ctx);
    }

    // 5. 按缓存排序绘制场上所有卡牌（静止棋盘整体合批为单次 drawImage，225 张牌 60FPS 零压力）
    if (
      this.cachedTilesRef !== world.tiles ||
      this.cachedLayoutRevision !== world.layoutRevision ||
      this.cachedSortedTiles.length !== world.tiles.length
    ) {
      this.cachedSortedTiles = this.sortTilesForRender(world.tiles);
      this.cachedTilesRef = world.tiles;
      this.cachedLayoutRevision = world.layoutRevision;
    }
    const sortedTiles = this.cachedSortedTiles;
    const shuffleWave =
      world.shuffleAnimTimer > 0
        ? Math.sin((world.shuffleAnimTimer / 0.36) * Math.PI) * 0.08
        : 0;

    const useStaticLayer =
      shuffleWave === 0 &&
      sortedTiles.length > 0 &&
      tilesSettled;

    if (useStaticLayer) {
      // 按实际屏幕像素密度分档选择 1x / 1.5x / 2x，确保手机放大后卡牌依然锐利
      const effectiveScale = tr.scale * this.dpr;
      const layerScale = effectiveScale >= 1.65 ? 2 : effectiveScale >= 1.15 ? 1.5 : 1;
      const layerCanvas = this.ensureBoardLayer(sortedTiles, world, layerScale);
      if (layerCanvas) {
        ctx.drawImage(layerCanvas, 0, 0, SHEEP_LOGICAL_W, SHEEP_LOGICAL_H);
        if (highlightId !== null) {
          let highlighted: SheepTile | null = null;
          for (let i = sortedTiles.length - 1; i >= 0; i -= 1) {
            const candidate = sortedTiles[i];
            if (candidate.id === highlightId && !candidate.covered) {
              highlighted = candidate;
              break;
            }
          }
          if (highlighted) {
            const isAiTarget = activeAiTargetId === highlighted.id;
            const isHovered = world.hoverTileId === highlighted.id;
            // 居中放大叠绘在底图之上，完整覆盖静态底牌且零底图重建
            const scale = isAiTarget ? 1.08 : 1.05;
            this.drawCard(
              ctx,
              highlighted.renderX,
              highlighted.renderY - 1,
              highlighted.fruit,
              false,
              isHovered,
              scale,
              isAiTarget
            );
          }
        }
      }
    } else {
      for (let i = 0; i < sortedTiles.length; i += 1) {
        const tile = sortedTiles[i];
        const isAiTarget = !tile.covered && activeAiTargetId === tile.id;
        const isHovered = !tile.covered && world.hoverTileId === tile.id;
        const liftY = isAiTarget ? -6 : isHovered ? -4 : 0;
        const scale =
          1 +
          (isAiTarget ? 0.06 : isHovered ? 0.04 : 0) +
          (tile.zone !== 'holding' ? shuffleWave : 0);
        this.drawCard(
          ctx,
          tile.renderX,
          tile.renderY + liftY,
          tile.fruit,
          tile.covered,
          isHovered,
          scale,
          isAiTarget
        );
      }
    }

    ctx.restore();

    // 6. 绘制飞入与停留在木槽内的卡牌（飞行阶段在屏幕空间平滑衔接棋盘缩放与卡槽缩放）
    for (let i = 0; i < world.tray.length; i += 1) {
      const slot = world.tray[i];
      let matchScale = 1;
      let alpha = 1;
      if (slot.matching) {
        const t = Math.max(0, 1 - slot.matchTimer / 0.16);
        matchScale = 1 + Math.sin(t * Math.PI) * 0.16;
        alpha = 1 - t * 0.25;
      }

      let screenX: number;
      let screenY: number;
      let cardScale: number;
      if (slot.animProgress < 1 && tr.isPortraitMobile) {
        const ease = 1 - Math.pow(1 - slot.animProgress, 3);
        const target = computeTraySlotCenter(i);
        const startSx = tr.offsetX + slot.startX * tr.scale;
        const startSy = tr.offsetY + slot.startY * tr.scale;
        const targetSx = tr.trayOffsetX + target.x * tr.trayScale;
        const targetSy = tr.trayOffsetY + target.y * tr.trayScale;
        screenX = startSx + (targetSx - startSx) * ease;
        screenY = startSy + (targetSy - startSy) * ease;
        cardScale = tr.scale + (tr.trayScale - tr.scale) * ease;
      } else {
        screenX = tr.trayOffsetX + slot.renderX * tr.trayScale;
        screenY = tr.trayOffsetY + slot.renderY * tr.trayScale;
        cardScale = tr.trayScale;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(screenX + shakeX, screenY);
      ctx.scale(cardScale, cardScale);
      this.drawCard(ctx, 0, 0, slot.fruit, false, false, matchScale);
      ctx.restore();
    }

    // 7. 木栅栏前方木桩护栏与消除爆裂粒子（卡槽空间）
    ctx.save();
    ctx.translate(tr.trayOffsetX + shakeX, tr.trayOffsetY);
    ctx.scale(tr.trayScale, tr.trayScale);
    this.drawWoodenTrayFrontFence(ctx);

    for (const p of world.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  private drawGrassTufts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.strokeStyle = '#558B28';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.72;

    for (let i = 0; i < GRASS_TUFTS.length; i += 1) {
      const g = GRASS_TUFTS[i];
      const sway = Math.sin(this.animTime * 1.4 + i) * 1.2;
      const x = g.rx * this.cssWidth;
      const y = g.ry * this.cssHeight;
      ctx.beginPath();
      if (g.type === 0) {
        ctx.moveTo(x - 10, y);
        ctx.quadraticCurveTo(x - 12 + sway, y - 9, x - 6 + sway, y - 10);
        ctx.quadraticCurveTo(x - 3 + sway, y - 5, x - 2, y - 2);
        ctx.quadraticCurveTo(x + sway, y - 13, x + 4 + sway, y - 12);
        ctx.quadraticCurveTo(x + 6, y - 5, x + 5, y - 2);
        ctx.quadraticCurveTo(x + 9 + sway, y - 9, x + 13 + sway, y - 8);
        ctx.quadraticCurveTo(x + 14, y - 3, x + 11, y);
      } else {
        ctx.moveTo(x - 5, y);
        ctx.quadraticCurveTo(x - 8 + sway, y - 11, x - 2 + sway, y - 12);
        ctx.quadraticCurveTo(x + 1, y - 5, x + 2, y);
        ctx.moveTo(x + 3, y);
        ctx.quadraticCurveTo(x + 5 + sway, y - 9, x + 10 + sway, y - 8);
        ctx.quadraticCurveTo(x + 10, y - 3, x + 8, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private sortTilesForRender(tiles: SheepTile[]): SheepTile[] {
    return [...tiles].sort((a, b) => {
      const zoneRank = (z: SheepTile['zone']) =>
        z === 'leftStack' || z === 'rightStack' ? 0 : z === 'board' ? 1 : 2;
      const ra = zoneRank(a.zone);
      const rb = zoneRank(b.zone);
      if (ra !== rb) return ra - rb;
      if (a.zone === 'board' && b.zone === 'board') {
        if (a.layer !== b.layer) return a.layer - b.layer;
        if (Math.abs(a.gy - b.gy) > 0.01) return a.gy - b.gy;
        return a.gx - b.gx;
      }
      return a.stackIndex - b.stackIndex;
    });
  }

  /**
   * 按需将单格卡牌烘焙进共享精灵图集（单张 Canvas 存全部 16×2 状态），
   * 杜绝 225 张牌批量绘制时的多画布纹理切换与 GC 分配。
   */
  private ensureAtlasCell(fruit: FruitKind, covered: boolean): boolean {
    if (typeof document === 'undefined') return false;
    if (!getFruitImage(fruit)) return false;

    const col = FRUIT_INDEX_BY_KIND[fruit];
    const row = covered ? 1 : 0;
    const cellIdx = row * ATLAS_COLS + col;

    if (!sharedCardAtlasCanvas) {
      sharedCardAtlasCanvas = document.createElement('canvas');
      sharedCardAtlasCanvas.width = ATLAS_COLS * CARD_CELL_PX_W;
      sharedCardAtlasCanvas.height = ATLAS_ROWS * CARD_CELL_PX_H;
      sharedCardAtlasCtx = sharedCardAtlasCanvas.getContext('2d');
    }
    if (!sharedCardAtlasCtx) return false;

    if (sharedCardAtlasBaked[cellIdx] === 0) {
      const actx = sharedCardAtlasCtx;
      const sx = col * CARD_CELL_PX_W;
      const sy = row * CARD_CELL_PX_H;
      actx.save();
      actx.beginPath();
      actx.rect(sx, sy, CARD_CELL_PX_W, CARD_CELL_PX_H);
      actx.clip();
      actx.clearRect(sx, sy, CARD_CELL_PX_W, CARD_CELL_PX_H);
      actx.translate(sx, sy);
      actx.scale(CARD_SPRITE_SCALE, CARD_SPRITE_SCALE);
      this.drawCardImmediate(
        actx,
        CARD_CELL_LOGICAL_W / 2,
        SHEEP_TILE_H / 2 + CARD_SPRITE_PAD,
        fruit,
        covered,
        false,
        1,
        false
      );
      actx.restore();
      sharedCardAtlasBaked[cellIdx] = 1;
    }
    return true;
  }

  private drawCard(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    fruit: FruitKind,
    covered: boolean,
    hovered: boolean,
    scale: number,
    aiTarget = false
  ): void {
    // 非高亮/非 AI 目标的普通与遮挡卡牌直接从单张共享图集切片绘制
    if (!hovered && !aiTarget && this.ensureAtlasCell(fruit, covered) && sharedCardAtlasCanvas) {
      const col = FRUIT_INDEX_BY_KIND[fruit];
      const row = covered ? 1 : 0;
      const dw = CARD_CELL_LOGICAL_W * scale;
      const dh = CARD_CELL_LOGICAL_H * scale;
      const dx = cx - (CARD_CELL_LOGICAL_W / 2) * scale;
      const dy = cy - (SHEEP_TILE_H / 2 + CARD_SPRITE_PAD) * scale;
      ctx.drawImage(
        sharedCardAtlasCanvas,
        col * CARD_CELL_PX_W,
        row * CARD_CELL_PX_H,
        CARD_CELL_PX_W,
        CARD_CELL_PX_H,
        dx,
        dy,
        dw,
        dh
      );
      return;
    }
    this.drawCardImmediate(ctx, cx, cy, fruit, covered, hovered, scale, aiTarget);
  }

  private drawCardImmediate(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    fruit: FruitKind,
    covered: boolean,
    hovered: boolean,
    scale: number,
    aiTarget = false
  ): void {
    const w = SHEEP_TILE_W * scale;
    const h = SHEEP_TILE_H * scale;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const lip = 6 * scale;
    const radius = 9 * scale;

    ctx.save();

    // AI 代打目标外圈脉冲框
    if (aiTarget) {
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 4;
      drawRoundedRectPath(ctx, x - 3.5, y - 3.5, w + 7, h + 7, radius + 3);
      ctx.stroke();
    }

    // 柔和接地阴影
    ctx.fillStyle = 'rgba(26, 48, 14, 0.18)';
    drawRoundedRectPath(ctx, x + 1, y + lip + 2, w, h - lip + 1, radius);
    ctx.fill();

    // 底部 3D 绿色立体厚边
    ctx.fillStyle = covered ? '#4A5E3B' : aiTarget ? '#10B981' : '#70A83B';
    drawRoundedRectPath(ctx, x, y + lip, w, h - lip, radius);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#253816';
    ctx.stroke();

    // 卡牌正面（浅米白 / 被遮挡时为深灰暗态）
    ctx.fillStyle = covered ? '#868E7F' : '#FBFDF1';
    drawRoundedRectPath(ctx, x, y, w, h - lip, radius);
    ctx.fill();

    // 高亮悬浮框 / AI 代打选中框
    ctx.lineWidth = aiTarget ? 3.2 : hovered ? 3 : 2.2;
    ctx.strokeStyle = aiTarget ? '#059669' : hovered ? '#F59E0B' : '#253816';
    ctx.stroke();

    // 内部微弱高光内框
    if (!covered) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.4;
      drawRoundedRectPath(ctx, x + 2.5, y + 2.5, w - 5, h - lip - 5, Math.max(4, radius - 2));
      ctx.stroke();
    }

    // 绘制水果图标
    const iconSize = 40 * scale;
    const iconX = cx - iconSize / 2;
    const iconY = y + (h - lip) / 2 - iconSize / 2;
    const img = getFruitImage(fruit);

    if (img) {
      if (covered) {
        ctx.globalAlpha = 0.52;
      }
      ctx.drawImage(img, iconX, iconY, iconSize, iconSize);
    } else {
      const meta = FRUIT_META_BY_KIND[fruit];
      ctx.globalAlpha = covered ? 0.5 : 1;
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(cx, y + (h - lip) / 2, 15 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3B2818';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 被遮挡牌额外压一层半透明暗色，确保“可点/不可点”一眼可辨
    if (covered) {
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = '#1E241C';
      drawRoundedRectPath(ctx, x, y, w, h - lip, radius);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawHoldingShelf(ctx: CanvasRenderingContext2D): void {
    const shelfW = 3 * SHEEP_TILE_W + 34;
    const shelfH = SHEEP_TILE_H + 14;
    const sx = SHEEP_LAYOUT.boardCenterX - shelfW / 2;
    const sy = SHEEP_LAYOUT.holdingY - shelfH / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 252, 232, 0.55)';
    drawRoundedRectPath(ctx, sx, sy, shelfW, shelfH, 12);
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#5B8B2D';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawWoodenTrayBack(ctx: CanvasRenderingContext2D): void {
    const slotW = SHEEP_TILE_W;
    const innerW = TRAY_INNER_W;
    const innerH = TRAY_INNER_H;
    const x = SHEEP_LAYOUT.boardCenterX - innerW / 2;
    const y = SHEEP_LAYOUT.trayY - innerH / 2;

    ctx.save();

    // 底部地面投影
    ctx.fillStyle = 'rgba(40, 72, 18, 0.24)';
    drawRoundedRectPath(ctx, x - 4, y + 6, innerW + 8, innerH + 6, 12);
    ctx.fill();

    // 外圈木框
    ctx.fillStyle = '#AC7037';
    drawRoundedRectPath(ctx, x - 7, y - 7, innerW + 14, innerH + 14, 12);
    ctx.fill();
    ctx.strokeStyle = '#3B210E';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 内部深木底槽
    ctx.fillStyle = '#875123';
    drawRoundedRectPath(ctx, x, y, innerW, innerH, 8);
    ctx.fill();
    ctx.strokeStyle = '#532F12';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 7 格微弱槽位刻线
    ctx.strokeStyle = 'rgba(59, 33, 14, 0.22)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < TRAY_CAPACITY; i += 1) {
      const center = computeTraySlotCenter(i);
      drawRoundedRectPath(
        ctx,
        center.x - slotW / 2 + 2,
        center.y - SHEEP_TILE_H / 2 + 2,
        slotW - 4,
        SHEEP_TILE_H - 4,
        7
      );
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawWoodenTrayFrontFence(ctx: CanvasRenderingContext2D): void {
    const innerW = TRAY_INNER_W;
    const innerH = TRAY_INNER_H;
    const x = SHEEP_LAYOUT.boardCenterX - innerW / 2;
    const y = SHEEP_LAYOUT.trayY - innerH / 2;
    const fenceBottomY = y + innerH + 9;

    ctx.save();

    // 底部横栏
    ctx.fillStyle = '#B87A3E';
    drawRoundedRectPath(ctx, x - 10, fenceBottomY - 11, innerW + 20, 10, 4);
    ctx.fill();
    ctx.strokeStyle = '#3B210E';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 8 根竖向圆头木栅栏柱
    const postCount = 8;
    for (let i = 0; i < postCount; i += 1) {
      const px =
        i === 0
          ? x - 11
          : i === postCount - 1
          ? x + innerW
          : x + (innerW / (postCount - 1)) * i - 5.5;
      const isCorner = i === 0 || i === postCount - 1;
      const postH = isCorner ? innerH + 25 : 24;
      const postY = isCorner ? y - 14 : fenceBottomY - 20;

      ctx.fillStyle = '#BD7E42';
      drawRoundedRectPath(ctx, px, postY, 11, postH, 5);
      ctx.fill();
      ctx.strokeStyle = '#3B210E';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // 木柱顶帽高光
      ctx.fillStyle = '#DDA061';
      ctx.beginPath();
      ctx.arc(px + 5.5, postY + 5, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
