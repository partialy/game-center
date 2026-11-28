import type { GameRenderer } from '../../../platform/games/contracts';
import {
  FRUIT_META_BY_KIND,
  getFruitImage,
  preloadFruitSprites,
} from '../../sheep-match/assets/fruitSprites';
import type { FruitKind } from '../../sheep-match/types';
import {
  computeBufferSlotCenter,
  computeBufferSlotLayout,
  computeColumnSlotCenter,
  FRUIT_SORT_COL_CAPACITY,
  FRUIT_SORT_COLS,
  FRUIT_SORT_LAYOUT,
  FRUIT_SORT_LOGICAL_H,
  FRUIT_SORT_LOGICAL_W,
  getExposedTopRunLength,
  isColumnComplete,
} from '../levels/dealGenerator';
import type { FruitSortLocation, FruitSortWorld } from '../types';

export interface FruitSortBoardTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  cssWidth: number;
  cssHeight: number;
}

export function computeBoardTransform(
  cssWidth: number,
  cssHeight: number
): FruitSortBoardTransform {
  const padX = 12;
  const padY = 8;
  const availW = Math.max(120, cssWidth - padX * 2);
  const availH = Math.max(160, cssHeight - padY * 2);
  const scale = Math.min(
    availW / FRUIT_SORT_LOGICAL_W,
    availH / FRUIT_SORT_LOGICAL_H
  );
  const offsetX = (cssWidth - FRUIT_SORT_LOGICAL_W * scale) / 2;
  const offsetY = (cssHeight - FRUIT_SORT_LOGICAL_H * scale) / 2;
  return { scale, offsetX, offsetY, cssWidth, cssHeight };
}

export function canvasCssPointToLogical(
  cssX: number,
  cssY: number,
  cssWidth: number,
  cssHeight: number
): { x: number; y: number } {
  const tr = computeBoardTransform(cssWidth, cssHeight);
  return {
    x: (cssX - tr.offsetX) / tr.scale,
    y: (cssY - tr.offsetY) / tr.scale,
  };
}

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

function isSameLocation(
  a: FruitSortLocation | null,
  b: FruitSortLocation | null
): boolean {
  if (!a || !b) return false;
  return a.kind === b.kind && a.index === b.index;
}

export class FruitSortRenderer implements GameRenderer<FruitSortWorld> {
  private cssWidth = 960;
  private cssHeight = 640;
  private dpr = 1;
  private animTime = 0;

  constructor() {
    preloadFruitSprites();
  }

  private cachedDeskGrad: CanvasGradient | null = null;
  private cachedDeskHeight = -1;

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.dpr = Math.max(1, dpr);
  }

  render(
    ctx: CanvasRenderingContext2D,
    world: FruitSortWorld,
    realDtSeconds: number
  ): void {
    this.animTime += Math.max(0, Math.min(0.05, realDtSeconds));

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. 柔和暖白桌面底色（缓存渐变避免每帧重新分配）
    if (!this.cachedDeskGrad || this.cachedDeskHeight !== this.cssHeight) {
      const deskGrad = ctx.createLinearGradient(0, 0, 0, this.cssHeight);
      deskGrad.addColorStop(0, '#F1EEE6');
      deskGrad.addColorStop(1, '#E5E0D4');
      this.cachedDeskGrad = deskGrad;
      this.cachedDeskHeight = this.cssHeight;
    }
    ctx.fillStyle = this.cachedDeskGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    const tr = computeBoardTransform(this.cssWidth, this.cssHeight);
    const shakeX =
      world.shakeTimer > 0
        ? Math.sin(world.shakeTimer * 52) * 5 * (world.shakeTimer / 0.4)
        : 0;

    ctx.translate(tr.offsetX + shakeX, tr.offsetY);
    ctx.scale(tr.scale, tr.scale);

    // 2. 白色主托盘底座与 10 条垂直滑槽
    this.drawMainTray(ctx, world);

    // 3. 底部 2 个暂存卡槽区
    this.drawBufferTray(ctx, world);

    // 4. 绘制所有 10 列上的卡牌（高亮选中顶段 / 翻牌高光 / 集齐金框）
    this.drawColumnCards(ctx, world);

    // 5. 绘制暂存卡槽内的卡牌
    this.drawBufferCards(ctx, world);

    // 6. 提示步骤虚线引导箭头
    if (world.hint) {
      this.drawHintOverlay(ctx, world);
    }

    // 7. 整列集齐粒子礼花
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
  }

  private drawMainTray(ctx: CanvasRenderingContext2D, world: FruitSortWorld): void {
    const {
      trayX,
      trayY,
      trayW,
      trayH,
      colStartX,
      colW,
      colPitch,
      cardW,
      cardH,
    } = FRUIT_SORT_LAYOUT;

    ctx.save();

    // 托盘落地投影
    ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
    drawRoundedRectPath(ctx, trayX + 2, trayY + 6, trayW, trayH + 4, 16);
    ctx.fill();

    // 白色立体外框
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRectPath(ctx, trayX, trayY, trayW, trayH, 16);
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#CBD5E1';
    ctx.stroke();

    // 内嵌浅灰凹槽底板
    ctx.fillStyle = '#F3F4F6';
    drawRoundedRectPath(ctx, trayX + 8, trayY + 8, trayW - 16, trayH - 16, 11);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    // 逐列绘制轨道槽与 10 个虚线空位
    for (let c = 0; c < FRUIT_SORT_COLS; c += 1) {
      const col = world.columns[c];
      const complete = isColumnComplete(col);
      const isSelected = isSameLocation(world.selected, { kind: 'column', index: c });
      const isValidDest = world.validDestinations.some((d) =>
        isSameLocation(d, { kind: 'column', index: c })
      );
      const isHovered = isSameLocation(world.hoverTarget, { kind: 'column', index: c });

      const rx = colStartX + c * colPitch;
      const ry = trayY + 12;
      const rh = trayH - 24;

      if (complete) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
        drawRoundedRectPath(ctx, rx, ry, colW, rh, 8);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#EAB308';
        ctx.stroke();
      } else if (isValidDest) {
        ctx.fillStyle = isHovered
          ? 'rgba(16, 185, 129, 0.22)'
          : 'rgba(16, 185, 129, 0.11)';
        drawRoundedRectPath(ctx, rx, ry, colW, rh, 8);
        ctx.fill();
        ctx.lineWidth = isHovered ? 2.4 : 1.6;
        ctx.strokeStyle = '#10B981';
        ctx.stroke();
      } else if (isSelected) {
        ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
        drawRoundedRectPath(ctx, rx, ry, colW, rh, 8);
        ctx.fill();
      } else {
        ctx.fillStyle = '#EAECEF';
        drawRoundedRectPath(ctx, rx, ry, colW, rh, 8);
        ctx.fill();
      }

      // 仅绘制当前空位刻痕（已被卡牌完全遮住的槽位无需每帧重绘）
      if (col.length < FRUIT_SORT_COL_CAPACITY) {
        ctx.strokeStyle = isValidDest
          ? 'rgba(16, 185, 129, 0.22)'
          : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        for (let stackIdx = col.length; stackIdx < FRUIT_SORT_COL_CAPACITY; stackIdx += 1) {
          const center = computeColumnSlotCenter(c, stackIdx);
          drawRoundedRectPath(
            ctx,
            center.x - cardW / 2 + 2,
            center.y - cardH / 2 + 2,
            cardW - 4,
            cardH - 4,
            6
          );
          ctx.stroke();
        }
      }

      // 目标列下一个落牌位提示框
      if (isValidDest && col.length < FRUIT_SORT_COL_CAPACITY) {
        const nextCenter = computeColumnSlotCenter(c, col.length);
        const pulse = 0.65 + 0.35 * Math.sin(this.animTime * 6);
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 2;
        drawRoundedRectPath(
          ctx,
          nextCenter.x - cardW / 2 + 1,
          nextCenter.y - cardH / 2 + 1,
          cardW - 2,
          cardH - 2,
          7
        );
        ctx.stroke();
        ctx.restore();
      }

      // 已集齐列顶部金色角标
      if (complete) {
        ctx.fillStyle = '#CA8A04';
        ctx.font = '700 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('10/10', rx + colW / 2, trayY + 6);
      }
    }

    ctx.restore();
  }

  private drawBufferTray(ctx: CanvasRenderingContext2D, world: FruitSortWorld): void {
    const layout = computeBufferSlotLayout(world.buffers.length);
    const { trayX, trayY, trayW, trayH, cardW, cardH, slotCenters } = layout;

    ctx.save();

    // 投影
    ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
    drawRoundedRectPath(ctx, trayX + 2, trayY + 5, trayW, trayH + 2, 14);
    ctx.fill();

    // 白色卡槽底座（与上方 10 列托盘同宽，容纳 1～10 个暂存卡槽）
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRectPath(ctx, trayX, trayY, trayW, trayH, 14);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = world.outcome === 'failed' ? '#F43F5E' : '#CBD5E1';
    ctx.stroke();

    // 顶部状态条：左侧标题 + 中间 AI 徽章（激活时）+ 右侧容量统计
    const headerY = trayY + 15;
    ctx.fillStyle = '#475569';
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('暂存卡槽', trayX + 16, headerY);

    if (world.aiAutoPlay) {
      const pulse = 0.72 + 0.28 * Math.sin(this.animTime * 6);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#2563EB';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`AI 代打接管中 · 已走 ${world.aiMovesCount} 步`, trayX + trayW / 2, headerY);
      ctx.restore();
    } else if (world.outcome === 'failed' && world.deadlockNotice) {
      ctx.fillStyle = '#E11D48';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(world.deadlockNotice, trayX + trayW / 2, headerY);
    }

    const used = world.buffers.filter(Boolean).length;
    ctx.fillStyle = '#64748B';
    ctx.font = '600 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      `占用 ${used}/${world.buffers.length} · 上限 ${world.maxBufferSlots}`,
      trayX + trayW - 16,
      headerY
    );

    // 绘制 1～10 个独立凹槽
    for (let b = 0; b < world.buffers.length; b += 1) {
      const center = slotCenters[b];
      if (!center) continue;
      const isSelected = isSameLocation(world.selected, { kind: 'buffer', index: b });
      const isValidDest = world.validDestinations.some((d) =>
        isSameLocation(d, { kind: 'buffer', index: b })
      );
      const isHovered = isSameLocation(world.hoverTarget, { kind: 'buffer', index: b });

      const pad = world.buffers.length >= 8 ? 2.5 : 3.5;
      const bx = center.x - cardW / 2 - pad;
      const by = center.y - cardH / 2 - pad;
      const bw = cardW + pad * 2;
      const bh = cardH + pad * 2;

      ctx.fillStyle = isValidDest
        ? isHovered
          ? 'rgba(16, 185, 129, 0.2)'
          : 'rgba(16, 185, 129, 0.1)'
        : isSelected
        ? 'rgba(37, 99, 235, 0.12)'
        : '#EEF2F6';
      drawRoundedRectPath(ctx, bx, by, bw, bh, 9);
      ctx.fill();
      ctx.lineWidth = isValidDest || isSelected ? 2 : 1.4;
      ctx.strokeStyle = isValidDest
        ? '#10B981'
        : isSelected
        ? '#2563EB'
        : '#CBD5E1';
      ctx.stroke();

      if (!world.buffers[b]) {
        ctx.fillStyle = isValidDest ? '#059669' : '#94A3B8';
        ctx.font = world.buffers.length >= 8 ? '600 10px sans-serif' : '600 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('空位', center.x, center.y);
      }
    }

    ctx.restore();
  }

  private drawColumnCards(ctx: CanvasRenderingContext2D, world: FruitSortWorld): void {
    const { cardW, cardH } = FRUIT_SORT_LAYOUT;
    for (let c = 0; c < world.columns.length; c += 1) {
      const col = world.columns[c];
      const complete = isColumnComplete(col);
      const isSelectedCol = isSameLocation(world.selected, { kind: 'column', index: c });
      const isHoveredCol = isSameLocation(world.hoverTarget, { kind: 'column', index: c });
      const exposedRun = getExposedTopRunLength(col);

      for (let i = 0; i < col.length; i += 1) {
        const card = col[i];
        const inTopRun = i >= col.length - exposedRun;
        const highlighted =
          !complete && inTopRun && (isSelectedCol || (!world.selected && isHoveredCol));
        const liftY = isSelectedCol && inTopRun ? -3 : highlighted ? -1.5 : 0;
        this.drawCard(
          ctx,
          card.renderX,
          card.renderY + liftY,
          cardW,
          cardH,
          card.fruit,
          card.revealed,
          highlighted,
          isSelectedCol && inTopRun,
          complete,
          card.flipFlash
        );
      }
    }
  }

  private drawBufferCards(ctx: CanvasRenderingContext2D, world: FruitSortWorld): void {
    const { cardW, cardH } = computeBufferSlotLayout(world.buffers.length);
    for (let b = 0; b < world.buffers.length; b += 1) {
      const card = world.buffers[b];
      if (!card) continue;
      const isSelected = isSameLocation(world.selected, { kind: 'buffer', index: b });
      const isHovered = isSameLocation(world.hoverTarget, { kind: 'buffer', index: b });
      const liftY = isSelected ? -3 : isHovered ? -1.5 : 0;
      this.drawCard(
        ctx,
        card.renderX,
        card.renderY + liftY,
        cardW,
        cardH,
        card.fruit,
        true,
        isSelected || isHovered,
        isSelected,
        false,
        card.flipFlash
      );
    }
  }

  private drawCard(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    h: number,
    fruit: FruitKind,
    revealed: boolean,
    hovered: boolean,
    selected: boolean,
    completed: boolean,
    flipFlash: number
  ): void {
    const x = cx - w / 2;
    const y = cy - h / 2;
    const lip = 3.5;
    const radius = 7;

    ctx.save();

    // 底部 3D 立边
    ctx.fillStyle = selected
      ? '#93C5FD'
      : completed
      ? '#FDE047'
      : revealed
      ? '#CBD5E1'
      : '#D8DEE6';
    drawRoundedRectPath(ctx, x, y + lip, w, h - lip, radius);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = selected
      ? '#1D4ED8'
      : completed
      ? '#CA8A04'
      : '#94A3B8';
    ctx.stroke();

    // 牌面主体
    ctx.fillStyle = revealed ? '#FFFFFF' : '#F8FAFC';
    drawRoundedRectPath(ctx, x, y, w, h - lip, radius);
    ctx.fill();
    ctx.lineWidth = selected ? 2.4 : hovered ? 2 : 1.5;
    ctx.strokeStyle = selected
      ? '#2563EB'
      : hovered
      ? '#F59E0B'
      : completed
      ? '#EAB308'
      : '#94A3B8';
    ctx.stroke();

    if (revealed) {
      const iconSize = Math.min(w, h - lip) * 0.76;
      const ix = cx - iconSize / 2;
      const iy = y + (h - lip) / 2 - iconSize / 2;
      const img = getFruitImage(fruit);
      if (img) {
        ctx.drawImage(img, ix, iy, iconSize, iconSize);
      } else {
        const meta = FRUIT_META_BY_KIND[fruit];
        ctx.fillStyle = meta.accentColor;
        ctx.beginPath();
        ctx.arc(cx, y + (h - lip) / 2, iconSize * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 未翻开 ？ 牌背（清晰深灰问号，对齐实拍图风格）
      ctx.fillStyle = '#475569';
      ctx.font = `900 ${Math.round(h * 0.6)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', cx, y + (h - lip) / 2 + 1);
    }

    if (flipFlash > 0) {
      ctx.globalAlpha = flipFlash * 0.45;
      ctx.fillStyle = '#FEF08A';
      drawRoundedRectPath(ctx, x, y, w, h - lip, radius);
      ctx.fill();
    }

    ctx.restore();
  }

  private resolveLocationPoint(
    world: FruitSortWorld,
    loc: FruitSortLocation,
    forDestination: boolean
  ): { x: number; y: number } {
    if (loc.kind === 'buffer') {
      return computeBufferSlotCenter(loc.index, world.buffers.length);
    }
    const col = world.columns[loc.index];
    const idx = forDestination
      ? Math.min(FRUIT_SORT_COL_CAPACITY - 1, col.length)
      : Math.max(0, col.length - 1);
    return computeColumnSlotCenter(loc.index, idx);
  }

  private drawHintOverlay(ctx: CanvasRenderingContext2D, world: FruitSortWorld): void {
    const hint = world.hint;
    if (!hint) return;
    const fromPt = this.resolveLocationPoint(world, hint.from, false);
    const toPt = this.resolveLocationPoint(world, hint.to, true);
    const pulse = 0.55 + 0.45 * Math.sin(this.animTime * 7);

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);

    const midX = (fromPt.x + toPt.x) / 2;
    const midY = Math.min(fromPt.y, toPt.y) - 34;

    ctx.beginPath();
    ctx.moveTo(fromPt.x, fromPt.y);
    ctx.quadraticCurveTo(midX, midY, toPt.x, toPt.y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#2563EB';
    ctx.beginPath();
    ctx.arc(toPt.x, toPt.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
