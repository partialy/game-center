import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveFallbackCategory,
  resolveVisibleSettingsCategories,
} from './gameSettingsLogic';

test('战斗类多规则游戏（坦克大战）显示全部 8 个真实设置分类', () => {
  const cats = resolveVisibleSettingsCategories({
    id: 'tank-battle',
    maxPlayers: 8,
    ruleGroups: [
      { id: 'match', title: '赛制', description: '' },
      { id: 'map', title: '地图', description: '' },
      { id: 'combat', title: '火力', description: '' },
      { id: 'advanced', title: '手感', description: '' },
      { id: 'drops', title: '掉落', description: '' },
    ],
  });
  assert.deepEqual(
    cats.map((c) => c.id),
    ['basic', 'appearance', 'gameplay', 'map', 'items', 'controls', 'audio', 'data']
  );
});

test('单人益智类游戏（咩了个咩）自动隐藏无规则的战斗/地图/道具页签', () => {
  const cats = resolveVisibleSettingsCategories({
    id: 'sheep-match',
    maxPlayers: 1,
    ruleGroups: [{ id: 'match', title: '关卡设置', description: '' }],
  });
  assert.deepEqual(
    cats.map((c) => c.id),
    ['basic', 'appearance', 'controls', 'audio', 'data']
  );
  // 从战斗类切到单人益智类时，不可用页签安全回退至基础页签
  assert.equal(resolveFallbackCategory('gameplay', cats), 'basic');
  assert.equal(resolveFallbackCategory('audio', cats), 'audio');
});
