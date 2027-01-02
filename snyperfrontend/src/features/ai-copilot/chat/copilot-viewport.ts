export const KEYBOARD_THRESHOLD_PX = 120;

export type ViewportSnapshot = {
  visualHeight: number;
  offsetTop: number;
  innerHeight: number;
  scale: number;
  isEditing: boolean;
  baselineHeight: number;
  compactViewport: boolean;
};

export type CopilotViewportState = {
  keyboardOpen: boolean;
  heightPx: number | null;
  topPx: number;
  nextBaselineHeight: number;
};

export function resolveCopilotViewport(input: ViewportSnapshot): CopilotViewportState {
  const currentHeight = Math.max(0, Math.floor(input.visualHeight));
  const fullHeight = Math.max(currentHeight, Math.floor(input.innerHeight));
  const topPx = Math.max(0, Math.round(input.offsetTop));

  if (!input.isEditing) {
    return {
      keyboardOpen: false,
      heightPx: null,
      topPx: 0,
      nextBaselineHeight: fullHeight,
    };
  }

  const nextBaselineHeight = Math.max(input.baselineHeight, fullHeight);
  const zoomed = input.scale !== 1;
  const heightDrop = nextBaselineHeight - currentHeight;
  const keyboardVisible = heightDrop > KEYBOARD_THRESHOLD_PX || topPx > 1;

  if (!input.compactViewport || zoomed || !keyboardVisible || currentHeight === 0) {
    return {
      keyboardOpen: false,
      heightPx: null,
      topPx: 0,
      nextBaselineHeight,
    };
  }

  return {
    keyboardOpen: true,
    heightPx: currentHeight,
    topPx,
    nextBaselineHeight,
  };
}
