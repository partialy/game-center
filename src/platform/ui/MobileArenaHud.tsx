import {
  Check,
  Copy,
  Eye,
  Gamepad2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BOSS_TIER_THEME,
  type BotRuntimeStatus,
  type HudState,
  type MatchLaunchSnapshot,
  type PlayerConfig,
  type PlayerHudEntry,
  type PlayerSlotId,
} from '../games/contracts';
import { buildCompactMatchKeyHint } from '../input/keyboardVisualizer';
import { ITEM_ACCENT_COLORS, TankItemIcon } from '../../games/tank-battle/ui/itemIcons';
import type { ItemKind } from '../../games/tank-battle/types';

interface MobileArenaHudProps {
  hud: HudState | null;
  snapshot: MatchLaunchSnapshot<unknown>;
  botStatuses: Record<PlayerSlotId, BotRuntimeStatus>;
  isMultiSeatArena: boolean;
  isAiSpectate: boolean;
  isDesktop: boolean;
  showVirtualToggle: boolean;
  virtualPreviewActive: boolean;
  controlMode?: unknown;
  isTrainingMode?: boolean;
  paused: boolean;
  muted: boolean;
  copiedCode: boolean;
  isFullscreen: boolean;
  canRequestFullscreen: boolean;
  editingLayout: boolean;
  onToggleVirtualPreview?: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onTogglePause: () => void;
  onCopyMapCode: () => void;
}

function formatHudClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * 全屏对战电竞悬浮 HUD（横屏动作对战统一采用，移动端与桌面端共用）：
 * - 100% 保留中央 >=85% 无遮挡画布视野，零 backdrop-blur
 * - 顶部正中：暗色半透明紧凑记分牌 + 倒计时 + 桌面一键触屏预览 / 静音 / 全屏 / 暂停
 * - 左上与右上边缘：血条或弹夹、武器与道具状态（桌面端附带极简键位提示）
 * - 3～8 席乱斗：紧凑席位条贴左右边缘排列
 */
export function MobileArenaHud({
  hud,
  snapshot,
  botStatuses,
  isMultiSeatArena,
  isAiSpectate,
  isDesktop,
  showVirtualToggle,
  virtualPreviewActive,
  controlMode,
  isTrainingMode = false,
  paused,
  muted,
  copiedCode,
  isFullscreen,
  canRequestFullscreen,
  editingLayout,
  onToggleVirtualPreview,
  onToggleMute,
  onToggleFullscreen,
  onTogglePause,
  onCopyMapCode,
}: MobileArenaHudProps) {
  const players = hud?.players ?? [];
  const p1 = players[0];
  const p2 = players[1];
  const p1Config = snapshot.players[0];
  const p2Config = snapshot.players[1];

  const halfCount = Math.ceil(players.length / 2);
  const leftBrawlPlayers = isMultiSeatArena ? players.slice(0, halfCount) : [];
  const rightBrawlPlayers = isMultiSeatArena ? players.slice(halfCount) : [];

  const clockValue =
    hud?.roundTimeRemainingSeconds !== null && hud?.roundTimeRemainingSeconds !== undefined
      ? formatHudClock(hud.roundTimeRemainingSeconds)
      : formatHudClock(hud?.battleElapsedSeconds ?? 0);
  const clockUrgent =
    hud?.roundTimeRemainingSeconds !== null &&
    hud?.roundTimeRemainingSeconds !== undefined &&
    hud.roundTimeRemainingSeconds <= 10;

  return (
    <div
      data-testid="mobile-arena-hud"
      className={`pointer-events-none absolute inset-0 z-20 select-none ${
        editingLayout ? 'opacity-30' : ''
      }`}
    >
      {/* 顶部居中电竞记分与快捷工具条 */}
      <div
        style={{ backgroundColor: 'rgba(11, 13, 18, 0.84)' }}
        className="pointer-events-auto absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 rounded-xl border border-white/14 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
      >
        {!isMultiSeatArena && p1 && (
          <MiniScoreCell
            player={p1}
            config={p1Config}
            align="left"
            isTrainingMode={isTrainingMode}
          />
        )}

        {isMultiSeatArena && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[#38BDF8] text-[11px] font-bold whitespace-nowrap">
            <Eye className="w-3 h-3" aria-hidden="true" />
            {snapshot.players.length}席
          </span>
        )}

        {!isMultiSeatArena && isAiSpectate && (
          <span
            data-testid="ai-spectate-badge"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/10 text-[#7DD3FC] text-[10px] font-bold whitespace-nowrap"
          >
            <Eye className="w-3 h-3" aria-hidden="true" />
            观战
          </span>
        )}

        <div className="flex items-center gap-1.5 px-1.5 border-x border-white/12">
          <span className="text-[10px] font-bold text-[#94A0B8] whitespace-nowrap hidden sm:inline">
            {isTrainingMode ? '道场' : `R${hud?.roundNumber ?? 1}/${hud?.targetScore ?? 5}`}
          </span>
          <span
            className={`font-mono-num text-xs sm:text-sm font-extrabold ${
              clockUrgent ? 'text-[#F87171]' : 'text-[#F3F5F8]'
            }`}
          >
            {clockValue}
          </span>
        </div>

        {/* 桌面端一键切换手游触屏按键预览 */}
        {showVirtualToggle && onToggleVirtualPreview && (
          <button
            type="button"
            tabIndex={-1}
            data-testid="toggle-virtual-gamepad-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleVirtualPreview();
            }}
            aria-label={virtualPreviewActive ? '关闭触屏按键预览' : '开启触屏按键预览'}
            title={virtualPreviewActive ? '关闭触屏按键预览' : '预览手游触屏按键'}
            className={`h-7 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              virtualPreviewActive
                ? 'bg-[#F5A524] border-[#F5A524] text-[#0B0D12]'
                : 'bg-white/8 hover:bg-white/15 border-white/14 text-[#E2E8F0]'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline whitespace-nowrap">
              {virtualPreviewActive ? '触屏开' : '触屏按键'}
            </span>
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? '开启音效' : '静音'}
          className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 border border-white/14 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
        >
          {muted ? (
            <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {canRequestFullscreen && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleFullscreen();
            }}
            aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
            className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 border border-white/14 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          data-testid="hud-pause-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            onTogglePause();
          }}
          aria-label={paused ? '继续对战' : '暂停对战'}
          className="w-7 h-7 rounded-lg bg-[#F5A524] hover:bg-[#FFB63D] flex items-center justify-center text-[#0B0D12] cursor-pointer"
        >
          {paused ? (
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          ) : (
            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {!isMultiSeatArena && p2 && (
          <MiniScoreCell
            player={p2}
            config={p2Config}
            align="right"
            isTrainingMode={isTrainingMode}
            isTrainingDummy={isTrainingMode}
          />
        )}
      </div>

      {/* 2 人对战：左上与右上边缘状态条（弹夹/血量/武器/道具 + 桌面键盘简注） */}
      {!isMultiSeatArena && p1 && (
        <div className="absolute top-2 left-2 max-w-[200px]">
          <EdgeStatusCluster
            player={p1}
            config={p1Config}
            align="left"
            showKeyHint={isDesktop && !virtualPreviewActive}
            controlMode={controlMode}
          />
        </div>
      )}
      {!isMultiSeatArena && p2 && (
        <div className="absolute top-2 right-2 max-w-[200px]">
          <EdgeStatusCluster
            player={p2}
            config={p2Config}
            align="right"
            showKeyHint={isDesktop && !virtualPreviewActive && !isTrainingMode}
            controlMode={controlMode}
          />
        </div>
      )}

      {/* 3～8 席乱斗：分列左右边缘，留出 >=85% 中央战场 */}
      {isMultiSeatArena && (
        <>
          <div className="absolute top-2 left-2 flex flex-col gap-1 w-[124px]">
            {leftBrawlPlayers.map((entry) => (
              <EdgeBrawlTile
                key={entry.slotId}
                entry={entry}
                config={snapshot.players.find((c) => c.slotId === entry.slotId)}
                runtime={botStatuses[entry.slotId]}
                align="left"
              />
            ))}
          </div>
          <div className="absolute top-2 right-2 flex flex-col gap-1 w-[124px]">
            {rightBrawlPlayers.map((entry) => (
              <EdgeBrawlTile
                key={entry.slotId}
                entry={entry}
                config={snapshot.players.find((c) => c.slotId === entry.slotId)}
                runtime={botStatuses[entry.slotId]}
                align="right"
              />
            ))}
          </div>
        </>
      )}

      {/* 底部极简信息条（无虚拟按键遮挡时停靠底部正中，有虚拟按键时避开左右拇指区居中） */}
      <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-2">
        <div
          style={{ backgroundColor: 'rgba(11, 13, 18, 0.72)' }}
          className="px-2.5 py-0.5 rounded-md border border-white/10 text-[10px] font-semibold text-[#CBD5E1] whitespace-nowrap"
        >
          {isTrainingMode ? (
            '练习道场'
          ) : (
            <>
              第 <span className="font-mono-num text-white">{hud?.roundNumber ?? 1}</span> 回合 ·
              先得 <span className="font-mono-num text-[#F5A524]">{hud?.targetScore ?? 5}</span> 分
            </>
          )}
        </div>

        {hud?.mapCode && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCopyMapCode();
            }}
            title="点击复制地图编号"
            style={{ backgroundColor: 'rgba(11, 13, 18, 0.72)' }}
            className="pointer-events-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/10 hover:border-white/25 text-[10px] font-mono-num text-[#94A0B8] hover:text-white cursor-pointer"
          >
            <span className="truncate max-w-[110px]">{hud.mapCode}</span>
            {copiedCode ? (
              <Check className="w-2.5 h-2.5 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function MiniScoreCell({
  player,
  config,
  align,
  isTrainingMode = false,
  isTrainingDummy = false,
}: {
  player: PlayerHudEntry;
  config?: PlayerConfig;
  align: 'left' | 'right';
  isTrainingMode?: boolean;
  isTrainingDummy?: boolean;
}) {
  const isBoss =
    config?.controller === 'ai' &&
    config?.aiSource !== 'custom' &&
    config?.aiModelId === 'hellbringer';
  const isRight = align === 'right';

  return (
    <div
      style={
        isBoss
          ? {
              backgroundColor: BOSS_TIER_THEME.bgHex,
              borderColor: BOSS_TIER_THEME.borderHex,
              color: BOSS_TIER_THEME.textHex,
            }
          : undefined
      }
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
        isBoss ? '' : 'bg-white/6 border-white/12 text-[#F3F5F8]'
      } ${isRight ? 'flex-row-reverse' : 'flex-row'} ${player.alive ? '' : 'opacity-50'}`}
    >
      <span
        className="w-2.5 h-2.5 rounded-[3px] shrink-0"
        style={{ backgroundColor: player.alive ? player.colorHex : '#64748B' }}
      />
      <span className="max-w-[60px] truncate text-[11px]">{player.displayName}</span>
      <span className="font-mono-num text-sm font-extrabold leading-none">
        {isTrainingDummy ? '∞' : isTrainingMode ? '练' : player.score}
      </span>
    </div>
  );
}

function EdgeStatusCluster({
  player,
  config,
  align,
  showKeyHint,
  controlMode,
}: {
  player: PlayerHudEntry;
  config?: PlayerConfig;
  align: 'left' | 'right';
  showKeyHint: boolean;
  controlMode?: unknown;
}) {
  const isRight = align === 'right';
  const isHpGame = player.maxHp !== undefined;
  const pct = isHpGame
    ? Math.round(((player.hp ?? 0) / Math.max(1, player.maxHp ?? 100)) * 100)
    : Math.round((player.ammo / Math.max(1, player.maxAmmo)) * 100);
  const hpColor = pct > 55 ? '#22C55E' : pct > 28 ? '#F59E0B' : '#EF4444';
  const keyHint =
    showKeyHint && config && config.controller !== 'ai'
      ? buildCompactMatchKeyHint(config, controlMode)
      : null;

  return (
    <div
      style={{ backgroundColor: 'rgba(11, 13, 18, 0.78)' }}
      className={`flex flex-col gap-1 px-2 py-1.5 rounded-lg border border-white/12 ${
        isRight ? 'items-end text-right' : 'items-start text-left'
      } ${player.alive ? '' : 'opacity-55'}`}
    >
      <div
        className={`flex items-center gap-1.5 text-[10px] font-bold text-[#E2E8F0] ${
          isRight ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <span className="truncate max-w-[76px]">{player.displayName}</span>
        <span className="font-mono-num text-[#94A0B8]">
          {isHpGame ? `${player.hp ?? 0}/${player.maxHp}` : `${player.ammo}/${player.maxAmmo}`}
        </span>
      </div>

      {/* 血量或弹夹条 */}
      <div className="relative w-24 h-1.5 rounded-full bg-white/12 overflow-hidden">
        <div
          className="h-full transition-[width] duration-75"
          style={{
            width: `${pct}%`,
            backgroundColor: !player.alive ? '#64748B' : isHpGame ? hpColor : player.colorHex,
          }}
        />
        {!isHpGame && player.reloadProgress > 0 && player.ammo < player.maxAmmo && (
          <div
            className="absolute inset-y-0 left-0 opacity-45"
            style={{
              width: `${Math.min(
                100,
                pct + Math.round((player.reloadProgress * 100) / Math.max(1, player.maxAmmo))
              )}%`,
              backgroundColor: player.colorHex,
            }}
          />
        )}
      </div>

      {/* 火柴人手持武器 */}
      {isHpGame && player.weaponKind && player.weaponLabel && (
        <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#F3F5F8] leading-none whitespace-nowrap">
          <span>{player.weaponLabel}</span>
          {player.weaponCount !== undefined && (
            <span className="font-mono-num text-[#F5A524]">{player.weaponCount}</span>
          )}
        </div>
      )}

      {/* 坦克激活道具 */}
      {!isHpGame && player.statusItems.length > 0 && (
        <div className={`flex flex-wrap gap-1 ${isRight ? 'justify-end' : 'justify-start'}`}>
          {player.statusItems.map((item) => {
            const accent =
              ITEM_ACCENT_COLORS[(item.iconKey as ItemKind) ?? 'shield'] ??
              ITEM_ACCENT_COLORS.shield;
            return (
              <div
                key={item.id}
                style={{
                  backgroundColor: accent.bg,
                  borderColor: accent.border,
                  color: accent.fg,
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold leading-none whitespace-nowrap"
              >
                {item.iconKey && <TankItemIcon kind={item.iconKey} className="w-3 h-3 shrink-0" />}
                <span>{item.label}</span>
                <span className="font-mono-num">{item.valueText}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* 桌面端极简键盘提示（关闭触屏预览时显示） */}
      {keyHint && (
        <div className="text-[9px] font-mono-num text-[#8B97AD] whitespace-nowrap">
          {keyHint.isFighter
            ? `${keyHint.upKey}${keyHint.leftKey}${keyHint.downKey}${keyHint.rightKey} · ${keyHint.fireKey}/${keyHint.kickKey}/${keyHint.jumpKey}/${keyHint.swapKey}`
            : `${keyHint.upKey}${keyHint.leftKey}${keyHint.downKey}${keyHint.rightKey} · ${keyHint.fireKey}`}
        </div>
      )}
    </div>
  );
}

function EdgeBrawlTile({
  entry,
  config,
  runtime,
  align,
}: {
  entry: PlayerHudEntry;
  config?: PlayerConfig;
  runtime?: BotRuntimeStatus;
  align: 'left' | 'right';
}) {
  const isBoss =
    config?.controller === 'ai' &&
    config?.aiSource !== 'custom' &&
    config?.aiModelId === 'hellbringer';
  const hasFault =
    runtime && (runtime.state === 'timeout' || runtime.state === 'error');
  const isHpGame = entry.maxHp !== undefined;
  const barPct = isHpGame
    ? Math.round(((entry.hp ?? 0) / Math.max(1, entry.maxHp ?? 100)) * 100)
    : Math.round((entry.ammo / Math.max(1, entry.maxAmmo)) * 100);
  const hpColor = barPct > 55 ? '#22C55E' : barPct > 28 ? '#F59E0B' : '#EF4444';
  const firstItem = entry.statusItems[0];

  return (
    <div
      data-testid={`arena-hud-tile-${entry.slotId}`}
      style={
        isBoss && entry.alive
          ? {
              backgroundColor: BOSS_TIER_THEME.bgHex,
              borderColor: BOSS_TIER_THEME.borderHex,
              color: BOSS_TIER_THEME.textHex,
            }
          : { backgroundColor: 'rgba(11, 13, 18, 0.78)' }
      }
      className={`rounded-lg border px-2 py-1 flex flex-col gap-0.5 ${
        isBoss && entry.alive
          ? ''
          : entry.alive
          ? 'border-white/12 text-[#F3F5F8]'
          : 'border-white/8 opacity-45 text-[#94A0B8]'
      }`}
    >
      <div
        className={`flex items-center justify-between gap-1 text-[10px] font-bold ${
          align === 'right' ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <span className="flex items-center gap-1 min-w-0">
          <span
            className="w-2 h-2 rounded-[2px] shrink-0"
            style={{ backgroundColor: entry.alive ? entry.colorHex : '#64748B' }}
          />
          <span className="truncate">{entry.displayName}</span>
        </span>
        <span className="font-mono-num text-[11px] font-extrabold shrink-0">{entry.score}</span>
      </div>

      <div className="h-[3px] w-full rounded-full bg-white/14 overflow-hidden">
        <div
          className="h-full"
          style={{
            width: `${barPct}%`,
            backgroundColor: !entry.alive ? '#64748B' : isHpGame ? hpColor : entry.colorHex,
          }}
        />
      </div>

      {!entry.alive ? (
        <span className="text-[9px] font-semibold text-red-400">已淘汰</span>
      ) : hasFault ? (
        <span className="text-[9px] font-semibold text-red-400">
          {runtime.state === 'timeout' ? '超时' : '异常'}
        </span>
      ) : isHpGame ? (
        <div className="flex items-center justify-between gap-1 text-[9px] font-mono-num text-[#CBD5E1] truncate">
          <span>{entry.hp ?? 0}HP</span>
          {entry.weaponKind && entry.weaponLabel && (
            <span className="truncate">
              {entry.weaponLabel}
              {entry.weaponCount ?? ''}
            </span>
          )}
        </div>
      ) : firstItem ? (
        <div className="flex items-center gap-1 text-[9px] font-semibold text-[#CBD5E1] truncate">
          {firstItem.iconKey && <TankItemIcon kind={firstItem.iconKey} className="w-2.5 h-2.5 shrink-0" />}
          <span className="truncate">{firstItem.label}</span>
          <span className="font-mono-num shrink-0">{firstItem.valueText}</span>
        </div>
      ) : null}
    </div>
  );
}
