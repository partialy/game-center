import type { GameOrientation } from '../games/contracts';

export type NavigationViewId = 'lobby' | 'setup' | 'settings' | 'battle' | 'results';

/**
 * 依据当前导航层级与选中游戏的方向属性，解析当前屏幕应采用的逻辑方向：
 * - 第一层「主大厅」固定为横屏画廊（landscape）
 * - 第二层「某游戏大厅」、第三层「游玩界面」、结算与设置随当前游戏方向自动切换：
 *   - 横屏游戏（坦克大战、火柴人）-> landscape
 *   - 竖屏游戏（咩了个咩、水果排对）-> portrait（移动端自动恢复自然竖屏）
 */
export function resolvePreferredOrientation(
  view: NavigationViewId,
  gameOrientation: GameOrientation = 'landscape'
): GameOrientation {
  if (view === 'lobby') {
    return 'landscape';
  }
  return gameOrientation;
}

export interface ViewportRotationInputs {
  isMobileOrTablet: boolean;
  preferredOrientation: GameOrientation;
  physicalWidth: number;
  physicalHeight: number;
}

/**
 * 判定是否需要对移动端物理视口施加 CSS 90° 横屏旋转：
 * 仅当设备为移动端触控屏、当前界面期望横屏且物理握持为竖屏时启用。
 * 进入竖屏游戏（portrait）后自动关闭旋转，回到自然竖屏体验。
 */
export function shouldRotateViewport(inputs: ViewportRotationInputs): boolean {
  return (
    inputs.isMobileOrTablet &&
    inputs.preferredOrientation === 'landscape' &&
    inputs.physicalHeight > inputs.physicalWidth
  );
}

export interface FanArcSlotPosition {
  id: string;
  cx: number;
  cy: number;
  size: number;
  angleDeg: number;
}

export interface FanArcClusterLayout {
  padWidth: number;
  padHeight: number;
  primary: {
    cx: number;
    cy: number;
    size: number;
  };
  skills: FanArcSlotPosition[];
}

/**
 * 计算王者荣耀风格右下角扇形技能轮盘坐标：
 * - 主攻击锚点位于右下拇指自然落点
 * - 辅助技能沿圆弧均匀排布，确保任意两键边沿间距 >= 12px 且触摸直径 >= 48px
 */
export function computeFanArcCluster(
  skillIds: readonly string[],
  compact: boolean
): FanArcClusterLayout {
  const primarySize = compact ? 68 : 78;
  const skillSize = compact ? 48 : 52;
  const arcRadius = compact ? 102 : 114;
  const edgePad = 6;

  const padWidth = Math.ceil(arcRadius + primarySize / 2 + skillSize / 2 + edgePad * 2);
  const padHeight = Math.ceil(arcRadius + primarySize / 2 + skillSize / 2 + edgePad * 2);

  const anchorX = padWidth - primarySize / 2 - edgePad;
  const anchorY = padHeight - primarySize / 2 - edgePad;

  const startDeg = 186;
  const endDeg = 78;
  const count = skillIds.length;

  const skills: FanArcSlotPosition[] = skillIds.map((id, idx) => {
    const t = count <= 1 ? 0.5 : idx / (count - 1);
    const angleDeg = startDeg + (endDeg - startDeg) * t;
    const rad = (angleDeg * Math.PI) / 180;
    const cx = anchorX + Math.cos(rad) * arcRadius;
    const cy = anchorY - Math.sin(rad) * arcRadius;
    return {
      id,
      cx: Math.round(cx * 10) / 10,
      cy: Math.round(cy * 10) / 10,
      size: skillSize,
      angleDeg,
    };
  });

  return {
    padWidth,
    padHeight,
    primary: {
      cx: anchorX,
      cy: anchorY,
      size: primarySize,
    },
    skills,
  };
}
