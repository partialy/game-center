import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFanArcCluster,
  resolvePreferredOrientation,
  shouldRotateViewport,
} from './orientationLogic';

test('1. 主大厅固定横屏，游戏大厅与游玩界面按游戏方向自动切换横/竖屏', () => {
  assert.equal(resolvePreferredOrientation('lobby', 'landscape'), 'landscape');
  assert.equal(resolvePreferredOrientation('lobby', 'portrait'), 'landscape');

  // 横屏游戏（坦克大战、火柴人）
  assert.equal(resolvePreferredOrientation('setup', 'landscape'), 'landscape');
  assert.equal(resolvePreferredOrientation('battle', 'landscape'), 'landscape');
  assert.equal(resolvePreferredOrientation('settings', 'landscape'), 'landscape');
  assert.equal(resolvePreferredOrientation('results', 'landscape'), 'landscape');

  // 竖屏游戏（咩了个咩、水果排对）
  assert.equal(resolvePreferredOrientation('setup', 'portrait'), 'portrait');
  assert.equal(resolvePreferredOrientation('battle', 'portrait'), 'portrait');
  assert.equal(resolvePreferredOrientation('settings', 'portrait'), 'portrait');
  assert.equal(resolvePreferredOrientation('results', 'portrait'), 'portrait');
});

test('2. 移动端竖持仅在期望横屏时施加 90° 旋转，进入竖屏游戏自动恢复自然竖屏', () => {
  assert.equal(
    shouldRotateViewport({
      isMobileOrTablet: true,
      preferredOrientation: 'landscape',
      physicalWidth: 390,
      physicalHeight: 844,
    }),
    true
  );

  // 竖屏游戏在手机竖持时绝不强制横屏旋转
  assert.equal(
    shouldRotateViewport({
      isMobileOrTablet: true,
      preferredOrientation: 'portrait',
      physicalWidth: 390,
      physicalHeight: 844,
    }),
    false
  );

  // 物理已横屏时不重复旋转
  assert.equal(
    shouldRotateViewport({
      isMobileOrTablet: true,
      preferredOrientation: 'landscape',
      physicalWidth: 844,
      physicalHeight: 390,
    }),
    false
  );

  // 桌面浏览器永不旋转
  assert.equal(
    shouldRotateViewport({
      isMobileOrTablet: false,
      preferredOrientation: 'landscape',
      physicalWidth: 390,
      physicalHeight: 844,
    }),
    false
  );
});

test('3. 王者荣耀风格扇形技能轮盘满足 >=48px 触控直径与 >=12px 键间安全距离', () => {
  for (const compact of [false, true]) {
    const layout = computeFanArcCluster(['aimDown', 'jump', 'kick', 'swap'], compact);
    assert.ok(layout.primary.size >= 64, '主攻击键应大尺寸醒目');

    for (const s of layout.skills) {
      assert.ok(s.size >= 48, `技能键 ${s.id} 触控直径应 >= 48px`);
      // 不越出容器边界
      assert.ok(s.cx - s.size / 2 >= 0, `技能键 ${s.id} 不应裁出左边界`);
      assert.ok(s.cy - s.size / 2 >= 0, `技能键 ${s.id} 不应裁出上边界`);
      // 与主攻击键无重叠且 >= 12px 间距
      const distPrimary = Math.hypot(s.cx - layout.primary.cx, s.cy - layout.primary.cy);
      const edgeGapPrimary = distPrimary - s.size / 2 - layout.primary.size / 2;
      assert.ok(edgeGapPrimary >= 12, `技能键 ${s.id} 与主攻键间距不足 (${edgeGapPrimary})`);
    }

    // 相邻技能键间距 >= 12px
    for (let i = 0; i < layout.skills.length - 1; i += 1) {
      const a = layout.skills[i];
      const b = layout.skills[i + 1];
      const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
      const gap = dist - a.size / 2 - b.size / 2;
      assert.ok(gap >= 12, `相邻技能键 ${a.id} 与 ${b.id} 边沿间距应 >= 12px (${gap})`);
    }
  }
});
