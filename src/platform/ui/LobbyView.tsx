import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import arcadeIconUrl from '../../assets/ai-game-certer-icon_round.ico?url';
import type { GameDefinition } from '../games/contracts';
import { useMobileViewport } from '../mobile/MobileViewportContext';
import {
  buildLobbyCatalog,
  clampReelIndex,
  stepReelIndex,
  type LobbyCatalogEntry,
} from './lobbyReel';

interface LobbyViewProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  games: GameDefinition<any, any>[];
  selectedGameId?: string;
  onEnterGameHub: (gameId: string) => void;
}

/**
 * 第一层 · 主大厅（纯游戏列表 · 暗色主机画廊风）：
 * - 严守纯净原则：仅提供游戏浏览与进入入口，无设置、无 AI 工坊、无主题切换等无关控件
 * - 横排大封面卡片聚焦展示，支持触控滑动、键盘左右键 / 回车与直接点选进入对应游戏大厅
 * - 移动端自动横屏展示，紧凑高度（360px–420px）下仍零截断、单屏聚焦
 */
export function LobbyView({ games, selectedGameId, onEnterGameHub }: LobbyViewProps) {
  const { logicalHeight } = useMobileViewport();
  const isCompactLandscape = logicalHeight > 0 && logicalHeight < 470;

  const playableCatalog = useMemo<LobbyCatalogEntry[]>(
    () => buildLobbyCatalog(games).filter((entry) => entry.playable),
    [games]
  );

  const [activeIndex, setActiveIndex] = useState<number>(() => {
    if (!selectedGameId) return 0;
    const found = playableCatalog.findIndex((item) => item.id === selectedGameId);
    return found >= 0 ? found : 0;
  });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const stripRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const safeIndex = clampReelIndex(activeIndex, playableCatalog.length);
  const activeEntry = playableCatalog[safeIndex] ?? playableCatalog[0];

  useEffect(() => {
    if (!selectedGameId) return;
    const found = playableCatalog.findIndex((item) => item.id === selectedGameId);
    if (found >= 0) {
      setActiveIndex(found);
    }
  }, [playableCatalog, selectedGameId]);

  const scrollCardIntoCenter = useCallback((idx: number) => {
    const el = cardRefs.current[idx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, []);

  const stepFocus = useCallback(
    (delta: number) => {
      setActiveIndex((prev) => {
        const next = stepReelIndex(prev, delta, playableCatalog.length);
        if (next !== prev) {
          scrollCardIntoCenter(next);
        }
        return next;
      });
    },
    [playableCatalog.length, scrollCardIntoCenter]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.code === 'ArrowRight' || event.code === 'KeyD') {
        event.preventDefault();
        stepFocus(1);
      } else if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
        event.preventDefault();
        stepFocus(-1);
      } else if (
        (event.code === 'Enter' || event.code === 'Space') &&
        activeEntry?.playable
      ) {
        event.preventDefault();
        onEnterGameHub(activeEntry.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeEntry, onEnterGameHub, stepFocus]);

  if (!activeEntry) {
    return null;
  }

  return (
    <div
      data-testid="main-lobby-view"
      className="relative h-full w-full overflow-hidden bg-[#0B0D12] text-[#F3F5F8] flex flex-col select-none"
    >
      {/* 轻量级暗色主机氛围光底景（避免全屏大半径 CSS 模糊导致移动端与软渲染掉帧） */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {!failedImages[activeEntry.id] && (
          <img
            src={activeEntry.thumbnailUrl}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover opacity-[0.12] transition-opacity duration-300"
            style={{
              objectPosition: activeEntry.imageObjectPosition ?? 'center',
            }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 75% 58% at 50% 34%, ${activeEntry.accentHex}2C 0%, rgba(11,13,18,0.88) 58%, #0B0D12 100%)`,
          }}
        />
      </div>

      {/* 极简纯净顶栏：仅应用标识 + 当前画廊序号（严禁出现设置或无关入口） */}
      <header
        className={`relative z-10 shrink-0 flex items-center justify-between px-4 sm:px-8 ${
          isCompactLandscape ? 'h-10' : 'h-14 sm:h-16'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={arcadeIconUrl}
            alt="AI-Game"
            className={`${isCompactLandscape ? 'w-6 h-6' : 'w-8 h-8'} rounded-full shrink-0`}
          />
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[#F3F5F8] whitespace-nowrap">
              AI-GAME
            </span>
            <span className="text-[11px] sm:text-xs font-medium text-[#8B97AD] whitespace-nowrap hidden xs:inline">
              游戏画廊
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            data-testid="lobby-gallery-counter"
            className="font-mono-num text-xs sm:text-sm font-bold tracking-wider text-[#94A0B8]"
          >
            <span className="text-[#F3F5F8]">
              {String(safeIndex + 1).padStart(2, '0')}
            </span>
            <span className="mx-1 opacity-45">/</span>
            {String(playableCatalog.length).padStart(2, '0')}
          </span>
        </div>
      </header>

      {/* 主画廊舞台：横排大封面焦点卡片 */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col justify-center">
        <div className="relative flex items-center w-full">
          {/* 桌面端左翻按钮 */}
          <button
            type="button"
            onClick={() => stepFocus(-1)}
            disabled={safeIndex === 0}
            aria-label="上一个游戏"
            className="hidden md:flex absolute left-4 z-20 w-11 h-11 rounded-full bg-[#141822]/90 hover:bg-[#1E2433] border border-white/12 text-[#F3F5F8] items-center justify-center transition-all disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer shadow-lg"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* 横排封面画廊容器 */}
          <div
            ref={stripRef}
            role="list"
            aria-label="游戏列表"
            className={`w-full flex items-center overflow-x-auto scroll-smooth snap-x snap-mandatory ${
              isCompactLandscape
                ? 'gap-3.5 px-6 py-1.5'
                : 'gap-5 sm:gap-7 px-6 sm:px-16 md:px-20 py-4'
            }`}
            style={{ scrollbarWidth: 'none' }}
          >
            {playableCatalog.map((entry, idx) => {
              const isFocused = idx === safeIndex;
              const imgFailed = Boolean(failedImages[entry.id]);
              const orientationLabel =
                entry.orientation === 'portrait' ? '竖屏游戏' : '横屏游戏';

              return (
                <button
                  key={entry.id}
                  ref={(node) => {
                    cardRefs.current[idx] = node;
                  }}
                  type="button"
                  role="listitem"
                  data-testid={`lobby-game-card-${entry.id}`}
                  aria-label={`${entry.title}，${orientationLabel}，${
                    isFocused ? '再次点击进入游戏大厅' : '点击聚焦'
                  }`}
                  onClick={() => {
                    if (isFocused) {
                      onEnterGameHub(entry.id);
                    } else {
                      setActiveIndex(idx);
                      scrollCardIntoCenter(idx);
                    }
                  }}
                  className={`group relative shrink-0 snap-center text-left rounded-2xl overflow-hidden transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A524] cursor-pointer ${
                    isCompactLandscape
                      ? 'w-[258px] h-[168px]'
                      : 'w-[280px] sm:w-[360px] lg:w-[410px] aspect-[16/10]'
                  } ${
                    isFocused
                      ? 'scale-[1.03] shadow-[0_24px_60px_rgba(0,0,0,0.68)]'
                      : 'scale-[0.94] opacity-70 hover:opacity-92 hover:scale-[0.97]'
                  }`}
                  style={{
                    background: entry.fallbackGradient,
                    boxShadow: isFocused
                      ? `0 0 0 2px ${entry.accentHex}, 0 24px 60px rgba(0,0,0,0.68)`
                      : '0 0 0 1px rgba(255,255,255,0.10)',
                  }}
                >
                  {/* 全出血游戏封面图 */}
                  {!imgFailed && (
                    <img
                      src={entry.thumbnailUrl}
                      alt={entry.title}
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [entry.id]: true }))
                      }
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                      style={{
                        objectPosition: entry.imageObjectPosition ?? 'center',
                      }}
                    />
                  )}

                  {/* 底部暗色渐变遮罩：保障标题与元数据高对比清晰可读 */}
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(11,13,18,0.12) 0%, rgba(11,13,18,0.34) 48%, rgba(11,13,18,0.94) 100%)',
                    }}
                  />

                  {/* 底部文字排版（遵循无胶囊克制原则：纯排版中点分隔，不堆砌药丸） */}
                  <div
                    className={`absolute inset-x-0 bottom-0 flex flex-col justify-end ${
                      isCompactLandscape ? 'p-3.5 gap-0.5' : 'p-4 sm:p-5 gap-1'
                    }`}
                  >
                    <div className="text-[11px] font-semibold tracking-wide text-[#CBD5E1] truncate">
                      <span>{orientationLabel}</span>
                      <span className="mx-1.5 opacity-45">·</span>
                      <span>{entry.metaItems[1] ?? entry.englishSubtitle}</span>
                    </div>

                    <h2
                      className={`font-display font-extrabold tracking-tight text-white leading-tight truncate ${
                        isCompactLandscape ? 'text-lg' : 'text-xl sm:text-2xl'
                      }`}
                    >
                      {entry.title}
                    </h2>

                    {!isCompactLandscape && (
                      <p className="text-xs text-[#A5B1C6] line-clamp-1 mt-0.5">
                        {entry.description}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 桌面端右翻按钮 */}
          <button
            type="button"
            onClick={() => stepFocus(1)}
            disabled={safeIndex >= playableCatalog.length - 1}
            aria-label="下一个游戏"
            className="hidden md:flex absolute right-4 z-20 w-11 h-11 rounded-full bg-[#141822]/90 hover:bg-[#1E2433] border border-white/12 text-[#F3F5F8] items-center justify-center transition-all disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer shadow-lg"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </main>

      {/* 底部焦点信息与主行动区：简洁聚焦当前选中游戏，一键进入游戏大厅 */}
      <footer
        className={`relative z-10 shrink-0 px-4 sm:px-8 flex items-center justify-between gap-4 border-t border-white/8 bg-[#0B0D12]/80 ${
          isCompactLandscape ? 'py-2.5' : 'py-4 sm:py-5'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="font-display font-extrabold text-white truncate text-base sm:text-lg"
              data-testid="lobby-focused-title"
            >
              {activeEntry.title}
            </span>
            <span className="text-xs font-medium text-[#94A0B8] whitespace-nowrap shrink-0">
              {activeEntry.orientation === 'portrait'
                ? '进入后自动切回自然竖屏'
                : '横屏对战体验'}
            </span>
          </div>
          {!isCompactLandscape && (
            <div className="mt-1 flex items-center gap-2 text-xs text-[#8B97AD] truncate">
              {activeEntry.metaItems.map((meta, index) => (
                <span key={meta} className="inline-flex items-center gap-2 whitespace-nowrap">
                  {index > 0 && <span className="opacity-40">·</span>}
                  <span>{meta}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 分页指示点（仅简洁横向短条，非闪烁状态点） */}
        <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
          {playableCatalog.map((item, idx) => (
            <span
              key={item.id}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === safeIndex ? 'w-6 bg-[#F5A524]' : 'w-1.5 bg-white/25'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          data-start="true"
          data-testid="lobby-enter-hub-btn"
          onClick={() => onEnterGameHub(activeEntry.id)}
          className={`shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5A524] hover:bg-[#FFB63D] active:scale-[0.98] text-[#0B0D12] font-display font-extrabold tracking-wide transition-all cursor-pointer shadow-[0_10px_28px_rgba(245,165,36,0.28)] ${
            isCompactLandscape
              ? 'min-h-[44px] px-5 text-sm'
              : 'min-h-[48px] px-7 text-sm sm:text-base'
          }`}
        >
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          进入游戏大厅
        </button>
      </footer>
    </div>
  );
}
