import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMatchDuration,
  resolveFallbackResultTab,
  resolveResultTabs,
} from './gameResultsLogic';

test('combat match with history exposes overview, analytics, and history tabs', () => {
  const tabs = resolveResultTabs(false, 4);
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['overview', 'analytics', 'history']
  );
  assert.equal(tabs[2].badgeCount, 4);
});

test('solo puzzle match omits analytics tab and hides history when empty', () => {
  const soloWithHistory = resolveResultTabs(true, 2);
  assert.deepEqual(
    soloWithHistory.map((t) => t.id),
    ['overview', 'history']
  );

  const soloNoHistory = resolveResultTabs(true, 0);
  assert.deepEqual(
    soloNoHistory.map((t) => t.id),
    ['overview']
  );
});

test('fallback tab switches to overview when current tab disappears', () => {
  const soloTabs = resolveResultTabs(true, 1);
  assert.equal(resolveFallbackResultTab('analytics', soloTabs), 'overview');
  assert.equal(resolveFallbackResultTab('history', soloTabs), 'history');
});

test('formatMatchDuration formats minutes and padded seconds safely', () => {
  assert.equal(formatMatchDuration(0), '0:00');
  assert.equal(formatMatchDuration(65.8), '1:05');
  assert.equal(formatMatchDuration(-5), '0:00');
});
