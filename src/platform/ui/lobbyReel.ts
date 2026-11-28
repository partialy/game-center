import type { GameDefinition, GameOrientation } from '../games/contracts';

export type LobbyPreviewKind =
  | 'tank-battle'
  | 'stickman-duel'
  | 'sheep-match'
  | 'fruit-sort'
  | 'orbital-pong'
  | 'gravity-labyrinth';

export interface LobbyGameHighlight {
  label: string;
  value: string;
}

export interface LobbyCatalogEntry {
  id: string;
  title: string;
  englishSubtitle: string;
  statusText: string;
  playable: boolean;
  orientation: GameOrientation;
  metaItems: string[];
  description: string;
  highlights: LobbyGameHighlight[];
  controlsSummary: string;
  thumbnailUrl: string;
  imageObjectPosition?: string;
  fallbackGradient: string;
  accentHex: string;
  previewKind: LobbyPreviewKind;
}

export const REEL_ITEM_HEIGHT_PX = 104;
export const REEL_ITEM_GAP_PX = 20;
export const REEL_ITEM_PITCH_PX = REEL_ITEM_HEIGHT_PX + REEL_ITEM_GAP_PX;

const TANK_THUMB = '/src/assets/images/thumb_tank_battle_1795598368966.jpg';
const STICKMAN_THUMB = '/src/assets/images/thumb_stickman_duel_1795598370156.jpg';
const SHEEP_THUMB = '/src/assets/images/thumb_sheep_match_1795847466224.jpg';
const FRUIT_SORT_THUMB = '/src/assets/images/fruit_sort_cover_1795879014381.jpg';
const PONG_THUMB = '/src/assets/images/thumb_orbital_pong_1795598370581.jpg';
const LABYRINTH_THUMB = '/src/assets/images/thumb_gravity_labyrinth_1795598372528.jpg';

const UPCOMING_SHOWCASE_ENTRIES: LobbyCatalogEntry[] = [
  {
    id: 'stickman-duel',
    title: '星渊火柴人决斗',
    englishSubtitle: 'Astral Stickman Duel',
    statusText: '开发中预览',
    playable: false,
    orientation: 'landscape',
    metaItems: ['横屏对战', '2 人同屏', '光刃格挡反击'],
    description:
      '两位星光武者在漂浮黑曜石平台上展开高速近身拼刀。把握冲刺无敌帧与弹反时机，将对手击落星渊或瞬间终结。',
    highlights: [
      { label: '核心机制', value: '光刃连斩、精准弹反与空中二段冲刺' },
      { label: '控制方式', value: '双人同屏键盘移动、跳跃与轻重攻击' },
      { label: '战场演化', value: '随回合坍塌的浮空陨石平台与能量补给' },
    ],
    controlsSummary: '演示动画 · 空中光刃拼杀与陨石浮台机动',
    thumbnailUrl: STICKMAN_THUMB,
    fallbackGradient: 'linear-gradient(135deg, #0E1F45 0%, #1C1338 55%, #3B2314 100%)',
    accentHex: '#38BDF8',
    previewKind: 'stickman-duel',
  },
  {
    id: 'orbital-pong',
    title: '星环轨道弹球',
    englishSubtitle: 'Orbital Comet Rally',
    statusText: '开发中预览',
    playable: false,
    orientation: 'landscape',
    metaItems: ['横屏对战', '360° 环形球场', '蓄力弧线抽球'],
    description:
      '在星象仪般的深空环形轨道中操控光弧挡板，迎击高速加速的彗星能量球。切线擦球可打出诡异弯曲轨道，压迫对手防线。',
    highlights: [
      { label: '核心机制', value: '环形轨面反弹、彗星充能加速与弧线切削' },
      { label: '控制方式', value: '左右轨道滑移 + 一键脉冲蓄力击球' },
      { label: '节奏特色', value: '单局 90 秒快节奏攻防，连击触发引力井偏移' },
    ],
    controlsSummary: '演示动画 · 环形轨道双弧挡板彗星对拉',
    thumbnailUrl: PONG_THUMB,
    fallbackGradient: 'linear-gradient(135deg, #101A3B 0%, #1A2452 50%, #3E2C12 100%)',
    accentHex: '#F5C469',
    previewKind: 'orbital-pong',
  },
  {
    id: 'gravity-labyrinth',
    title: '引力星环迷阵',
    englishSubtitle: 'Gravity Ring Labyrinth',
    statusText: '开发中预览',
    playable: false,
    orientation: 'landscape',
    metaItems: ['横屏对战', '动态旋转环道', '信标争夺竞速'],
    description:
      '驾驶星光侦察机穿梭于缓缓错位旋转的同心金属环道。抢先激活中央引力信标并开启脉冲闸门，用地形位移封锁对手路线。',
    highlights: [
      { label: '核心机制', value: '三层同心旋转迷宫、信标充能与电磁闸门切换' },
      { label: '控制方式', value: '全向推进器飞行 + 引力脉冲干扰' },
      { label: '策略深度', value: '实时预判环道缺口对齐时机，博弈捷径与拦截' },
    ],
    controlsSummary: '演示动画 · 同心旋转星环与双机信标竞逐',
    thumbnailUrl: LABYRINTH_THUMB,
    fallbackGradient: 'linear-gradient(135deg, #0A1B2E 0%, #102B42 52%, #2C2111 100%)',
    accentHex: '#22D3EE',
    previewKind: 'gravity-labyrinth',
  },
];

/** 将平台已注册可玩游戏与大厅扩展预览目录组合为游戏画廊清单 */
export function buildLobbyCatalog(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  games: GameDefinition<any, any>[]
): LobbyCatalogEntry[] {
  const registeredEntries: LobbyCatalogEntry[] = games.map((game) => {
    const orientation: GameOrientation = game.orientation ?? 'landscape';

    if (game.id === 'tank-battle') {
      return {
        id: game.id,
        title: game.name,
        englishSubtitle: 'Tactical Maze Tank Arena',
        statusText: '现已可玩',
        playable: true,
        orientation,
        metaItems: ['横屏对战', '2–8 席', '7 种战术道具', '支持 AI 工坊'],
        description:
          '在全连通随机迷宫中展开装甲坦克对决。利用墙面弹道反弹、普通弹空中抵消与独立护盾进攻槽，支持五档内置 AI 与 8 席混战。',
        highlights: [
          { label: '核心玩法', value: '墙体折射弹道、激光穿透、破片霰弹与隐身伏击' },
          { label: '操控模式', value: '360° 虚拟摇杆开火与桌面直觉/经典双模式切换' },
          { label: 'AI 生态', value: '内置五档 AI（含 Lv.5 终极 Boss）与自定义脚本工坊' },
        ],
        controlsSummary: '实机演算 · P1 WASD + 空格 · 触屏 360° 摇杆 + 开火',
        thumbnailUrl: TANK_THUMB,
        fallbackGradient: 'linear-gradient(135deg, #1E1B2E 0%, #15233D 55%, #3B181A 100%)',
        accentHex: '#F59E0B',
        previewKind: 'tank-battle',
      };
    }

    if (game.id === 'stickman-duel') {
      return {
        id: game.id,
        title: game.name,
        englishSubtitle: 'Astral Stickman Duel',
        statusText: '现已可玩',
        playable: true,
        orientation,
        metaItems: ['横屏格斗', '2–8 席', '可破坏地形', '扇形技能轮盘'],
        description:
          '在可炸毁砖块与单向短平台构成的 2D 竞技场中展开硬核火柴人血条格斗。支持下蹲躲拳、空手自动拾武、长剑斩弹与多种重火力。',
        highlights: [
          { label: '武器军械', value: '可斩弹长剑、手枪、猎枪、火箭筒、碎片手雷与血包' },
          { label: '主流操控', value: '左浮动摇杆 + 右下扇形技能轮盘（主攻/飞踢/跳跃/下蹲/换武）' },
          { label: '多元模式', value: '单人五档 AI、双人同屏、多席乱斗与道场练习全覆盖' },
        ],
        controlsSummary: '实机演算 · P1 WASD+JKL/空格 · 触屏扇形技能轮盘',
        thumbnailUrl: STICKMAN_THUMB,
        fallbackGradient: 'linear-gradient(135deg, #0E1F45 0%, #1C1338 55%, #3B2314 100%)',
        accentHex: '#38BDF8',
        previewKind: 'stickman-duel',
      };
    }

    if (game.id === 'sheep-match') {
      return {
        id: game.id,
        title: game.name,
        englishSubtitle: 'Fruit Trio Stack Match',
        statusText: '现已可玩',
        playable: true,
        orientation,
        metaItems: ['竖屏益智', '单人挑战', '水果三合一', 'AI 逐步代打'],
        description:
          '简约水果家族三合一叠牌消除挑战。第 1 关轻松热身上手，第 2 关迎来深层交错叠牌与盲盒堆的极限考验，支持道具破局与 AI 随时接管。',
        highlights: [
          { label: '核心玩法', value: '点击未遮挡水果牌送入 7 格木槽，三张同款自动消除' },
          { label: '关卡设计', value: '第 1 关轻松入门，第 2 关 225 张深层叠牌＋左右盲盒堆' },
          { label: '道具与代打', value: '移出 / 撤回 / 洗牌三大道具 + 一键 AI 逐步代打与暂停' },
        ],
        controlsSummary: '自然竖屏 · 单手点选消除 · 支持道具与 AI 代打',
        thumbnailUrl: SHEEP_THUMB,
        fallbackGradient: 'linear-gradient(135deg, #1E3314 0%, #2C4A1B 55%, #162410 100%)',
        accentHex: '#84CC16',
        previewKind: 'sheep-match',
      };
    }

    if (game.id === 'fruit-sort') {
      return {
        id: game.id,
        title: game.name,
        englishSubtitle: 'Fruit Column Sort',
        statusText: '现已可玩',
        playable: true,
        orientation,
        metaItems: ['竖屏益智', '单人挑战', '最高 10 格卡槽', 'AI 脚本代打'],
        description:
          '10 列竖排水果卡牌分类谜题！9 种水果共 90 张牌铺满 10 列，支持自定义初始与最大暂存卡槽（最高 10 格），遇死局可额外开槽破局。',
        highlights: [
          { label: '弹性卡槽', value: '自由配置初始与最大卡槽（1～10 格），死局一键额外开槽' },
          { label: '翻牌与连移', value: '列顶连续同款明牌可整段挪动，挪走后下方 ？ 牌自动翻开' },
          { label: 'AI 代打', value: '一键启动脚本逐步托管局面，随时点击「停止代打」切回手动' },
        ],
        controlsSummary: '自然竖屏 · 单手归类 10 列水果 · 支持撤回、提示与 AI 代打',
        thumbnailUrl: FRUIT_SORT_THUMB,
        imageObjectPosition: '76% center',
        fallbackGradient: 'linear-gradient(135deg, #141B2D 0%, #1E293B 55%, #312E81 100%)',
        accentHex: '#F97316',
        previewKind: 'fruit-sort',
      };
    }

    return {
      id: game.id,
      title: game.name,
      englishSubtitle: 'Local Arena Game',
      statusText: '现已可玩',
      playable: true,
      orientation,
      metaItems: [orientation === 'portrait' ? '竖屏益智' : '横屏对战', `${game.minPlayers} 人起`],
      description: game.description,
      highlights: [
        { label: '对战方式', value: '本地同屏竞技' },
        { label: '配置支持', value: '支持规则预设与自定义按键' },
        { label: '即刻开玩', value: '进入游戏大厅一键开局' },
      ],
      controlsSummary: '本地竞技',
      thumbnailUrl: TANK_THUMB,
      fallbackGradient: 'linear-gradient(135deg, #121B33 0%, #1F2A44 100%)',
      accentHex: '#7DD3FC',
      previewKind: 'tank-battle',
    };
  });

  const existingIds = new Set(registeredEntries.map((item) => item.id));
  const extras = UPCOMING_SHOWCASE_ENTRIES.filter((item) => !existingIds.has(item.id));
  return [...registeredEntries, ...extras];
}

export function clampReelIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.trunc(index)));
}

export function stepReelIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return clampReelIndex(current + delta, count);
}

/**
 * 计算竖排录像带轨道的垂直位移（px）：
 * 轨道起点位于容器垂直中线处，偏移 `-activeIndex * itemPitchPx` 即可让当前项精准落入中央方框。
 */
export function computeReelTrackOffset(
  activeIndex: number,
  itemPitchPx = REEL_ITEM_PITCH_PX
): number {
  return activeIndex === 0 ? 0 : -activeIndex * itemPitchPx;
}

/**
 * 鼠标滚轮 / 触控板累计阈值步进算法：
 * 既能让普通鼠标滚轮一格即切换一项，又能避免触控板惯性微滚动连续跳过多项。
 */
export function computeWheelStep(
  accumulatedDelta: number,
  incomingDeltaY: number,
  threshold = 36
): { step: -1 | 0 | 1; nextAccumulated: number } {
  if (!Number.isFinite(incomingDeltaY) || incomingDeltaY === 0) {
    return { step: 0, nextAccumulated: accumulatedDelta };
  }
  // 反向滚动时重置累计，确保反向切屏响应干脆
  const base =
    accumulatedDelta !== 0 && Math.sign(accumulatedDelta) !== Math.sign(incomingDeltaY)
      ? 0
      : accumulatedDelta;
  const sum = base + incomingDeltaY;
  if (sum >= threshold) {
    return { step: 1, nextAccumulated: 0 };
  }
  if (sum <= -threshold) {
    return { step: -1, nextAccumulated: 0 };
  }
  return { step: 0, nextAccumulated: sum };
}
