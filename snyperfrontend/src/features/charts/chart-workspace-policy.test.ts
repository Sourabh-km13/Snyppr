import assert from 'node:assert/strict';
import test from 'node:test';
import { chartThemeOptions, chartToolbarFits } from './chart-workspace-policy.ts';

test('the SDK uses the website chart and panel colors in both themes', () => {
  assert.deepEqual(chartThemeOptions('neo-dark'), { theme: 'dark', themeColor: '#080808', toolbar_bg: '#0A0A0A' });
  assert.deepEqual(chartThemeOptions('neo-light'), { theme: 'light', themeColor: '#FFFFFF', toolbar_bg: '#FFFFFF' });
});

test('app-owned tools use an accessible fallback row on cramped or touch layouts', () => {
  assert.equal(chartToolbarFits(1030, 1440, false), true);
  assert.equal(chartToolbarFits(364, 390, false), true);
  assert.equal(chartToolbarFits(302, 320, false), false);
  assert.equal(chartToolbarFits(342, 360, false), false);
  assert.equal(chartToolbarFits(372, 390, true), false);
  assert.equal(chartToolbarFits(750, 768, true), true);
});
