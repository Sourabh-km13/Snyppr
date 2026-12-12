/** The SDK header needs room for native tools plus both app-owned actions. */
export function chartToolbarFits(hostWidth: number, viewportWidth: number, coarsePointer: boolean) {
  return hostWidth >= (coarsePointer ? 450 : 340) && viewportWidth > (coarsePointer ? 480 : 360);
}

/** SDK values mirror the chart and panel roles in DESIGN.md. The CSS canvas
 * token additionally protects the rendered background from restored layouts. */
export function chartThemeOptions(theme: 'neo-dark' | 'neo-light') {
  return theme === 'neo-dark'
    ? { theme: 'dark' as const, themeColor: '#080808', toolbar_bg: '#0A0A0A' }
    : { theme: 'light' as const, themeColor: '#FFFFFF', toolbar_bg: '#FFFFFF' };
}
