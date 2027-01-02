import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEYBOARD_THRESHOLD_PX, resolveCopilotViewport } from '../src/features/ai-copilot/chat/copilot-viewport.ts';

test('iPhone Safari keyboard pins shell to visual viewport height and offsetTop', () => {
  const idle = resolveCopilotViewport({
    visualHeight: 844,
    offsetTop: 0,
    innerHeight: 844,
    scale: 1,
    isEditing: false,
    baselineHeight: 844,
    compactViewport: true,
  });
  assert.deepEqual(idle, { keyboardOpen: false, heightPx: null, topPx: 0, nextBaselineHeight: 844 });

  const open = resolveCopilotViewport({
    visualHeight: 480,
    offsetTop: 300,
    innerHeight: 844,
    scale: 1,
    isEditing: true,
    baselineHeight: idle.nextBaselineHeight,
    compactViewport: true,
  });
  assert.deepEqual(open, { keyboardOpen: true, heightPx: 480, topPx: 300, nextBaselineHeight: 844 });
});

test('Android Chrome resizes-content still detects keyboard via saved baselineHeight', () => {
  const open = resolveCopilotViewport({
    visualHeight: 460,
    offsetTop: 0,
    innerHeight: 460,
    scale: 1,
    isEditing: true,
    baselineHeight: 844,
    compactViewport: true,
  });
  assert.deepEqual(open, { keyboardOpen: true, heightPx: 460, topPx: 0, nextBaselineHeight: 844 });

  // User dismisses keyboard while textarea remains focused.
  const closed = resolveCopilotViewport({
    visualHeight: 844,
    offsetTop: 0,
    innerHeight: 844,
    scale: 1,
    isEditing: true,
    baselineHeight: open.nextBaselineHeight,
    compactViewport: true,
  });
  assert.deepEqual(closed, { keyboardOpen: false, heightPx: null, topPx: 0, nextBaselineHeight: 844 });
});

test('tablet portrait and landscape keep typed input inside visual viewport', () => {
  const portrait = resolveCopilotViewport({
    visualHeight: 760,
    offsetTop: 0,
    innerHeight: 1180,
    scale: 1,
    isEditing: true,
    baselineHeight: 1180,
    compactViewport: true,
  });
  assert.equal(portrait.keyboardOpen, true);
  assert.equal(portrait.heightPx, 760);

  const landscape = resolveCopilotViewport({
    visualHeight: 280,
    offsetTop: 180,
    innerHeight: 600,
    scale: 1,
    isEditing: true,
    baselineHeight: 600,
    compactViewport: true,
  });
  assert.deepEqual(landscape, { keyboardOpen: true, heightPx: 280, topPx: 180, nextBaselineHeight: 600 });
});

test('desktop resize, minor toolbar shifts, and pinch-zoom do not activate keyboard mode', () => {
  const desktop = resolveCopilotViewport({
    visualHeight: 500,
    offsetTop: 0,
    innerHeight: 500,
    scale: 1,
    isEditing: true,
    baselineHeight: 900,
    compactViewport: false,
  });
  assert.equal(desktop.keyboardOpen, false);

  const toolbarShift = resolveCopilotViewport({
    visualHeight: 844 - KEYBOARD_THRESHOLD_PX,
    offsetTop: 0,
    innerHeight: 844,
    scale: 1,
    isEditing: true,
    baselineHeight: 844,
    compactViewport: true,
  });
  assert.equal(toolbarShift.keyboardOpen, false);

  const zoomed = resolveCopilotViewport({
    visualHeight: 420,
    offsetTop: 200,
    innerHeight: 844,
    scale: 1.5,
    isEditing: true,
    baselineHeight: 844,
    compactViewport: true,
  });
  assert.equal(zoomed.keyboardOpen, false);
});

test('non-editing height changes update baselineHeight (e.g. tablet split-screen)', () => {
  const resized = resolveCopilotViewport({
    visualHeight: 520,
    offsetTop: 0,
    innerHeight: 520,
    scale: 1,
    isEditing: false,
    baselineHeight: 1024,
    compactViewport: true,
  });
  assert.deepEqual(resized, { keyboardOpen: false, heightPx: null, topPx: 0, nextBaselineHeight: 520 });
});
