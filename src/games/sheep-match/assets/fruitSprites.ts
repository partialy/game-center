import appleUrl from '../../../assets/sheep-match/apple.svg?url';
import avocadoUrl from '../../../assets/sheep-match/avocado.svg?url';
import bananaUrl from '../../../assets/sheep-match/banana.svg?url';
import blueberryUrl from '../../../assets/sheep-match/blueberry.svg?url';
import cherryUrl from '../../../assets/sheep-match/cherry.svg?url';
import coconutUrl from '../../../assets/sheep-match/coconut.svg?url';
import grapeUrl from '../../../assets/sheep-match/grape.svg?url';
import kiwiUrl from '../../../assets/sheep-match/kiwi.svg?url';
import lemonUrl from '../../../assets/sheep-match/lemon.svg?url';
import mangoUrl from '../../../assets/sheep-match/mango.svg?url';
import orangeUrl from '../../../assets/sheep-match/orange.svg?url';
import peachUrl from '../../../assets/sheep-match/peach.svg?url';
import pearUrl from '../../../assets/sheep-match/pear.svg?url';
import pineappleUrl from '../../../assets/sheep-match/pineapple.svg?url';
import strawberryUrl from '../../../assets/sheep-match/strawberry.svg?url';
import watermelonUrl from '../../../assets/sheep-match/watermelon.svg?url';
import type { FruitKind } from '../types';
import { FRUIT_CATALOG, FRUIT_META_BY_KIND, type FruitMeta } from './fruitCatalog';

export { FRUIT_CATALOG, FRUIT_META_BY_KIND, type FruitMeta };

/**
 * 水果家族素材映射表：
 * 如需替换自定义图片（PNG/WebP/SVG），直接替换 src/assets/sheep-match/ 下对应文件即可。
 */
export const FRUIT_SPRITE_URLS: Record<FruitKind, string> = {
  apple: appleUrl,
  banana: bananaUrl,
  strawberry: strawberryUrl,
  watermelon: watermelonUrl,
  grape: grapeUrl,
  orange: orangeUrl,
  peach: peachUrl,
  pineapple: pineappleUrl,
  cherry: cherryUrl,
  lemon: lemonUrl,
  kiwi: kiwiUrl,
  blueberry: blueberryUrl,
  pear: pearUrl,
  mango: mangoUrl,
  avocado: avocadoUrl,
  coconut: coconutUrl,
};

const SPRITE_RASTER_SIZE = 128;
const imageCache = new Map<FruitKind, HTMLImageElement>();
const bitmapCache = new Map<FruitKind, HTMLCanvasElement>();

function bakeSvgToOffscreenCanvas(kind: FruitKind, img: HTMLImageElement): void {
  if (typeof document === 'undefined' || bitmapCache.has(kind)) return;
  if (!img.complete || img.naturalWidth <= 0) return;
  const off = document.createElement('canvas');
  off.width = SPRITE_RASTER_SIZE;
  off.height = SPRITE_RASTER_SIZE;
  const octx = off.getContext('2d');
  if (!octx) return;
  octx.drawImage(img, 0, 0, SPRITE_RASTER_SIZE, SPRITE_RASTER_SIZE);
  bitmapCache.set(kind, off);
}

function ensureFruitImage(kind: FruitKind): HTMLImageElement {
  let img = imageCache.get(kind);
  if (!img) {
    img = new Image();
    img.onload = () => bakeSvgToOffscreenCanvas(kind, img!);
    img.src = FRUIT_SPRITE_URLS[kind];
    imageCache.set(kind, img);
  }
  if (img.complete && img.naturalWidth > 0 && !bitmapCache.has(kind)) {
    bakeSvgToOffscreenCanvas(kind, img);
  }
  return img;
}

/** 预加载全部水果图标并离线光栅化为 128×128 Canvas 位图，避免每帧重复解析 SVG */
export function preloadFruitSprites(): void {
  if (typeof Image === 'undefined') return;
  for (const item of FRUIT_CATALOG) {
    ensureFruitImage(item.kind);
  }
}

export function getFruitImage(kind: FruitKind): CanvasImageSource | null {
  if (typeof Image === 'undefined') return null;
  const img = ensureFruitImage(kind);
  const cachedBitmap = bitmapCache.get(kind);
  if (cachedBitmap) return cachedBitmap;
  return img.complete && img.naturalWidth > 0 ? img : null;
}
