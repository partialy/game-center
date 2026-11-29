import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import {
  ArrowLeft,
  Gamepad2,
  LogOut,
  Move,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import {
  type BotRuntimeStatus,
  type GameDefinition,
  type HudState,
  type MatchLaunchSnapshot,
  type MatchResultEvent,
  type PlayerSlotId,
} from '../games/contracts';
import { soundEngine } from '../session/audio';
import { SessionHost } from '../session/sessionHost';
import { PerfMetricsCollector, type PerfSnapshot } from '../debug/perfMonitor';
import { useMobileViewport } from '../mobile/MobileViewportContext';
import { DevPerfOverlay } from './DevPerfOverlay';
import { MobileArenaHud } from './MobileArenaHud';
import { VirtualControls } from './VirtualControls';
import { VirtualGamepadAbxy } from './VirtualGamepadAbxy';
import { AppSlider } from './heroUiHelpers';
import type { StickmanDuelSession } from '../../games/stickman-duel/simulation/world';
import type { StickmanTrainingState } from '../../games/stickman-duel/types';
import { StickmanTrainingConsole } from '../../games/stickman-duel/ui/StickmanTrainingConsole';
import { canvasCssPointToLogical } from '../../games/sheep-match/render/drawBoard';
import type { SheepMatchSession } from '../../games/sheep-match/simulation/engine';
import type { SheepMatchToolKind, SheepMatchWorld } from '../../games/sheep-match/types';
import {
  SheepMatchBottomTools,
  SheepMatchOutcomeOverlay,
  SheepMatchTopBar,
} from '../../games/sheep-match/ui/SheepMatchHud';
import { canvasCssPointToLogical as fruitSortCssPointToLogical } from '../../games/fruit-sort/render/drawBoard';
import type { FruitSortSession } from '../../games/fruit-sort/simulation/engine';
import type { FruitSortWorld } from '../../games/fruit-sort/types';
import {
  FruitSortBottomBar,
  FruitSortOutcomeOverlay,
  FruitSortTopBar,
} from '../../games/fruit-sort/ui/FruitSortHud';
import type { ChromaRunnerSession } from '../../games/chroma-runner/simulation/engine';
import type { ChromaRunnerWorld } from '../../games/chroma-runner/types';
import {
  ChromaRunnerDesktopHint,
  ChromaRunnerOutcomeOverlay,
  ChromaRunnerTopHud,
  ChromaRunnerTouchOverlay,
} from '../../games/chroma-runner/ui/ChromaRunnerHud';
import type { ArrowSwordSession } from '../../games/arrow-sword/simulation/engine';
import type { ArrowSwordWorld } from '../../games/arrow-sword/types';
import { ArrowSwordHud } from '../../games/arrow-sword/ui/ArrowSwordHud';

interface GameViewportProps<TRules = Record<string, unknown>, TWorld = unknown> {
  game: GameDefinition<TRules, TWorld>;
  snapshot: MatchLaunchSnapshot<TRules>;
  /** 打开设置层时保持宿主暂停与挂载，返回时仍为暂停状态 */
  settingsOverlayOpen: boolean;
  /** 开发者调试模式：仅开启时渲染实时 FPS 与内存监控面板 */
  debugMode?: boolean;
  onToggleDebugMode?: () => void;
  onOpenSettingsFromPause: () => void;
  onExitToSetup: () => void;
  onExitToLobby: () => void;
  onMatchFinished: (result: MatchResultEvent) => void;
  onPausedStateChange?: (paused: boolean) => void;
}

/**
 * 第三层 · 全屏游玩界面（按横屏对战 / 竖屏益智分别呈现主流手游全屏体验）：
 * - 横屏动作游戏（坦克大战、星渊火柴人决斗）：100% 全出血画布 + 顶部极简电竞 HUD + 王者荣耀风格浮动摇杆与扇形按键；
 *   桌面端默认键盘操控，顶部支持一键切换手游触屏按键预览与交互
 * - 竖屏益智游戏（咩了个咩、水果排对）：移动端自动回归自然竖屏满屏棋盘 + 底部拇指操作坞（道具与 AI 代打）
 */
export function GameViewport<TRules = Record<string, unknown>, TWorld = unknown>({
  game,
  snapshot,
  settingsOverlayOpen,
  debugMode = false,
  onToggleDebugMode,
  onOpenSettingsFromPause,
  onExitToSetup,
  onExitToLobby,
  onMatchFinished,
  onPausedStateChange,
}: GameViewportProps<TRules, TWorld>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeContainerRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<SessionHost<TRules, TWorld> | null>(null);
  const perfCollectorRef = useRef<PerfMetricsCollector>(new PerfMetricsCollector());
  const {
    isMobileOrTablet,
    isPortraitRotated,
    physicalWidth,
    toLogicalPoint,
    virtualControlsOpacity,
    setVirtualControlsOpacity,
    fireButtonPos,
    setFireButtonPos,
    desktopVirtualControlsPreview,
    setDesktopVirtualControlsPreview,
    isFullscreen,
    canRequestFullscreen,
    requestLandscapeFullscreen,
    exitFullscreen,
  } = useMobileViewport();
  const [editingFireLayout, setEditingFireLayout] = useState(false);

  const onMatchFinishedRef = useRef(onMatchFinished);
  onMatchFinishedRef.current = onMatchFinished;
  const onPausedStateChangeRef = useRef(onPausedStateChange);
  onPausedStateChangeRef.current = onPausedStateChange;
  const debugModeRef = useRef(debugMode);
  debugModeRef.current = debugMode;
  const onToggleDebugModeRef = useRef(onToggleDebugMode);
  onToggleDebugModeRef.current = onToggleDebugMode;

  const isThreeJs = game.rendererType === 'threejs';
  const isChromaRunner = game.id === 'chroma-runner';
  const isArrowSword = game.id === 'arrow-sword';
  const isSheepMatch = game.id === 'sheep-match';
  const isFruitSort = game.id === 'fruit-sort';
  const isSoloPuzzleCanvas = isSheepMatch || isFruitSort;
  const [hud, setHud] = useState<HudState | null>(null);
  const [trainingState, setTrainingState] = useState<StickmanTrainingState | null>(null);
  const [sheepWorld, setSheepWorld] = useState<SheepMatchWorld | null>(null);
  const [sheepHoveringTile, setSheepHoveringTile] = useState(false);
  const [fruitSortWorld, setFruitSortWorld] = useState<FruitSortWorld | null>(null);
  const [fruitSortHoveringTarget, setFruitSortHoveringTarget] = useState(false);
  const [chromaWorld, setChromaWorld] = useState<ChromaRunnerWorld | null>(null);
  const [arrowWorld, setArrowWorld] = useState<ArrowSwordWorld | null>(null);
  const arrowSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [botStatuses, setBotStatuses] = useState<Record<PlayerSlotId, BotRuntimeStatus>>({});
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState<string>('user');
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [copiedCode, setCopiedCode] = useState(false);
  const [liveFps, setLiveFps] = useState(0);
  const fpsWindowRef = useRef({ frames: 0, startMs: 0, lastReported: 0 });
  const [perfSnapshot, setPerfSnapshot] = useState<PerfSnapshot>(() =>
    perfCollectorRef.current.getSnapshot(false)
  );

  // 每场 snapshot 仅挂载一次 SessionHost；卸载时严格释放循环与事件监听（兼容 StrictMode）
  useEffect(() => {
    const surface: HTMLCanvasElement | HTMLElement | null = isThreeJs
      ? threeContainerRef.current
      : canvasRef.current;
    if (!surface) return;

    const collector = perfCollectorRef.current;
    collector.clear();
    fpsWindowRef.current = { frames: 0, startMs: 0, lastReported: 0 };
    setLiveFps(0);
    setBotStatuses({});

    const host = new SessionHost(game, snapshot, surface, {
      onHudUpdate: (nextHud) => {
        setHud(nextHud);
        if (snapshot.trainingMode && game.id === 'stickman-duel') {
          const stickSession = host.getSession() as unknown as StickmanDuelSession;
          setTrainingState(stickSession.getTrainingState());
        }
        if (game.id === 'sheep-match') {
          const sheepSession = host.getSession() as unknown as SheepMatchSession;
          setSheepWorld({ ...sheepSession.getWorldState() });
        }
        if (game.id === 'fruit-sort') {
          const sortSession = host.getSession() as unknown as FruitSortSession;
          setFruitSortWorld({ ...sortSession.getWorldState() });
        }
        if (game.id === 'chroma-runner') {
          const chromaSession = host.getSession() as unknown as ChromaRunnerSession;
          const curWorld = chromaSession.getWorldState();
          setChromaWorld({ ...curWorld, runner: { ...curWorld.runner } });
        }
        if (game.id === 'arrow-sword') {
          const arrowSession = host.getSession() as unknown as ArrowSwordSession;
          const curWorld = arrowSession.getWorldState();
          setArrowWorld({
            ...curWorld,
            hero: { ...curWorld.hero },
            stats: { ...curWorld.stats },
            pendingChoices: [...curWorld.pendingChoices],
            enemies: [...curWorld.enemies],
            toast: curWorld.toast ? { ...curWorld.toast } : null,
          });
        }
      },
      onBotStatusUpdate: (statuses) => setBotStatuses(statuses),
      onPausedChange: (isPaused, reason) => {
        setPaused(isPaused);
        if (reason) setPauseReason(reason);
        collector.resetTiming();
        fpsWindowRef.current.frames = 0;
        fpsWindowRef.current.startMs = 0;
        if (debugModeRef.current) {
          setPerfSnapshot(collector.getSnapshot(isPaused));
        }
        onPausedStateChangeRef.current?.(isPaused);
      },
      onMatchFinished: (result) => {
        onMatchFinishedRef.current(result);
      },
      onFrame: (timestampMs, simSteps, aiComputeMs) => {
        // 轻量 400ms 滑动窗口计算实时 FPS，仅在整数 FPS 变化时刷新 HUD，零 60Hz 重渲染开销
        const win = fpsWindowRef.current;
        if (win.startMs === 0) {
          win.startMs = timestampMs;
          win.frames = 0;
        } else {
          win.frames += 1;
          const elapsed = timestampMs - win.startMs;
          if (elapsed >= 400) {
            const nextFps = Math.min(240, Math.max(1, Math.round((win.frames * 1000) / elapsed)));
            win.startMs = timestampMs;
            win.frames = 0;
            if (nextFps !== win.lastReported) {
              win.lastReported = nextFps;
              setLiveFps(nextFps);
            }
          }
        }
        if (!debugModeRef.current) return;
        if (collector.recordFrame(timestampMs, simSteps, aiComputeMs)) {
          setPerfSnapshot(collector.getSnapshot(false));
        }
      },
    });

    hostRef.current = host;
    host.setDebugMode(debugModeRef.current);
    setPaused(false);
    if (snapshot.trainingMode && game.id === 'stickman-duel') {
      const stickSession = host.getSession() as unknown as StickmanDuelSession;
      setTrainingState(stickSession.getTrainingState());
    } else {
      setTrainingState(null);
    }
    if (game.id === 'sheep-match') {
      const sheepSession = host.getSession() as unknown as SheepMatchSession;
      setSheepWorld({ ...sheepSession.getWorldState() });
      setSheepHoveringTile(false);
    } else {
      setSheepWorld(null);
      setSheepHoveringTile(false);
    }
    if (game.id === 'fruit-sort') {
      const sortSession = host.getSession() as unknown as FruitSortSession;
      setFruitSortWorld({ ...sortSession.getWorldState() });
      setFruitSortHoveringTarget(false);
    } else {
      setFruitSortWorld(null);
      setFruitSortHoveringTarget(false);
    }
    if (game.id === 'chroma-runner') {
      const chromaSession = host.getSession() as unknown as ChromaRunnerSession;
      const curWorld = chromaSession.getWorldState();
      setChromaWorld({ ...curWorld, runner: { ...curWorld.runner } });
    } else {
      setChromaWorld(null);
    }
    if (game.id === 'arrow-sword') {
      const arrowSession = host.getSession() as unknown as ArrowSwordSession;
      const curWorld = arrowSession.getWorldState();
      setArrowWorld({
        ...curWorld,
        hero: { ...curWorld.hero },
        stats: { ...curWorld.stats },
        pendingChoices: [...curWorld.pendingChoices],
        enemies: [...curWorld.enemies],
        toast: curWorld.toast ? { ...curWorld.toast } : null,
      });
    } else {
      setArrowWorld(null);
    }
    if (debugModeRef.current) {
      setPerfSnapshot(collector.getSnapshot(false));
    }
    host.start();

    return () => {
      host.destroy();
      hostRef.current = null;
    };
  }, [game, snapshot, isThreeJs]);

  // 光能跃迁桌面端便捷次选快捷键（W/↑ 跳跃，J/K/右Shift 切色，↓ 速降）
  useEffect(() => {
    if (!isChromaRunner || settingsOverlayOpen) return;
    const aliasMap: Record<string, 'jump' | 'switchColor' | 'fastFall'> = {
      KeyW: 'jump',
      ArrowUp: 'jump',
      ShiftRight: 'switchColor',
      KeyJ: 'switchColor',
      KeyK: 'switchColor',
      ArrowDown: 'fastFall',
    };
    const activeAliases = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      const action = aliasMap[e.code];
      if (!action) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (e.repeat || paused) return;
      activeAliases.add(e.code);
      hostRef.current?.setVirtualActionPressed(action, true, false);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const action = aliasMap[e.code];
      if (!action || !activeAliases.has(e.code)) return;
      activeAliases.delete(e.code);
      hostRef.current?.setVirtualActionPressed(action, false, false);
    };

    const clearAliases = () => {
      for (const code of activeAliases) {
        const action = aliasMap[code];
        if (action) hostRef.current?.setVirtualActionPressed(action, false, false);
      }
      activeAliases.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAliases);
    return () => {
      clearAliases();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAliases);
    };
  }, [isChromaRunner, paused, settingsOverlayOpen]);

  // 箭箭剑桌面端方向键别名（←/→ 移一格）与升级 3 选 1 快捷键（1 / 2 / 3）
  useEffect(() => {
    if (!isArrowSword || settingsOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || paused) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const host = hostRef.current;
      if (!host) return;
      const arrowSession = host.getSession() as unknown as ArrowSwordSession;
      const w = arrowSession.getWorldState();

      if (w.pendingChoices.length > 0 && w.outcome === 'playing') {
        const pickIdx =
          e.code === 'Digit1' || e.code === 'Numpad1'
            ? 0
            : e.code === 'Digit2' || e.code === 'Numpad2'
            ? 1
            : e.code === 'Digit3' || e.code === 'Numpad3'
            ? 2
            : -1;
        if (pickIdx >= 0 && w.pendingChoices[pickIdx]) {
          e.preventDefault();
          arrowSession.selectUpgrade(w.pendingChoices[pickIdx].id);
          const next = arrowSession.getWorldState();
          setArrowWorld({
            ...next,
            hero: { ...next.hero },
            stats: { ...next.stats },
            pendingChoices: [...next.pendingChoices],
            enemies: [...next.enemies],
            toast: next.toast ? { ...next.toast } : null,
          });
          host.syncHudNow();
        }
        return;
      }

      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        arrowSession.stepLane(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        arrowSession.stepLane(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isArrowSword, paused, settingsOverlayOpen]);

  // 开发者调试模式切换或暂停期间刷新内存快照
  useEffect(() => {
    hostRef.current?.setDebugMode(debugMode);
    const collector = perfCollectorRef.current;
    collector.resetTiming();
    if (!debugMode || settingsOverlayOpen) return;

    setPerfSnapshot(collector.getSnapshot(paused));
    if (!paused) return;

    const timerId = window.setInterval(() => {
      setPerfSnapshot(collector.getSnapshot(true));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [debugMode, paused, settingsOverlayOpen]);

  // F3 或 Ctrl/Cmd + Shift + D 快捷切换开发者性能监控
  useEffect(() => {
    if (settingsOverlayOpen) return;
    const handleDebugShortcut = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const isF3 = event.code === 'F3';
      const isCtrlShiftD =
        (event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyD';
      if (isF3 || isCtrlShiftD) {
        event.preventDefault();
        onToggleDebugModeRef.current?.();
      }
    };
    window.addEventListener('keydown', handleDebugShortcut);
    return () => window.removeEventListener('keydown', handleDebugShortcut);
  }, [settingsOverlayOpen]);

  const handleResume = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    hostRef.current?.resume();
  };

  const handleTogglePause = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    hostRef.current?.togglePause('user');
  };

  const handleToggleMute = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  };

  const handleCopyMapCode = () => {
    if (!hud?.mapCode) return;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(hud.mapCode).catch(() => {});
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const isMultiSeatArena = snapshot.players.length >= 3;
  const humanArenaConfigs = snapshot.players.filter((p) => p.controller !== 'ai');
  const isAiSpectate =
    snapshot.players.length > 0 &&
    snapshot.players.every((p) => p.controller === 'ai');
  const controlMode =
    snapshot.rules && typeof snapshot.rules === 'object'
      ? (snapshot.rules as Record<string, unknown>).controlMode
      : undefined;

  const primaryHumanConfig = humanArenaConfigs[0];
  const primaryHumanHud = primaryHumanConfig
    ? hud?.players.find((p) => p.slotId === primaryHumanConfig.slotId)
    : undefined;
  const primaryActiveItemKind =
    primaryHumanHud?.statusItems.find((item) => item.tone !== 'shield')?.iconKey ?? null;
  const isAbxyGamepadGame = game.virtualGamepadLayout === 'abxy';
  const virtualOverlayActive = isMobileOrTablet || desktopVirtualControlsPreview;

  const showTankVirtualControls =
    !isSoloPuzzleCanvas &&
    !isChromaRunner &&
    !isArrowSword &&
    !isAbxyGamepadGame &&
    virtualOverlayActive &&
    Boolean(primaryHumanConfig) &&
    !settingsOverlayOpen &&
    (!paused || editingFireLayout);

  const showAbxyGamepad =
    !isSoloPuzzleCanvas &&
    !isChromaRunner &&
    !isArrowSword &&
    isAbxyGamepadGame &&
    virtualOverlayActive &&
    Boolean(primaryHumanConfig) &&
    !settingsOverlayOpen &&
    !paused;

  const showChromaTouchOverlay =
    isChromaRunner &&
    virtualOverlayActive &&
    !settingsOverlayOpen &&
    !paused &&
    chromaWorld?.outcome === 'playing';

  useEffect(() => {
    if (!paused || settingsOverlayOpen) {
      setEditingFireLayout(false);
    }
  }, [paused, settingsOverlayOpen]);

  const handleToggleFullscreen = () => {
    if (isFullscreen) {
      void exitFullscreen();
    } else {
      void requestLandscapeFullscreen();
    }
  };

  const isTrainingMode = Boolean(snapshot.trainingMode && game.id === 'stickman-duel');
  const runTrainingAction = (action: (session: StickmanDuelSession) => void) => {
    const host = hostRef.current;
    if (!host || !isTrainingMode) return;
    const stickSession = host.getSession() as unknown as StickmanDuelSession;
    action(stickSession);
    setTrainingState(stickSession.getTrainingState());
    host.syncHudNow();
  };

  const runSheepAction = (action: (session: SheepMatchSession) => void) => {
    const host = hostRef.current;
    if (!host || !isSheepMatch) return;
    const sheepSession = host.getSession() as unknown as SheepMatchSession;
    action(sheepSession);
    setSheepWorld({ ...sheepSession.getWorldState() });
    setSheepHoveringTile(false);
    host.syncHudNow();
  };

  const handleFinishSheepMatch = () => {
    const host = hostRef.current;
    if (!host || !isSheepMatch) return;
    const sheepSession = host.getSession() as unknown as SheepMatchSession;
    const result = sheepSession.finishMatchAndReport();
    onMatchFinishedRef.current(result);
  };

  const runFruitSortAction = (action: (session: FruitSortSession) => void) => {
    const host = hostRef.current;
    if (!host || !isFruitSort) return;
    const sortSession = host.getSession() as unknown as FruitSortSession;
    action(sortSession);
    setFruitSortWorld({ ...sortSession.getWorldState() });
    setFruitSortHoveringTarget(false);
    host.syncHudNow();
  };

  const handleFinishFruitSortMatch = () => {
    const host = hostRef.current;
    if (!host || !isFruitSort) return;
    const sortSession = host.getSession() as unknown as FruitSortSession;
    const result = sortSession.finishMatchAndReport();
    onMatchFinishedRef.current(result);
  };

  const handleRestartChromaRunner = () => {
    const host = hostRef.current;
    if (!host || !isChromaRunner) return;
    const chromaSession = host.getSession() as unknown as ChromaRunnerSession;
    chromaSession.restart(true);
    const curWorld = chromaSession.getWorldState();
    setChromaWorld({ ...curWorld, runner: { ...curWorld.runner } });
    host.syncHudNow();
  };

  const syncArrowWorldFromSession = (arrowSession: ArrowSwordSession) => {
    const curWorld = arrowSession.getWorldState();
    setArrowWorld({
      ...curWorld,
      hero: { ...curWorld.hero },
      stats: { ...curWorld.stats },
      pendingChoices: [...curWorld.pendingChoices],
      enemies: [...curWorld.enemies],
      toast: curWorld.toast ? { ...curWorld.toast } : null,
    });
  };

  const handleArrowStepLane = (delta: -1 | 1) => {
    const host = hostRef.current;
    if (!host || !isArrowSword || paused) return;
    const arrowSession = host.getSession() as unknown as ArrowSwordSession;
    arrowSession.stepLane(delta);
  };

  const handleArrowSelectUpgrade = (choiceId: string) => {
    const host = hostRef.current;
    if (!host || !isArrowSword) return;
    const arrowSession = host.getSession() as unknown as ArrowSwordSession;
    if (arrowSession.selectUpgrade(choiceId)) {
      syncArrowWorldFromSession(arrowSession);
      host.syncHudNow();
    }
  };

  const handleRestartArrowSword = () => {
    const host = hostRef.current;
    if (!host || !isArrowSword) return;
    const arrowSession = host.getSession() as unknown as ArrowSwordSession;
    arrowSession.restart(true);
    syncArrowWorldFromSession(arrowSession);
    host.syncHudNow();
  };

  const resolveCanvasLogicalPoint = (
    clientX: number,
    clientY: number,
    mapper: (cssX: number, cssY: number, cssW: number, cssH: number) => { x: number; y: number }
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (isPortraitRotated) {
      const lp = toLogicalPoint(clientX, clientY);
      const cssX = lp.x - rect.top;
      const cssY = lp.y - (physicalWidth - rect.right);
      const cssW = Math.max(1, rect.height);
      const cssH = Math.max(1, rect.width);
      return mapper(cssX, cssY, cssW, cssH);
    }
    const cssX = clientX - rect.left;
    const cssY = clientY - rect.top;
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    return mapper(cssX, cssY, cssW, cssH);
  };

  const sheepSession =
    isSheepMatch && hostRef.current
      ? (hostRef.current.getSession() as unknown as SheepMatchSession)
      : null;
  const sheepCanUse: Record<SheepMatchToolKind, boolean> =
    sheepSession && !paused
      ? {
          remove: sheepSession.canUseTool('remove'),
          undo: sheepSession.canUseTool('undo'),
          shuffle: sheepSession.canUseTool('shuffle'),
        }
      : { remove: false, undo: false, shuffle: false };

  const fruitSortSession =
    isFruitSort && hostRef.current
      ? (hostRef.current.getSession() as unknown as FruitSortSession)
      : null;
  const fruitSortCanUndo = Boolean(fruitSortSession && !paused && fruitSortSession.canUndo());
  const fruitSortCanUnlockExtraSlot = Boolean(
    fruitSortSession && !paused && fruitSortSession.canUnlockExtraBufferSlot()
  );

  return (
    <div
      data-testid="game-viewport"
      className={`h-full w-full overflow-hidden flex flex-col bg-[#0B0D12] text-[#F3F5F8] select-none ${
        settingsOverlayOpen ? 'hidden' : ''
      }`}
    >
      {/* 咩了个咩专属顶栏 */}
      {isSheepMatch && (
        <SheepMatchTopBar
          world={sheepWorld}
          muted={muted}
          isFullscreen={isFullscreen}
          canRequestFullscreen={canRequestFullscreen}
          compact={isMobileOrTablet}
          onOpenMenu={handleTogglePause}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
          onRestartLevel={() => runSheepAction((s) => s.retryLevel(undefined, false))}
        />
      )}

      {/* 水果排对专属顶栏 */}
      {isFruitSort && (
        <FruitSortTopBar
          world={fruitSortWorld}
          muted={muted}
          isFullscreen={isFullscreen}
          canRequestFullscreen={canRequestFullscreen}
          compact={isMobileOrTablet}
          onOpenMenu={handleTogglePause}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
          onRetryDeal={() => runFruitSortAction((s) => s.retryDeal(false))}
        />
      )}

      {/* 火柴人专项练习顶栏控制台 */}
      {isTrainingMode && trainingState && (
        <StickmanTrainingConsole
          state={trainingState}
          paused={paused}
          compactDefault={isMobileOrTablet}
          onSelectDrill={(drill) => runTrainingAction((s) => s.setTrainingDrill(drill))}
          onUpdateConfig={(patch) => runTrainingAction((s) => s.updateTrainingConfig(patch))}
          onDispenseItem={(kind, mode) =>
            runTrainingAction((s) => s.dispenseTrainingItem(kind, mode))
          }
          onClearPickups={() => runTrainingAction((s) => s.clearTrainingPickups())}
          onTriggerVolley={() => runTrainingAction((s) => s.triggerTrainingVolley())}
          onResetArena={() => runTrainingAction((s) => s.resetTrainingArena(true))}
        />
      )}

      {/* 全屏主画布舞台（横屏动作对战与 3D 跑酷 100% 满屏无厚底栏） */}
      <div className="relative flex-1 min-h-0 w-full">
        {isThreeJs ? (
          <div
            ref={threeContainerRef}
            data-testid="battle-canvas"
            onPointerDown={(e) => {
              if (!isArrowSword || paused) return;
              arrowSwipeStartRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              if (!isArrowSword || paused || !arrowSwipeStartRef.current) return;
              const dx = e.clientX - arrowSwipeStartRef.current.x;
              const dy = e.clientY - arrowSwipeStartRef.current.y;
              arrowSwipeStartRef.current = null;
              if (Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                handleArrowStepLane(dx > 0 ? 1 : -1);
              }
            }}
            onPointerCancel={() => {
              arrowSwipeStartRef.current = null;
            }}
            className="absolute inset-0 block w-full h-full touch-game-surface"
          />
        ) : (
        <canvas
          ref={canvasRef}
          data-testid="battle-canvas"
          onPointerMove={(e) => {
            if (!isSoloPuzzleCanvas || paused) return;
            const host = hostRef.current;
            if (!host) return;
            if (isSheepMatch) {
              const pt = resolveCanvasLogicalPoint(
                e.clientX,
                e.clientY,
                canvasCssPointToLogical
              );
              const session = host.getSession() as unknown as SheepMatchSession;
              session.setHoverLogicalPoint(pt?.x ?? null, pt?.y ?? null);
              setSheepHoveringTile(session.getWorldState().hoverTileId !== null);
            } else if (isFruitSort) {
              const pt = resolveCanvasLogicalPoint(
                e.clientX,
                e.clientY,
                fruitSortCssPointToLogical
              );
              const session = host.getSession() as unknown as FruitSortSession;
              session.setHoverLogicalPoint(pt?.x ?? null, pt?.y ?? null);
              setFruitSortHoveringTarget(session.getWorldState().hoverTarget !== null);
            }
          }}
          onPointerLeave={() => {
            if (!isSoloPuzzleCanvas) return;
            const host = hostRef.current;
            if (!host) return;
            if (isSheepMatch) {
              const session = host.getSession() as unknown as SheepMatchSession;
              session.setHoverLogicalPoint(null, null);
              setSheepHoveringTile(false);
            } else if (isFruitSort) {
              const session = host.getSession() as unknown as FruitSortSession;
              session.setHoverLogicalPoint(null, null);
              setFruitSortHoveringTarget(false);
            }
          }}
          onPointerDown={(e) => {
            if (!isSoloPuzzleCanvas || paused) return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            const host = hostRef.current;
            if (!host) return;
            if (isSheepMatch) {
              const pt = resolveCanvasLogicalPoint(
                e.clientX,
                e.clientY,
                canvasCssPointToLogical
              );
              if (!pt) return;
              const session = host.getSession() as unknown as SheepMatchSession;
              if (session.clickAtLogical(pt.x, pt.y)) {
                setSheepWorld({ ...session.getWorldState() });
                setSheepHoveringTile(false);
                host.syncHudNow();
              }
            } else if (isFruitSort) {
              const pt = resolveCanvasLogicalPoint(
                e.clientX,
                e.clientY,
                fruitSortCssPointToLogical
              );
              if (!pt) return;
              const session = host.getSession() as unknown as FruitSortSession;
              session.clickAtLogical(pt.x, pt.y);
              setFruitSortWorld({ ...session.getWorldState() });
              host.syncHudNow();
            }
          }}
          className={`absolute inset-0 block w-full h-full touch-game-surface ${
            ((isSheepMatch && sheepHoveringTile) ||
              (isFruitSort && fruitSortHoveringTarget)) &&
            !paused
              ? 'cursor-pointer'
              : ''
          }`}
        />
        )}

        {/* 开发者调试性能监控面板 */}
        {debugMode && (
          <div className="pointer-events-none absolute top-14 left-2.5 z-20 w-[156px]">
            <DevPerfOverlay
              embedded
              snapshot={perfSnapshot}
              onClose={() => onToggleDebugMode?.()}
            />
          </div>
        )}

        {/* 光能跃迁 3D 跑酷专属顶栏与左右半屏快触层 */}
        {isChromaRunner && (
          <>
            <ChromaRunnerTopHud
              world={chromaWorld}
              fps={liveFps}
              isDesktop={!isMobileOrTablet}
              virtualPreviewActive={desktopVirtualControlsPreview}
              muted={muted}
              isFullscreen={isFullscreen}
              canRequestFullscreen={canRequestFullscreen}
              onToggleVirtualPreview={() =>
                setDesktopVirtualControlsPreview(!desktopVirtualControlsPreview)
              }
              onToggleMute={handleToggleMute}
              onToggleFullscreen={handleToggleFullscreen}
              onTogglePause={handleTogglePause}
            />

            {showChromaTouchOverlay && chromaWorld && (
              <ChromaRunnerTouchOverlay
                polarity={chromaWorld.runner.color}
                jumpsRemaining={chromaWorld.runner.jumpsRemaining}
                isAirborne={!chromaWorld.runner.grounded}
                opacityPercent={
                  isMobileOrTablet ? virtualControlsOpacity : Math.max(60, virtualControlsOpacity)
                }
                onActionChange={(actionId, pressed) =>
                  hostRef.current?.setVirtualActionPressed(actionId, pressed, false)
                }
              />
            )}

            {!isMobileOrTablet &&
              !desktopVirtualControlsPreview &&
              !paused &&
              chromaWorld?.outcome === 'playing' && (
                <ChromaRunnerDesktopHint polarity={chromaWorld.runner.color} />
              )}

            {!paused && chromaWorld && chromaWorld.outcome !== 'playing' && (
              <ChromaRunnerOutcomeOverlay
                world={chromaWorld}
                onRetry={handleRestartChromaRunner}
                onExitToHub={onExitToSetup}
              />
            )}
          </>
        )}

        {/* 箭箭剑 3D 竖屏肉鸽专属 HUD 与升级 3 选 1 弹窗 */}
        {isArrowSword && (
          <ArrowSwordHud
            world={arrowWorld}
            fps={liveFps}
            muted={muted}
            isFullscreen={isFullscreen}
            canRequestFullscreen={canRequestFullscreen}
            isDesktop={!isMobileOrTablet}
            onStepLane={handleArrowStepLane}
            onSelectUpgrade={handleArrowSelectUpgrade}
            onToggleMute={handleToggleMute}
            onToggleFullscreen={handleToggleFullscreen}
            onTogglePause={handleTogglePause}
            onRestart={handleRestartArrowSword}
            onExitToHub={onExitToSetup}
          />
        )}

        {/* 统一全屏电竞悬浮 HUD（横屏动作对战游戏在移动端与桌面端共用） */}
        {!isSoloPuzzleCanvas && !isChromaRunner && !isArrowSword && (
          <MobileArenaHud
            hud={hud}
            snapshot={snapshot as MatchLaunchSnapshot<unknown>}
            botStatuses={botStatuses}
            isMultiSeatArena={isMultiSeatArena}
            isAiSpectate={isAiSpectate}
            isDesktop={!isMobileOrTablet}
            showVirtualToggle={!isMobileOrTablet && Boolean(primaryHumanConfig)}
            virtualPreviewActive={desktopVirtualControlsPreview}
            controlMode={controlMode}
            isTrainingMode={isTrainingMode}
            paused={paused}
            muted={muted}
            copiedCode={copiedCode}
            isFullscreen={isFullscreen}
            canRequestFullscreen={canRequestFullscreen}
            editingLayout={editingFireLayout}
            onToggleVirtualPreview={() =>
              setDesktopVirtualControlsPreview(!desktopVirtualControlsPreview)
            }
            onToggleMute={handleToggleMute}
            onToggleFullscreen={handleToggleFullscreen}
            onTogglePause={handleTogglePause}
            onCopyMapCode={handleCopyMapCode}
          />
        )}

        {/* 咩了个咩过关/失败/通关弹窗 */}
        {isSheepMatch && !paused && sheepWorld && sheepWorld.outcome !== 'playing' && (
          <SheepMatchOutcomeOverlay
            world={sheepWorld}
            onAdvanceToLevel2={() => runSheepAction((s) => s.advanceToLevel2())}
            onRetryCurrentLevel={() =>
              runSheepAction((s) => s.retryLevel(undefined, sheepWorld.outcome === 'victory'))
            }
            onRestartFromLevel1={() => runSheepAction((s) => s.retryLevel(1, true))}
            onFinishToResults={handleFinishSheepMatch}
          />
        )}

        {/* 水果排对通关/死局弹窗 */}
        {isFruitSort && !paused && fruitSortWorld && fruitSortWorld.outcome !== 'playing' && (
          <FruitSortOutcomeOverlay
            world={fruitSortWorld}
            canUndo={fruitSortCanUndo}
            canUnlockExtraSlot={fruitSortCanUnlockExtraSlot}
            onUnlockExtraSlot={() => runFruitSortAction((s) => s.unlockExtraBufferSlot())}
            onUndoLast={() => runFruitSortAction((s) => s.undoLastMove())}
            onRetrySameDeal={() => runFruitSortAction((s) => s.retryDeal(false))}
            onStartFreshDeal={() => runFruitSortAction((s) => s.retryDeal(true))}
            onFinishToResults={handleFinishFruitSortMatch}
          />
        )}

        {/* 坦克大战：主流手游风左浮动摇杆 + 右下主开火锚点（手机自动开启，桌面可一键预览） */}
        {showTankVirtualControls && (
          <VirtualControls
            playerColorHex={primaryHumanConfig?.colorHex}
            activeItemKind={primaryActiveItemKind}
            opacityPercent={
              isMobileOrTablet ? virtualControlsOpacity : Math.max(60, virtualControlsOpacity)
            }
            fireButtonPos={fireButtonPos}
            editingLayout={editingFireLayout}
            onMoveStickChange={(x, y, mag) => hostRef.current?.setVirtualMoveStick(x, y, mag)}
            onFireChange={(pressed) => hostRef.current?.setVirtualFirePressed(pressed)}
            onFireButtonPosChange={setFireButtonPos}
            onResetFireButtonPos={() => setFireButtonPos(null)}
            onDoneEditingLayout={() => setEditingFireLayout(false)}
          />
        )}

        {/* 火柴人决斗：王者荣耀式左浮动摇杆 + 右下 4+1 扇形技能轮盘（含独立下蹲键） */}
        {showAbxyGamepad && (
          <VirtualGamepadAbxy
            playerColorHex={primaryHumanConfig?.colorHex}
            weaponKind={primaryHumanHud?.weaponKind ?? null}
            weaponLabel={primaryHumanHud?.weaponLabel}
            weaponCount={primaryHumanHud?.weaponCount}
            nearbyPickupLabel={primaryHumanHud?.nearbyPickupLabel ?? null}
            opacityPercent={
              isMobileOrTablet ? virtualControlsOpacity : Math.max(60, virtualControlsOpacity)
            }
            onMoveStickChange={(x, y, mag) => hostRef.current?.setVirtualMoveStick(x, y, mag)}
            onActionChange={(actionId, pressed) =>
              hostRef.current?.setVirtualActionPressed(actionId, pressed, false)
            }
          />
        )}

        {/* 回合开战 3-2-1 倒数层（零 backdrop-blur） */}
        {!paused && hud?.phase === 'countdown' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="px-10 py-6 rounded-2xl bg-[#0B0D12]/90 border border-white/15 text-center shadow-2xl">
              <div className="text-xs font-semibold text-[#94A0B8] tracking-wide">
                第 {hud.roundNumber} 回合 · 准备开战
              </div>
              <div className="font-display text-6xl font-extrabold font-mono-num text-[#F5A524] mt-1 leading-none">
                {Math.max(1, Math.ceil(hud.countdownSeconds))}
              </div>
            </div>
          </div>
        )}

        {/* 回合结束结算横幅 */}
        {!paused && hud?.roundBanner && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="px-9 py-6 rounded-2xl bg-[#141822]/95 border border-white/16 text-center shadow-2xl min-w-[300px]">
              <div className="text-xs font-semibold text-[#94A0B8]">
                第 {hud.roundBanner.roundNumber} 回合结束
              </div>
              <div
                className="font-display text-2xl font-extrabold mt-1"
                style={{
                  color: hud.roundBanner.winnerColor ?? '#F3F5F8',
                }}
              >
                {hud.roundBanner.reason}
              </div>
              <div className="text-xs font-mono-num text-[#94A0B8] mt-2">
                {Math.max(1, Math.ceil(hud.roundBanner.nextRoundInSeconds))} 秒后进入下一回合
              </div>
            </div>
          </div>
        )}

        {/* 暂停模态框 */}
        {paused && !editingFireLayout && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="已暂停"
            className="absolute inset-0 z-40 bg-black/68 flex items-center justify-center p-3 sm:p-6"
          >
            <div className="w-full max-w-sm max-h-[94%] overflow-y-auto bg-[#141822] border border-white/14 text-[#F3F5F8] rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4">
              <div className="text-center space-y-1">
                <h2 className="font-display text-2xl font-extrabold text-white">
                  {isTrainingMode ? '练习已暂停' : '已暂停'}
                </h2>
                <p className="text-xs text-[#94A0B8]">
                  {pauseReason === 'background'
                    ? '页面切入后台已自动暂停'
                    : isTrainingMode
                    ? '道场模拟与发球机已冻结'
                    : isSoloPuzzleCanvas
                    ? '闯关计时与牌面已冻结'
                    : '计时与战场模拟均已冻结'}
                </p>
              </div>

              {hud && (
                <div
                  className={`grid ${
                    hud.players.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  } gap-2 py-2.5 border-y border-white/10`}
                >
                  {hud.players.map((p) => (
                    <div
                      key={p.slotId}
                      className="flex items-center justify-between px-3 py-1.5 bg-white/6 rounded-lg"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold text-[#F3F5F8] truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: p.colorHex }}
                        />
                        {p.displayName}
                      </span>
                      <span className="font-mono-num text-base font-extrabold text-white">
                        {isSoloPuzzleCanvas ? `${p.score}%` : p.score}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {!isAiSpectate && !isSoloPuzzleCanvas && !isArrowSword && Boolean(primaryHumanConfig) && (
                <div className="px-3.5 py-3 bg-[#0E121A] border border-white/10 rounded-xl space-y-3">
                  {!isMobileOrTablet && (
                    <button
                      type="button"
                      onClick={() =>
                        setDesktopVirtualControlsPreview(!desktopVirtualControlsPreview)
                      }
                      className={`w-full min-h-[40px] px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        desktopVirtualControlsPreview
                          ? 'bg-[#F5A524] text-[#0B0D12]'
                          : 'bg-white/8 hover:bg-white/14 text-[#F3F5F8] border border-white/12'
                      }`}
                    >
                      <Gamepad2 className="w-4 h-4" aria-hidden="true" />
                      {desktopVirtualControlsPreview
                        ? '关闭触屏按键预览'
                        : '开启手游触屏按键预览'}
                    </button>
                  )}

                  {virtualOverlayActive && (
                    <AppSlider
                      label="虚拟按键透明度"
                      value={virtualControlsOpacity}
                      min={10}
                      max={80}
                      step={5}
                      unit="%"
                      onChange={setVirtualControlsOpacity}
                    />
                  )}

                  {!isAbxyGamepadGame && !isChromaRunner && virtualOverlayActive && (
                    <button
                      type="button"
                      onClick={() => setEditingFireLayout(true)}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F8] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Move className="w-3.5 h-3.5 text-[#F5A524]" aria-hidden="true" />
                      拖动调整开火键位置
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onPress={handleResume}
                  className="min-h-[46px] font-extrabold !rounded-xl !bg-[#F5A524] !text-[#0B0D12]"
                >
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  {isSoloPuzzleCanvas
                    ? '继续闯关（Esc）'
                    : isChromaRunner
                    ? '继续跑酷（Esc）'
                    : isArrowSword
                    ? '继续征途（Esc）'
                    : '继续对战（Esc）'}
                </Button>

                <div className="grid grid-cols-3 gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="pause-return-setup-btn"
                    onClick={onExitToSetup}
                    className="min-h-[42px] px-2 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-bold text-[#F3F5F8] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    游戏大厅
                  </button>
                  <button
                    type="button"
                    data-testid="pause-settings-btn"
                    onClick={onOpenSettingsFromPause}
                    className="min-h-[42px] px-2 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-bold text-[#F3F5F8] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    设置
                  </button>
                  <button
                    type="button"
                    data-testid="pause-exit-lobby-btn"
                    onClick={onExitToLobby}
                    className="min-h-[42px] px-2 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-bold text-[#F3F5F8] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    主大厅
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 咩了个咩专属底部道具与 AI 代打栏 */}
      {isSheepMatch && (
        <SheepMatchBottomTools
          world={sheepWorld}
          canUse={sheepCanUse}
          compact={isMobileOrTablet}
          onUseTool={(tool) => runSheepAction((s) => s.useTool(tool))}
          onToggleAiPlay={() => runSheepAction((s) => s.toggleAiAutoPlay())}
        />
      )}

      {/* 水果排对专属底部操作栏 */}
      {isFruitSort && (
        <FruitSortBottomBar
          world={fruitSortWorld}
          canUndo={fruitSortCanUndo}
          canUnlockExtraSlot={fruitSortCanUnlockExtraSlot}
          compact={isMobileOrTablet}
          onUndo={() => runFruitSortAction((s) => s.undoLastMove())}
          onHint={() => runFruitSortAction((s) => s.triggerHint())}
          onToggleAiPlay={() => runFruitSortAction((s) => s.toggleAiAutoPlay())}
          onUnlockExtraSlot={() => runFruitSortAction((s) => s.unlockExtraBufferSlot())}
          onNewDeal={() => runFruitSortAction((s) => s.retryDeal(true))}
        />
      )}
    </div>
  );
}
