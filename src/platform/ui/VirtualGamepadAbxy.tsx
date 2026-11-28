import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUp,
  Bomb,
  Crosshair,
  Footprints,
  Hand,
  Repeat,
  Rocket,
  Sword,
} from 'lucide-react';
import { useMobileViewport } from '../mobile/MobileViewportContext';
import { computeFanArcCluster } from '../mobile/orientationLogic';

export type StickmanVirtualActionId = 'attack' | 'kick' | 'jump' | 'swap' | 'aimDown';

interface VirtualGamepadAbxyProps {
  /** 主操控玩家涂装色 */
  playerColorHex?: string;
  /** 当前手持武器类型（sword / pistol / shotgun / rocket / grenade / null） */
  weaponKind?: string | null;
  /** 当前手持武器简短标签（例如 长剑 / 手枪 / 火箭筒） */
  weaponLabel?: string;
  /** 当前武器剩余耐久或弹药 */
  weaponCount?: number;
  /** 附近可拾取/替换武器提示文案（非空时高亮换武键） */
  nearbyPickupLabel?: string | null;
  /** 控件整体透明度百分比（10 ~ 80） */
  opacityPercent: number;
  /** 左侧 360° 摇杆回调 */
  onMoveStickChange: (x: number, y: number, magnitude: number) => void;
  /** 右侧扇形技能轮盘动作按下/抬起回调 */
  onActionChange: (actionId: StickmanVirtualActionId, pressed: boolean) => void;
}

interface StickVisual {
  active: boolean;
  baseX: number;
  baseY: number;
  knobDx: number;
  knobDy: number;
  angleRad: number;
  magnitude: number;
}

const DEADZONE_RATIO = 0.16;
const SKILL_ARC_ORDER: readonly StickmanVirtualActionId[] = [
  'aimDown',
  'jump',
  'kick',
  'swap',
];

/**
 * 王者荣耀风格格斗虚拟操控层（星渊火柴人决斗）：
 * - 左半区：360° 浮动模拟摇杆（移动 + 8 向瞄准）
 * - 右下角：主攻/武器大圆键锚定拇指自然落点，环绕左上方呈 MOBA 扇形弧排布 4 枚 >=48px 技能键：
 *   下蹲（aimDown，长按躲拳/穿台） / 跳跃（jump） / 飞踢（kick） / 换武·血包（swap）
 * - 零 backdrop-blur（确保 Canvas2D 60fps 流畅渲染），支持手机多指与桌面鼠标点击预览
 */
export function VirtualGamepadAbxy({
  playerColorHex = '#F5A524',
  weaponKind = null,
  weaponLabel,
  weaponCount,
  nearbyPickupLabel = null,
  opacityPercent,
  onMoveStickChange,
  onActionChange,
}: VirtualGamepadAbxyProps) {
  const { isPortraitRotated, physicalWidth, logicalHeight, toLogicalPoint } =
    useMobileViewport();

  const isCompact = logicalHeight > 0 && logicalHeight < 420;
  const outerRadius = isCompact ? 48 : 58;
  const knobRadius = isCompact ? 19 : 23;
  const maxTravel = outerRadius - knobRadius * 0.35;

  const arcLayout = useMemo(
    () => computeFanArcCluster(SKILL_ARC_ORDER, isCompact),
    [isCompact]
  );

  const zoneRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const stickCenterRef = useRef<{ x: number; y: number }>({ x: 86, y: 120 });
  const btnPointersRef = useRef<Record<StickmanVirtualActionId, number | null>>({
    attack: null,
    kick: null,
    jump: null,
    swap: null,
    aimDown: null,
  });

  const [stickVisual, setStickVisual] = useState<StickVisual>({
    active: false,
    baseX: 0,
    baseY: 0,
    knobDx: 0,
    knobDy: 0,
    angleRad: 0,
    magnitude: 0,
  });
  const [pressedMap, setPressedMap] = useState<Record<StickmanVirtualActionId, boolean>>({
    attack: false,
    kick: false,
    jump: false,
    swap: false,
    aimDown: false,
  });

  const onMoveRef = useRef(onMoveStickChange);
  onMoveRef.current = onMoveStickChange;
  const onActionRef = useRef(onActionChange);
  onActionRef.current = onActionChange;

  useEffect(() => {
    return () => {
      onMoveRef.current(0, 0, 0);
      onActionRef.current('attack', false);
      onActionRef.current('kick', false);
      onActionRef.current('jump', false);
      onActionRef.current('swap', false);
      onActionRef.current('aimDown', false);
    };
  }, []);

  const toLogicalElementBox = (
    el: HTMLDivElement | null
  ): { left: number; top: number; width: number; height: number } => {
    if (!el) return { left: 0, top: 0, width: 640, height: 360 };
    const rect = el.getBoundingClientRect();
    if (!isPortraitRotated) {
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }
    return {
      left: rect.top,
      top: physicalWidth - rect.right,
      width: rect.height,
      height: rect.width,
    };
  };

  const resetStick = () => {
    stickPointerIdRef.current = null;
    setStickVisual((prev) => ({
      ...prev,
      active: false,
      knobDx: 0,
      knobDy: 0,
      magnitude: 0,
    }));
    onMoveRef.current(0, 0, 0);
  };

  const updateStickFromPoint = (localX: number, localY: number) => {
    const cx = stickCenterRef.current.x;
    const cy = stickCenterRef.current.y;
    const dx = localX - cx;
    const dy = localY - cy;
    const dist = Math.hypot(dx, dy);

    const clampedDist = Math.min(dist, maxTravel);
    const scale = dist > 1e-6 ? clampedDist / dist : 0;
    const knobDx = dx * scale;
    const knobDy = dy * scale;

    const rawRatio = Math.min(1, dist / maxTravel);
    if (rawRatio <= DEADZONE_RATIO || dist <= 1e-6) {
      setStickVisual({
        active: true,
        baseX: cx,
        baseY: cy,
        knobDx,
        knobDy,
        angleRad: 0,
        magnitude: 0,
      });
      onMoveRef.current(0, 0, 0);
      return;
    }

    const effectiveMag = (rawRatio - DEADZONE_RATIO) / (1 - DEADZONE_RATIO);
    setStickVisual({
      active: true,
      baseX: cx,
      baseY: cy,
      knobDx,
      knobDy,
      angleRad: Math.atan2(dy, dx),
      magnitude: effectiveMag,
    });
    onMoveRef.current(dx / dist, dy / dist, effectiveMag);
  };

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
    stickPointerIdRef.current = e.pointerId;

    const pt = toLogicalPoint(e.clientX, e.clientY);
    const box = toLogicalElementBox(zoneRef.current);
    const pad = outerRadius + 8;
    const cx = Math.max(pad, Math.min(box.width - pad, pt.x - box.left));
    const cy = Math.max(pad, Math.min(box.height - pad, pt.y - box.top));
    stickCenterRef.current = { x: cx, y: cy };
    setStickVisual({
      active: true,
      baseX: cx,
      baseY: cy,
      knobDx: 0,
      knobDy: 0,
      angleRad: 0,
      magnitude: 0,
    });
    onMoveRef.current(0, 0, 0);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerIdRef.current) return;
    e.preventDefault();
    const pt = toLogicalPoint(e.clientX, e.clientY);
    const box = toLogicalElementBox(zoneRef.current);
    updateStickFromPoint(pt.x - box.left, pt.y - box.top);
  };

  const handleStickPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerIdRef.current) return;
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    resetStick();
  };

  const bindActionButton = (actionId: StickmanVirtualActionId) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (btnPointersRef.current[actionId] !== null) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      btnPointersRef.current[actionId] = e.pointerId;
      setPressedMap((prev) => ({ ...prev, [actionId]: true }));
      onActionRef.current(actionId, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerId !== btnPointersRef.current[actionId]) return;
      e.preventDefault();
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      btnPointersRef.current[actionId] = null;
      setPressedMap((prev) => ({ ...prev, [actionId]: false }));
      onActionRef.current(actionId, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerId !== btnPointersRef.current[actionId]) return;
      e.preventDefault();
      btnPointersRef.current[actionId] = null;
      setPressedMap((prev) => ({ ...prev, [actionId]: false }));
      onActionRef.current(actionId, false);
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerId !== btnPointersRef.current[actionId]) return;
      btnPointersRef.current[actionId] = null;
      setPressedMap((prev) => ({ ...prev, [actionId]: false }));
      onActionRef.current(actionId, false);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const baseOpacity = Math.max(0.22, Math.min(0.92, opacityPercent / 100));

  const attackLabel =
    weaponKind === 'sword'
      ? '挥剑'
      : weaponKind === 'pistol'
      ? '开枪'
      : weaponKind === 'shotgun'
      ? '散射'
      : weaponKind === 'rocket'
      ? '发射'
      : weaponKind === 'grenade'
      ? '投雷'
      : '普攻';

  const AttackIcon =
    weaponKind === 'sword'
      ? Sword
      : weaponKind === 'pistol' || weaponKind === 'shotgun'
      ? Crosshair
      : weaponKind === 'rocket'
      ? Rocket
      : weaponKind === 'grenade'
      ? Bomb
      : Hand;

  const skillMeta: Record<
    Exclude<StickmanVirtualActionId, 'attack'>,
    {
      label: string;
      ringColor: string;
      iconColor: string;
      icon: React.ReactNode;
      highlight?: boolean;
    }
  > = {
    aimDown: {
      label: '下蹲',
      ringColor: '#94A3B8',
      iconColor: '#E2E8F0',
      icon: <ArrowDownToLine className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />,
    },
    jump: {
      label: '跳跃',
      ringColor: '#38BDF8',
      iconColor: '#7DD3FC',
      icon: <ArrowUp className="w-4 h-4" strokeWidth={2.6} aria-hidden="true" />,
    },
    kick: {
      label: '飞踢',
      ringColor: '#F59E0B',
      iconColor: '#FCD34D',
      icon: <Footprints className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />,
    },
    swap: {
      label: nearbyPickupLabel?.startsWith('使用') ? '血包' : '换武',
      ringColor: nearbyPickupLabel ? '#10B981' : '#64748B',
      iconColor: nearbyPickupLabel ? '#6EE7B7' : '#CBD5E1',
      icon: <Repeat className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />,
      highlight: Boolean(nearbyPickupLabel),
    },
  };

  const attackActive = pressedMap.attack;

  return (
    <div
      data-testid="virtual-gamepad-abxy"
      className="pointer-events-none absolute inset-0 z-30 touch-game-surface select-none"
    >
      {/* 左半区：360° 浮动摇杆热区 */}
      <div
        ref={zoneRef}
        data-testid="abxy-joystick-zone"
        onPointerDown={handleStickPointerDown}
        onPointerMove={handleStickPointerMove}
        onPointerUp={handleStickPointerUp}
        onPointerCancel={handleStickPointerUp}
        onLostPointerCapture={handleStickPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        className="pointer-events-auto absolute left-0 top-12 bottom-0 w-[44%] touch-game-surface"
      >
        {!stickVisual.active && (
          <div
            style={{
              width: outerRadius * 2,
              height: outerRadius * 2,
              left: isCompact ? 20 : 30,
              bottom: isCompact ? 22 : 28,
              opacity: baseOpacity,
              backgroundColor: 'rgba(11, 13, 18, 0.56)',
            }}
            className="pointer-events-none absolute rounded-full border-2 border-white/25 flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          >
            <div className="absolute inset-2.5 rounded-full border border-white/12" />
            <div
              style={{
                width: knobRadius * 1.75,
                height: knobRadius * 1.75,
                backgroundColor: 'rgba(28, 34, 48, 0.88)',
              }}
              className="rounded-full border-2 border-white/40 flex items-center justify-center"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white/75" />
            </div>
          </div>
        )}

        {stickVisual.active && (
          <div
            style={{
              width: outerRadius * 2,
              height: outerRadius * 2,
              left: stickVisual.baseX - outerRadius,
              top: stickVisual.baseY - outerRadius,
              opacity: Math.min(0.95, baseOpacity + 0.18),
              backgroundColor: 'rgba(11, 13, 18, 0.68)',
            }}
            className="pointer-events-none absolute rounded-full border-2 border-white/40 shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
          >
            <div
              style={{
                width: maxTravel * DEADZONE_RATIO * 2,
                height: maxTravel * DEADZONE_RATIO * 2,
              }}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/18"
            />
            {stickVisual.magnitude > 0 && (
              <div
                style={{
                  transform: `translate(-50%, -50%) rotate(${stickVisual.angleRad}rad)`,
                }}
                className="absolute left-1/2 top-1/2 w-full h-full pointer-events-none"
              >
                <div
                  style={{ backgroundColor: '#38BDF8' }}
                  className="absolute right-[-4px] top-1/2 -translate-y-1/2 w-3 h-3 rotate-45 rounded-[2px] border border-[#0B0D12]"
                />
              </div>
            )}
            <div
              style={{
                width: knobRadius * 2,
                height: knobRadius * 2,
                transform: `translate(${outerRadius - knobRadius + stickVisual.knobDx}px, ${
                  outerRadius - knobRadius + stickVisual.knobDy
                }px)`,
                backgroundColor: stickVisual.magnitude > 0 ? playerColorHex : '#1E2433',
              }}
              className="absolute left-0 top-0 rounded-full border-2 border-white/80 shadow-lg flex items-center justify-center"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white/90" />
            </div>
          </div>
        )}
      </div>

      {/* 右下区：王者荣耀风格 4+1 扇形技能轮盘 */}
      <div
        style={{
          width: arcLayout.padWidth,
          height: arcLayout.padHeight,
          right: isCompact ? 14 : 24,
          bottom: isCompact ? 14 : 22,
        }}
        className="pointer-events-none absolute"
      >
        {/* 附近可拾取/替换武器提示 */}
        {nearbyPickupLabel && (
          <div className="pointer-events-none absolute -top-7 right-0 px-2.5 py-1 rounded-lg bg-[#065F46] border border-[#34D399]/60 text-white text-[11px] font-bold shadow-lg whitespace-nowrap">
            点击换武：{nearbyPickupLabel}
          </div>
        )}

        {/* 4 枚外弧技能键（下蹲 / 跳跃 / 飞踢 / 换武） */}
        {arcLayout.skills.map((slot) => {
          const actionId = slot.id as Exclude<StickmanVirtualActionId, 'attack'>;
          const meta = skillMeta[actionId];
          const active = pressedMap[actionId];

          return (
            <button
              key={actionId}
              type="button"
              data-testid={`abxy-btn-${actionId}`}
              aria-label={meta.label}
              {...bindActionButton(actionId)}
              style={{
                width: slot.size,
                height: slot.size,
                left: slot.cx - slot.size / 2,
                top: slot.cy - slot.size / 2,
                opacity: active
                  ? Math.min(0.98, baseOpacity + 0.25)
                  : Math.min(0.9, baseOpacity + 0.1),
                backgroundColor: active
                  ? meta.ringColor
                  : meta.highlight
                  ? 'rgba(6, 78, 59, 0.88)'
                  : 'rgba(17, 22, 33, 0.84)',
                boxShadow: active
                  ? `0 0 0 2.5px #FFFFFF, 0 8px 20px rgba(0,0,0,0.55)`
                  : `0 0 0 2px ${meta.ringColor}, 0 8px 20px rgba(0,0,0,0.48)`,
              }}
              className={`pointer-events-auto absolute rounded-full text-white flex flex-col items-center justify-center gap-0.5 touch-game-surface transition-transform duration-75 cursor-pointer ${
                active ? 'scale-92' : 'scale-100'
              }`}
            >
              <span style={{ color: active ? '#0B0D12' : meta.iconColor }}>{meta.icon}</span>
              <span
                className={`text-[10px] font-extrabold leading-none tracking-tight ${
                  active ? 'text-[#0B0D12]' : 'text-[#F3F5F8]'
                }`}
              >
                {meta.label}
              </span>
            </button>
          );
        })}

        {/* 右下大号主攻击/武器锚点键 */}
        <button
          type="button"
          data-testid="abxy-btn-attack"
          aria-label={`${attackLabel}${weaponLabel ? `（${weaponLabel}）` : ''}`}
          {...bindActionButton('attack')}
          style={{
            width: arcLayout.primary.size,
            height: arcLayout.primary.size,
            left: arcLayout.primary.cx - arcLayout.primary.size / 2,
            top: arcLayout.primary.cy - arcLayout.primary.size / 2,
            opacity: attackActive
              ? Math.min(0.98, baseOpacity + 0.26)
              : Math.min(0.94, baseOpacity + 0.14),
            backgroundColor: attackActive ? '#F5A524' : 'rgba(20, 24, 34, 0.88)',
            boxShadow: attackActive
              ? `0 0 0 3px #FFFFFF, 0 10px 26px rgba(245,165,36,0.45)`
              : `0 0 0 2.5px ${playerColorHex}, 0 12px 28px rgba(0,0,0,0.58)`,
          }}
          className={`pointer-events-auto absolute rounded-full text-white flex flex-col items-center justify-center gap-0.5 touch-game-surface transition-transform duration-75 cursor-pointer ${
            attackActive ? 'scale-92' : 'scale-100'
          }`}
        >
          <span className="pointer-events-none absolute inset-1.5 rounded-full border border-white/18" />

          {weaponKind && weaponCount !== undefined && (
            <span className="absolute -top-1.5 -right-1 min-w-[22px] h-5 px-1.5 rounded-full bg-[#F5A524] border border-[#0B0D12] text-[10px] font-mono-num font-extrabold text-[#0B0D12] flex items-center justify-center shadow-sm">
              {weaponCount}
            </span>
          )}

          <AttackIcon
            className="w-6 h-6"
            style={{ color: attackActive ? '#0B0D12' : '#F5A524' }}
            strokeWidth={2.4}
            aria-hidden="true"
          />
          <span
            className={`text-[11px] font-extrabold leading-none tracking-wide ${
              attackActive ? 'text-[#0B0D12]' : 'text-white'
            }`}
          >
            {attackLabel}
          </span>
        </button>
      </div>
    </div>
  );
}
