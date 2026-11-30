import {
  SHEEP_FACE_H,
  SHEEP_LAYOUT,
  SHEEP_LOGICAL_W,
  SHEEP_STACK_INSET_X,
  SHEEP_TILE_H,
  SHEEP_TILE_W,
} from '../levels/levelGenerator';
import {
  TRAY_CAPACITY,
  TRAY_INNER_PAD_X,
  TRAY_SLOT_GAP,
} from '../simulation/engine';
import type { SheepMatchLevel } from '../types';

export const TRAY_INNER_W =
  TRAY_CAPACITY * SHEEP_TILE_W + (TRAY_CAPACITY - 1) * TRAY_SLOT_GAP + TRAY_INNER_PAD_X;
export const TRAY_INNER_H = SHEEP_TILE_H + 16;
export const TRAY_OUTER_W = TRAY_INNER_W + 22;
export const TRAY_OUTER_H = TRAY_INNER_H + 26;

export interface BoardTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  trayScale: number;
  trayOffsetX: number;
  trayOffsetY: number;
  isPortraitMobile: boolean;
  cssWidth: number;
  cssHeight: number;
}

export function computeBoardTransform(
  cssWidth: number,
  cssHeight: number,
  level: SheepMatchLevel = 2
): BoardTransform {
  const safeW = Math.max(120, cssWidth);
  const safeH = Math.max(160, cssHeight);
  const isPortraitMobile = safeH / safeW >= 1.18;

  if (isPortraitMobile) {
    // 手机竖屏：底部 7 格木槽贴底撑满屏宽，上方棋盘区独立放大铺满剩余空间
    const trayPadX = 5;
    const trayBottomPad = Math.max(6, Math.min(14, safeH * 0.015));
    const availTrayW = Math.max(120, safeW - trayPadX * 2);
    const trayScale = Math.min(availTrayW / TRAY_OUTER_W, (safeH * 0.165) / TRAY_OUTER_H);
    const trayOffsetX = safeW / 2 - SHEEP_LAYOUT.boardCenterX * trayScale;
    const trayBottomLogicalY = SHEEP_LAYOUT.trayY + TRAY_INNER_H / 2 + 10;
    const trayOffsetY = safeH - trayBottomPad - trayBottomLogicalY * trayScale;

    const trayRimTopLogicalY = SHEEP_LAYOUT.trayY - TRAY_INNER_H / 2 - 7;
    const trayTopCssY = trayOffsetY + trayRimTopLogicalY * trayScale;

    const playMinX =
      level === 1
        ? SHEEP_LAYOUT.boardCenterX - 1.56 * SHEEP_TILE_W - SHEEP_TILE_W / 2 - 4
        : SHEEP_STACK_INSET_X - SHEEP_TILE_W / 2 - 3;
    const playMaxX =
      level === 1
        ? SHEEP_LAYOUT.boardCenterX + 1.56 * SHEEP_TILE_W + SHEEP_TILE_W / 2 + 4
        : SHEEP_LOGICAL_W - SHEEP_STACK_INSET_X + SHEEP_TILE_W / 2 + 3;
    const playMinY =
      level === 1
        ? SHEEP_LAYOUT.boardOriginY + 0.65 * SHEEP_FACE_H - SHEEP_TILE_H / 2 - 4
        : SHEEP_LAYOUT.boardOriginY - SHEEP_TILE_H / 2 - 4;
    const playMaxY = SHEEP_LAYOUT.holdingY + SHEEP_TILE_H / 2 + 9;

    const playW = playMaxX - playMinX;
    const playH = playMaxY - playMinY;
    const topPad = 8;
    const gapAboveTray = 8;
    const availBoardW = Math.max(120, safeW - (level === 1 ? 20 : 8));
    const availBoardH = Math.max(120, trayTopCssY - topPad - gapAboveTray);
    const maxScaleCap = level === 1 ? 1.2 : 1.35;
    const scale = Math.min(availBoardW / playW, availBoardH / playH, maxScaleCap);

    const offsetX = safeW / 2 - ((playMinX + playMaxX) / 2) * scale;
    const usedH = playH * scale;
    const spareH = Math.max(0, availBoardH - usedH);
    const topBias = level === 1 ? 0.72 : 0.36;
    const offsetY = topPad + spareH * topBias - playMinY * scale;

    return {
      scale,
      offsetX,
      offsetY,
      trayScale,
      trayOffsetX,
      trayOffsetY,
      isPortraitMobile: true,
      cssWidth,
      cssHeight,
    };
  }

  const contentMinX = SHEEP_LAYOUT.boardCenterX - TRAY_OUTER_W / 2 - 2;
  const contentMaxX = SHEEP_LAYOUT.boardCenterX + TRAY_OUTER_W / 2 + 2;
  const contentMinY = SHEEP_LAYOUT.boardOriginY - SHEEP_TILE_H / 2 - 4;
  const contentMaxY = SHEEP_LAYOUT.trayY + TRAY_INNER_H / 2 + 12;
  const contentW = contentMaxX - contentMinX;
  const contentH = contentMaxY - contentMinY;

  const padX = 12;
  const padY = 8;
  const availW = Math.max(120, cssWidth - padX * 2);
  const availH = Math.max(160, cssHeight - padY * 2);
  const scale = Math.min(availW / contentW, availH / contentH);
  const offsetX = cssWidth / 2 - SHEEP_LAYOUT.boardCenterX * scale;
  const offsetY = (cssHeight - contentH * scale) / 2 - contentMinY * scale;

  return {
    scale,
    offsetX,
    offsetY,
    trayScale: scale,
    trayOffsetX: offsetX,
    trayOffsetY: offsetY,
    isPortraitMobile: false,
    cssWidth,
    cssHeight,
  };
}

export function canvasCssPointToLogical(
  cssX: number,
  cssY: number,
  cssWidth: number,
  cssHeight: number,
  level: SheepMatchLevel = 2
): { x: number; y: number } {
  const tr = computeBoardTransform(cssWidth, cssHeight, level);
  return {
    x: (cssX - tr.offsetX) / tr.scale,
    y: (cssY - tr.offsetY) / tr.scale,
  };
}
