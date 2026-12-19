# Anchor chat v2

## Direction and audit

The product navigation remains intact. The chat becomes a quiet reading desk with one active animated mentor beside the start of the latest reply. The earlier layout placed a tiny orb in a busy header, separated the composer from the user’s attention, constrained paragraph and list widths differently, used floating navigation over text, and created blank history records. Four baseline screenshots are in `media/v2-before-*.png`; the baseline video is `media/page@a2b09705e8b04301635c8f3113547311.webm`.

## Tokens and hierarchy

Use IBM Plex Sans variable for interface, user messages and numerical information. On the client's later instruction, use Newsreader variable with real italic and semibold for the mentor's prose, headings and empty-state prompt. Self-host the Latin normal and italic files under the SIL Open Font License; preload normal and use a Georgia fallback adjusted from measured x-height. Dark canvas / panel / raised / interactive / text / accent are #010101, #0A0A0A, #111111, #161616, #F5F5F5 and #B17CFE. Light uses the documented canvas, panel, interactive, text and accessible action tokens. Reply 19px/1.7 desktop, 18px/1.7 on phones, interface 14px/20px, metadata 12px/16px. Spacing follows 4, 8, 12, 16, 24, 28, 32, 48; 720px reading lane, 264px rail. Composer 20px radius, bubbles 16px, small controls 8–10px. Shared motion uses 120ms press, 180ms fade and 350ms layout move. Reduced motion freezes the orb and bypasses playback.

## Wireframes

    Existing product navigation
    Rail | [toggle] Anchor
         |          (112px orb)
         |   What’s on your mind about your trading?
         |          [ Message Anchor       ↑ ]
         |          [starter] [starter] [starter]
         |           AI disclosure

    Existing product navigation
    Rail | [toggle] Conversation title             …
         |            [ User’s message ]
         | (40px orb) Mentor reply or status
         |            Reply actions
         |          (reserved jump control)
         | [ Message Anchor                       ↑ ]
         | AI disclosure

    Mobile: existing website nav; drawer toggle and title; one reading lane
    with 16px gutters; 96px empty orb; composer above the website bottom nav.

## Skill decisions

- Taste: one leading element, product-specific composition, clear reading path, responsive gutters and restrained surfaces.
- Impeccable: operate mode, contrast, controlled typography, explicit states and visual checks.
- Unslop (Damir Sokolovsky): deliberate spacing, neutral palette, Lucide icons, direct copy, quiet chrome; then visual and motion polish.
- Emil: shared layout for the deliberate send transition, explicit transform/opacity animation, interruption-safe inputs, short motion and reduced motion.
- Apple HIG: clarity, content first, touch targets, system text-size and motion preferences.

The installed Thinking Orbs package supports the exact idle/blink, reasoning, searching/lighthouse, working/gyro, retrying/surge, compacting/squeeze and background/spiral combinations, size, tilt, speed, paused and accessible labels. The public site could not be fetched by the web tool; installed README and types govern implementation. Use one real Thinking Orb beside the start of the current reply, enlarged to 40px. Previous replies have no marker. The current orb remains animated, including idle/blink. An 180ms opacity transition connects changes in the active orb state, size and speed. Provider output is whole-answer moderated; use paced playback of that approved text instead of exposing raw tokens. Titles use a deterministic six-word fallback from accepted content to avoid introducing an extra model call in the pilot.


## Contrast

Measured WCAG contrast ratios for the DESIGN.md role pairs (normal text passes 4.5:1). Primary action fills use the specified contrasting foreground. Decorative dividers are distinct from the stronger composer boundary.

| Theme / foreground | Canvas | Panel | Raised | Interactive |
|---|---:|---:|---:|---:|
| dark text | 19.15 | 18.16 | 17.32 | 16.60 |
| dark secondary | 10.52 | 9.98 | 9.52 | 9.12 |
| dark muted | 6.37 | 6.04 | 5.76 | 5.52 |
| dark accent | 7.14 | 6.77 | 6.46 | 6.19 |
| dark on action | 7.14 (action fill) | — | — | — |
| light text | 14.48 | 15.81 | 13.73 | 13.73 |
| light secondary | 8.00 | 8.73 | 7.58 | 7.58 |
| light muted | 5.85 | 6.38 | 5.54 | 5.54 |
| light accent | 6.74 | 7.36 | 6.39 | 6.39 |
| light on action | 7.36 (action fill) | — | — | — |

Newsreader license and upstream description: https://github.com/productiontype/Newsreader. The updated typography is documented in DESIGN.md.



## Review and verification

The screenshot passes are under `media/`. Baseline captures are `v2-before-*`; round 1 removed the boxed workspace, moved the composer and introduced the central orb; round 2 corrected reading rhythm, font hierarchy, data blocks, title behavior and the dedicated jump control; round 3 exercised the live status changes, keyboard controls, reduced motion, and mobile sizing. The final client correction places a single 40px animated orb 14px beside the latest reply with a measured 2px vertical offset. Earlier replies use no marker. The final screenshots are `v2-final-position-1440.png`, `v2-final-position-1280.png`, `v2-final-position-768.png`, and `v2-final-position-390.png`. The long-reply screenshots used synthetic content inside the actual route; the local staging drawdown reply was exercised with the authenticated backend. The state-transition recording `page@830bd99f1c6ce175ed574469e9139f08.webm` used a controlled event fixture to exercise reasoning, lighthouse, gyro, squeeze, surge, default working and spiral; transitions overlap for 180ms, with the settled state using one layer. The final recording verifies that exactly one marker persists through the seven processing phases and returns to idle blink beside the reply start.

- Regression 1 and 11: Newsreader headings, semibold and real italics distinguish the text roles. See the long-reply theme captures.
- Regressions 2–5: one 720px lane, a consistent leading avatar column for assistant prose, 28px response gaps and 48px turn gaps, with distinct DESIGN.md surfaces.
- Regressions 6–7: jump is outside the transcript, with a fade and end padding. Scroll-to-end reached a measured zero remaining distance.
- Regression 8: two New chat clicks caused zero create requests. The backend derives legacy titles and assigns new titles transactionally, with integration coverage.
- Regressions 9–10: a 48px header, raised 62px composer, accessible controls and readable disclaimer. Website navigation is preserved.
- Regression 12: the final orb has a 40px box and one active instance at all five tested widths, 320–1440px.
- Regression 13: the earlier controlled long-reply playback measured 51 frames over 1.97s, monotonically increasing displayed text, no recorded long tasks, and CLS 0.0116. Provider tokens remain behind the existing whole-answer moderation boundary.

Playwright measured no horizontal overflow at 320, 390, 768, 1280 and 1440px in both themes. At 390px with 200% root text scaling, the page stayed at 390px and the composer remained above the product navigation. The final axe audit reported zero violations in dark and light theme. Reduced motion was confirmed to pause the active orb. The frontend build and existing Co-pilot/workspace tests passed, as did backend typecheck, build, 143 unit tests, 76 integration tests and the focused title regression suite.

The existing confirmation dialog protects permanent deletion. An undo toast would require backend soft deletion, which was intentionally not introduced during this UI pass. Copy and consented reporting are the supported reply actions. Successful-reply regeneration, helpful voting, provider retry countdown and raw model token transport would require new backend contracts; they were not fabricated. Fast-model title generation was replaced with an immediate six-word title to avoid additional model usage.


Browser captures and the superseded prototype are local review artifacts and are excluded from the source commit.
