import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Flame,
  Heart,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  ArrowSwordWorld,
  UpgradeChoiceSnapshot,
} from '../types';

interface ArrowSwordHudProps {
  world: ArrowSwordWorld | null;
  fps: number;
  muted: boolean;
  isFullscreen: boolean;
  canRequestFullscreen: boolean;
  isDesktop: boolean;
  onStepLane: (delta: -1 | 1) => void;
  onSelectUpgrade: (choiceId: string) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onExitToHub: () => void;
}

/**
 * 《箭箭剑》竖屏 3D 肉鸽专属 HUD 与升级 3 选 1 弹窗：
 * - 严格零 backdrop-blur（避免覆盖 WebGL 引发掉帧），采用石城暗铁金边高对比面板
 * - 左上角实时 FPS、等级/经验条、生命条与行进里程；Boss 出现时顶部居中展示 Boss 血条与预警
 * - 底部提供紧凑战力读数与大拇指友好的「左移一格 / 右移一格」触控按钮（桌面端同步支持 A/D、←/→）
 * - 升级时弹出竖屏友好的 3 选 1 肉鸽增益卡片（支持点击或数字键 1 / 2 / 3 秒选）
 */
export function ArrowSwordHud({
  world,
  fps,
  muted,
  isFullscreen,
  canRequestFullscreen,
  isDesktop,
  onStepLane,
  onSelectUpgrade,
  onToggleMute,
  onToggleFullscreen,
  onTogglePause,
  onRestart,
  onExitToHub,
}: ArrowSwordHudProps) {
  const hp = world ? Math.ceil(world.stats.hp) : 100;
  const maxHp = world ? world.stats.maxHp : 100;
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));

  const level = world?.level ?? 1;
  const xp = world?.xp ?? 0;
  const xpToNext = world?.xpToNext ?? 28;
  const xpPct = Math.max(0, Math.min(100, (xp / Math.max(1, xpToNext)) * 100));

  const dist = Math.floor(world?.distance ?? 0);
  const targetDist = world?.targetDistance ?? null;
  const activeBoss =
    world && world.activeBossId !== null
      ? world.enemies.find((e) => e.id === world.activeBossId && e.alive) ?? null
      : null;

  const bossHpPct = activeBoss
    ? Math.max(0, Math.min(100, (activeBoss.hp / Math.max(1, activeBoss.maxHp)) * 100))
    : 0;

  const hasLevelUpModal = Boolean(world && world.pendingChoices.length > 0 && world.outcome === 'playing');
  const hasOutcomeModal = Boolean(world && world.outcome !== 'playing');

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between select-none">
      {/* 顶部 HUD 区域：居中约束至竖屏黄金宽度，确保手机竖屏与桌面宽屏均视野通透 */}
      <div className="w-full max-w-[540px] mx-auto px-3 pt-2.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          {/* 左上：FPS + 生命 / 经验 / 里程核心面板 */}
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-1.5">
              <div
                data-testid="game-fps-counter"
                className="px-2 py-0.5 rounded-md bg-[#0E131D]/90 border border-[#C8A468]/35 font-mono-num text-[11px] font-extrabold text-[#FDE68A] tracking-tight"
              >
                {fps > 0 ? `${fps} FPS` : '-- FPS'}
              </div>
              <div
                data-testid="arrow-distance-readout"
                className="px-2 py-0.5 rounded-md bg-[#0E131D]/90 border border-white/14 font-mono-num text-[11px] font-bold text-[#F3F5F8]"
              >
                {targetDist ? `${dist} / ${targetDist}m` : `${dist}m`}
              </div>
              <div className="px-2 py-0.5 rounded-md bg-[#0E131D]/90 border border-white/14 font-mono-num text-[11px] font-bold text-[#94A3B8]">
                击杀 <span className="text-white">{world?.kills ?? 0}</span>
              </div>
            </div>

            {/* 血条与等级经验条 */}
            <div className="w-[218px] sm:w-[244px] rounded-lg bg-[#0E131D]/90 border border-[#C8A468]/30 px-2.5 py-1.5 space-y-1.5">
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px] font-bold leading-none">
                  <span className="inline-flex items-center gap-1 text-[#FCA5A5]">
                    <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                    生命
                  </span>
                  <span
                    data-testid="arrow-hp-readout"
                    className="font-mono-num text-white"
                  >
                    {hp} / {maxHp}
                  </span>
                </div>
                <div className="h-2 w-full rounded-sm bg-black/55 overflow-hidden">
                  <div
                    className="h-full transition-all duration-150"
                    style={{
                      width: `${hpPct}%`,
                      background:
                        hpPct > 35
                          ? 'linear-gradient(90deg, #EF4444 0%, #F97316 100%)'
                          : '#DC2626',
                    }}
                  />
                </div>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px] font-bold leading-none">
                  <span
                    data-testid="arrow-level-readout"
                    className="text-[#6EE7B7]"
                  >
                    Lv.{level}
                  </span>
                  <span className="font-mono-num text-[#A7F3D0]">
                    XP {xp} / {xpToNext}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-sm bg-black/55 overflow-hidden">
                  <div
                    className="h-full bg-[#10B981] transition-all duration-150"
                    style={{ width: `${xpPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 右上：静音 / 全屏 / 暂停紧凑操作钮 */}
          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? '取消静音' : '静音'}
              className="w-9 h-9 rounded-lg bg-[#0E131D]/90 hover:bg-[#1B2335] border border-white/14 flex items-center justify-center text-[#F3F5F8] cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#FDE68A]" aria-hidden="true" />
              )}
            </button>
            {canRequestFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? '退出全屏' : '全屏'}
                className="w-9 h-9 rounded-lg bg-[#0E131D]/90 hover:bg-[#1B2335] border border-white/14 flex items-center justify-center text-[#F3F5F8] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              data-testid="arrow-pause-btn"
              onClick={onTogglePause}
              aria-label="暂停游戏"
              className="w-9 h-9 rounded-lg bg-[#0E131D]/90 hover:bg-[#1B2335] border border-white/14 flex items-center justify-center text-[#F3F5F8] cursor-pointer"
            >
              <Pause className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Boss 血条与技能预警横幅 */}
        {activeBoss && (
          <div
            data-testid="arrow-boss-bar"
            className="rounded-lg bg-[#1A0E16]/94 border border-[#F43F5E]/65 px-3 py-2 space-y-1 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
              <span className="inline-flex items-center gap-1.5 text-[#FDA4AF] truncate">
                <ShieldAlert className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
                {activeBoss.name}
              </span>
              <span className="font-mono-num text-white shrink-0">
                {Math.ceil(activeBoss.hp)} / {activeBoss.maxHp}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-sm bg-black/60 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#E11D48] via-[#F43F5E] to-[#FB923C] transition-all duration-100"
                style={{ width: `${bossHpPct}%` }}
              />
            </div>
            {activeBoss.telegraphTimer > 0 && (
              <div className="text-[11px] font-bold text-[#FDE68A]">
                红光车道即将遭受重击，左右移格闪避！
              </div>
            )}
          </div>
        )}

        {/* 属性门 / 升级即时提示条 */}
        {world?.toast && !hasLevelUpModal && (
          <div className="flex justify-center">
            <div
              data-testid="arrow-toast"
              className={`px-3 py-1 rounded-md text-xs font-extrabold border shadow-md ${
                world.toast.tone === 'boss'
                  ? 'bg-[#2A0E18]/95 border-[#F43F5E] text-[#FECDD3]'
                  : world.toast.tone === 'epic'
                  ? 'bg-[#2B1D08]/95 border-[#F59E0B] text-[#FDE68A]'
                  : world.toast.tone === 'risk'
                  ? 'bg-[#2A101B]/95 border-[#FB7185] text-[#FDA4AF]'
                  : 'bg-[#0C213D]/95 border-[#38BDF8] text-[#BAE6FD]'
              }`}
            >
              {world.toast.text}
            </div>
          </div>
        )}
      </div>

      {/* 底部操控坞：战力面板 + 左右移动一格大按钮（单手/双手拇指轻松操作） */}
      {world && world.outcome === 'playing' && !hasLevelUpModal && (
        <div className="w-full max-w-[520px] mx-auto px-3 pb-2.5 space-y-1.5">
          {/* 当前箭矢 / 飞剑 / 攻速 / 攻击紧凑读数 */}
          <div className="flex items-center justify-center gap-3 px-3 py-1 rounded-lg bg-[#0E131D]/88 border border-white/12 text-[11px] font-bold text-[#CBD5E1]">
            <span className="font-mono-num">
              箭矢 <strong className="text-[#FDE68A]">{world.stats.arrowCount}</strong>
            </span>
            <span className="opacity-35">·</span>
            <span className="font-mono-num">
              飞剑 <strong className="text-[#7DD3FC]">{world.stats.swordCount}</strong>
            </span>
            <span className="opacity-35">·</span>
            <span className="font-mono-num">
              攻击 <strong className="text-white">{world.stats.attackDamage}</strong>
            </span>
            <span className="opacity-35">·</span>
            <span className="font-mono-num">
              射速 <strong className="text-[#6EE7B7]">{world.stats.fireRate.toFixed(1)}/s</strong>
            </span>
          </div>

          {/* 左右移动一格按键区 */}
          <div className="pointer-events-auto grid grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="arrow-step-left-btn"
              onPointerDown={(e) => {
                e.preventDefault();
                onStepLane(-1);
              }}
              disabled={world.hero.lane <= -1}
              className={`${
                isDesktop ? 'min-h-[46px]' : 'min-h-[54px]'
              } rounded-xl bg-[#111827]/92 hover:bg-[#1E293B] active:scale-[0.97] disabled:opacity-40 border border-[#C8A468]/45 text-white font-display text-sm sm:text-base font-extrabold flex items-center justify-center gap-1.5 shadow-lg cursor-pointer`}
            >
              <ChevronLeft className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />
              <span>左移一格</span>
              {isDesktop && (
                <span className="ml-1 font-mono-num text-[11px] text-[#94A3B8]">[A / ←]</span>
              )}
            </button>

            <button
              type="button"
              data-testid="arrow-step-right-btn"
              onPointerDown={(e) => {
                e.preventDefault();
                onStepLane(1);
              }}
              disabled={world.hero.lane >= 1}
              className={`${
                isDesktop ? 'min-h-[46px]' : 'min-h-[54px]'
              } rounded-xl bg-[#111827]/92 hover:bg-[#1E293B] active:scale-[0.97] disabled:opacity-40 border border-[#C8A468]/45 text-white font-display text-sm sm:text-base font-extrabold flex items-center justify-center gap-1.5 shadow-lg cursor-pointer`}
            >
              <span>右移一格</span>
              {isDesktop && (
                <span className="ml-1 font-mono-num text-[11px] text-[#94A3B8]">[D / →]</span>
              )}
              <ChevronRight className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* 升级 3 选 1 肉鸽增益弹窗 */}
      {hasLevelUpModal && world && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="升级三选一增益"
          data-testid="arrow-levelup-modal"
          className="pointer-events-auto fixed inset-0 z-30 bg-black/72 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-[440px] rounded-2xl bg-[#121723] border border-[#C8A468]/55 shadow-2xl p-4 sm:p-5 space-y-3.5">
            <div className="text-center space-y-1">
              <div className="font-mono-num text-xs font-extrabold tracking-wider text-[#FDE68A]">
                LEVEL UP · Lv.{world.level}
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                升级！选择 1 项强力增益
              </h2>
              <p className="text-xs text-[#94A3B8]">
                点击任意卡牌或按键盘 <span className="font-mono-num text-[#FDE68A]">1 / 2 / 3</span> 立即生效
              </p>
            </div>

            <div className="space-y-2.5">
              {world.pendingChoices.map((choice, idx) => (
                <UpgradeChoiceCardButton
                  key={choice.id}
                  choice={choice}
                  index={idx}
                  onSelect={() => onSelectUpgrade(choice.id)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 胜负结算界面（游戏原生开放式暗色结算布局） */}
      {hasOutcomeModal && world && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={world.outcome === 'victory' ? '闯关胜利' : '挑战失败'}
          data-testid="arrow-outcome-modal"
          className="game-settings-shell pointer-events-auto fixed inset-0 z-30 flex items-center justify-center p-4 select-none"
          style={{
            backgroundColor: 'rgba(8, 12, 22, 0.90)',
            backgroundImage:
              world.outcome === 'victory'
                ? 'radial-gradient(ellipse 65% 48% at 50% 18%, rgba(245, 165, 36, 0.22), transparent 68%)'
                : 'radial-gradient(ellipse 65% 48% at 50% 18%, rgba(244, 63, 94, 0.20), transparent 68%)',
          }}
        >
          <div className="w-full max-w-[420px] space-y-6">
            <div
              className="py-4 px-4 rounded-[4px] border-y border-white/14 flex items-center gap-4"
              style={{
                backgroundImage:
                  world.outcome === 'victory'
                    ? 'linear-gradient(90deg, rgba(245, 165, 36, 0.22) 0%, rgba(16, 24, 40, 0.5) 65%, transparent 100%)'
                    : 'linear-gradient(90deg, rgba(244, 63, 94, 0.22) 0%, rgba(16, 24, 40, 0.5) 65%, transparent 100%)',
              }}
            >
              <div
                className="w-12 h-12 rounded-[4px] flex items-center justify-center shrink-0 border border-white/18"
                style={{
                  backgroundColor:
                    world.outcome === 'victory'
                      ? 'rgba(245, 165, 36, 0.18)'
                      : 'rgba(244, 63, 94, 0.18)',
                }}
              >
                {world.outcome === 'victory' ? (
                  <Trophy className="w-6 h-6 text-[#FDE68A]" aria-hidden="true" />
                ) : (
                  <Swords className="w-6 h-6 text-[#FB7185]" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold tracking-wider text-[#9BB0CE]">
                  箭箭剑 · 对局结算
                </div>
                <h2 className="font-display text-2xl font-extrabold text-white mt-0.5">
                  {world.outcome === 'victory' ? '箭桥征途凯旋' : '力竭止步箭桥'}
                </h2>
                <p className="text-xs text-[#95A7C4] mt-0.5">{world.outcomeReason}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-1">
              <div className="pb-2.5 border-b border-white/[0.1]">
                <div className="text-xs text-[#8396B5]">推进里程</div>
                <div className="font-mono-num text-xl font-extrabold text-white mt-0.5">
                  {Math.floor(world.distance)}m
                </div>
              </div>
              <div className="pb-2.5 border-b border-white/[0.1]">
                <div className="text-xs text-[#8396B5]">最终评分</div>
                <div className="font-mono-num text-xl font-extrabold text-[#FDE68A] mt-0.5">
                  {world.score}
                </div>
              </div>
              <div className="pb-2.5 border-b border-white/[0.1]">
                <div className="text-xs text-[#8396B5]">斩杀怪物 / Boss</div>
                <div className="font-mono-num text-xl font-extrabold text-[#6EE7B7] mt-0.5">
                  {world.kills} / {world.bossesDefeated}
                </div>
              </div>
              <div className="pb-2.5 border-b border-white/[0.1]">
                <div className="text-xs text-[#8396B5]">达成等级</div>
                <div className="font-mono-num text-xl font-extrabold text-[#7DD3FC] mt-0.5">
                  Lv.{world.level}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                data-testid="arrow-exit-hub-btn"
                onClick={onExitToHub}
                className="min-h-[44px] rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/16 text-sm font-semibold text-[#EAF1FC] cursor-pointer transition-colors"
              >
                返回大厅
              </button>
              <button
                type="button"
                data-testid="arrow-retry-btn"
                data-start="true"
                onClick={onRestart}
                className="min-h-[44px] rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-foreground)] font-display text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                再来一局
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UpgradeChoiceCardButton({
  choice,
  index,
  onSelect,
}: {
  choice: UpgradeChoiceSnapshot;
  index: number;
  onSelect: () => void;
}) {
  const rarityBorder =
    choice.rarity === 'epic'
      ? 'border-[#F59E0B] bg-[#241A0B] hover:bg-[#2F210D]'
      : choice.rarity === 'rare'
      ? 'border-[#38BDF8]/75 bg-[#0F1E33] hover:bg-[#152A47]'
      : 'border-white/18 bg-[#182030] hover:bg-[#212B40]';

  const rarityLabel =
    choice.rarity === 'epic'
      ? { text: '史诗', color: 'text-[#FDE68A]' }
      : choice.rarity === 'rare'
      ? { text: '稀有', color: 'text-[#7DD3FC]' }
      : { text: '精良', color: 'text-[#CBD5E1]' };

  return (
    <button
      type="button"
      data-testid={`arrow-upgrade-choice-${index}`}
      data-upgrade-id={choice.id}
      onClick={onSelect}
      className={`w-full text-left rounded-xl border px-3.5 py-3 transition-all active:scale-[0.98] flex items-center gap-3 cursor-pointer ${rarityBorder}`}
    >
      <div className="w-11 h-11 rounded-lg bg-black/35 border border-white/12 flex items-center justify-center shrink-0">
        {renderUpgradeIcon(choice.iconKey)}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-display text-base font-extrabold text-white truncate">
              {choice.title}
            </span>
            <span className={`text-[11px] font-bold shrink-0 ${rarityLabel.color}`}>
              {rarityLabel.text}
            </span>
          </div>
          <span className="font-mono-num text-xs font-extrabold text-[#94A3B8] shrink-0">
            [{index + 1}]
          </span>
        </div>
        <div className="text-xs font-extrabold text-[#FDE68A] mt-0.5">
          {choice.statDelta}
        </div>
        <div className="text-[11px] text-[#A5B1C6] mt-0.5 line-clamp-1">
          {choice.subtitle}
        </div>
      </div>
    </button>
  );
}

function renderUpgradeIcon(key: UpgradeChoiceSnapshot['iconKey']) {
  switch (key) {
    case 'arrow':
      return <Crosshair className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />;
    case 'sword':
      return <Swords className="w-5 h-5 text-[#7DD3FC]" aria-hidden="true" />;
    case 'speed':
      return <Flame className="w-5 h-5 text-[#FB923C]" aria-hidden="true" />;
    case 'lightning':
      return <Zap className="w-5 h-5 text-[#38BDF8]" aria-hidden="true" />;
    case 'frost':
      return <Snowflake className="w-5 h-5 text-[#BAE6FD]" aria-hidden="true" />;
    case 'heart':
    case 'vamp':
      return <Heart className="w-5 h-5 text-[#FB7185]" aria-hidden="true" />;
    default:
      return <Sparkles className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />;
  }
}
