# Motion design system

Use motion to connect an action with its result, show where a panel came from, or confirm a change. Keep the workspace responsive and calm. A button press should register immediately, views should remain readable during transitions, and updates should preserve focus and position. Follow the palette, typography, and accessibility guidance in [DESIGN.md](../../DESIGN.md).

## Tokens and presets

[`motionTokens`](../src/lib/motion/tokens.ts) is the shared source. JavaScript consumes durations in seconds. `milliseconds()` adapts them to Web Animations and Recharts. `MotionProvider` publishes the matching CSS properties globally through both themes.

| Token | Value | Typical use |
| --- | --- | --- |
| `instant` | 80 ms | Brief feedback when a visible delay is appropriate |
| `fast` | 120 ms | Press feedback and overlay exit |
| `normal` | 180 ms | Hover, content changes, menus and dialog entry |
| `moderate` | 250 ms | Drawer entry and number updates |
| `slow` | 350 ms | Deliberate transitions that need extra time |
| `chart` | 400 ms | Aggregate donut updates and record highlights |
| `standard`, `enter`, `exit`, `drawer` | Named Bézier curves | Use the corresponding `--motion-ease-*` property in CSS |
| `responsive`, `smooth` | Damped springs | Shared-layout movement. The tab indicator uses `responsive` |
| `subtle`, `small`, `medium` | 4, 8, 16 px | Placement and direction cues |
| `pressed`, `dialogInitial` | 0.98 | Stable-size press and modal feedback |

[`motionVariants` and `motionTransitions`](../src/lib/motion/variants.ts) provide typed Motion presets. Use `fade` for small visibility changes, `fadeUp` and `fadeDown` for short localized reveals, and `crossfade` for content already on screen. `dialog` and `drawer` describe overlay presence. `directional` takes `-1` or `1` for navigation, `press` provides the pressed state, `listItem` handles presence for individual records, and `success` and `checkmark` handle confirmations. Prefer the shared components below for their built-in semantics and reduced-motion behavior. For a custom Motion element, pair the preset with `useReducedMotion()` and disable initial and exit effects when requested.

## Shared APIs

`FlowingCarousel` provides a continuously looping collection with pointer and touch dragging, velocity-based deceleration, keyboard arrows, optional Previous/Next controls and a pause button. Pass `label` and card children; `speed` (pixels per second), `direction`, `gap` (pixels), `dragSensitivity`, `inertia` (seconds), `pauseOnHover`, `hoverEffect`, and `showControls` configure its behavior. Only the first set of cards is exposed to assistive technology; repeated sets are inert. Reduced motion disables the loop and provides native horizontal scrolling. Keep card content usable without relying on drag, and avoid duplicate interactive IDs in repeated content.

`EditorialHeading` uses the homepage's `mission-mask` line treatment. Provide an `as` heading level, `lines`, and an optional `className`; include the homepage reveal styles when using it. The component reveals once on entry and respects reduced motion.

| API | Use |
| --- | --- |
| `AnimatedTabs` | Pass `label`, `value`, `items`, and `onValueChange` for local tabs. Each item takes `value`, `label`, optional `icon`, `count`, and `disabled`. Use `variant="pill"`, `"underline"`, or `"segmented"`. For routes, pass `kind="navigation"` and `to` on each item. For a setting such as duration or calendar view, use `kind="choice"`. |
| `AnimatedContent` | Pass a stable `transitionKey` that reflects a user choice. `ready` can defer the animation until that result is rendered. Use `mode="rise"`, `"fade"`, `"directional"`, or `"highlight"`, with optional `direction`, `animateOnMount`, and `as` for existing markup. The wrapper keeps its children mounted across transition keys when the children themselves remain rendered. |
| `Button` | Use the workspace button. Pass `loading`, optional `loadingText`, and `showSpinner={false}` when text alone is enough. A native button reserves both label sizes and disables while loading. Use `asChild` for links and other triggers, with loading reserved for native buttons. The older shared button also accepts `isLoading`. |
| `WorkspaceDialog` and `DialogHeading` | Pass controlled `open` and `onOpenChange`, optional `busy`, `returnFocus`, `fallbackFocus`, and `placement`. The default is centered. Use `left`, `right`, or `bottom` for a drawer. Keep the component and the displayed content mounted while closing so Radix can finish the exit. Use `data-dialog-initial="preferred"` on the intended initial field. The existing `Modal` uses the same primitive. |
| `notify` | Call `success`, `error`, `warning`, `info`, or `loading` with a string or `{ title, description }`. Each returns an ID for `update(id, tone, message)` or `dismiss(id)`. `promise(operation, messages)` uses one notification and preserves the operation's resolution or rejection. |
| `SuccessIndicator` | Pass `visible` and `label` for persistent inline confirmation. Announcements use the label and the checkmark is decorative. For a given action, use one primary announcement channel. |
| `AnimatedList` | Pass records with stable `id` values, a render function, and `scope` for the current filter or page. Pass `updated={{ id, revision }}` after a deliberate change to highlight the affected record. Add `exitScope` to animate removal from the originating view. Optional `layout` animates position changes in a small list. For a table, keep native rows and use table-level `AnimatedContent` with optional row-level `mode="highlight"`. |
| `AnimatedNumber` | Pass `value`, optional `format` as an `Intl.NumberFormat`, `duration` in seconds, and `animateOnMount`. Suitable for summary counts and aggregate percentages. Assistive technology receives the exact formatted value. |

Radix tabs use arrows to move focus and Enter or Space to select. The choice variant uses radio-group arrow selection. Navigation uses real links and retains browser history and the current-page announcement. Indicators have per-group layout identifiers. Keep interactive controls out of tab labels.

## Examples

```tsx
<AnimatedTabs label="Settings sections" value={tab} onValueChange={setTab} items={items}>
  <AnimatedContent transitionKey={tab} ready={!query.isPending}>
    {renderActiveSettings()}
  </AnimatedContent>
</AnimatedTabs>
```

Keep forms or panels that should retain their drafts mounted across view changes. Keep filter inputs and the surrounding scroll container outside any replaceable results markup. Use an applied filter or selected view in `transitionKey`, so an unchanged background refresh has no animation.

```tsx
<Button loading={mutation.isPending} loadingText="Saving…" type="submit">
  Save changes
</Button>
```

```ts
await notify.promise(savePreferences(draft), {
  loading: 'Saving preferences…',
  success: 'Preferences saved',
  error: 'Unable to save preferences',
});
```

Handle a rejection as the caller normally would. For workflows with separate outcomes, read the confirmed response first. A consultation can be scheduled successfully while its confirmation email fails. Show the scheduling outcome and the separate email state in one warning. Keep recoverable form errors near the fields, with the draft intact.

## Choosing an interaction

| Interaction | Treatment |
| --- | --- |
| Button, hover, focus | CSS surface and border changes, subtle press, immediate focus ring |
| Tab or segmented choice | Sliding indicator, accessible selected state, content transition only for a changed view |
| Filtered results or pagination | One fade, stable scroll frame, retained loading and error states |
| Dialog, drawer, anchored menu | Shared opacity and short spatial cue. Let Radix handle focus, keyboard events and dismissal |
| Availability or record status | Short fade and semantic text. Keep availability progress and error messages readable |
| Confirmed record mutation | Highlight one stable record ID. Animate insertion and removal in a small queue when it aids tracking |
| Aggregate chart | Recharts' native duration/easing with stable input data and semantic labels |
| Live market values, critical prices and quantities | Show the exact value immediately |

CSS handles simple color, opacity, press feedback, and checkmarks. Motion handles shared layout and record presence. Content changes use the Web Animations API on an existing node. Keep tables semantic and let browser layout handle their geometry. Use native Recharts animation with stable series data so identical fetch results do not replay. Remove decorative movement when motion is reduced. Pending operations can show a spinner while work is in progress.

Avoid page-scale movement, confetti, shaking errors, `transition: all`, row stagger on filter changes, and replaying entrances on polling. Preserve readable text, native focus indicators, and stable input dimensions. Keep motion separate from request completion, validation, and navigation timing.

## Reduced motion and new patterns

`useReducedMotion()` subscribes to `prefers-reduced-motion`, including in-session changes. CSS uses the same preference. Shared components skip content reveals and decorative position or scale changes. Counts snap to their confirmed values, charts render immediately, and loading, error and success remain available as text. Test the path with keyboard navigation, both themes, narrow and wide viewports, and both motion preferences.

Before adding a pattern, check the workspace primitives and presets. If several features need the same behavior, extend the nearest existing shared component or preset, use a named duration and easing, and document its API and a concrete example here. Add a focused regression check for functional behavior, and verify the actual interaction in a browser. Run `npm run test:motion`, `npm run typecheck`, and `npm run build` from `snyperfrontend`.

## Public page interactions

- The landing chat launcher alternates a soft glow on first appearance for under five seconds. Reduced motion keeps its static outline and skips the glow.
- `RisingArc` displays equal-height siblings along a diagonal curve. Pass one card per child and an integer `position`. Increment or decrement the position across wraparound so an interrupted transition can continue from its displayed position. The caller owns navigation, accessible names, announcements, and the active card's `aria-hidden` state. The component uses the shared 400ms timing and settles immediately under reduced motion.
- `SettleArticle` accepts normal article props and a zero-based `order`. On first entry each article settles by 10px and one degree over the shared slow duration. The optional order offsets each entrance by 40ms. Content remains readable throughout and reduced motion uses the final position.
- For a pointer-responsive icon, attach `magneticPointer` to the link's `onPointerMove`, and `resetMagnet` to `onPointerLeave` and `onPointerCancel`. Place `magnetic-icon` on its decorative child. The link stays stationary and the child travels up to 3px per axis with a fine pointer. Keep the normal focus indicator on the link.
