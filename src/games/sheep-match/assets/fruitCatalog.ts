import type { FruitKind } from '../types';

export interface FruitMeta {
  kind: FruitKind;
  label: string;
  accentColor: string;
}

/** 纯数据水果家族目录（不依赖浏览器/Vite 资源导入，供模拟层与测试直接引用） */
export const FRUIT_CATALOG: FruitMeta[] = [
  { kind: 'apple', label: '红苹果', accentColor: '#F0473A' },
  { kind: 'banana', label: '甜香蕉', accentColor: '#F8D23A' },
  { kind: 'strawberry', label: '草莓', accentColor: '#FF4B63' },
  { kind: 'watermelon', label: '大西瓜', accentColor: '#FA5252' },
  { kind: 'grape', label: '紫葡萄', accentColor: '#9D5CE6' },
  { kind: 'orange', label: '香橙', accentColor: '#FF922B' },
  { kind: 'peach', label: '水蜜桃', accentColor: '#FF8FA3' },
  { kind: 'pineapple', label: '菠萝', accentColor: '#F9BD24' },
  { kind: 'cherry', label: '樱桃', accentColor: '#E63946' },
  { kind: 'lemon', label: '柠檬', accentColor: '#FBE046' },
  { kind: 'kiwi', label: '猕猴桃', accentColor: '#82D647' },
  { kind: 'blueberry', label: '蓝莓', accentColor: '#4669E8' },
  { kind: 'pear', label: '鸭梨', accentColor: '#CFE85C' },
  { kind: 'mango', label: '芒果', accentColor: '#FFB028' },
  { kind: 'avocado', label: '牛油果', accentColor: '#46A844' },
  { kind: 'coconut', label: '椰子', accentColor: '#8C5430' },
];

export const FRUIT_META_BY_KIND: Record<FruitKind, FruitMeta> = Object.fromEntries(
  FRUIT_CATALOG.map((item) => [item.kind, item])
) as Record<FruitKind, FruitMeta>;
